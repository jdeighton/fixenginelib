/**
 * demo-with-admin.mjs
 *
 * Runs a persistent FIX 4.2 session between an in-process gateway and fund,
 * with the Admin Portal running at http://localhost:8080.
 *
 * The gateway sends a new futures NewOrderSingle every 5 seconds, cycling
 * through five September-2026 contracts across CME, CBOT, NYMEX, and COMEX,
 * so there is a live stream of messages to watch in the portal.
 *
 * Run from the repo root after `npm run build`:
 *   node examples/demo-with-admin.mjs
 *
 * Then open http://localhost:8080 in a browser.
 * Press Ctrl+C to stop.
 */

import { Engine } from '../packages/core/dist/index.js';
import { AdminPortal } from '../packages/admin/dist/server/AdminPortal.js';

const FIX_PORT   = 9878;
const ADMIN_PORT = 8080;
const LOG_DIR    = './examples/logs';

// ── Futures universe — September 2026 expiry ──────────────────────────────────
//
// Month code U = September.  MIC codes per ISO 10383:
//   XCME — CME (Chicago Mercantile Exchange)
//   XCBT — CBOT (Chicago Board of Trade)
//   XNYM — NYMEX (New York Mercantile Exchange)
//   XCEC — COMEX (Commodity Exchange, Inc.)

const FUTURES = [
  {
    symbol:   'ESU6',    // E-mini S&P 500 futures
    name:     'E-mini S&P 500',
    exchange: 'XCME',
    midPrice: 5923.00,
    tickSize: 0.25,      // $12.50 / tick
    decimals: 2,
    maxQty:   20,
  },
  {
    symbol:   'NQU6',    // E-mini NASDAQ-100 futures
    name:     'E-mini NASDAQ-100',
    exchange: 'XCME',
    midPrice: 21445.00,
    tickSize: 0.25,      // $5.00 / tick
    decimals: 2,
    maxQty:   10,
  },
  {
    symbol:   'ZNU6',    // 10-Year US Treasury Note futures
    name:     '10-Year T-Note',
    exchange: 'XCBT',
    midPrice: 110.03125, // 110-01 in 32nds; quoted as decimal in this demo
    tickSize: 0.015625,  // 1/64 point = $15.625 / tick
    decimals: 6,
    maxQty:   50,
  },
  {
    symbol:   'CLU6',    // WTI Crude Oil futures
    name:     'WTI Crude Oil',
    exchange: 'XNYM',
    midPrice: 72.00,
    tickSize: 0.01,      // $10.00 / tick
    decimals: 2,
    maxQty:   25,
  },
  {
    symbol:   'GCU6',    // Gold futures
    name:     'Gold',
    exchange: 'XCEC',
    midPrice: 3241.00,
    tickSize: 0.10,      // $10.00 / tick
    decimals: 1,
    maxQty:   10,
  },
];

// ── 1. Engines ────────────────────────────────────────────────────────────────

const serverEngine = new Engine([{
  mode: 'server',
  port: FIX_PORT,
  senderCompId: 'XCME-GW',   // Simulated CME gateway
  targetCompId: 'FUND-A',
  beginString: 'FIX.4.2',
  heartbeatIntervalSecs: 30,
  logDir: LOG_DIR,
}]);

const clientEngine = new Engine([{
  mode: 'client',
  host: '127.0.0.1',
  port: FIX_PORT,
  senderCompId: 'FUND-A',
  targetCompId: 'XCME-GW',
  beginString: 'FIX.4.2',
  heartbeatIntervalSecs: 30,
  logDir: LOG_DIR,
  reconnect: { maxAttempts: 0, delayMs: 1000, backoffFactor: 2, maxDelayMs: 10000 },
}]);

// ── 2. Admin portal (wraps the server engine) ─────────────────────────────────

const admin = new AdminPortal(serverEngine, { port: ADMIN_PORT });

