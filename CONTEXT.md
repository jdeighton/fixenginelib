# CONTEXT.md

## Glossary

### Engine

The top-level runtime instance that owns and manages one or more **Sessions**. A host application creates a single Engine, passes it a list of **SessionConfig** objects (and/or adds sessions dynamically at runtime), and consumes **Application Messages** from it via an async iterator.

### Session

A single FIX protocol connection between two counterparties, uniquely identified by the triple `(BeginString, SenderCompID, TargetCompID)`. A Session handles all session-layer mechanics: logon/logout, heartbeats, sequence number tracking, resend requests, and reconnection. The Engine manages a collection of Sessions.

### SessionConfig

A TypeScript object (not a file) that fully describes one Session's parameters: connection mode (client/server), host, port, SenderCompID, TargetCompID, BeginString, TLS settings, reconnect policy, sequence number mismatch policy, and a reference to a **SessionStore**.

### SessionStore

The interface the Engine uses to persist a Session's **Sequence Numbers** across process restarts. The library ships a file-based default implementation. Host applications may substitute their own implementation (e.g. SQLite, Postgres, Redis).

### Application Message

A FIX message above the session layer — one that carries business meaning, e.g. `NewOrderSingle (35=D)`, `ExecutionReport (35=8)`. Contrasted with **Session Message**. The Engine exposes Application Messages to the host application; Session Messages are handled internally and never surfaced.

### Session Message

A FIX message that belongs to the session layer and is handled entirely by the Engine: `Logon (35=A)`, `Logout (35=5)`, `Heartbeat (35=0)`, `TestRequest (35=1)`, `ResendRequest (35=2)`, `SequenceReset (35=4)`. The host application never sees these.

### Message

The rich object representing a FIX message as exposed by the Engine. Provides three access modes:

- Raw tag access: `msg.get(tag: number): string`
- Decoded name access: `msg.getDecoded(tag: number): string` (field name from the **Data Dictionary**)
- Wire representation: `msg.raw: string` (the original bytes on the wire)

Also carries metadata: timestamp, direction (`IN` | `OUT`), and the **Session** it belongs to.

### Data Dictionary

An XML file defining the valid message types, fields, field types, and enumeration values for a specific FIX version. The Engine loads a Data Dictionary per Session (FIX 4.2 and 4.4 are bundled; custom XML files may be specified). Used at runtime for **Message** validation and field-name decoding in logs and the admin portal.

### Sequence Number

A monotonically increasing integer assigned to every FIX message sent or received within a Session. The Engine tracks separate MsgSeqNum counters for outbound (next-to-send) and inbound (next-to-expect). Both are persisted by the **SessionStore** and can be reset independently via the API or the **Admin Portal**.

### Counterparty

The remote FIX entity a Session is connected to. In client mode the Engine connects to the Counterparty; in server mode the Counterparty connects to the Engine.

### Admin Portal

The `@fixenginelib/admin` package — a Fastify HTTP server with a React/Vite frontend that runs in-process with the Engine. Provides a read/write view of all Sessions: configuration, Sequence Numbers, start/stop controls, Sequence Number resets, and a **Message Viewer**. No authentication; access control is delegated to the host network.

### Message Viewer

The section of the **Admin Portal** that displays FIX messages. Shows paginated history (read from the session log file) and a live tail (pushed via WebSocket) with messages decoded to human-readable field names.

### Session Log

The file that records every FIX message sent and received for a given Session. One file per Session per day, named by session identity and date (e.g. `SENDER-TARGET-20240115.log`). Each line: `<ISO-timestamp> <IN|OUT>  <raw FIX wire>`.
