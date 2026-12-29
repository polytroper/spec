// Zero hardcoded hex colors allowed in this file.
// All styling comes from renderThemeCss(theme) + SPEC_STYLES.
import { escapeAttr, escapeHtml } from "../core/markdown.mjs"
import { docHref, formatDocLabel, formatNavLabel } from "../core/kb.mjs"
import { resolveProjectToolLinks } from "../core/tools.mjs"
import { renderThemeCss } from "../theme/palette.mjs"
import { SPEC_STYLES } from "./styles.mjs"
import { BASE_SPEC_CLIENT_JS, FLEET_FILTER_JS, KB_CLIENT_JS, SETUP_CLIENT_JS, TOPBAR_CLIENT_JS } from "./client.mjs"

function renderShell({ title, body, theme, script = "" }) {
  const themeCss = renderThemeCss(theme)
  const scripts = [body.includes("data-nav-toggle") ? TOPBAR_CLIENT_JS : "", script].filter(Boolean).join("\n")
  const scriptTag = scripts ? `<script>${scripts}</script>` : ""
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>${escapeHtml(title)}</title>
  <style>${themeCss}\n${SPEC_STYLES}</style>
  <noscript><style>.topbar__inner--collapsible .topbar__right{display:flex!important}.topbar__toggle{display:none!important}</style></noscript>
</head>
<body>
  <a class="skip-link" href="#main">Skip to main content</a>
  ${body}
  ${scriptTag}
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

function renderTopbar({ brandHref = "/", brandLabel = "spec", brandTrail = null, centralMode = true, rightLinks = [], toolkitLinks = [], showSignOut = false }) {
  const linksHtml = rightLinks
    .map(l => {
      const cls = l.accent ? "nav-link nav-link--accent" : "nav-link"
      return `<a class="${cls}" href="${escapeAttr(l.href)}">${escapeHtml(l.label)}</a>`
    })
    .join("")
  const toolkitMenuHtml =
    centralMode && Array.isArray(toolkitLinks) && toolkitLinks.length > 0
      ? `<details class="toolkit-menu"><summary class="nav-link toolkit-menu__toggle">Tools</summary><div class="toolkit-menu__list">${toolkitLinks
          .map(
            l =>
              `<a class="toolkit-menu__item" href="${escapeAttr(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label)} ↗</a>`
          )
          .join("")}</div></details>`
      : ""
  const signOutHtml = showSignOut
    ? `<form class="topbar-form" method="post" action="/~auth/logout"><button type="submit" class="nav-link nav-link--btn">Sign out</button></form>`
    : ""
  const navAria = centralMode ? "Primary navigation" : "Knowledgebase navigation"
  const navContent = `${linksHtml}${toolkitMenuHtml}${signOutHtml}`
  const navHtml = navContent
    ? `\n    <nav id="topbar-nav" class="topbar__right" aria-label="${navAria}">${navContent}</nav>`
    : ""
  const brandHtml = brandTrail?.label
    ? `<div class="brand-group"><a class="brand" href="${escapeAttr(brandHref)}"><span class="brand__mark" aria-hidden="true">◆</span><span>${escapeHtml(brandLabel)}</span></a><span class="brand__sep" aria-hidden="true">${escapeHtml(brandTrail.sep || "·")}</span>${
        brandTrail.href
          ? `<a class="brand brand--sub" href="${escapeAttr(brandTrail.href)}">${escapeHtml(brandTrail.label)}</a>`
          : `<span class="brand brand--sub">${escapeHtml(brandTrail.label)}</span>`
      }</div>`
    : `<a class="brand" href="${escapeAttr(brandHref)}"><span class="brand__mark" aria-hidden="true">◆</span><span>${escapeHtml(brandLabel)}</span></a>`
  const collapsible = rightLinks.length + (toolkitMenuHtml ? 1 : 0) + (showSignOut ? 1 : 0) > 1
  const toggleHtml = collapsible
    ? `<button type="button" class="topbar__toggle" aria-expanded="false" aria-controls="topbar-nav" data-nav-toggle>Menu</button>`
    : ""
  return `<header class="topbar">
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
          const badge = count > 0 ? `<span class="kb__badge">${count}</span>` : ""
          return `<div class="kb__nav-item"><a class="kb__link kb__link--guide kb__link--index${isCur ? " is-current" : ""}" href="${escapeAttr(docHref(basePath, node.indexDoc))}" style="--d:${depth + 1}"><span>Overview</span>${badge}</a></div>`
        })()
      : ""
    const kids = node.children
      .map(ch => renderTreeNode(ch, { currentPath, openCounts, basePath, depth: depth + 1 }))
      .join("")
    return `<details class="kb__dir"${openAttr}>
      <summary class="kb__dir-head" style="--d:${depth}"><span class="kb__dir-name">${escapeHtml(formatNavLabel(node.name))}</span></summary>
      ${indexHtml}${kids}
    </details>`
  }
  const isCur = currentPath === node.docPath
  const count = openCounts[node.docPath] || 0
  const badge = count > 0 ? `<span class="kb__badge">${count}</span>` : ""
  return `<div class="kb__nav-item"><a class="kb__link kb__link--guide${isCur ? " is-current" : ""}" href="${escapeAttr(docHref(basePath, node.docPath))}" style="--d:${depth}"><span>${escapeHtml(formatDocLabel(node.name))}</span>${badge}</a></div>`
}

