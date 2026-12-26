# Maintaining UI Guides & Screenshots

Every major page, major tab, and complex component has a dedicated spec page under `docs/ui/` copied from [`template.md`](template.md) and indexed in [`README.md`](README.md).

Each spec page (except `README.md`, `MAINTAINING.md`, `template.md`, and `components/README.md`) must include:
1. A valid `<!-- sources: path/a, path/b -->` header comment listing repo-relative source files.
2. `## Purpose` — what the surface does and how its visual design should fit that job.
3. `## Expected User Interactions` — controls, flows, states, keyboard/touch behavior, and scope boundaries.
4. `## Decision Log` — dated record of consequential design, layout, copy, and interaction decisions.

Screenshots live in `docs/ui/screenshots/` and are tracked in `docs/ui/screenshots.manifest.json`.

To refresh screenshots after changing UI code:
1. Boot an ephemeral `spec` server with Playwright and Chromium.
2. Capture desktop (`1280x800`) and mobile (`375x812`) PNGs for `/`, `/spec/`, `/setup`, and `/base`.
3. Update `captured`, `captured_count`, and `total_count` in `docs/ui/screenshots.manifest.json`.
4. Run `./bin/spec check --dir=. --fail-on=med`.
