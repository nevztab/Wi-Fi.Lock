# ESP #2 (`esp-lock`) — AI Ajan Rehberi

> **Önce Oku:** Kök [`AGENTS.md`](../../AGENTS.md) ve [`PROGRESS.md`](../../PROGRESS.md) dosyalarını incele.

---

## 1. Modülün Sorumluluğu

`esp-lock`, kapı üzerindeki **yerel erişim kontrolcüsüdür**. İnternet bağlantısı olmasa bile yerel kurallarla kapı kilidini güvenli biçimde yönetebilir.

### Temel Görevler
1. **Wi-Fi Hotspot (SoftAP) & Yakın Mesafe Doğrulama (Prototip):**
   - Kendi Wi-Fi erişim noktasını (SoftAP) yayınlar.
   - Bağlanan istemcilerin kimliğini (kayıtlı MAC adresi / cihaz kimliği) ve sinyal gücünü (RSSI) izler.
   - Prototip çok yakın mesafe hedefler: RSSI değeri belirlenen eşik değerin üzerindeyse (ör. `> -45 dBm`, sahada kalibre edilecek) ve cihaz yetkiliyse solenoid kilidi açar.
   - Dalgalanmayı önlemek için RSSI hareketli ortalama (moving average) ve tekrar tetiklemeyi önlemek için cooldown uygular.
2. **RFID Kart Okuyucu & Zaman Kısıtlı Misafir Erişimi:**
   - RFID kart UID'sini okur.
   - Kartın yerel yetki tablosunda kayıtlı olup olmadığını ve **aktif zaman penceresi** içinde bulunup bulunmadığını (gün + başlangıç/bitiş saati, ör. komşunun her sabah `08:00-10:00` çiçek sulama izni) kontrol eder.
   - Yetkiliyse kilidi açar; yetkisiz veya saat dışıysa kilidi açmaz ve `ACCESS_EVENT` (reddedildi + sebep) kaydını `esp-gateway`'e gönderir.
3. **Solenoid Kapı Kilidi Kontrolü:**
   - Röle / MOSFET sürücü üzerinden 12V solenoid kilidi sürer.
   - Varsayılan durum **KİLİTLİ (Fail-Secure)**.
   - Kilit açıldığında belirli süre sonra (ör. `4000 ms`) otomatik olarak tekrar kilitler.
4. **Yerel Kural Önbelleği & `esp-gateway` Haberleşmesi:**
   - `esp-gateway`'den gelen `SYNC_RULES` (yetkili cihazlar, RFID kartlar, zaman kuralları) verisini kalıcı hafızada (NVS / LittleFS) saklar.
   - `TIME_SYNC` mesajlarıyla yerel saatini güncel tutar.
   - `UNLOCK_CMD` ile uzaktan kilit açma komutunu uygular; tüm erişim olaylarını `esp-gateway`'e raporlar.

---

## 2. Teknik Yığın

- **Araç:** PlatformIO (`platformio.ini`)
- **Platform / Kart:** `espressif32` — **NodeMCU-32 v1.3 (`board = nodemcu-32s`)**
- **Framework:** Arduino (C++)
- **Önerilen Kütüphaneler:**
  - `ArduinoJson`
  - `MFRC522` (veya seçilen RFID modülüne göre `Adafruit_PN532`)
  - ESP32 dahili `esp_wifi.h` (`esp_wifi_ap_get_sta_list` ile SoftAP bağlı cihaz MAC + RSSI okuma)
  - ESP32 `Preferences` (NVS) veya `LittleFS` (yerel kural önbelleği)

---

## 3. Donanım & Pin Eşlemesi (NodeMCU-32 v1.3 — ESP32)

> Donanım bağlantıları kesinleştiğinde bu tablo mutlaka güncellenmelidir.

