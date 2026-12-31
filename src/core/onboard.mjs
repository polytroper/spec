import fs from "node:fs"
import path from "node:path"
import {
  SPEC_ROOT,
  atomicWriteFile,
  atomicWriteJson,
  resolveAuditRegistryFile,
  resolveProjectsFile,
  safeReadJson,
  safeReadText,
} from "./env.mjs"
import {
  normalizeProject,
  upsertAuditRegistration,
  upsertProjectRegistration,
  validateSlug,
} from "./config.mjs"
import {
  collectRecentCommits,
  detectCurrentBranch,
  detectOwnership,
  gitOut,
  gitRun,
  isGitRepo,
  listSubmodules,
} from "./git.mjs"
import {
  PERSONAL_TOOLS,
  TOOLS_LOCK_FILE,
  defaultToolsForOwnership,
  ensureVendorToolGitignore,
  fetchLatestToBareCache,
  installSyncHooks,
  isMaterializedAtCommit,
  materializeToolCheckout,
  readToolsLock,
  renderRepoSyncScript,
  writeToolsLock,
} from "./tools.mjs"

const MANAGED_START = "<!-- spec:managed:start -->"
const MANAGED_END = "<!-- spec:managed:end -->"

export function isPathAllowed(targetDir, scanDirs = []) {
  if (!targetDir || !Array.isArray(scanDirs) || !scanDirs.length) return false
  const absTarget = path.resolve(targetDir)
  // Resolve deepest existing ancestor so brand-new project paths are checked safely too.
  let probe = absTarget
  const trailing = []
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe)
    if (parent === probe) return false
    trailing.unshift(path.basename(probe))
    probe = parent
  }
  let realProbe
  try {
    realProbe = fs.realpathSync(probe)
  } catch {
    return false
  }
  const realTarget = trailing.length ? path.join(realProbe, ...trailing) : realProbe
  for (const root of scanDirs) {
    let realRoot
    try {
      realRoot = fs.realpathSync(path.resolve(root))
    } catch {
      continue
    }
    if (realTarget === realRoot || realTarget.startsWith(realRoot + path.sep)) {
      return true
    }
  }
  return false
}

export function detectStack(repoRoot) {
  const stacks = []
  const has = rel => fs.existsSync(path.join(repoRoot, rel))
  const pkg = safeReadJson(path.join(repoRoot, "package.json"), null)
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) }

  if (has("Gemfile") && (has("config/routes.rb") || has("config.ru"))) {
    stacks.push("rails")
  }
  if (deps.vite || has("vite.config.js") || has("vite.config.ts") || has("vite.config.mjs")) {
    stacks.push("vite")
  }
  if (has("wrangler.toml") || has("wrangler.jsonc") || deps.wrangler) {
    stacks.push("cloudflare-workers")
  }
  if (pkg && !stacks.includes("vite")) {
    stacks.push("node")
  }
  if (has("pyproject.toml") || has("requirements.txt") || has("manage.py")) {
    stacks.push("python")
  }
  if (!stacks.length) stacks.push("static")

  let adapter = "adapters/node.mjs"
  let snippet = `import { createSpecMiddleware } from "./vendor/spec/adapters/node.mjs"\n// Mount inside your dev HTTP server:\n// app.use(createSpecMiddleware({ rootDir: process.cwd(), basePath: "/~spec" }))`

  if (stacks.includes("rails")) {
    adapter = "adapters/rails/spec_dev_middleware.rb"
    snippet = `# config/environments/development.rb\nrequire Rails.root.join("vendor/spec/adapters/rails/spec_dev_middleware")\nconfig.middleware.use SpecDevMiddleware, root: Rails.root`
  } else if (stacks.includes("vite")) {
    adapter = "adapters/vite.mjs"
    snippet = `// vite.config.js\nimport { specVitePlugin } from "./vendor/spec/adapters/vite.mjs"\nexport default { plugins: [specVitePlugin({ rootDir: process.cwd() })] }`
  } else if (stacks.includes("python")) {
    adapter = "adapters/python/spec_dev_middleware.py"
    snippet = `# WSGI / Flask / Django dev wrapper\nfrom spec_dev_middleware import SpecDevMiddleware\napp = SpecDevMiddleware(app, root_dir=".")`
  } else if (stacks.includes("cloudflare-workers")) {
    adapter = "adapters/proxy/Caddyfile.snippet"
    snippet = `# Run sidecar alongside wrangler dev:\n# ./vendor/spec/bin/spec dev --dir . --base-path /~spec --port 4121`
  }

  return { stacks, primary: stacks[0], adapter, snippet }
}

function listFilesRecursive(dir, baseDir = dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (ent.name === "node_modules" || ent.name === ".git") continue
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) listFilesRecursive(full, baseDir, out)
    else if (ent.isFile()) {
      let size = 0
      try { size = fs.statSync(full).size } catch {}
      out.push({ path: path.relative(baseDir, full).replace(/\\/g, "/"), size })
    }
  }
  return out
}

