const DEFAULT_MAX_RECENT = 5;
const MAX_STORED_RECENT = 20;
const THUMB_WIDTH = 320;
const CAPTURE_DEBOUNCE_MS = 300;

let mruByWindow = {};
let mruReady = null;
const captureTimers = new Map();
const overlayOpenTabs = new Set();

let mruSaveChain = Promise.resolve();

function ensureMruLoaded() {
  if (!mruReady) {
    mruReady = (async () => {
      const { mruByWindow: stored } = await chrome.storage.session.get('mruByWindow');
      if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
        mruByWindow = stored;
        return;
      }
      const tabs = await chrome.tabs.query({});
      mruByWindow = {};
      for (const tab of tabs) {
        const w = tab.windowId;
        if (!mruByWindow[w]) mruByWindow[w] = [];
        if (tab.active) mruByWindow[w].unshift(tab.id);
        else mruByWindow[w].push(tab.id);
      }
      saveMru();
    })();
  }
  return mruReady;
}

function saveMru() {
  const snapshot = structuredClone(mruByWindow);
  mruSaveChain = mruSaveChain
    .then(() => chrome.storage.session.set({ mruByWindow: snapshot }))
    .catch(() => {});
}

function touchTab(tabId, windowId) {
  if (windowId == null) return;
  const list = mruByWindow[windowId] || [];
  mruByWindow[windowId] = [tabId, ...list.filter(id => id !== tabId)]
    .slice(0, MAX_STORED_RECENT);
  saveMru();
}

function forgetTab(tabId, windowId) {
  if (windowId != null && mruByWindow[windowId]) {
    mruByWindow[windowId] = mruByWindow[windowId].filter(id => id !== tabId);
    if (mruByWindow[windowId].length === 0) delete mruByWindow[windowId];
  } else {
    for (const w of Object.keys(mruByWindow)) {
      mruByWindow[w] = mruByWindow[w].filter(id => id !== tabId);
      if (mruByWindow[w].length === 0) delete mruByWindow[w];
    }
  }
  saveMru();
  chrome.storage.session.remove(`thumb_${tabId}`);
}

function forgetWindow(windowId) {
  if (mruByWindow[windowId]) {
    delete mruByWindow[windowId];
    saveMru();
  }
}

chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  await ensureMruLoaded();
  touchTab(tabId, windowId);
  scheduleCapture(tabId);
});

chrome.tabs.onRemoved.addListener(async (tabId, { windowId }) => {
  await ensureMruLoaded();
  forgetTab(tabId, windowId);
});

chrome.tabs.onDetached.addListener(async (tabId, { oldWindowId }) => {
  await ensureMruLoaded();
  if (mruByWindow[oldWindowId]) {
    mruByWindow[oldWindowId] = mruByWindow[oldWindowId].filter(id => id !== tabId);
    if (mruByWindow[oldWindowId].length === 0) delete mruByWindow[oldWindowId];
    saveMru();
  }
});

chrome.tabs.onAttached.addListener(async (tabId, { newWindowId }) => {
  await ensureMruLoaded();
  touchTab(tabId, newWindowId);
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  await ensureMruLoaded();
  forgetWindow(windowId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url) {
    chrome.storage.session.remove(`thumb_${tabId}`);
  }
  if (changeInfo.status === 'complete' && tab.active) {
    scheduleCapture(tabId);
  }
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  await ensureMruLoaded();
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (tab) {
    touchTab(tab.id, windowId);
    scheduleCapture(tab.id);
  }
});

function scheduleCapture(tabId) {
  const existing = captureTimers.get(tabId);
  if (existing) clearTimeout(existing);
  if (overlayOpenTabs.has(tabId)) return;
  const t = setTimeout(() => {
    captureTimers.delete(tabId);
    captureForTab(tabId).catch(() => {});
  }, CAPTURE_DEBOUNCE_MS);
  captureTimers.set(tabId, t);
}

function cancelCapture(tabId) {
  const existing = captureTimers.get(tabId);
  if (existing) {
    clearTimeout(existing);
    captureTimers.delete(tabId);
  }
}

