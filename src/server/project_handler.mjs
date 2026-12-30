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
} = {}) {
  const bp = String(basePath || "/~spec").replace(/\/+$/, "")
  const resolvedDesignBase = resolveEmbeddedDesignBase(project, { centralMode, specRoot, designAssetsBase })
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
          body: body.body,
          author: auth?.email || null,
        })
        sendJson(res, 201, entry, { authActive })
      } catch (err) {
        sendJson(res, err?.status || 400, { error: err?.message || "Bad request" }, { authActive })
      }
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
        faviconHref,
        specRoot,
      }),
      "text/html; charset=utf-8",
      { headOnly, authActive }
    )
    return true
  }
}
