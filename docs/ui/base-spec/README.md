<!-- sources: src/server/render.mjs, src/server/client.mjs, src/server/styles.mjs, src/server/server.mjs, src/core/base_spec.mjs, docs/base-spec.md -->

# Standard Base Spec

- **Route / Surface:** `/base` (plus raw `/base.md` and `/base/raw`; `/base/` redirects `302` to `/base`)
- **Kind:** page

## Purpose

Give operators and AI agents one crisp, distraction-free home to read and govern the shared baseline rules inherited by every `spec`-enabled app — distinct from project-specific docs so fleet-wide standards stay clean and easy to audit.

## Expected User Interactions

- Read the rendered active baseline spec inside `#base-view-panel` (`760px` prose column, single `<h1>` with inner headings demoted to `<h2>`).
- Check the status pill (`Default` when reading shipped `docs/base-spec.md`, `Customized` when a host override is active).
- Expand **Endpoints** in the footer drawer for raw `base.md` and `api/base` (also exposed at `/spec/base.md` and referenced by `index.json` / `llms.txt`).
- Switch to the [Edit tab](editor-tab.md) (`#base-tab-edit`) to update or reset the host override.
- Scope boundary: `/api/base` never exposes host filesystem paths and sits behind fail-closed auth.

## Decision Log

- **2026-12-26:** Back UI edits with a host override file (`~/.config/spec/base-spec.md` / `SPEC_BASE_SPEC_FILE`) rather than mutating tracked `docs/base-spec.md` inside the public git checkout ([ADR-0009](../../decisions/0009-editable-standard-base-spec.md)).
- **2026-12-26:** Demote rendered `<h1>` tags to `<h2>` inside `#base-rendered` so `/base` keeps a single `<h1>` while stripping redundant duplicate headings (`2d46bfc`).
- **2026-12-27:** Standardize UI chrome labeling on `Base spec` (`spec / Base spec` topbar context and reset confirmation dialog).
- **2026-12-27:** Move raw `base.md` and `api/base` links out of the topbar into the collapsible footer `<details class="dev-drawer">`.
- **2026-12-29:** Adopt Indium single `.in-panel--focal` header card, `.in-tabs`, `.in-prose-doc` reading surface, and dark/light mode toggle ([ADR-0014](../../decisions/0014-adopt-indium-fleet-design-system.md)).
- **2026-12-30:** Rename the footer disclosure from compound `Developer & AI endpoints` to single-concept **Endpoints** and remove the redundant inner `Endpoints` sub-label.
- **2027-01-01:** Render the `/base` footer `Endpoints` drawer body as an anchored, right-aligned upward popover above `640px` with Escape/outside-click dismissal so the trigger stays fixed on expand, falling back to in-flow stacking at `<= 640px` (`fb_dad5a7cee6304e97`).
