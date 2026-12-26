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

void onWebSocketEvent(WStype_t type, uint8_t* payload, size_t length) {
  switch (type) {
    case WStype_DISCONNECTED:
      Serial.println(F("[WS] Bağlantı kesildi"));
      digitalWrite(PIN_STATUS_LED, HIGH);
      break;
    case WStype_CONNECTED:
      Serial.printf("[WS] Bağlandı: %s\n", payload);
      digitalWrite(PIN_STATUS_LED, LOW);
      sendHeartbeat();
      break;
    case WStype_TEXT: {
      // Bulut API'den gelen JSON komutu doğrudan esp-lock'a (satır sonu ile) ilet
      Serial.printf("[WS->LOCK] %.*s\n", (int)length, payload);
      lockSerial.write(payload, length);
      lockSerial.write('\n');
      break;
    }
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
  digitalWrite(PIN_STATUS_LED, HIGH); // Başlangıçta sönük (Aktif LOW)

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
    Serial.printf("[WiFi] Bağlandı, IP: %s\n", WiFi.localIP().toString().c_str());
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
