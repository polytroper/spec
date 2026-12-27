import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { atomicWriteFile, safeReadJson, safeReadText } from "./env.mjs"
import { gitLastCommit } from "./git.mjs"
import { escapeAttr, escapeHtml, extractTitle, renderMarkdownWithMeta, stripCodeFromMarkdown } from "./markdown.mjs"

export const IMAGE_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
}

const TOP_ORDER = [
  "README.md",
  "base-spec.md",
  "engineering-principles.md",
  "ui-ux-principles.md",
  "onboarding-context.md",
  "refactoring-notes.md",
]

const REPO_PREFIX_RE = /^(?:app|adapters|bin|config|db|docs|lib|script|skills|src|test|vendor|\.agents)\//

function normalizeBasePath(basePath) {
  const s = String(basePath || "").trim().replace(/\/+$/, "")
  return s === "/" ? "" : s
}

const LABEL_SPECIAL_WORDS = {
  ai: "AI",
  api: "API",
  adr: "ADR",
  adrs: "ADRs",
  cf: "CF",
  ci: "CI",
  cli: "CLI",
  cose: "COSE",
  css: "CSS",
  dns: "DNS",
  dom: "DOM",
  html: "HTML",
  http: "HTTP",
  https: "HTTPS",
  id: "ID",
  json: "JSON",
  jsonl: "JSONL",
  jwt: "JWT",
  kb: "KB",
  mcp: "MCP",
  oauth: "OAuth",
  oidc: "OIDC",
  pkce: "PKCE",
  png: "PNG",
  pr: "PR",
  rbac: "RBAC",
  sqlite: "SQLite",
  ssh: "SSH",
  sso: "SSO",
  svg: "SVG",
  t3: "T3",
  tls: "TLS",
  ui: "UI",
  url: "URL",
  ux: "UX",
  vps: "VPS",
  wcag: "WCAG",
  webauthn: "WebAuthn",
  xss: "XSS",
}

