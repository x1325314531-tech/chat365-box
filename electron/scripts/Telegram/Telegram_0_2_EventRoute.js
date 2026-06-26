/**
 * Telegram 路由 / 会话变化中枢。
 */
(() => {
  const ctx = window.__chat365_telegram_ctx;
  if (!ctx) return;
  if (window._state_telegram_?.eventRouteBound) return;
  (window._state_telegram_ = window._state_telegram_ || {}).eventRouteBound = true;

  const EVENT_ROUTE_CHANGE = 'chat365-telegram-route-change';
  const EVENT_CONVERSATION_CHANGE = 'chat365-telegram-conversation-change';
  let lastHref = String(window.location.href || '');
  let lastChatId = String(ctx.getContent_ChatId_CurrentChat?.() || '');

  const emitConversationChange = (source) => {
    const chatId = String(ctx.getContent_ChatId_CurrentChat?.() || '');
    if (chatId === lastChatId) return;
    const previousChatId = lastChatId;
    lastChatId = chatId;
    try {
      window.dispatchEvent(
        new CustomEvent(EVENT_CONVERSATION_CHANGE, {
          detail: { chatId, previousChatId, source: String(source || 'unknown') },
        }),
      );
    } catch (_) {
      window.dispatchEvent(new Event(EVENT_CONVERSATION_CHANGE));
    }
  };

  const emitRouteChange = (source) => {
    const href = String(window.location.href || '');
    const hrefChanged = href !== lastHref;
    const chatId = String(ctx.getContent_ChatId_CurrentChat?.() || '');
    const chatChanged = chatId !== lastChatId;
    if (!hrefChanged && !chatChanged) return;
    const previousHref = lastHref;
    lastHref = href;
    if (hrefChanged) ctx.invalidateTelegramUserIdCache?.();
    if (chatChanged) emitConversationChange(source);
    try {
      window.dispatchEvent(
        new CustomEvent(EVENT_ROUTE_CHANGE, {
          detail: { href, previousHref, chatId, source: String(source || 'unknown') },
        }),
      );
    } catch (_) {
      window.dispatchEvent(new Event(EVENT_ROUTE_CHANGE));
    }
    ctx.emitTelegramUrlToShell?.();
  };

  const installHistoryRouteHook = () => {
    if (window._state_telegram_?.routeHookBound) return;
    (window._state_telegram_ = window._state_telegram_ || {}).routeHookBound = true;
    const rawPushState = history.pushState;
    const rawReplaceState = history.replaceState;
    history.pushState = function chat365TelegramPushState(...args) {
      const ret = rawPushState.apply(this, args);
      emitRouteChange('pushState');
      return ret;
    };
    history.replaceState = function chat365TelegramReplaceState(...args) {
      const ret = rawReplaceState.apply(this, args);
      emitRouteChange('replaceState');
      return ret;
    };
  };

  installHistoryRouteHook();
  window.addEventListener('popstate', () => emitRouteChange('popstate'), { passive: true });
  window.addEventListener('hashchange', () => emitRouteChange('hashchange'), { passive: true });
  window.addEventListener('pageshow', () => emitRouteChange('pageshow'), { passive: true });

  ctx.addEventListenerOnRouteChange = (handler) => {
    if (typeof handler !== 'function') return;
    window.addEventListener(EVENT_ROUTE_CHANGE, handler, { passive: true });
  };
  ctx.addEventListenerOnConversationChange = (handler) => {
    if (typeof handler !== 'function') return;
    window.addEventListener(EVENT_CONVERSATION_CHANGE, handler, { passive: true });
  };
  ctx.notifyRouteMaybeChanged = (source) => emitRouteChange(source || 'manual');
  ctx.getRouteHref = () => lastHref;

  const pollChatId = () => {
    const next = String(ctx.getContent_ChatId_CurrentChat?.() || '');
    if (next !== lastChatId) emitRouteChange('poll');
  };
  const pollTimer = window.setInterval(pollChatId, 2500);
  window.addEventListener('pagehide', () => window.clearInterval(pollTimer), { once: true });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => ctx.emitTelegramUrlToShell?.(), { once: true });
  } else {
    ctx.emitTelegramUrlToShell?.();
  }
})();
