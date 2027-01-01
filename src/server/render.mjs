// Zero hardcoded hex colors allowed in this file.
// All styling comes from Indium (/~design/indium.css + /~design/tokens.css + /~design/indium.js),
// or self-contained src/theme/fallback.css when /~design is absent on the host.
import { SPEC_ROOT } from "../core/env.mjs"
import { docHref, formatDocLabel, formatNavLabel } from "../core/kb.mjs"
import { escapeAttr, escapeHtml } from "../core/markdown.mjs"
import { resolveProjectToolLinks } from "../core/tools.mjs"
import {
  getLoadedFleetIcons,
  isExcludedFromFleetIcons,
  loadFallbackTheme,
  resolveProjectFaviconSlug,
} from "../theme/palette.mjs"
import {
  BASE_SPEC_CLIENT_JS,
  FLEET_FILTER_JS,
  FOOTER_DRAWERS_CLIENT_JS,
  KB_CLIENT_JS,
  MODE_TOGGLE_CLIENT_JS,
  SETUP_CLIENT_JS,
  TOPBAR_CLIENT_JS,
} from "./client.mjs"
import { SPEC_STYLES } from "./styles.mjs"

function normalizeMode(mode) {
  const clean = String(mode || "dark").trim().toLowerCase()
  if (clean === "light" || clean === "auto") return clean
  return "dark"
}

function isPersonalFleetSlug(
  slug,
  ownership = "personal",
  { allowFleetIcons = true, specRoot = SPEC_ROOT, repoRoot = null } = {}
) {
  if (!allowFleetIcons) return false
  const clean = String(slug || "").trim().toLowerCase()
  if (!clean || clean === "manimator" || ownership === "hackclub") return false
  const icons = getLoadedFleetIcons(specRoot, { repoRoot })
  return Boolean(icons.available && icons.getFleetIcon(clean))
}

function renderMonogramHtml({
  slug = null,
  ownership = "personal",
  fallbackLabel = "S",
  className = "",
  size = 18,
  allowFleetIcons = true,
  specRoot = SPEC_ROOT,
  repoRoot = null,
} = {}) {
  const cls = ["in-monogram", className].filter(Boolean).join(" ")
  if (isPersonalFleetSlug(slug, ownership, { allowFleetIcons, specRoot, repoRoot })) {
    const clean = String(slug).trim().toLowerCase()
    const svg = getLoadedFleetIcons(specRoot, { repoRoot }).renderFleetIconSvg(clean, { size })
    if (svg) {
      return `<span class="${escapeAttr(cls)}" data-card-icon="${escapeAttr(clean)}" aria-hidden="true">${svg}</span>`
    }
  }
  const initial = String(fallbackLabel || slug || "S").trim().slice(0, 1).toUpperCase() || "S"
  const monoAttr = slug ? ` data-card-monogram="${escapeAttr(String(slug).trim().toLowerCase())}"` : ""
  return `<span class="${escapeAttr(`${cls} in-monogram--neutral`)}"${monoAttr} aria-hidden="true">${escapeHtml(initial)}</span>`
}

function renderShell({
  title,
  body,
  theme,
  script = "",
  footerScripts = "",
  mode = "dark",
  designAssetsBase = "/~design",
  faviconHref = undefined,
  specRoot = SPEC_ROOT,
}) {
  const safeMode = normalizeMode(mode)
  const colorSchemeMeta = safeMode === "light" ? "light" : safeMode === "auto" ? "dark light" : "dark"
  const cleanBase = designAssetsBase ? String(designAssetsBase).replace(/\/+$/, "") : null
  const resolvedFaviconHref =
    faviconHref !== undefined
      ? (faviconHref || null)
      : cleanBase
        ? `${cleanBase}/icons/spec-favicon.svg${safeMode === "light" ? "?mode=light" : ""}`
        : getLoadedFleetIcons(specRoot).available
          ? `/favicon.svg${safeMode === "light" ? "?mode=light" : ""}`
          : null
  const linkParts = []
  if (resolvedFaviconHref) {
    linkParts.push(`<link rel="icon" type="image/svg+xml" href="${escapeAttr(resolvedFaviconHref)}">`)
  }
  if (cleanBase) {
    linkParts.push(
      `<link rel="preload" as="font" type="font/woff2" href="${escapeAttr(`${cleanBase}/fonts/inter/f0.woff2`)}" crossorigin>`,
      `<link rel="preload" as="font" type="font/woff2" href="${escapeAttr(`${cleanBase}/fonts/inter/f1.woff2`)}" crossorigin>`,
      `<link rel="preload" as="font" type="font/woff2" href="${escapeAttr(`${cleanBase}/fonts/inter/f2.woff2`)}" crossorigin>`,
      `<link rel="preload" as="font" type="font/woff2" href="${escapeAttr(`${cleanBase}/fonts/inter/f3.woff2`)}" crossorigin>`,
      `<link rel="preload" as="font" type="font/woff2" href="${escapeAttr(`${cleanBase}/fonts/schibsted-grotesk/f2.woff2`)}" crossorigin>`,
      `<link rel="preload" as="font" type="font/woff2" href="${escapeAttr(`${cleanBase}/fonts/jetbrains-mono/f0.woff2`)}" crossorigin>`,
      `<link rel="stylesheet" href="${escapeAttr(`${cleanBase}/tokens.css`)}">`,
      `<link rel="stylesheet" href="${escapeAttr(`${cleanBase}/indium.css`)}">`
    )
  }
  const headLinks = linkParts.join("\n  ")
  const fallbackCss = cleanBase ? "" : `${loadFallbackTheme(specRoot).cssRaw.trim()}\n`
  const scripts = [
    body.includes("data-nav-toggle") ? TOPBAR_CLIENT_JS : "",
    body.includes("data-indium-mode-toggle") ? MODE_TOGGLE_CLIENT_JS : "",
    body.includes("site-footer") && body.includes("dev-drawer") ? FOOTER_DRAWERS_CLIENT_JS : "",
    script,
  ].filter(Boolean).join("\n")
  const scriptTag = scripts ? `<script>${scripts}</script>` : ""
  const indiumScript = cleanBase
    ? `<script type="module" src="${escapeAttr(`${cleanBase}/indium.js`)}"></script>`
    : ""
  const extraScriptParts = [indiumScript, footerScripts].filter(Boolean)
  const extraScripts = extraScriptParts.length ? `\n  ${extraScriptParts.join("\n  ")}` : ""
  return `<!DOCTYPE html>
<html lang="en" data-indium-app="spec" data-indium-mode="${escapeAttr(safeMode)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="${escapeAttr(colorSchemeMeta)}">
  <title>${escapeHtml(title)}</title>
  ${headLinks ? `${headLinks}\n  ` : ""}<style>${fallbackCss}${SPEC_STYLES}</style>
  <noscript><style>.topbar__inner--collapsible .topbar__right{display:flex!important}.topbar__toggle{display:none!important}</style></noscript>
</head>
<body class="in-app">
  <a class="skip-link" href="#main">Skip to main content</a>
  <div class="in-app-shell in-shell">
    ${body}
  </div>
  ${scriptTag}${extraScripts}
</body>
</html>
`
}

