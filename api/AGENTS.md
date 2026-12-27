# Backend API (`api`) — AI Ajan Rehberi

> **Önce Oku:** Kök [`AGENTS.md`](../../AGENTS.md) ve [`PROGRESS.md`](../../PROGRESS.md) dosyalarını incele.

---

## 1. Modülün Sorumluluğu

`api/`, bulut sunucuda çalışacak **.NET Minimal API** servisidir. `esp-gateway` ile React `web/` dashboard arasındaki merkezi beyin, veri deposu ve gerçek zamanlı WebSocket hub'ıdır.

### Temel Görevler
1. **WebSocket Hub (Gerçek Zamanlı İletişim):**
   - `/ws/device` — `esp-gateway` bağlantısı (cihaz token doğrulamalı).
   - `/ws/dashboard` — React dashboard istemcileri için canlı durum, log ve uzaktan komut akışı.
   - Bağlantı yönetimi, heartbeat takibi (cihaz çevrimiçi/çevrimdışı durumu) ve mesaj yönlendirme.
2. **REST API Endpoint'leri:**
   - **Kimlik Doğrulama:** Dashboard kullanıcı girişi (JWT veya basit prototip auth).
   - **Yetkili Wi-Fi Cihazları:** Yakın mesafede kapıyı açabilecek cihazların (MAC / cihaz adı / RSSI eşiği / aktiflik) CRUD yönetimi.
   - **Misafir RFID Kartları & Zaman Kuralları:** RFID kart UID tanımlama, misafir adı ve gün/saat aralığı (ör. `Mon-Sun 08:00-10:00`) CRUD yönetimi.
   - **Kilit Komutları:** Uzaktan manuel kilit açma (`POST /api/lock/unlock`).
   - **Erişim Logları:** Kim, ne zaman, hangi yöntemle (Wi-Fi Proximity / RFID / Remote) giriş yaptı veya reddedildi sorgulama.
3. **Kural Senkronizasyonu:**
   - Cihaz listesi veya RFID zaman kuralları değiştiğinde bağlı `esp-gateway` üzerinden `esp-lock`'a otomatik `SYNC_RULES` mesajı gönderir.
   - `esp-gateway` bağlandığında güncel kuralları ve `TIME_SYNC` bilgisini push eder.

---

## 2. Teknik Yığın (Planlanan)

