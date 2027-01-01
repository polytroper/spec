import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { loadBaseSpec } from "../core/base_spec.mjs"
import { SPEC_ROOT, resolveBaseSpecFile } from "../core/env.mjs"
import {
  buildDocTree,
  buildKbIndex,
  createComment,
  readComments,
  renderKbDocument,
  renderLlmsTxt,
  safeAssetPath,
  safeDocPath,
  setCommentStatus,
} from "../core/kb.mjs"
import { DEFAULT_CONTEXT_MAX_BYTES, KB_SCHEMA_VERSION, resolveContext } from "../core/resolver.mjs"
import { sanitizeHttpUrl } from "../core/tools.mjs"
import {
  isExcludedFromFleetIcons,
  loadFleetIcons,
  loadTheme,
  resolveProjectFaviconSlug,
} from "../theme/palette.mjs"
import { renderKbHtml, renderNotFoundHtml } from "./render.mjs"

export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "SAMEORIGIN",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
}

export function setSecurityHeaders(res, { authActive = false } = {}) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(k, v)
  }
  if (authActive) {
    res.setHeader("Vary", "Authorization, Cookie, Cf-Access-Jwt-Assertion")
  }
}

export function sendText(res, status, body, contentType = "text/plain; charset=utf-8", { headOnly = false, authActive = false } = {}) {
  setSecurityHeaders(res, { authActive })
  const buf = Buffer.from(body, "utf8")
  res.writeHead(status, {
    "Content-Type": contentType,
    "Content-Length": buf.length,
    "Cache-Control": "no-store",
  })
  res.end(headOnly ? undefined : buf)
}

export function sendJson(res, status, obj, opts = {}) {
  sendText(res, status, JSON.stringify(obj, null, 2) + "\n", "application/json; charset=utf-8", opts)
}

