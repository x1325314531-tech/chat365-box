/**
 * X DM 用户画像：左侧会话列表昵称展示、聊天头部昵称展示、保存画像后的即时刷新。
 * 性能：appIds / chatId 快照去重 + 内存缓存，避免 MutationObserver 反复打库。
 */
(() => {
  const ctx = window.__chat365_x_ctx;
  if (!ctx?.ipc) return;
  if (window._state_x_?.friendListBound) return;
  (window._state_x_ = window._state_x_ || {}).friendListBound = true;

  const LOG_PREFIX = '[X_4_FriendList]';
  const PERSONA_DEBOUNCE_MS = 500;
  const SYSTEM_NAME_ATTR = 'data-chat365-x-system-name';
  const PERSONA_ITEM_ID_ATTR = 'chat_365_friend_item_id';
  const PERSONA_ITEM_NICK_ATTR = 'chat_365_friend_item_nickName';

  /** 最近一次成功查库对应的 appIds 快照 */
  let lastAppIdsKey = '';
  /** 最近一次查库/远端结果，供 DOM 重绘时本地回填（不再打库） */
  let lastSummaries = [];
  /** 最近一次上报给壳层的当前会话，相同则跳过 chat-id-change */
  let lastEmittedChatId = '';
  /** 合并并发查库 */
  let dbInflight = null;

  const toAppIdsKey = (appIds) =>
    (Array.isArray(appIds) ? appIds : [])
      .map((x) => String(x || '').trim())
      .filter(Boolean)
      .sort()
      .join('\u0001');

  const resolveSystemNameForNickEl = (nickEl) => {
    if (!nickEl) return '';
    let stored = nickEl.getAttribute(SYSTEM_NAME_ATTR);
    if (stored) return stored;
    const raw = String(nickEl.textContent || '').trim();
    const m = raw.match(/^([\s\S]+?)（([\s\S]+)）\s*$/);
    stored = m ? m[2].trim() : raw;
    nickEl.setAttribute(SYSTEM_NAME_ATTR, stored);
    return stored;
  };

  const formatPersonaLabel = (systemName, nickRemark) => {
    const remark = String(nickRemark || '').trim();
    const sys = String(systemName || '').trim();
    return remark ? `${remark}（${sys || remark}）` : sys;
  };

  const syncChatHeaderNickname = (nextLabel) => {
    const headerName = ctx.getElement_CurrentChatHeaderName?.();
    if (!headerName) return { synced: false, reason: '未找到 X 聊天头部昵称节点' };
    if (!headerName.getAttribute(SYSTEM_NAME_ATTR)) {
      headerName.setAttribute(SYSTEM_NAME_ATTR, String(headerName.textContent || '').trim());
    }
    const text = String(nextLabel || '').trim();
    if (headerName.textContent === text) return { synced: true };
    headerName.textContent = text;
    return { synced: true };
  };

  const applyPersonaLabelToListItem = (item, appId, nickRemark) => {
    if (!item || !appId) return false;
    const nickEl = ctx.getElement_nickname_ByFriendListItem?.(item);
    if (!nickEl) return false;
    const systemName = resolveSystemNameForNickEl(nickEl);
    const nextText = formatPersonaLabel(systemName, nickRemark);
    if (!nextText) return false;
    const nickStr = String(nickRemark || '').trim();
    // 已写过相同备注则跳过，减少 DOM 抖动再次触发 Observer
    if (
      nickEl.textContent === nextText &&
      item.getAttribute(PERSONA_ITEM_ID_ATTR) === String(appId) &&
      item.getAttribute(PERSONA_ITEM_NICK_ATTR) === nickStr
    ) {
      return true;
    }
    nickEl.textContent = nextText;
    item.setAttribute(PERSONA_ITEM_ID_ATTR, String(appId));
    item.setAttribute(PERSONA_ITEM_NICK_ATTR, nickStr);
    const cur = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
    if (cur && String(cur) === String(appId)) {
      syncChatHeaderNickname(nextText);
    }
    return true;
  };

  const applySummariesToSidebar = (rows) => {
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      const appId = String(row.appId || '').trim();
      const nick = String(row.nickName || '').trim();
      if (!appId || !nick) continue;
      const item = ctx.getElement_FriendListItem_ByChatId?.(appId);
      if (item) applyPersonaLabelToListItem(item, appId, nick);
    }
  };

  const upsertSummaryCache = (appId, nickName) => {
    const id = String(appId || '').trim();
    const nick = String(nickName || '').trim();
    if (!id || !nick) return;
    const next = lastSummaries.filter((row) => String(row.appId || '').trim() !== id);
    next.push({ appId: id, nickName: nick });
    lastSummaries = next;
  };

  const loadPersonaSummariesFromDb = async (appIds) => {
    if (!Array.isArray(appIds) || !appIds.length) return false;
    try {
      const local = await ctx.invokeWithPlatform('controller.userProfileCtr.getFbUserPersonaSummariesByAppIds', {
        appIds,
      });
      if (!(local?.success && Array.isArray(local.data))) return false;
      // 合并而非整表替换：DB 只返回「有备注」的行，空数组时不能把远端/缓存昵称冲掉
      if (local.data.length) {
        const map = new Map();
        for (const row of lastSummaries) {
          const id = String(row?.appId || '').trim();
          if (id) map.set(id, { appId: id, nickName: String(row.nickName || '').trim() });
        }
        for (const row of local.data) {
          const id = String(row?.appId || '').trim();
          const nick = String(row?.nickName || '').trim();
          if (id && nick) map.set(id, { appId: id, nickName: nick });
        }
        const idSet = new Set(appIds.map((x) => String(x || '').trim()).filter(Boolean));
        lastSummaries = [...map.values()].filter((row) => idSet.has(row.appId) && row.nickName);
      }
      if (lastSummaries.length) applySummariesToSidebar(lastSummaries);
      return true;
    } catch (_) {
      return false;
    }
  };

  const loadPersonaProfilesFromNet = async (appIds) => {
    if (!Array.isArray(appIds) || !appIds.length) return false;
    try {
      const remote = await ctx.invokeWithPlatform('controller.userProfileCtr.listFbProfilesAndSyncDb', {
        appIds,
        platform: ctx.SHELL_PLATFORM || 'X',
      });
      if (!(remote?.success && Array.isArray(remote.data))) return false;
      if (remote.data.length) {
        const map = new Map();
        for (const row of lastSummaries) {
          const id = String(row?.appId || '').trim();
          if (id) map.set(id, { appId: id, nickName: String(row.nickName || '').trim() });
        }
        for (const row of remote.data) {
          const id = String(row?.appId || '').trim();
          const nick = String(row?.nickName || '').trim();
          if (id && nick) map.set(id, { appId: id, nickName: nick });
        }
        const idSet = new Set(appIds.map((x) => String(x || '').trim()).filter(Boolean));
        lastSummaries = [...map.values()].filter((row) => idSet.has(row.appId) && row.nickName);
        applySummariesToSidebar(lastSummaries);
      }
      return true;
    } catch (_) {
      return false;
    }
  };

  const collectSidebarEntries = () =>
    (ctx.getElements_FriendListItem?.() || [])
      .map((item) => {
        const chatId = String(ctx.getContent_ChatId_ByFriendListItem?.(item) || '').trim();
        const name = String(ctx.getElement_nickname_ByFriendListItem?.(item)?.textContent || '').trim();
        const avatar = String(ctx.getElement_headImg_ByFriendListItem?.(item)?.getAttribute?.('src') || '').trim();
        const selected = String(item.getAttribute?.('data-selected') || '').toLowerCase() === 'true';
        return { chatId, name, avatar, selected };
      })
      .filter((entry) => entry.chatId);

  /**
   * @param {{ withRemote?: boolean, forceDb?: boolean }} [options]
   * - withRemote：首次拉远端画像
   * - forceDb：路由切换等场景强制重新查库
   */
  const refreshSidebarPersona = async ({ withRemote = false, forceDb = false } = {}) => {
    const appIds = typeof ctx.getContent_AllChatId === 'function' ? ctx.getContent_AllChatId() : [];
    if (!Array.isArray(appIds) || !appIds.length) return;

    const key = toAppIdsKey(appIds);
    // 列表会话集合未变：只把缓存昵称回填到可能被 SPA 重建的 DOM，不再 SELECT
    if (!forceDb && !withRemote && key === lastAppIdsKey) {
      if (lastSummaries.length) applySummariesToSidebar(lastSummaries);
      return;
    }

    // 等待进行中的查库；结束后若快照已对齐则直接回填
    while (dbInflight) {
      await dbInflight;
      if (!forceDb && !withRemote && key === lastAppIdsKey) {
        if (lastSummaries.length) applySummariesToSidebar(lastSummaries);
        return;
      }
    }

    let resolveInflight = null;
    dbInflight = new Promise((resolve) => {
      resolveInflight = resolve;
    });

    try {
      console.log(LOG_PREFIX, 'loadPersonaSummariesFromDb', appIds.length);
      const ok = await loadPersonaSummariesFromDb(appIds);
      // 只有成功才打快照，失败允许下次 Mutation 重试
      if (ok) lastAppIdsKey = key;
      if (withRemote) await loadPersonaProfilesFromNet(appIds);
    } finally {
      resolveInflight?.();
      dbInflight = null;
    }
  };

  const syncCurrentConversationToShell = () => {
    try {
      const chatId = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
      if (!chatId || chatId === lastEmittedChatId) return;
      lastEmittedChatId = chatId;
      ctx.ipc.send('chat-id-change', {
        platform: ctx.SHELL_PLATFORM || 'X',
        chatId,
        conversationId: chatId,
      });
    } catch (_) {}
  };

  const syncCurrentHeaderFromSidebar = () => {
    const chatId = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
    if (!chatId) return false;
    const item = ctx.getElement_FriendListItem_ByChatId?.(chatId);
    if (!item) return false;
    const nickEl = ctx.getElement_nickname_ByFriendListItem?.(item);
    const label = String(nickEl?.textContent || '').trim();
    if (!label) return false;
    syncChatHeaderNickname(label);
    return true;
  };

  const setupFriendListPersonaSync = () => {
    let scheduled = false;
    let pendingOpts = { withRemote: false, forceDb: false };
    let observer = null;
    let remoteLoadedOnce = false;

    const schedule = (opts = {}) => {
      pendingOpts = {
        withRemote: pendingOpts.withRemote || !!opts.withRemote,
        forceDb: pendingOpts.forceDb || !!opts.forceDb,
      };
      if (scheduled) return;
      scheduled = true;
      window.setTimeout(() => {
        scheduled = false;
        const runOpts = pendingOpts;
        pendingOpts = { withRemote: false, forceDb: false };
        syncCurrentConversationToShell();
        refreshSidebarPersona({
          withRemote: !remoteLoadedOnce || runOpts.withRemote,
          forceDb: runOpts.forceDb,
        }).finally(() => {
          remoteLoadedOnce = true;
          syncCurrentHeaderFromSidebar();
        });
      }, PERSONA_DEBOUNCE_MS);
    };

    const bind = () => {
      const wrap = ctx.getElement_FriendListWrap?.();
      if (!wrap) {
        window.setTimeout(bind, 1000);
        return;
      }
      if (observer) observer.disconnect();
      observer = new MutationObserver(() => schedule());
      wrap.addEventListener(
        'click',
        (event) => {
          const item = event.target?.closest?.('[data-testid^="dm-conversation-item-"]');
          if (!item || !wrap.contains(item)) return;
          // SPA 切会话有延迟：清空去重后延时上报，避免仍读到旧 chatId
          lastEmittedChatId = '';
          window.setTimeout(() => {
            lastEmittedChatId = '';
            syncCurrentConversationToShell();
          }, 200);
          window.setTimeout(() => syncCurrentHeaderFromSidebar(), 120);
          window.setTimeout(() => syncCurrentHeaderFromSidebar(), 500);
          window.setTimeout(() => syncCurrentHeaderFromSidebar(), 1200);
        },
        true,
      );
      // 不监听 src：头像懒加载会狂刷 Observer；会话增减靠 childList 足够
      observer.observe(wrap, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-selected', 'href'],
      });
      schedule({ withRemote: true });
    };
    bind();
    // 路由变化时列表可能换一套会话，强制查库一次
    ctx.addEventListenerOnRouteChange?.(() => schedule({ forceDb: true }));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') schedule();
    });
  };

  try {
    ctx.ipc.on('update-contact-nickname', (_event, data) => {
      const platform = String(data?.platform || '').trim();
      if (platform !== 'X') return;
      const appId = String(data?.appId || data?.phone || '').trim();
      const nickname = String(data?.nickname || '').trim();
      if (!appId || !nickname) return;
      try {
        ctx.invokeWithPlatform('controller.userProfileCtr.upsertFbUserPersonaNickName', {
          appId,
          nickName: nickname,
        }).catch(() => {});
      } catch (_) {}
      upsertSummaryCache(appId, nickname);
      const item = ctx.getElement_FriendListItem_ByChatId?.(appId);
      if (item) {
        applyPersonaLabelToListItem(item, appId, nickname);
      }
      const cur = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
      if (cur && String(cur) === appId) {
        const headerName = ctx.getElement_CurrentChatHeaderName?.();
        const systemName = resolveSystemNameForNickEl(headerName);
        syncChatHeaderNickname(formatPersonaLabel(systemName, nickname));
      }
    });
  } catch (_) {}

  ctx.xCollectSidebarEntries = collectSidebarEntries;
  ctx.xRefreshSidebarPersona = refreshSidebarPersona;
  ctx.xApplyPersonaLabelToListItem = applyPersonaLabelToListItem;
  ctx.xSyncChatHeaderNickname = syncChatHeaderNickname;
  ctx.setupFriendListPersonaSync = setupFriendListPersonaSync;
})();
