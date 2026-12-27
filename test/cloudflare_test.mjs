import assert from "node:assert/strict"
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import {
  authorizeRequest,
  clearJwksCache,
  inspectCloudflareTunnelStatus,
  loadAuthConfigFromEnv,
  verifyBasicAuth,
  verifyCloudflareAccessJwt,
} from "../src/core/cloudflare.mjs"
import {
  clearOidcJwksCache,
  createOidcSessionStore,
  isUserAuthorizedForApp,
  sanitizeLocalReturnPath,
  verifyOidcIdToken,
} from "../src/core/oidc.mjs"

function b64u(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
}

function signJwt({ alg, kid, privateKey, payload }) {
  const head = b64u(JSON.stringify({ alg, kid, typ: "JWT" }))
  const body = b64u(JSON.stringify(payload))
  const signingInput = `${head}.${body}`
  const sig =
    alg === "RS256"
      ? crypto.sign("RSA-SHA256", Buffer.from(signingInput), privateKey)
      : crypto.sign("sha256", Buffer.from(signingInput), {
          key: privateKey,
          dsaEncoding: "ieee-p1363",
        })
  return `${signingInput}.${b64u(sig)}`
}

test("verifies valid RS256 and ES256 Cloudflare Access JWTs and rejects invalid ones", async () => {
  clearJwksCache()
  const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 })
  const ec = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" })
  const rsaJwk = { ...rsa.publicKey.export({ format: "jwk" }), kid: "rsa-1", alg: "RS256" }
  const ecJwk = { ...ec.publicKey.export({ format: "jwk" }), kid: "ec-1", alg: "ES256" }
  const fetchJwks = async () => ({ keys: [rsaJwk, ecJwk] })
  const now = 1700000000

  const rsToken = signJwt({
    alg: "RS256",
    kid: "rsa-1",
    privateKey: rsa.privateKey,
    payload: { iss: "https://team.cloudflareaccess.com", aud: ["aud-123"], email: "owner@example.com", exp: now + 300 },
  })
  const okRs = await verifyCloudflareAccessJwt(rsToken, {
    teamDomain: "team",
    audience: "aud-123",
    allowedEmails: ["owner@example.com"],
    fetchJwks,
    nowSec: now,
  })
  assert.equal(okRs.ok, true)
  assert.equal(okRs.email, "owner@example.com")

  const esToken = signJwt({
    alg: "ES256",
    kid: "ec-1",
    privateKey: ec.privateKey,
    payload: { iss: "https://team.cloudflareaccess.com", aud: ["aud-123"], email: "owner@example.com", exp: now + 300 },
  })
  const okEs = await verifyCloudflareAccessJwt(esToken, {
    teamDomain: "team.cloudflareaccess.com",
    audience: "aud-123",
    fetchJwks,
    nowSec: now,
  })
  assert.equal(okEs.ok, true)

  const expired = signJwt({
    alg: "RS256",
    kid: "rsa-1",
    privateKey: rsa.privateKey,
    payload: { iss: "https://team.cloudflareaccess.com", aud: ["aud-123"], email: "owner@example.com", exp: now - 120 },
  })
  assert.equal(
    (await verifyCloudflareAccessJwt(expired, { teamDomain: "team", audience: "aud-123", fetchJwks, nowSec: now })).ok,
    false
  )

  const badAud = signJwt({
    alg: "RS256",
    kid: "rsa-1",
    privateKey: rsa.privateKey,
    payload: { iss: "https://team.cloudflareaccess.com", aud: ["other"], email: "owner@example.com", exp: now + 300 },
  })
  assert.equal(
    (await verifyCloudflareAccessJwt(badAud, { teamDomain: "team", audience: "aud-123", fetchJwks, nowSec: now })).ok,
    false
  )

  const badEmail = await verifyCloudflareAccessJwt(rsToken, {
    teamDomain: "team",
    audience: "aud-123",
    allowedEmails: ["someoneelse@example.com"],
    fetchJwks,
    nowSec: now,
  })
  assert.equal(badEmail.ok, false)
  assert.equal(badEmail.status, 403)
})

