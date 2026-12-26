import { useEffect, useState } from 'react';
import { apiClient } from './api/client';
import { DevicesTab } from './components/DevicesTab';
import { DiagnosticsTab, type GatewayTelemetry } from './components/DiagnosticsTab';
import { LedTestTab } from './components/LedTestTab';
import { LockControlTab } from './components/LockControlTab';
import { LogsTab } from './components/LogsTab';
import { RfidCardsTab } from './components/RfidCardsTab';
import { useLockWebSocket } from './hooks/useLockWebSocket';
import type {
  AccessLogEntry,
  ApStationInfo,
  AuthorizedDevice,
  LockStateSnapshot,
  RfidGuestCard,
  TestLedState,
} from './types/protocol';

type ActiveTab = 'lock' | 'devices' | 'rfid' | 'logs' | 'diagnostics' | 'test';

export default function App() {
  const { connected, lastMessage, events, clearEvents } = useLockWebSocket('/ws/dashboard');
  const [activeTab, setActiveTab] = useState<ActiveTab>('lock');

  const [gatewayOnline, setGatewayOnline] = useState(false);
  const [connectedGateways, setConnectedGateways] = useState<string[]>([]);
  const [lockState, setLockState] = useState<LockStateSnapshot>({
    state: 'LOCKED',
    reason: 'INIT',
    updatedBy: 'system',
    updatedAtUtc: null,
    durationMs: null,
    confirmedByDevice: false,
  });
  const [ledState, setLedState] = useState<TestLedState>({
    isOn: false,
    confirmedByDevice: false,
    updatedBy: 'init',
    updatedAtUtc: null,
  });

  const [devices, setDevices] = useState<AuthorizedDevice[]>([]);
  const [apStations, setApStations] = useState<ApStationInfo[]>([]);
  const [apStationsUpdatedAt, setApStationsUpdatedAt] = useState<string | null>(null);
  const [rfidCards, setRfidCards] = useState<RfidGuestCard[]>([]);
  const [logs, setLogs] = useState<AccessLogEntry[]>([]);
  const [telemetry, setTelemetry] = useState<GatewayTelemetry>({
    rssi: null,
    freeHeap: null,
    lockUartAlive: null,
    lastHeartbeatAt: null,
  });
  const [globalError, setGlobalError] = useState<string | null>(null);

  // İlk yüklemede ve WebSocket her yeniden bağlandığında güncel verileri senkronize et
  useEffect(() => {
    if (!connected) {
      // Tarayıcı WS koptuğunda eski "Çevrimiçi" rozeti asılı kalmasın
      setGatewayOnline(false);
      setConnectedGateways([]);
      setApStations([]);
      setTelemetry({ rssi: null, freeHeap: null, lockUartAlive: null, lastHeartbeatAt: null });
      return;
    }

    setGlobalError(null);
    Promise.all([
      apiClient.getLockStatus().then((st) => {
        setGatewayOnline(st.gatewayConnected);
        setConnectedGateways(st.connectedGateways ?? []);
        setLockState(st.lock);
      }),
      apiClient.getTestStatus().then((st) => {
        setLedState(st.led);
      }),
      apiClient.getApStations().then((st) => {
        setApStations(st.stations ?? []);
        setApStationsUpdatedAt(st.updatedAtUtc);
      }),
      apiClient.getDevices().then(setDevices),
      apiClient.getRfidCards().then(setRfidCards),
      apiClient.getLogs({ take: 100 }).then(setLogs),
    ]).catch((err) => {
      setGlobalError(
        err instanceof Error
          ? err.message
          : 'API sunucusuna bağlanılamadı (.env ve tarayıcı şifresini kontrol edin).',
      );
    });
  }, [connected]);

  useEffect(() => {
    if (!lastMessage) return;

    if (lastMessage.type === 'LOCK_STATE') {
      const p = lastMessage.payload;
      const state = p.state === 'UNLOCKED' ? 'UNLOCKED' : 'LOCKED';
      setLockState({
        state,
        reason: typeof p.reason === 'string' ? p.reason : 'DEVICE',
        updatedBy: typeof p.updatedBy === 'string' ? p.updatedBy : lastMessage.source ?? 'esp-lock',
        updatedAtUtc:
          typeof p.updatedAtUtc === 'string'
            ? p.updatedAtUtc
            : lastMessage.timestamp ?? new Date().toISOString(),
        durationMs: typeof p.durationMs === 'number' ? p.durationMs : null,
        confirmedByDevice:
          typeof p.confirmedByDevice === 'boolean'
            ? p.confirmedByDevice
            : lastMessage.source !== 'api',
      });
    } else if (lastMessage.type === 'TEST_LED_STATE') {
      const p = lastMessage.payload;
      setLedState({
        isOn: Boolean(p.on),
        confirmedByDevice: Boolean(p.confirmedByDevice),
        updatedBy: typeof p.updatedBy === 'string' ? p.updatedBy : lastMessage.source ?? 'esp',
        updatedAtUtc: typeof p.updatedAtUtc === 'string' ? p.updatedAtUtc : lastMessage.timestamp ?? null,
      });
    } else if (lastMessage.type === 'GATEWAY_STATUS') {
      const p = lastMessage.payload;
      const online = Boolean(p.gatewayConnected);
      setGatewayOnline(online);
      if (Array.isArray(p.connectedGateways)) {
        setConnectedGateways(p.connectedGateways.filter((x): x is string => typeof x === 'string'));
      } else if (!online) {
        setConnectedGateways([]);
      }
      if (!online) {
        setApStations([]);
        setTelemetry({ rssi: null, freeHeap: null, lockUartAlive: null, lastHeartbeatAt: null });
      }
    } else if (lastMessage.type === 'HEARTBEAT') {
      const p = lastMessage.payload;
      setGatewayOnline(true);
      if (lastMessage.source) {
        const src = lastMessage.source;
        setConnectedGateways((prev) => (prev.includes(src) ? prev : [...prev, src]));
      }
      setTelemetry({
        rssi: typeof p.rssi === 'number' ? p.rssi : null,
        freeHeap: typeof p.freeHeap === 'number' ? p.freeHeap : null,
        lockUartAlive: typeof p.lockUartAlive === 'boolean' ? p.lockUartAlive : null,
        lastHeartbeatAt: lastMessage.timestamp ?? new Date().toISOString(),
      });
    } else if (lastMessage.type === 'AP_STATIONS') {
      const p = lastMessage.payload;
      if (Array.isArray(p.stations)) {
        const parsed: ApStationInfo[] = [];
        for (const item of p.stations) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const rawMac =
            typeof rec.macAddress === 'string'
              ? rec.macAddress
              : typeof rec.mac === 'string'
                ? rec.mac
                : '';
          if (!rawMac) continue;
          parsed.push({
            macAddress: rawMac.toUpperCase(),
            rssi: typeof rec.rssi === 'number' ? rec.rssi : -100,
            ip: typeof rec.ip === 'string' ? rec.ip : null,
            lastSeenUtc: typeof rec.lastSeenUtc === 'string' ? rec.lastSeenUtc : null,
          });
        }
        setApStations(parsed);
        setApStationsUpdatedAt(
          typeof p.updatedAtUtc === 'string'
            ? p.updatedAtUtc
            : lastMessage.timestamp ?? new Date().toISOString(),
        );
      }
    } else if (lastMessage.type === 'RULES_UPDATED') {
      const p = lastMessage.payload;
      if (Array.isArray(p.devices)) {
        setDevices(p.devices as AuthorizedDevice[]);
      }
      if (Array.isArray(p.rfidCards)) {
        setRfidCards(p.rfidCards as RfidGuestCard[]);
      }
    } else if (lastMessage.type === 'LOGS_CLEARED') {
      setLogs([]);
    } else if (lastMessage.type === 'ACCESS_EVENT') {
      const p = lastMessage.payload;
      const entry: AccessLogEntry = {
        id: typeof p.id === 'number' ? p.id : Date.now(),
        method: typeof p.method === 'string' ? p.method : 'UNKNOWN',
        identifier: typeof p.identifier === 'string' ? p.identifier : '-',
        rssi: typeof p.rssi === 'number' ? p.rssi : null,
        granted: Boolean(p.granted),
        reason: typeof p.reason === 'string' ? p.reason : '',
        occurredAtUtc:
          typeof p.occurredAtUtc === 'string'
            ? p.occurredAtUtc
            : lastMessage.timestamp ?? new Date().toISOString(),
      };
      setLogs((prev) => {
        if (prev.some((l) => l.id === entry.id)) return prev;
        return [entry, ...prev].slice(0, 200);
      });
    }
  }, [lastMessage]);

  const activeDeviceCount = devices.filter((d) => d.isActive).length;
  const activeRfidCount = rfidCards.filter((c) => c.isActive).length;

  return (
    <div className="container">
      <header className="header">
        <div>
          <h1 style={{ margin: 0 }}>Wi-Fi.Lock</h1>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Yakın Mesafe Wi-Fi &amp; Zaman Kısıtlı RFID Akıllı Kilit Yönetim Paneli
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <span className={`badge ${connected ? 'ok' : 'err'}`}>
            <span className={`live-dot ${connected ? 'online' : 'offline'}`} />
            WS: {connected ? 'Canlı' : 'Çevrimdışı'}
          </span>
          <span className={`badge ${gatewayOnline ? 'ok' : 'err'}`}>
            <span className={`live-dot ${gatewayOnline ? 'online' : 'offline'}`} />
            ESP-Gateway:{' '}
            {gatewayOnline
              ? `Çevrimiçi${connectedGateways.length ? ` (${connectedGateways.join(', ')})` : ''}`
              : 'Çevrimdışı'}
          </span>
        </div>
      </header>

      {globalError && (
        <div className="alert alert-err" style={{ marginBottom: 16 }}>
          {globalError}
        </div>
      )}

      <nav className="tabs">
        <button
          className={`tab ${activeTab === 'lock' ? 'active' : ''}`}
          onClick={() => setActiveTab('lock')}
        >
          Kilit Yönetimi
        </button>
        <button
          className={`tab ${activeTab === 'devices' ? 'active' : ''}`}
          onClick={() => setActiveTab('devices')}
        >
          Wi-Fi Cihazları ({devices.length})
        </button>
        <button
          className={`tab ${activeTab === 'rfid' ? 'active' : ''}`}
          onClick={() => setActiveTab('rfid')}
        >
          Misafir RFID ({rfidCards.length})
        </button>
        <button
          className={`tab ${activeTab === 'logs' ? 'active' : ''}`}
          onClick={() => setActiveTab('logs')}
        >
          Erişim Logları ({logs.length})
        </button>
        <button
          className={`tab ${activeTab === 'diagnostics' ? 'active' : ''}`}
          onClick={() => setActiveTab('diagnostics')}
        >
          Hata Kodları &amp; Tanılama
        </button>
        <button
          className={`tab ${activeTab === 'test' ? 'active' : ''}`}
          onClick={() => setActiveTab('test')}
        >
          LED Test (/test)
        </button>
      </nav>

      {activeTab === 'lock' && (
        <LockControlTab
          lockState={lockState}
          gatewayOnline={gatewayOnline}
          connectedGateways={connectedGateways}
          activeDeviceCount={activeDeviceCount}
          totalDeviceCount={devices.length}
          activeRfidCount={activeRfidCount}
          totalRfidCount={rfidCards.length}
          recentLogs={logs}
          onLockUpdated={setLockState}
          onLogAdded={(log) =>
            setLogs((prev) => (prev.some((l) => l.id === log.id) ? prev : [log, ...prev]))
          }
        />
      )}

      {activeTab === 'devices' && (
        <DevicesTab
          devices={devices}
          apStations={apStations}
          apStationsUpdatedAt={apStationsUpdatedAt}
          gatewayOnline={gatewayOnline}
          onChanged={setDevices}
        />
      )}

      {activeTab === 'rfid' && <RfidCardsTab cards={rfidCards} onChanged={setRfidCards} />}

      {activeTab === 'logs' && <LogsTab logs={logs} onLogsReplaced={setLogs} />}

      {activeTab === 'diagnostics' && (
        <DiagnosticsTab
          gatewayOnline={gatewayOnline}
          connectedGateways={connectedGateways}
          telemetry={telemetry}
          lockState={lockState}
          activeDeviceCount={activeDeviceCount}
          activeRfidCount={activeRfidCount}
          recentLogs={logs}
        />
      )}

      {activeTab === 'test' && (
        <LedTestTab
          ledState={ledState}
          connectedGateways={connectedGateways}
          events={events}
          onLedUpdated={(nextLed, online) => {
            setLedState(nextLed);
            setGatewayOnline(online);
          }}
          onClearEvents={clearEvents}
        />
      )}
    </div>
  );
}
