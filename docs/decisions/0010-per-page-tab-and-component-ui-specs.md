# ADR-0010: Standardize per-page, per-tab, and complex component UI specs

- **Status:** accepted
- **Date:** 2026-12-26
- **Deciders:** polytroper

## Context

Monolithic UI overview pages make it hard for agents to reason about a single page, tab, or complex component — and lead to generic layouts instead of visual designs tailored to each surface's actual purpose.

## Decision

1. Require every `spec`-driven app with a UI to maintain a dedicated spec page under `docs/ui/` (indexed in `docs/ui/README.md`, copied from `docs/ui/template.md`) for every major page, every major tab, and every complex component.
2. Require every UI spec page (excluding `ui/README.md`, `ui/MAINTAINING.md`, `ui/template.md`, and `ui/components/README.md`) to declare `<!-- sources: ... -->` and contain `## Purpose`, `## Expected User Interactions`, and `## Decision Log`.
3. Enforce this in `checkKb()` (`src/core/kb.mjs`) with `severity: "med"` finding `MISSING_UI_SPEC_SECTION`, while excluding `ui/template.md` from navigation and checks.
4. Retrofit `spec`'s own `docs/ui/` into per-page, per-tab, and complex component specs and update onboarding templates, `docs/base-spec.md`, and `skills/spec/SKILL.md`.

## Alternatives considered

- **Single `docs/ui/overview.md` per repo:** Rejected because per-page decisions and interaction expectations blur together and cannot guide purpose-specific visual design.
- **Unenforced convention:** Rejected because `spec check --fail-on=med` keeps drift visible across every repo automatically.

## Consequences

Every app retrofit produces clear, focused UI specs that both humans and agents read before modifying or redesigning a surface. Existing repos that have not yet retrofitted will see `MISSING_UI_SPEC_SECTION` findings when they bump `vendor/spec` and run `spec check --fail-on=med`.

## Evidence

- `docs/base-spec.md`
- `src/core/kb.mjs`
- `src/core/onboard.mjs`
- `docs/ui/template.md`
- `docs/ui/README.md`
- `skills/spec/SKILL.md`
- `test/kb_comments_test.mjs`
