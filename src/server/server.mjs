import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { MAX_BASE_SPEC_BYTES, loadBaseSpec, resetBaseSpec, saveBaseSpec } from "../core/base_spec.mjs"
import { authorizeRequest, inspectCloudflareTunnelStatus, loadAuthConfigFromEnv } from "../core/cloudflare.mjs"
import { loadProjectsRegistry, loadDevRoutesRegistry, loadToolkitLinks, normalizeProject } from "../core/config.mjs"
import {
  SPEC_ROOT,
  resolveAuditRegistryFile,
  resolveBaseSpecFile,
  resolveDevRoutesFile,
  resolveProjectsFile,
  resolveScanDirs,
  resolveSessionsFile,
} from "../core/env.mjs"
import { buildDocTree, readComments } from "../core/kb.mjs"
import {
  AUTH_ROUTE_PREFIX,
  DEFAULT_SESSION_TTL_SEC,
  LEGACY_AUTH_ROUTE_PREFIX,
  OIDC_COOKIE,
  SESSION_COOKIE,
  buildLoginRedirect,
  createOidcSessionStore,
  formatCookie,
  handleOidcCallback,
  isRequestSecure,
  parseCookies,
} from "../core/oidc.mjs"
import { discoverRepos, inspectRepo, isPathAllowed, onboardRepo } from "../core/onboard.mjs"
import { listToolsCatalog, resolveProjectToolLinks, resolveToolBaseUrls } from "../core/tools.mjs"
import {
  isExcludedFromFleetIcons,
  loadFleetIcons,
  loadTheme,
  resolveProjectFaviconSlug,
} from "../theme/palette.mjs"
import {
  createProjectSpecHandler,
  isSameOriginRequest,
  normalizeEncodedTilde,
  readJsonBody,
  resolveIndiumMode,
  sendJson,
  sendSvgFavicon,
  sendText,
  setSecurityHeaders,
} from "./project_handler.mjs"
import {
  renderAuthStatusHtml,
  renderBaseSpecHtml,
  renderFleetHtml,
  renderNotFoundHtml,
  renderSetupHtml,
} from "./render.mjs"

function wantsHtml(req) {
  return /\btext\/html\b/i.test(String(req?.headers?.accept || ""))
}

function wantsBrowserLoginRedirect(req, pathname, method) {
  if (method !== "GET" && method !== "HEAD") return false
  if (!wantsHtml(req)) return false
  if (
    pathname === AUTH_ROUTE_PREFIX ||
    pathname.startsWith(`${AUTH_ROUTE_PREFIX}/`) ||
    pathname === LEGACY_AUTH_ROUTE_PREFIX ||
    pathname.startsWith(`${LEGACY_AUTH_ROUTE_PREFIX}/`)
  ) {
    return false
  }
  if (pathname.startsWith("/api/") || pathname === "/base.md" || pathname === "/base/raw") return false
  if (pathname === "/index.json" || pathname === "/context.json" || pathname === "/llms.txt" || pathname === "/comments.json") return false
  if (pathname === "/setup/discover" || pathname === "/setup/inspect" || pathname === "/setup/onboard") return false
  if (/^\/~design\/api(?:\/|$)/i.test(pathname)) return false
  if (/^\/(?:~spec|[^/]+)\/(?:favicon\.svg|index\.json|context\.json|llms\.txt|comments(?:\.json)?|feedback|base\.md|base\/raw|raw\/|asset\/)/i.test(pathname)) {
    return false
  }
  return true
}

function sendRedirect(res, location, { status = 302, cookies = [], authActive = false } = {}) {
  setSecurityHeaders(res, { authActive })
  const headers = {
    Location: location,
    "Cache-Control": "no-store",
  }
  if (cookies.length) headers["Set-Cookie"] = cookies
  res.writeHead(status, headers)
  res.end()
}

