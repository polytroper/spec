import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { execFileSync } from "node:child_process"
import { defaultToolsForOwnership, installSyncHooks, syncTools } from "../src/core/tools.mjs"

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
  assert.deepEqual(defaultToolsForOwnership("personal"), ["spec", "audit", "palette", "auth"])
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
