import http from "node:http"
import os from "node:os"
import path from "node:path"
import { MAX_BASE_SPEC_BYTES, loadBaseSpec, resetBaseSpec, saveBaseSpec } from "../core/base_spec.mjs"
import { authorizeRequest, inspectCloudflareTunnelStatus, loadAuthConfigFromEnv } from "../core/cloudflare.mjs"
import { loadProjectsRegistry, loadDevRoutesRegistry, normalizeProject } from "../core/config.mjs"
import { SPEC_ROOT, resolveAuditRegistryFile, resolveBaseSpecFile, resolveDevRoutesFile, resolveProjectsFile, resolveScanDirs } from "../core/env.mjs"
import { buildDocTree, readComments } from "../core/kb.mjs"
import { discoverRepos, inspectRepo, isPathAllowed, onboardRepo } from "../core/onboard.mjs"
import { listToolsCatalog } from "../core/tools.mjs"
import { loadTheme } from "../theme/palette.mjs"
import {
  createProjectSpecHandler,
  isSameOriginRequest,
  normalizeEncodedTilde,
  readJsonBody,
  sendJson,
  sendText,
  setSecurityHeaders,
} from "./project_handler.mjs"
import { renderBaseSpecHtml, renderFleetHtml, renderNotFoundHtml, renderSetupHtml } from "./render.mjs"

