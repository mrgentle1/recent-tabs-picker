# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Chrome Manifest V3 extension that binds a keyboard shortcut (default `Alt+Q`, user-configurable at `chrome://extensions/shortcuts`) to an Alt+Tab-style picker of the 5 most recently used tabs *within the current window*. Intentionally does **not** bind `Ctrl+Tab` — Chrome reserves it and `commands` API won't accept it.

## Dev workflow

There is no build step, test suite, or package manager. JS is plain browser ES (no transpilation).

- Syntax check before committing:
  ```bash
  node --check background.js && node --check overlay/overlay.js && python3 -c "import json; json.load(open('manifest.json'))"
  ```
- Load in Chrome: `chrome://extensions` → Developer mode → "Load unpacked" → pick this directory. After editing any file, click the ↻ reload button on the extension card. **Already-open tabs must also be refreshed (F5)** for content-script changes to take effect — the `executeScript` fallback in `background.js` covers cases where users don't reload.

## Architecture

Three files, three tightly-coupled roles:

- **`background.js`** (service worker) — MRU tracking, thumbnail capture, command routing.
- **`overlay/overlay.js`** (content script, pre-injected via `content_scripts` at `document_start` on `<all_urls>`) — renders the card picker in a closed Shadow DOM, tracks modifier-key state globally, handles user input.
- **`manifest.json`** — ties it together; note `content_scripts` declaration and the `_favicon/*` `web_accessible_resources` entry (both load-bearing, see below).

### Command dispatch has three paths (in `chrome.commands.onCommand`)

1. **Injectable page + content script already present**: `chrome.tabs.sendMessage(...)` → overlay script decides what to do based on `modifiersHeld`.
2. **Injectable page but script missing** (tab opened before extension install): `chrome.scripting.executeScript(...)` to inject, then `sendMessage` with `forceShow: true` so overlay skips the quick-tap shortcut (the freshly-loaded script has no modifier history).
3. **Blocked page** (`chrome://`, Web Store, PDF viewer, `file://`, etc., filtered by `canInject()`): no UI; directly switch to `items[1]` (most-recent *other* tab). A previous iteration tried `chrome.action.openPopup()` and `chrome.windows.create()` here; both were rejected as too intrusive — **do not re-add a popup/window UI for blocked pages without explicit user request**.

### Quick-tap vs hold UX (the subtle part)

Desired behavior: tap `Alt+Q` → switch instantly, no UI flash. Hold `Alt+Q` → picker stays up, release Alt to confirm selection.

This only works because `overlay.js` is **pre-injected via `content_scripts`** (not only via `executeScript`). It installs global `keydown`/`keyup` listeners at `document_start`, so by the time `commands.onCommand` fires in the SW (~50-150 ms later) and sends `TRIGGER`, the overlay already knows whether any modifier is still held:

- `modifiersHeld.size === 0` at `TRIGGER` time → user already released → send `SELECT` for `items[1]`, never render the overlay.
- Modifier still held → render overlay, wait for modifier `keyup` to confirm.

If you remove the `content_scripts` entry or delay modifier tracking, quick-tap UX breaks (overlay appears momentarily on every press). A prior `setTimeout(..., 220ms)` "auto-select" hack was tried and removed — it fired incorrectly when the user held silently (no events = no cancellation signal).

### MRU is per-window

State is `mruByWindow: { [windowId]: tabId[] }`, not a flat list. Picker only shows tabs from the active window's MRU. Listeners that maintain this:
- `tabs.onActivated`, `windows.onFocusChanged` → `touchTab(tabId, windowId)` (promote to front of that window's list)
- `tabs.onRemoved`, `windows.onRemoved` → prune
- `tabs.onDetached` / `tabs.onAttached` → handle drag-between-windows

`buildItems()` always prepends the current tab at index 0 (with `isCurrent: true`, rendered with a green dot), and the overlay defaults the selection to index 1 — matching Alt+Tab semantics where the source window is slot 0 and the first cycle target is slot 1. If you change `MAX_RECENT`, remember it's inclusive of the current tab.

### Thumbnails

`chrome.tabs.captureVisibleTab` only works on the active tab of a focused window. Strategy: 500 ms debounced capture after `onActivated` / `onUpdated(complete)`, resized to 320 px JPEG via `OffscreenCanvas`, stored in `chrome.storage.session` keyed `thumb_${tabId}` as `{ dataUrl, url, capturedAt }`. The session-scoped store avoids the `tabId` reuse problem across browser restarts; `buildItems()` discards an entry whose stored `url` no longer matches the live tab URL. `captureForTab()` also verifies `tab.active` + window focus, skips if re-captured within `MIN_RECAPTURE_MS`, and drops the thumb on URL changes. `forgetTab()` prunes on close. `chrome://`, Web Store, etc., silently fail capture — card falls back to favicon-only with an empty placeholder.

### Favicons go through `chrome.runtime.getURL('_favicon/?pageUrl=...&size=32')`

**Do not** use the raw `tab.favIconUrl` — if it points at a private-network IP (localhost, 192.168.x.x), rendering it as `<img src>` from a public-HTTPS page triggers Chrome's Private Network Access permission prompt on every switch. The `_favicon` internal API reads from Chrome's cache, no network request, no prompt. This is why `favicon` permission and the `_favicon/*` `web_accessible_resources` entry exist.

### Service worker sleeps

MV3 SWs are not persistent. All cross-invocation state uses `chrome.storage.session`:
- `session.mruByWindow` — cleared on browser restart (desired: fresh MRU per session)
- `session.thumb_${tabId}` — cleared on browser restart (avoids stale thumbs surviving `tabId` reuse)

`ensureMruLoaded()` lazy-hydrates from storage on first listener call; if storage is empty it seeds from `chrome.tabs.query({})` (active tabs at front of their window's list). MRU writes are debounced (`MRU_SAVE_DEBOUNCE_MS`) and serialized through `mruSaveChain` to coalesce bursts and avoid out-of-order writes; in-memory state is always fresh synchronously. Per-window lists are capped at `MAX_STORED_RECENT` (20) even though the picker only surfaces `MAX_RECENT` (5).

## Non-obvious constraints

- `Ctrl+Tab`, `Ctrl+W`, `Ctrl+N`, etc. are reserved by Chrome — `commands.suggested_key` accepting them silently fails. Stick to `Alt+*`, `Ctrl+Shift+*`, `` Ctrl+` ``.
- Content scripts can't run on `chrome://`, Web Store, PDF viewer, `view-source:`, `file://`. `canInject()` is the canonical filter.
- `host_permissions: ["<all_urls>"]` is required for `captureVisibleTab` on arbitrary pages.
