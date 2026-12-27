# Wi-Fi.Lock — Ortak İlerleme ve Senkronizasyon Günlüğü

> **Kural:** Her geliştirici ve her AI ajanı, tamamladığı her anlamlı görevden sonra bu dosyayı günceller. Böylece 3 ortağın AI ajanları projenin anlık durumunu ve kimin ne üzerinde çalıştığını görebilir.

---

## Mevcut Proje Aşaması

- **Aşama:** `2 — Gerçek Zamanlı WebSocket + İki ESP Haberleşme & RSSI Kalibrasyonu`
- **Son Güncelleme:** `2026-12-26`

---

## Modül Durum Panosu

| Modül | Dizin | Durum | Son Güncelleyen / Branch | Sıradaki Adım |
| :--- | :--- | :--- | :--- | :--- |
| Kök & Dokümantasyon | `/` | Hazır (`.gitignore`, `AGENTS.md`, `PROGRESS.md`) | `main` | Saha kalibrasyonu & sonraki feature branch'ler |
| ESP #1 (Gateway) | `firmware/esp-gateway/` | Gerçek Zamanlı WSS + Watchdog + LED Hata Kodları | `feat/esp-lock-rssi-calibration` | LoLin v3'e yükleme & canlı test |
| ESP #2 (Lock Controller) | `firmware/esp-lock/` | 1 sn Canlı RSSI/AP_STATIONS + LED Hata Kodları | `feat/esp-lock-rssi-calibration` | NodeMCU-32'ye yükleme & canlı RSSI testi |
| Backend API | `api/` | Gerçek Zamanlı WS + 5 sn Gateway Watchdog (.NET 10) | `main` | İleride EF Core & JWT geçişi |
| Web Dashboard | `web/` | 5 Sekmeli Gerçek Zamanlı Panel (React 19 + CF Pages) | `main` | Canlı RFID & RSSI senaryo testleri |

---

## Aktif İşler / Yol Haritası

- [x] Kök `AGENTS.md`, `PROGRESS.md` ve alt proje `AGENTS.md` dosyalarının oluşturulması
- [x] `.gitignore` ve örnek secret/env şablonlarının eklenmesi
- [x] PlatformIO ile `firmware/esp-gateway` (LoLin v3) projesinin oluşturulması
- [x] PlatformIO ile `firmware/esp-lock` (NodeMCU-32 v1.3) projesinin oluşturulması
- [x] `web/` altında React web dashboard projesinin oluşturulması
- [x] `api/` altında .NET 10 Minimal API projesinin oluşturulması ve `dotnet build` doğrulaması
- [x] `esp-lock` yerel kural önbelleği (`SYNC_RULES`), `TIME_SYNC` ve RFID saat aralığı kontrolü
- [x] `web/` cihaz ve misafir RFID zaman kuralı yönetim formları
- [x] Uçtan uca canlı Web ↔ Bulut API ↔ LoLin v3 ↔ UART ↔ NodeMCU-32 ↔ Röle testi
- [ ] Fiziksel MFRC522 RFID kart + zaman penceresi ve telefon SoftAP RSSI eşik kalibrasyonu
- [ ] `api/` EF Core veritabanı kalıcılığı ve dashboard JWT kimlik doğrulaması

---

## Değişiklik Günlüğü (En Yeni Üstte)

