# Wi-Fi.Lock — Ortak İlerleme ve Senkronizasyon Günlüğü

> **Kural:** Her geliştirici ve her AI ajanı, tamamladığı her anlamlı görevden sonra bu dosyayı günceller. Böylece 3 ortağın AI ajanları projenin anlık durumunu ve kimin ne üzerinde çalıştığını görebilir.

---

## Mevcut Proje Aşaması

- **Aşama:** `1 — Monorepo İskeleti Hazır (Feature Branch Geliştirmesine Açık)`
- **Son Güncelleme:** `2026-12-26`

---

## Modül Durum Panosu

| Modül | Dizin | Durum | Son Güncelleyen / Branch | Sıradaki Adım |
| :--- | :--- | :--- | :--- | :--- |
| Kök & Dokümantasyon | `/` | Hazır (`.gitignore`, `AGENTS.md`, `PROGRESS.md`) | `main` | Ekip feature branch'leri açabilir |
| ESP #1 (Gateway) | `firmware/esp-gateway/` | Canlı WSS + LED Testi Geçti (LoLin v3) | `feat/api-web-led-test` | `esp-lock` ile UART köprüsü testi |
| ESP #2 (Lock Controller) | `firmware/esp-lock/` | İskelet Hazır (NodeMCU-32 v1.3 / ESP32) | `main` | `SYNC_RULES` NVS + zaman penceresi + RSSI eşleştirme |
| Backend API | `api/` | `/test` LED API + HTTP Basic Auth Eklendi (.NET 10) | `feat/api-web-led-test` | Canlı ESP LED testi, sonra EF Core & JWT |
| Web Dashboard | `web/` | HTTP Basic Auth + Canlı LED Test Paneli Eklendi | `feat/api-web-led-test` | `npm install && npm run dev` ile test |

---

## Aktif İşler / Yol Haritası

- [x] Kök `AGENTS.md`, `PROGRESS.md` ve alt proje `AGENTS.md` dosyalarının oluşturulması
- [x] `.gitignore` ve örnek secret/env şablonlarının eklenmesi
- [x] PlatformIO ile `firmware/esp-gateway` (LoLin v3) projesinin oluşturulması
- [x] PlatformIO ile `firmware/esp-lock` (NodeMCU-32 v1.3) projesinin oluşturulması
- [x] `web/` altında React web dashboard projesinin oluşturulması
- [x] `api/` altında .NET 10 Minimal API projesinin oluşturulması ve `dotnet build` doğrulaması
- [ ] `esp-lock` yerel kural önbelleği (`SYNC_RULES`), `TIME_SYNC` ve RFID saat aralığı kontrolü
- [ ] `api/` EF Core veritabanı kalıcılığı ve dashboard kimlik doğrulaması
- [ ] `web/` cihaz ve misafir RFID zaman kuralı yönetim formları

---

## Değişiklik Günlüğü (En Yeni Üstte)

| Tarih | Branch | Modül | Yapılan Değişiklik / Özet |
| :--- | :--- | :--- | :--- |
| 2026-12-26 | `feat/api-web-led-test` | `esp-gateway` | LoLin v3 `src/main.cpp` içine `TEST_LED_CMD` (GPIO2 aktif LOW), `TEST_LED_STATE` (`confirmedByDevice: true`) ve WS hata logları eklendi; `pio run -t upload` ile canlı Web ↔ API (WSS) ↔ LoLin v3 LED testi başarıyla doğrulandı. |
| 2026-12-26 | `feat/api-web-led-test` | `api`, `web`, `deploy` | İzole `/test` LED kontrol API'leri (`/test`, `/test/status`, `/test/led`, `/test/led/toggle`, `/test/ws`), canlı WebSocket LED test paneli, hem API hem Web (Vite + Cloudflare Pages Functions) için `.env` tabanlı HTTP Basic Auth, `api/Dockerfile`, `deploy/docker-compose.yml` ve GitHub Actions otomatik Docker dağıtım akışı eklendi. `TEST_LED_CMD` / `TEST_LED_STATE` protokol sözleşmesi `esp-gateway/AGENTS.md` içine not edildi. |
| 2026-12-26 | `main` | `security` | Public repo güvenliği uygulandı: Tüm şifre, token, API key ve IP adresleri yalnızca `.env` dosyalarında tutulacak şekilde `.gitignore`, tüm `AGENTS.md` dosyaları, `api/` (`DotEnvLoader` + `.env.example`) ve `firmware/*` (`load_env.py` + `.env.example`) güncellendi. |
| 2026-12-26 | `main` | `all` | İlk monorepo iskeleti kuruldu: `.gitignore`, `firmware/esp-gateway` (LoLin v3), `firmware/esp-lock` (NodeMCU-32 v1.3), `web` (React+Vite+TS) ve `api` (.NET 10 Minimal API, `dotnet build` 0 uyarı / 0 hata ile doğrulandı). |
| 2026-12-26 | `main` | `firmware` | Kart eşleşmesi kesinleştirildi: `esp-lock` → NodeMCU-32 v1.3 (`nodemcu-32s`), `esp-gateway` → LoLin v3 (`nodemcuv2`). Pin eşlemeleri ve `AGENTS.md` dosyaları güncellendi. |
| 2026-12-26 | `main` | `docs` | Kök `AGENTS.md`, `PROGRESS.md` ve 4 alt proje (`esp-gateway`, `esp-lock`, `api`, `web`) için `AGENTS.md` dosyaları oluşturuldu. |
