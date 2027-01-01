import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import {
  DEFAULT_SESSION_TTL_SEC,
  SESSION_COOKIE,
  isUserAuthorizedForApp,
  parseCookies,
} from "./oidc.mjs"

const JWKS_TTL_MS = 15 * 60 * 1000
const jwksCache = new Map()

function base64UrlDecode(str) {
  const padded = String(str || "").replace(/-/g, "+").replace(/_/g, "/")
  const padLen = (4 - (padded.length % 4)) % 4
  return Buffer.from(padded + "=".repeat(padLen), "base64")
}

export function normalizeTeamDomain(raw) {
  if (!raw) return ""
  const s = String(raw).trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "")
  if (!s) return ""
  return s.includes(".") ? s : `${s}.cloudflareaccess.com`
}

/**
 * Extracts Cloudflare proxy & Access headers from an incoming HTTP request.
 * NOTE: `cf-access-authenticated-user-email` is strictly informational and NEVER
 * trusted for authorization without cryptographic verification of the Access JWT.
 */
export function extractCloudflareContext(req, { trustProxy = false } = {}) {
  const h = req?.headers || {}
  const cookies = parseCookies(h.cookie)
  const jwt =
    (typeof h["cf-access-jwt-assertion"] === "string" && h["cf-access-jwt-assertion"].trim()) ||
    cookies.CF_Authorization ||
    null

  const cfRay = typeof h["cf-ray"] === "string" ? h["cf-ray"] : null
  const cfCountry = typeof h["cf-ipcountry"] === "string" ? h["cf-ipcountry"] : null
  const clientIp =
    trustProxy && typeof h["cf-connecting-ip"] === "string"
      ? h["cf-connecting-ip"].trim()
      : req?.socket?.remoteAddress || null

  const forwardedProto =
    trustProxy && typeof h["x-forwarded-proto"] === "string"
      ? h["x-forwarded-proto"].split(",")[0].trim()
      : null
  const forwardedHost =
    trustProxy && typeof h["x-forwarded-host"] === "string"
      ? h["x-forwarded-host"].split(",")[0].trim()
      : h.host || null

  return {
    proxiedByCloudflare: Boolean(cfRay),
    cfRay,
    cfCountry,
    clientIp,
    forwardedProto,
    forwardedHost,
    hasAccessJwt: Boolean(jwt),
    accessJwt: jwt,
  }
}

async function defaultFetchJwks(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`JWKS fetch failed with HTTP ${res.status}`)
  return res.json()
}

async function getJwksKeys(teamDomain, { fetchJwks = defaultFetchJwks, forceRefresh = false } = {}) {
  const url = `https://${teamDomain}/cdn-cgi/access/certs`
  const cached = jwksCache.get(url)
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < JWKS_TTL_MS) {
    return cached.keys
  }
  const data = await fetchJwks(url)
  const keys = Array.isArray(data?.keys) ? data.keys : []
  jwksCache.set(url, { keys, fetchedAt: Date.now() })
  return keys
}

export function clearJwksCache() {
  jwksCache.clear()
}

function jwkMatchesAlg(jwk, alg) {
  if (!jwk) return false
  if (jwk.alg && jwk.alg !== alg) return false
  if (alg === "RS256") return jwk.kty === "RSA"
  if (alg === "ES256") return jwk.kty === "EC" && (!jwk.crv || jwk.crv === "P-256")
  return false
}

function verifySignature(alg, signingInput, signature, jwk) {
  const pubKey = crypto.createPublicKey({ key: jwk, format: "jwk" })
  if (alg === "RS256") {
    return crypto.verify("RSA-SHA256", Buffer.from(signingInput, "utf8"), pubKey, signature)
  }
  if (alg === "ES256") {
    return crypto.verify(
      "sha256",
      Buffer.from(signingInput, "utf8"),
      { key: pubKey, dsaEncoding: "ieee-p1363" },
      signature
    )
  }
  return false
}

