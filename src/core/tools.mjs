import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { atomicWriteFile, atomicWriteJson, resolveSpecCacheDir, safeReadJson } from "./env.mjs"
import { gitOut, gitRun, isGitRepo, listSubmodules } from "./git.mjs"

export const DEFAULT_SYNC_COOLDOWN_SEC = 21600
export const SYNC_HOOK_MARKER = "# spec-auto-sync"
export const PRE_COMMIT_GUARD_MARKER = "# spec-no-submodules"
export const SYNC_HOOK_NAMES = ["post-checkout", "post-merge"]
export const SYNC_STATE_REL = "tmp/spec-sync-state.json"

export const TOOLS_LOCK_FILE = "spec.tools.lock.json"
export const TOOLS_LOCK_SCHEMA_VERSION = 1

export const PERSONAL_TOOLS = {
  spec: {
    id: "spec",
    name: "spec",
    repoUrl: "https://github.com/polytroper/spec.git",
    submodulePath: "vendor/spec",
    visibility: "public",
    defaultPersonal: true,
    defaultHackClub: true,
    description: "Wiki-style KB, /~spec/ dual-serving, comments inbox, and personal tool auto-sync.",
  },
  audit: {
    id: "audit",
    name: "audit",
    repoUrl: "https://github.com/polytroper/audit.git",
    submodulePath: "vendor/audit",
    visibility: "public",
    defaultPersonal: true,
    defaultHackClub: false,
    description: "7 standard audit suites plus custom per-app audits and live console.",
  },
  design: {
    id: "design",
    name: "design",
    repoUrl: "https://github.com/polytroper/design.git",
    submodulePath: "vendor/design",
    visibility: "private",
    defaultPersonal: true,
    defaultHackClub: false,
    description: "Indium fleet design system, multi-palette tokens, HTML/JS/Tailwind component specs, per-app palette views, and audit contracts (supersedes palette).",
  },
  palette: {
    id: "palette",
    name: "palette",
    repoUrl: "https://github.com/polytroper/palette.git",
    submodulePath: "vendor/palette",
    visibility: "private",
    defaultPersonal: false,
    defaultHackClub: false,
    deprecated: true,
    description: "Deprecated — superseded by design (vendor/design).",
  },
  auth: {
    id: "auth",
    name: "auth",
    repoUrl: "https://github.com/polytroper/auth.git",
    submodulePath: "vendor/auth",
    visibility: "private",
    defaultPersonal: true,
    defaultHackClub: false,
    description: "Personal Cloudflare Access control plane, origin JWT/env sync, WebAuthn passkey SSO, OIDC 1.0, and forward-auth.",
  },
  dash: {
    id: "dash",
    name: "dash",
    repoUrl: "https://github.com/polytroper/dash.git",
    submodulePath: "vendor/dash",
    visibility: "private",
    defaultPersonal: true,
    defaultHackClub: false,
    description: "Centralized multi-app vital dashboard, dev-deployment feedback overlay, and T3 work queue bridge.",
  },
  sims: {
    id: "sims",
    name: "sims",
    repoUrl: "https://github.com/polytroper/sims.git",
    submodulePath: "vendor/sims",
    visibility: "private",
    defaultPersonal: false,
    defaultHackClub: false,
    description: "Simulated user evaluation harness, Professor Council reviews, and synthetic UX runs.",
  },
  explain: {
    id: "explain",
    name: "explain",
    repoUrl: "https://github.com/polytroper/explain.git",
    submodulePath: "vendor/explain",
    visibility: "private",
    defaultPersonal: false,
    defaultHackClub: false,
    description: "Product explainer, landing-page narrative, and overview video studio.",
  },
}

export const PERSONAL_TOOL_IDS = Object.keys(PERSONAL_TOOLS)
export const BRIDGE_TOOL_IDS = ["audit", "design", "auth", "dash", "sims", "explain"]
export const VENDOR_TOOL_GITIGNORE_LINES = [
  "/vendor/spec/",
  "/vendor/audit/",
  "/vendor/design/",
  "/vendor/auth/",
  "/vendor/dash/",
  "/vendor/sims/",
  "/vendor/explain/",
  "/vendor/palette/",
]
export const MANAGED_VENDOR_PATHS = new Set(Object.values(PERSONAL_TOOLS).map(t => t.submodulePath))
const TOOL_ID_RE = /^[a-z0-9][a-z0-9-]*$/
const VENDOR_PATH_RE = /^vendor\/[a-z0-9][a-z0-9-]*$/
const SHA40_RE = /^[0-9a-f]{40}$/i

export function sanitizeHttpUrl(raw, { stripTrailingSlash = false } = {}) {
  const s = String(raw || "").trim()
  if (!s) return null
  let parsed
  try {
    parsed = new URL(s)
  } catch {
    return null
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
  return stripTrailingSlash ? parsed.href.replace(/\/+$/, "") : parsed.href
}

function isLoopbackHost(hostname) {
  const h = String(hostname || "").toLowerCase()
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]"
}

function deriveSiblingOrigin(anchorUrl, toolId) {
  const clean = sanitizeHttpUrl(anchorUrl, { stripTrailingSlash: true })
  if (!clean) return null
  let u
  try {
    u = new URL(clean)
  } catch {
    return null
  }
  const m = /^(?:spec|audit|design|auth|dash|sims|explain)\.(.+\..+)$/i.exec(u.hostname)
  if (!m) return null
  const port = u.port ? `:${u.port}` : ""
  return `${u.protocol}//${toolId}.${m[1].toLowerCase()}${port}`
}

export function resolveToolBaseUrls({ env = process.env, authConfig = null, toolUrls = null } = {}) {
  const safeEnv = env && typeof env === "object" ? env : {}
  const resolved = { audit: null, design: null, auth: null, dash: null, sims: null, explain: null }
  const locked = new Set()

  if (toolUrls && typeof toolUrls === "object") {
    for (const id of BRIDGE_TOOL_IDS) {
      if (Object.prototype.hasOwnProperty.call(toolUrls, id)) {
        locked.add(id)
        resolved[id] = sanitizeHttpUrl(toolUrls[id], { stripTrailingSlash: true })
      }
    }
  }

  const publicUrl = sanitizeHttpUrl(
    authConfig !== null ? authConfig?.publicUrl : safeEnv.SPEC_PUBLIC_URL,
    { stripTrailingSlash: true }
  )
  const hasNonLoopbackPublicUrl = Boolean(
    publicUrl && !isLoopbackHost(new URL(publicUrl).hostname)
  )

  if (!locked.has("audit")) {
    resolved.audit = sanitizeHttpUrl(
      safeEnv.SPEC_AUDIT_PUBLIC_URL || safeEnv.SPEC_AUDIT_URL || safeEnv.AUDIT_PUBLIC_URL,
      { stripTrailingSlash: true }
    )
  }

  if (!locked.has("design")) {
    resolved.design = sanitizeHttpUrl(
      safeEnv.SPEC_DESIGN_PUBLIC_URL || safeEnv.SPEC_DESIGN_URL || safeEnv.DESIGN_PUBLIC_URL,
      { stripTrailingSlash: true }
    )
  }

  if (!locked.has("auth")) {
    let authBase = sanitizeHttpUrl(
      safeEnv.SPEC_AUTH_PUBLIC_URL || safeEnv.AUTH_PUBLIC_URL,
      { stripTrailingSlash: true }
    )
    if (!authBase) {
      const cand = sanitizeHttpUrl(authConfig?.authPublicUrl, { stripTrailingSlash: true })
      if (cand) {
        const loopback = isLoopbackHost(new URL(cand).hostname)
        if (!loopback || (authConfig?.authPublicUrl !== authConfig?.authUrl && !hasNonLoopbackPublicUrl)) {
          authBase = cand
        }
      }
    }
    resolved.auth = authBase
  }

  if (!locked.has("dash")) {
    let dashBase = sanitizeHttpUrl(
      safeEnv.SPEC_DASH_PUBLIC_URL || safeEnv.SPEC_DASH_URL || safeEnv.DASH_PUBLIC_URL,
      { stripTrailingSlash: true }
    )
    if (!dashBase) {
      const cand = sanitizeHttpUrl(authConfig?.dashUrl, { stripTrailingSlash: true })
      if (cand) {
        const loopback = isLoopbackHost(new URL(cand).hostname)
        if (!loopback || !hasNonLoopbackPublicUrl) {
          dashBase = cand
        }
      }
    }
    resolved.dash = dashBase
  }

  if (!locked.has("sims")) {
    resolved.sims = sanitizeHttpUrl(
      safeEnv.SPEC_SIMS_PUBLIC_URL || safeEnv.SPEC_SIMS_URL || safeEnv.SIMS_PUBLIC_URL,
      { stripTrailingSlash: true }
    )
  }

  if (!locked.has("explain")) {
    resolved.explain = sanitizeHttpUrl(
      safeEnv.SPEC_EXPLAIN_PUBLIC_URL || safeEnv.SPEC_EXPLAIN_URL || safeEnv.EXPLAIN_PUBLIC_URL,
      { stripTrailingSlash: true }
    )
  }

  const anchors = [
    publicUrl,
    resolved.auth,
    resolved.audit,
    resolved.design,
    resolved.dash,
    resolved.sims,
    resolved.explain,
  ].filter(Boolean)
  for (const id of BRIDGE_TOOL_IDS) {
    if (locked.has(id) || resolved[id]) continue
    for (const anchor of anchors) {
      const derived = deriveSiblingOrigin(anchor, id)
      if (derived) {
        resolved[id] = derived
        break
      }
    }
  }

  return resolved
}

