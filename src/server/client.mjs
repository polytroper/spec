export const KB_CLIENT_JS = `(() => {
  const root = document.querySelector("[data-kb-root]");
  if (!root) return;
  const content = root.querySelector("[data-kb-content]");
  const list = root.querySelector("[data-kb-comments-list]");
  const docPath = root.dataset.docPath || "README.md";
  const basePath = (root.dataset.basePath || "").replace(/\\/+$/, "");
  const listUrl = basePath + "/comments.json";
  const postUrl = basePath + "/comments";
  const filterInput = root.querySelector("[data-kb-filter]");
  const pageNoteBtn = root.querySelector("[data-kb-page-note]");

  let selectionSnap = null;
  let addBtn = null;
  let composerEl = null;
  let selTimer = null;

  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function updateSidebarBadge(delta) {
    const active = root.querySelector(".kb__link.is-current");
    if (!active) return;
    let badge = active.querySelector(".kb__badge");
    const cur = badge ? Number(badge.textContent) || 0 : 0;
    const next = Math.max(0, cur + delta);
    if (next === 0) {
      if (badge) badge.remove();
    } else {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "in-badge in-badge--warn kb__badge";
        active.appendChild(badge);
      }
      badge.textContent = String(next);
    }
  }

  async function loadComments() {
    try {
      const url = new URL(listUrl, location.origin);
      url.searchParams.set("path", docPath);
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (!res.ok) return;
      const comments = await res.json();
      renderComments(Array.isArray(comments) ? comments : []);
    } catch { /* leave empty state */ }
  }

  function renderComments(comments) {
    if (content) {
      content.querySelectorAll("mark.kb-hl").forEach(m => m.replaceWith(...m.childNodes));
    }
    if (!list) return;
    if (!comments.length) {
      list.innerHTML = '<p class="in-muted kb__comments-empty">No comments on this page yet.</p>';
      const headCount = root.querySelector("[data-kb-open-count]");
      if (headCount) headCount.textContent = "0";
      return;
    }
    const openCount = comments.filter(c => c.status === "open").length;
    const headCount = root.querySelector("[data-kb-open-count]");
    if (headCount) headCount.textContent = String(openCount);
    list.replaceChildren(...comments.map(c => buildCard(c)));
    if (content) {
      comments.forEach(c => {
        if (c.quote && c.status === "open") highlightQuote(content, c.quote, c.id);
      });
    }
  }

  function buildCard(c) {
    const el = document.createElement("div");
    const isResolved = c.status === "resolved";
    el.className = "in-comment-card kb__comment kb__comment--" + (isResolved ? "resolved" : "open");
    el.dataset.id = c.id || "";
    const when = c.created_at ? new Date(c.created_at).toLocaleString() : "";
    const statusLabel = isResolved ? "resolved" : (c.heading ? c.heading : "open");
    const chipClass = isResolved ? "in-chip in-chip--ok" : "in-chip in-chip--warn";
    const quoteHtml = c.quote ? '<blockquote class="in-callout kb__comment-quote"></blockquote>' : "";
    const actionLabel = isResolved ? "Reopen" : "Resolve";
    const nextAction = isResolved ? "reopen" : "resolve";
    el.innerHTML =
      '<div class="in-section-head kb__comment-meta">' +
      '<span class="' + chipClass + '"><span class="in-signal-dot" aria-hidden="true"></span>' + esc(statusLabel) + "</span>" +
      '<span class="in-mono in-muted">' + esc(when) + "</span>" +
      "</div>" +
      quoteHtml +
      '<p class="kb__comment-body"></p>' +
      '<div class="in-row kb__comment-actions">' +
      '<button type="button" class="in-btn in-btn--sm" data-action="' + nextAction + '">' + actionLabel + "</button>" +
      (c.quote && !isResolved ? '<button type="button" class="in-btn in-btn--sm in-btn--ghost" data-action="jump">Highlight</button>' : "") +
      "</div>";
    if (c.quote) el.querySelector(".kb__comment-quote").textContent = c.quote;
    el.querySelector(".kb__comment-body").textContent = c.body || "";

    const actionBtn = el.querySelector('[data-action="' + nextAction + '"]');
    if (actionBtn) {
      actionBtn.addEventListener("click", async e => {
        e.stopPropagation();
        const url = basePath + "/comments/" + encodeURIComponent(c.id) + "/" + nextAction;
        const res = await fetch(url, { method: "POST", headers: { Accept: "application/json" } });
        if (!res.ok) return;
        updateSidebarBadge(nextAction === "resolve" ? -1 : 1);
        loadComments();
      });
    }
    const jumpBtn = el.querySelector('[data-action="jump"]');
    if (jumpBtn) {
      jumpBtn.addEventListener("click", e => {
        e.stopPropagation();
        scrollToMark(c.id);
      });
    }
    el.addEventListener("click", () => scrollToMark(c.id));
    return el;
  }

  function scrollToMark(id) {
    if (!content || !id) return;
    const mark = content.querySelector('mark.kb-hl[data-id="' + CSS.escape(id) + '"]');
    if (!mark) return;
    mark.scrollIntoView({ behavior: "smooth", block: "center" });
    mark.classList.add("kb-hl--flash");
    setTimeout(() => mark.classList.remove("kb-hl--flash"), 1200);
  }

  function hasSelectionInside() {
    if (!content) return false;
    const s = getSelection();
    if (!s || s.isCollapsed || !s.rangeCount) return false;
    const r = s.getRangeAt(0);
    return content.contains(r.commonAncestorContainer) && s.toString().trim().length > 0;
  }

  function nearestHeading(node) {
    if (!content) return { anchor: null, heading: null };
    const heads = [...content.querySelectorAll("h1[id], h2[id], h3[id], h4[id]")];
    let best = null;
    for (const h of heads) {
      if (h === node || h.contains(node) || (h.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) {
        best = h;
      } else {
        break;
      }
    }
    return best ? { anchor: best.id, heading: best.textContent.trim() } : { anchor: null, heading: null };
  }

  function onSelect() {
    if (!hasSelectionInside()) return hideButton();
    const sel = getSelection();
    const range = sel.getRangeAt(0);
    const info = nearestHeading(range.startContainer);
    selectionSnap = {
      quote: sel.toString().trim(),
      anchor: info.anchor,
      heading: info.heading,
      rect: range.getBoundingClientRect(),
    };
    showButton(selectionSnap.rect);
  }

  function showButton(rect) {
    if (!addBtn) {
      addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "in-btn in-btn--sm in-btn--select is-selected kb__add";
      addBtn.textContent = "Comment";
      addBtn.addEventListener("mousedown", e => e.preventDefault());
      addBtn.addEventListener("click", () => openComposer(selectionSnap, false));
      document.body.appendChild(addBtn);
    }
    const cx = Math.min(Math.max(rect.left + rect.width / 2, 64), innerWidth - 64);
    const top = rect.top > 52 ? rect.top - 44 : rect.bottom + 8;
    addBtn.style.top = (scrollY + top) + "px";
    addBtn.style.left = (scrollX + cx) + "px";
    addBtn.hidden = false;
  }

  function hideButton() {
    if (addBtn) addBtn.hidden = true;
  }

  function closeComposer() {
    if (composerEl) {
      composerEl.remove();
      composerEl = null;
    }
    selectionSnap = null;
    try { getSelection()?.removeAllRanges(); } catch {}
  }

  function openComposer(snap, inlineMode) {
    hideButton();
    if (composerEl) composerEl.remove();
    const quote = snap?.quote || "";
    const anchor = snap?.anchor || null;
    const heading = snap?.heading || null;
    const box = composerEl = document.createElement("form");
    box.className = "in-dialog kb__composer" + (inlineMode ? " kb__composer--inline" : "");
    const quoteBlock = quote ? '<blockquote class="in-callout kb__composer-quote"></blockquote>' : "";
    box.innerHTML =
      quoteBlock +
      '<label class="in-sr-only sr-only" for="kb-composer-input">Comment text</label>' +
      '<textarea id="kb-composer-input" class="in-textarea textarea" rows="3" placeholder="Leave a note for AI agents or reviewers..."></textarea>' +
      '<div class="kb__composer-row">' +
      '<span class="in-mono in-muted kb__composer-ctx">' + (heading ? esc(heading) : "Whole page") + "</span>" +
      '<span class="in-row"><button type="button" class="in-btn in-btn--sm in-btn--ghost" data-cancel>Cancel</button>' +
      '<button type="submit" class="in-btn in-btn--sm in-btn--submit">Comment</button></span>' +
      "</div>";
    if (quote) {
      box.querySelector(".kb__composer-quote").textContent = quote.length > 220 ? quote.slice(0, 220) + "…" : quote;
    }
    if (inlineMode && list) {
      list.parentNode.insertBefore(box, list);
    } else if (snap?.rect) {
      box.style.top = (scrollY + snap.rect.bottom + 8) + "px";
      box.style.left = (scrollX + Math.max(12, Math.min(snap.rect.left, innerWidth - 332))) + "px";
      document.body.appendChild(box);
    }
    const text = box.querySelector("textarea");
    text.focus();
    box.querySelector("[data-cancel]").addEventListener("click", closeComposer);
    box.addEventListener("submit", async e => {
      e.preventDefault();
      const body = text.value.trim();
      if (!body) return;
      const res = await fetch(postUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ path: docPath, quote: quote || null, anchor, heading, body }),
      });
      if (!res.ok) {
        alert("Could not save comment.");
        return;
      }
      closeComposer();
      updateSidebarBadge(1);
      loadComments();
    });
    box.addEventListener("keydown", e => {
      if (e.key === "Escape") closeComposer();
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        box.requestSubmit();
      }
    });
  }

  function highlightQuote(container, quote, id) {
    const needle = String(quote || "").replace(/\\s+/g, " ").trim();
    if (!needle) return false;
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let n;
    while ((n = walker.nextNode())) nodes.push(n);
    let orig = "";
    const spans = nodes.map(node => {
      const start = orig.length;
      orig += node.nodeValue || "";
      return { node, start, end: orig.length };
    });
    let norm = "";
    let prevWs = false;
    const map = [];
    for (let i = 0; i < orig.length; i++) {
      if (/\\s/.test(orig[i])) {
        if (prevWs) continue;
        norm += " ";
        map.push(i);
        prevWs = true;
      } else {
        norm += orig[i];
        map.push(i);
        prevWs = false;
      }
    }
    const k = norm.indexOf(needle);
    if (k < 0) return false;
    const from = map[k];
    const to = map[k + needle.length - 1] + 1;
    for (const s of spans) {
      const a = Math.max(from, s.start);
      const b = Math.min(to, s.end);
      if (b <= a) continue;
      const r = document.createRange();
      r.setStart(s.node, a - s.start);
      r.setEnd(s.node, b - s.start);
      const mark = document.createElement("mark");
      mark.className = "kb-hl";
      mark.dataset.id = id;
      try { r.surroundContents(mark); } catch { /* skip overlapping range */ }
    }
    return true;
  }

  if (content) {
    content.addEventListener("mouseup", onSelect);
    content.addEventListener("keyup", onSelect);
  }
  document.addEventListener("selectionchange", () => {
    if (!hasSelectionInside()) return hideButton();
    clearTimeout(selTimer);
    selTimer = setTimeout(onSelect, 220);
  });

  if (pageNoteBtn) {
    pageNoteBtn.addEventListener("click", () => openComposer({ quote: "", anchor: null, heading: null }, true));
  }

  if (filterInput) {
    filterInput.addEventListener("input", () => {
      const q = filterInput.value.trim().toLowerCase();
      const items = root.querySelectorAll(".kb__nav-item");
      items.forEach(item => {
        const text = (item.textContent || "").toLowerCase();
        const href = (item.querySelector("a")?.getAttribute("href") || "").toLowerCase();
        const match = !q || text.includes(q) || href.includes(q);
        item.hidden = !match;
      });
      root.querySelectorAll("details.kb__dir, details.kb__dgroup").forEach(d => {
        if (q) {
          const hasMatch = Boolean(d.querySelector(".kb__nav-item:not([hidden])"));
          d.hidden = !hasMatch;
          if (hasMatch) d.open = true;
        } else {
          d.hidden = false;
          d.open = d.hasAttribute("data-default-open");
        }
      });
    });
  }

  const navAside = root.querySelector("[data-kb-nav]");
  const navToggle = root.querySelector("[data-kb-nav-toggle]");
  const navPanel = root.querySelector("[data-kb-nav-panel]");

  function setNavOpen(open) {
    if (!navAside || !navToggle) return;
    navAside.classList.toggle("is-open", open);
    navToggle.setAttribute("aria-expanded", String(open));
  }

  if (navAside && navToggle) {
    navToggle.addEventListener("click", () => {
      setNavOpen(!navAside.classList.contains("is-open"));
    });
    navAside.addEventListener("keydown", e => {
      if (e.key === "Escape" && navAside.classList.contains("is-open")) {
        setNavOpen(false);
        navToggle.focus();
      }
    });
    if (navPanel) {
      navPanel.addEventListener("click", e => {
        if (e.target && e.target.closest && e.target.closest("a[href]")) {
          setNavOpen(false);
        }
      });
    }
    if (typeof matchMedia === "function") {
      const mq = matchMedia("(max-width: 1080px)");
      const onMqChange = e => {
        if (!e.matches) setNavOpen(false);
      };
      if (mq.addEventListener) mq.addEventListener("change", onMqChange);
    }
  }

  loadComments();
})();
`

