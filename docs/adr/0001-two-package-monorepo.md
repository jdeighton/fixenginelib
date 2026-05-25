# ADR-0001: Two-package monorepo (@fixenginelib/core + @fixenginelib/admin)

## Status

Accepted

## Context

The system has two distinct concerns: a FIX protocol engine that host applications embed as a library, and a web-based admin portal for operational monitoring and control. These could be one package or two.

## Decision

Ship as two scoped npm packages in a single monorepo (npm workspaces):

- `@fixenginelib/core` — the engine library
- `@fixenginelib/admin` — the Fastify + React admin portal

## Consequences

**Good:** `@fixenginelib/core` has no web-server dependencies. A host app that only needs the engine doesn't pull in Fastify, React, or Vite. The boundary is explicit.

**Good:** Cross-package changes (engine API + admin UI) happen in a single PR with a single test run. No version-pinning dance.

**Bad:** The monorepo requires npm workspaces setup and slightly more complex build configuration than a single package.

**Alternative rejected:** Single package — would force web-server dependencies on every consumer of the engine, including production trading systems where minimising the dependency surface matters.
