import path from "node:path"
import { normalizeProject } from "../src/core/config.mjs"
import { syncTools } from "../src/core/tools.mjs"
import { createProjectSpecHandler, normalizeEncodedTilde } from "../src/server/project_handler.mjs"

/**
 * Zero-dependency Node/Connect/Express middleware serving a project's spec KB at /~spec/.
 * Redirects legacy /~/spec* URLs permanently (301) to the configured basePath and never intercepts bare /spec.
 * Triggers a cooldown-throttled, fail-open tool sync on initialization unless autoSync: false.
 */
export function createSpecMiddleware({
  rootDir = process.cwd(),
  basePath = "/~spec",
  appHref = "/",
  autoSync = true,
  theme = null,
  designAssetsBase = undefined,
  dashBase = undefined,
  dashUrl = "",
} = {}) {
  const absRoot = path.resolve(rootDir)
  const bp = String(basePath || "/~spec").replace(/\/+$/, "")
  if (autoSync && !process.env.SPEC_SKIP_SYNC) {
    try { syncTools({ rootDir: absRoot, quiet: true }) } catch {}
  }
  const project = normalizeProject({ repoRoot: absRoot }, { defaultRoot: absRoot })
  const handler = createProjectSpecHandler({
    project,
    basePath: bp,
    centralMode: false,
    appHref,
    theme: theme || null,
    authActive: false,
    designAssetsBase,
    dashBase,
    dashUrl,
  })

  return function specMiddleware(req, res, next) {
    const rawUrl = req.url || "/"
    const qIdx = rawUrl.indexOf("?")
    const rawPath = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl
    const qs = qIdx >= 0 ? rawUrl.slice(qIdx) : ""
    const norm = normalizeEncodedTilde(rawPath)
    if (bp !== "/~/spec" && (norm === "/~/spec" || norm.startsWith("/~/spec/"))) {
      const rest = norm === "/~/spec" ? "/" : norm.slice("/~/spec".length)
      res.writeHead(301, {
        Location: `${bp}${rest}${qs}`,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      })
      res.end()
      return true
    }
    if (norm !== bp && !norm.startsWith(`${bp}/`)) {
      if (typeof next === "function") return next()
      return false
    }
    Promise.resolve(handler(req, res)).catch(err => {
      if (typeof next === "function") next(err)
      else if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" })
        res.end("spec middleware error\n")
      }
    })
    return true
  }
}