export function formatNavLabel(raw) {
  const cleaned = String(raw || "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (!cleaned) return ""
  const words = cleaned.split(" ").map((word, idx) => {
    const lower = word.toLowerCase()
    if (Object.hasOwn(LABEL_SPECIAL_WORDS, lower)) return LABEL_SPECIAL_WORDS[lower]
    return idx === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower
  })
  return words.join(" ").replace(/\bUI UX\b/g, "UI/UX")
}

export function formatDocLabel(p) {
  const base = path.basename(String(p || ""), ".md")
  const numbered = /^(\d+)[-_](.+)$/.exec(base)
  if (numbered) {
    return `${numbered[1]} · ${formatNavLabel(numbered[2])}`
  }
  return formatNavLabel(base)
}

export function docHref(basePath, docPath) {
  const bp = normalizeBasePath(basePath)
  const clean = String(docPath || "").replace(/^\/+/, "")
  if (clean === "README.md" || clean === "README") return `${bp}/`
  return `${bp}/${clean.replace(/\.md$/i, "")}`
}

export function safeDocPath(docsRoot, raw) {
  if (typeof raw !== "string" || !raw.trim()) return null
  if (!fs.existsSync(docsRoot)) return null
  let cleaned = raw.trim().replace(/^\/+/, "")
  if (cleaned.includes("\0") || cleaned.includes("\\")) return null
  const parts = cleaned.split("/").filter(Boolean)
  if (!parts.length) return null
  if (parts.some(seg => seg === "." || seg === ".." || seg.startsWith("."))) return null
  cleaned = parts.join("/")
  if (!cleaned.toLowerCase().endsWith(".md")) cleaned += ".md"
  let realRoot
  let realTarget
  try {
    realRoot = fs.realpathSync(docsRoot)
    realTarget = fs.realpathSync(path.resolve(realRoot, cleaned))
  } catch {
    return null
  }
  if (!realTarget.startsWith(realRoot + path.sep)) return null
  if (!realTarget.toLowerCase().endsWith(".md")) return null
  try {
    if (!fs.statSync(realTarget).isFile()) return null
  } catch {
    return null
  }
  return path.relative(realRoot, realTarget).replace(/\\/g, "/")
}

export function safeAssetPath(docsRoot, raw) {
  if (typeof raw !== "string" || !raw.trim()) return null
  if (!fs.existsSync(docsRoot)) return null
  const cleaned = raw.trim().replace(/^\/+/, "")
  if (cleaned.includes("\0") || cleaned.includes("\\")) return null
  const parts = cleaned.split("/").filter(Boolean)
  if (!parts.length) return null
  if (parts.some(seg => seg === "." || seg === ".." || seg.startsWith("."))) return null
  const ext = path.extname(parts[parts.length - 1]).toLowerCase()
  const contentType = IMAGE_TYPES[ext]
  if (!contentType) return null
  let realRoot
  let realTarget
  try {
    realRoot = fs.realpathSync(docsRoot)
    realTarget = fs.realpathSync(path.resolve(realRoot, ...parts))
  } catch {
    return null
  }
  if (!realTarget.startsWith(realRoot + path.sep)) return null
  let stat
  try {
    stat = fs.statSync(realTarget)
  } catch {
    return null
  }
  if (!stat.isFile()) return null
  return {
    relPath: path.relative(realRoot, realTarget).replace(/\\/g, "/"),
    absPath: realTarget,
    contentType,
    size: stat.size,
  }
}

function buildSubTree(dir, rel) {
  if (!fs.existsSync(dir)) return null
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const dirs = entries
    .filter(e => e.isDirectory() && !e.name.startsWith("."))
    .sort((a, b) => a.name.localeCompare(b.name))
  const files = entries
    .filter(e => e.isFile() && !e.name.startsWith(".") && e.name.endsWith(".md") && e.name !== "README.md" && !(rel === "ui" && e.name === "template.md"))
    .sort((a, b) => a.name.localeCompare(b.name))

  const children = []
  for (const d of dirs) {
    const child = buildSubTree(path.join(dir, d.name), `${rel}/${d.name}`)
    if (child) children.push(child)
  }
  for (const f of files) {
    const stem = f.name.slice(0, -3)
    children.push({ kind: "file", name: stem, path: `${rel}/${stem}`, docPath: `${rel}/${f.name}` })
  }
  const hasReadme = fs.existsSync(path.join(dir, "README.md"))
  const index = hasReadme ? `${rel}/README` : null
  const indexDoc = hasReadme ? `${rel}/README.md` : null
  if (!children.length && !index) return null
  return {
    kind: "dir",
    name: path.basename(dir),
    path: rel,
    index,
    indexDoc,
    children,
  }
}

function walkMarkdownFiles(dir, rootDir = dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (ent.name.startsWith(".")) continue
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) walkMarkdownFiles(full, rootDir, out)
    else if (ent.isFile() && ent.name.endsWith(".md")) {
      out.push(path.relative(rootDir, full).replace(/\\/g, "/"))
    }
  }
  return out
}

export function readComments(project, { path: docPath = null, status = null } = {}) {
  const inbox = project.commentsPath
  if (!inbox || !fs.existsSync(inbox)) return []
  const items = []
  for (const line of safeReadText(inbox, "").split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      const entry = JSON.parse(line)
      if (!entry || typeof entry !== "object") continue
      if (docPath && entry.path !== docPath) continue
      if (status && entry.status !== status) continue
      items.push(entry)
    } catch {
      // Ignore malformed line cleanly.
    }
  }
  return items.reverse()
}

export function openCommentCounts(project) {
  const counts = {}
  for (const c of readComments(project, { status: "open" })) {
    const key = c.path || ""
    if (!key) continue
    counts[key] = (counts[key] || 0) + 1
  }
  return counts
}

