import { useState, type FormEvent } from 'react';
import { apiClient } from '../api/client';
import type { AuthorizedDevice } from '../types/protocol';

interface Props {
  devices: AuthorizedDevice[];
  onChanged: (next: AuthorizedDevice[]) => void;
}

export function DevicesTab({ devices, onChanged }: Props) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [macAddress, setMacAddress] = useState('');
  const [rssiThreshold, setRssiThreshold] = useState(-45);
  const [isActive, setIsActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setMacAddress('');
    setRssiThreshold(-45);
    setIsActive(true);
  };

  const startEdit = (d: AuthorizedDevice) => {
    setEditingId(d.id);
    setName(d.name);
    setMacAddress(d.macAddress);
    setRssiThreshold(d.rssiThreshold);
    setIsActive(d.isActive);
    setMsg(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (editingId === null) {
        const created = await apiClient.createDevice({
          name,
          macAddress: macAddress.toUpperCase(),
          rssiThreshold,
        });
        onChanged([created, ...devices]);
        setMsg({ ok: true, text: `"${created.name}" eklendi ve ESP'ye senkronize edildi.` });
      } else {
        const updated = await apiClient.updateDevice(editingId, {
          name,
          macAddress: macAddress.toUpperCase(),
          rssiThreshold,
          isActive,
        });
        onChanged(devices.map((d) => (d.id === editingId ? updated : d)));
        setMsg({ ok: true, text: `"${updated.name}" güncellendi ve ESP'ye senkronize edildi.` });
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
      const updated = await apiClient.toggleDevice(id);
      onChanged(devices.map((d) => (d.id === id ? updated : d)));
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Durum değiştirilemedi.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (d: AuthorizedDevice) => {
    if (!window.confirm(`"${d.name}" (${d.macAddress}) cihazını silmek istiyor musunuz?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      await apiClient.deleteDevice(d.id);
      onChanged(devices.filter((item) => item.id !== d.id));
      if (editingId === d.id) resetForm();
      setMsg({ ok: true, text: `"${d.name}" silindi ve ESP kuralları güncellendi.` });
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
          {editingId === null ? 'Yeni Yetkili Wi-Fi Cihazı Ekle' : 'Cihazı Düzenle'}
        </h3>
        <form onSubmit={handleSubmit} className="form-grid">
          <label className="field">
            <span>Cihaz Adı</span>
            <input
              className="input"
              required
              placeholder="ör. Ahmet'in Telefonu"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>

          <label className="field">
            <span>MAC Adresi</span>
            <input
              className="input"
              required
              placeholder="AA:BB:CC:DD:EE:FF"
              value={macAddress}
              onChange={(e) => setMacAddress(e.target.value)}
            />
          </label>

          <label className="field">
            <span>RSSI Yakınlık Eşiği ({rssiThreshold} dBm)</span>
            <input
              type="range"
              min={-80}
              max={-25}
              step={1}
              value={rssiThreshold}
              onChange={(e) => setRssiThreshold(Number(e.target.value))}
            />
            <span className="muted" style={{ fontSize: '0.78rem' }}>
              Yüksek değer (-35 dBm) = çok yakın mesafe, düşük (-70 dBm) = daha uzak
            </span>
          </label>

          <div className="btn-row" style={{ alignItems: 'end' }}>
            <button className="btn btn-ok" type="submit" disabled={busy}>
              {editingId === null ? 'Cihaz Ekle' : 'Güncelle'}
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
        <h3 style={{ marginTop: 0 }}>Kayıtlı Wi-Fi Cihazları ({devices.length})</h3>
        {devices.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>
            Henüz yetkili cihaz eklenmedi. Eklediğiniz cihazlar otomatik olarak `SYNC_RULES` ile ESP&apos;ye
            iletilir.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Cihaz Adı</th>
                  <th>MAC Adresi</th>
                  <th>RSSI Eşiği</th>
                  <th>Durum</th>
                  <th>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <strong>{d.name}</strong>
                    </td>
                    <td>
                      <code>{d.macAddress}</code>
                    </td>
                    <td>{d.rssiThreshold} dBm</td>
                    <td>
                      <span className={`badge ${d.isActive ? 'ok' : 'err'}`}>
                        {d.isActive ? 'Aktif' : 'Pasif'}
                      </span>
                    </td>
                    <td>
                      <div className="btn-row">
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleToggle(d.id)}
                          disabled={busy}
                        >
                          {d.isActive ? 'Pasif Yap' : 'Aktif Yap'}
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => startEdit(d)}
                          disabled={busy}
                        >
                          Düzenle
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDelete(d)}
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