export async function verifyCloudflareAccessJwt(
  token,
  {
    teamDomain,
    audience,
    allowedEmails = [],
    fetchJwks = defaultFetchJwks,
    nowSec = Math.floor(Date.now() / 1000),
  } = {}
) {
  if (!token || typeof token !== "string") {
    return { ok: false, reason: "Missing Cloudflare Access JWT" }
  }
  const domain = normalizeTeamDomain(teamDomain)
  if (!domain || !audience) {
    return { ok: false, reason: "Cloudflare Access teamDomain and audience are required" }
  }
  const parts = token.split(".")
  if (parts.length !== 3) {
    return { ok: false, reason: "Malformed JWT structure" }
  }

  let header
  let payload
  let signature
  try {
    header = JSON.parse(base64UrlDecode(parts[0]).toString("utf8"))
    payload = JSON.parse(base64UrlDecode(parts[1]).toString("utf8"))
    signature = base64UrlDecode(parts[2])
  } catch {
    return { ok: false, reason: "Malformed JWT encoding" }
  }

  const alg = header?.alg
  if (alg !== "RS256" && alg !== "ES256") {
    return { ok: false, reason: `Unsupported JWT algorithm: ${alg}` }
  }

  let keys
  try {
    keys = await getJwksKeys(domain, { fetchJwks })
  } catch (err) {
    return { ok: false, reason: `Unable to load Cloudflare JWKS: ${err?.message || err}` }
  }

  let key = keys.find(k => (!header.kid || k.kid === header.kid) && jwkMatchesAlg(k, alg))
  if (!key) {
    try {
      keys = await getJwksKeys(domain, { fetchJwks, forceRefresh: true })
    } catch (err) {
      return { ok: false, reason: `Unable to refresh Cloudflare JWKS: ${err?.message || err}` }
    }
    key = keys.find(k => (!header.kid || k.kid === header.kid) && jwkMatchesAlg(k, alg))
  }
  if (!key) {
    return { ok: false, reason: "No matching signing key found in Cloudflare JWKS" }
  }

  const signingInput = `${parts[0]}.${parts[1]}`
  let validSig = false
  try {
    validSig = verifySignature(alg, signingInput, signature, key)
  } catch {
    validSig = false
  }
  if (!validSig) {
    return { ok: false, reason: "Invalid JWT signature" }
  }

  const expectedIss = `https://${domain}`
  if (payload?.iss !== expectedIss) {
    return { ok: false, reason: `Invalid JWT issuer: ${payload?.iss}` }
  }

  const auds = Array.isArray(payload?.aud) ? payload.aud : [payload?.aud]
  if (!auds.includes(audience)) {
    return { ok: false, reason: "JWT audience mismatch" }
  }

  const skew = 30
  if (typeof payload?.exp !== "number" || payload.exp <= nowSec - skew) {
    return { ok: false, reason: "JWT expired" }
  }
  if (typeof payload?.nbf === "number" && payload.nbf > nowSec + skew) {
    return { ok: false, reason: "JWT not yet valid" }
  }

  const email = typeof payload?.email === "string" ? payload.email.toLowerCase() : null
  const allow = (allowedEmails || []).map(e => String(e).trim().toLowerCase()).filter(Boolean)
  if (allow.length > 0 && (!email || !allow.includes(email))) {
    return { ok: false, reason: "Authenticated email is not in allowlist", status: 403 }
  }

  return { ok: true, email, subject: payload?.sub || null, issuer: expectedIss }
}

