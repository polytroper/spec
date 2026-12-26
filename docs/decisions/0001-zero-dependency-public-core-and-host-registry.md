# ADR-0001: Keep spec zero-dependency and public with host registries outside the repo

- **Status:** accepted
- **Date:** 2026-12-26
- **Deciders:** polytroper

## Context

External collaborators need to clone and run `spec` locally inside shared repositories without installing heavy toolchains or gaining access to private host configurations.

## Decision

Implement `spec` as a **public**, zero-runtime-dependency Node 22 ESM package using built-in `node:http`, `node:crypto`, `node:fs`, `node:child_process`, and `node:test`. Store all host-specific registrations in `~/.config/spec/projects.json` (and optional secrets/auth env in `/etc/spec/env`).

## Alternatives considered

- **Private repo:** Blocks external collaborators from cloning `vendor/spec` and running `/~/spec/`.
- **Third-party Markdown/framework dependencies:** Increases install friction and supply-chain surface for a dev utility embedded across multiple repos.

## Consequences

Every project can vendor `spec` cleanly without `npm install`. Our custom GFM renderer stays focused and covered by `test/markdown_test.mjs`.

## Evidence

- `package.json`
- `src/core/env.mjs`
- `src/core/config.mjs`
- `src/core/markdown.mjs`
