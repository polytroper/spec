# ADR-0006: Portable dev-server contract and optional live preview links

- **Status:** accepted
- **Date:** 2026-12-26
- **Deciders:** polytroper

## Context

Developers and coding agents frequently run multiple branch or worktree dev servers concurrently behind reverse proxies, tunnels, or preview routers. Hardcoding host-specific domains, DNS logic, or tunnel configuration inside `spec` or individual repositories would break ADR-0001 (public, host-agnostic core). At the same time, reviewers using the central `spec` console benefit from clickable links to active dev previews.

## Decision

1. Define a portable, host-agnostic **Dev Server Contract** in onboarding scaffolding, `docs/engineering-principles.md`, and `AGENTS.md`:
   - Honor `PORT` and `HOST` environment variables so concurrent worktrees never collide.
   - Serve cleanly from `/` (no hardcoded subpath prefixes) and mount `/~/spec/` in dev.
   - Respect `DEV_ALLOWED_HOSTS`, `X-Forwarded-Host`, and `X-Forwarded-Proto` behind reverse proxies.
2. Preserve an optional `dev` object (`command`, `defaultPort`, `basePath`, `healthPath`) in `spec.config.json`.
3. Add an optional, fail-open host configuration `SPEC_DEV_ROUTES_FILE` (or `--dev-routes=PATH`) that `createSpecServer` reads dynamically to render active dev-preview links on the Fleet Console (`/`), `/api/projects`, and central KB Reader (`/<slug>/`). Only `http:` and `https:` URLs are accepted; missing or invalid files fail open silently.

## Alternatives considered

- **Embedding proxy/tunnel/DNS management in `spec`:** Couples `spec` to one private host topology and leaks host-specific domains into shared/public repositories.
- **Static preview URLs in `spec.config.json`:** Goes stale as branches start and stop.

## Consequences

Any external router or preview daemon can publish a `{ "routes": [{ "slug", "branch", "host", "url", "port", "source" }] }` JSON file via `SPEC_DEV_ROUTES_FILE`, giving live branch preview links in `spec` without modifying `spec` or leaking host details into repos.

## Evidence

- `src/core/env.mjs`
- `src/core/config.mjs`
- `src/core/onboard.mjs`
- `src/server/server.mjs`
- `src/server/project_handler.mjs`
- `src/server/render.mjs`
- `src/server/styles.mjs`
- `test/server_http_test.mjs`
