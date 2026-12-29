<!-- sources: src/server/render.mjs, src/server/client.mjs, src/core/onboard.mjs, src/server/server.mjs -->

# Setup — Onboard Existing Repo Tab

- **Route / Surface:** `/setup` (`#tab-onboard`, `#panel-discover`)
- **Kind:** tab

## Purpose

Let users inspect an existing git repository's stack, ownership, AI guides, and markdown docs before applying non-destructive `spec` onboarding.

## Expected User Interactions

- Browse discovered git repositories fetched from `GET /setup/discover`; each row displays name, ownership pill, detected stack, doc count, AI guide count, and `registered` badge if already in `projects.json`.
- Click a repository row to highlight it, populate `#setup-dir`, and trigger `GET /setup/inspect?dir=...`.
- Review the inspection preview: detected stack, ownership, docs count, recommended `/~spec/` adapter snippet, discovered AI guides, and root markdown files.
- Adjust any fields or tool selections in the right-hand form and submit **Onboard repository**.
- Empty/error states report clearly when no scan directories are configured or inspection fails.

## Decision Log

- **2026-12-26:** Inspect repositories read-only before mutating anything on disk so users verify ownership (`personal` vs `hackclub`) and detected adapter first.
- **2026-12-26:** Preserve existing `docs/*`, `AGENTS.md`, `CLAUDE.md`, and `GEMINI.md` files, appending only the idempotent `spec:managed` block and writing `docs/onboarding-context.md`.
- **2026-12-27:** Update adapter preview heading and snippets to `/~spec/` ([ADR-0012](../../decisions/0012-tilde-prefixed-in-project-tool-routes.md)).
- **2026-12-29:** Use Indium `.in-btn--select` (`aria-pressed`) for selected repository rows and `.in-diagram-slab` around the recommended `/~spec/` adapter snippet ([ADR-0014](../../decisions/0014-adopt-indium-fleet-design-system.md)).
