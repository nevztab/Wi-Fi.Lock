import { useRef, useState, type FormEvent } from 'react';
import { apiClient } from '../api/client';
import type { ApStationInfo, AuthorizedDevice } from '../types/protocol';

interface Props {
  devices: AuthorizedDevice[];
  apStations: ApStationInfo[];
  apStationsUpdatedAt: string | null;
  gatewayOnline: boolean;
  onChanged: (next: AuthorizedDevice[]) => void;
}

function getSignalBadge(rssi: number): { label: string; cls: string } {
  if (rssi >= -45) return { label: 'Çok Yakın', cls: 'ok' };
  if (rssi >= -60) return { label: 'Yakın', cls: 'ok' };
  if (rssi >= -72) return { label: 'Orta', cls: 'warn' };
  return { label: 'Uzak', cls: 'err' };
}

function clampThreshold(rssi: number): number {
  return Math.max(-80, Math.min(-25, rssi - 3));
}

export function DevicesTab({
  devices,
  apStations,
  apStationsUpdatedAt,
  gatewayOnline,
  onChanged,
}: Props) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [macAddress, setMacAddress] = useState('');
  const [rssiThreshold, setRssiThreshold] = useState(-45);
  const [isActive, setIsActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [stationMsg, setStationMsg] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setMacAddress('');
    setRssiThreshold(-45);
    setIsActive(true);
  };

  const startEdit = (d: AuthorizedDevice, overrideRssi?: number) => {
    setEditingId(d.id);
    setName(d.name);
    setMacAddress(d.macAddress);
    setRssiThreshold(overrideRssi !== undefined ? clampThreshold(overrideRssi) : d.rssiThreshold);
    setIsActive(d.isActive);
    setMsg(null);
    nameInputRef.current?.focus();
  };

  const selectStationForAuth = (st: ApStationInfo) => {
    const existing = devices.find((d) => d.macAddress.toUpperCase() === st.macAddress.toUpperCase());
    if (existing) {
      startEdit(existing, st.rssi);
      setMsg({
        ok: true,
        text: `"${existing.name}" formu canlı RSSI (${st.rssi} dBm) baz alınarak dolduruldu.`,
      });
      return;
    }

    setEditingId(null);
    setMacAddress(st.macAddress.toUpperCase());
    setRssiThreshold(clampThreshold(st.rssi));
    setName(`Cihaz-${st.macAddress.slice(-5).replace(':', '')}`);
    setIsActive(true);
    setMsg({
      ok: true,
      text: `${st.macAddress} (${st.rssi} dBm) seçildi. İstersen cihaz adını ve eşiği düzenleyip "Cihaz Ekle" butonuna bas.`,
    });
    nameInputRef.current?.focus();
  };

  const handleQuickAuthorize = async (st: ApStationInfo) => {
    setBusy(true);
    setMsg(null);
    try {
      const created = await apiClient.createDevice({
        name: `Cihaz-${st.macAddress.slice(-5).replace(':', '')}`,
        macAddress: st.macAddress.toUpperCase(),
        rssiThreshold: clampThreshold(st.rssi),
      });
      onChanged([created, ...devices]);
      setMsg({
        ok: true,
        text: `${created.macAddress} hızlı yetkilendirildi (${created.rssiThreshold} dBm) ve ESP'ye senkronize edildi.`,
      });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Yetkilendirme başarısız.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshStations = async () => {
    setRefreshing(true);
    setStationMsg(null);
    try {
      const res = await apiClient.refreshApStations();
      setStationMsg(res.message);
    } catch (err) {
      setStationMsg(err instanceof Error ? err.message : 'Liste yenilenemedi.');
    } finally {
      setRefreshing(false);
    }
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
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div>
            <h3 style={{ margin: 0 }}>Hotspot&apos;a Bağlı Cihazlar (Canlı — {apStations.length})</h3>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              ESP32 SoftAP ağına bağlı cihazları ve anlık RSSI değerlerini görüp tek tıkla yetkilendirebilirsin.
              {apStationsUpdatedAt
                ? ` Son güncelleme: ${new Date(apStationsUpdatedAt).toLocaleTimeString('tr-TR')}`
                : ''}
            </p>
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={handleRefreshStations}
            disabled={refreshing || !gatewayOnline}
          >
            {refreshing ? 'İsteniyor...' : "ESP'den Yenile"}
          </button>
        </div>

        {stationMsg && (
          <div className="alert alert-ok" style={{ marginBottom: 12, marginTop: 0 }}>
            {stationMsg}
          </div>
        )}

        {apStations.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>
            {gatewayOnline
              ? "Şu anda ESP32 Hotspot'una bağlı cihaz görünmüyor (veya ESP henüz AP_STATIONS göndermedi)."
              : 'ESP-Gateway çevrimdışı; bağlandığında hotspot cihazları burada canlı listelenecek.'}
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>MAC Adresi</th>
                  <th>Canlı RSSI</th>
                  <th>IP</th>
                  <th>Yetki Durumu</th>
                  <th>İşlem</th>
                </tr>
              </thead>
              <tbody>
                {apStations.map((st) => {
                  const matched = devices.find(
                    (d) => d.macAddress.toUpperCase() === st.macAddress.toUpperCase(),
                  );
                  const sig = getSignalBadge(st.rssi);
                  return (
                    <tr key={st.macAddress}>
                      <td>
                        <code>{st.macAddress}</code>
                      </td>
                      <td>
                        <strong>{st.rssi} dBm</strong>{' '}
                        <span className={`badge ${sig.cls}`} style={{ marginLeft: 6 }}>
                          {sig.label}
                        </span>
                      </td>
                      <td className="muted">{st.ip || '—'}</td>
                      <td>
                        {matched ? (
                          <span className={`badge ${matched.isActive ? 'ok' : 'warn'}`}>
                            Yetkili: {matched.name} ({matched.rssiThreshold} dBm)
                          </span>
                        ) : (
                          <span className="badge err">Yetkisiz</span>
                        )}
                      </td>
                      <td>
                        <div className="btn-row">
                          {matched ? (
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => selectStationForAuth(st)}
                              disabled={busy}
                            >
                              Eşiği Bu RSSI&apos;ye Göre Düzenle
                            </button>
                          ) : (
                            <>
                              <button
                                className="btn btn-ok btn-sm"
                                onClick={() => selectStationForAuth(st)}
                                disabled={busy}
                              >
                                Seç &amp; Yetkilendir
                              </button>
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => handleQuickAuthorize(st)}
                                disabled={busy}
                              >
                                Hızlı Ekle
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>
          {editingId === null ? 'Yetkili Wi-Fi Cihazı Ekle' : 'Cihazı Düzenle'}
        </h3>
        <form onSubmit={handleSubmit} className="form-grid">
          <label className="field">
            <span>Cihaz Adı</span>
            <input
              ref={nameInputRef}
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
