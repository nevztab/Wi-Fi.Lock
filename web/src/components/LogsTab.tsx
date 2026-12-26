import { useState } from 'react';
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

  const handleFilter = async () => {
    setBusy(true);
    try {
      const next = await apiClient.getLogs({ take: 100, method, granted, q: query });
      onLogsReplaced(next);
    } finally {
      setBusy(false);
    }
  };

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
          <h3 style={{ margin: 0 }}>Erişim Günlüğü ({logs.length})</h3>
          <div className="btn-row">
            <button className="btn btn-secondary btn-sm" onClick={handleFilter} disabled={busy}>
              Yenile
            </button>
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

          <button className="btn" onClick={handleFilter} disabled={busy}>
            Filtrele
          </button>
        </div>

        {logs.length === 0 ? (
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
                  <th>Kimlik</th>
                  <th>RSSI</th>
                  <th>Sonuç</th>
                  <th>Sebep</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="muted">{log.id}</td>
                    <td>{new Date(log.occurredAtUtc).toLocaleString('tr-TR')}</td>
                    <td>
                      <code>{log.method}</code>
                    </td>
                    <td>
                      <code>{log.identifier}</code>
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
