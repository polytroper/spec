import crypto from "node:crypto"
import { atomicWriteJson, safeReadJson } from "./env.mjs"

export const SESSION_COOKIE = "spec_sid"
export const OIDC_COOKIE = "spec_oidc"
export const AUTH_ROUTE_PREFIX = "/~auth"
export const LEGACY_AUTH_ROUTE_PREFIX = "/__auth"
export const DEFAULT_SESSION_TTL_SEC = 30 * 24 * 60 * 60
export const OIDC_STATE_TTL_SEC = 300
export const MAX_PENDING_OIDC_STATES = 500

const JWKS_TTL_MS = 5 * 60 * 1000
const oidcJwksCache = new Map()

function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value || ""), "utf8").digest("hex")
}

function sha256Base64Url(value) {
  return crypto.createHash("sha256").update(String(value || ""), "utf8").digest("base64url")
}

function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString("base64url")
}

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8")
  const bufB = Buffer.from(String(b || ""), "utf8")
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

function decodeJwtPart(b64u) {
  return JSON.parse(Buffer.from(String(b64u || ""), "base64url").toString("utf8"))
}

export function clearOidcJwksCache() {
  oidcJwksCache.clear()
}

export function parseCookies(cookieHeader) {
  const out = {}
  if (typeof cookieHeader !== "string" || !cookieHeader) return out
  for (const pair of cookieHeader.split(";")) {
    const idx = pair.indexOf("=")
    if (idx === -1) continue
    const k = pair.slice(0, idx).trim()
    const v = pair.slice(idx + 1).trim()
    if (!k) continue
    try {
      out[k] = decodeURIComponent(v)
    } catch {
      out[k] = v
    }
  }
  return out
}

export function isRequestSecure(req, authConfig = {}) {
  if (authConfig?.secureCookies) return true
  if (!authConfig?.trustProxy) return false
  const proto = String(req?.headers?.["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase()
  return proto === "https"
}

export function formatCookie(name, value, { path = "/", maxAge = 0, secure = false, sameSite = "Lax" } = {}) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${path}`,
    `Max-Age=${maxAge}`,
    "HttpOnly",
    `SameSite=${sameSite}`,
  ]
  if (secure) parts.push("Secure")
  return parts.join("; ")
}

export function sanitizeLocalReturnPath(raw, fallback = "/") {
  const s = String(raw || "").trim()
  if (!s || !s.startsWith("/") || s.startsWith("//") || s.startsWith("/\\")) return fallback
  if (/[\x00-\x1f\x7f\\]/.test(s)) return fallback
  let parsed
  try {
    parsed = new URL(s, "http://127.0.0.1")
  } catch {
    return fallback
  }
  if (parsed.origin !== "http://127.0.0.1") return fallback
  const normPath = parsed.pathname.replace(/^\/%7e/i, "/~")
  if (
    normPath === AUTH_ROUTE_PREFIX ||
    normPath.startsWith(`${AUTH_ROUTE_PREFIX}/`) ||
    normPath === LEGACY_AUTH_ROUTE_PREFIX ||
    normPath.startsWith(`${LEGACY_AUTH_ROUTE_PREFIX}/`)
  ) {
    return fallback
  }
  return `${parsed.pathname}${parsed.search}`
}

export function resolveRequestOrigin(req, authConfig = {}) {
  const rawHostHeader = String(
    (authConfig?.trustProxy && req?.headers?.["x-forwarded-host"]) || req?.headers?.host || ""
  )
    .split(",")[0]
    .trim()
  const hostOnly = (rawHostHeader.startsWith("[")
    ? rawHostHeader.slice(0, rawHostHeader.indexOf("]") + 1)
    : rawHostHeader.split(":")[0]
  ).toLowerCase()

  if (rawHostHeader && (hostOnly === "127.0.0.1" || hostOnly === "localhost" || hostOnly === "[::1]")) {
    return `http://${rawHostHeader}`
  }
  if (authConfig?.publicUrl) {
    return String(authConfig.publicUrl).replace(/\/+$/, "")
  }
  return `${isRequestSecure(req, authConfig) ? "https" : "http"}://${rawHostHeader || "127.0.0.1"}`
}

