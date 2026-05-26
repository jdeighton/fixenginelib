/**
 * client-fund-a.mjs
 *
 * FUND-A client — connects to the XCME Gateway on port 9878 and sends
 * equity index and rates futures orders at randomised 10–15 second intervals.
 *
 * Products : ESU6 (E-mini S&P 500), NQU6 (E-mini NASDAQ-100), ZNU6 (10-Year T-Note)
 * Account  : ACC-001
 * Admin    : http://localhost:8081
 *
 * Run from the repo root after `npm run build`:
 *   node examples/client-fund-a.mjs
 *
 * Start server.mjs first.
 * Press Ctrl+C to stop.
 */

import { Engine } from '../packages/core/dist/index.js';
import { AdminPortal } from '../packages/admin/dist/server/AdminPortal.js';

const SENDER     = 'FUND-A';
const ACCOUNT    = 'ACC-001';
const SESSION_ID = `${SENDER}-XCME-GW-FIX.4.2`;
const LOG_DIR    = './examples/logs/fund-a';
const ADMIN_PORT = 8081;

// ── Futures universe — equity index + rates, Sep 2026 ────────────────────────
//
//   MIC codes: XCME = CME, XCBT = CBOT

const FUTURES = [
  {
    symbol:   'ESU6',
    name:     'E-mini S&P 500',
    exchange: 'XCME',
    midPrice: 5923.00,
    tickSize: 0.25,
    decimals: 2,
    maxQty:   20,
  },
  {
    symbol:   'NQU6',
    name:     'E-mini NASDAQ-100',
    exchange: 'XCME',
    midPrice: 21445.00,
    tickSize: 0.25,
    decimals: 2,
    maxQty:   10,
  },
  {
    symbol:   'ZNU6',
    name:     '10-Year T-Note',
    exchange: 'XCBT',
    midPrice: 110.03125,
    tickSize: 0.015625,  // 1/64 point
    decimals: 6,
    maxQty:   50,
  },
];

// ── Engine + Admin Portal ─────────────────────────────────────────────────────

const engine = new Engine([{
  mode: 'client',
  host: '127.0.0.1',
  port: 9878,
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
console.log(`  Products     : ESU6 · NQU6 · ZNU6`);
console.log(`  Gateway      : localhost:9878`);
console.log(`  Account      : ${ACCOUNT}`);
console.log(`  Send interval: 10–15 s (randomised)`);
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
  return 10000 + Math.random() * 5000; // 10–15 seconds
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
  const clOrdId = `FA-${String(orderSeq).padStart(4, '0')}`;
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
    console.log(`[${SENDER}]  Connected to XCME-GW — first order in 10–15 s\n`);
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