export const SETUP_CLIENT_JS = `(() => {
  const app = document.querySelector("[data-setup-app]");
  if (!app) return;

  const tabOnboard = document.getElementById("tab-onboard");
  const tabNew = document.getElementById("tab-new");
  const repoPanel = document.getElementById("panel-discover");
  const newPathField = document.getElementById("field-parent-dir");
  const repoListEl = document.getElementById("repo-list");
  const inspectBox = document.getElementById("inspect-summary");
  const form = document.getElementById("setup-form");
  const resultEl = document.getElementById("setup-result");

  const modeInput = document.getElementById("setup-mode");
  const dirInput = document.getElementById("setup-dir");
  const slugInput = document.getElementById("setup-slug");
  const nameInput = document.getElementById("setup-name");
  const descInput = document.getElementById("setup-desc");
  const ownershipInput = document.getElementById("setup-ownership");
  const parentDirSelect = document.getElementById("setup-parent-dir");
  const toolChecks = [...document.querySelectorAll('input[name="tool"]')];

  let mode = "onboard";
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function setMode(nextMode) {
    mode = nextMode;
    modeInput.value = nextMode;
    tabOnboard.classList.toggle("is-active", nextMode === "onboard");
    tabOnboard.setAttribute("aria-selected", String(nextMode === "onboard"));
    tabNew.classList.toggle("is-active", nextMode === "new");
    tabNew.setAttribute("aria-selected", String(nextMode === "new"));
    repoPanel.hidden = nextMode !== "onboard";
    newPathField.hidden = nextMode !== "new";
    if (nextMode === "new") {
      inspectBox.innerHTML = '<p class="in-muted kb__comments-empty">Creates a new git repo under the selected root with starter KB docs, agent guides, hooks, and spec.tools.lock.json checkouts.</p>';
      applyToolDefaults(ownershipInput.value);
    }
  }

  function applyToolDefaults(ownership) {
    for (const cb of toolChecks) {
      if (cb.value === "spec") {
        cb.checked = true;
      } else if (ownership === "hackclub") {
        cb.checked = cb.dataset.defaultHackclub === "1";
      } else {
        cb.checked = cb.dataset.defaultPersonal !== "0";
      }
    }
  }

  tabOnboard.addEventListener("click", () => setMode("onboard"));
  tabNew.addEventListener("click", () => setMode("new"));
  ownershipInput.addEventListener("change", () => applyToolDefaults(ownershipInput.value));

  repoListEl.addEventListener("click", e => {
    const btn = e.target && e.target.closest ? e.target.closest(".repo-item[data-repo-root]") : null;
    if (!btn || !repoListEl.contains(btn)) return;
    repoListEl.querySelectorAll(".repo-item").forEach(el => {
      el.classList.remove("is-selected");
      el.setAttribute("aria-pressed", "false");
    });
    btn.classList.add("is-selected");
    btn.setAttribute("aria-pressed", "true");
    inspectRepo(btn.dataset.repoRoot);
  });

  async function loadRepos() {
    try {
      const res = await fetch("/setup/discover", { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      const repos = Array.isArray(data.repos) ? data.repos : [];
      repoListEl.dataset.ssrRepos = "1";
      if (!repos.length) {
        repoListEl.innerHTML = '<p class="in-empty empty-state">No git repositories discovered in configured scan directories.</p>';
        return;
      }
      repoListEl.replaceChildren(...repos.map(r => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "in-btn in-btn--select repo-item";
        btn.setAttribute("aria-pressed", "false");
        btn.dataset.repoRoot = r.repoRoot;
        btn.innerHTML =
          '<div class="repo-item__top"><span>' + esc(r.name) + "</span>" +
          '<span class="in-chip ' + (r.ownership === "hackclub" ? "in-chip--warn pill--custom" : "in-chip--info pill--info") + ' pill">' + esc(r.ownership) + "</span></div>" +
          '<div class="repo-item__meta in-mono in-muted">' +
          "<span>stack: " + esc(r.stack) + "</span>" +
          "<span>docs: " + esc(r.docsCount) + "</span>" +
          "<span>ai guides: " + esc(r.aiGuidesCount) + "</span>" +
          (r.registered ? '<span class="in-chip in-chip--ok pill pill--ok">registered</span>' : "") +
          "</div>";
        return btn;
      }));
    } catch {
      if (repoListEl.dataset.ssrRepos !== "1") {
        repoListEl.innerHTML = '<p class="in-empty empty-state">Could not discover repositories.</p>';
      }
    }
  }

  async function inspectRepo(repoRoot) {
    dirInput.value = repoRoot;
    inspectBox.innerHTML = '<p class="in-muted kb__comments-empty">Inspecting repository...</p>';
    try {
      const url = new URL("/setup/inspect", location.origin);
      url.searchParams.set("dir", repoRoot);
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      const data = await res.json();
      if (!res.ok) {
        inspectBox.innerHTML = '<p class="in-chip in-chip--bad pill pill--bad">' + esc(data.error || "Inspect failed") + "</p>";
        return;
      }
      slugInput.value = data.slug || "";
      nameInput.value = data.name || "";
      ownershipInput.value = data.ownership || "personal";
      applyToolDefaults(data.ownership || "personal");
      const guides = (data.context?.aiGuides || []).map(g => '<li><code class="in-inline-code">' + esc(g.path) + "</code></li>").join("") || "<li>None found</li>";
      const rootMd = (data.context?.rootMarkdown || []).slice(0, 8).map(f => '<li><code class="in-inline-code">' + esc(f.path) + "</code></li>").join("") || "<li>None found</li>";
      inspectBox.innerHTML =
        '<div class="in-row meta-row">' +
        '<span class="in-chip in-chip--info pill pill--info">stack: ' + esc(data.stack?.primary || "static") + "</span>" +
        '<span class="in-chip ' + (data.ownership === "hackclub" ? "in-chip--warn pill--custom" : "in-chip--ok pill--ok") + ' pill">' + esc(data.ownership) + "</span>" +
        '<span class="in-chip pill">docs: ' + esc((data.context?.docsFiles || []).length) + "</span>" +
        "</div>" +
        "<h3>Recommended /~spec/ Adapter</h3>" +
        '<div class="in-diagram-slab"><pre class="in-code code-block">' + esc(data.stack?.snippet || "") + "</pre></div>" +
        "<h3>Discovered AI Guides</h3><ul>" + guides + "</ul>" +
        "<h3>Discovered Root Markdown</h3><ul>" + rootMd + "</ul>";
    } catch {
      inspectBox.innerHTML = '<p class="in-chip in-chip--bad pill pill--bad">Inspect request failed.</p>';
    }
  }

  form.addEventListener("submit", async e => {
    e.preventDefault();
    const tools = toolChecks.filter(cb => cb.checked).map(cb => cb.value);
    const slug = slugInput.value.trim().toLowerCase();
    if (!slug) {
      resultEl.innerHTML = '<div class="in-callout result-box result-box--bad">Please enter a project slug.</div>';
      return;
    }
    const payload = {
      create: mode === "new",
      dir: mode === "new" ? (parentDirSelect.value.replace(/\\/+$/, "") + "/" + slug) : dirInput.value.trim(),
      slug,
      name: nameInput.value.trim() || slug,
      description: descInput.value.trim(),
      ownership: ownershipInput.value,
      tools,
      installSubmodules: document.getElementById("opt-submodules").checked,
      installHooks: document.getElementById("opt-hooks").checked,
      register: true,
    };
    resultEl.innerHTML = '<div class="in-panel panel">Running onboarding...</div>';
    try {
      const res = await fetch("/setup/onboard", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        resultEl.innerHTML = '<div class="in-callout result-box result-box--bad">' + esc(data.error || "Onboarding failed") + "</div>";
        return;
      }
      const warnHtml = (data.warnings || []).length
        ? "<h3>Warnings</h3><ul>" + data.warnings.map(w => "<li>" + esc(w) + "</li>").join("") + "</ul>"
        : "";
      resultEl.innerHTML =
        '<div class="in-panel result-box ' + ((data.warnings || []).length ? "result-box--warn" : "") + '">' +
        '<div class="in-section-head"><strong>Onboarded ' + esc(data.project.name) + "</strong>" +
        '<a class="in-btn in-btn--sm" href="/' + encodeURIComponent(data.project.slug) + '/">Open knowledgebase</a></div>' +
        '<p class="in-muted field__hint">Created: ' + esc((data.created || []).length) + " · Updated: " + esc((data.updated || []).length) + " · Preserved: " + esc((data.preserved || []).length) + "</p>" +
        warnHtml +
        "<h3>AI Synthesis Prompt</h3>" +
        '<pre class="in-code code-block" id="synthesis-prompt-text">' + esc(data.synthesisPrompt || "") + "</pre>" +
        '<div class="in-row meta-row"><button type="button" class="in-btn in-btn--sm" id="copy-prompt-btn">Copy AI Synthesis Prompt</button></div>' +
        "</div>";
      const copyBtn = document.getElementById("copy-prompt-btn");
      if (copyBtn) {
        copyBtn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(data.synthesisPrompt || "");
            copyBtn.textContent = "Copied";
          } catch {
            copyBtn.textContent = "Select & copy above";
          }
        });
      }
      loadRepos();
    } catch {
      resultEl.innerHTML = '<div class="in-callout result-box result-box--bad">Network error submitting onboarding request.</div>';
    }
  });

  if (repoListEl.dataset.ssrRepos !== "1") {
    loadRepos();
  }
})();
`

