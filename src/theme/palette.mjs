import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { pathToFileURL } from "node:url"
import { SPEC_ROOT } from "../core/env.mjs"
import { gitOut } from "../core/git.mjs"
import { readToolsLock, syncTools } from "../core/tools.mjs"

export const DESIGN_REPO_URL = "https://github.com/polytroper/design"
export const PALETTE_REPO_URL = "https://github.com/polytroper/palette"

export const SEMANTIC_PAIRINGS = [
  { name: "Primary text on page bg", fg: "--ink", bg: "--bg", min: 4.5 },
  { name: "Primary text on surface", fg: "--ink", bg: "--surface", min: 4.5 },
  { name: "Primary text on surface-alt", fg: "--ink", bg: "--surface-alt", min: 4.5 },
  { name: "Prose text on page bg", fg: "--ink-prose", bg: "--bg", min: 4.5 },
  { name: "Muted text on page bg", fg: "--muted", bg: "--bg", min: 4.5 },
  { name: "Muted text on surface", fg: "--muted", bg: "--surface", min: 4.5 },
  { name: "Muted text on surface-alt", fg: "--muted", bg: "--surface-alt", min: 4.5 },
  { name: "Warm metadata on page bg", fg: "--warm-muted", bg: "--bg", min: 4.5 },
  { name: "Warm metadata on surface", fg: "--warm-muted", bg: "--surface", min: 4.5 },
  { name: "Accent on page bg", fg: "--accent", bg: "--bg", min: 4.5 },
  { name: "Accent on surface", fg: "--accent", bg: "--surface", min: 4.5 },
  { name: "Accent button ink on accent", fg: "--accent-ink", bg: "--accent", min: 4.5 },
  { name: "Link on page bg", fg: "--link", bg: "--bg", min: 4.5 },
  { name: "Link on surface", fg: "--link", bg: "--surface", min: 4.5 },
  { name: "Focus ring on page bg", fg: "--focus-ring", bg: "--bg", min: 4.5 },
  { name: "Focus ring on surface", fg: "--focus-ring", bg: "--surface", min: 4.5 },
  { name: "Focus ring on surface-alt", fg: "--focus-ring", bg: "--surface-alt", min: 4.5 },
  { name: "Success pill ink on bg", fg: "--ok-ink", bg: "--ok-bg", min: 4.5 },
  { name: "Warning pill ink on bg", fg: "--warn-ink", bg: "--warn-bg", min: 4.5 },
  { name: "Danger pill ink on bg", fg: "--bad-ink", bg: "--bad-bg", min: 4.5 },
  { name: "Info pill ink on bg", fg: "--info-ink", bg: "--info-bg", min: 4.5 },
  { name: "Neutral pill ink on bg", fg: "--neutral-ink", bg: "--neutral-bg", min: 4.5 },
  { name: "Tool link on neutral pill bg", fg: "--link", bg: "--neutral-bg", min: 4.5 },
  { name: "Custom badge ink on bg", fg: "--custom-ink", bg: "--custom-bg", min: 4.5 },
  { name: "Highlighted prose on hl-bg", fg: "--ink", bg: "--hl-bg", min: 4.5 },
]

const EMPTY_FLEET_ICONS = Object.freeze({
  available: false,
  FLEET_ICON_SLUGS: Object.freeze([]),
  getFleetIcon: () => null,
  renderFleetIconSvg: () => "",
  renderFleetFaviconSvg: () => "",
})

const fleetIconsByPath = new Map()

function resolveFleetIconsModulePath(specRoot = SPEC_ROOT, { repoRoot = null } = {}) {
  const candidates = []
  if (repoRoot) {
    candidates.push(path.join(repoRoot, "vendor/design/exports/fleet-icons.mjs"))
    candidates.push(path.join(repoRoot, "exports/fleet-icons.mjs"))
  }
  if (specRoot) {
    candidates.push(path.join(specRoot, "vendor/design/exports/fleet-icons.mjs"))
    if (path.resolve(specRoot) === path.resolve(SPEC_ROOT)) {
      candidates.push(path.resolve(specRoot, "../design/exports/fleet-icons.mjs"))
    }
  }
  for (const abs of candidates) {
    if (fs.existsSync(abs)) return abs
  }
  return null
}

