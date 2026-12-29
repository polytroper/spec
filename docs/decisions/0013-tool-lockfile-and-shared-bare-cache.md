# ADR-0013: Replace `vendor/<tool>` `.gitmodules` with `spec.tools.lock.json` and shared bare cache

- **Status:** accepted (supersedes [0004](0004-cooldown-fail-open-personal-tool-sync.md))
- **Date:** 2026-12-29
- **Deciders:** polytroper

## Context

Personal tools (`spec`, `audit`, `design`, `auth`, `dash`) reference one another in `vendor/<tool>`, creating cyclic `.gitmodules` graphs (`spec <-> design <-> audit <-> auth <-> dash`). Running `git submodule update --recursive` loops indefinitely, and initializing nested gitmodules slows down every `git worktree add` and duplicates object stores on disk. Meanwhile, blanket `/vendor/` rules in `.gitignore` would break Rails repositories like Hack Club Manimator that track `vendor/javascript/`.

## Decision

1. Track managed `vendor/<tool>` pins in a committed **`spec.tools.lock.json`** (`schemaVersion: 1`, sorted tool keys, exact `path`, `repoUrl`, and 40-hex `commit` per entry).
2. Store shared bare git caches in `~/.cache/spec/repos/<tool>.git` (overridable via `SPEC_CACHE_DIR`). Seed from local checkouts (`~/projects/<tool>`, `~/.t3/projects/<tool>`, `SPEC_LOCAL_SEED_DIRS`, or existing `vendor/<tool>`) before fetching `repoUrl`.
3. Materialize each `vendor/<tool>` atomically (`.tmp-<tool>-<pid>-...` swap) as a **depth-1-only** detached git checkout sharing objects via `.git/objects/info/alternates` with `core.hooksPath = /dev/null`, `core.logallrefupdates = false`, and `submodule.recurse = false`. Never pass `--recurse-submodules` or initialize depth-2 `vendor/*/vendor/*`.
4. Ignore only the 6 specific tool paths in `.gitignore` (`/vendor/spec/`, `/vendor/audit/`, `/vendor/design/`, `/vendor/auth/`, `/vendor/dash/`, `/vendor/palette/`). Never add blanket `/vendor/`.
5. Generate a self-bootstrapping `bin/spec-sync` that checks `vendor/spec/src/cli.mjs`, `spec` on `PATH`, `~/.local/bin/spec`, and includes a compact zero-dependency Node ESM (`node --input-type=module -`) fallback reading `spec.tools.lock.json` directly so fresh worktrees and clones self-heal without `vendor/spec` or global `spec`.
6. Configure `.githooks/{post-checkout,post-merge}` to run `bin/spec-sync --frozen --quiet` synchronously so new worktrees materialize exact locked SHAs in `<50ms` without dirtying `spec.tools.lock.json`. Keep `spec sync` cooldown-throttled, fail-open, and unstaged unless `--commit` is passed.
7. Provide `spec sync --migrate-submodules` to convert legacy `.gitmodules` repos with zero downtime (`git rm --cached -f`, atomic checkout swap, clean `.git/config` submodule sections, remove empty `.gitmodules`, preserve non-managed submodules and tracked `vendor/javascript/`). Keep legacy `.gitmodules` sync support until migrated.

## Alternatives considered

- **Keep `.gitmodules` with shallow flags:** Git still exposes cyclic `.gitmodules` to `git submodule update --recursive` and duplicates `.git/modules/vendor/*` across worktrees.
- **Copy files without `.git`:** Breaks callers such as `git -C vendor/design rev-parse --short HEAD`.
- **Blanket `/vendor/` in `.gitignore`:** Breaks Rails apps such as Hack Club Manimator that track `vendor/javascript/`.

## Consequences

- `git worktree add` and `git submodule update --init --recursive` finish in milliseconds with zero recursive nested clones.
- Live services keep `vendor/<tool>` files on disk continuously across migration.
- Legacy unmigrated repositories remain compatible until `spec sync --migrate-submodules` runs.

## Evidence

- `src/core/tools.mjs`
- `src/core/onboard.mjs`
- `src/cli.mjs`
- `bin/spec-sync`
- `test/tools_sync_test.mjs`