export function renderFleetHtml({ projects = [], theme, cfStatus = null, auth = null, toolkitLinks = [], version = "0.1.0" }) {
  const rightLinks = [
    { href: "/base", label: "Base spec" },
    { href: "/setup", label: "+ Setup" },
  ]
  const cardsHtml = projects.length
    ? projects
        .map(p => {
          const base = `/${encodeURIComponent(p.slug)}/`
          const ownerCls = p.ownership === "hackclub" ? "pill--custom" : "pill--info"
          const toolLinks = p.toolLinks || resolveProjectToolLinks(p)
          const toolsPills = (p.tools || [])
            .map(t => {
              const bridge = toolLinks[t]
              if (bridge?.href) {
                const extAttrs = bridge.external ? ' target="_blank" rel="noopener noreferrer"' : ""
                const extIcon = bridge.external ? ' <span class="tool-link__icon" aria-hidden="true">↗</span>' : ""
                return `<a class="pill tool-link" data-tool-bridge="${escapeAttr(t)}" href="${escapeAttr(bridge.href)}"${extAttrs} aria-label="${escapeAttr(bridge.ariaLabel)}">${escapeHtml(t)}${extIcon}</a>`
              }
              return `<span class="pill">${escapeHtml(t)}</span>`
            })
            .join("")
          const openBadge =
            p.openCommentsCount > 0
              ? `<span class="pill pill--warn">${p.openCommentsCount} open</span>`
              : `<span class="pill pill--ok">${p.totalDocs} doc${p.totalDocs === 1 ? "" : "s"}</span>`
          const previewsHtml =
            Array.isArray(p.devPreviews) && p.devPreviews.length
              ? `<div class="card__previews">${p.devPreviews
                  .map(
                    d =>
                      `<a class="pill pill--ok dev-preview-link" href="${escapeAttr(d.url)}" target="_blank" rel="noopener noreferrer">dev: ${escapeHtml(d.branch)} ↗</a>`
                  )
                  .join("")}</div>`
              : ""
          return `<article class="card" data-project-card>
            <div class="card__head">
              <h3 class="card__title">${escapeHtml(p.name)}</h3>
              ${openBadge}
            </div>
            <p class="card__desc">${escapeHtml(p.description || "Project knowledgebase and ADR index.")}</p>
            <div class="card__meta">
              <span class="pill ${ownerCls}">${escapeHtml(p.ownership)}</span>
              ${toolsPills}
            </div>
            ${previewsHtml}
            <div class="card__links">
              <a class="btn btn--primary btn-primary card__cta" href="${escapeAttr(base)}" aria-label="${escapeAttr(`Open ${p.name} KB`)}">Open KB</a>
            </div>
          </article>`
        })
        .join("\n")
    : `<div class="empty-state">No projects registered yet. Use + Setup in the navigation bar to create or onboard a repository.</div>`

  const themeBadge =
    theme.mode === "polytroper-design"
      ? `<span class="pill pill--ok">design: polytroper/design (${escapeHtml(theme.paletteName || "indy")})</span>`
      : theme.mode === "polytroper-palette"
        ? `<span class="pill pill--ok">palette: polytroper/palette</span>`
        : `<span class="pill pill--info">theme: neutral fallback</span>`
  const authBadge = cfStatus?.oidcEnabled
    ? `<span class="pill pill--ok">auth: OIDC</span>`
    : cfStatus?.authUrlEnabled
      ? `<span class="pill pill--ok">auth: delegated</span>`
      : cfStatus?.accessEnabled
        ? `<span class="pill pill--ok">auth: Cloudflare JWT</span>`
        : `<span class="pill pill--info">auth: ${escapeHtml(cfStatus?.authMode || "local")}</span>`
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

  const body = `${renderTopbar({ brandHref: "/", brandLabel: "spec", centralMode: true, rightLinks, toolkitLinks, showSignOut: Boolean(auth?.mode === "oidc") })}
<main id="main" tabindex="-1" class="page-shell">
  <section class="hero">
    <div>
      <h1 class="hero__title">spec knowledgebase console</h1>
      <p class="hero__sub">Project specs, ADRs, and review notes.</p>
    </div>
    <div class="hero__actions">
      <span class="pill pill--info">${projects.length} project${projects.length === 1 ? "" : "s"}</span>
    </div>
  </section>

  <div class="section-head">
    <h2>Registered projects</h2>
    <div class="search-box">
      <label class="sr-only" for="fleet-filter">Filter projects</label>
      <input id="fleet-filter" class="input" type="search" placeholder="Filter projects...">
    </div>
  </div>
  <div class="card-grid">${cardsHtml}</div>

  <footer class="site-footer">
    <span class="site-footer__brand">spec v${escapeHtml(version)}</span>
    <details class="dev-drawer">
      <summary class="dev-drawer__toggle">Developer &amp; AI endpoints</summary>
      <div class="dev-drawer__body">
        <div class="dev-drawer__group">
          <span class="dev-drawer__label">Runtime</span>
          <div class="dev-drawer__items">${themeBadge}${authBadge}</div>
        </div>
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
  </footer>
</main>`

  return renderShell({
    title: "spec — Knowledgebase Console",
    body,
    theme,
    script: FLEET_FILTER_JS,
  })
}

