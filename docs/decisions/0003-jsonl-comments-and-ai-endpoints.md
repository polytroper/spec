# ADR-0003: Store human comments in `tmp/kb_comments.jsonl` alongside AI-first endpoints

- **Status:** accepted
- **Date:** 2026-12-26
- **Deciders:** polytroper

## Context

Human reviewers need lightweight inline commenting on documentation decisions and guides, and AI agents need zero-friction access to both docs and open comments without querying a database.

## Decision

Append comments to gitignored `tmp/kb_comments.jsonl` using the schema established by `manimator` (`id`, `path`, `anchor`, `heading`, `quote`, `body`, `status`, `created_at`). Expose `<basePath>/index.json`, `<basePath>/llms.txt`, `<basePath>/raw/<path>.md`, and `<basePath>/comments.json`, plus CLI commands (`spec list`, `spec read`, `spec comments`, `spec check`). Protect POST mutations with same-origin CSRF checks.

## Alternatives considered

- **SQLite or hosted database:** Harder for agents to inspect directly and adds runtime dependencies.
- **GitHub PR comments only:** Doesn't work for local work-in-progress docs before pushing.

## Consequences

Seamless compatibility with `audit`'s `kb` suite and instant visibility for coding agents.

## Evidence

- `src/core/kb.mjs`
- `src/server/client.mjs`
- `src/server/project_handler.mjs`
- `src/cli.mjs`
