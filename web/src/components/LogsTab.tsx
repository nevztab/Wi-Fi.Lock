import { useMemo, useState } from 'react';
import { apiClient } from '../api/client';
import type { AccessLogEntry } from '../types/protocol';

interface Props {
  logs: AccessLogEntry[];
  onLogsReplaced: (next: AccessLogEntry[]) => void;
}

export function LogsTab({ logs, onLogsReplaced }: Props) {
  const [method, setMethod] = useState('');
  const [granted, setGranted] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  // Canlı WebSocket akışı üstünde anlık filtreleme (yeni log geldikçe sayfa yenilemeden görünür)
  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((log) => {
      if (method && log.method.toUpperCase() !== method) return false;
      if (granted === 'true' && !log.granted) return false;
      if (granted === 'false' && log.granted) return false;
      if (
        q &&
        !log.identifier.toLowerCase().includes(q) &&
        !(log.displayName ?? '').toLowerCase().includes(q) &&
        !log.reason.toLowerCase().includes(q) &&
        !log.method.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [logs, method, granted, query]);

  const handleClear = async () => {
    if (!window.confirm('Tüm erişim loglarını temizlemek istiyor musunuz?')) return;
    setBusy(true);
    try {
      await apiClient.clearLogs();
      onLogsReplaced([]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="stack">
      <section className="card">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <div>
            <h3 style={{ margin: 0 }}>
              Erişim Günlüğü — Canlı ({filteredLogs.length} / {logs.length})
            </h3>
          </div>
          <div className="btn-row">
            <button className="btn btn-danger btn-sm" onClick={handleClear} disabled={busy}>
              Logları Temizle
            </button>
          </div>
        </div>

        <div className="filter-bar">
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="">Tüm Yöntemler</option>
            <option value="WIFI_PROXIMITY">Wi-Fi Yakınlık</option>
            <option value="RFID">RFID Kart</option>
            <option value="REMOTE">Uzaktan (Panel)</option>
          </select>

          <select className="input" value={granted} onChange={(e) => setGranted(e.target.value)}>
            <option value="">Tüm Sonuçlar</option>
            <option value="true">İzinli</option>
            <option value="false">Reddedildi</option>
          </select>

          <input
            className="input"
            placeholder="Kimlik, MAC, UID veya sebep ara..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {filteredLogs.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>
            Eşleşen erişim kaydı bulunamadı.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Zaman</th>
                  <th>Yöntem</th>
                  <th>Cihaz / Kişi</th>
                  <th>RSSI</th>
                  <th>Sonuç</th>
                  <th>Sebep</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="muted">{log.id}</td>
                    <td>{new Date(log.occurredAtUtc).toLocaleString('tr-TR')}</td>
                    <td>
                      <code>{log.method}</code>
                    </td>
                    <td>
                      {log.displayName ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <strong>{log.displayName}</strong>
                          <code className="muted" style={{ fontSize: '0.78rem' }}>
                            {log.identifier}
                          </code>
                        </div>
                      ) : (
                        <code>{log.identifier}</code>
                      )}
                    </td>
                    <td>{log.rssi != null ? `${log.rssi} dBm` : '—'}</td>
                    <td>
                      <span className={`badge ${log.granted ? 'ok' : 'err'}`}>
                        {log.granted ? 'İzinli' : 'Reddedildi'}
                      </span>
                    </td>
                    <td>{log.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
