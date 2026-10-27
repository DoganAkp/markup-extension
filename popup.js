// Markup — popup. Talks to the content script in the active tab.
const $ = (id) => document.getElementById(id);
let color = "#fff176";
let tabId = null;

async function send(msg) {
  try {
    return await chrome.tabs.sendMessage(tabId, msg);
  } catch (e) {
    // The content script isn't in this tab yet (page opened before install, or a restricted page). Inject and retry once.
    try {
      await chrome.scripting.insertCSS({ target: { tabId }, files: ["content.css"] });
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
      return await chrome.tabs.sendMessage(tabId, msg);
    } catch (e2) {
      throw new Error("Markup can't run on this page (browser pages and some sites block extensions).");
    }
  }
}
function status(text, error = false) {
  const el = $("status"); el.hidden = !text; el.textContent = text || ""; el.classList.toggle("error", error);
}
function setCount(n) { $("count").textContent = n ? `${n} mark${n === 1 ? "" : "s"} on this page` : "no marks on this page"; }
function setLens(visible) { $("lens").textContent = visible ? "Hide" : "Show"; }

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  tabId = tab?.id ?? null;
  const { lastColor, lastZoom } = await chrome.storage.local.get(["lastColor", "lastZoom"]);
  if (lastColor) { color = lastColor; }
  if (lastZoom) { $("zoom").value = lastZoom; $("zoomOut").textContent = lastZoom + "×"; }
  document.querySelectorAll("#swatches button").forEach((b) => {
    b.style.setProperty("--c", b.dataset.color);
    b.classList.toggle("on", b.dataset.color === color);
    b.addEventListener("click", () => {
      color = b.dataset.color; chrome.storage.local.set({ lastColor: color });
      document.querySelectorAll("#swatches button").forEach((x) => x.classList.toggle("on", x === b));
    });
  });
  try { const r = await send({ type: "markup:ping" }); setCount(r?.notes || 0); setLens(r?.lens); }
  catch (e) { status(e.message, true); setCount(0); }

  const act = (fn) => async () => { try { status(""); await fn(); } catch (e) { status(e.message, true); } };
  $("highlight").addEventListener("click", act(async () => { const r = await send({ type: "markup:annotate", style: "highlight", color }); if (r?.ok) setCount(r.count); else status("Select some text on the page first."); }));
  $("underline").addEventListener("click", act(async () => { const r = await send({ type: "markup:annotate", style: "underline", color }); if (r?.ok) setCount(r.count); else status("Select some text on the page first."); }));
  $("remove").addEventListener("click", act(async () => { const r = await send({ type: "markup:remove" }); if (!r?.ok) status("Click inside a mark on the page, then press Remove."); else { const p = await send({ type: "markup:ping" }); setCount(p.notes); } }));
  $("clear").addEventListener("click", act(async () => { const r = await send({ type: "markup:clear" }); setCount(r?.count || 0); }));
  $("lens").addEventListener("click", act(async () => {
    const r = await send({ type: "markup:magnifier", action: "toggle", zoom: Number($("zoom").value) });
    setLens(r?.lens);
    if (r?.lens) window.close(); // get the popup out of the way so the lens can be dragged
  }));
  $("zoom").addEventListener("input", async () => {
    const z = Number($("zoom").value); $("zoomOut").textContent = z + "×"; chrome.storage.local.set({ lastZoom: z });
    try { await send({ type: "markup:magnifier", action: "zoom", zoom: z }); } catch (e) { /* lens not open */ }
  });
}
init();
