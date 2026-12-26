import type {
  AccessLogEntry,
  ApStationsResponse,
  AuthorizedDevice,
  DevicePayload,
  LockActionResponse,
  LockStatusResponse,
  RfidCardPayload,
  RfidGuestCard,
  TestLedCommandResponse,
  TestStatusResponse,
} from '../types/protocol';

// Boş bırakılırsa aynı origin (Vite proxy) kullanılır; böylece tarayıcı Basic Auth başlığı otomatik gönderilir.
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const raw = await res.text();
    try {
      const parsed = JSON.parse(raw) as { error?: string; message?: string };
      throw new Error(parsed.error || parsed.message || `API hatası (${res.status})`);
    } catch (e) {
      if (e instanceof Error && !raw.startsWith('{')) {
        throw new Error(`API hatası (${res.status}): ${raw || res.statusText}`);
      }
      throw e;
    }
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export const apiClient = {
  // Kilit Kontrolü & Durum (/api/lock/*)
  getHealth: () => request<{ status: string; gatewayConnected: boolean }>('/api/health'),
  getLockStatus: () => request<LockStatusResponse>('/api/lock/status'),
  unlockDoor: (durationMs = 4000, reason?: string) =>
    request<LockActionResponse>('/api/lock/unlock', {
      method: 'POST',
      body: JSON.stringify({ durationMs, reason }),
    }),
  lockDoor: () => request<LockActionResponse>('/api/lock/lock', { method: 'POST' }),
  syncLockRules: () =>
    request<{ synced: boolean; message: string }>('/api/lock/sync', { method: 'POST' }),
  getApStations: () => request<ApStationsResponse>('/api/lock/stations'),
  refreshApStations: () =>
    request<{ requested: boolean; message: string }>('/api/lock/stations/refresh', {
      method: 'POST',
    }),

  // Yetkili Wi-Fi Cihazları (/api/devices)
  getDevices: () => request<AuthorizedDevice[]>('/api/devices'),
  createDevice: (payload: DevicePayload) =>
    request<AuthorizedDevice>('/api/devices', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDevice: (id: number, payload: DevicePayload) =>
    request<AuthorizedDevice>(`/api/devices/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  toggleDevice: (id: number) =>
    request<AuthorizedDevice>(`/api/devices/${id}/toggle`, { method: 'PATCH' }),
  deleteDevice: (id: number) => request<void>(`/api/devices/${id}`, { method: 'DELETE' }),

  // Misafir RFID Kartları & Zaman Kuralları (/api/rfid-cards)
  getRfidCards: () => request<RfidGuestCard[]>('/api/rfid-cards'),
  createRfidCard: (payload: RfidCardPayload) =>
    request<RfidGuestCard>('/api/rfid-cards', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateRfidCard: (id: number, payload: RfidCardPayload) =>
    request<RfidGuestCard>(`/api/rfid-cards/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  toggleRfidCard: (id: number) =>
    request<RfidGuestCard>(`/api/rfid-cards/${id}/toggle`, { method: 'PATCH' }),
  deleteRfidCard: (id: number) => request<void>(`/api/rfid-cards/${id}`, { method: 'DELETE' }),

  // Erişim Logları (/api/logs)
  getLogs: (params?: { take?: number; method?: string; granted?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.take) qs.set('take', String(params.take));
    if (params?.method) qs.set('method', params.method);
    if (params?.granted === 'true' || params?.granted === 'false') qs.set('granted', params.granted);
    if (params?.q?.trim()) qs.set('q', params.q.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<AccessLogEntry[]>(`/api/logs${suffix}`);
  },
  clearLogs: () => request<{ removed: number }>('/api/logs', { method: 'DELETE' }),

  // İzole ESP LED Test API (/test/*)
  getTestStatus: () => request<TestStatusResponse>('/test/status'),
  setTestLed: (on: boolean) =>
    request<TestLedCommandResponse>('/test/led', {
      method: 'POST',
      body: JSON.stringify({ on, requestedBy: 'web-test-panel' }),
    }),
  toggleTestLed: () =>
    request<TestLedCommandResponse>('/test/led/toggle', {
      method: 'POST',
    }),
};
