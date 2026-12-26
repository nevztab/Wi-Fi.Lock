# Wi-Fi.Lock — Kök AI Ajan ve Geliştirme Rehberi

Bu dosya, **Wi-Fi.Lock** ortak projesinde çalışan **3 geliştirici** ve onların kullandığı **tüm AI ajanları** için tek doğruluk kaynağıdır (Single Source of Truth). Herhangi bir kod yazmadan veya mimari karar almadan önce bu dosyayı, [`PROGRESS.md`](./PROGRESS.md) dosyasını ve çalışacağın alt projenin kendi `AGENTS.md` dosyasını mutlaka oku.

---

## 1. Proje Özeti

**Wi-Fi.Lock**, iki adet ESP mikrodenetleyici, bir .NET Minimal API bulut sunucusu ve bir React web panelinden oluşan akıllı kapı kilidi prototipidir.

### Temel Özellikler
1. **Yakın Mesafe Wi-Fi Kimlik Doğrulamalı Kilit Açma (Prototip):**
   - `esp-lock` cihazı kendi Wi-Fi Hotspot'unu (SoftAP) yayınlar.
   - Bağlanan cihazların kimliğini (kayıtlı cihaz / MAC / doğrulama token'ı) ve sinyal gücünü (RSSI — çok yakın mesafe eşiği) kontrol eder.
   - Yetkili bir cihaz eşik mesafesine girdiğinde solenoid kapı kilidini belirli bir süre için (otomatik tekrar kilitlemeli) açar.
2. **Zaman Kısıtlı Misafir RFID Kart Girişi:**
   - Misafirlere (ör. her sabah çiçek sulamaya gelen karşı komşu) RFID kart tanımlanır.
   - React dashboard üzerinden gün ve saat aralığı kuralları (ör. Pazartesi–Pazar `08:00–10:00`) atanır.
   - Kart okutulduğunda yetki ve zaman aralığı kontrol edilerek kilit açılır; giriş logu buluta iletilir.
3. **Gerçek Zamanlı Dashboard & Uzaktan Yönetim:**
   - `esp-gateway` internete bağlanır ve buluttaki .NET API ile **WebSocket** bağlantısı kurar.
   - React dashboard üzerinden canlı kilit durumu, giriş/çıkış logları, yetkili cihaz listesi, RFID kartlar, misafir zaman kuralları ve uzaktan manuel kilit açma işlemleri yönetilir.

---

## 2. Sistem Mimarisi

```text
+-----------------------+        REST + WebSocket        +-------------------------+
|   web/ (React SPA)    | <============================> | api/ (.NET Minimal API) |
|   Dashboard & Yönetim |                                | Bulut Sunucu + DB       |
+-----------------------+                                +-------------------------+
                                                                      ^
                                                                      | WebSocket (WSS/WS)
                                                                      v
+-----------------------+       UART / ESP-NOW           +-------------------------+
| firmware/esp-lock/    | <============================> | firmware/esp-gateway/   |
| - SoftAP (Hotspot)    |                                | - Wi-Fi STA (İnternet)  |
| - RSSI + Kimlik Kont. |                                | - WebSocket İstemcisi   |
| - RFID Okuyucu        |                                | - Veri & Komut Köprüsü  |
| - Solenoid Kilit      |                                +-------------------------+
+-----------------------+
```

---

## 3. Monorepo Dizin Yapısı

| Dizin | Teknoloji | Sorumluluk | Ajan Rehberi |
| :--- | :--- | :--- | :--- |
| `/` | Monorepo Kökü | Genel mimari, Git kuralları, ortak protokol ve ilerleme günlüğü | `AGENTS.md`, `PROGRESS.md` |
| `firmware/esp-gateway/` | PlatformIO (C++ / Arduino) | İnternet bağlantısı, bulut API WebSocket istemcisi, `esp-lock` haberleşme köprüsü | [`firmware/esp-gateway/AGENTS.md`](./firmware/esp-gateway/AGENTS.md) |
| `firmware/esp-lock/` | PlatformIO (C++ / Arduino) | Hotspot (SoftAP), yakın mesafe/RSSI + kimlik kontrolü, RFID okuyucu, solenoid röle kontrolü | [`firmware/esp-lock/AGENTS.md`](./firmware/esp-lock/AGENTS.md) |
| `api/` | .NET Minimal API (C#) | Bulut backend, WebSocket hub, REST API, zaman kuralları, veritabanı, kimlik doğrulama | [`api/AGENTS.md`](./api/AGENTS.md) |
| `web/` | React (Vite + TypeScript) | Yönetim paneli, canlı WebSocket akışı, cihaz/RFID/zamanlama yönetimi, log görüntüleme | [`web/AGENTS.md`](./web/AGENTS.md) |

---

## 4. AI Ajanları İçin Zorunlu Kurallar

Bu repoda çalışan her AI ajanı aşağıdaki kurallara uymak zorundadır:

1. **Bağlamı Önce Oku:** Göreve başlamadan önce:
   - Kök `AGENTS.md`
   - Kök `PROGRESS.md`
   - Değişiklik yapılacak alt projenin `AGENTS.md` dosyasını oku.
2. **Her Değişikliği Kaydet (Senkronizasyon Kuralı):**
   - Yaptığın her anlamlı düzenleme, yeni özellik, hata düzeltmesi veya mimari karar sonrasında:
     - `PROGRESS.md` dosyasındaki **Değişiklik Günlüğü** tablosuna yeni bir satır ekle (Tarih, Branch, Modül, Özet).
     - İlgili alt projenin `AGENTS.md` dosyasındaki **Durum / Notlar / Endpoint veya Pin Tablosu** bölümünü güncel tut.
   - Bu sayede diğer 2 ortağın AI ajanları projenin son durumunu anında görebilir.
3. **Sözleşme (Contract) Uyumluluğu:**
   - WebSocket mesaj şeması, REST endpoint'leri veya ESP-arası haberleşme protokolünde bir değişiklik yaparsan, bundan etkilenen diğer modüllerin `AGENTS.md` dosyalarına mutlaka `TODO` veya güncel şema notu ekle.
4. **PUBLIC REPO — Sırları (Secrets) ve IP Adreslerini ASLA Commit Etme:**
   - Bu GitHub reposu **PUBLIC (herkese açık)** olacaktır!
   - **ASLA repo içine yazılmayacak / commit edilmeyecek veriler:** şifreler, Wi-Fi SSID/şifreleri, API key'ler, cihaz token'ları, JWT secret'ları, gerçek sunucu/bulut/yerel ağ **IP adresleri**, özel domain/port bilgileri, veritabanı bağlantı dizeleri ve sertifika/private key dosyaları (`.pem`, `.key`, `.pfx` vb.).
   - **Tek Standart (`.env`):** Tüm alt projeler (`firmware/esp-gateway`, `firmware/esp-lock`, `api`, `web`) gizli ve ortama özel bilgileri kendi `.env` dosyasında saklar. Repo'ya yalnızca sahte/yer tutucu değerler içeren `.env.example` dosyaları commit edilir.
   - **Commit Öncesi Zorunlu Kontrol:** Her geliştirici ve her AI ajanı, commit veya PR öncesinde `git status` ve `git diff --staged` çıktısını kontrol ederek hiçbir `.env` dosyasının, gerçek IP adresinin, şifrenin veya anahtarın sızmadığını doğrulamak zorundadır.
5. **Kapsama Sadık Kal:**
   - Çalıştığın branch'in kapsamı dışındaki modüllerde gereksiz refactor yapma. Diğer ekip üyeleriyle merge çakışmasını (conflict) en aza indir.
6. **Doğrulama Yapmadan Bitirme:**
   - Kod değişikliği yaptıysan ilgili modülün build/derleme veya test komutunu çalıştır (`pio run`, `dotnet build`, `npm run build` vb.) ve sonucu `PROGRESS.md` notunda veya yanıtında belirt.

---

## 5. Git ve Branch Stratejisi (3 Kişilik Ekip)

- **`main` dalı korumalıdır:** Her zaman derlenebilir ve çalışır durumda tutulur. İlk repo kurulumu dışında doğrudan `main` üzerine push yapılmaz.
- **Kısa Ömürlü Feature Branch'ler:** Her görev için `main`'den yeni bir branch açılır, iş bitince Pull Request (PR) ile `main`'e birleştirilir.

### Branch İsimlendirme
Format: `<tip>/<modül>-<kısa-açıklama>`

- `feat/esp-lock-rfid`
- `feat/esp-gateway-ws-client`
- `feat/api-guest-schedules`
- `feat/web-live-dashboard`
- `fix/esp-lock-rssi-jitter`
- `docs/protocol-update`
- `chore/project-scaffold`

### Commit Mesajları (Conventional Commits)
Format: `<tip>(<kapsam>): <kısa açıklama>`

- `feat(esp-lock): add MFRC522 card read and debounce`
- `feat(api): add WebSocket hub for esp-gateway`
- `feat(web): add guest schedule time picker`
- `fix(esp-gateway): handle Wi-Fi reconnect backoff`
- `docs(agents): update progress and protocol notes`

### Merge Kuralları
- PR açmadan önce `git pull --rebase origin main` ile güncel kal.
- PR açıklamasına yapılan değişiklikleri ve test durumunu yaz.
- En az 1 ekip arkadaşının onayı (veya ortak mutabakat) ile merge et.

---

## 6. Ortak Protokol & Tasarım Standartları (Taslak)

### WebSocket Mesaj Zarfı (API <-> ESP-Gateway <-> Web)
Tüm WebSocket mesajları aşağıdaki ortak JSON zarfını kullanır:

```json
{
  "type": "ACCESS_EVENT",
  "timestamp": "2026-12-26T15:00:00Z",
  "source": "esp-gateway-01",
  "payload": {}
}
```

Planlanan temel mesaj tipleri:
- `HEARTBEAT` — Cihaz canlılık ve bağlantı durumu
- `UNLOCK_CMD` — Dashboard/API -> ESP kilit açma komutu
- `LOCK_STATE` — ESP -> API/Dashboard kilit durumu (`LOCKED` / `UNLOCKED`)
- `ACCESS_EVENT` — Yakın mesafe veya RFID ile giriş denemesi (izinli/reddedildi, kimlik, RSSI)
- `SYNC_RULES` — API -> ESP yetkili cihaz listesi, RFID kartları ve zaman aralıkları senkronizasyonu
- `TIME_SYNC` — API -> ESP güncel UTC zaman senkronizasyonu (offline zaman kuralı kontrolü için)

### Zaman ve Güvenlik Kuralları
- **Zaman Dilimi:** Backend ve veritabanı tüm zamanları **UTC** saklar. Misafir zaman aralıkları (ör. `08:00-10:00`) yerel saat dilimiyle (`Europe/Istanbul`, UTC+3) birlikte tanımlanır ve değerlendirilir.
- **Kilit Güvenliği (Fail-Secure):** Solenoid kilit varsayılan olarak **kilitli** kalır; her açılış komutu maksimum açık kalma süresine (ör. `3000-5000 ms`) sahiptir ve süre bitince otomatik tekrar kilitlenir.
- **Cooldown / Debounce:** Aynı cihaz veya RFID kartı için peş peşe tetiklemeleri engellemek amacıyla bekleme süresi (cooldown) uygulanır.

---

## 7. Teknik Kararlar ve Donanım Eşleşmesi

- [x] **MCU Modeli:**
  - `firmware/esp-lock` → **ESP32-WROOM-32U (`esp32dev`, harici IPEX antenli)** — Harici 2.4 GHz anten ile yüksek SoftAP menzili, istemci RSSI okuma desteği (`esp_wifi_ap_get_sta_list`), donanımsal `Serial2`, SPI RFID ve solenoid röle için yeterli GPIO nedeniyle kilit kontrolcüsü olarak seçildi.
  - `firmware/esp-gateway` → **LoLin v3 (ESP8266, `nodemcuv2`)** — İnternet bağlantısı, WebSocket istemcisi ve `esp-lock` ile UART köprüsü için yeterli ve verimli. *(Her iki kart da 3.3V lojik kullandığı için UART TX↔RX doğrudan bağlanabilir, ortak GND zorunludur.)*
- [ ] **ESP1 ↔ ESP2 Haberleşme:** Fiziksel kablolu **UART (JSON satır bazlı)** önerilir *(LoLin v3 tarafında SoftwareSerial / Serial swap, NodeMCU-32 tarafında donanımsal `Serial2`)*.
- [ ] **RFID Modülü:** **MFRC522 (SPI, 13.56 MHz)** mı, yoksa **PN532 (I2C/SPI)** mi? (Varsayılan: MFRC522)
- [ ] **API Veritabanı:** Bulut sunucuda **PostgreSQL** mi yoksa prototip başlangıcı için **SQLite** (EF Core ile kolay geçişli) mi? (Varsayılan: SQLite)
