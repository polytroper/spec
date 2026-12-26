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
    description: "Wiki-style KB, /~/spec/ dual-serving, comments inbox, and personal tool auto-sync.",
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
