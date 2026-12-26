# ADR-0011: Native OIDC PKCE `S256` auth and Cloudflare Access bypass

- **Status:** accepted
- **Date:** 2026-12-26
- **Deciders:** maintainers

## Context

`spec` previously relied on Cloudflare Access JWT validation (`SPEC_CF_ACCESS_TEAM_DOMAIN` + `SPEC_CF_ACCESS_AUD`) with optional `/api/origin/verify` delegation (ADR-0007). To move the hosted console completely off Cloudflare Access and onto self-hosted `auth`, `spec` needs native browser sign-in, persisted session handling, and fail-closed RBAC without adding runtime npm dependencies or colliding with a registered project slug named `auth` (`/<slug>/` serves `/auth/`).

## Decision

1. Mount all built-in OIDC routes under **`/__auth/*`** (`/__auth/login`, `/__auth/callback`, `/__auth/logout`, `/__auth/status`) so project slug `auth` (`/auth/`) remains unreserved and fully accessible.
2. Implement zero-dependency OIDC Authorization Code + PKCE `S256` flow in `src/core/oidc.mjs` using only Node 22 built-ins (`node:crypto`, `node:fs`, `node:http`).
   - Store ephemeral PKCE state (`state`, SHA-256-hashed `cookieSecret`, `nonce`, `codeVerifier`, `redirectUri`, sanitized local `returnTo`) in an in-memory `Map` (5-minute TTL, capped at 500 entries, one-time consume).
   - Persist sessions in `resolveSessionsFile()` (`SPEC_SESSIONS_FILE` or `~/.config/spec/sessions.json`, atomic writes, mode `0600`) keyed strictly by SHA-256 token hash.
   - Verify RS256 `id_token` signatures via `${SPEC_AUTH_URL}/.well-known/jwks.json`, check `iss`/`aud`/`exp`/`nbf`/`nonce`, fetch `/oauth/userinfo` for authoritative `role`/`groups`/`allowed_apps`, and enforce app authorization (`role === "owner"` or `allowed_apps` includes `*`, `spec`, or configured hostname) plus optional `SPEC_ALLOWED_EMAILS`.
3. Distinguish browser HTML navigation from machine/API calls when `SPEC_OIDC_CLIENT_ID` and `SPEC_AUTH_URL` are set:
   - Unauthenticated `GET`/`HEAD` requests accepting `text/html` on HTML pages redirect `302` to `${SPEC_AUTH_PUBLIC_URL}/oauth/authorize?...` (setting `spec_oidc`, `HttpOnly`, `SameSite=Lax`, `Path=/__auth`).
   - Unauthenticated API, raw markdown, JSON, and non-HTML requests fail closed with `401`.
   - Requests carrying peer credentials (`auth_sid`, `Bearer` JWT, or `cf-access-jwt-assertion`) continue to verify via `${SPEC_AUTH_URL}/api/origin/verify`.
4. Keep `POST /__auth/logout` same-origin CSRF checked, revoke the session from the persisted store, and clear `spec_sid`.
5. Keep legacy Cloudflare Access JWT (`SPEC_CF_ACCESS_*`) and Basic Auth (`SPEC_AUTH`) support intact for deployments that opt into them. Hosted deployments fronted by `auth` switch Cloudflare Access to a `bypass` policy only after verifying loopback origin auth fails closed.

## Alternatives considered

- **Mounting OIDC routes at `/auth/*`:** collides directly with the registered `auth` project KB (`/auth/`).
- **Keeping Cloudflare Access `allow` in front of `spec`:** forces double authentication and prevents moving fully onto `auth`.
- **Using `node:sqlite` or external OIDC packages:** violates the zero runtime dependency rule or introduces experimental warnings.

## Consequences

- `spec` runs self-contained OIDC PKCE `S256` auth with zero runtime dependencies and zero slug collisions.
- The fleet topbar shows `auth: OIDC` and a **Sign out** action when authenticated via OIDC.
- `/__auth/status` provides a minimal account status and sign-in/sign-out surface.

## Evidence

- `src/core/env.mjs`
- `src/core/oidc.mjs`
- `src/core/cloudflare.mjs`
- `src/server/server.mjs`
- `src/server/project_handler.mjs`
- `src/server/render.mjs`
- `src/server/styles.mjs`
- `test/cloudflare_test.mjs`
- `test/server_http_test.mjs`
