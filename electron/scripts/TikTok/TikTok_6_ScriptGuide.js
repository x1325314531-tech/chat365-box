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
        if (latest.type !== 'user' || !latest.content) return;
        emitAutoReply(conversationId, history, 'current-chat-incoming');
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
    });

  window.__chat365_createScriptGuideAutoReply =
    window.__chat365_createScriptGuideAutoReply || createScriptGuideAutoReply;

  const ctx = window.__chat365_tiktok_ctx;
  if (!ctx?.ipc || ctx.scriptGuideAutoReply) return;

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
    getHistory: () => ctx.getLatestConversationMessageTexts?.(10, {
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
