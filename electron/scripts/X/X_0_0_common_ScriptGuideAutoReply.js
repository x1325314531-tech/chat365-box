(() => {
  /**
   * 通用人设话术（单文件注入）。
   * 【重】自动回复监控：各平台 X_6 / Zalo_6 绑定 adapter → __chat365_createScriptGuideAutoReply
   * 【轻】全页遮罩：各平台 ServiceBind → Chat365ScriptGuideLoadingOverlay.bind(ctx)
   */

  /* ---------- 自动回复监控（核心） ---------- */
  const createScriptGuideAutoReply = (adapter = {}, options = {}) => {
    const platform = String(options.platform || adapter.platform || '').trim();
    const logPrefix = `[${platform || 'Platform'}_ScriptGuide]`;
    const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
    const unreadDedupeMs = Math.max(1000, Number(options.unreadDedupeMs) || 60 * 1000);
    const unreadIntervalMs = Math.max(500, Number(options.unreadIntervalMs) || 3000);
    const currentIntervalMs = Math.max(500, Number(options.currentIntervalMs) || 1200);
    const processedUnreadConversationIds = new Map();
    let unreadRunning = false;
    let unreadTimer = null;
    let currentTimer = null;
    let started = false;
    let currentState = { conversationId: '', historySignature: '' };

    const safeString = (value) => String(value == null ? '' : value).trim();
    const safeCall = (name, ...args) => {
      try {
        return typeof adapter[name] === 'function' ? adapter[name](...args) : undefined;
      } catch (error) {
        console.warn(`${logPrefix} ${name} failed:`, error);
        return undefined;
      }
    };

    const waitUntil = async (predicate, { timeoutMs = 8000, intervalMs = 150 } = {}) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        try {
          const result = await predicate();
          if (result) return result;
        } catch (_) {}
        await delay(intervalMs);
      }
      return null;
    };

    const getHistory = () => {
      const list = safeCall('getHistory');
      return Array.isArray(list)
        ? list
          .map((item) => ({
            type: item?.type === 'assistant' ? 'assistant' : item?.type === 'user' ? 'user' : '',
            content: safeString(item?.content),
          }))
          .filter((item) => item.type && item.content)
        : [];
    };

    const getHistorySignature = (history) => {
      try {
        return JSON.stringify(history);
      } catch (_) {
        return '';
      }
    };

    const emitAutoReply = (conversationId, history, source) => {
      const payload = {
        action: 'persona-auto-reply-unread',
        source,
        platform,
        chatId: conversationId,
        conversationId,
        userId: safeString(safeCall('getUserId')),
        friendId: safeString(safeCall('getFriendId')),
        friendName: safeString(safeCall('getFriendName')),
        history,
      };
      safeCall('emit', payload);
    };

    const emitAgentMessage = (conversationId, history, source) => {
      const payload = {
        action: 'persona-auto-reply-agent-message',
        source,
        platform,
        chatId: conversationId,
        conversationId,
        userId: safeString(safeCall('getUserId')),
        friendId: safeString(safeCall('getFriendId')),
        friendName: safeString(safeCall('getFriendName')),
        history,
      };
      safeCall('emit', payload);
    };

    const processCurrentConversation = async () => {
      const conversationId = safeString(safeCall('getCurrentConversationId'));
      if (!conversationId) {
        currentState = { conversationId: '', historySignature: '' };
        return;
      }
      const history = getHistory();
      const signature = getHistorySignature(history);
      if (currentState.conversationId !== conversationId) {
        currentState = { conversationId, historySignature: signature };
        return;
      }
      if (!history.length || !signature || currentState.historySignature === signature) return;
      currentState.historySignature = signature;
      const latest = history[history.length - 1];
      if (!latest.content) return;
      if (latest.type === 'user') {
        emitAutoReply(conversationId, history, 'current-chat-incoming');
      } else if (latest.type === 'assistant') {
        emitAgentMessage(conversationId, history, 'current-chat-agent-message');
      }
    };

    const pruneUnreadDedupe = () => {
      const now = Date.now();
      processedUnreadConversationIds.forEach((time, conversationId) => {
        if (now - time > unreadDedupeMs) processedUnreadConversationIds.delete(conversationId);
      });
    };

    const processOneUnreadConversation = async () => {
      if (unreadRunning) return;
      pruneUnreadDedupe();
      const items = safeCall('getUnreadItems');
      const target = (Array.isArray(items) ? items : []).find((item) => {
        const conversationId = safeString(safeCall('getConversationIdByItem', item));
        return conversationId && !processedUnreadConversationIds.has(conversationId);
      });
      if (!target) return;

      const conversationId = safeString(safeCall('getConversationIdByItem', target));
      if (!conversationId) return;
      processedUnreadConversationIds.set(conversationId, Date.now());
      unreadRunning = true;
      try {
        await safeCall('openConversation', target);
        const opened = await waitUntil(
          () => safeString(safeCall('getCurrentConversationId')) === conversationId && conversationId,
          { timeoutMs: 10000, intervalMs: 200 },
        );
        if (!opened) return;
        await waitUntil(() => (getHistory().length ? true : null), { timeoutMs: 6000, intervalMs: 300 });
        const history = getHistory();
        const latest = history[history.length - 1];
        if (latest?.type !== 'user' || !latest?.content) return;
        emitAutoReply(conversationId, history, 'unread-conversation');
      } catch (error) {
        console.error(`${logPrefix} unread auto reply failed:`, error);
      } finally {
        unreadRunning = false;
      }
    };

    const start = () => {
      if (started) return;
      started = true;
      unreadTimer = window.setInterval(() => {
        processOneUnreadConversation().catch((error) => {
          console.error(`${logPrefix} unread tick failed:`, error);
        });
      }, unreadIntervalMs);
      currentTimer = window.setInterval(() => {
        processCurrentConversation().catch((error) => {
          console.error(`${logPrefix} current conversation tick failed:`, error);
        });
      }, currentIntervalMs);
      processOneUnreadConversation().catch(() => {});
      processCurrentConversation().catch(() => {});
    };

    const stop = () => {
      if (unreadTimer) window.clearInterval(unreadTimer);
      if (currentTimer) window.clearInterval(currentTimer);
      unreadTimer = null;
      currentTimer = null;
      unreadRunning = false;
      started = false;
      currentState = { conversationId: '', historySignature: '' };
    };

    return { start, stop, processCurrentConversation, processOneUnreadConversation };
  };

  window.__chat365_createScriptGuideAutoReply =
    window.__chat365_createScriptGuideAutoReply || createScriptGuideAutoReply;

  /* ---------- 人设话术：打字后发送（不走翻译） ---------- */
  const DEFAULT_SCRIPT_GUIDE_AFTER_WRITE_SEND_MS = 500;

  const dispatchNativeScriptGuideEnter = (input, dispatchOpts = {}) => {
    if (!input) return false;
    try {
      input.focus?.();
      const opts = {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
        ...dispatchOpts,
      };
      input.dispatchEvent(new KeyboardEvent('keydown', opts));
      input.dispatchEvent(new KeyboardEvent('keypress', opts));
      input.dispatchEvent(new KeyboardEvent('keyup', opts));
      return true;
    } catch (_) {
      return false;
    }
  };

  /**
   * 写入完成后触发发送：优先点击发送按钮，失败再按 Enter（需已 arm 绕过翻译拦截）。
   * 发送前会调用 onBeforeSend（用于隐藏打字遮罩，避免挡住点击）。
   * 若提供 verifySent，仅在 verifySent() 为 true 时视为发送成功（用于 Zalo 等需确认输入框已清空）。
   */
  const triggerScriptGuideSendAfterWrite = async (options = {}) => {
    const {
      delay,
      afterWriteSendMs = DEFAULT_SCRIPT_GUIDE_AFTER_WRITE_SEND_MS,
      settleAfterSendMs = 180,
      isTextReady,
      verifySent,
      armSendBypass,
      clearSendBypass,
      sendByClick,
      sendByEnter,
      onBeforeSend,
      maxAttempts = 3,
    } = options;

    const wait = typeof delay === 'function' ? delay : (ms) => new Promise((r) => window.setTimeout(r, ms));
    const ready = typeof isTextReady === 'function' ? isTextReady : () => true;
    const sent = typeof verifySent === 'function' ? verifySent : null;
    const beforeSend = typeof onBeforeSend === 'function' ? onBeforeSend : () => {};
    const click = typeof sendByClick === 'function' ? sendByClick : () => false;
    const enter = typeof sendByEnter === 'function' ? sendByEnter : () => false;

    const trySendAction = async (action) => {
      if (!action()) return false;
      if (!sent) return true;
      await wait(settleAfterSendMs);
      return sent();
    };

    beforeSend();

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (!ready()) return false;
      if (typeof armSendBypass === 'function') armSendBypass();
      await wait(afterWriteSendMs);
      if (!ready()) {
        if (typeof clearSendBypass === 'function') clearSendBypass();
        return false;
      }
      beforeSend();
      if (typeof armSendBypass === 'function') armSendBypass();

      if (await trySendAction(click)) return true;
      if (typeof armSendBypass === 'function') armSendBypass();
      if (await trySendAction(enter)) return true;
    }
    if (typeof clearSendBypass === 'function') clearSendBypass();
    return false;
  };

  window.Chat365ScriptGuideSendTrigger = {
    DEFAULT_AFTER_WRITE_SEND_MS: DEFAULT_SCRIPT_GUIDE_AFTER_WRITE_SEND_MS,
    dispatchNativeScriptGuideEnter,
    triggerAfterWrite: triggerScriptGuideSendAfterWrite,
  };

  /* ---------- 全页遮罩（UI 提示，阻止用户误点页面） ---------- */
  const OVERLAY_ID = '__chat365_script_guide_fullscreen_overlay';
  const DEFAULT_THINKING_TEXT = 'AI人设  正在思考中...';
  const DEFAULT_TYPING_TEXT = 'AI人设  正在打字...';
  const DEFAULT_TEXT_COLOR = '#f97316';
  const DEFAULT_BG_OPACITY = 0.5;
  /** 单次展示最长时长，超时强制隐藏，避免遮罩残留影响后续操作 */
  const DEFAULT_SAFETY_TIMEOUT_MS = 60 * 1000;

  const resolveOverlayText = (phase, customText) => {
    const text = String(customText || '').trim();
    if (text) return text;
    if (phase === 'typing') return DEFAULT_TYPING_TEXT;
    return DEFAULT_THINKING_TEXT;
  };

  const showScriptGuideLoadingPhase = (ctx, phase, customText) => {
    const overlay = ctx?.scriptGuideLoadingOverlay;
    if (!overlay?.show) return false;
    return overlay.show(resolveOverlayText(phase, customText));
  };

  const OVERLAY_NOOP = {
    show: () => false,
    hideImmediate: () => {},
  };

  const createScriptGuideLoadingOverlay = (deps = {}) => {
    const defaultText = String(deps.text || DEFAULT_THINKING_TEXT).trim() || DEFAULT_THINKING_TEXT;
    const bgOpacityRaw = Number(deps.bgOpacity);
    const bgOpacity = Number.isFinite(bgOpacityRaw) && bgOpacityRaw >= 0 && bgOpacityRaw <= 1
      ? bgOpacityRaw
      : DEFAULT_BG_OPACITY;
    const safetyTimeoutMs = Math.max(
      1000,
      Number(deps.safetyTimeoutMs) > 0 ? Number(deps.safetyTimeoutMs) : DEFAULT_SAFETY_TIMEOUT_MS,
    );

    let safetyTimer = null;
    let token = 0;

    const blockPointer = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };

    const clearSafetyTimer = () => {
      if (safetyTimer) {
        clearTimeout(safetyTimer);
        safetyTimer = null;
      }
    };

    const hideDom = () => {
      const el = document.getElementById(OVERLAY_ID);
      if (el) el.style.display = 'none';
    };

    const hideImmediate = () => {
      token += 1;
      clearSafetyTimer();
      hideDom();
    };

    const ensureOverlayElement = () => {
      let floatDiv = document.getElementById(OVERLAY_ID);
      if (!floatDiv) {
        floatDiv = document.createElement('div');
        floatDiv.id = OVERLAY_ID;
        floatDiv.setAttribute('contenteditable', 'false');
        floatDiv.setAttribute('aria-hidden', 'true');
        floatDiv.setAttribute('role', 'presentation');
        ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick', 'touchstart', 'touchend', 'keydown', 'wheel'].forEach(
          (type) => floatDiv.addEventListener(type, blockPointer, true),
        );
        document.body.appendChild(floatDiv);
      } else if (floatDiv.parentElement !== document.body) {
        document.body.appendChild(floatDiv);
      }
      return floatDiv;
    };

    const show = (text) => {
      token += 1;
      const sessionToken = token;
      clearSafetyTimer();

      const floatDiv = ensureOverlayElement();
      floatDiv.style.cssText = `
        position: fixed;
        inset: 0;
        width: 100vw;
        height: 100vh;
        background: rgba(242, 243, 245, ${bgOpacity});
        z-index: 2147483646;
        pointer-events: auto;
        cursor: default;
        user-select: none;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 0;
        margin: 0;
        padding: 24px;
        color: ${DEFAULT_TEXT_COLOR};
        font-size: 16px;
        font-weight: 500;
        line-height: 1.6;
        text-align: center;
        box-sizing: border-box;
        white-space: pre-wrap;
        word-break: break-word;
      `;
      floatDiv.innerText = String(text || defaultText).trim() || defaultText;
      floatDiv.style.display = 'flex';

      safetyTimer = window.setTimeout(() => {
        safetyTimer = null;
        if (sessionToken !== token) return;
        hideDom();
      }, safetyTimeoutMs);

      return true;
    };

    return { show, hideImmediate };
  };

  const bindScriptGuideLoadingOverlay = (ctx, deps = {}) => {
    if (!ctx) return OVERLAY_NOOP;
    const overlay = createScriptGuideLoadingOverlay(deps);
    ctx.scriptGuideLoadingOverlay = overlay;
    if (ctx.ipc && !ctx._scriptGuideLoadingOverlayBound) {
      ctx._scriptGuideLoadingOverlayBound = true;
      ctx.ipc.on('script-guide-auto-reply-loading', (_event, payload = {}) => {
        try {
          if (payload?.visible) {
            const phase = String(payload?.phase || '').trim();
            overlay.show(resolveOverlayText(phase, payload?.text));
          } else {
            overlay.hideImmediate();
          }
        } catch (error) {
          console.error('[ScriptGuideLoadingOverlay] toggle failed:', error);
        }
      });
    }
    return overlay;
  };

  window.Chat365ScriptGuideLoadingOverlay = {
    DEFAULT_THINKING_TEXT,
    DEFAULT_TYPING_TEXT,
    DEFAULT_TEXT_COLOR,
    DEFAULT_BG_OPACITY,
    resolveOverlayText,
    showScriptGuideLoadingPhase,
    create: createScriptGuideLoadingOverlay,
    bind: bindScriptGuideLoadingOverlay,
  };
})();