export function renderKbHtml({ project, tree, doc, basePath = "/~spec", centralMode = false, appHref = "/", theme, devPreviews = [], auth = null, toolkitLinks = [] }) {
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
      const badge = count > 0 ? `<span class="kb__badge">${count}</span>` : ""
      return `<div class="kb__nav-item"><a class="kb__link${isCur ? " is-current" : ""}" href="${escapeAttr(docHref(bp, p))}"><span>${escapeHtml(label)}</span>${badge}</a></div>`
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
          const badge = count > 0 ? `<span class="kb__badge">${count}</span>` : ""
          return `<div class="kb__nav-item"><a class="kb__link kb__link--guide kb__link--index${isCur ? " is-current" : ""}" href="${escapeAttr(docHref(bp, tree.guidesIndex))}" style="--d:0"><span>Overview</span>${badge}</a></div>`
        })()
      : ""
    const items = (tree.guides || [])
      .map(n => renderTreeNode(n, { currentPath, openCounts, basePath: bp, depth: 0 }))
      .join("")
    guidesHtml = `<details class="kb__dgroup"${openAttr}>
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
            const badge = count > 0 ? `<span class="kb__badge">${count}</span>` : ""
            return `<div class="kb__nav-item"><a class="kb__link kb__link--guide kb__link--index${isCur ? " is-current" : ""}" href="${escapeAttr(docHref(bp, sec.indexDoc))}" style="--d:0"><span>Overview</span>${badge}</a></div>`
          })()
        : ""
      const items = sec.children
        .map(ch => renderTreeNode(ch, { currentPath, openCounts, basePath: bp, depth: 0 }))
        .join("")
      return `<details class="kb__dgroup"${openAttr}>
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
        const badge = count > 0 ? `<span class="kb__badge">${count}</span>` : ""
        const isIndex = p === "decisions/README.md"
        const label = isIndex ? "Overview" : formatDocLabel(p)
        const cls = isIndex ? "kb__link kb__link--adr kb__link--index" : "kb__link kb__link--adr"
        return `<div class="kb__nav-item"><a class="${cls}${isCur ? " is-current" : ""}" href="${escapeAttr(docHref(bp, p))}"><span>${escapeHtml(label)}</span>${badge}</a></div>`
      })
      .join("")
    decisionsHtml = `<details class="kb__dgroup"${openAttr}>
      <summary class="kb__group kb__dgroup-head">Decisions <span class="kb__group-n">${tree.decisions.length}</span></summary>
      ${items}
    </details>`
  }

  const crumbsHtml = doc?.breadcrumbs?.length
    ? `<nav class="kb__crumbs" aria-label="Breadcrumb">
        <a href="${escapeAttr(homeHref)}">KB</a>
        ${doc.breadcrumbs
          .map(c => `<span class="kb__crumb-sep" aria-hidden="true">/</span><a href="${escapeAttr(c.href)}">${escapeHtml(formatNavLabel(c.name))}</a>`)
          .join("")}
      </nav>`
    : ""

  const devLinks = [
    ...(currentPath ? [{ href: `${bp}/raw/${currentPath}`, label: "raw markdown" }] : []),
    { href: `${bp}/index.json`, label: "index.json" },
    { href: `${bp}/llms.txt`, label: "llms.txt" },
    { href: `${bp}/comments.json`, label: "comments.json" },
    { href: centralMode ? "/base.md" : `${bp}/base.md`, label: "base.md" },
  ]
  const devDrawerHtml = `<details class="dev-drawer kb-dev-drawer">
    <summary class="dev-drawer__toggle">Artifacts</summary>
    <div class="dev-drawer__body">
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
          `<a class="pill pill--ok dev-preview-link" href="${escapeAttr(d.url)}" target="_blank" rel="noopener noreferrer">dev: ${escapeHtml(d.branch)} ↗</a>`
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
  const navCountBadge = totalDocs > 0 ? `<span class="pill kb__nav-toggle__count">${totalDocs}</span>` : ""

  const isSelfSpec = centralMode
    ? String(project.slug || "").toLowerCase() === "spec"
    : String(project.name || project.slug || "").toLowerCase() === "spec"
  const brandHref = centralMode ? "/" : (hasDistinctAppHref ? resolvedAppHref : homeHref)
  const brandLabel = centralMode ? "spec" : (isSelfSpec ? "spec" : project.name)
  const brandTrail = centralMode
    ? (isSelfSpec ? null : { href: homeHref, label: project.name, sep: "/" })
    : hasDistinctAppHref
      ? { href: homeHref, label: isSelfSpec ? "KB" : "spec", sep: "·" }
      : (isSelfSpec ? null : { label: "spec", sep: "·" })

  const body = `${renderTopbar({
    brandHref,
    brandLabel,
    brandTrail,
    centralMode,
    rightLinks,
    toolkitLinks,
    showSignOut: Boolean(centralMode && auth?.mode === "oidc"),
  })}