| Tarih | Branch | Modül | Yapılan Değişiklik / Özet |
| :--- | :--- | :--- | :--- |
| 2026-12-27 | `main` | `presentation` | Proje sunumu için az yazılı, görsel ve animasyon odaklı 7 slaytlık interaktif web sunumu (`presentation/index.html`) eklendi: radar kilit kapağı, 3 giriş yöntemi, hareketli paket akışı mimarisi, animasyonlu SVG donanım şeması, SoftAP/RSSI yakınlık sahnesi, zamanlı RFID okutma sahnesi ve canlı demo kapanışı. |
| 2026-12-27 | `main` | `esp-gateway`, `esp-lock` | Çevrimiçi ve çevrimdışı sıfır log kaybı için uçtan uca `EVENT_ACK` (`seq`) garantili teslimat kuyruğu eklendi: `esp-lock` 30 olaylık bekleyen kuyrukta `EVENT_ACK` gelene kadar 2.5 sn'de bir tekrar dener; `esp-gateway` yalnızca `webSocket.sendTXT() == true` sonrası ACK döner, tekrar eden `seq` çift kayıt üretmez ve değişmeyen `SYNC_RULES` UART'ta tekrar gönderilmez. |
| 2026-12-27 | `main` | `web` | Cloudflare Pages `_middleware.ts` içinde `/sw.js` ve `/manifest.webmanifest` Basic Auth istisnasına alındı (Android/mobil SW kaydı düzeltildi) ve `useLockWebSocket` anlık `onMessage` callback'ine geçirilerek React 19 batching nedeniyle `ACCESS_EVENT` bildirimlerinin kaçması önlendi. |
| 2026-12-27 | `main` | `web` | Mobil tarayıcı (Android Chrome + iOS PWA) bildirim desteği eklendi: `public/sw.js` Service Worker, `public/manifest.webmanifest` ve `ServiceWorkerRegistration.showNotification()` (titreşim + tıklayınca panele odaklanma) entegre edildi. |
| 2026-12-27 | `main` | `web` | Tarayıcı bildirimleri hatalı/reddedilen giriş denemelerini (`⛔ Hatalı Giriş` + Türkçe sebep açıklaması) de kapsayacak şekilde genişletildi (`UNREGISTERED_DEVICE` için 60 sn spam koruması eklendi). |
| 2026-12-27 | `feat/api-web-log-names-notifications` | `api`, `web` | Erişim loglarına ve canlı `ACCESS_EVENT` yayınlarına kayıtlı Wi-Fi cihazı / misafir RFID kartı adı (`displayName`) eklendi; Web panelinde üst çubuğa **Tarayıcı Bildirimleri** (`Notification` API) aç/kapat butonu eklenerek başarılı girişlerde anlık bildirim gönderilmesi sağlandı (`dotnet build` 0 hata). |
| 2026-12-27 | `feat/esp-lock-rfid-buzzer` | `esp-gateway`, `esp-lock` | UART hızı `9600` baud'a çekildi, `esp-lock` TX kuyruğu `350 ms` aralığa ayarlandı, `esp-gateway` tarafına ASCII/JSON (`isValidJsonMessage`) doğrulaması ve `256/256` `SoftwareSerial` tamponu eklendi; canlı RFID + buzzer + başarılı giriş logu testi doğrulandı. |
| 2026-12-27 | `feat/esp-lock-rfid-buzzer` | `esp-gateway` | İnternet/WS kopmasında `ACCESS_EVENT` ve `LOCK_STATE` olaylarını saklayıp yeniden bağlanınca topluca (`120 ms` aralıkla) API'ye yükleyen 15 olaylık çevrimdışı (offline) kuyruk eklendi. |
| 2026-12-27 | `feat/esp-lock-rfid-buzzer` | `esp-gateway`, `esp-lock` | Başarılı giriş loglarının kaybolmasına yol açan UART tampon taşması çözüldü: LoLin v3 `SoftwareSerial` RX 1024 B + `BOOT` anında `TIME_SYNC`/`SYNC_RULES` otomatik yeniden gönderimi; ESP32 `Serial2` RX 2048 B + 150 ms aralıklı non-blocking TX kuyruğu + gece yarısı aşan RFID saat aralığı desteği eklendi; her iki firmware 0 hata ile derlendi. |
| 2026-12-27 | `feat/esp-lock-rfid-buzzer` | `esp-lock` | `GPIO 25` non-blocking buzzer ses geri bildirimleri (açılış, izinli 2 bip, reddedildi uzun bip) ve MFRC522 `VersionReg` açılış SPI doğrulaması eklendi; `pio run` ile derlendi. |
| 2026-12-27 | `main` | `esp-lock` | Hedef kart harici antenli **ESP32-WROOM-32U (`esp32dev`)** olarak güncellendi (`platformio.ini`, `src/main.cpp`, `AGENTS.md`). |
| 2026-12-26 | `main` | `esp-lock` | SoftAP Wi-Fi menzili maksimuma çıkarıldı (`WIFI_POWER_19_5dBm`, `11B|11G|11N`, `HT20`, `WIFI_PS_NONE`, `inactive_time=10 sn`); `pio run` ile derlendi. |
| 2026-12-26 | `main` | `esp-lock` | Yakınlık kontrolüne `insideZone` tek-tetikleme mantığı (eşiğin altına düşünce veya kopunca sıfırlanır) ve ağdan düşen cihazların 6 saniyede listeden temizlenmesi için `esp_wifi_set_inactive_time(WIFI_IF_AP, 6)` eklendi; `pio run -t upload` ile yüklendi. |
| 2026-12-26 | `main` | `web` | Her iki ESP (`esp-gateway` ve `esp-lock`) için canlı telemetri (`rssi`, `freeHeap`, `lockUartAlive`), aktif durum rozeti ve animasyonlu LED flaş deseni rehberini içeren **Hata Kodları & Tanılama** sekmesi (`DiagnosticsTab.tsx`) eklendi. |
| 2026-12-26 | `feat/esp-lock-rssi-calibration` | `esp-gateway`, `esp-lock` | Her iki ESP tam gerçek zamanlı akışa geçirildi: `esp-gateway` 8 sn heartbeat + WS ping/pong + kayıpsız parçalı UART `SYNC_RULES` gönderimi + GPIO2 LED hata kodları (Wi-Fi/WS/UART); `esp-lock` 1 sn canlı `AP_STATIONS` akışı + kopmada RSSI sıfırlama + `RULES_SYNCED` onayı + GPIO2 LED hata/durum kodları eklendi; her iki karta yüklenip doğrulandı. |
| 2026-12-26 | `main` | `web` | Manuel senkronizasyon ve yenileme butonları ("Kuralları ESP'ye Senkronize Et", "ESP'den Yenile", "Sunucudan Eşitle") kaldırıldı; tüm ekranlar saf canlı WebSocket akışıyla çalışacak şekilde sadeleştirildi. |
| 2026-12-26 | `feat/realtime-ws-sync` | `api`, `web` | Tam gerçek zamanlı WebSocket senkronizasyonu eklendi: 5 sn periyotlu `GatewayWatchdogService` (22 sn sessiz kalan ESP'yi anında çevrimdışı düşürüp boş `AP_STATIONS` + `GATEWAY_STATUS` yayınlar), zenginleştirilmiş canlı `ACCESS_EVENT`, çoklu sekme senkronizasyonu (`RULES_UPDATED`, `LOGS_CLEARED`), canlı filtrelemeli `LogsTab` ve sağ üstte canlı noktalı çevrimiçi/çevrimdışı rozetleri. |
| 2026-12-26 | `fix/api-ws-gateway-stability` | `api` | `LockWebSocketHub` içindeki eski zombie soketin yeni aktif `esp-gateway` bağlantısını sözlükten silmesine yol açan race condition düzeltildi; yeniden bağlantıda eski soket `Abort()` ile kapatılıyor ve soket başına `SemaphoreSlim` gönderim kilidi eklendi. |
| 2026-12-26 | `feat/esp-lock-rssi-calibration` | `esp-lock` | NodeMCU-32 `src/main.cpp` içine `AP_STATIONS` (bağlantı/kopma anında + 3 sn periyodik) ve `GET_AP_STATIONS` yanıtı, 3 örneklik RSSI hareketli ortalama ve Kanal 6 / HT20 / 15 dBm SoftAP iyileştirmesi eklendi; `pio run` ile 0 hata/uyarı ile doğrulandı. |
| 2026-12-26 | `feat/esp-lock-rssi-calibration` | `api`, `web` | Hotspot'a bağlı cihazların canlı listesi (`AP_STATIONS` / `GET_AP_STATIONS`, `GET /api/lock/stations`, `POST /api/lock/stations/refresh`) ve Web `Wi-Fi Cihazları` sekmesinden canlı RSSI görerek tek tıkla seçip yetkilendirme eklendi; protokol sözleşmesi `esp-lock/AGENTS.md` içine not edildi. |
| 2026-12-26 | `feat/api-web-lock-management` | `esp-lock` | NodeMCU-32 v1.3 `src/main.cpp` içine `UNLOCK_CMD` (`durationMs` + otomatik kilitleme), `LOCK_CMD`, `SYNC_RULES` (NVS `Preferences` kalıcı önbelleği), `TIME_SYNC`, yetkili Wi-Fi MAC/RSSI + cooldown, MFRC522 RFID gün/saat/son kullanma kontrolü ve `GPIO 2` LED aynalaması eklendi; `pio run -t upload` ile canlı Web ↔ API ↔ LoLin v3 ↔ UART ↔ NodeMCU-32 ↔ Röle testi başarıyla doğrulandı. |
| 2026-12-26 | `feat/api-web-lock-management` | `api`, `web` | Web'den tam kilit yönetimi eklendi: `GET /api/lock/status`, `POST /api/lock/unlock` (`durationMs`), `POST /api/lock/lock` (`LOCK_CMD`), `POST /api/lock/sync`, Wi-Fi cihazları ve misafir RFID kartları için tam CRUD (`POST/PUT/PATCH toggle/DELETE`) + doğrulama, filtrelenebilir/temizlenebilir loglar, `JsonFileLockStore` kalıcı depolama ve 5 sekmeli React yönetim paneli (`Kilit Yönetimi`, `Wi-Fi Cihazları`, `Misafir RFID`, `Erişim Logları`, `LED Test`). |
| 2026-12-26 | `feat/api-web-led-test` | `esp-gateway` | LoLin v3 `src/main.cpp` içine `TEST_LED_CMD` (GPIO2 aktif LOW), `TEST_LED_STATE` (`confirmedByDevice: true`) ve WS hata logları eklendi; `pio run -t upload` ile canlı Web ↔ API (WSS) ↔ LoLin v3 LED testi başarıyla doğrulandı. |
| 2026-12-26 | `feat/api-web-led-test` | `api`, `web`, `deploy` | İzole `/test` LED kontrol API'leri (`/test`, `/test/status`, `/test/led`, `/test/led/toggle`, `/test/ws`), canlı WebSocket LED test paneli, hem API hem Web (Vite + Cloudflare Pages Functions) için `.env` tabanlı HTTP Basic Auth, `api/Dockerfile`, `deploy/docker-compose.yml` ve GitHub Actions otomatik Docker dağıtım akışı eklendi. `TEST_LED_CMD` / `TEST_LED_STATE` protokol sözleşmesi `esp-gateway/AGENTS.md` içine not edildi. |
| 2026-12-26 | `main` | `security` | Public repo güvenliği uygulandı: Tüm şifre, token, API key ve IP adresleri yalnızca `.env` dosyalarında tutulacak şekilde `.gitignore`, tüm `AGENTS.md` dosyaları, `api/` (`DotEnvLoader` + `.env.example`) ve `firmware/*` (`load_env.py` + `.env.example`) güncellendi. |
| 2026-12-26 | `main` | `all` | İlk monorepo iskeleti kuruldu: `.gitignore`, `firmware/esp-gateway` (LoLin v3), `firmware/esp-lock` (NodeMCU-32 v1.3), `web` (React+Vite+TS) ve `api` (.NET 10 Minimal API, `dotnet build` 0 uyarı / 0 hata ile doğrulandı). |
| 2026-12-26 | `main` | `firmware` | Kart eşleşmesi kesinleştirildi: `esp-lock` → NodeMCU-32 v1.3 (`nodemcu-32s`), `esp-gateway` → LoLin v3 (`nodemcuv2`). Pin eşlemeleri ve `AGENTS.md` dosyaları güncellendi. |
| 2026-12-26 | `main` | `docs` | Kök `AGENTS.md`, `PROGRESS.md` ve 4 alt proje (`esp-gateway`, `esp-lock`, `api`, `web`) için `AGENTS.md` dosyaları oluşturuldu. |
