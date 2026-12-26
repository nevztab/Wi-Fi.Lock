import { useState } from 'react';
import { apiClient } from '../api/client';
import type { LiveWsEvent, TestLedState } from '../types/protocol';

interface Props {
  ledState: TestLedState;
  connectedGateways: string[];
  events: LiveWsEvent[];
  onLedUpdated: (next: TestLedState, gatewayOnline: boolean) => void;
  onClearEvents: () => void;
}

export function LedTestTab({
  ledState,
  connectedGateways,
  events,
  onLedUpdated,
  onClearEvents,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const handleSetLed = async (on: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiClient.setTestLed(on);
      onLedUpdated(res.led, res.gatewayConnected);
      setMsg(res.message);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'LED komutu gönderilemedi.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleLed = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiClient.toggleTestLed();
      onLedUpdated(res.led, res.gatewayConnected);
      setMsg(res.message);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'LED değiştirilemedi.');
    } finally {
      setBusy(false);
    }
  };

  return (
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
            <button className="btn btn-ok" onClick={() => handleSetLed(true)} disabled={busy}>
              LED&apos;i Aç
            </button>
            <button className="btn btn-danger" onClick={() => handleSetLed(false)} disabled={busy}>
              LED&apos;i Kapat
            </button>
            <button className="btn btn-secondary" onClick={handleToggleLed} disabled={busy}>
              Değiştir (Toggle)
            </button>
          </div>

          {msg && (
            <p className="muted" style={{ marginTop: 12, marginBottom: 0 }}>
              {msg}
            </p>
          )}
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Bağlı ESP-Gateway Cihazları</h3>
          {connectedGateways.length === 0 ? (
            <p className="muted">
              Henüz bağlı ESP-Gateway yok. Cihaz <code>/ws/device</code> adresine bağlandığında anlık
              olarak burada görünecektir.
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
          <button className="btn btn-secondary btn-sm" onClick={onClearEvents}>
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
  );
}
