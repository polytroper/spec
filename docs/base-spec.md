# Standard Base Spec

Shared baseline inherited by every `spec`-enabled project. Read alongside the project's own `docs/`.

## UI & Copy Discipline

1. **Clear, concise, sleek pages:** Do not clutter pages with unnecessary copy explaining every feature, control, or workflow. Let hierarchy, labels, and direct affordances speak for themselves — prioritize clarity and usability over prose.
2. **Design & theme policy:** Personal repositories default to `polytroper/design` (`vendor/design`, Indium design system & palette `indium`) with zero hardcoded hex colors in UI templates or styles. Hack Club repositories stay `themePolicy: "project-custom"` and never pull private personal design/auth tools.
3. **Accessibility & responsiveness:** WCAG 2.1 AA contrast (`>= 4.5:1`), semantic landmarks (`<header>`, `<nav>`, `<main id="main">`), single `<h1>`, visible `:focus-visible` outlines, `prefers-reduced-motion` support, comfortable touch targets, and verified appearance and functionality across all canonical screen sizes (`320px` narrow mobile, `390px` mobile, `667×375` mobile landscape, `768px` tablet, `1024px` laptop, `1280px` desktop, `1440px` wide) via `audit`'s standard `responsive` suite (`--fail-on=med`).
4. **Honest single-concept grouping:** Never invent compound `X & Y` grab-bag categories, sections, tabs, or presets (e.g., "QA & A11y", "Craft & Makers") just to balance group sizes or avoid 1-item buckets. Keep every category and section focused on one coherent concept; honest 1-item sections beat unrelated pairings, and multi-select presets belong only when 2+ items genuinely share a single axis.
5. **Standard fleet navigation bar & authorized-only Feedback button:** Every personal internal tool mounts `/~dash` (`vendor/dash/adapters/node.mjs`) and uses the standard Indium `.in-topbar` navigation bar containing the owner-only `Tools ▾` switcher (`renderToolSwitcherHtml`) and a `Feedback` button (`renderFeedbackButtonHtml` + `dashWidgetSnippet`) gated strictly via `checkFeedbackAuthorization` so it is **only** visible to `owner` sessions or users specifically authorized in `dash` to provide feedback to that application (never unauthenticated, public, or unauthorized sessions). Hack Club repositories stay exempt.
6. **Indium landing-page contract (`vendor/design/docs/landing-guidelines.md`):** On visitor-facing landing pages, declare `data-indium-archetype="landing"` on `<main class="in-landing">`, compose the first viewport from 5 elements (brand once in `.in-topbar--landing`, outcome-oriented `h1.in-hero-title`, one supporting sentence, 1 primary `.in-btn--submit` + at most 1 secondary action, and one `.in-panel--focal` proof specimen — for video explainers, an inline user-started `<video>` with real `poster`, title, visible duration, captions/transcript, `prefers-reduced-motion` fallback, and standalone copy), never repeat the brand name in headings after the masthead, alternate open hairline-ruled bands instead of stacked card walls, keep zero operational badges or internal telemetry on visitor sections, and run `auditLandingHtml` before shipping.

## Page, Tab & Component Specs

1. **One spec page per surface:** Every app with a UI maintains a dedicated spec page under `docs/ui/` (indexed in `docs/ui/README.md`) for every major page, every major tab, and every complex component within a page. Copy `docs/ui/template.md` when creating a new one.
2. **Required sections:** Every page, tab, and complex component spec declares `<!-- sources: path/a, path/b -->` and includes:
   - `## Purpose` — the surface's job-to-be-done and tailored visual/layout intent.
   - `## Expected User Interactions` — controls, flows, states, keyboard/touch behavior, and scope boundaries.
   - `## Decision Log` — dated, append-only log of design, layout, copy, and interaction decisions (why chosen, alternatives rejected, ADR links) so agents can reason about the surface.
3. **Purpose-tailored visual design:** Design each page around its own spec so layout, hierarchy, and craft fit its purpose instead of reusing generic templates. Verified by `spec check --fail-on=med`.

## Architecture & Security

1. **Fail-closed auth:** Use `polytroper/auth` (`vendor/auth`) / Cloudflare Access JWT verification for personal web apps. Never trust raw identity headers; enforce same-origin checks on mutations.
2. **Portable dev-server contract:** Honor `PORT` and `HOST`, serve cleanly from `/` with `/~spec/` mounted in dev, and respect `DEV_ALLOWED_HOSTS`, `X-Forwarded-Host`, and `X-Forwarded-Proto`.
3. **Zero-drift documentation:** Update docs and ADRs in the same change as consequential behavior or architecture changes. Check `tmp/kb_comments.jsonl` before modifying a subsystem.

## Conventions

- Keep enabled personal tools synced via `./bin/spec-sync` (cooldown-throttled, fail-open).
- Always write "Hack Club" with that exact capitalization.
- **Clickable live deployment links at the bottom of replies:** Whenever finishing changes or deploying an app, end the reply with a **Live Links** section containing actual clickable Markdown hyperlinks (e.g. [https://app.indy.rip](https://app.indy.rip) — never backticked URLs or bare relative paths like `/login`). Always put the top-level live deployment URL first, followed by any relevant sub-page hyperlinks changed or verified.
- Never commit private host paths, tokens, secrets, or `.dev.vars`.
