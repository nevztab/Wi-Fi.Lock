# ESP #1 (`esp-gateway`) — AI Ajan Rehberi

> **Önce Oku:** Kök [`AGENTS.md`](../../AGENTS.md) ve [`PROGRESS.md`](../../PROGRESS.md) dosyalarını incele.

---

## 1. Modülün Sorumluluğu

`esp-gateway`, sistemin **internet ve bulut köprüsüdür**. Kapı kilidiyle fiziksel olarak doğrudan ilgilenmez; tüm ağ/WebSocket yükünü üstlenir ve `esp-lock` ile haberleşir.

### Temel Görevler
1. **Wi-Fi Bağlantısı (STA Modu):** Ev/ofis Wi-Fi ağına bağlanır; kopma durumunda otomatik yeniden bağlanma (exponential backoff) uygular.
2. **Bulut WebSocket İstemcisi:** Buluttaki .NET Minimal API sunucusuna WebSocket (`wss://` veya geliştirme ortamında `ws://`) üzerinden kalıcı bağlantı kurar.
   - Cihaz kimlik doğrulama (API Key / Device Token header veya ilk handshake mesajı).
   - Periyodik `HEARTBEAT` gönderimi ve bağlantı kopmasında otomatik reconnect.
3. **ESP-Arası Köprü (`esp-lock` <-> `api`):**
   - `esp-lock`'tan gelen erişim olaylarını (`ACCESS_EVENT`), kilit durum değişikliklerini (`LOCK_STATE`) ve telemetriyi bulut API'ye iletir.
   - Bulut API'den gelen uzaktan kilit açma (`UNLOCK_CMD`), kural/yetki güncellemeleri (`SYNC_RULES`) ve zaman senkronizasyonunu (`TIME_SYNC`) `esp-lock`'a aktarır.
4. **Zaman Senkronizasyonu (NTP / API):** Güncel zaman bilgisini NTP veya bulut API'den alıp `esp-lock`'a düzenli olarak iletir (misafir RFID zaman kuralları için kritik).

---

## 2. Teknik Yığın

- **Araç:** PlatformIO (`platformio.ini`)
- **Platform / Kart:** `espressif8266` — **LoLin v3 (NodeMCU v3, `board = nodemcuv2`)**
- **Framework:** Arduino (C++)
- **Önerilen Kütüphaneler:**
  - `ArduinoJson` (JSON serileştirme/ayrıştırma)
  - `WebSockets` (Links2004/arduinoWebSockets)
  - `EspSoftwareSerial` (ESP8266 <-> ESP32 UART köprüsü; USB Serial debug'ı serbest tutmak için)

---

## 3. Donanım & Pin Eşlemesi (LoLin v3 — ESP8266)

> **Not:** LoLin v3 (3.3V) ile NodeMCU-32 v1.3 (3.3V) doğrudan bağlanabilir; **GND ortak olmalıdır**.

| İşlev | Kart Etiketi | GPIO | Bağlantı / Not |
| :--- | :--- | :--- | :--- |
| `esp-lock` UART TX | D6 | GPIO 12 | NodeMCU-32 `RX2 (GPIO 16)` pinine bağlanır |
| `esp-lock` UART RX | D5 | GPIO 14 | NodeMCU-32 `TX2 (GPIO 17)` pinine bağlanır |
| Ortak Toprak | GND | — | NodeMCU-32 `GND` ile ortak |
| Durum LED'i | D4 (Dahili) | GPIO 2 | Aktif LOW — Wi-Fi / WS bağlantı durumu |

---

## 4. Geliştirme Kuralları

- **Blocking Kod Yazma:** `delay()` yerine `millis()` tabanlı non-blocking zamanlayıcılar kullan; WebSocket `loop()` çağrısı ve ESP8266 watchdog'u kesintiye uğramamalı.
- **RAM Yönetimi (ESP8266):** ESP8266 sınırlı heap'e (~80 KB) sahiptir; `String` parçalanmasından (fragmentation) kaçın, sabit boyutlu buffer ve `JsonDocument` kullan. TLS (`wss://`) kullanılırsa BearSSL bellek bütçesine dikkat et.
- **Sırlar & IP Adresleri (PUBLIC REPO):** Wi-Fi SSID/şifre, bulut sunucu IP/domain ve `DEVICE_TOKEN` yalnızca `firmware/esp-gateway/.env` dosyasında tutulur (`load_env.py` ile derleme anında yüklenir). `.env` dosyası `.gitignore` içindedir ve ASLA commit edilmez; repo'da yalnızca `.env.example` yer alır.
- **Protokol Dayanıklılığı:** `esp-lock` ile haberleşmede satır sonu (`\n`) ile ayrılmış JSON mesajları kullan (baud: `9600` veya `19200` — SoftwareSerial için kararlı hız); bozuk/eksik satırları güvenle düşür ve logla.
- **Derleme Kontrolü:** Değişiklik sonrası `pio run` ile derlemenin geçtiğini doğrula.

---

## 5. Mevcut Durum & Son Değişiklikler

- **Durum:** PlatformIO iskeleti oluşturuldu (`platformio.ini`, `src/main.cpp`, `include/secrets.example.h`). Wi-Fi STA, WebSocket istemcisi (`/ws/device`), `HEARTBEAT` ve `esp-lock` UART köprüsü (`19200` baud, D5/D6) hazır.
- **Sıradaki Adım:** Yerel `.env` oluşturulup `pio run` ile derleme/kart yüklemesi ve `esp-lock` ile UART testleri yapılacak.
- **TODO (Test Protokol Sözleşmesi — `feat/api-web-led-test`):**
  - API `/test/led` üzerinden `esp-gateway`'e aşağıdaki JSON zarfını gönderir:
    `{"type":"TEST_LED_CMD","timestamp":"...","source":"api","payload":{"on":true,"requestedBy":"web-test-panel"}}`
  - `esp-gateway` dahili LED'i (`GPIO 2`, aktif LOW: `on=true` → `LOW`, `on=false` → `HIGH`) güncelleyip şu onayı geri göndermelidir:
    `{"type":"TEST_LED_STATE","source":"esp-gateway-01","payload":{"on":true}}`
- **Son Güncelleme (2026-12-26):** PlatformIO başlangıç kodu eklendi; `TEST_LED_CMD` / `TEST_LED_STATE` protokol notu eklendi.
