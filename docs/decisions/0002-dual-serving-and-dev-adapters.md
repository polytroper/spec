# ADR-0002: Dual-serve KBs on central console and embeddable `/~/spec/` dev routes

- **Status:** accepted
- **Date:** 2026-12-26
- **Deciders:** polytroper

## Context

The maintainer wants one central Cloudflare-Access-gated wiki console (`/<slug>/`) across all projects, while collaborators need to read and comment on the same `docs/` under each project's own dev URL without private domain access.

## Decision

Share one request handler (`createProjectSpecHandler`) across both the central multi-project server (`createSpecServer`) and standalone/middleware dev mode (`createDevSpecServer`, `adapters/node.mjs`, `adapters/vite.mjs`, `adapters/rails/spec_dev_middleware.rb`, `adapters/python/spec_dev_middleware.py`, and reverse-proxy snippets). Normalize `/%7E/spec` to `/~/spec` transparently, and serve `spec`'s own KB at both `/spec/` and `/~/spec/`.

## Alternatives considered

- **Separate static build step:** Adds stale artifacts and prevents live editing and inline commenting.
- **Central domain only:** Breaks access for external collaborators.

## Consequences

Links, assets, raw markdown, comments, and `index.json` resolve identically regardless of mount prefix.

## Evidence

- `src/server/project_handler.mjs`
- `src/server/server.mjs`
- `adapters/node.mjs`
- `adapters/vite.mjs`
- `adapters/rails/spec_dev_middleware.rb`
- `adapters/python/spec_dev_middleware.py`