export function roleFromGroups(groups) {
  const list = Array.isArray(groups) ? groups.map(g => String(g || "").trim().toLowerCase()) : []
  if (list.includes("owner") || list.includes("admin")) return "owner"
  if (list.includes("inviter")) return "inviter"
  return "member"
}

export function isUserAuthorizedForApp(
  { role = "member", allowedApps = [], email = null } = {},
  { publicUrl = "", allowedEmails = [], appSlug = "spec" } = {}
) {
  const allow = (Array.isArray(allowedEmails) ? allowedEmails : [])
    .map(e => String(e || "").trim().toLowerCase())
    .filter(Boolean)
  if (allow.length > 0) {
    const cleanEmail = email ? String(email).trim().toLowerCase() : ""
    if (!cleanEmail || !allow.includes(cleanEmail)) return false
  }

  if (String(role || "").trim().toLowerCase() === "owner") return true

  const apps = new Set(
    (Array.isArray(allowedApps) ? allowedApps : [])
      .map(a => String(a || "").trim().toLowerCase())
      .filter(Boolean)
  )
  if (apps.has("*")) return true
  if (appSlug && apps.has(String(appSlug).trim().toLowerCase())) return true

  if (publicUrl) {
    try {
      const host = new URL(publicUrl).hostname.toLowerCase()
      if (host && apps.has(host)) return true
      const firstLabel = host.split(".")[0]
      if (firstLabel && apps.has(firstLabel)) return true
    } catch {
      // Ignore invalid publicUrl
    }
  }
  return false
}

