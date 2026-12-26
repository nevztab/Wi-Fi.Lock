#include <Arduino.h>
#include <WiFi.h>
#include <esp_wifi.h>
#include <SPI.h>
#include <MFRC522.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <time.h>
#include <vector>

// Tüm gizli değerler (Hotspot SSID/şifre, RSSI eşiği) '.env' dosyasından load_env.py ile derleme anında gelir.
// '.env' dosyası .gitignore içindedir — PUBLIC REPO'ya ASLA commit edilmez.
#ifndef AP_SSID
  #define AP_SSID "WiFiLock-Door-01"
#endif
#ifndef AP_PASSWORD
  #define AP_PASSWORD "DEGISTIR_EN_AZ_8_KARAKTER"
#endif
#ifndef PROXIMITY_RSSI_THRESHOLD
  #define PROXIMITY_RSSI_THRESHOLD (-45)
#endif

// NodeMCU-32 v1.3 (ESP32) Pin Eşlemesi
static constexpr uint8_t PIN_SOLENOID_RELAY = 26; // Boot-safe pin
static constexpr uint8_t PIN_STATUS_LED     = 2;  // NodeMCU-32 dahili mavi LED (Aktif HIGH)
static constexpr uint8_t PIN_RFID_SS        = 5;
static constexpr uint8_t PIN_RFID_RST       = 22;
static constexpr uint8_t PIN_UART_RX2       = 16; // LoLin D6 (TX) -> ESP32 RX2
static constexpr uint8_t PIN_UART_TX2       = 17; // LoLin D5 (RX) <- ESP32 TX2
static constexpr uint32_t GATEWAY_UART_BAUD = 19200;

// Röle mantığı: Çoğu optokuplörlü 1 kanallı röle kartı Active LOW'dur (false); Active HIGH röle için true yapın.
static constexpr bool RELAY_ACTIVE_HIGH          = true;
static constexpr uint32_t DEFAULT_UNLOCK_MS      = 4000;
static constexpr uint32_t MIN_UNLOCK_MS          = 1000;
static constexpr uint32_t MAX_UNLOCK_MS          = 10000;
static constexpr uint32_t RSSI_CHECK_MS          = 1000;
static constexpr uint32_t PROXIMITY_COOLDOWN_MS  = 10000;
static constexpr uint32_t RFID_COOLDOWN_MS       = 2500;

struct DeviceRule {
  String macAddress;
  int rssiThreshold;
  unsigned long lastTriggeredMs;
};

struct RfidRule {
  String cardUid;
  int allowedDaysMask;   // Pazartesi=1, Salı=2, ..., Pazar=64 (127 = Her gün)
  int startMinuteOfDay;  // "08:00" -> 480
  int endMinuteOfDay;    // "10:00" -> 600
  int64_t expiresEpochUtc; // 0 = süresiz
};

MFRC522 rfid(PIN_RFID_SS, PIN_RFID_RST);
Preferences prefs;

std::vector<DeviceRule> authorizedDevices;
std::vector<RfidRule> authorizedRfidCards;

bool isUnlocked = false;
unsigned long unlockStartedMs = 0;
uint32_t currentUnlockDurationMs = DEFAULT_UNLOCK_MS;
unsigned long lastRssiCheckMs = 0;
unsigned long lastRfidReadMs  = 0;

bool timeSynced = false;
int64_t syncedEpochUtc = 0;
int32_t tzOffsetMinutes = 180; // Varsayılan Europe/Istanbul (UTC+3)
unsigned long syncedAtMs = 0;

String gatewayUartBuffer;

int parseTimeToMinutes(const char* hhmm, int fallback) {
  if (!hhmm || strlen(hhmm) < 4) return fallback;
  int h = 0, m = 0;
  if (sscanf(hhmm, "%d:%d", &h, &m) == 2 && h >= 0 && h <= 23 && m >= 0 && m <= 59) {
    return h * 60 + m;
  }
  return fallback;
}

int64_t parseIso8601Utc(const char* iso) {
  if (!iso || strlen(iso) < 19) return 0;
  struct tm t = {};
  if (sscanf(iso, "%4d-%2d-%2dT%2d:%2d:%2d",
             &t.tm_year, &t.tm_mon, &t.tm_mday,
             &t.tm_hour, &t.tm_min, &t.tm_sec) != 6) {
    return 0;
  }
  t.tm_year -= 1900;
  t.tm_mon -= 1;
  return static_cast<int64_t>(mktime(&t));
}

