# fixenginelib

A Node.js / TypeScript library for building FIX protocol (Financial Information eXchange) clients and servers. Handles all session-layer mechanics automatically so you can focus on your application messages.

## Packages

| Package | Description |
|---------|-------------|
| `@fixenginelib/core` | Engine, sessions, codec, validation, data dictionary |
| `@fixenginelib/admin` | Web admin portal (Fastify + React) for monitoring and control |

## Features

- **Client and server mode** — initiate or accept FIX connections
- **Automatic session management** — Logon/Logout handshake, Heartbeat/TestRequest, sequence numbers
- **Persistent sequence numbers** — survives process restarts via pluggable `SessionStore` (file-based default)
- **TLS support** — optional `tls` config on any session
- **Automatic reconnection** — configurable exponential backoff for client mode
- **Sequence number gap handling** — configurable: resend request, reset, or reject
- **Dynamic session management** — add/remove sessions at runtime
- **Data Dictionary** — bundled FIX 4.2 and 4.4 XML; custom dictionaries supported
- **Outbound validation** — checks required fields, field types, enum values
- **Session logging** — daily rotating flat files, one per session
- **Admin portal** — session list, connect/disconnect controls, sequence number reset, paginated message history, live WebSocket tail

## Quick start

```bash
npm install @fixenginelib/core
```

### Client

```typescript
import { Engine } from '@fixenginelib/core';

const engine = new Engine([{
  mode: 'client',
  host: 'fix.broker.com',
  port: 9878,
  senderCompId: 'MY_FIRM',
  targetCompId: 'BROKER',
  beginString: 'FIX.4.2',
  heartbeatIntervalSecs: 30,
  logDir: './logs',
  reconnect: { maxAttempts: 0, delayMs: 1000, backoffFactor: 2, maxDelayMs: 30000 },
}]);

engine.start();

// Receive application messages
for await (const msg of engine.messages()) {
  console.log(msg.get(35), msg.get(11)); // MsgType, ClOrdID
}
```

### Server

```typescript
import { Engine } from '@fixenginelib/core';

const engine = new Engine([{
  mode: 'server',
  port: 9878,
  senderCompId: 'BROKER',
  targetCompId: 'CLIENT',
  beginString: 'FIX.4.2',
  heartbeatIntervalSecs: 30,
  logDir: './logs',
}]);

engine.start();

for await (const msg of engine.messages()) {
  // Handle inbound NewOrderSingle, etc.
  console.log('Received:', msg.get(35));
}
```

### Sending application messages

```typescript
engine.sendMessage('BROKER-CLIENT-FIX.4.2', new Map([
  [35, 'D'],       // MsgType = NewOrderSingle
  [11, 'ORD-001'], // ClOrdID
  [55, 'AAPL'],    // Symbol
  [54, '1'],       // Side = Buy
  [40, '2'],       // OrdType = Limit
  [44, '189.50'],  // Price
  [38, '100'],     // OrderQty
  [60, '20240115-10:00:00'],
]));
```

### TLS

```typescript
import { readFileSync } from 'node:fs';

const engine = new Engine([{
  mode: 'client',
  host: 'fix.broker.com',
  port: 9878,
  // ...
  tls: {
    ca: readFileSync('./certs/ca.crt'),
    cert: readFileSync('./certs/client.crt'),
    key: readFileSync('./certs/client.key'),
    rejectUnauthorized: true,
  },
}]);
```

### Custom Data Dictionary

```typescript
import { DataDictionary, Engine } from '@fixenginelib/core';

const dict = await DataDictionary.fromFile('./dictionaries/FIX50SP2.xml');

const engine = new Engine([{
  // ...
  dataDictionary: dict,
}]);
```

### Outbound validation

```typescript
import { validateOutbound, DataDictionary } from '@fixenginelib/core';

const dict = DataDictionary.forVersion('FIX.4.2');

// Throws ValidationError if required fields are missing or values are invalid
validateOutbound(
  new Map([[35, 'D'], [55, 'AAPL'], /* ... */]),
  'D',
  dict,
);
```

### Custom SessionStore

```typescript
import type { SessionStore } from '@fixenginelib/core';

class RedisSessionStore implements SessionStore {
  async load() {
    const data = await redis.get(`seq:${sessionId}`);
    return data ? JSON.parse(data) : { outSeqNum: 1, inSeqNum: 1 };
  }
  async save(state) {
    await redis.set(`seq:${sessionId}`, JSON.stringify(state));
  }
}

const engine = new Engine([{
  // ...
  store: new RedisSessionStore(),
}]);
```

### Dynamic session management

```typescript
const session = engine.addSession({
  mode: 'client',
  host: '10.0.0.5',
  port: 9878,
  senderCompId: 'SENDER',
  targetCompId: 'TARGET2',
  beginString: 'FIX.4.2',
  heartbeatIntervalSecs: 30,
});

// Later...
await engine.removeSession('SENDER-TARGET2-FIX.4.2');
```

### Session status events

