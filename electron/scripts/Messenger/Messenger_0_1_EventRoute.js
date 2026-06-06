/**
 * 路由 / 会话 URL 变化中枢（无业务逻辑）。
 *
 * URL 变化来源（5 种）：监听 popstate、hashchange、pageshow；
 * 劫持 history.pushState / history.replaceState。
 * 仅当 location.href 与上次不同时，派发 CustomEvent「chat365-messenger-route-change」
 *（detail: href、previousHref、source）。
 *
 * ctx 对外 API：
 * - addEventListenerOnRouteChange(handler) — 订阅 chat365-messenger-route-change
 * - notifyRouteMaybeChanged(source) — 手动检查；href 未变则不派发
 * - getRouteHref() — 当前记录的 href
 *
 * 注入顺序：Messenger_0_Bootstrap（ctx）→ 本文件 → Messenger_1_Bootstrap（DOM/API）→ 其它分片。
 * 依赖 Messenger_0_Bootstrap 已创建 __chat365_messenger_ctx。
 *
 * 本页未统一封装（由各分片自行处理）：visibilitychange、resize、scroll、load、MutationObserver、DOM 点击/输入等。
 */
(() => {
  const ctx = window.__chat365_messenger_ctx;
  if (!ctx) return;
  if (window._state_messenger_?.eventRouteBound) return;//分片执行标记，避免重复注入！！
  (window._state_messenger_ = window._state_messenger_ || {}).eventRouteBound = true;//分片执行标记，避免重复注入！！！！

  const EVENT_ROUTE_CHANGE = 'chat365-messenger-route-change';
  let lastHref = String(window.location.href || ''); 
  const emitRouteChange = (source) => {
    const href = String(window.location.href || '');
    if (href === lastHref) return;//通过记录上一次地址，相同 URL 直接拦截，杜绝重复调用。
    const previousHref = lastHref;
    lastHref = href;
    try {
      console.log("chat365-messenger-route-change事件:",previousHref,href);
      window.dispatchEvent(
        new CustomEvent(EVENT_ROUTE_CHANGE, {
          detail: {
            href,
            previousHref,
            source: String(source || 'unknown'),
          },
        })
      );
    } catch (_) {
      window.dispatchEvent(new Event(EVENT_ROUTE_CHANGE));
    }
  };

  /** 与 Messenger_3 msgTranslateRouteHookBound 共用，避免重复包装 History */
  const installHistoryRouteHook = () => {
    if (window._state_messenger_?.msgTranslateRouteHookBound) return;
    (window._state_messenger_ = window._state_messenger_ || {}).msgTranslateRouteHookBound = true;

    const rawPushState = history.pushState;
    const rawReplaceState = history.replaceState;

    history.pushState = function chat365PatchedPushState(...args) {
      const ret = rawPushState.apply(this, args);
      emitRouteChange('pushState');
      return ret;
    };
    history.pushState.__chat365MessengerRouteHub = true;

    history.replaceState = function chat365PatchedReplaceState(...args) {
      const ret = rawReplaceState.apply(this, args);
      emitRouteChange('replaceState');
      return ret;
    };
    history.replaceState.__chat365MessengerRouteHub = true;
  };

  installHistoryRouteHook();

  window.addEventListener('popstate', () => emitRouteChange('popstate'), { passive: true });
  window.addEventListener('hashchange', () => emitRouteChange('hashchange'), { passive: true });
  window.addEventListener('pageshow', () => emitRouteChange('pageshow'), { passive: true });

  // // 当页面从不可见切回可见时，触发一次路由变化事件（用于重新布局/重新注入场景）====>未测试？？？
  // let lastVisibilityHidden = !!document.hidden;
  // document.addEventListener(
  //   'visibilitychange',
  //   () => {
  //     console.log("----visibilitychange-visible----------",document.hidden);
  //     const nowHidden = !!document.hidden;
  //     if (lastVisibilityHidden && !nowHidden) emitRouteChange('visibilitychange-visible');
  //     lastVisibilityHidden = nowHidden;
  //   },
  //   { passive: true },
  // );

  /**
   * 订阅路由变化（等同监听 chat365-messenger-route-change）。
   * @param {(ev: Event) => void} handler
   */
  ctx.addEventListenerOnRouteChange = (handler) => {
    if (typeof handler !== 'function') return;
    window.addEventListener(EVENT_ROUTE_CHANGE, handler, { passive: true });
  };

  /** 主动触发一次路由检查（href 未变则不会派发） */
  ctx.notifyRouteMaybeChanged = (source) => {
    emitRouteChange(source || 'manual');
  };

  ctx.getRouteHref = () => lastHref;
})(); 