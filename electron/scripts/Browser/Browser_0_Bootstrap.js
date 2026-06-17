(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  if (window.__chat365_browser_ctx?.ready) return;

  const ipc = window.electronAPI.ipcRenderer;
  const state = (window.__chat365_browser_state = window.__chat365_browser_state || {});
  const ctx = (window.__chat365_browser_ctx = window.__chat365_browser_ctx || {});
  ctx.ready = true;
  ctx.ipc = ipc;
  ctx.cardId = String(window.electronAPI?.cardId || '').trim();
  ctx.platform = 'Browser';
  const BROWSER_CTR_IPC = 'controller.browserCtr';
  ctx.invokeBrowserCtr = (method, payload = {}) =>
    ipc.invoke(`${BROWSER_CTR_IPC}.${method}`, {
      ...(payload && typeof payload === 'object' ? payload : {}),
      cardId: ctx.cardId,
      platform: 'Browser',
      pageUrl: window.location.href,
      pageTitle: document.title || '',
    });
  ctx.invoke = (channel, payload = {}) =>
    ipc.invoke(channel, {
      ...(payload && typeof payload === 'object' ? payload : {}),
      cardId: ctx.cardId,
      platform: 'Browser',
      pageUrl: window.location.href,
      pageTitle: document.title || '',
    });
  ctx.translateText = (content, extra = {}) =>
    ctx.invokeBrowserCtr('translateText', { content, ...extra });
  ctx.notify = (message, type = 'is-info') => {
    try {
      window.electronAPI.showNotification({ message, type, duration: 1800 });
    } catch (_) {}
  };
  ctx.cleanText = (value) =>
    String(value || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  ctx.escapeHtml = (value) =>
    String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  ctx.isEditable = (el) => {
    const node = el?.nodeType === 1 ? el : el?.parentElement;
    return !!node?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"]');
  };
  ctx.isSkipNode = (node) => {
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    if (!el) return true;
    return !!el.closest('script, style, noscript, svg, canvas, video, audio, code, pre, [data-chat365-browser-ui="1"]');
  };
  ctx.isVisible = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity || 1) !== 0;
  };
  ctx.ensureStyle = () => {
    if (document.getElementById('__chat365_browser_style__')) return;
    const style = document.createElement('style');
    style.id = '__chat365_browser_style__';
    style.setAttribute('data-chat365-browser-ui', '1');
    style.textContent = `
      .chat365-browser-pop{position:fixed;z-index:2147483646;max-width:min(420px,calc(100vw - 24px));padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.98);color:#202124;box-shadow:0 10px 32px rgba(0,0,0,.22);border:1px solid rgba(0,0,0,.08);font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;word-break:break-word}
      .chat365-browser-actions{position:fixed;z-index:2147483646;display:flex;gap:8px;padding:7px 9px;border-radius:10px;background:#fff;box-shadow:0 6px 20px rgba(0,0,0,.16);border:1px solid rgba(0,0,0,.08);font:13px -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}
      .chat365-browser-btn{border:0;border-radius:8px;background:#5b6ef5;color:#fff;padding:6px 10px;cursor:pointer;font-weight:600}
      .chat365-browser-btn.secondary{background:#f2f3f5;color:#333}
      .chat365-browser-img-btn{position:fixed;z-index:2147483645;border:0;border-radius:12px;background:#5b6ef5;color:#fff;padding:5px 9px;font:12px -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;box-shadow:0 5px 16px rgba(0,0,0,.22);cursor:pointer}
      .chat365-browser-input-switch{position:fixed;z-index:2147483645;display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:10px;background:#fff;box-shadow:0 6px 20px rgba(0,0,0,.16);border:1px solid rgba(0,0,0,.08);font:12px -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}
      .chat365-browser-input-switch select{border:1px solid #dcdfe6;border-radius:7px;padding:3px 5px;background:#fff}
    `;
    document.documentElement.appendChild(style);
  };
  ctx.removeNode = (node) => {
    try { node?.parentNode?.removeChild(node); } catch (_) {}
  };

  const SCROLL_HIDE_THRESHOLD_PX = 50;

  const getOuterScroll = () => {
    const el = document.scrollingElement || document.documentElement;
    return { x: el.scrollLeft | 0, y: el.scrollTop | 0 };
  };

  const hasTranslateFloat = () =>
    !!(state.popover?.isConnected || state.selectionActions?.isConnected || state.imageButton?.isConnected);

  ctx.markTranslateFloatVisible = () => {
    if (!state.outerScrollBaseline) {
      state.outerScrollBaseline = getOuterScroll();
    }
  };

  ctx.hideAllTranslateFloats = () => {
    ctx.removeNode(state.popover);
    state.popover = null;
    ctx.removeNode(state.selectionActions);
    state.selectionActions = null;
    ctx.removeNode(state.imageButton);
    state.imageButton = null;
    state.outerScrollBaseline = null;
    state.floatsDismissedByScroll = true;
    try {
      document.dispatchEvent(new CustomEvent('chat365-browser-hide-floats', { bubbles: true }));
    } catch (_) {}
  };

  ctx.clearScrollDismiss = () => {
    state.floatsDismissedByScroll = false;
    state.dismissedSelectionText = '';
  };

  ctx.isFloatsDismissedByScroll = () => !!state.floatsDismissedByScroll;

  const checkOuterScrollHide = () => {
    if (!hasTranslateFloat()) {
      state.outerScrollBaseline = null;
      return;
    }
    if (!state.outerScrollBaseline) {
      state.outerScrollBaseline = getOuterScroll();
      return;
    }
    const pos = getOuterScroll();
    const base = state.outerScrollBaseline;
    const moved = Math.max(Math.abs(pos.x - base.x), Math.abs(pos.y - base.y));
    if (moved >= SCROLL_HIDE_THRESHOLD_PX) ctx.hideAllTranslateFloats();
  };

  window.addEventListener('scroll', checkOuterScrollHide, { passive: true });
  try {
    (document.scrollingElement || document.documentElement)
      ?.addEventListener('scroll', checkOuterScrollHide, { passive: true });
  } catch (_) {}

  ctx.showPopover = ({ x, y, html, text, timeout = 0 }) => {
    ctx.ensureStyle();
    ctx.removeNode(state.popover);
    const pop = document.createElement('div');
    pop.className = 'chat365-browser-pop';
    pop.setAttribute('data-chat365-browser-ui', '1');
    pop.innerHTML = html || ctx.escapeHtml(text || '');
    document.body.appendChild(pop);
    const rect = pop.getBoundingClientRect();
    const left = Math.max(8, Math.min(Number(x) || 8, window.innerWidth - rect.width - 8));
    const top = Math.max(8, Math.min(Number(y) || 8, window.innerHeight - rect.height - 8));
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    state.popover = pop;
    ctx.markTranslateFloatVisible();
    if (timeout > 0) window.setTimeout(() => ctx.removeNode(pop), timeout);
    return pop;
  };
  ctx.getElementText = (el) => ctx.cleanText(el?.innerText || el?.textContent || '');
  ctx.getEditableText = (el) => ctx.cleanText(el?.value ?? el?.innerText ?? el?.textContent ?? '');
  ctx.setEditableText = (el, text) => {
    if (!el) return false;
    const value = String(text || '');
    const dispatchEditEvents = () => {
      try {
        el.dispatchEvent(new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          data: value,
          inputType: 'insertText',
        }));
      } catch (_) {}
      try {
        el.dispatchEvent(new InputEvent('input', {
          bubbles: true,
          data: value,
          inputType: 'insertText',
        }));
      } catch (_) {
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const setNativeValue = () => {
      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : el instanceof HTMLInputElement
            ? HTMLInputElement.prototype
            : null;
      const protoSetter = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : null;
      const ownSetter = Object.getOwnPropertyDescriptor(el, 'value')?.set;
      if (protoSetter && ownSetter !== protoSetter) protoSetter.call(el, value);
      else if (ownSetter) ownSetter.call(el, value);
      else el.value = value;
    };
    const writeOnce = () => {
      if ('value' in el) {
        setNativeValue();
        dispatchEditEvents();
        return true;
      }
      el.focus?.();
      try {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(el);
        selection?.removeAllRanges();
        selection?.addRange(range);
      } catch (_) {}
      let inserted = false;
      try {
        inserted = document.execCommand('insertText', false, value);
      } catch (_) {}
      if (!inserted || ctx.getEditableText(el) !== ctx.cleanText(value)) {
        el.textContent = value;
      }
      dispatchEditEvents();
      return true;
    };
    writeOnce();
    [60, 180, 360].forEach((delay) => {
      window.setTimeout(() => {
        if (!el.isConnected) return;
        if (ctx.getEditableText(el) !== ctx.cleanText(value)) writeOnce();
      }, delay);
    });
    return true;
  };

  ctx.ensureStyle();

  let browserSettingsCache = null;
  ctx.fetchBrowserSettings = async (force = false) => {
    if (!force && browserSettingsCache) return browserSettingsCache;
    try {
      const res = await ctx.invokeBrowserCtr('getTranslateSettings', { force: !!force });
      browserSettingsCache = res?.data && typeof res.data === 'object' ? res.data : null;
    } catch (_) {
      browserSettingsCache = null;
    }
    return browserSettingsCache;
  };
  ctx.getBrowserSettingsSync = () => browserSettingsCache;
  ctx.isInputTranslateEnabled = () => browserSettingsCache?.featureToggles?.enableInputTranslate !== false;
  ctx.isTextTranslateEnabled = () => browserSettingsCache?.featureToggles?.enableTextTranslate !== false;
  ctx.isImageTranslateEnabled = () => browserSettingsCache?.featureToggles?.enableImageTranslate !== false;
  ctx.invalidateBrowserSettings = () => {
    browserSettingsCache = null;
  };
  ctx.ipc.on('translate-config-updated', (_event, payload) => {
    if (String(payload?.platform || '').toLowerCase() !== 'browser') return;
    ctx.invalidateBrowserSettings();
    ctx.fetchBrowserSettings(true).catch(() => {});
  });
  ctx.fetchBrowserSettings().catch(() => {});
})();