export function createSpecServer({
  projects = null,
  projectsFile = resolveProjectsFile(),
  auditRegistryFile = resolveAuditRegistryFile(),
  devRoutesFile = resolveDevRoutesFile(),
  baseSpecFile = resolveBaseSpecFile(),
  scanDirs = resolveScanDirs(),
  authConfig = loadAuthConfigFromEnv(),
  selfRoot = SPEC_ROOT,
  theme = loadTheme(selfRoot),
} = {}) {
  const startedAtMs = Date.now()
  const authActive = Boolean((authConfig?.teamDomain && authConfig?.audience) || authConfig?.basicAuth)
  const selfProject = normalizeProject({
    slug: "spec",
    name: "spec",
    repoRoot: selfRoot,
    isSelf: true,
  })
  const staticProjects = Array.isArray(projects)
    ? projects.map(p => normalizeProject(p, { defaultRoot: selfRoot }))
    : null

  const loadActiveProjects = () => {
    const list = staticProjects ? [...staticProjects] : loadProjectsRegistry(projectsFile)
    if (!list.some(p => p.slug === "spec")) {
      list.unshift(selfProject)
    }
    return list
  }

  let activeProjects = loadActiveProjects()
  const handlerCache = new Map()

  const getHandler = (project, basePath) => {
    const key = `${project.slug}:${basePath}:${project.repoRoot}`
    let h = handlerCache.get(key)
    if (!h) {
      h = createProjectSpecHandler({
        project,
        basePath,
        centralMode: true,
        theme,
        authActive,
        baseSpecFile,
        specRoot: selfRoot,
      })
      handlerCache.set(key, h)
    }
    return h
  }

  const refreshProjects = () => {
    activeProjects = loadActiveProjects()
    handlerCache.clear()
  }

  const projectSummary = (p, devRoutesBySlug = new Map()) => {
    const tree = buildDocTree(p)
    const openComments = readComments(p, { status: "open" })
    const devPreviews = devRoutesBySlug.get(p.slug) || []
    return {
      slug: p.slug,
      name: p.name,
      description: p.description,
      ownership: p.ownership,
      themePolicy: p.themePolicy,
      tools: p.tools,
      totalDocs: tree.totalDocs,
      openCommentsCount: openComments.length,
      basePath: `/${p.slug}/`,
      indexUrl: `/${p.slug}/index.json`,
      llmsUrl: `/${p.slug}/llms.txt`,
      devPreviews,
    }
  }

  return http.createServer(async (req, res) => {
    const method = req.method || "GET"
    const headOnly = method === "HEAD"
    const rawUrl = req.url || "/"
    const rawPathOnly = rawUrl.split("?")[0]

    // Early traversal & dotfile rejection on raw path.
    if (/%(?:2e|2f|5c)/i.test(rawPathOnly) || rawPathOnly.includes("..") || rawPathOnly.includes("/.")) {
      sendText(res, 403, "Forbidden\n", "text/plain; charset=utf-8", { headOnly, authActive })
      return
    }

    let urlObj
    try {
      urlObj = new URL(rawUrl, "http://127.0.0.1")
    } catch {
      sendText(res, 400, "Bad Request\n", "text/plain; charset=utf-8", { headOnly, authActive })
      return
    }
    const pathname = normalizeEncodedTilde(urlObj.pathname)

    // Unauthenticated health probe & favicon.
    if (pathname === "/health") {
      if (method !== "GET" && method !== "HEAD") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      sendJson(
        res,
        200,
        {
          ok: true,
          service: "spec",
          hostname: os.hostname(),
          projectsCount: activeProjects.length,
          themeMode: theme.mode,
          uptimeSec: Math.round((Date.now() - startedAtMs) / 1000),
          generatedAt: new Date().toISOString(),
        },
        { headOnly, authActive }
      )
      return
    }
    if (pathname === "/favicon.ico") {
      setSecurityHeaders(res, { authActive })
      res.writeHead(204, { "Cache-Control": "public, max-age=86400" })
      res.end()
      return
    }

    const auth = await authorizeRequest(req, authConfig)
    if (!auth.ok) {
      setSecurityHeaders(res, { authActive })
      const headers = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
      if (auth.mode === "basic") headers["WWW-Authenticate"] = 'Basic realm="spec"'
      res.writeHead(auth.status || 401, headers)
      res.end(headOnly ? undefined : `${auth.reason || "Unauthorized"}\n`)
      return
    }

    // Dual-serve spec's own KB at /~/spec/ (and normalize /%7E/spec/)
    if (pathname === "/~/spec" || pathname.startsWith("/~/spec/")) {
      const subPath = pathname === "/~/spec" ? "" : pathname.slice("/~/spec".length)
      const selfProj = activeProjects.find(p => p.slug === "spec") || selfProject
      const devPreviews = loadDevRoutesRegistry(devRoutesFile).get(selfProj.slug) || []
      await getHandler(selfProj, "/~/spec")(req, res, { subPath, auth, devPreviews })
      return
    }

    // Standard Base Spec view, raw markdown, and editor API
    if (pathname === "/base/") {
      if (method !== "GET" && method !== "HEAD") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      setSecurityHeaders(res, { authActive })
      res.writeHead(302, { Location: "/base" })
      res.end()
      return
    }

    if (pathname === "/base") {
      if (method !== "GET" && method !== "HEAD") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      const baseSpec = loadBaseSpec({ baseSpecFile, specRoot: selfRoot })
      sendText(
        res,
        200,
        renderBaseSpecHtml({ baseSpec, theme }),
        "text/html; charset=utf-8",
        { headOnly, authActive }
      )
      return
    }

    if (pathname === "/base.md" || pathname === "/base/raw") {
      if (method !== "GET" && method !== "HEAD") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      const baseSpec = loadBaseSpec({ baseSpecFile, specRoot: selfRoot })
      sendText(res, 200, baseSpec.markdown, "text/markdown; charset=utf-8", { headOnly, authActive })
      return
    }

    if (pathname === "/api/base") {
      if (method === "GET" || method === "HEAD") {
        const baseSpec = loadBaseSpec({ baseSpecFile, specRoot: selfRoot })
        sendJson(
          res,
          200,
          {
            title: baseSpec.title,
            markdown: baseSpec.markdown,
            html: baseSpec.html,
            bodyHtml: baseSpec.bodyHtml,
            source: baseSpec.source,
            customized: baseSpec.customized,
            updatedAt: baseSpec.updatedAt,
            url: "/base",
            rawUrl: "/base.md",
          },
          { headOnly, authActive }
        )
        return
      }
      if (method === "PUT" || method === "POST") {
        if (!isSameOriginRequest(req)) {
          sendJson(res, 403, { error: "Cross-origin request rejected" }, { authActive })
          return
        }
        try {
          const body = await readJsonBody(req, { maxBytes: MAX_BASE_SPEC_BYTES + 4096 })
          const saved = saveBaseSpec(body.markdown, { baseSpecFile, specRoot: selfRoot })
          sendJson(
            res,
            200,
            {
              ok: true,
              title: saved.title,
              markdown: saved.markdown,
              html: saved.html,
              bodyHtml: saved.bodyHtml,
              source: saved.source,
              customized: saved.customized,
              updatedAt: saved.updatedAt,
              url: "/base",
              rawUrl: "/base.md",
            },
            { authActive }
          )
        } catch (err) {
          sendJson(res, err?.status || 400, { error: err?.message || "Could not save base spec" }, { authActive })
        }
        return
      }
      setSecurityHeaders(res, { authActive })
      res.writeHead(405, { Allow: "GET, HEAD, PUT, POST", "Content-Type": "text/plain; charset=utf-8" })
      res.end("Method Not Allowed\n")
      return
    }

    if (pathname === "/api/base/reset") {
      if (method !== "POST") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "POST", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      if (!isSameOriginRequest(req)) {
        sendJson(res, 403, { error: "Cross-origin request rejected" }, { authActive })
        return
      }
      try {
        const reset = resetBaseSpec({ baseSpecFile, specRoot: selfRoot })
        sendJson(
          res,
          200,
          {
            ok: true,
            title: reset.title,
            markdown: reset.markdown,
            html: reset.html,
            bodyHtml: reset.bodyHtml,
            source: reset.source,
            customized: reset.customized,
            updatedAt: reset.updatedAt,
            url: "/base",
            rawUrl: "/base.md",
          },
          { authActive }
        )
      } catch (err) {
        sendJson(res, err?.status || 400, { error: err?.message || "Could not reset base spec" }, { authActive })
      }
      return
    }

    // Setup / onboarding endpoints
    if (pathname === "/setup") {
      if (method !== "GET" && method !== "HEAD") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      sendText(
        res,
        200,
        renderSetupHtml({ scanDirs, toolsCatalog: listToolsCatalog(), theme }),
        "text/html; charset=utf-8",
        { headOnly, authActive }
      )
      return
    }

    if (pathname === "/setup/discover") {
      if (method !== "GET" && method !== "HEAD") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      const repos = discoverRepos(scanDirs, activeProjects)
      sendJson(res, 200, { repos }, { headOnly, authActive })
      return
    }

    if (pathname === "/setup/inspect") {
      let targetDir = ""
      if (method === "GET" || method === "HEAD") {
        targetDir = urlObj.searchParams.get("dir") || ""
      } else if (method === "POST") {
        if (!isSameOriginRequest(req)) {
          sendJson(res, 403, { error: "Cross-origin request rejected" }, { authActive })
          return
        }
        try {
          const body = await readJsonBody(req)
          targetDir = String(body.dir || "")
        } catch (err) {
          sendJson(res, err?.status || 400, { error: err?.message || "Invalid JSON" }, { authActive })
          return
        }
      } else {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET, HEAD, POST", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      if (!targetDir || !isPathAllowed(targetDir, scanDirs)) {
        sendJson(res, 403, { error: "Repository path is outside allowed scan directories" }, { authActive })
        return
      }
      try {
        const info = inspectRepo(targetDir)
        sendJson(res, 200, info, { headOnly, authActive })
      } catch (err) {
        sendJson(res, 400, { error: err?.message || "Could not inspect repository" }, { authActive })
      }
      return
    }

    if (pathname === "/setup/onboard") {
      if (method !== "POST") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "POST", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      if (!isSameOriginRequest(req)) {
        sendJson(res, 403, { error: "Cross-origin request rejected" }, { authActive })
        return
      }
      try {
        const body = await readJsonBody(req)
        const targetDir = String(body.dir || "").trim()
        if (!targetDir || !isPathAllowed(targetDir, scanDirs)) {
          sendJson(res, 403, { error: "Target path is outside allowed scan directories" }, { authActive })
          return
        }
        const result = onboardRepo({
          dir: targetDir,
          slug: body.slug,
          name: body.name,
          description: body.description || "",
          ownership: body.ownership || null,
          tools: Array.isArray(body.tools) ? body.tools : null,
          create: Boolean(body.create),
          installSubmodules: body.installSubmodules !== false,
          installHooks: body.installHooks !== false,
          register: body.register !== false,
          projectsFile,
          auditRegistryFile,
          specRoot: selfRoot,
        })
        if (staticProjects) {
          const idx = staticProjects.findIndex(p => p.slug === result.project.slug)
          if (idx >= 0) staticProjects[idx] = result.project
          else staticProjects.push(result.project)
        }
        refreshProjects()
        const devRoutesBySlug = loadDevRoutesRegistry(devRoutesFile)
        sendJson(res, 200, {
          ok: result.ok,
          project: projectSummary(result.project, devRoutesBySlug),
          created: result.created,
          updated: result.updated,
          preserved: result.preserved,
          warnings: result.warnings,
          stack: result.stack,
          synthesisPrompt: result.synthesisPrompt,
        }, { authActive })
      } catch (err) {
        sendJson(res, 400, { error: err?.message || "Onboarding failed" }, { authActive })
      }
      return
    }

    // Fleet read-only routes
    if (pathname === "/api/projects") {
      if (method !== "GET" && method !== "HEAD") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      const devRoutesBySlug = loadDevRoutesRegistry(devRoutesFile)
      sendJson(
        res,
        200,
        { projects: activeProjects.map(p => projectSummary(p, devRoutesBySlug)) },
        { headOnly, authActive }
      )
      return
    }

    if (pathname === "/") {
      if (method !== "GET" && method !== "HEAD") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      const devRoutesBySlug = loadDevRoutesRegistry(devRoutesFile)
      const summaries = activeProjects.map(p => projectSummary(p, devRoutesBySlug))
      const cfStatus = inspectCloudflareTunnelStatus(authConfig)
      sendText(
        res,
        200,
        renderFleetHtml({ projects: summaries, theme, cfStatus }),
        "text/html; charset=utf-8",
        { headOnly, authActive }
      )
      return
    }

    // Project path prefix routes: /<slug> and /<slug>/*
    const segMatch = /^\/([a-z0-9][a-z0-9-]*)(\/.*)?$/i.exec(pathname)
    if (segMatch) {
      const slug = segMatch[1].toLowerCase()
      const rest = segMatch[2] || ""
      const proj = activeProjects.find(p => p.slug === slug)
      if (proj) {
        const devPreviews = loadDevRoutesRegistry(devRoutesFile).get(proj.slug) || []
        await getHandler(proj, `/${slug}`)(req, res, { subPath: rest, auth, devPreviews })
        return
      }
    }

    // Non-GET/HEAD on unknown routes returns 405 (read-only default posture).
    if (method !== "GET" && method !== "HEAD") {
      setSecurityHeaders(res, { authActive })
      res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
      res.end("Method Not Allowed\n")
      return
    }

    sendText(
      res,
      404,
      renderNotFoundHtml({ message: "The requested page was not found.", backHref: "/", theme }),
      "text/html; charset=utf-8",
      { headOnly, authActive }
    )
  })
}

