import fs from "node:fs"
import path from "node:path"
import { SPEC_ROOT, atomicWriteFile, resolveBaseSpecFile, safeReadText } from "./env.mjs"
import { extractTitle, renderMarkdownWithMeta } from "./markdown.mjs"

export const DEFAULT_BASE_SPEC_REL = "docs/base-spec.md"
export const MAX_BASE_SPEC_BYTES = 262144

const FALLBACK_DEFAULT_BASE_SPEC = `# Standard Base Spec

1. Keep pages clear, concise, and sleek; avoid unnecessary copy explaining every feature.
2. Maintain WCAG 2.1 AA contrast, visible focus outlines, and mobile responsiveness down to 320px.
3. Always write "Hack Club" with that exact capitalization.
`

export function stripLeadingH1(html) {
  return String(html || "").replace(/^\s*<h1\b[^>]*>[\s\S]*?<\/h1>\s*/i, "")
}

export function demoteH1ToH2(html) {
  return String(html || "").replace(/<(\/?)h1\b([^>]*)>/gi, "<$1h2$2>")
}

export function loadDefaultBaseSpec(specRoot = SPEC_ROOT) {
  const abs = path.join(specRoot, DEFAULT_BASE_SPEC_REL)
  const text = safeReadText(abs, "")
  return text.trim() ? text : FALLBACK_DEFAULT_BASE_SPEC
}

function readMtimeIso(filePath) {
  try {
    return fs.statSync(filePath).mtime.toISOString()
  } catch {
    return null
  }
}

export function loadBaseSpec({
  baseSpecFile = resolveBaseSpecFile(),
  specRoot = SPEC_ROOT,
} = {}) {
  const overrideRaw = baseSpecFile && fs.existsSync(baseSpecFile) ? safeReadText(baseSpecFile, "") : ""
  const hasCustom = overrideRaw.trim().length > 0
  const markdown = hasCustom ? overrideRaw : loadDefaultBaseSpec(specRoot)
  const source = hasCustom ? "custom" : "default"
  const updatedAt = hasCustom
    ? readMtimeIso(baseSpecFile)
    : readMtimeIso(path.join(specRoot, DEFAULT_BASE_SPEC_REL))

  const rendered = renderMarkdownWithMeta(markdown)
  const title = extractTitle(markdown, "Standard Base Spec")

  return {
    title,
    markdown,
    html: rendered.html,
    bodyHtml: demoteH1ToH2(rendered.hasH1 ? stripLeadingH1(rendered.html) : rendered.html),
    hasH1: rendered.hasH1,
    headings: rendered.headings,
    source,
    customized: hasCustom,
    updatedAt,
  }
}

export function saveBaseSpec(
  rawMarkdown,
  { baseSpecFile = resolveBaseSpecFile(), specRoot = SPEC_ROOT } = {}
) {
  if (typeof rawMarkdown !== "string") {
    const err = new Error("Base spec markdown must be a string")
    err.status = 400
    throw err
  }
  const normalized = rawMarkdown.replace(/\r\n/g, "\n").trimEnd()
  if (!normalized.trim()) {
    const err = new Error("Base spec markdown cannot be empty")
    err.status = 400
    throw err
  }
  const clean = normalized + "\n"
  if (Buffer.byteLength(clean, "utf8") > MAX_BASE_SPEC_BYTES) {
    const err = new Error(`Base spec exceeds maximum size (${MAX_BASE_SPEC_BYTES} bytes)`)
    err.status = 413
    throw err
  }
  atomicWriteFile(baseSpecFile, clean)
  return loadBaseSpec({ baseSpecFile, specRoot })
}

export function resetBaseSpec({
  baseSpecFile = resolveBaseSpecFile(),
  specRoot = SPEC_ROOT,
} = {}) {
  if (baseSpecFile && fs.existsSync(baseSpecFile)) {
    fs.unlinkSync(baseSpecFile)
  }
  return loadBaseSpec({ baseSpecFile, specRoot })
}
