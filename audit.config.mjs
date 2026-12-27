import fs from "node:fs"
import path from "node:path"
import { auditNoRogueHex, auditThemeContrast, loadFallbackTheme, loadTheme } from "./src/theme/palette.mjs"

export default {
  slug: "spec",
  name: "spec",
  description: "Wiki-style knowledgebase for AI and human consumption with /~spec/ dual-serving and personal tool auto-sync.",
  ownership: "personal",
  themePolicy: "polytroper-design",
  targetBranch: "main",
  suites: {
    kb: {
      sink: true,
      failOn: "med",
      invariants: [
        ({ rootDir }) => {
          const findings = []
          const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"))
          if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
            findings.push({
              direction: "code->kb",
              severity: "high",
              kind: "RUNTIME_DEP_VIOLATION",
              file: "package.json",
              msg: "spec must keep zero runtime dependencies",
            })
          }
          for (const fname of ["AGENTS.md", "CLAUDE.md", "GEMINI.md"]) {
            if (!fs.existsSync(path.join(rootDir, fname))) {
              findings.push({
                direction: "code->kb",
                severity: "med",
                kind: "MISSING_AGENT_GUIDE",
                file: fname,
                msg: `${fname} is missing`,
              })
            }
          }
          return findings
        },
      ],
    },
    security: {
      routes: ["/", "/base", "/spec/", "/~spec/", "/setup", "/api/projects", "/api/base"],
      failOn: "med",
    },
    accessibility: {
      routes: ["/", "/base", "/spec/", "/~spec/", "/setup"],
      failOn: "med",
    },
    "user-friendliness": {
      routes: ["/", "/base", "/spec/", "/~spec/", "/setup"],
      failOn: "med",
      interactions: [
        { route: "/setup", selector: "#tab-new", expectChange: false },
        { route: "/base", selector: "#base-tab-edit", expectChange: false },
        { route: "/spec/", selector: "[data-kb-page-note]", expectChange: false },
      ],
    },
    clutter: {
      routes: ["/", "/setup", "/base", "/spec/", "/~spec/"],
      docRoutes: ["/base", "/spec/", "/~spec/"],
      failOn: "med",
    },
    copy: {
      routes: ["/", "/setup", "/base", "/spec/", "/~spec/"],
      docRoutes: ["/base", "/spec/", "/~spec/"],
      failOn: "med",
    },
    responsive: {
      routes: ["/", "/base", "/spec/", "/~spec/", "/setup"],
      failOn: "med",
      interactions: [
        { route: "/setup", selector: "#tab-new", expectChange: true },
        { route: "/base", selector: "#base-tab-edit", expectChange: true },
        { route: "/spec/", selector: "[data-kb-page-note]", expectChange: false },
      ],
    },
    performance: {
      routes: ["/", "/base", "/spec/", "/~spec/", "/setup"],
      endpoints: ["/health", "/api/projects", "/api/base", "/base.md", "/spec/index.json", "/spec/llms.txt", "/~spec/index.json", "/~spec/llms.txt"],
      failOn: "med",
      budgets: {
        maxTtfbMs: 600,
        maxFcpMs: 1500,
        maxLoadMs: 2500,
        maxCls: 0.05,
        maxLongTaskMs: 200,
        maxDomNodes: 2500,
        maxTransferBytes: 1024 * 1024,
        maxEndpointP95Ms: 350,
        allowExternalRequests: false,
      },
    },
    transition: {
      failOn: "med",
      scenarios: [
        { id: "SPEC-T01", title: "Setup tab switch click", route: "/setup", selector: "#tab-new", action: "click", viewport: "desktop", durationMs: 220, allowLayoutShift: true },
        { id: "SPEC-T02", title: "Fleet nav link focus ring", route: "/", selector: ".nav-link", action: "focus", viewport: "desktop", durationMs: 200 },
        { id: "SPEC-T03", title: "KB filter input hover", route: "/spec/", selector: "#kb-nav-filter", action: "hover", viewport: "desktop", durationMs: 200 },
        { id: "SPEC-T04", title: "Mobile setup tab switch", route: "/setup", selector: "#tab-new", action: "click", viewport: "mobile", durationMs: 220, allowLayoutShift: true },
        { id: "SPEC-T05", title: "Reduced-motion suppresses animations", route: "/", selector: ".nav-link", action: "hover", viewport: "reduced", durationMs: 200 },
      ],
    },
    "virtual-user": {
      failOn: "med",
      personas: [
        {
          id: "desktop-reader",
          viewport: "desktop",
          description: "Opens fleet console, enters /spec/, verifies index.json & llms.txt, opens /setup.",
          async journey({ page, origin, steps, assert }) {
            await page.goto(`${origin}/`, { waitUntil: "networkidle" })
            steps.push("opened /")
            const title = await page.title()
            assert(title.includes("spec"), `Unexpected title: ${title}`)
            await page.locator('a[href="/spec/"]').first().click()
            await page.waitForURL(`${origin}/spec/`)
            steps.push("opened /spec/")
            const h1 = await page.locator("h1").count()
            assert(h1 === 1, `Expected 1 <h1> on /spec/, got ${h1}`)
            const llms = await fetch(`${origin}/spec/llms.txt`)
            assert(llms.ok, `llms.txt returned ${llms.status}`)
            const idxRes = await fetch(`${origin}/spec/index.json`)
            assert(idxRes.ok, `index.json returned ${idxRes.status}`)
            const idx = await idxRes.json()
            assert(idx.totalDocs >= 8, `Expected >= 8 docs in spec index.json, got ${idx.totalDocs}`)
            await page.goto(`${origin}/setup`, { waitUntil: "networkidle" })
            steps.push("opened /setup")
            await page.locator("#tab-new").click()
            const pressed = await page.locator("#tab-new").getAttribute("aria-selected")
            assert(pressed === "true", "Expected #tab-new aria-selected=true")
          },
        },
        {
          id: "mobile-reviewer",
          viewport: "mobile",
          description: "Checks /, /spec/, and /setup on 375x812 touch viewport without horizontal overflow, plus /spec/ collapsible docs drawer.",
          async journey({ page, origin, steps, assert }) {
            for (const route of ["/", "/spec/", "/setup"]) {
              await page.goto(`${origin}${route}`, { waitUntil: "networkidle" })
              const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
              assert(!overflow, `Horizontal overflow on ${route} mobile`)
              steps.push(`checked ${route} mobile`)
            }
            await page.goto(`${origin}/spec/`, { waitUntil: "networkidle" })
            const toggle = page.locator("[data-kb-nav-toggle]")
            const panel = page.locator("[data-kb-nav-panel]")
            assert(await toggle.isVisible(), "Expected [data-kb-nav-toggle] visible on mobile /spec/")
            assert((await toggle.getAttribute("aria-expanded")) === "false", "Expected docs drawer collapsed initially")
            assert(!(await panel.isVisible()), "Expected [data-kb-nav-panel] hidden initially")
            const h1Top = await page.locator("h1").first().evaluate(el => el.getBoundingClientRect().top)
            assert(h1Top < 640, `Expected /spec/ h1 above fold (top < 640px), got ${Math.round(h1Top)}px`)
            await toggle.click()
            assert((await toggle.getAttribute("aria-expanded")) === "true", "Expected docs drawer expanded after click")
            assert(await panel.isVisible(), "Expected [data-kb-nav-panel] visible after click")
            assert(await page.locator("#kb-nav-filter").isVisible(), "Expected #kb-nav-filter visible when drawer open")
            const openOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
            assert(!openOverflow, "Horizontal overflow on /spec/ mobile with docs drawer open")
            await page.keyboard.press("Escape")
            assert((await toggle.getAttribute("aria-expanded")) === "false", "Expected docs drawer collapsed after Escape")
            assert(!(await panel.isVisible()), "Expected [data-kb-nav-panel] hidden after Escape")
            steps.push("verified /spec/ mobile docs drawer open/close")
          },
        },
      ],
    },
  },
  customAudits: [
    {
      id: "spec-contract",
      name: "Public Hygiene, Theme Contrast & Zero-Hex Contract",
      shortName: "Spec Contract",
      category: "architecture",
      priority: "static",
      browser: false,
      failOn: "med",
      description: "Verifies vendor/design (or legacy vendor/palette) and fallback.css WCAG AA contrast, zero hex overlap, zero hardcoded hex in render/styles, and zero private paths.",
      async check({ rootDir }) {
        const findings = []
        const theme = loadTheme(rootDir)
        const fallback = loadFallbackTheme(rootDir)
        const tc = auditThemeContrast(theme)
        const fc = auditThemeContrast(fallback)
        for (const f of [...tc.findings, ...fc.findings]) findings.push({ direction: "palette", ...f })

        const rogue = auditNoRogueHex([
          path.join(rootDir, "src/server/render.mjs"),
          path.join(rootDir, "src/server/styles.mjs"),
        ])
        for (const f of rogue.findings) findings.push({ direction: "palette", ...f })

        if (theme.mode === "polytroper-design" || theme.mode === "polytroper-palette") {
          const paletteHexes = new Set(Object.values(theme.tokens).map(h => h.toLowerCase()))
          const overlap = Object.values(fallback.tokens).filter(h => paletteHexes.has(h.toLowerCase()))
          if (overlap.length > 0) {
            findings.push({
              direction: "privacy",
              severity: "high",
              kind: "FALLBACK_COPIES_PRIVATE_HEX",
              file: "src/theme/fallback.css",
              msg: `Fallback theme overlaps private palette hex(es): ${[...new Set(overlap)].join(", ")}`,
            })
          }
        }

        return {
          findings,
          metrics: {
            themeMode: theme.mode,
            contrastOk: tc.ok && fc.ok,
            rogueHexOk: rogue.ok,
          },
        }
      },
    },
  ],
}