async function captureForTab(tabId) {
  if (overlayOpenTabs.has(tabId)) return;

  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch { return; }
  if (!tab.active) return;

  let dataUrl;
  try {
    dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
      format: 'jpeg',
      quality: 60
    });
  } catch {
    return;
  }

  let resized;
  try {
    resized = await resizeDataUrl(dataUrl, THUMB_WIDTH);
  } catch {
    return;
  }

  await chrome.storage.session.set({
    [`thumb_${tabId}`]: {
      dataUrl: resized,
      url: tab.url || '',
      capturedAt: Date.now()
    }
  });
}

async function resizeDataUrl(dataUrl, targetWidth) {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
    const w = Math.min(targetWidth, bitmap.width);
    const h = Math.round(bitmap.height * (w / bitmap.width));
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
    const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
    return await blobToDataUrl(outBlob);
  } finally {
    if (bitmap) bitmap.close();
  }
}

async function blobToDataUrl(blob) {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return `data:${blob.type};base64,${btoa(binary)}`;
}

function faviconUrlFor(pageUrl) {
  if (!pageUrl) return '';
  try {
    return chrome.runtime.getURL(
      '_favicon/?pageUrl=' + encodeURIComponent(pageUrl) + '&size=32'
    );
  } catch {
    return '';
  }
}

async function buildItems(currentTabId, windowId, maxRecent) {
  const windowMru = mruByWindow[windowId] || [];
  const others = windowMru.filter(id => id !== currentTabId);
  const ids = [currentTabId, ...others].slice(0, maxRecent);

  const tabResults = await Promise.all(ids.map(async id => {
    try {
      return await chrome.tabs.get(id);
    } catch {
      return null;
    }
  }));

  const tabs = tabResults.filter(Boolean);
  const keys = tabs.map(tab => `thumb_${tab.id}`);
  const thumbs = keys.length ? await chrome.storage.session.get(keys) : {};

  return tabs.map(tab => {
    const entry = thumbs[`thumb_${tab.id}`];
    const thumbnail = entry && entry.url === (tab.url || '') ? entry.dataUrl : null;
    return {
      tabId: tab.id,
      windowId: tab.windowId,
      title: tab.title || tab.url || '',
      url: tab.url || '',
      favIconUrl: faviconUrlFor(tab.url),
      thumbnail,
      isCurrent: tab.id === currentTabId
    };
  });
}

function canInject(url) {
  if (!url) return false;
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol !== 'http:' && protocol !== 'https:') return false;
    if (hostname === 'chrome.google.com' || hostname === 'chromewebstore.google.com') {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function getOverlayOptions() {
  const { backdropBlur = true } = await chrome.storage.local.get('backdropBlur');
  return { backdropBlur };
}

async function getMaxRecent() {
  const { maxRecent } = await chrome.storage.local.get({ maxRecent: DEFAULT_MAX_RECENT });
  if (Number.isInteger(maxRecent) && maxRecent >= 2 && maxRecent <= MAX_STORED_RECENT) {
    return maxRecent;
  }
  return DEFAULT_MAX_RECENT;
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'open-switcher') return;
  await ensureMruLoaded();

  const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!activeTab) return;

  const maxRecent = await getMaxRecent();
  const items = await buildItems(activeTab.id, activeTab.windowId, maxRecent);
  if (items.length < 2) return;

  const options = await getOverlayOptions();

  if (canInject(activeTab.url)) {
    try {
      await chrome.tabs.sendMessage(activeTab.id, { type: 'TRIGGER', items, options });
      return;
    } catch {}
    try {
      await chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        files: ['overlay/overlay.js']
      });
      await chrome.tabs.sendMessage(activeTab.id, { type: 'TRIGGER', items, options, forceShow: true });
      return;
    } catch {
      // fall through to direct switch
    }
  }

  const target = items[1];
  try {
    await chrome.tabs.update(target.tabId, { active: true });
    await chrome.windows.update(target.windowId, { focused: true });
  } catch {}
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'SELECT') {
    handleSelect(msg.tabId).finally(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === 'OVERLAY_SHOWN' && sender.tab) {
    overlayOpenTabs.add(sender.tab.id);
    cancelCapture(sender.tab.id);
  } else if (msg.type === 'OVERLAY_HIDDEN' && sender.tab) {
    overlayOpenTabs.delete(sender.tab.id);
  }
});

async function handleSelect(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    await chrome.tabs.update(tabId, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } catch {}
}

ensureMruLoaded();
