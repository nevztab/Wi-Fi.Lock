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

// ESP32-WROOM-32U (Harici Antenli) Pin Eşlemesi
static constexpr uint8_t PIN_SOLENOID_RELAY = 26; // Boot-safe pin
static constexpr uint8_t PIN_BUZZER         = 25; // Aktif veya pasif buzzer (+ -> GPIO25, - -> GND)
static constexpr uint8_t PIN_STATUS_LED     = 2;  // Dahili mavi LED (Aktif HIGH)
static constexpr uint8_t PIN_RFID_SS        = 5;
static constexpr uint8_t PIN_RFID_RST       = 22;
static constexpr uint8_t PIN_UART_RX2       = 16; // LoLin D6 (TX) -> ESP32 RX2
static constexpr uint8_t PIN_UART_TX2       = 17; // LoLin D5 (RX) <- ESP32 TX2
static constexpr uint32_t GATEWAY_UART_BAUD = 9600;

// Aktif buzzer kullanıyorsanız true, pasif (piezo) buzzer kullanıyorsanız false yapın
static constexpr bool BUZZER_ACTIVE_DC      = false;

// Röle mantığı: Çoğu optokuplörlü 1 kanallı röle kartı Active LOW'dur (false); Active HIGH röle için true yapın.
static constexpr bool RELAY_ACTIVE_HIGH          = true;
static constexpr uint32_t DEFAULT_UNLOCK_MS      = 4000;
static constexpr uint32_t MIN_UNLOCK_MS          = 1000;
static constexpr uint32_t MAX_UNLOCK_MS          = 10000;
static constexpr uint32_t RSSI_CHECK_MS          = 1000;
static constexpr uint32_t AP_STATIONS_LIVE_MS    = 1000;  // Bağlı cihaz varken 1 sn canlı RSSI akışı
static constexpr uint32_t AP_STATIONS_IDLE_MS    = 10000; // Cihaz yokken 10 sn'de bir UART canlılık bildirimi
static constexpr uint32_t PROXIMITY_COOLDOWN_MS  = 5000;
static constexpr uint32_t RFID_COOLDOWN_MS       = 2500;
static constexpr uint32_t ERROR_FLASH_DURATION_MS = 1800;

struct DeviceRule {
  String macAddress;
  int rssiThreshold;
  unsigned long lastTriggeredMs;
  int rssiSamples[3];
  uint8_t sampleCount;
  uint8_t sampleIndex;
  bool seenThisCycle;
  bool insideZone; // Eşiği geçince 1 kez açar; eşiğin altına düşmeden veya kopmadan tekrar açmaz
};

