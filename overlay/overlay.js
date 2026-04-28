(() => {
  if (window.__rtsInstalled) return;
  window.__rtsInstalled = true;

  const MODIFIER_KEYS = new Set(['Alt', 'Control', 'Meta', 'Shift', 'AltGraph']);
  const modifiersHeld = new Set();

  function syncModifiers(e) {
    if (e.altKey) modifiersHeld.add('Alt'); else modifiersHeld.delete('Alt');
    if (e.ctrlKey) modifiersHeld.add('Control'); else modifiersHeld.delete('Control');
    if (e.metaKey) modifiersHeld.add('Meta'); else modifiersHeld.delete('Meta');
    if (e.shiftKey) modifiersHeld.add('Shift'); else modifiersHeld.delete('Shift');
  }

  window.addEventListener('keydown', (e) => {
    if (MODIFIER_KEYS.has(e.key)) modifiersHeld.add(e.key);
    syncModifiers(e);
  }, true);
  window.addEventListener('keyup', (e) => {
    if (MODIFIER_KEYS.has(e.key)) modifiersHeld.delete(e.key);
    syncModifiers(e);
  }, true);
  window.addEventListener('blur', () => modifiersHeld.clear());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) modifiersHeld.clear();
  });

  let state = null;

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'TRIGGER') {
      if (state) {
        advance(1);
        return;
      }
      if (!msg.forceShow && modifiersHeld.size === 0) {
        if (msg.items.length > 1) {
          chrome.runtime.sendMessage({ type: 'SELECT', tabId: msg.items[1].tabId });
        }
        return;
      }
      show(msg.items, msg.options || {});
    } else if (msg.type === 'HIDE') {
      close();
    }
  });

  function show(items, options) {
    const host = document.createElement('div');
    host.id = '__rts_host';
    host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: auto;';
    const shadow = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);

    const backdrop = document.createElement('div');
    backdrop.className = 'backdrop' + (options.backdropBlur === false ? ' no-blur' : '');
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });

    const row = document.createElement('div');
    row.className = 'row';
    items.forEach((item, idx) => {
      const card = buildCard(item);
      card.addEventListener('click', (e) => {
        e.stopPropagation();
        select(idx);
      });
      card.addEventListener('mouseenter', () => {
        if (!state) return;
        state.index = idx;
        updateSelection();
      });
      row.appendChild(card);
    });
    backdrop.appendChild(row);
    shadow.appendChild(backdrop);

    document.documentElement.appendChild(host);

    state = { items, index: items.length > 1 ? 1 : 0, host, shadow };
    updateSelection();

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);

    try { chrome.runtime.sendMessage({ type: 'OVERLAY_SHOWN' }); } catch {}
  }

  function buildCard(item) {
    const card = document.createElement('div');
    card.className = 'card' + (item.isCurrent ? ' current' : '');

    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    if (item.thumbnail) {
      const img = document.createElement('img');
      img.src = item.thumbnail;
      img.alt = '';
      thumb.appendChild(img);
    } else {
      thumb.classList.add('empty');
    }
    card.appendChild(thumb);

    const meta = document.createElement('div');
    meta.className = 'meta';
    if (item.favIconUrl) {
      const icon = document.createElement('img');
      icon.className = 'favicon';
      icon.src = item.favIconUrl;
      icon.alt = '';
      icon.addEventListener('error', () => icon.remove());
      meta.appendChild(icon);
    }
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = item.title || item.url || '(untitled)';
    meta.appendChild(title);
    card.appendChild(meta);

    return card;
  }

  function updateSelection() {
    if (!state) return;
    const cards = state.shadow.querySelectorAll('.card');
    cards.forEach((c, i) => c.classList.toggle('selected', i === state.index));
  }

  function advance(delta) {
    if (!state) return;
    const n = state.items.length;
    state.index = ((state.index + delta) % n + n) % n;
    updateSelection();
  }

  function onKeyDown(e) {
    if (!state) return;
    switch (e.key) {
      case 'ArrowRight':
        e.preventDefault(); e.stopPropagation();
        advance(1); break;
      case 'ArrowLeft':
        e.preventDefault(); e.stopPropagation();
        advance(-1); break;
      case 'Tab':
        e.preventDefault(); e.stopPropagation();
        advance(e.shiftKey ? -1 : 1); break;
      case 'Enter':
        e.preventDefault(); e.stopPropagation();
        select(state.index); break;
      case 'Escape':
        e.preventDefault(); e.stopPropagation();
        close(); break;
    }
  }

  function onKeyUp(e) {
    if (!state) return;
    if (MODIFIER_KEYS.has(e.key) && modifiersHeld.size === 0) {
      e.preventDefault(); e.stopPropagation();
      select(state.index);
    }
  }

  function onBlur() {
    close();
  }

  function select(idx) {
    if (!state) return;
    const item = state.items[idx];
    chrome.runtime.sendMessage({ type: 'SELECT', tabId: item.tabId });
    close();
  }

  function close() {
    if (!state) return;
    state.host.remove();
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('blur', onBlur);
    state = null;
    try { chrome.runtime.sendMessage({ type: 'OVERLAY_HIDDEN' }); } catch {}
  }

  const CSS = `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    .backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 18, 24, 0.72);
      backdrop-filter: blur(6px);
      -webkit-backdrop-filter: blur(6px);
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif;
      animation: fadeIn 100ms ease-out;
    }
    .backdrop.no-blur {
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
      background: transparent;
    }
    @keyframes fadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    .row {
      display: flex;
      gap: 8px;
      padding: 14px;
      background: rgba(25, 28, 36, 0.92);
      border-radius: 14px;
      box-shadow: 0 24px 80px rgba(0, 0, 0, 0.5);
      max-width: calc(100vw - 24px);
      box-sizing: border-box;
    }
    .card {
      width: 140px;
      flex: 1 1 140px;
      min-width: 0;
      max-width: 140px;
      background: rgba(55, 60, 74, 0.85);
      border-radius: 8px;
      padding: 8px;
      cursor: pointer;
      transition: background 120ms ease, box-shadow 120ms ease;
      border: 2px solid transparent;
      position: relative;
    }
    .card.current::before {
      content: '';
      position: absolute;
      top: 6px;
      right: 6px;
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #4ade80;
      box-shadow: 0 0 6px rgba(74, 222, 128, 0.8);
    }
    .card:hover {
      background: rgba(72, 78, 96, 0.95);
    }
    .card.selected {
      background: #ffffff;
      border-color: #ffffff;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
    }
    .card.selected .title { color: #111827; }
    .thumb {
      width: 100%;
      aspect-ratio: 124 / 78;
      border-radius: 5px;
      overflow: hidden;
      background: #1b1e27;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .thumb img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .thumb.empty::after {
      content: '';
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.08);
    }
    .meta {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 8px;
      color: #e6e8ef;
      font-size: 12px;
      line-height: 1.2;
      height: 16px;
    }
    .favicon {
      width: 14px;
      height: 14px;
      flex-shrink: 0;
    }
    .title {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: #e6e8ef;
      min-width: 0;
      flex: 1;
    }
  `;
})();
