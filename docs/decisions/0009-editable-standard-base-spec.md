# ADR-0009: Editable Standard Base Spec and concise UI copy rule

- **Status:** accepted
- **Date:** 2026-12-26
- **Deciders:** polytroper

## Context

Every `spec`-enabled app shares baseline engineering, design, security, and UI rules, yet there was no single editable document defining that baseline inside the `spec` UI — and pages tended to accumulate verbose copy explaining every control.

## Decision

1. Ship a concise, public-safe default baseline at `docs/base-spec.md` (included in every repo's `vendor/spec/docs/base-spec.md`), establishing the rule that pages stay clear, concise, and sleek without unnecessary copy explaining every feature.
2. Support a live host override at `~/.config/spec/base-spec.md` (or `SPEC_BASE_SPEC_FILE` / `--base-spec=PATH`) via `src/core/base_spec.mjs`, keeping edits persistent without dirtying the public git checkout.
3. Expose the Standard Base Spec behind existing auth on the central console (`/base` View/Edit UI, `/base.md` and `/base/raw` markdown, `GET`/`PUT`/`POST /api/base`, `POST /api/base/reset` with same-origin CSRF checks and a 256 KB limit) and read-only `/~/spec/base.md` on embedded handlers, plus `spec base [read|reset]`.
4. Never leak host filesystem paths in `/api/base` JSON responses; demote rendered `<h1>` tags to `<h2>` inside `/base` so the page keeps a single `<h1>`.
5. Link `baseSpecUrl` in `index.json` and `Base Spec:` in `llms.txt`, reference the Base Spec in onboarding managed blocks and `skills/spec/SKILL.md`, and trim redundant explanatory copy from `/`, `/setup`, and `/<slug>/`.

## Alternatives considered

- **Editing `docs/base-spec.md` directly from the HTTP server:** Rejected because mutating tracked files inside the repo checkout dirties git status and risks conflicts on pull.
- **Database storage:** Rejected to preserve `spec`'s zero-dependency flat-file architecture.

## Consequences

Operators can refine the shared baseline spec live from `/base` or reset back to `docs/base-spec.md` in one click. Every project's agents and AI endpoints can read the active baseline directly via `/base.md`, `/~/spec/base.md`, or `spec base`.

## Evidence

- `docs/base-spec.md`
- `src/core/base_spec.mjs`
- `src/core/env.mjs`
- `src/server/server.mjs`
- `src/server/render.mjs`
- `src/server/client.mjs`
- `src/cli.mjs`
- `test/server_http_test.mjs`
