#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <SoftwareSerial.h>
#include <WebSocketsClient.h>
#include <ArduinoJson.h>

// Tüm gizli değerler (Wi-Fi, sunucu IP/domain, token) '.env' dosyasından load_env.py ile derleme anında gelir.
// '.env' dosyası .gitignore içindedir — PUBLIC REPO'ya ASLA commit edilmez.
#ifndef WIFI_SSID
  #define WIFI_SSID "EV_WIFI_ADI"
#endif
#ifndef WIFI_PASSWORD
  #define WIFI_PASSWORD "EV_WIFI_SIFRESI"
#endif
#ifndef WS_HOST
  #define WS_HOST "example.com"
#endif
#ifndef WS_PORT
  #define WS_PORT 443
#endif
#ifndef WS_PATH
  #define WS_PATH "/ws/device"
#endif
#ifndef WS_USE_SSL
  #define WS_USE_SSL 1
#endif
#ifndef DEVICE_ID
  #define DEVICE_ID "esp-gateway-01"
#endif
#ifndef DEVICE_TOKEN
  #define DEVICE_TOKEN "DEGISTIR_GIZLI_CIHAZ_TOKEN"
#endif

// LoLin v3 (ESP8266) <-> NodeMCU-32 v1.3 (ESP32) UART pinleri
// LoLin D6 (GPIO12) TX -> NodeMCU-32 RX2 (GPIO16)
// LoLin D5 (GPIO14) RX -> NodeMCU-32 TX2 (GPIO17)
static constexpr uint8_t PIN_LOCK_RX = 14; // D5
static constexpr uint8_t PIN_LOCK_TX = 12; // D6
static constexpr uint8_t PIN_STATUS_LED = LED_BUILTIN; // GPIO2 (Aktif LOW)
static constexpr uint32_t LOCK_UART_BAUD = 19200;

// GatewayWatchdogService 22 sn sessiz kalan gateway'i düşürür -> 8 sn heartbeat + WS ping/pong
static constexpr uint32_t HEARTBEAT_INTERVAL_MS = 8000;
static constexpr uint32_t LOCK_UART_TIMEOUT_MS  = 18000;
static constexpr uint32_t TEST_LED_OVERRIDE_MS  = 30000;

SoftwareSerial lockSerial(PIN_LOCK_RX, PIN_LOCK_TX);
WebSocketsClient webSocket;

String uartBuffer;
unsigned long lastHeartbeatMs = 0;
unsigned long lastLockRxMs = 0;
bool lockEverSeen = false;

bool testLedOn = false;
bool testLedOverrideActive = false;
unsigned long testLedOverrideUntilMs = 0;

void writePhysicalLed(bool on) {
  // LoLin v3 dahili LED (GPIO2) aktif LOW: LOW = yanık, HIGH = sönük
  digitalWrite(PIN_STATUS_LED, on ? LOW : HIGH);
}

// Dahili LED Hata & Durum Kodları (Non-blocking):
// - Hızlı sürekli flaş (150ms): ERR_WIFI  (Wi-Fi bağlı değil)
// - 2 kısa flaş + duraklama   : ERR_WS    (Wi-Fi var, Bulut WebSocket bağlı değil)
// - 3 kısa flaş + duraklama   : ERR_UART  (Bulut WS var, esp-lock'tan 18sn'dir UART verisi yok)
// - 1 kısa flaş / 2 sn        : OK        (Wi-Fi + WS + esp-lock tümü sağlıklı)
void updateStatusLed() {
  unsigned long now = millis();
  if (testLedOverrideActive) {
    if (now >= testLedOverrideUntilMs) {
      testLedOverrideActive = false;
    } else {
      writePhysicalLed(testLedOn);
      return;
    }
  }

  if (WiFi.status() != WL_CONNECTED) {
    writePhysicalLed(((now / 150) % 2) == 0);
    return;
  }

  int blinkCount = 1; // OK
  if (!webSocket.isConnected()) {
    blinkCount = 2;   // ERR_WS
  } else if (!lockEverSeen || (now - lastLockRxMs > LOCK_UART_TIMEOUT_MS)) {
    blinkCount = 3;   // ERR_UART
  }

  // 2000 ms döngü: her flaş 120ms açık + 160ms kapalı = 280ms
  unsigned long phase = now % 2000;
  bool on = false;
  for (int i = 0; i < blinkCount; i++) {
    unsigned long start = static_cast<unsigned long>(i) * 280;
    if (phase >= start && phase < start + 120) {
      on = true;
      break;
    }
  }
  writePhysicalLed(on);
}

void sendTestLedState() {
  JsonDocument doc;
  doc["type"] = "TEST_LED_STATE";
  doc["source"] = DEVICE_ID;
  JsonObject payload = doc["payload"].to<JsonObject>();
  payload["on"] = testLedOn;
  payload["confirmedByDevice"] = true;

  String out;
  serializeJson(doc, out);
  webSocket.sendTXT(out);
  Serial.printf("[LED->WS] %s\n", out.c_str());
}

