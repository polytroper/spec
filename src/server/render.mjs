// Zero hardcoded hex colors allowed in this file.
// All styling comes from renderThemeCss(theme) + SPEC_STYLES.
import { escapeAttr, escapeHtml } from "../core/markdown.mjs"
import { docHref, formatDocLabel } from "../core/kb.mjs"
import { renderThemeCss } from "../theme/palette.mjs"
import { SPEC_STYLES } from "./styles.mjs"
import { FLEET_FILTER_JS, KB_CLIENT_JS, SETUP_CLIENT_JS } from "./client.mjs"

function renderShell({ title, body, theme, script = "" }) {
  const themeCss = renderThemeCss(theme)
  const scriptTag = script ? `<script>${script}</script>` : ""
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>${escapeHtml(title)}</title>
  <style>${themeCss}\n${SPEC_STYLES}</style>
</head>
<body>
  <a class="skip-link" href="#main">Skip to main content</a>
  ${body}
  ${scriptTag}
</body>
</html>
`
}

function renderTopbar({ brandHref = "/", brandLabel = "spec", centralMode = true, rightLinks = [] }) {
  const linksHtml = rightLinks
    .map(l => {
      const cls = l.accent ? "nav-link nav-link--accent" : "nav-link"
      return `<a class="${cls}" href="${escapeAttr(l.href)}">${escapeHtml(l.label)}</a>`
    })
    .join("")
  const navAria = centralMode ? "Primary navigation" : "Knowledgebase navigation"
  return `<header class="topbar">
  <div class="topbar__left">
    <a class="brand" href="${escapeAttr(brandHref)}"><span class="brand__mark" aria-hidden="true">◆</span><span>${escapeHtml(brandLabel)}</span></a>
  </div>
  <nav class="topbar__right" aria-label="${navAria}">${linksHtml}</nav>
</header>`
}

function renderTreeNode(node, { currentPath, openCounts, basePath, depth = 0 }) {
  if (node.kind === "dir") {
    const inside =
      currentPath === node.indexDoc || currentPath.startsWith(`${node.path}/`)
    const openAttr = inside ? " open" : ""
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
      <summary class="kb__dir-head" style="--d:${depth}"><span class="kb__dir-name">${escapeHtml(node.name.replace(/-/g, " "))}</span></summary>
      ${indexHtml}${kids}
    </details>`
  }
  const isCur = currentPath === node.docPath
  const count = openCounts[node.docPath] || 0
  const badge = count > 0 ? `<span class="kb__badge">${count}</span>` : ""
  return `<div class="kb__nav-item"><a class="kb__link kb__link--guide${isCur ? " is-current" : ""}" href="${escapeAttr(docHref(basePath, node.docPath))}" style="--d:${depth}"><span>${escapeHtml(formatDocLabel(node.name))}</span>${badge}</a></div>`
}

