import { describe, it, expect, afterEach } from 'vitest';
import { createConnection } from 'node:net';
import type { Socket } from 'node:net';
import { Engine } from './Engine.js';
import { FIXStreamParser } from './FIXStreamParser.js';
import { serialize } from '../codec/serialize.js';
import { Message } from '../codec/Message.js';
import { existsSync, rmSync } from 'node:fs';

const TEST_LOG_DIR = './test-logs-server';

afterEach(() => {
  if (existsSync(TEST_LOG_DIR)) rmSync(TEST_LOG_DIR, { recursive: true });
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface FIXClient {
  socket: Socket;
  send: (fields: Map<number, string>) => void;
  messages: AsyncIterable<Message>;
}

/** Connect a FIX client to the engine's server. Auto-echoes Logout so engine.stop() resolves cleanly. */
function connectFIXClient(port: number): Promise<FIXClient> {
  return new Promise((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.setEncoding('utf8');
    const parser = new FIXStreamParser();
    const queue: ((msg: Message) => void)[] = [];
    const received: Message[] = [];
    let seqNum = 1;

    function send(fields: Map<number, string>): void {
      socket.write(serialize('FIX.4.2', fields));
    }

    const messages: AsyncIterable<Message> = {
      [Symbol.asyncIterator]: () => ({
        next: (): Promise<IteratorResult<Message>> => {
          if (received.length > 0) return Promise.resolve({ value: received.shift()!, done: false });
          return new Promise((res) => queue.push((msg) => res({ value: msg, done: false })));
        },
      }),
    };

    socket.on('data', (chunk: string) => {
      parser.feed(chunk, (raw) => {
        const msg = Message.parse(raw, { direction: 'IN', sessionId: 'client' });
        // Auto-echo Logout so engine.stop() can complete the FIX handshake cleanly
        if (msg.get(35) === '5') {
          send(new Map([[35, '5'], [49, 'CLIENT'], [56, 'SERVER'], [34, String(seqNum++)], [52, '20240115-10:00:00']]));
        }
        if (queue.length > 0) queue.shift()!(msg);
        else received.push(msg);
      });
    });

    socket.on('error', () => {}); // ECONNRESET is expected when server closes after Logout
    socket.on('connect', () => resolve({ socket, send, messages }));
  });
}

describe('Engine (server mode)', () => {
  it('completes Logon handshake when client connects', { timeout: 15000 }, async () => {
    const PORT = 19101;

    const engine = new Engine([{
      mode: 'server',
      port: PORT,
      senderCompId: 'SERVER',
      targetCompId: 'CLIENT',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
      logDir: TEST_LOG_DIR,
    }]);
    engine.start();

    await delay(50); // let server start listening

    const { socket, send, messages } = await connectFIXClient(PORT);
    const iter = messages[Symbol.asyncIterator]();

    // Send Logon
    send(new Map([[35, 'A'], [49, 'CLIENT'], [56, 'SERVER'], [34, '1'], [52, '20240115-10:00:00'], [98, '0'], [108, '30']]));

    // Expect Logon response
    const logon = (await iter.next()).value;
    expect(logon.get(35)).toBe('A');

    await engine.stop(); // sends Logout; client auto-echoes → session closes cleanly
    socket.destroy();
  });

  it('delivers Application Messages from connected client via async iterator', { timeout: 15000 }, async () => {
    const PORT = 19102;

    const engine = new Engine([{
      mode: 'server',
      port: PORT,
      senderCompId: 'SERVER',
      targetCompId: 'CLIENT',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
      logDir: TEST_LOG_DIR,
    }]);
    engine.start();

    await delay(50);

    const { socket, send, messages } = await connectFIXClient(PORT);
    const clientIter = messages[Symbol.asyncIterator]();

    // Logon
    send(new Map([[35, 'A'], [49, 'CLIENT'], [56, 'SERVER'], [34, '1'], [52, '20240115-10:00:00'], [98, '0'], [108, '30']]));
    await clientIter.next(); // consume Logon response

    // Send an Application Message
    send(new Map([[35, 'D'], [49, 'CLIENT'], [56, 'SERVER'], [34, '2'], [52, '20240115-10:00:01'], [11, 'ORD001'], [55, 'AAPL'], [54, '1'], [40, '1'], [38, '100'], [60, '20240115-10:00:01']]));

    const received: Message[] = [];
    const engineIter = engine.messages()[Symbol.asyncIterator]();
    const result = await Promise.race([
      engineIter.next().then((r) => { if (!r.done) received.push(r.value); }),
      delay(2000),
    ]);
    void result;

    expect(received.length).toBe(1);
    expect(received[0].get(35)).toBe('D');
    expect(received[0].get(11)).toBe('ORD001');

    await engine.stop();
    socket.destroy();
  });

  it('handles client-initiated Logout gracefully', { timeout: 15000 }, async () => {
    const PORT = 19103;

    const engine = new Engine([{
      mode: 'server',
      port: PORT,
      senderCompId: 'SERVER',
      targetCompId: 'CLIENT',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
      logDir: TEST_LOG_DIR,
    }]);
    engine.start();

    await delay(50);

    const { socket, send, messages } = await connectFIXClient(PORT);
    const iter = messages[Symbol.asyncIterator]();

    // Logon
    send(new Map([[35, 'A'], [49, 'CLIENT'], [56, 'SERVER'], [34, '1'], [52, '20240115-10:00:00'], [98, '0'], [108, '30']]));
    await iter.next(); // consume Logon response

    // Send Logout
    send(new Map([[35, '5'], [49, 'CLIENT'], [56, 'SERVER'], [34, '2'], [52, '20240115-10:00:01']]));

    // Expect Logout echo from server
    const logout = (await iter.next()).value;
    expect(logout.get(35)).toBe('5');

    await delay(100); // let session close
    await engine.stop();
    socket.destroy();
  });
});