function normalizeAppHref(raw) {
  if (raw === null || raw === false || raw === undefined) return null
  const s = String(raw).trim()
  if (!s || /[\r\n]/.test(s)) return null
  if (s.startsWith("/")) {
    if (s.startsWith("//")) return null
    return s
  }
  try {
    const u = new URL(s)
    if (u.protocol === "http:" || u.protocol === "https:") return u.href
  } catch {}
  return null
}

function formatKbPageTitle(doc, project) {
  const docTitle = String(doc?.title || "").trim()
  const projName = String(project?.name || project?.slug || "").trim()
  const isSelfApp = projName.toLowerCase() === "spec"
  if (!docTitle) return isSelfApp ? "spec" : `${projName} · spec`
  if (isSelfApp) {
    return /^spec(?:\s*[—–\-·:]|$)/i.test(docTitle) ? docTitle : `${docTitle} · spec`
  }
  const escapedProj = projName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  if (new RegExp(`^${escapedProj}(?:\\s*[—–\\-·:]|\\s+knowledgebase\\b|$)`, "i").test(docTitle)) {
    return `${docTitle} · spec`
  }
  return `${docTitle} · ${projName} · spec`
}

function renderSpecFeedbackButton(canFeedback = false) {
  if (!canFeedback) return ""
  return `<button type="button" class="in-btn in-btn--ghost in-btn--sm in-fleet-feedback-btn" data-open-feedback data-feedback-app="spec" aria-haspopup="dialog" aria-expanded="false" title="Send feedback (Ctrl+Shift+D / Option+Shift+D)">Feedback</button>`
}

function renderSpecDashWidget(canFeedback = false) {
  if (!canFeedback) return ""
  return `<script type="module" src="/~dash/widget.js" data-dash-app="spec" data-dash-base="/~dash"></script>`
}

function renderTopbar({
  brandHref = "/",
  brandLabel = "spec",
  brandSlug = "spec",
  brandOwnership = "personal",
  brandTrail = null,
  centralMode = true,
  rightLinks = [],
  toolkitLinks = [],
  showSignOut = false,
  canFeedback = false,
  allowFleetIcons = true,
  specRoot = SPEC_ROOT,
  repoRoot = null,
}) {
  const linksHtml = rightLinks
    .map(l => {
      const cls = `in-nav-item nav-link${l.active ? " is-active" : ""}`
      const cur = l.active ? ' aria-current="page"' : ""
      return `<a class="${cls}"${cur} href="${escapeAttr(l.href)}">${escapeHtml(l.label)}</a>`
    })
    .join("")
  const toolkitMenuHtml =
    centralMode && Array.isArray(toolkitLinks) && toolkitLinks.length > 0
      ? `<details class="toolkit-menu"><summary class="in-nav-item nav-link toolkit-menu__toggle">Tools</summary><div class="in-panel toolkit-menu__list">${toolkitLinks
          .map(
            l =>
              `<a class="toolkit-menu__item" href="${escapeAttr(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label)} ↗</a>`
          )
          .join("")}</div></details>`
      : ""
  const feedbackHtml = centralMode ? renderSpecFeedbackButton(canFeedback) : ""
  const signOutHtml = showSignOut
    ? `<form class="topbar-form" method="post" action="/~auth/logout"><button type="submit" class="in-btn in-btn--ghost in-btn--sm nav-link nav-link--btn">Sign out</button></form>`
    : ""
  const navAria = centralMode ? "Primary navigation" : "Knowledgebase navigation"
  const navContent = `${linksHtml}${toolkitMenuHtml}${feedbackHtml}${signOutHtml}`
  const navHtml = navContent
    ? `\n    <nav id="topbar-nav" class="in-nav topbar__right" aria-label="${navAria}">${navContent}</nav>`
    : ""
  const effectiveAllowIcons = centralMode ? true : allowFleetIcons
  const monogramHtml = renderMonogramHtml({
    slug: centralMode ? "spec" : brandSlug,
    ownership: centralMode ? "personal" : brandOwnership,
    fallbackLabel: brandLabel,
    allowFleetIcons: effectiveAllowIcons,
    specRoot,
    repoRoot,
  })
  const trailInnerHtml = brandTrail?.slug
    ? `${renderMonogramHtml({
        slug: brandTrail.slug,
        ownership: brandTrail.ownership || "personal",
        fallbackLabel: brandTrail.label,
        className: "in-monogram--sm",
        size: 15,
        allowFleetIcons: effectiveAllowIcons,
        specRoot,
        repoRoot,
      })}<span class="brand__label">${escapeHtml(brandTrail.label)}</span>`
    : escapeHtml(brandTrail?.label || "")
  const brandHtml = brandTrail?.label
    ? `<div class="brand-group"><a class="brand in-brand" href="${escapeAttr(brandHref)}">${monogramHtml}<span class="brand__label">${escapeHtml(brandLabel)}</span></a><span class="brand__sep" aria-hidden="true">${escapeHtml(brandTrail.sep || "·")}</span>${
        brandTrail.href
          ? `<a class="brand brand--sub" href="${escapeAttr(brandTrail.href)}">${trailInnerHtml}</a>`
          : `<span class="brand brand--sub">${trailInnerHtml}</span>`
      }</div>`
    : `<a class="brand in-brand" href="${escapeAttr(brandHref)}">${monogramHtml}<span class="brand__label">${escapeHtml(brandLabel)}</span></a>`
  const collapsible = rightLinks.length + (toolkitMenuHtml ? 1 : 0) + (feedbackHtml ? 1 : 0) + (showSignOut ? 1 : 0) > 1
  const toggleHtml = collapsible
    ? `<button type="button" class="in-btn in-btn--sm topbar__toggle" aria-expanded="false" aria-controls="topbar-nav" data-nav-toggle>Menu</button>`
    : ""
  return `<header class="topbar in-topbar">
  <div class="topbar__inner${collapsible ? " topbar__inner--collapsible" : ""}" data-topbar>
    <div class="topbar__bar">
      <div class="topbar__left">
        ${brandHtml}
      </div>
      ${toggleHtml}
    </div>${navHtml}
  </div>