```typescript
const session = engine.getSession('CLIENT-BROKER-FIX.4.2');

session.on('status', (status) => {
  // 'connecting' | 'logon_sent' | 'active' | 'logout_sent' | 'disconnected'
  console.log('Session status:', status);
});

session.on('reconnect_scheduled', ({ attempt, delayMs }) => {
  console.log(`Reconnect attempt ${attempt} in ${delayMs}ms`);
});

session.on('reconnect_exhausted', () => {
  console.log('All reconnect attempts failed');
});

session.on('seq_mismatch', ({ expected, received, policy }) => {
  console.log(`Sequence gap: expected ${expected}, got ${received} (policy: ${policy})`);
});
```

## Admin Portal

```typescript
import { Engine } from '@fixenginelib/core';
import { AdminPortal } from '@fixenginelib/admin';

const engine = new Engine([/* ... */]);
engine.start();

const admin = new AdminPortal(engine, { port: 8080 });
await admin.start();
// Open http://localhost:8080
```

The admin portal provides:

- **Session list** — live status for all sessions, updates every 2 seconds
- **Connect / Disconnect** controls per session
- **Reset sequence numbers** — sets outbound and inbound counters independently
- **Message history** — paginated view of all logged messages
- **Live tail** — WebSocket stream of messages as they arrive

## Session log format

One file per session per day: `{SenderCompID}-{TargetCompID}-{YYYYMMDD}.log`

```
2024-01-15T10:00:00.123Z OUT  8=FIX.4.2|9=73|35=A|49=CLIENT|56=BROKER|...
2024-01-15T10:00:00.145Z IN   8=FIX.4.2|9=73|35=A|49=BROKER|56=CLIENT|...
```

## Development

```bash
# Install dependencies
npm install

# Build all packages
npm run build

# Run tests
npm test

# Start the Vite dev server for the admin UI (proxies /api to :8080)
cd packages/admin && npm run dev
```

## Examples

All examples use September 2026 futures contracts with ISO 10383 MIC codes
for the exchange identifier (FIX tag 207).

### `hello-fix.mjs` — minimal single-message demo

An in-process client sends one E-mini S&P 500 (ESU6) NewOrderSingle to an
in-process server, prints the decoded fields, then exits cleanly.

```bash
node examples/hello-fix.mjs
```

### `demo-with-admin.mjs` — persistent session with Admin Portal

An in-process server and client maintain a live FIX session. The server sends
a new futures order every 5 seconds, cycling through ESU6, NQU6, ZNU6, CLU6,
and GCU6. The Admin Portal runs at `http://localhost:8080`.

```bash
node examples/demo-with-admin.mjs
# then open http://localhost:8080
```

### Multi-client example — `server.mjs` + `client-fund-a.mjs` + `client-fund-b.mjs`

A realistic three-process scenario: a shared gateway server accepts connections
from two independent fund clients on separate ports. Each client has its own
Admin Portal so you can observe either a single client-to-server interaction
or the full picture across both clients from the server view.

**Start the gateway first, then each client in its own terminal:**

```bash
# Terminal 1 — XCME Gateway server
node examples/server.mjs

# Terminal 2 — FUND-A: equity index + rates futures
node examples/client-fund-a.mjs

# Terminal 3 — FUND-B: commodity futures
node examples/client-fund-b.mjs
```

| Process | Port | Products | Account | Interval | Admin Portal |
|---------|------|----------|---------|----------|--------------|
| `server.mjs` | 9878 (FUND-A), 9879 (FUND-B) | — | — | — | http://localhost:8080 |
| `client-fund-a.mjs` | → 9878 | ESU6, NQU6, ZNU6 | ACC-001 | 10–15 s | http://localhost:8081 |
| `client-fund-b.mjs` | → 9879 | CLU6, GCU6 | ACC-002 | 5–10 s | http://localhost:8082 |

The server console logs every inbound order prefixed with the sender and account:

```
[FUND-A / ACC-001]  FA-0003  BUY   5 ESU6 @ 5921.75  [XCME  202609]
[FUND-B / ACC-002]  FB-0002  SELL 12 CLU6 @ 71.88    [XNYM  202609]
```

## Architecture

```
fixenginelib/
├── packages/
│   ├── core/                     @fixenginelib/core
│   │   └── src/
│   │       ├── codec/            FIX wire format (parse / serialize)
│   │       ├── dictionary/       Data Dictionary (FIX 4.2, 4.4, custom XML)
│   │       ├── validation/       Outbound field validation
│   │       └── session/
│   │           ├── Engine.ts     Multi-session orchestrator
│   │           ├── Session.ts    FIX session state machine
│   │           ├── FIXStreamParser.ts  TCP stream → complete FIX messages
│   │           ├── SessionLogger.ts    Daily rotating log files
│   │           ├── FileSessionStore.ts Sequence number persistence
│   │           └── AsyncQueue.ts       Backpressure-safe async iterator
│   └── admin/                    @fixenginelib/admin
│       ├── src/server/
│       │   └── AdminPortal.ts    Fastify HTTP + WebSocket server
│       └── ui/                   React / Vite SPA
│           └── src/components/
│               ├── SessionList.tsx
│               └── MessageViewer.tsx
└── examples/
    ├── hello-fix.mjs             Minimal single-message demo
    ├── demo-with-admin.mjs       Persistent session with Admin Portal
    ├── server.mjs                Multi-client gateway server
    ├── client-fund-a.mjs         FUND-A client (ESU6, NQU6, ZNU6)
    └── client-fund-b.mjs         FUND-B client (CLU6, GCU6)
```

## License

MIT
