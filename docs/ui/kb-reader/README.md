<!-- sources: src/server/render.mjs, src/server/styles.mjs, src/server/client.mjs, src/server/project_handler.mjs, src/core/kb.mjs, src/theme/palette.mjs, src/theme/fallback.css -->

# KB Reader

- **Route / Surface:** `/<slug>/*` (central console) and `/~spec/*` (embedded dev route; `/~/spec/*` redirects `301`)
- **Kind:** page

## Purpose

Provide a calm, book-like 3-column reading environment for markdown documentation, UI specs, and ADRs — keeping navigation and review comments docked at the edges so prose stays legible at `760px` with zero visual noise.

## Expected User Interactions

- Filter the sticky left document tree live with `#kb-nav-filter`; matching entries automatically expand parent `<details>` folders and groups while hiding non-matching ones, and clearing the filter restores the default open/closed state. Secondary sidebar groups (`Interface guides`, extra doc sections, and `Decisions`) start collapsed by default unless viewing a document inside them.
- In embedded `/~spec/` mode, click the topbar or sidebar host brand link (showing the host app's fleet icon on personal fleet repos or a neutral monogram on `manimator`/Hack Club/non-fleet hosts) to return to the host app (`appHref`, defaulting to `/`), while the `· spec` breadcrumb (with `spec`'s `BookMarked` mark when fleet icons are available, neutral monogram otherwise), `KB` breadcrumb, and `README` link stay pointed at `/~spec/`. Central mode keeps `spec / <slug>` linked to `/` and the sidebar brand linked to `/<slug>/`.
- Navigate across overview docs, nested `docs/ui/` specs, extra doc directories, and `decisions/` ADRs; relative `.md` links rewrite inside the viewer.
- Follow breadcrumbs on nested pages and expand the collapsed **Artifacts** disclosure below the article to jump to `raw markdown`, `index.json`, `llms.txt`, `comments.json`, and `base.md` (central mode keeps **Base spec** `/base` in the topbar, while embedded mode omits raw `base.md` and empty `<nav>` markup from the topbar). Interactive KB controls enforce `>= 40px` desktop and `>= 44px` mobile/touch minimum heights.
- Read normalized Sentence-case navigation labels (preserving technical acronyms like `UI/UX`, `KB`, `OIDC`, `CF`, and `JSONL`) across Docs, Interface guides, extra sections, Decisions, and breadcrumbs.
- Inspect captioned `<figure>` screenshots (missing files show labelled pending placeholders) and git `Sources — last changed` freshness footers at the bottom of each guide.
- Use the sticky right [Inline Comments Rail & Composer](inline-comments.md) to review or leave inline notes.
- Mobile / stacked (`<= 1080px`): the left document tree collapses by default into a closed toggleable drawer (`aria-expanded` / `aria-controls`, `>= 44px` trigger) showing `Docs`, the current document label, and total doc count so the page `<h1>` and opening prose appear immediately above the fold. Clicking the toggle opens the panel in-flow to reveal `#kb-nav-filter` and the full document tree; clicking a link or pressing `Escape` closes it (and `Escape` returns focus to the toggle). Below `640px`, multi-link topbar nav collapses into a single compact row with a `Menu` toggle (`aria-expanded`, `Escape` / outside-click close), and the topbar unsticks (`position: static`) on narrow (`<= 640px`) and short mobile-landscape (`<= 900px` wide and `<= 480px` tall) viewports. Columns stack cleanly with zero horizontal overflow down to `320px`.
- Scope boundary: document editing happens in git; only comment creation/resolution mutates `tmp/kb_comments.jsonl`.

## Decision Log