export function verifyBasicAuth(authHeader, expected) {
  if (!expected) return true
  if (typeof authHeader !== "string" || !authHeader.startsWith("Basic ")) return false
  let decoded = ""
  try {
    decoded = Buffer.from(authHeader.slice(6).trim(), "base64").toString("utf8")
  } catch {
    return false
  }
  const a = Buffer.from(decoded, "utf8")
  const b = Buffer.from(expected, "utf8")
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

export function loadAuthConfigFromEnv(env = process.env) {
  const teamDomain = normalizeTeamDomain(env.SPEC_CF_ACCESS_TEAM_DOMAIN || "")
  const audience = String(env.SPEC_CF_ACCESS_AUD || "").trim()
  const emailParts = [env.SPEC_ALLOWED_EMAILS || "", env.SPEC_CF_ACCESS_EMAILS || ""]
    .join(",")
    .split(",")
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)
  const allowedEmails = [...new Set(emailParts)]
  const basicAuth = String(env.SPEC_AUTH || "").trim()
  const authUrl = String(env.SPEC_AUTH_URL || env.AUTH_URL || "").trim().replace(/\/+$/, "")
  const authPublicUrl = String(env.SPEC_AUTH_PUBLIC_URL || env.AUTH_PUBLIC_URL || authUrl || "")
    .trim()
    .replace(/\/+$/, "")
  const dashUrl = String(env.SPEC_DASH_URL || env.DASH_URL || "").trim().replace(/\/+$/, "")
  const publicUrl = String(env.SPEC_PUBLIC_URL || "").trim().replace(/\/+$/, "")
  const oidcClientId = String(env.SPEC_OIDC_CLIENT_ID || "").trim()
  const oidcClientSecret = String(env.SPEC_OIDC_CLIENT_SECRET || "").trim()
  const sessionsFile = String(env.SPEC_SESSIONS_FILE || "").trim()
    ? path.resolve(String(env.SPEC_SESSIONS_FILE).trim())
    : ""
  const parsedTtl = Number(env.SPEC_SESSION_TTL_SEC)
  const sessionTtlSec = Number.isFinite(parsedTtl) && parsedTtl > 0 ? Math.floor(parsedTtl) : DEFAULT_SESSION_TTL_SEC
  const secureCookies = env.SPEC_SECURE_COOKIES === "1" || env.SPEC_SECURE_COOKIES === "true"
  const trustProxy =
    env.SPEC_TRUST_PROXY === "1" ||
    env.SPEC_TRUST_PROXY === "true" ||
    env.SPEC_TRUST_CLOUDFLARE === "1" ||
    env.SPEC_TRUST_CLOUDFLARE === "true"
  return {
    teamDomain,
    audience,
    allowedEmails,
    basicAuth,
    authUrl,
    authPublicUrl,
    dashUrl,
    publicUrl,
    oidcClientId,
    oidcClientSecret,
    sessionsFile,
    sessionTtlSec,
    secureCookies,
    trustProxy,
  }
}

