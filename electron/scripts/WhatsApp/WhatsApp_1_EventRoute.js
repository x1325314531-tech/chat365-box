/**
 * WhatsApp 路由 / 会话变化中枢。
 * WhatsApp Web 多数聊天切换不会改 URL，因此同时把列表点击与 conversation header 变化纳入通知。
 */
(() => {
  const ctx = window.__chat365_wa_ctx;
  if (!ctx) return;
  if (window._state_wa_?.eventRouteBound) return;
  (window._state_wa_ = window._state_wa_ || {}).eventRouteBound = true;

  const EVENT_ROUTE_CHANGE = 'chat365-whatsapp-route-change';
  let lastKey = `${window.location.href || ''}|${ctx.getContent_ChatId_CurrentChat?.() || ''}`;

  const emitRouteChange = (source) => {
    const href = String(window.location.href || '');
    const chatId = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
    const key = `${href}|${chatId}`;
    if (key === lastKey) return;
    const previousKey = lastKey;
    lastKey = key;
    try {
      window.dispatchEvent(
        new CustomEvent(EVENT_ROUTE_CHANGE, {
          detail: { href, chatId, previousKey, source: String(source || 'unknown') },
        }),
      );
    } catch (_) {
      window.dispatchEvent(new Event(EVENT_ROUTE_CHANGE));
    }
    ctx.emitWhatsAppUrlToShell?.();
  };

  const installHistoryRouteHook = () => {
    if (window._state_wa_?.routeHookBound) return;
    (window._state_wa_ = window._state_wa_ || {}).routeHookBound = true;
    const rawPushState = history.pushState;
    const rawReplaceState = history.replaceState;
    history.pushState = function chat365WaPatchedPushState(...args) {
      const ret = rawPushState.apply(this, args);
      window.setTimeout(() => emitRouteChange('pushState'), 50);
      return ret;
    };
    history.replaceState = function chat365WaPatchedReplaceState(...args) {
      const ret = rawReplaceState.apply(this, args);
      window.setTimeout(() => emitRouteChange('replaceState'), 50);
      return ret;
    };
  };

  installHistoryRouteHook();
  window.addEventListener('popstate', () => emitRouteChange('popstate'), { passive: true });
  window.addEventListener('hashchange', () => emitRouteChange('hashchange'), { passive: true });
  window.addEventListener('pageshow', () => emitRouteChange('pageshow'), { passive: true });
  document.addEventListener(
    'click',
    (event) => {
      const item = event.target?.closest?.('[data-testid^="list-item-"]');
      if (!item) return;
      window.setTimeout(() => emitRouteChange('chat-list-click'), 120);
      window.setTimeout(() => emitRouteChange('chat-list-click-delayed'), 600);
    },
    true,
  );

  const observeHeader = () => {
    const header = document.querySelector('[data-testid="conversation-header"]'); 
    if (!header) {
      window.setTimeout(observeHeader, 1000);
      return;
    }
    const observer = new MutationObserver(() => emitRouteChange('conversation-header'));
    observer.observe(header, { childList: true, subtree: false, characterData: false, attributes: false });
  };
  observeHeader();

  ctx.addEventListenerOnRouteChange = (handler) => {
    if (typeof handler !== 'function') return;
    window.addEventListener(EVENT_ROUTE_CHANGE, handler, { passive: true });
  };

  ctx.notifyRouteMaybeChanged = (source) => emitRouteChange(source || 'manual');
  ctx.getRouteHref = () => lastKey;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => ctx.emitWhatsAppUrlToShell?.(), { once: true });
  } else {
    ctx.emitWhatsAppUrlToShell?.();
  }
})();
