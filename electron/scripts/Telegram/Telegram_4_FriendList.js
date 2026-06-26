/**
 * Telegram 用户画像备注：左侧列表与聊天头部展示。
 */
(() => {
  const ctx = window.__chat365_telegram_ctx;
  if (!ctx?.ipc) return;
  if (window._state_telegram_?.friendListBound) return;
  (window._state_telegram_ = window._state_telegram_ || {}).friendListBound = true;

  const PERSONA_DEBOUNCE_MS = 500;
  const SYSTEM_NAME_ATTR = 'data-chat365-telegram-system-name';
  const PERSONA_ITEM_NICK_ATTR = 'chat_365_telegram_friend_item_nickName';
  const personaNickByKey = new Map();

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

  const normalizeDisplayText = (text) => String(text || '').replace(/\u00a0/g, ' ').trim();
  const formatPersonaLabel = (systemName, nickRemark) => {
    const remark = String(nickRemark || '').trim();
    const sys = String(systemName || '').trim();
    return remark ? `${remark}（${sys || remark}）` : sys;
  };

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

  const syncChatHeaderNickname = (nextLabel) => {
    const headerName = ctx.getElement_CurrentChatHeaderName?.();
    if (!headerName) return false;
    const label = normalizeDisplayText(nextLabel);
    if (!label) return false;
    if (!headerName.getAttribute(SYSTEM_NAME_ATTR)) {
      headerName.setAttribute(SYSTEM_NAME_ATTR, normalizeDisplayText(headerName.textContent));
    }
    if (normalizeDisplayText(headerName.textContent) !== label) headerName.textContent = label;
    return true;
  };

  const applyPersonaLabelToListItem = (item, appId, nickRemark) => {
    if (!item || !appId) return false;
    const nickEl = ctx.getElement_nickname_ByFriendListItem?.(item);
    if (!nickEl) return false;
    const convId = String(ctx.getContent_ChatId_ByFriendListItem?.(item) || appId).trim();
    const nextText = formatPersonaLabel(resolveSystemNameForNickEl(nickEl), nickRemark);
    if (!nextText) return false;
    if (normalizeDisplayText(nickEl.textContent) !== nextText) nickEl.textContent = nextText;
    item.setAttribute(PERSONA_ITEM_NICK_ATTR, String(nickRemark || '').trim());
    const cur = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
    if (cur && (cur === convId || collectKeysForConversation(cur).includes(convId))) {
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

  const syncCurrentHeaderFromSidebar = () => {
    const chatId = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
    if (!chatId) return false;
    const item = findListItemForPersonaRow(chatId);
    const nickEl = item ? ctx.getElement_nickname_ByFriendListItem?.(item) : ctx.getElement_CurrentChatHeaderName?.();
    const label = normalizeDisplayText(nickEl?.textContent);
    if (label) return syncChatHeaderNickname(label);
    for (const key of collectKeysForConversation(chatId)) {
      const nick = personaNickByKey.get(key);
      if (nick) return syncChatHeaderNickname(formatPersonaLabel(resolveSystemNameForNickEl(ctx.getElement_CurrentChatHeaderName?.()), nick));
    }
    return false;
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
        platform: ctx.SHELL_PLATFORM || 'Telegram',
      });
      if (local?.success && Array.isArray(local.data)) applySummariesToSidebar(local.data);
    } catch (_) {}
  };

  const setupFriendListPersonaSync = () => {
    if (window._state_telegram_?.friendListPersonaSync) return;
    (window._state_telegram_ = window._state_telegram_ || {}).friendListPersonaSync = true;

    let timer = 0;
    let remoteLoadedOnce = false;
    const runPipeline = async () => {
      const appIds = collectPersonaLookupIds();
      await loadPersonaSummariesFromDb(appIds);
      if (!remoteLoadedOnce) {
        remoteLoadedOnce = true;
        try {
          const remote = await ctx.invokeWithPlatform('controller.userProfileCtr.listFbProfilesAndSyncDb', {
            appIds,
            platform: ctx.SHELL_PLATFORM || 'Telegram',
            userId: getUidCached(),
          });
          if (remote?.success && Array.isArray(remote.data)) {
            applySummariesToSidebar(remote.data.map((row) => ({ appId: row.appId, nickName: row.nickName })));
          }
        } catch (_) {}
      }
      syncCurrentHeaderFromSidebar();
    };
    const schedule = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => { timer = 0; runPipeline().catch(() => {}); }, PERSONA_DEBOUNCE_MS);
    };

    const wrap = () => ctx.getElement_FriendListWrap?.();
    const bindObserver = () => {
      const el = wrap();
      if (!el) { window.setTimeout(bindObserver, 1500); return; }
      const obs = new MutationObserver(() => schedule());
      obs.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
      schedule();
    };
    bindObserver();
    ctx.addEventListenerOnRouteChange?.(() => {
      remoteLoadedOnce = false;
      schedule();
    });
    ctx.addEventListenerOnConversationChange?.(() => {
      schedule();
      window.setTimeout(() => syncCurrentHeaderFromSidebar(), 300);
    });
  };

  try {
    ctx.ipc.on('update-contact-nickname', (_event, data) => {
      if (String(data?.platform || '').trim() !== 'Telegram') return;
      const appId = String(data?.appId || data?.phone || '').trim();
      const nickname = String(data?.nickname || '').trim();
      if (!appId || !nickname) return;
      rememberPersonaNick(appId, nickname);
      const item = findListItemForPersonaRow(appId);
      if (item) applyPersonaLabelToListItem(item, appId, nickname);
      syncCurrentHeaderFromSidebar();
    });
  } catch (_) {}

  ctx.setupFriendListPersonaSync = setupFriendListPersonaSync;
})();
