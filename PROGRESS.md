# Wi-Fi.Lock — Ortak İlerleme ve Senkronizasyon Günlüğü

> **Kural:** Her geliştirici ve her AI ajanı, tamamladığı her anlamlı görevden sonra bu dosyayı günceller. Böylece 3 ortağın AI ajanları projenin anlık durumunu ve kimin ne üzerinde çalıştığını görebilir.

---

## Mevcut Proje Aşaması

- **Aşama:** `2 — Uçtan Uca Kilit Kontrolü Çalışıyor (Web ↔ API ↔ LoLin v3 ↔ UART ↔ NodeMCU-32 ↔ Röle)`
- **Son Güncelleme:** `2026-12-26`

---

## Modül Durum Panosu

| Modül | Dizin | Durum | Son Güncelleyen / Branch | Sıradaki Adım |
| :--- | :--- | :--- | :--- | :--- |
| Kök & Dokümantasyon | `/` | Hazır (`.gitignore`, `AGENTS.md`, `PROGRESS.md`) | `main` | Saha kalibrasyonu & sonraki feature branch'ler |
| ESP #1 (Gateway) | `firmware/esp-gateway/` | Canlı WSS + LED + UART Köprüsü Çalışıyor (LoLin v3) | `main` | Uzun süreli bağlantı kararlılık testi |
| ESP #2 (Lock Controller) | `firmware/esp-lock/` | Canlı UART + Röle Uçtan Uca Testi Geçti (NodeMCU-32) | `main` | RSSI kalibrasyonu & fiziksel RFID kart testi |
| Backend API | `api/` | Tam Kilit Yönetimi API + Kalıcı JSON Depo (.NET 10) | `main` | İleride EF Core & JWT geçişi |
| Web Dashboard | `web/` | 5 Sekmeli Kilit Yönetim Paneli (React 19 + CF Pages) | `main` | Canlı RFID & RSSI senaryo testleri |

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
| 2026-12-26 | `main` | `web` | Manuel senkronizasyon ve yenileme butonları ("Kuralları ESP'ye Senkronize Et", "ESP'den Yenile", "Sunucudan Eşitle") kaldırıldı; tüm ekranlar saf canlı WebSocket akışıyla çalışacak şekilde sadeleştirildi. |
| 2026-12-26 | `feat/realtime-ws-sync` | `api`, `web` | Tam gerçek zamanlı WebSocket senkronizasyonu eklendi: 5 sn periyotlu `GatewayWatchdogService` (22 sn sessiz kalan ESP'yi anında çevrimdışı düşürüp boş `AP_STATIONS` + `GATEWAY_STATUS` yayınlar), zenginleştirilmiş canlı `ACCESS_EVENT`, çoklu sekme senkronizasyonu (`RULES_UPDATED`, `LOGS_CLEARED`), canlı filtrelemeli `LogsTab` ve sağ üstte canlı noktalı çevrimiçi/çevrimdışı rozetleri. |
| 2026-12-26 | `fix/api-ws-gateway-stability` | `api` | `LockWebSocketHub` içindeki eski zombie soketin yeni aktif `esp-gateway` bağlantısını sözlükten silmesine yol açan race condition düzeltildi; yeniden bağlantıda eski soket `Abort()` ile kapatılıyor ve soket başına `SemaphoreSlim` gönderim kilidi eklendi. |
| 2026-12-26 | `feat/esp-lock-rssi-calibration` | `api`, `web` | Hotspot'a bağlı cihazların canlı listesi (`AP_STATIONS` / `GET_AP_STATIONS`, `GET /api/lock/stations`, `POST /api/lock/stations/refresh`) ve Web `Wi-Fi Cihazları` sekmesinden canlı RSSI görerek tek tıkla seçip yetkilendirme eklendi; protokol sözleşmesi `esp-lock/AGENTS.md` içine not edildi. |
| 2026-12-26 | `feat/api-web-lock-management` | `esp-lock` | NodeMCU-32 v1.3 `src/main.cpp` içine `UNLOCK_CMD` (`durationMs` + otomatik kilitleme), `LOCK_CMD`, `SYNC_RULES` (NVS `Preferences` kalıcı önbelleği), `TIME_SYNC`, yetkili Wi-Fi MAC/RSSI + cooldown, MFRC522 RFID gün/saat/son kullanma kontrolü ve `GPIO 2` LED aynalaması eklendi; `pio run -t upload` ile canlı Web ↔ API ↔ LoLin v3 ↔ UART ↔ NodeMCU-32 ↔ Röle testi başarıyla doğrulandı. |
| 2026-12-26 | `feat/api-web-lock-management` | `api`, `web` | Web'den tam kilit yönetimi eklendi: `GET /api/lock/status`, `POST /api/lock/unlock` (`durationMs`), `POST /api/lock/lock` (`LOCK_CMD`), `POST /api/lock/sync`, Wi-Fi cihazları ve misafir RFID kartları için tam CRUD (`POST/PUT/PATCH toggle/DELETE`) + doğrulama, filtrelenebilir/temizlenebilir loglar, `JsonFileLockStore` kalıcı depolama ve 5 sekmeli React yönetim paneli (`Kilit Yönetimi`, `Wi-Fi Cihazları`, `Misafir RFID`, `Erişim Logları`, `LED Test`). |
| 2026-12-26 | `feat/api-web-led-test` | `esp-gateway` | LoLin v3 `src/main.cpp` içine `TEST_LED_CMD` (GPIO2 aktif LOW), `TEST_LED_STATE` (`confirmedByDevice: true`) ve WS hata logları eklendi; `pio run -t upload` ile canlı Web ↔ API (WSS) ↔ LoLin v3 LED testi başarıyla doğrulandı. |
| 2026-12-26 | `feat/api-web-led-test` | `api`, `web`, `deploy` | İzole `/test` LED kontrol API'leri (`/test`, `/test/status`, `/test/led`, `/test/led/toggle`, `/test/ws`), canlı WebSocket LED test paneli, hem API hem Web (Vite + Cloudflare Pages Functions) için `.env` tabanlı HTTP Basic Auth, `api/Dockerfile`, `deploy/docker-compose.yml` ve GitHub Actions otomatik Docker dağıtım akışı eklendi. `TEST_LED_CMD` / `TEST_LED_STATE` protokol sözleşmesi `esp-gateway/AGENTS.md` içine not edildi. |
| 2026-12-26 | `main` | `security` | Public repo güvenliği uygulandı: Tüm şifre, token, API key ve IP adresleri yalnızca `.env` dosyalarında tutulacak şekilde `.gitignore`, tüm `AGENTS.md` dosyaları, `api/` (`DotEnvLoader` + `.env.example`) ve `firmware/*` (`load_env.py` + `.env.example`) güncellendi. |
| 2026-12-26 | `main` | `all` | İlk monorepo iskeleti kuruldu: `.gitignore`, `firmware/esp-gateway` (LoLin v3), `firmware/esp-lock` (NodeMCU-32 v1.3), `web` (React+Vite+TS) ve `api` (.NET 10 Minimal API, `dotnet build` 0 uyarı / 0 hata ile doğrulandı). |
| 2026-12-26 | `main` | `firmware` | Kart eşleşmesi kesinleştirildi: `esp-lock` → NodeMCU-32 v1.3 (`nodemcu-32s`), `esp-gateway` → LoLin v3 (`nodemcuv2`). Pin eşlemeleri ve `AGENTS.md` dosyaları güncellendi. |
| 2026-12-26 | `main` | `docs` | Kök `AGENTS.md`, `PROGRESS.md` ve 4 alt proje (`esp-gateway`, `esp-lock`, `api`, `web`) için `AGENTS.md` dosyaları oluşturuldu. |
