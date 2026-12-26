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
static constexpr uint32_t HEARTBEAT_INTERVAL_MS = 15000;

SoftwareSerial lockSerial(PIN_LOCK_RX, PIN_LOCK_TX);
WebSocketsClient webSocket;

String uartBuffer;
unsigned long lastHeartbeatMs = 0;
bool testLedOn = false;

void applyLedState(bool on) {
  testLedOn = on;
  // LoLin v3 dahili LED (GPIO2) aktif LOW: LOW = yanık, HIGH = sönük
  digitalWrite(PIN_STATUS_LED, testLedOn ? LOW : HIGH);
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

  String out;
  serializeJson(doc, out);
  webSocket.sendTXT(out);
}

void handleIncomingWsText(uint8_t* payload, size_t length) {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, payload, length);
  if (!err) {
    const char* type = doc["type"] | "";
    if (strcmp(type, "TEST_LED_CMD") == 0) {
      bool targetOn = doc["payload"]["on"] | false;
      applyLedState(targetOn);
      Serial.printf("[WS->LED] TEST_LED_CMD -> %s\n", testLedOn ? "ON" : "OFF");
      sendTestLedState();
      return;
    }
  }

  // Diğer tüm komutları (UNLOCK_CMD, SYNC_RULES, TIME_SYNC vb.) esp-lock'a UART ile aktar
  Serial.printf("[WS->LOCK] %.*s\n", (int)length, payload);
  lockSerial.write(payload, length);
  lockSerial.write('\n');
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
        Serial.printf("[LOCK->WS] %s\n", uartBuffer.c_str());
        if (webSocket.isConnected()) {
          webSocket.sendTXT(uartBuffer);
        }
      }
      uartBuffer = "";
    } else if (uartBuffer.length() < 1024) {
      uartBuffer += c;
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_STATUS_LED, OUTPUT);
  applyLedState(false); // Başlangıçta sönük (Aktif LOW)

  lockSerial.begin(LOCK_UART_BAUD);
  Serial.println(F("\n[Wi-Fi.Lock] esp-gateway (LoLin v3) başlatılıyor..."));

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print(F("[WiFi] Bağlanıyor"));
  unsigned long startMs = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startMs < 15000) {
    delay(250);
    Serial.print('.');
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("[WiFi] Bağlandı, IP: %s | FreeHeap: %u\n",
                  WiFi.localIP().toString().c_str(), ESP.getFreeHeap());
    IPAddress resolvedIp;
    if (WiFi.hostByName(WS_HOST, resolvedIp)) {
      Serial.printf("[DNS] %s -> %s\n", WS_HOST, resolvedIp.toString().c_str());
    } else {
      Serial.printf("[DNS] %s çözümlenemedi!\n", WS_HOST);
    }
#if WS_USE_SSL
    BearSSL::WiFiClientSecure probe;
    probe.setInsecure();
    if (probe.connect(WS_HOST, WS_PORT)) {
      Serial.println(F("[TLS] Probe bağlantısı başarılı!"));
      probe.stop();
    } else {
      char errBuf[128];
      int errCode = probe.getLastSSLError(errBuf, sizeof(errBuf));
      Serial.printf("[TLS] Probe başarısız (code=%d): %s\n", errCode, errBuf);
    }
#endif
  } else {
    Serial.println(F("[WiFi] İlk bağlantıda zaman aşımı, arka planda denenecek."));
  }

  String extraHeaders = String("X-Device-Id: ") + DEVICE_ID + "\r\nX-Device-Token: " + DEVICE_TOKEN;
  webSocket.setExtraHeaders(extraHeaders.c_str());
  webSocket.onEvent(onWebSocketEvent);
  webSocket.setReconnectInterval(5000);

#if WS_USE_SSL
  webSocket.beginSSL(WS_HOST, WS_PORT, WS_PATH);
#else
  webSocket.begin(WS_HOST, WS_PORT, WS_PATH);
#endif
}

void loop() {
  webSocket.loop();
  handleLockUart();

  unsigned long now = millis();
  if (webSocket.isConnected() && now - lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS) {
    lastHeartbeatMs = now;
    sendHeartbeat();
  }
}
