/**
 * hello-fix.mjs
 *
 * Demonstrates a FIX 4.2 session between an in-process server and client.
 *
 * Run from the repo root after `npm run build`:
 *   node examples/hello-fix.mjs
 */

import { Engine } from '../packages/core/dist/index.js';

const PORT = 9878;
const LOG_DIR = './examples/logs';

// ── 1. Server engine ─────────────────────────────────────────────────────────

const serverEngine = new Engine([{
  mode: 'server',
  port: PORT,
  senderCompId: 'BROKER',
  targetCompId: 'CLIENT',
  beginString: 'FIX.4.2',
  heartbeatIntervalSecs: 30,
  logDir: LOG_DIR,
}]);

// ── 2. Client engine ─────────────────────────────────────────────────────────

const clientEngine = new Engine([{
  mode: 'client',
  host: '127.0.0.1',
  port: PORT,
  senderCompId: 'CLIENT',
  targetCompId: 'BROKER',
  beginString: 'FIX.4.2',
  heartbeatIntervalSecs: 30,
  logDir: LOG_DIR,
}]);

// ── 3. Start both engines ─────────────────────────────────────────────────────

serverEngine.start();
clientEngine.start();

// ── 4. Wait for client to go active, then server sends a NewOrderSingle ───────

const clientSession = clientEngine.getSession('CLIENT-BROKER-FIX.4.2');
const serverSessionId = 'BROKER-CLIENT-FIX.4.2';

clientSession.on('status', (status) => {
  if (status !== 'active') return;

  console.log('[client] Session active — waiting for application messages...\n');

  // Give the server session a tick to reach 'active' too
  setTimeout(() => {
    const serverSession = serverEngine.getSession(serverSessionId);
    if (!serverSession || serverSession.getStatus() !== 'active') {
      console.error('[server] Session not active yet');
      return;
    }

    console.log('[server] Sending NewOrderSingle (35=D) to client...');
    serverEngine.sendMessage(serverSessionId, new Map([
      [35, 'D'],            // MsgType = NewOrderSingle
      [11, 'ORD-001'],      // ClOrdID
      [55, 'AAPL'],         // Symbol
      [54, '1'],            // Side = Buy
      [60, '20240115-10:00:00'], // TransactTime
      [40, '2'],            // OrdType = Limit
      [44, '189.50'],       // Price
      [38, '100'],          // OrderQty
    ]));
  }, 50);
});

// ── 5. Client receives the message and prints each field ──────────────────────

async function consumeMessages() {
  for await (const msg of clientEngine.messages()) {
    console.log('[client] Received application message:');
    console.log(`  MsgType  (35): ${msg.get(35)}`);
    console.log(`  ClOrdID  (11): ${msg.get(11)}`);
    console.log(`  Symbol   (55): ${msg.get(55)}`);
    console.log(`  Side     (54): ${msg.get(54) === '1' ? 'Buy' : 'Sell'}`);
    console.log(`  OrdType  (40): ${msg.get(40) === '2' ? 'Limit' : msg.get(40)}`);
    console.log(`  Price    (44): ${msg.get(44)}`);
    console.log(`  Qty      (38): ${msg.get(38)}`);
    console.log();

    // One message is enough for this demo
    break;
  }

  console.log('[demo] Shutting down...');
  await clientEngine.stop();
  await serverEngine.stop();
  console.log('[demo] Done.');
}

consumeMessages().catch(console.error);
