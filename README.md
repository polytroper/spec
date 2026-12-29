# spec

A zero-dependency, wiki-style knowledgebase for both AI agents and human reviewers.

`spec` serves every project's `docs/` directory in two places simultaneously:

1. **Central multi-project console** — e.g. `spec.indy.rip/<slug>/` behind OIDC / Cloudflare Access (with `/setup` for creating new projects or onboarding existing repos, `/spec/` as the central `<slug>` view, and `/~spec/` as the embedded self KB matching every other app).
2. **Project dev-URL dual-serving** — `/~spec/` mounted alongside any project's own dev server (legacy `/~/spec/*` redirects `301` to `/~spec/*`) so collaborators without private domain access can browse and comment locally.

## Features

- **3-column wiki UI** — collapsible navigation rail with live filter, nested `docs/ui/` guides, extra `docs/*` sections, collapsible `decisions/` ADRs, and open-comment badges; GFM Markdown center column with breadcrumbs, auto-ID headings, relative `.md` cross-link rewriting, `<figure>` screenshots with "Screenshot pending" placeholders, and live git `<!-- sources: ... -->` freshness footers; right selection-based comments rail with desktop + touch `selectionchange` inline commenting, whitespace-normalized `<mark>` quote highlighting, and Resolve/Reopen actions.
- **JSONL comment inbox** — defaults to `tmp/kb_comments.jsonl` (compatible with `audit`'s `kb` suite and existing Rails/Node workflows).
- **AI-first endpoints & CLI** — `<basePath>/index.json`, `<basePath>/llms.txt`, `<basePath>/raw/<path>.md`, `<basePath>/comments.json`, plus `spec list`, `spec read`, `spec comments`, and `spec check`.
- **Setup & onboarding (`/setup`)** — discovers repositories inside `SPEC_SCAN_DIRS`, inspects existing AI context (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules`, `.cursor/rules/**`, `copilot-instructions.md`, `wiki/**`, `docs/**`, root `*.md`, stack, ownership, git history), generates `docs/onboarding-context.md` + an AI Synthesis Prompt, never clobbers existing docs, and lets you choose which personal tools (`spec`, `audit`, `design`, `auth`) to include.
- **Personal tool auto-sync** — `bin/spec-sync` and `.githooks/{post-checkout,post-merge}` keep `vendor/<tool>` submodules up to date (cooldown-throttled, fail-open), leaving pointer bumps unstaged until your next commit or `bin/spec-sync --commit`.
- **Public-safe theming** — standalone `spec` loads Indium (`/~design/tokens.css`, `/~design/indium.css`, local fonts, and shared fleet icons from `vendor/design`) per `design.config.json`, while embedded `/~spec/` hosts without `/~design` (including Hack Club repos like `manimator` and `spec dev`) render with the self-contained WCAG 2.1 AA fallback theme (`src/theme/fallback.css`) with zero `/~design/*` 404s. Zero hardcoded hex colors live in UI render/style/client modules.

## Quickstart

Requires **Node >= 22**. Zero runtime npm dependencies.

```bash
# Run tests, theme/contrast checks, KB integrity check, and privacy check
./bin/ci

# Start the central multi-project server (default 127.0.0.1:4120)
SPEC_SCAN_DIRS=/path/to/projects ./bin/spec serve

# Start a single-project /~spec/ dev server (default 127.0.0.1:4121)
./bin/spec dev --dir . --base-path /~spec

# CLI usage
./bin/spec list --dir .
./bin/spec read docs/README.md --dir .
./bin/spec comments --dir . --status=open
./bin/spec check --dir . --fail-on=med
./bin/spec sync --dir . --check
```

## Configuration

Host-specific configuration lives outside this public repository:

- `~/.config/spec/projects.json` (or `SPEC_PROJECTS_FILE`) — registered projects and repo paths.
- `~/.config/audit/apps.json` (or `SPEC_AUDIT_REGISTRY_FILE`) — updated automatically when `audit` is selected during onboarding.
- `SPEC_SCAN_DIRS` — colon/comma-separated parent directories allowed for `/setup` discovery and onboarding.
- `SPEC_DEV_ROUTES_FILE` (or `--dev-routes=PATH`) — optional JSON file (`{ "routes": [{ "slug", "branch", "host", "url", "port", "source" }] }`) read fail-open to render active dev-preview links on `/`, `/api/projects`, and `/<slug>/`. Only `http:`/`https:` URLs are rendered.
- `SPEC_PUBLIC_URL`, `SPEC_AUDIT_PUBLIC_URL`, `SPEC_DESIGN_PUBLIC_URL`, `SPEC_AUTH_PUBLIC_URL` — optional URLs for Fleet Console `audit`, `design`, and `auth` tool bridge chips (missing tool console URLs automatically derive sibling subdomains from `SPEC_PUBLIC_URL` when hosted under `spec.<domain>`, then fall back to registered `/<tool>/` KBs or canonical tool repositories; per-project `toolUrls` overrides in `spec.config.json` or `projects.json` take precedence). Only `http:`/`https:` URLs are accepted.
- `SPEC_CF_ACCESS_TEAM_DOMAIN`, `SPEC_CF_ACCESS_AUD`, `SPEC_CF_ACCESS_EMAILS`, `SPEC_TRUST_CLOUDFLARE` — optional fail-closed Cloudflare Access JWT verification.
- `SPEC_AUTH` — optional HTTP Basic Auth (`user:pass`).

## Portable Dev Server Contract

Onboarded projects stay host-agnostic while working seamlessly behind any reverse proxy or branch preview router:

- Honor `PORT` and `HOST` environment variables so multiple worktrees/branches can run concurrently.
- Serve cleanly from `/` (avoid hardcoded subpath prefixes) and mount `/~spec/` in dev.
- Respect `DEV_ALLOWED_HOSTS`, `X-Forwarded-Host`, and `X-Forwarded-Proto` in dev mode.
- Optional `dev` metadata (`command`, `defaultPort`, `basePath`, `healthPath`) is preserved in `spec.config.json`.

## Drop-in `/~spec/` Dev Adapters

- `adapters/node.mjs` — Node/Connect/Express middleware (`createSpecMiddleware`)
- `adapters/vite.mjs` — Vite dev-server plugin (`specVitePlugin`)
- `adapters/rails/spec_dev_middleware.rb` — Rack dev-only middleware
- `adapters/python/spec_dev_middleware.py` — WSGI dev-only middleware
- `adapters/proxy/Caddyfile.snippet` & `adapters/proxy/nginx.conf.snippet`

## License & Documentation

Read `docs/README.md` (or browse `/~spec/` or `/spec/` when running `spec`).
