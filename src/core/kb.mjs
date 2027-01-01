import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { atomicWriteFile, safeReadJson, safeReadText } from "./env.mjs"
import { gitLastCommit } from "./git.mjs"
import { escapeAttr, escapeHtml, extractTitle, renderMarkdownWithMeta } from "./markdown.mjs"
import {
  KB_SCHEMA_VERSION,
  collectDiffFiles,
  collectSpecUnchangedWaivers,
  extractEvidencePaths,
  parseSourcesComment,
  resolveCommentsStorage,
  resolveGovernance,
  walkMarkdownFiles,
} from "./resolver.mjs"

export { parseSourcesComment, resolveCommentsStorage }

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

function readJsonlEntries(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return []
  const items = []
  for (const line of safeReadText(filePath, "").split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      const entry = JSON.parse(line)
      if (entry && typeof entry === "object") items.push(entry)
    } catch {
      // Ignore malformed line cleanly.
    }
  }
  return items
}

function writeJsonlEntries(filePath, entries) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const text = entries.map(e => JSON.stringify(e)).join("\n") + (entries.length ? "\n" : "")
  atomicWriteFile(filePath, text)
}

function mergeLegacyIntoPrimary(storage) {
  if (!storage.shared || !storage.legacyPath || !fs.existsSync(storage.legacyPath)) return
  const primaryEntries = readJsonlEntries(storage.primaryPath)
  const seenIds = new Set(primaryEntries.map(e => e.id).filter(Boolean))
  const legacyEntries = readJsonlEntries(storage.legacyPath)
  const missing = legacyEntries.filter(e => !e.id || !seenIds.has(e.id))
  if (!missing.length && fs.existsSync(storage.primaryPath)) return
  if (!fs.existsSync(storage.primaryPath) && !legacyEntries.length) return
  writeJsonlEntries(storage.primaryPath, [...primaryEntries, ...missing])
}