export async function authorizeRequest(req, authConfig = {}, { sessionStore = null } = {}) {
  const {
    teamDomain = "",
    audience = "",
    allowedEmails = [],
    basicAuth = "",
    authUrl = "",
    publicUrl = "",
    oidcClientId = "",
    trustProxy = false,
    fetchJwks = defaultFetchJwks,
    fetchAuth = fetch,
    nowSec = Math.floor(Date.now() / 1000),
  } = authConfig || {}

  const h = req?.headers || {}
  const cookies = parseCookies(h.cookie)
  const cf = extractCloudflareContext(req, { trustProxy })

  // 1. Local persisted OIDC session cookie (spec_sid).
  if (sessionStore && cookies[SESSION_COOKIE]) {
    const sess = sessionStore.lookupSession(cookies[SESSION_COOKIE])
    if (sess) {
      if (!isUserAuthorizedForApp(sess, { publicUrl, allowedEmails, appSlug: "spec" })) {
        return {
          ok: false,
          mode: "oidc",
          status: 403,
          email: sess.email || null,
          displayName: sess.displayName || null,
          role: sess.role || null,
          cf,
          reason: "Account is not authorized for spec",
        }
      }
      return {
        ok: true,
        mode: "oidc",
        status: 200,
        userId: sess.userId || null,
        email: sess.email || null,
        displayName: sess.displayName || null,
        role: sess.role || null,
        cf,
        reason: null,
      }
    }
  }

  // 2. Delegated verification via auth (/api/origin/verify).
  if (authUrl) {
    const hasPeerCred = Boolean(
      cookies.auth_sid ||
      (typeof h.authorization === "string" && h.authorization.startsWith("Bearer ")) ||
      (typeof h["cf-access-jwt-assertion"] === "string" && h["cf-access-jwt-assertion"].trim())
    )
    if (oidcClientId && !hasPeerCred) {
      return {
        ok: false,
        mode: "oidc",
        status: 401,
        email: null,
        cf,
        reason: "Authentication required",
      }
    }

    const forwardHeaders = {}
    for (const k of ["cookie", "authorization", "cf-access-jwt-assertion", "host", "x-forwarded-proto", "x-forwarded-host"]) {
      if (typeof h[k] === "string" && h[k]) forwardHeaders[k] = h[k]
    }
    let originHost = ""
    if (publicUrl) {
      try { originHost = new URL(publicUrl).hostname } catch {}
    }
    if (!originHost && cf.forwardedHost) {
      const bare = cf.forwardedHost.split(":")[0].toLowerCase()
      if (bare && bare !== "127.0.0.1" && bare !== "localhost") originHost = bare
    }
    try {
      const verifyRes = await fetchAuth(`${authUrl.replace(/\/+$/, "")}/api/origin/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          headers: forwardHeaders,
          audience: audience || undefined,
          hostname: originHost || undefined,
          app: "spec",
        }),
        signal: AbortSignal.timeout(2500),
      })
      const data = await verifyRes.json().catch(() => null)
      if (verifyRes.ok && data?.ok) {
        const allow = (allowedEmails || []).map(e => String(e).trim().toLowerCase()).filter(Boolean)
        const email = data.email ? String(data.email).toLowerCase() : null
        if (allow.length > 0 && (!email || !allow.includes(email))) {
          return {
            ok: false,
            mode: oidcClientId ? "oidc" : (data.method || "auth"),
            status: 403,
            email,
            cf,
            reason: "Authenticated email is not in allowlist",
          }
        }
        return {
          ok: true,
          mode: data.method || "auth",
          status: 200,
          userId: data.userId || null,
          email,
          displayName: data.displayName || null,
          role: data.role || null,
          cf,
          reason: null,
        }
      }
      if (verifyRes.status === 401 || verifyRes.status === 403) {
        return {
          ok: false,
          mode: oidcClientId ? "oidc" : "auth",
          status: verifyRes.status,
          email: null,
          cf,
          reason: data?.error || "Authentication required",
        }
      }
      // Fall through only on 5xx if local CF Access verification is configured.
    } catch {
      // Fall through to local CF Access JWT verification if configured, else fail closed.
    }
    if (!(teamDomain && audience)) {
      return {
        ok: false,
        mode: oidcClientId ? "oidc" : "auth",
        status: 401,
        email: null,
        cf,
        reason: "Auth service unavailable",
      }
    }
  }

  if (teamDomain && audience) {
    if (!cf.accessJwt) {
      return {
        ok: false,
        mode: "cf-access",
        status: 401,
        email: null,
        cf,
        reason: "Cloudflare Access JWT required",
      }
    }
    const res = await verifyCloudflareAccessJwt(cf.accessJwt, {
      teamDomain,
      audience,
      allowedEmails,
      fetchJwks,
      nowSec,
    })
    return {
      ok: res.ok,
      mode: "cf-access",
      status: res.ok ? 200 : (res.status || 401),
      email: res.email || null,
      cf,
      reason: res.reason || null,
    }
  }

  if (basicAuth) {
    const ok = verifyBasicAuth(req?.headers?.authorization, basicAuth)
    return {
      ok,
      mode: "basic",
      status: ok ? 200 : 401,
      email: null,
      cf,
      reason: ok ? null : "Basic authentication required",
    }
  }

  return {
    ok: true,
    mode: "tunnel-open",
    status: 200,
    email: null,
    cf,
    reason: null,
  }
}

export function inspectCloudflareTunnelStatus(authConfig = loadAuthConfigFromEnv()) {
  const configPath = "/etc/cloudflared/config.yml"
  const hostnames = []
  let configReadable = false
  try {
    if (fs.existsSync(configPath)) {
      const txt = fs.readFileSync(configPath, "utf8")
      configReadable = true
      for (const m of txt.matchAll(/^\s*-\s*hostname:\s*(\S+)/gm)) {
        hostnames.push(m[1])
      }
    }
  } catch {
    configReadable = false
  }
  const oidcEnabled = Boolean(authConfig.oidcClientId && authConfig.authUrl)
  const accessEnabled = Boolean(authConfig.teamDomain && authConfig.audience)
  const basicAuthEnabled = Boolean(authConfig.basicAuth)
  const authUrlEnabled = Boolean(authConfig.authUrl)
  const authMode = oidcEnabled ? "oidc" : authUrlEnabled ? "auth" : accessEnabled ? "cf-access" : basicAuthEnabled ? "basic" : "tunnel-open"
  return {
    authMode,
    oidcEnabled,
    authUrlEnabled,
    accessEnabled,
    teamDomain: authConfig.teamDomain || null,
    allowedEmailsCount: (authConfig.allowedEmails || []).length,
    basicAuthEnabled,
    trustProxy: Boolean(authConfig.trustProxy),
    tunnelConfigReadable: configReadable,
    hostnames,
  }
}
