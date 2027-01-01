import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { execFileSync } from "node:child_process"
import {
  TOOLS_LOCK_FILE,
  VENDOR_TOOL_GITIGNORE_LINES,
  defaultToolsForOwnership,
  ensureVendorToolGitignore,
  installSyncHooks,
  isMaterializedAtCommit,
  readToolsLock,
  renderRepoSyncScript,
  resolveProjectToolLinks,
  resolveToolBaseUrls,
  sanitizeHttpUrl,
  serializeToolsLock,
  syncTools,
  writeToolsLock,
} from "../src/core/tools.mjs"

const FILE_PROTO_ENV = {
  ...process.env,
  GIT_CONFIG_COUNT: "1",
  SPEC_ALLOW_SUBMODULES: "1",
  GIT_CONFIG_KEY_0: "protocol.file.allow",
  GIT_CONFIG_VALUE_0: "always",
}

function git(args, cwd, env = FILE_PROTO_ENV) {
  return execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim()
}

test("defaultToolsForOwnership keeps personal tools off Hack Club repos by default", () => {
  assert.deepEqual(defaultToolsForOwnership("personal"), ["spec", "audit", "design", "auth", "dash"])
  assert.deepEqual(defaultToolsForOwnership("hackclub"), ["spec"])
})

test("syncTools pulls updates unstaged, respects cooldown, supports --check and --commit, and fails open", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-sync-test-"))
  const bare = path.join(tmp, "spec-upstream.git")
  const seed = path.join(tmp, "seed")
  const parent = path.join(tmp, "parent")
  const prevEnv = process.env.GIT_CONFIG_COUNT
  const prevKey = process.env.GIT_CONFIG_KEY_0
  const prevVal = process.env.GIT_CONFIG_VALUE_0
  const prevAllow = process.env.SPEC_ALLOW_SUBMODULES
  process.env.GIT_CONFIG_COUNT = "1"
  process.env.GIT_CONFIG_KEY_0 = "protocol.file.allow"
  process.env.GIT_CONFIG_VALUE_0 = "always"
  process.env.SPEC_ALLOW_SUBMODULES = "1"

  try {
    git(["init", "--bare", "-b", "main", bare], tmp)
    fs.mkdirSync(seed)
    git(["init", "-b", "main"], seed)
    git(["config", "user.name", "Test"], seed)
    git(["config", "user.email", "test@example.com"], seed)
    fs.writeFileSync(path.join(seed, "README.md"), "v1\n")
    git(["add", "."], seed)
    git(["commit", "-m", "v1"], seed)
    git(["remote", "add", "origin", bare], seed)
    git(["push", "-u", "origin", "main"], seed)

    fs.mkdirSync(parent)
    git(["init", "-b", "main"], parent)
    git(["config", "user.name", "Test"], parent)
    git(["config", "user.email", "test@example.com"], parent)
    git(["submodule", "add", "-b", "main", bare, "vendor/spec"], parent)
    fs.writeFileSync(path.join(parent, ".gitignore"), "tmp/\n")
    fs.writeFileSync(path.join(parent, "spec.config.json"), JSON.stringify({ tools: ["spec"] }))
    git(["add", "."], parent)
    git(["commit", "-m", "add vendor/spec"], parent)

    // Push v2 to bare upstream
    fs.writeFileSync(path.join(seed, "README.md"), "v2\n")
    git(["add", "."], seed)
    git(["commit", "-m", "v2"], seed)
    git(["push", "origin", "main"], seed)

    // --check reports outdated without mutating
    const chk1 = syncTools({ rootDir: parent, check: true, quiet: true })
    assert.equal(chk1.ok, false)
    assert.deepEqual(chk1.outdated, ["spec"])
    assert.equal(fs.readFileSync(path.join(parent, "vendor/spec/README.md"), "utf8"), "v1\n")

    // sync pulls v2 unstaged
    const r1 = syncTools({ rootDir: parent, nowMs: 1_000_000, quiet: true })
    assert.equal(r1.ok, true)
    assert.equal(r1.skipped, false)
    assert.deepEqual(r1.updated, ["vendor/spec"])
    assert.equal(fs.readFileSync(path.join(parent, "vendor/spec/README.md"), "utf8"), "v2\n")
    assert.equal(git(["diff", "--cached", "--name-only"], parent), "")
    assert.match(git(["status", "--porcelain"], parent), /vendor\/spec/)

    // Second run within cooldown skips
    const r2 = syncTools({ rootDir: parent, nowMs: 1_000_500, cooldownSec: 21600, quiet: true })
    assert.equal(r2.skipped, true)
    assert.equal(r2.reason, "cooldown")

    // --commit commits ONLY the submodule bump
    const r3 = syncTools({ rootDir: parent, commit: true, quiet: true })
    assert.equal(r3.committed, true)
    assert.equal(git(["status", "--porcelain"], parent), "")

    // After commit, --check passes
    const chk2 = syncTools({ rootDir: parent, check: true, quiet: true })
    assert.equal(chk2.ok, true)

    // Broken remote fails open
    git(["remote", "set-url", "origin", path.join(tmp, "does-not-exist.git")], path.join(parent, "vendor/spec"))
    const rFail = syncTools({ rootDir: parent, force: true, quiet: true })
    assert.equal(rFail.ok, true)
    assert.equal(rFail.hadError, true)
  } finally {
    if (prevEnv === undefined) delete process.env.GIT_CONFIG_COUNT
    else process.env.GIT_CONFIG_COUNT = prevEnv
    if (prevKey === undefined) delete process.env.GIT_CONFIG_KEY_0
    else process.env.GIT_CONFIG_KEY_0 = prevKey
    if (prevVal === undefined) delete process.env.GIT_CONFIG_VALUE_0
    else process.env.GIT_CONFIG_VALUE_0 = prevVal
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("installSyncHooks installs post-checkout/post-merge and chains pre-existing hooks", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spec-hooks-test-"))
  try {
    git(["init", "-b", "main"], dir, process.env)
    const gitHooksDir = path.join(dir, ".git/hooks")
    fs.mkdirSync(gitHooksDir, { recursive: true })
    fs.writeFileSync(path.join(gitHooksDir, "post-merge"), "#!/usr/bin/env bash\necho chained-hook\n", { mode: 0o755 })

    const res = installSyncHooks({ rootDir: dir })
    assert.equal(res.ok, true)
    assert.equal(git(["config", "--local", "--get", "core.hooksPath"], dir, process.env), ".githooks")
    assert.ok(fs.existsSync(path.join(dir, ".githooks/post-checkout")))
    assert.ok(fs.existsSync(path.join(dir, ".githooks/post-merge")))
    assert.ok(fs.existsSync(path.join(dir, ".githooks/post-merge.local")))
    const out = execFileSync(path.join(dir, ".githooks/post-merge"), [], {
      cwd: dir,
      env: { ...process.env, SPEC_SKIP_SYNC: "1" },
      encoding: "utf8",
    })
    assert.match(out, /chained-hook/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("sanitizeHttpUrl, resolveToolBaseUrls, and resolveProjectToolLinks handle overrides, derivation, fallbacks, and WCAG labels", () => {
  assert.equal(sanitizeHttpUrl("https://audit.example.test/"), "https://audit.example.test/")
  assert.equal(sanitizeHttpUrl("https://audit.example.test/", { stripTrailingSlash: true }), "https://audit.example.test")
  assert.equal(sanitizeHttpUrl("http://127.0.0.1:4110/app/"), "http://127.0.0.1:4110/app/")
  assert.equal(sanitizeHttpUrl("javascript:alert(1)"), null)
  assert.equal(sanitizeHttpUrl("data:text/html,hi"), null)
  assert.equal(sanitizeHttpUrl("not-a-url"), null)
  assert.equal(sanitizeHttpUrl(""), null)

  // Explicit env vars
  assert.deepEqual(
    resolveToolBaseUrls({
      env: {
        SPEC_AUDIT_PUBLIC_URL: "https://audit-custom.example.test/",
        SPEC_DESIGN_PUBLIC_URL: "https://design-custom.example.test/",
        SPEC_AUTH_PUBLIC_URL: "https://auth-custom.example.test/",
        SPEC_DASH_PUBLIC_URL: "https://dash-custom.example.test/",
        SPEC_SIMS_PUBLIC_URL: "https://sims-custom.example.test/",
        SPEC_EXPLAIN_PUBLIC_URL: "https://explain-custom.example.test/",
      },
      authConfig: { publicUrl: "https://spec.example.test" },
    }),
    {
      audit: "https://audit-custom.example.test",
      design: "https://design-custom.example.test",
      auth: "https://auth-custom.example.test",
      dash: "https://dash-custom.example.test",
      sims: "https://sims-custom.example.test",
      explain: "https://explain-custom.example.test",
    }
  )

  // Sibling subdomain derivation from SPEC_PUBLIC_URL without leaking loopback authUrl/dashUrl
  assert.deepEqual(
    resolveToolBaseUrls({
      env: {},
      authConfig: {
        publicUrl: "https://spec.example.test",
        authUrl: "http://127.0.0.1:4140",
        authPublicUrl: "http://127.0.0.1:4140",
        dashUrl: "http://127.0.0.1:4160",
      },
    }),
    {
      audit: "https://audit.example.test",
      design: "https://design.example.test",
      auth: "https://auth.example.test",
      dash: "https://dash.example.test",
      sims: "https://sims.example.test",
      explain: "https://explain.example.test",
    }
  )

  // Explicit null / empty string in toolUrls locks key and disables derivation
  assert.deepEqual(
    resolveToolBaseUrls({
      env: { SPEC_AUDIT_PUBLIC_URL: "https://audit.example.test" },
      authConfig: { publicUrl: "https://spec.example.test" },
      toolUrls: { audit: null, design: "", dash: null, sims: null, explain: null },
    }),
    {
      audit: null,
      design: null,
      auth: "https://auth.example.test",
      dash: null,
      sims: null,
      explain: null,
    }
  )

  // Unsafe URLs are ignored
  assert.deepEqual(
    resolveToolBaseUrls({
      env: {
        SPEC_AUDIT_PUBLIC_URL: "javascript:alert(1)",
        SPEC_DESIGN_PUBLIC_URL: "data:text/plain,nope",
        SPEC_AUTH_PUBLIC_URL: "ftp://auth.example.test",
      },
      authConfig: { trustProxy: false },
    }),
    { audit: null, design: null, auth: null, dash: null, sims: null, explain: null }
  )

  // Explicit distinct loopback authPublicUrl allowed when no non-loopback publicUrl is present
  assert.equal(
    resolveToolBaseUrls({
      env: {},
      authConfig: {
        authUrl: "http://127.0.0.1:4140",
        authPublicUrl: "http://127.0.0.1:4149",
      },
    }).auth,
    "http://127.0.0.1:4149"
  )

  // Tier 1 (per-project override) and Tier 2 (console base URL)
  const consoleBases = {
    audit: "https://audit.example.test",
    design: "https://design.example.test",
    auth: "https://auth.example.test",
  }
  const appLinks = resolveProjectToolLinks(
    {
      slug: "my-app",
      name: "My App",
      tools: ["spec", "audit", "design", "auth", "palette"],
      toolUrls: { design: "https://custom-design.example.test/my-app?tab=tokens" },
    },
    { toolBaseUrls: consoleBases, knownSlugs: ["spec", "audit", "design", "auth"] }
  )
  assert.equal(appLinks.spec, undefined)
  assert.equal(appLinks.palette, undefined)
  assert.equal(appLinks.design.href, "https://custom-design.example.test/my-app?tab=tokens")
  assert.equal(appLinks.design.source, "project")
  assert.equal(appLinks.design.external, true)
  assert.match(appLinks.design.ariaLabel, /design/i)
  assert.equal(appLinks.audit.href, "https://audit.example.test/my-app/")
  assert.equal(appLinks.audit.source, "console")
  assert.match(appLinks.audit.ariaLabel, /audit/i)
    assert.equal(appLinks.auth.href, "https://auth.example.test/apps/my-app")
    assert.equal(appLinks.auth.source, "console")
    assert.match(appLinks.auth.ariaLabel, /auth/i)

  // Self slugs link to tool console root
  assert.equal(
    resolveProjectToolLinks({ slug: "audit", name: "audit", tools: ["audit"] }, { toolBaseUrls: consoleBases }).audit.href,
    "https://audit.example.test/"
  )
  assert.equal(
    resolveProjectToolLinks({ slug: "auth", name: "auth", tools: ["auth"] }, { toolBaseUrls: consoleBases }).auth.href,
    "https://auth.example.test/"
  )
  assert.equal(
    resolveProjectToolLinks({ slug: "design", name: "design", tools: ["design"] }, { toolBaseUrls: consoleBases }).design.href,
    "https://design.example.test/"
  )

  // Tier 3 (local KB fallback) and Tier 4 (repo fallback)
  const fallbackLinks = resolveProjectToolLinks(
    {
      slug: "demo",
      name: "Demo",
      tools: ["spec", "audit", "design", "auth"],
      toolUrls: { audit: "javascript:alert(1)" },
    },
    { toolBaseUrls: {}, knownSlugs: ["spec", "audit"] }
  )
  assert.deepEqual(fallbackLinks.audit, {
    href: "/audit/",
    external: false,
    source: "kb",
    ariaLabel: "Open audit knowledgebase",
  })
  assert.equal(fallbackLinks.design.href, "https://github.com/polytroper/design")
  assert.equal(fallbackLinks.design.source, "repo")
  assert.equal(fallbackLinks.design.external, true)
  assert.match(fallbackLinks.design.ariaLabel, /design/i)
  assert.equal(fallbackLinks.auth.href, "https://github.com/polytroper/auth")
  assert.equal(fallbackLinks.auth.source, "repo")
  assert.equal(fallbackLinks.auth.external, true)
  assert.match(fallbackLinks.auth.ariaLabel, /auth/i)
})

function initUpstreamTool(tmp, name, files) {
  const bare = path.join(tmp, `${name}-upstream.git`)
  const seed = path.join(tmp, `${name}-seed`)
  git(["init", "--bare", "-b", "main", bare], tmp)
  fs.mkdirSync(seed, { recursive: true })
  git(["init", "-b", "main"], seed)
  git(["config", "user.name", "Test"], seed)
  git(["config", "user.email", "test@example.com"], seed)
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(seed, rel)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, content, "utf8")
  }
  git(["add", "."], seed)
  git(["commit", "-m", `${name} v1`], seed)
  git(["remote", "add", "origin", bare], seed)
  git(["push", "-u", "origin", "main"], seed)
  const sha = git(["rev-parse", "HEAD"], seed)
  return { bare, seed, sha }
}

function commitAndPush(seed, files, message) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(seed, rel)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, content, "utf8")
  }
  git(["add", "."], seed)
  git(["commit", "-m", message], seed)
  git(["push", "origin", "main"], seed)
  return git(["rev-parse", "HEAD"], seed)
}

