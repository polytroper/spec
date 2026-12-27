import fs from "node:fs"
import path from "node:path"
import { atomicWriteJson, safeReadJson } from "./env.mjs"
import { gitOut, gitRun, isGitRepo, listSubmodules } from "./git.mjs"

export const DEFAULT_SYNC_COOLDOWN_SEC = 21600
export const SYNC_HOOK_MARKER = "# spec-auto-sync"
export const SYNC_HOOK_NAMES = ["post-checkout", "post-merge"]
export const SYNC_STATE_REL = "tmp/spec-sync-state.json"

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
    description: "Multi-palette design system, HTML/JS/Tailwind component specs, per-app palette views, and audit contracts (supersedes palette).",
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
}

export const PERSONAL_TOOL_IDS = Object.keys(PERSONAL_TOOLS)
export const BRIDGE_TOOL_IDS = ["audit", "design", "auth"]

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
  const m = /^(?:spec|audit|design|auth)\.(.+\..+)$/i.exec(u.hostname)
  if (!m) return null
  const port = u.port ? `:${u.port}` : ""
  return `${u.protocol}//${toolId}.${m[1].toLowerCase()}${port}`
}

export function resolveToolBaseUrls({ env = process.env, authConfig = null, toolUrls = null } = {}) {
  const safeEnv = env && typeof env === "object" ? env : {}
  const resolved = { audit: null, design: null, auth: null }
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

  const anchors = [publicUrl, resolved.auth, resolved.audit, resolved.design].filter(Boolean)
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

export function resolveProjectToolLinks(project, { toolBaseUrls = {}, knownSlugs = null } = {}) {
  const slug = String(project?.slug || "").trim().toLowerCase()
  const name = String(project?.name || slug || "project")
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

    // 1. Per-project override
    const overrideHref = sanitizeHttpUrl(overrides[id])
    if (overrideHref) {
      const ariaLabel =
        id === "audit"
          ? `Open audit dashboard for ${name} (opens in new tab)`
          : id === "design"
            ? `Open design system for ${name} (opens in new tab)`
            : `Open auth settings for ${name} (opens in new tab)`
      links[id] = { href: overrideHref, external: true, source: "project", ariaLabel }
      continue
    }

    // 2. Resolved console base URL
    const base = sanitizeHttpUrl(toolBaseUrls?.[id], { stripTrailingSlash: true })
    if (base) {
      let href
      let ariaLabel
      if (id === "audit") {
        if (slug === "audit") {
          href = `${base}/`
          ariaLabel = "Open audit console (opens in new tab)"
        } else {
          href = `${base}/${encodeURIComponent(slug)}/`
          ariaLabel = `Open audit dashboard for ${name} (opens in new tab)`
        }
      } else if (id === "design") {
        href = `${base}/`
        ariaLabel =
          slug === "design"
            ? "Open design system console (opens in new tab)"
            : `Open design system console for ${name} (opens in new tab)`
      } else {
        if (slug === "auth") {
          href = `${base}/`
          ariaLabel = "Open auth control plane (opens in new tab)"
        } else {
          href = `${base}/apps/${encodeURIComponent(slug)}`
          ariaLabel = `Open auth settings for ${name} (opens in new tab)`
        }
      }
      links[id] = { href, external: true, source: "console", ariaLabel }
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
  const submodules = listSubmodules(rootDir)
  const subByPath = new Map(submodules.map(s => [s.path, s]))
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
      items.push({ ...def, installed: true, url: sub.url || def.repoUrl, branch: sub.branch || null })
    }
  }
  // Also include any known vendor/<tool> submodule declared in .gitmodules.
  for (const def of Object.values(PERSONAL_TOOLS)) {
    if (seen.has(def.id)) continue
    const sub = subByPath.get(def.submodulePath)
    if (sub) {
      seen.add(def.id)
      items.push({ ...def, installed: true, url: sub.url || def.repoUrl, branch: sub.branch || null })
    }
  }
  return items
}

function readSubmodulePointer(rootDir, subPath) {
  const abs = path.join(rootDir, subPath)
  if (!fs.existsSync(abs)) return null
  return gitOut(["rev-parse", "--short", "HEAD"], abs) || null
}

function resolveRemoteHeadSha(subAbs, branch = null) {
  const ref = branch ? `origin/${branch}` : "origin/HEAD"
  let sha = gitOut(["rev-parse", "--short", ref], subAbs)
  if (!sha) sha = gitOut(["rev-parse", "--short", "origin/main"], subAbs)
  if (!sha) sha = gitOut(["rev-parse", "--short", "origin/master"], subAbs)
  return sha || null
}

/**
 * Syncs vendor/<tool> submodules (cooldown-throttled, fail-open).
 * Never auto-commits unless `commit: true` is explicitly passed.
 */
export function syncTools({
  rootDir = process.cwd(),
  tools = null,
  force = false,
  check = false,
  commit = false,
  cooldownSec = DEFAULT_SYNC_COOLDOWN_SEC,
  quiet = false,
  nowMs = Date.now(),
} = {}) {
  const absRoot = path.resolve(rootDir)
  if (!isGitRepo(absRoot)) {
    return { ok: true, skipped: true, reason: "not-a-git-repo", results: [], updated: [], outdated: [] }
  }

  const state = readSyncState(absRoot)
  const effectiveCooldownMs = Math.max(0, Number(cooldownSec) || 0) * 1000
  const shouldThrottle = !force && !check && !commit && effectiveCooldownMs > 0
  if (shouldThrottle && state.lastRunMs && nowMs - state.lastRunMs < effectiveCooldownMs) {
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
      ["submodule", "update", "--init", "--remote", "--", tool.submodulePath],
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

export function renderRepoSyncScript() {
  return `#!/usr/bin/env bash
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [ -n "\${SPEC_SKIP_SYNC:-}" ]; then
  exit 0
fi
if [ -f "$ROOT/vendor/spec/src/cli.mjs" ] && command -v node >/dev/null 2>&1; then
  exec node "$ROOT/vendor/spec/src/cli.mjs" sync --dir="$ROOT" "$@"
fi
if command -v spec >/dev/null 2>&1; then
  exec spec sync --dir="$ROOT" "$@"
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
      `REPO_ROOT="$(cd "$HOOK_DIR/.." && pwd)"`,
      `if [ -x "$HOOK_DIR/${name}.local" ]; then`,
      `  "$HOOK_DIR/${name}.local" "$@" || true`,
      "fi",
      `if [ -n "\${SPEC_SKIP_SYNC:-}" ]; then`,
      "  exit 0",
      "fi",
      `if [ -x "$REPO_ROOT/bin/spec-sync" ]; then`,
      `  if [ "\${SPEC_SYNC_FOREGROUND:-}" = "1" ]; then`,
      `    "$REPO_ROOT/bin/spec-sync" --quiet >/dev/null 2>&1 || true`,
      "  else",
      `    ( "$REPO_ROOT/bin/spec-sync" --quiet >/dev/null 2>&1 || true ) &`,
      "  fi",
      "fi",
      "exit 0",
      "",
    ].join("\n")

    fs.writeFileSync(target, script, { mode: 0o755 })
    fs.chmodSync(target, 0o755)
    installed.push(`.githooks/${name}`)
  }

  gitRun(["config", "--local", "core.hooksPath", ".githooks"], absRoot)
  return { ok: true, hooksPath: ".githooks", hooks: installed }
}
