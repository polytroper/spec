# spec — agent guide

<!-- spec:managed:start -->
## spec Knowledgebase & Personal Tools (spec)

- Read `docs/README.md`, `docs/engineering-principles.md`, `docs/ui-ux-principles.md`, and `docs/decisions/README.md` before changing a subsystem.
- Update relevant docs/ADRs in the same change as consequential behavior or architecture changes.
- Check `tmp/kb_comments.jsonl` for open human review notes from the KB UI.
- Enabled personal tools: `spec, audit, design, auth`. Keep them up to date with `./bin/spec-sync` (locked in `spec.tools.lock.json`, depth-1 checkouts from `~/.cache/spec/repos/<tool>.git`, cooldown-throttled, fail-open; lockfile bumps stay unstaged until committed or `./bin/spec-sync --commit`).
- Theme policy: `polytroper-design` (personal repository; prefer `polytroper/design` via `vendor/design` when installed; supersedes deprecated `polytroper/palette`).
- Auth policy: use `auth` (`vendor/auth` / `auth.indy.rip`) for personal app authentication, Cloudflare Access env sync, OIDC, or forward-auth.
- Always write "Hack Club" with that exact capitalization.
- **Clickable live deployment links at the bottom of replies:** End change/deploy replies with a **Live Links** section of real clickable Markdown hyperlinks (e.g. [https://app.indy.rip](https://app.indy.rip) — never backticked URLs or bare relative paths), top-level live URL first plus relevant sub-pages.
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
