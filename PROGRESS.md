# Wi-Fi.Lock — Ortak İlerleme ve Senkronizasyon Günlüğü

> **Kural:** Her geliştirici ve her AI ajanı, tamamladığı her anlamlı görevden sonra bu dosyayı günceller. Böylece 3 ortağın AI ajanları projenin anlık durumunu ve kimin ne üzerinde çalıştığını görebilir.

---

## Mevcut Proje Aşaması

- **Aşama:** `0 — Kurulum & Ajan Dokümantasyonu`
- **Son Güncelleme:** `2026-12-26`

---

## Modül Durum Panosu

| Modül | Dizin | Durum | Son Güncelleyen / Branch | Sıradaki Adım |
| :--- | :--- | :--- | :--- | :--- |
| Kök & Dokümantasyon | `/` | Hazır (İlk sürüm) | `main` | Alt proje iskeletleri oluşturulacak |
| ESP #1 (Gateway) | `firmware/esp-gateway/` | Bekliyor (Sadece `AGENTS.md`) | `main` | PlatformIO projesi oluşturulacak |
| ESP #2 (Lock Controller) | `firmware/esp-lock/` | Bekliyor (Sadece `AGENTS.md`) | `main` | PlatformIO projesi oluşturulacak |
| Backend API | `api/` | Bekliyor (Sadece `AGENTS.md`) | `main` | .NET Minimal API projesi oluşturulacak |
| Web Dashboard | `web/` | Bekliyor (Sadece `AGENTS.md`) | `main` | React (Vite) projesi oluşturulacak |

---

## Aktif İşler / Yol Haritası

- [x] Kök `AGENTS.md`, `PROGRESS.md` ve alt proje `AGENTS.md` dosyalarının oluşturulması
- [ ] PlatformIO ile `firmware/esp-gateway` projesinin oluşturulması
- [ ] PlatformIO ile `firmware/esp-lock` projesinin oluşturulması
- [ ] `web/` altında React web dashboard projesinin oluşturulması
- [ ] `api/` altında .NET Minimal API projesinin oluşturulması
- [ ] `.gitignore` ve örnek secret/env şablonlarının eklenmesi
- [ ] Ortak WebSocket & UART protokol sözleşmesinin kesinleştirilmesi

---

## Değişiklik Günlüğü (En Yeni Üstte)

| Tarih | Branch | Modül | Yapılan Değişiklik / Özet |
| :--- | :--- | :--- | :--- |
| 2026-12-26 | `main` | `firmware` | Kart eşleşmesi kesinleştirildi: `esp-lock` → NodeMCU-32 v1.3 (`nodemcu-32s`), `esp-gateway` → LoLin v3 (`nodemcuv2`). Pin eşlemeleri ve `AGENTS.md` dosyaları güncellendi. |
| 2026-12-26 | `main` | `docs` | Kök `AGENTS.md`, `PROGRESS.md` ve 4 alt proje (`esp-gateway`, `esp-lock`, `api`, `web`) için `AGENTS.md` dosyaları oluşturuldu. |
