import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { execFileSync } from "node:child_process"
import { SPEC_ROOT } from "../src/core/env.mjs"
import {
  auditNoRogueHex,
  auditThemeContrast,
  getLoadedFleetIcons,
  loadFallbackTheme,
  loadFleetIcons,
  loadTheme,
  parsePaletteCss,
  renderThemeCss,
} from "../src/theme/palette.mjs"

test("vendor/design indium theme passes all WCAG AA contrast checks (>= 4.5:1)", () => {
  const theme = loadTheme(SPEC_ROOT)
  assert.equal(theme.mode, "polytroper-design")
  assert.equal(theme.paletteName, "indium")
  assert.equal(theme.appSlug, "spec")
  assert.equal(theme.jsonMatchesCss, true)
  const contrast = auditThemeContrast(theme)
  assert.equal(
    contrast.ok,
    true,
    contrast.findings.map(f => f.msg).join("; ")
  )
  const css = renderThemeCss(theme)
  assert.match(css, /--bg:\s*var\(--bg-spec\)/)
  assert.match(css, /--accent:\s*var\(--acc-spec\)/)
})

test("neutral fallback theme passes all WCAG AA contrast checks with zero private hex overlap", () => {
  const fallback = loadFallbackTheme(SPEC_ROOT)
  assert.equal(fallback.mode, "fallback")
  const contrast = auditThemeContrast(fallback)
  assert.equal(
    contrast.ok,
    true,
    contrast.findings.map(f => f.msg).join("; ")
  )

  const allFallbackHexes = [
    ...new Set([...fallback.cssRaw.matchAll(/#[0-9a-fA-F]{6}\b/g)].map(m => m[0].toLowerCase())),
  ]
  for (const palName of ["indium", "indium-light", "indy"]) {
    const palCssPath = path.join(SPEC_ROOT, "vendor/design/palettes", palName, "palette.css")
    if (!fs.existsSync(palCssPath)) continue
    const privateHexes = new Set(Object.values(parsePaletteCss(fs.readFileSync(palCssPath, "utf8"))).map(h => h.toLowerCase()))
    const overlap = allFallbackHexes.filter(h => privateHexes.has(h))
    assert.deepEqual(overlap, [], `fallback.css overlapped ${palName} hex(es): ${overlap.join(", ")}`)
  }
})

test("loadTheme gracefully falls back when vendor/design and vendor/palette are absent", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-fallback-test-"))
  try {
    fs.mkdirSync(path.join(tmp, "src/theme"), { recursive: true })
    fs.copyFileSync(
      path.join(SPEC_ROOT, "src/theme/fallback.css"),
      path.join(tmp, "src/theme/fallback.css")
    )
    const theme = loadTheme(tmp)
    assert.equal(theme.mode, "fallback")
    assert.match(renderThemeCss(theme), /--in-shell:/)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("server UI and handler modules contain zero hardcoded hex colors", () => {
  const res = auditNoRogueHex([
    path.join(SPEC_ROOT, "src/server/render.mjs"),
    path.join(SPEC_ROOT, "src/server/styles.mjs"),
    path.join(SPEC_ROOT, "src/server/client.mjs"),
    path.join(SPEC_ROOT, "src/server/server.mjs"),
    path.join(SPEC_ROOT, "src/server/project_handler.mjs"),
  ])
  assert.equal(res.ok, true, res.findings.map(f => f.msg).join("; "))
})

test("tracked public repo files contain no private host paths", () => {
  const files = execFileSync("git", ["ls-files"], { cwd: SPEC_ROOT, encoding: "utf8" })
    .split(/\r?\n/)
    .filter(f => f && !f.startsWith("vendor/") && f !== "bin/ci" && !f.startsWith("test/palette_test.mjs"))
  const bad = []
  for (const rel of files) {
    const abs = path.join(SPEC_ROOT, rel)
    if (!fs.existsSync(abs) || fs.lstatSync(abs).isSymbolicLink()) continue
    const txt = fs.readFileSync(abs, "utf8")
    if (/(?:\/home\/indy|\/Users\/cwalker)/.test(txt)) bad.push(rel)
  }
  assert.deepEqual(bad, [], `Private path found in: ${bad.join(", ")}`)
})

test("assets/icon.svg matches spec Stencil Gap + Datum Node 64x64 BookMarked icon", async () => {
  const iconPath = path.join(SPEC_ROOT, "assets/icon.svg")
  assert.ok(fs.existsSync(iconPath), "assets/icon.svg must exist")
  const raw = fs.readFileSync(iconPath, "utf8").trim()
  assert.match(raw, /^<svg\b[^>]*width="64" height="64" viewBox="0 0 24 24"[^>]*data-fleet-favicon="spec"[^>]*>[\s\S]*<\/svg>$/)
  const icons = await loadFleetIcons(SPEC_ROOT)
  assert.equal(icons.available, true)
  const expected = icons.renderFleetFaviconSvg("spec", { mode: "dark" }).replace('width="32" height="32"', 'width="64" height="64"')
  assert.equal(raw, expected)
})

test("loadFleetIcons and getLoadedFleetIcons are path-keyed and do not leak SPEC_ROOT icons to isolated roots", async () => {
  const loaded = await loadFleetIcons(SPEC_ROOT)
  assert.equal(loaded.available, true)
  assert.equal(getLoadedFleetIcons(SPEC_ROOT).available, true)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spec-no-design-icons-"))
  try {
    const isolated = await loadFleetIcons(tmp)
    assert.equal(isolated.available, false)
    assert.equal(getLoadedFleetIcons(tmp).available, false)
    assert.equal(getLoadedFleetIcons(tmp, { repoRoot: tmp }).available, false)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})
