# ADR-0008: Adopt `design` as default personal tool and deprecate `palette`

- **Status:** accepted
- **Date:** 2026-12-26
- **Deciders:** polytroper

## Context

`polytroper/palette` held only a single flat color list with no multi-palette support, semantic component role mappings, bare-bones HTML/JS/Tailwind component specs, audit assertions, or scoped share links. It has been superseded by `polytroper/design`, which migrates the original 15-color dark palette to `palettes/indy/`.

## Decision

1. Register `design` (`polytroper/design`, `vendor/design`, private) in `PERSONAL_TOOLS` with `defaultPersonal: true` and `defaultHackClub: false`.
2. Mark `palette` as `deprecated: true` with `defaultPersonal: false` and exclude deprecated tools from `listToolsCatalog()` (`/setup`).
3. Switch default personal `themePolicy` to `"polytroper-design"` and default personal `tools` to `["spec", "audit", "design", "auth"]`.
4. Update `loadTheme()` and `syncPaletteSubmodule()` in `src/theme/palette.mjs` to prefer `vendor/design/palettes/<paletteName>/palette.css` (default `"indy"`), falling back to legacy `vendor/palette/palette.css` and then `src/theme/fallback.css`.
5. Migrate `spec`'s own submodule from `vendor/palette` to `vendor/design`.

## Alternatives considered

- **Keep both `palette` and `design` as defaults:** Duplicates color tokens and creates drift across projects.
- **Drop legacy `vendor/palette` loading immediately:** Unnecessarily breaks existing unmigrated clones until they bump `vendor/design`.

## Consequences

Supersedes ADR-0005. Newly onboarded personal repositories receive `spec, audit, design, auth`, while Hack Club repositories remain `spec` only with `themePolicy: "project-custom"`. Public clones without private `vendor/design` continue falling back cleanly to `src/theme/fallback.css`.

## Evidence

- `src/core/tools.mjs`
- `src/theme/palette.mjs`
- `src/core/config.mjs`
- `src/core/git.mjs`
- `src/core/onboard.mjs`
- `src/server/render.mjs`
- `test/tools_sync_test.mjs`
- `test/palette_test.mjs`
