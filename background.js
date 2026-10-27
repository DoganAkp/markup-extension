// Markup — background service worker. Routes keyboard shortcuts to the page.
chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id) return;
  const msg = command === "highlight-selection"
    ? { type: "markup:annotate", style: "highlight" }
    : { type: "markup:magnifier", action: "toggle" };
  chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
});
