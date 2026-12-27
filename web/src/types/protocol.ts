export type WsMessageType =
  | 'HEARTBEAT'
  | 'UNLOCK_CMD'
  | 'LOCK_CMD'
  | 'LOCK_STATE'
  | 'ACCESS_EVENT'
  | 'SYNC_RULES'
  | 'TIME_SYNC'
  | 'TEST_LED_CMD'
  | 'TEST_LED_STATE'
  | 'GATEWAY_STATUS'
  | 'AP_STATIONS'
  | 'GET_AP_STATIONS'
  | 'RULES_UPDATED'
  | 'LOGS_CLEARED';

export interface WsEnvelope<T = Record<string, unknown>> {
  type: WsMessageType;
  timestamp?: string;
  source?: string;
  payload: T;
}

export interface LiveWsEvent {
  id: number;
  receivedAt: string;
  envelope: WsEnvelope;
}

export interface LockStateSnapshot {
  state: 'LOCKED' | 'UNLOCKED';
  reason: string;
  updatedBy: string;
  updatedAtUtc: string | null;
  durationMs: number | null;
  confirmedByDevice: boolean;
}

export interface LockStatusResponse {
  gatewayConnected: boolean;
  connectedGateways: string[];
  lock: LockStateSnapshot;
  activeDeviceCount: number;
  totalDeviceCount: number;
  activeRfidCardCount: number;
  totalRfidCardCount: number;
  utcTime: string;
}

export interface LockActionResponse {
  queued: boolean;
  lock: LockStateSnapshot;
  log: AccessLogEntry;
  message: string;
}

export interface TestLedState {
  isOn: boolean;
  confirmedByDevice: boolean;
  updatedBy: string;
  updatedAtUtc: string | null;
}

export interface TestStatusResponse {
  status: string;
  gatewayConnected: boolean;
  connectedGateways: string[];
  led: TestLedState;
  utcTime: string;
}

export interface TestLedCommandResponse {
  deliveredToGateway: boolean;
  gatewayConnected: boolean;
  led: TestLedState;
  message: string;
}

export interface AuthorizedDevice {
  id: number;
  name: string;
  macAddress: string;
  rssiThreshold: number;
  isActive: boolean;
  createdAtUtc: string;
}

export interface ApStationInfo {
  macAddress: string;
  rssi: number;
  ip?: string | null;
  lastSeenUtc?: string | null;
}

export interface ApStationsResponse {
  gatewayConnected: boolean;
  stations: ApStationInfo[];
  updatedAtUtc: string | null;
  source: string;
}

export interface DevicePayload {
  name: string;
  macAddress: string;
  rssiThreshold: number;
  isActive?: boolean;
}

export interface RfidGuestCard {
  id: number;
  guestName: string;
  cardUid: string;
  allowedDaysMask: number; // Bitmask: Pazartesi=1 ... Pazar=64
  startTimeLocal: string;  // "08:00"
  endTimeLocal: string;    // "10:00"
  expiresAtUtc: string | null;
  isActive: boolean;
  createdAtUtc: string;
}

export interface RfidCardPayload {
  guestName: string;
  cardUid: string;
  allowedDaysMask: number;
  startTimeLocal: string;
  endTimeLocal: string;
  expiresAtUtc: string | null;
  isActive?: boolean;
}

export interface AccessLogEntry {
  id: number;
  method: 'WIFI_PROXIMITY' | 'RFID' | 'REMOTE' | string;
  identifier: string;
  displayName?: string | null;
  rssi?: number | null;
  granted: boolean;
  reason: string;
  occurredAtUtc: string;
}
