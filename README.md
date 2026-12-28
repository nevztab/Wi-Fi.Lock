# Wi-Fi.Lock — Akıllı Kapı Kilidi & Gerçek Zamanlı Yönetim Sistemi

**Wi-Fi.Lock**, çift mikrodenetleyicili (ESP32 + ESP8266) donanım katmanı, **.NET 10 Minimal API** bulut sunucusu ve **React 19 + TypeScript** gerçek zamanlı yönetim panelinden oluşan uçtan uca akıllı kapı kilidi prototipidir.

---

## Temel Özellikler

- **Yakın Mesafe Wi-Fi ile Otomatik Kilit Açma (SoftAP + RSSI):**
  - Kapı üzerindeki `esp-lock` (ESP32) kendi Wi-Fi Hotspot'unu yayınlar.
  - Bağlı istemcilerin MAC adresi ve 3 örneklik hareketli ortalama (moving average) RSSI sinyal gücü izlenir; yetkili cihaz belirlenen yakınlık eşiğine girdiğinde solenoid kilit otomatik açılır.
  - Web panelindeki **Hotspot'a Bağlı Cihazlar (Canlı)** tablosundan bağlı cihazlar ve anlık RSSI değerleri görülerek tek tıkla yetkilendirme ve saha kalibrasyonu yapılabilir.
- **Zaman Kısıtlı Misafir RFID Kart Erişimi:**
  - MFRC522 (13.56 MHz) RFID kartlar için misafir adı, haftanın günleri (bitmask), yerel saat aralığı (`Europe/Istanbul`, UTC+3) ve opsiyonel bitiş tarihi tanımlanır.
  - Kurallar ESP32 üzerinde **NVS (`Preferences`)** hafızasında önbelleklenir; internet kesilse dahi yerel doğrulama çalışmaya devam eder.
- **Tam Gerçek Zamanlı WebSocket Paneli & PWA Bildirimleri:**
  - Canlı kilit durumu (`LOCKED / UNLOCKED`), ayarlanabilir açık kalma süreli (`1–10 sn`) uzaktan kilit açma, anında kilitleme ve çoklu sekme senkronizasyonu (`RULES_UPDATED`, `ACCESS_EVENT`, `LOCK_STATE`, `AP_STATIONS`, `GATEWAY_STATUS`).
  - Yetkisiz veya saat dışı giriş denemelerinde masaüstü/mobil tarayıcı bildirimleri (**Service Worker + PWA**).
  - Her iki ESP kartının dahili LED hata/durum kodları ve canlı telemetrisi (`RSSI`, `Free Heap`, `UART` canlılığı) için **Hata Kodları & Tanılama** ekranı.
- **Yüksek Güvenilirlik & Fail-Secure Tasarım:**
  - **Fail-Secure Röle:** Solenoid kilit varsayılan olarak kilitli kalır; her açma komutu süre sonunda otomatik tekrar kilitlenir.
  - **Sıfır Log Kaybı (`EVENT_ACK`):** Erişim olayları garantili teslimat kuyruğu ile bulut API'ye aktarılır.
  - **Gateway Watchdog:** 5 saniye periyotlu arka plan servisi, sessiz kalan yarı-açık (zombie) bağlantıları tespit edip tüm panellere anlık çevrimdışı bildirimi yayınlar.

---

## Sistem Mimarisi

```text
+---------------------------+     REST + WebSocket      +---------------------------+
| web/ (React 19 + TS SPA)  | <=======================> | api/ (.NET 10 Minimal API)|
| Cloudflare Pages + PWA    |   (/api, /ws/dashboard)   | Docker + JSON Store       |
+---------------------------+                           +---------------------------+
                                                                      ^
                                                                      | WSS (/ws/device)
                                                                      | X-Device-Token
                                                                      v
+---------------------------+    UART 19200 (JSON)      +---------------------------+
| firmware/esp-lock/        | <=======================> | firmware/esp-gateway/     |
| NodeMCU-32 v1.3 (ESP32)   |   RX2/TX2 (GPIO 16/17)    | LoLin v3 (ESP8266)        |
| - SoftAP + RSSI Kontrol   |   <-> D5/D6 (GPIO 14/12)  | - Wi-Fi STA (İnternet)    |
| - MFRC522 RFID Okuyucu    |                           | - WSS İstemcisi + Bridge  |
| - Solenoid Röle (GPIO 26) |                           | - LED Hata Kodları (GPIO2)|
+---------------------------+                           +---------------------------+
```

---

## Monorepo Yapısı & Teknoloji Yığını

