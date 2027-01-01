function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, "&#39;")
}

function sanitizeUrl(raw) {
  const trimmed = String(raw || "").trim()
  if (!trimmed) return "#"
  if (/^(?:javascript|vbscript):/i.test(trimmed)) return "#"
  if (/^data:(?!image\/(?:png|jpeg|jpg|gif|webp|svg\+xml);)/i.test(trimmed)) return "#"
  return trimmed
}

export function slugifyHeading(text, seen = null) {
  const plain = String(text || "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_~]/g, "")
    .replace(/<[^>]+>/g, "")
    .trim()
    .toLowerCase()
  let base = plain
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
  if (!base) base = "section"
  if (!seen) return base
  const count = seen.get(base) || 0
  seen.set(base, count + 1)
  return count === 0 ? base : `${base}-${count}`
}

function findClosingBackticks(text, start, tickLen) {
  let pos = start
  while (pos < text.length) {
    const ch = text[pos]
    if (ch === "\n") {
      let ws = pos + 1
      while (ws < text.length && (text[ws] === " " || text[ws] === "\t")) ws++
      if (ws < text.length && text[ws] === "\n") return -1
      pos++
      continue
    }
    if (ch === "`") {
      let end = pos
      while (end < text.length && text[end] === "`") end++
      if (end - pos === tickLen) return pos
      pos = end
      continue
    }
    pos++
  }
  return -1
}

function matchFenceOpen(line) {
  const m = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
  if (!m) return null
  if (m[1][0] === "`" && m[2].includes("`")) return null
  return m
}

function scanMarkdownCodeAware(md, { stripComments = false, stripCode = false } = {}) {
  const text = String(md || "").replace(/\r\n?/g, "\n")
  const len = text.length
  let out = ""
  let i = 0

  while (i < len) {
    // At line start, detect fenced code blocks (including inside blockquotes).
    if (i === 0 || text[i - 1] === "\n") {
      const nl = text.indexOf("\n", i)
      const lineEnd = nl === -1 ? len : nl
      const line = text.slice(i, lineEnd)
      const fence = /^((?:[ ]{0,3}>[ ]?)*)[ ]{0,3}(`{3,}|~{3,})([^\n]*)$/.exec(line)
      if (fence && !(fence[2][0] === "`" && fence[3].includes("`"))) {
        const bqDepth = (fence[1].match(/>/g) || []).length
        const markerChar = fence[2][0]
        const markerLen = fence[2].length
        const closeRe = new RegExp(`^[ ]{0,3}${markerChar}{${markerLen},}[ \\t]*$`)
        const nextAfterOpen = nl === -1 ? len : nl + 1
        if (!stripCode) {
          out += text.slice(i, nextAfterOpen)
        } else {
          out += "\n"
        }
        i = nextAfterOpen
        while (i < len) {
          const innerNl = text.indexOf("\n", i)
          const innerEnd = innerNl === -1 ? len : innerNl
          const innerLine = text.slice(i, innerEnd)
          let rest = innerLine
          let inBq = true
          for (let d = 0; d < bqDepth; d++) {
            const bq = /^[ ]{0,3}>[ ]?/.exec(rest)
            if (!bq) {
              inBq = false
              break
            }
            rest = rest.slice(bq[0].length)
          }
          if (!inBq) break
          const nextIdx = innerNl === -1 ? len : innerNl + 1
          if (!stripCode) out += text.slice(i, nextIdx)
          i = nextIdx
          if (closeRe.test(rest)) break
        }
        continue
      }
    }

    // Outside code: handle real HTML comments before backticks so backticks inside
    // comments (e.g. <!-- note `x` -->) do not open fake code spans.
    if (text.startsWith("<!--", i)) {
      const closeIdx = text.indexOf("-->", i + 4)
      if (closeIdx !== -1) {
        if (!stripComments) out += text.slice(i, closeIdx + 3)
        i = closeIdx + 3
        continue
      }
      out += "<!--"
      i += 4
      continue
    }

    // Inline code spans (exact-length backtick run matching).
    if (text[i] === "`") {
      let end = i
      while (end < len && text[end] === "`") end++
      const tickLen = end - i
      const closeIdx = findClosingBackticks(text, end, tickLen)
      if (closeIdx !== -1) {
        if (!stripCode) {
          out += text.slice(i, closeIdx + tickLen)
        } else {
          out += " "
        }
        i = closeIdx + tickLen
        continue
      }
      out += text.slice(i, end)
      i = end
      continue
    }

    out += text[i]
    i++
  }

  return out
}

export function stripHtmlComments(md) {
  return scanMarkdownCodeAware(md, { stripComments: true, stripCode: false })
}

export function stripCodeFromMarkdown(md) {
  return scanMarkdownCodeAware(md, { stripComments: false, stripCode: true })
}

function applyInlineFormatting(escapedText) {
  let text = escapedText
  // Strikethrough ~~text~~
  text = text.replace(/~~([^~\n]+)~~/g, "<del>$1</del>")

  // Bold **text** or __text__ (word-boundary safe for underscores)
  text = text.replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>")
  text = text.replace(/(^|[^\p{L}\p{N}_])__([^_]+?)__(?=[^\p{L}\p{N}_]|$)/gu, "$1<strong>$2</strong>")

  // Italic *text* or _text_ (word-boundary safe for snake_case)
  text = text.replace(/\*([^*\n]+?)\*/g, "<em>$1</em>")
  text = text.replace(/(^|[^\p{L}\p{N}_])_([^_\n]+?)_(?=[^\p{L}\p{N}_]|$)/gu, "$1<em>$2</em>")
  return text
}

function renderInline(raw) {
  let text = String(raw ?? "")
  const slots = []
  const hold = (html, { plain = null, raw: rawSrc = null } = {}) => {
    const token = `\x00SLOT${slots.length}\x00`
    slots.push({ html, plain, raw: rawSrc })
    return token
  }
  const restoreSlots = (str, field = "html") => {
    let out = str
    for (let pass = 0; pass < 8 && out.includes("\x00SLOT"); pass++) {
      const next = out.replace(/\x00SLOT(\d+)\x00/g, (_, idx) => {
        const entry = slots[Number(idx)]
        if (!entry) return ""
        if (field === "plain") return entry.plain ?? entry.raw ?? ""
        if (field === "raw") return entry.raw ?? entry.plain ?? ""
        return entry.html
      })
      if (next === out) break
      out = next
    }
    return out
  }

  // Code spans (multi-backtick aware, exact-length matching)
  let codeOut = ""
  for (let i = 0; i < text.length; ) {
    if (text[i] === "`") {
      let end = i
      while (end < text.length && text[end] === "`") end++
      const tickLen = end - i
      const closeIdx = findClosingBackticks(text, end, tickLen)
      if (closeIdx !== -1) {
        const rawSpan = text.slice(i, closeIdx + tickLen)
        let inner = text.slice(end, closeIdx)
        if (inner.length >= 2 && inner.startsWith(" ") && inner.endsWith(" ") && /\S/.test(inner)) {
          inner = inner.slice(1, -1)
        }
        codeOut += hold(`<code>${escapeHtml(inner)}</code>`, { plain: inner, raw: rawSpan })
        i = closeIdx + tickLen
        continue
      }
      codeOut += text.slice(i, end)
      i = end
      continue
    }
    codeOut += text[i]
    i++
  }
  text = codeOut

  // Images ![alt](src "title")
  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (full, alt, src, title) => {
    const plainAlt = restoreSlots(alt, "plain")
    const safeSrc = sanitizeUrl(restoreSlots(src, "raw"))
    const titleAttr = title ? ` title="${escapeAttr(restoreSlots(title, "raw"))}"` : ""
    return hold(`<img src="${escapeAttr(safeSrc)}" alt="${escapeAttr(plainAlt)}"${titleAttr}>`, {
      plain: plainAlt,
      raw: restoreSlots(full, "raw"),
    })
  })

  // Links [label](href "title")
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (full, label, href, title) => {
    const safeHref = sanitizeUrl(restoreSlots(href, "raw"))
    const titleAttr = title ? ` title="${escapeAttr(restoreSlots(title, "raw"))}"` : ""
    const formattedLabel = applyInlineFormatting(escapeHtml(label))
    return hold(`<a href="${escapeAttr(safeHref)}"${titleAttr}>${formattedLabel}</a>`, {
      plain: restoreSlots(label, "plain"),
      raw: restoreSlots(full, "raw"),
    })
  })

  // Autolinks <https://...>
  text = text.replace(/<(https?:\/\/[^\s<>]+)>/gi, (_, url) => {
    const safe = sanitizeUrl(url)
    return hold(`<a href="${escapeAttr(safe)}">${escapeHtml(url)}</a>`)
  })

  // Escape any remaining raw HTML
  text = escapeHtml(text)

  // Bare URL autolinks (safe subset)
  text = text.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (m, pre, url) => {
    let trailing = ""
    let clean = url
    while (/[.,;:!?]$/.test(clean)) {
      trailing = clean.slice(-1) + trailing
      clean = clean.slice(0, -1)
    }
    return `${pre}${hold(`<a href="${escapeAttr(sanitizeUrl(clean))}">${clean}</a>`)}${trailing}`
  })

  text = applyInlineFormatting(text)

  // Restore protected slots (handle nested slots safely)
  return restoreSlots(text, "html")
}

