# ADR-0002: Async iterator for Application Message delivery

## Status

Accepted

## Context

The Engine needs to surface incoming Application Messages to the host application. Node.js convention defaults to EventEmitter/callbacks. The host app will typically do async work per message (DB writes, order routing).

## Decision

The Engine exposes Application Messages via an async iterator (`for await (const msg of engine.messages())`), not EventEmitter events.

## Consequences

**Good:** Natural backpressure — the Engine only processes the next message when the host app is ready. EventEmitters have no backpressure and can overwhelm a slow consumer.

**Good:** Cleaner TypeScript types — the iterator yield type is a single concrete `Message` type rather than per-event overloads.

**Good:** Easier to test — the host app's message-handling logic is a plain async loop, not a tangle of event listeners.

**Bad:** Less familiar to developers who expect Node.js `EventEmitter` patterns. Session lifecycle events (connect, disconnect, error) still use standard Node.js events since they don't require backpressure.

**Alternative rejected:** EventEmitter — no backpressure; a slow handler silently falls behind and can cause memory growth under message bursts.
