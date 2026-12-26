<!-- sources: src/server/render.mjs, src/server/styles.mjs, src/server/server.mjs, src/core/oidc.mjs -->

# Auth Status & Callback

- **Route / Surface:** `/__auth/status` (also error surface for `/__auth/callback` and `403` HTML responses)
- **Kind:** page

## Purpose

Provide a minimal, clear status view for OIDC sign-in, sign-out confirmation, callback errors, and access-denied states without exposing internal configuration or unnecessary copy.

## Expected User Interactions

- View current authentication state pill (`Authenticated`, `Signed in`, `OIDC`, or `Error`) alongside display name or email when signed in.
- Follow the primary action button (**Open console** when signed in or in local mode, **Sign in** when signed out, **Try again** on callback failure).
- Click **Sign out** (same-origin `POST /__auth/logout`) when authenticated via OIDC to revoke the local session and clear `spec_sid`.
- Fetch `/__auth/status?format=json` (or `Accept: application/json`) for machine-readable `{ authenticated, mode, email, displayName, role }`.
- Scope boundary: no password forms, user management, or client configuration live here (those live on the external `auth` service).

## Decision Log

- **2026-12-26:** Mount all `spec` OIDC routes under `/__auth/*` so the registered `auth` project KB (`/auth/`) never collides ([ADR-0011](../decisions/0011-native-oidc-auth-and-cf-access-bypass.md)).
- **2026-12-26:** Reuse the shared shell, single `<h1>`, semantic status pills, and zero-hardcoded-hex styles from `src/server/styles.mjs` for consistent dark contrast.