export const FLEET_FILTER_JS = `(() => {
  const input = document.getElementById("fleet-filter");
  if (!input) return;
  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    document.querySelectorAll("[data-project-card]").forEach(card => {
      const txt = (card.textContent || "").toLowerCase();
      card.hidden = Boolean(q && !txt.includes(q));
    });
  });
})();
`

export const BASE_SPEC_CLIENT_JS = `(() => {
  const app = document.querySelector("[data-base-app]");
  if (!app) return;

  const tabView = document.getElementById("base-tab-view");
  const tabEdit = document.getElementById("base-tab-edit");
  const viewPanel = document.getElementById("base-view-panel");
  const editPanel = document.getElementById("base-edit-panel");
  const rendered = document.getElementById("base-rendered");
  const form = document.getElementById("base-form");
  const editor = document.getElementById("base-editor");
  const saveBtn = document.getElementById("base-save");
  const cancelBtn = document.getElementById("base-cancel");
  const resetBtn = document.getElementById("base-reset");
  const statusEl = document.getElementById("base-status");
  const feedbackEl = document.getElementById("base-feedback");

  let savedMarkdown = editor.value;

  function setFeedback(text, kind = "") {
    feedbackEl.textContent = text;
    feedbackEl.className = "base-feedback" + (kind ? " base-feedback--" + kind : "");
  }

  function setMode(mode) {
    const editing = mode === "edit";
    tabView.classList.toggle("is-active", !editing);
    tabView.setAttribute("aria-selected", String(!editing));
    tabEdit.classList.toggle("is-active", editing);
    tabEdit.setAttribute("aria-selected", String(editing));
    viewPanel.hidden = editing;
    editPanel.hidden = !editing;
    if (editing) editor.focus();
  }

  function applyData(data) {
    savedMarkdown = data.markdown || "";
    editor.value = savedMarkdown;
    rendered.innerHTML = data.bodyHtml || "";
    const customized = Boolean(data.customized);
    statusEl.textContent = customized ? "Customized" : "Default";
    statusEl.className = customized ? "in-chip in-chip--ok pill pill--ok" : "in-chip in-chip--info pill pill--info";
    resetBtn.hidden = !customized;
  }

  function updateDirty() {
    if (editor.value !== savedMarkdown) setFeedback("Unsaved");
    else if (feedbackEl.textContent === "Unsaved") setFeedback("");
  }

  tabView.addEventListener("click", () => setMode("view"));
  tabEdit.addEventListener("click", () => setMode("edit"));
  editor.addEventListener("input", updateDirty);

  editor.addEventListener("keydown", e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  cancelBtn.addEventListener("click", () => {
    editor.value = savedMarkdown;
    setFeedback("");
    setMode("view");
  });

  form.addEventListener("submit", async e => {
    e.preventDefault();
    saveBtn.disabled = true;
    setFeedback("Saving...");
    try {
      const res = await fetch("/api/base", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ markdown: editor.value }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data.error || "Save failed", "bad");
        return;
      }
      applyData(data);
      setFeedback("Saved", "ok");
      setMode("view");
    } catch {
      setFeedback("Network error", "bad");
    } finally {
      saveBtn.disabled = false;
    }
  });

  resetBtn.addEventListener("click", async () => {
    if (!confirm("Reset Base spec to the shipped default?")) return;
    resetBtn.disabled = true;
    setFeedback("Resetting...");
    try {
      const res = await fetch("/api/base/reset", {
        method: "POST",
        headers: { Accept: "application/json" },
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data.error || "Reset failed", "bad");
        return;
      }
      applyData(data);
      setFeedback("Reset to default", "ok");
      setMode("view");
    } catch {
      setFeedback("Network error", "bad");
    } finally {
      resetBtn.disabled = false;
    }
  });
})();
`