struct RfidRule {
  String cardUid;
  int allowedDaysMask;     // Pazartesi=1, Salı=2, ..., Pazar=64 (127 = Her gün)
  int startMinuteOfDay;    // "08:00" -> 480
  int endMinuteOfDay;      // "10:00" -> 600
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
unsigned long lastApStationsReportMs = 0;
unsigned long lastRfidPollMs  = 0;
unsigned long lastRfidReadMs  = 0;
unsigned long lastUnknownStaLogMs = 0;
unsigned long errorFlashUntilMs = 0;
int lastReportedStationCount = -1;
volatile bool apStationsDirty = false;

bool timeSynced = false;
int64_t syncedEpochUtc = 0;
int32_t tzOffsetMinutes = 180; // Varsayılan Europe/Istanbul (UTC+3)
unsigned long syncedAtMs = 0;

String gatewayUartBuffer;

// Peş peşe gönderilen LOCK_STATE + ACCESS_EVENT paketlerinin 9600 baud (~146 ms/paket) + LoLin v3 TLS
// şifrelemesi sırasında çakışmaması için 350 ms aralıklı non-blocking UART TX kuyruğu
static constexpr uint8_t MAX_TX_QUEUE = 8;
static constexpr uint32_t UART_TX_PACING_MS = 350;
String uartTxQueue[MAX_TX_QUEUE];
uint8_t uartTxHead = 0;
uint8_t uartTxTail = 0;
uint8_t uartTxCount = 0;
unsigned long lastUartTxMs = 0;

void enqueueToGateway(const String& line) {
  if (uartTxCount >= MAX_TX_QUEUE) {
    // En eski mesajı düşürerek kuyruğu tıkama
    uartTxHead = (uartTxHead + 1) % MAX_TX_QUEUE;
    uartTxCount--;
  }
  uartTxQueue[uartTxTail] = line;
  uartTxTail = (uartTxTail + 1) % MAX_TX_QUEUE;
  uartTxCount++;
}

struct PendingAccessEvent {
  uint32_t seq;
  String json;
  unsigned long lastSentMs;
};

static constexpr uint8_t MAX_RELIABLE_EVENTS = 30;
static constexpr uint32_t EVENT_RETRY_MS     = 2500;
PendingAccessEvent reliableQueue[MAX_RELIABLE_EVENTS];
uint8_t reliableHead = 0;
uint8_t reliableTail = 0;
uint8_t reliableCount = 0;
uint32_t nextEventSeq = 1;

void enqueueReliableAccessEvent(const String& json, uint32_t seq) {
  if (reliableCount >= MAX_RELIABLE_EVENTS) {
    reliableHead = (reliableHead + 1) % MAX_RELIABLE_EVENTS;
    reliableCount--;
  }
  reliableQueue[reliableTail] = {seq, json, 0};
  reliableTail = (reliableTail + 1) % MAX_RELIABLE_EVENTS;
  reliableCount++;
  Serial.printf("[LOG-Q] Kuyruğa eklendi (seq=%lu, bekleyen=%u)\n", (unsigned long)seq, reliableCount);
}

void acknowledgeAccessEvent(uint32_t seq) {
  if (reliableCount == 0) return;
  if (reliableQueue[reliableHead].seq == seq) {
    reliableHead = (reliableHead + 1) % MAX_RELIABLE_EVENTS;
    reliableCount--;
    Serial.printf("[LOG-Q] ACK alındı (seq=%lu, kalan=%u)\n", (unsigned long)seq, reliableCount);
  }
}

void processReliableEventQueue() {
  if (reliableCount == 0) return;
  unsigned long now = millis();
  PendingAccessEvent& front = reliableQueue[reliableHead];
  if (front.lastSentMs == 0 || (now - front.lastSentMs) >= EVENT_RETRY_MS) {
    // Normal TX kuyruğu boşken veya sırası geldiğinde gönder
    if (lastUartTxMs == 0 || (now - lastUartTxMs) >= UART_TX_PACING_MS) {
      front.lastSentMs = now;
      lastUartTxMs = now;
      Serial2.println(front.json);
      Serial.printf("[LOCK->GW][SEQ=%lu] %s\n", (unsigned long)front.seq, front.json.c_str());
    }
  }
}

void processGatewayTxQueue() {
  if (uartTxCount == 0) return;
  unsigned long now = millis();
  if (lastUartTxMs != 0 && (now - lastUartTxMs) < UART_TX_PACING_MS) {
    return;
  }
  String line = uartTxQueue[uartTxHead];
  uartTxHead = (uartTxHead + 1) % MAX_TX_QUEUE;
  uartTxCount--;
  lastUartTxMs = now;
  Serial2.println(line);
  Serial.printf("[LOCK->GW] %s\n", line.c_str());
}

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

struct BuzzerStep {
  uint16_t freqHz;     // 0 = sessiz
  uint16_t durationMs;
};

static constexpr uint8_t MAX_BUZZER_STEPS = 4;
BuzzerStep buzzerQueue[MAX_BUZZER_STEPS];
uint8_t buzzerStepCount = 0;
uint8_t buzzerStepIndex = 0;
unsigned long buzzerStepStartedMs = 0;
bool buzzerRunning = false;

void setBuzzerOutput(uint16_t freqHz) {
  if (freqHz == 0) {
    noTone(PIN_BUZZER);
    digitalWrite(PIN_BUZZER, LOW);
  } else if (BUZZER_ACTIVE_DC) {
    digitalWrite(PIN_BUZZER, HIGH);
  } else {
    tone(PIN_BUZZER, freqHz);
  }
}

void playBuzzerPattern(const BuzzerStep* steps, uint8_t count) {
  if (count == 0 || count > MAX_BUZZER_STEPS) return;
  for (uint8_t i = 0; i < count; i++) {
    buzzerQueue[i] = steps[i];
  }
  buzzerStepCount = count;
  buzzerStepIndex = 0;
  buzzerStepStartedMs = millis();
  buzzerRunning = true;
  setBuzzerOutput(buzzerQueue[0].freqHz);
}

void playBuzzerBoot() {
  static constexpr BuzzerStep pattern[] = {{2200, 80}};
  playBuzzerPattern(pattern, 1);
}

void playBuzzerGranted() {
  static constexpr BuzzerStep pattern[] = {{2400, 90}, {0, 60}, {3000, 130}};
  playBuzzerPattern(pattern, 3);
}

void playBuzzerDenied() {
  static constexpr BuzzerStep pattern[] = {{750, 480}};
  playBuzzerPattern(pattern, 1);
}

void updateBuzzer() {
  if (!buzzerRunning) return;
  unsigned long now = millis();
  if (now - buzzerStepStartedMs >= buzzerQueue[buzzerStepIndex].durationMs) {
    buzzerStepIndex++;
    if (buzzerStepIndex >= buzzerStepCount) {
      buzzerRunning = false;
      setBuzzerOutput(0);
    } else {
      buzzerStepStartedMs = now;
      setBuzzerOutput(buzzerQueue[buzzerStepIndex].freqHz);
    }
  }
}

void triggerErrorFlash() {
  errorFlashUntilMs = millis() + ERROR_FLASH_DURATION_MS;
  playBuzzerDenied();
}

void setRelay(bool unlock) {
  bool level = RELAY_ACTIVE_HIGH ? unlock : !unlock;
  digitalWrite(PIN_SOLENOID_RELAY, level ? HIGH : LOW);
}

// NodeMCU-32 Dahili Mavi LED (GPIO2, Aktif HIGH) Durum & Hata Kodları (Non-blocking):
// - Sabit Yanık                : Kilit AÇIK (UNLOCKED — Röle aktif)
// - 4 hızlı flaş (1.8 sn)      : ERR_DENIED / JSON_ERR (Yetkisiz erişim veya bozuk UART JSON)
// - 2 kısa flaş + duraklama    : ERR_NO_TIME  (TIME_SYNC alınmadı / gateway UART kontrol et)
// - 3 kısa flaş + duraklama    : ERR_NO_RULES (Yetkili cihaz/RFID kuralı yok)
// - 1 kısa flaş / 2 sn         : OK           (Kilitli, saat ve kurallar hazır)
void updateStatusLed() {
  if (isUnlocked) {
    digitalWrite(PIN_STATUS_LED, HIGH);
    return;
  }

  unsigned long now = millis();
  if (now < errorFlashUntilMs) {
    digitalWrite(PIN_STATUS_LED, ((now / 110) % 2) == 0 ? HIGH : LOW);
    return;
  }

  int blinkCount = 1; // OK
  if (!timeSynced) {
    blinkCount = 2;   // ERR_NO_TIME
  } else if (authorizedDevices.empty() && authorizedRfidCards.empty()) {
    blinkCount = 3;   // ERR_NO_RULES
  }

  unsigned long phase = now % 2000;
  bool on = false;
  for (int i = 0; i < blinkCount; i++) {
    unsigned long start = static_cast<unsigned long>(i) * 280;
    if (phase >= start && phase < start + 120) {
      on = true;
      break;
    }
  }
  digitalWrite(PIN_STATUS_LED, on ? HIGH : LOW);
}

void sendToGateway(const JsonDocument& doc) {
  String out;
  serializeJson(doc, out);
  enqueueToGateway(out);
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
  uint32_t seq = nextEventSeq++;
  JsonDocument doc;
  doc["type"] = "ACCESS_EVENT";
  doc["seq"] = seq;
  doc["source"] = "esp-lock-01";
  JsonObject payload = doc["payload"].to<JsonObject>();
  payload["method"] = method;
  payload["identifier"] = identifier;
  if (hasRssi) {
    payload["rssi"] = rssi;
  }
  payload["granted"] = granted;
  payload["reason"] = reason;

  String out;
  serializeJson(doc, out);
  enqueueReliableAccessEvent(out, seq);
}

void publishApStations() {
  wifi_sta_list_t staList;
  if (esp_wifi_ap_get_sta_list(&staList) != ESP_OK) {
    return;
  }

  JsonDocument doc;
  doc["type"] = "AP_STATIONS";
  doc["source"] = "esp-lock-01";
  JsonArray stations = doc["payload"]["stations"].to<JsonArray>();

  for (int i = 0; i < staList.num; i++) {
    const wifi_sta_info_t& sta = staList.sta[i];
    char macStr[18];
    snprintf(macStr, sizeof(macStr), "%02X:%02X:%02X:%02X:%02X:%02X",
             sta.mac[0], sta.mac[1], sta.mac[2], sta.mac[3], sta.mac[4], sta.mac[5]);

    JsonObject item = stations.add<JsonObject>();
    item["macAddress"] = macStr;
    item["rssi"] = sta.rssi;
  }

  lastReportedStationCount = staList.num;
  lastApStationsReportMs = millis();
  apStationsDirty = false;
  sendToGateway(doc);
}

void triggerUnlock(const char* reason, uint32_t durationMs = DEFAULT_UNLOCK_MS) {
  if (durationMs < MIN_UNLOCK_MS) durationMs = MIN_UNLOCK_MS;
  if (durationMs > MAX_UNLOCK_MS) durationMs = MAX_UNLOCK_MS;

  isUnlocked = true;
  unlockStartedMs = millis();
  currentUnlockDurationMs = durationMs;
  setRelay(true);
  playBuzzerGranted();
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
      rule.rssiSamples[0] = -100;
      rule.rssiSamples[1] = -100;
      rule.rssiSamples[2] = -100;
      rule.sampleCount = 0;
      rule.sampleIndex = 0;
      rule.seenThisCycle = false;
      rule.insideZone = false;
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
    publishLockState(isUnlocked, "RULES_SYNCED");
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

  for (auto& dev : authorizedDevices) {
    dev.seenThisCycle = false;
  }

  unsigned long now = millis();
  for (int i = 0; i < staList.num; i++) {
    const wifi_sta_info_t& sta = staList.sta[i];
    char macStr[18];
    snprintf(macStr, sizeof(macStr), "%02X:%02X:%02X:%02X:%02X:%02X",
             sta.mac[0], sta.mac[1], sta.mac[2], sta.mac[3], sta.mac[4], sta.mac[5]);

    bool matchedAuthorized = false;
    for (auto& dev : authorizedDevices) {
      if (dev.macAddress.equalsIgnoreCase(macStr)) {
        matchedAuthorized = true;
        dev.seenThisCycle = true;
        dev.rssiSamples[dev.sampleIndex] = sta.rssi;
        dev.sampleIndex = (dev.sampleIndex + 1) % 3;
        if (dev.sampleCount < 3) dev.sampleCount++;

        int sum = 0;
        for (uint8_t s = 0; s < dev.sampleCount; s++) {
          sum += dev.rssiSamples[s];
        }
        int avgRssi = sum / dev.sampleCount;

        Serial.printf("[AP] Yetkili: %s | RSSI: %d dBm | Ort(%u): %d dBm | Eşik: %d dBm | Bölge: %s\n",
                      macStr, sta.rssi, dev.sampleCount, avgRssi, dev.rssiThreshold,
                      dev.insideZone ? "ICERIDE" : "DISARIDA");

        if (dev.sampleCount >= 2) {
          if (!dev.insideZone && avgRssi >= dev.rssiThreshold &&
              (dev.lastTriggeredMs == 0 || now - dev.lastTriggeredMs >= PROXIMITY_COOLDOWN_MS)) {
            dev.insideZone = true;
            dev.lastTriggeredMs = now;
            triggerUnlock("WIFI_PROXIMITY", DEFAULT_UNLOCK_MS);
            publishAccessEvent("WIFI_PROXIMITY", macStr, true, "AUTHORIZED_PROXIMITY", avgRssi, true);
          } else if (dev.insideZone && avgRssi < dev.rssiThreshold) {
            dev.insideZone = false;
            Serial.printf("[AP] Yetkili cihaz eşiğin altına düştü (%s), yeniden tetiklemeye hazır.\n", macStr);
          }
        }
        break;
      }
    }
    if (!matchedAuthorized) {
      Serial.printf("[AP] İstasyon: %s | RSSI: %d dBm (kayıtsız)\n", macStr, sta.rssi);
      if (lastUnknownStaLogMs == 0 || now - lastUnknownStaLogMs >= PROXIMITY_COOLDOWN_MS) {
        lastUnknownStaLogMs = now;
        publishAccessEvent("WIFI_PROXIMITY", macStr, false, "UNREGISTERED_DEVICE", sta.rssi, true);
      }
    }
  }

  // Bağlantısı kopan yetkili cihazın eski RSSI örneklerini ve bölge kilidini sıfırla
  for (auto& dev : authorizedDevices) {
    if (!dev.seenThisCycle) {
      dev.sampleCount = 0;
      dev.sampleIndex = 0;
      dev.insideZone = false;
    }
  }
}

void checkRfidReader() {
  unsigned long now = millis();
  if (now - lastRfidPollMs < 200) {
    return;
  }
  lastRfidPollMs = now;
  if (now - lastRfidReadMs < RFID_COOLDOWN_MS) {
    return;
  }
  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) {
    return;
  }