export function sendSvgFavicon(req, res, svg, { headOnly = false, maxAge = 3600 } = {}) {
  setSecurityHeaders(res)
  if (!svg) {
    res.writeHead(204, { "Cache-Control": `public, max-age=${maxAge}` })
    res.end()
    return
  }
  const buf = Buffer.from(svg, "utf8")
  const etag = `"${crypto.createHash("sha256").update(buf).digest("hex").slice(0, 16)}"`
  const inm = String(req?.headers?.["if-none-match"] || "").trim()
  const matched =
    inm === "*" ||
    (inm &&
      inm
        .split(",")
        .map(t => t.trim().replace(/^W\//i, ""))
        .includes(etag))
  if (matched) {
    res.writeHead(304, {
      "Cache-Control": `public, max-age=${maxAge}`,
      ETag: etag,
    })
    res.end()
    return
  }
  res.writeHead(200, {
    "Content-Type": "image/svg+xml; charset=utf-8",
    "Content-Length": buf.length,
    "Cache-Control": `public, max-age=${maxAge}`,
    ETag: etag,
  })
  res.end(headOnly ? undefined : buf)
}

export function isSameOriginRequest(req) {
  const origin = req.headers.origin
  const referer = req.headers.referer
  const host = (req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().toLowerCase()
  if (!origin && !referer) {
    const sfs = String(req.headers["sec-fetch-site"] || "").toLowerCase()
    if (sfs === "cross-site") return false
    return true
  }
  const check = raw => {
    try {
      const u = new URL(raw)
      return !host || u.host.toLowerCase() === host
    } catch {
      return false
    }
  }
  if (origin && !check(origin)) return false
  if (!origin && referer && !check(referer)) return false
  return true
}

export function readJsonBody(req, { maxBytes = 65536 } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    req.on("data", chunk => {
      total += chunk.length
      if (total > maxBytes) {
        const err = new Error("Request body too large")
        err.status = 413
        reject(err)
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim()
      if (!raw) return resolve({})
      try {
        const parsed = JSON.parse(raw)
        resolve(parsed && typeof parsed === "object" ? parsed : {})
      } catch {
        const err = new Error("Invalid JSON body")
        err.status = 400
        reject(err)
      }
    })
    req.on("error", reject)
  })
}

export function normalizeEncodedTilde(rawPath) {
  return String(rawPath || "/").replace(/^\/%7e/i, "/~")
}

export function resolveIndiumMode(req, urlObj = null) {
  const qp = String(urlObj?.searchParams?.get("mode") || "").trim().toLowerCase()
  if (qp === "light" || qp === "dark" || qp === "auto") return qp
  const cookieHeader = String(req?.headers?.cookie || "")
  const m = /(?:^|;\s*)indium_mode=(light|dark|auto)(?:;|$)/i.exec(cookieHeader)
  if (m) return m[1].toLowerCase()
  return "dark"
}

export function resolveEmbeddedDesignBase(project, { centralMode = false, specRoot = SPEC_ROOT, designAssetsBase = undefined } = {}) {
  if (designAssetsBase !== undefined) {
    return designAssetsBase ? String(designAssetsBase).replace(/\/+$/, "") : null
  }
  if (centralMode) {
    return fs.existsSync(path.join(specRoot, "vendor/design/systems/indium/raw/system.css"))
      ? "/~design"
      : null
  }
  if (!project || project.ownership === "hackclub" || project.themePolicy === "project-custom" || project.slug === "manimator") {
    return null
  }
  const repoRoot = project.repoRoot ? path.resolve(project.repoRoot) : null
  if (!repoRoot) return null
  const designCfgPath = path.join(repoRoot, "design.config.json")
  const indiumCssPath = path.join(repoRoot, "vendor/design/systems/indium/raw/system.css")
  const adapterPath = path.join(repoRoot, "vendor/design/adapters/node.mjs")
  if (!fs.existsSync(designCfgPath) || !fs.existsSync(indiumCssPath) || !fs.existsSync(adapterPath)) {
    return null
  }
  try {
    const cfg = JSON.parse(fs.readFileSync(designCfgPath, "utf8"))
    const bp = String(cfg?.basePath || "/~design").trim().replace(/\/+$/, "")
    if (bp.startsWith("/") && !bp.startsWith("//")) return bp || "/~design"
  } catch {
    return null
  }
  return "/~design"
}

export function isDashEligibleProject(project) {
  if (!project) return false
  const slug = String(project.slug || "").trim().toLowerCase()
  return (
    slug !== "manimator" &&
    project.ownership !== "hackclub" &&
    project.themePolicy !== "project-custom"
  )
}

export function resolveEmbeddedDashBase(project, { centralMode = false, dashBase = undefined, dashUrl = "" } = {}) {
  if (!isDashEligibleProject(project)) return null
  if (dashBase !== undefined) {
    return dashBase ? String(dashBase).replace(/\/+$/, "") : null
  }
  if (centralMode) {
    return dashUrl ? "/~dash" : null
  }
  const repoRoot = project.repoRoot ? path.resolve(project.repoRoot) : null
  if (!repoRoot) return null
  const hasDashSignal =
    (Array.isArray(project.tools) && project.tools.includes("dash")) ||
    fs.existsSync(path.join(repoRoot, "dash.config.json"))
  const adapterPath = path.join(repoRoot, "vendor/dash/adapters/node.mjs")
  if (hasDashSignal && fs.existsSync(adapterPath)) {
    return "/~dash"
  }
  return null
}

function resolveDashTargetBaseUrl(dashUrl) {
  return sanitizeHttpUrl(dashUrl, { stripTrailingSlash: true })
}

export function createProjectSpecHandler({
  project,
  basePath = "/~spec",
  centralMode = false,
  appHref = "/",
  theme = null,
  authActive = false,
  baseSpecFile = resolveBaseSpecFile(),
  specRoot = SPEC_ROOT,
  toolkitLinks = [],
  designAssetsBase = undefined,
  dashBase = undefined,
  dashUrl = "",
  fetchDash = fetch,
} = {}) {
  const bp = String(basePath || "/~spec").replace(/\/+$/, "")
  const resolvedDesignBase = resolveEmbeddedDesignBase(project, { centralMode, specRoot, designAssetsBase })
  const effectiveDashUrl = isDashEligibleProject(project) ? resolveDashTargetBaseUrl(dashUrl) : null
  const resolvedDashBase = resolveEmbeddedDashBase(project, { centralMode, dashBase, dashUrl: effectiveDashUrl || "" })
  const dashHandoffEnabled = Boolean(effectiveDashUrl && isDashEligibleProject(project))
  const resolvedTheme = theme || loadTheme(specRoot, { forceFallback: !resolvedDesignBase })
  const allowFleetIcons = centralMode || !isExcludedFromFleetIcons(project)
  const repoRoot = project?.repoRoot || null
  const iconsReady = allowFleetIcons ? loadFleetIcons(specRoot, { repoRoot }) : Promise.resolve(null)

  return async function handleProjectRequest(req, res, { subPath = null, auth = null, devPreviews = [], mode = null } = {}) {
    const method = req.method || "GET"
    const headOnly = method === "HEAD"
    let urlObj
    try {
      urlObj = new URL(req.url || "/", "http://127.0.0.1")
    } catch {
      sendText(res, 400, "Bad Request\n", "text/plain; charset=utf-8", { headOnly, authActive })
      return true
    }

    const rawPathname = normalizeEncodedTilde(urlObj.pathname)
    let rel = subPath
    if (rel === null) {
      if (rawPathname === bp) {
        setSecurityHeaders(res, { authActive })
        res.writeHead(302, { Location: `${bp}/` })
        res.end()
        return true
      }
      if (!rawPathname.startsWith(`${bp}/`)) return false
      rel = rawPathname.slice(bp.length)
    } else if (rel === "") {
      setSecurityHeaders(res, { authActive })
      res.writeHead(302, { Location: `${bp}/` })
      res.end()
      return true
    }

    if (/%(?:2e|2f|5c)/i.test(rel) || rel.includes("..") || rel.includes("/.")) {
      sendText(res, 403, "Forbidden\n", "text/plain; charset=utf-8", { headOnly, authActive })
      return true
    }

    let decodedRel
    try {
      decodedRel = decodeURIComponent(rel)
    } catch {
      sendText(res, 400, "Bad Request\n", "text/plain; charset=utf-8", { headOnly, authActive })
      return true
    }

    // Comment mutation routes (POST only, same-origin CSRF checked)
    if (decodedRel === "/comments" && method === "POST") {
      if (!isSameOriginRequest(req)) {
        sendJson(res, 403, { error: "Cross-origin request rejected" }, { authActive })
        return true
      }
      try {
        const body = await readJsonBody(req)
        const entry = createComment(project, {
          path: body.path,
          anchor: body.anchor,
          heading: body.heading,
          quote: body.quote,
          prefix: body.prefix,
          suffix: body.suffix,
          selector: body.selector,
          body: body.body,
          author: auth?.email || null,
        })
        sendJson(res, 201, entry, { authActive })
      } catch (err) {
        sendJson(res, err?.status || 400, { error: err?.message || "Bad request" }, { authActive })
      }
      return true
    }

    // Role-split feedback handoff -> dash intake (personal repos with dash only)
    if (decodedRel === "/feedback" && method === "POST") {
      if (!dashHandoffEnabled || !effectiveDashUrl) {
        sendJson(res, 404, { ok: false, error: "Dash feedback intake is not configured for this project" }, { authActive })
        return true
      }
      if (!isSameOriginRequest(req)) {
        sendJson(res, 403, { ok: false, error: "Cross-origin request rejected" }, { authActive })
        return true
      }
      let body
      try {
        body = await readJsonBody(req)
      } catch (err) {
        sendJson(res, err?.status || 400, { ok: false, error: err?.message || "Invalid JSON body" }, { authActive })
        return true
      }
      const noteBody = String(body.body ?? body.note ?? "").trim().slice(0, 5000)
      if (!noteBody) {
        sendJson(res, 400, { ok: false, error: "Feedback body is required" }, { authActive })
        return true
      }
      const safeRel = safeDocPath(project.docsRoot, body.path) || String(body.path || "README.md").trim().slice(0, 240)
      const docFile = `${project.docsDir}/${safeRel}`
      const anchor = body.anchor ? String(body.anchor).trim().slice(0, 200) : null
      const heading = body.heading ? String(body.heading).trim().slice(0, 240) : null
      const rawQuote = body.quote ?? body.selector?.exact ?? ""
      const quote = rawQuote ? String(rawQuote).trim().slice(0, 2000) : ""
      const rawPrefix = body.prefix ?? body.selector?.prefix ?? ""
      const rawSuffix = body.suffix ?? body.selector?.suffix ?? ""
      const prefix = quote && rawPrefix ? String(rawPrefix).replace(/\s+/g, " ").slice(-64) : ""
      const suffix = quote && rawSuffix ? String(rawSuffix).replace(/\s+/g, " ").slice(0, 64) : ""
      const pageUrl = sanitizeHttpUrl(body.pageUrl || body.sourceUrl || "")
      const sourceRoute = String(body.sourceRoute || (pageUrl ? new URL(pageUrl).pathname : `${bp}/`)).trim().slice(0, 240)
      const sourceApp = centralMode ? "spec" : project.slug
      const selector = quote
        ? {
            type: "TextQuoteSelector",
            exact: quote,
            ...(prefix ? { prefix } : {}),
            ...(suffix ? { suffix } : {}),
          }
        : null
      const specContext = {
        docPath: docFile,
        anchor,
        heading,
        pageUrl,
        ...(selector ? { selector } : {}),
      }

      const fwdHeaders = {}
      if (typeof req.headers.cookie === "string" && req.headers.cookie) {
        fwdHeaders.cookie = req.headers.cookie
      }
      if (typeof req.headers.authorization === "string" && req.headers.authorization) {
        fwdHeaders.authorization = req.headers.authorization
      }
      if (typeof req.headers["x-forwarded-host"] === "string" && req.headers["x-forwarded-host"]) {
        fwdHeaders["x-forwarded-host"] = req.headers["x-forwarded-host"]
      } else if (typeof req.headers.host === "string" && req.headers.host) {
        fwdHeaders["x-forwarded-host"] = req.headers.host
      }
      fwdHeaders["x-dash-source-app"] = sourceApp

      let ctxRes
      let ctxData = null
      try {
        const ctxUrl = `${effectiveDashUrl}/api/widget/context?sourceApp=${encodeURIComponent(sourceApp)}&targetApp=${encodeURIComponent(project.slug)}`
        ctxRes = await fetchDash(ctxUrl, {
          method: "GET",
          headers: fwdHeaders,
          signal: AbortSignal.timeout(4000),
        })
        ctxData = await ctxRes.json().catch(() => null)
      } catch {
        sendJson(res, 502, { ok: false, error: "Dash service unreachable" }, { authActive })
        return true
      }
      if (!ctxRes.ok) {
        const st = ctxRes.status === 401 ? 401 : ctxRes.status === 403 ? 403 : 502
        sendJson(res, st, { ok: false, error: ctxData?.error || (st === 401 ? "Authentication required" : "Dash authorization check failed") }, { authActive })
        return true
      }
      if (!ctxData?.ok || (!ctxData.targetAuthorized && !ctxData.canFeedback)) {
        sendJson(res, 403, { ok: false, error: "Forbidden — not authorized to submit feedback for this app" }, { authActive })
        return true
      }

      const noteLines = [
        `Spec doc: ${docFile}${heading ? ` § ${heading}` : ""}${anchor ? ` (anchor: ${anchor})` : ""}`,
        ...(pageUrl ? [`Page: ${pageUrl}`] : []),
        ...(quote ? [`Quote: "${quote}"`] : []),
        ...(prefix ? [`Prefix: "${prefix}"`] : []),
        ...(suffix ? [`Suffix: "${suffix}"`] : []),
        "",
        noteBody,
      ]
      const dashOrigin = new URL(effectiveDashUrl).origin
      let fbRes
      let fbData = null
      try {
        fbRes = await fetchDash(`${effectiveDashUrl}/api/feedback`, {
          method: "POST",
          headers: {
            ...fwdHeaders,
            "Content-Type": "application/json",
            Origin: dashOrigin,
            ...(ctxData.csrfToken ? { "X-CSRF-Token": ctxData.csrfToken } : {}),
          },
          body: JSON.stringify({
            sourceApp,
            targetApp: project.slug,
            sourceUrl: pageUrl,
            sourceRoute,
            title: `Spec feedback: ${docFile}`.slice(0, 120),
            note: noteLines.join("\n"),
            category: "copy",
            annotations: quote
              ? [{ kind: "element", selector: anchor || docFile, tag: "quote", text: quote.slice(0, 240), note: noteBody.slice(0, 400), rect: { x: 0, y: 0, width: 0, height: 0 }, viewport: { width: 0, height: 0 } }]
              : [],
            specContext,
          }),
          signal: AbortSignal.timeout(8000),
        })
        fbData = await fbRes.json().catch(() => null)
      } catch {
        sendJson(res, 502, { ok: false, error: "Dash feedback intake unreachable" }, { authActive })
        return true
      }
      if (!fbRes.ok) {
        sendJson(res, fbRes.status >= 400 && fbRes.status < 600 ? fbRes.status : 502, { ok: false, error: fbData?.error || "Dash feedback intake rejected request" }, { authActive })
        return true
      }
      const dashItem = fbData?.item || {}
      const itemStatus = dashItem.status || "pending_approval"
      sendJson(
        res,
        201,
        {
          ok: true,
          handoff: "dash",
          targetApp: project.slug,
          status: itemStatus,
          awaitingApproval: itemStatus === "pending_approval",
          item: dashItem,
          specContext,
        },
        { authActive }
      )
      return true
    }

    const statusMatch = /^\/comments\/([a-f0-9]+)\/(resolve|reopen)$/i.exec(decodedRel)
    if (statusMatch && method === "POST") {
      if (!isSameOriginRequest(req)) {
        sendJson(res, 403, { error: "Cross-origin request rejected" }, { authActive })
        return true
      }
      const nextStatus = statusMatch[2].toLowerCase() === "resolve" ? "resolved" : "open"
      const updated = setCommentStatus(project, statusMatch[1], nextStatus)
      if (!updated) {
        sendJson(res, 404, { error: "Comment not found" }, { authActive })
      } else {
        sendJson(res, 200, updated, { authActive })
      }
      return true
    }

    if (method !== "GET" && method !== "HEAD") {
      setSecurityHeaders(res, { authActive })
      res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" })
      res.end("Method Not Allowed\n")
      return true
    }

    if (decodedRel === "/favicon.svg") {
      const fleetIcons = (await iconsReady) || null
      const activeMode = mode || resolveIndiumMode(req, urlObj)
      const favSlug = resolveProjectFaviconSlug(project, { centralMode, fleetIcons })
      const svg = favSlug ? fleetIcons.renderFleetFaviconSvg(favSlug, { mode: activeMode }) : ""
      sendSvgFavicon(req, res, svg, { headOnly, maxAge: 3600 })
      return true
    }
    if (decodedRel === "/favicon.ico") {
      setSecurityHeaders(res, { authActive })
      res.writeHead(204, { "Cache-Control": "public, max-age=86400" })
      res.end()
      return true
    }

    // AI-first metadata endpoints
    if (decodedRel === "/base.md" || decodedRel === "/base/raw") {
      const baseSpec = loadBaseSpec({ baseSpecFile, specRoot })
      sendText(res, 200, baseSpec.markdown, "text/markdown; charset=utf-8", { headOnly, authActive })
      return true
    }
    if (decodedRel === "/index.json") {
      sendJson(res, 200, buildKbIndex(project, { basePath: bp, centralMode }), { headOnly, authActive })
      return true
    }
    if (decodedRel === "/context.json") {
      const files = urlObj.searchParams.getAll("file").filter(Boolean)
      const routes = urlObj.searchParams.getAll("route").filter(Boolean)
      const base = urlObj.searchParams.get("base") || null
      const head = urlObj.searchParams.get("head") || "HEAD"
      const rawMaxBytes = urlObj.searchParams.get("maxBytes") || urlObj.searchParams.get("max_bytes")
      const maxBytes = rawMaxBytes !== null && rawMaxBytes !== "" ? Number(rawMaxBytes) : DEFAULT_CONTEXT_MAX_BYTES
      const redactComments = Boolean(
        project.ownership === "hackclub" ||
        project.themePolicy === "project-custom" ||
        !authActive
      )
      try {
        const bundle = resolveContext(project, {
          files,
          routes,
          base,
          head,
          maxBytes,
          basePath: bp,
          baseSpecFile,
          specRoot,
          redactComments,
        })
        sendJson(res, 200, bundle, { headOnly, authActive })
      } catch (err) {
        const status = err?.status || (err?.exitCode === 2 ? 400 : 400)
        sendJson(res, status, { ok: false, schemaVersion: KB_SCHEMA_VERSION, error: err?.message || "Bad context query" }, { headOnly, authActive })
      }
      return true
    }
    if (decodedRel === "/llms.txt") {
      sendText(res, 200, renderLlmsTxt(project, { basePath: bp, centralMode }), "text/plain; charset=utf-8", { headOnly, authActive })
      return true
    }
    if (decodedRel === "/comments" || decodedRel === "/comments.json") {
      const pathFilter = urlObj.searchParams.get("path") || null
      const statusFilter = urlObj.searchParams.get("status") || null
      sendJson(res, 200, readComments(project, { path: pathFilter, status: statusFilter }), { headOnly, authActive })
      return true
    }

    // Raw markdown endpoint
    if (decodedRel.startsWith("/raw/")) {
      const target = safeDocPath(project.docsRoot, decodedRel.slice("/raw/".length))
      if (!target) {
        sendText(res, 404, "Not found\n", "text/plain; charset=utf-8", { headOnly, authActive })
        return true
      }
      const raw = fs.readFileSync(`${project.docsRoot}/${target}`, "utf8")
      sendText(res, 200, raw, "text/markdown; charset=utf-8", { headOnly, authActive })
      return true
    }

    // Inline image asset endpoint
    if (decodedRel.startsWith("/asset/")) {
      const asset = safeAssetPath(project.docsRoot, decodedRel.slice("/asset/".length))
      if (!asset) {
        sendText(res, 404, "Not found\n", "text/plain; charset=utf-8", { headOnly, authActive })
        return true
      }
      setSecurityHeaders(res, { authActive })
      res.writeHead(200, {
        "Content-Type": asset.contentType,
        "Content-Length": asset.size,
        "Cache-Control": "no-store",
      })
      if (headOnly) {
        res.end()
      } else {
        fs.createReadStream(asset.absPath).on("error", () => res.destroy()).pipe(res)
      }
      return true
    }

    const fleetIcons = (await iconsReady) || null
    const activeMode = mode || resolveIndiumMode(req, urlObj)
    const favSlug = resolveProjectFaviconSlug(project, { centralMode, fleetIcons })
    const faviconHref = centralMode
      ? undefined
      : (favSlug ? `${bp}/favicon.svg${activeMode === "light" ? "?mode=light" : ""}` : null)
    const tree = buildDocTree(project)
    if (decodedRel === "/") {
      const landing = safeDocPath(project.docsRoot, "README.md") || tree.allDocs[0] || null
      const doc = landing ? renderKbDocument(project, landing, { basePath: bp }) : null
      sendText(
        res,
        200,
        renderKbHtml({
          project,
          tree,
          doc,
          basePath: bp,
          centralMode,
          appHref,
          theme: resolvedTheme,
          devPreviews,
          auth,
          toolkitLinks,
          mode: activeMode,
          designAssetsBase: resolvedDesignBase,
          dashBase: resolvedDashBase,
          dashHandoffEnabled,
          authActive,
          faviconHref,
          specRoot,
        }),
        "text/html; charset=utf-8",
        { headOnly, authActive }
      )
      return true
    }

    const requested = decodedRel.replace(/^\/+/, "")
    const doc = renderKbDocument(project, requested, { basePath: bp })
    if (!doc) {
      sendText(
        res,
        404,
        renderNotFoundHtml({
          message: "No such document in this knowledgebase.",
          backHref: `${bp}/`,
          toolkitLinks: centralMode ? toolkitLinks : [],
          theme: resolvedTheme,
          mode: activeMode,
          designAssetsBase: resolvedDesignBase,
          faviconHref,
          project,
          allowFleetIcons,
          specRoot,
        }),
        "text/html; charset=utf-8",
        { headOnly, authActive }
      )
      return true
    }

    sendText(
      res,
      200,
      renderKbHtml({
        project,
        tree,
        doc,
        basePath: bp,
        centralMode,
        appHref,
        theme: resolvedTheme,
        devPreviews,
        auth,
        toolkitLinks,
        mode: activeMode,
        designAssetsBase: resolvedDesignBase,
        dashBase: resolvedDashBase,
        dashHandoffEnabled,
        authActive,
        faviconHref,
        specRoot,
      }),
      "text/html; charset=utf-8",
      { headOnly, authActive }
    )
    return true
  }
}
