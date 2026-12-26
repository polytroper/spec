<!-- sources: src/server/render.mjs, src/server/styles.mjs, src/server/client.mjs, src/server/server.mjs, src/theme/palette.mjs -->

# Fleet Console

- **Route / Surface:** `/`
- **Kind:** page

## Purpose

Serve as the fast, scannable launchpad across every registered repository's knowledgebase — letting humans and agents jump straight into a project KB, AI endpoints, live dev previews, the shared Base Spec, or Setup without clutter or explanatory prose.

## Expected User Interactions

- Scan project cards showing name, concise description, ownership pill (`personal` / `hackclub`), enabled tool pills, doc count or open-comment warning badge, and optional live dev-preview links (`SPEC_DEV_ROUTES_FILE`).
- Filter cards live via `#fleet-filter` (matches project name, description, ownership, or tool tags).
- Click a card title or **Open KB** to open `/<slug>/`, or use `index.json` / `llms.txt` directly.
- Open `/base`, `/spec/`, or `/setup` from the sticky topbar or hero actions; when signed in via OIDC, use **Sign out** (`POST /__auth/logout`) in the topbar.
- Keyboard-first: skip link, single `<h1>`, high-contrast `:focus-visible` outlines, zero horizontal overflow down to `320px`.
- Scope boundary: no project editing, deletion, or onboarding forms inline (those live on `/setup`).

## Decision Log

- **2026-12-26:** Keep cards scannable with semantic pills driven exclusively by `vendor/design` (`indy`) or `src/theme/fallback.css` — zero hardcoded hex colors ([ADR-0008](../decisions/0008-adopt-design-and-deprecate-palette.md)).
- **2026-12-26:** Surface optional `devPreviews` pills from `SPEC_DEV_ROUTES_FILE` (`http:`/`https:` only) so branch previews stay one click away without hardcoding hostnames in `spec` ([ADR-0006](../decisions/0006-dev-server-contract-and-live-preview-links.md)).
- **2026-12-26:** Trim verbose hero copy to `"Project specs, ADRs, and review notes."` and add a **Base spec** link beside **Setup** ([ADR-0009](../decisions/0009-editable-standard-base-spec.md)).
- **2026-12-26:** Display `auth: OIDC` pill and a topbar **Sign out** button when authenticated through native OIDC PKCE `S256` ([ADR-0011](../decisions/0011-native-oidc-auth-and-cf-access-bypass.md)).

## Screenshots

- Desktop (`1280×800`):
  ![Fleet console on desktop](screenshots/fleet-desktop.png)
- Mobile (`375×812`):
  ![Fleet console on mobile](screenshots/fleet-mobile.png)
