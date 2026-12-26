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

- **Durum:** React 19 + Vite 6 + TypeScript üzerinde tarayıcı HTTP Basic Auth (`vite.config.ts` — `BASIC_AUTH_USER` / `BASIC_AUTH_PASSWORD` yalnızca sunucu tarafında `.env`'den okunur, istemci paketine gömülmez) ve canlı WebSocket **ESP LED Test Paneli (`/test`)** eklendi.
- **Özellikler:**
  - Vite dev/preview proxy (`/test`, `/api`, `/ws` → `API_PROXY_TARGET`), aynı origin üzerinden tarayıcı Basic Auth uyumlu.
  - Canlı LED durum göstergesi (`TEST_LED_STATE`), Aç/Kapat/Toggle butonları, bağlı `ESP-Gateway` listesi (`GATEWAY_STATUS`) ve canlı WebSocket mesaj akışı.
- **Sıradaki Adım:** `npm install && npm run dev` ile uçtan uca LED testi; ardından cihaz/RFID zaman kuralı yönetim formları eklenecek.
- **Son Güncelleme (2026-12-26):** HTTP Basic Auth ve canlı ESP LED test paneli eklendi (`feat/api-web-led-test`).
