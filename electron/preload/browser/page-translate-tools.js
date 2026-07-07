'use strict';

function createBrowserPageTranslateTools(deps = {}) {
  const {
    ipcRenderer,
    window,
    document,
    showNotification,
    browserCtrIpc,
    chat365CardId,
    fetchBrowserSettings,
    isTextTranslateEnabled,
    isImageTranslateEnabled,
  } = deps;

  const state = {
    popover: null,
    selectionActions: null,
    imageButton: null,
    outerScrollBaseline: null,
    floatsDismissedByScroll: false,
    dismissedSelectionText: '',
    hoverCache: new Map(),
    initialized: false,
  };

  const SCROLL_HIDE_THRESHOLD_PX = 50;

  const cleanText = (value) =>
    String(value || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const escapeHtml = (value) =>
    String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const isEditable = (el) => {
    const node = el?.nodeType === 1 ? el : el?.parentElement;
    return !!node?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"]');
  };

  const isSkipNode = (node) => {
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    if (!el) return true;
    return !!el.closest('script, style, noscript, svg, canvas, video, audio, code, pre, [data-chat365-browser-ui="1"]');
  };

  const isVisible = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity || 1) !== 0;
  };

  const ensureStyle = () => {
    if (document.getElementById('__chat365_browser_style__')) return;
    const root = document.documentElement || document.head || document.body;
    if (!root) return;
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
    root.appendChild(style);
  };

  const removeNode = (node) => {
    try {
      node?.parentNode?.removeChild(node);
    } catch (_) {}
  };

  const getOuterScroll = () => {
    const el = document.scrollingElement || document.documentElement;
    return { x: el.scrollLeft | 0, y: el.scrollTop | 0 };
  };

  const hasTranslateFloat = () =>
    !!(state.popover?.isConnected || state.selectionActions?.isConnected || state.imageButton?.isConnected);

  const markTranslateFloatVisible = () => {
    if (!state.outerScrollBaseline) {
      state.outerScrollBaseline = getOuterScroll();
    }
  };

  const hideAllTranslateFloats = () => {
    removeNode(state.popover);
    state.popover = null;
    removeNode(state.selectionActions);
    state.selectionActions = null;
    removeNode(state.imageButton);
    state.imageButton = null;
    state.outerScrollBaseline = null;
    state.floatsDismissedByScroll = true;
    try {
      document.dispatchEvent(new window.CustomEvent('chat365-browser-hide-floats', { bubbles: true }));
    } catch (_) {}
  };

  const clearScrollDismiss = () => {
    state.floatsDismissedByScroll = false;
    state.dismissedSelectionText = '';
  };

  const isFloatsDismissedByScroll = () => !!state.floatsDismissedByScroll;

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
    if (moved >= SCROLL_HIDE_THRESHOLD_PX) hideAllTranslateFloats();
  };

  const showPopover = ({ x, y, html, text, timeout = 0 }) => {
    ensureStyle();
    removeNode(state.popover);
    const pop = document.createElement('div');
    pop.className = 'chat365-browser-pop';
    pop.setAttribute('data-chat365-browser-ui', '1');
    pop.innerHTML = html || escapeHtml(text || '');
    document.body.appendChild(pop);
    const rect = pop.getBoundingClientRect();
    const left = Math.max(8, Math.min(Number(x) || 8, window.innerWidth - rect.width - 8));
    const top = Math.max(8, Math.min(Number(y) || 8, window.innerHeight - rect.height - 8));
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    state.popover = pop;
    markTranslateFloatVisible();
    if (timeout > 0) {
      window.setTimeout(() => removeNode(pop), timeout);
    }
    return pop;
  };

  const getElementText = (el) => cleanText(el?.innerText || el?.textContent || '');
  const notify = (message, type = 'is-info') => {
    try {
      showNotification({ message, type, duration: 1800 });
    } catch (_) {}
  };

  const invokeBrowserCtr = (method, payload = {}) =>
    ipcRenderer.invoke(`${browserCtrIpc}.${method}`, {
      ...(payload && typeof payload === 'object' ? payload : {}),
      cardId: chat365CardId,
      platform: 'Browser',
      pageUrl: window.location.href,
      pageTitle: document.title || '',
    });

  const translateText = (content, extra = {}) =>
    invokeBrowserCtr('translateText', { content, ...extra });

  const init = () => {
    if (state.initialized) return;
    state.initialized = true;
    window.addEventListener('scroll', checkOuterScrollHide, { passive: true });
    try {
      (document.scrollingElement || document.documentElement)
        ?.addEventListener('scroll', checkOuterScrollHide, { passive: true });
    } catch (_) {}
  };

  const destroy = () => {
    if (!state.initialized) return;
    state.initialized = false;
    window.removeEventListener('scroll', checkOuterScrollHide, { passive: true });
    try {
      (document.scrollingElement || document.documentElement)
        ?.removeEventListener('scroll', checkOuterScrollHide, { passive: true });
    } catch (_) {}
    hideAllTranslateFloats();
  };

  return {
    state,
    init,
    destroy,
    cleanText,
    escapeHtml,
    isEditable,
    isSkipNode,
    isVisible,
    ensureStyle,
    removeNode,
    showPopover,
    getElementText,
    notify,
    invokeBrowserCtr,
    translateText,
    fetchBrowserSettings,
    isTextTranslateEnabled,
    isImageTranslateEnabled,
    markTranslateFloatVisible,
    hideAllTranslateFloats,
    clearScrollDismiss,
    isFloatsDismissedByScroll,
  };
}

module.exports = {
  createBrowserPageTranslateTools,
};