int64_t getCurrentEpochUtc() {
  if (!timeSynced) return 0;
  unsigned long elapsedSec = (millis() - syncedAtMs) / 1000UL;
  return syncedEpochUtc + static_cast<int64_t>(elapsedSec);
}

void setRelay(bool unlock) {
  bool level = RELAY_ACTIVE_HIGH ? unlock : !unlock;
  digitalWrite(PIN_SOLENOID_RELAY, level ? HIGH : LOW);
  digitalWrite(PIN_STATUS_LED, unlock ? HIGH : LOW);
}

void sendToGateway(const JsonDocument& doc) {
  String out;
  serializeJson(doc, out);
  Serial2.println(out);
  Serial.printf("[LOCK->GW] %s\n", out.c_str());
}

void publishLockState(bool unlocked, const char* reason, uint32_t durationMs = 0) {
  JsonDocument doc;
  doc["type"] = "LOCK_STATE";
  doc["source"] = "esp-lock-01";
  JsonObject payload = doc["payload"].to<JsonObject>();
  payload["state"] = unlocked ? "UNLOCKED" : "LOCKED";
  payload["reason"] = reason;
  payload["confirmedByDevice"] = true;
  if (unlocked && durationMs > 0) {
    payload["durationMs"] = durationMs;
  }
  sendToGateway(doc);
}

void publishAccessEvent(const char* method, const String& identifier, bool granted, const char* reason, int rssi = 0, bool hasRssi = false) {
  JsonDocument doc;
  doc["type"] = "ACCESS_EVENT";
  doc["source"] = "esp-lock-01";
  JsonObject payload = doc["payload"].to<JsonObject>();
  payload["method"] = method;
  payload["identifier"] = identifier;
  if (hasRssi) {
    payload["rssi"] = rssi;
  }
  payload["granted"] = granted;
  payload["reason"] = reason;
  sendToGateway(doc);
}

void triggerUnlock(const char* reason, uint32_t durationMs = DEFAULT_UNLOCK_MS) {
  if (durationMs < MIN_UNLOCK_MS) durationMs = MIN_UNLOCK_MS;
  if (durationMs > MAX_UNLOCK_MS) durationMs = MAX_UNLOCK_MS;

  isUnlocked = true;
  unlockStartedMs = millis();
  currentUnlockDurationMs = durationMs;
  setRelay(true);
  publishLockState(true, reason, durationMs);
}

void triggerLock(const char* reason) {
  isUnlocked = false;
  setRelay(false);
  publishLockState(false, reason);
}

void handleAutoRelock() {
  if (isUnlocked && (millis() - unlockStartedMs >= currentUnlockDurationMs)) {
    triggerLock("AUTO_RELOCK");
  }
}

void applyRulesFromJsonObject(JsonObjectConst payload, bool saveToNvs) {
  authorizedDevices.clear();
  authorizedRfidCards.clear();

  JsonArrayConst devices = payload["devices"].as<JsonArrayConst>();
  if (!devices.isNull()) {
    for (JsonObjectConst d : devices) {
      bool active = d["isActive"] | true;
      const char* mac = d["macAddress"] | "";
      if (!active || strlen(mac) == 0) continue;

      DeviceRule rule;
      rule.macAddress = String(mac);
      rule.macAddress.toUpperCase();
      rule.rssiThreshold = d["rssiThreshold"] | PROXIMITY_RSSI_THRESHOLD;
      rule.lastTriggeredMs = 0;
      authorizedDevices.push_back(rule);
    }
  }

  JsonArrayConst cards = payload["rfidCards"].as<JsonArrayConst>();
  if (!cards.isNull()) {
    for (JsonObjectConst c : cards) {
      bool active = c["isActive"] | true;
      const char* uid = c["cardUid"] | "";
      if (!active || strlen(uid) == 0) continue;

      RfidRule rule;
      rule.cardUid = String(uid);
      rule.cardUid.toUpperCase();
      rule.allowedDaysMask = c["allowedDaysMask"] | 127;
      rule.startMinuteOfDay = parseTimeToMinutes(c["startTimeLocal"] | "00:00", 0);
      rule.endMinuteOfDay = parseTimeToMinutes(c["endTimeLocal"] | "23:59", 1439);
      rule.expiresEpochUtc = parseIso8601Utc(c["expiresAtUtc"] | "");
      authorizedRfidCards.push_back(rule);
    }
  }

  Serial.printf("[RULES] Yüklendi -> Wi-Fi Cihaz: %u | RFID Kart: %u\n",
                (unsigned)authorizedDevices.size(),
                (unsigned)authorizedRfidCards.size());

  if (saveToNvs) {
    String serialized;
    serializeJson(payload, serialized);
    prefs.begin("wifilock", false);
    prefs.putString("rules", serialized);
    prefs.end();
  }
}