export function discoverAiContext(repoRoot) {
  const aiGuides = []
  const candidates = [
    "AGENTS.md",
    "CLAUDE.md",
    "GEMINI.md",
    ".cursorrules",
    ".github/copilot-instructions.md",
  ]
  for (const rel of candidates) {
    const abs = path.join(repoRoot, rel)
    try {
      const lst = fs.lstatSync(abs)
      const entry = { path: rel, size: lst.size, isSymlink: lst.isSymbolicLink() }
      if (lst.isSymbolicLink()) entry.target = fs.readlinkSync(abs)
      aiGuides.push(entry)
    } catch {
      // Missing
    }
  }

  const cursorRulesDir = path.join(repoRoot, ".cursor/rules")
  if (fs.existsSync(cursorRulesDir)) {
    for (const f of listFilesRecursive(cursorRulesDir, repoRoot)) {
      aiGuides.push({ path: f.path, size: f.size, isSymlink: false })
    }
  }

  const docsFiles = fs.existsSync(path.join(repoRoot, "docs"))
    ? listFilesRecursive(path.join(repoRoot, "docs"), repoRoot).filter(f => f.path.endsWith(".md"))
    : []
  const wikiFiles = fs.existsSync(path.join(repoRoot, "wiki"))
    ? listFilesRecursive(path.join(repoRoot, "wiki"), repoRoot)
    : []
  const rootMarkdown = fs
    .readdirSync(repoRoot, { withFileTypes: true })
    .filter(e => e.isFile() && e.name.endsWith(".md") && !candidates.includes(e.name))
    .map(e => {
      let size = 0
      try { size = fs.statSync(path.join(repoRoot, e.name)).size } catch {}
      return { path: e.name, size }
    })
    .sort((a, b) => a.path.localeCompare(b.path))

  return { aiGuides, docsFiles, wikiFiles, rootMarkdown }
}

export function detectExistingTools(repoRoot) {
  const submodules = listSubmodules(repoRoot)
  const subPaths = new Set(submodules.map(s => s.path))
  const toolsLock = readToolsLock(repoRoot)
  const lockedTools = toolsLock ? Object.keys(toolsLock.tools) : []
  const lockPaths = new Set(toolsLock ? Object.values(toolsLock.tools).map(t => t.path) : [])
  const hasTool = (rel, marker) =>
    lockPaths.has(rel) ||
    subPaths.has(rel) ||
    fs.existsSync(path.join(repoRoot, rel, marker))
  return {
    hasSpecConfig: fs.existsSync(path.join(repoRoot, "spec.config.json")),
    hasAuditConfig: fs.existsSync(path.join(repoRoot, "audit.config.mjs")) || fs.existsSync(path.join(repoRoot, "audit.config.json")),
    hasToolsLock: Boolean(toolsLock),
    lockedTools,
    hasSyncScript: fs.existsSync(path.join(repoRoot, "bin/spec-sync")),
    hasGitHooksDir: fs.existsSync(path.join(repoRoot, ".githooks")),
    vendorSpec: hasTool("vendor/spec", "package.json"),
    vendorAudit: hasTool("vendor/audit", "package.json"),
    vendorDesign: hasTool("vendor/design", "palettes/indium/palette.css") || hasTool("vendor/design", "palettes/indy/palette.css"),
    vendorAuth: hasTool("vendor/auth", "package.json"),
    vendorDash: hasTool("vendor/dash", "package.json"),
    vendorPalette: hasTool("vendor/palette", "palette.css"),
    submodules,
  }
}

export function buildSynthesisPrompt({ name, slug, context, stack, tools }) {
  const lines = [
    `Onboard the existing knowledge and AI context for "${name}" (${slug}) into its new spec KB.`,
    "",
    "1. Read `docs/onboarding-context.md` and every existing AI guide / markdown file listed below:",
  ]
  const sources = [
    ...context.aiGuides.filter(g => !g.isSymlink).map(g => g.path),
    ...context.rootMarkdown.slice(0, 12).map(f => f.path),
    ...context.wikiFiles.slice(0, 12).map(f => f.path),
  ]
  if (sources.length) {
    for (const s of sources) lines.push(`   - \`${s}\``)
  } else {
    lines.push("   - Inspect `README.md` and primary entrypoints in the repo.")
  }
  lines.push(
    "",
    "2. Synthesize durable facts without deleting or clobbering existing docs:",
    "   - Update `docs/README.md` with accurate system map and quickstart commands.",
    "   - Populate `docs/engineering-principles.md` with real invariants and verification commands.",
    "   - Populate `docs/ui-ux-principles.md` (or mark headless/CLI-only if no UI exists).",
    "   - Record consequential choices as ADRs under `docs/decisions/` and index them in `docs/decisions/README.md`.",
    "   - Document every major page, major tab, and complex component under `docs/ui/` (copy `docs/ui/template.md`) with `<!-- sources: ... -->`, `## Purpose`, `## Expected User Interactions`, and `## Decision Log`, and index them in `docs/ui/README.md`.",
    `   - Wire the \`/~spec/\` dev adapter (${stack.adapter}) so collaborators can browse without private access.`,
    "   - Document and follow the portable Dev Server Contract: honor `PORT`/`HOST`, serve from `/`, mount `/~spec/`, and respect `DEV_ALLOWED_HOSTS` + `X-Forwarded-Host`/`X-Forwarded-Proto`.",
    `   - Keep enabled personal tools (${tools.join(", ")}) up to date via \`./bin/spec-sync\`.`,
    "",
    "3. Run `spec check --dir .` and resolve any broken links, missing `<!-- sources: ... -->` headers, or manifest drift."
  )
  return lines.join("\n")
}