/**
 * Loads shared fleet icon helpers from vendor/design when present, or returns a
 * zero-SVG fallback when running without private vendor/design (e.g. Hack Club hosts).
 */
export async function loadFleetIcons(specRoot = SPEC_ROOT, { repoRoot = null } = {}) {
  const modPath = resolveFleetIconsModulePath(specRoot, { repoRoot })
  if (!modPath) return EMPTY_FLEET_ICONS
  if (fleetIconsByPath.has(modPath)) {
    return fleetIconsByPath.get(modPath)
  }
  try {
    const mod = await import(pathToFileURL(modPath).href)
    if (typeof mod.renderFleetIconSvg === "function" && typeof mod.getFleetIcon === "function") {
      const entry = Object.freeze({
        available: true,
        FLEET_ICON_SLUGS: Object.freeze(Array.isArray(mod.FLEET_ICON_SLUGS) ? [...mod.FLEET_ICON_SLUGS] : []),
        getFleetIcon: mod.getFleetIcon,
        renderFleetIconSvg: mod.renderFleetIconSvg,
        renderFleetFaviconSvg: typeof mod.renderFleetFaviconSvg === "function" ? mod.renderFleetFaviconSvg : () => "",
      })
      fleetIconsByPath.set(modPath, entry)
      return entry
    }
  } catch {
    // Fall back gracefully when vendor/design exports cannot be loaded.
  }
  return EMPTY_FLEET_ICONS
}

export function getLoadedFleetIcons(specRoot = SPEC_ROOT, { repoRoot = null } = {}) {
  const modPath = resolveFleetIconsModulePath(specRoot, { repoRoot })
  if (!modPath) return EMPTY_FLEET_ICONS
  return fleetIconsByPath.get(modPath) || EMPTY_FLEET_ICONS
}

export function isExcludedFromFleetIcons(project) {
  if (!project) return false
  const slug = String(project.slug || "").trim().toLowerCase()
  return (
    slug === "manimator" ||
    project.ownership === "hackclub" ||
    project.themePolicy === "project-custom"
  )
}

export function resolveProjectFaviconSlug(
  project,
  { centralMode = false, fleetIcons = EMPTY_FLEET_ICONS } = {}
) {
  if (!fleetIcons?.available) return null
  if (centralMode) {
    return fleetIcons.getFleetIcon("spec") ? "spec" : null
  }
  if (!project || isExcludedFromFleetIcons(project)) return null
  const slug = String(project.slug || "").trim().toLowerCase()
  if (!slug || !fleetIcons.getFleetIcon(slug)) return null
  return slug
}

function readDesignConfig(specRoot) {
  const cfgPath = path.join(specRoot, "design.config.json")
  if (!fs.existsSync(cfgPath)) return {}
  try {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"))
    return parsed && typeof parsed === "object" ? parsed : {}
  } catch {
    return {}
  }
}

export function parsePaletteCss(cssText) {
  const tokens = {}
  const rootMatch = /:root\s*\{([\s\S]*?)\}/.exec(String(cssText || ""))
  const block = rootMatch ? rootMatch[1] : String(cssText || "")
  for (const m of block.matchAll(/--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    tokens[m[1]] = m[2].toLowerCase()
  }
  return tokens
}

export function parseCssVariables(cssText) {
  const vars = {}
  const rootMatch = /:root\s*\{([\s\S]*?)\}/.exec(String(cssText || ""))
  const block = rootMatch ? rootMatch[1] : String(cssText || "")
  for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    vars[m[1]] = m[2].trim()
  }
  return vars
}

function hexToRgb(hex) {
  const clean = String(hex || "").trim().replace(/^#/, "")
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ]
}