</header>`
}

function renderModeToggleButton(mode = "dark") {
  const safeMode = normalizeMode(mode)
  const label = safeMode === "light" ? "Dark mode" : "Light mode"
  return `<button type="button" class="in-btn in-btn--ghost in-btn--sm" data-indium-mode-toggle aria-pressed="${safeMode === "light" ? "true" : "false"}">${label}</button>`
}

function countTreeDocs(nodes = []) {
  let total = 0
  for (const n of nodes) {
    if (n.kind === "dir") {
      if (n.indexDoc) total += 1
      total += countTreeDocs(n.children || [])
    } else {
      total += 1
    }
  }
  return total
}

function renderTreeNode(node, { currentPath, openCounts, basePath, depth = 0 }) {
  if (node.kind === "dir") {
    const inside =
      currentPath === node.indexDoc || currentPath.startsWith(`${node.path}/`)
    const openAttr = inside ? ' open data-default-open="true"' : ""
    const indexHtml = node.indexDoc
      ? (() => {
          const isCur = currentPath === node.indexDoc
          const count = openCounts[node.indexDoc] || 0
          const badge = count > 0 ? `<span class="in-badge in-badge--warn kb__badge">${count}</span>` : ""
          const curAttr = isCur ? ' aria-current="page"' : ""
          return `<div class="kb__nav-item"><a class="in-tree-link kb__link kb__link--guide kb__link--index${isCur ? " is-active is-current" : ""}"${curAttr} href="${escapeAttr(docHref(basePath, node.indexDoc))}" style="--d:${depth + 1}"><span>Overview</span>${badge}</a></div>`
        })()
      : ""
    const kids = node.children
      .map(ch => renderTreeNode(ch, { currentPath, openCounts, basePath, depth: depth + 1 }))
      .join("")
    return `<details class="in-tree-group kb__dir"${openAttr}>
      <summary class="kb__dir-head" style="--d:${depth}"><span class="kb__dir-name">${escapeHtml(formatNavLabel(node.name))}</span></summary>
      ${indexHtml}${kids}
    </details>`
  }
  const isCur = currentPath === node.docPath
  const count = openCounts[node.docPath] || 0
  const badge = count > 0 ? `<span class="in-badge in-badge--warn kb__badge">${count}</span>` : ""
  const curAttr = isCur ? ' aria-current="page"' : ""
  return `<div class="kb__nav-item"><a class="in-tree-link kb__link kb__link--guide${isCur ? " is-active is-current" : ""}"${curAttr} href="${escapeAttr(docHref(basePath, node.docPath))}" style="--d:${depth}"><span>${escapeHtml(formatDocLabel(node.name))}</span>${badge}</a></div>`
}

export function renderFleetHtml({
  projects = [],
  theme,
  cfStatus = null,
  auth = null,
  toolkitLinks = [],
  version = "0.1.0",
  mode = "dark",
  designAssetsBase = "/~design",
  specRoot = SPEC_ROOT,
}) {
  const rightLinks = [
    { href: "/base", label: "Base spec" },
    { href: "/setup", label: "+ Setup" },
  ]
  const usedCardTitleIds = new Set()
  const cardsHtml = projects.length
    ? projects
        .map((p, idx) => {
          const base = `/${encodeURIComponent(p.slug)}/`
          const rawIdSlug =
            String(p.slug || "project")
              .toLowerCase()
              .replace(/[^a-z0-9_-]+/g, "-")
              .replace(/^-+|-+$/g, "") || "project"
          let cardTitleId = `project-card-title-${rawIdSlug}`
          if (usedCardTitleIds.has(cardTitleId)) {
            cardTitleId = `${cardTitleId}-${idx + 1}`
          }
          usedCardTitleIds.add(cardTitleId)
          const ownerCls = p.ownership === "hackclub" ? "in-chip--warn pill--custom" : "in-chip--info pill--info"
          const toolLinks = p.toolLinks || resolveProjectToolLinks(p)
          const metaTagPills = []
          const toolLinkPills = []
          for (const t of p.tools || []) {
            const bridge = toolLinks[t]
            if (bridge?.href) {
              const extAttrs = bridge.external ? ' target="_blank" rel="noopener noreferrer"' : ""
              const extIcon = bridge.external ? ' <span class="tool-link__icon" aria-hidden="true">↗</span>' : ""
              toolLinkPills.push(
                `<a class="in-btn in-btn--sm pill tool-link" data-tool-bridge="${escapeAttr(t)}" href="${escapeAttr(bridge.href)}"${extAttrs} aria-label="${escapeAttr(bridge.ariaLabel)}">${escapeHtml(t)}${extIcon}</a>`
              )
            } else {
              metaTagPills.push(`<span class="in-chip pill">${escapeHtml(t)}</span>`)
            }
          }
          const toolLinksHtml = toolLinkPills.length
            ? `<div class="card__tools">${toolLinkPills.join("")}</div>`
            : ""
          const openBadge =
            p.openCommentsCount > 0
              ? `<span class="in-chip in-chip--warn pill pill--warn"><span class="in-signal-dot" aria-hidden="true"></span>${p.openCommentsCount} open</span>`
              : `<span class="in-chip in-chip--ok pill pill--ok"><span class="in-signal-dot" aria-hidden="true"></span>${p.totalDocs} doc${p.totalDocs === 1 ? "" : "s"}</span>`
          const previewsHtml =
            Array.isArray(p.devPreviews) && p.devPreviews.length
              ? `<div class="card__previews">${p.devPreviews
                  .map(
                    d =>
                      `<a class="in-btn in-btn--sm pill pill--ok dev-preview-link" href="${escapeAttr(d.url)}" target="_blank" rel="noopener noreferrer">dev: ${escapeHtml(d.branch)} ↗</a>`
                  )
                  .join("")}</div>`
              : ""
          const monogram = renderMonogramHtml({
            slug: p.slug,
            ownership: p.ownership,
            fallbackLabel: p.name || p.slug,
            className: "card__monogram",
            specRoot,
          })
          return `<article class="in-panel card" data-project-card aria-labelledby="${escapeAttr(cardTitleId)}">
            <div class="card__head">
              <div class="card__identity">
                ${monogram}
                <h3 id="${escapeAttr(cardTitleId)}" class="in-heading card__title">${escapeHtml(p.name)}</h3>
              </div>
              ${openBadge}
            </div>
            <p class="in-muted card__desc">${escapeHtml(p.description || "Project knowledgebase and ADR index.")}</p>
            <div class="card__meta">
              <span class="in-chip ${ownerCls} pill">${escapeHtml(p.ownership)}</span>
              ${metaTagPills.join("")}
            </div>
            ${toolLinksHtml}
            ${previewsHtml}
            <div class="card__links">
              <a class="in-btn card__cta" href="${escapeAttr(base)}" aria-describedby="${escapeAttr(cardTitleId)}">Open knowledgebase</a>
            </div>
          </article>`
        })
        .join("\n")
    : `<div class="in-empty empty-state">No projects registered yet. Use + Setup in the navigation bar to create or onboard a repository.</div>`

  const themeBadge =
    theme.mode === "polytroper-design"
      ? `<span class="in-chip in-chip--ok pill pill--ok">design: polytroper/design (${escapeHtml(theme.paletteName || "indium")})</span>`
      : theme.mode === "polytroper-palette"
        ? `<span class="in-chip in-chip--ok pill pill--ok">palette: polytroper/palette</span>`
        : `<span class="in-chip in-chip--info pill pill--info">theme: neutral fallback</span>`
  const authBadge = cfStatus?.oidcEnabled
    ? `<span class="in-chip in-chip--ok pill pill--ok">auth: OIDC</span>`
    : cfStatus?.authUrlEnabled
      ? `<span class="in-chip in-chip--ok pill pill--ok">auth: delegated</span>`
      : cfStatus?.accessEnabled
        ? `<span class="in-chip in-chip--ok pill pill--ok">auth: Cloudflare JWT</span>`
        : `<span class="in-chip in-chip--info pill pill--info">auth: ${escapeHtml(cfStatus?.authMode || "local")}</span>`
  const projectFeedsHtml = projects.length
    ? `<div class="dev-drawer__group">
        <span class="dev-drawer__label">Project feeds</span>
        <div class="dev-drawer__projects">${projects
          .map(p => {
            const base = `/${encodeURIComponent(p.slug)}/`
            return `<div class="dev-drawer__project"><span class="dev-drawer__slug">${escapeHtml(p.slug)}</span><a class="dev-drawer__link" href="${escapeAttr(`${base}index.json`)}">index.json</a><a class="dev-drawer__link" href="${escapeAttr(`${base}llms.txt`)}">llms.txt</a></div>`
          })
          .join("")}</div>
      </div>`
    : ""

  const showFeedback = Boolean(auth?.canFeedback)
  const body = `${renderTopbar({ brandHref: "/", brandLabel: "spec", centralMode: true, rightLinks, toolkitLinks, showSignOut: Boolean(auth?.mode === "oidc"), canFeedback: showFeedback, specRoot })}
