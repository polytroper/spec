import assert from "node:assert/strict"
import crypto from "node:crypto"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { execFileSync, spawnSync } from "node:child_process"
import {
  DEFAULT_CONTEXT_MAX_BYTES,
  KB_SCHEMA_VERSION,
  anchorCommentQuote,
  assertSupportedSchemaVersion,
  buildKbIndex,
  checkKb,
  createComment,
  decideDoc,
  readComments,
  resolveCommentsStorage,
  resolveContext,
  resolveGovernance,
  setCommentStatus,
} from "../src/index.mjs"
import { normalizeProject } from "../src/core/config.mjs"
import { SPEC_ROOT, withEphemeralServer } from "../src/core/env.mjs"
import { clearOidcJwksCache } from "../src/core/oidc.mjs"
import { resolveProjectToolLinks, writeToolsLock } from "../src/core/tools.mjs"
import { KB_CLIENT_JS } from "../src/server/client.mjs"
import { createProjectSpecHandler } from "../src/server/project_handler.mjs"
import { createSpecServer } from "../src/server/server.mjs"

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
}

function runSpecCli(args, { cwd = SPEC_ROOT, env = process.env } = {}) {
  return spawnSync(process.execPath, [path.join(SPEC_ROOT, "src/cli.mjs"), ...args], {
    cwd,
    env,
    encoding: "utf8",
  })
}