test("authorizeRequest fails closed without JWT and ignores spoofed email header", async () => {
  const res = await authorizeRequest(
    { headers: { "cf-access-authenticated-user-email": "spoof@evil.example" }, socket: {} },
    { teamDomain: "team.cloudflareaccess.com", audience: "aud-123" }
  )
  assert.equal(res.ok, false)
  assert.equal(res.status, 401)
  assert.equal(res.email, null)

  assert.equal(verifyBasicAuth(`Basic ${Buffer.from("u:p").toString("base64")}`, "u:p"), true)
  assert.equal(verifyBasicAuth(`Basic ${Buffer.from("u:x").toString("base64")}`, "u:p"), false)
})

test("authorizeRequest delegates to authUrl, fails closed on 401, and falls back to local CF JWT on error", async () => {
  clearJwksCache()
  const okRes = await authorizeRequest(
    { headers: { authorization: "Bearer test-jwt" }, socket: {} },
    {
      authUrl: "http://127.0.0.1:4140",
      fetchAuth: async (url, init) => {
        assert.equal(url, "http://127.0.0.1:4140/api/origin/verify")
        const body = JSON.parse(init.body)
        assert.equal(body.headers.authorization, "Bearer test-jwt")
        return new Response(JSON.stringify({ ok: true, method: "oidc-bearer", email: "owner@example.com" }), { status: 200 })
      },
    }
  )
  assert.equal(okRes.ok, true)
  assert.equal(okRes.mode, "oidc-bearer")
  assert.equal(okRes.email, "owner@example.com")

  const denyRes = await authorizeRequest(
    { headers: {}, socket: {} },
    {
      authUrl: "http://127.0.0.1:4140",
      fetchAuth: async () => new Response(JSON.stringify({ ok: false, error: "denied" }), { status: 401 }),
    }
  )
  assert.equal(denyRes.ok, false)
  assert.equal(denyRes.status, 401)

  const downRes = await authorizeRequest(
    { headers: {}, socket: {} },
    {
      authUrl: "http://127.0.0.1:4140",
      fetchAuth: async () => { throw new Error("ECONNREFUSED") },
    }
  )
  assert.equal(downRes.ok, false)
  assert.equal(downRes.status, 401)

  const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 })
  const rsaJwk = { ...rsa.publicKey.export({ format: "jwk" }), kid: "fb-1", alg: "RS256" }
  const now = 1700000000
  const cfToken = signJwt({
    alg: "RS256",
    kid: "fb-1",
    privateKey: rsa.privateKey,
    payload: { iss: "https://team.cloudflareaccess.com", aud: ["aud-fb"], email: "owner@example.com", exp: now + 300 },
  })
  const fallbackRes = await authorizeRequest(
    { headers: { "cf-access-jwt-assertion": cfToken }, socket: {} },
    {
      authUrl: "http://127.0.0.1:4140",
      teamDomain: "team.cloudflareaccess.com",
      audience: "aud-fb",
      fetchAuth: async () => { throw new Error("ECONNREFUSED") },
      fetchJwks: async () => ({ keys: [rsaJwk] }),
      nowSec: now,
    }
  )
  assert.equal(fallbackRes.ok, true)
  assert.equal(fallbackRes.mode, "cf-access")
})

