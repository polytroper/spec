import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { loadBaseSpec, resetBaseSpec } from "./core/base_spec.mjs"
import { loadAuthConfigFromEnv } from "./core/cloudflare.mjs"
import { loadProjectsRegistry, normalizeProject } from "./core/config.mjs"
import { SPEC_ROOT, resolveAuditRegistryFile, resolveBaseSpecFile, resolveDevRoutesFile, resolveProjectsFile, resolveScanDirs } from "./core/env.mjs"
import { buildDocTree, buildKbIndex, checkKb, decideDoc, readComments, renderLlmsTxt, safeDocPath } from "./core/kb.mjs"
import { inspectRepo, onboardRepo } from "./core/onboard.mjs"
import { DEFAULT_CONTEXT_MAX_BYTES, formatContextMarkdown, resolveContext } from "./core/resolver.mjs"
import { installSyncHooks, syncTools } from "./core/tools.mjs"
import { createDevSpecServer, createSpecServer } from "./server/server.mjs"
import { auditNoRogueHex, auditThemeContrast, loadFallbackTheme, loadTheme, syncPaletteSubmodule } from "./theme/palette.mjs"

const VALUE_FLAGS = new Set([
  "dir",
  "base",
  "head",
  "base-path",
  "host",
  "port",
  "projects",
  "base-spec",
  "dev-routes",
  "scan-dirs",
  "slug",
  "name",
  "description",
  "ownership",
  "tools",
  "cooldown-sec",
  "status",
  "path",
  "fail-on",
  "max-bytes",
  "file",
  "route",
  "decision",
  "why",
  "ref",
  "date",
])

const MULTI_VALUE_FLAGS = new Set(["file", "route"])
const SUBCOMMAND_CMDS = new Set(["base", "palette", "hooks", "read"])

function parseArgs(argv) {
  const cmd = argv[0] && !argv[0].startsWith("--") ? argv[0] : "help"
  const flags = {}
  const multiFlags = { file: [], route: [] }
  const positional = []
  let i = cmd === argv[0] ? 1 : 0
  let sub = null
  if (SUBCOMMAND_CMDS.has(cmd) && argv[i] && !argv[i].startsWith("--")) {
    sub = argv[i]
    i++
  }
  for (; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith("--")) {
      positional.push(a)
      continue
    }
    const eq = a.indexOf("=")
    if (eq !== -1) {
      const k = a.slice(2, eq)
      const v = a.slice(eq + 1)
      flags[k] = v
      if (MULTI_VALUE_FLAGS.has(k)) multiFlags[k].push(v)
    } else {
      const k = a.slice(2)
      if (VALUE_FLAGS.has(k) && i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
        const v = argv[++i]
        flags[k] = v
        if (MULTI_VALUE_FLAGS.has(k)) multiFlags[k].push(v)
      } else {
        flags[k] = true
      }
    }
  }
  return { cmd, sub, flags, multiFlags, args: positional }
}

