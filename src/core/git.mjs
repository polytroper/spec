import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"

export function gitOut(args, cwd) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch {
    return null
  }
}

export function gitOk(args, cwd) {
  try {
    execFileSync("git", args, { cwd, stdio: "ignore" })
    return true
  } catch {
    return false
  }
}

export function gitRun(args, cwd, { timeout = 30000 } = {}) {
  try {
    const stdout = execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout,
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

export function resolveGitDir(repoRoot) {
  const raw = gitOut(["rev-parse", "--git-dir"], repoRoot)
  if (!raw) return null
  return path.isAbsolute(raw) ? raw : path.resolve(repoRoot, raw)
}

const gitCommonDirCache = new Map()

export function resolveGitCommonDir(repoRoot) {
  if (!repoRoot) return null
  const key = path.resolve(repoRoot)
  const hit = gitCommonDirCache.get(key)
  if (hit && Date.now() - hit.at < 5000) return hit.value
  const raw = gitOut(["rev-parse", "--git-common-dir"], key)
  const value = raw ? (path.isAbsolute(raw) ? raw : path.resolve(key, raw)) : null
  gitCommonDirCache.set(key, { at: Date.now(), value })
  return value
}

export function isGitRepo(repoRoot) {
  return Boolean(resolveGitDir(repoRoot))
}

export function detectRepoOrigin(repoRoot) {
  return gitOut(["remote", "get-url", "origin"], repoRoot) || null
}

export function detectCurrentBranch(repoRoot) {
  return gitOut(["rev-parse", "--abbrev-ref", "HEAD"], repoRoot) || null
}

/**
 * Policy:
 * - Repositories under github.com/hackclub/* default to "hackclub" (project-custom theme)
 * - Personal repositories default to "personal" (polytroper-design theme)
 */
export function detectOwnership(repoRoot, explicitOrigin = null) {
  const origin = explicitOrigin || detectRepoOrigin(repoRoot) || ""
  if (/github\.com[:/]hackclub\//i.test(origin)) {
    return { ownership: "hackclub", origin: origin || null, themePolicy: "project-custom" }
  }
  return { ownership: "personal", origin: origin || null, themePolicy: "polytroper-design" }
}

export function currentGitSha(cwd) {
  return gitOut(["rev-parse", "--short", "HEAD"], cwd) || "unknown"
}

const lastCommitCache = new Map()

export function gitLastCommit(repoRoot, relPath) {
  if (!repoRoot || !relPath) return null
  const key = `${repoRoot}\0${relPath}`
  const hit = lastCommitCache.get(key)
  if (hit && Date.now() - hit.at < 5000) return hit.value
  const out = gitOut(
    ["log", "-1", "--format=%h · %cd", "--date=format:%Y-%m-%d", "--", relPath],
    repoRoot
  )
  const value = out || null
  lastCommitCache.set(key, { at: Date.now(), value })
  return value
}

export function collectRecentCommits(cwd, limit = 10) {
  const raw = gitOut(["log", "-n", String(limit), "--format=%h%x1f%s%x1f%cI", "HEAD"], cwd)
  if (!raw) return []
  return raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map(line => {
      const [sha, subject, date] = line.split("\x1f")
      return { sha: sha || "", subject: subject || "", date: date || null }
    })
}

export function listSubmodules(repoRoot) {
  const gmPath = path.join(repoRoot, ".gitmodules")
  if (!fs.existsSync(gmPath)) return []
  const txt = fs.readFileSync(gmPath, "utf8")
  const out = []
  let current = null
  for (const raw of txt.split(/\r?\n/)) {
    const sec = /^\s*\[submodule\s+"([^"]+)"\]/.exec(raw)
    if (sec) {
      if (current?.path) out.push(current)
      current = { name: sec[1], path: null, url: null, branch: null }
      continue
    }
    if (!current) continue
    const kv = /^\s*([a-zA-Z]+)\s*=\s*(.+?)\s*$/.exec(raw)
    if (!kv) continue
    const k = kv[1].toLowerCase()
    if (k === "path") current.path = kv[2]
    else if (k === "url") current.url = kv[2]
    else if (k === "branch") current.branch = kv[2]
  }
  if (current?.path) out.push(current)
  return out
}
