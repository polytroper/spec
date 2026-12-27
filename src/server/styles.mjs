// Pure CSS driven exclusively by semantic variables from src/theme/palette.mjs.
// Zero hardcoded hex color literals belong in this file.
export const SPEC_STYLES = `
:root {
  --font-sans: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --font-serif: Georgia, "Iowan Old Style", "Palatino Linotype", serif;
  --font-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
}

*, *::before, *::after { box-sizing: border-box; }

html {
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 16px;
  line-height: 1.5;
}

body {
  margin: 0;
  min-height: 100vh;
  background: var(--bg);
  color: var(--ink);
  font-size: 15px;
  line-height: 1.55;
  overflow-x: hidden;
}

a { color: var(--link); }
a:hover { text-decoration: underline; }

:focus-visible,
a:focus-visible,
button:focus-visible,
input:focus-visible,
select:focus-visible,
textarea:focus-visible,
summary:focus-visible,
[tabindex]:focus-visible {
  outline: 3px solid var(--focus-ring);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px var(--bg);
}

.skip-link {
  position: fixed;
  left: 12px;
  top: 8px;
  z-index: 200;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
  border-radius: 8px;
  background: var(--accent);
  color: var(--accent-ink);
  font: 700 14px var(--font-mono);
  text-decoration: none;
}
.skip-link:focus,
.skip-link:focus-visible {
  display: inline-flex;
  align-items: center;
  width: auto;
  height: auto;
  min-height: 40px;
  max-width: calc(100vw - 24px);
  margin: 0;
  padding: 10px 16px;
  overflow: visible;
  clip-path: none;
  white-space: normal;
  color: var(--accent-ink);
  text-decoration: none;
  outline: 3px solid var(--focus-ring);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px var(--bg);
}
.skip-link:hover {
  color: var(--accent-ink);
  text-decoration: none;
}
main[tabindex="-1"] {
  scroll-margin-top: 68px;
}
main[tabindex="-1"]:focus:not(:focus-visible) {
  outline: none;
  box-shadow: none;
}
main[tabindex="-1"]:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -4px;
  box-shadow: none;
  border-radius: 8px;
}

/* ── Topbar ──────────────────────────────────────────────────────────────── */
.topbar {
  position: sticky;
  top: 0;
  z-index: 40;
  padding: 9px 18px;
  background: var(--surface-alt);
  border-bottom: 1px solid var(--border);
}
.topbar__inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  width: 100%;
  min-width: 0;
}
.topbar__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  min-width: 0;
  max-width: 100%;
}
.topbar__left, .topbar__right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  min-width: 0;
}
.brand {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--ink);
  font: 700 15px var(--font-mono);
  text-decoration: none;
  padding: 6px 4px;
  border-radius: 6px;
  min-height: 38px;
  min-width: 0;
  max-width: 100%;
}
.brand:hover { text-decoration: none; color: var(--focus-ring); }
.brand:focus-visible { text-decoration: none; color: var(--focus-ring); }
.brand__mark { color: var(--accent); flex: none; }
.brand > span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.brand-group {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}
.brand__sep {
  color: var(--muted);
  font: 700 15px var(--font-mono);
  user-select: none;
}
.brand--sub {
  color: var(--muted);
  font-weight: 600;
  padding: 6px 6px;
}
.brand--sub:hover { color: var(--focus-ring); }
.brand--sub:focus-visible { color: var(--focus-ring); }

.nav-link, .topbar__toggle {
  display: inline-flex;
  align-items: center;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font: 500 13px var(--font-mono);
  text-decoration: none;
  min-height: 38px;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.nav-link:hover, .topbar__toggle:hover { background: var(--hover-bg); border-color: var(--border-strong); text-decoration: none; }
.nav-link:focus-visible { background: var(--hover-bg); border-color: var(--focus-ring); color: var(--ink); text-decoration: none; }
.topbar__toggle {
  display: none;
  flex: none;
  cursor: pointer;
  white-space: nowrap;
}
.topbar__toggle:focus-visible { background: var(--hover-bg); border-color: var(--focus-ring); color: var(--ink); text-decoration: none; }
.topbar__toggle::after {
  content: "▾";
  margin-left: 6px;
  font-size: 11px;
  color: var(--muted);
}
.topbar__inner.is-open .topbar__toggle::after {
  content: "▴";
}
.nav-link--accent {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
  font-weight: 700;
}
.nav-link--accent:hover { background: var(--focus-ring); border-color: var(--focus-ring); color: var(--accent-ink); }
.nav-link--accent:focus-visible { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); text-decoration: none; }

.toolkit-menu { position: relative; }
.toolkit-menu:not([open]) > :not(summary),
.dev-drawer:not([open]) > :not(summary) {
  display: none;
}
.toolkit-menu__toggle {
  list-style: none;
  cursor: pointer;
  user-select: none;
  gap: 6px;
}
.toolkit-menu__toggle::-webkit-details-marker { display: none; }
.toolkit-menu__toggle::after {
  content: "▾";
  font-size: 11px;
  color: var(--muted);
}
.toolkit-menu__list {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  z-index: 60;
  min-width: 180px;
  max-width: calc(100vw - 24px);
  padding: 6px;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  background: var(--surface-alt);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.toolkit-menu__item {
  display: flex;
  align-items: center;
  padding: 8px 12px;
  min-height: 40px;
  border-radius: 7px;
  color: var(--ink);
  font: 500 13px var(--font-mono);
  text-decoration: none;
  white-space: nowrap;
}
.toolkit-menu__item:hover {
  background: var(--hover-bg);
  color: var(--focus-ring);
  text-decoration: none;
}
.toolkit-menu__item:focus-visible {
  background: var(--hover-bg);
  color: var(--focus-ring);
  text-decoration: none;
}

.pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--neutral-border);
  background: var(--neutral-bg);
  color: var(--neutral-ink);
  font: 600 12px var(--font-mono);
  white-space: nowrap;
}
.pill--ok { background: var(--ok-bg); border-color: var(--ok-border); color: var(--ok-ink); }
.pill--warn { background: var(--warn-bg); border-color: var(--warn-border); color: var(--warn-ink); }
.pill--bad { background: var(--bad-bg); border-color: var(--bad-border); color: var(--bad-ink); }
.pill--info { background: var(--info-bg); border-color: var(--info-border); color: var(--info-ink); }
.pill--custom { background: var(--custom-bg); border-color: var(--custom-border); color: var(--custom-ink); }
a.pill { min-height: 36px; padding: 6px 12px; }

/* ── Shared Buttons & Inputs ─────────────────────────────────────────────── */
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 14px;
  min-height: 38px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--ink);
  font: 600 13px var(--font-mono);
  cursor: pointer;
  text-decoration: none;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.btn:hover { background: var(--hover-bg); text-decoration: none; }
.btn:focus-visible { background: var(--hover-bg); border-color: var(--focus-ring); color: var(--ink); text-decoration: none; }
.btn--primary, .btn-primary {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}
.btn--primary:hover, .btn-primary:hover { background: var(--focus-ring); border-color: var(--focus-ring); color: var(--accent-ink); }
.btn--primary:focus-visible, .btn-primary:focus-visible { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); text-decoration: none; }
.btn--ghost {
  background: transparent;
  border-color: var(--border);
  color: var(--muted);
}
.btn--ghost:hover { color: var(--ink); border-color: var(--border-strong); background: var(--hover-bg); }
.btn--ghost:focus-visible { color: var(--ink); border-color: var(--focus-ring); background: var(--hover-bg); text-decoration: none; }
.btn--sm { padding: 6px 12px; min-height: 36px; font-size: 12.5px; }

.input, .select, .textarea {
  width: 100%;
  padding: 9px 11px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: var(--surface-inset);
  color: var(--ink);
  font: 14px var(--font-sans);
  min-height: 40px;
}
.input:focus-visible, .select:focus-visible, .textarea:focus-visible {
  border-color: var(--focus-ring);
  outline: 3px solid var(--focus-ring);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px var(--bg);
}
.textarea { font-family: var(--font-mono); font-size: 13px; resize: vertical; }
.input::placeholder, .textarea::placeholder { color: var(--muted); }

/* ── Fleet Home Page ─────────────────────────────────────────────────────── */
.page-shell {
  max-width: 1120px;
  margin: 0 auto;
  padding: 28px 20px 72px;
}
.hero {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 24px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--border);
}
.hero__title {
  margin: 0 0 6px;
  font-size: 28px;
  line-height: 1.2;
  color: var(--ink);
  overflow-wrap: anywhere;
}
.hero__sub {
  margin: 0;
  color: var(--muted);
  max-width: 660px;
}
.meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 26px 0 14px;
}
.section-head h2 { margin: 0; font-size: 18px; color: var(--ink); }
.search-box { width: 100%; max-width: 300px; }

.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 310px), 1fr));
  gap: 16px;
}
.card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 18px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface);
  min-width: 0;
}
.card:hover { border-color: var(--border-strong); }
.card:focus-within { border-color: var(--border-strong); }
.card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.card__title {
  margin: 0;
  font-size: 18px;
  line-height: 1.25;
  overflow-wrap: anywhere;
}
.card__title a { display: inline-flex; align-items: center; min-height: 36px; border-radius: 4px; color: var(--ink); text-decoration: none; }
.card__title a:hover { color: var(--link); text-decoration: underline; }
.card__title a:focus-visible { color: var(--link); text-decoration: underline; }
.card__desc { margin: 0; color: var(--muted); font-size: 14px; overflow-wrap: anywhere; }
.card__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.card__previews {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.dev-preview-link {
  text-decoration: none;
}
.dev-preview-link:hover {
  text-decoration: underline;
}
.dev-preview-link:focus-visible {
  text-decoration: underline;
  border-color: var(--focus-ring);
}
.tool-link {
  background: var(--neutral-bg);
  border-color: var(--info-border);
  color: var(--link);
  text-decoration: none;
  min-height: 36px;
  padding: 6px 10px;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}
.tool-link:hover {
  background: var(--hover-bg);
  border-color: var(--focus-ring);
  color: var(--ink);
  text-decoration: underline;
}
.tool-link:focus-visible {
  background: var(--hover-bg);
  border-color: var(--focus-ring);
  color: var(--ink);
  text-decoration: underline;
}
.tool-link__icon {
  font-size: 11px;
  line-height: 1;
}
.card__links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px solid var(--border-subtle);
}
.card__cta { width: 100%; }

.empty-state {
  padding: 28px;
  border-radius: 12px;
  border: 1px dashed var(--border-strong);
  background: var(--surface);
  color: var(--muted);
  text-align: center;
}

.site-footer {
  margin-top: 40px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px 16px;
  color: var(--warm-muted);
  font: 12px var(--font-mono);
}
.site-footer__brand {
  display: inline-flex;
  align-items: center;
  min-height: 38px;
}
.site-footer a {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  padding: 4px 2px;
  border-radius: 4px;
}
.site-footer a:focus-visible {
  color: var(--ink);
  text-decoration: underline;
}

.dev-drawer { max-width: 100%; }
.dev-drawer__toggle {
  list-style: none;
  cursor: pointer;
  user-select: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
  min-height: 38px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--muted);
  font: 600 12.5px var(--font-mono);
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}
.dev-drawer__toggle::-webkit-details-marker { display: none; }
.dev-drawer__toggle::after { content: "▸"; }
.dev-drawer[open] > .dev-drawer__toggle::after { content: "▾"; }
.dev-drawer__toggle:hover {
  background: var(--hover-bg);
  border-color: var(--border-strong);
  color: var(--ink);
}
.dev-drawer__toggle:focus-visible {
  background: var(--hover-bg);
  border-color: var(--focus-ring);
  color: var(--ink);
}
.dev-drawer__body {
  margin-top: 12px;
  padding: 14px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.dev-drawer__group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dev-drawer__label {
  color: var(--warm-muted);
  font: 700 11.5px var(--font-mono);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.dev-drawer__items {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.dev-drawer__projects {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dev-drawer__project {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.dev-drawer__slug {
  min-width: 96px;
  color: var(--ink);
  font: 600 12.5px var(--font-mono);
}
.dev-drawer__link {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  padding: 6px 10px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--surface-inset);
  color: var(--link);
  font: 500 12.5px var(--font-mono);
  text-decoration: none;
}
.dev-drawer__link:hover {
  background: var(--hover-bg);
  border-color: var(--border-strong);
  text-decoration: underline;
}
.dev-drawer__link:focus-visible {
  background: var(--hover-bg);
  border-color: var(--focus-ring);
  text-decoration: underline;
}
.kb-dev-drawer {
  width: 100%;
  max-width: 760px;
  margin-top: 28px;
  padding-top: 16px;
  border-top: 1px solid var(--border-subtle);
}

/* ── 3-Column KB Reader ──────────────────────────────────────────────────── */
.kb-shell {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr) 320px;
  min-height: calc(100vh - 58px);
}

.kb__nav {
  position: sticky;
  top: 58px;
  align-self: start;
  max-height: calc(100vh - 58px);
  overflow-y: auto;
  border-right: 1px solid var(--border);
  padding: 16px 12px 40px;
  background: var(--surface);
}
.kb__nav-bar { display: none; }
.kb__nav-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 44px;
  padding: 8px 12px;
  border-radius: 9px;
  border: 1px solid var(--border-strong);
  background: var(--surface-alt);
  color: var(--ink);
  font: 600 13.5px var(--font-mono);
  text-align: left;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.kb__nav-toggle:hover { background: var(--hover-bg); border-color: var(--accent); }
.kb__nav.is-open .kb__nav-toggle { border-color: var(--accent); background: var(--active-bg); }
.kb__nav-toggle__label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex: 1 1 auto;
}
.kb__nav-toggle__title, .kb__nav-toggle__sep, .kb__nav-toggle__meta { flex: none; }
.kb__nav-toggle__current {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--muted);
  font-weight: 500;
}
.kb__nav-toggle__meta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.kb__nav-toggle__sep, .kb__nav-toggle__chev { color: var(--muted); }
.kb__nav-toggle__chev::before { content: "▸"; }
.kb__nav.is-open .kb__nav-toggle__chev::before { content: "▾"; }
.kb__filter { margin: 0 0 14px; }
.kb__tree { display: flex; flex-direction: column; gap: 4px; }
.kb__group {
  margin: 10px 8px 4px;
  color: var(--warm-muted);
  font: 700 11.5px var(--font-mono);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.kb__group-n { margin-left: auto; color: var(--muted); }
a.kb__group--link { display: flex; align-items: center; min-height: 38px; text-decoration: none; padding: 6px 8px; border-radius: 7px; }
a.kb__group--link:hover { color: var(--ink); }
a.kb__group--link.is-current { color: var(--focus-ring); }

.kb__dgroup, .kb__dir { display: flex; flex-direction: column; gap: 4px; }
.kb__dgroup { margin-top: 10px; }
.kb__dgroup:not([open]) > :not(summary),
.kb__dir:not([open]) > :not(summary) {
  display: none;
}
.kb__dgroup-head, .kb__dir-head {
  cursor: pointer;
  list-style: none;
  user-select: none;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  border-radius: 7px;
  transition: background-color 120ms ease, color 120ms ease;
}
.kb__dgroup-head { margin: 0; padding: 6px 8px; }
.kb__dgroup-head:hover { background: var(--hover-bg); color: var(--ink); }
.kb__dgroup-head::-webkit-details-marker, .kb__dir-head::-webkit-details-marker { display: none; }
.kb__dgroup-head::before, .kb__dir-head::before {
  content: "▸";
  font-size: 10px;
  color: var(--warm-muted);
}
.kb__dgroup[open] > .kb__dgroup-head::before,
.kb__dir[open] > .kb__dir-head::before { content: "▾"; }
.kb__dir-head {
  margin: 0;
  padding: 6px 10px;
  padding-left: calc(10px + var(--d, 0) * 12px);
  text-transform: none;
  letter-spacing: 0;
  font: 600 13px var(--font-mono);
  color: var(--ink);
}
.kb__dir-head:hover { background: var(--hover-bg); }
.kb__dir-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.kb__link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  min-height: 38px;
  border-radius: 7px;
  color: var(--muted);
  font-size: 14px;
  text-decoration: none;
  transition: background-color 120ms ease, color 120ms ease;
}
.kb__link span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kb__link:hover { background: var(--hover-bg); color: var(--ink); text-decoration: none; }
.kb__link.is-current { background: var(--active-bg); color: var(--ink); font-weight: 600; border-left: 3px solid var(--accent); padding-left: 7px; }
.kb__link--guide { padding-left: calc(10px + var(--d, 0) * 12px); font-size: 13.5px; }
.kb__link--guide.is-current { padding-left: calc(7px + var(--d, 0) * 12px); }
.kb__link--index { font-style: italic; }
.kb__link--adr { font: 12.5px var(--font-mono); color: var(--muted); }
.kb__badge {
  flex: none;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--accent-ink);
  font: 700 11.5px var(--font-mono);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.kb__nav-item[hidden] { display: none; }

/* ── Main Document Column ────────────────────────────────────────────────── */
.kb__main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 32px 44px 100px;
}
.kb__crumbs {
  width: 100%;
  max-width: 760px;
  margin: 0 auto 10px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  font: 12.5px var(--font-mono);
  color: var(--warm-muted);
}
.kb__crumbs a { display: inline-flex; align-items: center; justify-content: center; min-width: 28px; min-height: 36px; padding: 4px 6px; color: var(--link); text-decoration: none; border-radius: 4px; }
.kb__crumbs a:hover { text-decoration: underline; }
.kb__crumb-sep { color: var(--muted); }

.kb__content {
  width: 100%;
  max-width: 760px;
  min-width: 0;
}
.prose {
  font-family: var(--font-serif);
  font-size: 17px;
  line-height: 1.68;
  color: var(--ink-prose);
  overflow-wrap: anywhere;
}
.prose h1 {
  font-family: var(--font-sans);
  font-size: 30px;
  line-height: 1.22;
  margin: 0 0 18px;
  color: var(--ink);
}
.prose h2 {
  font-family: var(--font-sans);
  font-size: 22px;
  line-height: 1.3;
  margin: 34px 0 12px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
  color: var(--ink);
}
.prose h3 {
  font-family: var(--font-sans);
  font-size: 18px;
  line-height: 1.35;
  margin: 24px 0 8px;
  color: var(--ink);
}
.prose h4, .prose h5, .prose h6 {
  font-family: var(--font-mono);
  font-size: 15px;
  margin: 18px 0 6px;
  color: var(--warm-muted);
}
.prose a { color: var(--link); text-decoration: underline; text-underline-offset: 2px; border-radius: 4px; }
.prose p, .prose li { margin: 0 0 12px; }
.prose ul, .prose ol { padding-left: 22px; }
.prose ul.kb-tasks { list-style: none; padding-left: 6px; }
.kb-task {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  font: 700 12px var(--font-mono);
  margin-right: 4px;
}
.kb-task--done { background: var(--ok-bg); color: var(--ok-ink); border: 1px solid var(--ok-border); }
.kb-task--todo { background: var(--neutral-bg); color: var(--neutral-ink); border: 1px solid var(--neutral-border); }
.prose code {
  font: 13.5px var(--font-mono);
  background: var(--code-bg);
  color: var(--ink);
  border: 1px solid var(--border-subtle);
  padding: 1px 5px;
  border-radius: 4px;
  overflow-wrap: anywhere;
}
.prose pre {
  background: var(--code-bg);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px 16px;
  overflow-x: auto;
  max-width: 100%;
}
.prose pre code { background: none; border: 0; padding: 0; font-size: 13px; overflow-wrap: normal; }
.prose blockquote {
  margin: 0 0 14px;
  padding: 4px 0 4px 16px;
  border-left: 3px solid var(--accent);
  color: var(--muted);
}
.kb-table-wrap { width: 100%; max-width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; margin: 0 0 18px; }
.prose table { border-collapse: collapse; width: 100%; font-family: var(--font-sans); font-size: 14px; overflow-wrap: normal; }
.prose th, .prose td { border: 1px solid var(--border); padding: 8px 10px; text-align: left; vertical-align: top; }
.prose th { background: var(--surface-alt); color: var(--ink); }
.prose th code, .prose td code { white-space: nowrap; overflow-wrap: normal; }
.prose hr { border: 0; border-top: 1px solid var(--border); margin: 28px 0; }
.prose img { max-width: 100%; height: auto; border-radius: 8px; }

.kb-figure { margin: 24px 0; display: flex; flex-direction: column; gap: 8px; }
.kb-figure img { width: 100%; height: auto; display: block; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); }
.kb-figure figcaption { font: 12.5px var(--font-mono); color: var(--muted); line-height: 1.45; text-align: center; padding: 0 8px; }
.kb-shot-pending {
  aspect-ratio: 16 / 10;
  border: 1px dashed var(--border-strong);
  border-radius: 10px;
  background: var(--surface);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 16px;
}
.kb-shot-pending__tag {
  font: 700 11.5px var(--font-mono);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--accent-ink);
  background: var(--accent);
  padding: 4px 10px;
  border-radius: 999px;
}
.kb-shot-pending__name { font: 12.5px var(--font-mono); color: var(--muted); overflow-wrap: anywhere; }

.kb-src {
  margin: 42px 0 8px;
  padding-top: 18px;
  border-top: 1px solid var(--border);
  font-family: var(--font-mono);
}
.kb-src__head {
  font: 700 11.5px var(--font-mono);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--warm-muted);
  margin-bottom: 10px;
}
.kb-src__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.kb-src__list li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px 14px;
  padding: 4px 0;
  margin: 0;
}
.kb-src__file { font-size: 12.5px; color: var(--ink); background: none; border: 0; padding: 0; }
.kb-src__stamp { font-size: 12px; color: var(--muted); white-space: nowrap; }
.kb-src__stamp--warn { color: var(--warn-ink); background: var(--warn-bg); padding: 1px 6px; border-radius: 4px; border: 1px solid var(--warn-border); }

mark.kb-hl {
  background: var(--hl-bg);
  color: var(--ink);
  border-bottom: 2px solid var(--accent);
  border-radius: 2px;
  padding: 0 1px;
  cursor: pointer;
}
mark.kb-hl--flash { background: var(--hl-flash); color: var(--ink); }

.kb-ai-bar {
  width: 100%;
  max-width: 760px;
  margin: 0 0 18px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  font: 12px var(--font-mono);
  color: var(--muted);
}
.kb-ai-bar a {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  padding: 4px 8px;
  border-radius: 6px;
  text-decoration: none;
}
.kb-ai-bar a:hover { background: var(--hover-bg); text-decoration: underline; }
.kb-previews-bar {
  width: 100%;
  max-width: 760px;
  margin: -8px 0 18px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font: 12px var(--font-mono);
  color: var(--muted);
}

/* ── Comments Rail ───────────────────────────────────────────────────────── */
.kb__comments {
  position: sticky;
  top: 58px;
  align-self: start;
  max-height: calc(100vh - 58px);
  overflow-y: auto;
  border-left: 1px solid var(--border);
  background: var(--surface);
  padding: 16px 14px 40px;
}
.kb__comments-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
  color: var(--ink);
  font: 700 13px var(--font-mono);
}
.kb__comments-hint { color: var(--muted); font: 12px var(--font-mono); margin: 0 0 12px; }
.kb__comments-empty { color: var(--muted); font-size: 13.5px; }
.kb__page-note-btn { width: 100%; min-height: 38px; margin-bottom: 12px; }

.kb__comment {
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  padding: 10px 12px;
  margin-bottom: 10px;
  background: var(--surface-inset);
}
.kb__comment--resolved { border-style: dashed; border-color: var(--border); background: var(--surface-alt); }
.kb__comment-quote {
  margin: 0 0 8px;
  padding-left: 8px;
  border-left: 3px solid var(--accent);
  color: var(--muted);
  font: italic 12.5px var(--font-serif);
  max-height: 4.5em;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.kb__comment-body {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
  color: var(--ink);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.kb__comment-meta {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px;
  margin-top: 8px;
  color: var(--warm-muted);
  font: 11.5px var(--font-mono);
}
.kb__comment-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.kb__add {
  position: absolute;
  transform: translate(-50%, 0);
  z-index: 80;
  padding: 8px 14px;
  min-height: 38px;
  border: 1px solid var(--accent);
  border-radius: 999px;
  background: var(--accent);
  color: var(--accent-ink);
  font: 700 12.5px var(--font-mono);
  cursor: pointer;
}
.kb__add[hidden] { display: none; }

.kb__composer {
  position: absolute;
  z-index: 90;
  width: 320px;
  max-width: calc(100vw - 24px);
  background: var(--surface-alt);
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  padding: 12px;
}
.kb__composer--inline { position: static; width: 100%; max-width: none; margin-bottom: 12px; }
.kb__composer-quote {
  margin: 0 0 8px;
  padding-left: 8px;
  border-left: 3px solid var(--accent);
  color: var(--muted);
  font: italic 12.5px var(--font-serif);
  max-height: 4em;
  overflow: hidden;
}
.kb__composer-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
}
.kb__composer-ctx { color: var(--warm-muted); font: 11.5px var(--font-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ── Setup Wizard ────────────────────────────────────────────────────────── */
.tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; }
.tab {
  padding: 9px 16px;
  min-height: 40px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--muted);
  font: 600 13px var(--font-mono);
  cursor: pointer;
}
.tab:focus-visible { border-color: var(--focus-ring); color: var(--ink); }
.tab.is-active {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}
.tab.is-active:focus-visible {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}
.setup-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
  gap: 18px;
  align-items: start;
}
.panel {
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  padding: 18px;
  min-width: 0;
}
.panel h2 { margin: 0 0 12px; font-size: 17px; color: var(--ink); }
.panel h3 { margin: 16px 0 8px; font-size: 14px; font-family: var(--font-mono); color: var(--warm-muted); }
.field { margin-bottom: 14px; }
.field label { display: block; font: 600 13px var(--font-mono); color: var(--ink); margin-bottom: 5px; }
.field__hint { display: block; font-size: 12.5px; color: var(--muted); margin-top: 4px; }

.repo-list { display: flex; flex-direction: column; gap: 10px; }
.repo-item {
  width: 100%;
  text-align: left;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-inset);
  color: var(--ink);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.repo-item:hover { border-color: var(--border-strong); background: var(--hover-bg); }
.repo-item:focus-visible { border-color: var(--focus-ring); background: var(--hover-bg); }
.repo-item.is-selected { border-color: var(--accent); background: var(--active-bg); }
.repo-item__top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 6px; font: 700 14px var(--font-mono); }
.repo-item__meta { display: flex; flex-wrap: wrap; gap: 6px; font: 12px var(--font-mono); color: var(--muted); }

.tool-option {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--surface-inset);
  margin-bottom: 8px;
  cursor: pointer;
}
.tool-option:has(input:focus-visible) { border-color: var(--focus-ring); }
.tool-option input[type="checkbox"] { width: 24px; height: 24px; margin-top: 2px; flex: none; accent-color: var(--accent); }
.tool-option__title { font: 700 13.5px var(--font-mono); color: var(--ink); }
.tool-option__desc { font-size: 13px; color: var(--muted); }

.code-block {
  background: var(--code-bg);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px;
  overflow-x: auto;
  font: 12.5px var(--font-mono);
  color: var(--ink);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 8px 0 0;
}
.result-box {
  margin-top: 16px;
  border: 1px solid var(--ok-border);
  border-radius: 10px;
  background: var(--surface-alt);
  padding: 14px;
}
.result-box--warn { border-color: var(--warn-border); }
.result-box--bad { border-color: var(--bad-border); }

/* ── Base Spec View / Editor ─────────────────────────────────────────────── */
.hero__actions, .base-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.base-head { align-items: flex-end; }
.base-doc { max-width: 760px; margin: 0 auto; }
.base-doc h2:first-child { margin-top: 0; padding-top: 0; border-top: 0; }
.base-editor {
  min-height: 440px;
  font-family: var(--font-mono);
  font-size: 13.5px;
  line-height: 1.55;
}
.base-edit-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  margin-top: 14px;
}
.base-edit-bar__left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.base-feedback {
  font: 600 12.5px var(--font-mono);
  color: var(--muted);
}
.base-feedback--ok { color: var(--ok-ink); background: var(--ok-bg); border: 1px solid var(--ok-border); padding: 4px 10px; border-radius: 999px; }
.base-feedback--bad { color: var(--bad-ink); background: var(--bad-bg); border: 1px solid var(--bad-border); padding: 4px 10px; border-radius: 999px; }
@media (max-width: 720px) {
  .base-actions .tab, .base-edit-bar .btn { min-height: 44px; }
}
.topbar-form { display: inline-flex; margin: 0; }
.nav-link--btn { cursor: pointer; }
.auth-card { max-width: 520px; margin: 48px auto; }
.auth-card__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-top: 18px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
[hidden] { display: none !important; }

/* ── Responsive Layout ───────────────────────────────────────────────────── */
@media (max-width: 1080px) {
  .kb-shell { grid-template-columns: minmax(0, 1fr); }
  .kb__nav, .kb__comments {
    position: static;
    max-height: none;
    border-right: 0;
    border-left: 0;
    border-bottom: 1px solid var(--border);
  }
  .kb__nav { padding: 10px 14px; }
  .kb__nav-bar { display: block; }
  .kb__nav-panel { display: none; }
  .kb__nav.is-open .kb__nav-panel {
    display: block;
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--border-subtle);
  }
  .kb__comments { border-top: 1px solid var(--border); border-bottom: 0; }
  .kb__main { padding: 24px 18px 60px; }
  .setup-grid { grid-template-columns: minmax(0, 1fr); }
}

@media (max-width: 640px), (max-width: 900px) and (max-height: 480px) {
  .topbar { position: static; }
}

@media (max-width: 640px) {
  .topbar { padding: 8px 12px; }
  .topbar__inner--collapsible {
    flex-direction: column;
    align-items: stretch;
    gap: 8px 10px;
  }
  .topbar__inner--collapsible .topbar__bar {
    width: 100%;
    flex-wrap: nowrap;
  }
  .topbar__inner--collapsible .topbar__left {
    flex: 1 1 auto;
    min-width: 0;
  }
  .topbar__inner--collapsible .brand-group {
    flex-wrap: nowrap;
    max-width: 100%;
  }
  .topbar__inner--collapsible .brand--sub {
    flex: none;
    white-space: nowrap;
  }
  .topbar__inner--collapsible .topbar__toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .topbar__inner--collapsible .topbar__right {
    display: none;
    width: 100%;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--border);
  }
  .topbar__inner--collapsible.is-open .topbar__right {
    display: flex;
  }
  .topbar__inner--collapsible .topbar__right .nav-link,
  .topbar__inner--collapsible .topbar__right .topbar-form,
  .topbar__inner--collapsible .topbar__right .nav-link--btn,
  .topbar__inner--collapsible .topbar__right .toolkit-menu {
    width: 100%;
    justify-content: flex-start;
  }
  .topbar__inner--collapsible .topbar__right .toolkit-menu__list {
    position: static;
    margin-top: 6px;
    width: 100%;
    max-width: none;
  }
  .kb__nav { padding: 8px 12px; }
  .page-shell { padding: 18px 12px 52px; }
  .site-footer { flex-direction: column; align-items: stretch; }
  .dev-drawer { width: 100%; }
  .btn, .nav-link, .topbar__toggle, .tab, .kb__link, .kb__dgroup-head, .kb__dir-head, .kb__crumbs a, .brand, .input, .select, a.kb__group--link, .card__title a, .kb-ai-bar a, .kb-previews-bar a, a.pill, .dev-preview-link, .tool-link, .site-footer a, .dev-drawer__toggle, .dev-drawer__link, .toolkit-menu__toggle, .toolkit-menu__item {
    min-height: 44px;
  }
  .card__title a, .kb-ai-bar a, .kb-previews-bar a, .dev-preview-link, .tool-link, .site-footer a, a.kb__group--link, .dev-drawer__link, .kb__crumbs a {
    display: inline-flex;
    align-items: center;
  }
  a.tool-link, .tool-link { min-height: 44px; padding: 6px 12px; }
  .kb__add { min-height: 44px; padding: 10px 16px; }
  .skip-link:focus, .skip-link:focus-visible { min-height: 44px; }
  .kb__main { padding: 18px 14px 48px; }
  .prose h1 { font-size: 24px; }
  .prose h2 { font-size: 20px; }
  .prose { font-size: 16px; }
}

@media (pointer: coarse) {
  a.pill, a.tool-link, .tool-link, .dev-preview-link { min-height: 44px; padding: 6px 12px; }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
    scroll-behavior: auto !important;
  }
}
`
