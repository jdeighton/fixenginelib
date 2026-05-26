import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Engine } from '@fixenginelib/core';
import { AdminPortal } from './AdminPortal.js';

const PORT = 18080;

let engine: Engine;
let portal: AdminPortal;

beforeEach(async () => {
  engine = new Engine([]);
  portal = new AdminPortal(engine, { port: PORT });
  await portal.start();
});

afterEach(async () => {
  await portal.stop();
});

async function get(path: string) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`);
  return { status: res.status, body: await res.json() as unknown };
}

describe('AdminPortal', () => {
  it('GET /api/sessions returns empty array when no sessions', async () => {
    const { status, body } = await get('/api/sessions');
    expect(status).toBe(200);
    expect(body).toEqual([]);
  });

  it('GET /api/sessions returns session list after addSession', async () => {
    engine.addSession({
      mode: 'client',
      host: '127.0.0.1',
      port: 9999,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
    });

    const { status, body } = await get('/api/sessions');
    expect(status).toBe(200);
    const sessions = body as Array<{ id: string; status: string; config: { mode: string } }>;
    expect(sessions.length).toBe(1);
    expect(sessions[0].id).toBe('SENDER-TARGET-FIX.4.2');
    expect(sessions[0].status).toBe('disconnected');
    expect(sessions[0].config.mode).toBe('client');
  });

  it('GET /api/sessions/:id returns 404 for unknown session', async () => {
    const { status } = await get('/api/sessions/nonexistent');
    expect(status).toBe(404);
  });

  it('GET /api/sessions/:id returns session details', async () => {
    engine.addSession({
      mode: 'client',
      host: '127.0.0.1',
      port: 9999,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
    });

    const { status, body } = await get('/api/sessions/SENDER-TARGET-FIX.4.2');
    expect(status).toBe(200);
    const session = body as { id: string; config: { senderCompId: string } };
    expect(session.id).toBe('SENDER-TARGET-FIX.4.2');
    expect(session.config.senderCompId).toBe('SENDER');
  });
});

async function post(path: string, body?: unknown) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`, {
    method: 'POST',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() as unknown };
}

describe('AdminPortal session controls', () => {
  it('POST /api/sessions/:id/disconnect returns 404 for unknown session', async () => {
    const { status } = await post('/api/sessions/nonexistent/disconnect');
    expect(status).toBe(404);
  });

  it('POST /api/sessions/:id/seq resets sequence numbers when disconnected', async () => {
    engine.addSession({
      mode: 'client',
      host: '127.0.0.1',
      port: 9999,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
    });

    const { status, body } = await post('/api/sessions/SENDER-TARGET-FIX.4.2/seq', {
      outSeqNum: 10,
      inSeqNum: 5,
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({ outSeqNum: 10, inSeqNum: 5 });
  });

  it('GET /api/sessions/:id/messages returns paginated log entries', async () => {
    engine.addSession({
      mode: 'client',
      host: '127.0.0.1',
      port: 9999,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
    });

    const { status, body } = await get('/api/sessions/SENDER-TARGET-FIX.4.2/messages');
    expect(status).toBe(200);
    const resp = body as { total: number; page: number; limit: number; items: unknown[] };
    expect(resp.total).toBeGreaterThanOrEqual(0);
    expect(resp.page).toBe(1);
    expect(Array.isArray(resp.items)).toBe(true);
  });

  it('POST /api/sessions/:id/seq resets sequence numbers even when already disconnected (idempotent)', async () => {
    engine.addSession({
      mode: 'client',
      host: '127.0.0.1',
      port: 9999,
      senderCompId: 'SENDER2',
      targetCompId: 'TARGET2',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
    });

    // Call twice — second call should also succeed
    await post('/api/sessions/SENDER2-TARGET2-FIX.4.2/seq', { outSeqNum: 5, inSeqNum: 3 });
    const { status, body } = await post('/api/sessions/SENDER2-TARGET2-FIX.4.2/seq', { outSeqNum: 10, inSeqNum: 7 });
    expect(status).toBe(200);
    expect(body).toMatchObject({ outSeqNum: 10, inSeqNum: 7 });
  });

  it('POST /api/sessions/:id/connect returns 400 for server-mode session', async () => {
    engine.addSession({
      mode: 'server',
      port: 19301,
      senderCompId: 'SERVER',
      targetCompId: 'CLIENT',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
    });

    const { status } = await post('/api/sessions/SERVER-CLIENT-FIX.4.2/connect');
    expect(status).toBe(400);
  });
});