<main id="main" tabindex="-1" class="in-body page-shell">
  <section class="in-panel in-panel--focal hero">
    <div>
      <h1 class="in-heading hero__title">Knowledgebase console</h1>
      <p class="in-muted hero__sub">Project specs, ADRs, and review notes.</p>
    </div>
    <div class="hero__actions">
      <span class="in-chip in-chip--info pill pill--info">${projects.length} project${projects.length === 1 ? "" : "s"}</span>
    </div>
  </section>

  <div class="section-head">
    <h2 class="in-heading">Registered projects</h2>
    <div class="search-box">
      <label class="in-sr-only sr-only" for="fleet-filter">Filter projects</label>
      <input id="fleet-filter" class="in-input input" type="search" placeholder="Filter projects...">
    </div>
  </div>
  <div class="in-card-grid card-grid">${cardsHtml}</div>

  <footer class="site-footer">
    <div class="site-footer__left">
      <span class="site-footer__brand">spec v${escapeHtml(version)}</span>
      ${renderModeToggleButton(mode)}
    </div>
    <div class="site-footer__drawers">
      <details class="dev-drawer">
        <summary class="in-btn in-btn--ghost in-btn--sm dev-drawer__toggle">Runtime</summary>
        <div class="in-panel dev-drawer__body">
          <div class="dev-drawer__items">${themeBadge}${authBadge}</div>
        </div>
      </details>
      <details class="dev-drawer">
        <summary class="in-btn in-btn--ghost in-btn--sm dev-drawer__toggle">Endpoints</summary>
        <div class="in-panel dev-drawer__body">
          <div class="dev-drawer__group">
            <span class="dev-drawer__label">Console</span>
            <div class="dev-drawer__items">
              <a class="dev-drawer__link" href="/api/projects">api/projects</a>
              <a class="dev-drawer__link" href="/base.md">base.md</a>
            </div>
          </div>
          ${projectFeedsHtml}
        </div>
      </details>
    </div>
  </footer>
