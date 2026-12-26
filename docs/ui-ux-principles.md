# UI/UX Principles

1. **Zero hardcoded hex in render/styles:** `src/server/render.mjs` and `src/server/styles.mjs` consume semantic CSS custom properties only, supplied by `vendor/design` (legacy `vendor/palette`) or `src/theme/fallback.css`.
2. **WCAG 2.1 AA contrast everywhere:** Both `polytroper/design` and the independent neutral fallback theme pass mathematical contrast checks (`>= 4.5:1`) for every semantic pairing, with no low-opacity body or metadata text.
3. **Semantic keyboard-first markup:** Every page includes a skip-to-content link, `<header>`, `<nav>`, `<main id="main">`, a single `<h1>`, clean heading order, labeled form controls, and high-contrast `:focus-visible` outlines.
4. **3-column reading comfort:** Sticky left document tree with live filter, centered `760px` prose column with captioned `<figure>` screenshots and freshness footers, and sticky right comments rail with inline selection commenting.
5. **Mobile & touch parity:** Desktop `mouseup`/`keyup` plus debounced touch `selectionchange` support; responsive stacking below `1080px`; `>= 44px` touch targets on narrow screens; zero horizontal overflow down to `320px`.
6. **Reduced motion & zero external requests:** `@media (prefers-reduced-motion: reduce)` disables transitions and animations; no external CDN fonts, scripts, or beacons are loaded.
7. **Clear, concise, sleek pages:** Do not clutter pages with unnecessary copy explaining every feature, control, or workflow. Prioritize clarity, clean hierarchy, and usability over explanatory prose.
8. **Purpose-tailored per-surface specs:** Every major page, major tab, and complex component has a dedicated spec under `docs/ui/` recording `Purpose`, `Expected User Interactions`, and `Decision Log` so layout and visual craft feel tailored to its job.