export function createComment(project, { path: rawPath, anchor = null, heading = null, quote = null, body, author = null }) {
  const cleanBody = String(body ?? "").trim()
  if (!cleanBody) {
    const err = new Error("Comment body is required")
    err.status = 400
    throw err
  }
  const safePath = safeDocPath(project.docsRoot, rawPath) || String(rawPath || "README.md").trim()
  const cleanAnchor = anchor ? String(anchor).trim().slice(0, 200) : null
  const cleanHeading = heading ? String(heading).trim().slice(0, 240) : null
  const cleanQuote = quote ? String(quote).slice(0, 2000).trim() : null
  const entry = {
    id: crypto.randomBytes(4).toString("hex"),
    path: safePath,
    anchor: cleanAnchor || null,
    heading: cleanHeading || null,
    quote: cleanQuote || null,
    body: cleanBody.slice(0, 5000),
    status: "open",
    created_at: new Date().toISOString(),
  }
  if (author) entry.author = String(author).slice(0, 120)

  const inbox = project.commentsPath
  fs.mkdirSync(path.dirname(inbox), { recursive: true })
  fs.appendFileSync(inbox, JSON.stringify(entry) + "\n", "utf8")
  return entry
}

export function setCommentStatus(project, id, nextStatus) {
  if (nextStatus !== "open" && nextStatus !== "resolved") {
    throw new Error(`Invalid comment status "${nextStatus}"`)
  }
  const inbox = project.commentsPath
  if (!inbox || !fs.existsSync(inbox)) return null
  const lines = safeReadText(inbox, "").split(/\r?\n/).filter(l => l.trim().length > 0)
  let updated = null
  const out = lines.map(line => {
    try {
      const obj = JSON.parse(line)
      if (obj && obj.id === id) {
        obj.status = nextStatus
        if (nextStatus === "resolved") obj.resolved_at = new Date().toISOString()
        else delete obj.resolved_at
        updated = obj
      }
      return JSON.stringify(obj)
    } catch {
      return line
    }
  })
  if (!updated) return null
  atomicWriteFile(inbox, out.join("\n") + (out.length ? "\n" : ""))
  return updated
}

export function buildDocTree(project) {
  const docsRoot = project.docsRoot
  const openCounts = openCommentCounts(project)
  if (!fs.existsSync(docsRoot)) {
    return {
      top: [],
      guides: [],
      guidesIndex: null,
      sections: [],
      decisions: [],
      decisionsIndex: null,
      openCounts,
      totalDocs: 0,
      allDocs: [],
    }
  }

  const rootEntries = fs.readdirSync(docsRoot, { withFileTypes: true })
  const rootMds = rootEntries
    .filter(e => e.isFile() && !e.name.startsWith(".") && e.name.endsWith(".md"))
    .map(e => e.name)

  const top = []
  for (const name of TOP_ORDER) {
    if (rootMds.includes(name)) top.push(name)
  }
  for (const name of rootMds.sort()) {
    if (!top.includes(name)) top.push(name)
  }

  const uiTree = fs.existsSync(path.join(docsRoot, "ui"))
    ? buildSubTree(path.join(docsRoot, "ui"), "ui")
    : null
  const guides = uiTree?.children || []
  const guidesIndex = uiTree?.indexDoc || null

  const sections = []
  for (const ent of rootEntries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!ent.isDirectory() || ent.name.startsWith(".")) continue
    if (ent.name === "ui" || ent.name === "decisions") continue
    const tree = buildSubTree(path.join(docsRoot, ent.name), ent.name)
    if (tree) sections.push(tree)
  }

  const decDir = path.join(docsRoot, "decisions")
  const decisions = []
  let decisionsIndex = null
  if (fs.existsSync(decDir)) {
    const decFiles = fs
      .readdirSync(decDir)
      .filter(f => !f.startsWith(".") && f.endsWith(".md") && f !== "template.md")
      .sort()
    if (decFiles.includes("README.md")) {
      decisionsIndex = "decisions/README.md"
      decisions.push("decisions/README.md")
    }
    for (const f of decFiles) {
      if (f === "README.md") continue
      decisions.push(`decisions/${f}`)
    }
  }

  const allDocs = walkMarkdownFiles(docsRoot).filter(p => !p.endsWith("decisions/template.md") && p !== "ui/template.md")
  return {
    top,
    guides,
    guidesIndex,
    sections,
    decisions,
    decisionsIndex,
    openCounts,
    totalDocs: allDocs.length,
    allDocs,
  }
}

