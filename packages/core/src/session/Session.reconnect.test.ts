import { describe, it, expect, afterEach } from 'vitest';
import { createServer } from 'node:net';
import type { Server, Socket } from 'node:net';
import { Session } from './Session.js';
import { FIXStreamParser } from './FIXStreamParser.js';
import { serialize } from '../codec/serialize.js';
import { Message } from '../codec/Message.js';
import { existsSync, rmSync } from 'node:fs';

const TEST_LOG_DIR = './test-logs-reconnect';

afterEach(() => {
  if (existsSync(TEST_LOG_DIR)) rmSync(TEST_LOG_DIR, { recursive: true });
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createEchoServer(port: number, onConnect: (socket: Socket, send: (f: Map<number, string>) => void) => void): Promise<Server> {
  return new Promise((resolve) => {
    const server = createServer((socket) => {
      socket.setEncoding('utf8');
      const parser = new FIXStreamParser();
      let seq = 1;

      function send(fields: Map<number, string>): void {
        socket.write(serialize('FIX.4.2', fields));
      }

      socket.on('data', (chunk: string) => {
        parser.feed(chunk, (raw) => {
          const msg = Message.parse(raw, { direction: 'IN', sessionId: 'server' });
          const msgType = msg.get(35);
          if (msgType === 'A') {
            send(new Map([[35, 'A'], [49, 'TARGET'], [56, 'SENDER'], [34, String(seq++)], [52, '20240115-10:00:00'], [98, '0'], [108, '30']]));
          } else if (msgType === '5') {
            send(new Map([[35, '5'], [49, 'TARGET'], [56, 'SENDER'], [34, String(seq++)], [52, '20240115-10:00:00']]));
          }
        });
      });

      socket.on('error', () => {});
      onConnect(socket, send);
    });
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe('Session reconnection', () => {
  it('reconnects after server drops the connection', { timeout: 15000 }, async () => {
    const PORT = 19201;
    let serverSocket: Socket | undefined;

    const server = await createEchoServer(PORT, (socket) => { serverSocket = socket; });

    const session = new Session({
      mode: 'client',
      host: '127.0.0.1',
      port: PORT,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
      logDir: TEST_LOG_DIR,
      reconnect: { maxAttempts: 3, delayMs: 100, backoffFactor: 1 },
    });

    const reconnectEvents: number[] = [];
    session.on('reconnect_scheduled', ({ attempt }: { attempt: number }) => reconnectEvents.push(attempt));

    session.connect();
    await delay(200); // wait for Logon handshake

    expect(session.getStatus()).toBe('active');

    // Server drops the connection
    serverSocket!.destroy();
    await delay(300); // wait for disconnect + first reconnect

    expect(reconnectEvents.length).toBeGreaterThan(0);
    // After reconnect, session should be active again
    await delay(300);
    expect(session.getStatus()).toBe('active');

    await session.disconnect();
    await closeServer(server);
  });

  it('emits reconnect_exhausted after maxAttempts', { timeout: 15000 }, async () => {
    const PORT = 19202;

    // Create a server that immediately closes connections
    const server = await new Promise<Server>((resolve) => {
      const s = createServer((socket) => socket.destroy());
      s.listen(PORT, '127.0.0.1', () => resolve(s));
    });

    const session = new Session({
      mode: 'client',
      host: '127.0.0.1',
      port: PORT,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
      logDir: TEST_LOG_DIR,
      reconnect: { maxAttempts: 2, delayMs: 50, backoffFactor: 1 },
    });

    let exhausted = false;
    session.on('reconnect_exhausted', () => { exhausted = true; });
    session.on('error', () => {}); // suppress connection errors

    session.connect();
    await delay(500); // 2 attempts × 50ms + initial connection time

    expect(exhausted).toBe(true);

    await closeServer(server);
  });
});

describe('Session sequence mismatch', () => {
  it('sends ResendRequest on gap (default policy)', { timeout: 15000 }, async () => {
    const PORT = 19203;
    let receivedResendRequest = false;

    const server = await new Promise<Server>((resolve) => {
      const s = createServer((socket) => {
        socket.setEncoding('utf8');
        const parser = new FIXStreamParser();
        let seq = 1;

        function send(fields: Map<number, string>): void {
          socket.write(serialize('FIX.4.2', fields));
        }

        socket.on('data', (chunk: string) => {
          parser.feed(chunk, (raw) => {
            const msg = Message.parse(raw, { direction: 'IN', sessionId: 'server' });
            const msgType = msg.get(35);
            if (msgType === 'A') {
              send(new Map([[35, 'A'], [49, 'TARGET'], [56, 'SENDER'], [34, String(seq++)], [52, '20240115-10:00:00'], [98, '0'], [108, '30']]));
              // Send app message with seq gap (skip seq 2, go straight to seq 5)
              send(new Map([[35, 'D'], [49, 'TARGET'], [56, 'SENDER'], [34, String(5)], [52, '20240115-10:00:01'], [11, 'ORD001'], [55, 'AAPL']]));
            } else if (msgType === '2') {
              receivedResendRequest = true;
            } else if (msgType === '5') {
              send(new Map([[35, '5'], [49, 'TARGET'], [56, 'SENDER'], [34, String(seq++)], [52, '20240115-10:00:00']]));
            }
          });
        });
        socket.on('error', () => {});
      });
      s.listen(PORT, '127.0.0.1', () => resolve(s));
    });

    const session = new Session({
      mode: 'client',
      host: '127.0.0.1',
      port: PORT,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
      logDir: TEST_LOG_DIR,
      seqMismatch: 'resend',
    });

    session.connect();
    await delay(300);
    await session.disconnect();
    await closeServer(server);

    expect(receivedResendRequest).toBe(true);
  });
});