<div class="kb-shell" data-kb-root data-doc-path="${escapeAttr(currentPath || "README.md")}" data-base-path="${escapeAttr(bp)}">
  <aside class="kb__nav" data-kb-nav>
    <div class="kb__nav-bar">
      <button type="button" class="kb__nav-toggle" aria-expanded="false" aria-controls="kb-nav-panel" data-kb-nav-toggle>
        <span class="kb__nav-toggle__label">
          <span class="brand__mark" aria-hidden="true">◆</span>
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
        <label class="sr-only" for="kb-nav-filter">Filter docs</label>
        <input id="kb-nav-filter" class="input" type="search" placeholder="Filter docs..." data-kb-filter>
      </div>
      <nav class="kb__tree" aria-label="Documents">
        <div class="kb__group">Docs</div>
        ${topLinks}
        ${guidesHtml}
        ${extraSectionsHtml}
        ${decisionsHtml}
      </nav>
    </div>
  </aside>

  <main id="main" tabindex="-1" class="kb__main">
    ${crumbsHtml}
    ${previewsBar}
    <article class="kb__content prose" data-kb-content>${articleHtml}</article>
    ${devDrawerHtml}
  </main>

  <aside class="kb__comments" aria-label="Comments">
    <div class="kb__comments-head">
      <span>Comments</span>
      <span class="pill" data-kb-open-count>${pageOpenCount}</span>
    </div>
    <p class="kb__comments-hint">Select text to comment.</p>
    <button type="button" class="btn kb__page-note-btn" data-kb-page-note>+ Add page note</button>
    <div data-kb-comments-list>
      <p class="kb__comments-empty">No comments on this page yet.</p>
    </div>
  </aside>
