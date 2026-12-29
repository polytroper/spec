# ADR-0004: Sync `vendor/<tool>` submodules cooldown-throttled, fail-open, and unstaged

- **Status:** superseded by [0013](0013-tool-lockfile-and-shared-bare-cache.md)
- **Date:** 2026-12-26
- **Deciders:** polytroper

## Context

Personal tools (`spec`, `audit`, `palette`) evolve continuously. Every spec-enabled repo should stay up to date without breaking offline work, surprising collaborators with private repo errors, or silently rewriting git history.

## Decision

Install `bin/spec-sync` and `.githooks/{post-checkout,post-merge}` (chaining any existing hooks via `.local`). Sync runs with a default 6-hour cooldown stored in gitignored `tmp/spec-sync-state.json`, fails open when offline or unauthorized, and leaves updated `vendor/<tool>` submodule pointers unstaged in the parent repo. Support explicit `--check` and `--commit` flags.

## Alternatives considered

- **Auto-committing inside git hooks:** Unexpectedly alters git history and risks merge conflicts.
- **Uncooldown'd blocking fetches:** Slows down every branch switch and breaks offline workflows.

## Consequences

Tool updates arrive automatically and safely without blocking development or making silent commits.

## Evidence

- `src/core/tools.mjs`
- `src/core/onboard.mjs`
- `bin/spec-sync`