export function inspectRepo(repoRoot) {
  const absRoot = path.resolve(repoRoot)
  if (!fs.existsSync(absRoot) || !fs.statSync(absRoot).isDirectory()) {
    throw new Error(`Directory does not exist: ${absRoot}`)
  }
  const git = isGitRepo(absRoot)
  const ownershipInfo = git
    ? detectOwnership(absRoot)
    : { ownership: "personal", origin: null, themePolicy: "polytroper-design" }
  const branch = git ? detectCurrentBranch(absRoot) : null
  const recentCommits = git ? collectRecentCommits(absRoot, 10) : []
  const stack = detectStack(absRoot)
  const context = discoverAiContext(absRoot)
  const existingTools = detectExistingTools(absRoot)
  const recommendedTools = defaultToolsForOwnership(ownershipInfo.ownership)
  const slug = path.basename(absRoot).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "project"

  const plannedChanges = [
    { path: "spec.config.json", action: existingTools.hasSpecConfig ? "update" : "create" },
    { path: TOOLS_LOCK_FILE, action: existingTools.hasToolsLock ? "update" : "create" },
    { path: "bin/spec-sync", action: existingTools.hasSyncScript ? "update" : "create" },
    { path: ".githooks/post-checkout", action: "install" },
    { path: ".githooks/post-merge", action: "install" },
    { path: "AGENTS.md", action: fs.existsSync(path.join(absRoot, "AGENTS.md")) ? "append-managed-block" : "create" },
    { path: ".agents/skills/spec/SKILL.md", action: "create" },
    { path: "docs/onboarding-context.md", action: "create-or-refresh" },
    ...["docs/README.md", "docs/engineering-principles.md", "docs/ui-ux-principles.md", "docs/decisions/README.md", "docs/ui/README.md"].map(p => ({
      path: p,
      action: fs.existsSync(path.join(absRoot, p)) ? "preserve" : "create",
    })),
  ]

  return {
    slug,
    name: path.basename(absRoot),
    repoRoot: absRoot,
    isGitRepo: git,
    branch,
    origin: ownershipInfo.origin,
    ownership: ownershipInfo.ownership,
    themePolicy: ownershipInfo.themePolicy,
    stack,
    context,
    existingTools,
    recommendedTools,
    recentCommits,
    plannedChanges,
    synthesisPrompt: buildSynthesisPrompt({
      name: path.basename(absRoot),
      slug,
      context,
      stack,
      tools: recommendedTools,
    }),
  }
}

export function discoverRepos(scanDirs = [], registeredProjects = []) {
  const regByPath = new Map(registeredProjects.map(p => [path.resolve(p.repoRoot), p]))
  const repos = []
  const seen = new Set()

  for (const scanDir of scanDirs) {
    if (!fs.existsSync(scanDir)) continue
    for (const ent of fs.readdirSync(scanDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!ent.isDirectory() || ent.name.startsWith(".")) continue
      const full = path.resolve(scanDir, ent.name)
      if (seen.has(full)) continue
      seen.add(full)
      const git = isGitRepo(full)
      if (!git) continue
      const registered = regByPath.get(full) || null
      const ownershipInfo = detectOwnership(full)
      const stack = detectStack(full)
      const context = discoverAiContext(full)
      repos.push({
        slug: registered?.slug || ent.name.toLowerCase().replace(/[^a-z0-9-]+/g, "-"),
        name: registered?.name || ent.name,
        repoRoot: full,
        registered: Boolean(registered),
        ownership: registered?.ownership || ownershipInfo.ownership,
        themePolicy: registered?.themePolicy || ownershipInfo.themePolicy,
        stack: stack.primary,
        docsCount: context.docsFiles.length,
        aiGuidesCount: context.aiGuides.length,
        hasSpecConfig: fs.existsSync(path.join(full, "spec.config.json")),
      })
    }
  }
  return repos
}