export const TOPBAR_CLIENT_JS = `(() => {
  const topbar = document.querySelector("[data-topbar]");
  if (!topbar) return;
  const toggle = topbar.querySelector("[data-nav-toggle]");
  const nav = document.getElementById("topbar-nav");
  if (!toggle || !nav) return;

  function setOpen(open) {
    topbar.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
  }

  toggle.addEventListener("click", () => {
    setOpen(!topbar.classList.contains("is-open"));
  });

  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && topbar.classList.contains("is-open")) {
      setOpen(false);
      toggle.focus();
    }
  });

  document.addEventListener("click", e => {
    if (topbar.classList.contains("is-open") && !topbar.contains(e.target)) {
      setOpen(false);
    }
  });

  const mq = window.matchMedia ? window.matchMedia("(min-width: 641px)") : null;
  if (mq && mq.addEventListener) {
    mq.addEventListener("change", e => {
      if (e.matches) setOpen(false);
    });
  }
})();
`

export const MODE_TOGGLE_CLIENT_JS = `(() => {
  const btns = [...document.querySelectorAll("[data-indium-mode-toggle]")];
  if (!btns.length) return;
  const root = document.documentElement;
  const meta = document.querySelector('meta[name="color-scheme"]');
  const favicon = document.querySelector('link[rel="icon"][type="image/svg+xml"]');

  function syncLabels(mode) {
    const label = mode === "light" ? "Dark mode" : "Light mode";
    btns.forEach(b => {
      b.textContent = label;
      b.setAttribute("aria-pressed", String(mode === "light"));
    });
  }

  function applyMode(next) {
    root.dataset.indiumMode = next;
    document.cookie = "indium_mode=" + encodeURIComponent(next) + "; Path=/; Max-Age=31536000; SameSite=Lax";
    if (meta) meta.setAttribute("content", next === "light" ? "light" : "dark");
    if (favicon) {
      const base = favicon.getAttribute("href").split("?")[0];
      favicon.setAttribute("href", next === "light" ? base + "?mode=light" : base);
    }
    syncLabels(next);
  }

  const current = root.dataset.indiumMode === "light" ? "light" : "dark";
  syncLabels(current);
  btns.forEach(btn => {
    btn.addEventListener("click", () => {
      const cur = root.dataset.indiumMode === "light" ? "light" : "dark";
      applyMode(cur === "light" ? "dark" : "light");
    });
  });
})();
`

export const FOOTER_DRAWERS_CLIENT_JS = `(() => {
  const drawers = [...document.querySelectorAll(".site-footer .dev-drawer")];
  if (!drawers.length) return;

  function closeOthers(active) {
    drawers.forEach(d => {
      if (d !== active && d.open) d.open = false;
    });
  }

  drawers.forEach(drawer => {
    const summary = drawer.querySelector(":scope > summary");
    if (summary) {
      summary.addEventListener("click", () => {
        if (!drawer.open) closeOthers(drawer);
      });
    }
    drawer.addEventListener("toggle", () => {
      if (drawer.open) closeOthers(drawer);
    });
  });

  document.addEventListener("click", e => {
    drawers.forEach(d => {
      if (d.open && !d.contains(e.target)) d.open = false;
    });
  });

  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    drawers.forEach(d => {
      if (!d.open) return;
      const hadFocus = d.contains(document.activeElement);
      d.open = false;
      if (hadFocus) d.querySelector(":scope > summary")?.focus();
    });
  });
})();
`
