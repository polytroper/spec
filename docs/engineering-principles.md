# Engineering Principles

1. **Zero runtime dependencies:** Only Node 22 built-in modules (`node:http`, `node:crypto`, `node:fs`, `node:child_process`, `node:test`). No runtime npm packages.
2. **Public repository hygiene:** `polytroper/spec` contains zero private host paths, personal emails, tokens, host registries (`~/.config/spec/projects.json`), or hex colors copied from private `vendor/palette`.
3. **Dual-serving parity:** Every project KB renders identically on the central console (`/<slug>/`) and locally under `/~/spec/` (normalizing `/%7E/spec/`).
4. **Fail-closed security:** Cloudflare Access JWT verification (`SPEC_CF_ACCESS_TEAM_DOMAIN` + `SPEC_CF_ACCESS_AUD`) verifies RS256/ES256 signatures against JWKS certs; raw email headers are never trusted. POST mutations enforce same-origin checks and path containment against `SPEC_SCAN_DIRS` / `realpathSync`.
5. **Non-destructive onboarding:** Existing `docs/*`, `AGENTS.md`, `CLAUDE.md`, and `GEMINI.md` files are preserved; onboarding appends only an idempotent managed block and writes `docs/onboarding-context.md`.
6. **Cooldown-throttled, fail-open tool sync:** `bin/spec-sync` and git hooks pull `vendor/<tool>` updates with a 6-hour default cooldown, never break checkouts/dev boots when offline, and leave pointer bumps unstaged until committed explicitly or via `--commit`.
7. **Compatible JSONL comments inbox:** Review notes live in `tmp/kb_comments.jsonl` using the exact schema shared across `manimator` and `audit`.
8. **Portable dev-server contract & optional preview discovery:** Onboarded projects honor `PORT`/`HOST`, serve cleanly from `/` with `/~/spec/` mounted in dev, and respect `DEV_ALLOWED_HOSTS`, `X-Forwarded-Host`, and `X-Forwarded-Proto`. Host-specific proxy or tunnel routing stays outside `spec`; the central console optionally reads `SPEC_DEV_ROUTES_FILE` (fail-open, `http:`/`https:` URLs only) to surface live dev-preview links.
