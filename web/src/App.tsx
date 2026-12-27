import { useEffect, useMemo, useRef, useState } from 'react';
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
type NotifPermission = NotificationPermission | 'unsupported';

const NOTIF_STORAGE_KEY = 'wifilock_browser_notifications';

function resolveLogDisplayName(
  method: string,
  identifier: string,
  devices: AuthorizedDevice[],
  rfidCards: RfidGuestCard[],
  fallback?: string | null,
): string | null {
  const norm = identifier.trim().toUpperCase();
  if (method.toUpperCase() === 'WIFI_PROXIMITY') {
    const dev = devices.find((d) => d.macAddress.trim().toUpperCase() === norm);
    if (dev) return dev.name;
  } else if (method.toUpperCase() === 'RFID') {
    const card = rfidCards.find((c) => c.cardUid.trim().toUpperCase() === norm);
    if (card) return card.guestName;
  } else if (method.toUpperCase() === 'REMOTE' && norm === 'DASHBOARD') {
    return 'Web Paneli';
  }
  const anyDev = devices.find((d) => d.macAddress.trim().toUpperCase() === norm);
  if (anyDev) return anyDev.name;
  const anyCard = rfidCards.find((c) => c.cardUid.trim().toUpperCase() === norm);
  if (anyCard) return anyCard.guestName;
  return fallback ?? null;
}

function formatMethodLabel(method: string): string {
  const upper = method.toUpperCase();
  if (upper === 'WIFI_PROXIMITY') return 'Wi-Fi Yakınlık';
  if (upper === 'RFID') return 'RFID Kart';
  if (upper === 'REMOTE') return 'Uzaktan (Panel)';
  return method;
}

function formatReasonLabel(reason: string): string {
  switch (reason.toUpperCase()) {
    case 'AUTHORIZED_PROXIMITY':
      return 'Yetkili Wi-Fi Yakınlık';
    case 'RFID_SCHEDULE_GRANTED':
      return 'Yetkili RFID Kart';
    case 'REMOTE_UNLOCK':
      return 'Uzaktan Kilit Açma';
    case 'CARD_NOT_REGISTERED':
      return 'Kayıtsız RFID Kart';
    case 'OUTSIDE_ALLOWED_SCHEDULE':
      return 'İzinli Saat Dışında';
    case 'CARD_EXPIRED':
      return 'Kart Süresi Dolmuş';
    case 'REASON_TIME_UNSYNCED':
      return 'Saat Senkronize Değil';
    case 'UNREGISTERED_DEVICE':
      return 'Kayıtsız Wi-Fi Cihazı';
    case 'GATEWAY_OFFLINE':
      return 'ESP-Gateway Çevrimdışı';
    default:
      return reason || 'Bilinmeyen Sebep';
  }
}

async function showBrowserNotification(title: string, body: string, tag: string): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return;
  }

  // Android Chrome ve mobil tarayıcılar doğrudan new Notification() yerine ServiceWorker.showNotification() ister
  if ('serviceWorker' in navigator) {
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1200)),
      ]);
      if (reg && reg.active && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          tag,
          renotify: true,
          vibrate: [180, 80, 180],
        } as NotificationOptions);
        return;
      }
    } catch {
      // SW kullanılamazsa masaüstü Notification API'ye düş
    }
  }

  try {
    new Notification(title, { body, tag });
  } catch {
    // Tarayıcı bildirim hatasını yoksay
  }
}

