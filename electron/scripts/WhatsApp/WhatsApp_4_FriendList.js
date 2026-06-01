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
  /** 与 window.chat365_getSessionKey().sessionKey 一致，作为画像 appId */
  const PERSONA_ITEM_ID_ATTR = 'chat_365_friend_item_id';
  const PERSONA_ITEM_RAW_ID_ATTR = 'chat_365_friend_item_raw_id';
  const PERSONA_ITEM_NICK_ATTR = 'chat_365_friend_item_nickName';

  const resolveListItemSessionKey = (item) =>
    String(ctx.resolveSessionKeyForFriendListItem?.(item) || '').trim();

  const resolvePersonaAppId = (value) => {
    const raw = String(value || '').trim();
    if (!raw) return '';
    if (raw.startsWith('whatsapp:')) return raw;
    const fromDom = String(ctx.old_formatSessionId?.(raw) || '').trim();
    return fromDom || raw;
  };

  /** 与 UserPersona/index.vue parseRawId 一致，作为 user_profile.app_id / 远端 appId */
  const parsePersonaAppIdForDb = (cid) => {
    if (!cid) return '';
    const strId = String(cid).trim();
    if (!strId) return '';
    if (strId.includes(':')) {
      const parts = strId.split(':');
      return `+${parts[parts.length - 1]}`;
    }
    return strId.split('@')[0];
  };

  /** 接口返回后写入缓存，DOM 被 WA 重绘时无需再等 IPC 即可回写备注 */
  const personaNickBySessionKey = new Map();

  const rememberPersonaNick = (appId, nickName) => {
    const nick = String(nickName || '').trim();
    if (!nick) return;
    const sk = resolvePersonaAppId(appId);
    if (sk) personaNickBySessionKey.set(sk, nick);
    const raw = String(appId || '').trim();
    if (raw && raw !== sk) personaNickBySessionKey.set(raw, nick);
  };

  const findListItemForPersonaRow = (appId) => {
    const candidates = new Set();
    const primary = resolvePersonaAppId(appId);
    const raw = String(appId || '').trim();
    if (primary) candidates.add(primary);
    if (raw) candidates.add(raw);
    for (const key of candidates) {
      const hit = findListItemBySessionKey(key);
      if (hit) return hit;
      const byChat = ctx.getElement_FriendListItem_ByChatId?.(key);
      if (byChat) return byChat;
    }
    const digits = String(raw || primary || '').replace(/\D/g, '');
    if (digits.length < 8) return null;
    return (
      (ctx.getElements_FriendListItem?.() || []).find((item) => {
        const sk = resolveListItemSessionKey(item);
        if (sk && (sk.endsWith(`:${digits}`) || sk.includes(digits))) return true;
        const itemRaw = String(ctx.getContent_RawChatId_ByFriendListItem?.(item) || '').replace(/\D/g, '');
        return itemRaw === digits || itemRaw.endsWith(digits.slice(-10));
      }) || null
    );
  };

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
    const sessionKey = resolvePersonaAppId(appId);
    if (!sessionKey) return false;
    const rawChatId =
      String(item.getAttribute?.(PERSONA_ITEM_RAW_ID_ATTR) || '').trim() ||
      String(ctx.getContent_RawChatId_ByFriendListItem?.(item) || '').trim();
    if (rawChatId) item.setAttribute(PERSONA_ITEM_RAW_ID_ATTR, rawChatId);
    item.setAttribute(PERSONA_ITEM_ID_ATTR, sessionKey);
    item.setAttribute(PERSONA_ITEM_NICK_ATTR, String(nickRemark || '').trim());
    const systemName = resolveSystemNameForNickEl(nickEl);
    const nextText = formatPersonaLabel(systemName, nickRemark);
    if (!nextText) return false;
    nickEl.textContent = nextText;
    if (typeof nickEl.setAttribute === 'function') nickEl.setAttribute('title', nextText);
    const curKey = String(ctx.resolveShellSessionKey?.() || '').trim();
    if (curKey && curKey === sessionKey) syncChatHeaderNickname(nextText);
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

  const pickCachedNickForItem = (item) => {
    const sk = resolveListItemSessionKey(item);
    const raw = String(ctx.getContent_RawChatId_ByFriendListItem?.(item) || '').trim();
    const keys = [sk, raw, resolvePersonaAppId(raw)].filter(Boolean);
    for (const k of keys) {
      const nick = personaNickBySessionKey.get(k);
      if (nick) return { appId: sk || k, nick };
    }
    return null;
  };

  const reapplyCachedPersonasToVisibleList = () => {
    if (!personaNickBySessionKey.size) return 0;
    const st = (window._state_wa_ = window._state_wa_ || {});
    st.waFriendListPersonaDomApplySilent = true;
    let applied = 0;
    for (const item of ctx.getElements_FriendListItem?.() || []) {
      const hit = pickCachedNickForItem(item);
      if (!hit) continue;
      if (applyPersonaLabelToListItem(item, hit.appId, hit.nick)) applied += 1;
    }
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        st.waFriendListPersonaDomApplySilent = false;
      });
    });
    return applied;
  };

  /** 仅从本地库拉画像摘要（与 FaceBook_4 loadFriendProfileByAppIds_UpdateUI_ViaDb 一致） */
  const loadPersonaSummariesFromDb = async (appIds) => {
    if (!Array.isArray(appIds) || !appIds.length) return;
    try {
      const local = await ctx.invokeWithPlatform('controller.userProfileCtr.getFbUserPersonaSummariesByAppIds', { appIds });
      if (local?.success && Array.isArray(local.data) && local.data.length) {
        applySummariesToSidebar(local.data);
      }
    } catch (_) {}
  };

  /** 远端 listFbProfilesAndSyncDb 同步落库后写回列表（与 FaceBook_4 loadFriendProfileByAppIds_UpdateUI_ViaNet 一致） */
  const loadPersonaProfilesFromNet = async (appIds) => {
    if (!Array.isArray(appIds) || !appIds.length) return false;
    try {
      const uidRaw = typeof ctx.getContent_UserId === 'function' ? ctx.getContent_UserId() : null;
      const userId = uidRaw != null && uidRaw !== '' ? String(uidRaw) : '';
      const remote = await ctx.invokeWithPlatform('controller.userProfileCtr.listFbProfilesAndSyncDb', {
        appIds,
        platform: ctx.SHELL_PLATFORM || 'WhatsApp',
        userId,
      });
      if (remote?.success && Array.isArray(remote.data) && remote.data.length) {
        applySummariesToSidebar(
          remote.data.map((row) => ({
            appId: row.appId,
            nickName: row.nickName,
          })),
        );
      }
      return !!remote?.success;
    } catch (_) {
      return false;
    }
  };

  const collectSidebarEntries = () =>
    (ctx.getElements_FriendListItem?.() || [])
      .map((item) => {
        const sessionKey = resolveListItemSessionKey(item);
        const chatId = String(ctx.getContent_RawChatId_ByFriendListItem?.(item) || '').trim();
        const nickEl = ctx.getElement_nickname_ByFriendListItem?.(item);
        const name = String(nickEl?.getAttribute?.('title') || nickEl?.textContent || '').trim();
        const avatar = String(ctx.getElement_headImg_ByFriendListItem?.(item)?.getAttribute?.('src') || '').trim();
        const selected = String(item.querySelector?.('[aria-selected="true"]') ? 'true' : item.getAttribute?.('aria-selected') || '').toLowerCase() === 'true';
        return { chatId, sessionKey, name, avatar, selected };
      })
      .filter((entry) => entry.sessionKey);

  /** 查询画像：sessionKey + 原始 chatId，兼容库里仍用号码存 app_id 的旧数据 */
  const collectPersonaLookupIds = () => {
    const seen = new Set();
    const ids = [];
    const push = (id) => {
      const v = String(id || '').trim();
      if (!v || seen.has(v)) return;
      seen.add(v);
      ids.push(v);
    };
    (ctx.getElements_FriendListItem?.() || []).forEach((item) => {
      const sk = resolveListItemSessionKey(item);
      const raw = String(ctx.getContent_RawChatId_ByFriendListItem?.(item) || '').trim();
      push(sk);
      push(raw);
      push(resolvePersonaAppId(raw));
      const digits = raw.replace(/\D/g, '');
      if (digits.length >= 8) {
        push(digits);
        push(digits.startsWith('+') ? digits : `+${digits}`);
      }
    });
    return ids;
  };

  const collectStableSidebarAppIds = () => collectPersonaLookupIds();

  /**
   * 完整画像同步：先本地库，可选再走远端（与 FaceBook runFriendListPersonaPipeline 一致）。
   * 首次加载建议 withRemote: true。
   */
  const refreshSidebarPersona = async ({ withRemote = false } = {}) => {
    const appIds = collectStableSidebarAppIds();
    if (!appIds.length) return;
    await loadPersonaSummariesFromDb(appIds);
    if (withRemote) await loadPersonaProfilesFromNet(appIds);
  };

  const syncCurrentConversationToShell = () => {
    try {
      const chatId = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
      const sessionKey = String(ctx.resolveShellSessionKey?.() || '').trim();
      if (!sessionKey) return;
      ctx.ipc.send('chat-id-change', {
        platform: ctx.SHELL_PLATFORM || 'WhatsApp',
        chatId,
        sessionKey,
        conversationId: sessionKey,
      });
    } catch (_) {}
  };

  const findListItemBySessionKey = (sessionKey) => {
    const key = String(sessionKey || '').trim();
    if (!key) return null;
    const bySk = (ctx.getElements_FriendListItem?.() || []).find(
      (item) => resolveListItemSessionKey(item) === key,
    );
    if (bySk) return bySk;
    return ctx.getElement_FriendListItem_ByChatId?.(key) || null;
  };

  const syncCurrentHeaderFromSidebar = () => {
    const sessionKey = String(ctx.resolveShellSessionKey?.() || '').trim();
    if (!sessionKey) return false;
    const item = findListItemBySessionKey(sessionKey);
    if (!item) return false;
    const nickEl = ctx.getElement_nickname_ByFriendListItem?.(item);
    const label = String(nickEl?.getAttribute?.('title') || nickEl?.textContent || '').trim();
    if (!label) return false;
    syncChatHeaderNickname(label);
    return true;
  };

  const setupFriendListPersonaSync = () => {
    if (window._state_wa_?.friendListPersonaSync) return;
    (window._state_wa_ = window._state_wa_ || {}).friendListPersonaSync = true;

    let timer = 0;
    let listMo = null;
    let listWrapRef = null;
    let remoteLoadedOnce = false;
    let filterTablistRef = null;
    let filterTabMo = null;
    let filterTabClickBound = null;
    let filterTabClickHandler = null;
    let filterTabTimer = 0;
    let lastFilterTabKey = '';

    /** 左侧好友列表上方 All / Unread / Favorites / Groups（见 .1planning/0529WS-tab切换） */
    const CHAT_LIST_FILTER_TABLIST_SEL = '[role="tablist"][aria-label="chat-list-filters"]';

    const getChatListFilterTablist = () =>
      document.querySelector(CHAT_LIST_FILTER_TABLIST_SEL) ||
      document.querySelector('#pane-side [role="tablist"]');

    const readActiveFilterTabKey = () => {
      const tablist = getChatListFilterTablist();
      if (!tablist) return '';
      const btn =
        tablist.querySelector('[data-testid="filter-button"] button[role="tab"][aria-pressed="true"]') ||
        tablist.querySelector('button[role="tab"][aria-pressed="true"]');
      return String(btn?.id || btn?.getAttribute?.('data-tab') || '').trim();
    };

    const onChatListFilterTabChanged = () => {
      const next = readActiveFilterTabKey();
      if (!next) return;
      if (next === lastFilterTabKey) return;
      lastFilterTabKey = next;
      listWrapRef = null;
      if (listMo) {
        listMo.disconnect();
        listMo = null;
      }
      ensureListObserverBound();
      reapplyCachedPersonasToVisibleList();
      schedule();
      [150, 450, 900, 1500].forEach((ms) => {
        window.setTimeout(() => reapplyCachedPersonasToVisibleList(), ms);
      });
    };

    const queueFilterTabChangeCheck = () => {
      if (filterTabTimer) window.clearTimeout(filterTabTimer);
      filterTabTimer = window.setTimeout(() => {
        filterTabTimer = 0;
        onChatListFilterTabChanged();
      }, 150);
    };

    const bindChatListFilterTabs = () => {
      const tablist = getChatListFilterTablist();
      if (!tablist) return false;
      if (tablist === filterTablistRef && filterTabMo) return true;

      if (filterTabMo) {
        filterTabMo.disconnect();
        filterTabMo = null;
      }
      if (filterTabClickBound && filterTabClickHandler) {
        filterTabClickBound.removeEventListener('click', filterTabClickHandler, true);
      }
      filterTablistRef = tablist;
      filterTabClickBound = tablist;
      lastFilterTabKey = readActiveFilterTabKey();

      filterTabClickHandler = (ev) => {
        const btn = ev.target?.closest?.('[data-testid="filter-button"] button[role="tab"]');
        if (!btn || !tablist.contains(btn)) return;
        queueFilterTabChangeCheck();
      };
      tablist.addEventListener('click', filterTabClickHandler, true);

      filterTabMo = new MutationObserver(() => queueFilterTabChangeCheck());
      filterTabMo.observe(tablist, {
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-pressed'],
      });
      return true;
    };

    const tryBindFilterTabs = () => {
      if (!bindChatListFilterTabs()) {
        window.setTimeout(tryBindFilterTabs, 1000);
      }
    };

    const isRelevantListMutationNode = (node) => {
      if (!node || node.nodeType !== 1) return false;
      const el = node;
      if (String(el.tagName).toUpperCase() === 'IMG') return true;
      if (el.matches?.('[data-testid^="list-item-"]')) return true;
      return !!(el.querySelector && el.querySelector('[data-testid^="list-item-"]'));
    };

    const listMutationsHit = (mutations) => {
      for (const mu of mutations) {
        if (mu.type === 'attributes') {
          const t = mu.target;
          if (t?.nodeType === 1 && String(t.tagName).toUpperCase() === 'IMG') return true;
          if (
            mu.attributeName === 'aria-selected' &&
            t?.closest?.('[data-testid^="list-item-"]')
          ) {
            return true;
          }
          continue;
        }
        if (mu.type === 'childList') {
          const nodes = [...(mu.addedNodes || []), ...(mu.removedNodes || [])];
          for (const n of nodes) {
            if (isRelevantListMutationNode(n)) return true;
          }
        }
      }
      return false;
    };

    const schedule = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = 0;
        runPersonaPipeline().catch(() => {});
      }, PERSONA_DEBOUNCE_MS);
    };

    /** 等列表 DOM 挂上后再采 appIds（对齐 FaceBook 双层 requestAnimationFrame） */
    const collectSidebarAppIdsWhenReady = () =>
      new Promise((resolve) => {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            resolve(collectStableSidebarAppIds());
          });
        });
      });

    const runPersonaPipeline = async () => {
      const st = (window._state_wa_ = window._state_wa_ || {});
      if (st.waFriendListPersonaPipelineRunning) return;
      ensureListObserverBound();
      const appIds = await collectSidebarAppIdsWhenReady();
      if (!appIds.length) return;

      st.waFriendListPersonaPipelineRunning = true;
      st.waFriendListPersonaDomApplySilent = true;
      const shouldSyncNet = !remoteLoadedOnce;
      try {
        await loadPersonaSummariesFromDb(appIds);
        if (shouldSyncNet) {
          const netOk = await loadPersonaProfilesFromNet(appIds);
          remoteLoadedOnce = netOk;
        }
      } catch (_) {
        /* ignore */
      } finally {
        const stale = !!st.waFriendListPersonaStale;
        if (stale) st.waFriendListPersonaStale = false;
        const finishPipeline = () => {
          reapplyCachedPersonasToVisibleList();
          syncCurrentHeaderFromSidebar();
          st.waFriendListPersonaPipelineRunning = false;
          if (stale) window.setTimeout(() => schedule(), PERSONA_DEBOUNCE_MS);
        };
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            finishPipeline();
            // WhatsApp 可能在 pipeline 结束后再重绘列表，用缓存补刷备注
            [120, 400, 900].forEach((ms) => {
              window.setTimeout(() => reapplyCachedPersonasToVisibleList(), ms);
            });
          });
        });
      }
    };

    const ensureListObserverBound = () => {
      const wrap = ctx.getElement_FriendListWrap?.();
      if (!wrap) return false;
      if (wrap === listWrapRef && listMo) return true;

      if (listMo) {
        listMo.disconnect();
        listMo = null;
      }
      listWrapRef = wrap;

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

      listMo = new MutationObserver((mutations) => {
        const st = window._state_wa_ || {};
        if (st.waFriendListPersonaDomApplySilent) return;
        if (!listMutationsHit(mutations)) return;
        if (st.waFriendListPersonaPipelineRunning) {
          st.waFriendListPersonaStale = true;
          return;
        }
        schedule();
      });
      listMo.observe(wrap, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-selected', 'src'],
      });
      return true;
    };

    const tryBindObserver = () => {
      if (!ensureListObserverBound()) {
        window.setTimeout(tryBindObserver, 1000);
        return;
      }
      schedule();
      // 首屏列表常晚于脚本：延迟再跑一轮，确保首次 listFbProfilesAndSyncDb（与 FB tryBindObserver → schedule 同类）
      if (!remoteLoadedOnce) {
        window.setTimeout(() => {
          if (!remoteLoadedOnce) schedule();
        }, 2000);
      }
    };

    tryBindObserver();
    tryBindFilterTabs();
    ctx.addEventListenerOnRouteChange?.(() => {
      syncCurrentConversationToShell();
      reapplyCachedPersonasToVisibleList();
      schedule();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') schedule();
    });
  };

  try {
    ctx.ipc.on('update-contact-nickname', (_event, data) => {
      const platform = String(data?.platform || '').trim();
      if (platform !== 'WhatsApp') return;
      const rawId = String(data?.appId || data?.phone || data?.sessionKey || '').trim();
      const appIdForDb = parsePersonaAppIdForDb(rawId);
      const nickname = String(data?.nickname || '').trim();
      if (!appIdForDb || !nickname) return;
      // try {
      //   ctx.invokeWithPlatform('controller.userProfileCtr.fetchAndUpsertUserProfile', {
      //     appId: appIdForDb,
      //     platform: 'WhatsApp',
      //   }).catch(() => {});
      // } catch (_) {}
      rememberPersonaNick(appIdForDb, nickname);
      const listLookupId = resolvePersonaAppId(rawId) || rawId;
      if (listLookupId && listLookupId !== appIdForDb) rememberPersonaNick(listLookupId, nickname);
      const item = findListItemForPersonaRow(listLookupId);
      if (item) applyPersonaLabelToListItem(item, listLookupId, nickname);
      const curKey = String(ctx.resolveShellSessionKey?.() || '').trim();
      if (curKey && parsePersonaAppIdForDb(curKey) === appIdForDb) {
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
