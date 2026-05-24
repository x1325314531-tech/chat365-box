/**
 * X 路由 / 会话 URL 变化中枢。
 * 派发 chat365-x-route-change，并通知外壳刷新 chatId / sessionKey。
 */
(() => {
  const ctx = window.__chat365_x_ctx;
  if (!ctx) return;
  if (window._state_x_?.eventRouteBound) return;
  (window._state_x_ = window._state_x_ || {}).eventRouteBound = true;

  const EVENT_ROUTE_CHANGE = 'chat365-x-route-change';
  let lastHref = String(window.location.href || '');

  const emitRouteChange = (source) => {
    const href = String(window.location.href || '');
    if (href === lastHref) return;
    const previousHref = lastHref;
    lastHref = href;
    try {
      window.dispatchEvent(
        new CustomEvent(EVENT_ROUTE_CHANGE, {
          detail: { href, previousHref, source: String(source || 'unknown') },
        }),
      );
    } catch (_) {
      window.dispatchEvent(new Event(EVENT_ROUTE_CHANGE));
    }
    ctx.emitXUrlToShell?.();
  };

  const installHistoryRouteHook = () => {
    if (window._state_x_?.routeHookBound) return;
    (window._state_x_ = window._state_x_ || {}).routeHookBound = true;

    const rawPushState = history.pushState;
    const rawReplaceState = history.replaceState;

    history.pushState = function chat365XPatchedPushState(...args) {
      const ret = rawPushState.apply(this, args);
      emitRouteChange('pushState');
      return ret;
    };

    history.replaceState = function chat365XPatchedReplaceState(...args) {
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

  ctx.notifyRouteMaybeChanged = (source) => emitRouteChange(source || 'manual');
  ctx.getRouteHref = () => lastHref;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => ctx.emitXUrlToShell?.(), { once: true });
  } else {
    ctx.emitXUrlToShell?.();
  }
})();
