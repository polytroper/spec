import fs from "node:fs"
import path from "node:path"
import { loadBaseSpec } from "./base_spec.mjs"
import { safeReadText } from "./env.mjs"
import { gitRun, isGitRepo, resolveGitCommonDir } from "./git.mjs"
import { extractTitle, stripCodeFromMarkdown, stripHtmlComments } from "./markdown.mjs"

export const KB_SCHEMA_VERSION = 1
export const DEFAULT_CONTEXT_MAX_BYTES = 32768
export const REPO_PREFIX_RE = /^(?:app|adapters|bin|config|db|docs|lib|script|skills|src|test|vendor|\.agents)\//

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

function docHrefLocal(basePath, docPath) {
  const bp = normalizeBasePath(basePath)
  const clean = String(docPath || "").replace(/^\/+/, "")
  if (clean === "README.md" || clean === "README") return `${bp}/`
  return `${bp}/${clean.replace(/\.md$/i, "")}`
}

export function assertSupportedSchemaVersion(payload, { expected = KB_SCHEMA_VERSION, label = "spec payload" } = {}) {
  if (!payload || typeof payload !== "object" || !Number.isInteger(payload.schemaVersion)) {
    const err = new Error(`Unsupported ${label}: missing integer schemaVersion (expected ${expected})`)
    err.code = "UNSUPPORTED_SCHEMA_VERSION"
    throw err
  }
  if (payload.schemaVersion !== expected) {
    const err = new Error(`Unsupported ${label} schemaVersion ${payload.schemaVersion} (expected ${expected})`)
    err.code = "UNSUPPORTED_SCHEMA_VERSION"
    throw err
  }
  return payload
}

export function walkMarkdownFiles(dir, rootDir = dir, out = []) {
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

export function expandBraces(spec) {
  const m = /^([^{]*)\{([^{}]+)\}(.*)$/.exec(spec)
  if (!m) return [spec]
  const [, pre, inner, post] = m
  return inner.split(",").flatMap(part => expandBraces(`${pre}${part.trim()}${post}`))
}

export function parseSourcesComment(markdown) {
  const m = stripCodeFromMarkdown(markdown).match(/<!--\s*sources:\s*(.+?)\s*-->/ms)
  if (!m) return null
  return m[1].split(",").map(s => s.trim()).filter(Boolean)
}

export function parseRoutesMetadata(markdown) {
  const stripped = stripCodeFromMarkdown(markdown)
  const routes = []
  const fragments = []
  const addRoute = r => {
    const clean = String(r || "").trim()
    if (!clean || !clean.startsWith("/")) return
    if (!routes.includes(clean)) routes.push(clean)
  }
  const addFrag = f => {
    const clean = String(f || "").trim()
    if (!clean || !clean.startsWith("#")) return
    if (!fragments.includes(clean)) fragments.push(clean)
  }

  for (const cm of stripped.matchAll(/<!--\s*routes:\s*(.+?)\s*-->/gms)) {
    for (const part of cm[1].split(",")) {
      const token = part.trim()
      if (!token) continue
      const hashIdx = token.indexOf("#")
      if (hashIdx >= 0) {
        addRoute(token.slice(0, hashIdx))
        addFrag(token.slice(hashIdx))
      } else {
        addRoute(token)
      }
    }
  }

  const rawText = stripHtmlComments(String(markdown || "").replace(/\r\n?/g, "\n"))
  const lines = rawText.split("\n")
  let routeSurface = null
  let inFence = false
  let fenceChar = ""
  let fenceLen = 0
  for (const line of lines) {
    const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!inFence && fence && !(fence[1][0] === "`" && fence[2].includes("`"))) {
      inFence = true
      fenceChar = fence[1][0]
      fenceLen = fence[1].length
      continue
    }
    if (inFence) {
      if (new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`).test(line)) {
        inFence = false
      }
      continue
    }
    const rm = /^\s*-\s*\*\*Route\s*\/\s*Surface:\*\*\s*(.+)$/i.exec(line)
    if (rm) {
      routeSurface = rm[1].trim()
      const backtickTokens = [...routeSurface.matchAll(/`([^`]+)`/g)].map(m => m[1].trim())
      let foundRouteToken = false
      for (const tok of backtickTokens) {
        if (tok.startsWith("/")) {
          const hashIdx = tok.indexOf("#")
          if (hashIdx >= 0) {
            addRoute(tok.slice(0, hashIdx))
            addFrag(tok.slice(hashIdx))
          } else {
            addRoute(tok)
          }
          foundRouteToken = true
        } else if (tok.startsWith("#")) {
          addFrag(tok)
        }
      }
      if (!foundRouteToken) {
        for (const tok of routeSurface.split(/\s+/)) {
          const clean = tok.replace(/[),;]+$/, "")
          if (clean.startsWith("/")) {
            const hashIdx = clean.indexOf("#")
            if (hashIdx >= 0) {
              addRoute(clean.slice(0, hashIdx))
              addFrag(clean.slice(hashIdx))
            } else {
              addRoute(clean)
            }
          }
        }
      }
      break
    }
  }

  return { routes, fragments, routeSurface }
}

export function parseKindMetadata(markdown) {
  const rawText = stripHtmlComments(String(markdown || "").replace(/\r\n?/g, "\n"))
  const lines = rawText.split("\n")
  let inFence = false
  let fenceChar = ""
  let fenceLen = 0
  for (const line of lines) {
    const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!inFence && fence && !(fence[1][0] === "`" && fence[2].includes("`"))) {
      inFence = true
      fenceChar = fence[1][0]
      fenceLen = fence[1].length
      continue
    }
    if (inFence) {
      if (new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`).test(line)) {
        inFence = false
      }
      continue
    }
    const km = /^\s*-\s*\*\*Kind:\*\*\s*(.+)$/i.exec(line)
    if (km) {
      const token = km[1].trim().replace(/`/g, "").split(/[|\s,]+/)[0]
      return token ? token.toLowerCase() : null
    }
  }
  return null
}