function splitTableRow(line) {
  let s = line.trim()
  if (s.startsWith("|")) s = s.slice(1)
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1)
  const cells = []
  let cur = ""
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && s[i + 1] === "|") {
      cur += "|"
      i++
    } else if (s[i] === "|") {
      cells.push(cur.trim())
      cur = ""
    } else {
      cur += s[i]
    }
  }
  cells.push(cur.trim())
  return cells
}

function isTableSeparator(line) {
  if (!line || !line.includes("|")) return false
  const cells = splitTableRow(line)
  if (!cells.length) return false
  return cells.every(c => /^:?-{3,}:?$/.test(c.trim()))
}

function parseTableAlignments(sepLine) {
  return splitTableRow(sepLine).map(c => {
    const t = c.trim()
    if (t.startsWith(":") && t.endsWith(":")) return "center"
    if (t.endsWith(":")) return "right"
    if (t.startsWith(":")) return "left"
    return null
  })
}

function isListLine(line) {
  return /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(line)
}

function parseListBlock(lines, startIdx) {
  const rootItems = []
  const stack = []
  let i = startIdx

  while (i < lines.length) {
    const raw = lines[i]
    if (!raw.trim()) {
      // Allow a blank line only if next non-empty line continues the list at same/deeper indent.
      const next = lines[i + 1]
      if (next && isListLine(next)) {
        i++
        continue
      }
      break
    }
    const m = isListLine(raw)
    if (!m) {
      // Continuation line indented under the current item.
      if (stack.length && /^\s{2,}\S/.test(raw)) {
        const cur = stack[stack.length - 1]
        cur.items[cur.items.length - 1].text += ` ${raw.trim()}`
        i++
        continue
      }
      break
    }

    const indent = m[1].replace(/\t/g, "  ").length
    const ordered = /^\d+\./.test(m[2])
    let text = m[3]
    let task = null
    const taskMatch = /^\[([ xX])\]\s+(.*)$/.exec(text)
    if (taskMatch) {
      task = taskMatch[1].toLowerCase() === "x" ? "done" : "todo"
      text = taskMatch[2]
    }

    while (stack.length && indent < stack[stack.length - 1].indent) {
      stack.pop()
    }

    if (!stack.length) {
      const list = { ordered, indent, items: [] }
      rootItems.push(list)
      stack.push(list)
    } else if (indent > stack[stack.length - 1].indent) {
      const parentList = stack[stack.length - 1]
      const parentItem = parentList.items[parentList.items.length - 1]
      const child = { ordered, indent, items: [] }
      parentItem.children.push(child)
      stack.push(child)
    } else if (ordered !== stack[stack.length - 1].ordered) {
      stack.pop()
      const list = { ordered, indent, items: [] }
      if (stack.length) {
        const parentItem = stack[stack.length - 1].items[stack[stack.length - 1].items.length - 1]
        parentItem.children.push(list)
      } else {
        rootItems.push(list)
      }
      stack.push(list)
    }

    stack[stack.length - 1].items.push({ text, task, children: [] })
    i++
  }

  const renderList = list => {
    const tag = list.ordered ? "ol" : "ul"
    const hasTask = list.items.some(it => it.task !== null)
    const cls = hasTask ? ' class="kb-tasks"' : ""
    const inner = list.items
      .map(it => {
        let content = renderInline(it.text)
        if (it.task !== null) {
          const glyph = it.task === "done" ? "✓" : "○"
          const label = it.task === "done" ? "Completed" : "Pending"
          const mod = it.task === "done" ? "kb-task--done" : "kb-task--todo"
          content = `<span class="kb-task ${mod}" role="img" aria-label="${label}">${glyph}</span> ${content}`
        }
        const kids = it.children.map(renderList).join("")
        return `<li>${content}${kids}</li>`
      })
      .join("")
    return `<${tag}${cls}>${inner}</${tag}>`
  }

  return { html: rootItems.map(renderList).join("\n"), nextIdx: i }
}

