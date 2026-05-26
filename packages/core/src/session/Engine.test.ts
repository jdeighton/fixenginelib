import { describe, it, expect, afterEach } from 'vitest';
import { createServer } from 'node:net';
import type { Server, Socket } from 'node:net';
import { Engine } from './Engine.js';
import { FIXStreamParser } from './FIXStreamParser.js';
import { serialize } from '../codec/serialize.js';
import { Message } from '../codec/Message.js';
import { existsSync, rmSync } from 'node:fs';

const TEST_LOG_DIR = './test-logs';

afterEach(() => {
  if (existsSync(TEST_LOG_DIR)) rmSync(TEST_LOG_DIR, { recursive: true });
});

/** Minimal FIX counterparty server for testing. */
function createFIXServer(
  port: number,
  handler: (socket: Socket, send: (fields: Map<number, string>) => void, messages: AsyncIterable<Message>) => Promise<void>,
): Promise<Server> {
  return new Promise((resolve) => {
    const server = createServer((socket) => {
      socket.setEncoding('utf8');
      const queue: ((msg: Message) => void)[] = [];
      const received: Message[] = [];
      const parser = new FIXStreamParser();

      function send(fields: Map<number, string>): void {
        const wire = serialize('FIX.4.2', fields);
        socket.write(wire);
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
          const msg = Message.parse(raw, { direction: 'IN', sessionId: 'server' });
          // Auto-respond to Logout (35=5) with a Logout echo, and still deliver to handler
          if (msg.get(35) === '5') {
            send(new Map([[35, '5'], [49, 'SERVER'], [56, 'CLIENT'], [34, '99'], [52, '20240115-10:00:00']]));
          }
          if (queue.length > 0) queue.shift()!(msg);
          else received.push(msg);
        });
      });

      handler(socket, send, messages).catch(() => socket.destroy());
    });

    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Engine (client mode)', () => {
  it('completes logon handshake and delivers Application Messages via async iterator', { timeout: 15000 }, async () => {
    const PORT = 19001;

    const server = await createFIXServer(PORT, async (socket, send, messages) => {
      // Wait for Logon from client
      const logon = (await messages[Symbol.asyncIterator]().next()).value;
      expect(logon.get(35)).toBe('A');

      // Respond with Logon
      send(new Map([[35, 'A'], [49, 'TARGET'], [56, 'SENDER'], [34, '1'], [52, '20240115-10:00:00'], [98, '0'], [108, '30']]));

      // Send a NewOrderSingle Application Message
      send(new Map([[35, 'D'], [49, 'TARGET'], [56, 'SENDER'], [34, '2'], [52, '20240115-10:00:01'], [11, 'ORD001'], [55, 'AAPL'], [54, '1'], [40, '1'], [38, '100'], [60, '20240115-10:00:01']]));
    });

    const engine = new Engine([{
      mode: 'client',
      host: '127.0.0.1',
      port: PORT,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
      logDir: TEST_LOG_DIR,
    }]);

    engine.start();

    // Collect the first Application Message from the async iterator
    const received: Message[] = [];
    const iterator = engine.messages()[Symbol.asyncIterator]();
    const result = await Promise.race([
      iterator.next().then((r) => { if (!r.done) received.push(r.value); }),
      delay(3000).then(() => { /* timeout */ }),
    ]);
    void result;

    expect(received.length).toBe(1);
    expect(received[0].get(35)).toBe('D');
    expect(received[0].get(11)).toBe('ORD001');
    expect(received[0].direction).toBe('IN');

    await engine.stop();
    await closeServer(server);
  });

  it('responds to TestRequest with Heartbeat containing TestReqID', { timeout: 15000 }, async () => {
    const PORT = 19002;
    let receivedHeartbeat: Message | null = null;

    const server = await createFIXServer(PORT, async (_socket, send, messages) => {
      const iter = messages[Symbol.asyncIterator]();

      // Logon handshake
      await iter.next(); // consume client Logon
      send(new Map([[35, 'A'], [49, 'TARGET'], [56, 'SENDER'], [34, '1'], [52, '20240115-10:00:00'], [98, '0'], [108, '30']]));

      await delay(100); // let logon settle

      // Send TestRequest
      send(new Map([[35, '1'], [49, 'TARGET'], [56, 'SENDER'], [34, '2'], [52, '20240115-10:00:01'], [112, 'TEST123']]));

      // Wait for Heartbeat response
      let attempts = 0;
      while (attempts++ < 10) {
        const next = await Promise.race([iter.next(), delay(300).then(() => null)]);
        if (next && !next.done && next.value.get(35) === '0') {
          receivedHeartbeat = next.value;
          break;
        }
      }
    });

    const engine = new Engine([{
      mode: 'client',
      host: '127.0.0.1',
      port: PORT,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
      logDir: TEST_LOG_DIR,
    }]);

    engine.start();
    await delay(1500);
    await engine.stop();
    await closeServer(server);

    expect(receivedHeartbeat).not.toBeNull();
    expect(receivedHeartbeat!.get(112)).toBe('TEST123');
  });

  it('writes Session Log with IN/OUT entries', { timeout: 15000 }, async () => {
    const PORT = 19003;

    const server = await createFIXServer(PORT, async (_socket, send, messages) => {
      await messages[Symbol.asyncIterator]().next(); // consume Logon
      send(new Map([[35, 'A'], [49, 'TARGET'], [56, 'SENDER'], [34, '1'], [52, '20240115-10:00:00'], [98, '0'], [108, '30']]));
    });

    const engine = new Engine([{
      mode: 'client',
      host: '127.0.0.1',
      port: PORT,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
      logDir: TEST_LOG_DIR,
    }]);

    engine.start();
    await delay(500);
    await engine.stop();
    await closeServer(server);

    const { readdirSync, readFileSync } = await import('node:fs');
    const files = readdirSync(TEST_LOG_DIR);
    expect(files.length).toBeGreaterThan(0);

    const logContent = readFileSync(`${TEST_LOG_DIR}/${files[0]}`, 'utf8');
    expect(logContent).toMatch(/OUT  8=FIX\.4\.2/); // outbound Logon
    expect(logContent).toMatch(/IN  8=FIX\.4\.2/);  // inbound Logon
  });

  it('sends Logout and disconnects cleanly on engine.stop()', { timeout: 15000 }, async () => {
    const PORT = 19004;
    let receivedLogout = false;
    let seqNum = 1;

    // Use an inline server so we can track Logout synchronously at the data-handler level.
    const server = await new Promise<Server>((resolve) => {
      const s = createServer((socket) => {
        socket.setEncoding('utf8');
        const parser = new FIXStreamParser();

        function sendRaw(fields: Map<number, string>): void {
          socket.write(serialize('FIX.4.2', fields));
        }

        socket.on('data', (chunk: string) => {
          parser.feed(chunk, (raw) => {
            const msg = Message.parse(raw, { direction: 'IN', sessionId: 'server' });
            const msgType = msg.get(35);
            if (msgType === 'A') {
              sendRaw(new Map([[35, 'A'], [49, 'TARGET'], [56, 'SENDER'], [34, String(seqNum++)], [52, '20240115-10:00:00'], [98, '0'], [108, '30']]));
            } else if (msgType === '5') {
              receivedLogout = true;
              sendRaw(new Map([[35, '5'], [49, 'TARGET'], [56, 'SENDER'], [34, String(seqNum++)], [52, '20240115-10:00:00']]));
            }
          });
        });
      });
      s.listen(PORT, '127.0.0.1', () => resolve(s));
    });

    const engine = new Engine([{
      mode: 'client',
      host: '127.0.0.1',
      port: PORT,
      senderCompId: 'SENDER',
      targetCompId: 'TARGET',
      beginString: 'FIX.4.2',
      heartbeatIntervalSecs: 30,
      logDir: TEST_LOG_DIR,
    }]);

    engine.start();
    await delay(300);
    await engine.stop();
    await closeServer(server);

    expect(receivedLogout).toBe(true);
  });
});
