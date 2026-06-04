/**
 * TikTok 路由 / 会话变化中枢（对齐 FaceBook_0_1_EventRoute：仅 href 变化才派发路由事件）。
 * 会话切换（同 URL 下换聊天）单独 debounce 监听，避免消息列表 DOM 变更引发风暴。
 */
(() => {
  const ctx = window.__chat365_tiktok_ctx;
  if (!ctx) return;
  if (window._state_tiktok_?.eventRouteBound) return;
  (window._state_tiktok_ = window._state_tiktok_ || {}).eventRouteBound = true;

  const EVENT_ROUTE_CHANGE = 'chat365-tiktok-route-change';
  let lastHref = String(window.location.href || '');
  let lastConversationId = '';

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
  };

  const emitConversationChangeIfNeeded = () => {
    const cid = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
    if (cid === lastConversationId) return;
    lastConversationId = cid;
    ctx.emitTikTokUrlToShell?.();
    try {
      ctx.hideNormalAndAiPolishTranslate?.();
    } catch (_) {}
    try {
      ctx.applyDefaultFyTypeFromPlatform?.().catch(() => {});
    } catch (_) {}
  };

  const installHistoryRouteHook = () => {
    if (window._state_tiktok_?.routeHookBound) return;
    (window._state_tiktok_ = window._state_tiktok_ || {}).routeHookBound = true;
    const rawPushState = history.pushState;
    const rawReplaceState = history.replaceState;
    history.pushState = function chat365TkPatchedPushState(...args) {
      const ret = rawPushState.apply(this, args);
      emitRouteChange('pushState');
      return ret;
    };
    history.replaceState = function chat365TkPatchedReplaceState(...args) {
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

  /** 仅监听左侧会话列表 aria-selected 变化（同 URL 切会话），debounce 避免干扰聊天区 DOM */
  let convTimer = 0;
  const scheduleConversationSync = () => {
    if (convTimer) window.clearTimeout(convTimer);
    convTimer = window.setTimeout(() => {
      convTimer = 0;
      emitConversationChangeIfNeeded();
    }, 300);
  };

  const bindConversationListWatcher = () => {
    const tryBind = () => {
      const wrap = ctx.getElement_FriendListWrap?.();
      if (!wrap) {
        window.setTimeout(tryBind, 1000);
        return;
      }
      const obs = new MutationObserver((mutations) => {
        let hit = false;
        for (const m of mutations) {
          if (m.type === 'attributes' && m.attributeName === 'aria-selected') {
            hit = true;
            break;
          }
          const t = m.target instanceof Element ? m.target : null;
          if (t?.closest?.('[data-e2e="dm-new-conversation-item"]')) {
            hit = true;
            break;
          }
        }
        if (hit) scheduleConversationSync();
      });
      obs.observe(wrap, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['aria-selected'],
      });
      scheduleConversationSync();
    };
    tryBind();
  };
  bindConversationListWatcher();

  ctx.addEventListenerOnRouteChange?.(emitConversationChangeIfNeeded);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => ctx.emitTikTokUrlToShell?.(), { once: true });
  } else {
    ctx.emitTikTokUrlToShell?.();
  }
})();