// ── 3. Start everything ───────────────────────────────────────────────────────

serverEngine.start();
clientEngine.start();
await admin.start();

console.log(`\nAdmin portal : http://localhost:${ADMIN_PORT}`);
console.log(`FIX session  : FUND-A <-> XCME-GW on port ${FIX_PORT}`);
console.log('Instruments  : ESU6 · NQU6 · ZNU6 · CLU6 · GCU6  (Sep 2026)');
console.log('Press Ctrl+C to stop.\n');

// ── Helpers ───────────────────────────────────────────────────────────────────

function fixNow() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

function randomPrice(fut) {
  // ±10 ticks around mid
  const ticks = Math.floor((Math.random() - 0.5) * 20);
  return (fut.midPrice + ticks * fut.tickSize).toFixed(fut.decimals);
}

// ── 4. Send a NewOrderSingle every 5 s once the session is active ─────────────

let orderSeq = 1;
let sendTimer = null;

const clientSession  = clientEngine.getSession('FUND-A-XCME-GW-FIX.4.2');
const serverSessionId = 'XCME-GW-FUND-A-FIX.4.2';

clientSession.on('status', (status) => {
  console.log(`[session] status → ${status}`);

  if (status === 'active') {
    console.log('[session] Active — gateway will send a NewOrderSingle every 5 s\n');

    sendTimer = setInterval(() => {
      const serverSession = serverEngine.getSession(serverSessionId);
      if (!serverSession || serverSession.getStatus() !== 'active') return;

      const fut     = FUTURES[(orderSeq - 1) % FUTURES.length];
      const clOrdId = `ORD-${String(orderSeq).padStart(4, '0')}`;
      const side    = Math.random() < 0.5 ? '1' : '2';   // Buy / Sell
      const price   = randomPrice(fut);
      const qty     = String(1 + Math.floor(Math.random() * fut.maxQty));

      console.log(
        `[gateway] ${clOrdId}  ${side === '1' ? 'BUY ' : 'SELL'} ${qty.padStart(3)} ${fut.symbol}` +
        ` (${fut.name}) @ ${price}  [${fut.exchange}]`,
      );

      serverEngine.sendMessage(serverSessionId, new Map([
        [35,  'D'],         // MsgType         = NewOrderSingle
        [11,  clOrdId],     // ClOrdID
        [1,   'ACC-42'],    // Account
        [55,  fut.symbol],  // Symbol
        [207, fut.exchange], // SecurityExchange — MIC code
        [167, 'FUT'],       // SecurityType    = Futures
        [200, '202609'],    // MaturityMonthYear — September 2026
        [54,  side],        // Side
        [60,  fixNow()],    // TransactTime
        [40,  '2'],         // OrdType         = Limit
        [44,  price],       // Price
        [38,  qty],         // OrderQty        (contracts)
      ]));

      orderSeq++;
    }, 5000);
  }

  if (status === 'disconnected' && sendTimer) {
    clearInterval(sendTimer);
    sendTimer = null;
  }
});

// ── 5. Consume messages on the client side ────────────────────────────────────

async function consumeMessages() {
  for await (const msg of clientEngine.messages()) {
    const side = msg.get(54) === '1' ? 'BUY ' : 'SELL';
    console.log(
      `[fund-a]  Received ${msg.get(11)}  ${side} ${msg.get(38)?.padStart(3)} ${msg.get(55)}` +
      ` @ ${msg.get(44)}  [${msg.get(207)}  ${msg.get(200)}]`,
    );
  }
}

consumeMessages().catch(console.error);

// ── 6. Clean shutdown on Ctrl+C ───────────────────────────────────────────────

process.on('SIGINT', async () => {
  console.log('\n[demo] Shutting down...');
  if (sendTimer) clearInterval(sendTimer);
  await clientEngine.stop();
  await serverEngine.stop();
  await admin.stop();
  console.log('[demo] Done.');
  process.exit(0);
});