function renderManagedAgentsBlock({ name, tools, ownership, themePolicy }) {
  const toolList = tools.join(", ")
  const paletteLine = ownership === "hackclub"
    ? "- Theme policy: `project-custom` (Hack Club repository; do not force personal design system)."
    : `- Theme policy: \`${themePolicy}\` (personal repository; prefer \`polytroper/design\` via \`vendor/design\` when installed; supersedes deprecated \`polytroper/palette\`).`
  const authLine = ownership !== "hackclub" && tools.includes("auth")
    ? "- Auth policy: use `auth` (`vendor/auth` / `auth.indy.rip`) for personal app authentication, Cloudflare Access env sync, OIDC, or forward-auth."
    : null
  const dashLine = ownership !== "hackclub" && tools.includes("dash")
    ? "- Fleet topbar & Feedback button: mount `/~dash` via `vendor/dash/adapters/node.mjs` and render the standard Indium `.in-topbar` controls (`Tools ▾` owner-only via `renderToolSwitcherHtml`, `Feedback` button + `widget.js` strictly gated via `checkFeedbackAuthorization` to owners or users explicitly authorized in `dash` for this app)."
    : null
  return [
    MANAGED_START,
    `## spec Knowledgebase & Personal Tools (${name})`,
    "",
    "- Read `docs/README.md`, `docs/engineering-principles.md`, `docs/ui-ux-principles.md`, and `docs/decisions/README.md` before changing a subsystem.",
    "- Read the shared Base Standard Spec (`spec base` or `vendor/spec/docs/base-spec.md`) alongside this repo's `docs/`.",
    "- Before changing a UI page, tab, or complex component, read its dedicated spec under `docs/ui/` (`## Purpose`, `## Expected User Interactions`, `## Decision Log`) and update it in the same change.",
    "- Update relevant docs/ADRs in the same change as consequential behavior or architecture changes.",
    "- Check `tmp/kb_comments.jsonl` for open human review notes from the KB UI.",
    `- Enabled personal tools: \`${toolList}\`. Keep them up to date with \`./bin/spec-sync\` (cooldown-throttled, fail-open; lockfile bumps stay unstaged until committed or \`./bin/spec-sync --commit\`).`,
    "- Dev server contract: honor `PORT` and `HOST`, serve cleanly from `/` with `/~spec/` mounted in dev, and respect `DEV_ALLOWED_HOSTS`, `X-Forwarded-Host`, and `X-Forwarded-Proto` so any reverse proxy can expose branch previews automatically.",
    paletteLine,
    ...(authLine ? [authLine] : []),
    ...(dashLine ? [dashLine] : []),
    "- Always write \"Hack Club\" with that exact capitalization.",
    "- **Clickable live deployment links at the bottom of replies:** End change/deploy replies with a **Live Links** section of real clickable Markdown hyperlinks (e.g. [https://app.indy.rip](https://app.indy.rip) — never backticked URLs or bare relative paths), top-level live URL first plus relevant sub-pages.",
    MANAGED_END,
  ].join("\n")
}

function ensureManagedBlock(agentsPath, block) {
  if (!fs.existsSync(agentsPath)) {
    fs.writeFileSync(agentsPath, `# Agent Guide\n\n${block}\n`)
    return "created"
  }
  const existing = fs.readFileSync(agentsPath, "utf8")
  const startIdx = existing.indexOf(MANAGED_START)
  const endIdx = existing.indexOf(MANAGED_END)
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = existing.slice(0, startIdx).trimEnd()
    const after = existing.slice(endIdx + MANAGED_END.length).trimStart()
    const next = [before, block, after].filter(Boolean).join("\n\n") + "\n"
    if (next === existing) return "unchanged"
    fs.writeFileSync(agentsPath, next)
    return "updated"
  }
  const next = existing.trimEnd() + "\n\n" + block + "\n"
  fs.writeFileSync(agentsPath, next)
  return "updated"
}

function ensureGitignoreLines(repoRoot, lines) {
  const giPath = path.join(repoRoot, ".gitignore")
  const existing = fs.existsSync(giPath) ? fs.readFileSync(giPath, "utf8") : ""
  const present = new Set(existing.split(/\r?\n/).map(l => l.trim()))
  const missing = lines.filter(l => !present.has(l))
  if (!missing.length) return false
  const next = (existing ? existing.trimEnd() + "\n" : "") + missing.join("\n") + "\n"
  fs.writeFileSync(giPath, next)
  return true
}

