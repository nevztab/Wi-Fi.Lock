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
static constexpr uint32_t LOCK_UART_BAUD = 9600;

// GatewayWatchdogService 22 sn sessiz kalan gateway'i düşürür -> 8 sn heartbeat + WS ping/pong
static constexpr uint32_t HEARTBEAT_INTERVAL_MS = 8000;
static constexpr uint32_t LOCK_UART_TIMEOUT_MS  = 18000;
static constexpr uint32_t TEST_LED_OVERRIDE_MS  = 30000;

SoftwareSerial lockSerial(PIN_LOCK_RX, PIN_LOCK_TX);
WebSocketsClient webSocket;

String uartBuffer;
String cachedTimeSyncJson;
String cachedSyncRulesJson;
unsigned long lastHeartbeatMs = 0;
uint32_t lastAckedEventSeq = 0;

// İnternet / WebSocket koptuğunda esp-lock'tan gelen ACCESS_EVENT ve LOCK_STATE olaylarını saklayan çevrimdışı kuyruk
static constexpr uint8_t MAX_OFFLINE_EVENTS = 15;
static constexpr uint32_t OFFLINE_FLUSH_INTERVAL_MS = 120;
String offlineQueue[MAX_OFFLINE_EVENTS];
uint8_t offlineHead = 0;
uint8_t offlineTail = 0;
uint8_t offlineCount = 0;
unsigned long lastOfflineFlushMs = 0;

void enqueueOfflineEvent(const String& jsonLine) {
  // Yalnızca gerçek giriş loglarını ve kilit durumlarını çevrimdışı sakla (periyodik AP_STATIONS kuyruğu doldurmasın)
  if (jsonLine.indexOf("\"ACCESS_EVENT\"") < 0 && jsonLine.indexOf("\"LOCK_STATE\"") < 0) {
    return;
  }
  if (offlineCount >= MAX_OFFLINE_EVENTS) {
    offlineHead = (offlineHead + 1) % MAX_OFFLINE_EVENTS;
    offlineCount--;
  }
  offlineQueue[offlineTail] = jsonLine;
  offlineTail = (offlineTail + 1) % MAX_OFFLINE_EVENTS;
  offlineCount++;
  Serial.printf("[OFFLINE] Önbelleğe alındı (toplam: %u)\n", offlineCount);
}

void processOfflineFlush() {
  if (offlineCount == 0 || !webSocket.isConnected()) return;
  unsigned long now = millis();
  if (lastOfflineFlushMs != 0 && (now - lastOfflineFlushMs) < OFFLINE_FLUSH_INTERVAL_MS) {
    return;
  }
  String line = offlineQueue[offlineHead];
  offlineHead = (offlineHead + 1) % MAX_OFFLINE_EVENTS;
  offlineCount--;
  lastOfflineFlushMs = now;
  webSocket.sendTXT(line);
  Serial.printf("[OFFLINE->WS] Gönderildi (kalan: %u) %s\n", offlineCount, line.c_str());
}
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

