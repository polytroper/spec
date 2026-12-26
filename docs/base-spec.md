# Standard Base Spec

Shared baseline inherited by every `spec`-enabled project. Read alongside the project's own `docs/`.

## UI & Copy Discipline

1. **Clear, concise, sleek pages:** Do not clutter pages with unnecessary copy explaining every feature, control, or workflow. Let hierarchy, labels, and direct affordances speak for themselves — prioritize clarity and usability over prose.
2. **Design & theme policy:** Personal repositories default to `polytroper/design` (`vendor/design`, palette `indy`) with zero hardcoded hex colors in UI templates or styles. Hack Club repositories stay `themePolicy: "project-custom"` and never pull private personal design/auth tools.
3. **Accessibility & responsiveness:** WCAG 2.1 AA contrast (`>= 4.5:1`), semantic landmarks (`<header>`, `<nav>`, `<main id="main">`), single `<h1>`, visible `:focus-visible` outlines, `prefers-reduced-motion` support, comfortable touch targets, and zero horizontal overflow down to `320px`.

## Architecture & Security

1. **Fail-closed auth:** Use `polytroper/auth` (`vendor/auth`) / Cloudflare Access JWT verification for personal web apps. Never trust raw identity headers; enforce same-origin checks on mutations.
2. **Portable dev-server contract:** Honor `PORT` and `HOST`, serve cleanly from `/` with `/~/spec/` mounted in dev, and respect `DEV_ALLOWED_HOSTS`, `X-Forwarded-Host`, and `X-Forwarded-Proto`.
3. **Zero-drift documentation:** Update docs and ADRs in the same change as consequential behavior or architecture changes. Check `tmp/kb_comments.jsonl` before modifying a subsystem.

## Conventions

- Keep enabled personal tools synced via `./bin/spec-sync` (cooldown-throttled, fail-open).
- Always write "Hack Club" with that exact capitalization.
- **Clickable live deployment links at the bottom of replies:** Whenever finishing changes or deploying an app, end the reply with a **Live Links** section containing actual clickable Markdown hyperlinks (e.g. [https://app.indy.rip](https://app.indy.rip) — never backticked URLs or bare relative paths like `/login`). Always put the top-level live deployment URL first, followed by any relevant sub-page hyperlinks changed or verified.
- Never commit private host paths, tokens, secrets, or `.dev.vars`.
