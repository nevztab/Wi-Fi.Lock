#include <Arduino.h>
#include <WiFi.h>
#include <esp_wifi.h>
#include <SPI.h>
#include <MFRC522.h>
#include <ArduinoJson.h>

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
static constexpr uint8_t PIN_RFID_SS        = 5;
static constexpr uint8_t PIN_RFID_RST       = 22;
static constexpr uint8_t PIN_UART_RX2       = 16; // LoLin D6 (TX) -> ESP32 RX2
static constexpr uint8_t PIN_UART_TX2       = 17; // LoLin D5 (RX) <- ESP32 TX2
static constexpr uint32_t GATEWAY_UART_BAUD = 19200;

// Röle mantığı (kullandığınız röle kartına göre true/false ayarlayın)
static constexpr bool RELAY_ACTIVE_HIGH     = true;
static constexpr uint32_t UNLOCK_DURATION_MS = 4000;
static constexpr uint32_t RSSI_CHECK_MS      = 1000;
static constexpr uint32_t RFID_COOLDOWN_MS   = 2500;

MFRC522 rfid(PIN_RFID_SS, PIN_RFID_RST);

bool isUnlocked = false;
unsigned long unlockStartedMs = 0;
unsigned long lastRssiCheckMs = 0;
unsigned long lastRfidReadMs  = 0;
String gatewayUartBuffer;

void setRelay(bool unlock) {
  bool level = RELAY_ACTIVE_HIGH ? unlock : !unlock;
  digitalWrite(PIN_SOLENOID_RELAY, level ? HIGH : LOW);
}

void sendToGateway(const JsonDocument& doc) {
  String out;
  serializeJson(doc, out);
  Serial2.println(out);
  Serial.printf("[LOCK->GW] %s\n", out.c_str());
}

void publishLockState(bool unlocked, const char* reason) {
  JsonDocument doc;
  doc["type"] = "LOCK_STATE";
  doc["source"] = "esp-lock-01";
  JsonObject payload = doc["payload"].to<JsonObject>();
  payload["state"] = unlocked ? "UNLOCKED" : "LOCKED";
  payload["reason"] = reason;
  sendToGateway(doc);
}

void triggerUnlock(const char* reason) {
  isUnlocked = true;
  unlockStartedMs = millis();
  setRelay(true);
  publishLockState(true, reason);
}

void handleAutoRelock() {
  if (isUnlocked && (millis() - unlockStartedMs >= UNLOCK_DURATION_MS)) {
    isUnlocked = false;
    setRelay(false);
    publishLockState(false, "AUTO_RELOCK");
  }
}

void checkConnectedStationsProximity() {
  wifi_sta_list_t staList;
  if (esp_wifi_ap_get_sta_list(&staList) != ESP_OK) {
    return;
  }

  for (int i = 0; i < staList.num; i++) {
    const wifi_sta_info_t& sta = staList.sta[i];
    char macStr[18];
    snprintf(macStr, sizeof(macStr), "%02X:%02X:%02X:%02X:%02X:%02X",
             sta.mac[0], sta.mac[1], sta.mac[2], sta.mac[3], sta.mac[4], sta.mac[5]);

    Serial.printf("[AP] İstasyon: %s | RSSI: %d dBm\n", macStr, sta.rssi);

    // TODO: Yerel yetkili MAC listesi + moving average + cooldown kontrolü eklenecek.
    if (sta.rssi >= PROXIMITY_RSSI_THRESHOLD) {
      JsonDocument doc;
      doc["type"] = "ACCESS_EVENT";
      doc["source"] = "esp-lock-01";
      JsonObject payload = doc["payload"].to<JsonObject>();
      payload["method"] = "WIFI_PROXIMITY";
      payload["identifier"] = macStr;
      payload["rssi"] = sta.rssi;
      payload["granted"] = false; // Yetki listesi bağlandığında güncellenecek
      payload["reason"] = "PENDING_RULE_CHECK";
      sendToGateway(doc);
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

  // TODO: Yerel RFID + zaman penceresi (TIME_SYNC + SYNC_RULES) kontrolü eklenecek.
  JsonDocument doc;
  doc["type"] = "ACCESS_EVENT";
  doc["source"] = "esp-lock-01";
  JsonObject payload = doc["payload"].to<JsonObject>();
  payload["method"] = "RFID";
  payload["identifier"] = uidStr;
  payload["granted"] = false;
  payload["reason"] = "PENDING_RULE_CHECK";
  sendToGateway(doc);
}

void handleGatewayCommand(const String& rawJson) {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, rawJson);
  if (err) {
    Serial.printf("[GW->LOCK] Geçersiz JSON: %s\n", err.c_str());
    return;
  }

  const char* type = doc["type"] | "";
  if (strcmp(type, "UNLOCK_CMD") == 0) {
    triggerUnlock("REMOTE_CMD");
  } else if (strcmp(type, "SYNC_RULES") == 0) {
    Serial.println(F("[GW->LOCK] SYNC_RULES alındı (NVS kaydı eklenecek)"));
  } else if (strcmp(type, "TIME_SYNC") == 0) {
    Serial.println(F("[GW->LOCK] TIME_SYNC alındı (yerel saat güncellemesi eklenecek)"));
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
    } else if (gatewayUartBuffer.length() < 2048) {
      gatewayUartBuffer += c;
    }
  }
}

void setup() {
  // Güvenli açılış: Röleyi kilitli konumda başlat
  setRelay(false);
  pinMode(PIN_SOLENOID_RELAY, OUTPUT);
  setRelay(false);

  Serial.begin(115200);
  Serial2.begin(GATEWAY_UART_BAUD, SERIAL_8N1, PIN_UART_RX2, PIN_UART_TX2);
  Serial.println(F("\n[Wi-Fi.Lock] esp-lock (NodeMCU-32 v1.3) başlatılıyor..."));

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