function renderOnboardingContextMd({ name, slug, inspection, tools }) {
  const lines = [
    `# Onboarding Context — ${name}`,
    "",
    `Auto-generated when \`${slug}\` was onboarded to \`spec\`. Synthesize durable notes into \`docs/README.md\`, principles, and ADRs without discarding existing guides.`,
    "",
    "## Detected Stack & Metadata",
    "",
    `- **Ownership:** \`${inspection.ownership}\``,
    `- **Theme policy:** \`${inspection.themePolicy}\``,
    `- **Branch:** \`${inspection.branch || "unknown"}\``,
    `- **Stack:** ${inspection.stack.stacks.map(s => `\`${s}\``).join(", ")}`,
    `- **Recommended \`/~spec/\` adapter:** \`${inspection.stack.adapter}\``,
    `- **Enabled personal tools:** ${tools.map(t => `\`${t}\``).join(", ")}`,
    "",
    "## Adapter Snippet",
    "",
    "```",
    inspection.stack.snippet,
    "```",
    "",
    "## Existing AI Guides",
    "",
  ]
  if (inspection.context.aiGuides.length) {
    for (const g of inspection.context.aiGuides) {
      const extra = g.isSymlink ? ` (symlink -> \`${g.target}\`)` : ` (${g.size} bytes)`
      lines.push(`- \`${g.path}\`${extra}`)
    }
  } else {
    lines.push("- None detected.")
  }

  lines.push("", "## Existing Root Markdown & Wiki Files", "")
  const extraDocs = [...inspection.context.rootMarkdown, ...inspection.context.wikiFiles]
  if (extraDocs.length) {
    for (const f of extraDocs) lines.push(`- \`${f.path}\` (${f.size} bytes)`)
  } else {
    lines.push("- None detected.")
  }

  lines.push("", "## Existing `docs/` Files", "")
  if (inspection.context.docsFiles.length) {
    for (const f of inspection.context.docsFiles) lines.push(`- \`${f.path}\``)
  } else {
    lines.push("- None detected prior to onboarding.")
  }

  lines.push("", "## Recent Git History", "")
  if (inspection.recentCommits.length) {
    for (const c of inspection.recentCommits) {
      lines.push(`- \`${c.sha}\` ${c.subject}`)
    }
  } else {
    lines.push("- No commits yet.")
  }

  lines.push("", "## AI Synthesis Prompt", "", "```text", inspection.synthesisPrompt, "```", "")
  return lines.join("\n")
}