export function buildBreadcrumbs(docsRoot, docPath, basePath) {
  const bp = normalizeBasePath(basePath)
  if (!docPath || !docPath.includes("/")) return []
  const parts = docPath.replace(/\.md$/i, "").split("/")
  const crumbs = []
  for (let i = 0; i < parts.length - 1; i++) {
    const seg = parts.slice(0, i + 1)
    const readmeAbs = path.join(docsRoot, ...seg, "README.md")
    const href = fs.existsSync(readmeAbs)
      ? `${bp}/${seg.join("/")}/README`
      : `${bp}/${seg.join("/")}`
    crumbs.push({ name: seg[seg.length - 1].replace(/-/g, " "), href })
  }
  return crumbs
}

export function parseSourcesComment(markdown) {
  const m = stripCodeFromMarkdown(markdown).match(/<!--\s*sources:\s*(.+?)\s*-->/ms)
  if (!m) return null
  return m[1].split(",").map(s => s.trim()).filter(Boolean)
}

export function collectSourceStamps(markdown, repoRoot) {
  const sources = parseSourcesComment(markdown)
  if (!sources || !sources.length) return []
  return sources.map(file => {
    const safe =
      file.startsWith("/") || file.includes("..") || /[^\w.\-/]/.test(file) ? null : file
    if (!safe || !fs.existsSync(path.join(repoRoot, safe))) {
      return { file, stamp: "missing", warn: true }
    }
    const commit = gitLastCommit(repoRoot, safe)
    if (!commit) return { file, stamp: "uncommitted", warn: true }
    return { file, stamp: commit, warn: false }
  })
}

export function renderSourcesFooter(stamps) {
  if (!stamps || !stamps.length) return ""
  const rows = stamps
    .map(s => {
      const cls = s.warn ? " kb-src__stamp--warn" : ""
      return `<li><code class="kb-src__file">${escapeHtml(s.file)}</code><span class="kb-src__stamp${cls}">${escapeHtml(s.stamp)}</span></li>`
    })
    .join("")
  return `<footer class="kb-src"><div class="kb-src__head">Sources — last changed</div><ul class="kb-src__list">${rows}</ul></footer>`
}

function unescapeAttr(val) {
  return String(val || "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
}

function parseImgAttrs(attrStr) {
  const attrs = {}
  for (const m of attrStr.matchAll(/([a-zA-Z0-9-]+)="([^"]*)"/g)) {
    attrs[m[1].toLowerCase()] = unescapeAttr(m[2])
  }
  return attrs
}

function buildPendingFigure(rel, alt) {
  const name = path.basename(rel)
  const caption = alt || path.basename(rel, path.extname(rel)).replace(/[-_]+/g, " ")
  return `<figure class="kb-figure kb-figure--pending"><div class="kb-shot-pending"><span class="kb-shot-pending__tag">Screenshot pending</span><span class="kb-shot-pending__name">${escapeHtml(name)}</span></div><figcaption>${escapeHtml(caption)}</figcaption></figure>`
}

function resolveDocRelative(docDir, rawTarget) {
  const base = docDir && docDir !== "." ? `/${docDir}` : "/"
  return path.posix.resolve(base, rawTarget).replace(/^\/+/, "")
}

