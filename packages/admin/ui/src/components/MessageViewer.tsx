import React, { useEffect, useRef, useState, useCallback } from 'react';

interface LogEntry {
  timestamp: string;
  direction: 'IN' | 'OUT';
  raw: string;
}

interface HistoryResponse {
  total: number;
  page: number;
  limit: number;
  items: LogEntry[];
}

interface Props {
  sessionId: string;
}

const DIR_COLORS = { IN: '#3b82f6', OUT: '#f59e0b' };
const PAGE_SIZE = 50;

function decodeRaw(raw: string): string {
  return raw.replace(/\x01/g, ' | ');
}

export default function MessageViewer({ sessionId }: Props) {
  const [history, setHistory] = useState<LogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [live, setLive] = useState<LogEntry[]>([]);
  const [liveActive, setLiveActive] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  const fetchHistory = useCallback(() => {
    fetch(`/api/sessions/${encodeURIComponent(sessionId)}/messages?page=${page}&limit=${PAGE_SIZE}`)
      .then((r) => r.json())
      .then((data: HistoryResponse) => {
        setHistory(data.items);
        setTotal(data.total);
      })
      .catch(() => {});
  }, [sessionId, page]);

  useEffect(() => { fetchHistory(); }, [fetchHistory]);

  const startLive = useCallback(() => {
    if (wsRef.current) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/api/sessions/${encodeURIComponent(sessionId)}/messages/stream`);
    ws.onmessage = (e: MessageEvent) => {
      const msg = JSON.parse(e.data as string) as LogEntry;
      setLive((prev) => [msg, ...prev].slice(0, 200));
    };
    ws.onopen = () => setLiveActive(true);
    ws.onclose = () => { setLiveActive(false); wsRef.current = null; };
    wsRef.current = ws;
  }, [sessionId]);

  const stopLive = useCallback(() => {
    wsRef.current?.close();
    wsRef.current = null;
  }, []);

  useEffect(() => () => wsRef.current?.close(), []);

  const totalPages = Math.ceil(total / PAGE_SIZE) || 1;

  return (
    <div style={{ marginTop: '1.5rem' }}>
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem', alignItems: 'center' }}>
        <strong style={{ fontSize: '0.875rem' }}>Message Viewer</strong>
        <button style={btn} onClick={fetchHistory}>Refresh History</button>
        {!liveActive
          ? <button style={btn} onClick={startLive}>Start Live Tail</button>
          : <button style={{ ...btn, color: '#22c55e' }} onClick={stopLive}>Stop Live Tail</button>
        }
      </div>

      {liveActive && live.length > 0 && (
        <section style={{ marginBottom: '1rem' }}>
          <h3 style={{ fontSize: '0.8rem', color: '#6b7280', marginBottom: '0.25rem' }}>Live</h3>
          <MessageTable entries={live} />
        </section>
      )}

      <section>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.25rem' }}>
          <h3 style={{ fontSize: '0.8rem', color: '#6b7280' }}>History ({total} total)</h3>
          <button style={btn} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</button>
          <span style={{ fontSize: '0.75rem' }}>Page {page}/{totalPages}</span>
          <button style={btn} disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
        </div>
        <MessageTable entries={history} />
      </section>
    </div>
  );
}

function MessageTable({ entries }: { entries: LogEntry[] }) {
  if (entries.length === 0) return <div style={{ fontSize: '0.75rem', color: '#9ca3af' }}>No messages.</div>;
  return (
    <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: '0.75rem' }}>
      <thead>
        <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
          <th style={th}>Time</th>
          <th style={th}>Dir</th>
          <th style={th}>Message</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((e, i) => (
          <tr key={i} style={{ borderBottom: '1px solid #f3f4f6' }}>
            <td style={{ ...td, whiteSpace: 'nowrap' }}>{e.timestamp.slice(11, 23)}</td>
            <td style={{ ...td, color: DIR_COLORS[e.direction], fontWeight: 600 }}>{e.direction}</td>
            <td style={{ ...td, wordBreak: 'break-all', color: '#374151' }}>{decodeRaw(e.raw)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const btn: React.CSSProperties = { padding: '0.2rem 0.4rem', fontSize: '0.75rem', cursor: 'pointer', borderRadius: '0.25rem', border: '1px solid #d1d5db' };
const th: React.CSSProperties = { padding: '0.25rem 0.5rem', textAlign: 'left', color: '#6b7280', fontWeight: 600 };
const td: React.CSSProperties = { padding: '0.25rem 0.5rem' };
