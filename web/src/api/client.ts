import type {
  AccessLogEntry,
  AuthorizedDevice,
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
    throw new Error(`API hatası (${res.status}): ${await res.text()}`);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export const apiClient = {
  // Ana API (/api/*)
  getHealth: () => request<{ status: string; gatewayConnected: boolean }>('/api/health'),
  unlockDoor: () => request<{ queued: boolean; message: string }>('/api/lock/unlock', { method: 'POST' }),
  getDevices: () => request<AuthorizedDevice[]>('/api/devices'),
  getRfidCards: () => request<RfidGuestCard[]>('/api/rfid-cards'),
  getLogs: () => request<AccessLogEntry[]>('/api/logs'),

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
