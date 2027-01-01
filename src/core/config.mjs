import fs from "node:fs"
import path from "node:path"
import {
  SPEC_ROOT,
  atomicWriteJson,
  resolveAuditRegistryFile,
  resolveDevRoutesFile,
  resolveProjectsFile,
  safeReadJson,
} from "./env.mjs"
import { detectOwnership } from "./git.mjs"
import { BRIDGE_TOOL_IDS, resolveEffectiveProjectTools, sanitizeHttpUrl } from "./tools.mjs"

export const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/
export const RESERVED_SLUGS = new Set([
  "setup",
  "base",
  "health",
  "api",
  "assets",
  "static",
  "favicon.ico",
  "favicon.svg",
  "~",
])

export const DEFAULT_COOLDOWN_SEC = 21600

export function validateSlug(slug, { allowReserved = false } = {}) {
  const s = String(slug || "").trim().toLowerCase()
  if (!SLUG_RE.test(s)) {
    throw new Error(`Invalid slug "${slug}" (expected lowercase alphanumeric with hyphens)`)
  }
  if (!allowReserved && RESERVED_SLUGS.has(s)) {
    throw new Error(`Slug "${s}" is reserved`)
  }
  return s
}

export function loadRepoSpecConfig(repoRoot) {
  const cfgPath = path.join(repoRoot, "spec.config.json")
  if (!fs.existsSync(cfgPath)) return null
  return safeReadJson(cfgPath, null)
}

export function normalizeProject(entry, { defaultRoot = SPEC_ROOT } = {}) {
  const repoRoot = path.resolve(entry.repoRoot || defaultRoot)
  const localCfg = loadRepoSpecConfig(repoRoot) || {}
  const merged = { ...localCfg, ...entry }
  const slug = validateSlug(merged.slug || path.basename(repoRoot), {
    allowReserved: Boolean(merged.allowReserved),
  })
  const detected = detectOwnership(repoRoot, merged.origin || null)
  const ownership = merged.ownership === "hackclub" || merged.ownership === "personal"
    ? merged.ownership
    : detected.ownership
  const themePolicy =
    merged.themePolicy ||
    (ownership === "hackclub" ? "project-custom" : "polytroper-design")
  const docsDirRel = String(merged.docsDir || "docs").replace(/^\/+/, "")
  const commentsFileRel = String(merged.commentsFile || "tmp/kb_comments.jsonl").replace(/^\/+/, "")
  const explicitCommentsFile = Boolean(
    (entry?.commentsFile && entry.commentsFile !== "tmp/kb_comments.jsonl") ||
    (!entry?.commentsFile && localCfg?.commentsFile && localCfg.commentsFile !== "tmp/kb_comments.jsonl")
  )
  const docsRoot = path.resolve(repoRoot, docsDirRel)
  const commentsPath = path.resolve(repoRoot, commentsFileRel)
  const toolUrls =
    merged.toolUrls && typeof merged.toolUrls === "object"
      ? Object.fromEntries(
          BRIDGE_TOOL_IDS.map(id => [id, sanitizeHttpUrl(merged.toolUrls[id])]).filter(([, href]) => Boolean(href))
        )
      : null
  const hasExplicitEntryTools = Array.isArray(entry?.tools)
  const tools = resolveEffectiveProjectTools(
    {
      ownership,
      themePolicy,
      repoRoot,
      tools: Array.isArray(merged.tools) ? merged.tools : null,
      toolUrls,
    },
    { explicitTools: hasExplicitEntryTools }
  )
  const cooldownSec = Number(merged.sync?.cooldownSec ?? DEFAULT_COOLDOWN_SEC)
  const dev =
    merged.dev && typeof merged.dev === "object"
      ? {
          ...(typeof merged.dev.command === "string" && merged.dev.command.trim()
            ? { command: merged.dev.command.trim() }
            : {}),
          ...(Number.isInteger(Number(merged.dev.defaultPort)) && Number(merged.dev.defaultPort) > 0 && Number(merged.dev.defaultPort) <= 65535
            ? { defaultPort: Number(merged.dev.defaultPort) }
            : {}),
          ...(typeof merged.dev.basePath === "string" && merged.dev.basePath.trim()
            ? { basePath: merged.dev.basePath.trim() }
            : {}),
          ...(typeof merged.dev.healthPath === "string" && merged.dev.healthPath.trim()
            ? { healthPath: merged.dev.healthPath.trim() }
            : {}),
        }
      : null

  return {
    slug,
    name: String(merged.name || slug),
    description: String(merged.description || ""),
    repoRoot,
    docsDir: docsDirRel,
    docsRoot,
    commentsFile: commentsFileRel,
    commentsPath,
    explicitCommentsFile,
    origin: detected.origin,
    ownership,
    themePolicy,
    tools,
    sync: {
      cooldownSec: Number.isFinite(cooldownSec) && cooldownSec >= 0 ? cooldownSec : DEFAULT_COOLDOWN_SEC,
    },
    ...(dev && Object.keys(dev).length ? { dev } : {}),
    ...(toolUrls && Object.keys(toolUrls).length ? { toolUrls } : {}),
    isSelf: Boolean(merged.isSelf),
  }
}