export function createSpecServer({
  projects = null,
  projectsFile = resolveProjectsFile(),
  auditRegistryFile = resolveAuditRegistryFile(),
  devRoutesFile = resolveDevRoutesFile(),
  baseSpecFile = resolveBaseSpecFile(),
  sessionsFile = undefined,
  sessionStore = null,
  scanDirs = resolveScanDirs(),
  authConfig = loadAuthConfigFromEnv(),
  toolUrls = null,
  toolkitLinks = null,
  selfRoot = SPEC_ROOT,
  theme = loadTheme(selfRoot),
} = {}) {
  const startedAtMs = Date.now()
  const toolBaseUrls = resolveToolBaseUrls({ env: process.env, authConfig, toolUrls })
  const resolvedToolkitLinks = loadToolkitLinks(toolkitLinks, { selfUrl: authConfig?.publicUrl || "" })
  const oidcEnabled = Boolean(authConfig?.oidcClientId && authConfig?.authUrl)
  const authActive = Boolean(
    oidcEnabled ||
    authConfig?.authUrl ||
    (authConfig?.teamDomain && authConfig?.audience) ||
    authConfig?.basicAuth
  )
  const resolvedSessionsFile =
    sessionsFile !== undefined
      ? sessionsFile
      : (authConfig?.sessionsFile || (oidcEnabled ? resolveSessionsFile() : null))
  const oidcStore =
    sessionStore || (oidcEnabled ? createOidcSessionStore({ sessionsFile: resolvedSessionsFile }) : null)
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
  const designAdapterPath = path.join(selfRoot, "vendor/design/adapters/node.mjs")
  const hasDesignAdapter = fs.existsSync(designAdapterPath)
  const hasDesignIndium = hasDesignAdapter && fs.existsSync(path.join(selfRoot, "vendor/design/systems/indium/raw/system.css"))
  const designAssetsBase = hasDesignIndium ? "/~design" : null
  const dashAdapterPath = path.join(selfRoot, "vendor/dash/adapters/node.mjs")
  const hasDashAdapter = fs.existsSync(dashAdapterPath)
  const resolvedDashUrl = authConfig?.dashUrl || process.env.SPEC_DASH_URL || (hasDashAdapter ? "http://127.0.0.1:4160" : "")
  const resolvedFetchDash = authConfig?.fetchDash || fetch
  let dashModPromise = null
  let dashMwPromise = null
  const getDashMod = () => {
    if (!hasDashAdapter) return Promise.resolve(null)
    if (!dashModPromise) {
      dashModPromise = import(pathToFileURL(dashAdapterPath).href).catch(() => null)
    }
    return dashModPromise
  }
  const getDashMiddleware = () => {
    if (!hasDashAdapter) return Promise.resolve(null)
    if (!dashMwPromise) {
      dashMwPromise = getDashMod()
        .then(mod => {
          if (typeof mod?.createDashMiddleware !== "function") return null
          return mod.createDashMiddleware({
            rootDir: selfRoot,
            appSlug: "spec",
            dashUrl: resolvedDashUrl || "http://127.0.0.1:4160",
            basePath: "/~dash",
          })
        })
        .catch(() => null)
    }
    return dashMwPromise
  }
  const resolveProjectCanFeedback = async (authObj, project) => {
    if (!authActive || !authObj?.ok) return false
    if (!project || project.ownership === "hackclub" || project.themePolicy === "project-custom" || project.slug === "manimator") {
      return false
    }
    const mod = await getDashMod()
    if (typeof mod?.checkFeedbackAuthorization !== "function") return false
    return mod.checkFeedbackAuthorization({
      auth: {
        ok: true,
        role: authObj.role || (authObj.mode === "oidc" ? "member" : "owner"),
        userId: authObj.userId || authObj.email || null,
        email: authObj.email || null,
        method: authObj.mode || "session",
      },
      appSlug: project.slug,
      dashUrl: resolvedDashUrl || "http://127.0.0.1:4160",
      fetchImpl: resolvedFetchDash,
    })
  }
  const resolveSpecCanFeedback = async authObj => resolveProjectCanFeedback(authObj, selfProject)
  const fleetIconsReady = loadFleetIcons(selfRoot)
  let designMwPromise = null

  const getDesignMiddleware = () => {
    if (!hasDesignAdapter) return Promise.resolve(null)
    if (!designMwPromise) {
      designMwPromise = import(pathToFileURL(designAdapterPath).href)
        .then(mod => {
          const createDesignAppHandler = mod.createDesignAppHandler || mod.createDesignMiddleware
          if (typeof createDesignAppHandler !== "function") return null
          return createDesignAppHandler({
            rootDir: selfRoot,
            designRoot: path.join(selfRoot, "vendor/design"),
            basePath: "/~design",
            compatLegacyTilde: true,
            mountRootPalette: false,
            requireAuth: authActive,
            authUrl: authConfig?.authUrl || "",
            authPublicUrl: authConfig?.authPublicUrl || "https://auth.indy.rip",
            authorize: async req => {
              const a = await authorizeRequest(req, authConfig, { sessionStore: oidcStore })
              if (!a.ok) return { ok: false, status: a.status || 401, error: a.reason || "Unauthorized" }
              return {
                ok: true,
                scope: a.role || "owner",
                canApply: !authActive || !a.role || a.role === "owner",
                email: a.email || null,
              }
            },
          })
        })
        .catch(() => null)
    }
    return designMwPromise
  }

  const getHandler = (project, basePath, { centralMode = true, appHref = "/", handlerDesignBase = designAssetsBase } = {}) => {
    const key = `${project.slug}:${basePath}:${project.repoRoot}:${centralMode ? "c" : "e"}:${appHref}:${handlerDesignBase || "none"}:${resolvedDashUrl || "nodash"}`
    let h = handlerCache.get(key)
    if (!h) {
      h = createProjectSpecHandler({
        project,
        basePath,
        centralMode,
        appHref,
        theme,
        authActive,
        baseSpecFile,
        specRoot: selfRoot,
        toolkitLinks: resolvedToolkitLinks,
        designAssetsBase: handlerDesignBase,
        dashBase: (hasDashAdapter || Boolean(authConfig?.dashUrl)) ? "/~dash" : null,
        dashUrl: resolvedDashUrl,
        fetchDash: resolvedFetchDash,
      })
      handlerCache.set(key, h)
    }
    return h
  }

  const refreshProjects = () => {
    activeProjects = loadActiveProjects()
    handlerCache.clear()
  }

  const projectSummary = (p, devRoutesBySlug = new Map(), knownSlugs = null) => {
    const tree = buildDocTree(p)
    const openComments = readComments(p, { status: "open" })
    const devPreviews = devRoutesBySlug.get(p.slug) || []
    const slugs = knownSlugs || new Set(activeProjects.map(item => item.slug))
    const toolLinks = resolveProjectToolLinks(p, { toolBaseUrls, knownSlugs: slugs })
    return {
      slug: p.slug,
      name: p.name,
      description: p.description,
      ownership: p.ownership,
      themePolicy: p.themePolicy,
      tools: p.tools,
      toolLinks,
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
    const activeMode = resolveIndiumMode(req, urlObj)
    await fleetIconsReady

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
    if (pathname === "/favicon.svg") {
      if (method !== "GET" && method !== "HEAD") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      const icons = await fleetIconsReady
      let svg = ""
      if (icons?.available && icons.getFleetIcon("spec")) {
        svg = icons.renderFleetFaviconSvg("spec", { mode: activeMode })
      } else {
        const staticIconPath = path.join(selfRoot, "assets/icon.svg")
        if (fs.existsSync(staticIconPath)) {
          svg = fs.readFileSync(staticIconPath, "utf8")
        }
      }
      sendSvgFavicon(req, res, svg, { headOnly, maxAge: 3600 })
      return
    }
    if (pathname === "/favicon.ico") {
      setSecurityHeaders(res, { authActive })
      res.writeHead(204, { "Cache-Control": "public, max-age=86400" })
      res.end()
      return
    }

    // Redirect legacy /~/dash* -> 301 /~dash* and serve public dash widget/nav assets.
    if (hasDashAdapter && (pathname === "/~/dash" || pathname.startsWith("/~/dash/"))) {
      const rest = pathname === "/~/dash" ? "" : pathname.slice("/~/dash".length)
      sendRedirect(res, `/~dash${rest}${urlObj.search || ""}`, { status: 301, authActive })
      return
    }
    if (
      hasDashAdapter &&
      (method === "GET" || method === "HEAD") &&
      (
        pathname === "/~dash/widget.js" ||
        pathname === "/~dash/widget.css" ||
        pathname === "/~dash/tokens.css" ||
        pathname === "/~dash/favicon.svg" ||
        pathname === "/~dash/icons/dash.svg" ||
        pathname === "/~dash/assets/fleet-nav.js" ||
        pathname === "/~dash/assets/fleet-nav.css"
      )
    ) {
      const dashMw = await getDashMiddleware()
      if (dashMw && dashMw(req, res, () => false) !== false) return
    }

    // Mount /~design (and legacy /~/design* -> 301 /~design*) BEFORE auth redirect middleware so public
    // /~design/{tokens.css,indium.css,indium.js,fonts/*,icons/*} return 200 unauthenticated while interactive /~design
    // routes and APIs stay strictly fail-closed via createDesignAppHandler authorize().
    if (hasDesignAdapter && (pathname === "/~/design" || pathname.startsWith("/~/design/") || pathname === "/~design" || pathname.startsWith("/~design/"))) {
      const designMw = await getDesignMiddleware()
      if (designMw) {
        if (/^\/%7e/i.test(req.url || "")) {
          req.url = req.url.replace(/^\/%7e/i, "/~")
        }
        const handled = await Promise.resolve(designMw(req, res, () => false))
        if (handled !== false) return
      }
    }

    // Built-in OIDC routes under /~auth/* (legacy /__auth/* preserved; never collides with /auth/ project KB).
    const isLegacyAuthRoute =
      pathname === LEGACY_AUTH_ROUTE_PREFIX || pathname.startsWith(`${LEGACY_AUTH_ROUTE_PREFIX}/`)
    const isAuthRoute =
      isLegacyAuthRoute ||
      pathname === AUTH_ROUTE_PREFIX ||
      pathname.startsWith(`${AUTH_ROUTE_PREFIX}/`)
    const activeAuthPrefix = isLegacyAuthRoute ? LEGACY_AUTH_ROUTE_PREFIX : AUTH_ROUTE_PREFIX
    const authSub = isAuthRoute ? pathname.slice(activeAuthPrefix.length) : null

    if (authSub === "") {
      if (method !== "GET" && method !== "HEAD") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      sendRedirect(res, `${activeAuthPrefix}/status`, { status: 302, authActive })
      return
    }

    if (authSub === "/login") {
      if (method !== "GET" && method !== "HEAD") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      if (!oidcEnabled) {
        sendText(
          res,
          404,
          renderNotFoundHtml({ message: "OIDC sign-in is not configured.", backHref: "/", toolkitLinks: resolvedToolkitLinks, theme, mode: activeMode, designAssetsBase, specRoot: selfRoot }),
          "text/html; charset=utf-8",
          { headOnly, authActive }
        )
        return
      }
      const login = buildLoginRedirect({
        store: oidcStore,
        authConfig,
        req,
        returnTo: urlObj.searchParams.get("return_to") || "/",
      })
      sendRedirect(res, login.location, { status: 302, cookies: login.cookies, authActive })
      return
    }

    if (authSub === "/callback") {
      if (method !== "GET") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      if (!oidcEnabled) {
        sendText(
          res,
          404,
          renderNotFoundHtml({ message: "OIDC sign-in is not configured.", backHref: "/", toolkitLinks: resolvedToolkitLinks, theme, mode: activeMode, designAssetsBase, specRoot: selfRoot }),
          "text/html; charset=utf-8",
          { authActive }
        )
        return
      }
      const secure = isRequestSecure(req, authConfig)
      const clearOidcCookies = [
        formatCookie(OIDC_COOKIE, "", {
          path: "/",
          maxAge: 0,
          secure,
          sameSite: "Lax",
        }),
        ...(isLegacyAuthRoute
          ? [
              formatCookie(OIDC_COOKIE, "", {
                path: LEGACY_AUTH_ROUTE_PREFIX,
                maxAge: 0,
                secure,
                sameSite: "Lax",
              }),
            ]
          : []),
      ]
      const result = await handleOidcCallback({
        store: oidcStore,
        authConfig,
        req,
        url: urlObj,
        fetchImpl: authConfig.fetchAuth || fetch,
      })
      if (!result.ok) {
        setSecurityHeaders(res, { authActive })
        const html = renderAuthStatusHtml({
          title: result.status === 403 ? "Access denied" : "Sign-in failed",
          message: result.error || "Sign-in could not be completed.",
          statusKind: "error",
          actionHref: `${AUTH_ROUTE_PREFIX}/login`,
          actionLabel: "Try again",
          toolkitLinks: resolvedToolkitLinks,
          theme,
          mode: activeMode,
          designAssetsBase,
          specRoot: selfRoot,
        })
        const buf = Buffer.from(html, "utf8")
        res.writeHead(result.status || 401, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Length": buf.length,
          "Cache-Control": "no-store",
          "Set-Cookie": clearOidcCookies,
        })
        res.end(buf)
        return
      }
      const sessionCookie = formatCookie(SESSION_COOKIE, result.rawToken, {
        path: "/",
        maxAge: authConfig.sessionTtlSec || DEFAULT_SESSION_TTL_SEC,
        secure,
        sameSite: "Lax",
      })
      sendRedirect(res, result.returnTo || "/", {
        status: 302,
        cookies: [...clearOidcCookies, sessionCookie],
        authActive,
      })
      return
    }

    if (authSub === "/logout") {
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
      const cookies = parseCookies(req.headers.cookie)
      if (cookies[SESSION_COOKIE] && oidcStore) {
        oidcStore.revokeSession(cookies[SESSION_COOKIE])
      }
      const clearSessionCookie = formatCookie(SESSION_COOKIE, "", {
        path: "/",
        maxAge: 0,
        secure: isRequestSecure(req, authConfig),
        sameSite: "Lax",
      })
      if (wantsHtml(req)) {
        sendRedirect(res, `${activeAuthPrefix}/status?signed_out=1`, {
          status: 303,
          cookies: [clearSessionCookie],
          authActive,
        })
        return
      }
      setSecurityHeaders(res, { authActive })
      const buf = Buffer.from(JSON.stringify({ ok: true }, null, 2) + "\n", "utf8")
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": buf.length,
        "Cache-Control": "no-store",
        "Set-Cookie": clearSessionCookie,
      })
      res.end(buf)
      return
    }

    if (authSub === "/status") {
      if (method !== "GET" && method !== "HEAD") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      const statusAuth = await authorizeRequest(req, authConfig, { sessionStore: oidcStore })
      const acceptJson =
        urlObj.searchParams.get("format") === "json" ||
        (/\bapplication\/json\b/i.test(String(req.headers.accept || "")) && !wantsHtml(req))
      if (acceptJson) {
        sendJson(
          res,
          200,
          {
            authenticated: Boolean(statusAuth.ok),
            mode: statusAuth.ok ? statusAuth.mode : (oidcEnabled ? "oidc" : "none"),
            email: statusAuth.email || null,
            displayName: statusAuth.displayName || null,
            role: statusAuth.role || null,
          },
          { headOnly, authActive }
        )
        return
      }
      const signedOut = urlObj.searchParams.get("signed_out") === "1"
      const html = statusAuth.ok && statusAuth.mode !== "tunnel-open"
        ? renderAuthStatusHtml({
            title: "Signed in",
            message: statusAuth.email || statusAuth.displayName || `Authenticated via ${statusAuth.mode}.`,
            statusKind: "ok",
            authenticated: true,
            email: statusAuth.email || null,
            displayName: statusAuth.displayName || null,
            showSignOut: statusAuth.mode === "oidc",
            actionHref: "/",
            actionLabel: "Open console",
            toolkitLinks: resolvedToolkitLinks,
            theme,
            mode: activeMode,
            designAssetsBase,
            specRoot: selfRoot,
          })
        : statusAuth.mode === "tunnel-open"
          ? renderAuthStatusHtml({
              title: "Local mode",
              message: "No authentication gate configured.",
              statusKind: "info",
              authenticated: false,
              actionHref: "/",
              actionLabel: "Open console",
              toolkitLinks: resolvedToolkitLinks,
              theme,
              mode: activeMode,
              designAssetsBase,
              specRoot: selfRoot,
            })
          : renderAuthStatusHtml({
              title: signedOut ? "Signed out" : "Sign in required",
              message: signedOut ? "Your session has been cleared." : "Authenticate to open the console.",
              statusKind: "info",
              authenticated: false,
              actionHref: oidcEnabled ? `${AUTH_ROUTE_PREFIX}/login` : "/",
              actionLabel: oidcEnabled ? "Sign in" : "Return home",
              toolkitLinks: resolvedToolkitLinks,
              theme,
              mode: activeMode,
              designAssetsBase,
              specRoot: selfRoot,
            })
      sendText(res, 200, html, "text/html; charset=utf-8", { headOnly, authActive })
      return
    }

    const auth = await authorizeRequest(req, authConfig, { sessionStore: oidcStore })
    if (!auth.ok) {
      if (oidcEnabled && auth.status === 401 && wantsBrowserLoginRedirect(req, pathname, method)) {
        const login = buildLoginRedirect({
          store: oidcStore,
          authConfig,
          req,
          returnTo: `${pathname}${urlObj.search || ""}`,
        })
        sendRedirect(res, login.location, { status: 302, cookies: login.cookies, authActive })
        return
      }
      if (oidcEnabled && auth.status === 403 && wantsHtml(req)) {
        sendText(
          res,
          403,
          renderAuthStatusHtml({
            title: "Access denied",
            message: auth.reason || "Account is not authorized for spec.",
            statusKind: "error",
            actionHref: `${AUTH_ROUTE_PREFIX}/status`,
            actionLabel: "Account status",
            toolkitLinks: resolvedToolkitLinks,
            theme,
            mode: activeMode,
            designAssetsBase,
            specRoot: selfRoot,
          }),
          "text/html; charset=utf-8",
          { headOnly, authActive }
        )
        return
      }
      setSecurityHeaders(res, { authActive })
      const headers = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
      if (auth.mode === "basic") headers["WWW-Authenticate"] = 'Basic realm="spec"'
      res.writeHead(auth.status || 401, headers)
      res.end(headOnly ? undefined : `${auth.reason || "Unauthorized"}\n`)
      return
    }

    // Redirect legacy /~/spec (and /%7E/spec/) URLs permanently to /~spec/
    if (pathname === "/~/spec" || pathname.startsWith("/~/spec/")) {
      const rest = pathname === "/~/spec" ? "/" : pathname.slice("/~/spec".length)
      const qs = urlObj.search || ""
      sendRedirect(res, `/~spec${rest}${qs}`, { status: 301, authActive })
      return
    }

    // Authenticated /~dash embed & feedback API proxy
    if (hasDashAdapter && (pathname === "/~dash" || pathname.startsWith("/~dash/"))) {
      const dashMw = await getDashMiddleware()
      if (dashMw && dashMw(req, res, () => false) !== false) return
    }

    if (wantsHtml(req) && auth?.ok && authActive) {
      auth.canFeedback = await resolveSpecCanFeedback(auth)
    }

    // Embedded self KB at /~spec and /~spec/* (identical to every other app's /~spec/)
    if (pathname === "/~spec" || pathname.startsWith("/~spec/")) {
      const activeSelf = activeProjects.find(p => p.slug === "spec") || selfProject
      if (wantsHtml(req) && auth?.ok && authActive) {
        auth.canProjectFeedback = await resolveProjectCanFeedback(auth, activeSelf)
      }
      const devPreviews = loadDevRoutesRegistry(devRoutesFile).get(activeSelf.slug) || []
      await getHandler(activeSelf, "/~spec", { centralMode: false, appHref: "/", handlerDesignBase: designAssetsBase })(req, res, {
        subPath: pathname === "/~spec" ? "" : pathname.slice("/~spec".length),
        auth,
        devPreviews,
        mode: activeMode,
      })
      return
    }

    // Root machine-readable /index.json and /context.json aliases (defaulting to self KB or ?project=<slug>)
    if (pathname === "/index.json" || pathname === "/context.json") {
      if (method !== "GET" && method !== "HEAD") {
        setSecurityHeaders(res, { authActive })
        res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      const reqSlug = String(urlObj.searchParams.get("project") || "").trim().toLowerCase()
      const targetProj = reqSlug
        ? activeProjects.find(p => p.slug === reqSlug)
        : (activeProjects.find(p => p.slug === "spec") || selfProject)
      if (!targetProj) {
        sendJson(res, 404, { ok: false, error: `Project "${reqSlug}" not found` }, { headOnly, authActive })
        return
      }
      await getHandler(targetProj, `/${targetProj.slug}`)(req, res, {
        subPath: pathname,
        auth,
        mode: activeMode,
      })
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
        renderBaseSpecHtml({ baseSpec, theme, auth, toolkitLinks: resolvedToolkitLinks, mode: activeMode, designAssetsBase, specRoot: selfRoot }),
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
      let repos = null
      try {
        repos = discoverRepos(scanDirs, activeProjects)
      } catch {
        repos = null
      }
      sendText(
        res,
        200,
        renderSetupHtml({ scanDirs, repos, toolsCatalog: listToolsCatalog(), theme, auth, toolkitLinks: resolvedToolkitLinks, mode: activeMode, designAssetsBase, specRoot: selfRoot }),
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
        renderFleetHtml({ projects: summaries, theme, cfStatus, auth, toolkitLinks: resolvedToolkitLinks, mode: activeMode, designAssetsBase, specRoot: selfRoot }),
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
        if (wantsHtml(req) && auth?.ok && authActive) {
          auth.canProjectFeedback = await resolveProjectCanFeedback(auth, proj)
        }
        const devPreviews = loadDevRoutesRegistry(devRoutesFile).get(proj.slug) || []
        await getHandler(proj, `/${slug}`)(req, res, { subPath: rest, auth, devPreviews, mode: activeMode })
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
      renderNotFoundHtml({ message: "The requested page was not found.", backHref: "/", toolkitLinks: resolvedToolkitLinks, theme, mode: activeMode, designAssetsBase, specRoot: selfRoot }),
      "text/html; charset=utf-8",
      { headOnly, authActive }
    )
  })
}

