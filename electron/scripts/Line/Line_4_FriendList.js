/**
 * Line 用户画像：左侧会话列表昵称展示、聊天头部昵称展示、保存画像后的即时刷新。
 */
(() => {
  const ctx = window.__chat365_line_ctx;
  if (!ctx?.ipc) return;
  if (window._state_line_?.friendListBound) return;
  (window._state_line_ = window._state_line_ || {}).friendListBound = true;

  const PERSONA_DEBOUNCE_MS = 500;
  const PERSONA_STYLE_ID = '__chat365_line_persona_style__';
  const PERSONA_PREFIX_ATTR = 'data-chat365-line-persona-prefix';
  const SYSTEM_NAME_ATTR = 'data-chat365-line-system-name';
  const PERSONA_ITEM_ID_ATTR = 'chat_365_line_friend_item_id';
  const PERSONA_ITEM_NICK_ATTR = 'chat_365_line_friend_item_nickName';

  const personaNickByKey = new Map();
  let lastShellChatId = '';

  const ensurePersonaStyle = () => {
    if (document.getElementById(PERSONA_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = PERSONA_STYLE_ID;
    style.textContent = `
      [${PERSONA_PREFIX_ATTR}]::before {
        content: attr(${PERSONA_PREFIX_ATTR}) " ";
        white-space: pre;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  };

  const getUidCached = () => String(ctx.getContent_UserIdCached?.() || ctx.getContent_UserId?.() || '').trim();

  const collectKeysForConversation = (convId) =>
    ctx.collectPersonaKeysForConversation?.(convId, getUidCached()) ||
    [String(convId || '').trim()].filter(Boolean);

  const rememberPersonaNick = (appId, nickName) => {
    const nick = String(nickName || '').trim();
    if (!nick) return;
    collectKeysForConversation(appId).forEach((key) => personaNickByKey.set(key, nick));
    const raw = String(appId || '').trim();
    if (raw) personaNickByKey.set(raw, nick);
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

  const conversationMatchesAppId = (convId, appId) => {
    const target = String(appId || '').trim();
    const cur = String(convId || '').trim();
    if (!target || !cur) return false;
    return cur === target || collectKeysForConversation(cur).includes(target);
  };

  const resolveSystemNameForNickEl = (nickEl) => {
    if (!nickEl) return '';
    let stored = nickEl.getAttribute(SYSTEM_NAME_ATTR);
    if (stored) return stored;
    const raw = String(nickEl.textContent || '').trim();
    const currentFormat = raw.match(/^\(([\s\S]+?)\)\s+([\s\S]+)$/);
    const legacyFormat = raw.match(/^([\s\S]+?)（([\s\S]+)）\s*$/);
    stored = currentFormat
      ? currentFormat[2].trim()
      : legacyFormat
        ? legacyFormat[2].trim()
        : raw;
    nickEl.setAttribute(SYSTEM_NAME_ATTR, stored);
    return stored;
  };

  const formatPersonaLabel = (systemName, nickRemark) => {
    const remark = String(nickRemark || '').trim();
    const sys = String(systemName || '').trim();
    return remark ? `(${remark}) ${sys || remark}` : sys;
  };

  const syncChatHeaderNickname = (nextLabel) => {
    const headerName = ctx.getElement_CurrentChatHeaderName?.();
    if (!headerName) return { synced: false, reason: '未找到 Line 聊天头部昵称节点' };
    const label = String(nextLabel || '').trim();
    if (!label) return { synced: false };
    ensurePersonaStyle();
    const match = label.match(/^\(([\s\S]+?)\)\s+/);
    if (!match) return { synced: false, reason: '画像昵称格式不正确' };
    headerName.setAttribute(PERSONA_PREFIX_ATTR, `(${match[1].trim()})`);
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
    ensurePersonaStyle();
    const remark = String(nickRemark || '').trim();
    nickEl.setAttribute(PERSONA_PREFIX_ATTR, `(${remark})`);
    item.setAttribute(PERSONA_ITEM_ID_ATTR, convId);
    item.setAttribute(PERSONA_ITEM_NICK_ATTR, remark);
    const cur = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
    if (cur && conversationMatchesAppId(cur, convId || appId)) {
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
    const cur = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
    if (!cur) return;
    for (const key of collectKeysForConversation(cur)) {
      const nick = personaNickByKey.get(key);
      if (!nick) continue;
      const headerName = ctx.getElement_CurrentChatHeaderName?.();
      syncChatHeaderNickname(formatPersonaLabel(resolveSystemNameForNickEl(headerName), nick));
      break;
    }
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
    (ctx.getContent_AllChatId?.() || []).forEach((convId) => {
      collectKeysForConversation(convId).forEach(push);
    });
    const cur = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
    if (cur) collectKeysForConversation(cur).forEach(push);
    return ids;
  };

  const loadPersonaSummariesFromDb = async (appIds) => {
    if (!Array.isArray(appIds) || !appIds.length) return;
    try {
      const local = await ctx.invokeWithPlatform('controller.userProfileCtr.getFbUserPersonaSummariesByAppIds', {
        appIds,
        platform: ctx.SHELL_PLATFORM || 'Line',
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
        platform: ctx.SHELL_PLATFORM || 'Line',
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

  const syncCurrentHeaderFromSidebar = () => {
    const chatId = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
    if (!chatId) return false;
    const item = findListItemForPersonaRow(chatId);
    if (item) {
      const remark = String(item.getAttribute(PERSONA_ITEM_NICK_ATTR) || '').trim();
      if (remark) {
        const headerName = ctx.getElement_CurrentChatHeaderName?.();
        return syncChatHeaderNickname(formatPersonaLabel(resolveSystemNameForNickEl(headerName), remark)).synced;
      }
    }
    for (const key of collectKeysForConversation(chatId)) {
      const nick = personaNickByKey.get(key);
      if (!nick) continue;
      const headerName = ctx.getElement_CurrentChatHeaderName?.();
      return syncChatHeaderNickname(formatPersonaLabel(resolveSystemNameForNickEl(headerName), nick)).synced;
    }
    return false;
  };

  const getElement_FriendListWrap = () => {
    const firstItem = document.querySelector('[data-chat-mid], [data-mid]');
    return firstItem ? firstItem.parentElement : null;
  };

  const setupFriendListPersonaSync = () => {
    if (window._state_line_?.friendListPersonaSync) return;
    (window._state_line_ = window._state_line_ || {}).friendListPersonaSync = true;
    ensurePersonaStyle();

    let timer = 0;
    let listObserver = null;
    let remoteLoadedOnce = false;
    let running = false;

    const runPipeline = async () => {
      if (running) return;
      running = true;
      try {
        const chatId = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
        if (chatId && chatId !== lastShellChatId) {
          lastShellChatId = chatId;
          try {
            ctx.emitLineUrlToShell?.();
          } catch (_) {}
        }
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
        runPipeline();
      }, PERSONA_DEBOUNCE_MS);
    };

    const bindListObserver = () => {
      const wrap = getElement_FriendListWrap();
      if (!wrap) {
        window.setTimeout(bindListObserver, 1500);
        return;
      }
      if (listObserver) listObserver.disconnect();
      listObserver = new MutationObserver((mutations) => {
        let hit = false;
        for (const m of mutations) {
          if (m.type === 'childList' && (m.addedNodes?.length || m.removedNodes?.length)) {
            hit = true;
            break;
          }
          if (m.type === 'attributes' && (m.attributeName === 'aria-selected' || m.attributeName === 'aria-current')) {
            hit = true;
            break;
          }
          const t = m.target;
          if (t?.nodeType === 1 && (t.closest?.('[data-chat-mid]') || t.closest?.('[data-mid]'))) {
            hit = true;
            break;
          }
        }
        if (hit) schedule();
      });
      wrap.addEventListener(
        'click',
        (event) => {
          const item = event.target?.closest?.('[data-chat-mid], [data-mid]');
          if (!item || !wrap.contains(item)) return;
          window.setTimeout(() => syncCurrentHeaderFromSidebar(), 200);
        },
        true,
      );
      listObserver.observe(wrap, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-selected', 'aria-current'],
      });
      schedule();
    };

    bindListObserver();
    ctx.addEventListenerOnRouteChange?.(schedule);
  };

  try {
    ctx.ipc.on('update-contact-nickname', (_event, data) => {
      const platform = String(data?.platform || '').trim();
      if (platform !== 'Line') return;
      const appId = String(data?.appId || data?.phone || '').trim();
      const nickname = String(data?.nickname || '').trim();
      if (!appId || !nickname) return;
      rememberPersonaNick(appId, nickname);
      try {
        ctx
          .invokeWithPlatform('controller.userProfileCtr.upsertFbUserPersonaNickName', {
            appId,
            nickName: nickname,
            platform: ctx.SHELL_PLATFORM || 'Line',
          })
          .catch(() => {});
      } catch (_) {}
      const item = findListItemForPersonaRow(appId);
      const cur = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
      const currentItem = cur ? ctx.getElement_FriendListItem_ByChatId?.(cur) : null;
      const targetItem = item || currentItem;
      if (targetItem) {
        const targetId = String(ctx.getContent_ChatId_ByFriendListItem?.(targetItem) || appId).trim();
        rememberPersonaNick(targetId, nickname);
        applyPersonaLabelToListItem(targetItem, targetId, nickname);
      }
      if (cur && conversationMatchesAppId(cur, appId)) {
        const headerName = ctx.getElement_CurrentChatHeaderName?.();
        syncChatHeaderNickname(formatPersonaLabel(resolveSystemNameForNickEl(headerName), nickname));
      } else if (currentItem && targetItem === currentItem) {
        const headerName = ctx.getElement_CurrentChatHeaderName?.();
        syncChatHeaderNickname(formatPersonaLabel(resolveSystemNameForNickEl(headerName), nickname));
      }
    });
  } catch (_) {}

  ctx.setupFriendListPersonaSync = setupFriendListPersonaSync;
})();
