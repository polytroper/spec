import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { execFileSync } from "node:child_process"
import { normalizeProject } from "../src/core/config.mjs"
import {
  buildBreadcrumbs,
  buildDocTree,
  buildKbIndex,
  checkKb,
  createComment,
  formatDocLabel,
  formatNavLabel,
  readComments,
  renderKbDocument,
  renderLlmsTxt,
  safeAssetPath,
  safeDocPath,
  setCommentStatus,
} from "../src/core/kb.mjs"

function makeFixtureRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spec-kb-test-"))
  fs.mkdirSync(path.join(dir, "docs/ui/editor/images"), { recursive: true })
  fs.mkdirSync(path.join(dir, "docs/guides"), { recursive: true })
  fs.mkdirSync(path.join(dir, "docs/decisions"), { recursive: true })
  fs.mkdirSync(path.join(dir, "src"), { recursive: true })

  fs.writeFileSync(path.join(dir, "src/app.js"), "console.log('hi')\n")
  fs.writeFileSync(path.join(dir, "docs/README.md"), "# Fixture\n\nSee [principles](engineering-principles.md) and [ADR 0001](decisions/0001-init.md).\n")
  fs.writeFileSync(path.join(dir, "docs/engineering-principles.md"), "# Principles\n\nKeep it simple.\n")
  fs.writeFileSync(
    path.join(dir, "docs/ui/README.md"),
    "<!-- sources: src/app.js -->\n\n# UI Guides\n\nCopy [`template.md`](template.md) when adding a new surface; see [`MAINTAINING.md`](MAINTAINING.md) for screenshot and verification rules.\n"
  )
  fs.writeFileSync(path.join(dir, "docs/ui/MAINTAINING.md"), "# Maintaining\n")
  fs.writeFileSync(path.join(dir, "docs/ui/template.md"), "<!-- sources: src/app.js -->\n\n# Template\n\n## Purpose\n\n## Expected User Interactions\n\n## Decision Log\n")
  fs.writeFileSync(path.join(dir, "docs/ui/editor/README.md"), "<!-- sources: src/app.js -->\n\n# Editor\n\n## Purpose\n\nEdit scenes.\n\n## Expected User Interactions\n\n- Click controls.\n\n## Decision Log\n\n- **2026-12-26:** Initial editor spec.\n\n![Shot](images/ok.png)\n\n![Missing shot](images/missing.png)\n")
  fs.writeFileSync(path.join(dir, "docs/ui/editor/images/ok.png"), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  fs.writeFileSync(path.join(dir, "docs/guides/howto.md"), "# How To\n\nBack to [home](../README.md).\n")
  fs.writeFileSync(path.join(dir, "docs/decisions/README.md"), "# ADRs\n\n- [0001](0001-init.md)\n")
  fs.writeFileSync(path.join(dir, "docs/decisions/template.md"), "# ADR-NNNN\n")
  fs.writeFileSync(path.join(dir, "docs/decisions/0001-init.md"), "# ADR-0001: Init\n\n- **Status:** accepted\n\n## Evidence\n\n- `src/app.js`\n")
  fs.writeFileSync(
    path.join(dir, "docs/ui/screenshots.manifest.json"),
    JSON.stringify({
      total_count: 2,
      captured_count: 1,
      shots: [
        { id: "ok", img: "editor/images/ok.png", captured: true },
        { id: "missing", img: "editor/images/missing.png", captured: false },
      ],
    })
  )

  execFileSync("git", ["init", "-b", "main"], { cwd: dir, stdio: "ignore" })
  execFileSync("git", ["config", "user.name", "Test"], { cwd: dir, stdio: "ignore" })
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir, stdio: "ignore" })
  execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" })
  execFileSync("git", ["commit", "-m", "initial"], { cwd: dir, stdio: "ignore" })
  return dir
}