function printHelp() {
  console.log(`Usage: spec <command> [options]

Commands:
  serve                        Start central multi-project KB server (default 127.0.0.1:4120)
  dev                          Start single-project /~spec/ dev server (runs fail-open sync on boot)
  list                         List docs in a project KB (index.json shape or plain text)
  read <docPath>               Print raw markdown for a document inside docs/
  context <file|route...>      Resolve governing UI specs, accepted ADRs, Base Spec rules, and open comments
  decide <docPath>             Append a dated decision entry to a doc's ## Decision Log (local CLI only)
  comments                     List KB review comments (worktree-shared git common-dir or tmp/kb_comments.jsonl)
  check                        Run KB integrity checks (sources, ADRs, links, manifest, comments, --base diff)
  sync                         Sync vendor/<tool> checkouts from spec.tools.lock.json (cooldown-throttled, fail-open)
  hooks <install|status>       Install or inspect .githooks auto-sync hooks
  inspect                      Inspect an existing repo for AI context, stack, and tools
  onboard                      Onboard an existing repo or create a new spec-enabled project
  projects                     List projects registered in ~/.config/spec/projects.json
  base [read|reset]            Print or reset the shared Standard Base Spec
  palette <status|check|sync>  Inspect, verify WCAG AA contrast, or sync vendor/design (legacy: vendor/palette)

Options:
  --dir=PATH                   Target project directory (default: cwd)
  --base-path=PATH             URL base path for dev mode (default: /~spec)
  --host=HOST                  Bind address for serve/dev (default: 127.0.0.1)
  --port=PORT                  Bind port for serve/dev (serve: 4120, dev: 4121)
  --projects=PATH              Override ~/.config/spec/projects.json path
  --base-spec=PATH             Override ~/.config/spec/base-spec.md path
  --dev-routes=PATH            Optional JSON file of active dev preview routes (SPEC_DEV_ROUTES_FILE)
  --scan-dirs=DIRS             Colon/comma-separated discovery directories for /setup
  --slug=SLUG                  Project slug for onboard
  --name=NAME                  Display name for onboard
  --ownership=MODE             personal | hackclub
  --tools=LIST                 Comma-separated tools (spec,audit,design,auth)
  --create                     Create directory and initialize git repo during onboard
  --no-submodules              Skip materializing vendor/<tool> checkouts during onboard (alias: --no-tools)
  --no-tools                   Skip materializing vendor/<tool> checkouts during onboard
  --no-hooks                   Skip installing .githooks during onboard
  --no-register                Skip writing to host registries during onboard
  --no-sync                    Skip fail-open tool sync when starting spec dev
  --force                      Bypass cooldown during sync
  --frozen                     Materialize exact locked SHAs from spec.tools.lock.json without updating
  --migrate-submodules         Migrate managed vendor/<tool> .gitmodules entries to spec.tools.lock.json
  --check                      Check whether vendor/<tool> checkouts are behind remote
  --commit                     Commit updated spec.tools.lock.json (or legacy submodule) bumps
  --quiet                      Suppress warning output during sync
  --status=STATE               Filter comments by status (open|resolved)
  --path=DOC                   Filter comments by document path
  --base=REF                   Git base ref for check/context diff resolution (e.g. main)
  --head=REF                   Git head ref for check/context diff resolution (default: HEAD)
  --strict                     Promote diff-staleness & invalid Spec-Unchanged waivers to blocking
  --file=PATH                  Target repo-relative source file for context (repeatable)
  --route=ROUTE                Target UI route for context (repeatable)
  --max-bytes=N                Maximum context bundle size in UTF-8 bytes (default: ${DEFAULT_CONTEXT_MAX_BYTES})
  --decision=TEXT              Decision text for spec decide
  --why=TEXT                   Rationale for spec decide
  --ref=REF                    Optional reference (ADR/PR/issue) for spec decide
  --date=YYYY-MM-DD            Optional date override for spec decide
  --fail-on=LEVEL              Severity threshold for check (high|med|low|none)
  --json                       Emit machine-readable JSON
`)
}

function loadProjectFromFlags(flags) {
  const rootDir = path.resolve(typeof flags.dir === "string" ? flags.dir : process.cwd())
  return normalizeProject({ repoRoot: rootDir }, { defaultRoot: rootDir })
}

