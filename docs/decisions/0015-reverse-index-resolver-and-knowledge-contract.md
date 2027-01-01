# ADR-0015: Zero-Dependency Reverse-Index Resolver and Knowledge Contract

- **Status:** accepted
- **Date:** 2027-01-01
- **Deciders:** polytroper

## Context

The `sims` Professor Council review (Brief `pbrf_f71a4069f1ce`) identified five structural gaps limiting `spec` as the fleet's shared knowledge contract across `audit`, `sims`, `dash`, `explain`, and coding agents:

1. Forward-only `docs/ui/*.md` metadata required agents to scan every doc instead of resolving governing specs, accepted ADRs, Base Spec rules, and open comments directly from a file path, route, or git diff.
2. `index.json` carried no `schemaVersion` or inverted governance index, forcing sibling tools to re-parse Markdown independently.
3. Unscoped `OPEN_KB_COMMENT` checks deadlocked concurrent worktrees when an unrelated doc had an open note, and `tmp/kb_comments.jsonl` was invisible across `git worktree` checkouts.
4. Substring-only quote highlighting attached comments to the wrong repeated phrase or rendered dead `Highlight` buttons after prose changed.
5. Feedback submission and decision logging lacked clear boundaries: review notes needed a clean handoff into `dash` without coupling `spec` to triage/approval or adding HTTP write APIs for Markdown edits.

## Decision

1. **Zero-dependency reverse-index resolver (`src/core/resolver.mjs`) & versioned `index.json` (`schemaVersion: 1`):** Parse existing Markdown conventions (`<!-- sources: ... -->`, `- **Route / Surface:**`, `- **Kind:**`, optional `<!-- routes: ... -->`, `docs/ui/README.md` surface order, extracted `purpose`/`interactions`/`decisionCount`, and active non-`superseded` ADR `## Evidence` paths) with zero YAML DSLs, AST parsers, or runtime npm dependencies. Enrich `/index.json` with `schemaVersion: 1`, `contextUrl`, `surfaces`, `adrs`, `governance` (`bySource`, `byRoute`), and `order`, backed by `assertSupportedSchemaVersion()`.
2. **`spec context <file|route|--base <ref>>` CLI & fail-closed `/context.json`:** Return concise agent-ready Markdown by default or a bounded `schemaVersion: 1` JSON bundle (`--json`, `--max-bytes`) containing match reasons (`source`, `route`, `adr-evidence`, `base-spec`), governing UI specs, active `accepted` ADRs (strictly excluding `superseded`), applicable Base Spec rules, sanitized open comments, explicit `omitted` entries on truncation, and explicit `ungoverned` status. Exempt `/context.json` (plus root `/index.json`, `/llms.txt`, `/comments.json`, and project `feedback`) from `wantsBrowserLoginRedirect()` so unauthenticated callers fail closed with `401`, and redact comments on unauthenticated or Hack Club surfaces.
3. **Shared exports (`src/index.mjs`) & advisory-by-default `spec check --base <ref>`:** Export `checkKb`, resolver helpers, comment helpers, and `decideDoc` cleanly from `src/index.mjs` (`package.json` `exports`). Add `--base <ref>` (plus `--head`, `--strict`) to `checkKb` and `spec check`: flag changed-source docs that were not updated as `STALE_SPEC_FOR_DIFF` (`status: "needs review"`, advisory `low` warning by default; blocking `high` with `--strict`), honor valid non-empty `Spec-Unchanged: <docPath> - <reason>` commit trailers across `<ref>..HEAD` while rejecting empty/malformed reasons, scope `OPEN_KB_COMMENT` checks strictly to diff-governed docs, and exit `2` on invalid git refs, unreadable history, or malformed flags.
4. **Role-split feedback → `dash` intake, worktree-safe storage, & `Detached` `TextQuoteSelector` anchoring:**
   - Capture W3C `TextQuoteSelector` (`exact`, `prefix` ~48 chars, `suffix` ~48 chars) alongside heading `anchor`/`heading`. Scope `highlightQuote()` to the heading section first, enforce strict single-match (`matches === 1`) with `prefix`/`suffix` disambiguation, and mark missing/ambiguous comments `Detached` (chip + quote callout, no dead `Highlight` button).
   - Store local comments in `$(git rev-parse --git-common-dir)/spec/comments.jsonl` when inside a writable git repo (with deduplicated read/one-time merge compatibility for `tmp/kb_comments.jsonl` and clean fallback when outside git or unwritable).
   - On personal repos with `dash` configured (never Hack Club / `manimator`), allow feedback-permissioned users to send inline highlights or page notes via `POST /feedback` straight into `dash` (`pending_approval` awaiting `dash` approval permissions). `spec` never approves, triages, or dispatches work.
5. **Razor-thin append-only local CLI `spec decide`:** Validate doc path under `docs/` and presence of `## Decision Log`, then append a deterministic dated Markdown bullet (`- **YYYY-MM-DD:** <decision> — <why>` with optional ` *(ref: <ref>)*`). Strictly local CLI only — no HTTP write API and no comment-store coupling.
6. **Fleet tool catalog & lean managed agent blocks:** Add `sims` and `explain` to `PERSONAL_TOOLS` (keeping `defaultPersonal: false` so defaults stay `spec, audit, design, auth, dash`), expand `BRIDGE_TOOL_IDS` to include `dash`, `sims`, and `explain`, merge `spec.tools.lock.json` and `toolUrls` for personal repos while isolating Hack Club repos to `["spec"]`, and tighten `<!-- spec:managed:start -->` blocks into concise routing pointers (`spec context`, `spec decide`, `spec check --base main`).

## Alternatives considered

- **YAML frontmatter / schema DSL:** Adds parser complexity and breaks existing Markdown readability; existing HTML comments and metadata bullets carry everything needed deterministically.
- **Hard-blocking `spec check --base` immediately:** Risked noisy CI deadlocks before measuring real hit rate across recent commits; advisory default with `--strict` enables gradual promotion.
- **HTTP write endpoint for `spec decide` or auto-ADR generation:** Couples doc mutations to web auth and blurs git review boundaries; keeping `spec decide` local and append-only preserves clean diffs.
- **Embedding triage/approval inside `spec`:** Duplicates `dash`'s RBAC and work queue; `dash` remains the single owner of approval permissions and dispatch.

## Consequences

- Sibling tools (`audit`, `sims`, `dash`, `explain`) can consume `spec`'s versioned `schemaVersion: 1` contract directly in Phase 2 without duplicating Markdown parsers.
- Concurrent git worktrees share local review notes automatically while staying sandbox-safe.
- Unauthenticated machine clients reliably receive `401` on `/context.json` and `/index.json`.

## Evidence

- `package.json`
- `src/index.mjs`
- `src/core/git.mjs`
- `src/core/tools.mjs`
- `src/core/config.mjs`
- `src/core/cloudflare.mjs`
- `src/core/resolver.mjs`
- `src/core/kb.mjs`
- `src/core/onboard.mjs`
- `src/cli.mjs`
- `src/server/server.mjs`
- `src/server/project_handler.mjs`
- `src/server/render.mjs`
- `src/server/client.mjs`
- `src/server/styles.mjs`
- `adapters/node.mjs`
- `AGENTS.md`
- `skills/spec/SKILL.md`