export function createOidcSessionStore({
  sessionsFile = null,
  maxStates = MAX_PENDING_OIDC_STATES,
  nowSecFn = () => Math.floor(Date.now() / 1000),
} = {}) {
  const states = new Map()
  const sessions = new Map()

  const pruneStates = now => {
    for (const [k, v] of states.entries()) {
      if (!v || v.expiresAt <= now) states.delete(k)
    }
  }

  const pruneSessions = now => {
    let changed = false
    for (const [k, v] of sessions.entries()) {
      if (!v || v.expiresAt <= now) {
        sessions.delete(k)
        changed = true
      }
    }
    return changed
  }

  const loadPersisted = () => {
    if (!sessionsFile) return
    const data = safeReadJson(sessionsFile, null)
    const list = Array.isArray(data?.sessions) ? data.sessions : []
    const now = nowSecFn()
    for (const row of list) {
      if (!row || typeof row.tokenHash !== "string" || !row.tokenHash) continue
      if (typeof row.expiresAt !== "number" || row.expiresAt <= now) continue
      sessions.set(row.tokenHash, {
        userId: String(row.userId || "user"),
        email: row.email ? String(row.email).toLowerCase() : null,
        displayName: row.displayName ? String(row.displayName) : null,
        role: String(row.role || "member"),
        allowedApps: Array.isArray(row.allowedApps) ? row.allowedApps.map(a => String(a)) : [],
        method: String(row.method || "oidc"),
        createdAt: Number(row.createdAt || now),
        expiresAt: row.expiresAt,
      })
    }
  }

  const persist = () => {
    if (!sessionsFile) return
    const now = nowSecFn()
    pruneSessions(now)
    const list = []
    for (const [tokenHash, s] of sessions.entries()) {
      list.push({ tokenHash, ...s })
    }
    atomicWriteJson(sessionsFile, { sessions: list }, { mode: 0o600 })
  }

  loadPersisted()

  return {
    createOidcState({ redirectUri, returnTo = "/", ttlSec = OIDC_STATE_TTL_SEC } = {}) {
      const now = nowSecFn()
      pruneStates(now)
      while (states.size >= maxStates) {
        const oldestKey = states.keys().next().value
        if (oldestKey === undefined) break
        states.delete(oldestKey)
      }
      const state = randomToken(24)
      const cookieSecret = randomToken(24)
      const nonce = randomToken(16)
      const codeVerifier = randomToken(32)
      const codeChallenge = sha256Base64Url(codeVerifier)
      states.set(state, {
        cookieSecretHash: sha256Hex(cookieSecret),
        nonce,
        codeVerifier,
        redirectUri: String(redirectUri || ""),
        returnTo: sanitizeLocalReturnPath(returnTo, "/"),
        expiresAt: now + Math.max(30, Number(ttlSec) || OIDC_STATE_TTL_SEC),
      })
      return { state, cookieSecret, nonce, codeChallenge }
    },

    consumeOidcState({ state, cookieSecret } = {}) {
      const key = String(state || "")
      if (!key) return null
      const row = states.get(key)
      states.delete(key)
      if (!row) return null
      if (row.expiresAt <= nowSecFn()) return null
      if (!cookieSecret) return null
      if (!timingSafeEqualStr(row.cookieSecretHash, sha256Hex(cookieSecret))) return null
      return row
    },

    createSession({
      userId,
      email = null,
      displayName = null,
      role = "member",
      allowedApps = [],
      method = "oidc",
      ttlSec = DEFAULT_SESSION_TTL_SEC,
    } = {}) {
      const now = nowSecFn()
      const rawToken = randomToken(32)
      const tokenHash = sha256Hex(rawToken)
      const ttl = Math.max(60, Number(ttlSec) || DEFAULT_SESSION_TTL_SEC)
      const session = {
        userId: String(userId || "user"),
        email: email ? String(email).toLowerCase() : null,
        displayName: displayName ? String(displayName) : null,
        role: String(role || "member"),
        allowedApps: Array.isArray(allowedApps) ? allowedApps.map(a => String(a)) : [],
        method: String(method || "oidc"),
        createdAt: now,
        expiresAt: now + ttl,
      }
      sessions.set(tokenHash, session)
      persist()
      return { rawToken, session }
    },

    lookupSession(rawToken) {
      if (!rawToken || typeof rawToken !== "string") return null
      const tokenHash = sha256Hex(rawToken)
      const session = sessions.get(tokenHash)
      if (!session) return null
      if (session.expiresAt <= nowSecFn()) {
        sessions.delete(tokenHash)
        persist()
        return null
      }
      return { ...session }
    },

    revokeSession(rawToken) {
      if (!rawToken || typeof rawToken !== "string") return false
      const tokenHash = sha256Hex(rawToken)
      const deleted = sessions.delete(tokenHash)
      if (deleted) persist()
      return deleted
    },
  }
}

export function buildLoginRedirect({ store, authConfig, req, returnTo = "/" }) {
  const safeReturn = sanitizeLocalReturnPath(returnTo, "/")
  const origin = resolveRequestOrigin(req, authConfig)
  const redirectUri = `${origin}${AUTH_ROUTE_PREFIX}/callback`
  const authPublicUrl = String(authConfig?.authPublicUrl || authConfig?.authUrl || "").replace(/\/+$/, "")
  const { state, cookieSecret, nonce, codeChallenge } = store.createOidcState({
    redirectUri,
    returnTo: safeReturn,
    ttlSec: OIDC_STATE_TTL_SEC,
  })
  const authorizeUrl = new URL(`${authPublicUrl}/oauth/authorize`)
  authorizeUrl.searchParams.set("response_type", "code")
  authorizeUrl.searchParams.set("client_id", String(authConfig?.oidcClientId || ""))
  authorizeUrl.searchParams.set("redirect_uri", redirectUri)
  authorizeUrl.searchParams.set("scope", "openid profile email groups")
  authorizeUrl.searchParams.set("state", state)
  authorizeUrl.searchParams.set("nonce", nonce)
  authorizeUrl.searchParams.set("code_challenge", codeChallenge)
  authorizeUrl.searchParams.set("code_challenge_method", "S256")
  return {
    location: authorizeUrl.toString(),
    cookies: [
      formatCookie(OIDC_COOKIE, cookieSecret, {
        path: "/",
        maxAge: OIDC_STATE_TTL_SEC,
        secure: isRequestSecure(req, authConfig),
        sameSite: "Lax",
      }),
    ],
  }
}

