(() => {
  const createScriptGuideAutoReply =
    window.__chat365_createScriptGuideAutoReply ||
    ((adapter = {}, options = {}) => {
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
      let unreadIdleTicks = 0;
      let currentIdleTicks = 0;
      let currentState = { conversationId: '', historySignature: '' };

      const isPageVisible = () => document.visibilityState !== 'hidden' && !document.hidden;
      const safeString = (value) => String(value == null ? '' : value).trim();
      const getIdleDelay = (baseMs, idleTicks, maxMs) => {
        const factor = idleTicks >= 8 ? 5 : idleTicks >= 4 ? 3 : idleTicks >= 2 ? 2 : 1;
        return Math.min(maxMs, baseMs * factor);
      };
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
        safeCall('emit', {
          action: 'persona-auto-reply-unread',
          source,
          platform,
          chatId: conversationId,
          conversationId,
          userId: safeString(safeCall('getUserId')),
          friendId: safeString(safeCall('getFriendId')),
          friendName: safeString(safeCall('getFriendName')),
          history,
        });
      };
      const emitAgentMessage = (conversationId, history, source) => {
        safeCall('emit', {
          action: 'persona-auto-reply-agent-message',
          source,
          platform,
          chatId: conversationId,
          conversationId,
          userId: safeString(safeCall('getUserId')),
          friendId: safeString(safeCall('getFriendId')),
          friendName: safeString(safeCall('getFriendName')),
          history,
        });
      };

      const processCurrentConversation = async () => {
        if (!isPageVisible()) return false;
        const conversationId = safeString(safeCall('getCurrentConversationId'));
        if (!conversationId) {
          currentState = { conversationId: '', historySignature: '' };
          return false;
        }
        const previewHistory = getHistory(currentPreviewCount);
        const signature = getHistorySignature(previewHistory);
        if (currentState.conversationId !== conversationId) {
          currentState = { conversationId, historySignature: signature };
          return true;
        }
        if (!previewHistory.length || !signature || currentState.historySignature === signature) return false;
        currentState.historySignature = signature;
        const latest = previewHistory[previewHistory.length - 1];
        if (latest.type !== 'user' || !latest.content) {
          if (latest.type === 'assistant' && latest.content) {
            emitAgentMessage(conversationId, getHistory(historyCount), 'current-chat-agent-message');
          }
          return true;
        }
        const history = getHistory(historyCount);
        if (!history.length) return true;
        emitAutoReply(conversationId, history, 'current-chat-incoming');
        return true;
      };

      const pruneUnreadDedupe = () => {
        const now = Date.now();
        processedUnreadConversationIds.forEach((time, conversationId) => {
          if (now - time > unreadDedupeMs) processedUnreadConversationIds.delete(conversationId);
        });
      };

      const processOneUnreadConversation = async () => {
        if (!isPageVisible()) return false;
        if (unreadRunning) return true;
        pruneUnreadDedupe();
        const items = safeCall('getUnreadItems');
        const targetInfo = (Array.isArray(items) ? items : [])
          .map((item) => {
            const conversationId = safeString(safeCall('getConversationIdByItem', item));
            return { item, conversationId };
          })
          .find(({ conversationId }) => conversationId && !processedUnreadConversationIds.has(conversationId));
        if (!targetInfo) return false;

        const { item: target, conversationId } = targetInfo;
        if (!conversationId) return false;
        processedUnreadConversationIds.set(conversationId, Date.now());
        unreadRunning = true;
        try {
          await safeCall('openConversation', target);
          const opened = await waitUntil(
            () => safeString(safeCall('getCurrentConversationId')) === conversationId && conversationId,
            { timeoutMs: 10000, intervalMs: 200 }
          );
          if (!opened) return true;
          await waitUntil(() => (getHistory(currentPreviewCount).length ? true : null), { timeoutMs: 6000, intervalMs: 300 });
          const history = getHistory(historyCount);
          const latest = history[history.length - 1];
          if (latest?.type !== 'user' || !latest?.content) return true;
          emitAutoReply(conversationId, history, 'unread-conversation');
          return true;
        } catch (error) {
          console.error(`${logPrefix} unread auto reply failed:`, error);
          return true;
        } finally {
          unreadRunning = false;
        }
      };

      const clearTimers = () => {
        if (unreadTimer) window.clearTimeout(unreadTimer);
        if (currentTimer) window.clearTimeout(currentTimer);
        unreadTimer = null;
        currentTimer = null;
      };

      const startTimers = () => {
        if (!isPageVisible() || unreadTimer || currentTimer) return;
        const scheduleUnread = (delayMs = 0) => {
          unreadTimer = window.setTimeout(async () => {
            unreadTimer = null;
            if (!started || !isPageVisible()) return;
            try {
              const active = await processOneUnreadConversation();
              unreadIdleTicks = active ? 0 : unreadIdleTicks + 1;
            } catch (error) {
              unreadIdleTicks = 0;
              console.error(`${logPrefix} unread tick failed:`, error);
            }
            if (started && isPageVisible()) {
              scheduleUnread(getIdleDelay(unreadIntervalMs, unreadIdleTicks, 15000));
            }
          }, delayMs);
        };
        const scheduleCurrent = (delayMs = 0) => {
          currentTimer = window.setTimeout(async () => {
            currentTimer = null;
            if (!started || !isPageVisible()) return;
            try {
              const active = await processCurrentConversation();
              currentIdleTicks = active ? 0 : currentIdleTicks + 1;
            } catch (error) {
              currentIdleTicks = 0;
              console.error(`${logPrefix} current conversation tick failed:`, error);
            }
            if (started && isPageVisible()) {
              scheduleCurrent(getIdleDelay(currentIntervalMs, currentIdleTicks, 6000));
            }
          }, delayMs);
        };
        unreadIdleTicks = 0;
        currentIdleTicks = 0;
        scheduleUnread();
        scheduleCurrent();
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
        unreadIdleTicks = 0;
        currentIdleTicks = 0;
        currentState = { conversationId: '', historySignature: '' };
      };

      return { start, stop, processCurrentConversation, processOneUnreadConversation };
    });

  window.__chat365_createScriptGuideAutoReply =
    window.__chat365_createScriptGuideAutoReply || createScriptGuideAutoReply;

  const ctx = window.__chat365_tiktok_ctx;
  if (!ctx?.ipc) return;
  const scriptGuideFriendListLockKeys = new Set();
  let scriptGuideFriendListLockOverlay = null;
  let scriptGuideFriendListLockTimer = null;
  let scriptGuideFriendListLockAutoReleaseTimer = null;

  const stopScriptGuideFriendListEvent = (event) => {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation?.();
  };

  const getScriptGuideFriendListLockHost = () =>
    document.getElementById('app') ||
    ctx.getElement_FriendListWrap?.()?.closest('main') ||
    ctx.getElement_ChatInputWrap?.()?.closest('main') ||
    document.body;

  const ensureScriptGuideFriendListLockHostStyle = (host) => {
    if (!host || host === document.body) return;
    const style = window.getComputedStyle(host);
    if (style.position === 'static') {
      host.setAttribute('data-chat365-script-guide-lock-positioned', '1');
      host.style.position = 'relative';
    }
  };

  const updateScriptGuideFriendListLockOverlay = () => {
    if (!scriptGuideFriendListLockOverlay) return false;
    const host = getScriptGuideFriendListLockHost();
    if (!host || !host.isConnected) {
      scriptGuideFriendListLockOverlay.style.display = 'none';
      return false;
    }
    if (scriptGuideFriendListLockOverlay.parentElement !== host) {
      host.appendChild(scriptGuideFriendListLockOverlay);
    }
    ensureScriptGuideFriendListLockHostStyle(host);
    Object.assign(scriptGuideFriendListLockOverlay.style, {
      position: 'fixed',
      display: 'block',
      left: '0',
      top: '0',
      right: '0',
      bottom: '0',
      width: 'auto',
      height: 'auto',
    });
    return true;
  };

  const ensureScriptGuideFriendListLockOverlay = () => {
    if (scriptGuideFriendListLockOverlay?.isConnected) return scriptGuideFriendListLockOverlay;
    const overlay = document.createElement('div');
    overlay.setAttribute('data-chat365-script-guide-contact-lock', '1');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.title = 'AI \u6b63\u5728\u81ea\u52a8\u56de\u590d\uff0c\u6682\u4e0d\u53ef\u64cd\u4f5c';
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'display:none',
      'z-index:2147483000',
      'background:rgba(255,255,255,0.58)',
      'backdrop-filter:blur(1px)',
      'cursor:wait',
      'pointer-events:auto',
      'user-select:none',
      'touch-action:none',
      'box-sizing:border-box'
    ].join(';');
    const label = document.createElement('div');
    label.textContent = 'AI \u6b63\u5728\u81ea\u52a8\u56de\u590d\uff0c\u6682\u4e0d\u53ef\u64cd\u4f5c';
    label.style.cssText = [
      'position:absolute',
      'left:50%',
      'top:50%',
      'transform:translate(-50%,-50%)',
      'z-index:1',
      'padding:8px 14px',
      'border-radius:999px',
      'background:rgba(255,255,255,0.96)',
      'border:1px solid rgba(0,0,0,0.08)',
      'box-shadow:0 8px 24px rgba(0,0,0,0.16)',
      'font:13px/1.4 Arial,sans-serif',
      'color:#333',
      'white-space:nowrap',
      'pointer-events:none'
    ].join(';');
    overlay.appendChild(label);
    ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend'].forEach((eventName) => {
      overlay.addEventListener(eventName, stopScriptGuideFriendListEvent, true);
    });
    const host = getScriptGuideFriendListLockHost();
    ensureScriptGuideFriendListLockHostStyle(host);
    host?.appendChild(overlay);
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
    document
      .querySelectorAll('[data-chat365-script-guide-contact-lock="1"]')
      .forEach((node) => {
        if (node !== scriptGuideFriendListLockOverlay) node.remove?.();
      });
    ensureScriptGuideFriendListLockOverlay();
    updateScriptGuideFriendListLockOverlay();
    if (!scriptGuideFriendListLockTimer) {
      scriptGuideFriendListLockTimer = window.setInterval(updateScriptGuideFriendListLockOverlay, 1000);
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

  if (ctx.scriptGuideAutoReply) return;

  const textHasUnreadSignal = (text) => /\bunread\b|\bnew\b|未读|新消息/i.test(String(text || ''));

  const isUnreadConversationItem = (item) => {
    if (!item || item.getAttribute?.('aria-selected') === 'true') return false;
    const attrText = [
      item.getAttribute?.('aria-label'),
      item.getAttribute?.('title'),
      item.className,
      item.dataset ? Object.values(item.dataset).join(' ') : '',
    ].join(' ');
    if (textHasUnreadSignal(attrText)) return true;
    if (item.querySelector?.('[data-e2e*="unread" i], [class*="unread" i], [class*="badge" i]')) return true;
    const labelNodes = Array.from(item.querySelectorAll?.('[aria-label], [title]') || []);
    if (labelNodes.some((node) => textHasUnreadSignal(`${node.getAttribute('aria-label') || ''} ${node.getAttribute('title') || ''}`))) {
      return true;
    }
    return Array.from(item.querySelectorAll?.('*') || []).some((node) => {
      const style = window.getComputedStyle?.(node);
      const weight = Number(style?.fontWeight || 0);
      return weight >= 600 && textHasUnreadSignal(node.textContent || '');
    });
  };

  ctx.scriptGuideAutoReply = createScriptGuideAutoReply({
    platform: 'TikTok',
    getCurrentConversationId: () => ctx.getContent_ChatId_CurrentChat?.(),
    getHistory: (count = 10) => ctx.getLatestConversationMessageTexts?.(count, {
      filterPureEmoji: true,
      filterPureNumber: false,
    }) || [],
    getUnreadItems: () => (ctx.getElements_FriendListItem?.() || []).filter(isUnreadConversationItem),
    getConversationIdByItem: (item) => ctx.getContent_ChatId_ByFriendListItem?.(item),
    openConversation: (item) => {
      item?.scrollIntoView?.({ block: 'center' });
      item?.click?.();
    },
    getUserId: () => ctx.getContent_UserId?.(),
    getFriendId: () => ctx.getContent_ChatId_CurrentChat?.(),
    getFriendName: () => ctx.getContent_FriendName_CurrentChat?.(),
    emit: (payload) => ctx.ipc.send('script-guide-main-push', payload),
  }, {
    platform: 'TikTok',
  });
  ctx.setupScriptGuideAutoReply = () => ctx.scriptGuideAutoReply?.start?.();
  ctx.stopScriptGuideAutoReply = () => ctx.scriptGuideAutoReply?.stop?.();
})();
