import assert from "node:assert/strict"
import crypto from "node:crypto"
import test from "node:test"
import {
  authorizeRequest,
  clearJwksCache,
  verifyBasicAuth,
  verifyCloudflareAccessJwt,
} from "../src/core/cloudflare.mjs"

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