test("doc tree, link rewriting, figure promotion, placeholders, and sources footer", () => {
  const dir = makeFixtureRepo()
  try {
    const project = normalizeProject({ slug: "demo", repoRoot: dir })
    const tree = buildDocTree(project)
    assert.deepEqual(tree.top, ["README.md", "engineering-principles.md"])
    assert.equal(tree.guidesIndex, "ui/README.md")
    assert.ok(!tree.guides.some(g => g.name === "template"))
    assert.ok(!tree.allDocs.includes("ui/template.md"))
    assert.equal(tree.sections.length, 1)
    assert.equal(tree.sections[0].name, "guides")
    assert.deepEqual(tree.decisions, ["decisions/README.md", "decisions/0001-init.md"])

    const editor = renderKbDocument(project, "ui/editor/README.md", { basePath: "/~spec" })
    assert.ok(editor)
    assert.match(editor.html, /<figure class="kb-figure"><img src="\/~spec\/asset\/ui\/editor\/images\/ok\.png" alt="Shot" loading="lazy"><figcaption>Shot<\/figcaption><\/figure>/)
    assert.match(editor.html, /kb-figure--pending/)
    assert.match(editor.html, /Screenshot pending/)
    assert.match(editor.html, /missing\.png/)
    assert.match(editor.html, /Sources — last changed/)
    assert.match(editor.html, /src\/app\.js/)
    assert.match(editor.html, /[0-9a-f]{7} · \d{4}-\d{2}-\d{2}/)

    const readme = renderKbDocument(project, "README.md", { basePath: "/demo" })
    assert.match(readme.html, /href="\/demo\/engineering-principles"/)
    assert.match(readme.html, /href="\/demo\/decisions\/0001-init"/)

    const uiReadme = renderKbDocument(project, "ui/README.md", { basePath: "/spec" })
    assert.ok(uiReadme)
    assert.match(
      uiReadme.html,
      /Copy <a href="\/spec\/ui\/template"><code>template\.md<\/code><\/a> when adding a new surface; see <a href="\/spec\/ui\/MAINTAINING"><code>MAINTAINING\.md<\/code><\/a> for screenshot and verification rules\./
    )
    assert.ok(renderKbDocument(project, "ui/template", { basePath: "/spec" }))
    assert.ok(renderKbDocument(project, "ui/MAINTAINING", { basePath: "/spec" }))

    const crumbs = buildBreadcrumbs(project.docsRoot, "ui/editor/README.md", "/demo")
    assert.deepEqual(crumbs, [
      { name: "ui", href: "/demo/ui/README" },
      { name: "editor", href: "/demo/ui/editor/README" },
    ])

    assert.equal(safeDocPath(project.docsRoot, "../src/app.js"), null)
    assert.equal(safeAssetPath(project.docsRoot, "../src/app.js"), null)
    assert.ok(safeAssetPath(project.docsRoot, "ui/editor/images/ok.png"))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("JSONL comment CRUD, index.json, llms.txt, and checkKb", () => {
  const dir = makeFixtureRepo()
  try {
    const project = normalizeProject({ slug: "demo", repoRoot: dir })
    assert.equal(checkKb(project).ok, true)

    const c = createComment(project, {
      path: "README.md",
      anchor: "fixture",
      heading: "Fixture",
      quote: "principles",
      body: "Clarify setup steps.",
    })
    assert.match(c.id, /^[a-f0-9]{8}$/)
    assert.equal(c.status, "open")
    assert.ok(c.created_at)

    const all = readComments(project)
    assert.equal(all.length, 1)
    assert.equal(all[0].body, "Clarify setup steps.")

    const idx = buildKbIndex(project, { basePath: "/~spec" })
    assert.equal(idx.openCommentsCount, 1)
    assert.ok(idx.docs.some(d => d.path === "README.md" && d.openComments === 1))
    const llms = renderLlmsTxt(project, { basePath: "/~spec" })
    assert.match(llms, /# demo/)
    assert.match(llms, /\/~spec\/raw\/README\.md/)

    // Open comment triggers med finding in checkKb
    const chkOpen = checkKb(project)
    assert.equal(chkOpen.ok, false)
    assert.ok(chkOpen.findings.some(f => f.kind === "OPEN_KB_COMMENT"))

    const resolved = setCommentStatus(project, c.id, "resolved")
    assert.equal(resolved.status, "resolved")
    assert.ok(resolved.resolved_at)
    assert.equal(checkKb(project).ok, true)

    const reopened = setCommentStatus(project, c.id, "open")
    assert.equal(reopened.status, "open")
    assert.equal(readComments(project, { status: "open" }).length, 1)

    // UI spec missing required sections triggers med finding
    setCommentStatus(project, c.id, "resolved")
    fs.writeFileSync(path.join(dir, "docs/ui/incomplete.md"), "<!-- sources: src/app.js -->\n\n# Incomplete\n\nOnly notes.\n")
    const chkMissing = checkKb(project)
    assert.equal(chkMissing.ok, false)
    const missingFinding = chkMissing.findings.find(f => f.kind === "MISSING_UI_SPEC_SECTION")
    assert.ok(missingFinding)
    assert.equal(missingFinding.severity, "med")
    assert.match(missingFinding.msg, /Purpose/)
    assert.match(missingFinding.msg, /Expected User Interactions/)
    assert.match(missingFinding.msg, /Decision Log/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("parseSourcesComment ignores HTML comment tokens inside code spans and fences", () => {
  const dir = makeFixtureRepo()
  try {
    const project = normalizeProject({ slug: "demo", repoRoot: dir })
    fs.writeFileSync(
      path.join(dir, "docs/prose-only.md"),
      "# Prose Only\n\nGuides use `<!-- sources: ... -->` traceability.\n\n```md\n<!-- sources: missing/file.js -->\n```\n"
    )
    const proseDoc = renderKbDocument(project, "prose-only.md", { basePath: "/spec" })
    assert.ok(proseDoc)
    assert.match(proseDoc.html, /<code>&lt;!-- sources: \.\.\. --&gt;<\/code>/)
    assert.doesNotMatch(proseDoc.html, /<code><\/code>/)
    assert.deepEqual(proseDoc.sources, [])
    assert.doesNotMatch(proseDoc.html, /Sources — last changed/)

    fs.writeFileSync(
      path.join(dir, "docs/header-and-prose.md"),
      "<!-- sources: src/app.js -->\n\n# Header And Prose\n\nDeclare `<!-- sources: ... -->` at the top.\n"
    )
    const bothDoc = renderKbDocument(project, "header-and-prose.md", { basePath: "/spec" })
    assert.ok(bothDoc)
    assert.match(bothDoc.html, /<code>&lt;!-- sources: \.\.\. --&gt;<\/code>/)
    assert.deepEqual(
      bothDoc.sources.map(s => s.file),
      ["src/app.js"]
    )
    assert.match(bothDoc.html, /Sources — last changed/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("formatNavLabel and formatDocLabel normalize casing while preserving acronyms", () => {
  assert.equal(formatDocLabel("MAINTAINING.md"), "Maintaining")
  assert.equal(formatDocLabel("auth-status.md"), "Auth status")
  assert.equal(formatDocLabel("base-spec.md"), "Base spec")
  assert.equal(formatDocLabel("ui-ux-principles.md"), "UI/UX principles")
  assert.equal(formatNavLabel("kb-reader"), "KB reader")
  assert.equal(
    formatDocLabel("0011-native-oidc-auth-and-cf-access-bypass.md"),
    "0011 · Native OIDC auth and CF access bypass"
  )
  assert.equal(
    formatDocLabel("0003-jsonl-comments-and-ai-endpoints.md"),
    "0003 · JSONL comments and AI endpoints"
  )
})