void sendHeartbeat() {
  JsonDocument doc;
  doc["type"] = "HEARTBEAT";
  doc["source"] = DEVICE_ID;
  JsonObject payload = doc["payload"].to<JsonObject>();
  payload["rssi"] = WiFi.RSSI();
  payload["freeHeap"] = ESP.getFreeHeap();
  payload["lockUartAlive"] = lockEverSeen && (millis() - lastLockRxMs <= LOCK_UART_TIMEOUT_MS);

  String out;
  serializeJson(doc, out);
  webSocket.sendTXT(out);
}

// Uzun JSON paketlerinde (SYNC_RULES vb.) ESP8266 SoftwareSerial byte kaybını önlemek için parçalı gönderim
void forwardToLockUart(const uint8_t* data, size_t length) {
  constexpr size_t CHUNK = 32;
  for (size_t offset = 0; offset < length; offset += CHUNK) {
    size_t n = (length - offset < CHUNK) ? (length - offset) : CHUNK;
    lockSerial.write(data + offset, n);
    yield();
    delay(2);
  }
  lockSerial.write('\n');
  yield();
}

void handleIncomingWsText(uint8_t* payload, size_t length) {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, payload, length);
  if (!err) {
    const char* type = doc["type"] | "";
    if (strcmp(type, "TEST_LED_CMD") == 0) {
      testLedOn = doc["payload"]["on"] | false;
      testLedOverrideActive = testLedOn;
      testLedOverrideUntilMs = millis() + TEST_LED_OVERRIDE_MS;
      writePhysicalLed(testLedOn);
      Serial.printf("[WS->LED] TEST_LED_CMD -> %s\n", testLedOn ? "ON" : "OFF");
      sendTestLedState();
      return;
    }
  }

  // Diğer tüm komutları (UNLOCK_CMD, LOCK_CMD, SYNC_RULES, TIME_SYNC, GET_AP_STATIONS) esp-lock'a UART ile aktar
  Serial.printf("[WS->LOCK] (%u B) %.*s\n", (unsigned)length, (int)length, payload);
  forwardToLockUart(payload, length);
}

void onWebSocketEvent(WStype_t type, uint8_t* payload, size_t length) {
  switch (type) {
    case WStype_DISCONNECTED:
      if (payload && length > 0) {
        Serial.printf("[WS] Bağlantı kesildi (%.*s)\n", (int)length, payload);
      } else {
        Serial.println(F("[WS] Bağlantı kesildi (sunucuya erişilemedi / TLS hatası)"));
      }
      break;
    case WStype_ERROR:
      Serial.printf("[WS] Hata: %.*s\n", (int)length, payload);
      break;
    case WStype_CONNECTED:
      Serial.printf("[WS] Bağlandı: %s\n", payload);
      lastHeartbeatMs = millis();
      sendHeartbeat();
      sendTestLedState();
      break;
    case WStype_TEXT:
      handleIncomingWsText(payload, length);
      break;
    default:
      break;
  }
}

void handleLockUart() {
  while (lockSerial.available()) {
    char c = static_cast<char>(lockSerial.read());
    if (c == '\n') {
      uartBuffer.trim();
      if (uartBuffer.length() > 0) {
        lockEverSeen = true;
        lastLockRxMs = millis();
        Serial.printf("[LOCK->WS] %s\n", uartBuffer.c_str());
        if (webSocket.isConnected()) {
          webSocket.sendTXT(uartBuffer);
        }
      }
      uartBuffer = "";
    } else if (uartBuffer.length() < 1536) {
      uartBuffer += c;
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_STATUS_LED, OUTPUT);
  writePhysicalLed(false);

  lockSerial.begin(LOCK_UART_BAUD);
  Serial.println(F("\n[Wi-Fi.Lock] esp-gateway (LoLin v3) başlatılıyor..."));

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.persistent(false);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print(F("[WiFi] Bağlanıyor"));
  unsigned long startMs = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startMs < 15000) {
    updateStatusLed();
    delay(150);
    Serial.print('.');
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("[WiFi] Bağlandı, IP: %s\n", WiFi.localIP().toString().c_str());
  } else {
    Serial.println(F("[WiFi] İlk bağlantıda zaman aşımı, arka planda denenecek."));
  }

  String extraHeaders = String("X-Device-Id: ") + DEVICE_ID + "\r\nX-Device-Token: " + DEVICE_TOKEN;
  webSocket.setExtraHeaders(extraHeaders.c_str());
  webSocket.onEvent(onWebSocketEvent);
  webSocket.setReconnectInterval(3000);
  webSocket.enableHeartbeat(10000, 3000, 2);

#if WS_USE_SSL
  webSocket.beginSSL(WS_HOST, WS_PORT, WS_PATH);
#else
  webSocket.begin(WS_HOST, WS_PORT, WS_PATH);
#endif
}

void loop() {
  webSocket.loop();
  handleLockUart();
  updateStatusLed();

  unsigned long now = millis();
  if (webSocket.isConnected() && now - lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS) {
    lastHeartbeatMs = now;
    sendHeartbeat();
  }
}