export function renderFleetHtml({ projects = [], theme, cfStatus = null, version = "0.1.0" }) {
  const rightLinks = [
    { href: "/~/spec/", label: "/~/spec/" },
    { href: "/setup", label: "+ Setup / Onboard", accent: true },
  ]
  const cardsHtml = projects.length
    ? projects
        .map(p => {
          const base = `/${encodeURIComponent(p.slug)}/`
          const ownerCls = p.ownership === "hackclub" ? "pill--custom" : "pill--info"
          const toolsPills = (p.tools || [])
            .map(t => `<span class="pill">${escapeHtml(t)}</span>`)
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
              <h3 class="card__title"><a href="${escapeAttr(base)}">${escapeHtml(p.name)}</a></h3>
              ${openBadge}
            </div>
            <p class="card__desc">${escapeHtml(p.description || "Project knowledgebase and ADR index.")}</p>
            <div class="card__meta">
              <span class="pill ${ownerCls}">${escapeHtml(p.ownership)}</span>
              ${toolsPills}
            </div>
            ${previewsHtml}
            <div class="card__links">
              <a class="btn btn--sm btn--primary" href="${escapeAttr(base)}">Open KB</a>
              <a class="btn btn--sm btn--ghost" href="${escapeAttr(`${base}index.json`)}">index.json</a>
              <a class="btn btn--sm btn--ghost" href="${escapeAttr(`${base}llms.txt`)}">llms.txt</a>
            </div>
          </article>`
        })
        .join("\n")
    : `<div class="empty-state">No projects registered yet. Open <a href="/setup">Setup</a> to create or onboard a repository.</div>`

  const themeBadge =
    theme.mode === "polytroper-design"
      ? `<span class="pill pill--ok">design: polytroper/design (${escapeHtml(theme.paletteName || "indy")})</span>`
      : theme.mode === "polytroper-palette"
        ? `<span class="pill pill--ok">palette: polytroper/palette</span>`
        : `<span class="pill pill--info">theme: neutral fallback</span>`
  const authBadge = cfStatus?.accessEnabled
    ? `<span class="pill pill--ok">auth: Cloudflare JWT</span>`
    : `<span class="pill pill--info">auth: ${escapeHtml(cfStatus?.authMode || "local")}</span>`

  const body = `${renderTopbar({ brandHref: "/", brandLabel: "spec", centralMode: true, rightLinks })}
<main id="main" class="page-shell">
  <section class="hero">
    <div>
      <h1 class="hero__title">spec knowledgebase console</h1>
      <p class="hero__sub">Wiki-style project documentation for both AI agents and human reviewers, served centrally here and simultaneously under <code>/~/spec/</code> in every project dev environment.</p>
      <div class="meta-row">
        <span class="pill pill--info">${projects.length} project${projects.length === 1 ? "" : "s"}</span>
        ${themeBadge}
        ${authBadge}
      </div>
    </div>
    <div>
      <a class="btn btn--primary" href="/setup">Onboard or create project</a>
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
    <span>spec v${escapeHtml(version)} · zero-dependency Node ESM</span>
    <span><a href="/~/spec/">self spec (/~/spec/)</a> · <a href="/~/spec/llms.txt">llms.txt</a> · <a href="/api/projects">api/projects</a></span>
  </footer>
</main>`

  return renderShell({
    title: "spec — Knowledgebase Console",
    body,
    theme,
    script: FLEET_FILTER_JS,
  })
}

export function renderKbHtml({ project, tree, doc, basePath = "/~/spec", centralMode = false, theme, devPreviews = [] }) {
  const bp = basePath.replace(/\/+$/, "")
  const homeHref = `${bp}/`
  const currentPath = doc?.path || ""
  const openCounts = tree?.openCounts || {}
  const pageOpenCount = openCounts[currentPath] || 0

  const topLinks = (tree.top || [])
    .map(p => {
      const label = p === "README.md" ? "README" : formatDocLabel(p)
      const isCur = p === currentPath
      const count = openCounts[p] || 0
      const badge = count > 0 ? `<span class="kb__badge">${count}</span>` : ""
      return `<div class="kb__nav-item"><a class="kb__link${isCur ? " is-current" : ""}" href="${escapeAttr(docHref(bp, p))}"><span>${escapeHtml(label)}</span>${badge}</a></div>`
    })
    .join("")

  let guidesHtml = ""
  if ((tree.guides && tree.guides.length) || tree.guidesIndex) {
    const head = tree.guidesIndex
      ? `<div class="kb__nav-item"><a class="kb__group kb__group--link${currentPath === tree.guidesIndex ? " is-current" : ""}" href="${escapeAttr(docHref(bp, tree.guidesIndex))}">Interface guides</a></div>`
      : `<div class="kb__group">Interface guides</div>`
    const items = (tree.guides || [])
      .map(n => renderTreeNode(n, { currentPath, openCounts, basePath: bp, depth: 0 }))
      .join("")
    guidesHtml = `${head}${items}`
  }

  const extraSectionsHtml = (tree.sections || [])
    .map(sec => {
      const head = sec.indexDoc
        ? `<div class="kb__nav-item"><a class="kb__group kb__group--link${currentPath === sec.indexDoc ? " is-current" : ""}" href="${escapeAttr(docHref(bp, sec.indexDoc))}">${escapeHtml(sec.name.replace(/-/g, " "))}</a></div>`
        : `<div class="kb__group">${escapeHtml(sec.name.replace(/-/g, " "))}</div>`
      const items = sec.children
        .map(ch => renderTreeNode(ch, { currentPath, openCounts, basePath: bp, depth: 0 }))
        .join("")
      return `${head}${items}`
    })
    .join("")

  let decisionsHtml = ""
  if (tree.decisions && tree.decisions.length) {
    const openAttr = currentPath.startsWith("decisions/") ? " open" : ""
    const items = tree.decisions
      .map(p => {
        const isCur = p === currentPath
        const count = openCounts[p] || 0
        const badge = count > 0 ? `<span class="kb__badge">${count}</span>` : ""
        return `<div class="kb__nav-item"><a class="kb__link kb__link--adr${isCur ? " is-current" : ""}" href="${escapeAttr(docHref(bp, p))}"><span>${escapeHtml(formatDocLabel(p))}</span>${badge}</a></div>`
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
          .map(c => `<span class="kb__crumb-sep" aria-hidden="true">/</span><a href="${escapeAttr(c.href)}">${escapeHtml(c.name)}</a>`)
          .join("")}
      </nav>`
    : ""

  const rawHref = currentPath ? `${bp}/raw/${currentPath}` : `${bp}/index.json`
  const aiBar = `<div class="kb-ai-bar">
    <span>AI endpoints:</span>
    <a href="${escapeAttr(rawHref)}">raw markdown</a>
    <a href="${escapeAttr(`${bp}/index.json`)}">index.json</a>
    <a href="${escapeAttr(`${bp}/llms.txt`)}">llms.txt</a>
    <a href="${escapeAttr(`${bp}/comments.json`)}">comments.json</a>
  </div>`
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
        { href: "/setup", label: "Setup" },
        { href: `${bp}/llms.txt`, label: "llms.txt" },
      ]
    : [
        { href: `${bp}/index.json`, label: "index.json" },
        { href: `${bp}/llms.txt`, label: "llms.txt" },
      ]

  const body = `${renderTopbar({
    brandHref: centralMode ? "/" : homeHref,
    brandLabel: centralMode ? `spec / ${project.slug}` : `${project.name} · spec`,
    centralMode,
    rightLinks,
  })}
<div class="kb-shell" data-kb-root data-doc-path="${escapeAttr(currentPath || "README.md")}" data-base-path="${escapeAttr(bp)}">
  <aside class="kb__nav">
    <a class="kb__nav-brand" href="${escapeAttr(homeHref)}"><span class="brand__mark" aria-hidden="true">◆</span><span>${escapeHtml(project.name)}</span></a>
    <div class="kb__filter">
      <label class="sr-only" for="kb-nav-filter">Filter docs</label>
      <input id="kb-nav-filter" class="input" type="search" placeholder="Filter docs..." data-kb-filter>
    </div>
    <nav class="kb__tree" aria-label="Documents">
      <div class="kb__group">Overview</div>
      ${topLinks}
      ${guidesHtml}
      ${extraSectionsHtml}
      ${decisionsHtml}
    </nav>
  </aside>

  <main id="main" class="kb__main">
    ${crumbsHtml}
    ${aiBar}
    ${previewsBar}
    <article class="kb__content prose" data-kb-content>${articleHtml}</article>
  </main>

  <aside class="kb__comments" aria-label="Comments">
    <div class="kb__comments-head">
      <span>Comments</span>
      <span class="pill" data-kb-open-count>${pageOpenCount}</span>
    </div>
    <p class="kb__comments-hint">Select text in the document to comment inline, or leave a page note below.</p>
    <button type="button" class="btn btn--sm kb__page-note-btn" data-kb-page-note>+ Add page note</button>
    <div data-kb-comments-list>
      <p class="kb__comments-empty">No comments on this page yet.</p>
    </div>
  </aside>
</div>`

  return renderShell({
    title: `${doc?.title || project.name} · ${project.name} spec`,
    body,
    theme,
    script: KB_CLIENT_JS,
  })
}

export function renderSetupHtml({ scanDirs = [], toolsCatalog = [], theme }) {
  const rightLinks = [
    { href: "/", label: "All projects" },
    { href: "/~/spec/", label: "/~/spec/" },
  ]
  const toolCheckboxes = toolsCatalog
    .map(t => {
      const visBadge =
        t.visibility === "private"
          ? `<span class="pill pill--warn">private</span>`
          : `<span class="pill pill--ok">public</span>`
      const requiredNote = t.id === "spec" ? " (core)" : ""
      return `<label class="tool-option" for="tool-${escapeAttr(t.id)}">
        <input id="tool-${escapeAttr(t.id)}" type="checkbox" name="tool" value="${escapeAttr(t.id)}" checked>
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

  const body = `${renderTopbar({ brandHref: "/", brandLabel: "spec / setup", centralMode: true, rightLinks })}
<main id="main" class="page-shell" data-setup-app>
  <section class="hero">
    <div>
      <h1 class="hero__title">Setup &amp; onboard repository</h1>
      <p class="hero__sub">Initialize a new project with the default personal tool loadout, or onboard an existing repository while preserving every existing doc and AI guide.</p>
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
        <p class="field__hint">Select a repository to inspect its stack, ownership, AI context, and existing personal tools.</p>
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
              <span class="tool-option__title">Install vendor/&lt;tool&gt; submodules</span><br>
              <span class="tool-option__desc">Fails open with a warning if a private submodule cannot be fetched.</span>
            </span>
          </label>
          <label class="tool-option" for="opt-hooks">
            <input id="opt-hooks" type="checkbox" checked>
            <span>
              <span class="tool-option__title">Install auto-sync git hooks</span><br>
              <span class="tool-option__desc">Runs cooldown-throttled bin/spec-sync on post-checkout and post-merge (leaves bumps unstaged).</span>
            </span>
          </label>
        </div>

        <button type="submit" class="btn btn--primary">Onboard repository</button>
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

export function renderNotFoundHtml({ message = "The requested document or route was not found.", backHref = "/", theme }) {
  const body = `${renderTopbar({ brandHref: backHref, brandLabel: "spec", centralMode: backHref === "/", rightLinks: [{ href: backHref, label: "Back" }] })}
<main id="main" class="page-shell">
  <section class="panel" style="max-width:600px;margin:40px auto;text-align:center">
    <h1 class="hero__title">Not found</h1>
    <p class="card__desc" style="margin:10px 0 18px">${escapeHtml(message)}</p>
    <a class="btn btn--primary" href="${escapeAttr(backHref)}">Return home</a>
  </section>
</main>`
  return renderShell({ title: "Not found · spec", body, theme })
}