function isBlockStart(lines, i) {
  const line = lines[i]
  if (!line.trim()) return true
  if (matchFenceOpen(line)) return true
  if (/^\s{0,3}#{1,6}\s+/.test(line)) return true
  if (/^\s{0,3}(?:---+|\*\*\*+|___+)\s*$/.test(line)) return true
  if (/^\s{0,3}>\s?/.test(line)) return true
  if (isListLine(line)) return true
  if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) return true
  return false
}

export function renderMarkdownWithMeta(markdown, { allowMultipleH1 = false } = {}) {
  const cleaned = stripHtmlComments(String(markdown || "").replace(/\r\n?/g, "\n"))
  const lines = cleaned.split("\n")
  const out = []
  const headings = []
  const seenIds = new Map()
  let h1Count = 0
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }

    // Fenced code block
    const fence = matchFenceOpen(line)
    if (fence) {
      const markerChar = fence[1][0]
      const markerLen = fence[1].length
      const lang = fence[2].trim().split(/\s+/)[0].replace(/[^a-zA-Z0-9_+-]/g, "")
      const buf = []
      i++
      while (i < lines.length) {
        const close = new RegExp(`^\\s{0,3}${markerChar}{${markerLen},}\\s*$`)
        if (close.test(lines[i])) {
          i++
          break
        }
        buf.push(lines[i])
        i++
      }
      const cls = lang ? ` class="language-${escapeAttr(lang)}"` : ""
      out.push(`<pre><code${cls}>${escapeHtml(buf.join("\n"))}</code></pre>`)
      continue
    }

    // ATX Heading
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (heading) {
      let level = heading[1].length
      if (level === 1) {
        h1Count++
        if (h1Count > 1 && !allowMultipleH1) level = 2
      }
      const rawText = heading[2].trim()
      const id = slugifyHeading(rawText, seenIds)
      const plainText = rawText
        .replace(/`([^`]+)`/g, "$1")
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/[*_~]/g, "")
        .trim()
      headings.push({ level, id, text: plainText })
      out.push(`<h${level} id="${escapeAttr(id)}">${renderInline(rawText)}</h${level}>`)
      i++
      continue
    }

    // Horizontal rule
    if (/^\s{0,3}(?:---+\s*|\*\*\*+\s*|___+\s*)$/.test(line)) {
      out.push("<hr>")
      i++
      continue
    }

    // GFM Table
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line)
      const aligns = parseTableAlignments(lines[i + 1])
      i += 2
      const rows = []
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i]))
        i++
      }
      const thHtml = headers
        .map((h, idx) => {
          const align = aligns[idx] ? ` style="text-align:${aligns[idx]}"` : ""
          const content = h.trim() ? renderInline(h) : "&nbsp;"
          return `<th${align}>${content}</th>`
        })
        .join("")
      const tbodyHtml = rows
        .map(row => {
          const tds = headers
            .map((_, idx) => {
              const align = aligns[idx] ? ` style="text-align:${aligns[idx]}"` : ""
              return `<td${align}>${renderInline(row[idx] ?? "")}</td>`
            })
            .join("")
          return `<tr>${tds}</tr>`
        })
        .join("")
      out.push(
        `<div class="kb-table-wrap"><table><thead><tr>${thHtml}</tr></thead><tbody>${tbodyHtml}</tbody></table></div>`
      )
      continue
    }

    // Blockquote
    if (/^\s{0,3}>\s?/.test(line)) {
      const bqLines = []
      while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i])) {
        bqLines.push(lines[i].replace(/^\s{0,3}>\s?/, ""))
        i++
      }
      const inner = renderMarkdownWithMeta(bqLines.join("\n"), { allowMultipleH1: true }).html
      out.push(`<blockquote>${inner}</blockquote>`)
      continue
    }

    // Lists
    if (isListLine(line)) {
      const parsed = parseListBlock(lines, i)
      out.push(parsed.html)
      i = parsed.nextIdx
      continue
    }

    // Paragraph
    const para = []
    while (i < lines.length && !isBlockStart(lines, i)) {
      para.push(lines[i].trim())
      i++
    }
    if (para.length) {
      out.push(`<p>${renderInline(para.join(" "))}</p>`)
    } else {
      i++
    }
  }

  return { html: out.join("\n"), headings, hasH1: h1Count > 0 }
}

export function renderMarkdown(markdown, opts) {
  return renderMarkdownWithMeta(markdown, opts).html
}

export function extractHeadings(markdown) {
  return renderMarkdownWithMeta(markdown).headings
}

export function extractTitle(markdown, fallback = "Untitled") {
  const headings = extractHeadings(markdown)
  const h1 = headings.find(h => h.level === 1)
  return h1?.text || headings[0]?.text || fallback
}

export { escapeHtml, escapeAttr }