  lastRfidReadMs = now;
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
    triggerErrorFlash();
    publishAccessEvent("RFID", uidStr, false, "CARD_NOT_REGISTERED");
    return;
  }

  if (!timeSynced) {
    triggerErrorFlash();
    publishAccessEvent("RFID", uidStr, false, "REASON_TIME_UNSYNCED");
    return;
  }

  int64_t nowUtc = getCurrentEpochUtc();
  if (matched->expiresEpochUtc > 0 && nowUtc > matched->expiresEpochUtc) {
    triggerErrorFlash();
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
  bool timeAllowed = (matched->startMinuteOfDay <= matched->endMinuteOfDay)
      ? (minuteOfDay >= matched->startMinuteOfDay && minuteOfDay <= matched->endMinuteOfDay)
      : (minuteOfDay >= matched->startMinuteOfDay || minuteOfDay <= matched->endMinuteOfDay);

  if (!dayAllowed || !timeAllowed) {
    triggerErrorFlash();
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
    triggerErrorFlash();
    return;
  }

  const char* type = doc["type"] | "";
  JsonObjectConst payload = doc["payload"].as<JsonObjectConst>();

  if (strcmp(type, "EVENT_ACK") == 0) {
    uint32_t seq = doc["seq"] | 0UL;
    if (seq > 0) {
      acknowledgeAccessEvent(seq);
    }
  } else if (strcmp(type, "UNLOCK_CMD") == 0) {
    uint32_t durationMs = payload["durationMs"] | DEFAULT_UNLOCK_MS;
    const char* reason = payload["reason"] | "REMOTE_UNLOCK";
    triggerUnlock(reason, durationMs);
  } else if (strcmp(type, "LOCK_CMD") == 0) {
    triggerLock("REMOTE_LOCK");
  } else if (strcmp(type, "SYNC_RULES") == 0) {
    if (!payload.isNull()) {
      applyRulesFromJsonObject(payload, true);
    }
  } else if (strcmp(type, "GET_AP_STATIONS") == 0) {
    publishApStations();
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
  // Güvenli açılış: Röleyi, buzzer'ı ve LED'i kapalı konumda başlat
  setRelay(false);
  pinMode(PIN_SOLENOID_RELAY, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
  pinMode(PIN_STATUS_LED, OUTPUT);
  digitalWrite(PIN_STATUS_LED, LOW);
  setRelay(false);

  Serial.begin(115200);
  Serial2.setRxBufferSize(2048); // Uzun SYNC_RULES JSON paketlerinde RX taşmasını önle
  Serial2.begin(GATEWAY_UART_BAUD, SERIAL_8N1, PIN_UART_RX2, PIN_UART_TX2);
  Serial.println(F("\n[Wi-Fi.Lock] esp-lock (ESP32-WROOM-32U) başlatılıyor..."));

  loadRulesFromNvs();

  SPI.begin();
  rfid.PCD_Init();
  byte rfidVer = rfid.PCD_ReadRegister(rfid.VersionReg);
  if (rfidVer == 0x00 || rfidVer == 0xFF) {
    Serial.printf("[RFID] UYARI: MFRC522 algılanamadı (VersionReg=0x%02X) - SPI kablolarını ve 3.3V'u kontrol edin!\n", rfidVer);
  } else {
    Serial.printf("[RFID] MFRC522 hazır (VersionReg=0x%02X)\n", rfidVer);
  }

  WiFi.mode(WIFI_AP);
  WiFi.setSleep(false);
  WiFi.onEvent([](WiFiEvent_t event, WiFiEventInfo_t info) {
    if (event == ARDUINO_EVENT_WIFI_AP_STACONNECTED) {
      Serial.println(F("[AP] Yeni bir cihaz hotspot'a bağlandı!"));
      apStationsDirty = true;
    } else if (event == ARDUINO_EVENT_WIFI_AP_STADISCONNECTED) {
      Serial.println(F("[AP] Bir cihaz hotspot'tan ayrıldı."));
      apStationsDirty = true;
    } else if (event == ARDUINO_EVENT_WIFI_AP_STAIPASSIGNED) {
      Serial.println(F("[AP] Bağlanan cihaza IP atandı!"));
      apStationsDirty = true;
    }
  });
  bool apOk = WiFi.softAP(AP_SSID, AP_PASSWORD, 6, 0, 4);
  esp_wifi_set_ps(WIFI_PS_NONE);
  esp_wifi_set_protocol(WIFI_IF_AP, WIFI_PROTOCOL_11B | WIFI_PROTOCOL_11G | WIFI_PROTOCOL_11N);
  esp_wifi_set_bandwidth(WIFI_IF_AP, WIFI_BW_HT20);
  esp_wifi_set_inactive_time(WIFI_IF_AP, 10); // Uzak mesafede kararlılık + ağdan düşen cihazı ~10 sn'de temizle
  WiFi.setTxPower(WIFI_POWER_19_5dBm);
  wifi_config_t apCfg;
  esp_wifi_get_config(WIFI_IF_AP, &apCfg);
  Serial.printf("[AP] Hotspot %s | SSID: '%s' | Kanal: %d | TX: 19.5dBm (MAX) | IP: %s\n",
                apOk ? "aktif" : "hatalı",
                reinterpret_cast<const char*>(apCfg.ap.ssid),
                apCfg.ap.channel,
                WiFi.softAPIP().toString().c_str());

  publishLockState(false, "BOOT");
  publishApStations();
  playBuzzerBoot();
}

void loop() {
  handleAutoRelock();
  handleGatewayUart();
  processReliableEventQueue();
  processGatewayTxQueue();
  checkRfidReader();
  updateStatusLed();
  updateBuzzer();

  unsigned long now = millis();
  if (now - lastRssiCheckMs >= RSSI_CHECK_MS) {
    lastRssiCheckMs = now;
    checkConnectedStationsProximity();
  }

  int currentStaCount = WiFi.softAPgetStationNum();
  uint32_t reportInterval = (currentStaCount > 0) ? AP_STATIONS_LIVE_MS : AP_STATIONS_IDLE_MS;
  if (apStationsDirty ||
      currentStaCount != lastReportedStationCount ||
      (now - lastApStationsReportMs >= reportInterval)) {
    publishApStations();
  }
}
