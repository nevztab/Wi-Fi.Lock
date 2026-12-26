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
- **Konfigürasyon & Sırlar:** Gizli anahtarlar `appsettings.Development.json` veya ortam değişkenleri (`.env`) ile sağlanır; hassas değerler commit edilmez.
- **CORS:** React dashboard (`web/`) geliştirme ve canlı domain'leri için CORS politikası tanımlanır.
- **Doğrulama:** Değişiklik sonrası `dotnet build` (ve varsa `dotnet test`) çalıştır.

---

## 5. Mevcut Durum & Son Değişiklikler

- **Durum:** Proje henüz oluşturulmadı (.NET Minimal API scaffold bekleniyor).
- **Son Güncelleme (2026-12-26):** `AGENTS.md` oluşturuldu.