bool isValidJsonMessage(const String& line) {
  if (line.length() < 2 || line[0] != '{' || line[line.length() - 1] != '}') {
    return false;
  }
  JsonDocument checkDoc;
  return deserializeJson(checkDoc, line) == DeserializationError::Ok;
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
    } else if (strcmp(type, "TIME_SYNC") == 0) {
      cachedTimeSyncJson = "";
      cachedTimeSyncJson.concat(reinterpret_cast<const char*>(payload), length);
    } else if (strcmp(type, "SYNC_RULES") == 0) {
      String incoming;
      incoming.concat(reinterpret_cast<const char*>(payload), length);
      if (incoming == cachedSyncRulesJson) {
        Serial.println(F("[WS->LOCK] SYNC_RULES değişmedi, UART tekrar gönderimi atlandı."));
        return;
      }
      cachedSyncRulesJson = incoming;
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

void sendEventAckToLock(uint32_t seq) {
  char buf[48];
  int len = snprintf(buf, sizeof(buf), "{\"type\":\"EVENT_ACK\",\"seq\":%lu}", (unsigned long)seq);
  if (len > 0) {
    forwardToLockUart(reinterpret_cast<const uint8_t*>(buf), static_cast<size_t>(len));
    Serial.printf("[GW->LOCK] EVENT_ACK seq=%lu\n", (unsigned long)seq);
  }
}

void handleLockUart() {
  while (lockSerial.available()) {
    uint8_t raw = static_cast<uint8_t>(lockSerial.read());
    if (raw == '\n') {
      uartBuffer.trim();
      if (uartBuffer.length() > 0) {
        JsonDocument parsed;
        if (uartBuffer.length() < 2 || uartBuffer[0] != '{' ||
            uartBuffer[uartBuffer.length() - 1] != '}' ||
            deserializeJson(parsed, uartBuffer) != DeserializationError::Ok) {
          Serial.printf("[UART-DROP] Bozuk/yarım satır atlandı: %s\n", uartBuffer.c_str());
        } else {
          lockEverSeen = true;
          lastLockRxMs = millis();

          const char* msgType = parsed["type"] | "";
          uint32_t seq = parsed["seq"] | 0UL;

          if (strcmp(msgType, "ACCESS_EVENT") == 0 && seq > 0) {
            // Daha önce ACK'lanan tekrar mesajıysa API'ye çift gönderme, sadece ACK yenile
            if (seq <= lastAckedEventSeq) {
              sendEventAckToLock(seq);
            } else if (webSocket.isConnected() && webSocket.sendTXT(uartBuffer)) {
              lastAckedEventSeq = seq;
              Serial.printf("[LOCK->WS][ACK] %s\n", uartBuffer.c_str());
              sendEventAckToLock(seq);
            } else {
              // Çevrimdışı veya gönderim başarısız -> ACK gönderme, esp-lock kuyrukta tutacak!
              Serial.printf("[LOCK->WS][BEKLIYOR] WS kapalı, esp-lock seq=%lu tutacak\n", (unsigned long)seq);
            }
          } else {
            Serial.printf("[LOCK->WS] %s\n", uartBuffer.c_str());
            bool sent = webSocket.isConnected() && webSocket.sendTXT(uartBuffer);
            if (!sent) {
              enqueueOfflineEvent(uartBuffer);
            }
          }

          // esp-lock yeniden başladıysa (BOOT), seq sayacını sıfırla ve önbellekteki TIME_SYNC/SYNC_RULES'ı gönder
          if (uartBuffer.indexOf("\"reason\":\"BOOT\"") >= 0) {
            lastAckedEventSeq = 0;
            if (cachedTimeSyncJson.length() > 0) {
              delay(40);
              forwardToLockUart(reinterpret_cast<const uint8_t*>(cachedTimeSyncJson.c_str()), cachedTimeSyncJson.length());
            }
            if (cachedSyncRulesJson.length() > 0) {
              delay(80);
              forwardToLockUart(reinterpret_cast<const uint8_t*>(cachedSyncRulesJson.c_str()), cachedSyncRulesJson.length());
            }
          }
        }
      }
      uartBuffer = "";
    } else if (raw >= 0x20 && raw <= 0x7E && uartBuffer.length() < 1536) {
      // Yalnızca geçerli ASCII karakterleri kabul et (bozuk UTF-8 byte'ları WebSocket'i asla düşürmez)
      uartBuffer += static_cast<char>(raw);
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_STATUS_LED, OUTPUT);
  writePhysicalLed(false);

  // 256 B RX + 256 B ISR tamponu: BearSSL TLS için yeterli heap bırakır, 150 ms TX pacing ile hiç taşmaz
  lockSerial.begin(LOCK_UART_BAUD, SWSERIAL_8N1, PIN_LOCK_RX, PIN_LOCK_TX, false, 256, 256);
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

#if WS_USE_SSL
  webSocket.beginSSL(WS_HOST, WS_PORT, WS_PATH);
#else
  webSocket.begin(WS_HOST, WS_PORT, WS_PATH);
#endif
}

void loop() {
  webSocket.loop();
  handleLockUart();
  processOfflineFlush();
  updateStatusLed();

  unsigned long now = millis();
  if (webSocket.isConnected() && now - lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS) {
    lastHeartbeatMs = now;
    sendHeartbeat();
  }
}
