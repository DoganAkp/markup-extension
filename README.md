# Markup — webpage highlighter & magnifier

A Chrome / Brave / Edge extension with two tools for reading on the web: highlight or underline any text on a page in your choice of colour, with marks saved per page so they're still there next time, and a draggable magnifying glass for looking closely at small text, diagrams or images.

![Manifest V3](https://img.shields.io/badge/Manifest-V3-4285F4?logo=googlechrome&logoColor=white)
![Vanilla JS](https://img.shields.io/badge/JavaScript-no_dependencies-F7DF1E?logo=javascript&logoColor=black)

<!-- Add a screenshot: save one to docs/markup.png and remove the comment markers -->
<!-- ![Markup highlighting a page with the magnifier open](docs/markup.png) -->

## Features

**Annotation**
- Select text, choose a colour and click **Highlight** or **Underline**. Marks can span across links, bold text and other inline elements.
- Marks are saved per page in `chrome.storage.local` and restored automatically when you return.
- Remove a single mark (click inside it, then **Remove mark**, or Alt+click it on the page) or clear the whole page.
- Keyboard shortcut: `Alt+Shift+H` highlights the current selection.

**Magnifier**
- A circular lens you can drag anywhere on the page, showing a zoomed copy of what's beneath it.
- Scroll on the lens to change zoom (1.25× to 6×), or set it from the popup slider.
- `Esc` or the × button closes it. `Alt+Shift+M` toggles it from the keyboard.

## Install

1. Download or clone this repository.
2. Open `chrome://extensions` (or `brave://extensions`), turn on **Developer mode**, click **Load unpacked** and select the folder containing `manifest.json`.
3. Pin the Markup icon to your toolbar. Reload any pages that were already open.

## How it works

| File | Role |
|---|---|
| `manifest.json` | Manifest V3: content script on all pages, popup, keyboard commands |
| `content.js` | Wraps selected text nodes in `<mark>` elements, saves and restores them, and builds the magnifier |
| `content.css` | Styles for marks and the lens, prefixed `mk-` to avoid clashing with the page |
| `popup.html/css/js` | The toolbar popup: colour swatches, actions, magnifier controls |
| `background.js` | Service worker that forwards keyboard shortcuts to the page |

### Design notes

- **Saving a highlight on a changing page.** A selection is stored as a start/end offset into the page's text with all text nodes joined together, plus the selected text itself. On reload the offsets are mapped back to text nodes, and the mark is only re-applied if the text at that position still matches, so a changed page never gets a highlight in the wrong place.
- **Crossing elements.** Rather than wrapping the whole range in one element (which breaks when a selection starts inside one element and ends in another), each text node inside the range is split at the selection boundaries and wrapped individually. All pieces share an id so they can be removed together.
- **The magnifier without screenshots.** Extensions can't easily rasterise a page, so the lens shows a scaled DOM clone of the page positioned so the point under the lens centre lines up. It's a static snapshot taken when the lens opens, which keeps dragging smooth.

## Limitations

- Highlights are matched by text position, so a page whose content changes between visits may not restore every mark.
- The magnifier shows a snapshot; videos, iframes and anything that changes after opening won't update inside it.
- Like all extensions, it can't run on browser pages (`chrome://…`) or the Web Store.

## Licence

MIT
