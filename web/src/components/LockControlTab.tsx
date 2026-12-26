import { useState } from 'react';
import { apiClient } from '../api/client';
import type { AccessLogEntry, LockStateSnapshot } from '../types/protocol';

interface Props {
  lockState: LockStateSnapshot;
  gatewayOnline: boolean;
  connectedGateways: string[];
  activeDeviceCount: number;
  totalDeviceCount: number;
  activeRfidCount: number;
  totalRfidCount: number;
  recentLogs: AccessLogEntry[];
  onLockUpdated: (next: LockStateSnapshot) => void;
  onLogAdded: (log: AccessLogEntry) => void;
}

const DURATION_OPTIONS = [
  { label: '3 sn', value: 3000 },
  { label: '4 sn (Varsayılan)', value: 4000 },
  { label: '5 sn', value: 5000 },
  { label: '8 sn', value: 8000 },
];

export function LockControlTab({
  lockState,
  gatewayOnline,
  connectedGateways,
  activeDeviceCount,
  totalDeviceCount,
  activeRfidCount,
  totalRfidCount,
  recentLogs,
  onLockUpdated,
  onLogAdded,
}: Props) {
  const [durationMs, setDurationMs] = useState(4000);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleUnlock = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiClient.unlockDoor(durationMs, 'REMOTE_UNLOCK');
      onLockUpdated(res.lock);
      onLogAdded(res.log);
      setFeedback({ ok: res.queued, text: res.message });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Kilit açma komutu gönderilemedi.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleLock = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiClient.lockDoor();
      onLockUpdated(res.lock);
      onLogAdded(res.log);
      setFeedback({ ok: res.queued, text: res.message });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Kilitleme komutu gönderilemedi.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiClient.syncLockRules();
      setFeedback({ ok: res.synced, text: res.message });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Senkronizasyon gönderilemedi.',
      });
    } finally {
      setBusy(false);
    }
  };

  const isUnlocked = lockState.state === 'UNLOCKED';

  return (
    <main>
      <section className="grid">
        <div className="card card-wide">
          <div className="row-between">
            <h3 style={{ margin: 0 }}>Kapı Kilidi Kontrolü</h3>
            <span className={`badge ${lockState.confirmedByDevice ? 'ok' : 'warn'}`}>
              {lockState.confirmedByDevice ? 'ESP Onaylı' : 'Son Bilinen Durum'}
            </span>
          </div>

          <div className="led-stage">
            <div className={`lock-orb ${isUnlocked ? 'unlocked' : 'locked'}`}>
              {isUnlocked ? '🔓' : '🔒'}
            </div>
            <div>
              <div style={{ fontSize: '1.45rem', fontWeight: 700 }}>
                {isUnlocked ? 'KAPI AÇIK (UNLOCKED)' : 'KAPI KİLİTLİ (LOCKED)'}
              </div>
              <div className="muted">
                Sebep: <code>{lockState.reason}</code> • Kaynak: <code>{lockState.updatedBy}</code>
                {lockState.updatedAtUtc
                  ? ` • ${new Date(lockState.updatedAtUtc).toLocaleTimeString('tr-TR')}`
                  : ''}
              </div>
            </div>
          </div>

          <div className="control-bar">
            <label className="field-inline">
              <span className="muted">Açık kalma süresi:</span>
              <select
                className="input"
                value={durationMs}
                onChange={(e) => setDurationMs(Number(e.target.value))}
                disabled={busy}
              >
                {DURATION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="btn-row">
              <button className="btn btn-ok" onClick={handleUnlock} disabled={busy}>
                {busy ? 'İşleniyor...' : 'Uzaktan Kapıyı Aç'}
              </button>
              <button className="btn btn-danger" onClick={handleLock} disabled={busy}>
                Hemen Kilitle
              </button>
              <button className="btn btn-secondary" onClick={handleSync} disabled={busy}>
                Kuralları ESP&apos;ye Senkronize Et
              </button>
            </div>
          </div>

          {feedback && (
            <div className={`alert ${feedback.ok ? 'alert-ok' : 'alert-warn'}`}>
              {feedback.text}
            </div>
          )}
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Sistem Özeti</h3>
          <div className="stat-list">
            <div className="stat-row">
              <span className="muted">ESP-Gateway</span>
              <span className={`badge ${gatewayOnline ? 'ok' : 'warn'}`}>
                {gatewayOnline
                  ? `Çevrimiçi (${connectedGateways.join(', ') || 'bağlı'})`
                  : 'Çevrimdışı'}
              </span>
            </div>
            <div className="stat-row">
              <span className="muted">Yetkili Wi-Fi Cihazı</span>
              <strong>
                {activeDeviceCount} aktif / {totalDeviceCount} toplam
              </strong>
            </div>
            <div className="stat-row">
              <span className="muted">Misafir RFID Kartı</span>
              <strong>
                {activeRfidCount} aktif / {totalRfidCount} toplam
              </strong>
            </div>
            <div className="stat-row">
              <span className="muted">Güvenlik Modu</span>
              <span className="badge ok">Fail-Secure (Otomatik Kilitlemeli)</span>
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Son Erişim Olayları (Canlı)</h3>
        {recentLogs.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>
            Henüz erişim olayı kaydedilmedi.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Zaman</th>
                  <th>Yöntem</th>
                  <th>Kimlik</th>
                  <th>RSSI</th>
                  <th>Sonuç</th>
                  <th>Sebep</th>
                </tr>
              </thead>
              <tbody>
                {recentLogs.slice(0, 8).map((log) => (
                  <tr key={log.id}>
                    <td>{new Date(log.occurredAtUtc).toLocaleString('tr-TR')}</td>
                    <td>
                      <code>{log.method}</code>
                    </td>
                    <td>
                      <code>{log.identifier}</code>
                    </td>
                    <td>{log.rssi != null ? `${log.rssi} dBm` : '—'}</td>
                    <td>
                      <span className={`badge ${log.granted ? 'ok' : 'err'}`}>
                        {log.granted ? 'İzinli' : 'Reddedildi'}
                      </span>
                    </td>
                    <td>{log.reason}</td>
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
