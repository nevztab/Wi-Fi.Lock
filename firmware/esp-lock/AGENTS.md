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

- **Durum:** Tam kilit yönetimi protokolü `src/main.cpp` içine implemente edildi, NodeMCU-32 v1.3'e yüklendi ve canlı **Web ↔ Bulut API ↔ LoLin v3 ↔ UART ↔ NodeMCU-32 ↔ Röle** uçtan uca testi başarıyla geçti.
  - `UNLOCK_CMD` (`durationMs` 1000–10000 ms + otomatik kilitleme) ve `LOCK_CMD` (anında kilitleme) + `LOCK_STATE` (`confirmedByDevice: true`) onayı.
  - `SYNC_RULES` (NVS `Preferences` kalıcı önbelleği) ve `TIME_SYNC` (yerel UTC+3 saat hesaplaması).
  - SoftAP bağlı cihaz MAC + RSSI eşiği + 10 sn cooldown ile otomatik kilit açma ve `ACCESS_EVENT` bildirimi.
  - MFRC522 RFID kart UID + `expiresAtUtc` + gün bitmask + saat aralığı doğrulaması.
  - Dahili mavi LED (`GPIO 2`) röle durumunu (`GPIO 26`) aynalar.
- **Sıradaki Adım:** Gerçek kapı prototipinde telefonla SoftAP RSSI eşik kalibrasyonu ve fiziksel MFRC522 RFID kart + zaman penceresi saha testleri yapılacak.
- **TODO (Hotspot Bağlı Cihaz Listesi — `feat/esp-lock-rssi-calibration`):**
  - `AP_STATIONS` (`esp-lock` → `esp-gateway` → API → Web): SoftAP'a bağlı cihazlar değiştikçe, periyodik olarak (ör. 2–3 sn) veya `GET_AP_STATIONS` komutu geldiğinde gönderilmelidir:
    `{"type":"AP_STATIONS","source":"esp-lock-01","payload":{"stations":[{"macAddress":"AA:BB:CC:DD:EE:FF","rssi":-42,"ip":"192.168.4.2"}]}}` *(ip alanı opsiyoneldir)*
  - `GET_AP_STATIONS` (API/Web → `esp-gateway` → `esp-lock`): Web panelindeki "ESP'den Yenile" butonuna basıldığında gelir; `esp-lock` anında güncel `AP_STATIONS` listesini geri göndermelidir.
- **Son Güncelleme (2026-12-26):** `AP_STATIONS` / `GET_AP_STATIONS` protokol sözleşmesi eklendi.
