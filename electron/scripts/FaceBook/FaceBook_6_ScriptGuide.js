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
  // 页面 visibility、当前会话状态、未读列表变动 → 触发对应的处理函数
  // 处理函数返回“本次执行是否激活（即有可处理的新消息）”指标，驱动 idle 延迟倍率，避免非静默期过度轮询。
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
    let unreadIdleTicks = 0;
    let currentIdleTicks = 0;
    let currentState = { conversationId: '', historySignature: '', latestMessageSignature: '' };
    // 页面是否可见
    const isPageVisible = () => document.visibilityState !== 'hidden' && !document.hidden;
    // 安全字符串
    const safeString = (value) => String(value == null ? '' : value).trim();
    // 计算空闲延迟
    const getIdleDelay = (baseMs, idleTicks, maxMs) => {
      const factor = idleTicks >= 8 ? 5 : idleTicks >= 4 ? 3 : idleTicks >= 2 ? 2 : 1;
      return Math.min(maxMs, baseMs * factor);
    };
    // 安全调用
    const safeCall = (name, ...args) => {
      try {
        return typeof adapter[name] === 'function' ? adapter[name](...args) : undefined;
      } catch (error) {
        console.warn(`${logPrefix} ${name} failed:`, error);
        return undefined;
      }
    };
    const canAutoReplyConversation = async (conversationId, item) => {
      if (typeof adapter.canAutoReplyConversation !== 'function') return true;
      try {
        return await adapter.canAutoReplyConversation(conversationId, item) === true;
      } catch (error) {
        console.warn(`${logPrefix} canAutoReplyConversation failed:`, error);
        return false;
      }
    };

    // 等待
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
    // 获取历史消息
    const getHistory = async (count = historyCount) => {
      const list = await Promise.resolve(safeCall('getHistory', count));
      return Array.isArray(list)
        ? list
          .map((item) => ({
            type: item?.type === 'assistant' ? 'assistant' : item?.type === 'user' ? 'user' : '',
            content: safeString(item?.content),
          }))
          .filter((item) => item.type && item.content)
        : [];
    };
    // 获取历史消息签名
    const getHistorySignature = (history) => {
      try {
        return JSON.stringify(history);
      } catch (_) {
        return '';
      }
    };
    const getMessageSignature = (message) => {
      try {
        return message?.type && message?.content ? JSON.stringify(message) : '';
      } catch (_) {
        return '';
      }
    };
  // 发送自动回复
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
    // 处理当前会话
    const processCurrentConversation = async () => {
      if (!isPageVisible()) return false;
      const conversationId = safeString(safeCall('getCurrentConversationId'));
      if (!conversationId) {
        currentState = { conversationId: '', historySignature: '', latestMessageSignature: '' };
        return false;
      }
      const previewHistory = await getHistory(currentPreviewCount);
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
      if (latest.type !== 'user' || !latest.content) {
        if (latest.type === 'assistant' && latest.content) {
          emitAgentMessage(conversationId, await getHistory(historyCount), 'current-chat-agent-message');
        }
        return true;
      }
      const history = await getHistory(historyCount);
      if (!history.length) return true;
      emitAutoReply(conversationId, history, 'current-chat-incoming');
      return true;
    };
   // 去除未读消息防重
    const pruneUnreadDedupe = () => {
      const now = Date.now();
      processedUnreadConversationIds.forEach((time, conversationId) => {
        if (now - time > unreadDedupeMs) processedUnreadConversationIds.delete(conversationId);
      });
    };
    // 处理未读消息
    const processOneUnreadConversation = async () => {
      if (!isPageVisible()) return false;
      if (unreadRunning) return true;
      pruneUnreadDedupe();
      const items = safeCall('getUnreadItems');
      let targetInfo = null;
      const unreadItems = (Array.isArray(items) ? items : []).map((item) => {
        const conversationId = safeString(safeCall('getConversationIdByItem', item));
        return { item, conversationId };
      });
      for (const info of unreadItems) {
        const { item, conversationId } = info;
        if (!conversationId || processedUnreadConversationIds.has(conversationId)) continue;
        if (!await canAutoReplyConversation(conversationId, item)) {
          processedUnreadConversationIds.set(conversationId, Date.now());
          continue;
        }
        targetInfo = info;
        break;
      }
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
        await waitUntil(async () => (await getHistory(currentPreviewCount)).length ? true : null, { timeoutMs: 6000, intervalMs: 300 });
        const history = await getHistory(historyCount);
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
    // 清除定时器
    const clearTimers = () => {
      if (unreadTimer) window.clearTimeout(unreadTimer);
      if (currentTimer) window.clearTimeout(currentTimer);
      unreadTimer = null;
      currentTimer = null;
    };  
   // 开启定时器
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
      //   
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
    // 处理可视性变化
    const handleVisibilityChange = () => {
      if (!started) return;
      if (isPageVisible()) {
        startTimers();
      } else {
        clearTimers();
      }
    };
   // 开始
    const start = () => {
      if (started) return;
      started = true;
      document.addEventListener('visibilitychange', handleVisibilityChange);
      startTimers();
    };
    // 停止
    const stop = () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearTimers();
      unreadRunning = false;
      started = false;
      unreadIdleTicks = 0;
      currentIdleTicks = 0;
      currentState = { conversationId: '', historySignature: '', latestMessageSignature: '' };
    };

    return { start, stop, processCurrentConversation, processOneUnreadConversation };
  };

  window.__chat365_createScriptGuideAutoReply =
    window.__chat365_createScriptGuideAutoReply || createScriptGuideAutoReply;

  const ctx = window.__chat365_fb_ctx;
  if (!ctx?.ipc) return;
  const SCRIPT_GUIDE_CONFIG_TABLE = 'script_guide_persona_config';
  const SCRIPT_GUIDE_PLATFORM = 'FaceBook';
  const scriptGuideFriendListLockKeys = new Set();
  let scriptGuideFriendListLockOverlay = null;
  let scriptGuideFriendListLockTimer = null;
  let scriptGuideFriendListLockAutoReleaseTimer = null;
  const parseScriptGuidePersonaConfig = (raw) => {
    if (!raw) return null;
    try {
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch (_) {
      return null;
    }
  };
  const readScriptGuidePersonaConfigRows = async () => {
    if (typeof window.electronAPI?.dbGetAll === 'function') {
      return await window.electronAPI.dbGetAll(SCRIPT_GUIDE_CONFIG_TABLE);
    }
    if (typeof ctx.ipc?.invoke === 'function') {
      return await ctx.ipc.invoke('db-get-all', { tableName: SCRIPT_GUIDE_CONFIG_TABLE });
    }
    return [];
  };
  const getScriptGuideRowTime = (row) => {
    const time = Number(row?.updated_at || row?.updateTime || row?.updatedAt || 0);
    return Number.isFinite(time) ? time : 0;
  };
  const isScriptGuideAutoReplyEnabledForConversation = async (conversationId) => {
    const normalizedConversationId = String(conversationId || '').trim();
    if (!normalizedConversationId) return false;
    try {
      const rows = await readScriptGuidePersonaConfigRows();
      const currentUserId = String(ctx.getContent_UserId?.() || '').trim();
      const configs = (Array.isArray(rows) ? rows : [])
        .map((row) => ({ row, cache: parseScriptGuidePersonaConfig(row?.config_json) }))
        .filter(({ row, cache }) => (
          cache
          && String(row?.platform || '') === SCRIPT_GUIDE_PLATFORM
          && String(row?.session_id || '') === normalizedConversationId
        ));
      const matchedUserConfigs = currentUserId
        ? configs.filter(({ row }) => (
          String(row?.user_id || '').trim() === currentUserId
          || String(row?.account_id || '').trim() === currentUserId
        ))
        : [];
      const latest = (matchedUserConfigs.length ? matchedUserConfigs : configs)
        .sort((a, b) => getScriptGuideRowTime(b.row) - getScriptGuideRowTime(a.row))[0];
      return latest?.cache?.autoReply === true;
    } catch (error) {
      console.warn('[FaceBook_ScriptGuide] read auto reply setting failed:', error);
      return false;
    }
  };
 // 停止脚本引导好友列表事件
  const stopScriptGuideFriendListEvent = (event) => {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation?.();
  };
// 获取脚本引导好友列表锁主机
  const getScriptGuideFriendListLockHost = () =>
    document.querySelector('div[id^="mount_0_0_"]') ||
    document.getElementById('facebook') ||
    document.body;
// 确保脚本引导好友列表锁样式
  const ensureScriptGuideFriendListLockHostStyle = (host) => {
    if (!host || host === document.body) return;
    const style = window.getComputedStyle(host);
    if (style.position === 'static') {
      host.setAttribute('data-chat365-script-guide-lock-positioned', '1');
      host.style.position = 'relative';
    }
  };
// 更新脚本引导好友列表锁叠加层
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

  // 确保脚本引导好友列表锁叠加层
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

  // 清除脚本引导好友列表锁叠加层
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
  // 开始脚本引导好友列表锁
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

  // 结束脚本引导好友列表锁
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
  ctx.scriptGuideAutoReply = createScriptGuideAutoReply({
    platform: 'FaceBook',
    getCurrentConversationId: () => ctx.getContent_ChatId_CurrentChat?.(),
    getHistory: (count = 10) => {
      if (typeof ctx.getLatestConversationMessageHistory === 'function') {
        return ctx.getLatestConversationMessageHistory(count, {
          filterPureEmoji: true,
          filterPureNumber: false,
          includeImages: true,
        });
      }
      return ctx.getLatestConversationMessageTexts?.(count, {
        filterPureEmoji: true,
        filterPureNumber: false,
      }) || [];
    },
    getUnreadItems: () => ctx.getElements_UnreadFriendListItem?.() || [],
    getConversationIdByItem: (item) => ctx.getContent_ChatId_ByFriendListItem?.(item),
    canAutoReplyConversation: (conversationId) => isScriptGuideAutoReplyEnabledForConversation(conversationId),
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
