export type WsMessageType =
  | 'HEARTBEAT'
  | 'UNLOCK_CMD'
  | 'LOCK_STATE'
  | 'ACCESS_EVENT'
  | 'SYNC_RULES'
  | 'TIME_SYNC';

export interface WsEnvelope<T = Record<string, unknown>> {
  type: WsMessageType;
  timestamp?: string;
  source?: string;
  payload: T;
}

export interface AuthorizedDevice {
  id: number;
  name: string;
  macAddress: string;
  rssiThreshold: number;
  isActive: boolean;
  createdAtUtc: string;
}

export interface RfidGuestCard {
  id: number;
  guestName: string;
  cardUid: string;
  allowedDaysMask: number; // Bitmask: Pazartesi=1 ... Pazar=64
  startTimeLocal: string;  // "08:00"
  endTimeLocal: string;    // "10:00"
  isActive: boolean;
  createdAtUtc: string;
}

export interface AccessLogEntry {
  id: number;
  method: 'WIFI_PROXIMITY' | 'RFID' | 'REMOTE';
  identifier: string;
  rssi?: number | null;
  granted: boolean;
  reason: string;
  occurredAtUtc: string;
}
