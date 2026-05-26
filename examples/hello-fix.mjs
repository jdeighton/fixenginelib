/**
 * hello-fix.mjs
 *
 * Demonstrates a FIX 4.2 session between an in-process server and client,
 * sending a single E-mini S&P 500 Sep-2026 futures NewOrderSingle.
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
  senderCompId: 'XCME-GW',    // CME Gateway (seller/venue)
  targetCompId: 'FUND-A',
  beginString: 'FIX.4.2',
  heartbeatIntervalSecs: 30,
  logDir: LOG_DIR,
}]);

// ── 2. Client engine ─────────────────────────────────────────────────────────

const clientEngine = new Engine([{
  mode: 'client',
  host: '127.0.0.1',
  port: PORT,
  senderCompId: 'FUND-A',
  targetCompId: 'XCME-GW',
  beginString: 'FIX.4.2',
  heartbeatIntervalSecs: 30,
  logDir: LOG_DIR,
}]);

// ── 3. Start both engines ─────────────────────────────────────────────────────

serverEngine.start();
clientEngine.start();

// ── 4. Wait for client to go active, then gateway sends a NewOrderSingle ──────

const clientSession  = clientEngine.getSession('FUND-A-XCME-GW-FIX.4.2');
const serverSessionId = 'XCME-GW-FUND-A-FIX.4.2';

function fixNow() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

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

    console.log('[server] Sending NewOrderSingle (35=D) — ESU6 E-mini S&P 500 Sep 2026...');
    serverEngine.sendMessage(serverSessionId, new Map([
      [35,  'D'],          // MsgType        = NewOrderSingle
      [11,  'ORD-001'],    // ClOrdID
      [1,   'ACC-42'],     // Account
      [55,  'ESU6'],       // Symbol          — E-mini S&P 500 Sep 2026
      [207, 'XCME'],       // SecurityExchange — CME MIC code
      [167, 'FUT'],        // SecurityType    — Futures
      [200, '202609'],     // MaturityMonthYear
      [54,  '1'],          // Side            = Buy
      [60,  fixNow()],     // TransactTime
      [40,  '2'],          // OrdType         = Limit
      [44,  '5923.25'],    // Price           (1 tick = $12.50, quoted in index points)
      [38,  '10'],         // OrderQty        (contracts)
    ]));
  }, 50);
});

// ── 5. Client receives the message and prints each field ──────────────────────

async function consumeMessages() {
  for await (const msg of clientEngine.messages()) {
    console.log('[client] Received application message:');
    console.log(`  MsgType    (35): ${msg.get(35)} (NewOrderSingle)`);
    console.log(`  ClOrdID    (11): ${msg.get(11)}`);
    console.log(`  Account     (1): ${msg.get(1)}`);
    console.log(`  Symbol     (55): ${msg.get(55)}`);
    console.log(`  Exchange  (207): ${msg.get(207)}`);
    console.log(`  SecType   (167): ${msg.get(167)}`);
    console.log(`  Expiry    (200): ${msg.get(200)}`);
    console.log(`  Side       (54): ${msg.get(54) === '1' ? 'Buy' : 'Sell'}`);
    console.log(`  OrdType    (40): ${msg.get(40) === '2' ? 'Limit' : msg.get(40)}`);
    console.log(`  Price      (44): ${msg.get(44)}`);
    console.log(`  Qty        (38): ${msg.get(38)} contracts`);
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
