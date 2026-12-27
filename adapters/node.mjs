import path from "node:path"
import { normalizeProject } from "../src/core/config.mjs"
import { syncTools } from "../src/core/tools.mjs"
import { createProjectSpecHandler, normalizeEncodedTilde } from "../src/server/project_handler.mjs"
import { loadTheme } from "../src/theme/palette.mjs"

/**
 * Zero-dependency Node/Connect/Express middleware serving a project's spec KB at /spec/.
 * Triggers a cooldown-throttled, fail-open tool sync on initialization unless autoSync: false.
 */
export function createSpecMiddleware({
  rootDir = process.cwd(),
  basePath = "/spec",
  appHref = "/",
  autoSync = true,
  theme = null,
} = {}) {
  const absRoot = path.resolve(rootDir)
  const bp = String(basePath || "/spec").replace(/\/+$/, "")
  if (autoSync && !process.env.SPEC_SKIP_SYNC) {
    try { syncTools({ rootDir: absRoot, quiet: true }) } catch {}
  }
  const project = normalizeProject({ repoRoot: absRoot }, { defaultRoot: absRoot })
  const handler = createProjectSpecHandler({
    project,
    basePath: bp,
    centralMode: false,
    appHref,
    theme: theme || loadTheme(),
    authActive: false,
  })

  return function specMiddleware(req, res, next) {
    const rawPath = (req.url || "/").split("?")[0]
    const norm = normalizeEncodedTilde(rawPath)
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
