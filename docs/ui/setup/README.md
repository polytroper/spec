<!-- sources: src/server/render.mjs, src/server/client.mjs, src/server/styles.mjs, src/server/server.mjs, src/core/onboard.mjs -->

# Setup & Onboarding Wizard

- **Route / Surface:** `/setup`
- **Kind:** page

## Purpose

Provide a focused, two-pane control surface for discovering local repositories, inspecting their stack and AI context, choosing ownership-aware personal tools, and scaffolding `spec` non-destructively in one action.

## Expected User Interactions

- Switch between [Onboard existing repo](onboard-existing-tab.md) (`#tab-onboard`) and [Create new project](create-new-tab.md) (`#tab-new`) via the `role="tablist"` segmented control.
- Configure slug, display name, description, ownership (`personal` or `hackclub`), personal tools (`spec`, `audit`, `design`, `auth`, optional `dash`), depth-1 `spec.tools.lock.json` materialization, and git hook installation in the right-hand form.
- Changing ownership automatically toggles default tool checkboxes (`personal`: `spec, audit, design, auth`; `hackclub`: `spec` only; `dash` stays optional).
- Submit to run `POST /setup/onboard` (same-origin CSRF checked; path contained inside `SPEC_SCAN_DIRS`); results show created/updated/preserved counts, warnings, an **Open knowledgebase** link, and a copyable AI Synthesis Prompt.
- Scope boundary: never deletes or overwrites existing `docs/` files or un-managed sections of `AGENTS.md`.

## Decision Log

- **2026-12-26:** Enforce `SPEC_SCAN_DIRS` + `realpathSync` containment on `/setup/inspect` and `/setup/onboard` so the web UI cannot inspect or write outside configured project roots ([ADR-0001](../../decisions/0001-zero-dependency-public-core-and-host-registry.md)).
- **2026-12-26:** Hide deprecated `palette` from `/setup` tool checkboxes and default personal setups to `spec, audit, design, auth` ([ADR-0007](../../decisions/0007-adopt-auth-personal-tool-and-origin-delegation.md), [ADR-0008](../../decisions/0008-adopt-design-and-deprecate-palette.md)).
- **2026-12-26:** Remove multi-sentence intro prose from the `/setup` hero and repo list header for a sleeker tool-first layout ([ADR-0009](../../decisions/0009-editable-standard-base-spec.md)).
- **2026-12-27:** Remove the redundant raw `/spec/` link from the topbar so navigation stays focused on `All projects` and `Base spec`.
- **2026-12-29:** Switch onboarding tool installation copy to `spec.tools.lock.json` depth-1 checkouts and `--frozen` worktree hooks ([ADR-0013](../../decisions/0013-tool-lockfile-and-shared-bare-cache.md)).
- **2026-12-29:** Rewrite Setup onto Indium `.in-tabs`, `.in-panel`, `.in-input` / `.in-select` / `.in-check`, cobalt `.in-btn--select` repo rows, `.in-diagram-slab` adapter snippets, and invariant `.in-btn--submit` submit button ([ADR-0014](../../decisions/0014-adopt-indium-fleet-design-system.md)).
- **2027-01-01:** Enforce full-width `.in-input`/`.in-select` form controls (`display: block; width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box`) and `.field { min-width: 0 }`, update `#setup-dir` placeholder copy to orientation-neutral `"Select a discovered repo or enter a path"`, and match `#repo-list`'s initial loading state to `.in-empty` with a reserved `88px` min-height to eliminate post-load CLS on stacked mobile viewports.
- **2027-01-01:** Server-render `#repo-list` (`data-ssr-repos="1"`) on `GET /setup` with delegated click hydration and skip the redundant initial client `/setup/discover` fetch to eliminate the load-time `"Loading repositories..."` flash while keeping the `.in-empty` + `88px` min-height fallback.

## Screenshots

- Desktop (`1280×800`):
  ![Setup wizard on desktop](../screenshots/setup-desktop.png)
- Mobile (`375×812`):
  ![Setup wizard on mobile](../screenshots/setup-mobile.png)
