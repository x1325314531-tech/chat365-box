/**
 * Zalo route/conversation change bridge.
 */
(() => {
  const ctx = window.__chat365_zalo_ctx;
  if (!ctx?.ipc) return;
  if (window._state_zalo_?.eventRouteBound) return;
  (window._state_zalo_ = window._state_zalo_ || {}).eventRouteBound = true;

  const EVENT_ROUTE_CHANGE = 'chat365-zalo-route-change';
  const EVENT_CONVERSATION_CHANGE = 'chat365-zalo-conversation-change';
  let lastHref = String(window.location.href || '');
  let lastSessionKey = '';

  const emitRouteChange = (source) => {
    const href = String(window.location.href || '');
    if (href === lastHref) return;
    const previousHref = lastHref;
    lastHref = href;
    try {
      window.dispatchEvent(new CustomEvent(EVENT_ROUTE_CHANGE, { detail: { href, previousHref, source } }));
    } catch (_) {
      window.dispatchEvent(new Event(EVENT_ROUTE_CHANGE));
    }
    ctx.emitZaloUrlToShell?.();
  };

  const emitConversationChangeIfNeeded = () => {
    const sessionKey = String(ctx.buildZaloTranslateSessionKey?.() || '').trim();
    if (sessionKey === lastSessionKey) return;
    const previousSessionKey = lastSessionKey;
    lastSessionKey = sessionKey;
    ctx.emitZaloUrlToShell?.();
    ctx.hideNormalAndAiPolishTranslate?.();
    ctx.applyDefaultFyTypeFromPlatform?.().catch(() => {});
    try {
      window.dispatchEvent(
        new CustomEvent(EVENT_CONVERSATION_CHANGE, {
          detail: { sessionKey, previousSessionKey },
        }),
      );
    } catch (_) {
      window.dispatchEvent(new Event(EVENT_CONVERSATION_CHANGE));
    }
  };

  if (!window._state_zalo_?.routeHookBound) {
    window._state_zalo_.routeHookBound = true;
    const rawPushState = history.pushState;
    const rawReplaceState = history.replaceState;
    history.pushState = function chat365ZaloPatchedPushState(...args) {
      const ret = rawPushState.apply(this, args);
      emitRouteChange('pushState');
      return ret;
    };
    history.replaceState = function chat365ZaloPatchedReplaceState(...args) {
      const ret = rawReplaceState.apply(this, args);
      emitRouteChange('replaceState');
      return ret;
    };
  }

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

  let convTimer = 0;
  const scheduleConversationSync = () => {
    if (convTimer) window.clearTimeout(convTimer);
    convTimer = window.setTimeout(() => {
      convTimer = 0;
      emitConversationChangeIfNeeded();
    }, 350);
  };

  const obs = new MutationObserver(scheduleConversationSync);
  const startObserve = () => {
    if (!document.body) {
      window.setTimeout(startObserve, 500);
      return;
    }
    obs.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['anim-data-id', 'class', 'data-qid'],
    });
    scheduleConversationSync();
  };
  startObserve();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => ctx.emitZaloUrlToShell?.(), { once: true });
  } else {
    ctx.emitZaloUrlToShell?.();
  }
})();
