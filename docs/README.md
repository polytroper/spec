# spec — Knowledgebase

Welcome to `spec`, the wiki-style knowledgebase built for both AI coding agents and human reviewers.

## System Map

- **Core engine** (`src/core/`) — zero-dependency GFM Markdown renderer, doc tree builder, editable Standard Base Spec (`base_spec.mjs`), JSONL comments inbox, KB integrity checker, Cloudflare Access JWT verifier, personal tools auto-sync, and repo discovery/onboarding.
- **Theme system** (`src/theme/`) — reads `vendor/design/palettes/indy/palette.css` for personal setups (legacy `vendor/palette/palette.css` supported) and falls back to the independent WCAG 2.1 AA dark theme in `src/theme/fallback.css`.
- **HTTP server & UI** (`src/server/`) — central multi-project console (`/`, `/base`, `/<slug>/`, `/spec/`, `/setup`) plus embeddable single-project `/spec/` handler.
- **Drop-in dev adapters** (`adapters/`) — Node/Express, Vite, Rack/Rails, Python WSGI, Caddy, and nginx.
- **CLI** (`src/cli.mjs`, `bin/spec`, `bin/spec-sync`) — `serve`, `dev`, `base`, `list`, `read`, `comments`, `check`, `sync`, `hooks`, `inspect`, `onboard`, `projects`, and `palette`.

## Key Documents

- [Standard Base Spec](base-spec.md)
- [Engineering Principles](engineering-principles.md)
- [UI/UX Principles](ui-ux-principles.md)
- [Interface Guides](ui/README.md) — per-page, per-tab, and complex component specs
- [Architecture Decision Records](decisions/README.md)

## Quickstart

```bash
./bin/ci                                 # Run tests, palette/fallback check, KB check, privacy check
./bin/spec serve --port=4120             # Central console + /setup + /spec/
./bin/spec dev --dir . --port=4121       # Standalone /spec/ dev server
./bin/spec check --dir . --fail-on=med   # Validate docs, sources, ADRs, manifest, comments
```
