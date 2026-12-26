export type WsMessageType =
  | 'HEARTBEAT'
  | 'UNLOCK_CMD'
  | 'LOCK_STATE'
  | 'ACCESS_EVENT'
  | 'SYNC_RULES'
  | 'TIME_SYNC'
  | 'TEST_LED_CMD'
  | 'TEST_LED_STATE'
  | 'GATEWAY_STATUS';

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