- **2026-12-26:** Dual-serve identical markup centrally (`/<slug>/`) and embedded inside every app's dev server ([ADR-0002](../../decisions/0002-dual-serving-and-dev-adapters.md)).
- **2026-12-26:** Move embedded dev serving from `/~/spec/` to `/spec/` with a `301` redirect for cleaner URLs and easier copying.
- **2026-12-26:** Enforce single `<h1>` and `760px` serif prose measure with mono chrome/metadata for fast visual separation between content and tooling ([ADR-0003](../../decisions/0003-jsonl-comments-and-ai-endpoints.md)).
- **2026-12-27:** Deduplicate `<title>` and topbar branding when the active project is `spec` (avoiding `spec spec` and `spec / spec`), remove the redundant `.kb__nav-brand` link, drop duplicate `llms.txt`/`index.json` links from the topbar, standardize UI chrome on `Base spec`, and normalize nav headings, items, and breadcrumbs via `formatNavLabel`/`formatDocLabel`.
- **2026-12-27:** Collapse `.kb__nav` below `1080px` using CSS-driven initial state and an ARIA disclosure button (`aria-expanded` / `aria-controls`, `Escape` closes and returns focus, in-flow expansion) so the page `<h1>` and opening prose appear immediately above the fold on `360x640` phones with zero CLS across desktop and mobile. Rejected an always-expanded sidebar (pushes `<h1>` off-screen on phones) and a JS-only collapse (causes layout shift before hydration).
- **2026-12-27:** Prevent mid-word wrapping in rendered markdown tables (`overflow-wrap: normal` on `.prose table` and `white-space: nowrap; overflow-wrap: normal` on `.prose th code, .prose td code`) inside horizontally scrollable `.kb-table-wrap` containers so file paths and identifiers stay scannable without causing page overflow on narrow viewports.
- **2026-12-27:** In embedded `/spec/` mode, split the topbar brand breadcrumb (`◆ <project>` -> `appHref` / `/`, `· spec` -> `/spec/`) and route the sidebar `◆ <project>` brand link to `appHref` (`/`) so readers can return directly to the host app root instead of looping back to `/spec/`. Unsafe or null `appHref` values fall back to `/spec/`.
- **2026-12-27:** Preserve HTML comment tokens inside inline code spans and fenced code blocks when stripping comments and scanning `<!-- sources: ... -->` headers so literal tokens render intact instead of empty `<code>` chips.
- **2026-12-27:** Collapse multi-link topbar nav into a single compact row with a `Menu` toggle below `640px` and switch `.topbar` to `position: static` on narrow (`<= 640px`) and short mobile-landscape (`<= 900px` wide and `<= 480px` tall) viewports so scrolling preserves full reading height.
- **2026-12-27:** Collapse secondary sidebar groups (`Interface guides`, extra doc sections, and `Decisions`) by default unless active, hide closed `<details>` children with `display: none` so they do not leak bounding rects in Chromium, increase desktop control hit targets to a `36–40px` rhythm (`44px` on narrow mobile including `.kb__dgroup-head`, `.kb__dir-head`, and `.kb__crumbs a`), and widen vertical document tree spacing to `4px` to reduce above-the-fold control density and improve scannability.
- **2026-12-27:** Move AI endpoints (`raw markdown`, `index.json`, `llms.txt`, `comments.json`) from the above-`<h1>` bar into a collapsible `<details class="dev-drawer kb-dev-drawer">` below the article prose so reading starts immediately at the document heading.
- **2026-12-27:** Move `base.md` out of the embedded `/spec/` topbar into the collapsed **Artifacts** disclosure (`<details class="dev-drawer kb-dev-drawer">` with summary `Artifacts`) alongside `raw markdown`, `index.json`, `llms.txt`, and `comments.json`, omit empty `<nav class="topbar__right">` in embedded mode, remove stale `.kb-ai-bar` styles, align sticky offsets to `61px`, and raise desktop KB interactive control minimums from `36–38px` to `40px` (`44px` under `<= 640px` and `pointer: coarse`).
- **2026-12-27:** Move embedded KB routes to canonical single-slash `/~spec/` (with `301` redirect from `/~/spec*`, encoded tilde fix `/^\/%7e/i`, and embedded `spec.indy.rip/~spec/` alongside central `/spec/`) ([ADR-0012](../../decisions/0012-tilde-prefixed-in-project-tool-routes.md)).
- **2026-12-29:** Adopt Indium `.in-tree` / `.in-tree-link` / `.in-prose-doc` / `.in-diagram-slab` / quiet horizontal-only `.in-table` styling and self-contained `src/theme/fallback.css` rendering whenever `/~design` is absent on embedded hosts (including Hack Club repos like `manimator` and `spec dev`) so `/~spec/` emits zero `/~design/*` 404s ([ADR-0014](../../decisions/0014-adopt-indium-fleet-design-system.md)).
- **2026-12-30:** Serve `<basePath>/favicon.svg` from embedded `/~spec/` handlers (`200`, `image/svg+xml; charset=utf-8`, `ETag`/`304`, `Cache-Control: public, max-age=3600` with the host fleet favicon for the 7 personal fleet slugs `dash`, `spec`, `design`, `auth`, `audit`, `sims`, `zip` and standalone `spec`, or `204` for Hack Club `manimator` and non-fleet hosts without `vendor/design`), emit `<link rel="icon" type="image/svg+xml" href="<basePath>/favicon.svg">` only when a favicon is available, and display the host app's fleet icon plus `spec`'s `BookMarked` mark in the embedded `/~spec/` topbar/breadcrumb with neutral monogram fallback and zero `data-fleet-icon` / zero `/~design/*` links on `manimator`.

## Screenshots

- Desktop (`1280×800`):
  ![KB reader on desktop](../screenshots/kb-desktop.png)
- Mobile (`375×812`):
  ![KB reader on mobile](../screenshots/kb-mobile.png)