| Bileşen | İşlev | Pin (NodeMCU-32 v1.3) | Not |
| :--- | :--- | :--- | :--- |
| Solenoid Röle / MOSFET | Kilit Kontrol | GPIO 26 | Boot-safe pin; aktif durum (HIGH/LOW) röle kartına göre doğrulanacak |
| RFID (MFRC522 SPI) | SDA / SS | GPIO 5 | VSPI CS |
| RFID (MFRC522 SPI) | SCK | GPIO 18 | VSPI Clock |
| RFID (MFRC522 SPI) | MOSI | GPIO 23 | VSPI MOSI |
| RFID (MFRC522 SPI) | MISO | GPIO 19 | VSPI MISO |
| RFID (MFRC522 SPI) | RST | GPIO 22 | Reset |
| `esp-gateway` UART | TX2 / RX2 | GPIO 17 / GPIO 16 | LoLin v3 `D5 (RX)` / `D6 (TX)` ile çapraz bağlanır, ortak GND |
| Buzzer / LED (Opsiyonel) | Geri Bildirim | GPIO 25 / GPIO 27 | İzinli / reddedildi sesi |

---

## 4. Geliştirme ve Güvenlik Kuralları

- **Non-Blocking Döngü:** Solenoid açık kalma süresi, RFID debounce, RSSI örnekleme ve UART okuma işlemleri `millis()` ile non-blocking yürütülür.
- **Güvenli Açılış (Boot Safety):** Cihaz yeniden başladığında röle pini kilit açmayacak şekilde başlatılmalıdır (GPIO 26 boot sırasında glitch üretmez; yine de `pinMode` öncesi güvenli durum yazılmalıdır).
- **Zaman Bilinmiyorsa:** `TIME_SYNC` henüz alınmadıysa zaman kısıtlı misafir RFID kartları güvenlik gereği reddedilir (`REASON_TIME_UNSYNCED`).
- **Sırlar (PUBLIC REPO):** Hotspot SSID/şifresi ve ortama özel ayarlar yalnızca `firmware/esp-lock/.env` dosyasında tutulur (`load_env.py` ile derleme anında yüklenir). `.env` dosyası ASLA commit edilmez; repo'da yalnızca `.env.example` bulunur.
- **Derleme Kontrolü:** Değişiklik sonrası `pio run` ile derlemenin geçtiğini doğrula.

---

## 5. Mevcut Durum & Son Değişiklikler

- **Durum:** PlatformIO iskeleti oluşturuldu (`platformio.ini`, `src/main.cpp`, `include/secrets.example.h`). SoftAP, `esp_wifi_ap_get_sta_list` ile RSSI okuma, MFRC522 RFID okuma, fail-secure röle + otomatik kilitleme (`4000 ms`) ve `Serial2` gateway köprüsü hazır.
- **Sıradaki Adım:** `SYNC_RULES` (NVS kaydı), `TIME_SYNC` (yerel saat), yetkili MAC moving-average + cooldown ve RFID zaman penceresi doğrulaması implemente edilecek; `pio run` ile doğrulanacak.
- **TODO (Kilit Yönetimi Protokol Sözleşmesi — `feat/api-web-lock-management`):**
  - `UNLOCK_CMD`: `{"type":"UNLOCK_CMD","timestamp":"...","source":"api","payload":{"requestedBy":"dashboard","durationMs":4000,"reason":"REMOTE_UNLOCK"}}` — `durationMs` (1000–10000 ms) varsa bu süre kadar açık tutup otomatik kilitlemeli, `LOCK_STATE` (`UNLOCKED` ve ardından `LOCKED`/`AUTO_RELOCK`) göndermelidir.
  - `LOCK_CMD`: `{"type":"LOCK_CMD","timestamp":"...","source":"api","payload":{"requestedBy":"dashboard"}}` — Röleyi hemen kapatıp `LOCK_STATE` (`LOCKED`, `reason: "REMOTE_LOCK"`) göndermelidir.
  - `SYNC_RULES`: Yalnızca `isActive: true` olan cihazlar (`macAddress`, `rssiThreshold`) ve RFID kartlar (`cardUid`, `allowedDaysMask`, `startTimeLocal`, `endTimeLocal`, `expiresAtUtc`) gönderilir.
- **Son Güncelleme (2026-12-26):** PlatformIO başlangıç kodu ve kilit yönetimi protokol sözleşmesi eklendi.
