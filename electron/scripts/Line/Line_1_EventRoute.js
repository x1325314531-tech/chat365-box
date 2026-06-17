/**
 * Line route/conversation change bridge.
 */
(() => {
  const ctx = window.__chat365_line_ctx;
  if (!ctx?.ipc) return;
  if (window._state_line_?.eventRouteBound) return;
  (window._state_line_ = window._state_line_ || {}).eventRouteBound = true;

  const EVENT_ROUTE_CHANGE = 'chat365-line-route-change';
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
    ctx.emitLineUrlToShell?.();
  };

  const emitConversationChangeIfNeeded = () => {
    const sessionKey = String(ctx.buildLineTranslateSessionKey?.() || '').trim();
    if (sessionKey === lastSessionKey) return;
    lastSessionKey = sessionKey;
    ctx.emitLineUrlToShell?.();
    ctx.hideNormalAndAiPolishTranslate?.();
    ctx.applyDefaultFyTypeFromPlatform?.().catch(() => {});
  };

  if (!window._state_line_?.routeHookBound) {
    window._state_line_.routeHookBound = true;
    const rawPushState = history.pushState;
    const rawReplaceState = history.replaceState;
    history.pushState = function chat365LinePatchedPushState(...args) {
      const ret = rawPushState.apply(this, args);
      emitRouteChange('pushState');
      return ret;
    };
    history.replaceState = function chat365LinePatchedReplaceState(...args) {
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
      attributeFilter: ['aria-selected', 'data-chat-mid', 'data-mid'],
    });
    scheduleConversationSync();
  };
  startObserve();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => ctx.emitLineUrlToShell?.(), { once: true });
  } else {
    ctx.emitLineUrlToShell?.();
  }
})();