void loadRulesFromNvs() {
  prefs.begin("wifilock", true);
  String saved = prefs.getString("rules", "");
  prefs.end();
  if (saved.length() == 0) return;

  JsonDocument doc;
  if (!deserializeJson(doc, saved)) {
    applyRulesFromJsonObject(doc.as<JsonObjectConst>(), false);
  }
}

void checkConnectedStationsProximity() {
  wifi_sta_list_t staList;
  if (esp_wifi_ap_get_sta_list(&staList) != ESP_OK) {
    return;
  }

  unsigned long now = millis();
  for (int i = 0; i < staList.num; i++) {
    const wifi_sta_info_t& sta = staList.sta[i];
    char macStr[18];
    snprintf(macStr, sizeof(macStr), "%02X:%02X:%02X:%02X:%02X:%02X",
             sta.mac[0], sta.mac[1], sta.mac[2], sta.mac[3], sta.mac[4], sta.mac[5]);

    Serial.printf("[AP] İstasyon: %s | RSSI: %d dBm\n", macStr, sta.rssi);

    for (auto& dev : authorizedDevices) {
      if (dev.macAddress.equalsIgnoreCase(macStr)) {
        if (sta.rssi >= dev.rssiThreshold &&
            (dev.lastTriggeredMs == 0 || now - dev.lastTriggeredMs >= PROXIMITY_COOLDOWN_MS)) {
          dev.lastTriggeredMs = now;
          triggerUnlock("WIFI_PROXIMITY", DEFAULT_UNLOCK_MS);
          publishAccessEvent("WIFI_PROXIMITY", macStr, true, "AUTHORIZED_PROXIMITY", sta.rssi, true);
        }
        break;
      }
    }
  }
}

void checkRfidReader() {
  if (millis() - lastRfidReadMs < RFID_COOLDOWN_MS) {
    return;
  }
  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) {
    return;
  }

  lastRfidReadMs = millis();
  String uidStr;
  for (byte i = 0; i < rfid.uid.size; i++) {
    if (rfid.uid.uidByte[i] < 0x10) uidStr += '0';
    uidStr += String(rfid.uid.uidByte[i], HEX);
    if (i + 1 < rfid.uid.size) uidStr += ':';
  }
  uidStr.toUpperCase();

  rfid.PICC_HaltA();
  rfid.PCD_StopCrypto1();

  Serial.printf("[RFID] Kart okundu: %s\n", uidStr.c_str());

  const RfidRule* matched = nullptr;
  for (const auto& card : authorizedRfidCards) {
    if (card.cardUid.equalsIgnoreCase(uidStr)) {
      matched = &card;
      break;
    }
  }

  if (!matched) {
    publishAccessEvent("RFID", uidStr, false, "CARD_NOT_REGISTERED");
    return;
  }

  if (!timeSynced) {
    publishAccessEvent("RFID", uidStr, false, "REASON_TIME_UNSYNCED");
    return;
  }

  int64_t nowUtc = getCurrentEpochUtc();
  if (matched->expiresEpochUtc > 0 && nowUtc > matched->expiresEpochUtc) {
    publishAccessEvent("RFID", uidStr, false, "CARD_EXPIRED");
    return;
  }

  time_t localEpoch = static_cast<time_t>(nowUtc + static_cast<int64_t>(tzOffsetMinutes) * 60);
  struct tm localTm = {};
  gmtime_r(&localEpoch, &localTm);

  // tm_wday: Pazar=0, Pazartesi=1 .. Cumartesi=6 -> Bitmask: Pazartesi=1 (bit0) .. Pazar=64 (bit6)
  int dayBitIndex = (localTm.tm_wday == 0) ? 6 : (localTm.tm_wday - 1);
  bool dayAllowed = (matched->allowedDaysMask & (1 << dayBitIndex)) != 0;
  int minuteOfDay = localTm.tm_hour * 60 + localTm.tm_min;
  bool timeAllowed = (minuteOfDay >= matched->startMinuteOfDay && minuteOfDay <= matched->endMinuteOfDay);

  if (!dayAllowed || !timeAllowed) {
    publishAccessEvent("RFID", uidStr, false, "OUTSIDE_ALLOWED_SCHEDULE");
    return;
  }

  triggerUnlock("RFID_GUEST", DEFAULT_UNLOCK_MS);
  publishAccessEvent("RFID", uidStr, true, "RFID_SCHEDULE_GRANTED");
}

