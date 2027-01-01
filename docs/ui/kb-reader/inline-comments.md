<!-- sources: src/server/render.mjs, src/server/client.mjs, src/server/styles.mjs, src/server/project_handler.mjs, src/core/kb.mjs -->

# Inline Comments Rail & Composer

- **Route / Surface:** Sticky right rail inside `/<slug>/*` and `/~spec/*`
- **Kind:** component

## Purpose

Turn every rendered doc into an actionable review inbox backed directly by `tmp/kb_comments.jsonl` so humans leave pinpoint feedback and AI agents read and resolve it without leaving the repo.

## Expected User Interactions

- Select text inside `[data-kb-content]` (desktop `mouseup`/`keyup` or debounced touch `selectionchange`) to reveal the floating `💬 Comment` trigger positioned near the selection and capture W3C `TextQuoteSelector` context (`exact`, `prefix`, `suffix`, heading `anchor`/`heading`).
- Click `💬 Comment` to open the anchored composer quoting the selected text and attaching the nearest heading anchor, or click **+ Add page note** for a whole-page inline composer.
- Submit with **Comment** or `Cmd/Ctrl+Enter`; cancel or press `Escape` to dismiss without saving. Same-origin `POST` writes to the worktree-shared `$(git rev-parse --git-common-dir)/spec/comments.jsonl` inbox (falling back to `tmp/kb_comments.jsonl`) and increments the sidebar open-comment badge. On personal repos with `dash` configured and authorized, click **Send to dash** to hand off the note (`pending_approval` awaiting `dash` approval permissions).
- Click a comment card or **Highlight** to scroll smoothly to its `<mark class="kb-hl">` span and flash it briefly. Anchoring scopes to the nearest heading section first and requires a single disambiguated match (`matches === 1`); missing or ambiguous quotes display an explicit **Detached** chip alongside the original quote callout with no dead **Highlight** button.
- Click **Resolve** / **Reopen** to toggle status via `POST .../comments/<id>/(resolve|reopen)` and update the open badge immediately.
- Empty state shows `"No comments on this page yet."` without multi-sentence instructions.

## Decision Log

- **2026-12-26:** Store comments in append-friendly `tmp/kb_comments.jsonl` compatible with `manimator` and `audit` instead of introducing a database ([ADR-0003](../../decisions/0003-jsonl-comments-and-ai-endpoints.md)).
- **2026-12-26:** Add debounced `selectionchange` handling so touch devices can create inline comments just like desktop browsers.
- **2026-12-26:** Shorten rail hint copy to `"Select text to comment."` to keep the rail sleek and quiet ([ADR-0009](../../decisions/0009-editable-standard-base-spec.md)).
- **2026-12-27:** Canonicalize embedded comment endpoints under `/~spec/comments*` while keeping central `/<slug>/comments*` unchanged ([ADR-0012](../../decisions/0012-tilde-prefixed-in-project-tool-routes.md)).
- **2026-12-29:** Style comment cards with Indium `.in-comment-card`, `.in-callout` quote rails, cobalt `.in-btn--select` selection trigger, `.in-dialog` composer, and invariant `.in-btn--submit` commit button ([ADR-0014](../../decisions/0014-adopt-indium-fleet-design-system.md)).
- **2027-01-01:** Add W3C `TextQuoteSelector` (`prefix`/`suffix`) capture, section-scoped single-match highlighting with explicit `Detached` chip (hiding dead `Highlight` buttons), worktree-shared `$GIT_COMMON_DIR/spec/comments.jsonl` storage with `tmp/kb_comments.jsonl` compatibility, and role-split `Send to dash` handoff on authorized personal repos ([ADR-0015](../../decisions/0015-reverse-index-resolver-and-knowledge-contract.md)).
