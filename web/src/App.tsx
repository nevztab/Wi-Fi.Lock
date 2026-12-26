import { useEffect, useState } from 'react';
import { apiClient } from './api/client';
import { useLockWebSocket } from './hooks/useLockWebSocket';
import type { AccessLogEntry, AuthorizedDevice, RfidGuestCard } from './types/protocol';

export default function App() {
  const { connected, lastMessage } = useLockWebSocket();
  const [lockState, setLockState] = useState<'LOCKED' | 'UNLOCKED'>('LOCKED');
  const [gatewayOnline, setGatewayOnline] = useState(false);
  const [devices, setDevices] = useState<AuthorizedDevice[]>([]);
  const [rfidCards, setRfidCards] = useState<RfidGuestCard[]>([]);
  const [logs, setLogs] = useState<AccessLogEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiClient.getHealth().then((h) => setGatewayOnline(h.gatewayConnected)),
      apiClient.getDevices().then(setDevices),
      apiClient.getRfidCards().then(setRfidCards),
      apiClient.getLogs().then(setLogs),
    ]).catch(() => {
      setStatusMsg('API sunucusuna henüz bağlanılamadı (.env ayarlarını kontrol edin).');
    });
  }, []);

  useEffect(() => {
    if (!lastMessage) return;
    if (lastMessage.type === 'LOCK_STATE') {
      const state = lastMessage.payload.state;
      if (state === 'LOCKED' || state === 'UNLOCKED') {
        setLockState(state);
      }
    } else if (lastMessage.type === 'HEARTBEAT') {
      setGatewayOnline(true);
    }
  }, [lastMessage]);

  const handleUnlock = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await apiClient.unlockDoor();
      setStatusMsg(res.message);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Kilit açma komutu gönderilemedi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container">
      <header className="header">
        <div>
          <h1 style={{ margin: 0 }}>Wi-Fi.Lock</h1>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Yakın Mesafe Wi-Fi & Zaman Kısıtlı RFID Akıllı Kilit Paneli
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <span className={`badge ${connected ? 'ok' : 'err'}`}>
            WS: {connected ? 'Bağlı' : 'Çevrimdışı'}
          </span>
          <span className={`badge ${gatewayOnline ? 'ok' : 'warn'}`}>
            ESP-Gateway: {gatewayOnline ? 'Çevrimiçi' : 'Bekleniyor'}
          </span>
        </div>
      </header>

      <section className="grid">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Kilit Durumu</h3>
          <p style={{ fontSize: '1.4rem', fontWeight: 700, margin: '8px 0 16px' }}>
            {lockState === 'LOCKED' ? '🔒 KİLİTLİ' : '🔓 AÇIK'}
          </p>
          <button className="btn" onClick={handleUnlock} disabled={busy}>
            {busy ? 'Gönderiliyor...' : 'Uzaktan Kapıyı Aç'}
          </button>
          {statusMsg && (
            <p className="muted" style={{ marginTop: 10 }}>
              {statusMsg}
            </p>
          )}
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Yetkili Wi-Fi Cihazları</h3>
          <p style={{ fontSize: '1.8rem', fontWeight: 700, margin: '8px 0' }}>{devices.length}</p>
          <p className="muted">SoftAP yakın mesafe (RSSI) ile otomatik kilit açan cihazlar</p>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Misafir RFID Kartları</h3>
          <p style={{ fontSize: '1.8rem', fontWeight: 700, margin: '8px 0' }}>{rfidCards.length}</p>
          <p className="muted">Gün ve saat aralığı kısıtlı misafir kartları</p>
        </div>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Son Erişim Logları</h3>
        {logs.length === 0 ? (
          <p className="muted">Henüz erişim kaydı yok.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Zaman (UTC)</th>
                <th>Yöntem</th>
                <th>Kimlik</th>
                <th>Sonuç</th>
                <th>Sebep</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id}>
                  <td>{new Date(log.occurredAtUtc).toLocaleString('tr-TR')}</td>
                  <td>{log.method}</td>
                  <td>{log.identifier}</td>
                  <td>{log.granted ? 'İzinli' : 'Reddedildi'}</td>
                  <td>{log.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
