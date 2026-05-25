# ADR-0003: Pluggable SessionStore interface with file-based default

## Status

Accepted

## Context

Sequence numbers must survive process restarts. The right persistence backend varies by deployment: a simple file is fine for a solo project; a production trading system may need Postgres or Redis for HA and auditing. The engine shouldn't force a DB dependency on all consumers.

## Decision

`@fixenginelib/core` defines a `SessionStore` interface. It ships one concrete implementation: a file-based store (one file per Session). Host applications may provide their own implementation. The `@fixenginelib/admin` package may bundle additional implementations (e.g. SQLite) for its own use.

## Consequences

**Good:** Zero forced DB dependency on `@fixenginelib/core`. A host app that's happy with file storage has nothing extra to install.

**Good:** Advanced consumers can plug in durable, transactional stores without forking the engine.

**Bad:** More interface surface to document and maintain. Implementors must honour the atomicity contract (read-modify-write of sequence numbers must be safe under concurrent Session access).

**Alternative rejected:** Hardcoded file store — would make it impossible to use the engine in environments where file I/O is restricted or where sequence numbers must be stored alongside other trading state in a database.