export function readComments(project, { path: docPath = null, status = null } = {}) {
  const storage = resolveCommentsStorage(project)
  const seen = new Set()
  const items = []
  for (const entry of readJsonlEntries(storage.primaryPath)) {
    if (entry.id) seen.add(entry.id)
    items.push(entry)
  }
  if (storage.legacyPath && fs.existsSync(storage.legacyPath)) {
    for (const entry of readJsonlEntries(storage.legacyPath)) {
      if (entry.id && seen.has(entry.id)) continue
      if (entry.id) seen.add(entry.id)
      items.push(entry)
    }
  }
  return items
    .filter(entry => {
      if (docPath && entry.path !== docPath) return false
      if (status && entry.status !== status) return false
      return true
    })
    .reverse()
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

export function createComment(project, {
  path: rawPath,
  anchor = null,
  heading = null,
  quote = null,
  prefix = null,
  suffix = null,
  selector = null,
  body,
  author = null,
}) {
  const cleanBody = String(body ?? "").trim()
  if (!cleanBody) {
    const err = new Error("Comment body is required")
    err.status = 400
    throw err
  }
  const safePath = safeDocPath(project.docsRoot, rawPath) || String(rawPath || "README.md").trim()
  const cleanAnchor = anchor ? String(anchor).trim().slice(0, 200) : null
  const cleanHeading = heading ? String(heading).trim().slice(0, 240) : null
  const rawQuote = quote ?? selector?.exact ?? null
  const cleanQuote = rawQuote ? String(rawQuote).slice(0, 2000).trim() : null
  const rawPrefix = prefix ?? selector?.prefix ?? null
  const rawSuffix = suffix ?? selector?.suffix ?? null
  const cleanPrefix = cleanQuote && rawPrefix ? String(rawPrefix).replace(/\s+/g, " ").slice(-64) : null
  const cleanSuffix = cleanQuote && rawSuffix ? String(rawSuffix).replace(/\s+/g, " ").slice(0, 64) : null
  const entry = {
    id: crypto.randomBytes(4).toString("hex"),
    path: safePath,
    anchor: cleanAnchor || null,
    heading: cleanHeading || null,
    quote: cleanQuote || null,
    ...(cleanQuote
      ? {
          prefix: cleanPrefix || null,
          suffix: cleanSuffix || null,
          selector: {
            type: "TextQuoteSelector",
            exact: cleanQuote,
            ...(cleanPrefix ? { prefix: cleanPrefix } : {}),
            ...(cleanSuffix ? { suffix: cleanSuffix } : {}),
          },
        }
      : {}),
    body: cleanBody.slice(0, 5000),
    status: "open",
    created_at: new Date().toISOString(),
  }
  if (author) entry.author = String(author).slice(0, 120)

  const storage = resolveCommentsStorage(project)
  const legacyFallback = project.commentsPath || path.resolve(project.repoRoot, project.commentsFile || "tmp/kb_comments.jsonl")
  try {
    if (storage.shared && storage.legacyPath && fs.existsSync(storage.legacyPath) && !fs.existsSync(storage.primaryPath)) {
      mergeLegacyIntoPrimary(storage)
    }
    fs.mkdirSync(path.dirname(storage.primaryPath), { recursive: true })
    fs.appendFileSync(storage.primaryPath, JSON.stringify(entry) + "\n", "utf8")
  } catch (err) {
    if (storage.shared && (err?.code === "EACCES" || err?.code === "EROFS" || err?.code === "EPERM")) {
      fs.mkdirSync(path.dirname(legacyFallback), { recursive: true })
      fs.appendFileSync(legacyFallback, JSON.stringify(entry) + "\n", "utf8")
    } else {
      throw err
    }
  }
  return entry
}

function updateCommentLineInFile(filePath, id, nextStatus, timestamp) {
  if (!filePath || !fs.existsSync(filePath)) return null
  const lines = safeReadText(filePath, "").split(/\r?\n/).filter(l => l.trim().length > 0)
  let updated = null
  const out = lines.map(line => {
    try {
      const obj = JSON.parse(line)
      if (obj && obj.id === id) {
        obj.status = nextStatus
        if (nextStatus === "resolved") obj.resolved_at = timestamp
        else delete obj.resolved_at
        updated = obj
      }
      return JSON.stringify(obj)
    } catch {
      return line
    }
  })
  if (!updated) return null
  atomicWriteFile(filePath, out.join("\n") + (out.length ? "\n" : ""))
  return updated
}

export function setCommentStatus(project, id, nextStatus) {
  if (nextStatus !== "open" && nextStatus !== "resolved") {
    throw new Error(`Invalid comment status "${nextStatus}"`)
  }
  const storage = resolveCommentsStorage(project)
  const timestamp = new Date().toISOString()
  if (storage.shared) {
    try {
      mergeLegacyIntoPrimary(storage)
      const updated = updateCommentLineInFile(storage.primaryPath, id, nextStatus, timestamp)
      if (updated && storage.legacyPath && fs.existsSync(storage.legacyPath)) {
        try { updateCommentLineInFile(storage.legacyPath, id, nextStatus, timestamp) } catch {}
      }
      return updated
    } catch (err) {
      if (err?.code !== "EACCES" && err?.code !== "EROFS" && err?.code !== "EPERM") throw err
    }
  }
  const fallbackPath = storage.legacyPath || storage.primaryPath
  return updateCommentLineInFile(fallbackPath, id, nextStatus, timestamp)
}

function stripTagsToPlain(html) {
  return String(html || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim()
}

function findQuoteMatches(haystack, needle) {
  const positions = []
  if (!needle) return positions
  let idx = 0
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    positions.push(idx)
    idx += 1
  }
  return positions
}

function disambiguateQuoteMatches(haystack, needle, positions, prefix, suffix) {
  if (positions.length <= 1) return positions
  const normPre = prefix ? String(prefix).replace(/\s+/g, " ").trim() : ""
  const normSuf = suffix ? String(suffix).replace(/\s+/g, " ").trim() : ""
  if (!normPre && !normSuf) return positions

  const preMatches = p => {
    if (!normPre) return true
    const before = haystack.slice(Math.max(0, p - normPre.length - 4), p).trimEnd()
    return before.endsWith(normPre) || (normPre.length >= 6 && before.endsWith(normPre.slice(-Math.min(16, normPre.length))))
  }
  const sufMatches = p => {
    if (!normSuf) return true
    const end = p + needle.length
    const after = haystack.slice(end, end + normSuf.length + 4).trimStart()
    return after.startsWith(normSuf) || (normSuf.length >= 6 && after.startsWith(normSuf.slice(0, Math.min(16, normSuf.length))))
  }

  if (normPre && normSuf) {
    const both = positions.filter(p => preMatches(p) && sufMatches(p))
    if (both.length === 1) return both
  }
  if (normPre) {
    const preOnly = positions.filter(preMatches)
    if (preOnly.length === 1) return preOnly
  }
  if (normSuf) {
    const sufOnly = positions.filter(sufMatches)
    if (sufOnly.length === 1) return sufOnly
  }
  return positions
}

function extractSectionPlainText(html, anchorId) {
  if (!anchorId) return null
  const escaped = String(anchorId).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const headRe = new RegExp(`<h([1-6])\\b[^>]*\\bid="${escaped}"[^>]*>`, "i")
  const startMatch = headRe.exec(html)
  if (!startMatch) return null
  const level = Number(startMatch[1])
  const startIdx = startMatch.index
  const afterHeading = html.slice(startIdx + startMatch[0].length)
  const nextHeadRe = new RegExp(`<h([1-${level}])\\b`, "gi")
  const nextMatch = nextHeadRe.exec(afterHeading)
  const slice = nextMatch
    ? html.slice(startIdx, startIdx + startMatch[0].length + nextMatch.index)
    : html.slice(startIdx)
  return stripTagsToPlain(slice)
}

export function anchorCommentQuote(markdown, comment) {
  const quote = comment?.quote ?? comment?.selector?.exact ?? ""
  const needle = String(quote || "").replace(/\s+/g, " ").trim()
  if (!needle) return { attached: false, reason: "missing", matches: 0 }
  const prefix = comment?.prefix ?? comment?.selector?.prefix ?? null
  const suffix = comment?.suffix ?? comment?.selector?.suffix ?? null
  const rendered = renderMarkdownWithMeta(markdown)

  if (comment?.anchor) {
    const sectionText = extractSectionPlainText(rendered.html, comment.anchor)
    if (sectionText !== null) {
      const secPos = findQuoteMatches(sectionText, needle)
      const resolvedSec = disambiguateQuoteMatches(sectionText, needle, secPos, prefix, suffix)
      if (resolvedSec.length === 1) {
        return { attached: true, scope: "section", matches: 1 }
      }
      if (resolvedSec.length > 1) {
        return { attached: false, reason: "ambiguous", matches: resolvedSec.length }
      }
    }
  }

  const fullText = stripTagsToPlain(rendered.html)
  const docPos = findQuoteMatches(fullText, needle)
  const resolvedDoc = disambiguateQuoteMatches(fullText, needle, docPos, prefix, suffix)
  if (resolvedDoc.length === 1) {
    return { attached: true, scope: "document", matches: 1 }
  }
  return {
    attached: false,
    reason: resolvedDoc.length === 0 ? "missing" : "ambiguous",
    matches: resolvedDoc.length,
  }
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
  const gov = resolveGovernance(project, { basePath: bp, openCounts: tree.openCounts })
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
    schemaVersion: KB_SCHEMA_VERSION,
    slug: project.slug,
    name: project.name,
    description: project.description,
    ownership: project.ownership,
    themePolicy: project.themePolicy,
    tools: project.tools,
    basePath: `${bp}/`,
    baseSpecUrl: centralMode ? "/base.md" : `${bp}/base.md`,
    baseSpecHtmlUrl: centralMode ? "/base" : `${bp}/base.md`,
    contextUrl: `${bp}/context.json`,
    llmsUrl: `${bp}/llms.txt`,
    commentsUrl: `${bp}/comments.json`,
    totalDocs: docs.length,
    openCommentsCount: openComments.length,
    docs,
    surfaces: gov.surfaces,
    adrs: gov.adrs,
    governance: gov.governance,
    order: gov.order,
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

function isExcludedFromStaleness(rel) {
  const base = path.posix.basename(rel)
  return (
    rel === "ui/README.md" ||
    rel === "ui/components/README.md" ||
    rel === "ui/MAINTAINING.md" ||
    rel === "ui/template.md" ||
    rel === "decisions/template.md" ||
    base === "MAINTAINING.md" ||
    base === "template.md"
  )
}

export function checkKb(project, { base = null, head = "HEAD", strict = false } = {}) {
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
      for (const candidate of extractEvidencePaths(text, null)) {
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

  // 5. Diff staleness & open KB comments
  const hasBase = base !== null && base !== undefined && String(base).trim() !== ""
  let diffMeta = null
  const openComments = readComments(project, { status: "open" })
  let commentsToCheck = openComments

  if (hasBase) {
    const baseRef = String(base).trim()
    const changedFiles = collectDiffFiles(rootDir, baseRef, { headRef: head })
    const { validWaivers, invalidWaivers } = collectSpecUnchangedWaivers(rootDir, baseRef, {
      headRef: head,
      docsDir: project.docsDir,
    })
    const changedSet = new Set(changedFiles)
    const docsPrefix = String(project.docsDir || "docs").replace(/^\/+|\/+$/g, "") + "/"
    const diffGovernedDocRels = new Set()
    const staleDocs = []
    const waived = []

    const matchesChanged = src => {
      const clean = String(src || "").trim().replace(/^\.\//, "")
      if (!clean) return false
      if (changedSet.has(clean)) return true
      if (clean.endsWith("/") && changedFiles.some(cf => cf.startsWith(clean))) return true
      if (!clean.includes(".") && changedFiles.some(cf => cf.startsWith(clean + "/"))) return true
      return false
    }

    for (const rel of allDocs) {
      const docFile = `${docsPrefix}${rel}`
      const docChanged = changedSet.has(docFile)
      if (docChanged) diffGovernedDocRels.add(rel)

      const md = safeReadText(path.join(docsRoot, rel), "")
      const sources = parseSourcesComment(md) || []
      const matchedSources = sources.filter(matchesChanged)
      if (matchedSources.length > 0) {
        diffGovernedDocRels.add(rel)
        if (!docChanged && !isExcludedFromStaleness(rel)) {
          if (validWaivers.has(rel)) {
            waived.push({
              file: docFile,
              changedSources: matchedSources,
              waivers: validWaivers.get(rel),
            })
          } else {
            staleDocs.push({
              file: docFile,
              path: rel,
              status: "needs review",
              changedSources: matchedSources,
            })
            findings.push({
              severity: strict ? "high" : "low",
              kind: "STALE_SPEC_FOR_DIFF",
              status: "needs review",
              advisory: !strict,
              file: docFile,
              changedSources: matchedSources,
              msg: `Needs review: source file(s) changed (${matchedSources.join(", ")}) without updating ${docFile}; waive with commit trailer "Spec-Unchanged: ${docFile} - <reason>"`,
            })
          }
        }
      }

      if (/^decisions\/\d{4}-.*\.md$/.test(rel)) {
        const statusMatch = /^\s*-\s*\*\*Status:\*\*\s*(.+)$/im.exec(md)
        const statusLine = statusMatch ? statusMatch[1].trim() : ""
        if (!/^superseded\b/i.test(statusLine)) {
          const ev = extractEvidencePaths(md, null)
          if (ev.some(matchesChanged)) diffGovernedDocRels.add(rel)
        }
      }
    }

    for (const inv of invalidWaivers) {
      findings.push({
        severity: strict ? "high" : "low",
        kind: "INVALID_SPEC_UNCHANGED_WAIVER",
        advisory: !strict,
        file: inv.docPath ? `${docsPrefix}${inv.docPath}` : project.docsDir,
        msg: inv.msg,
      })
    }

    commentsToCheck = openComments.filter(c => diffGovernedDocRels.has(c.path))
    diffMeta = {
      base: baseRef,
      head,
      strict: Boolean(strict),
      changedFiles,
      governedDocs: [...diffGovernedDocRels].sort(),
      staleDocs,
      waived,
    }
  }

  for (const c of commentsToCheck) {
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
      openComments: commentsToCheck.length,
      ...(hasBase ? { totalOpenComments: openComments.length } : {}),
    },
    ...(diffMeta ? { diff: diffMeta } : {}),
  }
}

export function decideDoc(project, { docPath, decision, why, ref = null, date = null } = {}) {
  const rawDoc = String(docPath || "").trim().replace(/\\/g, "/")
  if (!rawDoc) {
    const err = new Error("Document path is required")
    err.status = 400
    throw err
  }
  const cleanDecision = String(decision || "").replace(/\s+/g, " ").trim()
  const cleanWhy = String(why || "").replace(/\s+/g, " ").trim()
  if (!cleanDecision) {
    const err = new Error("--decision is required")
    err.status = 400
    throw err
  }
  if (!cleanWhy) {
    const err = new Error("--why is required")
    err.status = 400
    throw err
  }
  const cleanRef = ref ? String(ref).replace(/\s+/g, " ").trim() : ""
  const resolvedDate = date ? String(date).trim() : new Date().toISOString().slice(0, 10)
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(resolvedDate)
  if (!dm) {
    const err = new Error(`Invalid --date "${resolvedDate}" (expected YYYY-MM-DD)`)
    err.status = 400
    throw err
  }
  const dt = new Date(`${resolvedDate}T00:00:00Z`)
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== Number(dm[1]) ||
    dt.getUTCMonth() + 1 !== Number(dm[2]) ||
    dt.getUTCDate() !== Number(dm[3])
  ) {
    const err = new Error(`Invalid calendar date "${resolvedDate}"`)
    err.status = 400
    throw err
  }

  let stripped = rawDoc.replace(/^\.\//, "")
  if (stripped.startsWith("/") || stripped.includes("..")) {
    const err = new Error(`Invalid document path "${rawDoc}"`)
    err.status = 400
    throw err
  }
  const docsPrefix = String(project.docsDir || "docs").replace(/^\/+|\/+$/g, "") + "/"
  if (stripped.startsWith(docsPrefix)) stripped = stripped.slice(docsPrefix.length)
  const safeRel = safeDocPath(project.docsRoot, stripped)
  if (!safeRel) {
    const err = new Error(`Document not found under ${project.docsDir}/: "${rawDoc}"`)
    err.status = 404
    throw err
  }

  const absPath = path.join(project.docsRoot, safeRel)
  const original = fs.readFileSync(absPath, "utf8")
  const eol = original.includes("\r\n") ? "\r\n" : "\n"
  const lines = original.replace(/\r\n/g, "\n").split("\n")

  let sectionStart = -1
  let inFence = false
  let fenceChar = ""
  let fenceLen = 0
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!inFence && fence && !(fence[1][0] === "`" && fence[2].includes("`"))) {
      inFence = true
      fenceChar = fence[1][0]
      fenceLen = fence[1].length
      continue
    }
    if (inFence) {
      if (new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`).test(line)) inFence = false
      continue
    }
    if (/^##\s+Decision\s+Log\s*$/i.test(line)) {
      sectionStart = i
      break
    }
  }

  if (sectionStart === -1) {
    const err = new Error(`Document "${project.docsDir}/${safeRel}" is missing a "## Decision Log" section`)
    err.status = 400
    throw err
  }

  let sectionEnd = lines.length
  inFence = false
  for (let i = sectionStart + 1; i < lines.length; i++) {
    const line = lines[i]
    const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!inFence && fence && !(fence[1][0] === "`" && fence[2].includes("`"))) {
      inFence = true
      fenceChar = fence[1][0]
      fenceLen = fence[1].length
      continue
    }
    if (inFence) {
      if (new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`).test(line)) inFence = false
      continue
    }
    if (/^#{1,2}\s+/.test(line)) {
      sectionEnd = i
      break
    }
  }

  const bullet = `- **${resolvedDate}:** ${cleanDecision} — ${cleanWhy}${cleanRef ? ` *(ref: ${cleanRef})*` : ""}`
  let insertAt = sectionEnd
  while (insertAt > sectionStart + 1 && !lines[insertAt - 1].trim()) {
    insertAt--
  }
  const before = lines.slice(0, insertAt)
  const after = lines.slice(sectionEnd)
  if (insertAt === sectionStart + 1) {
    before.push("")
  }
  const nextLines = [...before, bullet, ...(after.length ? ["", ...after] : [""])]
  const nextText = nextLines.join(eol).replace(/(?:\r?\n)+$/, "") + eol
  atomicWriteFile(absPath, nextText)

  return {
    ok: true,
    docPath: safeRel,
    file: `${project.docsDir}/${safeRel}`,
    date: resolvedDate,
    bullet,
  }
}