export function createDevSpecServer({
  rootDir = process.cwd(),
  basePath = "/~/spec",
  baseSpecFile = resolveBaseSpecFile(),
  theme = loadTheme(),
} = {}) {
  const absRoot = path.resolve(rootDir)
  const bp = String(basePath || "/~/spec").replace(/\/+$/, "")
  const project = normalizeProject({ repoRoot: absRoot }, { defaultRoot: absRoot })
  const handler = createProjectSpecHandler({
    project,
    basePath: bp,
    centralMode: false,
    theme,
    authActive: false,
    baseSpecFile,
    specRoot: SPEC_ROOT,
  })

  return http.createServer(async (req, res) => {
    const rawPathOnly = (req.url || "/").split("?")[0]
    if (/%(?:2e|2f|5c)/i.test(rawPathOnly) || rawPathOnly.includes("..") || rawPathOnly.includes("/.")) {
      sendText(res, 403, "Forbidden\n")
      return
    }
    const pathname = normalizeEncodedTilde(rawPathOnly)
    if (pathname === "/health") {
      sendJson(res, 200, { ok: true, mode: "dev", slug: project.slug, basePath: `${bp}/` })
      return
    }
    if (pathname === "/favicon.ico") {
      setSecurityHeaders(res)
      res.writeHead(204)
      res.end()
      return
    }
    if (pathname === "/") {
      setSecurityHeaders(res)
      res.writeHead(302, { Location: `${bp}/` })
      res.end()
      return
    }
    const handled = await handler(req, res)
    if (!handled) {
      sendText(
        res,
        404,
        renderNotFoundHtml({ message: "Not found.", backHref: `${bp}/`, theme }),
        "text/html; charset=utf-8"
      )
    }
  })
}
