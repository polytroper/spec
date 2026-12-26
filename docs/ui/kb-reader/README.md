<!-- sources: src/server/render.mjs, src/server/styles.mjs, src/server/client.mjs, src/server/project_handler.mjs, src/core/kb.mjs -->

# KB Reader

- **Route / Surface:** `/<slug>/*` (central console) and `/spec/*` (embedded dev route; `/~/spec/*` redirects `301`)
- **Kind:** page

## Purpose

Provide a calm, book-like 3-column reading environment for markdown documentation, UI specs, and ADRs — keeping navigation and review comments docked at the edges so prose stays legible at `760px` with zero visual noise.

## Expected User Interactions

- Filter the sticky left document tree live with `#kb-nav-filter`; matching entries automatically expand parent `<details>` folders and the ADR group.
- Navigate across overview docs, nested `docs/ui/` specs, extra doc directories, and `decisions/` ADRs; relative `.md` links rewrite inside the viewer.
- Follow breadcrumbs on nested pages and jump to AI endpoints (`raw markdown`, `index.json`, `llms.txt`, `comments.json`, and `base.md` in embedded mode).
- Inspect captioned `<figure>` screenshots (missing files show labelled pending placeholders) and git `Sources — last changed` freshness footers at the bottom of each guide.
- Use the sticky right [Inline Comments Rail & Composer](inline-comments.md) to review or leave inline notes.
- Mobile (`< 1080px`): columns stack cleanly with zero horizontal overflow down to `320px`.
- Scope boundary: document editing happens in git; only comment creation/resolution mutates `tmp/kb_comments.jsonl`.

## Decision Log

- **2026-12-26:** Dual-serve identical markup centrally (`/<slug>/`) and embedded inside every app's dev server ([ADR-0002](../../decisions/0002-dual-serving-and-dev-adapters.md)).
- **2026-12-26:** Move embedded dev serving from `/~/spec/` to `/spec/` with a `301` redirect for cleaner URLs and easier copying.
- **2026-12-26:** Enforce single `<h1>` and `760px` serif prose measure with mono chrome/metadata for fast visual separation between content and tooling ([ADR-0003](../../decisions/0003-jsonl-comments-and-ai-endpoints.md)).

## Screenshots

- Desktop (`1280×800`):
  ![KB reader on desktop](../screenshots/kb-desktop.png)
- Mobile (`375×812`):
  ![KB reader on mobile](../screenshots/kb-mobile.png)