export function onboardRepo({
  dir,
  slug: rawSlug = null,
  name: rawName = null,
  description = "",
  ownership: rawOwnership = null,
  tools: rawTools = null,
  create = false,
  installSubmodules = true,
  installTools = undefined,
  installHooks = true,
  register = true,
  cacheDir = null,
  localSeedDirs = null,
  toolRepoUrls = null,
  projectsFile = resolveProjectsFile(),
  auditRegistryFile = resolveAuditRegistryFile(),
  specRoot = SPEC_ROOT,
} = {}) {
  if (!dir) throw new Error("Target directory is required")
  const absRoot = path.resolve(dir)
  const created = []
  const updated = []
  const preserved = []
  const warnings = []

  if (create && !fs.existsSync(absRoot)) {
    fs.mkdirSync(absRoot, { recursive: true })
    gitRun(["init", "-b", "main"], absRoot)
    created.push(path.basename(absRoot) + "/")
  }
  if (!fs.existsSync(absRoot)) {
    throw new Error(`Target directory does not exist: ${absRoot}`)
  }

  const inspection = inspectRepo(absRoot)
  const slug = validateSlug(rawSlug || inspection.slug)
  const name = String(rawName || inspection.name || slug).trim()
  const ownership = rawOwnership === "hackclub" || rawOwnership === "personal"
    ? rawOwnership
    : inspection.ownership
  const themePolicy = ownership === "hackclub" ? "project-custom" : "polytroper-design"
  const tools = Array.isArray(rawTools) && rawTools.length
    ? [...new Set(rawTools.map(t => String(t).trim().toLowerCase()).filter(t => Boolean(PERSONAL_TOOLS[t])))]
    : defaultToolsForOwnership(ownership)
  if (!tools.includes("spec")) tools.unshift("spec")

  const writeIfMissing = (rel, content) => {
    const abs = path.join(absRoot, rel)
    if (fs.existsSync(abs)) {
      preserved.push(rel)
      return false
    }
    atomicWriteFile(abs, content)
    created.push(rel)
    return true
  }

  // Starter README / .gitignore (per-tool vendor ignores — never blanket /vendor/)
  writeIfMissing("README.md", `# ${name}\n\n${description || "Project onboarded with spec."}\n`)
  const giChanged = ensureGitignoreLines(absRoot, ["tmp/kb_comments.jsonl", "tmp/spec-sync-state.json"])
  const vendorGiChanged = ensureVendorToolGitignore(absRoot)
  if (giChanged || vendorGiChanged) {
    updated.push(".gitignore")
  }

  // spec.config.json
  const existingCfg = safeReadJson(path.join(absRoot, "spec.config.json"), {}) || {}
  const nextCfg = {
    slug,
    name,
    description: description || existingCfg.description || "",
    docsDir: existingCfg.docsDir || "docs",
    commentsFile: existingCfg.commentsFile || "tmp/kb_comments.jsonl",
    ownership,
    themePolicy,
    tools,
    sync: { cooldownSec: Number(existingCfg.sync?.cooldownSec ?? 21600) },
    ...(existingCfg.dev && typeof existingCfg.dev === "object" ? { dev: existingCfg.dev } : {}),
  }
  const cfgPath = path.join(absRoot, "spec.config.json")
  const hadCfg = fs.existsSync(cfgPath)
  atomicWriteJson(cfgPath, nextCfg)
  ;(hadCfg ? updated : created).push("spec.config.json")

  // bin/spec-sync
  const syncPath = path.join(absRoot, "bin/spec-sync")
  const hadSync = fs.existsSync(syncPath)
  const isSelfSpec = fs.existsSync(path.join(absRoot, "src/core/tools.mjs"))
  atomicWriteFile(syncPath, renderRepoSyncScript({ isSelfSpec }), { mode: 0o755 })
  fs.chmodSync(syncPath, 0o755)
  ;(hadSync ? updated : created).push("bin/spec-sync")

  // AGENTS.md managed block + symlinks
  const agentsRes = ensureManagedBlock(
    path.join(absRoot, "AGENTS.md"),
    renderManagedAgentsBlock({ name, tools, ownership, themePolicy })
  )
  if (agentsRes === "created") created.push("AGENTS.md")
  else if (agentsRes === "updated") updated.push("AGENTS.md")
  else preserved.push("AGENTS.md")

  for (const linkName of ["CLAUDE.md", "GEMINI.md"]) {
    const abs = path.join(absRoot, linkName)
    if (!fs.existsSync(abs)) {
      fs.symlinkSync("AGENTS.md", abs)
      created.push(linkName)
    } else {
      preserved.push(linkName)
    }
  }

  // .agents/skills/spec/SKILL.md
  const skillSrc = path.join(specRoot, "skills/spec/SKILL.md")
  if (fs.existsSync(skillSrc)) {
    const skillDest = path.join(absRoot, ".agents/skills/spec/SKILL.md")
    if (!fs.existsSync(skillDest)) {
      atomicWriteFile(skillDest, safeReadText(skillSrc, ""))
      created.push(".agents/skills/spec/SKILL.md")
    } else {
      preserved.push(".agents/skills/spec/SKILL.md")
    }
  }

  // Starter KB docs (non-destructive)
  const today = new Date().toISOString().slice(0, 10)
  writeIfMissing(
    "docs/README.md",
    `# ${name} — Knowledgebase\n\n${description || `Internal wiki for ${name}, served via \`/~spec/\` in development and registered in the central \`spec\` console.`}\n\n- [Engineering Principles](engineering-principles.md)\n- [UI/UX Principles](ui-ux-principles.md)\n- [Interface Guides](ui/README.md)\n- [Decisions (ADRs)](decisions/README.md)\n- [Onboarding Context](onboarding-context.md)\n`
  )
  writeIfMissing(
    "docs/engineering-principles.md",
    `# Engineering Principles\n\n1. Keep architecture decisions documented in [decisions/](decisions/README.md).\n2. Serve project docs in development at \`/~spec/\` via \`${inspection.stack.adapter}\`.\n3. Follow the portable Dev Server Contract: honor \`PORT\` and \`HOST\`, serve cleanly from \`/\` (avoid hardcoded subpath prefixes), mount \`/~spec/\` in dev, and respect \`DEV_ALLOWED_HOSTS\`, \`X-Forwarded-Host\`, and \`X-Forwarded-Proto\`.\n4. Keep enabled personal tools (${tools.join(", ")}) updated via \`./bin/spec-sync\`.\n${ownership !== "hackclub" && tools.includes("auth") ? "5. Use `auth` (`vendor/auth/adapters/node-auth.mjs` or OIDC) for fail-closed origin authentication.\n" : ""}${ownership !== "hackclub" && tools.includes("dash") ? "6. Mount `/~dash` via `vendor/dash/adapters/node.mjs` and check feedback authorization fail-closed with `checkFeedbackAuthorization` before rendering the topbar `Feedback` button or loading `widget.js`.\n" : ""}`
  )
  writeIfMissing(
    "docs/ui-ux-principles.md",
    ownership === "hackclub"
      ? `# UI/UX Principles\n\n1. Keep pages clear, concise, and sleek; avoid unnecessary copy explaining every feature.\n2. Follow this Hack Club project's custom design system (\`themePolicy: project-custom\`).\n3. Maintain WCAG 2.1 AA contrast, visible keyboard focus, and mobile responsiveness.\n`
      : `# UI/UX Principles\n\n1. Keep pages clear, concise, and sleek; avoid unnecessary copy explaining every feature.\n2. Default to \`polytroper/design\` (\`vendor/design\`, Indium design system & palette \`indium\`) for personal apps (supersedes deprecated \`polytroper/palette\`).\n3. Maintain WCAG 2.1 AA contrast (>= 4.5:1), visible focus indicators, reduced-motion support, and 320px reflow.\n4. Use the standard Indium \`.in-topbar\` navigation bar with owner-only \`Tools ▾\` and a \`Feedback\` button (\`vendor/dash/adapters/node.mjs\`) shown strictly to owners or users specifically authorized in \`dash\` to provide feedback to this app.\n`
  )
  writeIfMissing(
    "docs/decisions/template.md",
    `# ADR-NNNN: Short imperative title\n\n- **Status:** accepted\n- **Date:** YYYY-MM-DD\n- **Deciders:** maintainers\n\n## Context\n\n## Decision\n\n## Alternatives considered\n\n## Consequences\n\n## Evidence\n\n- \`README.md\`\n`
  )
  const decDir = path.join(absRoot, "docs/decisions")
  const hasAnyAdr = fs.existsSync(decDir) && fs.readdirSync(decDir).some(f => /^\d{4}-.*\.md$/.test(f))
  if (!hasAnyAdr) {
    writeIfMissing(
      "docs/decisions/0001-adopt-spec-knowledgebase.md",
      `# ADR-0001: Adopt spec knowledgebase\n\n- **Status:** accepted\n- **Date:** ${today}\n- **Deciders:** maintainers\n\n## Context\n\nBoth humans and AI agents need a durable, reviewable knowledgebase alongside the repository.\n\n## Decision\n\nAdopt \`spec\` with \`spec.config.json\`, \`docs/\` markdown documentation, JSONL review comments (\`tmp/kb_comments.jsonl\`), and \`./bin/spec-sync\` for personal tools (${tools.join(", ")}).\n\n## Alternatives considered\n\nExternal wikis drift from code and cannot be reviewed inline by coding agents.\n\n## Consequences\n\nDocs stay version-controlled with code and browse identically at \`/~spec/\` and on the central \`spec\` console.\n\n## Evidence\n\n- \`docs/README.md\`\n`
    )
  }
  writeIfMissing(
    "docs/decisions/README.md",
    `# Architecture Decision Records\n\nOne file per consequential choice. Supersede, don't rewrite.\n\n| ADR | Status | Summary |\n| --- | --- | --- |\n| [0001](0001-adopt-spec-knowledgebase.md) | accepted | Adopt \`spec\` knowledgebase and tool sync |\n`
  )
  writeIfMissing(
    "docs/ui/README.md",
    `<!-- sources: README.md, spec.config.json -->\n\n# Interface Guides\n\nMaintain one spec page under \`docs/ui/\` for every major page, every major tab, and every complex component (copy [\`template.md\`](template.md)). Each spec declares \`<!-- sources: ... -->\` and includes \`## Purpose\`, \`## Expected User Interactions\`, and \`## Decision Log\`.\n\n| Surface | Route / Scope | Spec |\n| --- | --- | --- |\n| — | — | Add rows as pages/tabs/components are specified |\n\nSee [MAINTAINING.md](MAINTAINING.md) for screenshot and verification rules.\n`
  )
  writeIfMissing(
    "docs/ui/template.md",
    `<!-- sources: path/to/file -->\n\n# Page / Tab / Component Name\n\n- **Route / Surface:** \`/\`\n- **Kind:** page | tab | component\n\n## Purpose\n\nState what this surface exists to do and how its visual design should feel tailored to that job.\n\n## Expected User Interactions\n\n- Primary flow and expected outcome.\n- Controls, states (empty/loading/error/success), and keyboard/touch behavior.\n- Scope boundaries (what does not belong here).\n\n## Decision Log\n\n- **YYYY-MM-DD:** Decision — why chosen, alternatives rejected, and related ADR links.\n`
  )
  writeIfMissing(
    "docs/ui/MAINTAINING.md",
    `# Maintaining UI Guides\n\nEvery major page, major tab, and complex component has a dedicated spec page under \`docs/ui/\` copied from \`template.md\`. Each page (except \`README.md\`, \`MAINTAINING.md\`, \`template.md\`, and \`components/README.md\`) declares its source files via \`<!-- sources: path/a, path/b -->\` and must include \`## Purpose\`, \`## Expected User Interactions\`, and \`## Decision Log\`.\n\nScreenshots live in \`docs/ui/screenshots/\` and are tracked in \`docs/ui/screenshots.manifest.json\`. Run \`spec check --dir . --fail-on=med\` to verify.\n`
  )
  writeIfMissing(
    "docs/ui/screenshots.manifest.json",
    JSON.stringify({ total_count: 0, captured_count: 0, shots: [] }, null, 2) + "\n"
  )

  // Always write/refresh onboarding-context.md
  const freshInspection = {
    ...inspection,
    ownership,
    themePolicy,
    synthesisPrompt: buildSynthesisPrompt({
      name,
      slug,
      context: inspection.context,
      stack: inspection.stack,
      tools,
    }),
  }
  const obPath = path.join(absRoot, "docs/onboarding-context.md")
  const hadOb = fs.existsSync(obPath)
  atomicWriteFile(obPath, renderOnboardingContextMd({ name, slug, inspection: freshInspection, tools }))
  ;(hadOb ? updated : created).push("docs/onboarding-context.md")

  // Optional starter audit.config.mjs when audit is selected
  if (tools.includes("audit")) {
    writeIfMissing(
      "audit.config.mjs",
      `// Starter config generated by spec onboard\nexport default {\n  slug: ${JSON.stringify(slug)},\n  name: ${JSON.stringify(name)},\n  description: ${JSON.stringify(description)},\n  ownership: ${JSON.stringify(ownership)},\n  themePolicy: ${JSON.stringify(themePolicy)},\n  suites: {\n    kb: { enabled: true, sink: true },\n    security: { enabled: true, routes: ["/"] },\n    accessibility: { enabled: true, routes: ["/"] },\n    "user-friendliness": { enabled: true, routes: ["/"] },\n    performance: { enabled: true, routes: ["/"], endpoints: ["/health"] },\n  },\n}\n`
    )
  }

  // Tool lockfile & depth-1 cache-backed materialization (fail-open with warnings; never adds .gitmodules)
  const shouldInstallTools = installTools !== undefined ? Boolean(installTools) : Boolean(installSubmodules)
  if (shouldInstallTools && isGitRepo(absRoot)) {
    const existingLock = readToolsLock(absRoot)
    const nextLockTools = existingLock ? { ...existingLock.tools } : {}
    let touchedLock = false
    for (const toolId of tools) {
      const def = PERSONAL_TOOLS[toolId]
      if (!def) continue
      if (path.resolve(absRoot) === path.resolve(specRoot) && toolId === "spec") continue
      if (slug === toolId) continue
      const relPath = def.submodulePath
      const existingEntry = existingLock?.tools?.[toolId] || null
      const repoUrl = (toolRepoUrls && typeof toolRepoUrls === "object" && toolRepoUrls[toolId]) || existingEntry?.repoUrl || def.repoUrl
      const targetAbs = path.join(absRoot, relPath)

      if (existingEntry?.commit) {
        if (isMaterializedAtCommit(targetAbs, existingEntry.commit)) {
          preserved.push(relPath)
        } else {
          const mat = materializeToolCheckout({
            rootDir: absRoot,
            toolId,
            relPath,
            repoUrl,
            commit: existingEntry.commit,
            cacheDir,
            localSeedDirs,
          })
          if (mat.ok) created.push(relPath)
          else warnings.push(`Could not materialize ${relPath} (${repoUrl}): ${mat.error}`)
        }
        nextLockTools[toolId] = { path: relPath, repoUrl, commit: existingEntry.commit }
        touchedLock = true
        continue
      }

      if (fs.existsSync(path.join(targetAbs, ".git"))) {
        const curSha = gitOut(["rev-parse", "HEAD"], targetAbs)
        if (curSha && /^[0-9a-f]{40}$/i.test(curSha)) {
          nextLockTools[toolId] = { path: relPath, repoUrl, commit: curSha.toLowerCase() }
          touchedLock = true
          preserved.push(relPath)
          continue
        }
      }

      const latest = fetchLatestToBareCache({
        toolId,
        repoUrl,
        cacheDir,
        rootDir: absRoot,
        relPath,
        localSeedDirs,
        allowLocalFallback: true,
      })
      if (!latest.ok) {
        warnings.push(`Could not resolve ${relPath} (${repoUrl}): ${latest.error}`)
        continue
      }
      const mat = materializeToolCheckout({
        rootDir: absRoot,
        toolId,
        relPath,
        repoUrl,
        commit: latest.commit,
        cacheDir,
        localSeedDirs,
      })
      if (mat.ok) {
        nextLockTools[toolId] = { path: relPath, repoUrl, commit: latest.commit }
        touchedLock = true
        created.push(relPath)
      } else {
        warnings.push(`Could not materialize ${relPath} (${repoUrl}): ${mat.error}`)
      }
    }

    if (touchedLock) {
      const lockRes = writeToolsLock(absRoot, nextLockTools)
      if (lockRes.created) created.push(TOOLS_LOCK_FILE)
      else if (lockRes.changed) updated.push(TOOLS_LOCK_FILE)
      else preserved.push(TOOLS_LOCK_FILE)
    }
  }

  // Install git sync hooks
  if (installHooks && isGitRepo(absRoot)) {
    const hRes = installSyncHooks({ rootDir: absRoot })
    if (hRes.ok) updated.push(...hRes.hooks)
    else warnings.push(`Could not install sync hooks: ${hRes.reason}`)
  }

  // Register in host registries
  const project = normalizeProject({
    slug,
    name,
    description: nextCfg.description,
    repoRoot: absRoot,
    docsDir: nextCfg.docsDir,
    commentsFile: nextCfg.commentsFile,
    ownership,
    themePolicy,
    tools,
  })
  if (register) {
    upsertProjectRegistration(projectsFile, project)
    if (tools.includes("audit")) {
      try {
        upsertAuditRegistration(auditRegistryFile, {
          slug,
          name,
          description: nextCfg.description,
          repoRoot: absRoot,
          ownership,
          themePolicy,
          targetBranch: freshInspection.branch || "main",
        })
      } catch (err) {
        warnings.push(`Could not register in audit registry: ${err?.message || err}`)
      }
    }
  }

  return {
    ok: true,
    project,
    created,
    updated,
    preserved,
    warnings,
    stack: freshInspection.stack,
    synthesisPrompt: freshInspection.synthesisPrompt,
  }
}
