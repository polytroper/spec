---
name: spec
description: >-
  Work with the spec wiki-style knowledgebase, read/write docs and ADRs, review
  open human comments in tmp/kb_comments.jsonl, onboard new or existing repos,
  and keep personal tools (spec, audit, design, auth) synced via bin/spec-sync.
---

# `spec` Knowledgebase Workflow

1. **Before modifying a subsystem**, run `spec context <file|route>` (or `--base main --json`) and review:
   - Shared Base Standard Spec (`spec base`, `/base.md`, or `vendor/spec/docs/base-spec.md`)
   - Governing `docs/ui/` spec page(s) and active accepted ADRs (excluding `superseded`)
   - Open comments via `spec comments --status=open` (worktree-shared `$GIT_COMMON_DIR/spec/comments.jsonl`, with `tmp/kb_comments.jsonl` fallback)
2. **When making a consequential change**, update the docs in the same change:
   - Record or supersede an ADR in `docs/decisions/` and update `docs/decisions/README.md`.
   - Append UI surface decisions locally via `spec decide <docPath> --decision="..." --why="..." [--ref="..."]`.
   - Maintain a dedicated spec page under `docs/ui/` (copied from `docs/ui/template.md`, indexed in `docs/ui/README.md`) for every major page, major tab, and complex component with `<!-- sources: ... -->`, `## Purpose`, `## Expected User Interactions`, and `## Decision Log`.
   - Keep `<!-- sources: ... -->` comments accurate on every guide under `docs/ui/` (except `MAINTAINING.md` and `template.md`).
   - Update `docs/ui/screenshots.manifest.json` when UI screenshots change.
3. **Dual-serving & AI endpoints**:
   - In dev, browse `/~spec/` (plus `/~spec/index.json` `schemaVersion: 1`, `/~spec/context.json`, `/~spec/llms.txt`, `/~spec/raw/<path>.md`, `/~spec/comments.json`; legacy `/~/spec/*` redirects `301` to `/~spec/*`).
   - On the central console, browse `/<slug>/`, `/base` (edit the shared Base Standard Spec), and `/setup` to onboard or create projects.
   - Follow the portable dev-server contract: honor `PORT`/`HOST`, serve cleanly from `/`, mount `/~spec/`, and respect `DEV_ALLOWED_HOSTS`, `X-Forwarded-Host`, and `X-Forwarded-Proto` (optional `dev` block in `spec.config.json`).
4. **Personal tools sync**:
   - Run `./bin/spec-sync` to update depth-1 `vendor/<tool>` checkouts tracked in `spec.tools.lock.json` (`spec`, `audit`, `design`, `auth`, `dash`, optional `sims`/`explain` — backed by `~/.cache/spec/repos/<tool>.git`, cooldown-throttled, fail-open, leaves lockfile bumps unstaged).
   - **NEVER add `.gitmodules` or run `git submodule add`** for any fleet or future tool (cyclic submodules can recursively fill disks). All shared tools use `spec.tools.lock.json` + depth-1 bare cache, enforced by `.githooks/pre-commit` and `audit`.
   - Use `./bin/spec-sync --frozen` to materialize exact locked SHAs without updating, `./bin/spec-sync --check` to inspect outdated tools, `./bin/spec-sync --commit` to commit lockfile bumps explicitly, or `spec sync --migrate-submodules` to convert legacy `.gitmodules` repos.
5. **Authentication for personal web apps (`auth`)**:
   - Default personal web apps to `polytroper/auth` (`vendor/auth`, `auth.indy.rip`) for Cloudflare Access app/policy management, `/etc/<app>/env` JWT sync, WebAuthn passkey SSO, OIDC 1.0 (PKCE `S256`), and origin verification (`adapters/node-auth.mjs` or `*_AUTH_URL=http://127.0.0.1:4140`).
   - Keep private `vendor/auth`, `vendor/design`, `vendor/dash`, `vendor/sims`, and `vendor/explain` off Hack Club (`github.com/hackclub/`) repositories by default.
6. **Verify**:
   - Run `spec check --dir . --fail-on=med` and `spec check --base main` (waive unchanged governed docs via commit trailer `Spec-Unchanged: <docPath> - <non-empty reason>`; add `--strict` to block on staleness/invalid waivers).
7. **Reporting live links**:
   - Whenever finishing changes or deploying an app, end your reply with a **Live Links** section containing actual clickable Markdown hyperlinks (e.g. [https://app.indy.rip](https://app.indy.rip) — never backticked URLs or bare relative paths like `/login`). Always put the top-level live deployment URL first, followed by any relevant sub-page hyperlinks changed or verified.
