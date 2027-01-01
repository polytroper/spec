# spec — agent guide

<!-- spec:managed:start -->
## spec Knowledgebase & Tools (spec)

- **Before editing:** run `./bin/spec context <file|route>` (or read `docs/base-spec.md`, relevant `docs/ui/` specs, `docs/decisions/README.md`, and `./bin/spec comments --status=open`).
- **While changing:** keep `docs/` and ADRs in sync; log UI decisions via `./bin/spec decide <doc> --decision=... --why=...`.
- **Before handoff:** run `./bin/spec check --base main` (advisory staleness warning; waive unchanged governed docs with commit trailer `Spec-Unchanged: <docPath> - <reason>`).
- **Tools:** `spec, audit, design, auth, dash` (`spec.tools.lock.json` locks `auth, dash, design`; sync via `./bin/spec-sync`, depth-1 bare cache, fail-open). Dev server contract: honor `PORT`/`HOST`, serve `/` + `/~spec/`, respect `DEV_ALLOWED_HOSTS` & `X-Forwarded-*`.
- Theme policy: `polytroper-design` (`polytroper/design` via `vendor/design`; supersedes `polytroper/palette`).
- Auth: use `auth` (`vendor/auth` / `auth.indy.rip`) for origin verification, OIDC, or forward-auth.
- Dash: mount `/~dash` (`vendor/dash/adapters/node.mjs`); gate `.in-topbar` `Feedback` strictly via `checkFeedbackAuthorization`.
- Always write "Hack Club" with that exact capitalization.
- End change/deploy replies with a **Live Links** section of clickable Markdown hyperlinks (top-level live URL first plus verified sub-pages).
<!-- spec:managed:end -->

## Public Repository Hygiene (non-negotiable)

- `polytroper/spec` is **public**. Never commit private host paths, personal emails, tokens, `~/.config/spec/projects.json`, or hex colors copied from `vendor/design/palettes/{indium,indium-light,indy}/palette.css` into tracked files.
- `src/theme/fallback.css` must stay completely independent from `vendor/design/palettes/{indium,indium-light,indy}/palette.css` while passing all WCAG 2.1 AA contrast checks (`>= 4.5:1`).
- `src/server/render.mjs`, `src/server/styles.mjs`, `src/server/client.mjs`, `src/server/server.mjs`, and `src/server/project_handler.mjs` must contain zero hardcoded hex colors.
- Repositories under `github.com/hackclub/` default to `ownership: "hackclub"`, `themePolicy: "project-custom"`, and `tools: ["spec"]`.

## Verifying

- `node --test 'test/**/*_test.mjs'` — unit and HTTP integration tests.
- `./bin/spec palette check` — verifies `vendor/design` (or legacy `vendor/palette`), `src/theme/fallback.css`, WCAG AA contrast, and zero rogue hex literals.
- `./bin/spec check --dir . --fail-on=med` — verifies KB sources, ADRs, links, manifest, and open comments.
- `./bin/ci` — runs tests, palette check, KB check, and public privacy scan.