void handleGatewayCommand(const String& rawJson) {
  Serial.printf("[GW->LOCK] %s\n", rawJson.c_str());
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, rawJson);
  if (err) {
    Serial.printf("[GW->LOCK] Geçersiz JSON: %s\n", err.c_str());
    return;
  }

  const char* type = doc["type"] | "";
  JsonObjectConst payload = doc["payload"].as<JsonObjectConst>();

  if (strcmp(type, "UNLOCK_CMD") == 0) {
    uint32_t durationMs = payload["durationMs"] | DEFAULT_UNLOCK_MS;
    const char* reason = payload["reason"] | "REMOTE_UNLOCK";
    triggerUnlock(reason, durationMs);
  } else if (strcmp(type, "LOCK_CMD") == 0) {
    triggerLock("REMOTE_LOCK");
  } else if (strcmp(type, "SYNC_RULES") == 0) {
    if (!payload.isNull()) {
      applyRulesFromJsonObject(payload, true);
    }
  } else if (strcmp(type, "TIME_SYNC") == 0) {
    int64_t epoch = payload["epochUtc"] | 0LL;
    if (epoch > 1700000000LL) {
      syncedEpochUtc = epoch;
      tzOffsetMinutes = payload["tzOffsetMinutes"] | 180;
      syncedAtMs = millis();
      timeSynced = true;
      Serial.printf("[TIME] Senkronize edildi: epoch=%lld tzOffset=%d dk\n",
                    (long long)syncedEpochUtc, (int)tzOffsetMinutes);
    }
  }
}

void handleGatewayUart() {
  while (Serial2.available()) {
    char c = static_cast<char>(Serial2.read());
    if (c == '\n') {
      gatewayUartBuffer.trim();
      if (gatewayUartBuffer.length() > 0) {
        handleGatewayCommand(gatewayUartBuffer);
      }
      gatewayUartBuffer = "";
    } else if (gatewayUartBuffer.length() < 4096) {
      gatewayUartBuffer += c;
    }
  }
}

void setup() {
  // Güvenli açılış: Röleyi ve LED'i kilitli konumda başlat
  setRelay(false);
  pinMode(PIN_SOLENOID_RELAY, OUTPUT);
  pinMode(PIN_STATUS_LED, OUTPUT);
  setRelay(false);

  Serial.begin(115200);
  Serial2.begin(GATEWAY_UART_BAUD, SERIAL_8N1, PIN_UART_RX2, PIN_UART_TX2);
  Serial.println(F("\n[Wi-Fi.Lock] esp-lock (NodeMCU-32 v1.3) başlatılıyor..."));

  loadRulesFromNvs();

  SPI.begin();
  rfid.PCD_Init();
  Serial.println(F("[RFID] MFRC522 hazır"));

  WiFi.mode(WIFI_AP);
  bool apOk = WiFi.softAP(AP_SSID, AP_PASSWORD);
  Serial.printf("[AP] Hotspot %s | SSID: %s | IP: %s\n",
                apOk ? "aktif" : "hatalı",
                AP_SSID,
                WiFi.softAPIP().toString().c_str());

  publishLockState(false, "BOOT");
}

void loop() {
  handleAutoRelock();
  handleGatewayUart();
  checkRfidReader();

  unsigned long now = millis();
  if (now - lastRssiCheckMs >= RSSI_CHECK_MS) {
    lastRssiCheckMs = now;
    checkConnectedStationsProximity();
  }
}
