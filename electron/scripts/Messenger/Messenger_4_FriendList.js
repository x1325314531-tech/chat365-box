(() => {
  const ctx = window.__chat365_messenger_ctx;
  if (!ctx) return;

  const extractThreadIdFromLocation = () => {
    const href = String(window.location?.href || '');
    const m = href.match(/\d{8,}/);
    return m ? m[0] : '';
  };

  const normalizeHrefPath = (hrefAttr) => {
    try {
      const u = new URL(String(hrefAttr || '').trim(), window.location.origin || 'https://www.messenger.com');
      return u.pathname || '';
    } catch (_) {
      return String(hrefAttr || '');
    }
  };

  const pathContainsThread = (pathname, threadId) =>
    pathname.includes(`/t/${threadId}/`) || pathname.endsWith(`/t/${threadId}`);
  const FRIEND_LIST_ITEM_SELECTOR = 'a[href*="/t/"]';

  /** 左侧会话列表：优先用 Bootstrap 在 tabpanel 内定位，失败再全文档兜底 */
  const findListAnchorByThreadId = (threadId) => {
    if (!threadId) return null;
    if (typeof ctx.getElement_FriendListItem_ByChatId === 'function') {
      const hit = ctx.getElement_FriendListItem_ByChatId(threadId);
      if (hit) return hit;
    }
    const candidates = [`/t/${threadId}/`, `/e2ee/t/${threadId}/`,`/messages/e2ee/t/${threadId}/`, `/messages/t/${threadId}/`];
    for (const p of candidates) {
      const el = document.querySelector(`a[href="${p}"]`);
      if (el) return el;
    }
    for (const a of document.querySelectorAll(FRIEND_LIST_ITEM_SELECTOR)) {
      const path = normalizeHrefPath(a.getAttribute('href'));
      if (pathContainsThread(path, threadId)) return a;
    }
    return null;
  };

  const isEightPxSpacer = (el) => {
    if (!el || el.tagName !== 'DIV') return false;
    const st = String(el.getAttribute('style') || '');
    return /height\s*:\s*8px/i.test(st);
  };

  /**
   * 列表项内展示昵称节点：与 Messenger_0 `getElement_nickname_ByFriendListItem` 同源。
   */
  const findDisplayNameSpanInListItem = (anchorEl) => {
    if (typeof ctx.getElement_nickname_ByFriendListItem === 'function') {
      return ctx.getElement_nickname_ByFriendListItem(anchorEl);
    }
    if (!anchorEl) return null;
    const divs = anchorEl.querySelectorAll('div[style]');
    for (const div of divs) {
      if (!isEightPxSpacer(div)) continue;
      const prev = div.previousElementSibling;
      if (!prev) continue;
      const nested = prev.querySelector('span span');
      if (nested) return nested;
      const one = prev.querySelector('span');
      if (one) return one;
    }
    return null;
  };

  /** 若已是 `随机名(原名)`，括号内视为「旧昵称」以便多次点击仍替换外层随机名 */
  const parseParenNickname = (text) => {
    const raw = String(text || '').trim();
    const m = raw.match(/^([\s\S]+?)\(([\s\S]+)\)\s*$/);
    if (m) return { prefix: m[1].trim(), preserved: m[2].trim(), raw };
    return { prefix: '', preserved: raw, raw };
  };

  const randomNicknamePrefix = () => `用户${Math.floor(1000 + Math.random() * 9000)}`;

  /** 在 root 子树内选相对 root 嵌套最深的 span（同深度取文档序第一个） */
  const findDeepestSpanUnder = (root) => {
    if (!root || root.nodeType !== Node.ELEMENT_NODE) return null;
    const spans = root.querySelectorAll('span');
    let best = null;
    let bestDepth = -1;
    for (const s of spans) {
      let d = 0;
      let n = s;
      while (n && n !== root) {
        d += 1;
        n = n.parentElement;
      }
      if (n !== root) continue;
      if (d > bestDepth) {
        bestDepth = d;
        best = s;
      }
    }
    return best;
  };

  /**
   * 聊天区标题：ctx.getElement_FriendProfileLink_CurrentChat() → 其下 h3 → 最深 span，与列表昵称一致。
   */
  const syncChatHeaderNickname = (nextLabel) => {
    const getLink = ctx.getElement_FriendProfileLink_CurrentChat;
    if (typeof getLink !== 'function') {
      return { synced: false, reason: 'getElement_FriendProfileLink_CurrentChat 未挂载' };
    }
    const link = getLink();
    if (!link) {
      return { synced: false, reason: '未找到好友资料链接（main 内 /数字/ 路径）' };
    }
    const h3 = link.querySelector('h3');
    if (!h3) {
      return { synced: false, reason: '资料链接节点下无 h3' };
    }
    const deepSpan = findDeepestSpanUnder(h3);
    if (!deepSpan) {
      return { synced: false, reason: 'h3 下无 span' };
    }
    deepSpan.textContent = nextLabel;
    return { synced: true };
  };

  const extractThreadIdFromAnchorHref = (hrefAttr) => {
    if (typeof ctx.getContent_ChatId_ByFriendListItem === 'function') {
      const fake = { getAttribute: (name) => (name === 'href' ? hrefAttr : '') };
      const tid = ctx.getContent_ChatId_ByFriendListItem(fake);
      if (tid) return tid;
    }
    const path = normalizeHrefPath(hrefAttr);
    const m = path.match(/\/t\/(\d{8,})(?:\/|$)/);
    return m ? m[1] : '';
  };

  /** 扫描左侧列表（去重 threadId），供批量匹配昵称等逻辑复用 */
  const messengerFriendListCollectSidebarEntries = () => {
    const items =
      typeof ctx.getElements_FriendListItem === 'function' ? ctx.getElements_FriendListItem() : [];
    const map = new Map();
    const list = items.length
      ? items
      : Array.from(document.querySelectorAll(FRIEND_LIST_ITEM_SELECTOR));
    for (const a of list) {
      const tid =
        typeof ctx.getContent_ChatId_ByFriendListItem === 'function'
          ? ctx.getContent_ChatId_ByFriendListItem(a)
          : extractThreadIdFromAnchorHref(a.getAttribute('href'));
      if (!tid || map.has(tid)) continue;
      const span = findDisplayNameSpanInListItem(a);
      const label = span ? String(span.textContent || '').trim() : '';
      map.set(tid, { threadId: tid, label });
    }
    return Array.from(map.values());
  };

  const messengerFriendListSetNicknameForCurrentUrl = () => {
    const threadId = extractThreadIdFromLocation();
    if (!threadId) {
      return { ok: false, reason: '无法从地址栏解析线程 ID（需 ≥8 位数字）' };
    }
    const anchor = findListAnchorByThreadId(threadId);
    if (!anchor) {
      return { ok: false, reason: '左侧列表未找到 href 含该会话 ID 的链接', threadId };
    }
    const span = findDisplayNameSpanInListItem(anchor);
    if (!span) {
      return { ok: false, reason: '未找到昵称（请先展开会话列表；结构需含 height:8px 占位 div）', threadId };
    }
    const oldFull = String(span.textContent || '').trim();
    const { preserved } = parseParenNickname(oldFull);
    const fresh = randomNicknamePrefix();
    const next = `${fresh}(${preserved})`;
    span.textContent = next;
    const header = syncChatHeaderNickname(next);
    return {
      ok: true,
      threadId,
      previousLabel: oldFull,
      newLabel: next,
      headerSynced: !!header.synced,
      headerSyncDetail: header.reason || '',
    };
  };

  // --- 用户画像：列表批量展示（本地库 → 远端 listProfiles → 回写库与 DOM）；列表变化以头像 src / 新链接为主 ---
  const MESSENGER_PERSONA_DEBOUNCE_MS = 300;

  const resolveSystemNameForNickEl = (nickEl) => {
    let stored = nickEl.getAttribute('data-chat365-messenger-system-name');
    if (stored) return stored;
    const raw = String(nickEl.textContent || '').trim();
    const m = raw.match(/^([\s\S]+?)（([\s\S]+)）\s*$/);
    if (m) {
      stored = m[2].trim();
    } else {
      stored = raw;
    }
    nickEl.setAttribute('data-chat365-messenger-system-name', stored);
    return stored;
  };

  const applyPersonaLabelToListItem = (item, appId, nickRemark) => {
    if (!item || !appId) return;
    const nickEl = findDisplayNameSpanInListItem(item);
    if (!nickEl) return;
    const systemName = resolveSystemNameForNickEl(nickEl);
    const remark = String(nickRemark || '').trim();
    const nextText = remark ? `${remark}（${systemName}）` : systemName;
    nickEl.textContent = nextText;
    item.setAttribute('chat_365_friend_item_id', String(appId));
    item.setAttribute('chat_365_friend_item_nickName', remark);
    const cur =
      (typeof ctx.messengerFriendListExtractThreadIdFromLocation === 'function' &&
        String(ctx.messengerFriendListExtractThreadIdFromLocation() || '').trim()) ||
      (typeof ctx.getContent_ChatId_CurrentChat === 'function' && String(ctx.getContent_ChatId_CurrentChat() || '')) ||
      '';
    if (cur && String(cur) === String(appId)) {
      syncChatHeaderNickname(nextText);
    }
  };

  const applySummariesToSidebar = (rows) => {
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      const appId = String(row.appId || '').trim();
      const nick = String(row.nickName || '').trim();
      if (!appId || !nick) continue;
      const item = typeof ctx.getElement_FriendListItem_ByChatId === 'function'
        ? ctx.getElement_FriendListItem_ByChatId(appId)
        : null;
      if (!item) continue;
      applyPersonaLabelToListItem(item, appId, nick);
    }
  };

  const applyProfilesToSidebar = (profiles) => {
    if (!Array.isArray(profiles)) return;
    for (const p of profiles) {
      const appId = String(p.appId || '').trim();
      if (!appId) continue;
      const nick = String(p.nickName || '').trim();
      const item = typeof ctx.getElement_FriendListItem_ByChatId === 'function'
        ? ctx.getElement_FriendListItem_ByChatId(appId)
        : null;
      if (!item) continue;
      applyPersonaLabelToListItem(item, appId, nick);
    }
  };

  const setupFriendListPersonaSync = () => {
    if (window._state_messenger_?.friendListPersonaSync) return;
    (window._state_messenger_ = window._state_messenger_ || {}).friendListPersonaSync = true;

    let timer = 0;
    let listMo = null;
    let listWrapRef = null;
    let friendListClickBound = null;
    let friendListClickHandler = null;
    /** 列表点击后标题重同步：防 Messenger 晚一步把标题改回系统昵称 */
    let friendListHeaderResyncSeq = 0;
    let friendListHeaderResyncTimeouts = [];

    const invalidateFriendListWrapUi = () => {
      if (typeof ctx.clearFriendListWrapSynced === 'function') ctx.clearFriendListWrapSynced();
    };

    let runFriendListPersonaPipeline;

    /** 仅从本地库拉画像摘要并写回左侧列表（不请求 listMessengerProfilesAndSyncDb）。 */
    const loadFriendProfileByAppIds_UpdateUI_ViaDb = async (appIds) => {
      if (!Array.isArray(appIds) || !appIds.length) return;
      if (typeof ctx.invokeWithPlatform !== 'function') return;
      try {
        const local = await ctx.invokeWithPlatform('controller.userProfileCtr.getMessengerUserPersonaSummariesByAppIds', { appIds });
        if (local && local.success && Array.isArray(local.data) && local.data.length) {
          applySummariesToSidebar(local.data);
        }
      } catch (_) {}
    };

    /** 远端 listMessengerProfilesAndSyncDb 同步落库后，用返回结果写回左侧列表昵称。 */
    const loadFriendProfileByAppIds_UpdateUI_ViaNet = async (appIds, userId) => {
      if (!Array.isArray(appIds) || !appIds.length) return;
      if (typeof ctx.invokeWithPlatform !== 'function') return;
      try {
        const remote = await ctx.invokeWithPlatform('controller.userProfileCtr.listMessengerProfilesAndSyncDb', {
          appIds,
          userId: userId != null && userId !== '' ? String(userId) : '',
        });
        if (remote && remote.success && Array.isArray(remote.data) && remote.data.length) {
          applyProfilesToSidebar(remote.data);
        }
      } catch (_) {}
    };

 
    let resizeReloadTimer = 0;//resize 连续触发时的防抖 timer，避免拖动窗口时频繁 IPC 
    
    /**
     * 左侧好友列表「完整画像同步」的防抖调度器（450ms）。
     * 列表 DOM 突变（MutationObserver）、切回可见、首次绑 observer 等会调用 schedule()；
     * 到期后执行 runFriendListPersonaPipeline：ViaDb → ViaNet（listMessengerProfilesAndSyncDb）。
     * 与 scheduleLoadLocalPersonaSummariesOnUrlChange 不同：后者仅路由/resize 时读本地库，不走远端同步。
     */
    const schedule = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = 0;
        if (typeof runFriendListPersonaPipeline === 'function') {
          runFriendListPersonaPipeline().catch(() => {});
        }
      }, MESSENGER_PERSONA_DEBOUNCE_MS);
    };


    const isRelevantListMutationNode = (node) => {
      if (!node || node.nodeType !== 1) return false;
      const el = node;
      if (String(el.tagName).toUpperCase() === 'IMG') return true;
      if (String(el.tagName).toUpperCase() === 'A') {
        const h = el.getAttribute('href') || '';
        return h.includes('/t/');
      }
      return !!(el.querySelector && el.querySelector(FRIEND_LIST_ITEM_SELECTOR));
    };

    const listMutationsHit = (mutations) => {
      let hit = false;
      for (const mu of mutations) {
        if (mu.type === 'attributes') {
          const t = mu.target;
          if (t && t.nodeType === 1 && String(t.tagName).toUpperCase() === 'IMG') {
            hit = true;
            break;
          }
        }
        if (mu.type === 'childList') {
          if (mu.addedNodes && mu.addedNodes.length) {
            for (const n of mu.addedNodes) {
              if (isRelevantListMutationNode(n)) {
                hit = true;
                break;
              }
            }
          }
          if (!hit && mu.removedNodes && mu.removedNodes.length) {
            for (const n of mu.removedNodes) {
              if (isRelevantListMutationNode(n)) {
                hit = true;
                break;
              }
            }
          }
          if (hit) break;
        }
      }
      return hit;
    };

    /**
     * 点击左侧会话列表项：用项上已有画像备注（属性 + 展示 span，不查库）在路由切到该线程后同步聊天区标题。
     */
    const friendListWrapClick = (ev) => {
      const wrapEl = listWrapRef;
      if (!wrapEl || ev.currentTarget !== wrapEl) return;
      const a =
        ev.target && typeof ev.target.closest === 'function'
          ? ev.target.closest(FRIEND_LIST_ITEM_SELECTOR)
          : null;
      if (!a || !wrapEl.contains(a)) return;

      const tid =
        String(a.getAttribute('chat_365_friend_item_id') || '').trim() ||
        (typeof ctx.getContent_ChatId_ByFriendListItem === 'function'
          ? String(ctx.getContent_ChatId_ByFriendListItem(a) || '').trim()
          : '') ||
        '';
      const span = findDisplayNameSpanInListItem(a);
      let label = span ? String(span.textContent || '').trim() : '';
      const remarkOnly = String(a.getAttribute('chat_365_friend_item_nickName') || '').trim();
      if (!label && remarkOnly && span) {
        const systemName = resolveSystemNameForNickEl(span);
        label = remarkOnly ? `${remarkOnly}（${systemName}）` : systemName;
      }
      if (!tid || !label) return;

      friendListHeaderResyncSeq += 1;
      const resyncSeq = friendListHeaderResyncSeq;
      friendListHeaderResyncTimeouts.forEach((x) => window.clearTimeout(x));
      friendListHeaderResyncTimeouts = [];

      const trySync = () => {
        const cur =
          (typeof ctx.messengerFriendListExtractThreadIdFromLocation === 'function' &&
            String(ctx.messengerFriendListExtractThreadIdFromLocation() || '').trim()) ||
          (typeof ctx.getContent_ChatId_CurrentChat === 'function' &&
            String(ctx.getContent_ChatId_CurrentChat() || '').trim()) ||
          '';
        if (!cur || String(cur) !== String(tid)) return false;
        syncChatHeaderNickname(label);
        return true;
      };

      const safeTrySync = () => {
        if (resyncSeq !== friendListHeaderResyncSeq) return false;
        return trySync();
      };

      const runDeferred = () => {
        safeTrySync();
        let n = 0;
        const id = window.setInterval(() => {
          n += 1;
          if (safeTrySync() || n >= 50) window.clearInterval(id);
        }, 50);
      };
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(runDeferred);
      });

      [500, 1200].forEach((ms) => {
        const t = window.setTimeout(() => {
          safeTrySync();
        }, ms);
        friendListHeaderResyncTimeouts.push(t);
      });
    };

    //作用：保证「左侧好友列表容器」上已经挂好监听；若容器换了，就先拆掉旧监听再绑到新的容器上。
    const ensureListObserverBound = () => {
      const wrap = typeof ctx.getElement_FriendListWrap === 'function' ? ctx.getElement_FriendListWrap() : null;
      if (!wrap) return false;
      if (wrap === listWrapRef && listMo) {
        return true;
      }
      if (listMo) {
        listMo.disconnect();
        listMo = null;
      }
      listWrapRef = null;
      if (friendListClickBound && friendListClickHandler) {
        friendListHeaderResyncSeq += 1;
        friendListHeaderResyncTimeouts.forEach((x) => window.clearTimeout(x));
        friendListHeaderResyncTimeouts = [];
        friendListClickBound.removeEventListener('click', friendListClickHandler, true);
        friendListClickBound = null;
        friendListClickHandler = null;
      }
      listWrapRef = wrap;

      friendListClickHandler = friendListWrapClick;
      friendListClickBound = wrap;
      wrap.addEventListener('click', friendListClickHandler, true);

      listMo = new MutationObserver((mutations) => {
        const st = window._state_messenger_ || {};
        if (st.messengerFriendListPersonaDomApplySilent) return;
        const hit = listMutationsHit(mutations);
        if (!hit) return;
        if (st.messengerFriendListPersonaPipelineRunning) {
          st.messengerFriendListPersonaStale = true;
          return;
        }
        invalidateFriendListWrapUi();
        schedule();
      });
      listMo.observe(wrap, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src', 'href'],
      });

      return true;
    };

    runFriendListPersonaPipeline = async () => {
      if (typeof ctx.invokeWithPlatform !== 'function') return;
      ensureListObserverBound();
      const appIds = typeof ctx.getContent_AllChatId === 'function' ? ctx.getContent_AllChatId() : [];
      if (!appIds.length) return;
      const _pSt = (window._state_messenger_ = window._state_messenger_ || {});
      if (_pSt.messengerFriendListPersonaPipelineRunning) return;
      _pSt.messengerFriendListPersonaPipelineRunning = true;
      _pSt.messengerFriendListPersonaDomApplySilent = true;

      const uidRaw = typeof ctx.getContent_UserId === 'function' ? ctx.getContent_UserId() : null;
      const userId = uidRaw != null && uidRaw !== '' ? String(uidRaw) : '';

      try {
        await loadFriendProfileByAppIds_UpdateUI_ViaDb(appIds);
        await loadFriendProfileByAppIds_UpdateUI_ViaNet(appIds, userId);
      } catch (_) {
        /* ignore */
      } finally {
        const st = window._state_messenger_ || {};
        const stale = !!st.messengerFriendListPersonaStale;
        if (stale) st.messengerFriendListPersonaStale = false;
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            st.messengerFriendListPersonaDomApplySilent = false;
            st.messengerFriendListPersonaPipelineRunning = false;
            if (stale) {
              if (typeof ctx.clearFriendListWrapSynced === 'function') ctx.clearFriendListWrapSynced();
              window.setTimeout(() => schedule(), MESSENGER_PERSONA_DEBOUNCE_MS);
            } else if (typeof ctx.markFriendListWrapSynced === 'function') {
              ctx.markFriendListWrapSynced();
            }
          });
        });
      }
    };

    const tryBindObserver = () => {
      if (!ensureListObserverBound()) {
        window.setTimeout(tryBindObserver, 1200);
        return;
      }
      schedule();
    };

    const onMessengerUiMaybeFresh = () => {
      const st = window._state_messenger_ || {};
      if (st.messengerFriendListPersonaDomApplySilent) return;
      if (st.messengerFriendListPersonaPipelineRunning) {
        st.messengerFriendListPersonaStale = true;
        return;
      }
      invalidateFriendListWrapUi();
      schedule();
    };
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState !== 'visible') return;
        onMessengerUiMaybeFresh();
      },
      false,
    );
    window.addEventListener(
      'pageshow',
      (e) => {
        if (e && e.persisted) onMessengerUiMaybeFresh();
      },
      false,
    );
    const showPersonaSummariesFromDbForDelay = (time=2000) => {
      setTimeout(() => {
        showPersonaSummariesFromDb();
      }, time);
    }
    /** 地址栏 / 路由 / 窗口 resize：仅从数据库拉画像摘要并刷新左侧列表（路由由 Messenger_0_EventRoute 派发）。 */
    const showPersonaSummariesFromDb = () => {
      console.log('[Messenger_4_FriendList]url变化触发：D1');
      ensureListObserverBound();
      window.requestAnimationFrame(() => {//requestAnimationFrame =「在浏览器下一帧绘制前执行回调」；你们这里连写两次，是为了路由切换后晚一点再读左侧列表，减少 DOM 还没就绪就取 appIds 的问题。
        window.requestAnimationFrame(() => {
          //Messenger 切路由后，左侧列表 DOM 往往第一帧还没完全挂上，单层 rAF 有时 getContent_AllChatId() 仍为空；双层是常见写法，用来尽量等 FB 的 SPA 把列表 DOM 画稳再采集 ID。
          const appIds = typeof ctx.getContent_AllChatId === 'function' ? ctx.getContent_AllChatId() : [];
          console.log('[Messenger_4_FriendList]url变化触发：D2',appIds);
          loadFriendProfileByAppIds_UpdateUI_ViaDb(appIds).catch(() => {});
        });
      });
    };
    /** 窗口尺寸变化：防抖后复用 scheduleLoadLocalPersonaSummariesOnUrlChange，刷新左侧列表本地画像摘要 */
    const scheduleLoadLocalPersonaSummariesOnResize = () => {
      if (resizeReloadTimer) window.clearTimeout(resizeReloadTimer);
      resizeReloadTimer = window.setTimeout(() => {
        resizeReloadTimer = 0;
        showPersonaSummariesFromDb();
      }, MESSENGER_PERSONA_DEBOUNCE_MS);
    };
    /** 任意 `[role="tablist"]` 内点击：不绑具体 DOM 节点（Messenger 会整段替换），用 document 捕获 + closest 判断。 */
    const ensureDocumentTablistClickDelegate = () => {
      const st = (window._state_messenger_ = window._state_messenger_ || {});
      if (st.messengerFriendListTablistDocClickBound) return;
      st.messengerFriendListTablistDocClickBound = true;
      document.addEventListener(
        'click',
        (ev) => {
          try {
            const t = ev.target;
            if (!t || typeof t.closest !== 'function') return;
            if (!t.closest('[role="tablist"]')) return;
            showPersonaSummariesFromDbForDelay(100);
          } catch (_) {}
        },
        true
      );
    };
    ensureDocumentTablistClickDelegate();
    ctx.addEventListenerOnRouteChange?.(showPersonaSummariesFromDbForDelay);
    window.addEventListener('resize', scheduleLoadLocalPersonaSummariesOnResize, { passive: true });/** 分屏、缩放 WebView 等导致列表重排时，与路由变化同样从库刷新昵称展示 */
    tryBindObserver();
  };

  ctx.messengerFriendListExtractThreadIdFromLocation = extractThreadIdFromLocation;
  ctx.messengerFriendListFindListAnchorByThreadId = findListAnchorByThreadId;
  ctx.messengerFriendListCollectSidebarEntries = messengerFriendListCollectSidebarEntries;
  ctx.messengerFriendListSetNicknameForCurrentUrl = messengerFriendListSetNicknameForCurrentUrl;
  ctx.messengerFriendListSyncChatHeaderNickname = syncChatHeaderNickname;
  ctx.messengerFriendListApplyPersonaLabelToItem = applyPersonaLabelToListItem;
  ctx.setupFriendListPersonaSync = setupFriendListPersonaSync;
})();
