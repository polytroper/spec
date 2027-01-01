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

test("renderMarkdown preserves HTML comments inside code spans and fences while stripping real comments", () => {
  const md = [
    "<!-- sources: src/a.mjs -->",
    "",
    "# Title",
    "",
    "UI Guides — screen-level guides with `<!-- sources: ... -->` traceability.",
    "",
    "Nested ticks: `` `<!-- sources: ... -->` ``",
    "",
    "```html",
    "<!-- keep in backtick fence -->",
    "```",
    "",
    "~~~html",
    "<!-- keep in tilde fence -->",
    "~~~",
    "",
    "> ```html",
    "> <!-- keep in blockquoted fence -->",
    "> ```",
    "",
    "```<!-- x -->```",
    "",
    "Before `a` <!-- drop --> `b` after.",
    "",
    "<!-- multiline",
    "comment with `backticks`",
    "-->",
    "",
    "Stray ` backtick before <!-- drop stray --> end.",
    "",
  ].join("\n")

  const html = renderMarkdown(md)
  assert.match(html, /<code>&lt;!-- sources: \.\.\. --&gt;<\/code>/)
  assert.doesNotMatch(html, /<code><\/code>/)
  assert.match(html, /<code>`&lt;!-- sources: \.\.\. --&gt;`<\/code>/)
  assert.match(html, /<pre><code class="language-html">&lt;!-- keep in backtick fence --&gt;<\/code><\/pre>/)
  assert.match(html, /<pre><code class="language-html">&lt;!-- keep in tilde fence --&gt;<\/code><\/pre>/)
  assert.match(html, /<blockquote><pre><code class="language-html">&lt;!-- keep in blockquoted fence --&gt;<\/code><\/pre><\/blockquote>/)
  assert.match(html, /<p><code>&lt;!-- x --&gt;<\/code><\/p>/)
  assert.match(html, /Before <code>a<\/code>  <code>b<\/code> after\./)
  assert.doesNotMatch(html, /sources: src\/a\.mjs/)
  assert.doesNotMatch(html, /drop/)
  assert.doesNotMatch(html, /multiline/)
  assert.match(html, /Stray ` backtick before  end\./)
})

test("renderMarkdown preserves code spans, images, formatting, and safe attributes inside link labels", () => {
  const md = [
    "Copy [`template.md`](template.md) when adding a new surface; see [`MAINTAINING.md`](MAINTAINING.md) for screenshot and verification rules.",
    "",
    "Underscores: [`_template.md`](_template.md) and [`foo_bar_baz.md`](foo_bar_baz.md).",
    "",
    "Multi-tick and brackets: [`` `arr[0]` ``](doc.md) and [`arr[0]`](arr.md).",
    "",
    "Mixed label: [See **bold** *em* ~~old~~ `a.md` and `b.md`](mix.md).",
    "",
    "Bold wrap: **See [`template.md`](template.md)**.",
    "",
    "| Ref | Link |",
    "| --- | --- |",
    "| Template | [`template.md`](template.md) |",
    "",
    "Linked image: [![Badge](badge.png)](https://example.com)",
    "",
    "URL label: [https://example.com](https://target.example)",
    "",
    "XSS: [`<script>alert(1)</script>`](javascript:alert(2)) and [<em>x</em>](doc.md).",
    "",
    'Attrs: ![Preview of `spec`](shot.png) and [x](y.md "see `z`").',
  ].join("\n")

  const html = renderMarkdown(md)
  assert.match(html, /Copy <a href="template\.md"><code>template\.md<\/code><\/a> when adding a new surface; see <a href="MAINTAINING\.md"><code>MAINTAINING\.md<\/code><\/a> for screenshot and verification rules\./)
  assert.match(html, /<a href="_template\.md"><code>_template\.md<\/code><\/a> and <a href="foo_bar_baz\.md"><code>foo_bar_baz\.md<\/code><\/a>\./)
  assert.doesNotMatch(html, /<em>bar<\/em>/)
  assert.match(html, /<a href="doc\.md"><code>`arr\[0\]`<\/code><\/a>/)
  assert.match(html, /<a href="arr\.md"><code>arr\[0\]<\/code><\/a>/)
  assert.match(html, /<a href="mix\.md">See <strong>bold<\/strong> <em>em<\/em> <del>old<\/del> <code>a\.md<\/code> and <code>b\.md<\/code><\/a>/)
  assert.match(html, /<strong>See <a href="template\.md"><code>template\.md<\/code><\/a><\/strong>/)
  assert.match(html, /<td><a href="template\.md"><code>template\.md<\/code><\/a><\/td>/)
  assert.match(html, /<a href="https:\/\/example\.com"><img src="badge\.png" alt="Badge"><\/a>/)
  assert.match(html, /<a href="https:\/\/target\.example">https:\/\/example\.com<\/a>/)
  assert.doesNotMatch(html, /<a\b[^>]*>(?:(?!<\/a>).)*<a\b/i)
  assert.match(html, /<a href="#"><code>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/code><\/a>/)
  assert.match(html, /<a href="doc\.md">&lt;em&gt;x&lt;\/em&gt;<\/a>/)
  assert.match(html, /<img src="shot\.png" alt="Preview of spec">/)
  assert.match(html, /<a href="y\.md" title="see `z`">x<\/a>/)
})
