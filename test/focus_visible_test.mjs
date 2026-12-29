import assert from "node:assert/strict"
import path from "node:path"
import test from "node:test"
import { SPEC_ROOT, withEphemeralServer } from "../src/core/env.mjs"
import { createSpecServer } from "../src/server/server.mjs"
import { auditNoRogueHex } from "../src/theme/palette.mjs"

test("root console and pages expose Indium shell, high-contrast :focus-visible rings, and focusable <main>", async () => {
  await withEphemeralServer(
    () =>
      createSpecServer({
        projects: [
          {
            slug: "spec",
            name: "spec",
            description: "Wiki knowledgebase",
            repoRoot: SPEC_ROOT,
            isSelf: true,
          },
        ],
        authConfig: { trustProxy: false },
      }),
    async baseUrl => {
      const fleetHtml = await (await fetch(`${baseUrl}/`)).text()
      assert.match(fleetHtml, /<html lang="en" data-indium-app="spec" data-indium-mode="dark">/)
      assert.match(fleetHtml, /<body class="in-app">/)
      assert.match(fleetHtml, /<div class="in-app-shell in-shell">/)
      assert.match(fleetHtml, /<a class="skip-link" href="#main">/)
      assert.match(fleetHtml, /<main id="main" tabindex="-1" class="in-body page-shell">/)

      const styleMatch = /<style>([\s\S]*?)<\/style>/.exec(fleetHtml)
      assert.ok(styleMatch, "Expected inline <style> on /")
      const css = styleMatch[1]

      assert.match(
        css,
        /:focus-visible,[\s\S]*?outline:\s*3px solid var\(--focus-ring\);[\s\S]*?outline-offset:\s*2px;[\s\S]*?box-shadow:\s*0 0 0 2px var\(--bg\);/
      )
      assert.match(
        css,
        /main\[tabindex="-1"\]:focus-visible\s*\{[\s\S]*?outline:\s*2px solid var\(--focus-ring\);[\s\S]*?outline-offset:\s*-4px;/
      )

      const requiredSelectors = [
        ".skip-link:focus-visible",
        ".brand:focus-visible",
        ".nav-link:focus-visible",
        ".card__title a:focus-visible",
        ".dev-preview-link:focus-visible",
      ]
      for (const sel of requiredSelectors) {
        assert.ok(css.includes(sel), `Expected ${sel} rule in inline stylesheet`)
      }
      const indiumCss = await (await fetch(`${baseUrl}/~design/indium.css`)).text()
      assert.ok(indiumCss.includes(".in-btn:focus-visible"), "Expected .in-btn:focus-visible in indium.css")
      assert.ok(indiumCss.includes(".in-nav-item:focus-visible"), "Expected .in-nav-item:focus-visible in indium.css")
      assert.ok(indiumCss.includes(".in-input:focus-visible"), "Expected .in-input:focus-visible in indium.css")

      for (const route of ["/spec/", "/~spec/", "/base", "/setup"]) {
        const html = await (await fetch(`${baseUrl}${route}`)).text()
        assert.match(html, /<main id="main" tabindex="-1"/, `Expected focusable <main> on ${route}`)
      }
    }
  )

  const hexAudit = auditNoRogueHex([
    path.join(SPEC_ROOT, "src/server/styles.mjs"),
    path.join(SPEC_ROOT, "src/server/render.mjs"),
    path.join(SPEC_ROOT, "src/server/client.mjs"),
    path.join(SPEC_ROOT, "src/server/server.mjs"),
    path.join(SPEC_ROOT, "src/server/project_handler.mjs"),
  ])
  assert.equal(hexAudit.ok, true, hexAudit.findings.map(f => f.msg).join("; "))
})