</div>`

  return renderShell({
    title: formatKbPageTitle(doc, project),
    body,
    theme,
    script: KB_CLIENT_JS,
  })
}

export function renderSetupHtml({ scanDirs = [], toolsCatalog = [], theme, auth = null, toolkitLinks = [] }) {
  const rightLinks = [
    { href: "/", label: "All projects" },
    { href: "/base", label: "Base spec" },
  ]
  const toolCheckboxes = toolsCatalog
    .map(t => {
      const visBadge =
        t.visibility === "private"
          ? `<span class="pill pill--warn">private</span>`
          : `<span class="pill pill--ok">public</span>`
      const requiredNote = t.id === "spec" ? " (core)" : ""
      return `<label class="tool-option" for="tool-${escapeAttr(t.id)}">
        <input id="tool-${escapeAttr(t.id)}" type="checkbox" name="tool" value="${escapeAttr(t.id)}" data-default-personal="${t.defaultPersonal ? "1" : "0"}" data-default-hackclub="${t.defaultHackClub ? "1" : "0"}"${t.defaultPersonal ? " checked" : ""}>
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

  const body = `${renderTopbar({ brandHref: "/", brandLabel: "spec", brandTrail: { label: "Setup", sep: "/" }, centralMode: true, rightLinks, toolkitLinks, showSignOut: Boolean(auth?.mode === "oidc") })}
<main id="main" tabindex="-1" class="page-shell" data-setup-app>
  <section class="hero">
    <div>
      <h1 class="hero__title">Setup</h1>
    </div>
  </section>

  <div class="tabs" role="tablist" aria-label="Setup mode">
    <button type="button" id="tab-onboard" class="tab is-active" role="tab" aria-selected="true">Onboard existing repo</button>
    <button type="button" id="tab-new" class="tab" role="tab" aria-selected="false">Create new project</button>
  </div>

  <div class="setup-grid">
    <div class="panel">
      <div id="panel-discover">
        <h2>Discovered repositories</h2>
        <div id="repo-list" class="repo-list" style="margin-top:12px">
          <p class="kb__comments-empty">Loading repositories...</p>
        </div>
      </div>

      <h2 style="margin-top:18px">Inspection preview</h2>
      <div id="inspect-summary">
        <p class="kb__comments-empty">Choose an existing repository or switch to "Create new project".</p>
      </div>
    </div>

    <div class="panel">
      <h2>Project configuration</h2>
      <form id="setup-form">
        <input id="setup-mode" type="hidden" value="onboard">
        <div id="field-parent-dir" class="field" hidden>
          <label for="setup-parent-dir">Parent directory</label>
          <select id="setup-parent-dir" class="select">${parentOptions}</select>
        </div>
        <div class="field">
          <label for="setup-dir">Repository path</label>
          <input id="setup-dir" class="input" type="text" placeholder="Select a repo on the left (or switch to Create new project)">
        </div>
        <div class="field">
          <label for="setup-slug">URL slug</label>
          <input id="setup-slug" class="input" type="text" placeholder="my-project" required>
        </div>
        <div class="field">
          <label for="setup-name">Display name</label>
          <input id="setup-name" class="input" type="text" placeholder="My Project">
        </div>
        <div class="field">
          <label for="setup-desc">Short description</label>
          <input id="setup-desc" class="input" type="text" placeholder="What this repository does">
        </div>
        <div class="field">
          <label for="setup-ownership">Ownership &amp; theme defaults</label>
          <select id="setup-ownership" class="select">
            <option value="personal">Personal (defaults: spec, audit, design, auth)</option>
            <option value="hackclub">Hack Club (defaults: spec only, custom theme)</option>
          </select>
        </div>

        <div class="field">
          <span style="display:block;font:600 13px var(--font-mono);color:var(--ink);margin-bottom:8px">Personal tools to include</span>
          ${toolCheckboxes}
        </div>

        <div class="field">
          <label class="tool-option" for="opt-submodules">
            <input id="opt-submodules" type="checkbox" checked>
            <span>
              <span class="tool-option__title">Materialize vendor/&lt;tool&gt; checkouts</span><br>
              <span class="tool-option__desc">Locks tool SHAs in spec.tools.lock.json and materializes depth-1 checkouts from the local bare cache (fails open if a private repo cannot be fetched).</span>
            </span>
          </label>
          <label class="tool-option" for="opt-hooks">
            <input id="opt-hooks" type="checkbox" checked>
            <span>
              <span class="tool-option__title">Install auto-sync git hooks</span><br>
              <span class="tool-option__desc">Runs bin/spec-sync --frozen on post-checkout and post-merge to materialize locked SHAs in new worktrees without dirtying spec.tools.lock.json.</span>
            </span>
          </label>
        </div>

        <button type="submit" class="btn btn--primary btn-primary">Onboard repository</button>
      </form>
      <div id="setup-result"></div>
    </div>
  </div>
</main>`

  return renderShell({
    title: "Setup · spec",
    body,
    theme,
    script: SETUP_CLIENT_JS,
  })
}

