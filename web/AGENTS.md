# Web Dashboard (`web`) — AI Ajan Rehberi

> **Önce Oku:** Kök [`AGENTS.md`](../../AGENTS.md) ve [`PROGRESS.md`](../../PROGRESS.md) dosyalarını incele.

---

## 1. Modülün Sorumluluğu

`web/`, kullanıcıların kapı kilidini gerçek zamanlı izleyip yönetebildiği **React** web uygulamasıdır.

### Temel Ekranlar ve Özellikler
1. **Genel Bakış (Dashboard):**
   - `esp-gateway` ve `esp-lock` çevrimiçi/çevrimdışı durumu.
   - Anlık kilit durumu (`Kilitli` / `Açık`) ve tek tıkla uzaktan **Kapıyı Aç** butonu.
   - Son erişim olaylarının (canlı WebSocket akışı) özeti.
2. **Yetkili Wi-Fi Cihazları (Yakın Mesafe Kilit Açma):**
   - Cihaz ekleme/düzenleme/silme (Cihaz adı, MAC / kimlik, aktif/pasif, prototip RSSI yakınlık eşiği).
3. **Misafir RFID Kartları & Zaman Kuralları:**
   - RFID kart tanımlama (Kart UID, misafir adı — ör. "Karşı Komşu / Çiçek Sulama").
   - Haftanın günleri ve saat aralığı seçimi (ör. Her gün `08:00 - 10:00`, isteğe bağlı geçerlilik bitiş tarihi).
   - Kartı tek tıkla aktif/pasif yapabilme.
4. **Erişim Günlüğü (Access Logs):**
   - Tarih, yöntem (Wi-Fi Yakınlık / RFID / Uzaktan), kullanıcı/kart ve sonuç (İzinli / Reddedildi + sebep) filtreleme ve listeleme.

---

## 2. Teknik Yığın (Planlanan)

- **Framework:** React + Vite + TypeScript
- **İletişim:** REST (`fetch` / API client) + Native `WebSocket` (otomatik reconnect destekli hook)
- **Stil / UI:** *(Kurulumda kesinleştirilecek — ör. Tailwind CSS)*

---

## 3. Planlanan Dizin Yapısı

```text
web/
├── AGENTS.md
├── package.json
├── .env.example        # VITE_API_URL, VITE_WS_URL
└── src/
    ├── api/            # REST istemci fonksiyonları
    ├── hooks/          # useLockWebSocket vb.
    ├── types/          # API ve WebSocket ortak TypeScript tipleri
    ├── components/     # Tekrar kullanılabilir UI bileşenleri
    └── pages/          # Dashboard, Devices, RfidGuests, Logs
```

---

## 4. Geliştirme Kuralları

- **Ortam Değişkenleri & IP Adresleri (PUBLIC REPO):** Bulut API/WebSocket IP veya domain adreslerini, API key'leri veya gizli bilgileri kod içine ASLA sabit yazma; tümünü `web/.env` içinde (`VITE_API_URL`, `VITE_WS_URL`) tut. `.env` ASLA commit edilmez; repo'da yalnızca `web/.env.example` bulunur.
- **Tip Güvenliği:** API DTO'ları ve WebSocket mesaj tipleri `src/types/` altında tanımlanır ve `api/` sözleşmesiyle senkron tutulur.
- **WebSocket Dayanıklılığı:** Bağlantı koptuğunda kullanıcıya görsel durum göster (Bağlanıyor / Çevrimdışı) ve otomatik yeniden bağlan.
- **Doğrulama:** Değişiklik sonrası `npm run build` (ve varsa lint/test) hatasız geçmelidir.

---

## 5. Mevcut Durum & Son Değişiklikler

- **Durum:** React 19 + Vite 6 + TypeScript üzerinde 5 sekmeli tam kilit yönetim paneli (`Kilit Yönetimi`, `Wi-Fi Cihazları`, `Misafir RFID`, `Erişim Logları`, `LED Test`) ve HTTP Basic Auth (yerelde `vite.config.ts`, Cloudflare Pages'te `functions/_middleware.ts`) tamamlandı.
- **Bileşenler (`src/components/`):**
  - `LockControlTab.tsx` — Canlı `LOCKED/UNLOCKED` durumu, süre seçmeli uzaktan kilit açma, hemen kilitleme, kuralları ESP'ye senkronize etme ve son canlı erişim olayları.
  - `DevicesTab.tsx` — Hotspot'a bağlı cihazların canlı listesi (`AP_STATIONS`, anlık RSSI + "Seç & Yetkilendir" / "Hızlı Ekle" / "ESP'den Yenile") ve yetkili Wi-Fi cihazı ekleme, düzenleme, RSSI eşiği ayarlama, aktif/pasif toggle ve silme.
  - `RfidCardsTab.tsx` — Misafir RFID kartı, gün bitmask seçici (`Her Gün`, `Hafta İçi`, `Hafta Sonu` kısayolları), saat aralığı, opsiyonel bitiş tarihi, düzenleme, toggle ve silme.
  - `LogsTab.tsx` — Canlı WebSocket akışı üstünde anlık istemci taraflı filtreleme (`method`, `granted`, metin arama) ve canlı temizleme (`LOGS_CLEARED`).
  - `DiagnosticsTab.tsx` — Her iki ESP için canlı telemetri (`rssi`, `freeHeap`, `lockUartAlive`), aktif durum kodu rozeti ve animasyonlu LED hata kodları rehberi.
  - `LedTestTab.tsx` — İzole `/test` ESP LED kontrolü ve canlı WebSocket akışı.
- **Canlı Senkronizasyon:** `RULES_UPDATED`, `ACCESS_EVENT`, `LOCK_STATE`, `AP_STATIONS`, `GATEWAY_STATUS` ve `LOGS_CLEARED` olaylarıyla tüm sekmeler sayfa yenilemeden anlık güncellenir; ESP veya WS koptuğunda sağ üst rozet anında kırmızı `Çevrimdışı` durumuna düşer.
- **Son Güncelleme (2026-12-27):** Log tablolarında (`LogsTab`, `LockControlTab`) cihaz/misafir adı (`displayName`) gösterimi + isme göre arama ve üst çubukta başarılı girişler için tarayıcı bildirimi (`Notification` API) aç/kapat kontrolü eklendi (`feat/api-web-log-names-notifications`).
