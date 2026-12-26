import { useState, type FormEvent } from 'react';
import { apiClient } from '../api/client';
import type { RfidGuestCard } from '../types/protocol';

interface Props {
  cards: RfidGuestCard[];
  onChanged: (next: RfidGuestCard[]) => void;
}

const DAYS = [
  { label: 'Pzt', bit: 1 },
  { label: 'Sal', bit: 2 },
  { label: 'Çar', bit: 4 },
  { label: 'Per', bit: 8 },
  { label: 'Cum', bit: 16 },
  { label: 'Cmt', bit: 32 },
  { label: 'Paz', bit: 64 },
];

function formatDaysMask(mask: number): string {
  if (mask === 127) return 'Her Gün';
  if (mask === 31) return 'Hafta İçi';
  if (mask === 96) return 'Hafta Sonu';
  return DAYS.filter((d) => (mask & d.bit) !== 0)
    .map((d) => d.label)
    .join(', ');
}

export function RfidCardsTab({ cards, onChanged }: Props) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [guestName, setGuestName] = useState('');
  const [cardUid, setCardUid] = useState('');
  const [daysMask, setDaysMask] = useState(127);
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('10:00');
  const [expiresDate, setExpiresDate] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setGuestName('');
    setCardUid('');
    setDaysMask(127);
    setStartTime('08:00');
    setEndTime('10:00');
    setExpiresDate('');
    setIsActive(true);
  };

  const toggleDay = (bit: number) => {
    setDaysMask((prev) => prev ^ bit);
  };

  const startEdit = (c: RfidGuestCard) => {
    setEditingId(c.id);
    setGuestName(c.guestName);
    setCardUid(c.cardUid);
    setDaysMask(c.allowedDaysMask);
    setStartTime(c.startTimeLocal);
    setEndTime(c.endTimeLocal);
    setExpiresDate(c.expiresAtUtc ? c.expiresAtUtc.slice(0, 10) : '');
    setIsActive(c.isActive);
    setMsg(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (daysMask === 0) {
      setMsg({ ok: false, text: 'En az bir gün seçmelisiniz.' });
      return;
    }

    setBusy(true);
    setMsg(null);
    const expiresAtUtc = expiresDate ? `${expiresDate}T23:59:59Z` : null;

    try {
      if (editingId === null) {
        const created = await apiClient.createRfidCard({
          guestName,
          cardUid: cardUid.toUpperCase(),
          allowedDaysMask: daysMask,
          startTimeLocal: startTime,
          endTimeLocal: endTime,
          expiresAtUtc,
        });
        onChanged([created, ...cards]);
        setMsg({ ok: true, text: `"${created.guestName}" kartı eklendi ve ESP'ye senkronize edildi.` });
      } else {
        const updated = await apiClient.updateRfidCard(editingId, {
          guestName,
          cardUid: cardUid.toUpperCase(),
          allowedDaysMask: daysMask,
          startTimeLocal: startTime,
          endTimeLocal: endTime,
          expiresAtUtc,
          isActive,
        });
        onChanged(cards.map((c) => (c.id === editingId ? updated : c)));
        setMsg({ ok: true, text: `"${updated.guestName}" kartı güncellendi ve ESP'ye senkronize edildi.` });
      }
      resetForm();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'İşlem başarısız.' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (id: number) => {
    setBusy(true);
    setMsg(null);
    try {
      const updated = await apiClient.toggleRfidCard(id);
      onChanged(cards.map((c) => (c.id === id ? updated : c)));
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Durum değiştirilemedi.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (c: RfidGuestCard) => {
    if (!window.confirm(`"${c.guestName}" (${c.cardUid}) kartını silmek istiyor musunuz?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      await apiClient.deleteRfidCard(c.id);
      onChanged(cards.filter((item) => item.id !== c.id));
      if (editingId === c.id) resetForm();
      setMsg({ ok: true, text: `"${c.guestName}" kartı silindi ve ESP kuralları güncellendi.` });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Silme işlemi başarısız.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="stack">
      <section className="card">
        <h3 style={{ marginTop: 0 }}>
          {editingId === null ? 'Yeni Misafir RFID Kartı & Zaman Kuralı' : 'RFID Kartını Düzenle'}
        </h3>
        <form onSubmit={handleSubmit} className="stack">
          <div className="form-grid">
            <label className="field">
              <span>Misafir Adı / Açıklama</span>
              <input
                className="input"
                required
                placeholder="ör. Karşı Komşu — Çiçek Sulama"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
              />
            </label>

            <label className="field">
              <span>RFID Kart UID</span>
              <input
                className="input"
                required
                placeholder="04:A1:B2:C3"
                value={cardUid}
                onChange={(e) => setCardUid(e.target.value)}
              />
            </label>

            <label className="field">
              <span>Başlangıç Saati (TR)</span>
              <input
                className="input"
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </label>

            <label className="field">
              <span>Bitiş Saati (TR)</span>
              <input
                className="input"
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </label>

            <label className="field">
              <span>Bitiş Tarihi (Opsiyonel)</span>
              <input
                className="input"
                type="date"
                value={expiresDate}
                onChange={(e) => setExpiresDate(e.target.value)}
              />
            </label>
          </div>

          <div className="field">
            <div className="row-between">
              <span>İzinli Günler ({formatDaysMask(daysMask) || 'Seçilmedi'})</span>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setDaysMask(127)}
                >
                  Her Gün
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setDaysMask(31)}
                >
                  Hafta İçi
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setDaysMask(96)}
                >
                  Hafta Sonu
                </button>
              </div>
            </div>
            <div className="day-chips">
              {DAYS.map((d) => {
                const selected = (daysMask & d.bit) !== 0;
                return (
                  <button
                    key={d.bit}
                    type="button"
                    className={`day-chip ${selected ? 'selected' : ''}`}
                    onClick={() => toggleDay(d.bit)}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="btn-row">
            <button className="btn btn-ok" type="submit" disabled={busy}>
              {editingId === null ? 'RFID Kartı Ekle' : 'Güncelle'}
            </button>
            {editingId !== null && (
              <button className="btn btn-secondary" type="button" onClick={resetForm}>
                İptal
              </button>
            )}
          </div>
        </form>

        {msg && <div className={`alert ${msg.ok ? 'alert-ok' : 'alert-err'}`}>{msg.text}</div>}
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Tanımlı Misafir RFID Kartları ({cards.length})</h3>
        {cards.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>
            Henüz misafir RFID kartı tanımlanmadı.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Misafir</th>
                  <th>Kart UID</th>
                  <th>Günler</th>
                  <th>Saat Aralığı</th>
                  <th>Geçerlilik</th>
                  <th>Durum</th>
                  <th>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {cards.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.guestName}</strong>
                    </td>
                    <td>
                      <code>{c.cardUid}</code>
                    </td>
                    <td>{formatDaysMask(c.allowedDaysMask)}</td>
                    <td>
                      <code>
                        {c.startTimeLocal} – {c.endTimeLocal}
                      </code>
                    </td>
                    <td>
                      {c.expiresAtUtc ? new Date(c.expiresAtUtc).toLocaleDateString('tr-TR') : 'Süresiz'}
                    </td>
                    <td>
                      <span className={`badge ${c.isActive ? 'ok' : 'err'}`}>
                        {c.isActive ? 'Aktif' : 'Pasif'}
                      </span>
                    </td>
                    <td>
                      <div className="btn-row">
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleToggle(c.id)}
                          disabled={busy}
                        >
                          {c.isActive ? 'Pasif Yap' : 'Aktif Yap'}
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => startEdit(c)}
                          disabled={busy}
                        >
                          Düzenle
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDelete(c)}
                          disabled={busy}
                        >
                          Sil
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