function makeContractRepo({ ownership = "personal", withRemote = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spec-phase1-"))
  fs.mkdirSync(path.join(dir, "docs/ui/studio"), { recursive: true })
  fs.mkdirSync(path.join(dir, "docs/decisions"), { recursive: true })
  fs.mkdirSync(path.join(dir, "src"), { recursive: true })

  fs.writeFileSync(path.join(dir, "spec.config.json"), JSON.stringify({
    slug: "demo",
    name: "Demo",
    ownership,
    themePolicy: ownership === "hackclub" ? "project-custom" : "polytroper-design",
    tools: ownership === "hackclub" ? ["spec"] : ["spec", "audit", "design", "auth", "dash"],
  }))
  fs.writeFileSync(path.join(dir, "src/home.js"), "export const home = true\n")
  fs.writeFileSync(path.join(dir, "src/studio.js"), "export const studio = true\n")
  fs.writeFileSync(path.join(dir, "src/orphan.js"), "export const orphan = true\n")
  fs.writeFileSync(path.join(dir, "docs/README.md"), "# Demo\n\nOverview.\n")
  fs.writeFileSync(
    path.join(dir, "docs/ui/README.md"),
    [
      "<!-- sources: src/home.js, src/studio.js -->",
      "",
      "# UI Guides",
      "",
      "| Surface | Route | Spec |",
      "| --- | --- | --- |",
      "| Studio | `/studio` | [Studio](studio/README.md) |",
      "| Home | `/` | [Home](home.md) |",
      "",
    ].join("\n")
  )
  fs.writeFileSync(
    path.join(dir, "docs/ui/home.md"),
    [
      "<!-- sources: src/home.js -->",
      "",
      "# Home Page",
      "",
      "- **Route / Surface:** `/`",
      "- **Kind:** page",
      "",
      "## Purpose",
      "",
      "Primary entry screen.",
      "",
      "## Expected User Interactions",
      "",
      "- Click primary button to open studio.",
      "- Press Escape to close drawer.",
      "",
      "## Decision Log",
      "",
      "- **2026-12-01:** Keep hero concise.",
      "",
    ].join("\n")
  )
  fs.writeFileSync(
    path.join(dir, "docs/ui/studio/README.md"),
    [
      "<!-- sources: src/studio.js -->",
      "<!-- routes: /studio, /studio/:id -->",
      "",
      "# Studio Workspace",
      "",
      "- **Route / Surface:** `/studio`",
      "- **Kind:** page",
      "",
      "## Purpose",
      "",
      "Interactive editor canvas.",
      "",
      "## Expected User Interactions",
      "",
      "- Drag nodes on canvas.",
      "",
      "## Decision Log",
      "",
      "- **2026-12-02:** Use split canvas layout.",
      "",
    ].join("\n")
  )
  fs.writeFileSync(
    path.join(dir, "docs/decisions/README.md"),
    "# ADRs\n\n- [0001](0001-old-studio.md)\n- [0002](0002-new-studio.md)\n"
  )
  fs.writeFileSync(
    path.join(dir, "docs/decisions/0001-old-studio.md"),
    [
      "# ADR-0001: Old Studio",
      "",
      "- **Status:** superseded by [0002](0002-new-studio.md)",
      "- **Date:** 2026-11-01",
      "",
      "## Evidence",
      "",
      "- `src/studio.js`",
      "",
    ].join("\n")
  )
  fs.writeFileSync(
    path.join(dir, "docs/decisions/0002-new-studio.md"),
    [
      "# ADR-0002: New Studio",
      "",
      "- **Status:** accepted",
      "- **Date:** 2026-12-02",
      "",
      "## Evidence",
      "",
      "- `src/studio.js`",
      "",
    ].join("\n")
  )

  git(["init", "-b", "main"], dir)
  git(["config", "user.name", "Test"], dir)
  git(["config", "user.email", "test@example.com"], dir)
  if (withRemote) git(["remote", "add", "origin", withRemote], dir)
  git(["add", "."], dir)
  git(["commit", "-m", "initial"], dir)
  return dir
}

test("reverse-index resolver, index.json schemaVersion 1, and assertSupportedSchemaVersion", () => {
  const dir = makeContractRepo()
  try {
    const project = normalizeProject({ slug: "demo", repoRoot: dir })
    const idx = buildKbIndex(project, { basePath: "/~spec" })
    assert.equal(idx.schemaVersion, 1)
    assert.equal(idx.schemaVersion, KB_SCHEMA_VERSION)
    assert.equal(idx.contextUrl, "/~spec/context.json")
    assert.deepEqual(idx.order.surfaces, ["ui/studio/README.md", "ui/home.md"])
    assert.equal(idx.surfaces.length, 2)
    assert.equal(idx.surfaces[0].kind, "page")
    assert.deepEqual(idx.surfaces[0].routes, ["/studio", "/studio/:id"])
    assert.equal(idx.surfaces[0].purpose, "Interactive editor canvas.")
    assert.deepEqual(idx.surfaces[0].interactions, ["Drag nodes on canvas."])
    assert.equal(idx.surfaces[0].decisionCount, 1)
    assert.deepEqual(idx.governance.bySource["src/studio.js"].surfaces, ["ui/studio/README.md"])
    // Superseded ADR-0001 must NOT appear in active governance.bySource
    assert.deepEqual(idx.governance.bySource["src/studio.js"].adrs, ["decisions/0002-new-studio.md"])
    assert.deepEqual(idx.governance.byRoute["/studio"], ["ui/studio/README.md"])

    assert.equal(assertSupportedSchemaVersion(idx), idx)
    assert.throws(() => assertSupportedSchemaVersion({}), /missing integer schemaVersion/)
    assert.throws(() => assertSupportedSchemaVersion({ schemaVersion: 99 }), /schemaVersion 99/)

    const gov = resolveGovernance(project)
    assert.equal(gov.schemaVersion, 1)
    assert.equal(gov.adrs.find(a => a.id === "ADR-0001").active, false)
    assert.equal(gov.adrs.find(a => a.id === "ADR-0002").active, true)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("spec context CLI & resolver cover files, routes, superseded exclusion, ungoverned, and maxBytes truncation", () => {
  const dir = makeContractRepo()
  try {
    const project = normalizeProject({ slug: "demo", repoRoot: dir })
    createComment(project, {
      path: "ui/studio/README.md",
      anchor: "purpose",
      heading: "Purpose",
      quote: "canvas",
      body: "Clarify zoom controls.",
      author: "private-author@example.test",
    })

    // File + route lookup via API
    const ctx = resolveContext(project, { files: ["src/studio.js"], routes: ["/studio/abc"] })
    assert.equal(ctx.schemaVersion, 1)
    assert.equal(ctx.status, "governed")
    assert.equal(ctx.ungoverned, false)
    assert.equal(ctx.uiSpecs[0].path, "ui/studio/README.md")
    assert.ok(ctx.uiSpecs[0].matchReasons.some(r => r.reason === "source" && r.target === "src/studio.js"))
    assert.ok(ctx.uiSpecs[0].matchReasons.some(r => r.reason === "route" && r.target === "/studio/abc"))
    assert.deepEqual(ctx.adrs.map(a => a.id), ["ADR-0002"])
    assert.ok(ctx.baseSpec.sections.some(s => s.matchReasons[0].reason === "base-spec"))
    assert.equal(ctx.openComments.length, 1)
    assert.equal(ctx.openComments[0].author, undefined, "author email must be stripped from context bundle")

    // Ungoverned target
    const ung = resolveContext(project, { files: ["src/orphan.js"] })
    assert.equal(ung.ungoverned, true)
    assert.equal(ung.status, "ungoverned")
    assert.deepEqual(ung.ungovernedTargets, ["src/orphan.js"])

    // Tight maxBytes produces omitted list and stays bounded
    const tiny = resolveContext(project, { files: ["src/studio.js"], maxBytes: 1800 })
    assert.ok(Buffer.byteLength(JSON.stringify(tiny), "utf8") <= 1800)
    assert.ok(tiny.omitted.length > 0)
    assert.equal(DEFAULT_CONTEXT_MAX_BYTES, 32768)

    // CLI Markdown & JSON modes
    const mdRun = runSpecCli(["context", "src/studio.js", "--dir", dir])
    assert.equal(mdRun.status, 0, mdRun.stderr)
    assert.match(mdRun.stdout, /# spec context — demo \(GOVERNED\)/)
    assert.match(mdRun.stdout, /ADR-0002/)
    assert.doesNotMatch(mdRun.stdout, /ADR-0001/)

    const jsonRun = runSpecCli(["context", "/studio", "--dir", dir, "--json"])
    assert.equal(jsonRun.status, 0, jsonRun.stderr)
    const parsed = JSON.parse(jsonRun.stdout)
    assert.equal(parsed.schemaVersion, 1)
    assert.equal(parsed.uiSpecs[0].path, "ui/studio/README.md")

    // Bad --base ref returns exit code 2
    const badBase = runSpecCli(["context", "--base", "does-not-exist-ref", "--dir", dir])
    assert.equal(badBase.status, 2)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("spec check --base enforces advisory default, --strict blocking, Spec-Unchanged waivers, diff-scoped comments, and exit 2", () => {
  const dir = makeContractRepo()
  try {
    const project = normalizeProject({ slug: "demo", repoRoot: dir })
    // Unrelated open comment on home.md must NOT fail a diff touching only src/studio.js
    createComment(project, { path: "ui/home.md", body: "Unrelated open note." })

    git(["checkout", "-b", "feat/studio"], dir)
    fs.writeFileSync(path.join(dir, "src/studio.js"), "export const studio = 2\n")
    git(["add", "src/studio.js"], dir)
    git(["commit", "-m", "feat: update studio logic"], dir)

    // Advisory default exits 0 with STALE_SPEC_FOR_DIFF (status: "needs review") and openComments=0 (diff-scoped)
    const adv = runSpecCli(["check", "--base", "main", "--dir", dir, "--json"])
    assert.equal(adv.status, 0, adv.stderr)
    const advJson = JSON.parse(adv.stdout)
    assert.equal(advJson.ok, true)
    assert.equal(advJson.stats.openComments, 0)
    assert.equal(advJson.stats.totalOpenComments, 1)
    const stale = advJson.findings.find(f => f.kind === "STALE_SPEC_FOR_DIFF")
    assert.ok(stale)
    assert.equal(stale.status, "needs review")
    assert.equal(stale.advisory, true)

    // --strict blocks (exit 1)
    const strictFail = runSpecCli(["check", "--base", "main", "--strict", "--dir", dir, "--json"])
    assert.equal(strictFail.status, 1)
    assert.equal(JSON.parse(strictFail.stdout).ok, false)

    // Empty Spec-Unchanged reason MUST NOT waive and produces INVALID_SPEC_UNCHANGED_WAIVER
    fs.writeFileSync(path.join(dir, "src/studio.js"), "export const studio = 3\n")
    git(["add", "src/studio.js"], dir)
    git(["commit", "-m", "feat: tweak\n\nSpec-Unchanged: docs/ui/studio/README.md -   "], dir)
    const emptyWaiver = runSpecCli(["check", "--base", "main", "--strict", "--dir", dir, "--json"])
    assert.equal(emptyWaiver.status, 1)
    const emptyJson = JSON.parse(emptyWaiver.stdout)
    assert.ok(emptyJson.findings.some(f => f.kind === "INVALID_SPEC_UNCHANGED_WAIVER"))
    assert.ok(emptyJson.findings.some(f => f.kind === "STALE_SPEC_FOR_DIFF"))

    // Valid non-empty Spec-Unchanged reason waives the stale doc finding (and checkKb matches CLI)
    git(["commit", "--allow-empty", "-m", "chore: justify unchanged doc\n\nSpec-Unchanged: docs/ui/studio/README.md - Internal refactor only; no UI change"], dir)
    const waivedRun = checkKb(project, { base: "main", strict: true })
    assert.equal(waivedRun.diff.staleDocs.length, 0)
    assert.equal(waivedRun.diff.waived.length, 1)
    assert.equal(waivedRun.diff.waived[0].file, "docs/ui/studio/README.md")

    // Invalid git ref exits 2
    const badRef = runSpecCli(["check", "--base", "no-such-branch", "--dir", dir])
    assert.equal(badRef.status, 2)

    // Missing --base argument exits 2
    const missingRef = runSpecCli(["check", "--base", "--dir", dir])
    assert.equal(missingRef.status, 2)

    // Invalid --fail-on exits 2
    const badFailOn = runSpecCli(["check", "--fail-on=bogus", "--dir", dir])
    assert.equal(badFailOn.status, 2)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("TextQuoteSelector anchoring, Detached UI logic, worktree-shared comments, and read-only fallback", () => {
  const dir = makeContractRepo()
  const wt = path.join(path.dirname(dir), `${path.basename(dir)}-wt`)
  const nonGit = fs.mkdtempSync(path.join(os.tmpdir(), "spec-nongit-"))
  try {
    const project = normalizeProject({ slug: "demo", repoRoot: dir })
    const storage = resolveCommentsStorage(project)
    assert.equal(storage.shared, true)
    assert.ok(storage.primaryPath.endsWith(path.join(".git", "spec", "comments.jsonl")))

    // Pre-existing legacy tmp/kb_comments.jsonl entry is seamlessly readable & deduplicated
    const legacyPath = path.join(dir, "tmp/kb_comments.jsonl")
    fs.mkdirSync(path.dirname(legacyPath), { recursive: true })
    const legacyEntry = { id: "aaaa1111", path: "ui/home.md", anchor: null, heading: null, quote: null, body: "Legacy note", status: "open", created_at: "2026-12-01T00:00:00.000Z" }
    fs.writeFileSync(legacyPath, JSON.stringify(legacyEntry) + "\n")

    const created = createComment(project, {
      path: "ui/home.md",
      anchor: "purpose",
      heading: "Purpose",
      quote: "entry",
      prefix: "Primary ",
      suffix: " screen.",
      body: "Verify headline.",
    })
    assert.equal(created.selector.type, "TextQuoteSelector")
    assert.equal(created.selector.exact, "entry")
    assert.equal(created.selector.prefix, "Primary ")
    assert.equal(created.selector.suffix, " screen.")

    // Worktree sees the exact same comments from shared git common-dir
    git(["worktree", "add", "-b", "wt-comments", wt], dir)
    const wtProj = normalizeProject({ slug: "demo", repoRoot: wt })
    const wtComments = readComments(wtProj)
    assert.ok(wtComments.some(c => c.id === created.id))
    // Resolve from worktree propagates back to main checkout
    setCommentStatus(wtProj, created.id, "resolved")
    assert.equal(readComments(project).find(c => c.id === created.id).status, "resolved")

    // Legacy entry merged into shared storage without duplication
    assert.equal(readComments(project).filter(c => c.id === "aaaa1111").length, 1)

    // Non-git repo falls back cleanly to tmp/kb_comments.jsonl
    fs.mkdirSync(path.join(nonGit, "docs"), { recursive: true })
    fs.writeFileSync(path.join(nonGit, "docs/README.md"), "# NonGit\n")
    const ngProj = normalizeProject({ slug: "ng", repoRoot: nonGit })
    const ngStorage = resolveCommentsStorage(ngProj)
    assert.equal(ngStorage.shared, false)
    assert.equal(ngStorage.primaryPath, path.join(nonGit, "tmp/kb_comments.jsonl"))
    createComment(ngProj, { path: "README.md", body: "Works without git." })
    assert.equal(readComments(ngProj).length, 1)

    // Anchor verifier: section-scoped + prefix/suffix disambiguation + ambiguous/missing -> detached
    const sampleMd = [
      "# Doc",
      "",
      "## Alpha",
      "",
      "Click Save button to persist draft. Then click Save button to publish.",
      "",
      "## Beta",
      "",
      "Click Save button to archive.",
      "",
    ].join("\n")
    assert.deepEqual(
      anchorCommentQuote(sampleMd, { anchor: "alpha", quote: "Save button", prefix: "Then click ", suffix: " to publish." }),
      { attached: true, scope: "section", matches: 1 }
    )
    assert.deepEqual(
      anchorCommentQuote(sampleMd, { anchor: "alpha", quote: "Save button" }),
      { attached: false, reason: "ambiguous", matches: 2 }
    )
    assert.deepEqual(
      anchorCommentQuote(sampleMd, { anchor: "alpha", quote: "vanished sentence" }),
      { attached: false, reason: "missing", matches: 0 }
    )

    // Client JS includes Detached badge & suppresses dead Highlight button
    assert.match(KB_CLIENT_JS, /data-kb-detached/)
    assert.match(KB_CLIENT_JS, /Detached/)
    assert.match(KB_CLIENT_JS, /const canHighlight = Boolean\(quoteText && !isResolved && !isDetached\)/)
    assert.match(KB_CLIENT_JS, /data-send-dash/)
  } finally {
    try { git(["worktree", "remove", "--force", wt], dir) } catch {}
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(wt, { recursive: true, force: true })
    fs.rmSync(nonGit, { recursive: true, force: true })
  }
})

test("unwritable git common-dir falls back cleanly to tmp/kb_comments.jsonl", () => {
  if (process.getuid?.() === 0) return // chmod 0555 does not block root
  const dir = makeContractRepo()
  const gitDir = path.join(dir, ".git")
  const specDir = path.join(gitDir, "spec")
  try {
    fs.mkdirSync(specDir, { recursive: true })
    fs.chmodSync(specDir, 0o555)
    const project = normalizeProject({ slug: "demo", repoRoot: dir })
    const storage = resolveCommentsStorage(project)
    assert.equal(storage.shared, false)
    assert.equal(storage.primaryPath, path.join(dir, "tmp/kb_comments.jsonl"))
    createComment(project, { path: "ui/home.md", body: "Fallback note." })
    assert.equal(readComments(project).length, 1)
  } finally {
    try { fs.chmodSync(specDir, 0o755) } catch {}
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("spec decide appends dated Decision Log bullets locally and rejects bad input", () => {
  const dir = makeContractRepo()
  try {
    const ok = runSpecCli([
      "decide",
      "docs/ui/home.md",
      "--decision=Keep hero headline concise",
      "--why=Reduces scan time above the fold",
      "--ref=ADR-0002",
      "--date=2027-01-01",
      "--dir",
      dir,
      "--json",
    ])
    assert.equal(ok.status, 0, ok.stderr)
    const res = JSON.parse(ok.stdout)
    assert.equal(res.bullet, "- **2027-01-01:** Keep hero headline concise — Reduces scan time above the fold *(ref: ADR-0002)*")
    const content = fs.readFileSync(path.join(dir, "docs/ui/home.md"), "utf8")
    assert.ok(content.includes(res.bullet))

    // Reject missing flags, bad date, path traversal, and missing ## Decision Log
    assert.equal(runSpecCli(["decide", "ui/home.md", "--decision=Only decision", "--dir", dir]).status, 1)
    assert.equal(runSpecCli(["decide", "ui/home.md", "--decision=X", "--why=Y", "--date=2027-99-99", "--dir", dir]).status, 1)
    assert.equal(runSpecCli(["decide", "../src/home.js", "--decision=X", "--why=Y", "--dir", dir]).status, 1)
    assert.equal(runSpecCli(["decide", "README.md", "--decision=X", "--why=Y", "--dir", dir]).status, 1)
    // Programmatic helper check
    const proj = normalizeProject({ slug: "demo", repoRoot: dir })
    assert.throws(() => decideDoc(proj, { docPath: "README.md", decision: "X", why: "Y" }), /Decision Log/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("HTTP /context.json fails closed 401 under OIDC, redacts comments on Hack Club/public, and POST /decide is 405", async () => {
  const personalDir = makeContractRepo({ ownership: "personal" })
  const hcDir = makeContractRepo({ ownership: "hackclub", withRemote: "https://github.com/hackclub/demo.git" })
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 })
  const pubJwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }

  try {
    createComment(normalizeProject({ slug: "demo", repoRoot: personalDir }), {
      path: "ui/studio/README.md",
      body: "Personal note.",
      author: "secret@example.test",
    })
    createComment(normalizeProject({ slug: "hc-demo", repoRoot: hcDir }), {
      path: "ui/studio/README.md",
      body: "Internal HC note.",
      author: "secret@example.test",
    })

    // Mock auth server for OIDC check
    const mockAuthFetch = async url => {
      if (String(url).includes("/.well-known/jwks.json")) {
        return new Response(JSON.stringify({ keys: [pubJwk] }), { status: 200, headers: { "Content-Type": "application/json" } })
      }
      return new Response(JSON.stringify({ ok: false }), { status: 401 })
    }
    clearOidcJwksCache()

    await withEphemeralServer(
      () =>
        createSpecServer({
          projects: [
            { slug: "demo", name: "Demo", repoRoot: personalDir, ownership: "personal", tools: ["spec", "dash"] },
            { slug: "hc-demo", name: "HC Demo", repoRoot: hcDir, ownership: "hackclub", tools: ["spec"] },
          ],
          authConfig: {
            oidcClientId: "spec-test",
            authUrl: "http://127.0.0.1:1",
            authPublicUrl: "https://auth.example.test",
            publicUrl: "https://spec.example.test",
            fetchAuth: mockAuthFetch,
          },
          selfRoot: SPEC_ROOT,
        }),
      async baseUrl => {
        // Fail-closed 401 even with Accept: text/html (no 302 redirect!)
        for (const p of [
          "/context.json?route=/",
          "/index.json",
          "/demo/context.json?file=src/studio.js",
          "/~spec/context.json?route=/",
          "/demo/feedback",
        ]) {
          const r = await fetch(`${baseUrl}${p}`, {
            method: p.endsWith("/feedback") ? "POST" : "GET",
            headers: { Accept: "text/html", "Content-Type": "application/json" },
            redirect: "manual",
            ...(p.endsWith("/feedback") ? { body: JSON.stringify({ path: "README.md", body: "hi" }) } : {}),
          })
          assert.equal(r.status, 401, `${p} must fail closed with 401, got ${r.status}`)
        }
      }
    )

    // Unauthenticated local server: /context.json redacts comments, POST /demo/decide is 405, Hack Club exposes zero data-dash-*
    await withEphemeralServer(
      () =>
        createSpecServer({
          projects: [
            { slug: "demo", name: "Demo", repoRoot: personalDir, ownership: "personal", tools: ["spec", "dash"] },
            { slug: "hc-demo", name: "HC Demo", repoRoot: hcDir, ownership: "hackclub", tools: ["spec"] },
          ],
          authConfig: { trustProxy: false },
          selfRoot: SPEC_ROOT,
        }),
      async baseUrl => {
        const ctxRes = await fetch(`${baseUrl}/demo/context.json?file=src/studio.js&route=/studio`)
        assert.equal(ctxRes.status, 200)
        const ctxJson = await ctxRes.json()
        assert.equal(ctxJson.schemaVersion, 1)
        assert.deepEqual(ctxJson.openComments, [], "public unauthenticated surface must redact comments")
        assert.deepEqual(ctxJson.adrs.map(a => a.id), ["ADR-0002"])

        const hcCtx = await (await fetch(`${baseUrl}/hc-demo/context.json?file=src/studio.js`)).json()
        assert.deepEqual(hcCtx.openComments, [])

        const hcHtml = await (await fetch(`${baseUrl}/hc-demo/ui/home`)).text()
        const hcKbRoot = /<div class="in-body kb-shell"[^>]*>/.exec(hcHtml)?.[0] || ""
        assert.ok(hcKbRoot, "expected [data-kb-root] container on Hack Club KB page")
        assert.doesNotMatch(hcKbRoot, /data-dash-/, "Hack Club KB page must not render data-dash-* attributes on [data-kb-root]")

        const decidePost = await fetch(`${baseUrl}/demo/decide`, { method: "POST" })
        assert.equal(decidePost.status, 405)

        const rootIdx = await (await fetch(`${baseUrl}/index.json`)).json()
        assert.equal(rootIdx.schemaVersion, 1)
        const badRootCtx = await fetch(`${baseUrl}/context.json?project=nope&route=/`)
        assert.equal(badRootCtx.status, 404)
      }
    )
    // Suppress unused key warning while ensuring crypto pair stays valid
    assert.ok(privateKey)
  } finally {
    fs.rmSync(personalDir, { recursive: true, force: true })
    fs.rmSync(hcDir, { recursive: true, force: true })
  }
})

test("role-split feedback handoff forwards to dash intake, enforces authz/CSRF, and isolates Hack Club", async () => {
  const personalDir = makeContractRepo({ ownership: "personal" })
  const hcDir = makeContractRepo({ ownership: "hackclub" })
  const receivedFeedback = []
  let mockAuthMode = "feedback" // "feedback" | "none" | "unauth"

  try {
    await withEphemeralServer(
      () =>
        http.createServer((req, res) => {
          const u = new URL(req.url || "/", "http://127.0.0.1")
          if (u.pathname === "/api/widget/context" && req.method === "GET") {
            if (mockAuthMode === "unauth") {
              res.writeHead(401, { "Content-Type": "application/json" })
              res.end(JSON.stringify({ ok: false, error: "Authentication required" }))
              return
            }
            const allowed = mockAuthMode === "feedback"
            res.writeHead(200, { "Content-Type": "application/json" })
            res.end(JSON.stringify({
              ok: true,
              csrfToken: "csrf-tok-123",
              canFeedback: allowed,
              targetAuthorized: allowed,
            }))
            return
          }
          if (u.pathname === "/api/feedback" && req.method === "POST") {
            if (req.headers["x-csrf-token"] !== "csrf-tok-123") {
              res.writeHead(403, { "Content-Type": "application/json" })
              res.end(JSON.stringify({ ok: false, error: "Invalid CSRF" }))
              return
            }
            const chunks = []
            req.on("data", c => chunks.push(c))
            req.on("end", () => {
              const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"))
              receivedFeedback.push(payload)
              res.writeHead(201, { "Content-Type": "application/json" })
              res.end(JSON.stringify({
                ok: true,
                item: { id: "fb_test_1", targetApp: payload.targetApp, status: "pending_approval" },
              }))
            })
            return
          }
          res.writeHead(404)
          res.end()
        }),
      async mockDashUrl => {
        const personalHandler = createProjectSpecHandler({
          project: normalizeProject({ slug: "demo", name: "Demo", repoRoot: personalDir, ownership: "personal", tools: ["spec", "dash"] }),
          basePath: "/~spec",
          dashBase: "/~dash",
          dashUrl: mockDashUrl,
        })
        const hcHandler = createProjectSpecHandler({
          project: normalizeProject({ slug: "hc-demo", name: "HC Demo", repoRoot: hcDir, ownership: "hackclub", tools: ["spec"] }),
          basePath: "/~spec",
          dashBase: "/~dash",
          dashUrl: mockDashUrl,
        })

        await withEphemeralServer(
          () =>
            http.createServer(async (req, res) => {
              if (req.url?.startsWith("/hc/")) {
                req.url = req.url.slice(3)
                await hcHandler(req, res)
                return
              }
              await personalHandler(req, res)
            }),
          async specUrl => {
            // Cross-origin rejected
            const csrf = await fetch(`${specUrl}/~spec/feedback`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
              body: JSON.stringify({ path: "ui/home.md", body: "hi" }),
            })
            assert.equal(csrf.status, 403)

            // Unauthenticated -> 401
            mockAuthMode = "unauth"
            const unauth = await fetch(`${specUrl}/~spec/feedback`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Origin: specUrl },
              body: JSON.stringify({ path: "ui/home.md", body: "hi" }),
            })
            assert.equal(unauth.status, 401)

            // Authenticated without feedback permission -> 403
            mockAuthMode = "none"
            const forbid = await fetch(`${specUrl}/~spec/feedback`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Origin: specUrl },
              body: JSON.stringify({ path: "ui/home.md", body: "hi" }),
            })
            assert.equal(forbid.status, 403)

            // Authorized feedback submitter lands in dash awaiting approval
            mockAuthMode = "feedback"
            const ok = await fetch(`${specUrl}/~spec/feedback`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Origin: specUrl },
              body: JSON.stringify({
                path: "ui/home.md",
                quote: "Primary entry screen.",
                prefix: "Purpose ",
                suffix: " Expected",
                anchor: "purpose",
                heading: "Purpose",
                pageUrl: `${specUrl}/~spec/ui/home`,
                body: "Tighten this intro line.",
              }),
            })
            assert.equal(ok.status, 201)
            const okJson = await ok.json()
            assert.equal(okJson.handoff, "dash")
            assert.equal(okJson.status, "pending_approval")
            assert.equal(okJson.awaitingApproval, true)
            assert.equal(receivedFeedback.length, 1)
            assert.equal(receivedFeedback[0].targetApp, "demo")
            assert.equal(receivedFeedback[0].specContext.docPath, "docs/ui/home.md")
            assert.equal(receivedFeedback[0].specContext.selector.type, "TextQuoteSelector")
            assert.equal(receivedFeedback[0].specContext.selector.exact, "Primary entry screen.")
            assert.equal(receivedFeedback[0].specContext.anchor, "purpose")

            // Hack Club project returns 404 (dash intake disabled)
            const hcRes = await fetch(`${specUrl}/hc/~spec/feedback`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Origin: specUrl },
              body: JSON.stringify({ path: "ui/home.md", body: "Should fail" }),
            })
            assert.equal(hcRes.status, 404)
          }
        )
      }
    )
  } finally {
    fs.rmSync(personalDir, { recursive: true, force: true })
    fs.rmSync(hcDir, { recursive: true, force: true })
  }
})

test("personal project merges spec.tools.lock.json tools while Hack Club stays isolated to spec", () => {
  const personalDir = makeContractRepo({ ownership: "personal" })
  const hcDir = makeContractRepo({ ownership: "hackclub", withRemote: "https://github.com/hackclub/demo.git" })
  try {
    writeToolsLock(personalDir, {
      sims: {
        path: "vendor/sims",
        repoUrl: "https://github.com/polytroper/sims.git",
        commit: "0123456789abcdef0123456789abcdef01234567",
      },
      explain: {
        path: "vendor/explain",
        repoUrl: "https://github.com/polytroper/explain.git",
        commit: "fedcba9876543210fedcba9876543210fedcba98",
      },
    })
    const personalProj = normalizeProject({ slug: "demo", repoRoot: personalDir })
    assert.ok(personalProj.tools.includes("sims"))
    assert.ok(personalProj.tools.includes("explain"))
    const links = resolveProjectToolLinks(personalProj, {
      toolBaseUrls: {
        dash: "https://dash.example.test",
        sims: "https://sims.example.test",
        explain: "https://explain.example.test",
      },
    })
    assert.equal(links.dash.href, "https://dash.example.test/apps/demo")
    assert.match(links.dash.ariaLabel, /dash/i)
    assert.equal(links.sims.href, "https://sims.example.test/apps/demo")
    assert.match(links.sims.ariaLabel, /sims/i)
    assert.equal(links.explain.href, "https://explain.example.test/apps/demo")
    assert.match(links.explain.ariaLabel, /explain/i)

    // Hack Club stays strictly isolated even if a lockfile or toolUrls exist
    writeToolsLock(hcDir, {
      sims: {
        path: "vendor/sims",
        repoUrl: "https://github.com/polytroper/sims.git",
        commit: "0123456789abcdef0123456789abcdef01234567",
      },
    })
    const hcProj = normalizeProject({ slug: "hc-demo", repoRoot: hcDir, toolUrls: { dash: "https://dash.example.test" } })
    assert.deepEqual(hcProj.tools, ["spec"])
    assert.deepEqual(resolveProjectToolLinks(hcProj, { toolBaseUrls: { dash: "https://dash.example.test", sims: "https://sims.example.test" } }), {})
  } finally {
    fs.rmSync(personalDir, { recursive: true, force: true })
    fs.rmSync(hcDir, { recursive: true, force: true })
  }
})