test("OIDC state/session store persists hashed sessions with 0600 mode and enforces expiry and revocation", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-oidc-store-"))
  const sessionsFile = path.join(tmp, "sessions.json")
  let now = 1700000000
  try {
    const store = createOidcSessionStore({ sessionsFile, nowSecFn: () => now })
    const st = store.createOidcState({ redirectUri: "http://127.0.0.1:4120/__auth/callback", returnTo: "/spec/" })
    assert.ok(st.state && st.cookieSecret && st.nonce && st.codeChallenge)

    // Wrong cookie secret invalidates state and consumes it once
    assert.equal(store.consumeOidcState({ state: st.state, cookieSecret: "wrong" }), null)
    assert.equal(store.consumeOidcState({ state: st.state, cookieSecret: st.cookieSecret }), null)

    const st2 = store.createOidcState({ redirectUri: "http://127.0.0.1:4120/__auth/callback", returnTo: "//evil.example" })
    const consumed = store.consumeOidcState({ state: st2.state, cookieSecret: st2.cookieSecret })
    assert.ok(consumed)
    assert.equal(consumed.returnTo, "/")
    assert.equal(store.consumeOidcState({ state: st2.state, cookieSecret: st2.cookieSecret }), null)

    // Session creation & persistence
    const { rawToken } = store.createSession({
      userId: "u-1",
      email: "owner@example.com",
      displayName: "Owner",
      role: "owner",
      allowedApps: ["*"],
      ttlSec: 3600,
    })
    assert.equal(fs.statSync(sessionsFile).mode & 0o777, 0o600)
    const rawJson = fs.readFileSync(sessionsFile, "utf8")
    assert.ok(!rawJson.includes(rawToken), "raw session token must never be persisted")

    const reloaded = createOidcSessionStore({ sessionsFile, nowSecFn: () => now })
    const found = reloaded.lookupSession(rawToken)
    assert.equal(found?.email, "owner@example.com")
    assert.equal(found?.role, "owner")

    // Revocation
    assert.equal(reloaded.revokeSession(rawToken), true)
    assert.equal(reloaded.lookupSession(rawToken), null)

    // Expiry
    const { rawToken: expiring } = reloaded.createSession({ userId: "u-2", role: "owner", ttlSec: 60 })
    now += 120
    assert.equal(reloaded.lookupSession(expiring), null)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("sanitizeLocalReturnPath, isUserAuthorizedForApp, verifyOidcIdToken, and authorizeRequest OIDC fast-fail", async () => {
  clearOidcJwksCache()
  assert.equal(sanitizeLocalReturnPath("/spec/README.md?tab=1"), "/spec/README.md?tab=1")
  assert.equal(sanitizeLocalReturnPath("/auth/"), "/auth/")
  assert.equal(sanitizeLocalReturnPath("//evil.example/x"), "/")
  assert.equal(sanitizeLocalReturnPath("https://evil.example/x"), "/")
  assert.equal(sanitizeLocalReturnPath("/\\evil.example"), "/")
  assert.equal(sanitizeLocalReturnPath("/__auth/callback?code=1"), "/")
  assert.equal(sanitizeLocalReturnPath("/~auth/callback?code=1"), "/")
  assert.equal(sanitizeLocalReturnPath("/%7Eauth/status"), "/")

  assert.equal(isUserAuthorizedForApp({ role: "owner", allowedApps: [] }, { publicUrl: "https://spec.example.test" }), true)
  assert.equal(isUserAuthorizedForApp({ role: "member", allowedApps: ["spec"] }, { publicUrl: "https://spec.example.test" }), true)
  assert.equal(isUserAuthorizedForApp({ role: "member", allowedApps: ["spec.example.test"] }, { publicUrl: "https://spec.example.test" }), true)
  assert.equal(isUserAuthorizedForApp({ role: "member", allowedApps: ["other"] }, { publicUrl: "https://spec.example.test" }), false)
  assert.equal(
    isUserAuthorizedForApp(
      { role: "owner", email: "other@example.com" },
      { publicUrl: "https://spec.example.test", allowedEmails: ["owner@example.com"] }
    ),
    false
  )

  const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 })
  const rsaJwk = { ...rsa.publicKey.export({ format: "jwk" }), kid: "oidc-1", alg: "RS256" }
  const fetchImpl = async () => new Response(JSON.stringify({ keys: [rsaJwk] }), { status: 200 })
  const now = 1700000000
  const authConfig = {
    authUrl: "http://127.0.0.1:4140",
    authPublicUrl: "https://auth.example.test",
    oidcClientId: "auth_spec_test",
    publicUrl: "https://spec.example.test",
  }

  const goodToken = signJwt({
    alg: "RS256",
    kid: "oidc-1",
    privateKey: rsa.privateKey,
    payload: {
      iss: "https://auth.example.test",
      aud: "auth_spec_test",
      sub: "owner-1",
      nonce: "n-1",
      exp: now + 300,
    },
  })
  assert.equal((await verifyOidcIdToken(goodToken, { authConfig, expectedNonce: "n-1", fetchImpl, nowSec: now })).ok, true)
  assert.equal((await verifyOidcIdToken(goodToken, { authConfig, expectedNonce: "wrong", fetchImpl, nowSec: now })).ok, false)

  const badIss = signJwt({
    alg: "RS256",
    kid: "oidc-1",
    privateKey: rsa.privateKey,
    payload: { iss: "https://evil.example.test", aud: "auth_spec_test", nonce: "n-1", exp: now + 300 },
  })
  assert.equal((await verifyOidcIdToken(badIss, { authConfig, expectedNonce: "n-1", fetchImpl, nowSec: now })).ok, false)

  const badAud = signJwt({
    alg: "RS256",
    kid: "oidc-1",
    privateKey: rsa.privateKey,
    payload: { iss: "https://auth.example.test", aud: "other-client", nonce: "n-1", exp: now + 300 },
  })
  assert.equal((await verifyOidcIdToken(badAud, { authConfig, expectedNonce: "n-1", fetchImpl, nowSec: now })).ok, false)

  const expired = signJwt({
    alg: "RS256",
    kid: "oidc-1",
    privateKey: rsa.privateKey,
    payload: { iss: "https://auth.example.test", aud: "auth_spec_test", nonce: "n-1", exp: now - 120 },
  })
  assert.equal((await verifyOidcIdToken(expired, { authConfig, expectedNonce: "n-1", fetchImpl, nowSec: now })).ok, false)

  // Fast fail-closed when oidcClientId is set and no cookie/peer credential is provided
  let fetchCalled = false
  const fastFail = await authorizeRequest(
    { headers: {}, socket: {} },
    {
      ...authConfig,
      fetchAuth: async () => {
        fetchCalled = true
        return new Response("{}", { status: 200 })
      },
    }
  )
  assert.equal(fastFail.ok, false)
  assert.equal(fastFail.mode, "oidc")
  assert.equal(fastFail.status, 401)
  assert.equal(fetchCalled, false)

  // Valid spec_sid session succeeds locally without hitting authUrl
  const store = createOidcSessionStore()
  const { rawToken } = store.createSession({ userId: "owner-1", email: "owner@example.com", role: "owner", allowedApps: ["*"] })
  const sessAuth = await authorizeRequest(
    { headers: { cookie: `spec_sid=${encodeURIComponent(rawToken)}` }, socket: {} },
    { ...authConfig, fetchAuth: async () => { throw new Error("should not be called") } },
    { sessionStore: store }
  )
  assert.equal(sessAuth.ok, true)
  assert.equal(sessAuth.mode, "oidc")
  assert.equal(sessAuth.email, "owner@example.com")

  // Env loader and status inspection report OIDC accurately
  const loaded = loadAuthConfigFromEnv({
    SPEC_PUBLIC_URL: "https://spec.example.test/",
    SPEC_AUTH_URL: "http://127.0.0.1:4140/",
    SPEC_AUTH_PUBLIC_URL: "https://auth.example.test/",
    SPEC_OIDC_CLIENT_ID: "auth_123",
    SPEC_SECURE_COOKIES: "1",
    SPEC_TRUST_PROXY: "1",
    SPEC_ALLOWED_EMAILS: "Owner@Example.com",
  })
  assert.equal(loaded.publicUrl, "https://spec.example.test")
  assert.equal(loaded.authPublicUrl, "https://auth.example.test")
  assert.equal(loaded.oidcClientId, "auth_123")
  assert.equal(loaded.secureCookies, true)
  assert.equal(loaded.trustProxy, true)
  assert.deepEqual(loaded.allowedEmails, ["owner@example.com"])
  assert.equal(inspectCloudflareTunnelStatus(loaded).authMode, "oidc")
  assert.equal(inspectCloudflareTunnelStatus(loaded).oidcEnabled, true)
})
