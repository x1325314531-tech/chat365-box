/**
 * Line script-guide persona auto reply.
 */
(() => {
  const ctx = window.__chat365_line_ctx;
  if (!ctx?.ipc) return;
  if (window._state_line_?.scriptGuideBound) return;
  (window._state_line_ = window._state_line_ || {}).scriptGuideBound = true;

  const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
  const safeText = (value) => String(value == null ? '' : value).trim();
  const isPageVisible = () => document.visibilityState !== 'hidden' && !document.hidden;
  const processedUnreadConversationIds = new Map();
  let currentTimer = null;
  let unreadTimer = null;
  let unreadRunning = false;
  let started = false;
  let currentState = { conversationId: '', historySignature: '', latestSignature: '' };
  const lockKeys = new Set();
  let lockOverlay = null;
  let lockAutoReleaseTimer = null;

  const getHistory = (count = 10) => ctx.getLatestConversationMessageTexts?.(count) || [];
  const signatureOf = (value) => {
    try {
      return JSON.stringify(value || null);
    } catch (_) {
      return '';
    }
  };
  const getCurrentConversationUnreadDividerBottom = () => {
    const root = ctx.getLineMessageListElement?.() || document;
    const dividers = Array.from(root.querySelectorAll?.('span, div') || []).filter((node) => {
      const text = safeText(node.textContent);
      if (!/^(unread messages?|new messages?|\u672a\u8bfb\u6d88\u606f|\u672a\u8b80\u8a0a\u606f|\u672a\u8aad\u30e1\u30c3\u30bb\u30fc\u30b8)$/i.test(text)) return false;
      const rect = node.getBoundingClientRect?.();
      return !!rect && rect.width > 0 && rect.height > 0;
    });
    const latest = dividers
      .map((node) => node.getBoundingClientRect?.())
      .filter((rect) => rect && rect.width > 0 && rect.height > 0)
      .sort((a, b) => a.bottom - b.bottom)
      .pop();
    return latest ? latest.bottom : null;
  };
  const getLatestMessageAfterUnreadDivider = () => {
    const dividerBottom = getCurrentConversationUnreadDividerBottom();
    if (!Number.isFinite(dividerBottom)) return null;
    const currentConversationId = safeText(ctx.getContent_ChatId_CurrentChat?.());
    const currentFriendItem = ctx.getElement_FriendListItem_ByChatId?.(currentConversationId);
    if (!hasUnreadSignal(currentFriendItem)) return null;
    const items = ctx.getLineConversationMessageItems?.() || [];
    const afterUnread = items
      .map((item) => {
        const rect = item.getBoundingClientRect?.();
        if (!rect || rect.width <= 0 || rect.height <= 0 || rect.bottom < dividerBottom - 2) return null;
        const direction = ctx.getMessageDirection?.(item);
        return {
          type: direction === 'outgoing' ? 'assistant' : 'user',
          direction,
          content: safeText(ctx.getLineMessageText?.(item)),
        };
      })
      .filter((item) => item?.content);
    return afterUnread[afterUnread.length - 1] || null;
  };

  const emitAutoReply = (conversationId, history, source) => {
    ctx.ipc.send('script-guide-main-push', {
      action: 'persona-auto-reply-unread',
      source,
      platform: 'Line',
      chatId: conversationId,
      conversationId,
      userId: safeText(ctx.getContent_UserId?.()),
      friendName: safeText(ctx.getContent_FriendName_CurrentChat?.()),
      history,
    });
  };

  const emitAgentMessage = (conversationId, history, source) => {
    ctx.ipc.send('script-guide-main-push', {
      action: 'persona-auto-reply-agent-message',
      source,
      platform: 'Line',
      chatId: conversationId,
      conversationId,
      userId: safeText(ctx.getContent_UserId?.()),
      friendName: safeText(ctx.getContent_FriendName_CurrentChat?.()),
      history,
    });
  };

  const hasUnreadSignal = (item) => {
    if (!item) return false;
    const attrs = [
      item.getAttribute?.('aria-label'),
      item.getAttribute?.('title'),
      item.getAttribute?.('data-testid'),
      item.textContent,
      item.className,
    ].map((v) => String(v || '').toLowerCase()).join(' ');
    if (/unread|new message|\u672a\u8bfb|\u65b0\u6d88\u606f|\u672a\u8b80|\u672a\u8aad/.test(attrs)) return true;
    if (item.querySelector?.('[class*="unread" i], [class*="badge" i], [class*="count" i], [aria-label*="unread" i]')) {
      return true;
    }
    const badgeText = Array.from(item.querySelectorAll?.('span, div') || []).some((node) => {
      const text = safeText(node.textContent);
      if (!/^\d{1,3}$/.test(text)) return false;
      const rect = node.getBoundingClientRect?.();
      return !!rect && rect.width > 0 && rect.height > 0;
    });
    if (badgeText) return true;
    const nameEl = ctx.getElement_nickname_ByFriendListItem?.(item);
    try {
      const weight = Number(window.getComputedStyle(nameEl || item).fontWeight) || 0;
      return weight >= 600;
    } catch (_) {
      return false;
    }
  };

  const getUnreadItems = () =>
    (ctx.getElements_FriendListItem?.() || []).filter((item) => {
      const id = safeText(ctx.getContent_ChatId_ByFriendListItem?.(item));
      return id && hasUnreadSignal(item);
    });

  const waitUntil = async (predicate, { timeoutMs = 8000, intervalMs = 180 } = {}) => {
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

  const processCurrentConversation = async () => {
    if (!isPageVisible()) return false;
    const conversationId = safeText(ctx.getContent_ChatId_CurrentChat?.());
    if (!conversationId) {
      currentState = { conversationId: '', historySignature: '', latestSignature: '' };
      return false;
    }
    const preview = getHistory(3);
    const latest = preview[preview.length - 1];
    const historySignature = signatureOf(preview);
    const latestSignature = signatureOf(latest);
    if (currentState.conversationId !== conversationId) {
      currentState = { conversationId, historySignature, latestSignature };
      const unreadLatest = getLatestMessageAfterUnreadDivider();
      if (unreadLatest?.type === 'user' && unreadLatest?.content) {
        const history = getHistory(10);
        if (history.length) emitAutoReply(conversationId, history, 'current-chat-unread');
      }
      return true;
    }
    if (!preview.length || currentState.historySignature === historySignature) return false;
    currentState.historySignature = historySignature;
    currentState.latestSignature = latestSignature;
    const history = getHistory(10);
    if (!latest?.content || !history.length) return true;
    if (latest.type === 'user') {
      emitAutoReply(conversationId, history, 'current-chat-incoming');
    } else if (latest.type === 'assistant') {
      emitAgentMessage(conversationId, history, 'current-chat-agent-message');
    }
    return true;
  };

  const processOneUnreadConversation = async () => {
    if (!isPageVisible() || unreadRunning) return false;
    const now = Date.now();
    processedUnreadConversationIds.forEach((time, id) => {
      if (now - time > 60000) processedUnreadConversationIds.delete(id);
    });
    const targetInfo = getUnreadItems()
      .map((item) => ({ item, conversationId: safeText(ctx.getContent_ChatId_ByFriendListItem?.(item)) }))
      .find(({ conversationId }) => conversationId && !processedUnreadConversationIds.has(conversationId));
    if (!targetInfo) return false;
    unreadRunning = true;
    processedUnreadConversationIds.set(targetInfo.conversationId, Date.now());
    try {
      targetInfo.item.scrollIntoView?.({ block: 'center' });
      targetInfo.item.click?.();
      await waitUntil(
        () => safeText(ctx.getContent_ChatId_CurrentChat?.()) === targetInfo.conversationId,
        { timeoutMs: 10000, intervalMs: 220 },
      );
      await waitUntil(() => getHistory(3).length, { timeoutMs: 6000, intervalMs: 300 });
      const history = getHistory(10);
      const latest = history[history.length - 1];
      if (latest?.type === 'user' && latest?.content) {
        emitAutoReply(targetInfo.conversationId, history, 'unread-conversation');
      }
      return true;
    } catch (error) {
      console.error('[Line_ScriptGuide] unread auto reply failed:', error);
      return true;
    } finally {
      unreadRunning = false;
    }
  };

  const clearTimers = () => {
    if (currentTimer) window.clearTimeout(currentTimer);
    if (unreadTimer) window.clearTimeout(unreadTimer);
    currentTimer = null;
    unreadTimer = null;
  };

  const scheduleTimers = () => {
    if (!started || !isPageVisible() || currentTimer || unreadTimer) return;
    const tickCurrent = async () => {
      currentTimer = null;
      await processCurrentConversation().catch((error) => console.error('[Line_ScriptGuide] current tick failed:', error));
      if (started && isPageVisible()) currentTimer = window.setTimeout(tickCurrent, 1200);
    };
    const tickUnread = async () => {
      unreadTimer = null;
      await processOneUnreadConversation().catch((error) => console.error('[Line_ScriptGuide] unread tick failed:', error));
      if (started && isPageVisible()) unreadTimer = window.setTimeout(tickUnread, 3000);
    };
    currentTimer = window.setTimeout(tickCurrent, 0);
    unreadTimer = window.setTimeout(tickUnread, 600);
  };

  const handleVisibilityChange = () => {
    if (!started) return;
    if (isPageVisible()) scheduleTimers();
    else clearTimers();
  };

  const ensureLockOverlay = () => {
    if (lockOverlay?.isConnected) return lockOverlay;
    const overlay = document.createElement('div');
    overlay.setAttribute('data-chat365-script-guide-contact-lock', '1');
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'display:none',
      'z-index:2147483000',
      'background:rgba(255,255,255,0.56)',
      'backdrop-filter:blur(1px)',
      'cursor:wait',
      'pointer-events:auto',
      'user-select:none',
      'box-sizing:border-box',
    ].join(';');
    const label = document.createElement('div');
    label.textContent = 'AI \u6b63\u5728\u81ea\u52a8\u56de\u590d\uff0c\u6682\u4e0d\u53ef\u64cd\u4f5c';
    label.style.cssText = [
      'position:absolute',
      'left:50%',
      'top:50%',
      'transform:translate(-50%,-50%)',
      'padding:8px 14px',
      'border-radius:999px',
      'background:rgba(255,255,255,0.96)',
      'border:1px solid rgba(0,0,0,0.08)',
      'box-shadow:0 8px 24px rgba(0,0,0,0.16)',
      'font:13px/1.4 Arial,sans-serif',
      'color:#333',
      'white-space:nowrap',
    ].join(';');
    overlay.appendChild(label);
    document.body?.appendChild(overlay);
    lockOverlay = overlay;
    return overlay;
  };

  const clearLockOverlay = () => {
    if (lockAutoReleaseTimer) window.clearTimeout(lockAutoReleaseTimer);
    lockAutoReleaseTimer = null;
    lockOverlay?.remove?.();
    lockOverlay = null;
  };

  ctx.beginScriptGuideFriendListLock = (lockKey = 'default', ttlMs = 120000) => {
    lockKeys.add(String(lockKey || 'default'));
    const overlay = ensureLockOverlay();
    overlay.style.display = 'block';
    if (lockAutoReleaseTimer) window.clearTimeout(lockAutoReleaseTimer);
    lockAutoReleaseTimer = window.setTimeout(() => {
      lockKeys.clear();
      clearLockOverlay();
    }, Math.max(10000, Number(ttlMs) || 120000));
    return true;
  };

  ctx.endScriptGuideFriendListLock = (lockKey = 'default') => {
    lockKeys.delete(String(lockKey || 'default'));
    if (lockKeys.size > 0) return true;
    clearLockOverlay();
    return true;
  };

  ctx.clearScriptGuideFriendListLock = () => {
    lockKeys.clear();
    clearLockOverlay();
    return true;
  };

  ctx.setupScriptGuideAutoReply = () => {
    if (started) return;
    started = true;
    document.addEventListener('visibilitychange', handleVisibilityChange);
    scheduleTimers();
  };

  ctx.stopScriptGuideAutoReply = () => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    clearTimers();
    unreadRunning = false;
    started = false;
    currentState = { conversationId: '', historySignature: '', latestSignature: '' };
  };
})();
