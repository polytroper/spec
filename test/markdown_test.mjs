import assert from "node:assert/strict"
import test from "node:test"
import { extractHeadings, extractTitle, renderMarkdown, renderMarkdownWithMeta, slugifyHeading } from "../src/core/markdown.mjs"

test("slugifyHeading deduplicates repeated headings", () => {
  const seen = new Map()
  assert.equal(slugifyHeading("Quick Start!", seen), "quick-start")
  assert.equal(slugifyHeading("Quick Start!", seen), "quick-start-1")
  assert.equal(slugifyHeading("Quick Start!", seen), "quick-start-2")
})

test("renderMarkdown enforces single H1 and downgrades extras to H2", () => {
  const md = "# First Title\n\nIntro paragraph.\n\n# Second Title\n\n## Sub Section\n"
  const res = renderMarkdownWithMeta(md)
  assert.equal(res.hasH1, true)
  assert.match(res.html, /<h1 id="first-title">First Title<\/h1>/)
  assert.match(res.html, /<h2 id="second-title">Second Title<\/h2>/)
  assert.match(res.html, /<h2 id="sub-section">Sub Section<\/h2>/)
  assert.equal((res.html.match(/<h1\b/g) || []).length, 1)
  assert.equal(extractTitle(md), "First Title")
  assert.equal(extractHeadings(md).length, 3)
})

test("renderMarkdown renders GFM tables wrapped in .kb-table-wrap", () => {
  const md = "| Key | Val |\n| --- | ---: |\n| foo | 42 |\n"
  const html = renderMarkdown(md)
  assert.match(html, /<div class="kb-table-wrap"><table>/)
  assert.match(html, /<th>Key<\/th>/)
  assert.match(html, /<th style="text-align:right">Val<\/th>/)
  assert.match(html, /<td style="text-align:right">42<\/td>/)
})

test("renderMarkdown renders task lists without unlabeled input checkboxes", () => {
  const md = "- [x] Done item\n- [ ] Todo item\n"
  const html = renderMarkdown(md)
  assert.doesNotMatch(html, /<input/i)
  assert.match(html, /kb-task--done/)
  assert.match(html, /kb-task--todo/)
  assert.match(html, /aria-label="Completed"/)
  assert.match(html, /aria-label="Pending"/)
})

test("renderMarkdown preserves snake_case identifiers and escapes XSS", () => {
  const md = "Call `my_func_name` or foo_bar_baz.\n\n<script>alert(1)</script>\n\n[bad](javascript:alert(2))\n\n```js\nconst x = a < b && c > d\n```\n"
  const html = renderMarkdown(md)
  assert.match(html, /foo_bar_baz/)
  assert.doesNotMatch(html, /<em>bar<\/em>/)
  assert.doesNotMatch(html, /<script>/i)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.match(html, /href="#"/)
  assert.doesNotMatch(html, /javascript:/i)
  assert.match(html, /const x = a &lt; b &amp;&amp; c &gt; d/)
})

test("renderMarkdown handles nested lists and blockquotes", () => {
  const md = "> Quoted **text**\n\n- Parent\n  - Child\n    1. Grandchild\n"
  const html = renderMarkdown(md)
  assert.match(html, /<blockquote><p>Quoted <strong>text<\/strong><\/p><\/blockquote>/)
  assert.match(html, /<ul><li>Parent<ul><li>Child<ol><li>Grandchild<\/li><\/ol><\/li><\/ul><\/li><\/ul>/)
})