async function getOidcJwksKeys(authUrl, { fetchImpl = fetch, forceRefresh = false } = {}) {
  const url = `${String(authUrl || "").replace(/\/+$/, "")}/.well-known/jwks.json`
  const cached = oidcJwksCache.get(url)
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < JWKS_TTL_MS) {
    return cached.keys
  }
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(3000) })
  if (!res.ok) throw new Error(`JWKS HTTP ${res.status}`)
  const data = await res.json()
  const keys = Array.isArray(data?.keys) ? data.keys : []
  oidcJwksCache.set(url, { keys, fetchedAt: Date.now() })
  return keys
}

export async function verifyOidcIdToken(
  idToken,
  {
    authConfig = {},
    expectedNonce = null,
    fetchImpl = fetch,
    nowSec = Math.floor(Date.now() / 1000),
  } = {}
) {
  const parts = String(idToken || "").split(".")
  if (parts.length !== 3) return { ok: false, reason: "Malformed id_token" }
  let header
  let payload
  try {
    header = decodeJwtPart(parts[0])
    payload = decodeJwtPart(parts[1])
  } catch {
    return { ok: false, reason: "Unparseable id_token" }
  }
  if (header?.alg !== "RS256") {
    return { ok: false, reason: `Unsupported alg ${header?.alg}` }
  }

  let keys
  try {
    keys = await getOidcJwksKeys(authConfig.authUrl, { fetchImpl })
  } catch (err) {
    return { ok: false, reason: `Failed to fetch JWKS: ${err?.message || err}` }
  }
  const matchesKey = k => k && k.kty === "RSA" && (!k.alg || k.alg === "RS256") && (!header.kid || k.kid === header.kid)
  let jwk = keys.find(matchesKey)
  if (!jwk) {
    try {
      keys = await getOidcJwksKeys(authConfig.authUrl, { fetchImpl, forceRefresh: true })
    } catch (err) {
      return { ok: false, reason: `Failed to refresh JWKS: ${err?.message || err}` }
    }
    jwk = keys.find(matchesKey)
  }
  if (!jwk) return { ok: false, reason: "Signing key not found in JWKS" }

  try {
    const pubKey = crypto.createPublicKey({ key: jwk, format: "jwk" })
    const valid = crypto.verify(
      "RSA-SHA256",
      Buffer.from(`${parts[0]}.${parts[1]}`, "utf8"),
      pubKey,
      Buffer.from(parts[2], "base64url")
    )
    if (!valid) return { ok: false, reason: "Invalid id_token signature" }
  } catch {
    return { ok: false, reason: "Signature verification failed" }
  }

  const acceptedIssuers = new Set(
    [authConfig.authPublicUrl, authConfig.authUrl]
      .filter(Boolean)
      .map(u => String(u).replace(/\/+$/, ""))
  )
  const iss = String(payload?.iss || "").replace(/\/+$/, "")
  if (!acceptedIssuers.has(iss)) {
    return { ok: false, reason: "Issuer mismatch" }
  }
  const audMatch = Array.isArray(payload?.aud)
    ? payload.aud.includes(authConfig.oidcClientId)
    : payload?.aud === authConfig.oidcClientId
  if (!audMatch) return { ok: false, reason: "Audience mismatch" }

  const skew = 30
  if (typeof payload?.exp !== "number" || payload.exp <= nowSec - skew) {
    return { ok: false, reason: "id_token expired" }
  }
  if (typeof payload?.nbf === "number" && payload.nbf > nowSec + skew) {
    return { ok: false, reason: "id_token not yet valid" }
  }
  if (expectedNonce && payload?.nonce !== expectedNonce) {
    return { ok: false, reason: "Nonce mismatch" }
  }

  return { ok: true, payload }
}

function normalizeRole(rawRole, groups) {
  const r = String(rawRole || "").trim().toLowerCase()
  if (r === "owner" || r === "inviter" || r === "member") return r
  return roleFromGroups(groups)
}