export function loadDevRoutesRegistry(devRoutesFile = resolveDevRoutesFile()) {
  const bySlug = new Map()
  if (!devRoutesFile) return bySlug
  const raw = safeReadJson(devRoutesFile, null)
  const list = Array.isArray(raw?.routes) ? raw.routes : []
  for (const r of list) {
    if (!r || typeof r !== "object" || !r.slug || !r.url) continue
    let parsed
    try {
      parsed = new URL(String(r.url))
    } catch {
      continue
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue
    const slug = String(r.slug).trim().toLowerCase()
    if (!SLUG_RE.test(slug)) continue
    const entry = {
      slug,
      branch: String(r.branch || "dev"),
      host: String(r.host || parsed.host),
      url: parsed.href,
      port: Number.isInteger(Number(r.port)) ? Number(r.port) : null,
      source: String(r.source || "auto"),
    }
    const existing = bySlug.get(slug) || []
    existing.push(entry)
    bySlug.set(slug, existing)
  }
  for (const arr of bySlug.values()) {
    arr.sort((a, b) => a.branch.localeCompare(b.branch) || a.host.localeCompare(b.host))
  }
  return bySlug
}

export function loadToolkitLinks(override = null, { selfUrl = "" } = {}) {
  const raw = override !== null && override !== undefined ? override : (process.env.SPEC_TOOLKIT_LINKS || "")
  let entries = []
  if (Array.isArray(raw)) {
    entries = raw
  } else if (typeof raw === "string") {
    const trimmed = raw.trim()
    if (!trimmed) return []
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed)) entries = parsed
      } catch {
        return []
      }
    } else {
      entries = trimmed
        .split(",")
        .map(part => part.trim())
        .filter(Boolean)
        .map(part => {
          const eq = part.indexOf("=")
          if (eq <= 0) return null
          return { label: part.slice(0, eq).trim(), url: part.slice(eq + 1).trim() }
        })
        .filter(Boolean)
    }
  } else {
    return []
  }

  let selfParsed = null
  if (selfUrl) {
    try {
      selfParsed = new URL(String(selfUrl))
    } catch {
      selfParsed = null
    }
  }
  const normPath = p => String(p || "/").replace(/\/+$/, "") || "/"

  const out = []
  const seen = new Set()
  for (const item of entries) {
    if (!item || typeof item !== "object") continue
    const label = String(item.label || "").trim().slice(0, 32)
    const rawUrl = String(item.url || "").trim()
    if (!label || !rawUrl) continue
    let parsed
    try {
      parsed = new URL(rawUrl)
    } catch {
      continue
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue
    if (selfParsed && parsed.origin === selfParsed.origin && normPath(parsed.pathname) === normPath(selfParsed.pathname)) {
      continue
    }
    const href = parsed.href
    if (seen.has(href)) continue
    seen.add(href)
    out.push({ label, url: href })
  }
  return out
}

export function loadProjectsRegistry(projectsFile = resolveProjectsFile()) {
  const raw = safeReadJson(projectsFile, { projects: [] })
  const list = Array.isArray(raw?.projects) ? raw.projects : []
  const bySlug = new Map()
  for (const entry of list) {
    if (!entry?.slug) continue
    try {
      const proj = normalizeProject(entry)
      bySlug.set(proj.slug, proj)
    } catch {
      // Skip invalid entries cleanly.
    }
  }
  return [...bySlug.values()]
}

export function saveProjectsRegistry(projectsFile = resolveProjectsFile(), entries = []) {
  const clean = entries.map(p => ({
    slug: p.slug,
    name: p.name,
    description: p.description || "",
    repoRoot: path.resolve(p.repoRoot),
    docsDir: p.docsDir || "docs",
    commentsFile: p.commentsFile || "tmp/kb_comments.jsonl",
    ownership: p.ownership || "personal",
    themePolicy: p.themePolicy || (p.ownership === "hackclub" ? "project-custom" : "polytroper-design"),
    tools: Array.isArray(p.tools) ? p.tools : ["spec"],
    ...(p.dev && Object.keys(p.dev).length ? { dev: p.dev } : {}),
    ...(p.toolUrls && Object.keys(p.toolUrls).length ? { toolUrls: p.toolUrls } : {}),
    ...(p.isSelf ? { isSelf: true } : {}),
  }))
  atomicWriteJson(projectsFile, { projects: clean })
  return clean
}

export function upsertProjectRegistration(projectsFile = resolveProjectsFile(), entry) {
  const norm = normalizeProject(entry)
  const existing = loadProjectsRegistry(projectsFile)
  const next = existing.filter(p => p.slug !== norm.slug)
  next.push(norm)
  next.sort((a, b) => a.slug.localeCompare(b.slug))
  saveProjectsRegistry(projectsFile, next)
  return norm
}

export function removeProjectRegistration(projectsFile = resolveProjectsFile(), slug) {
  const target = validateSlug(slug)
  const existing = loadProjectsRegistry(projectsFile)
  const next = existing.filter(p => p.slug !== target)
  saveProjectsRegistry(projectsFile, next)
  return next.length !== existing.length
}

export function upsertAuditRegistration(auditRegistryFile = resolveAuditRegistryFile(), entry) {
  const data = safeReadJson(auditRegistryFile, { apps: [] })
  const apps = Array.isArray(data?.apps) ? data.apps : []
  const slug = validateSlug(entry.slug)
  const nextEntry = {
    slug,
    name: entry.name || slug,
    description: entry.description || "",
    repoRoot: path.resolve(entry.repoRoot),
    ownership: entry.ownership || "personal",
    themePolicy:
      entry.themePolicy ||
      (entry.ownership === "hackclub" ? "project-custom" : "polytroper-design"),
    targetBranch: entry.targetBranch || "main",
    ...(entry.baseUrl ? { baseUrl: entry.baseUrl } : {}),
  }
  const filtered = apps.filter(a => a?.slug !== slug)
  filtered.push(nextEntry)
  filtered.sort((a, b) => String(a.slug).localeCompare(String(b.slug)))
  atomicWriteJson(auditRegistryFile, { apps: filtered })
  return nextEntry
}
