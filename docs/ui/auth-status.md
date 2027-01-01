<!-- sources: src/server/render.mjs, src/server/styles.mjs, src/server/server.mjs, src/core/oidc.mjs -->

# Auth Status & Callback

- **Route / Surface:** `/~auth/status` (also `/~auth` redirect, error surface for `/~auth/callback` and `403` HTML responses; legacy `/__auth/*` preserved)
- **Kind:** page

## Purpose

Provide a minimal, clear status view for OIDC sign-in, sign-out confirmation, callback errors, and access-denied states without exposing internal configuration or unnecessary copy.

## Expected User Interactions

- View current authentication state pill (`Authenticated`, `Signed in`, `OIDC`, or `Error`) alongside display name or email when signed in.
- Follow the primary action button (**Open console** when signed in or in local mode, **Sign in** when signed out, **Try again** on callback failure).
- Click **Sign out** (same-origin `POST /~auth/logout`) when authenticated via OIDC to revoke the local session and clear `spec_sid`.
- Fetch `/~auth/status?format=json` (or `Accept: application/json`) for machine-readable `{ authenticated, mode, email, displayName, role }`.
- Scope boundary: no password forms, user management, or client configuration live here (those live on the external `auth` service).

## Decision Log

- **2026-12-26:** Mount all `spec` OIDC routes under `/__auth/*` so the registered `auth` project KB (`/auth/`) never collides ([ADR-0011](../decisions/0011-native-oidc-auth-and-cf-access-bypass.md)).
- **2026-12-26:** Reuse the shared shell, single `<h1>`, semantic status pills, and zero-hardcoded-hex styles from `src/server/styles.mjs` for consistent dark contrast.
- **2026-12-27:** Canonicalize OIDC auth routes under `/~auth/*` (plus `/~auth` -> `302 /~auth/status`) while keeping legacy `/__auth/*` active and widening `spec_oidc` cookie `Path=/` ([ADR-0012](../decisions/0012-tilde-prefixed-in-project-tool-routes.md)).
- **2026-12-29:** Render auth status on Indium with public unauthenticated `/~design/{tokens.css,indium.css,fonts/*,icons/*}` assets and `.in-btn--submit` / `.in-btn--ghost` actions ([ADR-0014](../decisions/0014-adopt-indium-fleet-design-system.md)).
- **2026-12-30:** Serve public unauthenticated `GET`/`HEAD` `/favicon.svg` (`200`, `image/svg+xml; charset=utf-8`, `ETag`/`304`, `Cache-Control: public, max-age=3600`) before auth middleware alongside `/favicon.ico` (`204`).
- **2027-01-01:** Sync `polytroper/design` `5e11432` and load public unauthenticated `/~design/indium.js` (`indium-aura.js`) alongside `/~design/tokens.css` and `/~design/indium.css` for adaptive aura radius, 1px ripple-only card borders, and muted bg-tone dividers.