export default function App() {
  const handleWsMessageRef = useRef<(msg: import('./types/protocol').WsEnvelope) => void>(() => {});
  const { connected, events, clearEvents } = useLockWebSocket('/ws/dashboard', (msg) =>
    handleWsMessageRef.current(msg),
  );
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

  const [notifPermission, setNotifPermission] = useState<NotifPermission>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );
  const [notifEnabled, setNotifEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = window.localStorage.getItem(NOTIF_STORAGE_KEY);
    return saved === null ? true : saved === 'true';
  });

  const devicesRef = useRef(devices);
  const rfidCardsRef = useRef(rfidCards);
  const notifEnabledRef = useRef(notifEnabled);
  const notifiedIdsRef = useRef<Set<number>>(new Set());
  const lastUnregNotifMsRef = useRef<Map<string, number>>(new Map());

  // Mobil tarayıcı bildirimleri için Service Worker'ı açılışta kaydet
  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // SW kaydı başarısızsa masaüstü fallback kullanılır
      });
    }
  }, []);

  useEffect(() => {
    devicesRef.current = devices;
  }, [devices]);
  useEffect(() => {
    rfidCardsRef.current = rfidCards;
  }, [rfidCards]);
  useEffect(() => {
    notifEnabledRef.current = notifEnabled;
  }, [notifEnabled]);

  const handleToggleNotifications = async () => {
    if (notifPermission === 'unsupported' || typeof window === 'undefined' || !('Notification' in window)) {
      return;
    }
    if (Notification.permission === 'default') {
      const result = await Notification.requestPermission();
      setNotifPermission(result);
      if (result === 'granted') {
        setNotifEnabled(true);
        window.localStorage.setItem(NOTIF_STORAGE_KEY, 'true');
        void showBrowserNotification(
          'Wi-Fi.Lock Bildirimleri Aktif',
          'Kapıdan giriş veya hatalı deneme olduğunda anlık bildirim alacaksınız.',
          'wifilock-notif-enabled',
        );
      }
      return;
    }
    if (Notification.permission === 'granted') {
      const next = !notifEnabled;
      setNotifEnabled(next);
      window.localStorage.setItem(NOTIF_STORAGE_KEY, String(next));
    }
  };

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

  handleWsMessageRef.current = (lastMessage) => {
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
      const method = typeof p.method === 'string' ? p.method : 'UNKNOWN';
      const identifier = typeof p.identifier === 'string' ? p.identifier : '-';
      const rawDisplayName = typeof p.displayName === 'string' ? p.displayName : null;
      const resolvedName = resolveLogDisplayName(
        method,
        identifier,
        devicesRef.current,
        rfidCardsRef.current,
        rawDisplayName,
      );
      const entry: AccessLogEntry = {
        id: typeof p.id === 'number' ? p.id : Date.now(),
        method,
        identifier,
        displayName: resolvedName,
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

      // Başarılı ve hatalı girişlerde tarayıcı bildirimi gönder
      if (
        notifEnabledRef.current &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        !notifiedIdsRef.current.has(entry.id)
      ) {
        let shouldNotify = true;
        if (!entry.granted && entry.reason.toUpperCase() === 'UNREGISTERED_DEVICE') {
          const nowMs = Date.now();
          const lastMs = lastUnregNotifMsRef.current.get(entry.identifier) ?? 0;
          if (nowMs - lastMs < 15000) {
            shouldNotify = false;
          } else {
            lastUnregNotifMsRef.current.set(entry.identifier, nowMs);
          }
        }

        if (shouldNotify) {
          notifiedIdsRef.current.add(entry.id);
          const who = entry.displayName || entry.identifier;
          const timeStr = new Date(entry.occurredAtUtc).toLocaleTimeString('tr-TR');
          const rssiPart = entry.rssi != null ? ` (${entry.rssi} dBm)` : '';
          const title = entry.granted
            ? `🔓 Giriş Yapıldı: ${who}`
            : `⛔ Hatalı Giriş: ${who}`;
          const body = entry.granted
            ? `${formatMethodLabel(entry.method)}${rssiPart} • ${timeStr}`
            : `${formatMethodLabel(entry.method)} • ${formatReasonLabel(entry.reason)}${rssiPart} • ${timeStr}`;
          void showBrowserNotification(title, body, `wifilock-entry-${entry.id}`);
        }
      }
    }
  };

  const activeDeviceCount = devices.filter((d) => d.isActive).length;
  const activeRfidCount = rfidCards.filter((c) => c.isActive).length;

  // Cihaz/kart ismi güncellendiğinde tüm log listesinde anında güncel ad görünsün
  const enrichedLogs = useMemo(
    () =>
      logs.map((log) => ({
        ...log,
        displayName: resolveLogDisplayName(
          log.method,
          log.identifier,
          devices,
          rfidCards,
          log.displayName,
        ),
      })),
    [logs, devices, rfidCards],
  );

  return (
    <div className="container">
      <header className="header">
        <div>
          <h1 style={{ margin: 0 }}>Wi-Fi.Lock</h1>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Yakın Mesafe Wi-Fi &amp; Zaman Kısıtlı RFID Akıllı Kilit Yönetim Paneli
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {notifPermission !== 'unsupported' && (
            <button
              type="button"
              className={`btn btn-sm ${
                notifPermission === 'granted' && notifEnabled ? '' : 'btn-ghost'
              }`}
              onClick={handleToggleNotifications}
              disabled={notifPermission === 'denied'}
              title={
                notifPermission === 'denied'
                  ? 'Tarayıcı site ayarlarından bildirim iznini açmalısınız.'
                  : 'Birisi kapıdan giriş yaptığında tarayıcı bildirimi al'
              }
            >
              {notifPermission === 'denied'
                ? '🔕 Bildirim Engelli'
                : notifPermission === 'granted' && notifEnabled
                  ? '🔔 Bildirimler Açık'
                  : notifPermission === 'granted'
                    ? '🔕 Bildirimler Kapalı'
                    : '🔔 Bildirimleri Aç'}
            </button>
          )}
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
          recentLogs={enrichedLogs}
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

      {activeTab === 'logs' && <LogsTab logs={enrichedLogs} onLogsReplaced={setLogs} />}

      {activeTab === 'diagnostics' && (
        <DiagnosticsTab
          gatewayOnline={gatewayOnline}
          connectedGateways={connectedGateways}
          telemetry={telemetry}
          lockState={lockState}
          activeDeviceCount={activeDeviceCount}
          activeRfidCount={activeRfidCount}
          recentLogs={enrichedLogs}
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