export function resolveEffectiveProjectTools(project, { explicitTools = false } = {}) {
  const ownership = project?.ownership === "hackclub" ? "hackclub" : "personal"
  const themePolicy = String(project?.themePolicy || (ownership === "hackclub" ? "project-custom" : "polytroper-design"))
  const isHackClub = ownership === "hackclub" || themePolicy === "project-custom"
  const rawTools = Array.isArray(project?.tools)
    ? [...new Set(project.tools.map(t => String(t || "").trim().toLowerCase()).filter(Boolean))]
    : null

  if (isHackClub) {
    const base = rawTools || ["spec"]
    const filtered = base.filter(id => PERSONAL_TOOLS[id]?.visibility !== "private")
    return filtered.length ? filtered : ["spec"]
  }

  if (explicitTools && rawTools) {
    return rawTools
  }

  const merged = new Set(rawTools || ["spec", "audit", "design", "auth"])
  if (project?.repoRoot) {
    const lock = readToolsLock(project.repoRoot)
    if (lock?.tools && typeof lock.tools === "object") {
      for (const id of Object.keys(lock.tools)) {
        const clean = String(id || "").trim().toLowerCase()
        if (PERSONAL_TOOLS[clean] || BRIDGE_TOOL_IDS.includes(clean)) {
          merged.add(clean)
        }
      }
    }
  }
  if (project?.toolUrls && typeof project.toolUrls === "object") {
    for (const [id, url] of Object.entries(project.toolUrls)) {
      const clean = String(id || "").trim().toLowerCase()
      if ((PERSONAL_TOOLS[clean] || BRIDGE_TOOL_IDS.includes(clean)) && sanitizeHttpUrl(url)) {
        merged.add(clean)
      }
    }
  }
  const ordered = [...merged]
  const specIdx = ordered.indexOf("spec")
  if (specIdx > 0) {
    ordered.splice(specIdx, 1)
    ordered.unshift("spec")
  }
  return ordered
}

function toolBridgeAriaLabel(id, name, { self = false } = {}) {
  if (id === "audit") {
    return self ? "Open audit console (opens in new tab)" : `Open audit dashboard for ${name} (opens in new tab)`
  }
  if (id === "design") {
    return self ? "Open design system console (opens in new tab)" : `Open design system console for ${name} (opens in new tab)`
  }
  if (id === "auth") {
    return self ? "Open auth control plane (opens in new tab)" : `Open auth settings for ${name} (opens in new tab)`
  }
  if (id === "dash") {
    return self ? "Open dash console (opens in new tab)" : `Open dash dashboard for ${name} (opens in new tab)`
  }
  if (id === "sims") {
    return self ? "Open sims console (opens in new tab)" : `Open sims evaluations for ${name} (opens in new tab)`
  }
  if (id === "explain") {
    return self ? "Open explain console (opens in new tab)" : `Open explain studio for ${name} (opens in new tab)`
  }
  return `Open ${id} for ${name} (opens in new tab)`
}

export function resolveProjectToolLinks(project, { toolBaseUrls = {}, knownSlugs = null } = {}) {
  const slug = String(project?.slug || "").trim().toLowerCase()
  const name = String(project?.name || slug || "project")
  const isHackClub = project?.ownership === "hackclub" || project?.themePolicy === "project-custom"
  const slugSet =
    knownSlugs instanceof Set
      ? knownSlugs
      : new Set(Array.isArray(knownSlugs) ? knownSlugs.map(s => String(s || "").trim().toLowerCase()) : [])
  const tools = Array.isArray(project?.tools) ? project.tools : []
  const overrides = project?.toolUrls && typeof project.toolUrls === "object" ? project.toolUrls : {}
  const links = {}

  for (const rawId of tools) {
    const id = String(rawId || "").trim().toLowerCase()
    if (!BRIDGE_TOOL_IDS.includes(id)) continue
    if (isHackClub && PERSONAL_TOOLS[id]?.visibility === "private") continue

    // 1. Per-project override
    const overrideHref = sanitizeHttpUrl(overrides[id])
    if (overrideHref) {
      links[id] = {
        href: overrideHref,
        external: true,
        source: "project",
        ariaLabel: toolBridgeAriaLabel(id, name, { self: slug === id }),
      }
      continue
    }

    // 2. Resolved console base URL
    const base = sanitizeHttpUrl(toolBaseUrls?.[id], { stripTrailingSlash: true })
    if (base) {
      let href
      if (id === "audit") {
        href = slug === "audit" ? `${base}/` : `${base}/${encodeURIComponent(slug)}/`
      } else if (id === "design") {
        href = `${base}/`
      } else {
        href = slug === id ? `${base}/` : `${base}/apps/${encodeURIComponent(slug)}`
      }
      links[id] = {
        href,
        external: true,
        source: "console",
        ariaLabel: toolBridgeAriaLabel(id, name, { self: slug === id }),
      }
      continue
    }

    // 3. Local KB fallback
    if (slugSet.has(id) && slug !== id) {
      links[id] = {
        href: `/${encodeURIComponent(id)}/`,
        external: false,
        source: "kb",
        ariaLabel: `Open ${id} knowledgebase`,
      }
      continue
    }

    // 4. Canonical tool repository fallback
    const repoUrl = PERSONAL_TOOLS[id].repoUrl.replace(/\.git$/i, "")
    links[id] = {
      href: repoUrl,
      external: true,
      source: "repo",
      ariaLabel: `Open ${id} tool repository for ${name} (opens in new tab)`,
    }
  }

  return links
}

export function defaultToolsForOwnership(ownership = "personal") {
  return PERSONAL_TOOL_IDS.filter(id =>
    ownership === "hackclub" ? PERSONAL_TOOLS[id].defaultHackClub : PERSONAL_TOOLS[id].defaultPersonal
  )
}

export function listToolsCatalog() {
  return PERSONAL_TOOL_IDS.filter(id => !PERSONAL_TOOLS[id].deprecated).map(id => ({ ...PERSONAL_TOOLS[id] }))
}

