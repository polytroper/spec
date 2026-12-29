<!-- sources: src/server/render.mjs, src/server/client.mjs, src/server/styles.mjs, src/server/server.mjs, src/core/base_spec.mjs -->

# Standard Base Spec — Edit Tab

- **Route / Surface:** `/base` (`#base-tab-edit`, `#base-edit-panel`)
- **Kind:** tab

## Purpose

Provide a fast, minimal Markdown editor for updating the shared Standard Base Spec live without touching the repo checkout or wading through toolbar chrome or instructions.

## Expected User Interactions

- Click **Edit** (`#base-tab-edit`) to swap from `#base-view-panel` to `#base-edit-panel` and autofocus `#base-editor`.
- Edit Markdown directly; any divergence from the saved buffer shows `Unsaved` in `#base-feedback`.
- Save via **Save** (`#base-save`) or `Cmd/Ctrl+S` → sends same-origin `PUT /api/base` (rejects blank input with `400`, >256 KB with `413`, cross-origin with `403`). On success, updates the rendered view, marks status `Customized`, reveals **Reset to default**, shows `Saved`, and switches back to **View**.
- Click **Cancel** (`#base-cancel`) to revert unsaved edits and return to **View**.
- Click **Reset to default** (`#base-reset`, visible only when customized) and confirm to call `POST /api/base/reset` and restore shipped `docs/base-spec.md`.
- Narrow viewports (`<= 720px`) expand action controls to `>= 44px` touch height.

## Decision Log

- **2026-12-26:** Omit formatting toolbars and markdown-syntax help copy to keep the editor sleek and immediate ([ADR-0009](../../decisions/0009-editable-standard-base-spec.md)).
- **2026-12-26:** Gate `PUT /api/base` and `POST /api/base/reset` with `authorizeRequest`, `isSameOriginRequest`, and a 256 KB body cap for fail-closed safety ([ADR-0009](../../decisions/0009-editable-standard-base-spec.md)).
- **2026-12-29:** Use Indium `.in-textarea--mono` editor and invariant `.in-btn--submit` (Save), `.in-btn--ghost` (Cancel), and `.in-btn--danger` (Reset to default) buttons ([ADR-0014](../../decisions/0014-adopt-indium-fleet-design-system.md)).
