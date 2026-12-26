# Maintaining UI Guides & Screenshots

Every markdown guide under `docs/ui/` (except this file) must include a valid `<!-- sources: ... -->` header comment listing repo-relative source files.

Screenshots live in `docs/ui/screenshots/` and are tracked in `docs/ui/screenshots.manifest.json`.

To refresh screenshots after changing UI code:
1. Boot an ephemeral `spec` server with Playwright and Chromium.
2. Capture desktop (`1280x800`) and mobile (`375x812`) PNGs for `/`, `/spec/`, and `/setup`.
3. Update `captured`, `captured_count`, and `total_count` in `docs/ui/screenshots.manifest.json`.
4. Run `./bin/spec check --dir . --fail-on=med`.