function isValidRepoUrl(raw) {
  const s = String(raw || "").trim()
  if (!s) return false
  if (s.startsWith("-")) return false
  if (/[\r\n"]/.test(s)) return false
  if (/^[a-z0-9+.-]+::/i.test(s)) return false
  return true
}

function isLocalRepoPath(repoUrl) {
  const s = String(repoUrl || "").trim()
  if (!s) return false
  if (s.startsWith("file://")) return true
  if (path.isAbsolute(s) || s.startsWith("./") || s.startsWith("../")) return true
  try {
    return fs.existsSync(s)
  } catch {
    return false
  }
}

function normalizeComparableRepoUrl(raw) {
  const s = String(raw || "").trim().replace(/\/+$/, "").replace(/\.git$/i, "")
  if (!s) return ""
  const scpMatch = /^git@([^:]+):(.+)$/i.exec(s)
  if (scpMatch) return `${scpMatch[1].toLowerCase()}/${scpMatch[2].replace(/^\/+/, "").toLowerCase()}`
  try {
    const u = new URL(s)
    return `${u.hostname.toLowerCase()}${u.pathname.replace(/\/+$/, "").toLowerCase()}`
  } catch {
    return s.toLowerCase()
  }
}

export function normalizeToolsLock(raw) {
  if (!raw || typeof raw !== "object") return null
  const inputTools = raw.tools && typeof raw.tools === "object" ? raw.tools : {}
  const sortedIds = Object.keys(inputTools)
    .map(k => String(k || "").trim().toLowerCase())
    .filter(k => TOOL_ID_RE.test(k))
    .sort((a, b) => a.localeCompare(b))

  const tools = {}
  for (const id of sortedIds) {
    const entry = inputTools[id]
    if (!entry || typeof entry !== "object") continue
    const relPath = String(entry.path || PERSONAL_TOOLS[id]?.submodulePath || `vendor/${id}`).trim()
    const repoUrl = String(entry.repoUrl || PERSONAL_TOOLS[id]?.repoUrl || "").trim()
    const commit = String(entry.commit || "").trim().toLowerCase()
    if (!VENDOR_PATH_RE.test(relPath)) continue
    if (!isValidRepoUrl(repoUrl)) continue
    if (!SHA40_RE.test(commit)) continue
    tools[id] = {
      path: relPath,
      repoUrl,
      commit,
    }
  }
  return {
    schemaVersion: TOOLS_LOCK_SCHEMA_VERSION,
    tools,
  }
}

export function serializeToolsLock(lock) {
  const normalized = normalizeToolsLock(lock) || {
    schemaVersion: TOOLS_LOCK_SCHEMA_VERSION,
    tools: {},
  }
  const orderedTools = {}
  for (const id of Object.keys(normalized.tools).sort((a, b) => a.localeCompare(b))) {
    const entry = normalized.tools[id]
    orderedTools[id] = {
      path: entry.path,
      repoUrl: entry.repoUrl,
      commit: entry.commit,
    }
  }
  return JSON.stringify(
    {
      schemaVersion: TOOLS_LOCK_SCHEMA_VERSION,
      tools: orderedTools,
    },
    null,
    2
  ) + "\n"
}

export function readToolsLock(rootDir) {
  const lockPath = path.join(path.resolve(rootDir), TOOLS_LOCK_FILE)
  if (!fs.existsSync(lockPath)) return null
  const parsed = safeReadJson(lockPath, null)
  if (!parsed || typeof parsed !== "object") return null
  return normalizeToolsLock(parsed)
}

export function writeToolsLock(rootDir, toolsMap) {
  const lockPath = path.join(path.resolve(rootDir), TOOLS_LOCK_FILE)
  const content = serializeToolsLock({
    schemaVersion: TOOLS_LOCK_SCHEMA_VERSION,
    tools: toolsMap,
  })
  const prev = fs.existsSync(lockPath) ? fs.readFileSync(lockPath, "utf8") : null
  if (prev === content) {
    return { path: lockPath, changed: false, created: false }
  }
  atomicWriteFile(lockPath, content)
  return { path: lockPath, changed: true, created: prev === null }
}

function buildToolGitEnv(baseEnv = process.env) {
  const env = { ...baseEnv, GIT_TERMINAL_PROMPT: "0" }
  const rawCount = Number.parseInt(env.GIT_CONFIG_COUNT || "0", 10)
  let count = Number.isFinite(rawCount) && rawCount > 0 ? rawCount : 0
  const existingKeys = new Set()
  for (let i = 0; i < count; i++) {
    const k = String(env[`GIT_CONFIG_KEY_${i}`] || "").trim().toLowerCase()
    if (k) existingKeys.add(k)
  }
  const additions = [
    ["protocol.file.allow", "always"],
    ["uploadpack.allowAnySHA1InWant", "true"],
  ]
  for (const [key, val] of additions) {
    if (!existingKeys.has(key.toLowerCase())) {
      env[`GIT_CONFIG_KEY_${count}`] = key
      env[`GIT_CONFIG_VALUE_${count}`] = val
      count += 1
    }
  }
  env.GIT_CONFIG_COUNT = String(count)
  return env
}

function toolGitOut(args, cwd, { env = buildToolGitEnv(), timeout = 15000 } = {}) {
  try {
    return execFileSync("git", args, {
      cwd,
      env,
      timeout,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch {
    return null
  }
}

function toolGitRun(args, cwd, { env = buildToolGitEnv(), timeout = 30000 } = {}) {
  try {
    const stdout = execFileSync("git", args, {
      cwd,
      env,
      timeout,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    })
    return { ok: true, stdout: stdout.trim(), stderr: "" }
  } catch (err) {
    return {
      ok: false,
      stdout: String(err?.stdout || "").trim(),
      stderr: String(err?.stderr || err?.message || "").trim(),
      status: err?.status ?? null,
    }
  }
}

export function resolveToolBareRepo(toolId, cacheDir = null) {
  const safeId = String(toolId || "").trim().toLowerCase()
  if (!TOOL_ID_RE.test(safeId)) {
    throw new Error(`Invalid tool id "${toolId}"`)
  }
  const baseCache = resolveSpecCacheDir(cacheDir)
  const bareDir = path.join(baseCache, "repos", `${safeId}.git`)
  if (!fs.existsSync(path.join(bareDir, "HEAD"))) {
    fs.mkdirSync(path.dirname(bareDir), { recursive: true })
    const res = toolGitRun(["-c", "init.defaultBranch=main", "init", "--bare", "--quiet", bareDir], baseCache)
    if (!res.ok) {
      throw new Error(`Failed to initialize bare cache at ${bareDir}: ${res.stderr}`)
    }
  }
  return bareDir
}

function candidateLocalToolDirs(toolId, { rootDir = null, relPath = null, localSeedDirs = null } = {}) {
  const candidates = []
  const seen = new Set()
  const add = dir => {
    if (!dir) return
    const resolved = path.resolve(dir)
    if (seen.has(resolved)) return
    seen.add(resolved)
    if (fs.existsSync(resolved)) candidates.push(resolved)
  }

  if (rootDir && relPath) {
    add(path.join(rootDir, relPath))
  }
  if (Array.isArray(localSeedDirs)) {
    for (const base of localSeedDirs) {
      if (base) add(path.join(base, toolId))
    }
  }
  const envSeeds = process.env.SPEC_LOCAL_SEED_DIRS || ""
  if (envSeeds) {
    for (const base of envSeeds.split(path.delimiter).map(s => s.trim()).filter(Boolean)) {
      add(path.join(base, toolId))
    }
  }
  const home = os.homedir()
  if (home) {
    add(path.join(home, "projects", toolId))
    add(path.join(home, ".t3/projects", toolId))
  }
  return candidates
}

function hasCommitInRepo(repoDir, sha40) {
  if (!SHA40_RE.test(String(sha40 || ""))) return false
  const res = toolGitRun(["-C", repoDir, "cat-file", "-e", `${sha40}^{commit}`], repoDir)
  return res.ok
}

function ensurePinRef(bareDir, commit) {
  const pinRel = path.join("refs", "pins", commit)
  if (!fs.existsSync(path.join(bareDir, pinRel))) {
    toolGitRun(["-C", bareDir, "update-ref", `refs/pins/${commit}`, commit], bareDir)
  }
}

export function ensureCommitInBareCache({
  toolId,
  repoUrl,
  commit,
  bareDir = null,
  cacheDir = null,
  rootDir = null,
  relPath = null,
  localSeedDirs = null,
} = {}) {
  const sha = String(commit || "").trim().toLowerCase()
  if (!SHA40_RE.test(sha)) {
    return { ok: false, error: `Invalid commit SHA "${commit}" for ${toolId}` }
  }
  const resolvedBare = bareDir || resolveToolBareRepo(toolId, cacheDir)

  // 1. Bare cache hit
  if (hasCommitInRepo(resolvedBare, sha)) {
    ensurePinRef(resolvedBare, sha)
    return { ok: true, source: "cache", bareDir: resolvedBare }
  }

  // 2. Local checkout seed hit (zero network)
  const seeds = candidateLocalToolDirs(toolId, { rootDir, relPath, localSeedDirs })
  for (const seed of seeds) {
    if (!hasCommitInRepo(seed, sha)) continue
    let fetchRes = toolGitRun(["-C", resolvedBare, "fetch", "--quiet", "--no-tags", seed, `${sha}:refs/pins/${sha}`], resolvedBare, { timeout: 25000 })
    if (!fetchRes.ok) {
      const seedHead = toolGitOut(["-C", seed, "rev-parse", "HEAD"], seed)
      if (seedHead && seedHead.toLowerCase() === sha) {
        fetchRes = toolGitRun(["-C", resolvedBare, "fetch", "--quiet", "--no-tags", seed, `HEAD:refs/pins/${sha}`], resolvedBare, { timeout: 25000 })
      }
    }
    if (!fetchRes.ok) {
      toolGitRun(["-C", resolvedBare, "fetch", "--quiet", "--no-tags", seed, "+refs/heads/*:refs/seeds/local/*"], resolvedBare, { timeout: 25000 })
    }
    if (hasCommitInRepo(resolvedBare, sha)) {
      ensurePinRef(resolvedBare, sha)
      return { ok: true, source: "local", seed, bareDir: resolvedBare }
    }
  }

  // 3. Upstream repoUrl fetch
  if (!isValidRepoUrl(repoUrl)) {
    return { ok: false, error: `Invalid repoUrl "${repoUrl}" for ${toolId}` }
  }
  const isLocal = isLocalRepoPath(repoUrl)
  const shallowArgs = isLocal ? [] : ["--depth=1"]
  let remoteFetch = toolGitRun(
    ["-C", resolvedBare, "fetch", "--quiet", ...shallowArgs, "--no-tags", repoUrl, `${sha}:refs/pins/${sha}`],
    resolvedBare,
    { timeout: 45000 }
  )
  if (!remoteFetch.ok && !hasCommitInRepo(resolvedBare, sha)) {
    remoteFetch = toolGitRun(
      ["-C", resolvedBare, "fetch", "--quiet", "--no-tags", repoUrl, "+refs/heads/*:refs/remotes/origin/*"],
      resolvedBare,
      { timeout: 45000 }
    )
  }
  if (hasCommitInRepo(resolvedBare, sha)) {
    ensurePinRef(resolvedBare, sha)
    return { ok: true, source: "remote", bareDir: resolvedBare }
  }
  return {
    ok: false,
    error: remoteFetch.stderr || `Commit ${sha} not found for ${toolId} (${repoUrl})`,
  }
}

export function fetchLatestToBareCache({
  toolId,
  repoUrl,
  branch = null,
  bareDir = null,
  cacheDir = null,
  rootDir = null,
  relPath = null,
  localSeedDirs = null,
  allowLocalFallback = false,
} = {}) {
  if (!isValidRepoUrl(repoUrl)) {
    return { ok: false, error: `Invalid repoUrl "${repoUrl}" for ${toolId}` }
  }
  const resolvedBare = bareDir || resolveToolBareRepo(toolId, cacheDir)

  // Warm bare cache from matching local seed if cache is still empty
  const hasAnyRef = Boolean(toolGitOut(["-C", resolvedBare, "for-each-ref", "--count=1"], resolvedBare))
  const normTarget = normalizeComparableRepoUrl(repoUrl)
  let seededLocalRef = false
  if ((!hasAnyRef || allowLocalFallback) && !isLocalRepoPath(repoUrl)) {
    for (const seed of candidateLocalToolDirs(toolId, { rootDir, relPath, localSeedDirs })) {
      const seedOrigin = toolGitOut(["-C", seed, "remote", "get-url", "origin"], seed)
      if (!seedOrigin) continue
      const normSeed = normalizeComparableRepoUrl(seedOrigin)
      if (normSeed && normSeed === normTarget) {
        const seedRes = toolGitRun(
          ["-C", resolvedBare, "fetch", "--quiet", "--no-tags", seed, "+HEAD:refs/seeds/local/HEAD"],
          resolvedBare,
          { timeout: 25000 }
        )
        if (seedRes.ok) {
          seededLocalRef = true
          break
        }
      }
    }
  }

  const refspec = branch
    ? `+refs/heads/${branch}:refs/remotes/origin/${branch}`
    : "+HEAD:refs/remotes/origin/HEAD"
  const targetRef = branch ? `refs/remotes/origin/${branch}` : "refs/remotes/origin/HEAD"

  const fetchRes = toolGitRun(
    ["-C", resolvedBare, "fetch", "--quiet", "--no-tags", repoUrl, refspec],
    resolvedBare,
    { timeout: 30000 }
  )
  if (fetchRes.ok) {
    const sha40 = toolGitOut(["-C", resolvedBare, "rev-parse", targetRef], resolvedBare)
    if (sha40 && SHA40_RE.test(sha40)) {
      const sha = sha40.toLowerCase()
      ensurePinRef(resolvedBare, sha)
      return { ok: true, commit: sha, source: "remote", bareDir: resolvedBare }
    }
  }

  if (allowLocalFallback) {
    const localSha = seededLocalRef
      ? toolGitOut(["-C", resolvedBare, "rev-parse", "refs/seeds/local/HEAD"], resolvedBare)
      : toolGitOut(["-C", resolvedBare, "rev-parse", "refs/seeds/local/HEAD"], resolvedBare)
    if (localSha && SHA40_RE.test(localSha)) {
      const sha = localSha.toLowerCase()
      ensurePinRef(resolvedBare, sha)
      return { ok: true, commit: sha, source: "local-fallback", offlineFallback: true, bareDir: resolvedBare }
    }
    const existingRemote = toolGitOut(["-C", resolvedBare, "rev-parse", targetRef], resolvedBare)
    if (existingRemote && SHA40_RE.test(existingRemote)) {
      const sha = existingRemote.toLowerCase()
      ensurePinRef(resolvedBare, sha)
      return { ok: true, commit: sha, source: "cache-fallback", offlineFallback: true, bareDir: resolvedBare }
    }
  }

  return {
    ok: false,
    error: fetchRes.stderr || `git fetch failed for ${toolId} (${repoUrl})`,
  }
}

export function isMaterializedAtCommit(targetDir, commit) {
  const expected = String(commit || "").trim().toLowerCase()
  if (!SHA40_RE.test(expected)) return false
  try {
    const dotGit = path.join(targetDir, ".git")
    if (!fs.lstatSync(dotGit).isDirectory()) return false
    if (!fs.existsSync(path.join(dotGit, "objects", "info", "alternates"))) return false
    const head = fs.readFileSync(path.join(dotGit, "HEAD"), "utf8").trim().toLowerCase()
    if (head !== expected) return false
    return fs.readdirSync(targetDir).some(name => name !== ".git")
  } catch {
    return false
  }
}

export function materializeToolCheckout({
  rootDir,
  toolId,
  relPath = null,
  repoUrl,
  commit,
  cacheDir = null,
  localSeedDirs = null,
} = {}) {
  const absRoot = path.resolve(rootDir)
  const targetRel = relPath || PERSONAL_TOOLS[toolId]?.submodulePath || `vendor/${toolId}`
  if (!VENDOR_PATH_RE.test(targetRel)) {
    return { ok: false, error: `Invalid vendor path "${targetRel}"` }
  }
  const sha = String(commit || "").trim().toLowerCase()
  if (!SHA40_RE.test(sha)) {
    return { ok: false, error: `Invalid commit SHA "${commit}" for ${toolId}` }
  }

  const ensureRes = ensureCommitInBareCache({
    toolId,
    repoUrl,
    commit: sha,
    cacheDir,
    rootDir: absRoot,
    relPath: targetRel,
    localSeedDirs,
  })
  if (!ensureRes.ok) {
    return { ok: false, error: ensureRes.error }
  }
  const bareDir = ensureRes.bareDir
  const targetDir = path.join(absRoot, targetRel)
  const vendorDir = path.dirname(targetDir)
  fs.mkdirSync(vendorDir, { recursive: true })
  const nonce = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  const tmpDir = path.join(vendorDir, `.tmp-${toolId}-${nonce}`)

  try {
    const initRes = toolGitRun(["-c", "init.defaultBranch=main", "init", "--quiet", tmpDir], vendorDir)
    if (!initRes.ok) {
      throw new Error(`git init failed: ${initRes.stderr}`)
    }
    const alternatesPath = path.join(tmpDir, ".git", "objects", "info", "alternates")
    fs.mkdirSync(path.dirname(alternatesPath), { recursive: true })
    fs.writeFileSync(alternatesPath, path.join(bareDir, "objects") + "\n", "utf8")

    const cfgPath = path.join(tmpDir, ".git", "config")
    const cfgAddition = [
      "[core]",
      "\thooksPath = /dev/null",
      "\tlogallrefupdates = false",
      "[submodule]",
      "\trecurse = false",
      `[remote "origin"]`,
      `\turl = ${repoUrl}`,
      "\tfetch = +refs/heads/*:refs/remotes/origin/*",
      "",
    ].join("\n")
    fs.appendFileSync(cfgPath, "\n" + cfgAddition, "utf8")

    const coRes = toolGitRun(
      ["-c", "submodule.recurse=false", "-c", "core.hooksPath=/dev/null", "-C", tmpDir, "checkout", "--quiet", "--force", "--detach", sha],
      tmpDir,
      { timeout: 30000 }
    )
    if (!coRes.ok) {
      throw new Error(`git checkout ${sha} failed: ${coRes.stderr}`)
    }

    if (!fs.existsSync(targetDir)) {
      fs.renameSync(tmpDir, targetDir)
    } else {
      const oldDir = path.join(vendorDir, `.old-${toolId}-${nonce}`)
      fs.renameSync(targetDir, oldDir)
      try {
        fs.renameSync(tmpDir, targetDir)
      } catch (swapErr) {
        try { fs.renameSync(oldDir, targetDir) } catch {}
        throw swapErr
      }
      fs.rmSync(oldDir, { recursive: true, force: true })
    }

    return { ok: true, path: targetRel, commit: sha, source: ensureRes.source, bareDir }
  } catch (err) {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
    return { ok: false, error: err?.message || String(err) }
  }
}

export function ensureVendorToolGitignore(rootDir, extraLines = []) {
  const absRoot = path.resolve(rootDir)
  const giPath = path.join(absRoot, ".gitignore")
  const existing = fs.existsSync(giPath) ? fs.readFileSync(giPath, "utf8") : ""
  const present = new Set(existing.split(/\r?\n/).map(l => l.trim()))
  const lock = readToolsLock(absRoot)
  const lockLines = lock
    ? Object.values(lock.tools || {})
        .map(t => (t && t.path ? "/" + String(t.path).replace(/^\/+|\/+$/g, "") + "/" : ""))
        .filter(Boolean)
    : []
  const desired = [...new Set([...extraLines, ...VENDOR_TOOL_GITIGNORE_LINES, ...lockLines])]
  const missing = desired.filter(l => l && !present.has(l))
  if (!missing.length) return false
  const next = (existing ? existing.trimEnd() + "\n" : "") + missing.join("\n") + "\n"
  fs.writeFileSync(giPath, next, "utf8")
  return true
}

function readSyncState(rootDir) {
  return safeReadJson(path.join(rootDir, SYNC_STATE_REL), {
    lastRunAt: null,
    lastRunMs: 0,
    lastResults: [],
  })
}

function writeSyncState(rootDir, state) {
  try {
    atomicWriteJson(path.join(rootDir, SYNC_STATE_REL), state)
  } catch {
    // Fail-open if tmp/ cannot be written.
  }
}

export function resolveTrackedTools(rootDir, explicitTools = null) {
  const lock = readToolsLock(rootDir)
  const submodules = listSubmodules(rootDir)
  const subByPath = new Map(submodules.map(s => [s.path, s]))
  const filterSet = Array.isArray(explicitTools) && explicitTools.length
    ? new Set(explicitTools.map(t => String(t || "").trim().toLowerCase()).filter(Boolean))
    : null

  if (lock) {
    const items = []
    const seen = new Set()
    for (const id of Object.keys(lock.tools).sort((a, b) => a.localeCompare(b))) {
      if (filterSet && !filterSet.has(id)) continue
      const entry = lock.tools[id]
      const def = PERSONAL_TOOLS[id] || { id, name: id, repoUrl: entry.repoUrl, submodulePath: entry.path }
      seen.add(id)
      items.push({
        ...def,
        id,
        name: def.name || id,
        submodulePath: entry.path,
        installed: true,
        url: entry.repoUrl,
        commit: entry.commit,
        branch: null,
        mode: "lock",
      })
    }
    // Also include any remaining legacy .gitmodules entries if partially migrated.
    for (const def of Object.values(PERSONAL_TOOLS)) {
      if (seen.has(def.id)) continue
      if (filterSet && !filterSet.has(def.id)) continue
      const sub = subByPath.get(def.submodulePath)
      if (sub) {
        seen.add(def.id)
        items.push({ ...def, installed: true, url: sub.url || def.repoUrl, branch: sub.branch || null, mode: "submodule" })
      }
    }
    return items
  }

  const cfg = safeReadJson(path.join(rootDir, "spec.config.json"), {}) || {}
  const cfgTools = Array.isArray(explicitTools) && explicitTools.length
    ? explicitTools
    : Array.isArray(cfg.tools) && cfg.tools.length
      ? cfg.tools
      : PERSONAL_TOOL_IDS

  const items = []
  const seen = new Set()
  for (const rawId of cfgTools) {
    const id = String(rawId || "").trim().toLowerCase()
    const def = PERSONAL_TOOLS[id]
    if (!def || seen.has(id)) continue
    seen.add(id)
    const sub = subByPath.get(def.submodulePath)
    if (sub) {
      items.push({ ...def, installed: true, url: sub.url || def.repoUrl, branch: sub.branch || null, mode: "submodule" })
    }
  }
  // Also include any known vendor/<tool> submodule declared in .gitmodules.
  for (const def of Object.values(PERSONAL_TOOLS)) {
    if (seen.has(def.id)) continue
    const sub = subByPath.get(def.submodulePath)
    if (sub) {
      seen.add(def.id)
      items.push({ ...def, installed: true, url: sub.url || def.repoUrl, branch: sub.branch || null, mode: "submodule" })
    }
  }
  return items
}

function readSubmodulePointer(rootDir, subPath) {
  const abs = path.join(rootDir, subPath)
  if (!fs.existsSync(abs)) return null
  return gitOut(["rev-parse", "--short", "HEAD"], abs) || null
}

function readFullSha(dir) {
  if (!dir || !fs.existsSync(path.join(dir, ".git"))) return null
  const sha = toolGitOut(["-C", dir, "rev-parse", "HEAD"], dir)
  return sha && SHA40_RE.test(sha) ? sha.toLowerCase() : null
}

function shortSha(sha) {
  return sha ? String(sha).slice(0, 7) : null
}

function resolveRemoteHeadSha(subAbs, branch = null) {
  const ref = branch ? `origin/${branch}` : "origin/HEAD"
  let sha = gitOut(["rev-parse", "--short", ref], subAbs)
  if (!sha) sha = gitOut(["rev-parse", "--short", "origin/main"], subAbs)
  if (!sha) sha = gitOut(["rev-parse", "--short", "origin/master"], subAbs)
  return sha || null
}

function listGitlinkEntries(rootDir) {
  const out = gitOut(["ls-files", "--stage"], rootDir)
  const map = new Map()
  if (!out) return map
  for (const line of out.split(/\r?\n/)) {
    const m = /^160000\s+([0-9a-f]{40})\s+\d+\t(.+)$/i.exec(line.trim())
    if (!m) continue
    map.set(m[2], m[1].toLowerCase())
  }
  return map
}

function parseGitmodulesSections(content) {
  const sections = []
  let current = null
  for (const line of String(content || "").split(/\r?\n/)) {
    const sec = /^\s*\[submodule\s+"([^"]+)"\]/.exec(line)
    if (sec) {
      if (current) sections.push(current)
      current = { name: sec[1], path: null, lines: [line] }
      continue
    }
    if (!current) continue
    current.lines.push(line)
    const kv = /^\s*path\s*=\s*(.+?)\s*$/i.exec(line)
    if (kv) current.path = kv[1]
  }
  if (current) sections.push(current)
  return sections
}

function toolIdFromVendorPath(relPath) {
  for (const def of Object.values(PERSONAL_TOOLS)) {
    if (def.submodulePath === relPath) return def.id
  }
  return path.posix.basename(relPath).toLowerCase()
}

function isAllowedMigrationStagedPath(relPath, managedPaths) {
  const p = String(relPath || "").replace(/\\/g, "/")
  if (managedPaths.has(p) || MANAGED_VENDOR_PATHS.has(p)) return true
  return (
    p === ".gitmodules" ||
    p === TOOLS_LOCK_FILE ||
    p === ".gitignore" ||
    p === "bin/spec-sync" ||
    p === ".githooks/post-checkout" ||
    p === ".githooks/post-merge"
  )
}

function migrateManagedSubmodules({
  absRoot,
  tools = null,
  commit = false,
  cacheDir = null,
  localSeedDirs = null,
  quiet = false,
}) {
  const submodules = listSubmodules(absRoot)
  const subByPath = new Map(submodules.map(s => [s.path, s]))
  const gitlinks = listGitlinkEntries(absRoot)
  const existingLock = readToolsLock(absRoot)
  const filterSet = Array.isArray(tools) && tools.length
    ? new Set(tools.map(t => String(t || "").trim().toLowerCase()).filter(Boolean))
    : null

  const candidatePaths = new Set()
  for (const s of submodules) {
    if (MANAGED_VENDOR_PATHS.has(s.path)) candidatePaths.add(s.path)
  }
  for (const relPath of gitlinks.keys()) {
    if (MANAGED_VENDOR_PATHS.has(relPath)) candidatePaths.add(relPath)
  }
  if (existingLock) {
    for (const entry of Object.values(existingLock.tools)) {
      candidatePaths.add(entry.path)
    }
  }

  if (commit) {
    const stagedRaw = gitOut(["diff", "--cached", "--name-only"], absRoot)
    const stagedFiles = stagedRaw ? stagedRaw.split(/\r?\n/).filter(Boolean) : []
    const unrelated = stagedFiles.filter(f => !isAllowedMigrationStagedPath(f, candidatePaths))
    if (unrelated.length > 0) {
      return {
        ok: false,
        skipped: false,
        migrated: false,
        committed: false,
        commitSha: null,
        updated: [],
        outdated: [],
        hadError: true,
        error: `Cannot --commit migration while unrelated staged changes exist in git index: ${unrelated.join(", ")}`,
        results: [],
      }
    }
  }

  const nextTools = existingLock ? { ...existingLock.tools } : {}
  const results = []
  const migratedPaths = []
  const migratedNames = new Set()
  const removedVendorPaths = new Set()
  let hadError = false

  const orderedPaths = [...candidatePaths].sort((a, b) => a.localeCompare(b))
  for (const relPath of orderedPaths) {
    const id = toolIdFromVendorPath(relPath)
    if (filterSet && !filterSet.has(id)) continue
    const def = PERSONAL_TOOLS[id]
    const sub = subByPath.get(relPath) || null
    const lockEntry = existingLock?.tools?.[id] || null
    const targetDir = path.join(absRoot, relPath)
    const before = readFullSha(targetDir) || gitlinks.get(relPath) || lockEntry?.commit || null

    const repoUrl =
      lockEntry?.repoUrl ||
      sub?.url ||
      (fs.existsSync(path.join(targetDir, ".git")) ? toolGitOut(["-C", targetDir, "remote", "get-url", "origin"], targetDir) : null) ||
      def?.repoUrl ||
      null
    if (!repoUrl || !isValidRepoUrl(repoUrl)) {
      hadError = true
      results.push({ id, path: relPath, status: "error", before: shortSha(before), after: null, changed: false, error: `Missing valid repoUrl for ${relPath}` })
      continue
    }

    let sha = readFullSha(targetDir)
    if (!sha) sha = gitlinks.get(relPath) || null
    if (!sha) {
      const headEntry = gitOut(["rev-parse", `HEAD:${relPath}`], absRoot)
      if (headEntry && SHA40_RE.test(headEntry)) sha = headEntry.toLowerCase()
    }
    if (!sha) sha = lockEntry?.commit || null
    if (!sha) {
      const latest = fetchLatestToBareCache({
        toolId: id,
        repoUrl,
        branch: sub?.branch || null,
        cacheDir,
        rootDir: absRoot,
        relPath,
        localSeedDirs,
        allowLocalFallback: true,
      })
      if (latest.ok) sha = latest.commit
      else {
        hadError = true
        results.push({ id, path: relPath, status: "error", before: shortSha(before), after: null, changed: false, error: latest.error })
        continue
      }
    }

    const mat = materializeToolCheckout({
      rootDir: absRoot,
      toolId: id,
      relPath,
      repoUrl,
      commit: sha,
      cacheDir,
      localSeedDirs,
    })
    if (!mat.ok) {
      hadError = true
      results.push({ id, path: relPath, status: "error", before: shortSha(before), after: null, changed: false, error: mat.error })
      continue
    }

    gitRun(["rm", "--cached", "-f", "--ignore-unmatch", "--", relPath], absRoot)
    const sectionNames = new Set([relPath])
    if (sub?.name) sectionNames.add(sub.name)
    for (const secName of sectionNames) {
      gitRun(["config", "--local", "--remove-section", `submodule.${secName}`], absRoot)
      migratedNames.add(secName)
    }
    const gitDirForMod = gitOut(["rev-parse", "--git-dir"], absRoot)
    if (gitDirForMod) {
      const absGitDirForMod = path.isAbsolute(gitDirForMod) ? gitDirForMod : path.resolve(absRoot, gitDirForMod)
      for (const secName of sectionNames) {
        const modDir = path.join(absGitDirForMod, "modules", secName)
        if (fs.existsSync(modDir)) {
          try { fs.rmSync(modDir, { recursive: true, force: true }) } catch {}
        }
      }
    }
    removedVendorPaths.add(relPath)
    nextTools[id] = {
      path: relPath,
      repoUrl,
      commit: sha,
    }
    migratedPaths.push(relPath)
    results.push({
      id,
      path: relPath,
      status: "migrated",
      before: shortSha(before),
      after: shortSha(sha),
      commit: sha,
      changed: true,
    })
  }

  // Update or remove .gitmodules (preserve non-managed submodules if any).
  const gmPath = path.join(absRoot, ".gitmodules")
  let hadGitmodulesChange = false
  if (fs.existsSync(gmPath)) {
    const sections = parseGitmodulesSections(fs.readFileSync(gmPath, "utf8"))
    const kept = sections.filter(sec => {
      if (sec.path && (removedVendorPaths.has(sec.path) || MANAGED_VENDOR_PATHS.has(sec.path))) {
        return false
      }
      if (migratedNames.has(sec.name)) return false
      return true
    })
    if (kept.length > 0) {
      const nextGm = kept.map(s => s.lines.join("\n").trimEnd()).join("\n") + "\n"
      fs.writeFileSync(gmPath, nextGm, "utf8")
      hadGitmodulesChange = true
    } else {
      gitRun(["rm", "-f", "--ignore-unmatch", "--", ".gitmodules"], absRoot)
      try { fs.rmSync(gmPath, { force: true }) } catch {}
      hadGitmodulesChange = true
    }
  }

  if (Object.keys(nextTools).length > 0 || fs.existsSync(path.join(absRoot, TOOLS_LOCK_FILE))) {
    writeToolsLock(absRoot, nextTools)
  }
  ensureVendorToolGitignore(absRoot)

  // Upgrade bin/spec-sync and install --frozen git hooks
  const isSelfSpec = fs.existsSync(path.join(absRoot, "src/core/tools.mjs"))
  const syncScriptPath = path.join(absRoot, "bin/spec-sync")
  if (fs.existsSync(syncScriptPath) || fs.existsSync(path.join(absRoot, "spec.config.json"))) {
    atomicWriteFile(syncScriptPath, renderRepoSyncScript({ isSelfSpec }), { mode: 0o755 })
    fs.chmodSync(syncScriptPath, 0o755)
  }
  installSyncHooks({ rootDir: absRoot })

  let committed = false
  let commitSha = null
  if (commit && !hadError) {
    const stageCandidates = [
      TOOLS_LOCK_FILE,
      ".gitignore",
      "bin/spec-sync",
      ".githooks/post-checkout",
      ".githooks/post-merge",
      ".githooks/pre-commit",
      ".githooks/pre-commit.local",
    ].filter(rel => fs.existsSync(path.join(absRoot, rel)))
    if (stageCandidates.length) {
      gitRun(["add", "--", ...stageCandidates], absRoot)
    }
    if (hadGitmodulesChange && fs.existsSync(gmPath)) {
      gitRun(["add", "--", ".gitmodules"], absRoot)
    }
    const staged = gitOut(["diff", "--cached", "--name-only"], absRoot)
    if (staged) {
      const cRes = gitRun(
        ["commit", "-m", "chore(tools): migrate vendor tools to spec.tools.lock.json"],
        absRoot
      )
      if (cRes.ok) {
        committed = true
        commitSha = gitOut(["rev-parse", "--short", "HEAD"], absRoot)
      } else {
        hadError = true
      }
    }
  }

  if (!quiet && results.some(r => r.status === "error")) {
    for (const r of results.filter(x => x.status === "error")) {
      process.stderr.write(`[spec-sync] warning (${r.id}): ${r.error}\n`)
    }
  }

  return {
    ok: !hadError,
    skipped: false,
    reason: null,
    migrated: true,
    committed,
    commitSha,
    updated: migratedPaths,
    outdated: [],
    hadError,
    results,
  }
}

/**
 * Syncs vendor/<tool> checkouts from spec.tools.lock.json (or legacy .gitmodules).
 * Supports --frozen (materialize exact locked SHAs), --migrate-submodules,
 * cooldown-throttled fail-open sync, --check, and explicit --commit.
 */
export function syncTools({
  rootDir = process.cwd(),
  tools = null,
  force = false,
  check = false,
  commit = false,
  frozen = false,
  migrateSubmodules = false,
  cooldownSec = DEFAULT_SYNC_COOLDOWN_SEC,
  cacheDir = null,
  localSeedDirs = null,
  quiet = false,
  nowMs = Date.now(),
} = {}) {
  const absRoot = path.resolve(rootDir)
  if (!isGitRepo(absRoot)) {
    return { ok: true, skipped: true, reason: "not-a-git-repo", results: [], updated: [], outdated: [] }
  }

  if (migrateSubmodules) {
    return migrateManagedSubmodules({ absRoot, tools, commit, cacheDir, localSeedDirs, quiet })
  }

  const lock = readToolsLock(absRoot)

  // Mode 2: --frozen (materialize exact locked SHAs; never throttle or dirty lockfile)
  if (frozen) {
    if (lock) {
      const tracked = resolveTrackedTools(absRoot, tools).filter(t => t.mode === "lock")
      const results = []
      const updatedPaths = []
      let hadError = false
      for (const tool of tracked) {
        const subAbs = path.join(absRoot, tool.submodulePath)
        const expected = tool.commit
        if (isMaterializedAtCommit(subAbs, expected)) {
          results.push({
            id: tool.id,
            path: tool.submodulePath,
            status: "up-to-date",
            before: shortSha(expected),
            after: shortSha(expected),
            changed: false,
          })
          continue
        }
        const before = shortSha(readFullSha(subAbs))
        const mat = materializeToolCheckout({
          rootDir: absRoot,
          toolId: tool.id,
          relPath: tool.submodulePath,
          repoUrl: tool.url,
          commit: expected,
          cacheDir,
          localSeedDirs,
        })
        if (!mat.ok) {
          hadError = true
          results.push({
            id: tool.id,
            path: tool.submodulePath,
            status: "error",
            before,
            after: before,
            changed: false,
            error: mat.error,
          })
          continue
        }
        updatedPaths.push(tool.submodulePath)
        results.push({
          id: tool.id,
          path: tool.submodulePath,
          status: "materialized",
          before,
          after: shortSha(expected),
          source: mat.source,
          changed: true,
        })
      }
      if (!quiet && results.some(r => r.status === "error")) {
        for (const r of results.filter(x => x.status === "error")) {
          process.stderr.write(`[spec-sync] warning (${r.id}): ${r.error}\n`)
        }
      }
      return {
        ok: true,
        skipped: false,
        reason: null,
        frozen: true,
        committed: false,
        commitSha: null,
        updated: updatedPaths,
        outdated: [],
        hadError,
        results,
      }
    }

    // Legacy .gitmodules --frozen init (never recursive)
    const legacyTracked = resolveTrackedTools(absRoot, tools)
    const results = []
    const updatedPaths = []
    let hadError = false
    for (const tool of legacyTracked) {
      const subAbs = path.join(absRoot, tool.submodulePath)
      if (fs.existsSync(path.join(subAbs, ".git"))) {
        const cur = readSubmodulePointer(absRoot, tool.submodulePath)
        results.push({ id: tool.id, path: tool.submodulePath, status: "up-to-date", before: cur, after: cur, changed: false })
        continue
      }
      const upd = gitRun(["-c", "submodule.recurse=false", "submodule", "update", "--init", "--", tool.submodulePath], absRoot, { timeout: 45000 })
      if (!upd.ok) {
        hadError = true
        results.push({ id: tool.id, path: tool.submodulePath, status: "error", before: null, after: null, changed: false, error: upd.stderr || "git submodule update failed" })
        continue
      }
      updatedPaths.push(tool.submodulePath)
      results.push({ id: tool.id, path: tool.submodulePath, status: "materialized", before: null, after: readSubmodulePointer(absRoot, tool.submodulePath), changed: true })
    }
    return {
      ok: true,
      skipped: false,
      reason: null,
      frozen: true,
      committed: false,
      commitSha: null,
      updated: updatedPaths,
      outdated: [],
      hadError,
      results,
    }
  }

  const state = readSyncState(absRoot)
  const effectiveCooldownMs = Math.max(0, Number(cooldownSec) || 0) * 1000
  const shouldThrottle = !force && !check && !commit && effectiveCooldownMs > 0
  if (shouldThrottle && state.lastRunMs && nowMs - state.lastRunMs < effectiveCooldownMs) {
    // Still materialize missing/mismatched locked checkouts even within cooldown.
    if (lock) {
      const lockedItems = resolveTrackedTools(absRoot, tools).filter(t => t.mode === "lock")
      for (const tool of lockedItems) {
        const subAbs = path.join(absRoot, tool.submodulePath)
        if (!isMaterializedAtCommit(subAbs, tool.commit)) {
          materializeToolCheckout({
            rootDir: absRoot,
            toolId: tool.id,
            relPath: tool.submodulePath,
            repoUrl: tool.url,
            commit: tool.commit,
            cacheDir,
            localSeedDirs,
          })
        }
      }
    }
    return {
      ok: true,
      skipped: true,
      reason: "cooldown",
      lastRunAt: state.lastRunAt,
      results: state.lastResults || [],
      updated: [],
      outdated: [],
    }
  }

  const tracked = resolveTrackedTools(absRoot, tools)
  if (!tracked.length) {
    return { ok: true, skipped: true, reason: "no-submodules", results: [], updated: [], outdated: [] }
  }

  // Mode 3: Lockfile repo
  if (lock) {
    const results = []
    const updatedPaths = []
    const outdated = []
    const nextTools = { ...lock.tools }
    let hadError = false

    for (const tool of tracked) {
      const subAbs = path.join(absRoot, tool.submodulePath)
      if (tool.mode !== "lock") {
        // Legacy submodule entry alongside lockfile (partial migration)
        const before = readSubmodulePointer(absRoot, tool.submodulePath)
        if (check) {
          if (!fs.existsSync(path.join(subAbs, ".git"))) {
            outdated.push(tool.id)
            results.push({ id: tool.id, path: tool.submodulePath, status: "uninitialized", before, after: null, behind: true })
            continue
          }
          const fetchRes = gitRun(["fetch", "--quiet", "origin"], subAbs, { timeout: 25000 })
          if (!fetchRes.ok) {
            hadError = true
            results.push({ id: tool.id, path: tool.submodulePath, status: "error", before, after: null, behind: false, error: fetchRes.stderr || "git fetch failed" })
            continue
          }
          const remoteSha = resolveRemoteHeadSha(subAbs, tool.branch)
          const behind = Boolean(remoteSha && before && remoteSha !== before)
          if (behind) outdated.push(tool.id)
          results.push({ id: tool.id, path: tool.submodulePath, status: behind ? "outdated" : "up-to-date", before, remote: remoteSha, behind })
          continue
        }
        const upd = gitRun(["-c", "submodule.recurse=false", "submodule", "update", "--init", "--remote", "--", tool.submodulePath], absRoot, { timeout: 45000 })
        if (!upd.ok) {
          hadError = true
          results.push({ id: tool.id, path: tool.submodulePath, status: "error", before, after: before, changed: false, error: upd.stderr || "git submodule update failed" })
          continue
        }
        const after = readSubmodulePointer(absRoot, tool.submodulePath)
        const changed = Boolean(after && after !== before)
        if (changed) updatedPaths.push(tool.submodulePath)
        results.push({ id: tool.id, path: tool.submodulePath, status: changed ? "updated" : "up-to-date", before, after, changed })
        continue
      }

      const lockedSha = tool.commit
      const onDiskSha = readFullSha(subAbs)
      const beforeShort = shortSha(onDiskSha || lockedSha)

      if (check) {
        if (!onDiskSha) {
          outdated.push(tool.id)
          results.push({
            id: tool.id,
            path: tool.submodulePath,
            status: "uninitialized",
            before: null,
            after: null,
            behind: true,
          })
          continue
        }
        const latest = fetchLatestToBareCache({
          toolId: tool.id,
          repoUrl: tool.url,
          branch: tool.branch,
          cacheDir,
          rootDir: absRoot,
          relPath: tool.submodulePath,
          localSeedDirs,
          allowLocalFallback: false,
        })
        if (!latest.ok) {
          hadError = true
          results.push({
            id: tool.id,
            path: tool.submodulePath,
            status: "error",
            before: shortSha(onDiskSha),
            after: null,
            behind: false,
            error: latest.error,
          })
          continue
        }
        const behind = latest.commit !== lockedSha || onDiskSha !== lockedSha
        if (behind) outdated.push(tool.id)
        results.push({
          id: tool.id,
          path: tool.submodulePath,
          status: behind ? "outdated" : "up-to-date",
          before: shortSha(onDiskSha),
          remote: shortSha(latest.commit),
          behind,
        })
        continue
      }

      const latest = fetchLatestToBareCache({
        toolId: tool.id,
        repoUrl: tool.url,
        branch: tool.branch,
        cacheDir,
        rootDir: absRoot,
        relPath: tool.submodulePath,
        localSeedDirs,
        allowLocalFallback: false,
      })
      if (!latest.ok) {
        hadError = true
        results.push({
          id: tool.id,
          path: tool.submodulePath,
          status: "error",
          before: beforeShort,
          after: beforeShort,
          changed: false,
          error: latest.error,
        })
        continue
      }

      const targetSha = latest.commit
      if (!isMaterializedAtCommit(subAbs, targetSha)) {
        const mat = materializeToolCheckout({
          rootDir: absRoot,
          toolId: tool.id,
          relPath: tool.submodulePath,
          repoUrl: tool.url,
          commit: targetSha,
          cacheDir,
          localSeedDirs,
        })
        if (!mat.ok) {
          hadError = true
          results.push({
            id: tool.id,
            path: tool.submodulePath,
            status: "error",
            before: beforeShort,
            after: beforeShort,
            changed: false,
            error: mat.error,
          })
          continue
        }
      }

      nextTools[tool.id] = {
        path: tool.submodulePath,
        repoUrl: tool.url,
        commit: targetSha,
      }
      const changed = targetSha !== lockedSha
      if (changed) updatedPaths.push(tool.submodulePath)
      results.push({
        id: tool.id,
        path: tool.submodulePath,
        status: changed ? "updated" : "up-to-date",
        before: shortSha(lockedSha),
        after: shortSha(targetSha),
        changed,
      })
    }

    if (!check) {
      writeToolsLock(absRoot, nextTools)
    }

    let committed = false
    let commitSha = null
    if (commit && !check) {
      const dirtyLock = Boolean(gitOut(["status", "--porcelain", "--", TOOLS_LOCK_FILE], absRoot))
      if (dirtyLock) {
        const addRes = gitRun(["add", "--", TOOLS_LOCK_FILE], absRoot)
        if (addRes.ok) {
          const staged = gitOut(["diff", "--cached", "--name-only", "--", TOOLS_LOCK_FILE], absRoot)
          if (staged) {
            const label = updatedPaths.length ? updatedPaths.join(", ") : TOOLS_LOCK_FILE
            const cRes = gitRun(["commit", "-m", `chore(tools): sync ${label}`, "--", TOOLS_LOCK_FILE], absRoot)
            if (cRes.ok) {
              committed = true
              commitSha = gitOut(["rev-parse", "--short", "HEAD"], absRoot)
            } else {
              hadError = true
            }
          }
        } else {
          hadError = true
        }
      }
    }

    if (!check) {
      writeSyncState(absRoot, {
        lastRunAt: new Date(nowMs).toISOString(),
        lastRunMs: nowMs,
        lastResults: results,
      })
    }

    const ok = check ? (outdated.length === 0 && !hadError) : true
    if (!quiet && results.some(r => r.status === "error")) {
      for (const r of results.filter(x => x.status === "error")) {
        process.stderr.write(`[spec-sync] warning (${r.id}): ${r.error}\n`)
      }
    }

    return {
      ok,
      skipped: false,
      reason: null,
      check,
      committed,
      commitSha,
      updated: updatedPaths,
      outdated,
      hadError,
      results,
    }
  }

  // Mode 4: Legacy .gitmodules repo (no spec.tools.lock.json)
  const results = []
  const updatedPaths = []
  const outdated = []
  let hadError = false

  for (const tool of tracked) {
    const subAbs = path.join(absRoot, tool.submodulePath)
    const before = readSubmodulePointer(absRoot, tool.submodulePath)

    if (check) {
      if (!fs.existsSync(path.join(subAbs, ".git"))) {
        outdated.push(tool.id)
        results.push({ id: tool.id, path: tool.submodulePath, status: "uninitialized", before, after: null, behind: true })
        continue
      }
      const fetchRes = gitRun(["fetch", "--quiet", "origin"], subAbs, { timeout: 25000 })
      if (!fetchRes.ok) {
        hadError = true
        results.push({
          id: tool.id,
          path: tool.submodulePath,
          status: "error",
          before,
          after: null,
          behind: false,
          error: fetchRes.stderr || "git fetch failed",
        })
        continue
      }
      const remoteSha = resolveRemoteHeadSha(subAbs, tool.branch)
      const behind = Boolean(remoteSha && before && remoteSha !== before)
      if (behind) outdated.push(tool.id)
      results.push({
        id: tool.id,
        path: tool.submodulePath,
        status: behind ? "outdated" : "up-to-date",
        before,
        remote: remoteSha,
        behind,
      })
      continue
    }

    const upd = gitRun(
      ["-c", "submodule.recurse=false", "submodule", "update", "--init", "--remote", "--", tool.submodulePath],
      absRoot,
      { timeout: 45000 }
    )
    if (!upd.ok) {
      hadError = true
      results.push({
        id: tool.id,
        path: tool.submodulePath,
        status: "error",
        before,
        after: before,
        changed: false,
        error: upd.stderr || "git submodule update failed",
      })
      continue
    }
    const after = readSubmodulePointer(absRoot, tool.submodulePath)
    const changed = Boolean(after && after !== before)
    if (changed) updatedPaths.push(tool.submodulePath)
    results.push({
      id: tool.id,
      path: tool.submodulePath,
      status: changed ? "updated" : "up-to-date",
      before,
      after,
      changed,
    })
  }

  let committed = false
  let commitSha = null
  if (commit && updatedPaths.length > 0) {
    const addRes = gitRun(["add", "--", ...updatedPaths], absRoot)
    if (addRes.ok) {
      const staged = gitOut(["diff", "--cached", "--name-only", "--", ...updatedPaths], absRoot)
      if (staged) {
        const msg = `chore(tools): sync ${updatedPaths.join(", ")}`
        const cRes = gitRun(["commit", "-m", msg, "--", ...updatedPaths], absRoot)
        if (cRes.ok) {
          committed = true
          commitSha = gitOut(["rev-parse", "--short", "HEAD"], absRoot)
        } else {
          hadError = true
        }
      }
    } else {
      hadError = true
    }
  } else if (commit && updatedPaths.length === 0) {
    // Also support committing already-unstaged vendor/<tool> pointer bumps if run after a hook sync.
    const dirtyPaths = tracked
      .map(t => t.submodulePath)
      .filter(p => Boolean(gitOut(["status", "--porcelain", "--", p], absRoot)))
    if (dirtyPaths.length > 0) {
      const addRes = gitRun(["add", "--", ...dirtyPaths], absRoot)
      if (addRes.ok) {
        const msg = `chore(tools): sync ${dirtyPaths.join(", ")}`
        const cRes = gitRun(["commit", "-m", msg, "--", ...dirtyPaths], absRoot)
        if (cRes.ok) {
          committed = true
          commitSha = gitOut(["rev-parse", "--short", "HEAD"], absRoot)
          updatedPaths.push(...dirtyPaths)
        } else {
          hadError = true
        }
      }
    }
  }

  if (!check) {
    writeSyncState(absRoot, {
      lastRunAt: new Date(nowMs).toISOString(),
      lastRunMs: nowMs,
      lastResults: results,
    })
  }

  const ok = check ? (outdated.length === 0 && !hadError) : true
  if (!quiet && results.some(r => r.status === "error")) {
    for (const r of results.filter(x => x.status === "error")) {
      process.stderr.write(`[spec-sync] warning (${r.id}): ${r.error}\n`)
    }
  }

  return {
    ok,
    skipped: false,
    reason: null,
    check,
    committed,
    commitSha,
    updated: updatedPaths,
    outdated,
    hadError,
    results,
  }
}

export function renderRepoSyncScript({ isSelfSpec = false } = {}) {
  const selfBlock = isSelfSpec
    ? `if [ -f "$ROOT/src/cli.mjs" ] && command -v node >/dev/null 2>&1; then
  exec node "$ROOT/src/cli.mjs" sync --dir="$ROOT" "$@"
fi
`
    : ""
  return `#!/usr/bin/env bash
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [ -n "\${SPEC_SKIP_SYNC:-}" ]; then
  exit 0
fi
if [ -f "$ROOT/vendor/spec/src/cli.mjs" ] && command -v node >/dev/null 2>&1; then
  exec node "$ROOT/vendor/spec/src/cli.mjs" sync --dir="$ROOT" "$@"
fi
${selfBlock}if command -v spec >/dev/null 2>&1; then
  exec spec sync --dir="$ROOT" "$@"
fi
if [ -z "\${SPEC_NO_HOME_BIN:-}" ] && [ -x "\${HOME:-}/.local/bin/spec" ]; then
  exec "\${HOME}/.local/bin/spec" sync --dir="$ROOT" "$@"
fi
if [ -f "$ROOT/spec.tools.lock.json" ] && command -v node >/dev/null 2>&1; then
  node --input-type=module - "$ROOT" "$@" <<'SPEC_BOOTSTRAP_EOF' || true
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"

const root = path.resolve(process.argv[2] || process.cwd())
const quiet = process.argv.slice(3).includes("--quiet")
const lockPath = path.join(root, "spec.tools.lock.json")
if (!fs.existsSync(lockPath)) process.exit(0)
let lock
try { lock = JSON.parse(fs.readFileSync(lockPath, "utf8")) } catch { process.exit(0) }
const tools = lock && typeof lock === "object" && lock.tools && typeof lock.tools === "object" ? lock.tools : {}
const home = os.homedir()
const cacheDir = process.env.SPEC_CACHE_DIR ? path.resolve(process.env.SPEC_CACHE_DIR) : path.join(home, ".cache/spec")
const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" }
let cfgCount = Number.parseInt(env.GIT_CONFIG_COUNT || "0", 10)
if (!Number.isFinite(cfgCount) || cfgCount < 0) cfgCount = 0
for (const [k, v] of [["protocol.file.allow", "always"], ["uploadpack.allowAnySHA1InWant", "true"]]) {
  env["GIT_CONFIG_KEY_" + cfgCount] = k
  env["GIT_CONFIG_VALUE_" + cfgCount] = v
  cfgCount += 1
}
env.GIT_CONFIG_COUNT = String(cfgCount)
const runGit = (args, cwd) => {
  try {
    execFileSync("git", args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], timeout: 45000 })
    return true
  } catch { return false }
}
const outGit = (args, cwd) => {
  try {
    return execFileSync("git", args, { cwd, env, stdio: ["ignore", "pipe", "ignore"], encoding: "utf8", timeout: 15000 }).trim()
  } catch { return "" }
}
const isLocal = url => url.startsWith("file://") || path.isAbsolute(url) || url.startsWith("./") || url.startsWith("../") || fs.existsSync(url)
const validUrl = url => Boolean(url) && !url.startsWith("-") && !/[\\r\\n"]/.test(url) && !/^[a-z0-9+.-]+::/i.test(url)
const hasCommit = (dir, sha) => runGit(["-C", dir, "cat-file", "-e", sha + "^{commit}"], dir)
const materialized = (dir, sha) => {
  try {
    const dg = path.join(dir, ".git")
    if (!fs.lstatSync(dg).isDirectory()) return false
    if (!fs.existsSync(path.join(dg, "objects/info/alternates"))) return false
    if (fs.readFileSync(path.join(dg, "HEAD"), "utf8").trim().toLowerCase() !== sha) return false
    return fs.readdirSync(dir).some(n => n !== ".git")
  } catch { return false }
}
for (const id of Object.keys(tools).sort()) {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(id)) continue
  const entry = tools[id]
  if (!entry || typeof entry !== "object") continue
  const relPath = String(entry.path || "vendor/" + id).trim()
  const repoUrl = String(entry.repoUrl || "").trim()
  const sha = String(entry.commit || "").trim().toLowerCase()
  if (!/^vendor\\/[a-z0-9][a-z0-9-]*$/i.test(relPath) || !validUrl(repoUrl) || !/^[0-9a-f]{40}$/.test(sha)) continue
  const targetDir = path.join(root, relPath)
  if (materialized(targetDir, sha)) continue
  const bareDir = path.join(cacheDir, "repos", id + ".git")
  if (!fs.existsSync(path.join(bareDir, "HEAD"))) {
    fs.mkdirSync(path.dirname(bareDir), { recursive: true })
    if (!runGit(["-c", "init.defaultBranch=main", "init", "--bare", "--quiet", bareDir], cacheDir)) continue
  }
  if (!hasCommit(bareDir, sha)) {
    const seeds = [
      targetDir,
      ...(process.env.SPEC_LOCAL_SEED_DIRS ? process.env.SPEC_LOCAL_SEED_DIRS.split(path.delimiter).filter(Boolean).map(d => path.join(d, id)) : []),
      path.join(home, "projects", id),
      path.join(home, ".t3/projects", id),
    ].filter(d => fs.existsSync(d))
    for (const seed of seeds) {
      if (!hasCommit(seed, sha)) continue
      if (!runGit(["-C", bareDir, "fetch", "--quiet", "--no-tags", seed, sha + ":refs/pins/" + sha], bareDir)) {
        if (outGit(["-C", seed, "rev-parse", "HEAD"], seed).toLowerCase() === sha) {
          runGit(["-C", bareDir, "fetch", "--quiet", "--no-tags", seed, "HEAD:refs/pins/" + sha], bareDir)
        } else {
          runGit(["-C", bareDir, "fetch", "--quiet", "--no-tags", seed, "+refs/heads/*:refs/seeds/local/*"], bareDir)
        }
      }
      if (hasCommit(bareDir, sha)) break
    }
  }
  if (!hasCommit(bareDir, sha)) {
    const shallow = isLocal(repoUrl) ? [] : ["--depth=1"]
    if (!runGit(["-C", bareDir, "fetch", "--quiet", ...shallow, "--no-tags", repoUrl, sha + ":refs/pins/" + sha], bareDir)) {
      runGit(["-C", bareDir, "fetch", "--quiet", "--no-tags", repoUrl, "+refs/heads/*:refs/remotes/origin/*"], bareDir)
    }
  }
  if (!hasCommit(bareDir, sha)) {
    if (!quiet) process.stderr.write("[spec-sync] warning (" + id + "): commit " + sha.slice(0, 7) + " unavailable\\n")
    continue
  }
  runGit(["-C", bareDir, "update-ref", "refs/pins/" + sha, sha], bareDir)
  const vendorDir = path.dirname(targetDir)
  fs.mkdirSync(vendorDir, { recursive: true })
  const nonce = process.pid + "-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7)
  const tmpDir = path.join(vendorDir, ".tmp-" + id + "-" + nonce)
  try {
    if (!runGit(["-c", "init.defaultBranch=main", "init", "--quiet", tmpDir], vendorDir)) throw new Error("init failed")
    const altPath = path.join(tmpDir, ".git/objects/info/alternates")
    fs.mkdirSync(path.dirname(altPath), { recursive: true })
    fs.writeFileSync(altPath, path.join(bareDir, "objects") + "\\n", "utf8")
    fs.appendFileSync(path.join(tmpDir, ".git/config"), "\\n[core]\\n\\thooksPath = /dev/null\\n\\tlogallrefupdates = false\\n[submodule]\\n\\trecurse = false\\n[remote \\"origin\\"]\\n\\turl = " + repoUrl + "\\n\\tfetch = +refs/heads/*:refs/remotes/origin/*\\n", "utf8")
    if (!runGit(["-c", "submodule.recurse=false", "-c", "core.hooksPath=/dev/null", "-C", tmpDir, "checkout", "--quiet", "--force", "--detach", sha], tmpDir)) throw new Error("checkout failed")
    if (!fs.existsSync(targetDir)) {
      fs.renameSync(tmpDir, targetDir)
    } else {
      const oldDir = path.join(vendorDir, ".old-" + id + "-" + nonce)
      fs.renameSync(targetDir, oldDir)
      try { fs.renameSync(tmpDir, targetDir) } catch (e) { try { fs.renameSync(oldDir, targetDir) } catch {} throw e }
      fs.rmSync(oldDir, { recursive: true, force: true })
    }
  } catch (err) {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
    if (!quiet) process.stderr.write("[spec-sync] warning (" + id + "): " + (err?.message || err) + "\\n")
  }
}
SPEC_BOOTSTRAP_EOF
  if [ -f "$ROOT/vendor/spec/src/cli.mjs" ]; then
    exec node "$ROOT/vendor/spec/src/cli.mjs" sync --dir="$ROOT" "$@"
  fi
fi
# Fail-open when neither vendor/spec nor global spec CLI is installed.
exit 0
`
}

export function installSyncHooks({ rootDir = process.cwd() } = {}) {
  const absRoot = path.resolve(rootDir)
  if (!isGitRepo(absRoot)) {
    return { ok: false, reason: "not-a-git-repo", hooks: [] }
  }
  const hooksDir = path.join(absRoot, ".githooks")
  fs.mkdirSync(hooksDir, { recursive: true })
  const prevHooksPath = gitOut(["config", "--local", "--get", "core.hooksPath"], absRoot)
  const gitDir = gitOut(["rev-parse", "--git-dir"], absRoot)
  const absGitDir = gitDir ? (path.isAbsolute(gitDir) ? gitDir : path.resolve(absRoot, gitDir)) : null
  const installed = []

  for (const name of SYNC_HOOK_NAMES) {
    const target = path.join(hooksDir, name)
    const localChain = `${target}.local`

    // Chain pre-existing hook in .githooks/<name> if it is not ours.
    if (fs.existsSync(target)) {
      const existing = fs.readFileSync(target, "utf8")
      if (!existing.includes(SYNC_HOOK_MARKER) && !fs.existsSync(localChain)) {
        fs.renameSync(target, localChain)
        try { fs.chmodSync(localChain, 0o755) } catch {}
      }
    } else if (absGitDir && prevHooksPath !== ".githooks") {
      // Chain any pre-existing hook from .git/hooks/<name> before switching core.hooksPath.
      const gitHook = path.join(absGitDir, "hooks", name)
      if (fs.existsSync(gitHook) && !fs.existsSync(localChain)) {
        const existing = fs.readFileSync(gitHook, "utf8")
        if (!existing.includes(SYNC_HOOK_MARKER)) {
          fs.copyFileSync(gitHook, localChain)
          try { fs.chmodSync(localChain, 0o755) } catch {}
        }
      }
    }

    const script = [
      "#!/usr/bin/env bash",
      SYNC_HOOK_MARKER,
      `HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"`,
      `REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null || true)"`,
      `if [ -z "$REPO_ROOT" ]; then`,
      `  REPO_ROOT="$(cd "$HOOK_DIR/.." && pwd)"`,
      "fi",
      `if [ -x "$HOOK_DIR/${name}.local" ]; then`,
      `  "$HOOK_DIR/${name}.local" "$@" || true`,
      "fi",
      `if [ -n "\${SPEC_SKIP_SYNC:-}" ]; then`,
      "  exit 0",
      "fi",
      `if [ -x "$REPO_ROOT/bin/spec-sync" ]; then`,
      `  "$REPO_ROOT/bin/spec-sync" --frozen --quiet >/dev/null 2>&1 || true`,
      "fi",
      "exit 0",
      "",
    ].join("\n")

    fs.writeFileSync(target, script, { mode: 0o755 })
    fs.chmodSync(target, 0o755)
    installed.push(`.githooks/${name}`)
  }

  // Install pre-commit guard that blocks committing .gitmodules or mode 160000 gitlinks (ADR-0013).
  {
    const name = "pre-commit"
    const target = path.join(hooksDir, name)
    const localChain = `${target}.local`

    if (fs.existsSync(target)) {
      const existing = fs.readFileSync(target, "utf8")
      if (!existing.includes(PRE_COMMIT_GUARD_MARKER) && !fs.existsSync(localChain)) {
        fs.renameSync(target, localChain)
        try { fs.chmodSync(localChain, 0o755) } catch {}
      }
    } else if (absGitDir && prevHooksPath !== ".githooks") {
      const gitHook = path.join(absGitDir, "hooks", name)
      if (fs.existsSync(gitHook) && !fs.existsSync(localChain)) {
        const existing = fs.readFileSync(gitHook, "utf8")
        if (!existing.includes(PRE_COMMIT_GUARD_MARKER)) {
          fs.copyFileSync(gitHook, localChain)
          try { fs.chmodSync(localChain, 0o755) } catch {}
        }
      }
    }

    const preCommitScript = [
      "#!/usr/bin/env bash",
      PRE_COMMIT_GUARD_MARKER,
      "set -euo pipefail",
      `HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"`,
      "if [ -z \"${SPEC_ALLOW_SUBMODULES:-}\" ]; then",
      "  if git diff --cached --name-only --diff-filter=AM -- .gitmodules 2>/dev/null | grep -q .; then",
      "    echo \"[spec pre-commit] ERROR: Committing .gitmodules is forbidden (ADR-0013).\" >&2",
      "    echo 'Use spec.tools.lock.json + spec sync instead, or run: spec sync --migrate-submodules' >&2",
      "    exit 1",
      "  fi",
      "  GITLINKS=\"$(git diff --cached --raw --diff-filter=AM 2>/dev/null | awk '$2 == \"160000\" {print $6}')\"",
      "  if [ -n \"$GITLINKS\" ]; then",
      "    echo \"[spec pre-commit] ERROR: Committing git submodule gitlinks (mode 160000) is forbidden (ADR-0013):\" >&2",
      "    echo \"$GITLINKS\" >&2",
      "    echo 'Use spec.tools.lock.json + spec sync instead, or run: spec sync --migrate-submodules' >&2",
      "    exit 1",
      "  fi",
      "fi",
      `if [ -x "$HOOK_DIR/pre-commit.local" ]; then`,
      `  "$HOOK_DIR/pre-commit.local" "$@"`,
      "fi",
      "",
    ].join("\n")

    fs.writeFileSync(target, preCommitScript, { mode: 0o755 })
    fs.chmodSync(target, 0o755)
    installed.push(".githooks/pre-commit")
  }

  gitRun(["config", "--local", "core.hooksPath", ".githooks"], absRoot)
  return { ok: true, hooksPath: ".githooks", hooks: installed }
}