| Dizin | Teknoloji | Sorumluluk |
| :--- | :--- | :--- |
| `api/` | .NET 10 Minimal API (C#), Native WebSockets, Docker | Bulut backend, WebSocket Hub, Gateway Watchdog, REST API, HTTP Basic Auth, kalıcı JSON depo |
| `web/` | React 19, Vite 6, TypeScript, Cloudflare Pages Functions, PWA | Canlı kilit yönetimi, hotspot cihaz keşfi/yetkilendirme, misafir RFID zamanlayıcı, canlı loglar, LED tanılama |
| `firmware/esp-lock/` | PlatformIO, C++ / Arduino, ESP32 (`nodemcu-32s`), MFRC522 | SoftAP hotspot, RSSI hareketli ortalama, RFID zaman penceresi, NVS kural önbelleği, fail-secure röle |
| `firmware/esp-gateway/` | PlatformIO, C++ / Arduino, ESP8266 (`nodemcuv2`) | Wi-Fi STA, WSS bulut istemcisi, kayıpsız parçalı UART köprüsü, LED durum/hata göstergesi |
| `deploy/` & `.github/workflows/` | Docker, Docker Compose, GitHub Actions (GHCR) | `main` branch commit'lerinde otomatik API Docker imajı derleme ve sunucu dağıtımı |
| `presentation/` | HTML / CSS / JS | Proje mimarisini anlatan 7 slaytlık interaktif web sunumu |

---

## WebSocket Protokol Özeti

Tüm bileşenler ortak JSON zarfı üzerinden haberleşir:

```json
{
  "type": "ACCESS_EVENT",
  "timestamp": "2026-12-26T15:00:00Z",
  "source": "esp-lock-01",
  "payload": {}
}
```

Başlıca mesaj tipleri: `HEARTBEAT`, `GATEWAY_STATUS`, `UNLOCK_CMD`, `LOCK_CMD`, `LOCK_STATE`, `ACCESS_EVENT`, `EVENT_ACK`, `SYNC_RULES`, `RULES_UPDATED`, `TIME_SYNC`, `AP_STATIONS`, `GET_AP_STATIONS`, `LOGS_CLEARED`, `TEST_LED_CMD`, `TEST_LED_STATE`.

---

## Güvenlik & Yapılandırma

Bu repo herkese açık (public) olacak şekilde tasarlanmıştır; hiçbir şifre, token, Wi-Fi bilgisi veya sunucu IP'si kod içinde bulunmaz:

- Tüm modüllerde yalnızca yer tutucu değerler içeren `.env.example` şablonları bulunur; gerçek `.env` dosyaları `.gitignore` ile hariç tutulur.
- **API & Web Koruması:** `.env` (veya Cloudflare Pages Secret) üzerinden okunan sabit-zamanlı (constant-time) **HTTP Basic Auth** (fail-closed) uygulanır.
- **Cihaz Kimlik Doğrulaması:** `/ws/device` WebSocket ucu `X-Device-Id` ve `X-Device-Token` başlıklarıyla doğrulanır.

---

## Yerel Kurulum

### 1. Backend API (`api/`)
```bash
cp api/.env.example api/.env
# api/.env içindeki BASIC_AUTH_USER, BASIC_AUTH_PASSWORD ve DEVICE_AUTH_TOKEN alanlarını doldurun
dotnet run --project api/WiFiLock.Api.csproj
```

### 2. Web Paneli (`web/`)
```bash
cp web/.env.example web/.env
# web/.env içindeki BASIC_AUTH_USER ve BASIC_AUTH_PASSWORD alanlarını doldurun
cd web && npm install && npm run dev
```

### 3. Firmware (`firmware/esp-gateway/` & `firmware/esp-lock/`)
```bash
# İlgili klasörde .env.example dosyasını .env olarak kopyalayıp doldurun
cd firmware/esp-gateway && pio run -t upload
cd firmware/esp-lock && pio run -t upload
```

---

## Dokümantasyon

Modül bazlı detaylı teknik dokümantasyon ve ilerleme günlüğü için:
- [AGENTS.md](./AGENTS.md) — Genel mimari, Git akışı ve protokol standartları
- [PROGRESS.md](./PROGRESS.md) — Aşama takibi ve değişiklik günlüğü
- Alt proje rehberleri: [api/AGENTS.md](./api/AGENTS.md) · [web/AGENTS.md](./web/AGENTS.md) · [firmware/esp-gateway/AGENTS.md](./firmware/esp-gateway/AGENTS.md) · [firmware/esp-lock/AGENTS.md](./firmware/esp-lock/AGENTS.md)