</main>`

  return renderShell({
    title: "spec — Knowledgebase Console",
    body,
    theme,
    script: FLEET_FILTER_JS,
    footerScripts: renderSpecDashWidget(showFeedback),
    mode,
    designAssetsBase,
    specRoot,
  })
}

export function renderKbHtml({
  project,
  tree,
  doc,
  basePath = "/~spec",
  centralMode = false,
  appHref = "/",
  theme,
  devPreviews = [],
  auth = null,
  toolkitLinks = [],
  mode = "dark",
  designAssetsBase = null,
  dashBase = null,
  dashHandoffEnabled = false,
  authActive = false,
  faviconHref = undefined,
  specRoot = SPEC_ROOT,
}) {
  const bp = basePath.replace(/\/+$/, "")
  const homeHref = `${bp}/`
  const resolvedAppHref = centralMode ? null : normalizeAppHref(appHref)
  const hasDistinctAppHref = Boolean(resolvedAppHref && resolvedAppHref !== homeHref)
  const currentPath = doc?.path || ""
  const openCounts = tree?.openCounts || {}
  const pageOpenCount = openCounts[currentPath] || 0

  const topLinks = (tree.top || [])
    .map(p => {
      const label = p === "README.md" ? "Overview" : formatDocLabel(p)
      const isCur = p === currentPath
      const count = openCounts[p] || 0
      const badge = count > 0 ? `<span class="in-badge in-badge--warn kb__badge">${count}</span>` : ""
      const curAttr = isCur ? ' aria-current="page"' : ""
      return `<div class="kb__nav-item"><a class="in-tree-link kb__link${isCur ? " is-active is-current" : ""}"${curAttr} href="${escapeAttr(docHref(bp, p))}"><span>${escapeHtml(label)}</span>${badge}</a></div>`
    })
    .join("")

  let guidesHtml = ""
  if ((tree.guides && tree.guides.length) || tree.guidesIndex) {
    const insideGuides =
      currentPath === tree.guidesIndex || currentPath.startsWith("ui/")
    const openAttr = insideGuides ? ' open data-default-open="true"' : ""
    const guidesCount = countTreeDocs(tree.guides || []) + (tree.guidesIndex ? 1 : 0)
    const indexHtml = tree.guidesIndex
      ? (() => {
          const isCur = currentPath === tree.guidesIndex
          const count = openCounts[tree.guidesIndex] || 0
          const badge = count > 0 ? `<span class="in-badge in-badge--warn kb__badge">${count}</span>` : ""
          const curAttr = isCur ? ' aria-current="page"' : ""
          return `<div class="kb__nav-item"><a class="in-tree-link kb__link kb__link--guide kb__link--index${isCur ? " is-active is-current" : ""}"${curAttr} href="${escapeAttr(docHref(bp, tree.guidesIndex))}" style="--d:0"><span>Overview</span>${badge}</a></div>`
        })()
      : ""
    const items = (tree.guides || [])
      .map(n => renderTreeNode(n, { currentPath, openCounts, basePath: bp, depth: 0 }))
      .join("")
    guidesHtml = `<details class="in-tree-group kb__dgroup"${openAttr}>
      <summary class="kb__group kb__dgroup-head">Interface guides <span class="kb__group-n">${guidesCount}</span></summary>
      ${indexHtml}${items}
    </details>`
  }

  const extraSectionsHtml = (tree.sections || [])
    .map(sec => {
      const insideSec =
        currentPath === sec.indexDoc || currentPath.startsWith(`${sec.path}/`)
      const openAttr = insideSec ? ' open data-default-open="true"' : ""
      const secCount = countTreeDocs(sec.children || []) + (sec.indexDoc ? 1 : 0)
      const indexHtml = sec.indexDoc
        ? (() => {
            const isCur = currentPath === sec.indexDoc
            const count = openCounts[sec.indexDoc] || 0
            const badge = count > 0 ? `<span class="in-badge in-badge--warn kb__badge">${count}</span>` : ""
            const curAttr = isCur ? ' aria-current="page"' : ""
            return `<div class="kb__nav-item"><a class="in-tree-link kb__link kb__link--guide kb__link--index${isCur ? " is-active is-current" : ""}"${curAttr} href="${escapeAttr(docHref(bp, sec.indexDoc))}" style="--d:0"><span>Overview</span>${badge}</a></div>`
          })()
        : ""
      const items = sec.children
        .map(ch => renderTreeNode(ch, { currentPath, openCounts, basePath: bp, depth: 0 }))
        .join("")
      return `<details class="in-tree-group kb__dgroup"${openAttr}>
      <summary class="kb__group kb__dgroup-head">${escapeHtml(formatNavLabel(sec.name))} <span class="kb__group-n">${secCount}</span></summary>
      ${indexHtml}${items}
    </details>`
    })
    .join("")

  let decisionsHtml = ""
  if (tree.decisions && tree.decisions.length) {
    const openAttr = currentPath.startsWith("decisions/") ? ' open data-default-open="true"' : ""
    const items = tree.decisions
      .map(p => {
        const isCur = p === currentPath
        const count = openCounts[p] || 0
        const badge = count > 0 ? `<span class="in-badge in-badge--warn kb__badge">${count}</span>` : ""
        const isIndex = p === "decisions/README.md"
        const label = isIndex ? "Overview" : formatDocLabel(p)
        const cls = isIndex ? "in-tree-link kb__link kb__link--adr kb__link--index" : "in-tree-link kb__link kb__link--adr"
        const curAttr = isCur ? ' aria-current="page"' : ""
        return `<div class="kb__nav-item"><a class="${cls}${isCur ? " is-active is-current" : ""}"${curAttr} href="${escapeAttr(docHref(bp, p))}"><span>${escapeHtml(label)}</span>${badge}</a></div>`
      })
      .join("")
    decisionsHtml = `<details class="in-tree-group kb__dgroup"${openAttr}>
      <summary class="kb__group kb__dgroup-head">Decisions <span class="kb__group-n">${tree.decisions.length}</span></summary>
      ${items}
    </details>`
  }

  const crumbsHtml = doc?.breadcrumbs?.length
    ? `<nav class="in-breadcrumb kb__crumbs" aria-label="Breadcrumb">
        <a href="${escapeAttr(homeHref)}">KB</a>
        ${doc.breadcrumbs
          .map(c => `<span class="kb__crumb-sep" aria-hidden="true">/</span><a href="${escapeAttr(c.href)}">${escapeHtml(formatNavLabel(c.name))}</a>`)
          .join("")}
      </nav>`
    : ""

  const devLinks = [
    ...(currentPath ? [{ href: `${bp}/raw/${currentPath}`, label: "raw markdown" }] : []),
    { href: `${bp}/index.json`, label: "index.json" },
    { href: `${bp}/context.json?file=${encodeURIComponent(`${project.docsDir}/${currentPath || "README.md"}`)}`, label: "context.json" },
    { href: `${bp}/llms.txt`, label: "llms.txt" },
    { href: `${bp}/comments.json`, label: "comments.json" },
    { href: centralMode ? "/base.md" : `${bp}/base.md`, label: "base.md" },
  ]
  const devDrawerHtml = `<details class="dev-drawer kb-dev-drawer">
    <summary class="in-btn in-btn--ghost in-btn--sm dev-drawer__toggle">Artifacts</summary>
    <div class="in-panel dev-drawer__body">
      <div class="dev-drawer__group">
        <span class="dev-drawer__label">Endpoints</span>
        <div class="dev-drawer__items">${devLinks
          .map(l => `<a class="dev-drawer__link" href="${escapeAttr(l.href)}">${escapeHtml(l.label)}</a>`)
          .join("")}</div>
      </div>
    </div>
  </details>`
  const previewsBar =
    centralMode && Array.isArray(devPreviews) && devPreviews.length
      ? `<div class="kb-previews-bar">
    <span>Active dev previews:</span>
    ${devPreviews
      .map(
        d =>
          `<a class="in-btn in-btn--sm pill pill--ok dev-preview-link" href="${escapeAttr(d.url)}" target="_blank" rel="noopener noreferrer">dev: ${escapeHtml(d.branch)} ↗</a>`
      )
      .join("")}
  </div>`
      : ""

  const articleHtml = doc
    ? (doc.hasH1 ? doc.html : `<h1>${escapeHtml(doc.title)}</h1>\n${doc.html}`)
    : `<h1>${escapeHtml(project.name)}</h1><p>No markdown documents found in <code>${escapeHtml(project.docsDir)}/</code> yet.</p>`

  const rightLinks = centralMode
    ? [
        { href: "/", label: "All projects" },
        { href: "/base", label: "Base spec" },
        { href: "/setup", label: "Setup" },
      ]
    : []

  const currentNavLabel =
    doc?.title ||
    (currentPath === "README.md"
      ? "Overview"
      : currentPath
        ? formatDocLabel(currentPath)
        : project.name)
  const totalDocs = Number(tree?.totalDocs) || 0
  const navCountBadge = totalDocs > 0 ? `<span class="in-badge kb__nav-toggle__count">${totalDocs}</span>` : ""

  const isSelfSpec = centralMode
    ? String(project.slug || "").toLowerCase() === "spec"
    : String(project.name || project.slug || "").toLowerCase() === "spec"
  const allowFleetIcons = centralMode || !isExcludedFromFleetIcons(project)
  const repoRoot = project?.repoRoot || null
  const safeMode = normalizeMode(mode)
  const resolvedFaviconHref =
    faviconHref !== undefined
      ? faviconHref
      : centralMode
        ? undefined
        : (() => {
            const favSlug = allowFleetIcons
              ? resolveProjectFaviconSlug(project, {
                  centralMode: false,
                  fleetIcons: getLoadedFleetIcons(specRoot, { repoRoot }),
                })
              : null
            return favSlug ? `${bp}/favicon.svg${safeMode === "light" ? "?mode=light" : ""}` : null
          })()
  const brandHref = centralMode ? "/" : (hasDistinctAppHref ? resolvedAppHref : homeHref)
  const brandLabel = centralMode ? "spec" : (isSelfSpec ? "spec" : project.name)
  const brandTrail = centralMode
    ? (isSelfSpec ? null : { href: homeHref, label: project.name, sep: "/" })
    : hasDistinctAppHref
      ? (isSelfSpec
          ? { href: homeHref, label: "KB", sep: "·" }
          : { href: homeHref, label: "spec", sep: "·", slug: "spec", ownership: "personal" })
      : (isSelfSpec
          ? null
          : { label: "spec", sep: "·", slug: "spec", ownership: "personal" })

  const showFeedback = Boolean(centralMode && auth?.canFeedback)
  const isDashEligible = !isExcludedFromFleetIcons(project)
  const exposeDashAttrs = Boolean(
    isDashEligible &&
    dashBase &&
    (!centralMode || !authActive || auth?.canProjectFeedback)
  )
  const dashAttrs = exposeDashAttrs
    ? ` data-dash-base="${escapeAttr(dashBase)}" data-project-slug="${escapeAttr(project.slug)}" data-source-app="${escapeAttr(centralMode ? "spec" : project.slug)}"${
        dashHandoffEnabled
          ? ` data-dash-handoff="${escapeAttr(`${bp}/feedback`)}" data-dash-authorized="${auth?.canProjectFeedback ? "1" : "0"}"`
          : ""
      }`
    : ""
  const body = `${renderTopbar({
    brandHref,
    brandLabel,
    brandSlug: project.slug,
    brandOwnership: project.ownership,
    brandTrail,
    centralMode,
    rightLinks,
    toolkitLinks,
    showSignOut: Boolean(centralMode && auth?.mode === "oidc"),
    canFeedback: showFeedback,
    allowFleetIcons,
    specRoot,
    repoRoot,
  })}
