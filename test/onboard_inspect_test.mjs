import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { execFileSync } from "node:child_process"
import { inspectRepo, isPathAllowed, onboardRepo } from "../src/core/onboard.mjs"

test("inspectRepo discovers AI context, stack, ownership, and preserves existing docs on onboard", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-onboard-test-"))
  const repo = path.join(tmp, "my-rails-app")
  const projectsFile = path.join(tmp, "projects.json")
  const auditFile = path.join(tmp, "apps.json")

  try {
    fs.mkdirSync(path.join(repo, ".cursor/rules"), { recursive: true })
    fs.mkdirSync(path.join(repo, "docs"), { recursive: true })
    fs.mkdirSync(path.join(repo, "config"), { recursive: true })
    fs.writeFileSync(path.join(repo, "Gemfile"), 'gem "rails"\n')
    fs.writeFileSync(path.join(repo, "config/routes.rb"), "Rails.application.routes.draw {}\n")
    fs.writeFileSync(path.join(repo, "AGENTS.md"), "# Existing Guide\n\nKeep this text.\n")
    fs.writeFileSync(path.join(repo, ".cursorrules"), "Be concise.\n")
    fs.writeFileSync(path.join(repo, ".cursor/rules/style.mdc"), "Use Tailwind.\n")
    fs.writeFileSync(path.join(repo, "docs/README.md"), "# Original Docs\n\nDo not clobber.\n")
    fs.writeFileSync(path.join(repo, "README.md"), "# My Rails App\n")

    execFileSync("git", ["init", "-b", "main"], { cwd: repo, stdio: "ignore" })
    execFileSync("git", ["config", "user.name", "Test"], { cwd: repo, stdio: "ignore" })
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repo, stdio: "ignore" })
    execFileSync("git", ["remote", "add", "origin", "https://github.com/hackclub/my-rails-app.git"], { cwd: repo, stdio: "ignore" })
    execFileSync("git", ["add", "."], { cwd: repo, stdio: "ignore" })
    execFileSync("git", ["commit", "-m", "initial commit"], { cwd: repo, stdio: "ignore" })

    const info = inspectRepo(repo)
    assert.equal(info.ownership, "hackclub")
    assert.equal(info.themePolicy, "project-custom")
    assert.deepEqual(info.recommendedTools, ["spec"])
    assert.equal(info.stack.primary, "rails")
    assert.ok(info.context.aiGuides.some(g => g.path === "AGENTS.md"))
    assert.ok(info.context.aiGuides.some(g => g.path === ".cursorrules"))
    assert.ok(info.context.aiGuides.some(g => g.path === ".cursor/rules/style.mdc"))
    assert.match(info.synthesisPrompt, /onboarding-context\.md/)

    const res1 = onboardRepo({
      dir: repo,
      installSubmodules: false,
      installHooks: true,
      register: true,
      projectsFile,
      auditRegistryFile: auditFile,
    })
    assert.equal(res1.ok, true)
    assert.equal(fs.readFileSync(path.join(repo, "docs/README.md"), "utf8"), "# Original Docs\n\nDo not clobber.\n")
    const agents1 = fs.readFileSync(path.join(repo, "AGENTS.md"), "utf8")
    assert.match(agents1, /Keep this text\./)
    assert.match(agents1, /<!-- spec:managed:start -->/)
    assert.ok(fs.existsSync(path.join(repo, "docs/onboarding-context.md")))
    assert.ok(fs.existsSync(path.join(repo, "bin/spec-sync")))
    assert.ok(fs.existsSync(path.join(repo, ".agents/skills/spec/SKILL.md")))
    assert.equal(fs.readlinkSync(path.join(repo, "CLAUDE.md")), "AGENTS.md")
    assert.equal(fs.readlinkSync(path.join(repo, "GEMINI.md")), "AGENTS.md")
    assert.ok(fs.existsSync(projectsFile))

    // Running onboard a second time must be idempotent for managed block
    onboardRepo({
      dir: repo,
      installSubmodules: false,
      installHooks: false,
      register: false,
      projectsFile,
      auditRegistryFile: auditFile,
    })
    const agents2 = fs.readFileSync(path.join(repo, "AGENTS.md"), "utf8")
    assert.equal((agents2.match(/<!-- spec:managed:start -->/g) || []).length, 1)

    // Create brand-new repo
    const newRepo = path.join(tmp, "fresh-app")
    assert.equal(isPathAllowed(newRepo, [tmp]), true)
    assert.equal(isPathAllowed("/etc/passwd", [tmp]), false)
    const resNew = onboardRepo({
      dir: newRepo,
      slug: "fresh-app",
      name: "Fresh App",
      ownership: "personal",
      tools: ["spec", "audit"],
      create: true,
      installSubmodules: false,
      installHooks: true,
      register: true,
      projectsFile,
      auditRegistryFile: auditFile,
    })
    assert.equal(resNew.ok, true)
    assert.ok(fs.existsSync(path.join(newRepo, ".git")))
    assert.ok(fs.existsSync(path.join(newRepo, "docs/README.md")))
    const uiTemplate = fs.readFileSync(path.join(newRepo, "docs/ui/template.md"), "utf8")
    assert.match(uiTemplate, /## Purpose/)
    assert.match(uiTemplate, /## Expected User Interactions/)
    assert.match(uiTemplate, /## Decision Log/)
    const newUi = fs.readFileSync(path.join(newRepo, "docs/ui-ux-principles.md"), "utf8")
    assert.match(newUi, /clear, concise, and sleek/i)
    const newAgents = fs.readFileSync(path.join(newRepo, "AGENTS.md"), "utf8")
    assert.match(newAgents, /base-spec\.md/)
    assert.match(newAgents, /docs\/ui\//)
    assert.match(newAgents, /\/~spec\//)
    const newEng = fs.readFileSync(path.join(newRepo, "docs/engineering-principles.md"), "utf8")
    assert.match(newEng, /\/~spec\//)
    assert.ok(fs.existsSync(path.join(newRepo, "audit.config.mjs")))
    assert.ok(fs.existsSync(auditFile))
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})
