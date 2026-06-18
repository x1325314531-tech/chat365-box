/**
 * Zalo 用户画像：左侧会话列表昵称展示、聊天头部昵称展示、保存画像后的即时刷新。
 */
(() => {
  const ctx = window.__chat365_zalo_ctx;
  if (!ctx?.ipc) return;
  if (window._state_zalo_?.friendListBound) return;
  (window._state_zalo_ = window._state_zalo_ || {}).friendListBound = true;

  const PERSONA_DEBOUNCE_MS = 500;
  const SYSTEM_NAME_ATTR = 'data-chat365-zalo-system-name';
  const PERSONA_ITEM_ID_ATTR = 'chat_365_zalo_friend_item_id';
  const PERSONA_ITEM_NICK_ATTR = 'chat_365_zalo_friend_item_nickName';

  const personaNickByKey = new Map();
  let headerResyncSeq = 0;
  let headerResyncTimeouts = [];

  const getUidCached = () => String(ctx.getContent_UserIdCached?.() || ctx.getContent_UserId?.() || '').trim();
  const collectKeysForConversation = (convId) =>
    ctx.collectPersonaKeysForConversation?.(convId, getUidCached()) || [String(convId || '').trim()].filter(Boolean);

  const rememberPersonaNick = (appId, nickName) => {
    const nick = String(nickName || '').trim();
    if (!nick) return;
    collectKeysForConversation(appId).forEach((key) => personaNickByKey.set(key, nick));
    const raw = String(appId || '').trim();
    if (raw) personaNickByKey.set(raw, nick);
  };

  const conversationMatchesAppId = (convId, appId) => {
    const target = String(appId || '').trim();
    const cur = String(convId || '').trim();
    if (!target || !cur) return false;
    return cur === target || collectKeysForConversation(cur).includes(target);
  };

  const normalizeDisplayText = (text) => String(text || '').replace(/\u00a0/g, ' ').trim();

  const resolveSystemNameForNickEl = (nickEl) => {
    if (!nickEl) return '';
    let stored = nickEl.getAttribute(SYSTEM_NAME_ATTR);
    if (stored) return stored;
    const raw = normalizeDisplayText(nickEl.textContent);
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
    if (!headerName) return { synced: false, reason: '未找到 Zalo 聊天头部昵称节点' };
    const label = normalizeDisplayText(nextLabel);
    if (!label) return { synced: false };
    if (!headerName.getAttribute(SYSTEM_NAME_ATTR)) {
      headerName.setAttribute(SYSTEM_NAME_ATTR, normalizeDisplayText(headerName.textContent));
    }
    if (normalizeDisplayText(headerName.textContent) === label) return { synced: true };
    headerName.textContent = label;
    return { synced: true };
  };

  const applyPersonaLabelToListItem = (item, appId, nickRemark) => {
    if (!item || !appId) return false;
    const nickEl = ctx.getElement_nickname_ByFriendListItem?.(item);
    if (!nickEl) return false;
    const convId = String(ctx.getContent_ChatId_ByFriendListItem?.(item) || appId).trim();
    const systemName = resolveSystemNameForNickEl(nickEl);
    const nextText = formatPersonaLabel(systemName, nickRemark);
    if (!nextText) return false;
    if (normalizeDisplayText(nickEl.textContent) !== nextText) {
      nickEl.textContent = nextText;
    }
    item.setAttribute(PERSONA_ITEM_ID_ATTR, convId);
    item.setAttribute(PERSONA_ITEM_NICK_ATTR, String(nickRemark || '').trim());
    const cur = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
    if (cur && conversationMatchesAppId(cur, convId || appId)) {
      syncChatHeaderNickname(nextText);
    }
    return true;
  };

  const findListItemForPersonaRow = (appId) => {
    const target = String(appId || '').trim();
    if (!target) return null;
    const direct = ctx.getElement_FriendListItem_ByChatId?.(target);
    if (direct) return direct;
    for (const item of ctx.getElements_FriendListItem?.() || []) {
      const convId = String(ctx.getContent_ChatId_ByFriendListItem?.(item) || '').trim();
      if (collectKeysForConversation(convId).includes(target)) return item;
    }
    return null;
  };

  const resolvePersonaLabelForConversation = (convId) => {
    const chatId = String(convId || '').trim();
    if (!chatId) return '';
    const item = findListItemForPersonaRow(chatId);
    if (item) {
      const nickEl = ctx.getElement_nickname_ByFriendListItem?.(item);
      const label = normalizeDisplayText(nickEl?.textContent);
      if (label) return label;
      const remarkOnly = String(item.getAttribute(PERSONA_ITEM_NICK_ATTR) || '').trim();
      if (remarkOnly && nickEl) {
        return formatPersonaLabel(resolveSystemNameForNickEl(nickEl), remarkOnly);
      }
    }
    for (const key of collectKeysForConversation(chatId)) {
      const nick = personaNickByKey.get(key);
      if (!nick) continue;
      const headerName = ctx.getElement_CurrentChatHeaderName?.();
      return formatPersonaLabel(resolveSystemNameForNickEl(headerName), nick);
    }
    return '';
  };

  const syncCurrentHeaderFromSidebar = () => {
    const chatId = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
    if (!chatId) return false;
    const label = resolvePersonaLabelForConversation(chatId);
    if (!label) return false;
    return syncChatHeaderNickname(label).synced;
  };

  const scheduleHeaderResync = (label, convId) => {
    const nextLabel = normalizeDisplayText(label);
    const targetId = String(convId || '').trim();
    if (!nextLabel || !targetId) return;

    headerResyncSeq += 1;
    const resyncSeq = headerResyncSeq;
    headerResyncTimeouts.forEach((x) => window.clearTimeout(x));
    headerResyncTimeouts = [];

    const trySync = () => {
      if (resyncSeq !== headerResyncSeq) return false;
      const cur = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
      if (!cur || !conversationMatchesAppId(cur, targetId)) return false;
      syncChatHeaderNickname(nextLabel);
      return true;
    };

    const runDeferred = () => {
      trySync();
      let n = 0;
      const id = window.setInterval(() => {
        n += 1;
        if (trySync() || n >= 50) window.clearInterval(id);
      }, 50);
    };
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(runDeferred);
    });
    [200, 500, 1200].forEach((ms) => {
      headerResyncTimeouts.push(
        window.setTimeout(() => {
          trySync();
        }, ms),
      );
    });
  };

  const applySummariesToSidebar = (rows) => {
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      const appId = String(row.appId || '').trim();
      const nick = String(row.nickName || '').trim();
      if (!appId || !nick) continue;
      rememberPersonaNick(appId, nick);
      const item = findListItemForPersonaRow(appId);
      if (item) applyPersonaLabelToListItem(item, appId, nick);
    }
  };

  const reapplyCachedPersonasToVisibleList = () => {
    if (!personaNickByKey.size) return;
    for (const item of ctx.getElements_FriendListItem?.() || []) {
      const convId = String(ctx.getContent_ChatId_ByFriendListItem?.(item) || '').trim();
      for (const key of collectKeysForConversation(convId)) {
        const nick = personaNickByKey.get(key);
        if (nick) {
          applyPersonaLabelToListItem(item, convId, nick);
          break;
        }
      }
    }
    syncCurrentHeaderFromSidebar();
  };

  const collectPersonaLookupIds = () => {
    const seen = new Set();
    const ids = [];
    const push = (id) => {
      const v = String(id || '').trim();
      if (!v || seen.has(v)) return;
      seen.add(v);
      ids.push(v);
    };
    (ctx.getContent_AllChatId?.() || []).forEach((convId) => collectKeysForConversation(convId).forEach(push));
    const cur = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
    if (cur) collectKeysForConversation(cur).forEach(push);
    return ids;
  };

  const loadPersonaSummariesFromDb = async (appIds) => {
    if (!Array.isArray(appIds) || !appIds.length) return;
    try {
      const local = await ctx.invokeWithPlatform('controller.userProfileCtr.getFbUserPersonaSummariesByAppIds', {
        appIds,
        platform: ctx.SHELL_PLATFORM || 'Zalo',
      });
      if (local?.success && Array.isArray(local.data)) applySummariesToSidebar(local.data);
    } catch (_) {}
  };

  const loadPersonaProfilesFromNet = async (appIds) => {
    if (!Array.isArray(appIds) || !appIds.length) return;
    try {
      const userId = getUidCached();
      const remote = await ctx.invokeWithPlatform('controller.userProfileCtr.listFbProfilesAndSyncDb', {
        appIds,
        platform: ctx.SHELL_PLATFORM || 'Zalo',
        userId,
      });
      if (remote?.success && Array.isArray(remote.data)) {
        applySummariesToSidebar(
          remote.data.map((row) => ({
            appId: row.appId,
            nickName: row.nickName,
          })),
        );
      }
    } catch (_) {}
  };

  const setupFriendListPersonaSync = () => {
    if (window._state_zalo_?.friendListPersonaSync) return;
    (window._state_zalo_ = window._state_zalo_ || {}).friendListPersonaSync = true;

    let timer = 0;
    let listObserver = null;
    let headerObserver = null;
    let remoteLoadedOnce = false;
    let running = false;

    const runPipeline = async () => {
      if (running) return;
      running = true;
      try {
        reapplyCachedPersonasToVisibleList();
        const appIds = collectPersonaLookupIds();
        await loadPersonaSummariesFromDb(appIds);
        if (!remoteLoadedOnce) {
          remoteLoadedOnce = true;
          await loadPersonaProfilesFromNet(appIds);
        }
        syncCurrentHeaderFromSidebar();
      } finally {
        running = false;
      }
    };

    const schedule = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = 0;
        runPipeline().catch(() => {});
      }, PERSONA_DEBOUNCE_MS);
    };

    const onConversationListClick = (event) => {
      const wrap = document.querySelector('#conversationListId');
      if (!wrap || event.currentTarget !== wrap) return;
      const item = event.target?.closest?.('.msg-item[anim-data-id]');
      if (!item || !wrap.contains(item)) return;
      const convId = String(ctx.getContent_ChatId_ByFriendListItem?.(item) || '').trim();
      const nickEl = ctx.getElement_nickname_ByFriendListItem?.(item);
      let label = normalizeDisplayText(nickEl?.textContent);
      const remarkOnly = String(item.getAttribute(PERSONA_ITEM_NICK_ATTR) || '').trim();
      if (!label && remarkOnly && nickEl) {
        label = formatPersonaLabel(resolveSystemNameForNickEl(nickEl), remarkOnly);
      }
      if (!convId || !label) {
        window.setTimeout(() => syncCurrentHeaderFromSidebar(), 200);
        return;
      }
      scheduleHeaderResync(label, convId);
    };

    const bindListObserver = () => {
      const wrap = document.querySelector('#conversationListId');
      if (!wrap) {
        window.setTimeout(bindListObserver, 1500);
        return;
      }
      if (listObserver) listObserver.disconnect();
      listObserver = new MutationObserver(() => schedule());
      listObserver.observe(wrap, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['class', 'anim-data-id'],
      });
      wrap.removeEventListener('click', onConversationListClick, true);
      wrap.addEventListener('click', onConversationListClick, true);
      schedule();
    };

    const bindHeaderObserver = () => {
      const header = document.querySelector('#header');
      if (!header) {
        window.setTimeout(bindHeaderObserver, 1500);
        return;
      }
      if (headerObserver) headerObserver.disconnect();
      headerObserver = new MutationObserver(() => {
        window.setTimeout(() => syncCurrentHeaderFromSidebar(), 80);
      });
      headerObserver.observe(header, {
        subtree: true,
        childList: true,
        characterData: true,
      });
    };

    bindListObserver();
    bindHeaderObserver();
    ctx.addEventListenerOnRouteChange?.(schedule);
    ctx.addEventListenerOnConversationChange?.(() => {
      schedule();
      window.setTimeout(() => syncCurrentHeaderFromSidebar(), 200);
      window.setTimeout(() => syncCurrentHeaderFromSidebar(), 600);
    });
  };

  try {
    ctx.ipc.on('update-contact-nickname', (_event, data) => {
      const platform = String(data?.platform || '').trim();
      if (platform !== 'Zalo') return;
      const appId = String(data?.appId || data?.phone || '').trim();
      const nickname = String(data?.nickname || '').trim();
      if (!appId || !nickname) return;
      rememberPersonaNick(appId, nickname);
      try {
        ctx
          .invokeWithPlatform('controller.userProfileCtr.upsertFbUserPersonaNickName', {
            appId,
            nickName: nickname,
            platform: ctx.SHELL_PLATFORM || 'Zalo',
          })
          .catch(() => {});
      } catch (_) {}
      const item = findListItemForPersonaRow(appId);
      if (item) applyPersonaLabelToListItem(item, appId, nickname);
      const cur = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
      if (cur && conversationMatchesAppId(cur, appId)) {
        const headerName = ctx.getElement_CurrentChatHeaderName?.();
        const label = formatPersonaLabel(resolveSystemNameForNickEl(headerName), nickname);
        syncChatHeaderNickname(label);
        scheduleHeaderResync(label, cur);
      }
    });
  } catch (_) {}

  ctx.setupFriendListPersonaSync = setupFriendListPersonaSync;
  ctx.syncZaloChatHeaderFromPersona = syncCurrentHeaderFromSidebar;
})();
