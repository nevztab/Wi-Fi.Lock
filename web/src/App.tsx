import { useEffect, useState } from 'react';
import { apiClient } from './api/client';
import { useLockWebSocket } from './hooks/useLockWebSocket';
import type {
  AccessLogEntry,
  AuthorizedDevice,
  RfidGuestCard,
  TestLedState,
} from './types/protocol';

type ActiveTab = 'test' | 'dashboard';

export default function App() {
  const { connected, lastMessage, events, clearEvents } = useLockWebSocket('/test/ws');
  const [activeTab, setActiveTab] = useState<ActiveTab>('test');

  // Test LED durumu (/test/*)
  const [ledState, setLedState] = useState<TestLedState>({
    isOn: false,
    confirmedByDevice: false,
    updatedBy: 'init',
    updatedAtUtc: null,
  });
  const [connectedGateways, setConnectedGateways] = useState<string[]>([]);
  const [ledBusy, setLedBusy] = useState(false);
  const [testMsg, setTestMsg] = useState<string | null>(null);

  // Ana kilit paneli durumu (/api/*)
  const [lockState, setLockState] = useState<'LOCKED' | 'UNLOCKED'>('LOCKED');
  const [gatewayOnline, setGatewayOnline] = useState(false);
  const [devices, setDevices] = useState<AuthorizedDevice[]>([]);
  const [rfidCards, setRfidCards] = useState<RfidGuestCard[]>([]);
  const [logs, setLogs] = useState<AccessLogEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiClient.getTestStatus().then((st) => {
        setGatewayOnline(st.gatewayConnected);
        setConnectedGateways(st.connectedGateways ?? []);
        setLedState(st.led);
      }),
      apiClient.getDevices().then(setDevices),
      apiClient.getRfidCards().then(setRfidCards),
      apiClient.getLogs().then(setLogs),
    ]).catch(() => {
      setTestMsg('API sunucusuna henüz bağlanılamadı (.env ve tarayıcı şifresini kontrol edin).');
    });
  }, []);

  useEffect(() => {
    if (!lastMessage) return;

    if (lastMessage.type === 'TEST_LED_STATE') {
      const p = lastMessage.payload;
      setLedState({
        isOn: Boolean(p.on),
        confirmedByDevice: Boolean(p.confirmedByDevice),
        updatedBy: typeof p.updatedBy === 'string' ? p.updatedBy : lastMessage.source ?? 'esp',
        updatedAtUtc: typeof p.updatedAtUtc === 'string' ? p.updatedAtUtc : lastMessage.timestamp ?? null,
      });
    } else if (lastMessage.type === 'GATEWAY_STATUS') {
      const p = lastMessage.payload;
      setGatewayOnline(Boolean(p.gatewayConnected));
      if (Array.isArray(p.connectedGateways)) {
        setConnectedGateways(p.connectedGateways.filter((x): x is string => typeof x === 'string'));
      }
    } else if (lastMessage.type === 'LOCK_STATE') {
      const state = lastMessage.payload.state;
      if (state === 'LOCKED' || state === 'UNLOCKED') {
        setLockState(state);
      }
    } else if (lastMessage.type === 'HEARTBEAT') {
      setGatewayOnline(true);
    }
  }, [lastMessage]);

  const handleSetLed = async (on: boolean) => {
    setLedBusy(true);
    setTestMsg(null);
    try {
      const res = await apiClient.setTestLed(on);
      setGatewayOnline(res.gatewayConnected);
      setLedState(res.led);
      setTestMsg(res.message);
    } catch (err) {
      setTestMsg(err instanceof Error ? err.message : 'LED komutu gönderilemedi.');
    } finally {
      setLedBusy(false);
    }
  };

  const handleToggleLed = async () => {
    setLedBusy(true);
    setTestMsg(null);
    try {
      const res = await apiClient.toggleTestLed();
      setGatewayOnline(res.gatewayConnected);
      setLedState(res.led);
      setTestMsg(res.message);
    } catch (err) {
      setTestMsg(err instanceof Error ? err.message : 'LED değiştirilemedi.');
    } finally {
      setLedBusy(false);
    }
  };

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
            Yakın Mesafe Wi-Fi &amp; Zaman Kısıtlı RFID Akıllı Kilit Paneli
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <span className={`badge ${connected ? 'ok' : 'err'}`}>
            WS: {connected ? 'Bağlı' : 'Çevrimdışı'}
          </span>
          <span className={`badge ${gatewayOnline ? 'ok' : 'warn'}`}>
            ESP-Gateway: {gatewayOnline ? `Çevrimiçi (${connectedGateways.length || 1})` : 'Bekleniyor'}
          </span>
        </div>
      </header>

      <nav className="tabs">
        <button
          className={`tab ${activeTab === 'test' ? 'active' : ''}`}
          onClick={() => setActiveTab('test')}
        >
          ESP LED Test Paneli (/test)
        </button>
        <button
          className={`tab ${activeTab === 'dashboard' ? 'active' : ''}`}
          onClick={() => setActiveTab('dashboard')}
        >
          Ana Kilit Paneli (/api)
        </button>
      </nav>

      {activeTab === 'test' ? (
        <main>
          <section className="grid">
            <div className="card">
              <div className="row-between">
                <h3 style={{ margin: 0 }}>ESP Dahili LED Kontrolü</h3>
                <span className={`badge ${ledState.confirmedByDevice ? 'ok' : 'warn'}`}>
                  {ledState.confirmedByDevice ? 'ESP Onaylı' : 'Komut / Bekleniyor'}
                </span>
              </div>

              <div className="led-stage">
                <div className={`led-bulb ${ledState.isOn ? 'on' : 'off'}`} />
                <div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>
                    {ledState.isOn ? 'LED AÇIK (ON)' : 'LED KAPALI (OFF)'}
                  </div>
                  <div className="muted">
                    Son güncelleyen: <code>{ledState.updatedBy}</code>
                    {ledState.updatedAtUtc
                      ? ` • ${new Date(ledState.updatedAtUtc).toLocaleTimeString('tr-TR')}`
                      : ''}
                  </div>
                </div>
              </div>

              <div className="btn-row">
                <button className="btn btn-ok" onClick={() => handleSetLed(true)} disabled={ledBusy}>
                  LED&apos;i Aç
                </button>
                <button className="btn btn-danger" onClick={() => handleSetLed(false)} disabled={ledBusy}>
                  LED&apos;i Kapat
                </button>
                <button className="btn btn-secondary" onClick={handleToggleLed} disabled={ledBusy}>
                  Değiştir (Toggle)
                </button>
              </div>

              {testMsg && (
                <p className="muted" style={{ marginTop: 12, marginBottom: 0 }}>
                  {testMsg}
                </p>
              )}
            </div>

            <div className="card">
              <h3 style={{ marginTop: 0 }}>Bağlı ESP-Gateway Cihazları</h3>
              {connectedGateways.length === 0 ? (
                <p className="muted">
                  Henüz bağlı ESP-Gateway yok. Cihaz <code>/ws/device</code> adresine bağlandığında
                  anlık olarak burada görünecektir.
                </p>
              ) : (
                <ul className="device-list">
                  {connectedGateways.map((id) => (
                    <li key={id}>
                      <span className="badge ok">Çevrimiçi</span> <code>{id}</code>
                    </li>
                  ))}
                </ul>
              )}
              <p className="muted" style={{ marginTop: 12, marginBottom: 0 }}>
                Test API dizini: <code>/test/led</code>, <code>/test/led/toggle</code>,{' '}
                <code>/test/status</code>, <code>/test/ws</code>
              </p>
            </div>
          </section>

          <section className="card">
            <div className="row-between" style={{ marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Canlı WebSocket Akışı ({events.length})</h3>
              <button className="btn btn-secondary btn-sm" onClick={clearEvents}>
                Temizle
              </button>
            </div>
            {events.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                WebSocket üzerinden mesaj bekleniyor...
              </p>
            ) : (
              <div className="ws-feed">
                {events.map((ev) => (
                  <div key={ev.id} className="ws-line">
                    <span className="muted">[{ev.receivedAt}]</span>{' '}
                    <span className="badge ok" style={{ fontSize: '0.72rem', padding: '2px 7px' }}>
                      {ev.envelope.type}
                    </span>{' '}
                    <code>{JSON.stringify(ev.envelope.payload)}</code>
                  </div>
                ))}
              </div>
            )}
          </section>
        </main>
      ) : (
        <main>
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
        </main>
      )}
    </div>
  );
}
