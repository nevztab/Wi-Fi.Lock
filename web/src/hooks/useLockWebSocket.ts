import { useEffect, useRef, useState } from 'react';
import type { LiveWsEvent, WsEnvelope } from '../types/protocol';

function resolveWsUrl(defaultPath: string): string {
  const configured = (import.meta.env.VITE_WS_URL ?? '').trim();
  if (configured) {
    return configured;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${defaultPath}`;
}

export function useLockWebSocket(
  path = '/test/ws',
  onMessage?: (envelope: WsEnvelope) => void,
) {
  const [connected, setConnected] = useState(false);
  const [lastMessage, setLastMessage] = useState<WsEnvelope | null>(null);
  const [events, setEvents] = useState<LiveWsEvent[]>([]);
  const socketRef = useRef<WebSocket | null>(null);
  const eventIdRef = useRef(1);
  const onMessageRef = useRef(onMessage);

  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    let disposed = false;
    let reconnectTimer: number | undefined;
    const url = resolveWsUrl(path);

    const connect = () => {
      if (disposed) return;
      const ws = new WebSocket(url);
      socketRef.current = ws;

      ws.onopen = () => setConnected(true);
      ws.onclose = () => {
        setConnected(false);
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as WsEnvelope;
          setLastMessage(parsed);
          onMessageRef.current?.(parsed);
          setEvents((prev) => [
            {
              id: eventIdRef.current++,
              receivedAt: new Date().toLocaleTimeString('tr-TR'),
              envelope: parsed,
            },
            ...prev.slice(0, 39),
          ]);
        } catch {
          // Geçersiz JSON mesajını yoksay
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      socketRef.current?.close();
    };
  }, [path]);

  const clearEvents = () => setEvents([]);

  return { connected, lastMessage, events, clearEvents };
}