<div class="in-body kb-shell" data-kb-root data-doc-path="${escapeAttr(currentPath || "README.md")}" data-base-path="${escapeAttr(bp)}"${dashAttrs}>
  <aside class="in-panel kb__nav" data-kb-nav>
    <div class="kb__nav-bar">
      <button type="button" class="in-btn kb__nav-toggle" aria-expanded="false" aria-controls="kb-nav-panel" data-kb-nav-toggle>
        <span class="kb__nav-toggle__label">
          <span class="kb__nav-toggle__title">Docs</span>
          <span class="kb__nav-toggle__sep" aria-hidden="true">/</span>
          <span class="kb__nav-toggle__current">${escapeHtml(currentNavLabel)}</span>
        </span>
        <span class="kb__nav-toggle__meta">
          ${navCountBadge}
          <span class="kb__nav-toggle__chev" aria-hidden="true"></span>
        </span>
      </button>
    </div>
    <div id="kb-nav-panel" class="kb__nav-panel" data-kb-nav-panel>
      <div class="kb__filter">
        <label class="in-sr-only sr-only" for="kb-nav-filter">Filter docs</label>
        <input id="kb-nav-filter" class="in-input in-input--sm input" type="search" placeholder="Filter docs..." data-kb-filter>
      </div>
      <nav class="in-tree kb__tree" aria-label="Documents">
        <div class="in-tree-group">
          <div class="in-tree-heading kb__group">Docs</div>
          ${topLinks}
        </div>
        ${guidesHtml}
        ${extraSectionsHtml}
        ${decisionsHtml}
      </nav>
    </div>
  </aside>

  <main id="main" tabindex="-1" class="kb__main">
    ${crumbsHtml}
    ${previewsBar}
    <article class="in-panel in-prose-doc kb__content prose" data-kb-content>${articleHtml}</article>
    ${devDrawerHtml}
  </main>

  <aside class="in-panel in-stack kb__comments" aria-label="Comments">
    <div class="in-section-head kb__comments-head">
      <span class="in-sec-title">Comments</span>
      <span class="in-chip pill" data-kb-open-count>${pageOpenCount}</span>
    </div>
    <p class="in-muted in-mono kb__comments-hint">Select text to comment.</p>
    <button type="button" class="in-btn kb__page-note-btn" data-kb-page-note>+ Add page note</button>
    <div class="in-stack in-stack--sm" data-kb-comments-list>
      <p class="in-muted kb__comments-empty">No comments on this page yet.</p>
    </div>
  </aside>
</div>`

  return renderShell({
    title: formatKbPageTitle(doc, project),
    body,
    theme,
    script: KB_CLIENT_JS,
    footerScripts: renderSpecDashWidget(showFeedback),
    mode,
    designAssetsBase,
    faviconHref: resolvedFaviconHref,
    specRoot,
  })
}

function renderSetupRepoListHtml(repos) {
  if (!Array.isArray(repos)) {
    return `<p class="in-empty empty-state">Loading repositories...</p>`
  }
  if (!repos.length) {
    return `<p class="in-empty empty-state">No git repositories discovered in configured scan directories.</p>`
  }
  return repos
    .map(r => {
      const ownChip =
        r.ownership === "hackclub" ? "in-chip--warn pill--custom" : "in-chip--info pill--info"
      const regBadge = r.registered
        ? `<span class="in-chip in-chip--ok pill pill--ok">registered</span>`
        : ""
      return `<button type="button" class="in-btn in-btn--select repo-item" aria-pressed="false" data-repo-root="${escapeAttr(r.repoRoot)}"><div class="repo-item__top"><span>${escapeHtml(r.name)}</span><span class="in-chip ${ownChip} pill">${escapeHtml(r.ownership)}</span></div><div class="repo-item__meta in-mono in-muted"><span>stack: ${escapeHtml(r.stack)}</span><span>docs: ${escapeHtml(String(r.docsCount ?? 0))}</span><span>ai guides: ${escapeHtml(String(r.aiGuidesCount ?? 0))}</span>${regBadge}</div></button>`
    })
    .join("")
}

export function renderSetupHtml({
  scanDirs = [],
  repos = null,
  toolsCatalog = [],
  theme,
  auth = null,
  toolkitLinks = [],
  mode = "dark",
  designAssetsBase = "/~design",
  specRoot = SPEC_ROOT,
}) {
  const rightLinks = [
    { href: "/", label: "All projects" },
    { href: "/base", label: "Base spec" },
  ]
  const toolCheckboxes = toolsCatalog
    .map(t => {
      const visBadge =
        t.visibility === "private"
          ? `<span class="in-chip in-chip--warn pill pill--warn">private</span>`
          : `<span class="in-chip in-chip--ok pill pill--ok">public</span>`
      const requiredNote = t.id === "spec" ? " (core)" : ""
      return `<label class="tool-option" for="tool-${escapeAttr(t.id)}">
        <input id="tool-${escapeAttr(t.id)}" class="in-check" type="checkbox" name="tool" value="${escapeAttr(t.id)}" data-default-personal="${t.defaultPersonal ? "1" : "0"}" data-default-hackclub="${t.defaultHackClub ? "1" : "0"}"${t.defaultPersonal ? " checked" : ""}>
        <span>
          <span class="tool-option__title">${escapeHtml(t.name)}${escapeHtml(requiredNote)} ${visBadge}</span><br>
          <span class="tool-option__desc">${escapeHtml(t.description)}</span>
        </span>
      </label>`
    })
    .join("")

  const parentOptions = scanDirs.length
    ? scanDirs
        .map((d, i) => `<option value="${escapeAttr(d)}">${escapeHtml(`Root ${i + 1}: ${d.split("/").pop() || d}`)}</option>`)
        .join("")
    : `<option value="">No scan directories configured (set SPEC_SCAN_DIRS)</option>`

  const showFeedback = Boolean(auth?.canFeedback)
  const body = `${renderTopbar({ brandHref: "/", brandLabel: "spec", brandTrail: { label: "Setup", sep: "/" }, centralMode: true, rightLinks, toolkitLinks, showSignOut: Boolean(auth?.mode === "oidc"), canFeedback: showFeedback, specRoot })}
