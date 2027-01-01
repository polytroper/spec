import assert from "node:assert/strict"
import crypto from "node:crypto"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { execFileSync } from "node:child_process"
import { createSpecMiddleware } from "../adapters/node.mjs"
import { clearOidcJwksCache } from "../src/core/oidc.mjs"
import { SPEC_ROOT, withEphemeralServer } from "../src/core/env.mjs"
import { createProjectSpecHandler } from "../src/server/project_handler.mjs"
import { createDevSpecServer, createSpecServer } from "../src/server/server.mjs"

test("central server serves fleet, /spec/, /~spec/, redirects legacy /~/spec/ -> /~spec/, comments CRUD, CSRF, /setup, and security checks", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-http-test-"))
  const scanDir = path.join(tmp, "projects")
  const sampleRepo = path.join(scanDir, "sample-repo")
  const projectsFile = path.join(tmp, "projects.json")
  const auditFile = path.join(tmp, "apps.json")
  const tempComments = path.join(tmp, "self-comments.jsonl")

  try {
    fs.mkdirSync(sampleRepo, { recursive: true })
    fs.writeFileSync(path.join(sampleRepo, "README.md"), "# Sample\n")
    execFileSync("git", ["init", "-b", "main"], { cwd: sampleRepo, stdio: "ignore" })
    execFileSync("git", ["config", "user.name", "Test"], { cwd: sampleRepo, stdio: "ignore" })
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: sampleRepo, stdio: "ignore" })
    execFileSync("git", ["add", "."], { cwd: sampleRepo, stdio: "ignore" })
    execFileSync("git", ["commit", "-m", "init"], { cwd: sampleRepo, stdio: "ignore" })

    await withEphemeralServer(
      () =>
        createSpecServer({
          projects: [
            {
              slug: "spec",
              name: "spec",
              repoRoot: SPEC_ROOT,
              commentsFile: tempComments,
              isSelf: true,
            },
          ],
          projectsFile,
          auditRegistryFile: auditFile,
          scanDirs: [scanDir],
          authConfig: { trustProxy: false },
        }),
      async baseUrl => {
        const health = await fetch(`${baseUrl}/health`)
        assert.equal(health.status, 200)
        assert.equal(health.headers.get("x-content-type-options"), "nosniff")
        assert.ok(health.headers.get("content-security-policy"))

        const home = await fetch(`${baseUrl}/`)
        assert.equal(home.status, 200)
        const homeHtml = await home.text()
        assert.match(homeHtml, /<h1 class="in-heading hero__title">Knowledgebase console<\/h1>/)
        assert.doesNotMatch(homeHtml, /spec knowledgebase console/i)

        const redir1 = await fetch(`${baseUrl}/spec`, { redirect: "manual" })
        assert.equal(redir1.status, 302)
        assert.equal(redir1.headers.get("location"), "/spec/")

        const redir2 = await fetch(`${baseUrl}/~/spec`, { redirect: "manual" })
        assert.equal(redir2.status, 301)
        assert.equal(redir2.headers.get("location"), "/~spec/")

        const redir3 = await fetch(`${baseUrl}/%7E/spec/llms.txt`, { redirect: "manual" })
        assert.equal(redir3.status, 301)
        assert.equal(redir3.headers.get("location"), "/~spec/llms.txt")

        const tildeSelfRes = await fetch(`${baseUrl}/~spec/`)
        assert.equal(tildeSelfRes.status, 200)
        const tildeSelfHtml = await tildeSelfRes.text()
        assert.match(tildeSelfHtml, /<a class="brand in-brand" href="\/"><span class="in-monogram" data-card-icon="spec" aria-hidden="true"><svg[^>]*data-fleet-icon="spec"[\s\S]*?<\/svg><\/span><span class="brand__label">spec<\/span><\/a>/)
        assert.ok(tildeSelfHtml.includes('<a class="brand brand--sub" href="/~spec/">KB</a>'))
        assert.equal((await fetch(`${baseUrl}/~spec/index.json`)).status, 200)

        const rawTildeStatus = await new Promise((resolve, reject) => {
          const u = new URL(baseUrl)
          const req = http.request({ host: u.hostname, port: u.port, path: "/%7Espec/", method: "GET" }, res => {
            res.resume()
            resolve(res.statusCode)
          })
          req.on("error", reject)
          req.end()
        })
        assert.equal(rawTildeStatus, 200)

        if (fs.existsSync(path.join(SPEC_ROOT, "vendor/design/adapters/node.mjs"))) {
          const designRedir = await fetch(`${baseUrl}/~/design/palette`, { redirect: "manual" })
          assert.equal(designRedir.status, 301)
          assert.equal(designRedir.headers.get("location"), "/~design/palette")
          const designTokens = await fetch(`${baseUrl}/~design/tokens.css`)
          assert.equal(designTokens.status, 200)
        }

        const r = await fetch(`${baseUrl}/spec/`)
        assert.equal(r.status, 200, `/spec/ returned ${r.status}`)
        const centralSpecHtml = await r.text()
        assert.match(centralSpecHtml, /Welcome to/)
        assert.match(centralSpecHtml, /<title>spec — Knowledgebase<\/title>/)
        assert.doesNotMatch(centralSpecHtml, /spec spec/)
        assert.doesNotMatch(centralSpecHtml, /spec \/ spec/)
        assert.doesNotMatch(centralSpecHtml, /kb__nav-brand/)
        assert.match(centralSpecHtml, /<a class="brand in-brand" href="\/"><span class="in-monogram" data-card-icon="spec" aria-hidden="true"><svg[^>]*data-fleet-icon="spec"[\s\S]*?<\/svg><\/span><span class="brand__label">spec<\/span><\/a>/)
        assert.equal((centralSpecHtml.match(/>llms\.txt</g) || []).length, 1)
        assert.ok(centralSpecHtml.includes(">Maintaining<"))
        assert.ok(centralSpecHtml.includes(">Auth status<"))
        assert.ok(centralSpecHtml.includes(">Base spec<"))
        assert.ok(centralSpecHtml.includes(">UI/UX principles<"))
        assert.ok(centralSpecHtml.includes(">KB reader<"))
        assert.ok(centralSpecHtml.includes(">Overview<"))
        assert.doesNotMatch(centralSpecHtml, />MAINTAINING</)
        assert.doesNotMatch(centralSpecHtml, />base spec</)
        assert.doesNotMatch(centralSpecHtml, />auth status</)

        const epRes = await fetch(`${baseUrl}/spec/engineering-principles`)
        assert.equal(epRes.status, 200)
        assert.match(await epRes.text(), /<title>Engineering Principles · spec<\/title>/)

        const idx = await (await fetch(`${baseUrl}/spec/index.json`)).json()
        assert.ok(idx.totalDocs >= 8)
        const llms = await (await fetch(`${baseUrl}/spec/llms.txt`)).text()
        assert.match(llms, /# spec/)
        const raw = await (await fetch(`${baseUrl}/spec/raw/README.md`)).text()
        assert.match(raw, /# spec — Knowledgebase/)

        // Cross-origin comment POST rejected
        const csrfRes = await fetch(`${baseUrl}/spec/comments`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
          body: JSON.stringify({ path: "README.md", body: "Nope" }),
        })
        assert.equal(csrfRes.status, 403)

        // Same-origin comment CRUD
        const created = await fetch(`${baseUrl}/spec/comments`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: baseUrl },
          body: JSON.stringify({ path: "README.md", quote: "dual-serving", body: "Looks great" }),
        })
        assert.equal(created.status, 201)
        const note = await created.json()
        assert.equal(note.status, "open")

        const list = await (await fetch(`${baseUrl}/spec/comments.json?path=README.md`)).json()
        assert.equal(list.length, 1)
        assert.equal(list[0].id, note.id)

        const resolved = await fetch(`${baseUrl}/spec/comments/${note.id}/resolve`, {
          method: "POST",
          headers: { Origin: baseUrl },
        })
        assert.equal(resolved.status, 200)
        assert.equal((await resolved.json()).status, "resolved")

        const reopened = await fetch(`${baseUrl}/spec/comments/${note.id}/reopen`, {
          method: "POST",
          headers: { Origin: baseUrl },
        })
        assert.equal(reopened.status, 200)
        assert.equal((await reopened.json()).status, "open")

        // Setup discover, inspect, onboard, and containment check
        const setupRes = await fetch(`${baseUrl}/setup`)
        assert.equal(setupRes.status, 200)
        const setupHtml = await setupRes.text()
        const repoListBlock = /<div id="repo-list" class="repo-list" data-ssr-repos="1">([\s\S]*?)<\/div>\s*<\/div>/.exec(setupHtml)?.[1] || ""
        assert.ok(repoListBlock, "Expected SSR #repo-list with data-ssr-repos=1 on /setup")
        assert.ok(repoListBlock.includes(`data-repo-root="${sampleRepo}"`), "Expected SSR .repo-item data-repo-root for sampleRepo")
        assert.match(repoListBlock, /sample-repo/)
        assert.doesNotMatch(repoListBlock, /Loading repositories\.\.\./)
        const disc = await (await fetch(`${baseUrl}/setup/discover`)).json()
        assert.equal(disc.repos.length, 1)
        assert.equal(disc.repos[0].slug, "sample-repo")

        const badInspect = await fetch(`${baseUrl}/setup/inspect?dir=${encodeURIComponent("/etc")}`)
        assert.equal(badInspect.status, 403)

        const insp = await (await fetch(`${baseUrl}/setup/inspect?dir=${encodeURIComponent(sampleRepo)}`)).json()
        assert.equal(insp.slug, "sample-repo")

        const obRes = await fetch(`${baseUrl}/setup/onboard`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: baseUrl },
          body: JSON.stringify({
            dir: sampleRepo,
            slug: "sample-repo",
            name: "Sample Repo",
            tools: ["spec"],
            installSubmodules: false,
            installHooks: true,
          }),
        })
        assert.equal(obRes.status, 200)
        const obJson = await obRes.json()
        assert.equal(obJson.ok, true)
        const setupAfterOnboard = await (await fetch(`${baseUrl}/setup`)).text()
        const repoListAfter = /<div id="repo-list" class="repo-list" data-ssr-repos="1">([\s\S]*?)<\/div>\s*<\/div>/.exec(setupAfterOnboard)?.[1] || ""
        assert.match(repoListAfter, /registered/)
        const sampleKbRes = await fetch(`${baseUrl}/sample-repo/`)
        assert.equal(sampleKbRes.status, 200)
        const sampleKbHtml = await sampleKbRes.text()
        assert.ok(sampleKbHtml.includes('<a class="brand brand--sub" href="/sample-repo/">Sample Repo</a>'))
        assert.doesNotMatch(sampleKbHtml, /kb__nav-brand/)
        assert.match(sampleKbHtml, /<title>Sample Repo — Knowledgebase · spec<\/title>/)

        // Security probes
        for (const p of ["/%2e%2e/etc/passwd", "/.env", "/.git/config"]) {
          const r = await fetch(`${baseUrl}${p}`)
          assert.ok([400, 403, 404].includes(r.status), `${p} returned ${r.status}`)
        }
        for (const method of ["POST", "DELETE"]) {
          const r = await fetch(`${baseUrl}/api/overview`, { method })
          assert.equal(r.status, 405)
        }
      }
    )

    // Cloudflare Access fail-closed server check
    await withEphemeralServer(
      () =>
        createSpecServer({
          selfRoot: SPEC_ROOT,
          authConfig: { teamDomain: "team.cloudflareaccess.com", audience: "aud-xyz" },
        }),
      async baseUrl => {
        assert.equal((await fetch(`${baseUrl}/health`)).status, 200)
        const r = await fetch(`${baseUrl}/`, {
          headers: { "Cf-Access-Authenticated-User-Email": "attacker@evil.example" },
        })
        assert.equal(r.status, 401)
      }
    )
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("dev server and Node middleware dual-serve /~spec/, redirect /~/spec*, and leave bare /spec untouched", async () => {
  await withEphemeralServer(
    () => createDevSpecServer({ rootDir: SPEC_ROOT }),
    async baseUrl => {
      assert.equal((await fetch(`${baseUrl}/health`)).status, 200)
      const rootRedir = await fetch(`${baseUrl}/`, { redirect: "manual" })
      assert.equal(rootRedir.status, 302)
      assert.equal(rootRedir.headers.get("location"), "/~spec/")
      const legacyRedir = await fetch(`${baseUrl}/~/spec`, { redirect: "manual" })
      assert.equal(legacyRedir.status, 301)
      assert.equal(legacyRedir.headers.get("location"), "/~spec/")
      const legacySubRedir = await fetch(`${baseUrl}/~/spec/llms.txt?v=1`, { redirect: "manual" })
      assert.equal(legacySubRedir.status, 301)
      assert.equal(legacySubRedir.headers.get("location"), "/~spec/llms.txt?v=1")
      const devSpecRes = await fetch(`${baseUrl}/~spec/`)
      assert.equal(devSpecRes.status, 200)
      const devSpecHtml = await devSpecRes.text()
      assert.match(devSpecHtml, /<title>spec — Knowledgebase<\/title>/)
      assert.equal((devSpecHtml.match(/>llms\.txt</g) || []).length, 1)
      assert.equal((devSpecHtml.match(/>index\.json</g) || []).length, 1)
      const devHeader = /<header class="topbar in-topbar">([\s\S]*?)<\/header>/.exec(devSpecHtml)?.[1] || ""
      assert.doesNotMatch(devSpecHtml, /(?:href|src)="\/~design\//, "spec dev /~spec/ must never link /~design/ assets")
      assert.ok(!devHeader.includes("base.md"), "embedded topbar must not expose base.md")
      assert.ok(!devHeader.includes("index.json"), "embedded topbar must not expose index.json")
      assert.ok(!devHeader.includes("llms.txt"), "embedded topbar must not expose llms.txt")
      assert.ok(!devHeader.includes("topbar__right"), "embedded topbar must omit empty nav")
      const devDrawer = /<details class="dev-drawer kb-dev-drawer">([\s\S]*?)<\/details>/.exec(devSpecHtml)?.[1] || ""
      assert.ok(devDrawer.includes('<summary class="in-btn in-btn--ghost in-btn--sm dev-drawer__toggle">Artifacts</summary>'))
      for (const href of ["/~spec/raw/README.md", "/~spec/index.json", "/~spec/llms.txt", "/~spec/comments.json", "/~spec/base.md"]) {
        assert.ok(devDrawer.includes(`href="${href}"`), `missing artifact link ${href}`)
      }
      assert.equal((await fetch(`${baseUrl}/~spec/llms.txt`)).status, 200)
      assert.equal((await fetch(`${baseUrl}/spec/`)).status, 404)
      const encStatus = await new Promise((resolve, reject) => {
        const u = new URL(baseUrl)
        const req = http.request({ host: u.hostname, port: u.port, path: "/%7Espec/", method: "GET" }, res => {
          res.resume()
          resolve(res.statusCode)
        })
        req.on("error", reject)
        req.end()
      })
      assert.equal(encStatus, 200)
    }
  )

  const mw = createSpecMiddleware({ rootDir: SPEC_ROOT, autoSync: false })
  await withEphemeralServer(
    () =>
      http.createServer((req, res) => {
        mw(req, res, () => {
          res.writeHead(200, { "Content-Type": "text/plain" })
          res.end("host-app-ok")
        })
      }),
    async baseUrl => {
      assert.equal(await (await fetch(`${baseUrl}/app`)).text(), "host-app-ok")
      assert.equal(await (await fetch(`${baseUrl}/spec`)).text(), "host-app-ok")
      assert.equal(await (await fetch(`${baseUrl}/spec/`)).text(), "host-app-ok")
      const mwLegacy = await fetch(`${baseUrl}/~/spec/README.md?a=1`, { redirect: "manual" })
      assert.equal(mwLegacy.status, 301)
      assert.equal(mwLegacy.headers.get("location"), "/~spec/README.md?a=1")
      const mwEncStatus = await new Promise((resolve, reject) => {
        const u = new URL(baseUrl)
        const req = http.request({ host: u.hostname, port: u.port, path: "/%7Espec/", method: "GET" }, res => {
          res.resume()
          resolve(res.statusCode)
        })
        req.on("error", reject)
        req.end()
      })
      assert.equal(mwEncStatus, 200)
      const embeddedRes = await fetch(`${baseUrl}/~spec/`)
      assert.equal(embeddedRes.status, 200)
      const embeddedHtml = await embeddedRes.text()
      assert.match(embeddedHtml, /<a class="brand in-brand" href="\/"><span class="in-monogram" data-card-icon="spec" aria-hidden="true"><svg[^>]*data-fleet-icon="spec"[\s\S]*?<\/svg><\/span><span class="brand__label">spec<\/span><\/a>/)
      assert.ok(embeddedHtml.includes('<span class="brand__sep" aria-hidden="true">·</span>'))
      assert.ok(embeddedHtml.includes('<a class="brand brand--sub" href="/~spec/">KB</a>'))
      assert.doesNotMatch(embeddedHtml, /kb__nav-brand/)
      assert.ok(!embeddedHtml.includes('<a class="brand in-brand" href="/~spec/">'))
      assert.equal((embeddedHtml.match(/>llms\.txt</g) || []).length, 1)
      assert.equal((embeddedHtml.match(/>index\.json</g) || []).length, 1)
      const embeddedHeader = /<header class="topbar in-topbar">([\s\S]*?)<\/header>/.exec(embeddedHtml)?.[1] || ""
      assert.ok(!embeddedHeader.includes("base.md"), "embedded topbar must not expose base.md")
      assert.ok(!embeddedHeader.includes("index.json"), "embedded topbar must not expose index.json")
      assert.ok(!embeddedHeader.includes("llms.txt"), "embedded topbar must not expose llms.txt")
      assert.ok(!embeddedHeader.includes("topbar__right"), "embedded topbar must omit empty nav")
      const embeddedDrawer = /<details class="dev-drawer kb-dev-drawer">([\s\S]*?)<\/details>/.exec(embeddedHtml)?.[1] || ""
      assert.ok(embeddedDrawer.includes('<summary class="in-btn in-btn--ghost in-btn--sm dev-drawer__toggle">Artifacts</summary>'))
      for (const href of ["/~spec/raw/README.md", "/~spec/index.json", "/~spec/llms.txt", "/~spec/comments.json", "/~spec/base.md"]) {
        assert.ok(embeddedDrawer.includes(`href="${href}"`), `missing artifact link ${href}`)
      }
      assert.equal((await fetch(`${baseUrl}/~spec/index.json`)).status, 200)
    }
  )

  const customMw = createSpecMiddleware({ rootDir: SPEC_ROOT, autoSync: false, appHref: "/app" })
  await withEphemeralServer(
    () => http.createServer((req, res) => customMw(req, res, () => { res.writeHead(404); res.end() })),
    async baseUrl => {
      const html = await (await fetch(`${baseUrl}/~spec/`)).text()
      assert.match(html, /<a class="brand in-brand" href="\/app"><span class="in-monogram" data-card-icon="spec" aria-hidden="true"><svg[^>]*data-fleet-icon="spec"[\s\S]*?<\/svg><\/span><span class="brand__label">spec<\/span><\/a>/)
      assert.ok(html.includes('<a class="brand brand--sub" href="/~spec/">KB</a>'))
      assert.doesNotMatch(html, /kb__nav-brand/)
    }
  )

  for (const appHref of [null, "javascript:alert(1)"]) {
    const fallbackMw = createSpecMiddleware({ rootDir: SPEC_ROOT, autoSync: false, appHref })
    await withEphemeralServer(
      () => http.createServer((req, res) => fallbackMw(req, res, () => { res.writeHead(404); res.end() })),
      async baseUrl => {
        const html = await (await fetch(`${baseUrl}/~spec/`)).text()
        assert.match(html, /<a class="brand in-brand" href="\/~spec\/"><span class="in-monogram" data-card-icon="spec" aria-hidden="true"><svg[^>]*data-fleet-icon="spec"[\s\S]*?<\/svg><\/span><span class="brand__label">spec<\/span><\/a>/)
        assert.doesNotMatch(html, /spec · spec/)
        assert.doesNotMatch(html, /kb__nav-brand/)
        assert.doesNotMatch(html, /javascript:alert/)
      }
    )
  }
})

test("central server renders safe devPreviews from devRoutesFile and onboard emits dev-server contract", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-dev-routes-test-"))
  const scanDir = path.join(tmp, "projects")
  const sampleRepo = path.join(scanDir, "preview-app")
  const projectsFile = path.join(tmp, "projects.json")
  const auditFile = path.join(tmp, "apps.json")
  const routesFile = path.join(tmp, "routes.json")
  const missingRoutesFile = path.join(tmp, "does-not-exist.json")

  try {
    fs.mkdirSync(sampleRepo, { recursive: true })
    fs.writeFileSync(path.join(sampleRepo, "README.md"), "# Preview App\n")
    execFileSync("git", ["init", "-b", "main"], { cwd: sampleRepo, stdio: "ignore" })
    execFileSync("git", ["config", "user.name", "Test"], { cwd: sampleRepo, stdio: "ignore" })
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: sampleRepo, stdio: "ignore" })
    execFileSync("git", ["add", "."], { cwd: sampleRepo, stdio: "ignore" })
    execFileSync("git", ["commit", "-m", "init"], { cwd: sampleRepo, stdio: "ignore" })

    fs.writeFileSync(
      routesFile,
      JSON.stringify({
        routes: [
          {
            slug: "spec",
            branch: "main",
            host: "spec--main.example.test",
            url: "https://spec--main.example.test/",
            port: 5173,
            source: "auto",
          },
          {
            slug: "spec",
            branch: "evil",
            host: "evil.example.test",
            url: "javascript:alert(1)",
            port: 5174,
            source: "auto",
          },
          {
            slug: "spec",
            branch: "broken",
            host: "broken.example.test",
            url: "not-a-valid-url",
            port: 5175,
            source: "auto",
          },
        ],
      })
    )

    // Valid devRoutesFile renders safe https link and filters unsafe/invalid URLs
    await withEphemeralServer(
      () =>
        createSpecServer({
          projects: [
            {
              slug: "spec",
              name: "spec",
              repoRoot: SPEC_ROOT,
              isSelf: true,
            },
          ],
          projectsFile,
          auditRegistryFile: auditFile,
          devRoutesFile: routesFile,
          scanDirs: [scanDir],
          authConfig: { trustProxy: false },
        }),
      async baseUrl => {
        const api = await (await fetch(`${baseUrl}/api/projects`)).json()
        const specProj = api.projects.find(p => p.slug === "spec")
        assert.ok(specProj)
        assert.equal(specProj.devPreviews.length, 1)
        assert.equal(specProj.devPreviews[0].branch, "main")
        assert.equal(specProj.devPreviews[0].url, "https://spec--main.example.test/")

        const fleetHtml = await (await fetch(`${baseUrl}/`)).text()
        assert.match(fleetHtml, /href="https:\/\/spec--main\.example\.test\/"/)
        assert.match(fleetHtml, /dev: main ↗/)
        assert.doesNotMatch(fleetHtml, /javascript:alert/)
        assert.doesNotMatch(fleetHtml, /broken\.example\.test/)

        const kbHtml = await (await fetch(`${baseUrl}/spec/`)).text()
        assert.match(kbHtml, /Active dev previews:/)
        assert.match(kbHtml, /href="https:\/\/spec--main\.example\.test\/"/)
        assert.doesNotMatch(kbHtml, /javascript:alert/)

        // Onboard emits dev-server contract into docs/engineering-principles.md and AGENTS.md
        const obRes = await fetch(`${baseUrl}/setup/onboard`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: baseUrl },
          body: JSON.stringify({
            dir: sampleRepo,
            slug: "preview-app",
            name: "Preview App",
            tools: ["spec"],
            installSubmodules: false,
            installHooks: false,
          }),
        })
        assert.equal(obRes.status, 200)
        const eng = fs.readFileSync(path.join(sampleRepo, "docs/engineering-principles.md"), "utf8")
        assert.match(eng, /DEV_ALLOWED_HOSTS/)
        assert.match(eng, /X-Forwarded-Host/)
        assert.match(eng, /X-Forwarded-Proto/)
        const agents = fs.readFileSync(path.join(sampleRepo, "AGENTS.md"), "utf8")
        assert.match(agents, /Dev server contract:/)
        assert.match(agents, /DEV_ALLOWED_HOSTS/)
      }
    )

    // Missing devRoutesFile fails open cleanly
    await withEphemeralServer(
      () =>
        createSpecServer({
          projects: [
            {
              slug: "spec",
              name: "spec",
              repoRoot: SPEC_ROOT,
              isSelf: true,
            },
          ],
          devRoutesFile: missingRoutesFile,
          authConfig: { trustProxy: false },
        }),
      async baseUrl => {
        const api = await (await fetch(`${baseUrl}/api/projects`)).json()
        assert.deepEqual(api.projects[0].devPreviews, [])
        assert.equal((await fetch(`${baseUrl}/`)).status, 200)
      }
    )
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("Standard Base Spec view, raw markdown, editor CRUD, reset, CSRF, single H1, and auth gate", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-base-test-"))
  const baseSpecFile = path.join(tmp, "base-spec.md")
  try {
    await withEphemeralServer(
      () =>
        createSpecServer({
          projects: [{ slug: "spec", name: "spec", repoRoot: SPEC_ROOT, isSelf: true }],
          baseSpecFile,
          authConfig: { trustProxy: false },
        }),
      async baseUrl => {
        const redir = await fetch(`${baseUrl}/base/`, { redirect: "manual" })
        assert.equal(redir.status, 302)
        assert.equal(redir.headers.get("location"), "/base")

        const pageRes = await fetch(`${baseUrl}/base`)
        assert.equal(pageRes.status, 200)
        const pageHtml = await pageRes.text()
        assert.match(pageHtml, /Standard Base Spec/)
        assert.equal((pageHtml.match(/<h1\b/gi) || []).length, 1)

        const rawDefault = await (await fetch(`${baseUrl}/base.md`)).text()
        assert.match(rawDefault, /Clear, concise, sleek pages/)
        assert.equal(await (await fetch(`${baseUrl}/spec/base.md`)).text(), rawDefault)

        const idx = await (await fetch(`${baseUrl}/spec/index.json`)).json()
        assert.equal(idx.baseSpecUrl, "/base.md")
        assert.equal(idx.baseSpecHtmlUrl, "/base")
        const llms = await (await fetch(`${baseUrl}/spec/llms.txt`)).text()
        assert.match(llms, /Base Spec: \/base\.md/)

        const apiDefault = await (await fetch(`${baseUrl}/api/base`)).json()
        assert.equal(apiDefault.source, "default")
        assert.equal(apiDefault.customized, false)
        assert.equal(apiDefault.filePath, undefined)
        assert.ok(!JSON.stringify(apiDefault).includes(baseSpecFile))

        // Cross-origin save rejected
        const csrfRes = await fetch(`${baseUrl}/api/base`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
          body: JSON.stringify({ markdown: "# Hacked\n" }),
        })
        assert.equal(csrfRes.status, 403)

        // Blank save rejected
        const emptyRes = await fetch(`${baseUrl}/api/base`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Origin: baseUrl },
          body: JSON.stringify({ markdown: "   \n" }),
        })
        assert.equal(emptyRes.status, 400)

        // Unsupported method returns 405
        assert.equal((await fetch(`${baseUrl}/api/base`, { method: "DELETE" })).status, 405)

        // Same-origin save persists custom override and keeps single H1
        const customMd = "# Custom Base Spec\n\nKeep UI sleek.\n\n# Extra Heading\n\nDetails.\n"
        const saveRes = await fetch(`${baseUrl}/api/base`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Origin: baseUrl },
          body: JSON.stringify({ markdown: customMd }),
        })
        assert.equal(saveRes.status, 200)
        const saved = await saveRes.json()
        assert.equal(saved.ok, true)
        assert.equal(saved.source, "custom")
        assert.equal(saved.customized, true)

        assert.equal(await (await fetch(`${baseUrl}/base.md`)).text(), customMd)
        assert.equal(await (await fetch(`${baseUrl}/spec/base.md`)).text(), customMd)
        const customPageHtml = await (await fetch(`${baseUrl}/base`)).text()
        assert.equal((customPageHtml.match(/<h1\b/gi) || []).length, 1)
        assert.match(customPageHtml, /Keep UI sleek\./)

        // Reset restores default
        const resetRes = await fetch(`${baseUrl}/api/base/reset`, {
          method: "POST",
          headers: { Origin: baseUrl },
        })
        assert.equal(resetRes.status, 200)
        const resetData = await resetRes.json()
        assert.equal(resetData.source, "default")
        assert.equal(resetData.customized, false)
        assert.match(await (await fetch(`${baseUrl}/base.md`)).text(), /Clear, concise, sleek pages/)
      }
    )

    // Cloudflare Access fail-closed on /base and /api/base
    await withEphemeralServer(
      () =>
        createSpecServer({
          selfRoot: SPEC_ROOT,
          baseSpecFile,
          authConfig: { teamDomain: "team.cloudflareaccess.com", audience: "aud-xyz" },
        }),
      async baseUrl => {
        assert.equal((await fetch(`${baseUrl}/base`)).status, 401)
        assert.equal((await fetch(`${baseUrl}/api/base`, { method: "PUT" })).status, 401)
      }
    )
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("OIDC PKCE S256 login, /auth/ project KB coexistence, RBAC, replay protection, and logout", async () => {
  clearOidcJwksCache()
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-oidc-http-"))
  const sessionsFile = path.join(tmp, "sessions.json")
  const authProjectDir = path.join(tmp, "auth-proj")
  fs.mkdirSync(path.join(authProjectDir, "docs"), { recursive: true })
  fs.writeFileSync(path.join(authProjectDir, "docs/README.md"), "# Auth Project KB\n\nSlug collision check passed.\n")

  const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 })
  const rsaJwk = { ...rsa.publicKey.export({ format: "jwk" }), kid: "mock-1", alg: "RS256" }
  const b64u = input => Buffer.from(input).toString("base64url")
  const signIdToken = payload => {
    const head = b64u(JSON.stringify({ alg: "RS256", kid: "mock-1", typ: "JWT" }))
    const body = b64u(JSON.stringify(payload))
    const sig = crypto.sign("RSA-SHA256", Buffer.from(`${head}.${body}`), rsa.privateKey)
    return `${head}.${body}.${b64u(sig)}`
  }

  let nextIdentity = {
    sub: "owner-1",
    email: "owner@example.com",
    name: "Owner",
    groups: ["owner"],
    allowed_apps: ["*"],
  }
  const codes = new Map()
  let mockAuthUrl = ""

  try {
    await withEphemeralServer(
      () =>
        http.createServer(async (req, res) => {
          const u = new URL(req.url || "/", "http://127.0.0.1")
          if (u.pathname === "/.well-known/jwks.json") {
            res.writeHead(200, { "Content-Type": "application/json" })
            res.end(JSON.stringify({ keys: [rsaJwk] }))
            return
          }
          if (u.pathname === "/oauth/token" && req.method === "POST") {
            const chunks = []
            for await (const c of req) chunks.push(c)
            const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"))
            const entry = codes.get(form.get("code") || "")
            if (!entry) {
              res.writeHead(400, { "Content-Type": "application/json" })
              res.end(JSON.stringify({ error: "invalid_grant", error_description: "Unknown code" }))
              return
            }
            const challenge = crypto.createHash("sha256").update(form.get("code_verifier") || "").digest("base64url")
            if (challenge !== entry.codeChallenge) {
              res.writeHead(400, { "Content-Type": "application/json" })
              res.end(JSON.stringify({ error: "invalid_grant", error_description: "PKCE mismatch" }))
              return
            }
            codes.delete(form.get("code"))
            const now = Math.floor(Date.now() / 1000)
            const idToken = signIdToken({
              iss: mockAuthUrl,
              aud: "auth_spec_mock",
              sub: entry.identity.sub,
              email: entry.identity.email,
              name: entry.identity.name,
              groups: entry.identity.groups,
              nonce: entry.nonce,
              exp: now + 300,
            })
            res.writeHead(200, { "Content-Type": "application/json" })
            res.end(JSON.stringify({
              id_token: idToken,
              access_token: `at_${b64u(JSON.stringify(entry.identity))}`,
              token_type: "Bearer",
            }))
            return
          }
          if (u.pathname === "/oauth/userinfo") {
            const bearer = String(req.headers.authorization || "").replace(/^Bearer\s+at_/i, "")
            const identity = JSON.parse(Buffer.from(bearer, "base64url").toString("utf8"))
            res.writeHead(200, { "Content-Type": "application/json" })
            res.end(JSON.stringify({
              sub: identity.sub,
              email: identity.email,
              name: identity.name,
              groups: identity.groups,
              allowed_apps: identity.allowed_apps,
            }))
            return
          }
          if (u.pathname === "/api/origin/verify" && req.method === "POST") {
            res.writeHead(401, { "Content-Type": "application/json" })
            res.end(JSON.stringify({ ok: false, error: "unauthorized" }))
            return
          }
          res.writeHead(404)
          res.end("not found")
        }),
      async authBaseUrl => {
        mockAuthUrl = authBaseUrl
        await withEphemeralServer(
          () =>
            createSpecServer({
              projects: [
                { slug: "spec", name: "spec", repoRoot: SPEC_ROOT, isSelf: true },
                { slug: "auth", name: "auth", repoRoot: authProjectDir },
              ],
              sessionsFile,
              authConfig: {
                publicUrl: "https://spec.example.test",
                authUrl: authBaseUrl,
                authPublicUrl: authBaseUrl,
                oidcClientId: "auth_spec_mock",
                trustProxy: true,
              },
            }),
          async specUrl => {
            assert.equal((await fetch(`${specUrl}/health`)).status, 200)
            const authRootRedir = await fetch(`${specUrl}/~auth`, { redirect: "manual" })
            assert.equal(authRootRedir.status, 302)
            assert.equal(authRootRedir.headers.get("location"), "/~auth/status")
            const statusJson = await (await fetch(`${specUrl}/~auth/status?format=json`)).json()
            assert.deepEqual(statusJson, {
              authenticated: false,
              mode: "oidc",
              email: null,
              displayName: null,
              role: null,
            })
            // Legacy /__auth/status remains active for backward compatibility
            assert.equal((await fetch(`${specUrl}/__auth/status?format=json`)).status, 200)

            // Non-HTML request to / and HTML request to /api/projects or /~spec/index.json fail closed with 401
            assert.equal((await fetch(`${specUrl}/`, { headers: { Accept: "*/*" } })).status, 401)
            assert.equal((await fetch(`${specUrl}/api/projects`, { headers: { Accept: "text/html" } })).status, 401)
            for (const machinePath of [
              "/~spec/index.json",
              "/~spec/llms.txt",
              "/~spec/comments",
              "/~spec/comments.json",
              "/~spec/base.md",
              "/~spec/base/raw",
              "/~spec/raw/README.md",
              "/~spec/asset/missing.png",
              "/~design/api/state",
            ]) {
              const mr = await fetch(`${specUrl}${machinePath}`, { headers: { Accept: "text/html" }, redirect: "manual" })
              assert.equal(mr.status, 401, `${machinePath} should return 401 not login redirect`)
            }

            // Browser HTML GET to /auth/ (project KB!) redirects to mock /oauth/authorize with PKCE S256
            const startRes = await fetch(`${specUrl}/auth/`, {
              headers: { Accept: "text/html" },
              redirect: "manual",
            })
            assert.equal(startRes.status, 302)
            const authLoc = new URL(startRes.headers.get("location"))
            assert.equal(authLoc.origin, authBaseUrl)
            assert.equal(authLoc.pathname, "/oauth/authorize")
            assert.equal(authLoc.searchParams.get("code_challenge_method"), "S256")
            assert.equal(authLoc.searchParams.get("redirect_uri"), `${specUrl}/~auth/callback`)
            const setCookies = startRes.headers.getSetCookie()
            const oidcCookie = setCookies.find(c => c.startsWith("spec_oidc="))
            assert.ok(oidcCookie)
            assert.match(oidcCookie, /Path=\/(?:;|$)/)
            assert.match(oidcCookie, /HttpOnly/)
            const oidcCookiePair = oidcCookie.split(";")[0]

            // Issue authorization code and complete callback on canonical /~auth/callback
            codes.set("code-owner", {
              codeChallenge: authLoc.searchParams.get("code_challenge"),
              nonce: authLoc.searchParams.get("nonce"),
              identity: nextIdentity,
            })
            const cbRes = await fetch(
              `${specUrl}/~auth/callback?code=code-owner&state=${encodeURIComponent(authLoc.searchParams.get("state"))}`,
              { headers: { Cookie: oidcCookiePair }, redirect: "manual" }
            )
            assert.equal(cbRes.status, 302)
            assert.equal(cbRes.headers.get("location"), "/auth/")
            const cbCookies = cbRes.headers.getSetCookie()
            const clearOidc = cbCookies.find(c => c.startsWith("spec_oidc="))
            const sidCookie = cbCookies.find(c => c.startsWith("spec_sid="))
            assert.match(clearOidc, /Max-Age=0/)
            assert.ok(sidCookie)
            assert.match(sidCookie, /Path=\/(?:;|$)/)
            const sidPair = sidCookie.split(";")[0]

            // Authenticated access to /auth/ KB, fleet /, and /api/projects
            const authKbRes = await fetch(`${specUrl}/auth/`, { headers: { Cookie: sidPair } })
            assert.equal(authKbRes.status, 200)
            assert.match(await authKbRes.text(), /Auth Project KB/)

            const fleetRes = await fetch(`${specUrl}/`, { headers: { Cookie: sidPair } })
            assert.equal(fleetRes.status, 200)
            const fleetHtml = await fleetRes.text()
            assert.match(fleetHtml, /auth: OIDC/)
            assert.match(fleetHtml, /action="\/~auth\/logout"/)

            assert.equal((await fetch(`${specUrl}/api/projects`, { headers: { Cookie: sidPair } })).status, 200)

            // Replaying state/code fails with 400
            const replayRes = await fetch(
              `${specUrl}/~auth/callback?code=code-owner&state=${encodeURIComponent(authLoc.searchParams.get("state"))}`,
              { headers: { Cookie: oidcCookiePair }, redirect: "manual" }
            )
            assert.equal(replayRes.status, 400)

            // Unauthorized member gets 403 and no spec_sid cookie (also verifies legacy /__auth/* compat)
            nextIdentity = {
              sub: "member-1",
              email: "member@example.com",
              name: "Member",
              groups: ["member"],
              allowed_apps: ["other"],
            }
            const login2 = await fetch(`${specUrl}/__auth/login?return_to=/`, { redirect: "manual" })
            const authLoc2 = new URL(login2.headers.get("location"))
            assert.equal(authLoc2.searchParams.get("redirect_uri"), `${specUrl}/~auth/callback`)
            const oidcCookie2 = login2.headers.getSetCookie().find(c => c.startsWith("spec_oidc=")).split(";")[0]
            codes.set("code-member", {
              codeChallenge: authLoc2.searchParams.get("code_challenge"),
              nonce: authLoc2.searchParams.get("nonce"),
              identity: nextIdentity,
            })
            const denyCb = await fetch(
              `${specUrl}/__auth/callback?code=code-member&state=${encodeURIComponent(authLoc2.searchParams.get("state"))}`,
              { headers: { Cookie: oidcCookie2 }, redirect: "manual" }
            )
            assert.equal(denyCb.status, 403)
            assert.ok(!denyCb.headers.getSetCookie().some(c => c.startsWith("spec_sid=") && !c.includes("Max-Age=0")))

            // Cross-origin logout rejected; same-origin logout revokes session
            const badLogout = await fetch(`${specUrl}/~auth/logout`, {
              method: "POST",
              headers: { Cookie: sidPair, Origin: "https://evil.example" },
            })
            assert.equal(badLogout.status, 403)

            const goodLogout = await fetch(`${specUrl}/~auth/logout`, {
              method: "POST",
              headers: { Cookie: sidPair, Origin: specUrl },
              redirect: "manual",
            })
            assert.equal(goodLogout.status, 200)
            assert.equal((await fetch(`${specUrl}/api/projects`, { headers: { Cookie: sidPair } })).status, 401)
          }
        )
      }
    )
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("fleet console wires audit, design, and auth chips as labeled clickable bridge links with safe overrides and fallbacks", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-tool-bridges-"))
  const auditDir = path.join(tmp, "audit")
  const hcDir = path.join(tmp, "hc-app")
  const customDir = path.join(tmp, "custom-app")
  for (const d of [auditDir, hcDir, customDir]) {
    fs.mkdirSync(path.join(d, "docs"), { recursive: true })
    fs.writeFileSync(path.join(d, "docs/README.md"), "# Doc\n")
  }

  try {
    // 1. Derived sibling console URLs + per-project override (rejecting unsafe javascript: URL) + Hack Club project
    await withEphemeralServer(
      () =>
        createSpecServer({
          projects: [
            { slug: "spec", name: "spec", repoRoot: SPEC_ROOT, isSelf: true, tools: ["spec", "audit", "design", "auth"] },
            {
              slug: "custom-app",
              name: "Custom App",
              repoRoot: customDir,
              ownership: "personal",
              tools: ["spec", "audit", "design", "auth", "palette"],
              toolUrls: {
                audit: "javascript:alert(1)",
                design: "https://tokens.example.test/custom-app",
              },
            },
            {
              slug: "hc-app",
              name: "HC App",
              repoRoot: hcDir,
              ownership: "hackclub",
              tools: ["spec"],
            },
          ],
          authConfig: { publicUrl: "https://spec.example.test", trustProxy: false },
          toolUrls: { audit: "https://audit.example.test", design: "https://design.example.test", auth: "https://auth.example.test" },
        }),
      async baseUrl => {
        const api = await (await fetch(`${baseUrl}/api/projects`)).json()
        const specProj = api.projects.find(p => p.slug === "spec")
        assert.equal(specProj.toolLinks.audit.href, "https://audit.example.test/spec/")
        assert.equal(specProj.toolLinks.design.href, "https://design.example.test/")
        assert.equal(specProj.toolLinks.auth.href, "https://auth.example.test/apps/spec")

        const customProj = api.projects.find(p => p.slug === "custom-app")
        assert.equal(customProj.toolLinks.audit.href, "https://audit.example.test/custom-app/")
        assert.equal(customProj.toolLinks.design.href, "https://tokens.example.test/custom-app")
        assert.equal(customProj.toolLinks.design.source, "project")
        assert.equal(customProj.toolLinks.palette, undefined)

        const hcProj = api.projects.find(p => p.slug === "hc-app")
        assert.deepEqual(hcProj.toolLinks, {})

        const html = await (await fetch(`${baseUrl}/`)).text()
        assert.match(html, /<a class="in-btn in-btn--sm pill tool-link" data-tool-bridge="audit" href="https:\/\/audit\.example\.test\/spec\/" target="_blank" rel="noopener noreferrer" aria-label="Open audit dashboard for spec \(opens in new tab\)">audit <span class="tool-link__icon" aria-hidden="true">↗<\/span><\/a>/)
        assert.match(html, /<a class="in-btn in-btn--sm pill tool-link" data-tool-bridge="design" href="https:\/\/design\.example\.test\/" target="_blank" rel="noopener noreferrer" aria-label="Open design system console for spec \(opens in new tab\)">design <span class="tool-link__icon" aria-hidden="true">↗<\/span><\/a>/)
        assert.match(html, /<a class="in-btn in-btn--sm pill tool-link" data-tool-bridge="auth" href="https:\/\/auth\.example\.test\/apps\/spec" target="_blank" rel="noopener noreferrer" aria-label="Open auth settings for spec \(opens in new tab\)">auth <span class="tool-link__icon" aria-hidden="true">↗<\/span><\/a>/)
        assert.match(html, /href="https:\/\/tokens\.example\.test\/custom-app"/)
        assert.doesNotMatch(html, /javascript:alert/)
        assert.match(html, /<span class="in-chip pill">spec<\/span>/)
        assert.match(html, /<span class="in-chip in-chip--info pill--info pill">personal<\/span>/)
        assert.match(html, /<span class="in-chip pill">palette<\/span>/)
        const cardMatches = [...html.matchAll(/<article class="in-panel card" data-project-card aria-labelledby="([^"]+)">([\s\S]*?)<\/article>/g)]
        assert.ok(cardMatches.length >= 2, `Expected multiple project cards, got ${cardMatches.length}`)
        assert.match(html, /\.card__meta,\s*\.card__tools,\s*\.card__previews\s*\{\s*display:\s*flex;\s*flex-wrap:\s*wrap;/)
        const seenTitleIds = new Set()
        for (const [, labelledBy, body] of cardMatches) {
          assert.ok(!seenTitleIds.has(labelledBy), `Duplicate card title id: ${labelledBy}`)
          seenTitleIds.add(labelledBy)
          assert.match(body, new RegExp(`<h3 id="${labelledBy}" class="in-heading card__title">`))
          assert.match(body, new RegExp(`<a class="in-btn card__cta" href="[^"]+" aria-describedby="${labelledBy}">Open knowledgebase<\\/a>`))
          const metaMatch = /<div class="card__meta">([\s\S]*?)<\/div>/.exec(body)
          assert.ok(metaMatch, `${labelledBy} missing .card__meta`)
          assert.doesNotMatch(metaMatch[1], /<a\b|tool-link/, `${labelledBy} .card__meta must contain only passive badges`)
          const toolsMatch = /<div class="card__tools">([\s\S]*?)<\/div>/.exec(body)
          if (labelledBy === "project-card-title-spec" || labelledBy === "project-card-title-custom-app") {
            assert.ok(toolsMatch, `${labelledBy} missing .card__tools`)
            assert.ok(metaMatch.index < toolsMatch.index, `${labelledBy} .card__meta must appear before .card__tools`)
            assert.match(metaMatch[1], /<span class="in-chip in-chip--info pill--info pill">personal<\/span>/)
            assert.match(metaMatch[1], /<span class="in-chip pill">spec<\/span>/)
            if (labelledBy === "project-card-title-custom-app") {
              assert.match(metaMatch[1], /<span class="in-chip pill">palette<\/span>/)
            }
            assert.match(toolsMatch[1], /data-tool-bridge="audit"/)
            assert.match(toolsMatch[1], /data-tool-bridge="design"/)
            if (labelledBy === "project-card-title-spec") {
              assert.match(toolsMatch[1], /data-tool-bridge="auth"/)
            }
            assert.doesNotMatch(toolsMatch[1], /in-chip/, `${labelledBy} .card__tools must not contain passive .in-chip badges`)
          } else if (labelledBy === "project-card-title-hc-app") {
            assert.match(metaMatch[1], /<span class="in-chip in-chip--warn pill--custom pill">hackclub<\/span>/)
            assert.match(metaMatch[1], /<span class="in-chip pill">spec<\/span>/)
            assert.equal(toolsMatch, null, `${labelledBy} must omit empty .card__tools`)
          }
        }
      }
    )

    // 2. No console URLs -> local KB fallback for registered sibling, repo fallback for unregistered tools
    await withEphemeralServer(
      () =>
        createSpecServer({
          projects: [
            { slug: "spec", name: "spec", repoRoot: SPEC_ROOT, isSelf: true, tools: ["spec", "audit", "design", "auth"] },
            { slug: "audit", name: "audit", repoRoot: auditDir, ownership: "personal", tools: ["spec"] },
          ],
          authConfig: { trustProxy: false },
          toolUrls: { audit: null, design: null, auth: null },
        }),
      async baseUrl => {
        const html = await (await fetch(`${baseUrl}/`)).text()
        assert.match(html, /<a class="in-btn in-btn--sm pill tool-link" data-tool-bridge="audit" href="\/audit\/" aria-label="Open audit knowledgebase">audit<\/a>/)
        assert.match(html, /<a class="in-btn in-btn--sm pill tool-link" data-tool-bridge="design" href="https:\/\/github\.com\/polytroper\/design" target="_blank" rel="noopener noreferrer" aria-label="Open design tool repository for spec \(opens in new tab\)">design <span class="tool-link__icon" aria-hidden="true">↗<\/span><\/a>/)
        assert.match(html, /<a class="in-btn in-btn--sm pill tool-link" data-tool-bridge="auth" href="https:\/\/github\.com\/polytroper\/auth" target="_blank" rel="noopener noreferrer" aria-label="Open auth tool repository for spec \(opens in new tab\)">auth <span class="tool-link__icon" aria-hidden="true">↗<\/span><\/a>/)
      }
    )
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("topbar collapses on multi-link routes, stays uncollapsed on single-link routes, and unsticks on narrow/short viewports", async () => {
  await withEphemeralServer(
    () =>
      createSpecServer({
        projects: [{ slug: "spec", name: "spec", repoRoot: SPEC_ROOT, isSelf: true }],
        authConfig: { trustProxy: false },
      }),
    async baseUrl => {
      for (const route of ["/", "/spec/", "/setup", "/base"]) {
        const html = await (await fetch(`${baseUrl}${route}`)).text()
        assert.match(html, /<header class="topbar in-topbar">/, `${route} missing <header class="topbar in-topbar">`)
        assert.match(html, /class="topbar__inner topbar__inner--collapsible" data-topbar/, `${route} missing collapsible topbar`)
        assert.match(html, /aria-expanded="false" aria-controls="topbar-nav" data-nav-toggle/, `${route} missing toggle attrs`)
        assert.match(html, /<button type="button" class="in-btn in-btn--sm topbar__toggle"/, `${route} toggle must use .topbar__toggle`)
        assert.doesNotMatch(html, /<button[^>]*class="[^"]*\bnav-link\b[^"]*"[^>]*data-nav-toggle/, `${route} toggle must not use .nav-link`)
        assert.match(html, /<noscript><style>\.topbar__inner--collapsible \.topbar__right\{display:flex!important\}\.topbar__toggle\{display:none!important\}<\/style><\/noscript>/, `${route} missing noscript fallback`)
        assert.match(html, /querySelector\("\[data-nav-toggle\]"\)/, `${route} missing TOPBAR_CLIENT_JS`)
        assert.match(html, /@media \(max-width: 640px\), \(max-width: 900px\) and \(max-height: 480px\) \{\s*\.topbar \{ position: static; \}/, `${route} missing static topbar media query`)
        assert.match(html, /@media \(max-width: 640px\) \{[\s\S]*?\.topbar__inner--collapsible \{[^}]*position: relative;/, `${route} missing positioned collapsible topbar wrapper`)
        assert.match(html, /\.topbar__inner--collapsible\.is-open \.topbar__right \{[^}]*position: absolute;[^}]*z-index: 60;[^}]*background-color: var\(--in-raised\);[^}]*border: 1px solid var\(--in-control-border\);/, `${route} missing anchored overlay Menu dropdown CSS`)
      }

      for (const route of ["/~auth/status", "/__auth/status", "/does-not-exist"]) {
        const html = await (await fetch(`${baseUrl}${route}`)).text()
        const bodyHtml = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html)?.[1] || ""
        assert.doesNotMatch(bodyHtml, /topbar__inner--collapsible/, `${route} should not collapse single-link topbar`)
        assert.doesNotMatch(bodyHtml, /data-nav-toggle/, `${route} should not render nav toggle`)
      }
    }
  )
})

test("all rendered pages expose skip-to-main-content as first interactive control targeting focusable #main", async () => {
  await withEphemeralServer(
    () =>
      createSpecServer({
        projects: [{ slug: "spec", name: "spec", repoRoot: SPEC_ROOT, isSelf: true }],
        authConfig: { trustProxy: false },
      }),
    async baseUrl => {
      const routes = [
        { path: "/", status: 200 },
        { path: "/spec/", status: 200 },
        { path: "/base", status: 200 },
        { path: "/setup", status: 200 },
        { path: "/~auth/status", status: 200 },
        { path: "/__auth/status", status: 200 },
        { path: "/does-not-exist-route", status: 404 },
      ]
      for (const route of routes) {
        const res = await fetch(`${baseUrl}${route.path}`)
        assert.equal(res.status, route.status, `${route.path} returned ${res.status}`)
        const html = await res.text()
        const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html)
        assert.ok(bodyMatch, `${route.path} missing <body>`)
        const bodyHtml = bodyMatch[1]

        const skipTag = '<a class="skip-link" href="#main">Skip to main content</a>'
        const skipIdx = bodyHtml.indexOf(skipTag)
        assert.ok(skipIdx >= 0, `${route.path} missing skip-link`)

        const firstInteractive = /<(?:a|button|input|select|textarea|summary)\b[^>]*>/i.exec(bodyHtml)
        assert.ok(firstInteractive, `${route.path} missing interactive elements`)
        assert.equal(firstInteractive.index, skipIdx, `${route.path} skip-link is not the first interactive element`)

        const headerIdx = bodyHtml.indexOf('<header class="topbar')
        const headerEndIdx = bodyHtml.indexOf("</header>")
        assert.ok(headerIdx > skipIdx, `${route.path} skip-link must precede header`)

        const mainIdx = bodyHtml.indexOf('<main id="main" tabindex="-1"')
        assert.ok(mainIdx > headerEndIdx, `${route.path} missing focusable <main id="main" tabindex="-1"> after </header>`)

        assert.doesNotMatch(html, /\btabindex="[1-9]/i, `${route.path} contains positive tabindex`)

        assert.match(html, /\.skip-link:focus-visible/, `${route.path} missing .skip-link:focus-visible style`)
        assert.match(html, /position:\s*fixed/, `${route.path} missing viewport-fixed skip-link style`)
        assert.match(html, /scroll-margin-top:/, `${route.path} missing scroll-margin-top for #main`)
      }
    }
  )
})

test("KB sidebar collapses secondary groups by default, expands active branch, and sets target heights", async () => {
  await withEphemeralServer(
    () =>
      createSpecServer({
        projects: [{ slug: "spec", name: "spec", repoRoot: SPEC_ROOT, isSelf: true }],
        authConfig: { trustProxy: false },
      }),
    async baseUrl => {
      const overviewHtml = await (await fetch(`${baseUrl}/spec/`)).text()
      assert.match(overviewHtml, /<details class="in-tree-group kb__dgroup">\s*<summary class="kb__group kb__dgroup-head">Interface guides/)
      assert.match(overviewHtml, /<details class="in-tree-group kb__dgroup">\s*<summary class="kb__group kb__dgroup-head">Decisions/)
      assert.doesNotMatch(overviewHtml, /<details class="in-tree-group kb__dgroup" open/)

      assert.match(overviewHtml, /\.kb__dgroup:not\(\[open\]\) > :not\(summary\),\s*\.kb__dir:not\(\[open\]\) > :not\(summary\) \{\s*display: none;/)
      assert.match(overviewHtml, /\.kb__nav-toggle \{[^}]*background-color: var\(--in-raised\);[^}]*color: var\(--in-ink\);[^}]*border: 1px solid var\(--in-control-border\);/)
      assert.match(overviewHtml, /@media \(max-width: 1080px\) \{[\s\S]*?\.kb__nav,\s*\.kb__comments \{[^}]*position: relative;[^}]*top: auto;[^}]*overflow: visible;/)
      assert.match(overviewHtml, /\.nav-link \{[^}]*min-height: 36px;/)
      assert.match(overviewHtml, /\.kb__link \{[^}]*min-height: 36px;/)
      assert.match(overviewHtml, /\.dev-drawer__toggle \{[^}]*min-height: 36px;/)
      assert.match(overviewHtml, /\.dev-drawer__link \{[^}]*min-height: 36px;/)
      assert.match(overviewHtml, /\.kb__crumbs a \{[^}]*min-height: 36px;/)
      assert.doesNotMatch(overviewHtml, /\.kb-ai-bar/)
      assert.match(overviewHtml, /@media \(max-width: 640px\) \{[\s\S]*?\.kb__dgroup-head,[\s\S]*?\.kb__dir-head,[\s\S]*?\.kb__crumbs a[\s\S]*?min-height: 44px;/)
      assert.match(overviewHtml, /@media \(pointer: coarse\) \{[\s\S]*?\.kb__link[\s\S]*?\.dev-drawer__toggle[\s\S]*?\.dev-drawer__link[\s\S]*?min-height: 44px;/)

      const guideHtml = await (await fetch(`${baseUrl}/spec/ui/kb-reader/README`)).text()
      assert.match(guideHtml, /<details class="in-tree-group kb__dgroup" open data-default-open="true">\s*<summary class="kb__group kb__dgroup-head">Interface guides/)
      assert.match(guideHtml, /<details class="in-tree-group kb__dir" open data-default-open="true">\s*<summary class="kb__dir-head"[^>]*><span class="kb__dir-name">KB reader<\/span><\/summary>/)
      assert.match(guideHtml, /<details class="in-tree-group kb__dgroup">\s*<summary class="kb__group kb__dgroup-head">Decisions/)

      const decisionHtml = await (await fetch(`${baseUrl}/spec/decisions/README`)).text()
      assert.match(decisionHtml, /<details class="in-tree-group kb__dgroup" open data-default-open="true">\s*<summary class="kb__group kb__dgroup-head">Decisions/)
      assert.match(decisionHtml, /<details class="in-tree-group kb__dgroup">\s*<summary class="kb__group kb__dgroup-head">Interface guides/)
    }
  )
})

test("navigation is deduplicated, plumbing moves into collapsible dev drawers, primary CTAs surface per card, and toolkitLinks are safe and opt-in", async () => {
  await withEphemeralServer(
    () =>
      createSpecServer({
        projects: [{ slug: "spec", name: "spec", repoRoot: SPEC_ROOT, isSelf: true, tools: ["spec", "audit", "design", "auth"] }],
        authConfig: { trustProxy: false },
      }),
    async baseUrl => {
      const countHref = (html, href) => (html.match(new RegExp(`href="${href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`, "g")) || []).length
      const fleetHtml = await (await fetch(`${baseUrl}/`)).text()

      for (const href of ["/base", "/setup", "/spec/", "/spec/index.json", "/spec/llms.txt", "/api/projects", "/base.md"]) {
        assert.equal(countHref(fleetHtml, href), 1, `Expected href="${href}" exactly once on /, got ${countHref(fleetHtml, href)}`)
      }

      const headerHtml = /<header class="topbar in-topbar">([\s\S]*?)<\/header>/.exec(fleetHtml)?.[1] || ""
      assert.match(headerHtml, /href="\/base"/)
      assert.match(headerHtml, /href="\/setup"/)
      assert.doesNotMatch(headerHtml, /href="\/spec\/"/)
      assert.doesNotMatch(fleetHtml, /class="toolkit-menu"/)

      const heroHtml = /<section class="in-panel in-panel--focal hero">([\s\S]*?)<\/section>/.exec(fleetHtml)?.[1] || ""
      assert.match(heroHtml, /<h1 class="in-heading hero__title">Knowledgebase console<\/h1>/)
      assert.doesNotMatch(heroHtml, /spec knowledgebase console/i)
      assert.doesNotMatch(heroHtml, /href="\/base"/)
      assert.doesNotMatch(heroHtml, /href="\/setup"/)
      assert.doesNotMatch(heroHtml, /design:|auth:/)

      const cardMatch = /<article class="in-panel card" data-project-card([^>]*)>([\s\S]*?)<\/article>/.exec(fleetHtml)
      assert.ok(cardMatch, "Expected project card on /")
      assert.match(cardMatch[1], /aria-labelledby="project-card-title-spec"/)
      const cardHtml = cardMatch[2]
      assert.match(cardHtml, /<h3 id="project-card-title-spec" class="in-heading card__title">spec<\/h3>/)
      assert.match(cardHtml, /<a class="in-btn card__cta" href="\/spec\/" aria-describedby="project-card-title-spec">Open knowledgebase<\/a>/)
      assert.doesNotMatch(cardHtml, /aria-label="Open spec KB"/)
      assert.doesNotMatch(cardHtml, />Open KB</)
      assert.doesNotMatch(cardHtml, /index\.json|llms\.txt/)

      assert.doesNotMatch(fleetHtml, /Developer &(?:amp;)? AI endpoints/)
      const footerHtml = /<footer class="site-footer">([\s\S]*?)<\/footer>/.exec(fleetHtml)?.[1] || ""
      const footerDrawers = [...footerHtml.matchAll(/<details class="dev-drawer">([\s\S]*?)<\/details>/g)].map(m => m[1])
      assert.equal(footerDrawers.length, 2, `Expected 2 footer disclosures on /, got ${footerDrawers.length}`)
      assert.match(footerDrawers[0], /<summary class="in-btn in-btn--ghost in-btn--sm dev-drawer__toggle">Runtime<\/summary>/)
      assert.match(footerDrawers[0], /auth:/)
      assert.doesNotMatch(footerDrawers[0], /api\/projects/)
      assert.match(footerDrawers[1], /<summary class="in-btn in-btn--ghost in-btn--sm dev-drawer__toggle">Endpoints<\/summary>/)
      assert.match(footerDrawers[1], /api\/projects/)
      assert.match(footerDrawers[1], /base\.md/)
      assert.match(footerDrawers[1], /\/spec\/index\.json/)
      assert.match(footerDrawers[1], /\/spec\/llms\.txt/)
      assert.doesNotMatch(footerDrawers[1], /auth:/)

      const fleetStyle = /<style>([\s\S]*?)<\/style>/.exec(fleetHtml)?.[1] || ""
      assert.match(fleetStyle, /\.site-footer \.dev-drawer\s*\{[^}]*position:\s*relative;/)
      assert.match(
        fleetStyle,
        /\.site-footer \.dev-drawer > \.dev-drawer__body\s*\{[^}]*position:\s*absolute;[^}]*right:\s*0;[^}]*bottom:\s*calc\(100% \+ 0\.5rem\);[^}]*background-color:\s*var\(--in-panel\);[^}]*border:\s*1px solid var\(--in-hairline\);/
      )
      const mobileCss = /@media \(max-width: 640px\)\s*\{([\s\S]*)/.exec(fleetStyle)?.[1] || ""
      assert.match(mobileCss, /\.site-footer \.dev-drawer > \.dev-drawer__body\s*\{[^}]*position:\s*static;/)
      assert.ok(fleetHtml.includes('querySelectorAll(".site-footer .dev-drawer")'), "Expected footer drawer popover script on /")

      const kbHtml = await (await fetch(`${baseUrl}/spec/`)).text()
      const articleIdx = kbHtml.indexOf('<article class="in-panel in-prose-doc kb__content prose"')
      const drawerIdx = kbHtml.indexOf('<details class="dev-drawer kb-dev-drawer">')
      assert.ok(articleIdx > 0 && drawerIdx > articleIdx, "Expected kb-dev-drawer after article on /spec/")
      assert.doesNotMatch(kbHtml, /class="kb-ai-bar"/)
      assert.ok(!kbHtml.includes('querySelectorAll(".site-footer .dev-drawer")'), "Did not expect footer drawer popover script on /spec/")

      const baseHtml = await (await fetch(`${baseUrl}/base`)).text()
      assert.doesNotMatch(baseHtml, /Developer &(?:amp;)? AI endpoints/)
      const baseHeader = /<header class="topbar in-topbar">([\s\S]*?)<\/header>/.exec(baseHtml)?.[1] || ""
      assert.doesNotMatch(baseHeader, /base\.md/)
      const baseFooter = /<footer class="site-footer">([\s\S]*?)<\/footer>/.exec(baseHtml)?.[1] || ""
      assert.match(baseFooter, /<details class="dev-drawer">/)
      assert.match(baseFooter, /<summary class="in-btn in-btn--ghost in-btn--sm dev-drawer__toggle">Endpoints<\/summary>/)
      assert.match(baseFooter, /href="\/base\.md"/)
      assert.match(baseFooter, /href="\/api\/base"/)
      assert.doesNotMatch(baseFooter, /<span class="dev-drawer__label">Endpoints<\/span>/)
      assert.ok(baseHtml.includes('querySelectorAll(".site-footer .dev-drawer")'), "Expected footer drawer popover script on /base")

      const setupHtml = await (await fetch(`${baseUrl}/setup`)).text()
      const setupHeader = /<header class="topbar in-topbar">([\s\S]*?)<\/header>/.exec(setupHtml)?.[1] || ""
      assert.doesNotMatch(setupHeader, /href="\/spec\/"/)
      assert.match(setupHtml, /class="in-btn in-btn--submit"/)
      assert.ok(!setupHtml.includes('querySelectorAll(".site-footer .dev-drawer")'), "Did not expect footer drawer popover script on /setup")
      const emptyRepoList = /<div id="repo-list" class="repo-list" data-ssr-repos="1">([\s\S]*?)<\/div>\s*<\/div>/.exec(setupHtml)?.[1] || ""
      assert.ok(emptyRepoList.includes('<p class="in-empty empty-state">No git repositories discovered in configured scan directories.</p>'))
      assert.doesNotMatch(emptyRepoList, /Loading repositories\.\.\./)
      assert.ok(setupHtml.includes('repoListEl.dataset.ssrRepos !== "1"'))
      assert.ok(setupHtml.includes('placeholder="Select a discovered repo or enter a path"'))
      assert.doesNotMatch(setupHtml, /on the left/i)
      const setupStyle = /<style>([\s\S]*?)<\/style>/.exec(setupHtml)?.[1] || ""
      assert.match(
        setupStyle,
        /\.in-input,\s*\.in-select\s*\{[\s\S]*?width:\s*100%;[\s\S]*?box-sizing:\s*border-box;/
      )
      assert.match(setupStyle, /\.repo-list\s*\{[\s\S]*?min-height:\s*88px;/)
    }
  )

  await withEphemeralServer(
    () =>
      createSpecServer({
        projects: [{ slug: "spec", name: "spec", repoRoot: SPEC_ROOT, isSelf: true }],
        authConfig: { publicUrl: "https://spec.example.test", trustProxy: false },
        toolkitLinks: [
          { label: "Self", url: "https://spec.example.test/" },
          { label: "Audit", url: "https://audit.example.test" },
          { label: "Bad", url: "javascript:alert(1)" },
          { label: "Auth", url: "https://auth.example.test/apps" },
          { label: "Dup", url: "https://audit.example.test/" },
        ],
      }),
    async baseUrl => {
      const fleetHtml = await (await fetch(`${baseUrl}/`)).text()
      assert.match(fleetHtml, /<details class="toolkit-menu">/)
      assert.match(fleetHtml, /href="https:\/\/audit\.example\.test\/"/)
      assert.match(fleetHtml, /href="https:\/\/auth\.example\.test\/apps"/)
      assert.doesNotMatch(fleetHtml, />Self</)
      assert.doesNotMatch(fleetHtml, />Dup</)
      assert.doesNotMatch(fleetHtml, /javascript:alert/)
    }
  )
})

test("Indium unauthenticated /~design assets, light mode, fleet icons vs manimator exclusion, and embedded /~spec fallback", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-indium-test-"))
  const manimatorDir = path.join(tmp, "manimator")
  const personalDir = path.join(tmp, "dash-app")
  for (const d of [manimatorDir, personalDir]) {
    fs.mkdirSync(path.join(d, "docs"), { recursive: true })
    fs.writeFileSync(path.join(d, "docs/README.md"), "# Demo\n\nBody text.\n")
  }

  try {
    // 1. Under active auth (fail-closed), public /~design/{tokens.css,indium.css,fonts/*,icons/*} return 200
    //    while interactive /~design/ redirects (302), /~design/api/state returns 401, and manimator icon returns 404.
    await withEphemeralServer(
      () =>
        createSpecServer({
          selfRoot: SPEC_ROOT,
          authConfig: {
            publicUrl: "https://spec.example.test",
            authUrl: "http://127.0.0.1:4140",
            authPublicUrl: "https://auth.example.test",
            oidcClientId: "auth_spec_mock",
            trustProxy: true,
          },
        }),
      async baseUrl => {
        for (const asset of [
          "/~design/tokens.css",
          "/~design/indium.css",
          "/~design/indium.js",
          "/~design/fonts/inter.css",
          "/~design/icons/spec-favicon.svg",
          "/~design/icons/spec.svg",
        ]) {
          const r = await fetch(`${baseUrl}${asset}`, { redirect: "manual" })
          assert.equal(r.status, 200, `${asset} must return 200 unauthenticated, got ${r.status}`)
        }
        const indiumJsRes = await fetch(`${baseUrl}/~design/indium.js`, { redirect: "manual" })
        assert.equal(indiumJsRes.status, 200)
        assert.equal(indiumJsRes.headers.get("content-type"), "text/javascript; charset=utf-8")
        const indiumJsEtag = indiumJsRes.headers.get("etag")
        assert.ok(indiumJsEtag, "expected ETag on /~design/indium.js")
        const indiumJsBody = await indiumJsRes.text()
        assert.match(indiumJsBody, /getAuraRadiusPx/)
        assert.match(indiumJsBody, /data-in-card-ripple/)

        const indiumJsNotMod = await fetch(`${baseUrl}/~design/indium.js`, {
          headers: { "If-None-Match": indiumJsEtag },
          redirect: "manual",
        })
        assert.equal(indiumJsNotMod.status, 304)

        const indiumJsHead = await fetch(`${baseUrl}/~design/indium.js`, { method: "HEAD", redirect: "manual" })
        assert.equal(indiumJsHead.status, 200)
        assert.equal(indiumJsHead.headers.get("content-type"), "text/javascript; charset=utf-8")
        assert.equal(await indiumJsHead.text(), "")

        const indiumJsPost = await fetch(`${baseUrl}/~design/indium.js`, { method: "POST", redirect: "manual" })
        assert.notEqual(indiumJsPost.status, 200, "POST /~design/indium.js must remain fail-closed")
        assert.ok(indiumJsPost.status === 401 || indiumJsPost.status === 302, `expected 401 or 302, got ${indiumJsPost.status}`)

        const indiumCssBody = await (await fetch(`${baseUrl}/~design/indium.css`, { redirect: "manual" })).text()
        assert.match(indiumCssBody, /--in-divider-l:\s*28;/)
        assert.match(indiumCssBody, /data-in-card-ripple="1"/)

        const maniIcon = await fetch(`${baseUrl}/~design/icons/manimator.svg`, { redirect: "manual" })
        assert.equal(maniIcon.status, 404)
        const apiState = await fetch(`${baseUrl}/~design/api/state`, { redirect: "manual" })
        assert.equal(apiState.status, 401)
        const pgRes = await fetch(`${baseUrl}/~design/`, { headers: { Accept: "text/html" }, redirect: "manual" })
        assert.equal(pgRes.status, 302)
        assert.match(pgRes.headers.get("location") || "", /^https:\/\/auth\.example\.test\/login\?/)

        const statusHtml = await (await fetch(`${baseUrl}/~auth/status`)).text()
        assert.match(statusHtml, /data-indium-app="spec" data-indium-mode="dark"/)
        assert.match(statusHtml, /href="\/~design\/tokens\.css"/)
        assert.match(statusHtml, /href="\/~design\/indium\.css"/)
        assert.match(statusHtml, /<script type="module" src="\/~design\/indium\.js"><\/script>/)
        assert.match(statusHtml, /href="\/~design\/icons\/spec-favicon\.svg"/)
        assert.match(statusHtml, /data-fleet-icon="spec"/)
      }
    )

    // 2. Fleet card icons for personal apps vs neutral monogram for manimator and Hack Club repos + ?mode=light
    await withEphemeralServer(
      () =>
        createSpecServer({
          projects: [
            { slug: "spec", name: "spec", repoRoot: SPEC_ROOT, isSelf: true },
            { slug: "dash", name: "dash", repoRoot: personalDir, ownership: "personal", tools: ["spec"] },
            { slug: "manimator", name: "manimator", repoRoot: manimatorDir, ownership: "hackclub", themePolicy: "project-custom", tools: ["spec"] },
          ],
          authConfig: { trustProxy: false },
        }),
      async baseUrl => {
        const html = await (await fetch(`${baseUrl}/`)).text()
        assert.match(html, /<script type="module" src="\/~design\/indium\.js"><\/script>/)
        assert.match(html, /data-card-icon="spec"/)
        assert.match(html, /data-fleet-icon="spec"/)
        assert.match(html, /data-card-icon="dash"/)
        assert.match(html, /data-fleet-icon="dash"/)
        assert.match(html, /data-card-monogram="manimator"/)
        assert.doesNotMatch(html, /data-fleet-icon="manimator"/)
        assert.doesNotMatch(html, /data-card-icon="manimator"/)

        for (const route of ["/spec/", "/~spec/", "/base", "/setup"]) {
          const routeHtml = await (await fetch(`${baseUrl}${route}`)).text()
          assert.match(routeHtml, /<script type="module" src="\/~design\/indium\.js"><\/script>/, `expected indium.js on ${route}`)
        }

        const lightHtml = await (await fetch(`${baseUrl}/?mode=light`)).text()
        assert.match(lightHtml, /data-indium-mode="light"/)
        assert.match(lightHtml, /spec-favicon\.svg\?mode=light/)
      }
    )

    // 3. Embedded /~spec/ on Hack Club manimator emits ZERO /~design/ or indium.js URLs and renders self-contained fallback CSS
    const maniMw = createSpecMiddleware({ rootDir: manimatorDir, autoSync: false })
    await withEphemeralServer(
      () => http.createServer((req, res) => maniMw(req, res, () => { res.writeHead(404); res.end("not found") })),
      async baseUrl => {
        const res = await fetch(`${baseUrl}/~spec/`)
        assert.equal(res.status, 200)
        const html = await res.text()
        assert.ok(!html.includes("/~design/"), "embedded manimator /~spec/ must never reference /~design/")
        assert.ok(!html.includes("indium.js"), "embedded manimator /~spec/ must never reference indium.js")
        assert.match(html, /--in-shell:/)
        assert.match(html, /class="in-app-shell in-shell"/)
        assert.match(html, /class="in-tree-link kb__link/)
        assert.match(html, /data-card-monogram="manimator"/)
        assert.doesNotMatch(html, /data-fleet-icon="manimator"/)
      }
    )

    // 4. Embedded /~spec/ on a personal repo WITH design.config.json + vendor/design emits /~design/indium.js;
    //    without designAssetsBase it emits zero /~design/ or indium.js tags.
    const designHostDir = path.join(tmp, "design-host")
    fs.mkdirSync(path.join(designHostDir, "docs"), { recursive: true })
    fs.writeFileSync(path.join(designHostDir, "docs/README.md"), "# Design Host\n\nBody.\n")
    fs.writeFileSync(path.join(designHostDir, "design.config.json"), JSON.stringify({ palette: "indium", design: "indium", app: "dash", basePath: "/~design" }))
    fs.mkdirSync(path.join(designHostDir, "vendor/design/systems/indium/raw"), { recursive: true })
    fs.mkdirSync(path.join(designHostDir, "vendor/design/adapters"), { recursive: true })
    fs.writeFileSync(path.join(designHostDir, "vendor/design/systems/indium/raw/system.css"), "/* stub */\n")
    fs.writeFileSync(path.join(designHostDir, "vendor/design/adapters/node.mjs"), "export function createDesignMiddleware(){}\n")
    const designHostMw = createSpecMiddleware({ rootDir: designHostDir, autoSync: false })
    await withEphemeralServer(
      () => http.createServer((req, res) => designHostMw(req, res, () => { res.writeHead(404); res.end("not found") })),
      async baseUrl => {
        const html = await (await fetch(`${baseUrl}/~spec/`)).text()
        assert.match(html, /<script type="module" src="\/~design\/indium\.js"><\/script>/)
      }
    )
    const noDesignHostMw = createSpecMiddleware({ rootDir: personalDir, autoSync: false })
    await withEphemeralServer(
      () => http.createServer((req, res) => noDesignHostMw(req, res, () => { res.writeHead(404); res.end("not found") })),
      async baseUrl => {
        const html = await (await fetch(`${baseUrl}/~spec/`)).text()
        assert.ok(!html.includes("/~design/"), "embedded personal host without vendor/design must not reference /~design/")
        assert.ok(!html.includes("indium.js"), "embedded personal host without vendor/design must not reference indium.js")
      }
    )
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("public /favicon.svg, dev server favicons, embedded 7 personal fleet icons, manimator 204, and non-fleet fallback", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-favicon-test-"))
  const fleetSlugs = ["dash", "spec", "design", "auth", "audit", "sims", "zip"]
  const fleetDirs = {}
  for (const slug of fleetSlugs) {
    const dir = path.join(tmp, slug)
    fs.mkdirSync(path.join(dir, "docs"), { recursive: true })
    fs.writeFileSync(path.join(dir, "docs/README.md"), `# ${slug}\n\nHello.\n`)
    fs.writeFileSync(path.join(dir, "spec.config.json"), JSON.stringify({ slug, name: slug, ownership: "personal" }))
    fleetDirs[slug] = dir
  }
  const manimatorDir = path.join(tmp, "manimator")
  fs.mkdirSync(path.join(manimatorDir, "docs"), { recursive: true })
  fs.writeFileSync(path.join(manimatorDir, "docs/README.md"), "# manimator\n\nHack Club app.\n")
  fs.writeFileSync(
    path.join(manimatorDir, "spec.config.json"),
    JSON.stringify({ slug: "manimator", name: "manimator", ownership: "hackclub", themePolicy: "project-custom" })
  )

  const isolatedSpecRoot = path.join(tmp, "isolated-spec")
  fs.mkdirSync(path.join(isolatedSpecRoot, "src/theme"), { recursive: true })
  fs.copyFileSync(
    path.join(SPEC_ROOT, "src/theme/fallback.css"),
    path.join(isolatedSpecRoot, "src/theme/fallback.css")
  )
  const nonFleetDir = path.join(tmp, "custom-tool")
  fs.mkdirSync(path.join(nonFleetDir, "docs"), { recursive: true })
  fs.writeFileSync(path.join(nonFleetDir, "docs/README.md"), "# Custom Tool\n\nNo vendor design.\n")
  fs.writeFileSync(
    path.join(nonFleetDir, "spec.config.json"),
    JSON.stringify({ slug: "custom-tool", name: "Custom Tool", ownership: "personal" })
  )

  try {
    // 1. Unauthenticated /favicon.svg (200, ETag/304, mode switch, HEAD, 405) & /favicon.ico (204) under OIDC auth
    await withEphemeralServer(
      () =>
        createSpecServer({
          selfRoot: SPEC_ROOT,
          authConfig: {
            publicUrl: "https://spec.example.test",
            authUrl: "http://127.0.0.1:4140",
            authPublicUrl: "https://auth.example.test",
            oidcClientId: "auth_spec_mock",
            trustProxy: true,
          },
        }),
      async baseUrl => {
        const darkRes = await fetch(`${baseUrl}/favicon.svg`, { redirect: "manual" })
        assert.equal(darkRes.status, 200)
        assert.equal(darkRes.headers.get("content-type"), "image/svg+xml; charset=utf-8")
        assert.equal(darkRes.headers.get("cache-control"), "public, max-age=3600")
        const darkEtag = darkRes.headers.get("etag")
        assert.match(darkEtag || "", /^"[a-f0-9]+"$/)
        const darkSvg = await darkRes.text()
        assert.match(darkSvg, /data-fleet-favicon="spec"/)

        const notMod = await fetch(`${baseUrl}/favicon.svg`, {
          headers: { "If-None-Match": darkEtag },
          redirect: "manual",
        })
        assert.equal(notMod.status, 304)

        const lightRes = await fetch(`${baseUrl}/favicon.svg?mode=light`, { redirect: "manual" })
        assert.equal(lightRes.status, 200)
        const lightEtag = lightRes.headers.get("etag")
        assert.notEqual(lightEtag, darkEtag)
        assert.match(await lightRes.text(), /data-fleet-favicon="spec"/)

        const cookieLightRes = await fetch(`${baseUrl}/favicon.svg`, {
          headers: { Cookie: "indium_mode=light" },
          redirect: "manual",
        })
        assert.equal(cookieLightRes.status, 200)
        assert.equal(cookieLightRes.headers.get("etag"), lightEtag)

        const headRes = await fetch(`${baseUrl}/favicon.svg`, { method: "HEAD", redirect: "manual" })
        assert.equal(headRes.status, 200)
        assert.equal(await headRes.text(), "")

        const postRes = await fetch(`${baseUrl}/favicon.svg`, { method: "POST", redirect: "manual" })
        assert.equal(postRes.status, 405)

        const icoRes = await fetch(`${baseUrl}/favicon.ico`, { redirect: "manual" })
        assert.equal(icoRes.status, 204)
      }
    )

    // 2. Unauthenticated /favicon.svg (200) & /favicon.ico (204) under CF Access auth
    await withEphemeralServer(
      () =>
        createSpecServer({
          selfRoot: SPEC_ROOT,
          authConfig: { teamDomain: "team.cloudflareaccess.com", audience: "aud-xyz" },
        }),
      async baseUrl => {
        const res = await fetch(`${baseUrl}/favicon.svg`, { redirect: "manual" })
        assert.equal(res.status, 200)
        assert.match(await res.text(), /data-fleet-favicon="spec"/)
        assert.equal((await fetch(`${baseUrl}/favicon.ico`, { redirect: "manual" })).status, 204)
      }
    )

    // 3. createDevSpecServer favicon parity: standalone spec vs Hack Club manimator
    await withEphemeralServer(
      () => createDevSpecServer({ rootDir: SPEC_ROOT }),
      async baseUrl => {
        const rootFav = await fetch(`${baseUrl}/favicon.svg`)
        assert.equal(rootFav.status, 200)
        assert.match(await rootFav.text(), /data-fleet-favicon="spec"/)

        const subFav = await fetch(`${baseUrl}/~spec/favicon.svg`)
        assert.equal(subFav.status, 200)
        const etag = subFav.headers.get("etag")
        assert.ok(etag)
        assert.match(await subFav.text(), /data-fleet-favicon="spec"/)
        assert.equal(
          (await fetch(`${baseUrl}/~spec/favicon.svg`, { headers: { "If-None-Match": etag } })).status,
          304
        )
        assert.equal((await fetch(`${baseUrl}/favicon.ico`)).status, 204)

        const html = await (await fetch(`${baseUrl}/~spec/`)).text()
        assert.ok(html.includes('<link rel="icon" type="image/svg+xml" href="/~spec/favicon.svg">'))
        assert.doesNotMatch(html, /(?:href|src)="\/~design\//, "spec dev /~spec/ must never link /~design/ assets")
      }
    )

    await withEphemeralServer(
      () => createDevSpecServer({ rootDir: manimatorDir }),
      async baseUrl => {
        assert.equal((await fetch(`${baseUrl}/favicon.svg`)).status, 204)
        assert.equal((await fetch(`${baseUrl}/~spec/favicon.svg`)).status, 204)
        assert.equal((await fetch(`${baseUrl}/favicon.ico`)).status, 204)
        const html = await (await fetch(`${baseUrl}/~spec/`)).text()
        assert.doesNotMatch(html, /<link rel="icon"/)
        assert.ok(!html.includes("/~design/"))
        assert.doesNotMatch(html, /data-fleet-icon=/)
        assert.match(html, /data-card-monogram="manimator"/)
        assert.match(html, /data-card-monogram="spec"/)
      }
    )

    // 4. Embedded /~spec/ for all 7 personal fleet slugs
    for (const slug of fleetSlugs) {
      const mw = createSpecMiddleware({ rootDir: fleetDirs[slug], autoSync: false })
      await withEphemeralServer(
        () => http.createServer((req, res) => mw(req, res, () => { res.writeHead(404); res.end() })),
        async baseUrl => {
          const favRes = await fetch(`${baseUrl}/~spec/favicon.svg`)
          assert.equal(favRes.status, 200, `${slug} /~spec/favicon.svg must return 200`)
          assert.equal(favRes.headers.get("content-type"), "image/svg+xml; charset=utf-8")
          const etag = favRes.headers.get("etag")
          assert.ok(etag)
          const svg = await favRes.text()
          assert.match(svg, new RegExp(`data-fleet-favicon="${slug}"`))

          assert.equal(
            (await fetch(`${baseUrl}/~spec/favicon.svg`, { headers: { "If-None-Match": etag } })).status,
            304
          )

          const lightFav = await fetch(`${baseUrl}/~spec/favicon.svg?mode=light`)
          assert.equal(lightFav.status, 200)
          assert.notEqual(lightFav.headers.get("etag"), etag)

          if (slug === "dash") {
            const html = await (await fetch(`${baseUrl}/~spec/`)).text()
            assert.ok(html.includes('<link rel="icon" type="image/svg+xml" href="/~spec/favicon.svg">'))
            assert.match(html, /data-fleet-icon="dash"/)
            assert.match(html, /data-fleet-icon="spec"/)
            assert.ok(!html.includes("/~design/"), "embedded dash without /~design must not reference /~design/")
          }
        }
      )
    }

    // 5. Embedded /~spec/ for Hack Club manimator returns 204 and zero fleet icons on 200 and 404
    const maniMw = createSpecMiddleware({ rootDir: manimatorDir, autoSync: false })
    await withEphemeralServer(
      () => http.createServer((req, res) => maniMw(req, res, () => { res.writeHead(404); res.end() })),
      async baseUrl => {
        assert.equal((await fetch(`${baseUrl}/~spec/favicon.svg`)).status, 204)
        const okRes = await fetch(`${baseUrl}/~spec/README`)
        assert.equal(okRes.status, 200)
        const okHtml = await okRes.text()
        assert.doesNotMatch(okHtml, /<link rel="icon"/)
        assert.ok(!okHtml.includes("/~design/"))
        assert.doesNotMatch(okHtml, /data-fleet-icon=/)
        assert.match(okHtml, /data-card-monogram="manimator"/)
        assert.match(okHtml, /data-card-monogram="spec"/)

        const missingRes = await fetch(`${baseUrl}/~spec/missing`)
        assert.equal(missingRes.status, 404)
        const missingHtml = await missingRes.text()
        assert.doesNotMatch(missingHtml, /<link rel="icon"/)
        assert.ok(!missingHtml.includes("/~design/"))
        assert.doesNotMatch(missingHtml, /data-fleet-icon=/)
        assert.match(missingHtml, /data-card-monogram="manimator"/)
      }
    )

    // 6. Non-fleet host without vendor/design returns 204 and neutral monograms
    const isolatedHandler = createProjectSpecHandler({
      project: {
        slug: "custom-tool",
        name: "Custom Tool",
        repoRoot: nonFleetDir,
        docsDir: "docs",
        docsRoot: path.join(nonFleetDir, "docs"),
        commentsFile: "tmp/kb_comments.jsonl",
        commentsPath: path.join(nonFleetDir, "tmp/kb_comments.jsonl"),
        ownership: "personal",
        themePolicy: "polytroper-design",
      },
      basePath: "/~spec",
      centralMode: false,
      specRoot: isolatedSpecRoot,
      designAssetsBase: null,
    })
    await withEphemeralServer(
      () =>
        http.createServer(async (req, res) => {
          const handled = await isolatedHandler(req, res)
          if (!handled) {
            res.writeHead(404)
            res.end()
          }
        }),
      async baseUrl => {
        assert.equal((await fetch(`${baseUrl}/~spec/favicon.svg`)).status, 204)
        const html = await (await fetch(`${baseUrl}/~spec/`)).text()
        assert.doesNotMatch(html, /<link rel="icon"/)
        assert.ok(!html.includes("/~design/"))
        assert.doesNotMatch(html, /data-fleet-icon=/)
        assert.match(html, /data-card-monogram="custom-tool"/)
        assert.match(html, /data-card-monogram="spec"/)
      }
    )
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})
