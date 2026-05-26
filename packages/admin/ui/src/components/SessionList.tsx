import React, { useEffect, useState, useCallback } from 'react';

interface SessionInfo {
  id: string;
  status: string;
  outSeqNum: number;
  inSeqNum: number;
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

async function apiPost(path: string, body?: unknown) {
  const res = await fetch(path, {
    method: 'POST',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json() as Promise<unknown>;
}

interface SessionListProps {
  onSelect?: (id: string) => void;
  selectedId?: string | null;
}

export default function SessionList({ onSelect, selectedId }: SessionListProps = {}) {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [seqDialog, setSeqDialog] = useState<{ sessionId: string; out: string; in: string; wasConnected: boolean } | null>(null);

  const fetchSessions = useCallback(() => {
    fetch('/api/sessions')
      .then((r) => r.json())
      .then((data: SessionInfo[]) => setSessions(data))
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    fetchSessions();
    const interval = setInterval(fetchSessions, 2000);
    return () => clearInterval(interval);
  }, [fetchSessions]);

  const handleConnect = async (id: string) => {
    await apiPost(`/api/sessions/${encodeURIComponent(id)}/connect`);
    fetchSessions();
  };

  const handleDisconnect = async (id: string) => {
    await apiPost(`/api/sessions/${encodeURIComponent(id)}/disconnect`);
    fetchSessions();
  };

  const handleSeqReset = async () => {
    if (!seqDialog) return;
    await apiPost(`/api/sessions/${encodeURIComponent(seqDialog.sessionId)}/seq`, {
      outSeqNum: Number(seqDialog.out) || 1,
      inSeqNum: Number(seqDialog.in) || 1,
    });
    setSeqDialog(null);
    fetchSessions();
  };

  if (error) return <div style={{ color: '#ef4444' }}>Error: {error}</div>;
  if (sessions.length === 0) return <div style={{ color: '#6b7280' }}>No sessions configured.</div>;

  return (
    <>
      <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: '0.875rem' }}>
        <thead>
          <tr style={{ borderBottom: '2px solid #e5e7eb' }}>
            <th style={th}>Session ID</th>
            <th style={th}>Mode</th>
            <th style={th}>Host:Port</th>
            <th style={th}>BeginString</th>
            <th style={th}>Status</th>
            <th style={th}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((s) => (
            <tr key={s.id} style={{ borderBottom: '1px solid #e5e7eb', background: selectedId === s.id ? '#eff6ff' : undefined }}
              onClick={() => onSelect?.(s.id)} role="button" aria-pressed={selectedId === s.id}>
              <td style={td}>{s.id}</td>
              <td style={td}>{s.config.mode}</td>
              <td style={td}>{s.config.host ?? ''}:{s.config.port}</td>
              <td style={td}>{s.config.beginString}</td>
              <td style={{ ...td, color: STATUS_COLORS[s.status] ?? '#374151', fontWeight: 600 }}>
                {s.status}
              </td>
              <td style={{ ...td, whiteSpace: 'nowrap' }}>
                {s.config.mode === 'client' && s.status === 'disconnected' && (
                  <button style={btn} onClick={() => void handleConnect(s.id)}>Connect</button>
                )}
                {s.status !== 'disconnected' && (
                  <button style={btn} onClick={() => void handleDisconnect(s.id)}>Disconnect</button>
                )}
                <button style={{ ...btn, marginLeft: '0.25rem' }}
                  onClick={() => setSeqDialog({ sessionId: s.id, out: String(s.outSeqNum), in: String(s.inSeqNum), wasConnected: s.status !== 'disconnected' })}>
                  Reset Seq
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {seqDialog && (
        <div style={overlay}>
          <div style={dialog}>
            <h2 style={{ fontSize: '1rem', marginBottom: '0.5rem' }}>Reset Sequence Numbers</h2>
            <p style={{ fontSize: '0.8rem', color: '#6b7280', marginBottom: '0.25rem' }}>{seqDialog.sessionId}</p>
            {seqDialog.wasConnected && (
              <p style={{ fontSize: '0.8rem', color: '#b45309', background: '#fef3c7', padding: '0.4rem 0.6rem', borderRadius: '0.25rem', marginBottom: '0.75rem' }}>
                The session is currently active and will be disconnected before the reset is applied. Client sessions will reconnect automatically.
              </p>
            )}
            <label style={label}>
              Outbound seq (next to send)
              <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.25rem' }}>
                <input style={{ ...input, marginTop: 0, flex: 1 }} type="number" min="1" value={seqDialog.out}
                  onChange={(e) => setSeqDialog({ ...seqDialog, out: e.target.value })} />
                <button style={btn} onClick={() => setSeqDialog({ ...seqDialog, out: '1' })}>Reset to 1</button>
              </div>
            </label>
            <label style={label}>
              Inbound seq (next expected)
              <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.25rem' }}>
                <input style={{ ...input, marginTop: 0, flex: 1 }} type="number" min="1" value={seqDialog.in}
                  onChange={(e) => setSeqDialog({ ...seqDialog, in: e.target.value })} />
                <button style={btn} onClick={() => setSeqDialog({ ...seqDialog, in: '1' })}>Reset to 1</button>
              </div>
            </label>
            <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.5rem' }}>
              <button style={{ ...btn, background: '#2563eb', color: '#fff', borderColor: '#2563eb' }} onClick={() => void handleSeqReset()}>Apply</button>
              <button style={btn} onClick={() => setSeqDialog(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const th: React.CSSProperties = { padding: '0.5rem 0.75rem', textAlign: 'left', fontWeight: 600, color: '#374151' };
const td: React.CSSProperties = { padding: '0.5rem 0.75rem', color: '#374151' };
const btn: React.CSSProperties = { padding: '0.25rem 0.5rem', fontSize: '0.75rem', cursor: 'pointer', borderRadius: '0.25rem', border: '1px solid #d1d5db' };
const overlay: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' };
const dialog: React.CSSProperties = { background: '#fff', padding: '1.5rem', borderRadius: '0.5rem', minWidth: '18rem' };
const label: React.CSSProperties = { display: 'block', marginBottom: '0.5rem', fontSize: '0.875rem' };
const input: React.CSSProperties = { display: 'block', width: '100%', marginTop: '0.25rem', padding: '0.25rem 0.5rem', border: '1px solid #d1d5db', borderRadius: '0.25rem' };