export function rewriteHtmlRefs(html, { docsRoot, docDir = ".", basePath = "" }) {
  const bp = normalizeBasePath(basePath)
  let out = String(html || "")

  // 1. Rewrite relative .md anchor links.
  out = out.replace(/<a href="([^"]+)"/g, (full, rawHref) => {
    const href = unescapeAttr(rawHref)
    if (/^(?:#|https?:|mailto:|\/)/i.test(href)) return full
    const hashIdx = href.indexOf("#")
    const filePart = hashIdx === -1 ? href : href.slice(0, hashIdx)
    const frag = hashIdx === -1 ? "" : href.slice(hashIdx + 1)
    if (!filePart.toLowerCase().endsWith(".md")) return full
    const rel = resolveDocRelative(docDir, filePart)
    const nextHref = `${docHref(bp, rel)}${frag ? `#${frag}` : ""}`
    return `<a href="${escapeAttr(nextHref)}"`
  })

  // 2. Promote standalone <p><img ...></p> to <figure> (or pending placeholder).
  out = out.replace(/<p>\s*<img\s+([^>]+?)>\s*<\/p>/g, (full, attrStr) => {
    const attrs = parseImgAttrs(attrStr)
    const src = attrs.src || ""
    if (!src || /^(?:https?:|data:|\/)/i.test(src)) return full
    const rel = resolveDocRelative(docDir, src)
    const alt = (attrs.alt || "").trim()
    const abs = path.join(docsRoot, rel)
    const exists = Boolean(safeAssetPath(docsRoot, rel) && fs.existsSync(abs))
    if (!exists) {
      return buildPendingFigure(rel, alt)
    }
    const imgSrc = `${bp}/asset/${rel}`
    const titleAttr = attrs.title ? ` title="${escapeAttr(attrs.title)}"` : ""
    const imgTag = `<img src="${escapeAttr(imgSrc)}" alt="${escapeAttr(alt)}" loading="lazy"${titleAttr}>`
    if (alt) {
      return `<figure class="kb-figure">${imgTag}<figcaption>${escapeHtml(alt)}</figcaption></figure>`
    }
    return `<figure class="kb-figure">${imgTag}</figure>`
  })

  // 3. Rewrite inline (non-standalone) relative <img> tags.
  out = out.replace(/<img\s+([^>]+?)>/g, (full, attrStr) => {
    const attrs = parseImgAttrs(attrStr)
    const src = attrs.src || ""
    if (!src || /^(?:https?:|data:|\/)/i.test(src)) return full
    const rel = resolveDocRelative(docDir, src)
    const alt = (attrs.alt || "").trim()
    if (!safeAssetPath(docsRoot, rel)) {
      return buildPendingFigure(rel, alt)
    }
    const imgSrc = `${bp}/asset/${rel}`
    const titleAttr = attrs.title ? ` title="${escapeAttr(attrs.title)}"` : ""
    return `<img src="${escapeAttr(imgSrc)}" alt="${escapeAttr(alt)}" loading="lazy"${titleAttr}>`
  })

  return out
}

export function renderKbDocument(project, docPath, { basePath = "" } = {}) {
  const safe = safeDocPath(project.docsRoot, docPath)
  if (!safe) return null
  const abs = path.join(project.docsRoot, safe)
  const raw = fs.readFileSync(abs, "utf8")
  const title = extractTitle(raw, formatDocLabel(safe))
  const rendered = renderMarkdownWithMeta(raw)
  const rewritten = rewriteHtmlRefs(rendered.html, {
    docsRoot: project.docsRoot,
    docDir: path.posix.dirname(safe),
    basePath,
  })
  const sources = collectSourceStamps(raw, project.repoRoot)
  const footer = renderSourcesFooter(sources)
  return {
    path: safe,
    title,
    hasH1: rendered.hasH1,
    headings: rendered.headings,
    html: rewritten + footer,
    breadcrumbs: buildBreadcrumbs(project.docsRoot, safe, basePath),
    raw,
    sources,
  }
}

export function buildKbIndex(project, { basePath = "/~spec", centralMode = false } = {}) {
  const bp = normalizeBasePath(basePath)
  const tree = buildDocTree(project)
  const openComments = readComments(project, { status: "open" })
  const docs = tree.allDocs.map(relPath => {
    const abs = path.join(project.docsRoot, relPath)
    const raw = safeReadText(abs, "")
    const title = extractTitle(raw, formatDocLabel(relPath))
    const sources = parseSourcesComment(raw) || []
    let category = "doc"
    if (relPath.startsWith("decisions/")) category = "adr"
    else if (relPath.startsWith("ui/")) category = "ui-guide"
    else if (!relPath.includes("/")) category = "overview"
    return {
      path: relPath,
      title,
      category,
      url: docHref(bp, relPath),
      rawUrl: `${bp}/raw/${relPath}`,
      openComments: tree.openCounts[relPath] || 0,
      sources,
    }
  })

  return {
    slug: project.slug,
    name: project.name,
    description: project.description,
    ownership: project.ownership,
    themePolicy: project.themePolicy,
    tools: project.tools,
    basePath: `${bp}/`,
    baseSpecUrl: centralMode ? "/base.md" : `${bp}/base.md`,
    baseSpecHtmlUrl: centralMode ? "/base" : `${bp}/base.md`,
    llmsUrl: `${bp}/llms.txt`,
    commentsUrl: `${bp}/comments.json`,
    totalDocs: docs.length,
    openCommentsCount: openComments.length,
    docs,
  }
}