function splitH2Sections(markdown) {
  const clean = stripHtmlComments(String(markdown || "").replace(/\r\n?/g, "\n"))
  const lines = clean.split("\n")
  const sections = []
  let current = null
  let inFence = false
  let fenceChar = ""
  let fenceLen = 0

  for (const line of lines) {
    const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!inFence && fence && !(fence[1][0] === "`" && fence[2].includes("`"))) {
      inFence = true
      fenceChar = fence[1][0]
      fenceLen = fence[1].length
      if (current) current.lines.push(line)
      continue
    }
    if (inFence) {
      if (new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`).test(line)) {
        inFence = false
      }
      if (current) current.lines.push(line)
      continue
    }
    const h2 = /^##\s+(.+?)\s*#*\s*$/.exec(line)
    if (h2) {
      if (current) sections.push(current)
      current = { heading: h2[1].trim(), lines: [] }
      continue
    }
    if (current) current.lines.push(line)
  }
  if (current) sections.push(current)
  return sections
}

function extractTopLevelBullets(sectionLines) {
  const bullets = []
  let cur = null
  let inFence = false
  let fenceChar = ""
  let fenceLen = 0
  for (const line of sectionLines) {
    const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!inFence && fence && !(fence[1][0] === "`" && fence[2].includes("`"))) {
      inFence = true
      fenceChar = fence[1][0]
      fenceLen = fence[1].length
      continue
    }
    if (inFence) {
      if (new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`).test(line)) {
        inFence = false
      }
      continue
    }
    const topBullet = /^(?:[-*+]|\d+\.)\s+(.*)$/.exec(line)
    if (topBullet) {
      if (cur !== null) bullets.push(cur.trim())
      cur = topBullet[1].trim()
      continue
    }
    if (cur !== null) {
      if (/^\s{2,}\S/.test(line)) {
        cur += ` ${line.trim()}`
      } else if (!line.trim()) {
        bullets.push(cur.trim())
        cur = null
      }
    }
  }
  if (cur !== null) bullets.push(cur.trim())
  return bullets.filter(Boolean)
}

export function extractUiSpecSections(markdown) {
  const sections = splitH2Sections(markdown)
  let purpose = ""
  let interactions = []
  let decisionCount = 0

  for (const sec of sections) {
    const h = sec.heading.toLowerCase()
    if (h === "purpose" || h.startsWith("purpose ")) {
      purpose = sec.lines.join("\n").trim()
    } else if (
      h === "expected user interactions" ||
      h === "user interactions" ||
      h === "interactions"
    ) {
      const bullets = extractTopLevelBullets(sec.lines)
      if (bullets.length) {
        interactions = bullets
      } else {
        interactions = sec.lines
          .join("\n")
          .split(/\n{2,}/)
          .map(p => p.replace(/\s+/g, " ").trim())
          .filter(Boolean)
      }
    } else if (h === "decision log" || h === "decisions") {
      const bullets = extractTopLevelBullets(sec.lines)
      decisionCount = bullets.filter(b => !/^\*\*YYYY-MM-DD:\*\*/.test(b)).length
    }
  }

  return { purpose, interactions, decisionCount }
}

function isExcludedUiGuide(rel) {
  const base = path.posix.basename(rel)
  return (
    rel === "ui/README.md" ||
    rel === "ui/components/README.md" ||
    rel === "ui/MAINTAINING.md" ||
    rel === "ui/template.md" ||
    base === "MAINTAINING.md" ||
    base === "template.md"
  )
}

export function parseUiReadmeOrder(docsRoot) {
  const readmePath = path.join(docsRoot, "ui/README.md")
  if (!fs.existsSync(readmePath)) return []
  const text = stripCodeFromMarkdown(safeReadText(readmePath, ""))
  const ordered = []
  const seen = new Set()
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const href = m[1].trim()
    if (/^(?:https?:|mailto:|#|\/)/i.test(href)) continue
    const filePart = href.split("#")[0]
    if (!filePart.toLowerCase().endsWith(".md")) continue
    const rel = path.posix.resolve("/ui", filePart).replace(/^\/+/, "")
    if (!rel.startsWith("ui/")) continue
    if (isExcludedUiGuide(rel)) continue
    if (seen.has(rel)) continue
    seen.add(rel)
    ordered.push(rel)
  }
  return ordered
}

export function extractEvidencePaths(markdown, repoRoot = null) {
  const evMatch = /^##\s+Evidence\s*$([\s\S]*?)(?=^##\s+|(?![\s\S]))/m.exec(
    stripHtmlComments(String(markdown || "").replace(/\r\n?/g, "\n"))
  )
  const evSection = evMatch ? evMatch[1] : ""
  const found = []
  const seen = new Set()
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
          if (seen.has(candidate)) continue
          if (repoRoot && !fs.existsSync(path.join(repoRoot, candidate))) continue
          seen.add(candidate)
          found.push(candidate)
        }
      }
    }
  }
  return found
}

function normalizeAdrStatus(statusRaw) {
  const s = String(statusRaw || "").trim().toLowerCase()
  if (/^superseded\b/.test(s)) return "superseded"
  if (/^accepted\b/.test(s)) return "accepted"
  if (/^proposed\b/.test(s)) return "proposed"
  if (/^deprecated\b/.test(s)) return "deprecated"
  if (/^rejected\b/.test(s)) return "rejected"
  return "unknown"
}

export function parseAdrRecord(docRelPath, markdown, repoRoot = null) {
  const base = path.posix.basename(docRelPath)
  const numMatch = /^(\d{4})-/.exec(base)
  const number = numMatch ? numMatch[1] : null
  const id = number ? `ADR-${number}` : base.replace(/\.md$/i, "")
  const title = extractTitle(markdown, id)
  const statusMatch = /^\s*-\s*\*\*Status:\*\*\s*(.+)$/im.exec(markdown)
  const statusRaw = statusMatch ? statusMatch[1].trim() : ""
  const status = normalizeAdrStatus(statusRaw)
  const dateMatch = /^\s*-\s*\*\*Date:\*\*\s*(\d{4}-\d{2}-\d{2})/im.exec(markdown)
  const date = dateMatch ? dateMatch[1] : null
  let supersededBy = null
  if (status === "superseded") {
    const sb = /superseded\s+by\s+(?:\[[^\]]*\]\()?(\d{4}-[^)\s]+\.md)/i.exec(statusRaw)
    if (sb) supersededBy = `decisions/${sb[1]}`
  }
  const active = status !== "superseded" && status !== "deprecated" && status !== "rejected"
  const evidence = extractEvidencePaths(markdown, repoRoot)
  return {
    id,
    number,
    path: docRelPath,
    title,
    status,
    statusRaw,
    supersededBy,
    date,
    active,
    evidence,
  }
}