- **Platform:** .NET 8 / .NET 9 Minimal API (C#) *(kurulumda sistemdeki SDK sürümüne göre netleştirilecek)*
- **Veritabanı:** EF Core + SQLite (prototip başlangıcı) veya PostgreSQL (bulut üretim)
- **Gerçek Zamanlı İletişim:** Native ASP.NET Core `WebSockets` (ESP tarafıyla sade JSON protokol uyumu için SignalR yerine saf WebSocket tercih edilir)
- **Dokümantasyon:** OpenAPI / Swagger

---

## 3. Planlanan Dizin Yapısı

```text
api/
├── AGENTS.md
├── WiFiLock.Api.csproj
├── Program.cs
├── Endpoints/          # Minimal API route grupları (Auth, Devices, RfidCards, Schedules, Logs, Lock)
├── WebSockets/         # ConnectionManager, DeviceSocketHandler, DashboardSocketHandler
├── Models/             # Entity ve DTO tanımları
├── Data/               # DbContext ve Migration'lar
└── Services/           # Kural senkronizasyonu, zaman penceresi doğrulama
```

---

## 4. Geliştirme Kuralları

- **Minimal API Düzeni:** Tüm endpoint'leri `Program.cs` içine yığma; `Endpoints/` altında domain bazlı extension metotlarla (`MapDeviceEndpoints`, `MapRfidEndpoints` vb.) grupla.
- **Ortak Sözleşme:** WebSocket JSON zarfı kök `AGENTS.md` içindeki şemaya birebir uymalıdır. Şema değişirse `firmware/esp-gateway/AGENTS.md` ve `web/AGENTS.md` dosyalarını da güncelle.
- **Konfigürasyon, Sırlar & IP Adresleri (PUBLIC REPO):** Tüm gizli anahtarlar (`DEVICE_AUTH_TOKEN`, `JWT_SECRET`), veritabanı bağlantı dizeleri ve sunucu IP/domain bilgileri yalnızca `api/.env` (veya bulut ortam değişkenleri) içinde tutulur; `DotEnvLoader` ile yüklenir. `.env` ve `appsettings.Development.json` ASLA commit edilmez; repo'ya yalnızca sahte değerler içeren `api/.env.example` eklenir.
- **CORS:** React dashboard (`web/`) geliştirme ve canlı domain'leri için CORS politikası tanımlanır.
- **Doğrulama:** Değişiklik sonrası `dotnet build` (ve varsa `dotnet test`) çalıştır.

---

## 5. Mevcut Durum & Son Değişiklikler

- **Durum:** .NET 10 Minimal API + HTTP Basic Auth + `JsonFileLockStore` kalıcı depolama (`DATA_FILE_PATH`, varsayılan `data/wifilock-store.json`) + tam kilit yönetimi uçları tamamlandı.
- **Kimlik Doğrulama (`.env`):**
  - `/ws/device` → `X-Device-Id` + `X-Device-Token` (`DEVICE_AUTH_TOKEN`)
  - Diğer tüm uçlar (`/test*`, `/api*`, `/ws/dashboard`) → Tarayıcı HTTP Basic Auth (`BASIC_AUTH_USER`, `BASIC_AUTH_PASSWORD` — `.env` tanımlı değilse fail-closed `503`).
- **Mevcut Endpoint'ler:**
  - **Kilit Yönetimi (`/api/lock/*`):** `GET /api/lock/status`, `POST /api/lock/unlock` (`{ durationMs, reason }`), `POST /api/lock/lock` (`LOCK_CMD`), `POST /api/lock/sync` (`TIME_SYNC` + `SYNC_RULES`), `GET /api/lock/stations`, `POST /api/lock/stations/refresh` (`GET_AP_STATIONS`)
  - **Yetkili Wi-Fi Cihazları (`/api/devices`):** `GET`, `POST`, `PUT /{id}`, `PATCH /{id}/toggle`, `DELETE /{id}` (her değişiklikte otomatik `SYNC_RULES`)
  - **Misafir RFID Kartları (`/api/rfid-cards`):** `GET`, `POST`, `PUT /{id}`, `PATCH /{id}/toggle`, `DELETE /{id}` (her değişiklikte otomatik `SYNC_RULES`)
  - **Erişim Logları (`/api/logs`):** `GET ?take=&method=&granted=&q=`, `DELETE`
  - **Test Dizini (`/test`):** `GET /test`, `GET /test/status`, `GET /test/led`, `POST /test/led`, `POST /test/led/toggle`, `WS /test/ws`
  - **WebSocket:** `WS /ws/device`, `WS /ws/dashboard`, `WS /test/ws`
- **WebSocket Mesajları:** `HEARTBEAT`, `UNLOCK_CMD`, `LOCK_CMD`, `LOCK_STATE`, `ACCESS_EVENT`, `SYNC_RULES`, `TIME_SYNC`, `GATEWAY_STATUS`, `AP_STATIONS`, `GET_AP_STATIONS`, `RULES_UPDATED`, `LOGS_CLEARED`, `TEST_LED_CMD`, `TEST_LED_STATE`
- **Canlılık (Watchdog):** `Services/GatewayWatchdogService.cs` her 5 saniyede bir kontrol yapar; 22 saniyeden uzun süredir sessiz kalan ESP-Gateway soketini düşürüp tüm dashboard'lara anında çevrimdışı (`GATEWAY_STATUS`) ve boş `AP_STATIONS` yayınlar.
- **Son Güncelleme (2026-12-27):** `AccessLogEntry` ve `ACCESS_EVENT` yayınlarına kayıtlı Wi-Fi cihazı / RFID misafir adı (`displayName`) çözümlemesi ve isme göre log araması eklendi (`feat/api-web-log-names-notifications`).