<main id="main" tabindex="-1" class="in-body page-shell" data-setup-app>
  <div class="in-section-head">
    <h1 class="in-heading hero__title">Setup</h1>
    <div class="in-tabs tabs" role="tablist" aria-label="Setup mode">
      <button type="button" id="tab-onboard" class="in-tab tab is-active" role="tab" aria-selected="true">Onboard existing repo</button>
      <button type="button" id="tab-new" class="in-tab tab" role="tab" aria-selected="false">Create new project</button>
    </div>
  </div>

  <div class="in-grid-2 setup-grid">
    <section class="in-panel panel">
      <div id="panel-discover">
        <h2 class="in-heading">Discovered repositories</h2>
        <div id="repo-list" class="repo-list"${Array.isArray(repos) ? ' data-ssr-repos="1"' : ""}>
          ${renderSetupRepoListHtml(repos)}
        </div>
      </div>

      <h2 class="in-heading" style="margin-top:20px">Inspection preview</h2>
      <div id="inspect-summary">
        <p class="in-muted kb__comments-empty">Choose an existing repository or switch to "Create new project".</p>
      </div>
    </section>

    <section class="in-panel panel">
      <h2 class="in-heading">Project configuration</h2>
      <form id="setup-form">
        <input id="setup-mode" type="hidden" value="onboard">
        <div id="field-parent-dir" class="field" hidden>
          <label for="setup-parent-dir">Parent directory</label>
          <select id="setup-parent-dir" class="in-select select">${parentOptions}</select>
        </div>
        <div class="field">
          <label for="setup-dir">Repository path</label>
          <input id="setup-dir" class="in-input input" type="text" placeholder="Select a discovered repo or enter a path">
        </div>
        <div class="field">
          <label for="setup-slug">URL slug</label>
          <input id="setup-slug" class="in-input input" type="text" placeholder="my-project" required>
        </div>
        <div class="field">
          <label for="setup-name">Display name</label>
          <input id="setup-name" class="in-input input" type="text" placeholder="My Project">
        </div>
        <div class="field">
          <label for="setup-desc">Short description</label>
          <input id="setup-desc" class="in-input input" type="text" placeholder="What this repository does">
        </div>
        <div class="field">
          <label for="setup-ownership">Ownership &amp; theme defaults</label>
          <select id="setup-ownership" class="in-select select">
            <option value="personal">Personal (defaults: spec, audit, design, auth)</option>
            <option value="hackclub">Hack Club (defaults: spec only, custom theme)</option>
          </select>
        </div>

        <div class="field">
          <span style="display:block;font-size:12.5px;font-weight:500;color:var(--in-ink);margin-bottom:8px">Personal tools to include</span>
          ${toolCheckboxes}
        </div>

        <div class="field">
          <label class="tool-option" for="opt-submodules">
            <input id="opt-submodules" class="in-check" type="checkbox" checked>
            <span>
              <span class="tool-option__title">Materialize vendor/&lt;tool&gt; checkouts</span><br>
              <span class="tool-option__desc">Locks tool SHAs in spec.tools.lock.json and materializes depth-1 checkouts from the local bare cache (fails open if a private repo cannot be fetched).</span>
            </span>
          </label>
          <label class="tool-option" for="opt-hooks">
            <input id="opt-hooks" class="in-check" type="checkbox" checked>
            <span>
              <span class="tool-option__title">Install auto-sync git hooks</span><br>
              <span class="tool-option__desc">Runs bin/spec-sync --frozen on post-checkout and post-merge to materialize locked SHAs in new worktrees without dirtying spec.tools.lock.json.</span>
            </span>
          </label>
        </div>

        <button type="submit" class="in-btn in-btn--submit">Onboard repository</button>
      </form>
      <div id="setup-result"></div>
    </section>
  </div>

  <footer class="site-footer">
    <div class="site-footer__left">
      <span class="site-footer__brand">Setup</span>
      ${renderModeToggleButton(mode)}
    </div>
  </footer>
</main>`

  return renderShell({
    title: "Setup · spec",
    body,
    theme,
    script: SETUP_CLIENT_JS,
    footerScripts: renderSpecDashWidget(showFeedback),
    mode,
    designAssetsBase,
    specRoot,
  })
}

export function renderBaseSpecHtml({
  baseSpec,
  theme,
  auth = null,
  toolkitLinks = [],
  mode = "dark",
  designAssetsBase = "/~design",
  specRoot = SPEC_ROOT,
}) {
  const rightLinks = [
    { href: "/", label: "All projects" },
    { href: "/setup", label: "Setup" },
  ]
  const statusLabel = baseSpec.customized ? "Customized" : "Default"
  const statusCls = baseSpec.customized ? "in-chip in-chip--ok pill pill--ok" : "in-chip in-chip--info pill pill--info"
  const showFeedback = Boolean(auth?.canFeedback)
  const body = `${renderTopbar({ brandHref: "/", brandLabel: "spec", brandTrail: { label: "Base spec", sep: "/" }, centralMode: true, rightLinks, toolkitLinks, showSignOut: Boolean(auth?.mode === "oidc"), canFeedback: showFeedback, specRoot })}
