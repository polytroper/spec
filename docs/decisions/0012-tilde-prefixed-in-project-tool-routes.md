# ADR-0012: Canonical single-slash tilde prefix (`/~<tool>`) for in-project tool routes

- **Status:** accepted
- **Date:** 2026-12-27
- **Deciders:** maintainers

## Context

Embedded tool routes across personal projects used inconsistent prefixes: `spec` mounted at `/spec/` (and previously `/~/spec/`), native OIDC auth endpoints lived at `/__auth/*` (ADR-0011), and `design` mounted at `/design/` (with `/~/design/` compatibility). Single-segment bare prefixes like `/spec/` or `/design/` can collide with real application routes and central multi-project `/<slug>/` routes, while double-slash `/~/<tool>` adds an unnecessary slash segment.

## Decision

1. Standardize all in-project tool routes on the canonical single-slash tilde prefix **`/~<tool>`**:
   - Embedded knowledgebase: **`/~spec/`** (default `basePath` across `createProjectSpecHandler`, `createDevSpecServer`, `spec dev`, `spec list`, `buildKbIndex`, `renderLlmsTxt`, `renderKbHtml`, and all `adapters/*`).
   - Built-in OIDC routes: **`/~auth/{login,callback,logout,status}`** (plus `/~auth` -> `302 /~auth/status`), keeping legacy **`/__auth/*`** active for backward compatibility while leaving project slug `auth` (`/auth/`) completely unreserved.
   - Optional embedded design playground on `createSpecServer`: **`/~design/`** behind `spec`'s fail-closed auth check when `vendor/design/adapters/node.mjs` is present (`compatLegacyTilde: false, mountRootPalette: false, requireAuth: false`).
2. Fix encoded-tilde normalization to `rawPath.replace(/^\/%7e/i, "/~")` (matching `/%7Espec/`, `/%7Eauth/`, `/%7Edesign/`, and `/%7E/spec/` without requiring a slash immediately after `%7e`).
3. Permanently redirect (`301`) legacy `/~/spec` and `/~/spec/*` -> `/~spec...` (and `/~/design*` -> `/~design*` when the design adapter is present) while preserving query strings. Middleware adapters never intercept bare `/spec`.
4. Keep central multi-project console routes (`spec.indy.rip/<slug>/`, including `spec.indy.rip/spec/`) intact while also serving `spec.indy.rip/~spec/` via `createProjectSpecHandler({ centralMode: false, appHref: "/" })` so `spec` matches every other app.
5. Set `spec_oidc` cookie `Path=/` (keeping `spec_sid` at `Path=/`) so OIDC state cookies work cleanly across `/~auth/*` and legacy `/__auth/*`. Exclude `/~auth/*`, `/__auth/*`, `/~spec/{index.json,llms.txt,comments,comments.json,base.md,base/raw,raw/*,asset/*}`, and `/~design/api/*` from HTML login redirects so machine endpoints always return `401`.
6. Update `resolveProjectToolLinks` so `auth` bridge chips link non-`auth` projects directly to `${authBase}/apps/${encodeURIComponent(slug)}`.

## Alternatives considered

- **Keep bare `/spec/` in apps:** risks colliding with application routes and blurs central `/<slug>/` console paths with embedded dev routes.
- **Keep `/~/<tool>` double-slash form:** adds an extra path segment without providing a meaningful namespace benefit over `/~<tool>`.
- **Drop `/__auth/*` immediately:** would break existing OIDC callback registrations or bookmarked URLs before callers roll over.

## Consequences

- Every app exposes embedded tooling uniformly at `/~spec/`, `/~auth/`, and `/~design/` with zero collision against app routes or central `/<slug>/` views.
- Existing `/~/spec/*` links redirect `301` to `/~spec/*`, and legacy `/__auth/*` OIDC routes continue working seamlessly.
- `spec` onboarding templates, dev adapters, CLI defaults, and UI specs document `/~spec/` and `/~auth/`.

## Evidence

- `src/server/project_handler.mjs`
- `src/core/oidc.mjs`
- `src/server/server.mjs`
- `src/cli.mjs`
- `src/core/kb.mjs`
- `src/core/onboard.mjs`
- `src/core/tools.mjs`
- `src/server/render.mjs`
- `src/server/client.mjs`
- `adapters/node.mjs`
- `adapters/vite.mjs`
- `adapters/rails/spec_dev_middleware.rb`
- `adapters/python/spec_dev_middleware.py`
- `adapters/proxy/Caddyfile.snippet`
- `adapters/proxy/nginx.conf.snippet`
- `test/server_http_test.mjs`
- `test/cloudflare_test.mjs`
- `test/tools_sync_test.mjs`
