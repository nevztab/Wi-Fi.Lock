import type { AccessLogEntry, LockStateSnapshot } from '../types/protocol';

export interface GatewayTelemetry {
  rssi: number | null;
  freeHeap: number | null;
  lockUartAlive: boolean | null;
  lastHeartbeatAt: string | null;
}

interface Props {
  gatewayOnline: boolean;
  connectedGateways: string[];
  telemetry: GatewayTelemetry;
  lockState: LockStateSnapshot;
  activeDeviceCount: number;
  activeRfidCount: number;
  recentLogs: AccessLogEntry[];
}

interface LedCodeRow {
  code: string;
  pattern: string;
  animClass: string;
  severity: 'ok' | 'warn' | 'err';
  meaning: string;
  action: string;
}

const GATEWAY_CODES: LedCodeRow[] = [
  {
    code: 'OK',
    pattern: '1 kısa flaş / 2 sn',
    animClass: 'blink-1',
    severity: 'ok',
    meaning: 'Wi-Fi + Bulut WebSocket + esp-lock UART tümü sağlıklı.',
    action: 'Her şey normal çalışıyor.',
  },
  {
    code: 'ERR_WIFI',
    pattern: 'Hızlı sürekli flaş (150 ms)',
    animClass: 'blink-fast',
    severity: 'err',
    meaning: 'Ev/ofis Wi-Fi ağına bağlı değil.',
    action: 'Router bağlantısını ve firmware/esp-gateway/.env Wi-Fi bilgilerini kontrol et.',
  },
  {
    code: 'ERR_WS',
    pattern: '2 kısa flaş / 2 sn',
    animClass: 'blink-2',
    severity: 'err',
    meaning: 'Wi-Fi bağlı ancak Bulut WebSocket (/ws/device) bağlantısı yok.',
    action: 'API sunucusu, internet çıkışı ve DEVICE_TOKEN değerini kontrol et.',
  },
  {
    code: 'ERR_UART',
    pattern: '3 kısa flaş / 2 sn',
    animClass: 'blink-3',
    severity: 'warn',
    meaning: "Bulut WS bağlı ancak esp-lock'tan 18 sn'dir UART verisi gelmiyor.",
    action: 'LoLin D5/D6 ↔ NodeMCU-32 GPIO 17/16 çapraz bağlantısını ve ortak GND kablosunu kontrol et.',
  },
  {
    code: 'TEST_LED_CMD',
    pattern: 'Sabit yanık (30 sn)',
    animClass: 'blink-solid',
    severity: 'ok',
    meaning: 'Manuel LED test modu aktif (30 sn sonra normale döner).',
    action: 'LED Test sekmesinden kontrol edilebilir.',
  },
];

const LOCK_CODES: LedCodeRow[] = [
  {
    code: 'OK',
    pattern: '1 kısa flaş / 2 sn',
    animClass: 'blink-1',
    severity: 'ok',
    meaning: 'Kilitli, saat (TIME_SYNC) ve yetki kuralları hazır.',
    action: 'Her şey normal çalışıyor.',
  },
  {
    code: 'UNLOCKED',
    pattern: 'Sabit yanık',
    animClass: 'blink-solid',
    severity: 'ok',
    meaning: 'Kilit AÇIK — Solenoid röle (GPIO 26) aktif.',
    action: 'Süre dolunca otomatik olarak tekrar kilitlenir.',
  },
  {
    code: 'ERR_NO_TIME',
    pattern: '2 kısa flaş / 2 sn',
    animClass: 'blink-2',
    severity: 'warn',
    meaning: 'TIME_SYNC henüz alınmadı; zaman kısıtlı RFID kartlar güvenlik gereği reddedilir.',
    action: 'esp-gateway bağlantısını ve UART kablosunu kontrol et.',
  },
  {
    code: 'ERR_NO_RULES',
    pattern: '3 kısa flaş / 2 sn',
    animClass: 'blink-3',
    severity: 'warn',
    meaning: 'Saat senkronize ama tanımlı aktif Wi-Fi cihazı veya RFID kartı yok.',
    action: 'Wi-Fi Cihazları veya Misafir RFID sekmesinden en az bir kural ekle.',
  },
  {
    code: 'ERR_DENIED / ERR_JSON',
    pattern: '4 hızlı flaş (1.8 sn)',
    animClass: 'blink-fast',
    severity: 'err',
    meaning: 'Yetkisiz/saat dışı erişim denemesi veya bozuk UART JSON paketi.',
    action: 'Erişim Logları sekmesinden reddedilen deneme sebebini incele.',
  },
];

