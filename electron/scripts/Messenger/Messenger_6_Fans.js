(() => {
  // Messenger 粉丝同步：只采集页面已经渲染出来的联系人/会话 DOM。
  const ctx = window.__chat365_messenger_ctx;
  if (!ctx?.ipc) return;
  if (window._state_messenger_?.fansDomSyncBound) return;
  (window._state_messenger_ = window._state_messenger_ || {}).fansDomSyncBound = true;

  const st = window._state_messenger_;
  const DEFAULT_CONTACT_SYNC_INTERVAL_MS = 5 * 60 * 1000;
  let syncTimer = 0;
  let selectedContactSyncTimer = 0;
  let lastSelectedContactSyncKey = '';

  const isElementVisible = (el) => {
    if (!el || typeof el.getBoundingClientRect !== 'function') return false;
    const rect = el.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return false;
    const style = window.getComputedStyle ? window.getComputedStyle(el) : null;
    return !(style && (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0));
  };

  const cleanText = (value) =>
    String(value || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .trim();

  const normalizeOneLine = (value) => cleanText(value).replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();

  const textEquals = (value, target) => normalizeOneLine(value).toLowerCase() === String(target || '').toLowerCase();

  const normalizeMessengerHrefPath = (hrefAttr) => {
    try {
      const u = new URL(String(hrefAttr || '').trim(), window.location.origin || 'https://www.messenger.com');
      return u.pathname || '';
    } catch (_) {
      return String(hrefAttr || '');
    }
  };

  const extractMessengerIdentityFromHref = (hrefAttr) => {
    const path = normalizeMessengerHrefPath(hrefAttr);
    const threadMatch = path.match(/\/(?:messages\/)?(?:e2ee\/)?t\/(\d{6,})(?:\/|$)/);
    if (threadMatch) return { id: threadMatch[1], idType: 'threadId' };
    const profileMatch = path.match(/^\/(\d{6,})\/?$/);
    if (profileMatch) return { id: profileMatch[1], idType: 'userId' };
    return { id: '', idType: '' };
  };

  const getCurrentChatFriendIds = () => {
    const chatId =
      typeof ctx.getContent_ChatId_CurrentChat === 'function'
        ? String(ctx.getContent_ChatId_CurrentChat() || '').trim()
        : '';
    const friendId =
      typeof ctx.getContent_FriendId_CurrentChat === 'function'
        ? String(ctx.getContent_FriendId_CurrentChat() || '').trim()
        : '';
    return { chatId, friendId };
  };

  const hasFriendIdSearchKey = (friendId) => {
    const id = String(friendId || '').trim();
    const source = window.friendIdSearchKey;
    if (!id || !source) return false;
    if (source instanceof Set) return source.has(id);
    if (Array.isArray(source)) return source.includes(id);
    if (typeof source === 'string') return source.split(',').map((item) => item.trim()).includes(id);
    if (typeof source.includes === 'function') return source.includes(id);
    return false;
  };

  const getFriendIdFromIdentity = (identity) => (identity?.idType === 'userId' ? String(identity.id || '').trim() : '');

  const getImageSrc = (root) => {
    const img = root?.querySelector?.('img');
    return String(img?.getAttribute?.('src') || img?.src || '').trim();
  };

  const shouldSkipNameText = (text) => {
    if (!text || text.length < 2 || text.length > 80) return true;
    if (/^(chats|messenger|search messenger|recent searches|your contacts)$/i.test(text)) return true;
    if (/^(you:|you sent|sent|missed|audio call|photo|gif|hello|你好)/i.test(text)) return true;
    if (/\b(?:\d+[smhd]|mon|tue|wed|thu|fri|sat|sun)\b/i.test(text)) return true;
    return false;
  };

  const getBestTextFromCandidate = (root) => {
    const texts = [];
    const pushText = (value) => {
      const text = normalizeOneLine(value);
      if (shouldSkipNameText(text)) return;
      texts.push(text);
    };

    root?.querySelectorAll?.('strong, span, h1, h2, h3, div[dir="auto"]').forEach((node) => {
      if (isElementVisible(node)) pushText(node.textContent);
    });
    pushText(root?.getAttribute?.('aria-label'));

    const fallbackLines = cleanText(root?.innerText || root?.textContent || '')
      .split('\n')
      .map(normalizeOneLine)
      .filter((line) => !shouldSkipNameText(line));
    return texts[0] || fallbackLines[0] || '';
  };

  const buildRenderedContact = (root, source) => {
    if (!root || !isElementVisible(root)) return null;
    const link = root.matches?.('a[href]') ? root : root.querySelector?.('a[href]');
    const href = link?.getAttribute?.('href') || '';
    const identity = extractMessengerIdentityFromHref(href);
    const name = getBestTextFromCandidate(root);
    const avatar = getImageSrc(root);
    if (!name && !identity.id) return null;
    return {
      id: identity.id || '',
      idType: identity.idType || '',
      friendId: getFriendIdFromIdentity(identity),
      name: name || identity.id || '',
      avatar,
      href,
      source,
    };
  };

  const getVisibleNavigations = () =>
    Array.from(document.querySelectorAll('[role="navigation"]')).filter(isElementVisible);

  const findSecondNavigationChatsContainer = () => {
    const navigations = getVisibleNavigations();
    const second = navigations[1] || null;
    if (!second) return null;
    const chats = Array.from(second.querySelectorAll('[aria-label]')).find((node) =>
      isElementVisible(node) && textEquals(node.getAttribute('aria-label'), 'Chats')
    );
    return chats || second;
  };

  const findChatsContainer = () => {
    // 你截图里的联系人列表在第二个 role="navigation" 里面，优先用这个容器，避免扫到右侧聊天区。
    const secondNav = findSecondNavigationChatsContainer();
    if (secondNav) return secondNav;

    const exact = document.querySelector('[aria-label="Chats"]');
    if (exact && isElementVisible(exact)) return exact;
    return (
      Array.from(document.querySelectorAll('[aria-label]')).find(
        (node) => isElementVisible(node) && textEquals(node.getAttribute('aria-label'), 'Chats')
      ) || null
    );
  };

  const collectChatsNavigationContacts = () => {
    const wrap = findChatsContainer();
    if (!wrap) return [];
    const virtualRows = Array.from(wrap.querySelectorAll('[data-virtualized="false"]')).filter(isElementVisible);
    const rows = virtualRows.length
      ? virtualRows
      : Array.from(wrap.querySelectorAll('a[href], [role="link"], [role="button"]')).filter(isElementVisible);
    const contacts = [];
    for (const row of rows) {
      const contact = buildRenderedContact(row, 'chats-navigation');
      if (contact && contact.name) contacts.push(contact);
    }
    return contacts;
  };

  const collectSidebarRenderedContacts = () => {
    const items = typeof ctx.getElements_FriendListItem === 'function' ? ctx.getElements_FriendListItem() : [];
    const contacts = [];
    const currentChat = getCurrentChatFriendIds();
    for (const item of items || []) {
      const href = item.getAttribute?.('href') || '';
      const identity = extractMessengerIdentityFromHref(href);
      const threadId =
        typeof ctx.getContent_ChatId_ByFriendListItem === 'function'
          ? String(ctx.getContent_ChatId_ByFriendListItem(item) || '').trim()
          : identity.id;
      const friendId =
        getFriendIdFromIdentity(identity) ||
        (threadId && threadId === currentChat.chatId ? currentChat.friendId : '');
      const nickEl =
        typeof ctx.getElement_nickname_ByFriendListItem === 'function'
          ? ctx.getElement_nickname_ByFriendListItem(item)
          : null;
      const name = normalizeOneLine(nickEl?.textContent || getBestTextFromCandidate(item));
      const avatarEl =
        typeof ctx.getElement_headImg_ByFriendListItem === 'function'
          ? ctx.getElement_headImg_ByFriendListItem(item)
          : item.querySelector?.('img');
      const avatar = String(avatarEl?.getAttribute?.('src') || avatarEl?.src || '').trim();
      if (!threadId && !name) continue;
      contacts.push({
        id: threadId,
        idType: threadId ? 'threadId' : '',
        friendId,
        name: name || threadId,
        avatar,
        href,
        source: 'sidebar',
      });
    }
    return contacts.length ? contacts : collectChatsNavigationContacts();
  };

  const collectSearchRenderedContacts = () => {
    const title = Array.from(document.querySelectorAll('span, div[dir="auto"], h1, h2, h3')).find(
      (node) => isElementVisible(node) && textEquals(node.textContent, 'Your contacts')
    );
    if (!title) return [];

    const panel = title.closest?.('[role="dialog"], [role="main"], [aria-label], div') || document.body;
    const allRows = Array.from(panel.querySelectorAll('a[href], [role="button"], [role="link"]'));
    const contacts = [];
    for (const node of allRows) {
      if (!isElementVisible(node)) continue;
      const rect = node.getBoundingClientRect();
      const titleRect = title.getBoundingClientRect();
      if (!rect || rect.top <= titleRect.bottom) continue;

      const href = node.matches?.('a[href]')
        ? node.getAttribute('href')
        : node.querySelector?.('a[href]')?.getAttribute('href');
      const identity = extractMessengerIdentityFromHref(href);
      const hasAvatar = !!node.querySelector?.('img');
      if (!hasAvatar && !identity.id) continue;

      const contact = buildRenderedContact(node, 'your-contacts');
      if (contact && contact.name) contacts.push(contact);
    }
    return contacts;
  };

  const collectRenderedMessengerContacts = (options = {}) => {
    const sidebarContacts = options.includeSidebar === false ? [] : collectSidebarRenderedContacts();
    const shouldUseSearchPanel =
      options.includeSearchPanel === true ||
      (options.includeSearchPanel !== false && sidebarContacts.length === 0);
    const raw = sidebarContacts.concat(shouldUseSearchPanel ? collectSearchRenderedContacts() : []);
console.log('eeeeee', raw);

    const seen = new Set();
    const contacts = [];
    for (const item of raw) {
      const key = item.id ? `id:${item.id}` : `name:${item.name || ''}|avatar:${item.avatar || ''}`;
      if (!item.name && !item.id) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      contacts.push(item);
    }

    if (!options.silent) {
      console.groupCollapsed(`[Messenger粉丝][DOM] 已采集已渲染联系人：${contacts.length} 条`);
      console.table(
        contacts.map((item, index) => ({
          index: index + 1,
          id: item.id,
          idType: item.idType,
          friendId: item.friendId,
          name: item.name,
          avatar: item.avatar,
          source: item.source,
          href: item.href,
        }))
      );
      console.log('[Messenger粉丝][DOM] 原始联系人结果：', contacts);
      console.groupEnd();
    }
    console.log('联系人',contacts);
    return contacts;
  };

  const toMessengerFanPayload = (contacts) => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const addTime = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const currentChatId =
      typeof ctx.getContent_ChatId_CurrentChat === 'function'
        ? String(ctx.getContent_ChatId_CurrentChat() || '').trim()
        : '';
    const currentFriendId =
      typeof ctx.getContent_FriendId_CurrentChat === 'function'
        ? String(ctx.getContent_FriendId_CurrentChat() || '').trim()
        : '';
    return (contacts || [])
      .map((item) => {
        const id = String(item.id || item.name || '').trim();
        const friendId = String(item.friendId || (id && id === currentChatId ? currentFriendId : '')).trim();
        const fansId = friendId || id || normalizeOneLine(item.name || '');
        const name = normalizeOneLine(item.name || id || 'Messenger用户');
        if (!id && !name) return null;
        return {
          fansId,
          fansPhone: fansId|| id || name,
          fansName: name,
          chatIdentity: id,
          platform: 'Messenger',
          source: '自动扫描',
          avatarUrl: item.avatar || '',
          addTime,
        };
      })
      .filter(Boolean);
  };

  const getMessengerAppInfo = () => {
    const userId = String(ctx.getContent_UserId?.() || '').trim();
    const appId = userId || String(window.electronAPI?.cardId || '').trim() || 'unknown';
    return {
      appId,
      appPhone: appId,
      appName: 'Messenger Account',
    };
  };

  const syncMessengerFansPayload = async (fans, options = {}) => {
    if (!fans.length) {
      if (!options.silent) {
        console.warn('[Messenger Fans][DOM] no contact to sync.');
      }
      return { status: false, message: 'no contact to sync', fans };
    }
    if (!window.electronAPI?.syncWhatsAppContacts) {
      if (!options.silent) {
        console.warn('[Messenger Fans][DOM] syncWhatsAppContacts is not exposed.');
      }
      return { status: false, message: 'syncWhatsAppContacts missing', fans };
    }
    const result = await window.electronAPI.syncWhatsAppContacts({
      ...getMessengerAppInfo(),
      fans,
      isBatchAdd: true,
    });
    return { result, fans };
  };

  const getClickedMessengerContactLink = (target) => {
    const link = target?.closest?.('a[href*="/t/"]');
    if (!link || !isElementVisible(link)) return null;
    return link;
  };

  const syncSelectedMessengerContact = async (clickedItem, options = {}) => {
    const clickedContact = buildRenderedContact(clickedItem, 'selected-contact') || {};
    const clickedChatId =
      typeof ctx.getContent_ChatId_ByFriendListItem === 'function'
        ? String(ctx.getContent_ChatId_ByFriendListItem(clickedItem) || '').trim()
        : String(clickedContact.id || '').trim();
    const current = getCurrentChatFriendIds();
    const chatId = current.chatId || clickedChatId || String(clickedContact.id || '').trim();
    const friendId = current.friendId || String(clickedContact.friendId || '').trim();
    if (hasFriendIdSearchKey(friendId)) {
      return { status: true, message: 'friendId skipped', friendId };
    }
    const name = normalizeOneLine(
      ctx.getContent_FriendName_CurrentChat?.() || clickedContact.name || chatId || 'Messenger user'
    );
    const avatar = String(ctx.getContent_FriendAvatar_CurrentChat?.() || clickedContact.avatar || '').trim();
    const fans = toMessengerFanPayload([
      {
        id: chatId,
        idType: chatId ? 'threadId' : clickedContact.idType || '',
        friendId,
        name,
        avatar,
        href: clickedItem?.getAttribute?.('href') || clickedContact.href || '',
        source: 'selected-contact',
      },
    ]);
    const key = `${fans[0]?.fansId || ''}|${fans[0]?.chatIdentity || ''}`;
    if (key && key === lastSelectedContactSyncKey) return { status: true, message: 'duplicate skipped', fans };
    lastSelectedContactSyncKey = key;
    const result = await syncMessengerFansPayload(fans, options);
    if (!options.silent) {
      console.log('[Messenger Fans][DOM] selected contact sync result:', result, fans);
    }
    return result;
  };

  const scheduleSelectedMessengerContactSync = (clickedItem) => {
    window.clearTimeout(selectedContactSyncTimer);
    let attempts = 0;
    const run = () => {
      attempts += 1;
      const current = getCurrentChatFriendIds();
      if (!current.friendId && attempts < 5) {
        selectedContactSyncTimer = window.setTimeout(run, 500);
        return;
      }
      if (hasFriendIdSearchKey(current.friendId)) return;
      syncSelectedMessengerContact(clickedItem, { silent: true }).catch((error) => {
        console.warn('[Messenger Fans][DOM] selected contact sync failed:', error);
      });
    };
    selectedContactSyncTimer = window.setTimeout(run, 500);
  };

  const setupSelectedMessengerContactSync = () => {
    if (st.selectedContactSyncBound) return;
    st.selectedContactSyncBound = true;
    document.addEventListener(
      'click',
      (event) => {
        const clickedItem = getClickedMessengerContactLink(event.target);
        console.log('ccccc', clickedItem);
        const friendId =  typeof ctx.getContent_FriendId_CurrentChat === 'function'
        ? String(ctx.getContent_FriendId_CurrentChat() || '').trim()
        : '';
        console.log('friendId', friendId);
        //如果 friendId 存在friendIdSearchKey 中，则不执行 syncSelectedMessengerContact
        if (hasFriendIdSearchKey(friendId)) {
          return;
        }
        if (!clickedItem) return;
        scheduleSelectedMessengerContactSync(clickedItem);
      },
      true
    );
  };

  const syncRenderedMessengerContacts = async (options = {}) => {
    const contacts = collectRenderedMessengerContacts(options);
    const fans = toMessengerFanPayload(contacts);
    const userId = String(ctx.getContent_UserId?.() || '').trim();
    const appId = userId || String(window.electronAPI?.cardId || '').trim() || 'unknown';
    console.log('联系人',contacts);
    console.log('粉丝',fans);
    if (!fans.length) {
      if (!options.silent) {
        console.warn('[Messenger粉丝][DOM] 没有可同步的已渲染联系人。请先打开 Messenger 左侧会话列表或联系人搜索面板。');
      }
      return { status: false, message: '没有可同步的已渲染联系人', fans };
    }
    if (!window.electronAPI?.syncWhatsAppContacts) {
      if (!options.silent) {
        console.warn('[Messenger粉丝][DOM] preload 没有暴露 syncWhatsAppContacts。');
      }
      return { status: false, message: 'syncWhatsAppContacts 缺失', fans };
    }
    const result = await window.electronAPI.syncWhatsAppContacts({
      appId,
      appPhone: appId,
      appName: 'Messenger Account',
      fans,
      isBatchAdd: true,
    });
    if (!options.silent) {
      console.log('[Messenger粉丝][DOM] 已渲染联系人同步结果：', result, fans);
    }
    return { result, fans };
  };

  const initFansSyncTimer = () => {
    window.clearInterval(syncTimer);
    const cfg = window.globalConfig || {};
    if (cfg.autoRefresh === false) return;
    const interval =
      Number(cfg.refreshInterval || 0) > 0
        ? Number(cfg.refreshInterval) * 60 * 1000
        : DEFAULT_CONTACT_SYNC_INTERVAL_MS;
    syncTimer = window.setInterval(() => {
      syncRenderedMessengerContacts({ silent: true }).catch(() => {});
    }, interval);
  };

  const setupMessengerFansSync = () => {
    st.fansDomStarted = true;
    ctx.collectRenderedMessengerContacts = collectRenderedMessengerContacts;
    ctx.syncRenderedMessengerContacts = syncRenderedMessengerContacts;
    ctx.syncSelectedMessengerContact = syncSelectedMessengerContact;
    ctx.initMessengerFansSyncTimer = initFansSyncTimer;
    window.chat365CollectMessengerRenderedContacts = collectRenderedMessengerContacts;
    window.chat365SyncMessengerRenderedContacts = syncRenderedMessengerContacts;
    window.chat365SyncSelectedMessengerContact = syncSelectedMessengerContact;
    setupSelectedMessengerContactSync();
    window.clearInterval(syncTimer);
    console.info(
      '[Messenger粉丝] 工具已就绪。执行 chat365CollectMessengerRenderedContacts() 采集已渲染联系人；执行 chat365SyncMessengerRenderedContacts() 同步联系人。'
    );
  };

  ctx.collectRenderedMessengerContacts = collectRenderedMessengerContacts;
  ctx.syncRenderedMessengerContacts = syncRenderedMessengerContacts;
  ctx.syncSelectedMessengerContact = syncSelectedMessengerContact;
  ctx.initMessengerFansSyncTimer = initFansSyncTimer;
  ctx.setupMessengerFansSync = setupMessengerFansSync;
  window.chat365CollectMessengerRenderedContacts = collectRenderedMessengerContacts;
  window.chat365SyncMessengerRenderedContacts = syncRenderedMessengerContacts;
  window.chat365SyncSelectedMessengerContact = syncSelectedMessengerContact;
})();