export function renderLlmsTxt(project, { basePath = "/~spec", centralMode = false } = {}) {
  const idx = buildKbIndex(project, { basePath, centralMode })
  const lines = [
    `# ${project.name}`,
    "",
    `> ${project.description || `Knowledgebase for ${project.name}.`}`,
    "",
    `Base URL: ${idx.basePath}`,
    `Base Spec: ${idx.baseSpecUrl}`,
    `Index JSON: ${idx.basePath}index.json`,
    `Open Comments: ${idx.openCommentsCount} (${idx.commentsUrl})`,
    "",
  ]
  const groups = [
    ["Overview", idx.docs.filter(d => d.category === "overview")],
    ["Interface guides", idx.docs.filter(d => d.category === "ui-guide")],
    ["Docs", idx.docs.filter(d => d.category === "doc")],
    ["Architecture Decisions", idx.docs.filter(d => d.category === "adr")],
  ]
  for (const [label, items] of groups) {
    if (!items.length) continue
    lines.push(`## ${label}`, "")
    for (const d of items) {
      const note = d.openComments > 0 ? ` (${d.openComments} open comment${d.openComments === 1 ? "" : "s"})` : ""
      lines.push(`- [${d.title}](${d.rawUrl})${note}`)
    }
    lines.push("")
  }
  return lines.join("\n")
}