export function DiagnosticsTab({
  gatewayOnline,
  connectedGateways,
  telemetry,
  lockState,
  activeDeviceCount,
  activeRfidCount,
  recentLogs,
}: Props) {
  // Canlı aktif gateway durum kodu
  const activeGatewayCode = !gatewayOnline
    ? 'ERR_WS'
    : telemetry.lockUartAlive === false
      ? 'ERR_UART'
      : 'OK';

  // Canlı aktif lock durum kodu
  const lastDenied = recentLogs.find((l) => !l.granted);
  const activeLockCode =
    lockState.state === 'UNLOCKED'
      ? 'UNLOCKED'
      : !gatewayOnline || telemetry.lockUartAlive === false
        ? 'ERR_NO_TIME'
        : activeDeviceCount === 0 && activeRfidCount === 0
          ? 'ERR_NO_RULES'
          : 'OK';

  return (
    <main className="stack">
      <section className="grid">
        <div className="card">
          <div className="row-between" style={{ marginBottom: 12 }}>
            <div>
              <h3 style={{ margin: 0 }}>ESP #1 — Gateway (LoLin v3)</h3>
              <p className="muted" style={{ margin: '4px 0 0' }}>
                Dahili LED: <code>GPIO 2 (D4, Aktif LOW)</code>
              </p>
            </div>
            <span
              className={`badge ${
                activeGatewayCode === 'OK'
                  ? 'ok'
                  : activeGatewayCode === 'ERR_UART'
                    ? 'warn'
                    : 'err'
              }`}
            >
              {activeGatewayCode}
            </span>
          </div>

          <div className="stat-list">
            <div className="stat-row">
              <span className="muted">Bağlı Cihaz</span>
              <code>{gatewayOnline ? connectedGateways.join(', ') || 'esp-gateway-01' : 'Çevrimdışı'}</code>
            </div>
            <div className="stat-row">
              <span className="muted">Wi-Fi Sinyal (RSSI)</span>
              <strong>{telemetry.rssi != null ? `${telemetry.rssi} dBm` : '—'}</strong>
            </div>
            <div className="stat-row">
              <span className="muted">Boş Bellek (Free Heap)</span>
              <strong>
                {telemetry.freeHeap != null
                  ? `${telemetry.freeHeap.toLocaleString('tr-TR')} byte`
                  : '—'}
              </strong>
            </div>
            <div className="stat-row">
              <span className="muted">esp-lock UART Köprüsü</span>
              <span
                className={`badge ${
                  telemetry.lockUartAlive === true
                    ? 'ok'
                    : telemetry.lockUartAlive === false
                      ? 'err'
                      : 'warn'
                }`}
              >
                {telemetry.lockUartAlive === true
                  ? 'Canlı (OK)'
                  : telemetry.lockUartAlive === false
                    ? 'ERR_UART (Veri Yok)'
                    : 'Bekleniyor'}
              </span>
            </div>
            <div className="stat-row">
              <span className="muted">Son Heartbeat</span>
              <span className="muted">
                {telemetry.lastHeartbeatAt
                  ? new Date(telemetry.lastHeartbeatAt).toLocaleTimeString('tr-TR')
                  : '—'}
              </span>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="row-between" style={{ marginBottom: 12 }}>
            <div>
              <h3 style={{ margin: 0 }}>ESP #2 — Lock Controller (NodeMCU-32)</h3>
              <p className="muted" style={{ margin: '4px 0 0' }}>
                Dahili Mavi LED: <code>GPIO 2 (Aktif HIGH)</code>
              </p>
            </div>
            <span
              className={`badge ${
                activeLockCode === 'OK' || activeLockCode === 'UNLOCKED' ? 'ok' : 'warn'
              }`}
            >
              {activeLockCode}
            </span>
          </div>

          <div className="stat-list">
            <div className="stat-row">
              <span className="muted">Kilit Durumu</span>
              <strong>
                {lockState.state === 'UNLOCKED' ? '🔓 AÇIK' : '🔒 KİLİTLİ'} ({lockState.reason})
              </strong>
            </div>
            <div className="stat-row">
              <span className="muted">Aktif Kural Sayısı</span>
              <strong>
                {activeDeviceCount} Wi-Fi Cihazı • {activeRfidCount} RFID Kart
              </strong>
            </div>
            <div className="stat-row">
              <span className="muted">Son Reddedilen Erişim</span>
              {lastDenied ? (
                <span className="badge err">
                  {lastDenied.method}: {lastDenied.reason}
                </span>
              ) : (
                <span className="muted">Yok</span>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>ESP #1 (LoLin v3 / Gateway) — LED Hata Kodları</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>LED</th>
                <th>Kod</th>
                <th>Flaş Deseni</th>
                <th>Anlamı</th>
                <th>Kontrol / Çözüm</th>
              </tr>
            </thead>
            <tbody>
              {GATEWAY_CODES.map((row) => {
                const isActive = row.code === activeGatewayCode;
                return (
                  <tr key={row.code} className={isActive ? 'row-highlight' : undefined}>
                    <td>
                      <span className={`diag-led ${row.severity} ${row.animClass}`} />
                    </td>
                    <td>
                      <span className={`badge ${row.severity}`}>{row.code}</span>
                      {isActive && (
                        <span className="muted" style={{ marginLeft: 6, fontSize: '0.75rem' }}>
                          (Aktif)
                        </span>
                      )}
                    </td>
                    <td>{row.pattern}</td>
                    <td style={{ whiteSpace: 'normal' }}>{row.meaning}</td>
                    <td className="muted" style={{ whiteSpace: 'normal' }}>
                      {row.action}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>ESP #2 (NodeMCU-32 / Lock) — LED Hata Kodları</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>LED</th>
                <th>Kod</th>
                <th>Flaş Deseni</th>
                <th>Anlamı</th>
                <th>Kontrol / Çözüm</th>
              </tr>
            </thead>
            <tbody>
              {LOCK_CODES.map((row) => {
                const isActive = row.code === activeLockCode;
                return (
                  <tr key={row.code} className={isActive ? 'row-highlight' : undefined}>
                    <td>
                      <span className={`diag-led ${row.severity} ${row.animClass}`} />
                    </td>
                    <td>
                      <span className={`badge ${row.severity}`}>{row.code}</span>
                      {isActive && (
                        <span className="muted" style={{ marginLeft: 6, fontSize: '0.75rem' }}>
                          (Aktif)
                        </span>
                      )}
                    </td>
                    <td>{row.pattern}</td>
                    <td style={{ whiteSpace: 'normal' }}>{row.meaning}</td>
                    <td className="muted" style={{ whiteSpace: 'normal' }}>
                      {row.action}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
