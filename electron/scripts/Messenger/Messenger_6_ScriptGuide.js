(() => {
  const ctx = window.__chat365_messenger_ctx;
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
    document.querySelector('div[id^="mount_0_0_"]') ||
    document.getElementById('messenger') ||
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

  const createScriptGuideAutoReply = () => {
    const unreadDedupeMs = 60 * 1000;
    const unreadIntervalMs = 3000;
    const currentIntervalMs = 1200;
    const currentPreviewCount = 3;
    const historyCount = 10;
    const processedUnreadConversationIds = new Map();
    let unreadRunning = false;
    let unreadTimer = null;
    let currentTimer = null;
    let unreadIdleTicks = 0;
    let currentIdleTicks = 0;
    let currentState = { conversationId: '', historySignature: '', latestMessageSignature: '' };

    const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
    const isPageVisible = () => document.visibilityState !== 'hidden' && !document.hidden;
    const safeText = (value) => String(value == null ? '' : value).trim();
    const getIdleDelay = (baseMs, idleTicks, maxMs) => {
      const factor = idleTicks >= 8 ? 5 : idleTicks >= 4 ? 3 : idleTicks >= 2 ? 2 : 1;
      return Math.min(maxMs, baseMs * factor);
    };
    const getHistory = (count = historyCount) => {
      const list = ctx.getLatestConversationMessageTexts?.(count, {
        filterPureEmoji: true,
        filterPureNumber: false,
      });
      return Array.isArray(list) ? list.filter((item) => safeText(item?.content)) : [];
    };
    const getHistorySignature = (history) => {
      try {
        return JSON.stringify(history);
      } catch (_) {
        return '';
      }
    };
    const getMessageSignature = (message) => {
      try {
        return message?.type && safeText(message?.content) ? JSON.stringify(message) : '';
      } catch (_) {
        return '';
      }
    };
    const emitAutoReply = (conversationId, history, source) => {
      ctx.ipc.send('script-guide-main-push', {
        action: 'persona-auto-reply-unread',
        source,
        platform: 'Messenger',
        chatId: conversationId,
        conversationId,
        userId: safeText(ctx.getContent_UserId?.()),
        friendId: safeText(ctx.getContent_FriendId_CurrentChat?.()),
        friendName: safeText(ctx.getContent_FriendName_CurrentChat?.()),
        history,
      });
    };
    const emitAgentMessage = (conversationId, history, source) => {
      ctx.ipc.send('script-guide-main-push', {
        action: 'persona-auto-reply-agent-message',
        source,
        platform: 'Messenger',
        chatId: conversationId,
        conversationId,
        userId: safeText(ctx.getContent_UserId?.()),
        friendId: safeText(ctx.getContent_FriendId_CurrentChat?.()),
        friendName: safeText(ctx.getContent_FriendName_CurrentChat?.()),
        history,
      });
    };
    const processCurrentConversation = async () => {
      if (!isPageVisible()) return false;
      const conversationId = safeText(ctx.getContent_ChatId_CurrentChat?.());
      if (!conversationId) {
        currentState = { conversationId: '', historySignature: '', latestMessageSignature: '' };
        return false;
      }
      const previewHistory = getHistory(currentPreviewCount);
      const signature = getHistorySignature(previewHistory);
      const latest = previewHistory[previewHistory.length - 1];
      const latestMessageSignature = getMessageSignature(latest);
      if (currentState.conversationId !== conversationId) {
        currentState = { conversationId, historySignature: signature, latestMessageSignature };
        return true;
      }
      if (!previewHistory.length || !signature || currentState.historySignature === signature) return false;
      const previousLatestMessageSignature = currentState.latestMessageSignature;
      currentState.historySignature = signature;
      currentState.latestMessageSignature = latestMessageSignature;
      if (
        previousLatestMessageSignature &&
        !previewHistory.some((item) => getMessageSignature(item) === previousLatestMessageSignature)
      ) {
        return true;
      }
      if (latest?.type !== 'user' || !safeText(latest?.content)) {
        if (latest?.type === 'assistant' && safeText(latest?.content)) {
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
    const textHasUnreadSignal = (text) => /\bunread\b|\bnew\b|\u672a\u8bfb|\u65b0\u6d88\u606f/i.test(String(text || ''));
    const isBlueUnreadDotColor = (value) => {
      const m = String(value || '').match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
      if (!m) return false;
      const r = Number(m[1]);
      const g = Number(m[2]);
      const b = Number(m[3]);
      return b >= 140 && b > r + 25 && b >= g - 10;
    };
    const isUnreadConversationItem = (item) => {
      if (!item || item.getAttribute?.('aria-selected') === 'true') return false;
      const attrText = [
        item.getAttribute?.('aria-label'),
        item.getAttribute?.('title'),
        item.className,
        item.dataset ? Object.values(item.dataset).join(' ') : '',
      ].join(' ');
      if (textHasUnreadSignal(attrText)) return true;
      if (item.querySelector?.('[aria-label*="unread" i], [class*="unread" i], [class*="badge" i]')) return true;
      return Array.from(item.querySelectorAll?.('div, span, i') || []).some((node) => {
        const text = `${node.getAttribute?.('aria-label') || ''} ${node.getAttribute?.('title') || ''} ${node.textContent || ''}`;
        if (textHasUnreadSignal(text)) return true;
        const rect = node.getBoundingClientRect?.();
        if (!rect || rect.width < 5 || rect.height < 5 || rect.width > 18 || rect.height > 18) return false;
        const style = window.getComputedStyle?.(node);
        if (!style || style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || 1) <= 0) return false;
        return isBlueUnreadDotColor(style.backgroundColor);
      });
    };
    const getUnreadItems = () =>
      (typeof ctx.getElements_UnreadFriendListItem === 'function'
        ? ctx.getElements_UnreadFriendListItem()
        : (ctx.getElements_FriendListItem?.() || []).filter(isUnreadConversationItem));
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
    const processOneUnreadConversation = async () => {
      if (!isPageVisible()) return false;
      if (unreadRunning) return true;
      pruneUnreadDedupe();
      const targetInfo = (getUnreadItems() || [])
        .map((item) => {
          const conversationId = safeText(ctx.getContent_ChatId_ByFriendListItem?.(item));
          return { item, conversationId };
        })
        .find(({ conversationId }) => conversationId && !processedUnreadConversationIds.has(conversationId));
      if (!targetInfo) return false;
      const { item: target, conversationId } = targetInfo;
      processedUnreadConversationIds.set(conversationId, Date.now());
      unreadRunning = true;
      try {
        target?.scrollIntoView?.({ block: 'center' });
        target?.click?.();
        const opened = await waitUntil(
          () => safeText(ctx.getContent_ChatId_CurrentChat?.()) === conversationId && conversationId,
          { timeoutMs: 10000, intervalMs: 200 }
        );
        if (!opened) return true;
        await waitUntil(() => (getHistory(currentPreviewCount).length ? true : null), { timeoutMs: 6000, intervalMs: 300 });
        const history = getHistory(historyCount);
        const latest = history[history.length - 1];
        if (latest?.type !== 'user' || !safeText(latest?.content)) return true;
        emitAutoReply(conversationId, history, 'unread-conversation');
        return true;
      } catch (error) {
        console.error('[Messenger_ScriptGuide] unread auto reply failed:', error);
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
          if (!ctx.scriptGuideAutoReply?.started || !isPageVisible()) return;
          try {
            const active = await processOneUnreadConversation();
            unreadIdleTicks = active ? 0 : unreadIdleTicks + 1;
          } catch (error) {
            unreadIdleTicks = 0;
            console.error('[Messenger_ScriptGuide] unread tick failed:', error);
          }
          if (ctx.scriptGuideAutoReply?.started && isPageVisible()) {
            scheduleUnread(getIdleDelay(unreadIntervalMs, unreadIdleTicks, 15000));
          }
        }, delayMs);
      };
      const scheduleCurrent = (delayMs = 0) => {
        currentTimer = window.setTimeout(async () => {
          currentTimer = null;
          if (!ctx.scriptGuideAutoReply?.started || !isPageVisible()) return;
          try {
            const active = await processCurrentConversation();
            currentIdleTicks = active ? 0 : currentIdleTicks + 1;
          } catch (error) {
            currentIdleTicks = 0;
            console.error('[Messenger_ScriptGuide] current conversation tick failed:', error);
          }
          if (ctx.scriptGuideAutoReply?.started && isPageVisible()) {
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
      if (!ctx.scriptGuideAutoReply?.started) return;
      if (isPageVisible()) {
        startTimers();
      } else {
        clearTimers();
      }
    };
    const stop = () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearTimers();
      unreadRunning = false;
      unreadIdleTicks = 0;
      currentIdleTicks = 0;
      currentState = { conversationId: '', historySignature: '', latestMessageSignature: '' };
      if (ctx.scriptGuideAutoReply) ctx.scriptGuideAutoReply.started = false;
    };
    const start = () => {
      if (ctx.scriptGuideAutoReply?.started) return;
      ctx.scriptGuideAutoReply = {
        started: true,
        stop,
        processCurrentConversation,
        processOneUnreadConversation,
      };
      document.addEventListener('visibilitychange', handleVisibilityChange);
      startTimers();
    };

    return { start, stop, processCurrentConversation, processOneUnreadConversation };
  };

  ctx.setupScriptGuideAutoReply = () => {
    if (!ctx.scriptGuideAutoReply) {
      ctx.scriptGuideAutoReply = createScriptGuideAutoReply();
    }
    ctx.scriptGuideAutoReply?.start?.();
  };
  ctx.stopScriptGuideAutoReply = () => ctx.scriptGuideAutoReply?.stop?.();
})();