function splitRouteAndFragment(raw) {
  const s = String(raw || "").trim()
  const hashIdx = s.indexOf("#")
  const withoutFrag = hashIdx === -1 ? s : s.slice(0, hashIdx)
  const fragment = hashIdx === -1 ? "" : s.slice(hashIdx)
  const qIdx = withoutFrag.indexOf("?")
  const pathname = qIdx === -1 ? withoutFrag : withoutFrag.slice(0, qIdx)
  const cleaned = pathname.startsWith("/") ? pathname : `/${pathname}`
  const hasTrailingSlash = cleaned.length > 1 && cleaned.endsWith("/")
  const normalized = cleaned === "/" ? "/" : cleaned.replace(/\/+$/, "") || "/"
  return { pathname: cleaned, normalized, hasTrailingSlash, fragment }
}

function isPlaceholderSeg(seg) {
  return (
    (seg.startsWith("<") && seg.endsWith(">")) ||
    (seg.startsWith(":") && seg.length > 1) ||
    (seg.startsWith("[") && seg.endsWith("]"))
  )
}

export function matchRoutePattern(pattern, inputRoute, { fragments = [] } = {}) {
  const pat = splitRouteAndFragment(pattern)
  const inp = splitRouteAndFragment(inputRoute)
  const patSegs = pat.normalized === "/" ? [] : pat.normalized.slice(1).split("/").filter(Boolean)
  const inpSegs = inp.normalized === "/" ? [] : inp.normalized.slice(1).split("/").filter(Boolean)

  const fragBonus =
    inp.fragment && Array.isArray(fragments) && fragments.includes(inp.fragment)
      ? 50
      : 0

  // Exact path match (when pattern has no wildcard/placeholder)
  if (!patSegs.includes("*") && !patSegs.some(isPlaceholderSeg)) {
    if (pat.normalized === inp.normalized) {
      return { matched: true, specificity: 300 + patSegs.length + fragBonus }
    }
    return { matched: false, specificity: 0 }
  }

  // Wildcard suffix /*
  if (patSegs[patSegs.length - 1] === "*") {
    const prefixSegs = patSegs.slice(0, -1)
    if (prefixSegs.length === 0) {
      return { matched: true, specificity: 100 + fragBonus }
    }
    if (inpSegs.length < prefixSegs.length) {
      return { matched: false, specificity: 0 }
    }
    let literalCount = 0
    for (let i = 0; i < prefixSegs.length; i++) {
      const ps = prefixSegs[i]
      if (isPlaceholderSeg(ps)) continue
      if (ps.toLowerCase() !== inpSegs[i].toLowerCase()) {
        return { matched: false, specificity: 0 }
      }
      literalCount++
    }
    // For placeholder-only wildcard prefixes like /<slug>/*, require either a trailing slash
    // or 2+ segments so static single-segment routes like /setup or /base do not false-match.
    if (literalCount === 0 && inpSegs.length === prefixSegs.length && !inp.hasTrailingSlash) {
      return { matched: false, specificity: 0 }
    }
    return { matched: true, specificity: 150 + literalCount * 20 + prefixSegs.length + fragBonus }
  }

  // Placeholder segment matching (exact segment count)
  if (patSegs.length !== inpSegs.length) {
    return { matched: false, specificity: 0 }
  }
  let literalCount = 0
  for (let i = 0; i < patSegs.length; i++) {
    const ps = patSegs[i]
    if (isPlaceholderSeg(ps)) continue
    if (ps.toLowerCase() !== inpSegs[i].toLowerCase()) {
      return { matched: false, specificity: 0 }
    }
    literalCount++
  }
  return { matched: true, specificity: 200 + literalCount * 10 + fragBonus }
}

