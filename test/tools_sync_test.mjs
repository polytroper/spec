import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { execFileSync } from "node:child_process"
import {
  defaultToolsForOwnership,
  installSyncHooks,
  resolveProjectToolLinks,
  resolveToolBaseUrls,
  sanitizeHttpUrl,
  syncTools,
} from "../src/core/tools.mjs"

const FILE_PROTO_ENV = {
  ...process.env,
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: "protocol.file.allow",
  GIT_CONFIG_VALUE_0: "always",
}

function git(args, cwd, env = FILE_PROTO_ENV) {
  return execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim()
}

test("defaultToolsForOwnership keeps personal tools off Hack Club repos by default", () => {
  assert.deepEqual(defaultToolsForOwnership("personal"), ["spec", "audit", "design", "auth"])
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
  process.env.GIT_CONFIG_COUNT = "1"
  process.env.GIT_CONFIG_KEY_0 = "protocol.file.allow"
  process.env.GIT_CONFIG_VALUE_0 = "always"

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
      },
      authConfig: { publicUrl: "https://spec.example.test" },
    }),
    {
      audit: "https://audit-custom.example.test",
      design: "https://design-custom.example.test",
      auth: "https://auth-custom.example.test",
    }
  )

  // Sibling subdomain derivation from SPEC_PUBLIC_URL without leaking loopback authUrl
  assert.deepEqual(
    resolveToolBaseUrls({
      env: {},
      authConfig: {
        publicUrl: "https://spec.example.test",
        authUrl: "http://127.0.0.1:4140",
        authPublicUrl: "http://127.0.0.1:4140",
      },
    }),
    {
      audit: "https://audit.example.test",
      design: "https://design.example.test",
      auth: "https://auth.example.test",
    }
  )

  // Explicit null / empty string in toolUrls locks key and disables derivation
  assert.deepEqual(
    resolveToolBaseUrls({
      env: { SPEC_AUDIT_PUBLIC_URL: "https://audit.example.test" },
      authConfig: { publicUrl: "https://spec.example.test" },
      toolUrls: { audit: null, design: "" },
    }),
    {
      audit: null,
      design: null,
      auth: "https://auth.example.test",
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
    { audit: null, design: null, auth: null }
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