<main id="main" tabindex="-1" class="in-body page-shell" data-base-app>
  <section class="in-panel in-panel--focal hero base-head">
    <div>
      <h1 class="in-heading hero__title">${escapeHtml(baseSpec.title || "Base spec")}</h1>
      <div class="meta-row">
        <span id="base-status" class="${statusCls}">${statusLabel}</span>
      </div>
    </div>
    <div class="in-tabs base-actions" role="tablist" aria-label="Base spec mode">
      <button type="button" id="base-tab-view" class="in-tab tab is-active" role="tab" aria-selected="true" aria-controls="base-view-panel">View</button>
      <button type="button" id="base-tab-edit" class="in-tab tab" role="tab" aria-selected="false" aria-controls="base-edit-panel">Edit</button>
    </div>
  </section>

  <section id="base-view-panel" class="in-panel panel" role="tabpanel" aria-labelledby="base-tab-view">
    <article id="base-rendered" class="in-prose-doc base-doc prose">${baseSpec.bodyHtml}</article>
  </section>

  <section id="base-edit-panel" class="in-panel panel" role="tabpanel" aria-labelledby="base-tab-edit" hidden>
    <form id="base-form">
      <label class="in-sr-only sr-only" for="base-editor">Base spec Markdown</label>
      <textarea id="base-editor" class="in-textarea in-textarea--mono textarea base-editor" rows="22" spellcheck="false">${escapeHtml(baseSpec.markdown)}</textarea>
      <div class="base-edit-bar">
        <div class="base-edit-bar__left">
          <button type="submit" id="base-save" class="in-btn in-btn--submit">Save</button>
          <button type="button" id="base-cancel" class="in-btn in-btn--ghost">Cancel</button>
          <button type="button" id="base-reset" class="in-btn in-btn--danger"${baseSpec.customized ? "" : " hidden"}>Reset to default</button>
        </div>
        <span id="base-feedback" class="base-feedback" role="status" aria-live="polite"></span>
      </div>
    </form>
  </section>

  <footer class="site-footer">
    <div class="site-footer__left">
      <span class="site-footer__brand">Base spec</span>
      ${renderModeToggleButton(mode)}
    </div>
    <details class="dev-drawer">
      <summary class="in-btn in-btn--ghost in-btn--sm dev-drawer__toggle">Endpoints</summary>
      <div class="in-panel dev-drawer__body">
        <div class="dev-drawer__items">
          <a class="dev-drawer__link" href="/base.md">base.md</a>
          <a class="dev-drawer__link" href="/api/base">api/base</a>
        </div>
      </div>
    </details>
  </footer>
</main>`

  return renderShell({
    title: `${baseSpec.title || "Base spec"} · spec`,
    body,
    theme,
    script: BASE_SPEC_CLIENT_JS,
    footerScripts: renderSpecDashWidget(showFeedback),
    mode,
    designAssetsBase,
    specRoot,
  })
}

export function renderAuthStatusHtml({
  title,
  message = "",
  statusKind = "info",
  authenticated = false,
  email = null,
  displayName = null,
  showSignOut = false,
  actionHref = "/",
  actionLabel = "Open console",
  toolkitLinks = [],
  theme,
  mode = "dark",
  designAssetsBase = "/~design",
  specRoot = SPEC_ROOT,
}) {
  const pillCls =
    statusKind === "ok"
      ? "in-chip in-chip--ok pill pill--ok"
      : statusKind === "error"
        ? "in-chip in-chip--bad pill pill--bad"
        : "in-chip in-chip--info pill pill--info"
  const pillLabel =
    statusKind === "ok" ? "Authenticated" : statusKind === "error" ? "Error" : authenticated ? "Signed in" : "OIDC"
  const metaParts = [pillLabel]
  if (displayName && displayName !== email) metaParts.push(displayName)
  if (email && message !== email) metaParts.push(email)
  const metaHtml = `<div class="meta-row">${metaParts
    .map((m, i) => `<span class="${i === 0 ? pillCls : "in-chip pill"}">${escapeHtml(m)}</span>`)
    .join("")}</div>`
  const signOutForm = showSignOut
    ? `<form class="topbar-form" method="post" action="/~auth/logout"><button type="submit" class="in-btn in-btn--ghost">Sign out</button></form>`
    : ""
  const body = `${renderTopbar({
    brandHref: "/",
    brandLabel: "spec",
    centralMode: true,
    rightLinks: [{ href: "/", label: "Console" }],
    toolkitLinks,
    showSignOut: false,
    specRoot,
  })}
<main id="main" tabindex="-1" class="in-body page-shell">
  <section class="in-panel auth-card">
    <h1 class="in-heading hero__title">${escapeHtml(title)}</h1>
    ${metaHtml}
    ${message ? `<p class="in-muted card__desc" style="margin-top:12px">${escapeHtml(message)}</p>` : ""}
    <div class="auth-card__actions">
      <a class="in-btn in-btn--submit" href="${escapeAttr(actionHref)}">${escapeHtml(actionLabel)}</a>
      ${signOutForm}
    </div>
  </section>
</main>`
  return renderShell({ title: `${title} · spec`, body, theme, mode, designAssetsBase, specRoot })
}

export function renderNotFoundHtml({
  message = "The requested document or route was not found.",
  backHref = "/",
  toolkitLinks = [],
  theme,
  mode = "dark",
  designAssetsBase = null,
  faviconHref = undefined,
  project = null,
  allowFleetIcons = undefined,
  specRoot = SPEC_ROOT,
}) {
  const isCentral = backHref === "/"
  const effectiveAllowIcons =
    allowFleetIcons !== undefined
      ? Boolean(allowFleetIcons)
      : (isCentral || !isExcludedFromFleetIcons(project))
  const repoRoot = project?.repoRoot || null
  const resolvedFaviconHref =
    faviconHref !== undefined
      ? faviconHref
      : isCentral
        ? undefined
        : null
  const body = `${renderTopbar({
    brandHref: backHref,
    brandLabel: "spec",
    brandSlug: isCentral ? "spec" : (project?.slug || "spec"),
    brandOwnership: isCentral ? "personal" : (project?.ownership || "personal"),
    centralMode: isCentral,
    rightLinks: [{ href: backHref, label: "Back" }],
    toolkitLinks: isCentral ? toolkitLinks : [],
    allowFleetIcons: effectiveAllowIcons,
    specRoot,
    repoRoot,
  })}
<main id="main" tabindex="-1" class="in-body page-shell">
  <section class="in-panel auth-card auth-card--center">
    <h1 class="in-heading hero__title">Not found</h1>
    <p class="in-muted card__desc" style="margin:10px 0 18px">${escapeHtml(message)}</p>
    <a class="in-btn in-btn--submit" href="${escapeAttr(backHref)}">Return home</a>
  </section>
</main>`
  return renderShell({ title: "Not found · spec", body, theme, mode, designAssetsBase, faviconHref: resolvedFaviconHref, specRoot })
}