function makeMinimalPathDir(tmp) {
  const binDir = path.join(tmp, "min-bin")
  fs.mkdirSync(binDir, { recursive: true })
  for (const cmd of ["node", "git", "bash", "sh", "dirname", "pwd", "env"]) {
    try {
      const resolved = execFileSync("which", [cmd], { encoding: "utf8" }).trim().split(/\r?\n/)[0]
      if (resolved) fs.symlinkSync(resolved, path.join(binDir, cmd))
    } catch {}
  }
  return binDir
}

test("spec.tools.lock.json deterministic schema, lifecycle, and fast --frozen worktree materialization", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-lock-test-"))
  const cacheDir = path.join(tmp, "cache")
  const parent = path.join(tmp, "parent")
  const wt = path.join(tmp, "wt")
  try {
    const specUp = initUpstreamTool(tmp, "spec", { "src/cli.mjs": "export {}\n" })
    const designUp = initUpstreamTool(tmp, "design", { "palettes/indy/palette.css": ":root { --bg: #111111; }\n" })

    // Deterministic serialization regardless of input key order
    const serialized = serializeToolsLock({
      schemaVersion: 1,
      tools: {
        spec: { commit: specUp.sha.toUpperCase(), repoUrl: specUp.bare, path: "vendor/spec" },
        design: { commit: designUp.sha.toUpperCase(), path: "vendor/design", repoUrl: designUp.bare },
      },
    })
    assert.deepEqual(Object.keys(JSON.parse(serialized)), ["schemaVersion", "tools"])
    assert.deepEqual(Object.keys(JSON.parse(serialized).tools), ["design", "spec"])
    assert.deepEqual(Object.keys(JSON.parse(serialized).tools.design), ["path", "repoUrl", "commit"])
    assert.equal(JSON.parse(serialized).tools.design.commit, designUp.sha.toLowerCase())

    fs.mkdirSync(parent)
    git(["init", "-b", "main"], parent)
    git(["config", "user.name", "Test"], parent)
    git(["config", "user.email", "test@example.com"], parent)
    fs.writeFileSync(path.join(parent, ".gitignore"), VENDOR_TOOL_GITIGNORE_LINES.join("\n") + "\ntmp/\n")
    writeToolsLock(parent, {
      spec: { path: "vendor/spec", repoUrl: specUp.bare, commit: specUp.sha },
      design: { path: "vendor/design", repoUrl: designUp.bare, commit: designUp.sha },
    })
    git(["add", "."], parent)
    git(["commit", "-m", "initial lockfile"], parent)

    // --frozen populates bare cache & depth-1 checkouts without touching lockfile
    const frozenRes = syncTools({ rootDir: parent, frozen: true, cacheDir, quiet: true })
    assert.equal(frozenRes.ok, true)
    assert.equal(frozenRes.frozen, true)
    assert.deepEqual(frozenRes.updated.sort(), ["vendor/design", "vendor/spec"])
    assert.equal(isMaterializedAtCommit(path.join(parent, "vendor/design"), designUp.sha), true)
    assert.equal(git(["-C", path.join(parent, "vendor/design"), "rev-parse", "--short", "HEAD"], parent), designUp.sha.slice(0, 7))
    assert.equal(git(["status", "--porcelain"], parent), "")

    // Warm --frozen into a brand-new empty git worktree uses local cache only
    git(["worktree", "add", "-b", "wt-frozen", wt], parent)
    assert.equal(fs.existsSync(path.join(wt, "vendor/design")), false)
    const t0 = performance.now()
    const wtRes = syncTools({ rootDir: wt, frozen: true, cacheDir, quiet: true })
    const elapsedMs = performance.now() - t0
    assert.equal(wtRes.ok, true)
    assert.equal(wtRes.results.every(r => r.source === "cache"), true)
    assert.equal(isMaterializedAtCommit(path.join(wt, "vendor/spec"), specUp.sha), true)
    assert.equal(isMaterializedAtCommit(path.join(wt, "vendor/design"), designUp.sha), true)
    assert.ok(elapsedMs < 1000, `Expected fast cache materialization, got ${elapsedMs.toFixed(1)}ms`)

    // Push v2 to design upstream
    const designV2 = commitAndPush(designUp.seed, { "palettes/indy/palette.css": ":root { --bg: #222222; }\n" }, "design v2")

    // --check reports outdated without mutating lockfile or vendor/
    const chk1 = syncTools({ rootDir: parent, check: true, cacheDir, quiet: true })
    assert.equal(chk1.ok, false)
    assert.deepEqual(chk1.outdated, ["design"])
    assert.equal(readToolsLock(parent).tools.design.commit, designUp.sha)
    assert.match(fs.readFileSync(path.join(parent, "vendor/design/palettes/indy/palette.css"), "utf8"), /#111111/)

    // Normal sync updates lockfile unstaged and materializes v2
    const sync1 = syncTools({ rootDir: parent, nowMs: 1_000_000, cacheDir, quiet: true })
    assert.equal(sync1.ok, true)
    assert.deepEqual(sync1.updated, ["vendor/design"])
    assert.equal(readToolsLock(parent).tools.design.commit, designV2)
    assert.match(fs.readFileSync(path.join(parent, "vendor/design/palettes/indy/palette.css"), "utf8"), /#222222/)
    assert.equal(git(["diff", "--cached", "--name-only"], parent), "")
    assert.match(git(["status", "--porcelain"], parent), /spec\.tools\.lock\.json/)

    // Cooldown skips repeated sync
    const sync2 = syncTools({ rootDir: parent, nowMs: 1_000_500, cooldownSec: 21600, cacheDir, quiet: true })
    assert.equal(sync2.skipped, true)
    assert.equal(sync2.reason, "cooldown")

    // --commit commits ONLY spec.tools.lock.json
    const syncCommit = syncTools({ rootDir: parent, commit: true, cacheDir, quiet: true })
    assert.equal(syncCommit.committed, true)
    assert.equal(git(["status", "--porcelain"], parent), "")

    // --check now passes
    const chk2 = syncTools({ rootDir: parent, check: true, cacheDir, quiet: true })
    assert.equal(chk2.ok, true)

    // --force with broken upstream fails open
    writeToolsLock(parent, {
      spec: { path: "vendor/spec", repoUrl: path.join(tmp, "missing-spec.git"), commit: specUp.sha },
    })
    const failOpen = syncTools({ rootDir: parent, force: true, cacheDir, quiet: true })
    assert.equal(failOpen.ok, true)
    assert.equal(failOpen.hadError, true)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("standalone bin/spec-sync bootstraps vendor/spec and locked tools with no vendor/spec or global spec on PATH", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-bootstrap-test-"))
  const cacheDir = path.join(tmp, "cache")
  const fakeHome = path.join(tmp, "home")
  const parent = path.join(tmp, "host-app")
  try {
    fs.mkdirSync(fakeHome, { recursive: true })
    const specUp = initUpstreamTool(tmp, "spec", {
      "src/cli.mjs": "process.exit(0)\n",
    })
    const designUp = initUpstreamTool(tmp, "design", {
      "palettes/indy/palette.css": ":root { --ink: #eeeeee; }\n",
    })
    fs.mkdirSync(path.join(parent, "bin"), { recursive: true })
    git(["init", "-b", "main"], parent)
    const syncScript = path.join(parent, "bin/spec-sync")
    fs.writeFileSync(syncScript, renderRepoSyncScript(), { mode: 0o755 })
    fs.chmodSync(syncScript, 0o755)
    writeToolsLock(parent, {
      spec: { path: "vendor/spec", repoUrl: specUp.bare, commit: specUp.sha },
      design: { path: "vendor/design", repoUrl: designUp.bare, commit: designUp.sha },
    })
    const minBin = makeMinimalPathDir(tmp)

    execFileSync(syncScript, ["--frozen"], {
      cwd: parent,
      env: {
        PATH: minBin,
        HOME: fakeHome,
        SPEC_CACHE_DIR: cacheDir,
        SPEC_NO_HOME_BIN: "1",
      },
      encoding: "utf8",
    })

    assert.ok(fs.existsSync(path.join(cacheDir, "repos/spec.git/HEAD")))
    assert.ok(fs.existsSync(path.join(cacheDir, "repos/design.git/HEAD")))
    assert.ok(fs.existsSync(path.join(parent, "vendor/spec/src/cli.mjs")))
    assert.ok(fs.existsSync(path.join(parent, "vendor/design/palettes/indy/palette.css")))
    assert.equal(git(["-C", path.join(parent, "vendor/design"), "rev-parse", "--short", "HEAD"], parent), designUp.sha.slice(0, 7))
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("--migrate-submodules preserves on-disk files and vendor/javascript/, removes cyclic .gitmodules, and keeps worktrees <1s", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-migrate-test-"))
  const cacheDir = path.join(tmp, "cache")
  const parent = path.join(tmp, "rails-app")
  const wt = path.join(tmp, "rails-wt")
  const prevCacheEnv = process.env.SPEC_CACHE_DIR
  process.env.SPEC_CACHE_DIR = cacheDir
  try {
    const specUp = initUpstreamTool(tmp, "spec", { "src/cli.mjs": "export {}\n" })
    const designUp = initUpstreamTool(tmp, "design", { "palettes/indy/palette.css": ":root { --bg: #000000; }\n" })
    // Add cyclic .gitmodules entries inside both upstreams
    const specSha = commitAndPush(
      specUp.seed,
      { ".gitmodules": `[submodule "vendor/design"]\n\tpath = vendor/design\n\turl = ${designUp.bare}\n` },
      "cyclic link to design"
    )
    const designSha = commitAndPush(
      designUp.seed,
      { ".gitmodules": `[submodule "vendor/spec"]\n\tpath = vendor/spec\n\turl = ${specUp.bare}\n` },
      "cyclic link to spec"
    )

    fs.mkdirSync(path.join(parent, "vendor/javascript"), { recursive: true })
    fs.mkdirSync(path.join(parent, "bin"), { recursive: true })
    git(["init", "-b", "main"], parent)
    git(["config", "user.name", "Test"], parent)
    git(["config", "user.email", "test@example.com"], parent)
    fs.writeFileSync(path.join(parent, "vendor/javascript/application.js"), "console.log('keep')\n")
    fs.writeFileSync(path.join(parent, "spec.config.json"), JSON.stringify({ tools: ["spec", "design"] }))
    fs.writeFileSync(path.join(parent, "bin/spec-sync"), "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 })
    git(["submodule", "add", specUp.bare, "vendor/spec"], parent)
    git(["submodule", "add", designUp.bare, "vendor/design"], parent)
    git(["add", "."], parent)
    git(["commit", "-m", "initial legacy submodules"], parent)

    // Pre-migration vendor/<tool>/.git are gitfiles
    assert.equal(fs.lstatSync(path.join(parent, "vendor/spec/.git")).isFile(), true)
    assert.equal(fs.lstatSync(path.join(parent, "vendor/design/.git")).isFile(), true)

    // --commit refuses when unrelated staged edits exist
    fs.writeFileSync(path.join(parent, "unrelated.txt"), "staged\n")
    git(["add", "unrelated.txt"], parent)
    const blocked = syncTools({ rootDir: parent, migrateSubmodules: true, commit: true, cacheDir, quiet: true })
    assert.equal(blocked.ok, false)
    assert.equal(blocked.migrated, false)
    assert.equal(fs.existsSync(path.join(parent, ".gitmodules")), true)
    git(["reset", "HEAD", "--", "unrelated.txt"], parent)
    fs.rmSync(path.join(parent, "unrelated.txt"))

    // Migrate cleanly with --commit
    const res = syncTools({ rootDir: parent, migrateSubmodules: true, commit: true, cacheDir, quiet: true })
    assert.equal(res.ok, true)
    assert.equal(res.migrated, true)
    assert.equal(res.committed, true)

    // On-disk files preserved, .git converted to standalone cache-backed directories
    assert.ok(fs.existsSync(path.join(parent, "vendor/spec/src/cli.mjs")))
    assert.ok(fs.existsSync(path.join(parent, "vendor/design/palettes/indy/palette.css")))
    assert.equal(fs.lstatSync(path.join(parent, "vendor/spec/.git")).isDirectory(), true)
    assert.equal(fs.lstatSync(path.join(parent, "vendor/design/.git")).isDirectory(), true)
    assert.ok(fs.existsSync(path.join(parent, "vendor/spec/.git/objects/info/alternates")))
    assert.ok(fs.existsSync(path.join(parent, "vendor/design/.git/objects/info/alternates")))
    assert.equal(fs.existsSync(path.join(parent, "vendor/spec/vendor/design/.git")), false)
    assert.equal(fs.existsSync(path.join(parent, ".gitmodules")), false)
    assert.doesNotMatch(git(["config", "--local", "--list"], parent), /^submodule\./m)

    // vendor/javascript/ remains tracked and NOT ignored; per-tool rules exist without blanket /vendor/
    assert.equal(git(["ls-files", "vendor/javascript/application.js"], parent), "vendor/javascript/application.js")
    assert.throws(() => execFileSync("git", ["check-ignore", "vendor/javascript/application.js"], { cwd: parent, stdio: "ignore" }))
    const giLines = fs.readFileSync(path.join(parent, ".gitignore"), "utf8").split(/\r?\n/).map(l => l.trim())
    for (const rule of VENDOR_TOOL_GITIGNORE_LINES) {
      assert.ok(giLines.includes(rule), `Missing .gitignore rule ${rule}`)
    }
    assert.ok(!giLines.includes("/vendor/") && !giLines.includes("vendor/"))

    const lock = readToolsLock(parent)
    assert.equal(lock.tools.spec.commit, specSha)
    assert.equal(lock.tools.design.commit, designSha)

    // git worktree add + git submodule update --init --recursive finishes in <1s with zero nested clones
    const wtEnv = { ...FILE_PROTO_ENV, SPEC_CACHE_DIR: cacheDir }
    const t0 = performance.now()
    git(["worktree", "add", "-b", "wt-check", wt], parent, wtEnv)
    git(["submodule", "update", "--init", "--recursive"], wt, wtEnv)
    const elapsedMs = performance.now() - t0
    assert.ok(elapsedMs < 1000, `Expected worktree add + submodule update <1000ms, got ${elapsedMs.toFixed(1)}ms`)
    assert.ok(fs.existsSync(path.join(wt, "vendor/spec/src/cli.mjs")))
    assert.ok(fs.existsSync(path.join(wt, "vendor/design/palettes/indy/palette.css")))
    assert.equal(fs.existsSync(path.join(wt, "vendor/spec/vendor/design/.git")), false)
    assert.equal(git(["-C", path.join(wt, "vendor/design"), "rev-parse", "HEAD"], wt), designSha)
  } finally {
    if (prevCacheEnv === undefined) delete process.env.SPEC_CACHE_DIR
    else process.env.SPEC_CACHE_DIR = prevCacheEnv
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("pre-commit hook blocks .gitmodules and mode 160000 gitlinks, chains pre-commit.local, and ensureVendorToolGitignore tracks future lockfile tools", () => {
  const hookEnv = { ...process.env, SPEC_ALLOW_SUBMODULES: "" }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spec-precommit-test-"))
  try {
    git(["init", "-b", "main"], dir, hookEnv)
    git(["config", "user.name", "Test User"], dir, hookEnv)
    git(["config", "user.email", "test@example.com"], dir, hookEnv)
    const existingHookDir = path.join(dir, ".githooks")
    fs.mkdirSync(existingHookDir, { recursive: true })
    fs.writeFileSync(
      path.join(existingHookDir, "pre-commit"),
      "#!/usr/bin/env bash\nif [ -n \"${FAIL_LOCAL_HOOK:-}\" ]; then echo local-failed >&2; exit 42; fi\necho local-ok\n",
      { mode: 0o755 }
    )

    const res = installSyncHooks({ rootDir: dir })
    assert.equal(res.ok, true)
    assert.ok(fs.existsSync(path.join(dir, ".githooks/pre-commit")))
    assert.ok(fs.existsSync(path.join(dir, ".githooks/pre-commit.local")))

    // Normal commit succeeds and runs chained pre-commit.local
    fs.writeFileSync(path.join(dir, "hello.txt"), "hi\n")
    git(["add", "hello.txt"], dir, hookEnv)
    git(["commit", "-m", "normal commit"], dir, hookEnv)

    // Chained pre-commit.local failure blocks commit
    fs.writeFileSync(path.join(dir, "hello.txt"), "hi2\n")
    git(["add", "hello.txt"], dir, hookEnv)
    assert.throws(
      () => git(["commit", "-m", "should fail local"], dir, { ...hookEnv, FAIL_LOCAL_HOOK: "1" }),
      /local-failed/
    )
    git(["reset", "--hard", "HEAD"], dir, hookEnv)

    // Staging .gitmodules is blocked
    fs.writeFileSync(path.join(dir, ".gitmodules"), "[submodule \"vendor/foo\"]\n\tpath = vendor/foo\n\turl = https://example.com/foo.git\n")
    git(["add", ".gitmodules"], dir, hookEnv)
    assert.throws(
      () => git(["commit", "-m", "add gitmodules"], dir, hookEnv),
      /Committing \.gitmodules is forbidden/
    )
    git(["rm", "-f", ".gitmodules"], dir, hookEnv)

    // Staging a mode 160000 gitlink is blocked
    const headSha = git(["rev-parse", "HEAD"], dir, hookEnv)
    git(["update-index", "--add", "--cacheinfo", `160000,${headSha},vendor/sneaky`], dir, hookEnv)
    assert.throws(
      () => git(["commit", "-m", "add gitlink"], dir, hookEnv),
      /git submodule gitlinks \(mode 160000\) is forbidden/
    )
    git(["rm", "--cached", "-f", "vendor/sneaky"], dir, hookEnv)

    // Future custom tool in spec.tools.lock.json is automatically added to .gitignore
    fs.writeFileSync(
      path.join(dir, "spec.tools.lock.json"),
      JSON.stringify({
        schemaVersion: 1,
        tools: {
          futuretool: {
            path: "vendor/futuretool",
            repoUrl: "https://github.com/polytroper/futuretool.git",
            commit: headSha,
          },
        },
      }, null, 2) + "\n"
    )
    ensureVendorToolGitignore(dir)
    const gi = fs.readFileSync(path.join(dir, ".gitignore"), "utf8")
    assert.match(gi, /^\/vendor\/futuretool\/$/m)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