function sourceMatchesTarget(declaredSource, targetFile) {
  const src = String(declaredSource || "").trim().replace(/^\.\//, "")
  const tgt = String(targetFile || "").trim().replace(/^\.\//, "")
  if (!src || !tgt) return false
  if (src === tgt) return true
  if (src.endsWith("/") && tgt.startsWith(src)) return true
  if (!src.includes(".") && tgt.startsWith(src + "/")) return true
  return false
}

export function resolveCommentsStorage(project) {
  const repoRoot = project?.repoRoot || process.cwd()
  const legacyPath = project?.commentsPath || path.resolve(repoRoot, project?.commentsFile || "tmp/kb_comments.jsonl")
  if (project?.explicitCommentsFile) {
    return { primaryPath: legacyPath, legacyPath: null, shared: false }
  }
  const commonDir = resolveGitCommonDir(repoRoot)
  if (!commonDir) {
    return { primaryPath: legacyPath, legacyPath: null, shared: false }
  }
  const sharedDir = path.join(commonDir, "spec")
  const sharedPath = path.join(sharedDir, "comments.jsonl")
  const probeDir = fs.existsSync(sharedDir) ? sharedDir : commonDir
  try {
    fs.accessSync(probeDir, fs.constants.W_OK)
  } catch {
    return { primaryPath: legacyPath, legacyPath: null, shared: false }
  }
  if (fs.existsSync(sharedPath)) {
    try {
      fs.accessSync(sharedPath, fs.constants.W_OK)
    } catch {
      return { primaryPath: legacyPath, legacyPath: null, shared: false }
    }
  }
  return {
    primaryPath: sharedPath,
    legacyPath: path.resolve(legacyPath) !== path.resolve(sharedPath) ? legacyPath : null,
    shared: true,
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

function readMergedComments(project, { path: docPath = null, status = null } = {}) {
  const storage = resolveCommentsStorage(project)
  const seen = new Set()
  const combined = []
  for (const entry of readJsonlEntries(storage.primaryPath)) {
    if (entry.id) seen.add(entry.id)
    combined.push(entry)
  }
  if (storage.legacyPath && fs.existsSync(storage.legacyPath)) {
    for (const entry of readJsonlEntries(storage.legacyPath)) {
      if (entry.id && seen.has(entry.id)) continue
      if (entry.id) seen.add(entry.id)
      combined.push(entry)
    }
  }
  const filtered = combined.filter(entry => {
    if (docPath && entry.path !== docPath) return false
    if (status && entry.status !== status) return false
    return true
  })
  return filtered.reverse()
}

export function resolveGovernance(project, { basePath = "/~spec", openCounts = {} } = {}) {
  const docsRoot = project.docsRoot
  const repoRoot = project.repoRoot
  const bp = normalizeBasePath(basePath)
  const allDocs = fs.existsSync(docsRoot)
    ? walkMarkdownFiles(docsRoot).filter(p => p !== "decisions/template.md" && p !== "ui/template.md")
    : []

  const uiOrder = parseUiReadmeOrder(docsRoot)
  const uiOrderRank = new Map(uiOrder.map((rel, idx) => [rel, idx]))

  const surfaces = []
  const adrs = []
  const allDocMeta = []
  const bySourceMap = new Map()
  const byRouteMap = new Map()

  const ensureSourceBucket = src => {
    if (!bySourceMap.has(src)) {
      bySourceMap.set(src, { docs: [], surfaces: [], adrs: [] })
    }
    return bySourceMap.get(src)
  }

  for (const relPath of allDocs) {
    const abs = path.join(docsRoot, relPath)
    const raw = safeReadText(abs, "")
    const title = extractTitle(raw, path.posix.basename(relPath, ".md"))
    const sources = parseSourcesComment(raw) || []
    let category = "doc"
    if (relPath.startsWith("decisions/")) category = "adr"
    else if (relPath.startsWith("ui/")) category = "ui-guide"
    else if (!relPath.includes("/")) category = "overview"

    const docEntry = {
      path: relPath,
      file: `${project.docsDir}/${relPath}`,
      title,
      category,
      url: docHrefLocal(bp, relPath),
      rawUrl: `${bp}/raw/${relPath}`,
      openComments: openCounts[relPath] || 0,
      sources,
    }
    allDocMeta.push({ ...docEntry, raw })

    for (const src of sources) {
      const bucket = ensureSourceBucket(src)
      if (!bucket.docs.includes(relPath)) bucket.docs.push(relPath)
    }

    if (relPath.startsWith("ui/") && !isExcludedUiGuide(relPath)) {
      const routeMeta = parseRoutesMetadata(raw)
      const kind = parseKindMetadata(raw) || "page"
      const sections = extractUiSpecSections(raw)
      const surface = {
        path: relPath,
        file: `${project.docsDir}/${relPath}`,
        title,
        kind,
        url: docHrefLocal(bp, relPath),
        rawUrl: `${bp}/raw/${relPath}`,
        routeSurface: routeMeta.routeSurface,
        routes: routeMeta.routes,
        fragments: routeMeta.fragments,
        sources,
        orderIndex: uiOrderRank.has(relPath) ? uiOrderRank.get(relPath) : null,
        openComments: openCounts[relPath] || 0,
        purpose: sections.purpose,
        interactions: sections.interactions,
        decisionCount: sections.decisionCount,
      }
      surfaces.push(surface)
      for (const src of sources) {
        const bucket = ensureSourceBucket(src)
        if (!bucket.surfaces.includes(relPath)) bucket.surfaces.push(relPath)
      }
      for (const route of routeMeta.routes) {
        if (!byRouteMap.has(route)) byRouteMap.set(route, [])
        const arr = byRouteMap.get(route)
        if (!arr.includes(relPath)) arr.push(relPath)
      }
    }

    if (/^decisions\/\d{4}-.*\.md$/.test(relPath)) {
      const rec = parseAdrRecord(relPath, raw, repoRoot)
      adrs.push({
        ...rec,
        file: `${project.docsDir}/${relPath}`,
        url: docHrefLocal(bp, relPath),
        rawUrl: `${bp}/raw/${relPath}`,
        openComments: openCounts[relPath] || 0,
      })
      if (rec.active) {
        for (const ev of rec.evidence) {
          const bucket = ensureSourceBucket(ev)
          if (!bucket.adrs.includes(relPath)) bucket.adrs.push(relPath)
        }
      }
    }
  }

  surfaces.sort((a, b) => {
    const ar = a.orderIndex ?? Number.MAX_SAFE_INTEGER
    const br = b.orderIndex ?? Number.MAX_SAFE_INTEGER
    if (ar !== br) return ar - br
    return a.path.localeCompare(b.path)
  })
  adrs.sort((a, b) => a.path.localeCompare(b.path))

  const bySource = {}
  for (const key of [...bySourceMap.keys()].sort((a, b) => a.localeCompare(b))) {
    const b = bySourceMap.get(key)
    bySource[key] = {
      docs: [...b.docs].sort(),
      surfaces: [...b.surfaces].sort((a, c) => {
        const ar = uiOrderRank.get(a) ?? Number.MAX_SAFE_INTEGER
        const cr = uiOrderRank.get(c) ?? Number.MAX_SAFE_INTEGER
        if (ar !== cr) return ar - cr
        return a.localeCompare(c)
      }),
      adrs: [...b.adrs].sort(),
    }
  }

  const byRoute = {}
  for (const key of [...byRouteMap.keys()].sort((a, b) => a.localeCompare(b))) {
    byRoute[key] = [...byRouteMap.get(key)].sort((a, b) => {
      const ar = uiOrderRank.get(a) ?? Number.MAX_SAFE_INTEGER
      const br = uiOrderRank.get(b) ?? Number.MAX_SAFE_INTEGER
      if (ar !== br) return ar - br
      return a.localeCompare(b)
    })
  }

  const top = []
  const rootDocs = allDocs.filter(p => !p.includes("/"))
  for (const name of TOP_ORDER) {
    if (rootDocs.includes(name)) top.push(name)
  }
  for (const name of rootDocs.sort()) {
    if (!top.includes(name)) top.push(name)
  }

  return {
    schemaVersion: KB_SCHEMA_VERSION,
    surfaces,
    adrs,
    allDocMeta,
    governance: {
      bySource,
      byRoute,
    },
    order: {
      surfaces: surfaces.map(s => s.path),
      top,
    },
  }
}

function makeCliError(message, code, { exitCode = 2, status = 400 } = {}) {
  const err = new Error(message)
  err.code = code
  err.exitCode = exitCode
  err.status = status
  return err
}

function verifyCommitRef(repoRoot, ref, label = "ref") {
  const clean = String(ref ?? "").trim()
  if (!clean || clean.startsWith("-") || /[\0\r\n]/.test(clean)) {
    throw makeCliError(`Invalid git ${label}: "${ref}"`, "INVALID_GIT_REF")
  }
  const check = gitRun(["rev-parse", "--verify", "--quiet", `${clean}^{commit}`], repoRoot)
  if (!check.ok || !check.stdout) {
    throw makeCliError(`Git ${label} does not resolve to a commit: "${clean}"`, "INVALID_GIT_REF")
  }
  return clean
}

export function collectDiffFiles(repoRoot, baseRef, { headRef = "HEAD", includeWorktree = null } = {}) {
  if (!isGitRepo(repoRoot)) {
    throw makeCliError(`Directory is not a git repository: ${repoRoot}`, "INVALID_GIT_REPO")
  }
  const safeBase = verifyCommitRef(repoRoot, baseRef, "base ref")
  const safeHead = verifyCommitRef(repoRoot, headRef, "head ref")

  let diffRes = gitRun(["diff", "--name-only", `${safeBase}...${safeHead}`], repoRoot)
  if (!diffRes.ok) {
    diffRes = gitRun(["diff", "--name-only", `${safeBase}..${safeHead}`], repoRoot)
  }
  if (!diffRes.ok) {
    throw makeCliError(
      `Unable to compute git diff for ${safeBase}...${safeHead}: ${diffRes.stderr || "unreadable history"}`,
      "UNREADABLE_GIT_HISTORY"
    )
  }

  const changed = new Set()
  const addLines = stdout => {
    for (const line of String(stdout || "").split(/\r?\n/)) {
      const trimmed = line.trim().replace(/\\/g, "/")
      if (trimmed) changed.add(trimmed)
    }
  }
  addLines(diffRes.stdout)

  const shouldIncludeWorktree = includeWorktree !== null ? Boolean(includeWorktree) : safeHead === "HEAD"
  if (shouldIncludeWorktree) {
    const staged = gitRun(["diff", "--name-only", "--cached"], repoRoot)
    const unstaged = gitRun(["diff", "--name-only"], repoRoot)
    if (staged.ok) addLines(staged.stdout)
    if (unstaged.ok) addLines(unstaged.stdout)
  }

  return [...changed].sort((a, b) => a.localeCompare(b))
}

function normalizeWaiverDocPath(rawDoc, docsDir = "docs") {
  let clean = String(rawDoc || "").trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "")
  if (!clean) return ""
  const prefix = String(docsDir || "docs").replace(/^\/+|\/+$/g, "") + "/"
  if (clean.startsWith(prefix)) clean = clean.slice(prefix.length)
  if (!clean.toLowerCase().endsWith(".md")) clean += ".md"
  return clean
}

export function collectSpecUnchangedWaivers(repoRoot, baseRef, { headRef = "HEAD", docsDir = "docs" } = {}) {
  if (!isGitRepo(repoRoot)) {
    throw makeCliError(`Directory is not a git repository: ${repoRoot}`, "INVALID_GIT_REPO")
  }
  const safeBase = verifyCommitRef(repoRoot, baseRef, "base ref")
  const safeHead = verifyCommitRef(repoRoot, headRef, "head ref")

  const logRes = gitRun(["log", "--format=%H%x1f%B%x1e", `${safeBase}..${safeHead}`], repoRoot)
  if (!logRes.ok) {
    throw makeCliError(
      `Unable to read git log for ${safeBase}..${safeHead}: ${logRes.stderr || "unreadable history"}`,
      "UNREADABLE_GIT_HISTORY"
    )
  }

  const validWaivers = new Map()
  const invalidWaivers = []
  const records = String(logRes.stdout || "").split("\x1e")

  for (const record of records) {
    const trimmedRec = record.trim()
    if (!trimmedRec) continue
    const sep = trimmedRec.indexOf("\x1f")
    if (sep === -1) continue
    const sha = trimmedRec.slice(0, sep).trim()
    const body = trimmedRec.slice(sep + 1)
    for (const rawLine of body.split(/\r?\n/)) {
      const m = /^\s*Spec-Unchanged:\s*(.*)$/i.exec(rawLine)
      if (!m) continue
      const rest = m[1].trim()
      const parsed = /^(\S+?)\s+(?:-|–|—)\s+(.+)$/.exec(rest)
      if (!parsed) {
        const docGuess = rest.split(/\s+/)[0] || ""
        const normGuess = docGuess && docGuess !== "-" ? normalizeWaiverDocPath(docGuess, docsDir) : ""
        invalidWaivers.push({
          sha: sha.slice(0, 12),
          raw: rawLine.trim(),
          docPath: normGuess || null,
          msg: `Invalid Spec-Unchanged trailer in ${sha.slice(0, 7)}: expected "Spec-Unchanged: <docPath> - <non-empty reason>"`,
        })
        continue
      }
      const rawDoc = parsed[1].trim()
      const reason = parsed[2].trim()
      if (!rawDoc || rawDoc === "-" || !/[a-z0-9]/i.test(reason)) {
        invalidWaivers.push({
          sha: sha.slice(0, 12),
          raw: rawLine.trim(),
          docPath: rawDoc && rawDoc !== "-" ? normalizeWaiverDocPath(rawDoc, docsDir) : null,
          msg: `Invalid Spec-Unchanged trailer in ${sha.slice(0, 7)}: reason must be non-empty`,
        })
        continue
      }
      const normDoc = normalizeWaiverDocPath(rawDoc, docsDir)
      if (!validWaivers.has(normDoc)) validWaivers.set(normDoc, [])
      validWaivers.get(normDoc).push({ sha: sha.slice(0, 12), docPath: normDoc, reason })
    }
  }

  return { validWaivers, invalidWaivers }
}

function normalizeQueryFile(repoRoot, raw) {
  const s = String(raw || "").trim()
  if (!s || s.includes("\0") || s.includes("\\")) {
    throw makeCliError(`Invalid target file path: "${raw}"`, "INVALID_TARGET")
  }
  if (s.startsWith("/")) {
    const abs = path.resolve(s)
    const rootAbs = path.resolve(repoRoot)
    if (abs.startsWith(rootAbs + path.sep)) {
      return path.relative(rootAbs, abs).replace(/\\/g, "/")
    }
    throw makeCliError(`Target file path must be repo-relative: "${raw}"`, "INVALID_TARGET")
  }
  const cleaned = s.replace(/^\.\//, "")
  const parts = cleaned.split("/").filter(Boolean)
  if (!parts.length || parts.some(p => p === "." || p === "..")) {
    throw makeCliError(`Invalid target file path: "${raw}"`, "INVALID_TARGET")
  }
  return parts.join("/")
}

function parseBaseSpecSections(baseSpec) {
  return splitH2Sections(baseSpec?.markdown || "").map(sec => ({
    heading: sec.heading,
    rules: extractTopLevelBullets(sec.lines),
    matchReasons: [{ reason: "base-spec", target: sec.heading }],
  }))
}

function addReason(map, key, reasonObj) {
  if (!map.has(key)) map.set(key, [])
  const arr = map.get(key)
  const dup = arr.some(
    r => r.reason === reasonObj.reason && r.target === reasonObj.target && (r.pattern || "") === (reasonObj.pattern || "")
  )
  if (!dup) arr.push(reasonObj)
}

function sanitizeCommentForContext(c) {
  return {
    id: c.id || null,
    path: c.path || null,
    anchor: c.anchor || null,
    heading: c.heading || null,
    quote: c.quote || null,
    ...(c.prefix ? { prefix: c.prefix } : {}),
    ...(c.suffix ? { suffix: c.suffix } : {}),
    body: c.body || "",
    status: c.status || "open",
    created_at: c.created_at || null,
  }
}

export function resolveContext(
  project,
  {
    targets = [],
    files = [],
    routes = [],
    base = null,
    head = "HEAD",
    maxBytes = DEFAULT_CONTEXT_MAX_BYTES,
    basePath = "/~spec",
    baseSpecFile = undefined,
    specRoot = undefined,
    redactComments = false,
    openCommentsList = null,
  } = {}
) {
  const budget = Number(maxBytes)
  if (!Number.isInteger(budget) || budget <= 0) {
    throw makeCliError(`Invalid --max-bytes value: "${maxBytes}" (must be a positive integer)`, "INVALID_OPTIONS")
  }

  const queryFiles = []
  const queryRoutes = []
  const addFile = f => {
    if (!queryFiles.includes(f)) queryFiles.push(f)
  }
  const addRoute = r => {
    const clean = String(r || "").trim()
    if (!clean) return
    const normalized = clean.startsWith("/") ? clean : `/${clean}`
    if (!queryRoutes.includes(normalized)) queryRoutes.push(normalized)
  }

  for (const f of Array.isArray(files) ? files : []) {
    addFile(normalizeQueryFile(project.repoRoot, f))
  }
  for (const r of Array.isArray(routes) ? routes : []) {
    addRoute(r)
  }
  for (const t of Array.isArray(targets) ? targets : []) {
    const s = String(t || "").trim()
    if (!s) continue
    if (s.startsWith("/")) {
      const abs = path.resolve(s)
      const rootAbs = path.resolve(project.repoRoot)
      if (abs.startsWith(rootAbs + path.sep) && fs.existsSync(abs)) {
        addFile(path.relative(rootAbs, abs).replace(/\\/g, "/"))
      } else {
        addRoute(s)
      }
    } else {
      addFile(normalizeQueryFile(project.repoRoot, s))
    }
  }

  const hasBase = base !== null && base !== undefined && String(base).trim() !== ""
  if (hasBase) {
    const diffFiles = collectDiffFiles(project.repoRoot, String(base).trim(), { headRef: head })
    for (const df of diffFiles) addFile(df)
  }

  if (!queryFiles.length && !queryRoutes.length && !hasBase) {
    throw makeCliError("Provide at least one file path, route, or --base <ref>", "INVALID_TARGET")
  }

  const allOpenComments = redactComments
    ? []
    : (Array.isArray(openCommentsList) ? openCommentsList : readMergedComments(project, { status: "open" }))
  const openCounts = {}
  for (const c of allOpenComments) {
    if (c?.path) openCounts[c.path] = (openCounts[c.path] || 0) + 1
  }

  const gov = resolveGovernance(project, { basePath, openCounts })
  const surfaceByPath = new Map(gov.surfaces.map(s => [s.path, s]))
  const adrByPath = new Map(gov.adrs.map(a => [a.path, a]))
  const docByPath = new Map(gov.allDocMeta.map(d => [d.path, d]))
  const docsPrefix = String(project.docsDir || "docs").replace(/^\/+|\/+$/g, "") + "/"

  const uiReasons = new Map()
  const uiSpecScore = new Map()
  const govDocReasons = new Map()
  const adrReasons = new Map()
  const ungovernedTargets = []
  const routeMatchedSources = new Set()
  const directlyQueriedDocRels = new Set()

  for (const file of queryFiles) {
    let matchedAny = false
    const isDocPath = file.startsWith(docsPrefix)
    const docRel = isDocPath ? file.slice(docsPrefix.length) : null

    if (docRel && surfaceByPath.has(docRel)) {
      addReason(uiReasons, docRel, { reason: "source", target: file })
      uiSpecScore.set(docRel, Math.max(uiSpecScore.get(docRel) || 0, 300))
      directlyQueriedDocRels.add(docRel)
      matchedAny = true
    } else if (docRel && adrByPath.has(docRel)) {
      const adr = adrByPath.get(docRel)
      if (adr.status === "accepted") {
        addReason(adrReasons, docRel, { reason: "adr-evidence", target: file })
        directlyQueriedDocRels.add(docRel)
        matchedAny = true
      }
    } else if (docRel && docByPath.has(docRel)) {
      addReason(govDocReasons, docRel, { reason: "source", target: file })
      directlyQueriedDocRels.add(docRel)
      matchedAny = true
    }

    for (const surface of gov.surfaces) {
      if (surface.sources.some(src => sourceMatchesTarget(src, file))) {
        addReason(uiReasons, surface.path, { reason: "source", target: file })
        uiSpecScore.set(surface.path, Math.max(uiSpecScore.get(surface.path) || 0, 250))
        matchedAny = true
      }
    }

    for (const doc of gov.allDocMeta) {
      if (doc.category === "ui-guide" || doc.category === "adr") continue
      if (doc.sources.some(src => sourceMatchesTarget(src, file))) {
        addReason(govDocReasons, doc.path, { reason: "source", target: file })
        matchedAny = true
      }
    }

    for (const adr of gov.adrs) {
      if (adr.status !== "accepted") continue
      if (adr.evidence.some(ev => sourceMatchesTarget(ev, file))) {
        addReason(adrReasons, adr.path, { reason: "adr-evidence", target: file })
        matchedAny = true
      }
    }

    if (!matchedAny) ungovernedTargets.push(file)
  }

  for (const route of queryRoutes) {
    let matchedAny = false
    for (const surface of gov.surfaces) {
      let bestSpec = 0
      let bestPattern = null
      for (const pat of surface.routes) {
        const res = matchRoutePattern(pat, route, { fragments: surface.fragments })
        if (res.matched && res.specificity > bestSpec) {
          bestSpec = res.specificity
          bestPattern = pat
        }
      }
      if (bestSpec > 0) {
        addReason(uiReasons, surface.path, { reason: "route", target: route, pattern: bestPattern })
        uiSpecScore.set(surface.path, Math.max(uiSpecScore.get(surface.path) || 0, bestSpec))
        for (const src of surface.sources) routeMatchedSources.add(src)
        matchedAny = true
      }
    }
    if (!matchedAny) ungovernedTargets.push(route)
  }

  // Pull active accepted ADRs referenced by route-matched UI specs or their source files
  for (const src of routeMatchedSources) {
    for (const adr of gov.adrs) {
      if (adr.status !== "accepted") continue
      if (adr.evidence.some(ev => sourceMatchesTarget(ev, src) || sourceMatchesTarget(src, ev))) {
        addReason(adrReasons, adr.path, { reason: "adr-evidence", target: src })
      }
    }
  }
  for (const surfacePath of uiReasons.keys()) {
    const rawDoc = docByPath.get(surfacePath)?.raw || ""
    for (const m of rawDoc.matchAll(/decisions\/(\d{4}-[^)#\s]+\.md)/g)) {
      const adrRel = `decisions/${m[1]}`
      const adr = adrByPath.get(adrRel)
      if (adr && adr.status === "accepted") {
        addReason(adrReasons, adrRel, { reason: "adr-evidence", target: `${project.docsDir}/${surfacePath}` })
      }
    }
  }

  const matchedUiSpecs = [...uiReasons.keys()]
    .sort((a, b) => {
      const sd = (uiSpecScore.get(b) || 0) - (uiSpecScore.get(a) || 0)
      if (sd !== 0) return sd
      const sa = surfaceByPath.get(a)?.orderIndex ?? Number.MAX_SAFE_INTEGER
      const sb = surfaceByPath.get(b)?.orderIndex ?? Number.MAX_SAFE_INTEGER
      if (sa !== sb) return sa - sb
      return a.localeCompare(b)
    })
    .map(p => {
      const s = surfaceByPath.get(p)
      return {
        path: s.path,
        file: s.file,
        title: s.title,
        kind: s.kind,
        url: s.url,
        rawUrl: s.rawUrl,
        routes: s.routes,
        sources: s.sources,
        purpose: s.purpose,
        interactions: s.interactions,
        decisionCount: s.decisionCount,
        openComments: s.openComments,
        matchReasons: uiReasons.get(p),
      }
    })

  const matchedGovDocs = [...govDocReasons.keys()]
    .sort()
    .map(p => {
      const d = docByPath.get(p)
      return {
        path: d.path,
        file: d.file,
        title: d.title,
        category: d.category,
        url: d.url,
        rawUrl: d.rawUrl,
        sources: d.sources,
        openComments: d.openComments,
        matchReasons: govDocReasons.get(p),
      }
    })

  const matchedAdrs = [...adrReasons.keys()]
    .sort()
    .map(p => adrByPath.get(p))
    .filter(a => a && a.status === "accepted")
    .map(a => ({
      id: a.id,
      path: a.path,
      file: a.file,
      title: a.title,
      status: a.status,
      date: a.date,
      url: a.url,
      rawUrl: a.rawUrl,
      evidence: a.evidence,
      openComments: a.openComments,
      matchReasons: adrReasons.get(a.path),
    }))

  const matchedDocPaths = new Set([
    ...directlyQueriedDocRels,
    ...matchedUiSpecs.map(s => s.path),
    ...matchedGovDocs.map(d => d.path),
    ...matchedAdrs.map(a => a.path),
  ])

  const matchedComments = redactComments
    ? []
    : allOpenComments
        .filter(c => matchedDocPaths.has(c.path))
        .map(sanitizeCommentForContext)

  const involvesUi =
    matchedUiSpecs.length > 0 ||
    queryRoutes.length > 0 ||
    queryFiles.some(f => /(?:^|\/)(?:ui|server|render|styles|client|components|views|pages|public)\b/i.test(f))

  const baseSpecObj = loadBaseSpec({
    ...(baseSpecFile !== undefined ? { baseSpecFile } : {}),
    ...(specRoot !== undefined ? { specRoot } : {}),
  })
  const candidateBaseSections = parseBaseSpecSections(baseSpecObj).filter(sec => {
    const h = sec.heading.toLowerCase()
    if (h.includes("ui & copy") || h.includes("page, tab")) return involvesUi
    return true
  })

  const ungoverned = matchedUiSpecs.length === 0 && matchedGovDocs.length === 0 && matchedAdrs.length === 0
  const baseBundle = {
    schemaVersion: KB_SCHEMA_VERSION,
    slug: project.slug,
    name: project.name,
    ownership: project.ownership,
    status: ungoverned ? "ungoverned" : "governed",
    ungoverned,
    targets: {
      files: queryFiles,
      routes: queryRoutes,
      ...(hasBase ? { base: String(base).trim(), head } : {}),
    },
    ungovernedTargets,
    uiSpecs: [],
    governedDocs: [],
    adrs: [],
    baseSpec: {
      title: baseSpecObj.title,
      source: baseSpecObj.source,
      sections: [],
    },
    openComments: [],
    omitted: [],
    maxBytes: budget,
  }

  // Enforce UTF-8 byte budget greedily in priority order:
  // openComments -> uiSpecs -> governedDocs -> adrs -> baseSpec sections.
  const measure = obj => Buffer.byteLength(JSON.stringify(obj), "utf8")
  const tryPush = (arr, item, omittedMeta) => {
    arr.push(item)
    if (measure(baseBundle) > budget) {
      arr.pop()
      baseBundle.omitted.push({ ...omittedMeta, reason: "max_bytes_exceeded" })
      if (measure(baseBundle) > budget && baseBundle.omitted.length > 0) {
        baseBundle.omitted[baseBundle.omitted.length - 1] = {
          kind: omittedMeta.kind,
          id: omittedMeta.id,
          reason: "max_bytes_exceeded",
        }
      }
      while (measure(baseBundle) > budget && baseBundle.omitted.length > 0) {
        baseBundle.omitted.pop()
        baseBundle.omittedCount = (baseBundle.omittedCount || 0) + 1
      }
      return false
    }
    return true
  }

  for (const c of matchedComments) {
    tryPush(baseBundle.openComments, c, {
      kind: "comment",
      id: c.id,
      title: c.path,
      matchReasons: [{ reason: "open-comment", target: c.path }],
    })
  }
  for (const s of matchedUiSpecs) {
    tryPush(baseBundle.uiSpecs, s, {
      kind: "ui-spec",
      id: s.file,
      title: s.title,
      matchReasons: s.matchReasons,
    })
  }
  for (const d of matchedGovDocs) {
    tryPush(baseBundle.governedDocs, d, {
      kind: "doc",
      id: d.file,
      title: d.title,
      matchReasons: d.matchReasons,
    })
  }
  for (const a of matchedAdrs) {
    tryPush(baseBundle.adrs, a, {
      kind: "adr",
      id: a.file,
      title: a.title,
      matchReasons: a.matchReasons,
    })
  }
  for (const sec of candidateBaseSections) {
    tryPush(baseBundle.baseSpec.sections, sec, {
      kind: "base-spec",
      id: sec.heading,
      title: sec.heading,
      matchReasons: sec.matchReasons,
    })
  }

  return baseBundle
}

function formatReasons(matchReasons = []) {
  return matchReasons
    .map(r => (r.pattern ? `${r.reason}:${r.pattern}` : `${r.reason}:${r.target}`))
    .join(", ")
}

export function formatContextMarkdown(bundle, { maxBytes = DEFAULT_CONTEXT_MAX_BYTES } = {}) {
  const b = assertSupportedSchemaVersion(bundle, { label: "context bundle" })
  const lines = [
    `# spec context — ${b.slug} (${b.ungoverned ? "UNGOVERNED" : "GOVERNED"})`,
    "",
  ]
  const targetParts = []
  if (b.targets?.base) targetParts.push(`base=\`${b.targets.base}\``)
  if (b.targets?.files?.length) targetParts.push(`files: ${b.targets.files.map(f => `\`${f}\``).join(", ")}`)
  if (b.targets?.routes?.length) targetParts.push(`routes: ${b.targets.routes.map(r => `\`${r}\``).join(", ")}`)
  if (targetParts.length) lines.push(`- **Targets:** ${targetParts.join(" · ")}`)
  lines.push(`- **Status:** \`${b.status}\``)
  if (b.ungovernedTargets?.length) {
    lines.push(`- **Ungoverned targets:** ${b.ungovernedTargets.map(t => `\`${t}\``).join(", ")}`)
  }

  if (b.openComments?.length) {
    lines.push("", `## Open Comments (${b.openComments.length})`)
    for (const c of b.openComments) {
      const loc = c.heading ? `${c.path} § ${c.heading}` : c.path
      const quote = c.quote ? ` — "${c.quote.slice(0, 100)}"` : ""
      lines.push(`- \`${c.id}\` **${loc}**${quote}: ${c.body}`)
    }
  }

  if (b.uiSpecs?.length) {
    lines.push("", `## Governing UI Specs (${b.uiSpecs.length})`)
    for (const s of b.uiSpecs) {
      lines.push(`- **${s.title}** (\`${s.file}\`, kind=${s.kind}) — matched via ${formatReasons(s.matchReasons)}`)
      if (s.purpose) lines.push(`  - Purpose: ${s.purpose.replace(/\s+/g, " ").slice(0, 220)}`)
      if (s.routes?.length) lines.push(`  - Routes: ${s.routes.map(r => `\`${r}\``).join(", ")}`)
      lines.push(`  - Interactions: ${s.interactions?.length || 0} · Decisions: ${s.decisionCount || 0} · Open comments: ${s.openComments || 0}`)
    }
  }

  if (b.governedDocs?.length) {
    lines.push("", `## Governed Docs (${b.governedDocs.length})`)
    for (const d of b.governedDocs) {
      lines.push(`- **${d.title}** (\`${d.file}\`) — matched via ${formatReasons(d.matchReasons)}`)
    }
  }

  if (b.adrs?.length) {
    lines.push("", `## Active Accepted ADRs (${b.adrs.length})`)
    for (const a of b.adrs) {
      const heading = String(a.title || "").startsWith(a.id) ? a.title : `${a.id}: ${a.title}`
      lines.push(`- **${heading}** (\`${a.file}\`, status=${a.status}) — matched via ${formatReasons(a.matchReasons)}`)
    }
  }

  if (b.baseSpec?.sections?.length) {
    lines.push("", `## Applicable Base Spec (${b.baseSpec.title})`)
    for (const sec of b.baseSpec.sections) {
      lines.push(`- **${sec.heading}** (${formatReasons(sec.matchReasons)})`)
      for (const rule of sec.rules || []) {
        lines.push(`  - ${rule.slice(0, 240)}`)
      }
    }
  }

  if (b.omitted?.length) {
    lines.push("", `## Omitted (${b.omitted.length} — maxBytes=${b.maxBytes})`)
    for (const o of b.omitted) {
      lines.push(`- \`${o.kind}\` \`${o.id}\`${o.title ? ` (${o.title})` : ""} — ${o.reason}`)
    }
  }

  let out = lines.join("\n") + "\n"
  const budget = Math.max(128, Number(maxBytes) || DEFAULT_CONTEXT_MAX_BYTES)
  if (Buffer.byteLength(out, "utf8") > budget) {
    const suffix = "\n… [truncated to maxBytes]\n"
    const maxContentBytes = Math.max(0, budget - Buffer.byteLength(suffix, "utf8"))
    const buf = Buffer.from(out, "utf8")
    out = buf.subarray(0, maxContentBytes).toString("utf8").replace(/\uFFFD$/, "") + suffix
  }
  return out
}
