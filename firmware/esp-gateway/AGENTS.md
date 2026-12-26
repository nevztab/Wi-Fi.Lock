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
- **Protokol Dayanıklılığı:** `esp-lock` ile haberleşmede satır sonu (`\n`) ile ayrılmış JSON mesajları kullan (baud: `9600` — ESP8266 `SoftwareSerial` için en kararlı hız); bozuk UTF-8 / yarım JSON satırları `isValidJsonMessage()` ile elenir, WebSocket'e asla bozuk frame gönderilmez.
- **Derleme Kontrolü:** Değişiklik sonrası `pio run` ile derlemenin geçtiğini doğrula.

---

## 5. Mevcut Durum & Son Değişiklikler

- **Durum:** Gerçek zamanlı WSS + `GatewayWatchdogService` uyumlu (8 sn heartbeat + WS ping/pong), 1024 B `SoftwareSerial` RX + kayıpsız parçalı UART `SYNC_RULES` iletimi, `BOOT` anında `TIME_SYNC`/`SYNC_RULES` otomatik geri gönderimi, 25 olaylık çevrimdışı (offline) önbellek kuyruğu (`ACCESS_EVENT`/`LOCK_STATE`) ve GPIO2 LED hata kodları eklendi.
- **LoLin v3 Dahili LED (`GPIO 2`, Aktif LOW) Durum / Hata Kodları:**
  - **Hızlı sürekli flaş (150 ms):** `ERR_WIFI` — Wi-Fi bağlı değil.
  - **2 kısa flaş / 2 sn:** `ERR_WS` — Wi-Fi var, Bulut WebSocket bağlı değil.
  - **3 kısa flaş / 2 sn:** `ERR_UART` — Bulut WS bağlı ama `esp-lock`'tan 18 sn'dir UART verisi gelmiyor.
  - **1 kısa flaş / 2 sn:** `OK` — Wi-Fi + Bulut WS + `esp-lock` UART tümü sağlıklı.
  - **Sabit Yanık (30 sn):** `TEST_LED_CMD` manuel test modu aktif.
- **Son Güncelleme (2026-12-26):** Gerçek zamanlı akış, parçalı UART gönderimi ve LED hata kodları eklendi.