export async function handleOidcCallback({
  store,
  authConfig,
  req,
  url,
  fetchImpl = fetch,
  nowSec = Math.floor(Date.now() / 1000),
}) {
  const errParam = url.searchParams.get("error")
  if (errParam) {
    return { ok: false, status: 403, error: url.searchParams.get("error_description") || errParam }
  }
  const code = url.searchParams.get("code") || ""
  const state = url.searchParams.get("state") || ""
  const cookies = parseCookies(req?.headers?.cookie)
  const stateRow = store.consumeOidcState({ state, cookieSecret: cookies[OIDC_COOKIE] })
  if (!stateRow || !code) {
    return { ok: false, status: 400, error: "Invalid or expired sign-in state" }
  }

  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: stateRow.redirectUri,
    client_id: String(authConfig.oidcClientId || ""),
    code_verifier: stateRow.codeVerifier,
  })
  if (authConfig.oidcClientSecret) form.set("client_secret", authConfig.oidcClientSecret)

  const authBase = String(authConfig.authUrl || "").replace(/\/+$/, "")
  let tokenData
  try {
    const tokenRes = await fetchImpl(`${authBase}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: AbortSignal.timeout(5000),
    })
    tokenData = await tokenRes.json().catch(() => null)
    if (!tokenRes.ok || !tokenData?.id_token) {
      return { ok: false, status: 401, error: tokenData?.error_description || "Token exchange failed" }
    }
  } catch {
    return { ok: false, status: 502, error: "Auth server unreachable during token exchange" }
  }

  const verified = await verifyOidcIdToken(tokenData.id_token, {
    authConfig,
    expectedNonce: stateRow.nonce,
    fetchImpl,
    nowSec,
  })
  if (!verified.ok) {
    return { ok: false, status: 401, error: verified.reason }
  }

  const p = verified.payload
  let role = normalizeRole(p.role, p.groups)
  let allowedApps = Array.isArray(p.allowed_apps)
    ? p.allowed_apps.map(a => String(a))
    : role === "owner"
      ? ["*"]
      : []
  let email = p.email ? String(p.email).toLowerCase() : null
  let displayName = p.name ? String(p.name) : email || "User"

  if (tokenData.access_token) {
    try {
      const uiRes = await fetchImpl(`${authBase}/oauth/userinfo`, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: AbortSignal.timeout(3000),
      })
      if (uiRes.ok) {
        const ui = await uiRes.json().catch(() => null)
        if (ui && typeof ui === "object") {
          if (ui.role || Array.isArray(ui.groups)) {
            role = normalizeRole(ui.role, ui.groups || p.groups)
          }
          if (Array.isArray(ui.allowed_apps)) {
            allowedApps = ui.allowed_apps.map(a => String(a))
          } else if (role === "owner" && !allowedApps.length) {
            allowedApps = ["*"]
          }
          if (typeof ui.email === "string" && ui.email.trim()) {
            email = ui.email.trim().toLowerCase()
          }
          if (typeof ui.name === "string" && ui.name.trim()) {
            displayName = ui.name.trim()
          }
        }
      }
    } catch {
      // Keep verified id_token claims if userinfo call fails transiently.
    }
  }

  if (
    !isUserAuthorizedForApp(
      { role, allowedApps, email },
      { publicUrl: authConfig.publicUrl, allowedEmails: authConfig.allowedEmails, appSlug: "spec" }
    )
  ) {
    return { ok: false, status: 403, error: "Account is not authorized for spec" }
  }

  const created = store.createSession({
    userId: String(p.sub || "user"),
    email,
    displayName,
    role,
    allowedApps,
    method: "oidc",
    ttlSec: authConfig.sessionTtlSec || DEFAULT_SESSION_TTL_SEC,
  })

  return {
    ok: true,
    rawToken: created.rawToken,
    session: created.session,
    returnTo: sanitizeLocalReturnPath(stateRow.returnTo, "/"),
  }
}
