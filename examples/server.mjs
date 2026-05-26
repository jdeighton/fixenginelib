/**
 * server.mjs
 *
 * XCME Gateway server — accepts simultaneous connections from FUND-A and FUND-B
 * on separate ports, logs every inbound order to the console, and exposes an
 * Admin Portal at http://localhost:8080.
 *
 * Run from the repo root after `npm run build`:
 *   node examples/server.mjs
 *
 * Expected clients:
 *   node examples/client-fund-a.mjs   (connects on port 9878)
 *   node examples/client-fund-b.mjs   (connects on port 9879)
 *
 * Press Ctrl+C to stop.
 */

import { Engine } from '../packages/core/dist/index.js';
import { AdminPortal } from '../packages/admin/dist/server/AdminPortal.js';

const LOG_DIR    = './examples/logs/server';
const ADMIN_PORT = 8080;

// ── Server engine — two sessions, one per client identity ────────────────────

const serverEngine = new Engine([
  {
    mode: 'server',
    port: 9878,
    senderCompId: 'XCME-GW',
    targetCompId: 'FUND-A',
    beginString: 'FIX.4.2',
    heartbeatIntervalSecs: 30,
    logDir: LOG_DIR,
  },
  {
    mode: 'server',
    port: 9879,
    senderCompId: 'XCME-GW',
    targetCompId: 'FUND-B',
    beginString: 'FIX.4.2',
    heartbeatIntervalSecs: 30,
    logDir: LOG_DIR,
  },
]);

const admin = new AdminPortal(serverEngine, { port: ADMIN_PORT });

serverEngine.start();
await admin.start();

console.log('XCME Gateway — server running');
console.log(`  FUND-A session : port 9878  (XCME-GW <-> FUND-A)`);
console.log(`  FUND-B session : port 9879  (XCME-GW <-> FUND-B)`);
console.log(`  Admin portal   : http://localhost:${ADMIN_PORT}`);
console.log('Waiting for inbound orders...\n');

// ── Log session status changes ────────────────────────────────────────────────

for (const session of serverEngine.getSessions()) {
  session.on('status', (status) => {
    console.log(`[${session.id}]  status → ${status}`);
  });
}

// ── Consume and log all inbound application messages ─────────────────────────

async function consumeMessages() {
  for await (const msg of serverEngine.messages()) {
    const sender  = msg.get(49) ?? '?';
    const account = msg.get(1)  ?? '?';
    const clOrdId = msg.get(11) ?? '?';
    const side    = msg.get(54) === '1' ? 'BUY ' : 'SELL';
    const qty     = (msg.get(38) ?? '?').padStart(3);
    const symbol  = msg.get(55) ?? '?';
    const price   = msg.get(44) ?? '?';
    const exch    = msg.get(207) ?? '?';
    const expiry  = msg.get(200) ?? '?';

    console.log(
      `[${sender} / ${account}]  ${clOrdId}  ${side} ${qty} ${symbol} @ ${price}  [${exch}  ${expiry}]`,
    );
  }
}

consumeMessages().catch(console.error);

// ── Clean shutdown on Ctrl+C ──────────────────────────────────────────────────

process.on('SIGINT', async () => {
  console.log('\n[server] Shutting down...');
  await serverEngine.stop();
  await admin.stop();
  console.log('[server] Done.');
  process.exit(0);
});
