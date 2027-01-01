<!-- sources: src/server/render.mjs, src/server/styles.mjs, src/server/client.mjs, src/server/server.mjs, src/theme/palette.mjs, src/core/tools.mjs, design.config.json -->

# Fleet Console

- **Route / Surface:** `/`
- **Kind:** page

## Purpose

Serve as the fast, scannable launchpad across every registered repository's knowledgebase — letting humans and agents jump straight into a project KB, AI endpoints, live dev previews, the shared Base Spec, or Setup without clutter or explanatory prose.

## Expected User Interactions

- Scan project cards showing name, concise description, a compact passive metadata row (`.card__meta`) with ownership pill (`personal` / `hackclub`) and unlinked tool tags (`spec`, legacy `palette`), a dedicated interactive tool-links row (`.card__tools`, omitted when empty) with uniform bordered `.tool-link` bridge buttons (`audit`, `design`, `auth`, `dash`, `sims`, `explain` on personal repos only), doc count or open-comment warning badge, and optional live dev-preview links (`SPEC_DEV_ROUTES_FILE`).
- Filter cards live via `#fleet-filter` (matches project name, description, ownership, or tool tags).
- Click the single primary **Open knowledgebase** button on each card to open `/<slug>/` (using `aria-describedby` pointing to the card's unique `<h3>` heading alongside `<article aria-labelledby>`), or click an `audit`, `design`, or `auth` bridge chip to jump to that tool's dashboard/console/fallback destination (with descriptive `aria-label` names).
- Open **Base spec** (`/base`) or **+ Setup** (`/setup`) from the sticky topbar (zero duplicates in the hero); when `SPEC_TOOLKIT_LINKS` is configured, jump to sibling tools from the **Tools** dropdown menu; when signed in via OIDC, use **Sign out** (`POST /~auth/logout`) in the topbar.
- Expand **Runtime** in the footer drawer for runtime badges (`design`, `auth`), or **Endpoints** for `/api/projects`, `/base.md`, and per-project `index.json` / `llms.txt` feeds.
- Keyboard-first: skip link, single `<h1>`, high-contrast `:focus-visible` outlines, zero horizontal overflow down to `320px`.
- Scope boundary: no project editing, deletion, or onboarding forms inline (those live on `/setup`).

## Decision Log

- **2026-12-26:** Keep cards scannable with semantic pills driven exclusively by `vendor/design` (`indy`) or `src/theme/fallback.css` — zero hardcoded hex colors ([ADR-0008](../decisions/0008-adopt-design-and-deprecate-palette.md)).
- **2026-12-26:** Surface optional `devPreviews` pills from `SPEC_DEV_ROUTES_FILE` (`http:`/`https:` only) so branch previews stay one click away without hardcoding hostnames in `spec` ([ADR-0006](../decisions/0006-dev-server-contract-and-live-preview-links.md)).
- **2026-12-26:** Trim verbose hero copy to `"Project specs, ADRs, and review notes."` and add a **Base spec** link beside **Setup** ([ADR-0009](../decisions/0009-editable-standard-base-spec.md)).
- **2026-12-26:** Display `auth: OIDC` pill and a topbar **Sign out** button when authenticated through native OIDC PKCE `S256` ([ADR-0011](../decisions/0011-native-oidc-auth-and-cf-access-bypass.md)).
- **2026-12-27:** Wire `audit`, `design`, and `auth` tool chips on project cards as labeled, clickable `.tool-link` bridge anchors while keeping `spec`, ownership, and legacy `palette` as static `<span>` pills (no redundant Tab stops). Resolve destinations in 4 tiers: (1) per-project `toolUrls` override, (2) configured or derived console URLs (`SPEC_AUDIT_PUBLIC_URL`, `SPEC_DESIGN_PUBLIC_URL`, `SPEC_AUTH_PUBLIC_URL`, or sibling subdomain derivation from `SPEC_PUBLIC_URL` without leaking loopback `SPEC_AUTH_URL`), (3) local registered KB fallback (`/<tool>/`), and (4) canonical tool repository fallback. Keep every `aria-label` containing the visible tool name (WCAG 2.1 SC 2.5.3 Label in Name) and enforce `44px` minimum height on narrow mobile (`<= 640px`) and coarse-pointer touch devices.
- **2026-12-27:** Collapse multi-link topbar nav behind a `Menu` toggle below `640px` and unstick `.topbar` (`position: static`) on narrow (`<= 640px`) and short mobile-landscape (`<= 900px` wide and `<= 480px` tall) viewports.
- **2026-12-27:** Raise root console interactive target heights to `>= 40px` on desktop (topbar brand/links, hero actions, card titles, `btn--sm` card links, `a.pill` dev-preview links, empty-state links, footer links, and skip link) while keeping `.topbar` single-row at `57px` and preserving `>= 44px` on `<= 640px` mobile. Tighten `.card__meta` chip spacing/padding (`gap: 5px`, `padding: 2px 7px`, `font-size: 11.5px`) and raise `.card-grid` minimum track width to `320px` so 5-chip project cards (`personal`, `spec`, `audit`, `design`, `auth`) stay cleanly on one row.
- **2026-12-27:** Keep the first-Tab-stop `Skip to main content` link viewport-fixed (`position: fixed`, visually hidden via `clip-path` until focus) and target `<main id="main" tabindex="-1">` with `scroll-margin-top` to clear the sticky topbar cleanly.
- **2026-12-27:** Enforce a high-contrast dual-layer `:focus-visible` ring (`3px solid var(--focus-ring)`, `2px` offset, `2px var(--bg)` separation halo) across all root console links, buttons, and inputs — preserving primary CTA fill contrast on focus — and add `tabindex="-1"` to `<main id="main">` so skip-link activation retains visible keyboard focus without horizontal overflow.
- **2026-12-27:** Deduplicate topbar and hero navigation (`Base spec` and `+ Setup` live only in the topbar; hero keeps project count only), replace repeated card links with plain `<h3>` titles and one prominent `Open KB` primary CTA (`.btn--primary.btn-primary.card__cta`) per project, tuck runtime badges (`design`, `auth`) and machine-readable endpoints (`api/projects`, `base.md`, per-project `index.json`/`llms.txt`) into a collapsed footer `<details class="dev-drawer">`, raise desktop `.tool-link` chips to `>= 36px` (zero tiny tap targets at `1440x900`), and support opt-in cross-tool links via `SPEC_TOOLKIT_LINKS` in a topbar `Tools` menu.
- **2026-12-27:** Switch topbar **Sign out** form action to `/~auth/logout` and deep-link `auth` tool bridge chips for non-`auth` projects directly to `${authBase}/apps/<slug>` ([ADR-0012](../decisions/0012-tilde-prefixed-in-project-tool-routes.md)).
- **2026-12-29:** Adopt the Indium fleet design system (`data-indium-app="spec"`, default dark mode with footer dark/light toggle, `3px` horizon spine, single `.in-panel--focal` hero card, neutral gray card panels, `BookMarked` topbar icon, per-app fleet icons from `vendor/design/exports/fleet-icons.mjs` with neutral generic monograms for `manimator` and Hack Club projects, and unauthenticated public `/~design/{tokens.css,indium.css,fonts/*,icons/*}` assets) ([ADR-0014](../decisions/0014-adopt-indium-fleet-design-system.md)).
- **2026-12-30:** Commit `assets/icon.svg` (`64x64` Stencil Gap + Datum Node `BookMarked` icon) and serve public unauthenticated `GET`/`HEAD` `/favicon.svg` (`200`, `image/svg+xml; charset=utf-8`, `renderFleetFaviconSvg("spec", { mode })`, `ETag`/`304`, `Cache-Control: public, max-age=3600`) before auth middleware while keeping `/favicon.ico` at `204`; reserve `favicon.svg` in `RESERVED_SLUGS`.
- **2026-12-30:** Split the compound footer `Developer & AI endpoints` disclosure into separate single-concept **Runtime** (`design`, `auth` badges) and **Endpoints** (`/api/projects`, `/base.md`, per-project `index.json` / `llms.txt`) drawers wrapped in `.site-footer__drawers` for honest single-concept grouping.
- **2026-12-30:** Trim repeated `spec` labels on `/` (`fb_dd8c56fab0f8057b`): keep `spec` in the topbar brand link and the `spec` project's `<h3>` card title, tighten the hero `<h1>` from `spec knowledgebase console` to `Knowledgebase console`, and replace the card primary CTA `Open KB` (`aria-label="Open <name> KB"`) with `Open knowledgebase` (`aria-describedby` targeting the card's unique `<h3>` heading `id`) to remove redundant label repetition and satisfy WCAG 2.1 SC 2.5.3 Label in Name.
- **2027-01-01:** Sync `polytroper/design` `5e11432` and wire `/~design/indium.js` (`indium-aura.js`) when `designAssetsBase` is active for adaptive aura radius, 1px ripple-only card borders, and muted bg-tone dividers while keeping embedded non-`design` `/~spec/` zero-`/~design/`.
- **2027-01-01:** Render the `<= 640px` expanded mobile `Menu` (`#topbar-nav`) as an anchored `position: absolute` overlay dropdown (`--in-raised`, `--in-control-border`, `z-index: 60`) across `/` and all collapsible topbar routes so opening `Menu` never shifts page content (`fb_7627f4bdb530391e`).
- **2027-01-01:** Render `.site-footer .dev-drawer` panels (`Runtime`, `Endpoints`) as anchored, right-aligned upward popovers (`position: absolute; right: 0; bottom: calc(100% + 0.5rem)`) above `640px` with mutual exclusion and Escape/outside-click dismissal so summary triggers stay fixed in place with zero sideways jump on expand, falling back to full-width in-flow stacking at `<= 640px` (`fb_dad5a7cee6304e97`).
- **2027-01-01:** Split home project card metadata badges (`.card__meta`) and interactive bordered tool bridge buttons (`.card__tools`, omitted when empty) into two dedicated flex-wrap rows so flat ~20px passive chips and tall 36px/44px interactive controls never mix heights or wrap jaggedly on narrow 360px viewports (`fb_69389797904f54e3`).
- **2027-01-01:** Extend the fleet tool bridge catalog with `dash`, `sims`, and `explain` for personal projects (merging `spec.tools.lock.json` and `toolUrls`) while isolating Hack Club repos to `spec` only ([ADR-0015](../decisions/0015-reverse-index-resolver-and-knowledge-contract.md)).

## Screenshots

- Desktop (`1280×800`):
  ![Fleet console on desktop](screenshots/fleet-desktop.png)
- Mobile (`375×812`):
  ![Fleet console on mobile](screenshots/fleet-mobile.png)
