<!-- sources: src/server/render.mjs, src/server/client.mjs, src/core/onboard.mjs, src/server/server.mjs -->

# Setup — Create New Project Tab

- **Route / Surface:** `/setup` (`#tab-new`, `#field-parent-dir`)
- **Kind:** tab

## Purpose

Initialize a brand-new git repository inside an allowed scan directory with the right starter KB, per-page UI spec template, agent guide, hooks, and `spec.tools.lock.json` depth-1 tool checkouts in one step.

## Expected User Interactions

- Click **Create new project** (`#tab-new`) to hide `#panel-discover` and reveal `#field-parent-dir` (`select` populated from `SPEC_SCAN_DIRS`).
- Pick a parent directory, enter a lowercase hyphenated slug, optional display name/description, ownership (`personal` or `hackclub`), and tool checkboxes.
- Submitting sends `POST /setup/onboard` with `create: true` and target `<parentDir>/<slug>`, initializes `git init -b main`, scaffolds starter files including `docs/ui/template.md`, optionally locks and materializes depth-1 `vendor/<tool>` checkouts in `spec.tools.lock.json` and installs `--frozen` hooks, and registers the project in `projects.json` (plus `apps.json` when `audit` is checked).
- Displays the resulting **Open knowledgebase** link and copyable AI Synthesis Prompt upon completion.

## Decision Log

- **2026-12-26:** Restrict parent directory selection strictly to `SPEC_SCAN_DIRS` so creation stays contained inside sanctioned project roots ([ADR-0001](../../decisions/0001-zero-dependency-public-core-and-host-registry.md)).
- **2026-12-26:** Scaffold `docs/ui/template.md` and starter concise-copy principles in every new repo automatically ([ADR-0010](../../decisions/0010-per-page-tab-and-component-ui-specs.md)).
- **2026-12-29:** Materialize `vendor/<tool>` from the shared bare cache via `spec.tools.lock.json` instead of adding `.gitmodules` ([ADR-0013](../../decisions/0013-tool-lockfile-and-shared-bare-cache.md)).
- **2026-12-29:** Adopt Indium `.in-select`, `.in-input`, `.in-check`, and `.in-btn--submit` controls plus updated `indium` defaults for personal repos ([ADR-0014](../../decisions/0014-adopt-indium-fleet-design-system.md)).
