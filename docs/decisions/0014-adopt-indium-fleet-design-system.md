# ADR-0014: Adopt Indium Fleet Design System with Embedded Fallback Safety

- **Status:** accepted
- **Date:** 2026-12-29
- **Deciders:** polytroper

## Context

`spec` serves two distinct audiences with one codebase:

1. **Standalone central console (`spec.indy.rip`)** — a personal fleet application alongside `dash`, `design`, `auth`, `audit`, `sims`, and `zip`, which should share one disciplined visual grammar (`Indium` from `polytroper/design`) with zero duplicated CSS or SVG icon definitions.
2. **Embedded `/~spec/` reader** — dual-served inside sibling repositories, including Hack Club repositories such as `manimator` (`themePolicy: "project-custom"`) and standalone `spec dev` servers, which do **not** mount `/~design`.

Earlier versions of `spec` loaded only `vendor/design/palettes/indy/palette.css` into a custom stylesheet and mounted `/~design` behind the global auth gate, which blocked public stylesheet/font/icon fetches when unauthenticated.

## Decision

1. **Adopt Indium via `design.config.json`:** Pin `polytroper/design` in `spec.tools.lock.json` and configure `design.config.json` with `{ "palette": "indium", "design": "indium", "app": "spec", "basePath": "/~design", "mountRootPalette": false }`. `spec` uses the `indium` dark-first dual-mode identity (warm archival bronze `#211911` + brass amber `#f3ba4a` dark; warm vellum `#f6f1e7` + archival amber `#8a5300` light) with neutral gray foreground surfaces, a `3px` top horizon spine, one `.in-panel--focal` lead summary card per page, horizontal-only quiet tables, `>= 3:1` control borders strictly on interactive controls, and invariant functional buttons (`.in-btn--submit`, `.in-btn--danger`, `.in-btn--select`, `.in-btn--ghost`).
2. **Zero-rewrite `vendor/design` propagation:** Mount `createDesignAppHandler` / `createDesignMiddleware` from `vendor/design/adapters/node.mjs` at `/~design` (with legacy `/~/design*` -> `301 /~design*`) **before** `spec`'s auth redirect middleware in `src/server/server.mjs`. Read-only `/~design/{tokens.css,indium.css,indium.js,fonts/*,icons/*}` assets return `200` unauthenticated so login/status pages render cleanly, while interactive `/~design` pages and APIs remain strictly fail-closed (`302` to `auth.indy.rip`, `401` on `/~design/api/*`, owner-only mutations).
3. **Shared fleet icons with `manimator` exclusion:** Load `renderFleetIconSvg`, `renderFleetFaviconSvg`, `FLEET_ICON_SLUGS`, and `getFleetIcon` dynamically from `vendor/design/exports/fleet-icons.mjs` via `loadFleetIcons()` in `src/theme/palette.mjs`. Personal fleet apps render their shared Stencil Gap + Datum Node icon (`BookMarked` for `spec`); `manimator`, Hack Club repositories, and unknown slugs render a neutral generic monogram fallback and never receive a fleet icon or duplicate SVG path.
4. **Embedded `/~spec/` fallback safety:** Add `resolveEmbeddedDesignBase()` in `src/server/project_handler.mjs` and self-contained `--in-*` fallback tokens/rules (dark + native light, zero overlap with private `vendor/design` palettes) in `src/theme/fallback.css`. When `/~design` is absent (`createDevSpecServer`, Hack Club repos like `manimator`, or embedded hosts without `design.config.json` + `vendor/design/adapters/node.mjs`), `renderShell()` emits **zero** `/~design/*` `<link>` or `<script>` tags and renders cleanly with inline public-safe fallback CSS (never 404ing).
5. **Mode support & zero-hex hygiene:** Default `<html lang="en" data-indium-app="spec" data-indium-mode="dark">` with cookie/query persistence (`?mode=light|dark|auto`, footer toggle). Keep `src/server/render.mjs`, `src/server/styles.mjs`, `src/server/client.mjs`, `src/server/server.mjs`, and `src/server/project_handler.mjs` free of hardcoded `#hex` color literals.

## Alternatives considered

- **Always link `/~design/indium.css` in embedded `/~spec/`:** Causes `404` responses and unstyled pages on Hack Club repos (e.g. `manimator`) and `spec dev`.
- **Copy `indium.css` or fleet SVG paths into `spec`:** Violates zero-rewrite upstream propagation and leaks private palette hex values into public `polytroper/spec`.
- **Gate `/~design/*` behind `spec`'s HTML login redirect:** Breaks CSS/font/favicon loading on unauthenticated `/~auth/status` and error pages.

## Consequences

- Upstream token, font, icon, and component refinements in `polytroper/design` propagate to standalone `spec` via `./bin/spec-sync` without rewrites.
- Embedded `/~spec/` remains zero-404 and self-contained on `manimator` and every non-`design` host.
- Public clones without private `vendor/design` pass all WCAG 2.1 AA contrast and zero-hex hygiene checks.

## Evidence

- `design.config.json`
- `spec.tools.lock.json`
- `src/theme/palette.mjs`
- `src/theme/fallback.css`
- `src/server/server.mjs`
- `src/server/project_handler.mjs`
- `src/server/render.mjs`
- `src/server/styles.mjs`
- `src/server/client.mjs`
- `adapters/node.mjs`
- `test/palette_test.mjs`
- `test/focus_visible_test.mjs`
- `test/server_http_test.mjs`
