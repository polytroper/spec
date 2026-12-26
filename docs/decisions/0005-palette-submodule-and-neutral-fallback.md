# ADR-0005: Use `vendor/palette` with an independent neutral WCAG AA fallback theme

- **Status:** accepted
- **Date:** 2026-12-26
- **Deciders:** polytroper

## Context

Personal apps default to the private `polytroper/palette` repository as a submodule (`vendor/palette`), while `polytroper/spec` is public and must never leak private palette hex values. External collaborators need a readable dark UI even when `vendor/palette` is not initialized.

## Decision

Mount `vendor/palette` as a git submodule for personal builds and ship an independent neutral slate/amber/sky dark theme in `src/theme/fallback.css` with zero hex overlap with `vendor/palette/palette.css`. Keep `src/server/render.mjs` and `src/server/styles.mjs` completely free of hardcoded hex literals, and verify WCAG 2.1 AA contrast (`>= 4.5:1`) for both themes automatically in tests, `./bin/spec palette check`, and `audit.config.mjs`.

## Alternatives considered

- **Copying palette hexes directly into CSS:** Violates public-repo privacy hygiene and drifts from `vendor/palette`.
- **Failing hard when `vendor/palette` is missing:** Breaks external collaborators who lack private access.

## Consequences

Personal installs render with `polytroper/palette`, while public clones fall back gracefully with identical contrast guarantees.

## Evidence

- `src/theme/palette.mjs`
- `src/theme/fallback.css`
- `src/server/styles.mjs`
- `src/server/render.mjs`
