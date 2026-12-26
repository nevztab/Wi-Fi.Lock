import type { AccessLogEntry, AuthorizedDevice, RfidGuestCard } from '../types/protocol';

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:5000';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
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
  getHealth: () => request<{ status: string; gatewayConnected: boolean }>('/api/health'),
  unlockDoor: () => request<{ queued: boolean; message: string }>('/api/lock/unlock', { method: 'POST' }),
  getDevices: () => request<AuthorizedDevice[]>('/api/devices'),
  getRfidCards: () => request<RfidGuestCard[]>('/api/rfid-cards'),
  getLogs: () => request<AccessLogEntry[]>('/api/logs'),
};
