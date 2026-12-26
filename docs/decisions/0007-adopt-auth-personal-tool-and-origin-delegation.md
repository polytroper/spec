# ADR-0007: Add `auth` to default personal tools and support `SPEC_AUTH_URL` origin delegation

- **Status:** accepted
- **Date:** 2026-12-26
- **Deciders:** maintainers

## Context

Personal apps need consistent fail-closed origin verification across Cloudflare Access JWTs, passkey sessions, and OIDC Bearer tokens without duplicating identity plumbing in each repository.

## Decision

1. Register `auth` (`polytroper/auth`, `vendor/auth`, private) in `PERSONAL_TOOLS` with `defaultPersonal: true` and `defaultHackClub: false`.
2. Update `onboard.mjs`, `skills/spec/SKILL.md`, and `/setup` defaults so personal projects include `spec, audit, palette, auth` while Hack Club projects stay `spec` only.
3. Skip self-submodules when `slug === toolId` during onboarding.
4. Support optional `SPEC_AUTH_URL` / `AUTH_URL` in `src/core/cloudflare.mjs` to delegate origin verification to `POST /api/origin/verify`, failing closed on `401`/`403` and falling back to local Cloudflare Access JWT verification only on network or `5xx` errors.

## Alternatives considered

- Per-app standalone auth implementations: duplicates cryptographic verification and drifts across apps.

## Consequences

Every newly onboarded personal project receives `auth` alongside `spec`, `audit`, and `palette`, while public clones remain safe because `auth` is optional and fails closed cleanly.

## Evidence

- `src/core/tools.mjs`
- `src/core/onboard.mjs`
- `src/core/cloudflare.mjs`
- `skills/spec/SKILL.md`
- `test/tools_sync_test.mjs`
- `test/cloudflare_test.mjs`
