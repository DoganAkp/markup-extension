// Markup — content script. Runs on every page.
// Part 1: highlight / underline the current selection and keep it saved for this page.
// Part 2: a draggable magnifying glass that shows a zoomed copy of the page.
(() => {
  if (window.__markupLoaded) return; // guard against double injection
  window.__markupLoaded = true;

  const PAGE_KEY = "notes:" + location.origin + location.pathname;
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "OPTION"]);

  // ---------- helpers ----------
  function toast(msg) {
    let el = document.querySelector(".mk-toast");
    if (!el) { el = document.createElement("div"); el.className = "mk-toast"; document.body.appendChild(el); }
    el.textContent = msg; el.classList.add("mk-show");
    clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("mk-show"), 1800);
  }

  // Walk every text node in the document in order, skipping scripts and our own lens.
  function textNodes(root = document.body) {
    const out = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        const p = n.parentElement;
        if (!p || SKIP_TAGS.has(p.tagName)) return NodeFilter.FILTER_REJECT;
        if (p.closest(".mk-lens, .mk-toast")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let n; while ((n = walker.nextNode())) out.push(n);
    return out;
  }

  // Positions are offsets into the page's text with all text nodes joined together.
  // That survives reloads as long as the page content hasn't changed.
  function rangeToOffsets(range) {
    const nodes = textNodes();
    let pos = 0, start = -1, end = -1;
    for (const n of nodes) {
      if (n === range.startContainer) start = pos + range.startOffset;
      if (n === range.endContainer) { end = pos + range.endOffset; break; }
      pos += n.data.length;
    }
    return start >= 0 && end > start ? { start, end } : null;
  }
  function offsetsToRange(start, end) {
    const nodes = textNodes();
    const range = document.createRange();
    let pos = 0, gotStart = false;
    for (const n of nodes) {
      const next = pos + n.data.length;
      if (!gotStart && start >= pos && start < next) { range.setStart(n, start - pos); gotStart = true; }
      if (gotStart && end > pos && end <= next) { range.setEnd(n, end - pos); return range; }
      pos = next;
    }
    return null;
  }

  // Wrap each text node inside the range in a <mark>, so highlights can cross element boundaries.
  function wrapRange(range, { id, color, style }) {
    const nodes = textNodes().filter((n) => range.intersectsNode(n) && n.data.trim().length);
    for (const n of nodes) {
      let node = n;
      if (node === range.endContainer && range.endOffset < node.data.length) node.splitText(range.endOffset);
      if (node === range.startContainer && range.startOffset > 0) node = node.splitText(range.startOffset);
      const mark = document.createElement("mark");
      mark.className = "mk-note" + (style === "underline" ? " mk-underline" : "");
      mark.dataset.mkId = id;
      mark.style.setProperty("--mk-color", color);
      node.parentNode.insertBefore(mark, node);
      mark.appendChild(node);
    }
  }
  function unwrap(id) {
    document.querySelectorAll(`mark.mk-note[data-mk-id="${id}"]`).forEach((m) => {
      const parent = m.parentNode;
      while (m.firstChild) parent.insertBefore(m.firstChild, m);
      parent.removeChild(m); parent.normalize();
    });
  }

  // ---------- persistence ----------
  async function loadNotes() { return (await chrome.storage.local.get(PAGE_KEY))[PAGE_KEY] || []; }
  async function saveNotes(notes) {
    if (notes.length) await chrome.storage.local.set({ [PAGE_KEY]: notes });
    else await chrome.storage.local.remove(PAGE_KEY);
  }

  // ---------- actions ----------
  async function annotate(style, color) {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { toast("Select some text first"); return { ok: false }; }
    const range = sel.getRangeAt(0);
    const offsets = rangeToOffsets(range);
    if (!offsets) { toast("Couldn't mark that selection"); return { ok: false }; }
    const note = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...offsets, text: sel.toString().slice(0, 200), color, style, at: Date.now() };
    // Build marks from a fresh range computed from offsets so splitting text nodes stays consistent.
    wrapRange(offsetsToRange(note.start, note.end), note);
    sel.removeAllRanges();
    const notes = await loadNotes(); notes.push(note); await saveNotes(notes);
    toast(style === "underline" ? "Underlined" : "Highlighted");
    return { ok: true, count: notes.length };
  }

  async function removeAtSelection() {
    const sel = window.getSelection();
    let mark = null;
    if (sel && sel.rangeCount) {
      const node = sel.getRangeAt(0).commonAncestorContainer;
      mark = (node.nodeType === 1 ? node : node.parentElement)?.closest("mark.mk-note");
    }
    if (!mark) { toast("Click inside a highlight first"); return { ok: false }; }
    await removeNote(mark.dataset.mkId);
    return { ok: true };
  }
  async function removeNote(id) {
    unwrap(id);
    const notes = (await loadNotes()).filter((n) => n.id !== id);
    await saveNotes(notes);
    toast("Removed");
  }
  async function clearPage() {
    const notes = await loadNotes();
    notes.forEach((n) => unwrap(n.id));
    await saveNotes([]);
    toast(notes.length ? `Removed ${notes.length} mark${notes.length === 1 ? "" : "s"}` : "Nothing to clear");
    return { ok: true, count: 0 };
  }

  async function restore() {
    const notes = await loadNotes();
    // Apply in document order so earlier splits don't shift later offsets.
    notes.sort((a, b) => a.start - b.start);
    let applied = 0;
    for (const n of notes) {
      const r = offsetsToRange(n.start, n.end);
      if (r && r.toString().trim().slice(0, 200) === n.text.trim().slice(0, 200)) { wrapRange(r, n); applied++; }
    }
    return applied;
  }

  // Double-click a mark with Alt held to remove it quickly.
  document.addEventListener("click", (e) => {
    const m = e.target.closest?.("mark.mk-note");
    if (m && e.altKey) { e.preventDefault(); removeNote(m.dataset.mkId); }
  });

  // ---------- magnifier ----------
  const lens = { el: null, clone: null, zoom: 2, x: 0, y: 0, size: 260 };

  function buildLens() {
    const el = document.createElement("div");
    el.className = "mk-lens";
    el.innerHTML = '<div class="mk-lens-clone"></div><span class="mk-lens-zoom"></span><button class="mk-lens-close" type="button" aria-label="Close magnifier">×</button>';
    document.documentElement.appendChild(el);
    lens.el = el;
    lens.clone = el.querySelector(".mk-lens-clone");
    el.querySelector(".mk-lens-close").addEventListener("click", hideLens);
    el.addEventListener("wheel", (e) => { e.preventDefault(); setZoom(lens.zoom + (e.deltaY < 0 ? 0.25 : -0.25)); }, { passive: false });
    // Drag with the pointer; the lens follows wherever you move it.
    let drag = null;
    el.addEventListener("pointerdown", (e) => {
      if (e.target.classList.contains("mk-lens-close")) return;
      drag = { dx: e.clientX - lens.x, dy: e.clientY - lens.y };
      el.setPointerCapture(e.pointerId); el.classList.add("mk-dragging");
    });
    el.addEventListener("pointermove", (e) => { if (drag) moveLens(e.clientX - drag.dx, e.clientY - drag.dy); });
    el.addEventListener("pointerup", () => { drag = null; el.classList.remove("mk-dragging"); });
    window.addEventListener("scroll", () => lens.el && render(), { passive: true });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && lens.el) hideLens(); });
  }

  // Take a fresh copy of the page into the lens. A static clone keeps it simple and fast enough to drag.
  function snapshot() {
    lens.clone.innerHTML = "";
    const copy = document.body.cloneNode(true);
    copy.querySelectorAll(".mk-lens, .mk-toast, script, iframe, video").forEach((n) => n.remove());
    copy.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id")); // avoid duplicate ids
    copy.style.margin = getComputedStyle(document.body).margin;
    copy.style.width = document.body.scrollWidth + "px";
    copy.style.background = getComputedStyle(document.body).backgroundColor === "rgba(0, 0, 0, 0)" ? "#fff" : getComputedStyle(document.body).backgroundColor;
    lens.clone.appendChild(copy);
    lens.clone.style.width = document.body.scrollWidth + "px";
  }

  function render() {
    if (!lens.el) return;
    const half = lens.size / 2;
    // The page point under the lens centre, in document coordinates.
    const px = lens.x + half + window.scrollX, py = lens.y + half + window.scrollY;
    lens.clone.style.transform = `translate(${half - px * lens.zoom}px, ${half - py * lens.zoom}px) scale(${lens.zoom})`;
    lens.el.style.left = lens.x + "px"; lens.el.style.top = lens.y + "px";
    lens.el.querySelector(".mk-lens-zoom").textContent = lens.zoom.toFixed(2).replace(/\.?0+$/, "") + "×";
  }
  function moveLens(x, y) {
    lens.x = Math.max(0, Math.min(window.innerWidth - lens.size, x));
    lens.y = Math.max(0, Math.min(window.innerHeight - lens.size, y));
    render();
  }
  function setZoom(z) { lens.zoom = Math.max(1.25, Math.min(6, Math.round(z * 4) / 4)); render(); }
  function showLens({ zoom } = {}) {
    if (!lens.el) buildLens();
    if (zoom) lens.zoom = zoom;
    snapshot();
    if (!lens.el.isConnected) document.documentElement.appendChild(lens.el);
    lens.el.style.display = "";
    moveLens(lens.x || window.innerWidth / 2 - lens.size / 2, lens.y || window.innerHeight / 2 - lens.size / 2);
    toast("Drag the lens · scroll to zoom · Esc to close");
  }
  function hideLens() { if (lens.el) { lens.el.style.display = "none"; lens.clone.innerHTML = ""; } }
  const lensVisible = () => !!lens.el && lens.el.style.display !== "none";

  // ---------- messages from the popup / shortcuts ----------
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    (async () => {
      switch (msg?.type) {
        case "markup:ping": return reply({ ok: true, notes: (await loadNotes()).length, lens: lensVisible() });
        case "markup:annotate": return reply(await annotate(msg.style || "highlight", msg.color || "#fff176"));
        case "markup:remove": return reply(await removeAtSelection());
        case "markup:clear": return reply(await clearPage());
        case "markup:magnifier":
          if (msg.action === "show" || (msg.action === "toggle" && !lensVisible())) showLens({ zoom: msg.zoom });
          else if (msg.action === "zoom") { if (lensVisible()) setZoom(msg.zoom); }
          else hideLens();
          return reply({ ok: true, lens: lensVisible(), zoom: lens.zoom });
        default: return reply({ ok: false });
      }
    })();
    return true; // keep the channel open for the async reply
  });

  restore();
})();
