(() => {
  /**
   * 通用人设话术自动回复监控器。
   *
   * 平台接入时只需要提供 adapter：
   * - getCurrentConversationId()
   * - getHistory()
   * - getUnreadItems()
   * - getConversationIdByItem(item)
   * - openConversation(item)
   * - getUserId/getFriendId/getFriendName（可选）
   * - emit(payload)
   */
  const createScriptGuideAutoReply = (adapter = {}, options = {}) => {
    const platform = String(options.platform || adapter.platform || '').trim();
    const logPrefix = `[${platform || 'Platform'}_ScriptGuide]`;
    const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
    const unreadDedupeMs = Math.max(1000, Number(options.unreadDedupeMs) || 60 * 1000);
    const unreadIntervalMs = Math.max(500, Number(options.unreadIntervalMs) || 3000);
    const currentIntervalMs = Math.max(500, Number(options.currentIntervalMs) || 1200);
    const currentPreviewCount = Math.max(1, Math.min(5, Number(options.currentPreviewCount) || 3));
    const historyCount = Math.max(currentPreviewCount, Math.min(20, Number(options.historyCount) || 10));
    const processedUnreadConversationIds = new Map();
    let unreadRunning = false;
    let unreadTimer = null;
    let currentTimer = null;
    let started = false;
    let currentState = { conversationId: '', historySignature: '' };

    const isPageVisible = () => document.visibilityState !== 'hidden' && !document.hidden;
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
        if (!isPageVisible()) return null;
        try {
          const result = await predicate();
          if (result) return result;
        } catch (_) {}
        await delay(intervalMs);
      }
      return null;
    };

    const getHistory = (count = historyCount) => {
      const list = safeCall('getHistory', count);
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

    const processCurrentConversation = async () => {
      if (!isPageVisible()) return;
      const conversationId = safeString(safeCall('getCurrentConversationId'));
      if (!conversationId) {
        currentState = { conversationId: '', historySignature: '' };
        return;
      }
      const previewHistory = getHistory(currentPreviewCount);
      const signature = getHistorySignature(previewHistory);
      if (currentState.conversationId !== conversationId) {
        currentState = { conversationId, historySignature: signature };
        return;
      }
      if (!previewHistory.length || !signature || currentState.historySignature === signature) return;
      currentState.historySignature = signature;
      const latest = previewHistory[previewHistory.length - 1];
      if (latest.type !== 'user' || !latest.content) return;
      const history = getHistory(historyCount);
      if (!history.length) return;
      emitAutoReply(conversationId, history, 'current-chat-incoming');
    };

    const pruneUnreadDedupe = () => {
      const now = Date.now();
      processedUnreadConversationIds.forEach((time, conversationId) => {
        if (now - time > unreadDedupeMs) processedUnreadConversationIds.delete(conversationId);
      });
    };

    const processOneUnreadConversation = async () => {
      if (!isPageVisible()) return;
      if (unreadRunning) return;
      pruneUnreadDedupe();
      const items = safeCall('getUnreadItems');
      const targetInfo = (Array.isArray(items) ? items : []).map((item) => {
        const conversationId = safeString(safeCall('getConversationIdByItem', item));
        return { item, conversationId };
      }).find(({ conversationId }) => conversationId && !processedUnreadConversationIds.has(conversationId));
      if (!targetInfo) return;

      const { item: target, conversationId } = targetInfo;
      if (!conversationId) return;
      processedUnreadConversationIds.set(conversationId, Date.now());
      unreadRunning = true;
      try {
        await safeCall('openConversation', target);
        const opened = await waitUntil(
          () => safeString(safeCall('getCurrentConversationId')) === conversationId && conversationId,
          { timeoutMs: 10000, intervalMs: 200 }
        );
        if (!opened) return;
        await waitUntil(() => getHistory(currentPreviewCount).length ? true : null, { timeoutMs: 6000, intervalMs: 300 });
        const history = getHistory(historyCount);
        const latest = history[history.length - 1];
        if (latest?.type !== 'user' || !latest?.content) return;
        emitAutoReply(conversationId, history, 'unread-conversation');
      } catch (error) {
        console.error(`${logPrefix} unread auto reply failed:`, error);
      } finally {
        unreadRunning = false;
      }
    };

    const clearTimers = () => {
      if (unreadTimer) window.clearInterval(unreadTimer);
      if (currentTimer) window.clearInterval(currentTimer);
      unreadTimer = null;
      currentTimer = null;
    };

    const startTimers = () => {
      if (!isPageVisible() || unreadTimer || currentTimer) return;
      unreadTimer = window.setInterval(() => {
        if (!isPageVisible()) return;
        processOneUnreadConversation().catch((error) => {
          console.error(`${logPrefix} unread tick failed:`, error);
        });
      }, unreadIntervalMs);
      currentTimer = window.setInterval(() => {
        if (!isPageVisible()) return;
        processCurrentConversation().catch((error) => {
          console.error(`${logPrefix} current conversation tick failed:`, error);
        });
      }, currentIntervalMs);
      processOneUnreadConversation().catch(() => {});
      processCurrentConversation().catch(() => {});
    };

    const handleVisibilityChange = () => {
      if (!started) return;
      if (isPageVisible()) {
        startTimers();
      } else {
        clearTimers();
      }
    };

    const start = () => {
      if (started) return;
      started = true;
      document.addEventListener('visibilitychange', handleVisibilityChange);
      startTimers();
    };

    const stop = () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearTimers();
      unreadRunning = false;
      started = false;
      currentState = { conversationId: '', historySignature: '' };
    };

    return { start, stop, processCurrentConversation, processOneUnreadConversation };
  };

  window.__chat365_createScriptGuideAutoReply =
    window.__chat365_createScriptGuideAutoReply || createScriptGuideAutoReply;

  const ctx = window.__chat365_fb_ctx;
  if (!ctx?.ipc || ctx.scriptGuideAutoReply) return;
  const scriptGuideFriendListLockKeys = new Set();
  let scriptGuideFriendListLockOverlay = null;
  let scriptGuideFriendListLockTimer = null;
  let scriptGuideFriendListLockAutoReleaseTimer = null;

  const stopScriptGuideFriendListEvent = (event) => {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation?.();
  };

  const getScriptGuideFriendListLockRect = () => {
    const normalizeRect = (rect) => (
      rect && rect.width > 0 && rect.height > 0
        ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
        : null
    );
    const elementRect = (node) => (
      node?.isConnected && typeof node.getBoundingClientRect === 'function'
        ? normalizeRect(node.getBoundingClientRect())
        : null
    );
    const mergeRects = (rects) => {
      const valid = rects.filter(Boolean);
      if (!valid.length) return null;
      const left = Math.min(...valid.map((rect) => rect.left));
      const top = Math.min(...valid.map((rect) => rect.top));
      const right = Math.max(...valid.map((rect) => rect.right));
      const bottom = Math.max(...valid.map((rect) => rect.bottom));
      return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
    };

    const wrap = ctx.getElement_FriendListWrap?.();
    const wrapRect = elementRect(wrap);
    const rawItems = ctx.getElements_FriendListItem?.();
    const items = Array.isArray(rawItems) ? rawItems : [];
    const friendListRect = mergeRects([
      wrapRect,
      ...items.map((item) => elementRect(item))
    ]);
    const composerEl = ctx.getElement_ChatInputWrap?.() || ctx.getElement_ChatInput?.();
    const chatMainEl =
      ctx.getElement_ChatMain?.() ||
      composerEl?.closest?.('[role="main"]') ||
      document.querySelector('[role="main"]');
    const chatMainRect = elementRect(chatMainEl);
    const composerRect = elementRect(composerEl);
    const viewportRect = {
      left: 0,
      top: 0,
      right: Math.max(document.documentElement?.clientWidth || 0, window.innerWidth || 0),
      bottom: Math.max(document.documentElement?.clientHeight || 0, window.innerHeight || 0),
    };
    const mergedRect = mergeRects([friendListRect, chatMainRect, composerRect]);

    return (chatMainRect || composerRect) ? mergedRect : normalizeRect(viewportRect);
  };

  const updateScriptGuideFriendListLockOverlay = () => {
    if (!scriptGuideFriendListLockOverlay) return false;
    const rect = getScriptGuideFriendListLockRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      scriptGuideFriendListLockOverlay.style.display = 'none';
      return false;
    }
    Object.assign(scriptGuideFriendListLockOverlay.style, {
      display: 'block',
      left: `${Math.max(0, rect.left)}px`,
      top: `${Math.max(0, rect.top)}px`,
      width: `${Math.max(0, rect.width)}px`,
      height: `${Math.max(0, rect.height)}px`,
    });
    return true;
  };

  const ensureScriptGuideFriendListLockOverlay = () => {
    if (scriptGuideFriendListLockOverlay?.isConnected) return scriptGuideFriendListLockOverlay;
    const overlay = document.createElement('div');
    overlay.setAttribute('data-chat365-script-guide-contact-lock', '1');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.title = 'AI 正在为您输入话术...';
    overlay.style.cssText = [
      'position:fixed',
      'display:none',
      'z-index:2147483000',
      'background:rgba(255,255,255,0.12)',
      'cursor:wait',
      'pointer-events:auto',
      'user-select:none',
      'touch-action:none'
    ].join(';');
    ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend'].forEach((eventName) => {
      overlay.addEventListener(eventName, stopScriptGuideFriendListEvent, true);
    });
    document.body?.appendChild(overlay);
    scriptGuideFriendListLockOverlay = overlay;
    return overlay;
  };

  const clearScriptGuideFriendListLockOverlay = () => {
    if (scriptGuideFriendListLockTimer) {
      window.clearInterval(scriptGuideFriendListLockTimer);
      scriptGuideFriendListLockTimer = null;
    }
    if (scriptGuideFriendListLockAutoReleaseTimer) {
      window.clearTimeout(scriptGuideFriendListLockAutoReleaseTimer);
      scriptGuideFriendListLockAutoReleaseTimer = null;
    }
    scriptGuideFriendListLockOverlay?.remove?.();
    scriptGuideFriendListLockOverlay = null;
  };

  ctx.beginScriptGuideFriendListLock = (lockKey = 'default', ttlMs = 120000) => {
    scriptGuideFriendListLockKeys.add(String(lockKey || 'default'));
    ensureScriptGuideFriendListLockOverlay();
    updateScriptGuideFriendListLockOverlay();
    if (!scriptGuideFriendListLockTimer) {
      scriptGuideFriendListLockTimer = window.setInterval(updateScriptGuideFriendListLockOverlay, 250);
    }
    if (scriptGuideFriendListLockAutoReleaseTimer) {
      window.clearTimeout(scriptGuideFriendListLockAutoReleaseTimer);
    }
    scriptGuideFriendListLockAutoReleaseTimer = window.setTimeout(() => {
      scriptGuideFriendListLockKeys.clear();
      clearScriptGuideFriendListLockOverlay();
    }, Math.max(10000, Number(ttlMs) || 120000));
    return true;
  };

  ctx.endScriptGuideFriendListLock = (lockKey = 'default') => {
    scriptGuideFriendListLockKeys.delete(String(lockKey || 'default'));
    if (scriptGuideFriendListLockKeys.size > 0) return true;
    clearScriptGuideFriendListLockOverlay();
    return true;
  };

  ctx.clearScriptGuideFriendListLock = () => {
    scriptGuideFriendListLockKeys.clear();
    clearScriptGuideFriendListLockOverlay();
    return true;
  };

  ctx.scriptGuideAutoReply = createScriptGuideAutoReply({
    platform: 'FaceBook',
    getCurrentConversationId: () => ctx.getContent_ChatId_CurrentChat?.(),
    getHistory: (count = 10) => ctx.getLatestConversationMessageTexts?.(count, {
      filterPureEmoji: true,
      filterPureNumber: false,
    }) || [],
    getUnreadItems: () => ctx.getElements_UnreadFriendListItem?.() || [],
    getConversationIdByItem: (item) => ctx.getContent_ChatId_ByFriendListItem?.(item),
    openConversation: (item) => {
      item?.scrollIntoView?.({ block: 'center' });
      item?.click?.();
    },
    getUserId: () => ctx.getContent_UserId?.(),
    getFriendId: () => ctx.getContent_FriendId_CurrentChat?.(),
    getFriendName: () => ctx.getContent_FriendName_CurrentChat?.(),
    emit: (payload) => ctx.ipc.send('script-guide-main-push', payload),
  });
  ctx.setupScriptGuideAutoReply = () => ctx.scriptGuideAutoReply?.start?.();
  ctx.stopScriptGuideAutoReply = () => ctx.scriptGuideAutoReply?.stop?.();
})();
