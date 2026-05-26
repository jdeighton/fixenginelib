/**
 * client-fund-b.mjs
 *
 * FUND-B client — connects to the XCME Gateway on port 9879 and sends
 * commodity futures orders at randomised 5–10 second intervals.
 *
 * Products : CLU6 (WTI Crude Oil), GCU6 (Gold)
 * Account  : ACC-002
 * Admin    : http://localhost:8082
 *
 * Run from the repo root after `npm run build`:
 *   node examples/client-fund-b.mjs
 *
 * Start server.mjs first.
 * Press Ctrl+C to stop.
 */

import { Engine } from '../packages/core/dist/index.js';
import { AdminPortal } from '../packages/admin/dist/server/AdminPortal.js';

const SENDER     = 'FUND-B';
const ACCOUNT    = 'ACC-002';
const SESSION_ID = `${SENDER}-XCME-GW-FIX.4.2`;
const LOG_DIR    = './examples/logs/fund-b';
const ADMIN_PORT = 8082;

// ── Futures universe — commodities, Sep 2026 ──────────────────────────────────
//
//   MIC codes: XNYM = NYMEX, XCEC = COMEX

const FUTURES = [
  {
    symbol:   'CLU6',
    name:     'WTI Crude Oil',
    exchange: 'XNYM',
    midPrice: 72.00,
    tickSize: 0.01,
    decimals: 2,
    maxQty:   25,
  },
  {
    symbol:   'GCU6',
    name:     'Gold',
    exchange: 'XCEC',
    midPrice: 3241.00,
    tickSize: 0.10,
    decimals: 1,
    maxQty:   10,
  },
];

// ── Engine + Admin Portal ─────────────────────────────────────────────────────

const engine = new Engine([{
  mode: 'client',
  host: '127.0.0.1',
  port: 9879,
  senderCompId: SENDER,
  targetCompId: 'XCME-GW',
  beginString: 'FIX.4.2',
  heartbeatIntervalSecs: 30,
  logDir: LOG_DIR,
  reconnect: { maxAttempts: 0, delayMs: 2000, backoffFactor: 2, maxDelayMs: 30000 },
}]);

const admin = new AdminPortal(engine, { port: ADMIN_PORT });

engine.start();
await admin.start();

console.log(`${SENDER} client running`);
console.log(`  Products     : CLU6 · GCU6`);
console.log(`  Gateway      : localhost:9879`);
console.log(`  Account      : ${ACCOUNT}`);
console.log(`  Send interval: 5–10 s (randomised)`);
console.log(`  Admin portal : http://localhost:${ADMIN_PORT}\n`);

// ── Helpers ───────────────────────────────────────────────────────────────────

function fixNow() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

function randomPrice(fut) {
  const ticks = Math.floor((Math.random() - 0.5) * 20);
  return (fut.midPrice + ticks * fut.tickSize).toFixed(fut.decimals);
}

function randomDelay() {
  return 5000 + Math.random() * 5000; // 5–10 seconds
}

// ── Order sending loop ────────────────────────────────────────────────────────

let orderSeq  = 1;
let sendTimer = null;

function scheduleNext() {
  sendTimer = setTimeout(sendOrder, randomDelay());
}

function sendOrder() {
  const session = engine.getSession(SESSION_ID);
  if (!session || session.getStatus() !== 'active') {
    scheduleNext();
    return;
  }

  const fut     = FUTURES[(orderSeq - 1) % FUTURES.length];
  const clOrdId = `FB-${String(orderSeq).padStart(4, '0')}`;
  const side    = Math.random() < 0.5 ? '1' : '2';
  const price   = randomPrice(fut);
  const qty     = String(1 + Math.floor(Math.random() * fut.maxQty));

  console.log(
    `[${SENDER} / ${ACCOUNT}]  Sending ${clOrdId}  ${side === '1' ? 'BUY ' : 'SELL'} ${qty.padStart(3)}` +
    ` ${fut.symbol} (${fut.name}) @ ${price}  [${fut.exchange}]`,
  );

  engine.sendMessage(SESSION_ID, new Map([
    [35,  'D'],
    [11,  clOrdId],
    [1,   ACCOUNT],
    [55,  fut.symbol],
    [207, fut.exchange],
    [167, 'FUT'],
    [200, '202609'],
    [54,  side],
    [60,  fixNow()],
    [40,  '2'],
    [44,  price],
    [38,  qty],
  ]));

  orderSeq++;
  scheduleNext();
}

// ── Session lifecycle ─────────────────────────────────────────────────────────

const session = engine.getSession(SESSION_ID);

session.on('status', (status) => {
  console.log(`[${SENDER}]  status → ${status}`);
  if (status === 'active') {
    console.log(`[${SENDER}]  Connected to XCME-GW — first order in 5–10 s\n`);
    scheduleNext();
  }
  if (status === 'disconnected' && sendTimer) {
    clearTimeout(sendTimer);
    sendTimer = null;
  }
});

session.on('reconnect_scheduled', ({ attempt, delayMs }) => {
  console.log(`[${SENDER}]  Reconnect attempt ${attempt} in ${Math.round(delayMs / 1000)}s`);
});

// ── Consume any messages the server sends back (e.g. ExecutionReports) ────────

async function consumeMessages() {
  for await (const msg of engine.messages()) {
    console.log(`[${SENDER}]  Received ${msg.get(35)} — ClOrdID=${msg.get(11)}`);
  }
}

consumeMessages().catch(console.error);

// ── Clean shutdown on Ctrl+C ──────────────────────────────────────────────────

process.on('SIGINT', async () => {
  console.log(`\n[${SENDER}] Shutting down...`);
  if (sendTimer) clearTimeout(sendTimer);
  await engine.stop();
  await admin.stop();
  console.log(`[${SENDER}] Done.`);
  process.exit(0);
});