function expandBraces(spec) {
  const m = /^([^{]*)\{([^{}]+)\}(.*)$/.exec(spec)
  if (!m) return [spec]
  const [, pre, inner, post] = m
  return inner.split(",").flatMap(part => expandBraces(`${pre}${part.trim()}${post}`))
}

export function checkKb(project) {
  const rootDir = project.repoRoot
  const docsRoot = project.docsRoot
  const findings = []

  if (!fs.existsSync(docsRoot)) {
    findings.push({
      severity: "high",
      kind: "MISSING_DOCS_DIR",
      file: project.docsDir,
      msg: `Docs directory "${project.docsDir}" does not exist`,
    })
    return { ok: false, findings, stats: { totalDocs: 0, adrs: 0, openComments: 0 } }
  }

  // 1. UI guide <!-- sources: ... --> and required section validation
  const uiDir = path.join(docsRoot, "ui")
  if (fs.existsSync(uiDir)) {
    for (const rel of walkMarkdownFiles(uiDir, docsRoot)) {
      const base = path.basename(rel)
      if (rel === "ui/MAINTAINING.md" || rel === "ui/template.md" || base === "MAINTAINING.md" || base === "template.md") continue
      const md = safeReadText(path.join(docsRoot, rel), "")
      const sources = parseSourcesComment(md)
      if (!sources || !sources.length) {
        findings.push({
          severity: "med",
          kind: "MISSING_SOURCES_COMMENT",
          file: `${project.docsDir}/${rel}`,
          msg: "UI guide is missing <!-- sources: ... --> header comment",
        })
      } else {
        for (const src of sources) {
          if (src.startsWith("/") || src.includes("..") || /[^\w.\-/]/.test(src)) {
            findings.push({
              severity: "med",
              kind: "INVALID_SOURCE_PATH",
              file: `${project.docsDir}/${rel}`,
              msg: `Declared source path "${src}" is not a clean repo-relative path`,
            })
          } else if (!fs.existsSync(path.join(rootDir, src))) {
            findings.push({
              severity: "high",
              kind: "MISSING_SOURCE",
              file: `${project.docsDir}/${rel}`,
              msg: `Declared source file "${src}" does not exist on disk`,
            })
          }
        }
      }

      if (rel !== "ui/README.md" && rel !== "ui/components/README.md") {
        const missing = []
        if (!/^##\s+Purpose\b/im.test(md)) missing.push("Purpose")
        if (!/^##\s+(?:Expected\s+User\s+Interactions|User\s+Interactions|Interactions)\b/im.test(md)) {
          missing.push("Expected User Interactions")
        }
        if (!/^##\s+(?:Decision\s+Log|Decisions)\b/im.test(md)) missing.push("Decision Log")
        if (missing.length) {
          findings.push({
            severity: "med",
            kind: "MISSING_UI_SPEC_SECTION",
            file: `${project.docsDir}/${rel}`,
            msg: `UI spec page is missing required section(s): ${missing.join(", ")}`,
          })
        }
      }
    }
  }

  // 2. ADR integrity
  const decDir = path.join(docsRoot, "decisions")
  let adrCount = 0
  if (fs.existsSync(decDir)) {
    const readmeText = safeReadText(path.join(decDir, "README.md"), "")
    const adrFiles = fs.readdirSync(decDir).filter(f => /^\d{4}-.*\.md$/.test(f)).sort()
    adrCount = adrFiles.length
    const adrSet = new Set(adrFiles)
    const indexed = new Set()

    for (const m of readmeText.matchAll(/\]\((\d{4}-[^)#]+\.md)(?:#[^)]*)?\)/g)) {
      const target = m[1]
      indexed.add(target)
      if (!adrSet.has(target)) {
        findings.push({
          severity: "high",
          kind: "BROKEN_ADR_INDEX_LINK",
          file: `${project.docsDir}/decisions/README.md`,
          msg: `ADR index links to missing file "${target}"`,
        })
      }
    }
    for (const f of adrFiles) {
      if (!indexed.has(f)) {
        findings.push({
          severity: "high",
          kind: "UNINDEXED_ADR",
          file: `${project.docsDir}/decisions/${f}`,
          msg: `ADR "${f}" is not linked in docs/decisions/README.md`,
        })
      }
    }

    const statuses = new Map()
    const supersedesRefs = []
    for (const f of adrFiles) {
      const text = safeReadText(path.join(decDir, f), "")
      const statusMatch = /^\s*-\s*\*\*Status:\*\*\s*(.+)$/im.exec(text)
      const statusLine = statusMatch ? statusMatch[1].trim() : ""
      statuses.set(f, statusLine)
      for (const sm of statusLine.matchAll(/supersedes\s+(?:\[[^\]]*\]\()?(\d{4}-[^)\s]+\.md)/gi)) {
        supersedesRefs.push({ from: f, to: sm[1] })
      }
      if (/^superseded\b/i.test(statusLine)) continue
      const evMatch = /^##\s+Evidence\s*$([\s\S]*?)(?=^##\s+|(?![\s\S]))/m.exec(text)
      const evSection = evMatch ? evMatch[1] : ""
      for (const line of evSection.split(/\r?\n/)) {
        if (/git\s+show/i.test(line)) continue
        for (const clause of line.split(";")) {
          if (/\b(?:removed|deleted)\b/i.test(clause)) continue
          for (const bm of clause.matchAll(/`([^`]+)`/g)) {
            const before = clause.slice(0, bm.index)
            if (/\b(?:no|without)\s+(?:`[^`]+`\s*(?:,|or|and)\s*)*$/i.test(before)) continue
            let token = bm[1].trim()
            if (!token || token.includes(" ") || token.includes("*") || token.includes("<") || token.includes("[")) continue
            token = token.replace(/:\d+(?:-\d+)?$/, "").replace(/#.*$/, "")
            if (!REPO_PREFIX_RE.test(token)) continue
            for (const candidate of expandBraces(token)) {
              if (candidate.includes("{") || candidate.includes("}")) continue
              if (!fs.existsSync(path.join(rootDir, candidate))) {
                findings.push({
                  severity: "med",
                  kind: "BROKEN_EVIDENCE_PATH",
                  file: `${project.docsDir}/decisions/${f}`,
                  msg: `Evidence path "${candidate}" does not exist on disk`,
                })
              }
            }
          }
        }
      }
    }
    for (const ref of supersedesRefs) {
      const targetStatus = statuses.get(ref.to)
      if (targetStatus !== undefined && !/superseded/i.test(targetStatus)) {
        findings.push({
          severity: "med",
          kind: "ASYMMETRIC_SUPERSEDE",
          file: `${project.docsDir}/decisions/${ref.to}`,
          msg: `${ref.from} declares it supersedes ${ref.to}, but ${ref.to} status is "${targetStatus}"`,
        })
      }
    }
  }

  // 3. Relative markdown cross-links
  const allDocs = walkMarkdownFiles(docsRoot).filter(r => r !== "decisions/template.md" && r !== "ui/template.md")
  for (const rel of allDocs) {
    const abs = path.join(docsRoot, rel)
    const dir = path.dirname(abs)
    const prose = safeReadText(abs, "").replace(/```[\s\S]*?```/g, "")
    for (const m of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
      const href = m[1].trim()
      if (/^(?:https?:|mailto:|#|\/)/i.test(href)) continue
      const target = href.split("#")[0]
      if (!target || !target.endsWith(".md")) continue
      if (!fs.existsSync(path.resolve(dir, target))) {
        findings.push({
          severity: "high",
          kind: "BROKEN_DOC_LINK",
          file: `${project.docsDir}/${rel}`,
          msg: `Relative markdown link "${href}" does not resolve to an existing file`,
        })
      }
    }
  }

  // 4. Screenshot manifest check
  const manifestPath = path.join(docsRoot, "ui/screenshots.manifest.json")
  const manifest = safeReadJson(manifestPath, null)
  if (manifest) {
    const shots = Array.isArray(manifest.shots) ? manifest.shots : []
    const seenImgs = new Set()
    let actualCaptured = 0
    for (const shot of shots) {
      const imgRel = String(shot?.img || "").replace(/\\/g, "/")
      if (!imgRel) continue
      seenImgs.add(imgRel)
      const exists = fs.existsSync(path.join(docsRoot, "ui", imgRel))
      if (exists) actualCaptured++
      if (Boolean(shot.captured) !== exists) {
        findings.push({
          severity: "med",
          kind: "MANIFEST_DRIFT",
          file: `${project.docsDir}/ui/screenshots.manifest.json`,
          msg: `Manifest says captured=${Boolean(shot.captured)} for "${imgRel}", but file exists=${exists}`,
        })
      }
    }
    if (manifest.total_count != null && Number(manifest.total_count) !== shots.length) {
      findings.push({
        severity: "med",
        kind: "MANIFEST_COUNT_DRIFT",
        file: `${project.docsDir}/ui/screenshots.manifest.json`,
        msg: `total_count=${manifest.total_count} does not match shots.length=${shots.length}`,
      })
    }
    if (manifest.captured_count != null && Number(manifest.captured_count) !== actualCaptured) {
      findings.push({
        severity: "med",
        kind: "MANIFEST_COUNT_DRIFT",
        file: `${project.docsDir}/ui/screenshots.manifest.json`,
        msg: `captured_count=${manifest.captured_count} does not match actual files on disk (${actualCaptured})`,
      })
    }
    if (fs.existsSync(uiDir)) {
      for (const rel of walkMarkdownFiles(uiDir, docsRoot)) {
        const abs = path.join(docsRoot, rel)
        const dir = path.dirname(abs)
        const prose = safeReadText(abs, "").replace(/```[\s\S]*?```/g, "")
        for (const m of prose.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) {
          const src = m[1].trim()
          if (/^(?:https?:|data:|\/)/i.test(src)) continue
          const imgKey = path.relative(uiDir, path.resolve(dir, src)).replace(/\\/g, "/")
          if (!seenImgs.has(imgKey)) {
            findings.push({
              severity: "low",
              kind: "UNMANIFESTED_SCREENSHOT",
              file: `${project.docsDir}/${rel}`,
              msg: `Markdown references "${src}" which is not listed in screenshots.manifest.json`,
            })
          }
        }
      }
    }
  }

  // 5. Open KB comments
  const openComments = readComments(project, { status: "open" })
  for (const c of openComments) {
    findings.push({
      severity: "med",
      kind: "OPEN_KB_COMMENT",
      file: c.path || project.commentsFile,
      msg: `Open KB comment (${c.id || "?"}): ${String(c.body || "").slice(0, 140)}`,
    })
  }

  const failing = findings.some(f => f.severity === "high" || f.severity === "med")
  return {
    ok: !failing,
    findings,
    stats: {
      totalDocs: allDocs.length,
      adrs: adrCount,
      openComments: openComments.length,
    },
  }
}