async function main() {
  const { cmd, sub, flags, multiFlags, args } = parseArgs(process.argv.slice(2))
  if (cmd === "help" || flags.help) {
    printHelp()
    return
  }

  if (cmd === "serve") {
    const host = typeof flags.host === "string" ? flags.host : (process.env.SPEC_HOST || "127.0.0.1")
    const port = Number(typeof flags.port === "string" ? flags.port : (process.env.SPEC_PORT || 4120))
    const projectsFile = resolveProjectsFile(typeof flags.projects === "string" ? flags.projects : null)
    const devRoutesFile = resolveDevRoutesFile(typeof flags["dev-routes"] === "string" ? flags["dev-routes"] : null)
    const baseSpecFile = resolveBaseSpecFile(typeof flags["base-spec"] === "string" ? flags["base-spec"] : null)
    const scanDirs = resolveScanDirs(typeof flags["scan-dirs"] === "string" ? flags["scan-dirs"] : null)
    const authConfig = loadAuthConfigFromEnv(process.env)
    const server = createSpecServer({ projectsFile, devRoutesFile, baseSpecFile, scanDirs, authConfig, selfRoot: SPEC_ROOT })
    const shutdown = sig => {
      console.log(`[spec] Received ${sig}, shutting down...`)
      server.close(() => process.exit(0))
      setTimeout(() => process.exit(0), 2000).unref()
    }
    process.once("SIGINT", () => shutdown("SIGINT"))
    process.once("SIGTERM", () => shutdown("SIGTERM"))
    server.listen(port, host, () => {
      console.log(`[spec] Listening on http://${host}:${port} (self KB at /spec/ and /~spec/, setup at /setup)`)
    })
    return
  }

  if (cmd === "dev") {
    const rootDir = path.resolve(typeof flags.dir === "string" ? flags.dir : process.cwd())
    const host = typeof flags.host === "string" ? flags.host : (process.env.SPEC_HOST || "127.0.0.1")
    const port = Number(typeof flags.port === "string" ? flags.port : (process.env.SPEC_DEV_PORT || 4121))
    const basePath = typeof flags["base-path"] === "string" ? flags["base-path"] : "/~spec"
    if (!flags["no-sync"] && !process.env.SPEC_SKIP_SYNC) {
      syncTools({ rootDir, quiet: true })
    }
    const server = createDevSpecServer({ rootDir, basePath })
    const shutdown = sig => {
      console.log(`[spec dev] Received ${sig}, shutting down...`)
      server.close(() => process.exit(0))
      setTimeout(() => process.exit(0), 2000).unref()
    }
    process.once("SIGINT", () => shutdown("SIGINT"))
    process.once("SIGTERM", () => shutdown("SIGTERM"))
    server.listen(port, host, () => {
      const bp = basePath.replace(/\/+$/, "")
      console.log(`[spec dev] Serving ${rootDir} at http://${host}:${port}${bp}/`)
    })
    return
  }

  if (cmd === "base") {
    const action = sub || "read"
    const baseSpecFile = resolveBaseSpecFile(typeof flags["base-spec"] === "string" ? flags["base-spec"] : null)
    if (action === "reset") {
      const res = resetBaseSpec({ baseSpecFile, specRoot: SPEC_ROOT })
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2))
      } else {
        console.log(`[spec base] reset to default (${res.title})`)
      }
      return
    }
    if (action === "read") {
      const res = loadBaseSpec({ baseSpecFile, specRoot: SPEC_ROOT })
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2))
      } else {
        process.stdout.write(res.markdown)
      }
      return
    }
    throw new Error(`Unknown base subcommand: ${action}`)
  }

  if (cmd === "projects") {
    const projectsFile = resolveProjectsFile(typeof flags.projects === "string" ? flags.projects : null)
    const projects = loadProjectsRegistry(projectsFile)
    if (flags.json) {
      console.log(JSON.stringify({ projects }, null, 2))
    } else if (!projects.length) {
      console.log("No projects registered.")
    } else {
      for (const p of projects) {
        console.log(`${p.slug.padEnd(16)} ${p.ownership.padEnd(10)} tools=${p.tools.join(",")}  (${p.repoRoot})`)
      }
    }
    return
  }

  if (cmd === "palette") {
    const action = sub || "status"
    if (action === "sync") {
      const res = syncPaletteSubmodule(SPEC_ROOT)
      console.log(JSON.stringify(res, null, 2))
      if (!res.ok) process.exitCode = 1
      return
    }
    const theme = loadTheme(SPEC_ROOT)
    const fallback = loadFallbackTheme(SPEC_ROOT)
    const themeContrast = auditThemeContrast(theme)
    const fallbackContrast = auditThemeContrast(fallback)
    const rogue = auditNoRogueHex([
      path.join(SPEC_ROOT, "src/server/render.mjs"),
      path.join(SPEC_ROOT, "src/server/styles.mjs"),
      path.join(SPEC_ROOT, "src/server/client.mjs"),
      path.join(SPEC_ROOT, "src/server/server.mjs"),
      path.join(SPEC_ROOT, "src/server/project_handler.mjs"),
    ])
    const allOk = themeContrast.ok && fallbackContrast.ok && rogue.ok && theme.jsonMatchesCss
    if (action === "check") {
      if (flags.json) {
        console.log(JSON.stringify({ ok: allOk, theme: { mode: theme.mode, sha: theme.sha, colorCount: theme.colorCount, jsonMatchesCss: theme.jsonMatchesCss }, themeContrast, fallbackContrast, rogue }, null, 2))
      } else {
        console.log(`[palette] mode=${theme.mode} sha=${theme.sha || "none"} colors=${theme.colorCount} jsonMatchesCss=${theme.jsonMatchesCss} contrastOk=${themeContrast.ok} fallbackOk=${fallbackContrast.ok} rogueHexOk=${rogue.ok}`)
        for (const r of themeContrast.results) {
          console.log(`  [${r.ok ? "OK" : "FAIL"}] (${theme.mode}) ${r.name}: ${r.ratio}:1 (min ${r.min}:1)`)
        }
        for (const r of fallbackContrast.results) {
          if (!r.ok) console.log(`  [FAIL] (fallback) ${r.name}: ${r.ratio}:1 (min ${r.min}:1)`)
        }
        for (const f of rogue.findings) {
          console.log(`  [FAIL] ${f.file}: ${f.msg}`)
        }
      }
      if (!allOk) process.exitCode = 1
      return
    }
    console.log(JSON.stringify({ mode: theme.mode, source: theme.source, sha: theme.sha, colorCount: theme.colorCount, jsonMatchesCss: theme.jsonMatchesCss }, null, 2))
    return
  }

  if (cmd === "sync") {
    const rootDir = path.resolve(typeof flags.dir === "string" ? flags.dir : process.cwd())
    const tools = typeof flags.tools === "string" ? flags.tools.split(",").map(s => s.trim()).filter(Boolean) : null
    const cooldownSec = flags["cooldown-sec"] !== undefined ? Number(flags["cooldown-sec"]) : undefined
    const res = syncTools({
      rootDir,
      tools,
      force: Boolean(flags.force),
      check: Boolean(flags.check),
      commit: Boolean(flags.commit),
      frozen: Boolean(flags.frozen),
      migrateSubmodules: Boolean(flags["migrate-submodules"]),
      quiet: Boolean(flags.quiet),
      ...(cooldownSec !== undefined ? { cooldownSec } : {}),
    })
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2))
    } else if (!flags.quiet) {
      if (res.skipped) {
        console.log(`[spec-sync] skipped (${res.reason})`)
      } else {
        for (const r of res.results) {
          console.log(`[spec-sync] ${r.id.padEnd(8)} ${r.status}${r.before ? ` ${r.before}` : ""}${r.after && r.after !== r.before ? ` -> ${r.after}` : ""}${r.remote && r.behind ? ` (remote ${r.remote})` : ""}`)
        }
        if (res.committed) console.log(`[spec-sync] committed ${res.commitSha}`)
      }
    }
    if (flags.check && !res.ok) process.exitCode = 1
    return
  }

  if (cmd === "hooks") {
    const rootDir = path.resolve(typeof flags.dir === "string" ? flags.dir : process.cwd())
    const action = sub || "status"
    if (action === "install") {
      const res = installSyncHooks({ rootDir })
      console.log(JSON.stringify(res, null, 2))
      if (!res.ok) process.exitCode = 1
      return
    }
    const hooksDir = path.join(rootDir, ".githooks")
    const status = {
      postCheckout: fs.existsSync(path.join(hooksDir, "post-checkout")),
      postMerge: fs.existsSync(path.join(hooksDir, "post-merge")),
    }
    console.log(JSON.stringify({ rootDir, hooksDir, ...status }, null, 2))
    return
  }

  if (cmd === "inspect") {
    const rootDir = path.resolve(typeof flags.dir === "string" ? flags.dir : process.cwd())
    const res = inspectRepo(rootDir)
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2))
    } else {
      console.log(`[spec inspect] ${res.name} (${res.slug}) ownership=${res.ownership} stack=${res.stack.stacks.join(",")}`)
      console.log(`  adapter: ${res.stack.adapter}`)
      console.log(`  ai guides: ${res.context.aiGuides.map(g => g.path).join(", ") || "(none)"}`)
      console.log(`  docs files: ${res.context.docsFiles.length}`)
      console.log(`  recommended tools: ${res.recommendedTools.join(", ")}`)
    }
    return
  }

  if (cmd === "onboard") {
    const rootDir = path.resolve(typeof flags.dir === "string" ? flags.dir : process.cwd())
    const tools = typeof flags.tools === "string" ? flags.tools.split(",").map(s => s.trim()).filter(Boolean) : null
    const res = onboardRepo({
      dir: rootDir,
      slug: typeof flags.slug === "string" ? flags.slug : null,
      name: typeof flags.name === "string" ? flags.name : null,
      description: typeof flags.description === "string" ? flags.description : "",
      ownership: typeof flags.ownership === "string" ? flags.ownership : null,
      tools,
      create: Boolean(flags.create),
      installSubmodules: !flags["no-submodules"] && !flags["no-tools"],
      installHooks: !flags["no-hooks"],
      register: !flags["no-register"],
      projectsFile: resolveProjectsFile(typeof flags.projects === "string" ? flags.projects : null),
      auditRegistryFile: resolveAuditRegistryFile(),
      specRoot: SPEC_ROOT,
    })
    console.log(JSON.stringify(res, null, 2))
    return
  }

  const project = loadProjectFromFlags(flags)

  if (cmd === "list") {
    const basePath = typeof flags["base-path"] === "string" ? flags["base-path"] : "/~spec"
    const idx = buildKbIndex(project, { basePath })
    if (flags.json) {
      console.log(JSON.stringify(idx, null, 2))
    } else if (flags.llms) {
      process.stdout.write(renderLlmsTxt(project, { basePath }))
    } else {
      const tree = buildDocTree(project)
      for (const d of idx.docs) {
        const badge = tree.openCounts[d.path] ? ` [${tree.openCounts[d.path]} open]` : ""
        console.log(`${d.category.padEnd(10)} ${d.path}${badge} — ${d.title}`)
      }
    }
    return
  }

  if (cmd === "read") {
    if (!sub) throw new Error("Usage: spec read <docPath> [--dir=PATH]")
    const safe = safeDocPath(project.docsRoot, sub)
    if (!safe) {
      console.error(`Document not found: ${sub}`)
      process.exitCode = 1
      return
    }
    process.stdout.write(fs.readFileSync(path.join(project.docsRoot, safe), "utf8"))
    return
  }

  if (cmd === "comments") {
    const comments = readComments(project, {
      path: typeof flags.path === "string" ? flags.path : null,
      status: typeof flags.status === "string" ? flags.status : null,
    })
    if (flags.json) {
      console.log(JSON.stringify(comments, null, 2))
    } else if (!comments.length) {
      console.log("No matching comments.")
    } else {
      for (const c of comments) {
        console.log(`[${c.status}] ${c.id} ${c.path}${c.heading ? ` § ${c.heading}` : ""}: ${c.body}`)
      }
    }
    return
  }

  if (cmd === "context") {
    const baseSpecFile = resolveBaseSpecFile(typeof flags["base-spec"] === "string" ? flags["base-spec"] : null)
    const basePath = typeof flags["base-path"] === "string" ? flags["base-path"] : "/~spec"
    if (flags.base === true) {
      console.error("Missing git ref for --base")
      process.exitCode = 2
      return
    }
    if (flags.head === true) {
      console.error("Missing git ref for --head")
      process.exitCode = 2
      return
    }
    if (flags["max-bytes"] === true) {
      console.error("Missing integer value for --max-bytes")
      process.exitCode = 2
      return
    }
    const maxBytes = flags["max-bytes"] !== undefined ? Number(flags["max-bytes"]) : DEFAULT_CONTEXT_MAX_BYTES
    const base = typeof flags.base === "string" ? flags.base : null
    const head = typeof flags.head === "string" ? flags.head : "HEAD"
    try {
      const bundle = resolveContext(project, {
        targets: args,
        files: multiFlags.file,
        routes: multiFlags.route,
        base,
        head,
        maxBytes,
        basePath,
        baseSpecFile,
        specRoot: SPEC_ROOT,
      })
      if (flags.json) {
        console.log(JSON.stringify(bundle, null, 2))
      } else {
        process.stdout.write(formatContextMarkdown(bundle, { maxBytes }))
      }
    } catch (err) {
      console.error(err?.message || String(err))
      process.exitCode = err?.exitCode || 2
    }
    return
  }

  if (cmd === "decide") {
    const docPath = args[0] || ""
    try {
      const res = decideDoc(project, {
        docPath,
        decision: typeof flags.decision === "string" ? flags.decision : "",
        why: typeof flags.why === "string" ? flags.why : "",
        ref: typeof flags.ref === "string" ? flags.ref : null,
        date: typeof flags.date === "string" ? flags.date : null,
      })
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2))
      } else {
        console.log(`[spec decide] ${res.file}: ${res.bullet}`)
      }
    } catch (err) {
      console.error(err?.message || String(err))
      process.exitCode = 1
    }
    return
  }

  if (cmd === "check") {
    const rank = { none: 99, high: 3, med: 2, low: 1 }
    const failOn = flags["fail-on"] !== undefined ? String(flags["fail-on"]) : "med"
    if (!(failOn in rank)) {
      console.error(`Invalid --fail-on value "${failOn}" (expected high|med|low|none)`)
      process.exitCode = 2
      return
    }
    if (flags.base === true || (typeof flags.base === "string" && flags.base.trim().startsWith("-"))) {
      console.error("Invalid or missing git ref for --base")
      process.exitCode = 2
      return
    }
    if (flags.head === true || (typeof flags.head === "string" && flags.head.trim().startsWith("-"))) {
      console.error("Invalid or missing git ref for --head")
      process.exitCode = 2
      return
    }
    const base = typeof flags.base === "string" ? flags.base : null
    const head = typeof flags.head === "string" ? flags.head : "HEAD"
    const strict = Boolean(flags.strict)
    let res
    try {
      res = checkKb(project, { base, head, strict })
    } catch (err) {
      console.error(err?.message || String(err))
      process.exitCode = err?.exitCode || 2
      return
    }
    const thresh = rank[failOn]
    const sevRank = { high: 3, med: 2, low: 1 }
    const failing = res.findings.filter(f => (sevRank[f.severity] || 0) >= thresh)
    const ok = failing.length === 0
    if (flags.json) {
      console.log(JSON.stringify({ ok, failOn, strict, ...res }, null, 2))
    } else {
      const diffPart = res.diff ? ` base=${res.diff.base} changed=${res.diff.changedFiles.length} stale=${res.diff.staleDocs.length} waived=${res.diff.waived.length}` : ""
      console.log(`[spec check] ${project.slug} docs=${res.stats.totalDocs} adrs=${res.stats.adrs} openComments=${res.stats.openComments}${diffPart} ok=${ok}`)
      for (const f of res.findings) {
        console.log(`  [${f.severity.toUpperCase()} ${f.kind}] ${f.file}: ${f.msg}`)
      }
    }
    if (!ok) process.exitCode = 1
    return
  }

  console.error(`Unknown command: ${cmd}\n`)
  printHelp()
  process.exitCode = 1
}

const isEntry = (() => {
  try {
    return process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url))
  } catch {
    return process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url
  }
})()

if (isEntry) {
  main().catch(err => {
    console.error(err?.stack || err)
    process.exitCode = 1
  })
}
