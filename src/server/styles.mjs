// Minimal layout-only styles driven exclusively by Indium --in-* variables
// (supplied by /~design/indium.css or self-contained src/theme/fallback.css).
// Zero hardcoded hex color literals belong in this file.
export const SPEC_STYLES = `
:root,
html[data-indium-app="spec"] {
  --bg: var(--in-mat);
  --surface: var(--in-shell);
  --surface-alt: var(--in-panel);
  --surface-inset: var(--in-inset);
  --border: var(--in-hairline);
  --border-subtle: var(--in-rule-subtle);
  --border-strong: var(--in-control-border);
  --ink: var(--in-ink);
  --ink-prose: var(--in-prose);
  --muted: var(--in-muted);
  --warm-muted: var(--in-faint);
  --accent: var(--in-accent-tone);
  --accent-ink: var(--in-accent-on);
  --link: var(--in-select-ink);
  --focus-ring: var(--in-accent-tone);
  --in-ctrl-sm: 36px;
  --in-ctrl-md: 40px;
}

*, *::before, *::after { box-sizing: border-box; }

.in-input,
.in-select {
  display: block;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
}

a { color: var(--in-select-ink); }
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
  border-radius: var(--in-r-md);
  background: var(--in-submit-bg);
  color: var(--in-submit-ink);
  font: 600 13px var(--in-font-mono);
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
  color: var(--in-submit-ink);
  text-decoration: none;
  outline: 3px solid var(--focus-ring);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px var(--bg);
}
.skip-link:hover { color: var(--in-submit-ink); text-decoration: none; }

main[tabindex="-1"] {
  scroll-margin-top: 72px;
}
main[tabindex="-1"]:focus:not(:focus-visible) {
  outline: none;
  box-shadow: none;
}
main[tabindex="-1"]:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -4px;
  box-shadow: none;
  border-radius: var(--in-r-md);
}

/* Override overflow: hidden from indium.css so sticky topbar and KB rails work cleanly. */
.in-app-shell {
  overflow: clip;
  max-width: 1360px;
}

/* ── Topbar ──────────────────────────────────────────────────────────────── */
.topbar {
  position: sticky;
  top: 0;
  z-index: 40;
  width: 100%;
  padding: 10px 22px;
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
.topbar__left,
.topbar__right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  min-width: 0;
}
.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-height: 40px;
  min-width: 0;
  max-width: 100%;
  padding: 4px 2px;
  border-radius: var(--in-r-sm);
  color: var(--in-ink);
  font-family: var(--in-font-display);
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.015em;
  text-decoration: none;
}
.brand:hover,
.brand:focus-visible {
  color: var(--in-accent-text);
  text-decoration: none;
}
.brand__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.brand-group {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
}
.brand__sep {
  color: var(--in-muted);
  font-family: var(--in-font-mono);
  font-size: 13px;
  user-select: none;
}
.brand--sub {
  gap: 7px;
  color: var(--in-muted);
  font-family: var(--in-font-mono);
  font-size: 13px;
  font-weight: 500;
  padding: 4px 6px;
}
.brand--sub:hover,
.brand--sub:focus-visible {
  color: var(--in-ink);
}
.in-monogram--sm {
  width: 24px;
  height: 24px;
  font-size: 11px;
}
.in-monogram--sm:has(svg) {
  width: 24px;
  height: 24px;
}
.in-monogram--sm svg {
  width: 15px;
  height: 15px;
}
.in-monogram--neutral {
  background-color: var(--in-inset);
  color: var(--in-accent-text);
  font-family: var(--in-font-display);
  font-size: 13px;
  font-weight: 600;
  border: 0;
}

.nav-link {
  min-height: 36px;
  padding: 0 12px;
  font-size: 13px;
  text-decoration: none;
  white-space: nowrap;
}
.nav-link:hover,
.nav-link:focus-visible {
  text-decoration: none;
}
.nav-link--btn { cursor: pointer; }
.topbar-form { display: inline-flex; margin: 0; }
.topbar__toggle {
  display: none;
  flex: none;
  white-space: nowrap;
}
.topbar__toggle::after {
  content: "▾";
  margin-left: 4px;
  font-size: 11px;
  color: var(--in-muted);
}
.topbar__inner.is-open .topbar__toggle::after {
  content: "▴";
}

.toolkit-menu { position: relative; }
.toolkit-menu:not([open]) > :not(summary),
.dev-drawer:not([open]) > :not(summary) {
  display: none;
}
.toolkit-menu__toggle {
  list-style: none;
  user-select: none;
  gap: 6px;
}
.toolkit-menu__toggle::-webkit-details-marker { display: none; }
.toolkit-menu__toggle::after {
  content: "▾";
  font-size: 11px;
  color: var(--in-muted);
}
.toolkit-menu__list {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  z-index: 60;
  min-width: 180px;
  max-width: calc(100vw - 24px);
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  background-color: var(--in-raised);
  box-shadow: 0 8px 24px color-mix(in srgb, var(--in-inset) 65%, transparent);
}
.toolkit-menu__item {
  display: flex;
  align-items: center;
  min-height: 36px;
  padding: 0 12px;
  border-radius: var(--in-r-sm);
  color: var(--in-ink);
  font-size: 13px;
  text-decoration: none;
  white-space: nowrap;
}
.toolkit-menu__item:hover,
.toolkit-menu__item:focus-visible {
  background-color: var(--in-panel);
  color: var(--in-accent-text);
  text-decoration: none;
}

/* ── Shared Layout Containers ────────────────────────────────────────────── */
.page-shell {
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  flex: 1 1 auto;
}
.hero {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px 20px;
}
.hero__title {
  margin: 0;
  font-size: 26px;
  line-height: 1.2;
  overflow-wrap: anywhere;
}
.hero__sub {
  margin: 6px 0 0;
  font-size: 14px;
  max-width: 64ch;
}
.hero__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}
.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 4px;
}
.section-head h2 {
  margin: 0;
  font-size: 17px;
}
.search-box {
  width: 100%;
  max-width: 280px;
}

/* ── Fleet Cards & Per-App Icon Accents ──────────────────────────────────── */
.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
  gap: 16px;
}
.card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.card__identity {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.in-monogram svg {
  --ic-acc: var(--in-accent-tone);
}
.in-monogram[data-card-icon="dash"] svg { --ic-acc: var(--in-c-accent-dash, var(--in-accent-tone)); }
.in-monogram[data-card-icon="spec"] svg { --ic-acc: var(--in-c-accent-spec, var(--in-accent-tone)); }
.in-monogram[data-card-icon="design"] svg { --ic-acc: var(--in-c-accent-design, var(--in-accent-tone)); }
.in-monogram[data-card-icon="auth"] svg { --ic-acc: var(--in-c-accent-auth, var(--in-accent-tone)); }
.in-monogram[data-card-icon="audit"] svg { --ic-acc: var(--in-c-accent-audit, var(--in-accent-tone)); }
.in-monogram[data-card-icon="sims"] svg { --ic-acc: var(--in-c-accent-sims, var(--in-accent-tone)); }
.in-monogram[data-card-icon="zip"] svg { --ic-acc: var(--in-c-accent-zip, var(--in-accent-tone)); }

:root[data-indium-mode="light"] .in-monogram[data-card-icon="dash"] svg { --ic-acc: var(--in-c-light-accent-dash, var(--in-accent-tone)); }
:root[data-indium-mode="light"] .in-monogram[data-card-icon="spec"] svg { --ic-acc: var(--in-c-light-accent-spec, var(--in-accent-tone)); }
:root[data-indium-mode="light"] .in-monogram[data-card-icon="design"] svg { --ic-acc: var(--in-c-light-accent-design, var(--in-accent-tone)); }
:root[data-indium-mode="light"] .in-monogram[data-card-icon="auth"] svg { --ic-acc: var(--in-c-light-accent-auth, var(--in-accent-tone)); }
:root[data-indium-mode="light"] .in-monogram[data-card-icon="audit"] svg { --ic-acc: var(--in-c-light-accent-audit, var(--in-accent-tone)); }
:root[data-indium-mode="light"] .in-monogram[data-card-icon="sims"] svg { --ic-acc: var(--in-c-light-accent-sims, var(--in-accent-tone)); }
:root[data-indium-mode="light"] .in-monogram[data-card-icon="zip"] svg { --ic-acc: var(--in-c-light-accent-zip, var(--in-accent-tone)); }

@media (prefers-color-scheme: light) {
  :root[data-indium-mode="auto"] .in-monogram[data-card-icon="dash"] svg { --ic-acc: var(--in-c-light-accent-dash, var(--in-accent-tone)); }
  :root[data-indium-mode="auto"] .in-monogram[data-card-icon="spec"] svg { --ic-acc: var(--in-c-light-accent-spec, var(--in-accent-tone)); }
  :root[data-indium-mode="auto"] .in-monogram[data-card-icon="design"] svg { --ic-acc: var(--in-c-light-accent-design, var(--in-accent-tone)); }
  :root[data-indium-mode="auto"] .in-monogram[data-card-icon="auth"] svg { --ic-acc: var(--in-c-light-accent-auth, var(--in-accent-tone)); }
  :root[data-indium-mode="auto"] .in-monogram[data-card-icon="audit"] svg { --ic-acc: var(--in-c-light-accent-audit, var(--in-accent-tone)); }
  :root[data-indium-mode="auto"] .in-monogram[data-card-icon="sims"] svg { --ic-acc: var(--in-c-light-accent-sims, var(--in-accent-tone)); }
  :root[data-indium-mode="auto"] .in-monogram[data-card-icon="zip"] svg { --ic-acc: var(--in-c-light-accent-zip, var(--in-accent-tone)); }
}

.card__title {
  margin: 0;
  font-size: 17px;
  line-height: 1.25;
  overflow-wrap: anywhere;
}
.card__title a {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  color: var(--in-ink);
  text-decoration: none;
}
.card__title a:hover,
.card__title a:focus-visible {
  color: var(--in-select-ink);
  text-decoration: underline;
}
.card__desc {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.card__meta,
.card__tools,
.card__previews {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.card__tools,
.card__previews {
  gap: 8px;
}
.tool-link,
.dev-preview-link {
  min-height: 36px;
  padding: 0 10px;
  font-family: var(--in-font-mono);
  font-size: 12px;
  color: var(--in-select-ink);
  text-decoration: none;
}
.tool-link:hover,
.tool-link:focus-visible,
.dev-preview-link:hover,
.dev-preview-link:focus-visible {
  text-decoration: underline;
}
.tool-link__icon {
  font-size: 11px;
  line-height: 1;
}
.dev-preview-link {
  color: var(--in-ok-ink);
}
.card__links {
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px solid var(--in-rule-subtle);
}
.card__cta {
  width: 100%;
  min-height: 40px;
}
.empty-state {
  margin: 0;
}

/* ── Footer & Developer Drawer ───────────────────────────────────────────── */
.site-footer {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--in-rule-subtle);
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px 16px;
  color: var(--in-faint);
  font-family: var(--in-font-mono);
  font-size: 12px;
}
.site-footer__left {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.site-footer__brand {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
}
.site-footer a {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  padding: 4px 2px;
  border-radius: var(--in-r-xs);
}
.site-footer__drawers {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px 12px;
  margin-left: auto;
  max-width: 100%;
}
.dev-drawer { max-width: 100%; }
.dev-drawer__toggle {
  list-style: none;
  user-select: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  font-family: var(--in-font-mono);
  font-size: 12px;
}
.dev-drawer__toggle::-webkit-details-marker { display: none; }
.dev-drawer__toggle::after { content: "▸"; }
.dev-drawer[open] > .dev-drawer__toggle::after { content: "▾"; }
.dev-drawer__body {
  margin-top: 10px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.site-footer .dev-drawer {
  position: relative;
  flex: 0 0 auto;
}
.site-footer .dev-drawer[open] {
  z-index: 30;
}
.site-footer .dev-drawer[open]:focus-within {
  z-index: 31;
}
.site-footer .dev-drawer[open] > .dev-drawer__toggle {
  background-color: var(--in-raised);
  color: var(--in-ink);
}
.site-footer .dev-drawer > .dev-drawer__body {
  position: absolute;
  right: 0;
  bottom: calc(100% + 0.5rem);
  z-index: 30;
  margin-top: 0;
  padding: 14px 16px;
  width: max-content;
  min-width: 220px;
  max-width: min(420px, calc(100vw - 48px));
  max-height: min(60vh, 420px);
  overflow-y: auto;
  background-color: var(--in-panel);
  border: 1px solid var(--in-hairline);
  border-radius: var(--in-r-md);
  box-shadow: 0 10px 28px color-mix(in srgb, var(--in-inset) 70%, transparent);
}
:root[data-indium-mode="light"] .site-footer .dev-drawer > .dev-drawer__body {
  box-shadow: 0 10px 28px color-mix(in srgb, var(--in-ink) 12%, transparent);
}
.dev-drawer__group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dev-drawer__label {
  color: var(--in-faint);
  font-family: var(--in-font-mono);
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.dev-drawer__items,
.dev-drawer__project {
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
.dev-drawer__slug {
  min-width: 88px;
  color: var(--in-ink);
  font-family: var(--in-font-mono);
  font-size: 12px;
  font-weight: 600;
}
.dev-drawer__link {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  padding: 0 10px;
  border-radius: var(--in-r-sm);
  background-color: var(--in-inset);
  color: var(--in-select-ink);
  font-family: var(--in-font-mono);
  font-size: 12px;
  text-decoration: none;
}
.dev-drawer__link:hover,
.dev-drawer__link:focus-visible {
  background-color: var(--in-raised);
  text-decoration: underline;
}
.kb-dev-drawer {
  width: 100%;
  max-width: 760px;
  margin-top: 8px;
}

/* ── 3-Column KB Reader ──────────────────────────────────────────────────── */
.kb-shell {
  display: grid;
  grid-template-columns: 248px minmax(0, 1fr) 304px;
  gap: 20px;
  align-items: start;
  flex: 1 1 auto;
}
.kb__nav,
.kb__comments {
  position: sticky;
  top: 72px;
  align-self: start;
  max-height: calc(100dvh - 96px);
  overflow-y: auto;
  padding: 16px 14px 28px;
}
.kb__nav-bar { display: none; }
.kb__nav-toggle {
  width: 100%;
  justify-content: space-between;
  min-height: 44px;
  padding: 0 12px;
  background-color: var(--in-raised);
  color: var(--in-ink);
  border: 1px solid var(--in-control-border);
  font-family: var(--in-font-mono);
  font-size: 13px;
  text-align: left;
}
.kb__nav-toggle:hover {
  background-color: var(--in-panel);
  color: var(--in-ink);
}
.kb__nav.is-open .kb__nav-toggle {
  border-color: var(--in-accent-tone);
}
.kb__nav-toggle__label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex: 1 1 auto;
}
.kb__nav-toggle__title,
.kb__nav-toggle__sep,
.kb__nav-toggle__meta { flex: none; }
.kb__nav-toggle__current {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--in-muted);
  font-weight: 500;
}
.kb__nav-toggle__meta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.kb__nav-toggle__sep,
.kb__nav-toggle__chev { color: var(--in-muted); }
.kb__nav-toggle__chev::before { content: "▸"; }
.kb__nav.is-open .kb__nav-toggle__chev::before { content: "▾"; }

.kb__filter { margin-bottom: 12px; }
.kb__tree { gap: 8px; }
.kb__group {
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: var(--in-font-mono);
  font-size: 11px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.kb__group-n {
  margin-left: auto;
  color: var(--in-muted);
}
.kb__dgroup,
.kb__dir {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.kb__dgroup:not([open]) > :not(summary),
.kb__dir:not([open]) > :not(summary) {
  display: none;
}
.kb__dgroup-head,
.kb__dir-head {
  cursor: pointer;
  list-style: none;
  user-select: none;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 0 8px;
  border-radius: var(--in-r-xs);
  color: var(--in-muted);
}
.kb__dgroup-head:hover,
.kb__dir-head:hover {
  background-color: var(--in-raised);
  color: var(--in-ink);
}
.kb__dgroup-head::-webkit-details-marker,
.kb__dir-head::-webkit-details-marker { display: none; }
.kb__dgroup-head::before,
.kb__dir-head::before {
  content: "▸";
  font-size: 10px;
  color: var(--in-faint);
}
.kb__dgroup[open] > .kb__dgroup-head::before,
.kb__dir[open] > .kb__dir-head::before { content: "▾"; }
.kb__dir-head {
  padding-left: calc(8px + var(--d, 0) * 12px);
  font-family: var(--in-font-mono);
  font-size: 12.5px;
  font-weight: 600;
  color: var(--in-ink);
  text-transform: none;
  letter-spacing: 0;
}
.kb__dir-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.kb__link {
  min-height: 36px;
  padding: 0 10px;
  font-size: 13px;
}
.kb__link span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.kb__link--guide {
  padding-left: calc(10px + var(--d, 0) * 12px);
  font-size: 12.5px;
}
.kb__link--index { font-style: italic; }
.kb__link--adr {
  font-family: var(--in-font-mono);
  font-size: 12px;
}
.kb__badge {
  flex: none;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  justify-content: center;
  font-family: var(--in-font-mono);
  font-size: 11px;
  font-weight: 600;
}
.kb__nav-item[hidden] { display: none; }

/* ── Main Document Column & Prose ────────────────────────────────────────── */
.kb__main {
  min-width: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}
.kb__crumbs {
  width: 100%;
  max-width: 760px;
}
.kb__crumbs a {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  padding: 0 6px;
  border-radius: var(--in-r-xs);
  color: var(--in-select-ink);
  text-decoration: none;
}
.kb__crumbs a:hover { text-decoration: underline; }
.kb__crumb-sep { color: var(--in-faint); }

.kb-previews-bar {
  width: 100%;
  max-width: 760px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-family: var(--in-font-mono);
  font-size: 12px;
  color: var(--in-muted);
}

.kb__content {
  width: 100%;
  max-width: 760px;
  min-width: 0;
}
.prose {
  font-family: var(--in-font-ui);
  font-size: 15px;
  line-height: 1.65;
  color: var(--in-prose);
  overflow-wrap: anywhere;
}
.prose h1 {
  font-family: var(--in-font-display);
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.2;
  margin: 0 0 12px;
  color: var(--in-ink);
}
.prose h2 {
  display: block;
  font-family: var(--in-font-display);
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.015em;
  line-height: 1.3;
  margin: 26px 0 8px;
  padding-top: 14px;
  border-top: 1px solid var(--in-rule-subtle);
  color: var(--in-ink);
}
.prose h2::before {
  content: none;
}
.prose h3 {
  font-family: var(--in-font-display);
  font-size: 16.5px;
  font-weight: 600;
  line-height: 1.35;
  margin: 18px 0 6px;
  color: var(--in-ink);
}
.prose h4,
.prose h5,
.prose h6 {
  font-family: var(--in-font-mono);
  font-size: 13.5px;
  margin: 14px 0 4px;
  color: var(--in-faint);
}
.prose a {
  color: var(--in-select-ink);
  text-decoration: underline;
  text-underline-offset: 3px;
  border-radius: var(--in-r-xs);
}
.prose p,
.prose li {
  margin: 0 0 10px;
}
.prose ul,
.prose ol {
  margin: 0 0 10px;
  padding-left: 22px;
}
.prose ul.kb-tasks {
  list-style: none;
  padding-left: 4px;
}
.kb-task {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: var(--in-r-xs);
  font-family: var(--in-font-mono);
  font-size: 11px;
  font-weight: 600;
  margin-right: 4px;
}
.kb-task--done {
  background-color: var(--in-ok-bg);
  color: var(--in-ok-ink);
}
.kb-task--todo {
  background-color: var(--in-inset);
  color: var(--in-muted);
}
.prose code {
  font-family: var(--in-font-mono);
  font-size: 13px;
  background-color: var(--in-inset);
  color: var(--in-ink);
  border: 0;
  padding: 1px 5px;
  border-radius: var(--in-r-xs);
  overflow-wrap: anywhere;
}
.prose a code {
  color: inherit;
}
.prose pre {
  margin: 8px 0 14px;
  padding: 14px 16px;
  background-color: var(--in-inset);
  border: 0;
  border-radius: var(--in-r-md);
  overflow-x: auto;
  max-width: 100%;
}
.prose pre code {
  background: none;
  padding: 0;
  font-size: 12.5px;
  line-height: 1.5;
  overflow-wrap: normal;
}
.prose blockquote {
  margin: 0 0 12px;
  padding: 10px 14px;
  border: 0;
  border-left: 2px solid var(--in-accent-tone);
  background-color: color-mix(in srgb, var(--in-accent-tone) var(--in-callout-mix, 8%), var(--in-inset));
  border-radius: 0 var(--in-r-xs) var(--in-r-xs) 0;
  color: var(--in-prose);
}
.prose blockquote p:last-child { margin-bottom: 0; }

/* Tier 1 Quiet Horizontal-Only Tables */
.kb-table-wrap {
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  margin: 4px 0 14px;
  border: 0;
}
.prose table {
  border-collapse: collapse;
  width: 100%;
  font-family: var(--in-font-ui);
  font-size: 13.5px;
  overflow-wrap: normal;
  border: 0;
}
.prose th,
.prose td {
  border: 0;
  border-bottom: 1px solid var(--in-rule-subtle);
  padding: 10px 12px;
  text-align: left;
  vertical-align: top;
  background: transparent;
}
.prose th {
  font-weight: 500;
  color: var(--in-muted);
}
.prose tbody tr:last-child td {
  border-bottom: 0;
}
.prose th code,
.prose td code {
  white-space: nowrap;
  overflow-wrap: normal;
}
.prose hr {
  border-right: 0;
  border-bottom: 0;
  border-left: 0;
  border-top: 1px solid var(--in-rule-subtle);
  margin: 22px 0;
}
.prose img {
  max-width: 100%;
  height: auto;
  border-radius: var(--in-r-sm);
}

.kb-figure {
  margin: 18px 0;
  padding: 12px;
  background-color: var(--in-inset);
  border: 0;
  border-radius: var(--in-r-md);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.kb-figure img {
  width: 100%;
  height: auto;
  display: block;
  border: 0;
  border-radius: var(--in-r-sm);
  background-color: var(--in-panel);
}
.kb-figure figcaption {
  font-family: var(--in-font-mono);
  font-size: 12px;
  color: var(--in-muted);
  line-height: 1.45;
  text-align: center;
  padding: 0 6px;
}
.kb-shot-pending {
  aspect-ratio: 16 / 10;
  border: 0;
  border-radius: var(--in-r-sm);
  background-color: var(--in-panel);
  background-image: var(--in-hatch);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 16px;
}
.kb-shot-pending__tag {
  font-family: var(--in-font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--in-warn-ink);
  background-color: var(--in-warn-bg);
  padding: 4px 10px;
  border-radius: var(--in-r-xs);
}
.kb-shot-pending__name {
  font-family: var(--in-font-mono);
  font-size: 12px;
  color: var(--in-muted);
  overflow-wrap: anywhere;
}

.kb-src {
  margin: 28px 0 4px;
  padding-top: 14px;
  border-top: 1px solid var(--in-rule-subtle);
  font-family: var(--in-font-mono);
}
.kb-src__head {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--in-faint);
  margin-bottom: 8px;
}
.kb-src__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.kb-src__list li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px 14px;
  padding: 3px 0;
  margin: 0;
}
.kb-src__file {
  font-size: 12px;
  color: var(--in-ink);
  background: none;
  padding: 0;
}
.kb-src__stamp {
  font-size: 11.5px;
  color: var(--in-muted);
  white-space: nowrap;
}
.kb-src__stamp--warn {
  color: var(--in-warn-ink);
  background-color: var(--in-warn-bg);
  padding: 1px 6px;
  border-radius: var(--in-r-xs);
}

mark.kb-hl {
  background-color: var(--in-select-bg);
  color: var(--in-ink);
  border-bottom: 2px solid var(--in-accent-tone);
  border-radius: 2px;
  padding: 0 2px;
  cursor: pointer;
}
mark.kb-hl--flash {
  background-color: color-mix(in srgb, var(--in-accent-tone) 32%, var(--in-panel));
  color: var(--in-ink);
}

/* ── Comments Rail ───────────────────────────────────────────────────────── */
.kb__comments-head {
  color: var(--in-ink);
  font-family: var(--in-font-mono);
  font-size: 13px;
  font-weight: 600;
}
.kb__comments-hint {
  margin: 0;
  font-size: 12px;
}
.kb__comments-empty {
  margin: 0;
  font-size: 13px;
}
.kb__page-note-btn {
  width: 100%;
  min-height: 40px;
}
.kb__comment--resolved {
  opacity: 0.85;
}
.kb__comment--detached {
  border-left: 2px solid var(--in-warn-ink);
}
.kb__detached-chip {
  font-family: var(--in-font-mono);
  font-size: 11px;
}
.kb__dash-status {
  margin: 0;
  font-size: 11.5px;
}
.kb__comment-quote {
  margin: 0;
  font-size: 12px;
  max-height: 4.5em;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.kb__comment-body {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--in-ink);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.kb__comment-actions {
  margin-top: 2px;
}
.kb__add {
  position: absolute;
  transform: translate(-50%, 0);
  z-index: 80;
  min-height: 36px;
}
.kb__add[hidden] { display: none; }
.kb__composer {
  position: absolute;
  z-index: 90;
  width: 320px;
  max-width: calc(100vw - 24px);
}
.kb__composer--inline {
  position: static;
  width: 100%;
  max-width: none;
}
.kb__composer-quote {
  margin: 0;
  max-height: 4em;
  overflow: hidden;
  font-size: 12px;
}
.kb__composer-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.kb__composer-ctx {
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ── Setup Wizard ────────────────────────────────────────────────────────── */
.setup-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
  gap: 18px;
  align-items: start;
}
.panel h2 {
  margin: 0 0 12px;
  font-size: 16.5px;
}
.panel h3 {
  margin: 14px 0 6px;
  font-family: var(--in-font-mono);
  font-size: 13px;
  color: var(--in-faint);
}
.field { margin-bottom: 12px; min-width: 0; }
.field label {
  display: block;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--in-ink);
  margin-bottom: 6px;
}
.field__hint {
  display: block;
  font-size: 12px;
  margin-top: 6px;
}
.repo-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 88px;
}
.repo-list .in-empty {
  min-height: 88px;
  justify-content: center;
}
.repo-item {
  width: 100%;
  min-height: 48px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  gap: 6px;
  text-align: left;
  white-space: normal;
}
.repo-item__top {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  font-family: var(--in-font-mono);
  font-size: 13.5px;
  font-weight: 600;
}
.repo-item__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.tool-option {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 10px 12px;
  border-radius: var(--in-r-sm);
  background-color: var(--in-inset);
  margin-bottom: 8px;
  cursor: pointer;
}
.tool-option:has(input:focus-visible) {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.tool-option input[type="checkbox"] {
  width: 24px;
  height: 24px;
  margin-top: 2px;
  flex: none;
}
.tool-option__title {
  font-family: var(--in-font-mono);
  font-size: 13px;
  font-weight: 600;
  color: var(--in-ink);
}
.tool-option__desc {
  font-size: 12.5px;
  color: var(--in-muted);
}
.code-block {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 0;
}
.result-box {
  margin-top: 16px;
  background-color: var(--in-inset);
}
.result-box--warn {
  border-left: 2px solid var(--in-warn-ink);
}
.result-box--bad {
  border-left: 2px solid var(--in-danger-ink);
  color: var(--in-danger-ink);
}

/* ── Base Spec View / Editor ─────────────────────────────────────────────── */
.base-head { align-items: flex-end; }
.base-actions { align-items: center; }
.base-doc {
  max-width: 760px;
  margin: 0 auto;
}
.base-doc h2:first-child {
  margin-top: 0;
  padding-top: 0;
  border-top: 0;
}
.base-editor {
  min-height: 440px;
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
  font-family: var(--in-font-mono);
  font-size: 12px;
  color: var(--in-muted);
}
.base-feedback--ok {
  color: var(--in-ok-ink);
  background-color: var(--in-ok-bg);
  padding: 4px 10px;
  border-radius: var(--in-r-xs);
}
.base-feedback--bad {
  color: var(--in-danger-ink);
  background-color: var(--in-danger-bg);
  padding: 4px 10px;
  border-radius: var(--in-r-xs);
}

.auth-card {
  max-width: 520px;
  margin: 36px auto;
}
.auth-card--center {
  text-align: center;
}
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
  .kb-shell {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
  .kb__nav,
  .kb__comments {
    position: relative;
    top: auto;
    max-height: none;
    overflow: visible;
  }
  .in-shell .in-panel.kb__nav,
  .in-app-shell .in-panel.kb__nav,
  .in-body .in-panel.kb__nav,
  .kb__nav {
    padding: 0;
    background-color: transparent;
  }
  .kb__nav-bar { display: block; }
  .kb__nav-panel { display: none; }
  .kb__nav.is-open .kb__nav-panel {
    display: block;
    margin-top: 8px;
    padding: 12px;
    background-color: var(--in-panel);
    border-radius: var(--in-r-md);
  }
  .setup-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 640px), (max-width: 900px) and (max-height: 480px) {
  .topbar { position: static; }
}

@media (max-width: 640px) {
  body.in-app { padding: 8px; }
  .topbar { padding: 8px 12px; }
  .topbar__inner--collapsible {
    position: relative;
    z-index: 50;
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
  .topbar__inner--collapsible.is-open .topbar__toggle {
    border-color: var(--in-accent-tone);
  }
  .topbar__inner--collapsible .topbar__right {
    display: none;
    width: 100%;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--in-rule-subtle);
  }
  .topbar__inner--collapsible.is-open .topbar__right {
    display: flex;
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    left: auto;
    width: min(240px, 100%);
    z-index: 60;
    padding: 6px;
    gap: 2px;
    background-color: var(--in-raised);
    border: 1px solid var(--in-control-border);
    border-radius: var(--in-r-md);
    box-shadow: 0 10px 28px color-mix(in srgb, var(--in-inset) 78%, transparent);
  }
  .topbar__inner--collapsible .topbar__right .nav-link,
  .topbar__inner--collapsible .topbar__right .topbar-form,
  .topbar__inner--collapsible .topbar__right .nav-link--btn,
  .topbar__inner--collapsible .topbar__right .toolkit-menu,
  .topbar__inner--collapsible .topbar__right .in-fleet-feedback-btn {
    width: 100%;
    justify-content: flex-start;
  }
  .topbar__inner--collapsible.is-open .topbar__right .nav-link,
  .topbar__inner--collapsible.is-open .topbar__right .in-fleet-feedback-btn {
    color: var(--in-ink);
  }
  .topbar__inner--collapsible.is-open .topbar__right .nav-link:hover,
  .topbar__inner--collapsible.is-open .topbar__right .nav-link:focus-visible,
  .topbar__inner--collapsible.is-open .topbar__right .in-fleet-feedback-btn:hover,
  .topbar__inner--collapsible.is-open .topbar__right .in-fleet-feedback-btn:focus-visible {
    background-color: var(--in-panel);
    color: var(--in-ink);
  }
  .topbar__inner--collapsible .topbar__right .toolkit-menu__list {
    position: relative;
    top: auto;
    right: auto;
    margin-top: 4px;
    width: 100%;
    max-width: none;
    background-color: var(--in-inset);
    box-shadow: none;
  }
  .in-body {
    padding: 12px 10px;
    gap: 14px;
  }
  .in-body.kb-shell {
    padding: 10px;
    gap: 10px;
  }
  .in-shell .in-panel,
  .in-app-shell .in-panel,
  .in-body .in-panel {
    padding: 14px 12px;
  }
  .site-footer {
    flex-direction: column;
    align-items: stretch;
  }
  .site-footer__drawers {
    flex-direction: column;
    align-items: stretch;
    margin-left: 0;
    width: 100%;
  }
  .dev-drawer { width: 100%; }
  .site-footer .dev-drawer {
    flex: 1 1 auto;
  }
  .site-footer .dev-drawer > .dev-drawer__body {
    position: static;
    right: auto;
    bottom: auto;
    z-index: auto;
    width: 100%;
    min-width: 0;
    max-width: none;
    max-height: none;
    overflow-y: visible;
    margin-top: 8px;
    border: 0;
    box-shadow: none;
  }
  .search-box { max-width: none; }
  .in-btn,
  .in-nav-item,
  .in-tab,
  .in-input,
  .in-select,
  .in-tree-link,
  .nav-link,
  .topbar__toggle,
  .kb__link,
  .kb__dgroup-head,
  .kb__dir-head,
  .kb__crumbs a,
  .brand,
  .card__title a,
  .kb-previews-bar a,
  .dev-preview-link,
  .tool-link,
  .site-footer a,
  .dev-drawer__toggle,
  .dev-drawer__link,
  .toolkit-menu__toggle,
  .toolkit-menu__item,
  .kb__add,
  .skip-link:focus,
  .skip-link:focus-visible {
    min-height: 44px;
  }
  .prose h1 { font-size: 23px; }
  .prose h2 { font-size: 18px; }
  .prose { font-size: 15px; }
}

@media (pointer: coarse) {
  .in-btn,
  .in-nav-item,
  .in-tab,
  .in-input,
  .in-select,
  .in-tree-link,
  .nav-link,
  .topbar__toggle,
  .kb__link,
  .kb__dgroup-head,
  .kb__dir-head,
  .kb__crumbs a,
  .brand,
  .card__title a,
  .kb-previews-bar a,
  .dev-preview-link,
  .tool-link,
  .site-footer a,
  .dev-drawer__toggle,
  .dev-drawer__link,
  .toolkit-menu__toggle,
  .toolkit-menu__item,
  .kb__add {
    min-height: 44px;
  }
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
