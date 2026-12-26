import { useEffect, useRef, useState } from 'react';
import type { WsEnvelope } from '../types/protocol';

const WS_URL = import.meta.env.VITE_WS_URL ?? 'ws://localhost:5000/ws/dashboard';

export function useLockWebSocket() {
  const [connected, setConnected] = useState(false);
  const [lastMessage, setLastMessage] = useState<WsEnvelope | null>(null);
  const socketRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let disposed = false;
    let reconnectTimer: number | undefined;

    const connect = () => {
      if (disposed) return;
      const ws = new WebSocket(WS_URL);
      socketRef.current = ws;

      ws.onopen = () => setConnected(true);
      ws.onclose = () => {
        setConnected(false);
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 3000);
        }
      };
      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as WsEnvelope;
          setLastMessage(parsed);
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
  }, []);

  return { connected, lastMessage };
}