function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map(v => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(hexA, hexB) {
  const a = hexToRgb(hexA)
  const b = hexToRgb(hexB)
  if (!a || !b) return 0
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const light = Math.max(la, lb)
  const dark = Math.min(la, lb)
  return (light + 0.05) / (dark + 0.05)
}

function resolveVarHex(vars, name, depth = 0) {
  if (depth > 8) return null
  const val = vars[name]
  if (!val) return null
  if (/^#[0-9a-fA-F]{6}$/.test(val)) return val.toLowerCase()
  const ref = /^var\(\s*(--[a-z0-9-]+)\s*\)$/.exec(val)
  if (ref) return resolveVarHex(vars, ref[1], depth + 1)
  return null
}

function isIndiumPaletteName(paletteName) {
  const clean = String(paletteName || "").trim().toLowerCase()
  return clean === "indium" || clean === "indium-light"
}

function buildPaletteSemanticVars(tokens, { rolesJson = null, paletteName = "indy", appSlug = "spec" } = {}) {
  const raw = {}
  for (const [k, v] of Object.entries(tokens)) {
    raw[`--${k}`] = v
  }

  const safeApp = /^[a-z0-9-]+$/i.test(String(appSlug || "")) ? String(appSlug).toLowerCase() : "spec"
  if (isIndiumPaletteName(paletteName) && rolesJson && typeof rolesJson === "object") {
    const out = { ...raw }
    for (const [k, v] of Object.entries(rolesJson)) {
      const key = k.startsWith("--") ? k : `--${k}`
      const val = String(v || "").trim()
      if (!val) continue
      // Prevent self-referential var(--key) overwriting raw hex tokens in indium palettes.
      if (val === `var(${key})` && raw[key]) {
        out[key] = raw[key]
      } else {
        out[key] = val
      }
    }
    const bgKey = `--bg-${safeApp}`
    const accKey = `--acc-${safeApp}`
    if (raw[bgKey]) out["--bg"] = `var(${bgKey})`
    if (raw[accKey]) {
      out["--accent"] = `var(${accKey})`
      out["--focus-ring"] = `var(${accKey})`
      out["--custom-border"] = `var(${accKey})`
      out["--hl-flash"] = `var(${accKey})`
    }
    out["--border-subtle"] = "color-mix(in srgb, var(--ink) 9%, transparent)"
    return out
  }

  return {
    ...raw,
    "--bg": "var(--midnight)",
    "--surface": "var(--onyx)",
    "--surface-alt": "var(--navy)",
    "--surface-inset": "var(--midnight)",
    "--border": "var(--earth)",
    "--border-subtle": "color-mix(in srgb, var(--khaki) 34%, transparent)",
    "--border-strong": "var(--khaki)",
    "--ink": "var(--snow)",
    "--ink-prose": "var(--snow)",
    "--muted": "var(--iceberg)",
    "--warm-muted": "var(--khaki)",
    "--accent": "var(--blaze)",
    "--accent-ink": "var(--onyx)",
    "--link": "var(--atoll)",
    "--focus-ring": "var(--gold)",
    "--ok-bg": "var(--treeline)",
    "--ok-border": "var(--olive)",
    "--ok-ink": "var(--snow)",
    "--warn-bg": "var(--navy)",
    "--warn-border": "var(--gold)",
    "--warn-ink": "var(--gold)",
    "--bad-bg": "var(--mahogany)",
    "--bad-border": "var(--blaze)",
    "--bad-ink": "var(--snow)",
    "--info-bg": "var(--navy)",
    "--info-border": "var(--atoll)",
    "--info-ink": "var(--snow)",
    "--neutral-bg": "var(--midnight)",
    "--neutral-border": "var(--khaki)",
    "--neutral-ink": "var(--iceberg)",
    "--custom-bg": "var(--sandstone)",
    "--custom-border": "var(--blaze)",
    "--custom-ink": "var(--snow)",
    "--hl-bg": "var(--navy)",
    "--hl-flash": "var(--earth)",
    "--code-bg": "var(--midnight)",
    "--hover-bg": "var(--navy)",
    "--active-bg": "var(--navy)",
  }
}

export function loadFallbackTheme(specRoot = SPEC_ROOT) {
  const cssPath = path.join(specRoot, "src/theme/fallback.css")
  const cssRaw = fs.readFileSync(cssPath, "utf8")
  const vars = parseCssVariables(cssRaw)
  const hexTokens = parsePaletteCss(cssRaw)
  return {
    mode: "fallback",
    source: "src/theme/fallback.css",
    cssPath,
    sha: null,
    synced: true,
    jsonMatchesCss: true,
    colorCount: Object.keys(hexTokens).length,
    tokens: hexTokens,
    semanticVars: vars,
    cssRaw,
  }
}

export function loadTheme(specRoot = SPEC_ROOT, { forceFallback = false, paletteName = null } = {}) {
  if (!forceFallback) {
    const designDir = path.join(specRoot, "vendor/design")
    const cfg = readDesignConfig(specRoot)
    const appSlug = typeof cfg.app === "string" && /^[a-z0-9-]+$/i.test(cfg.app.trim())
      ? cfg.app.trim().toLowerCase()
      : "spec"
    const requestedPalette = paletteName !== null && paletteName !== undefined && String(paletteName).trim()
      ? String(paletteName).trim()
      : (typeof cfg.palette === "string" && cfg.palette.trim()
          ? cfg.palette.trim()
          : (fs.existsSync(path.join(designDir, "palettes/indium/palette.css")) ? "indium" : "indy"))
    const safePalette = /^[a-z0-9][a-z0-9-]*$/i.test(requestedPalette) ? requestedPalette : "indium"
    const designCssPath = path.join(designDir, "palettes", safePalette, "palette.css")
    const designJsonPath = path.join(designDir, "palettes", safePalette, "palette.json")
    const designRolesPath = path.join(designDir, "palettes", safePalette, "roles.json")
    if (fs.existsSync(designCssPath)) {
      const cssRaw = fs.readFileSync(designCssPath, "utf8")
      const tokens = parsePaletteCss(cssRaw)
      if (Object.keys(tokens).length > 0) {
        let jsonTokens = {}
        if (fs.existsSync(designJsonPath)) {
          try { jsonTokens = JSON.parse(fs.readFileSync(designJsonPath, "utf8")) } catch {}
        }
        let rolesJson = null
        if (fs.existsSync(designRolesPath)) {
          try {
            const parsedRoles = JSON.parse(fs.readFileSync(designRolesPath, "utf8"))
            rolesJson = parsedRoles?.roles && typeof parsedRoles.roles === "object" ? parsedRoles.roles : parsedRoles
          } catch {}
        }
        const inSync =
          Object.keys(jsonTokens).length === 0 ||
          Object.entries(tokens).every(([k, v]) => String(jsonTokens[k] || "").toLowerCase() === v)
        const sha = gitOut(["rev-parse", "--short", "HEAD"], designDir) || null
        const colorScheme = safePalette === "indium-light" ? "light" : "dark"
        return {
          mode: "polytroper-design",
          paletteName: safePalette,
          appSlug,
          colorScheme,
          source: DESIGN_REPO_URL,
          submoduleDir: designDir,
          cssPath: designCssPath,
          sha,
          synced: true,
          jsonMatchesCss: inSync,
          colorCount: Object.keys(tokens).length,
          tokens,
          semanticVars: buildPaletteSemanticVars(tokens, { rolesJson, paletteName: safePalette, appSlug }),
          cssRaw,
        }
      }
    }

    const submoduleDir = path.join(specRoot, "vendor/palette")
    const cssPath = path.join(submoduleDir, "palette.css")
    const jsonPath = path.join(submoduleDir, "palette.json")
    if (fs.existsSync(cssPath)) {
      const cssRaw = fs.readFileSync(cssPath, "utf8")
      const tokens = parsePaletteCss(cssRaw)
      if (Object.keys(tokens).length > 0) {
        let jsonTokens = {}
        if (fs.existsSync(jsonPath)) {
          try { jsonTokens = JSON.parse(fs.readFileSync(jsonPath, "utf8")) } catch {}
        }
        const inSync =
          Object.keys(jsonTokens).length === 0 ||
          Object.entries(tokens).every(([k, v]) => String(jsonTokens[k] || "").toLowerCase() === v)
        const sha = gitOut(["rev-parse", "--short", "HEAD"], submoduleDir) || null
        return {
          mode: "polytroper-palette",
          appSlug,
          colorScheme: "dark",
          source: PALETTE_REPO_URL,
          submoduleDir,
          cssPath,
          sha,
          synced: true,
          jsonMatchesCss: inSync,
          colorCount: Object.keys(tokens).length,
          tokens,
          semanticVars: buildPaletteSemanticVars(tokens, { paletteName: "indy", appSlug }),
          cssRaw,
        }
      }
    }
  }
  return loadFallbackTheme(specRoot)
}

export function renderThemeCss(theme = loadTheme()) {
  if (theme.mode === "fallback") {
    return theme.cssRaw.trim()
  }
  const lines = Object.entries(theme.semanticVars)
    .map(([name, val]) => `  ${name}: ${val};`)
    .join("\n")
  const scheme = theme.colorScheme === "light" ? "light" : "dark"
  return `:root {\n  color-scheme: ${scheme};\n${lines}\n}`
}

export function auditThemeContrast(theme = loadTheme()) {
  const vars = theme.semanticVars || {}
  const results = []
  const findings = []
  for (const pair of SEMANTIC_PAIRINGS) {
    const fgHex = resolveVarHex(vars, pair.fg)
    const bgHex = resolveVarHex(vars, pair.bg)
    if (!fgHex || !bgHex) {
      findings.push({
        severity: "high",
        kind: "MISSING_THEME_TOKEN",
        file: theme.source,
        msg: `Missing resolved hex token for "${pair.name}" (${pair.fg} / ${pair.bg})`,
      })
      continue
    }
    const ratio = Number(contrastRatio(fgHex, bgHex).toFixed(2))
    const ok = ratio >= pair.min
    results.push({ ...pair, fgHex, bgHex, ratio, ok })
    if (!ok) {
      findings.push({
        severity: "high",
        kind: "THEME_CONTRAST_FAIL",
        file: theme.source,
        msg: `"${pair.name}" (${pair.fg} on ${pair.bg}) has contrast ${ratio}:1 (< ${pair.min}:1)`,
      })
    }
  }
  return { ok: findings.length === 0, mode: theme.mode, results, findings }
}

export function auditNoRogueHex(filePaths = []) {
  const findings = []
  for (const abs of filePaths) {
    if (!fs.existsSync(abs)) continue
    const src = fs.readFileSync(abs, "utf8")
    const matches = [...src.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map(m => m[0])
    if (matches.length > 0) {
      findings.push({
        severity: "high",
        kind: "HARDCODED_HEX_COLOR",
        file: path.basename(abs),
        msg: `Found ${matches.length} hardcoded hex color(s): ${matches.slice(0, 6).join(", ")}`,
      })
    }
  }
  return { ok: findings.length === 0, findings }
}

export function syncPaletteSubmodule(specRoot = SPEC_ROOT) {
  const designDir = path.join(specRoot, "vendor/design")
  const legacyDir = path.join(specRoot, "vendor/palette")
  const lock = readToolsLock(specRoot)
  const toolId = lock?.tools?.design
    ? "design"
    : lock?.tools?.palette
      ? "palette"
      : fs.existsSync(designDir)
        ? "design"
        : fs.existsSync(legacyDir)
          ? "palette"
          : null
  if (!toolId) {
    throw new Error(`Design/palette checkout missing at ${designDir}`)
  }
  const subPath = `vendor/${toolId}`
  const submoduleDir = path.join(specRoot, subPath)
  const before = gitOut(["rev-parse", "--short", "HEAD"], submoduleDir)
  if (lock?.tools?.[toolId]) {
    const syncRes = syncTools({ rootDir: specRoot, tools: [toolId], force: true })
    if (syncRes.hadError) {
      const errMsg = syncRes.results?.find(r => r.status === "error")?.error || `Failed to sync ${toolId}`
      throw new Error(errMsg)
    }
  } else {
    execFileSync("git", ["-C", specRoot, "-c", "submodule.recurse=false", "submodule", "update", "--remote", subPath], {
      stdio: "inherit",
    })
  }
  const after = gitOut(["rev-parse", "--short", "HEAD"], submoduleDir)
  const theme = loadTheme(specRoot)
  const contrast = auditThemeContrast(theme)
  return { ok: contrast.ok, submodule: subPath, before, after, colorCount: theme.colorCount, contrast }
}
