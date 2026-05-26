import React, { useEffect, useState } from 'react';

interface SessionInfo {
  id: string;
  status: string;
  config: {
    mode: string;
    host?: string;
    port: number;
    senderCompId: string;
    targetCompId: string;
    beginString: string;
    heartbeatIntervalSecs: number;
  };
}

const STATUS_COLORS: Record<string, string> = {
  active: '#22c55e',
  connecting: '#f59e0b',
  logon_sent: '#f59e0b',
  logout_sent: '#f59e0b',
  disconnected: '#ef4444',
};

export default function SessionList() {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchSessions = () => {
      fetch('/api/sessions')
        .then((r) => r.json())
        .then((data: SessionInfo[]) => setSessions(data))
        .catch((e: Error) => setError(e.message));
    };

    fetchSessions();
    const interval = setInterval(fetchSessions, 2000);
    return () => clearInterval(interval);
  }, []);

  if (error) {
    return <div style={{ color: '#ef4444' }}>Error: {error}</div>;
  }

  if (sessions.length === 0) {
    return <div style={{ color: '#6b7280' }}>No sessions configured.</div>;
  }

  return (
    <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: '0.875rem' }}>
      <thead>
        <tr style={{ borderBottom: '2px solid #e5e7eb' }}>
          <th style={th}>Session ID</th>
          <th style={th}>Mode</th>
          <th style={th}>Host:Port</th>
          <th style={th}>BeginString</th>
          <th style={th}>Status</th>
        </tr>
      </thead>
      <tbody>
        {sessions.map((s) => (
          <tr key={s.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
            <td style={td}>{s.id}</td>
            <td style={td}>{s.config.mode}</td>
            <td style={td}>{s.config.host ?? ''}:{s.config.port}</td>
            <td style={td}>{s.config.beginString}</td>
            <td style={{ ...td, color: STATUS_COLORS[s.status] ?? '#374151', fontWeight: 600 }}>
              {s.status}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const th: React.CSSProperties = {
  padding: '0.5rem 0.75rem',
  textAlign: 'left',
  fontWeight: 600,
  color: '#374151',
};

const td: React.CSSProperties = {
  padding: '0.5rem 0.75rem',
  color: '#374151',
};