export function createDevSpecServer({
  rootDir = process.cwd(),
  basePath = "/~spec",
  baseSpecFile = resolveBaseSpecFile(),
  theme = null,
  specRoot = SPEC_ROOT,
} = {}) {
  const absRoot = path.resolve(rootDir)
  const bp = String(basePath || "/~spec").replace(/\/+$/, "")
  const project = normalizeProject({ repoRoot: absRoot }, { defaultRoot: absRoot })
  const resolvedTheme = theme || loadTheme(specRoot, { forceFallback: true })
  const allowFleetIcons = !isExcludedFromFleetIcons(project)
  const iconsReady = allowFleetIcons ? loadFleetIcons(specRoot, { repoRoot: absRoot }) : Promise.resolve(null)
  const handler = createProjectSpecHandler({
    project,
    basePath: bp,
    centralMode: false,
    theme: resolvedTheme,
    authActive: false,
    baseSpecFile,
    specRoot,
    designAssetsBase: null,
    dashBase: null,
    dashUrl: "",
  })

  return http.createServer(async (req, res) => {
    const method = req.method || "GET"
    const headOnly = method === "HEAD"
    const rawUrl = req.url || "/"
    const qIdx = rawUrl.indexOf("?")
    const rawPathOnly = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl
    const qs = qIdx >= 0 ? rawUrl.slice(qIdx) : ""
    if (/%(?:2e|2f|5c)/i.test(rawPathOnly) || rawPathOnly.includes("..") || rawPathOnly.includes("/.")) {
      sendText(res, 403, "Forbidden\n")
      return
    }
    const pathname = normalizeEncodedTilde(rawPathOnly)
    let urlObj = null
    try { urlObj = new URL(rawUrl, "http://127.0.0.1") } catch {}
    const activeMode = resolveIndiumMode(req, urlObj)
    if (bp !== "/~/spec" && (pathname === "/~/spec" || pathname.startsWith("/~/spec/"))) {
      const rest = pathname === "/~/spec" ? "/" : pathname.slice("/~/spec".length)
      setSecurityHeaders(res)
      res.writeHead(301, { Location: `${bp}${rest}${qs}` })
      res.end()
      return
    }
    if (pathname === "/health") {
      sendJson(res, 200, { ok: true, mode: "dev", slug: project.slug, basePath: `${bp}/` })
      return
    }
    if (pathname === "/favicon.svg") {
      if (method !== "GET" && method !== "HEAD") {
        setSecurityHeaders(res)
        res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
        res.end("Method Not Allowed\n")
        return
      }
      const fleetIcons = (await iconsReady) || null
      const favSlug = resolveProjectFaviconSlug(project, { centralMode: false, fleetIcons })
      const svg = favSlug ? fleetIcons.renderFleetFaviconSvg(favSlug, { mode: activeMode }) : ""
      sendSvgFavicon(req, res, svg, { headOnly, maxAge: 3600 })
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
    const handled = await handler(req, res, { mode: activeMode })
    if (!handled) {
      const fleetIcons = (await iconsReady) || null
      const favSlug = resolveProjectFaviconSlug(project, { centralMode: false, fleetIcons })
      const faviconHref = favSlug ? `${bp}/favicon.svg${activeMode === "light" ? "?mode=light" : ""}` : null
      sendText(
        res,
        404,
        renderNotFoundHtml({
          message: "Not found.",
          backHref: `${bp}/`,
          theme: resolvedTheme,
          mode: activeMode,
          designAssetsBase: null,
          faviconHref,
          project,
          allowFleetIcons,
          specRoot,
        }),
        "text/html; charset=utf-8"
      )
    }
  })
}
