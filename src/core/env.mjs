import fs from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const SPEC_ROOT = path.resolve(HERE, "../..")

export function resolveProjectsFile(override = null) {
  if (override) return path.resolve(override)
  if (process.env.SPEC_PROJECTS_FILE) return path.resolve(process.env.SPEC_PROJECTS_FILE)
  return path.join(os.homedir(), ".config/spec/projects.json")
}

export function resolveAuditRegistryFile(override = null) {
  if (override) return path.resolve(override)
  if (process.env.SPEC_AUDIT_REGISTRY_FILE) return path.resolve(process.env.SPEC_AUDIT_REGISTRY_FILE)
  return path.join(os.homedir(), ".config/audit/apps.json")
}

export function resolveDevRoutesFile(override = null) {
  if (override) return path.resolve(override)
  if (process.env.SPEC_DEV_ROUTES_FILE) return path.resolve(process.env.SPEC_DEV_ROUTES_FILE)
  return null
}

export function resolveBaseSpecFile(override = null) {
  if (override) return path.resolve(override)
  if (process.env.SPEC_BASE_SPEC_FILE) return path.resolve(process.env.SPEC_BASE_SPEC_FILE)
  return path.join(os.homedir(), ".config/spec/base-spec.md")
}

export function resolveSessionsFile(override = null) {
  if (override) return path.resolve(override)
  if (process.env.SPEC_SESSIONS_FILE) return path.resolve(process.env.SPEC_SESSIONS_FILE)
  return path.join(os.homedir(), ".config/spec/sessions.json")
}

export function resolveSpecCacheDir(override = null) {
  if (override) return path.resolve(override)
  if (process.env.SPEC_CACHE_DIR) return path.resolve(process.env.SPEC_CACHE_DIR)
  return path.join(os.homedir(), ".cache/spec")
}

export function resolveScanDirs(override = null) {
  const raw = override !== null ? override : (process.env.SPEC_SCAN_DIRS || "")
  const list = Array.isArray(raw)
    ? raw
    : String(raw || "")
        .split(/[,:]/)
        .map(s => s.trim())
        .filter(Boolean)
  const resolved = []
  for (const dir of list) {
    const abs = path.resolve(dir)
    if (fs.existsSync(abs) && !resolved.includes(abs)) resolved.push(abs)
  }
  return resolved
}

export function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.on("error", reject)
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address()
      const port = typeof addr === "object" && addr ? addr.port : null
      srv.close(err => {
        if (err) return reject(err)
        if (!port) return reject(new Error("Could not allocate a free port"))
        resolve(port)
      })
    })
  })
}

export async function withEphemeralServer(createServerFn, fn) {
  const server = createServerFn()
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  const addr = server.address()
  const port = typeof addr === "object" && addr ? addr.port : null
  const baseUrl = `http://127.0.0.1:${port}`
  try {
    return await fn(baseUrl, server)
  } finally {
    await new Promise(resolve => {
      server.close(() => resolve())
      setTimeout(resolve, 1000).unref()
    })
  }
}

export function safeReadJson(filePath, fallback = null) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return fallback
    return JSON.parse(fs.readFileSync(filePath, "utf8"))
  } catch {
    return fallback
  }
}

export function safeReadText(filePath, fallback = "") {
  try {
    if (!filePath || !fs.existsSync(filePath)) return fallback
    return fs.readFileSync(filePath, "utf8")
  } catch {
    return fallback
  }
}

export function atomicWriteFile(filePath, content, { mode = 0o644 } = {}) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmp, content, { mode })
  fs.renameSync(tmp, filePath)
}

export function atomicWriteJson(filePath, data, { mode = 0o644 } = {}) {
  atomicWriteFile(filePath, JSON.stringify(data, null, 2) + "\n", { mode })
}