export function renderBaseSpecHtml({ baseSpec, theme, auth = null, toolkitLinks = [] }) {
  const rightLinks = [
    { href: "/", label: "All projects" },
    { href: "/setup", label: "Setup" },
  ]
  const statusLabel = baseSpec.customized ? "Customized" : "Default"
  const statusCls = baseSpec.customized ? "pill pill--ok" : "pill pill--info"
  const body = `${renderTopbar({ brandHref: "/", brandLabel: "spec", brandTrail: { label: "Base spec", sep: "/" }, centralMode: true, rightLinks, toolkitLinks, showSignOut: Boolean(auth?.mode === "oidc") })}
<main id="main" tabindex="-1" class="page-shell" data-base-app>
  <section class="hero base-head">
    <div>
      <h1 class="hero__title">${escapeHtml(baseSpec.title || "Base spec")}</h1>
      <div class="meta-row">
        <span id="base-status" class="${statusCls}">${statusLabel}</span>
      </div>
    </div>
    <div class="base-actions" role="tablist" aria-label="Base spec mode">
      <button type="button" id="base-tab-view" class="tab is-active" role="tab" aria-selected="true" aria-controls="base-view-panel">View</button>
      <button type="button" id="base-tab-edit" class="tab" role="tab" aria-selected="false" aria-controls="base-edit-panel">Edit</button>
    </div>
  </section>

  <section id="base-view-panel" class="panel" role="tabpanel" aria-labelledby="base-tab-view">
    <article id="base-rendered" class="base-doc prose">${baseSpec.bodyHtml}</article>
  </section>

  <section id="base-edit-panel" class="panel" role="tabpanel" aria-labelledby="base-tab-edit" hidden>
    <form id="base-form">
      <label class="sr-only" for="base-editor">Base spec Markdown</label>
      <textarea id="base-editor" class="textarea base-editor" rows="22" spellcheck="false">${escapeHtml(baseSpec.markdown)}</textarea>
      <div class="base-edit-bar">
        <div class="base-edit-bar__left">
          <button type="submit" id="base-save" class="btn btn--primary btn-primary">Save</button>
          <button type="button" id="base-cancel" class="btn btn--ghost">Cancel</button>
          <button type="button" id="base-reset" class="btn btn--ghost"${baseSpec.customized ? "" : " hidden"}>Reset to default</button>
        </div>
        <span id="base-feedback" class="base-feedback" role="status" aria-live="polite"></span>
      </div>
    </form>
  </section>

  <footer class="site-footer">
    <span class="site-footer__brand">Base spec</span>
    <details class="dev-drawer">
      <summary class="dev-drawer__toggle">Developer &amp; AI endpoints</summary>
      <div class="dev-drawer__body">
        <div class="dev-drawer__group">
          <span class="dev-drawer__label">Endpoints</span>
          <div class="dev-drawer__items">
            <a class="dev-drawer__link" href="/base.md">base.md</a>
            <a class="dev-drawer__link" href="/api/base">api/base</a>
          </div>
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
}) {
  const pillCls =
    statusKind === "ok" ? "pill pill--ok" : statusKind === "error" ? "pill pill--bad" : "pill pill--info"
  const pillLabel =
    statusKind === "ok" ? "Authenticated" : statusKind === "error" ? "Error" : authenticated ? "Signed in" : "OIDC"
  const metaParts = [pillLabel]
  if (displayName && displayName !== email) metaParts.push(displayName)
  if (email && message !== email) metaParts.push(email)
  const metaHtml = `<div class="meta-row">${metaParts
    .map((m, i) => `<span class="${i === 0 ? pillCls : "pill"}">${escapeHtml(m)}</span>`)
    .join("")}</div>`
  const signOutForm = showSignOut
    ? `<form class="topbar-form" method="post" action="/~auth/logout"><button type="submit" class="btn btn--ghost">Sign out</button></form>`
    : ""
  const body = `${renderTopbar({
    brandHref: "/",
    brandLabel: "spec",
    centralMode: true,
    rightLinks: [{ href: "/", label: "Console" }],
    toolkitLinks,
    showSignOut: false,
  })}
<main id="main" tabindex="-1" class="page-shell">
  <section class="panel auth-card">
    <h1 class="hero__title">${escapeHtml(title)}</h1>
    ${metaHtml}
    ${message ? `<p class="card__desc" style="margin-top:12px">${escapeHtml(message)}</p>` : ""}
    <div class="auth-card__actions">
      <a class="btn btn--primary btn-primary" href="${escapeAttr(actionHref)}">${escapeHtml(actionLabel)}</a>
      ${signOutForm}
    </div>
  </section>
</main>`
  return renderShell({ title: `${title} · spec`, body, theme })
}

export function renderNotFoundHtml({ message = "The requested document or route was not found.", backHref = "/", toolkitLinks = [], theme }) {
  const body = `${renderTopbar({ brandHref: backHref, brandLabel: "spec", centralMode: backHref === "/", rightLinks: [{ href: backHref, label: "Back" }], toolkitLinks: backHref === "/" ? toolkitLinks : [] })}
<main id="main" tabindex="-1" class="page-shell">
  <section class="panel" style="max-width:600px;margin:40px auto;text-align:center">
    <h1 class="hero__title">Not found</h1>
    <p class="card__desc" style="margin:10px 0 18px">${escapeHtml(message)}</p>
    <a class="btn btn--primary btn-primary" href="${escapeAttr(backHref)}">Return home</a>
  </section>
</main>`
  return renderShell({ title: "Not found · spec", body, theme })
}
