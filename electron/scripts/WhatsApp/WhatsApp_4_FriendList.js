/**
 * WhatsApp 用户画像：左侧会话列表昵称展示、聊天头部昵称展示、保存画像后的即时刷新。
 */
(() => {
  const ctx = window.__chat365_wa_ctx;
  if (!ctx?.ipc) return;
  if (window._state_wa_?.friendListBound) return;
  (window._state_wa_ = window._state_wa_ || {}).friendListBound = true;

  const PERSONA_DEBOUNCE_MS = 350;
  const SYSTEM_NAME_ATTR = 'data-chat365-wa-system-name';
  const PERSONA_ITEM_ID_ATTR = 'chat_365_friend_item_id';
  const PERSONA_ITEM_NICK_ATTR = 'chat_365_friend_item_nickName';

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
    if (!headerName) return { synced: false, reason: '未找到 WhatsApp 聊天头部昵称节点' };
    if (!headerName.getAttribute(SYSTEM_NAME_ATTR)) {
      headerName.setAttribute(SYSTEM_NAME_ATTR, String(headerName.textContent || '').trim());
    }
    headerName.textContent = String(nextLabel || '').trim();
    return { synced: true };
  };

  const applyPersonaLabelToListItem = (item, appId, nickRemark) => {
    if (!item || !appId) return false;
    const nickEl = ctx.getElement_nickname_ByFriendListItem?.(item);
    if (!nickEl) return false;
    const systemName = resolveSystemNameForNickEl(nickEl);
    const nextText = formatPersonaLabel(systemName, nickRemark);
    if (!nextText) return false;
    nickEl.textContent = nextText;
    if (typeof nickEl.setAttribute === 'function') nickEl.setAttribute('title', nextText);
    item.setAttribute(PERSONA_ITEM_ID_ATTR, String(appId));
    item.setAttribute(PERSONA_ITEM_NICK_ATTR, String(nickRemark || '').trim());
    const cur = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
    if (cur && String(cur) === String(appId)) syncChatHeaderNickname(nextText);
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

  const loadPersonaSummariesFromDb = async (appIds) => {
    if (!Array.isArray(appIds) || !appIds.length) return;
    try {
      const local = await ctx.invokeWithPlatform('controller.facebookCtr.getFbUserPersonaSummariesByAppIds', { appIds });
      if (local?.success && Array.isArray(local.data)) applySummariesToSidebar(local.data);
    } catch (_) {}
  };

  const loadPersonaProfilesFromNet = async (appIds) => {
    if (!Array.isArray(appIds) || !appIds.length) return;
    try {
      const remote = await ctx.invokeWithPlatform('controller.facebookCtr.listFbProfilesAndSyncDb', {
        appIds,
        platform: ctx.SHELL_PLATFORM || 'WhatsApp',
      });
      if (remote?.success && Array.isArray(remote.data)) {
        applySummariesToSidebar(remote.data.map((row) => ({ appId: row.appId, nickName: row.nickName })));
      }
    } catch (_) {}
  };

  const collectSidebarEntries = () =>
    (ctx.getElements_FriendListItem?.() || [])
      .map((item) => {
        const chatId = String(ctx.getContent_ChatId_ByFriendListItem?.(item) || '').trim();
        const nickEl = ctx.getElement_nickname_ByFriendListItem?.(item);
        const name = String(nickEl?.getAttribute?.('title') || nickEl?.textContent || '').trim();
        const avatar = String(ctx.getElement_headImg_ByFriendListItem?.(item)?.getAttribute?.('src') || '').trim();
        const selected = String(item.querySelector?.('[aria-selected="true"]') ? 'true' : item.getAttribute?.('aria-selected') || '').toLowerCase() === 'true';
        return { chatId, name, avatar, selected };
      })
      .filter((entry) => entry.chatId);

  const refreshSidebarPersona = async ({ withRemote = false } = {}) => {
    const appIds = typeof ctx.getContent_AllChatId === 'function' ? ctx.getContent_AllChatId() : [];
    await loadPersonaSummariesFromDb(appIds);
    if (withRemote) await loadPersonaProfilesFromNet(appIds);
  };

  const syncCurrentConversationToShell = () => {
    try {
      const chatId = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
      if (!chatId) return;
      ctx.ipc.send('chat-id-change', {
        platform: ctx.SHELL_PLATFORM || 'WhatsApp',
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
    const label = String(nickEl?.getAttribute?.('title') || nickEl?.textContent || '').trim();
    if (!label) return false;
    syncChatHeaderNickname(label);
    return true;
  };

  const setupFriendListPersonaSync = () => {
    let scheduled = false;
    let observer = null;
    let remoteLoadedOnce = false;
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      window.setTimeout(() => {
        scheduled = false;
        syncCurrentConversationToShell();
        refreshSidebarPersona({ withRemote: !remoteLoadedOnce }).finally(() => {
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
      observer = new MutationObserver(schedule);
      wrap.addEventListener(
        'click',
        (event) => {
          const item = event.target?.closest?.('[data-testid^="list-item-"]');
          if (!item || !wrap.contains(item)) return;
          window.setTimeout(() => syncCurrentHeaderFromSidebar(), 160);
          window.setTimeout(() => syncCurrentHeaderFromSidebar(), 600);
          window.setTimeout(() => syncCurrentHeaderFromSidebar(), 1200);
        },
        true,
      );
      observer.observe(wrap, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-selected', 'title', 'src', 'style'],
      });
      schedule();
    };
    bind();
    ctx.addEventListenerOnRouteChange?.(schedule);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') schedule();
    });
  };

  try {
    ctx.ipc.on('update-contact-nickname', (_event, data) => {
      const platform = String(data?.platform || '').trim();
      if (platform !== 'WhatsApp') return;
      const appId = String(data?.appId || data?.phone || '').trim();
      const nickname = String(data?.nickname || '').trim();
      if (!appId || !nickname) return;
      try {
        ctx.invokeWithPlatform('controller.facebookCtr.upsertFbUserPersonaNickName', {
          appId,
          nickName: nickname,
        }).catch(() => {});
      } catch (_) {}
      const item = ctx.getElement_FriendListItem_ByChatId?.(appId);
      if (item) applyPersonaLabelToListItem(item, appId, nickname);
      const cur = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
      if (cur && String(cur) === appId) {
        const headerName = ctx.getElement_CurrentChatHeaderName?.();
        const systemName = resolveSystemNameForNickEl(headerName);
        syncChatHeaderNickname(formatPersonaLabel(systemName, nickname));
      }
    });
  } catch (_) {}

  ctx.whatsAppCollectSidebarEntries = collectSidebarEntries;
  ctx.whatsAppRefreshSidebarPersona = refreshSidebarPersona;
  ctx.whatsAppApplyPersonaLabelToListItem = applyPersonaLabelToListItem;
  ctx.whatsAppSyncChatHeaderNickname = syncChatHeaderNickname;
  ctx.setupFriendListPersonaSync = setupFriendListPersonaSync;
})();
