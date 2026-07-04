/**
 * Instagram 注入链第 1 步：DOM 工具、composer、sessionKey、壳层 URL 上报等（依赖 0_Bootstrap 的 ctx）。
 * 注入顺序：Instagram_0_Bootstrap → Instagram_0_EventRoute → 本文件 → …
 */
(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  const ctx = window.__chat365_instagram_ctx;
  if (!ctx?.ipc) return;
  if (window._state_instagram_?.bootstrapPage) return;
  (window._state_instagram_ = window._state_instagram_ || {}).bootstrapPage = true;
  const ipc = ctx.ipc;
  const getCardId = () => String(window.electronAPI?.cardId || '').trim();

  //-----------------------------------------------通用：获取元素---------------------------------------------------//
  /** Instagram 会话页统一 DOM 入口：带 `[aria-hidden]` 的 main（属性存在即可，不限定取值）。 */
  const getElement_ChatMain = () => document.querySelector('[role="main"]');
 console.log('main', getElement_ChatMain());

  const INSTAGRAM_TEXTBOX_SELECTOR = '[role="textbox"][contenteditable="true"]';
  const INSTAGRAM_LEXICAL_TEXTBOX_SELECTOR = `${INSTAGRAM_TEXTBOX_SELECTOR}[data-lexical-editor="true"]`;

  const isVisibleElement = (node) => {
    const rect = node?.getBoundingClientRect?.();
    return !!rect && rect.width > 0 && rect.height > 0;
  };

  const getStoryShareTextbox = () => {
    const candidates = Array.from(document.querySelectorAll(INSTAGRAM_LEXICAL_TEXTBOX_SELECTOR)).filter(isVisibleElement);
    return (
      candidates.find((node) => /返回并分享|reply and share|share/i.test(String(node.getAttribute('aria-label') || ''))) ||
      null
    );
  };

  const getElement_ChatInput = () => {
    if (getStoryShareTextbox()) return null;
    const main = getElement_ChatMain();
    if (!main) return null;
    return main.querySelector(INSTAGRAM_TEXTBOX_SELECTOR);
  };

  /** 从输入框沿父链向上，第一个 role="region" 即为串文区域（见 .1planning/0508）。 */
  const getElement_ChatInputWrap = () => {
    const tb = getElement_ChatInput();
    //console.log('url变化触发：555555555555555555555555==>输入框为空：'+(!tb) );
    if (!tb || tb.nodeType !== Node.ELEMENT_NODE) return null;
    const main = tb.closest?.('[role="main"]');
    let n = tb.parentElement;
    for (let depth = 0; depth < 32 && n; depth++) {
      if (n.getAttribute?.('role') === 'region') {
        if (!main || main.contains(n)) return n;
      }
      n = n.parentElement;
    }
    return tb.parentElement || null;
  };

  /**
   * 发送按钮相关节点：Instagram 输入框旁的发送按钮是 `div[role="button"]`，文本为“发送”。
   * 从输入框向上找同时包含输入框和发送按钮的父容器，避免误命中聊天区其它按钮。
   */
  const getElement_ChatSendBtn = () => {
    const input = getElement_ChatInput();
    const isSendSvg = (node) => {
      if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
      if (!node.matches?.('svg[aria-label]')) return false;
      const label = String(node.getAttribute('aria-label') || '').trim();
      return /^(Send|发送)$/i.test(label);
    };
    const isSendButton = (node) => {
      if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
      const text = String(node.textContent || '').replace(/\s+/g, '').trim();
      if (/^(发送|Send)$/i.test(text)) return true;
      return Array.from(node.querySelectorAll?.('svg[aria-label]') || []).some(isSendSvg);
    };
    const getSendButtonFromRoot = (root) => {
      if (!root?.querySelectorAll) return null;
      const buttons = Array.from(root.querySelectorAll('div[role="button"], button, [tabindex="0"]'));
      const sendBtn = buttons.find((btn) => btn !== input && isSendButton(btn));
      if (sendBtn) return sendBtn;
      const sendSvg = Array.from(root.querySelectorAll('svg[aria-label]')).find(isSendSvg);
      if (!sendSvg) return null;
      return sendSvg.closest?.('[role="button"], button, [tabindex="0"]') || sendSvg.parentElement;
    };
    if (input) {
      let n = input.parentElement;
      for (let depth = 0; depth < 12 && n; depth++) {
        const sendBtn = getSendButtonFromRoot(n);
        if (sendBtn) return sendBtn;
        n = n.parentElement;
      }
    }

    const wrap = getElement_ChatInputWrap();
    if (!wrap) return null;
    const sendBtn = getSendButtonFromRoot(wrap);
    if (sendBtn) return sendBtn;
    const titleEl = wrap.querySelector('title');
    const pp = titleEl?.parentElement?.parentElement;
    return pp || null;
  };

  ctx.getElement_ChatMain = getElement_ChatMain;
  ctx.getElement_ChatInput = getElement_ChatInput;
  ctx.getElement_ChatInputWrap = getElement_ChatInputWrap;
  ctx.getElement_ChatSendBtn = getElement_ChatSendBtn;
  /** 串文容器（同 getElement_ChatInputWrap）。 */
  const getThreadComposer = () => getElement_ChatInputWrap();
  ctx.getThreadComposer = getThreadComposer;
  //-----------------------------------------------通用：获取内容---------------------------------------------------//
  const getContent_UserId = () => {
      const ds_user_id = document.cookie.match(/(?:^|;\s*)ds_user_id=([^;]*)/)?.[1];
      if (ds_user_id) return ds_user_id;
      const html = document.documentElement?.innerHTML || '';
      if (!html || typeof html !== 'string') return null;
      const m = html.match(/"USER_ID"\s*:\s*"(\d+)"/);
      if (!m) return null;
      const n = Number(m[1]);
      if(n!=0) return Number.isFinite(n) ? n : null;
      return null;
  };
  const extractInstagramThreadIdFromHref = (hrefAttr) => {
    try {
      const path = new URL(String(hrefAttr || '').trim(), window.location.origin || 'https://www.instagram.com').pathname || '';
      const m = path.match(/\/(?:messages\/(?:e2ee\/)?t\/|direct\/(?:t\/)?|t\/)?(\d{8,})(?:\/|$)/i); 
      return m ? m[1] : '';
    } catch (_) {
      const m = String(hrefAttr || '').match(/\/(?:messages\/(?:e2ee\/)?t\/|direct\/(?:t\/)?|t\/)?(\d{8,})(?:\/|$)/i);
      return m ? m[1] : '';
    }
  };

  const getVisibleInstagramFriendListAnchors = () =>
    Array.from(document.querySelectorAll('div[role="tabpanel"] a[href*="/t/"], div[role="tabpanel"] a[href*="/direct/"]'))
      .filter((a) => {
        const id = extractInstagramThreadIdFromHref(a.getAttribute('href') || a.href || '');
        if (!id) return false;
        const rect = a.getBoundingClientRect?.();
        return !!rect && rect.width > 40 && rect.height > 20;
      });

  const getCurrentChatIdFromFriendList = () => {
    const anchors = getVisibleInstagramFriendListAnchors();
    if (!anchors.length) return '';
    const selected = anchors.find((a) =>
      a.getAttribute('aria-current') === 'page' ||
      a.getAttribute('aria-selected') === 'true' ||
      a.closest?.('[aria-selected="true"], [aria-current="page"]')
    );
    if (selected) return extractInstagramThreadIdFromHref(selected.getAttribute('href') || selected.href || '');

    const friendName =
      typeof getContent_FriendName_CurrentChat === 'function'
        ? String(getContent_FriendName_CurrentChat() || '').trim()
        : '';
    if (friendName) {
      const matched = anchors.find((a) => String(a.textContent || '').trim().includes(friendName));
      if (matched) return extractInstagramThreadIdFromHref(matched.getAttribute('href') || matched.href || '');
    }

    return extractInstagramThreadIdFromHref(anchors[0].getAttribute('href') || anchors[0].href || '');
  };

  /** 当前会话线程 ID：优先 URL；Instagram SPA 不改 URL 时，从当前列表选中项/标题匹配兜底。 */
  const getContent_ChatId_CurrentChat = () => {
    const href = String(window.location?.href || '');
    const fromHref = extractInstagramThreadIdFromHref(href);
    if (fromHref) return fromHref;
    const fromList = getCurrentChatIdFromFriendList();
    if (fromList) {
      (window._state_instagram_ = window._state_instagram_ || {}).lastKnownCurrentThreadId = fromList;
      return fromList;
    }
    const cached = String(window._state_instagram_?.lastKnownCurrentThreadId || '').trim();
    if (cached) return cached;
    return '';
  };

  /** pathname 为 `/连续数字(≥6 位)/` 的个人主页式链接（与 FriendId / Name / Avatar 共用同一锚点）。 */
  const FRIEND_PROFILE_PATH_RE = /^\/(\d{6,})\/?$/;

  const getProfileIdFromHref = (hrefAttr) => {
    const base = window.location?.origin || '';
    try {
      const path = new URL(String(hrefAttr || '').trim(), base).pathname || '';
      const m = path.match(FRIEND_PROFILE_PATH_RE);
      return m ? m[1] : '';
    } catch (_) {
      return '';
    }
  };

  const getElement_FriendProfileLink_CurrentChat = () => {
    const main = getElement_ChatMain();
    if (!main) return null;
    const currentUserId = String(getContent_UserId() || '').trim();
    for (const a of main.querySelectorAll('a[href]')) {
      const raw = String(a.getAttribute('href') || '').trim();
      if (!raw) continue;
      const profileId = getProfileIdFromHref(raw);
      if (!profileId || profileId === currentUserId) continue;
      return a;
    }
    return null;
  };

  /**
   * 当前聊天「对方用户 ID」：在 main 内取上述链接 pathname 中的数字段。
   */
  const getContent_FriendId_CurrentChat = () => {
    const a = getElement_FriendProfileLink_CurrentChat();
    if (!a) return '';
    const friendId = getProfileIdFromHref(a.getAttribute('href'));
    const currentUserId = String(getContent_UserId() || '').trim();
    return friendId && friendId !== currentUserId ? friendId : '';
  };

  /** 对方显示名：同上链接节点 `a` 的文本（trim）。 */
  const getContent_FriendName_CurrentChat = () => {
    const a = getElement_FriendProfileLink_CurrentChat();
    if (!a) return '';
    return String(a.textContent || '').trim();
  };

  /** 对方头像 URL：同上链接节点 `a` 内首个 `img` 的 `src`。 */
  const getContent_FriendAvatar_CurrentChat = () => {
    const a = getElement_FriendProfileLink_CurrentChat();
    if (!a) return '';
    const img = a.querySelector('img');
    if (!img) return '';
    return String(img.getAttribute('src') || img.src || '').trim();
  };

  ctx.getContent_UserId = getContent_UserId;
  ctx.getContent_FriendId_CurrentChat = getContent_FriendId_CurrentChat;
  ctx.getContent_ChatId_CurrentChat = getContent_ChatId_CurrentChat;

  //-----------------------------------------------Instagram 左侧好友列表（tabpanel 唯一；供 Instagram_4 画像列表）---------------------------------------------------//
  const normalizeHrefPath_FB = (hrefAttr) => {
    try {
      const u = new URL(String(hrefAttr || '').trim(), window.location.origin || 'https://www.instagram.com');
      return u.pathname || '';
    } catch (_) {
      return String(hrefAttr || '');
    }
  };

  /** 列表容器已应用画像同步；缺失表示 DOM 已换（切 tab / 重绘）需 Instagram_4 重新拉取 */
  const INSTAGRAM_FRIEND_LIST_WRAP_SYNC_ATTR = 'chat_365_friend_list';

  /** 好友列表外层：产品确认唯一 `tabpanel`。 */
  const getElement_FriendListWrap = () =>
    document.querySelector('div[role="tabpanel"]') ||
    document.querySelector('main [role="navigation"]')?.parentElement ||
    document.body;
  const FRIEND_LIST_ITEM_SELECTOR = 'a[href*="/t/"], a[href*="/direct/"], [role="button"][tabindex="0"]';
  const isInInstagramDialog_IG = (node) => {
    if (!node?.closest) return false;
    if (node.closest('[role="dialog"], [aria-modal="true"], [data-visualcompletion="ignore"] [role="dialog"]')) return true;
    let cur = node.parentElement;
    for (let depth = 0; cur && depth < 8; depth += 1, cur = cur.parentElement) {
      const text = String(cur.innerText || cur.textContent || '').trim();
      if (
        /(^|\n)\s*(New message|新消息)\s*(\n|$)/i.test(text) &&
        /(To:|发给|搜索|Search)/i.test(text)
      ) return true;
    }
    return false;
  };
  const isVisibleNode_IG = (node) => {
    const rect = node?.getBoundingClientRect?.();
    return !!rect && rect.width > 0 && rect.height > 0;
  };
  const getInstagramMessageListBounds_IG = () => {
    const wrap = document.querySelector('div[role="tabpanel"]');
    const rect = wrap?.getBoundingClientRect?.();
    return rect && rect.width > 120 && rect.height > 120 ? rect : null;
  };
  const isInInstagramMessageListColumn_IG = (node) => {
    const rect = node?.getBoundingClientRect?.();
    if (!rect || rect.width <= 0 || rect.height <= 0) return false;
    const bounds = getInstagramMessageListBounds_IG();
    if (bounds) {
      return (
        rect.left >= bounds.left - 6 &&
        rect.right <= bounds.right + 16 &&
        rect.top >= bounds.top - 24 &&
        rect.bottom <= bounds.bottom + 24
      );
    }
    return rect.left >= 300 && rect.right <= Math.min(window.innerWidth * 0.58, 900);
  };

  const clearFriendListWrapSynced = () => {
    const w = getElement_FriendListWrap();
    if (w) w.removeAttribute(INSTAGRAM_FRIEND_LIST_WRAP_SYNC_ATTR);
  };

  const markFriendListWrapSynced = () => {
    const w = getElement_FriendListWrap();
    if (w && w.isConnected) w.setAttribute(INSTAGRAM_FRIEND_LIST_WRAP_SYNC_ATTR, '1');
  };

  const getContent_ChatId_ByFriendListItem = (item) => {
    if (!item || typeof item.getAttribute !== 'function') return '';
    const link = item.matches?.('a[href]') ? item : item.querySelector?.('a[href*="/t/"], a[href*="/direct/"]');
    const href = link?.getAttribute?.('href') || item.getAttribute('href') || '';
    const path = normalizeHrefPath_FB(href);
    const m = path.match(/\/t\/(\d{8,})(?:\/|$)/);
    return m ? m[1] : '';
  };

  const getElements_FriendListItem = () => {
    const wrap = getElement_FriendListWrap();
    if (!wrap) return [];
    return Array.from(wrap.querySelectorAll(FRIEND_LIST_ITEM_SELECTOR))
      .filter((item) => !isInInstagramDialog_IG(item) && isVisibleNode_IG(item) && isInInstagramMessageListColumn_IG(item));
  };

  const getElement_FriendListItem_ByChatId = (chatId) => {
    const tid = String(chatId || '').trim();
    if (!tid) return null;
    const wrap = getElement_FriendListWrap();
    if (!wrap) return null;
    const hits = [];
    for (const a of wrap.querySelectorAll(FRIEND_LIST_ITEM_SELECTOR)) {
      if (getContent_ChatId_ByFriendListItem(a) === tid) hits.push(a);
    }
    if (hits.length > 2) {
      console.warn('[Chat365][FB] getElement_FriendListItem_ByChatId 匹配超过 2 个锚点', tid, hits.length);
    }
    return hits[0] || null;
  };

  /** 与 Instagram_4 一致：8px 占位 div 的上一同级节点内取展示昵称 span。 */
  const getElement_nickname_ByFriendListItem = (item) => {
    if (!item) return null;
    const divs = item.querySelectorAll('div[style]');
    for (const div of divs) {
      if (!/height\s*:\s*8px/i.test(String(div.getAttribute('style') || ''))) continue;
      const prev = div.previousElementSibling;
      if (!prev) continue;
      const nested = prev.querySelector('span span');
      if (nested) return nested;
      const one = prev.querySelector('span');
      if (one) return one;
    }
    return null;
  };

  const getElement_headImg_ByFriendListItem = (item) => (item && item.querySelector ? item.querySelector('img') : null);

  const parseRgbColor_IG = (value) => {
    const m = String(value || '').match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
    if (!m) return null;
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
    };
  };

  const isBlueUnreadDotColor_IG = (value) => {
    const raw = String(value || '').trim();
    if (/--ig-outgoing-message-bubble|--blue|#0095f6|#1877f2/i.test(raw)) return true;
    const rgb = parseRgbColor_IG(value);
    if (!rgb) return false;
    return rgb.b >= 140 && rgb.b > rgb.r + 25 && rgb.b >= rgb.g - 10;
  };

  const isUnreadMarkerNode_IG = (node) => {
    if (!node || typeof node.getBoundingClientRect !== 'function') return false;
    if (isInInstagramDialog_IG(node)) return false;
    const rect = node.getBoundingClientRect();
    if (!rect || rect.width < 1 || rect.height < 1 || rect.width > 20 || rect.height > 20) return false;
    const ratio = rect.width / rect.height;
    if (ratio < 0.72 || ratio > 1.38) return false;
    const style = window.getComputedStyle(node);
    if (!style || style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || 1) <= 0) return false;
    const markerText = String(node.textContent || node.getAttribute?.('aria-label') || node.getAttribute?.('title') || '').trim();
    const hasUnreadText = /^unread$/i.test(markerText) || markerText === '未读';
    if (!hasUnreadText && !isBlueUnreadDotColor_IG(style.backgroundColor)) return false;
    if (hasUnreadText) return true;
    const radius = String(style.borderRadius || '');
    return radius.includes('%') || parseFloat(radius) >= Math.min(rect.width, rect.height) / 3;
  };

  const getElement_unreadNode_ByFriendListItem = (item) => {
    if (!item || !item.querySelectorAll) return null;
    const nodes = Array.from(item.querySelectorAll('div, span, i, [aria-label], [title]'));
    return nodes.find((node) => isUnreadMarkerNode_IG(node)) || null;
  };

  const isConversationClickTarget_IG = (node) => {
    if (!node || typeof node.matches !== 'function' || !node.matches(FRIEND_LIST_ITEM_SELECTOR)) return false;
    if (isInInstagramDialog_IG(node)) return false;
    const rect = node.getBoundingClientRect?.();
    return !!rect && rect.width >= 120 && rect.height >= 36 && isInInstagramMessageListColumn_IG(node);
  };

  const isConversationRowLike_IG = (node) => {
    if (!node || isInInstagramDialog_IG(node)) return false;
    const rect = node.getBoundingClientRect?.();
    if (!rect || rect.width < 180 || rect.height < 36 || rect.height > 120) return false;
    if (!isInInstagramMessageListColumn_IG(node)) return false;
    return !!node.querySelector?.('img, span, div');
  };

  const isConversationClickOrRowTarget_IG = (node) =>
    isConversationClickTarget_IG(node) || isConversationRowLike_IG(node);

  const normalizeFriendListItem_IG = (item) => {
    if (!item || !item.isConnected) return null;
    if (isConversationClickOrRowTarget_IG(item)) return item;
    let node = item.parentElement;
    for (let depth = 0; node && depth < 10; depth += 1, node = node.parentElement) {
      if (isConversationClickOrRowTarget_IG(node) && node.contains(item)) return node;
    }
    const nested = Array.from(item.querySelectorAll?.(FRIEND_LIST_ITEM_SELECTOR) || [])
      .find((node) => isConversationClickTarget_IG(node));
    return nested || item;
  };

  const getConversationItemByUnreadMarker = (marker) => {
    if (!marker || !marker.isConnected) return null;
    if (isInInstagramDialog_IG(marker)) return null;
    const self = normalizeFriendListItem_IG(marker);
    if (self && self.contains(marker) && isConversationClickOrRowTarget_IG(self)) return self;
    let node = marker.parentElement;
    for (let depth = 0; node && depth < 10; depth += 1, node = node.parentElement) {
      if (isConversationClickOrRowTarget_IG(node)) return node;
      const candidates = Array.from(node.querySelectorAll?.(FRIEND_LIST_ITEM_SELECTOR) || [])
        .filter((item) => item.contains(marker) && isConversationClickTarget_IG(item));
      if (candidates.length) return candidates[0];
    }
    return null;
  };

  const getElements_UnreadFriendListItemByMarkers = () => {
    const wrap = getElement_FriendListWrap() || document.body;
    if (!wrap) return [];
    const items = [];
    const seen = new Set();
    Array.from(wrap.querySelectorAll('div, span, i, [aria-label], [title]')).forEach((node) => {
      if (isInInstagramDialog_IG(node)) return;
      if (!isUnreadMarkerNode_IG(node)) return;
      const item = normalizeFriendListItem_IG(getConversationItemByUnreadMarker(node));
      const chatId = getContent_ChatId_ByFriendListItem(item) || `node:${items.length}`;
      if (!item || seen.has(chatId)) return;
      seen.add(chatId);
      items.push(item);
    });
    return items;
  };

  const hasUnread_ByFriendListItem = (item) => !!getElement_unreadNode_ByFriendListItem(item);

  const getElements_UnreadFriendListItem = () => {
    const seen = new Set();
    return [
      ...getElements_FriendListItem().filter((item) => hasUnread_ByFriendListItem(item)).map(normalizeFriendListItem_IG),
      ...getElements_UnreadFriendListItemByMarkers(),
    ].filter(Boolean).filter((item) => {
      const chatId = getContent_ChatId_ByFriendListItem(item) || `node:${seen.size}`;
      if (!chatId || seen.has(chatId)) return false;
      seen.add(chatId);
      return true;
    });
  };

  const getContent_UnreadChatId = () =>
    getElements_UnreadFriendListItem()
      .map((item) => getContent_ChatId_ByFriendListItem(item))
      .filter(Boolean);

  const getContent_AllChatId = () => {
    const wrap = getElement_FriendListWrap();
    if (!wrap) return [];
    const seen = new Set();
    const ids = [];
    for (const a of wrap.querySelectorAll(FRIEND_LIST_ITEM_SELECTOR)) {
      const id = getContent_ChatId_ByFriendListItem(a);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    return ids;
  };

  ctx.getElement_FriendListWrap = getElement_FriendListWrap;
  ctx.getElements_FriendListItem = getElements_FriendListItem;
  ctx.getElement_FriendListItem_ByChatId = getElement_FriendListItem_ByChatId;
  ctx.getElement_nickname_ByFriendListItem = getElement_nickname_ByFriendListItem;
  ctx.getElement_headImg_ByFriendListItem = getElement_headImg_ByFriendListItem;
  ctx.getElement_unreadNode_ByFriendListItem = getElement_unreadNode_ByFriendListItem;
  ctx.hasUnread_ByFriendListItem = hasUnread_ByFriendListItem;
  ctx.getElements_UnreadFriendListItem = getElements_UnreadFriendListItem;
  ctx.getContent_ChatId_ByFriendListItem = getContent_ChatId_ByFriendListItem;
  ctx.getContent_AllChatId = getContent_AllChatId;
  ctx.getContent_UnreadChatId = getContent_UnreadChatId;
  ctx.clearFriendListWrapSynced = clearFriendListWrapSynced;
  ctx.markFriendListWrapSynced = markFriendListWrapSynced;
  ctx.INSTAGRAM_FRIEND_LIST_WRAP_SYNC_ATTR = INSTAGRAM_FRIEND_LIST_WRAP_SYNC_ATTR;

  //-----------------------------------------------通用：账户信息（/app/account/getInfo；页面缓存）---------------------------------------------------//
  let accountInfoCache = null;
  const normalizeAccountInfoPayload = (res) => {
    if (!res || typeof res !== 'object') return null;
    const ok = res.status === true || res.code === 200;
    const data = res.data;
    if (data && typeof data === 'object' && !Array.isArray(data) && ok) {
      return data;
    }
    return null;
  };

  /**
   * 获取账户信息（结构同 /app/account/getInfo 的 data）。
   * 有页面缓存则直接返回；无缓存时才走 electronAPI / IPC，成功后写入缓存。
   * @param {{ force?: boolean }} [opts] force 为 true 时忽略缓存重新拉取
   * @returns {Promise<object|null>} data 含 translated / imageTranslated / voiceTranslated / aiPolishing / aiTranslated
   */
  const  fetchAccountInfo = async (opts = {}) => {
    const force = !!opts?.force;
    if (!force && accountInfoCache) return accountInfoCache;
    try {
      const res =
        typeof window.electronAPI?.getUserInfo === 'function'
          ? await window.electronAPI.getUserInfo()
          : await ctx.invokeWithPlatform('controller.login.getUserInfo', {});
      const data = normalizeAccountInfoPayload(res);
      if (data) {
        accountInfoCache = data;
        return accountInfoCache;
      }
    } catch (_) {}
    return accountInfoCache;
  };
  ctx.fetchAccountInfo = fetchAccountInfo; 
  //-----------------------------------------------Instagram 消息列表底部留白（列表容器末尾 spacer；Instagram_2/3 只调 ctx）---------------------------------------------------//
  const INSTAGRAM_MSG_LIST_BOTTOM_SPACER_ATTR = 'data-chat365-instagram-msglist-bottom-spacer';
  const INSTAGRAM_MSG_LIST_BOTTOM_GAP_PX = 30;

  const normalizeInstagramMessageText = (text) =>
    String(text || '')
      .replace(/\u200b/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const isLikelyInstagramChromeMessageText = (text) => {
    const t = normalizeInstagramMessageText(text);
    if (!t) return true;
    if (/^sent(\s+\d+\s*[smhd]\s+ago)?$/i.test(t)) return true;
    if (/^enter,?\s*message sent\b/i.test(t)) return true;
    return false;
  };

  const isInstagramMessageTextLeaf = (node) => {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
    if (!node.matches?.('div[dir="auto"]')) return false;
    if (node.closest?.(`[${INSTAGRAM_MSG_LIST_BOTTOM_SPACER_ATTR}]`)) return false;
    if (node.closest?.('[data-chat365-trans-block="1"]')) return false;
    return !isLikelyInstagramChromeMessageText(node.textContent || '');
  };

  const isInstagramMessageImageLeaf = (node) => {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
    if (!node.matches?.('img')) return false;
    if (node.closest?.(`[${INSTAGRAM_MSG_LIST_BOTTOM_SPACER_ATTR}]`)) return false;
    if (node.closest?.('[data-chat365-image-translate-wrap="1"]')) return false;
    if (!node.closest?.('[role="button"]')) return false;
    if (!node.closest?.('[style*="opacity"]')) return false;
    const alt = String(node.getAttribute?.('alt') || '').trim();
    if (/^seen by\b|profile picture|头像|个人头像/i.test(alt)) return false;
    const rect = node.getBoundingClientRect?.();
    const width = Number(node.getAttribute?.('width') || Math.round(rect?.width || 0) || node.naturalWidth || 0);
    const height = Number(node.getAttribute?.('height') || Math.round(rect?.height || 0) || node.naturalHeight || 0);
    const src = String(node.currentSrc || node.src || node.getAttribute?.('src') || '').trim();
    const style = String(node.getAttribute?.('style') || '');
    const renderedW = Math.round(rect?.width || 0);
    const renderedH = Math.round(rect?.height || 0);
    const isCircleLike = renderedW > 0 && renderedH > 0 && Math.abs(renderedW - renderedH) <= 3 && renderedW <= 140;
    const isAvatarLike =
      /border-radius\s*:\s*50%|clip-path\s*:\s*circle/i.test(style) ||
      isCircleLike ||
      (!!alt && !/open photo|photo|image|图片|照片/i.test(alt) && width <= 80 && height <= 80);
    return /^(data:image|blob:|https?:\/\/)/i.test(src) && !isAvatarLike && width >= 80 && height >= 80;
  };

  const isInstagramMessageVoiceLeaf = (node) => {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
    if (node.closest?.(`[${INSTAGRAM_MSG_LIST_BOTTOM_SPACER_ATTR}]`)) return false;
    return !!node.matches?.(
      'svg[aria-label="Waveform for audio message"], [aria-label="Audio progress bar"], [aria-label="Audio scrubber"], audio'
    );
  };

  const getInstagramMessagesListRoot = (searchRoot) =>
    searchRoot?.querySelector?.('[data-pagelet="IGDMessagesList"]') ||
    searchRoot?.querySelector?.('[aria-live="polite"]') ||
    searchRoot;

  const resolveInstagramMessageItemFromTextLeaf = (leaf, listRoot) => {
    if (!leaf || !listRoot?.contains?.(leaf)) return null;
    const opacityBlock = leaf.closest?.('[style*="opacity"]');
    if (opacityBlock && listRoot.contains(opacityBlock)) return opacityBlock;
    const grouped = leaf.closest?.('[role="group"][tabindex], [role="none"], [role="article"]');
    if (grouped && listRoot.contains(grouped)) return grouped;
    return leaf.parentElement || null;
  };

  const isInstagramChatMessageItem = (messageEl) => {
    if (!messageEl) return false;
    if (messageEl.hasAttribute('aria-roledescription')) return true;
    if (messageEl.matches?.('[role="article"], [role="group"][tabindex], [role="none"]')) return true;
    if (messageEl.querySelector?.('audio, [aria-label="Audio scrubber"], svg[aria-label="Waveform for audio message"], [aria-label="Audio progress bar"]')) return true;
    if (Array.from(messageEl.querySelectorAll?.('img') || []).some(isInstagramMessageImageLeaf)) return true;
    if (Array.from(messageEl.querySelectorAll?.('div[dir="auto"]') || []).some(isInstagramMessageTextLeaf)) return true;
    return false;
  };

  /** 从串文容器向上找会话主区域（与 Instagram_3 原 getConversationSearchRoot 一致）。 */
  const getInstagramConversationSearchRoot = () => {
    const composer = getThreadComposer();
    if (!composer) return null;
    return (
      composer.closest('div[role="main"]') ||
      composer.closest('main') ||
      composer.closest('[aria-label*="conversation" i]') ||
      composer.closest('[aria-label*="聊天"]') ||
      document.body
    );
  };

  /** 当前可见消息气泡节点列表（与 Instagram_3 原 getConversationMessageItems 一致）。 */
  const getInstagramConversationMessageItems = () => {
    const searchRoot = getInstagramConversationSearchRoot();
    if (!searchRoot) return [];
    const listRoot = getInstagramMessagesListRoot(searchRoot);
    const itemSet = new Set();
    Array.from(listRoot.querySelectorAll('[aria-roledescription]')).forEach((item) => itemSet.add(item));
    Array.from(listRoot.querySelectorAll('[role="article"][aria-label], [role="article"]')).forEach((item) => itemSet.add(item));
    Array.from(listRoot.querySelectorAll('div[dir="auto"]')).forEach((leaf) => {
      if (!isInstagramMessageTextLeaf(leaf)) return;
      const item = resolveInstagramMessageItemFromTextLeaf(leaf, listRoot);
      if (item) itemSet.add(item);
    });
    Array.from(listRoot.querySelectorAll('img')).forEach((img) => {
      if (!isInstagramMessageImageLeaf(img)) return;
      const item = resolveInstagramMessageItemFromTextLeaf(img, listRoot);
      if (item) itemSet.add(item);
    });
    Array.from(listRoot.querySelectorAll('svg[aria-label="Waveform for audio message"], [aria-label="Audio progress bar"], [aria-label="Audio scrubber"], audio')).forEach((node) => {
      if (!isInstagramMessageVoiceLeaf(node)) return;
      const item = resolveInstagramMessageItemFromTextLeaf(node, listRoot);
      if (item) itemSet.add(item);
    });
    const items = Array.from(itemSet);
    return items.filter((item) => {
      if (!isInstagramChatMessageItem(item)) return false;
      const rect = item.getBoundingClientRect();
      return !!rect && rect.width >= 30 && rect.height >= 12;
    });
  };

  /** 列表底部占位条高度（px）：显式参数 > AI 面板覆盖 `_state_instagram_.fbAiRecommendBottomGapPx` > 默认 INSTAGRAM_MSG_LIST_BOTTOM_GAP_PX。 */
  const resolveInstagramMessageListBottomGapPx = (explicitPx) => {
    if (typeof explicitPx === 'number' && Number.isFinite(explicitPx) && explicitPx >= 0) {
      return Math.round(explicitPx);
    }
    const ov = window._state_instagram_?.fbAiRecommendBottomGapPx;
    if (typeof ov === 'number' && Number.isFinite(ov) && ov >= 0) return Math.round(ov);
    return INSTAGRAM_MSG_LIST_BOTTOM_GAP_PX;
  };

  /**
   * 在消息列表内层容器末尾插入/更新白底占位条，避免底部浮层挡住末尾消息；Instagram_2 打开 AI 面板时通过 `_state_instagram_.fbAiRecommendBottomGapPx` 撑高。
   * @param {number} [explicitPx] 可选像素高度
   */
  const ensureMessageListBottomMargin = (explicitPx) => {
    const gapPx = resolveInstagramMessageListBottomGapPx(explicitPx);
    const searchRoot = getInstagramConversationSearchRoot();
    const items = getInstagramConversationMessageItems();
    if (!searchRoot || !items.length) return;

    let roleNoneNode = null;
    let walk = items[0];
    while (walk) {
      if (walk.getAttribute?.('aria-live') === 'polite') {
        roleNoneNode = walk;
        break;
      }
      walk = walk.parentElement;
    }
    if (!roleNoneNode?.parentElement) return;
    const target = roleNoneNode.firstElementChild?.firstElementChild?.firstElementChild;
    if (!target || !searchRoot.contains(target)) return;

    const spacerSel = `[${INSTAGRAM_MSG_LIST_BOTTOM_SPACER_ATTR}]`;
    const allSpacers = [...target.querySelectorAll(spacerSel)];
    const soleSpacer = allSpacers.length === 1 ? allSpacers[0] : null;
    const spacerAtBottom =
      soleSpacer &&
      soleSpacer.parentElement === target &&
      soleSpacer.nextSibling === null &&
      soleSpacer === target.lastChild;

    let spacer = soleSpacer;
    if (!spacerAtBottom) {
      allSpacers.forEach((el) => el.remove());
      spacer = document.createElement('div');
      spacer.setAttribute(INSTAGRAM_MSG_LIST_BOTTOM_SPACER_ATTR, '1');
      spacer.setAttribute('aria-hidden', 'true');
      target.appendChild(spacer);
    }

    spacer.style.cssText = [
      'display:block',
      'flex-shrink:0',
      `height:${gapPx}px`,
      `min-height:${gapPx}px`,
      'width:100%',
      'background-color:#ffffff',
      'pointer-events:none',
      'box-sizing:border-box',
    ].join(';');
  };

  ctx.ensureMessageListBottomMargin = ensureMessageListBottomMargin;
  ctx.INSTAGRAM_MSG_LIST_BOTTOM_GAP_PX = INSTAGRAM_MSG_LIST_BOTTOM_GAP_PX;
  ctx.getInstagramConversationSearchRoot = getInstagramConversationSearchRoot;
  ctx.getInstagramConversationMessageItems = getInstagramConversationMessageItems;


  /** 与主进程 `instagram_${userId}_${chatId}` 独立翻译配置主键一致；无 userId/chatId 时返回 null */
  ctx.buildInstagramTranslateSessionKey = () => {
    const uid = getContent_UserId();
    const cid = getContent_ChatId_CurrentChat();
    if (uid == null || uid === '' || cid == null || cid === '') return null;
    return `instagram_${String(uid)}_${cid}`;
  };
  ctx.getContent_FriendName_CurrentChat = getContent_FriendName_CurrentChat;
  ctx.getContent_FriendAvatar_CurrentChat = getContent_FriendAvatar_CurrentChat;
  ctx.getElement_FriendProfileLink_CurrentChat = getElement_FriendProfileLink_CurrentChat;

  //-----------------------------------------------通用：内容判断---------------------------------------------------//
  /** 通用判断：去空白后是否纯数字。 */
  const isPureNumberText = (text) => /^\d[\d\s]*$/.test(cleanText(text));
  /** 通用判断：去空白后是否纯表情。 */
  const isPureEmojiText = (text) => {
    const compact = String(text || '').trim().replace(/\s+/g, '');
    if (!compact) return false;
    const pureEmojiPattern = /^(?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?)*)+$/u;
    return pureEmojiPattern.test(compact);
  };
  const cleanText = (value) =>
    String(value || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n/g, '\n')
      .trim();
  /** 通用判断：该文本是否应跳过翻译（纯数字或纯表情）。 */
  const shouldSkipTranslateContent = (text) => {
    const trimmed = String(text || '').trim();
    if (!trimmed) return false;
    return isPureNumberText(trimmed) || isPureEmojiText(trimmed);
  };
  ctx.isPureNumberText = isPureNumberText;
  ctx.isPureEmojiText = isPureEmojiText;
  ctx.shouldSkipTranslateContent = shouldSkipTranslateContent;

  /** 启动自检：通知主进程确保当前平台翻译配置存在（translateConfig_V3_{platform}）；若缺失则写入默认配置。 */
  const initCtrOnWebStartup = async () => {
    try {
      await ctx.invokeWithPlatform('controller.translateWorkCtr.initCtrOnWebStartup', {
        source: 'electron/scripts/Instagram/Instagram_1_Bootstrap.js',
        triggeredAt: Date.now(),
      });
    } catch (error) {
      console.error('[Instagram_1_Bootstrap] ensure translate config failed:', error);
    }
  };
  initCtrOnWebStartup();

  /** 当前会话输入框（同 getElement_ChatInput）。 */
  const getInstagramThreadTextbox = () => getElement_ChatInput();
  ctx.getInstagramThreadTextbox = getInstagramThreadTextbox;



  /**
   * 读取当前会话输入框文本：
   * 优先焦点元素；若无焦点则从发送按钮向上回溯定位输入框。
   */
  const getInstagramComposerText = (sendBtnEl) => {
    const normalize = (s) => String(s || '').replace(/\u200b/g, '').replace(/\r\n/g, '\n').trimEnd();
    const threadTb = getElement_ChatInput();
    const active = document.activeElement;
    if (threadTb) {
      if (active && threadTb.contains(active) && active.isContentEditable) {
        return normalize(active.innerText || active.textContent);
      }
      return normalize(threadTb.innerText || threadTb.textContent);
    }
    if (active) {
      if (active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && active.type === 'text')) {
        return normalize(active.value);
      }
      if (active.isContentEditable) return normalize(active.innerText || active.textContent);
    }
    let node = sendBtnEl;
    for (let i = 0; i < 50 && node; i++) {
      const parent = node.parentElement;
      if (!parent) break;
      const tb = parent.querySelector('[role="textbox"][contenteditable="true"]');
      if (tb) return normalize(tb.innerText || tb.textContent);
      node = parent;
    }
    const fallback = document.querySelector('[role="textbox"][contenteditable="true"]');
    return fallback ? normalize(fallback.innerText || fallback.textContent) : '';
  };
  ctx.getInstagramComposerText = getInstagramComposerText;

  /** 定位当前会话输入框 DOM（用于写入翻译后的内容）。 */
  const getInstagramComposerElement = (sendBtnEl) => {
    const threadTb = getElement_ChatInput();
    if (threadTb) return threadTb;
    const active = document.activeElement;
    if (active) {
      if (active.getAttribute?.('role') === 'textbox' && active.isContentEditable) return active;
      const inner = active.closest?.('[role="textbox"][contenteditable="true"]');
      if (inner) return inner;
    }
    let node = sendBtnEl;
    for (let i = 0; i < 50 && node; i++) {
      const parent = node.parentElement;
      if (!parent) break;
      const tb = parent.querySelector('[role="textbox"][contenteditable="true"]');
      if (tb) return tb;
      node = parent;
    }
    return document.querySelector('[role="textbox"][contenteditable="true"]');
  };
  ctx.getInstagramComposerElement = getInstagramComposerElement;

  const clearComposerDomChildren = (composerEl) => {
    while (composerEl?.firstChild) {
      try {
        composerEl.removeChild(composerEl.firstChild);
      } catch (_) {
        break;
      }
    }
  };

  const focusInstagramComposerCaretEnd = (composerEl) => {
    if (!composerEl) return;
    try {
      const range = document.createRange();
      range.selectNodeContents(composerEl);
      range.collapse(false);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    } catch (_) {}
  };

  /**
   * 独占替换 Instagram 输入框全文（selectAll → delete → insertText）。
   * 禁止「清 DOM + appendChild」——会与 React 草稿叠加成 原文+译文。
   */
  const replaceInstagramComposerTextExclusive = (composerEl, text, { stepDelayMs = 80 } = {}) =>
    new Promise((resolve) => {
      const input = composerEl;
      if (!input) {
        resolve(false);
        return;
      }
      const nextText = String(text || '');
      const selectAllInComposer = () => {
        try {
          const range = document.createRange();
          range.selectNodeContents(input);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
        } catch (_) {}
        try {
          document.execCommand('selectAll', false, null);
        } catch (_) {}
      };
      const deleteComposerContent = () => {
        let deleted = false;
        try {
          deleted = document.execCommand('delete', false, null);
        } catch (_) {}
        if (!deleted) {
          try {
            deleted = document.execCommand('cut', false, null);
          } catch (_) {}
        }
        clearComposerDomChildren(input);
        if (!nextText.length) {
          try {
            input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContent' }));
          } catch (_) {}
        }
        return deleted;
      };
      const insertComposerContent = () => {
        if (!nextText.length) return true;
        try {
          if (document.execCommand('insertText', false, nextText)) return true;
        } catch (_) {}
        clearComposerDomChildren(input);
        input.appendChild(document.createTextNode(nextText));
        try {
          input.dispatchEvent(new InputEvent('input', { bubbles: true, data: nextText, inputType: 'insertText' }));
        } catch (_) {}
        return true;
      };
      input.focus();
      window.setTimeout(() => {
        selectAllInComposer();
        window.setTimeout(() => {
          deleteComposerContent();
          window.setTimeout(() => {
            insertComposerContent();
            focusInstagramComposerCaretEnd(input);
            resolve(true);
          }, stepDelayMs);
        }, stepDelayMs);
      }, stepDelayMs);
    });

  const replaceInstagramComposerText = (composerEl, text) =>
    replaceInstagramComposerTextExclusive(composerEl, text, { stepDelayMs: 100 });

  const replaceInstagramComposerTextLight = (composerEl, text) =>
    new Promise((resolve) => {
      const input = composerEl;
      if (!input) {
        resolve(false);
        return;
      }
      const nextText = String(text || '');
      const apply = () => {
        try {
          input.focus();
          const range = document.createRange();
          range.selectNodeContents(input);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
          document.execCommand('selectAll', false, null);
          document.execCommand('delete', false, null);
          clearComposerDomChildren(input);
          if (!nextText.length) {
            resolve(true);
            return;
          }
          if (!document.execCommand('insertText', false, nextText)) {
            input.appendChild(document.createTextNode(nextText));
            input.dispatchEvent(
              new InputEvent('input', { bubbles: true, data: nextText, inputType: 'insertText' })
            );
          }
          focusInstagramComposerCaretEnd(input);
          resolve(true);
        } catch (_) {
          resolve(false);
        }
      };
      requestAnimationFrame(() => requestAnimationFrame(apply));
    });

  ctx.replaceInstagramComposerText = replaceInstagramComposerText;
  ctx.replaceInstagramComposerTextLight = replaceInstagramComposerTextLight;
  ctx.focusInstagramComposerCaretEnd = focusInstagramComposerCaretEnd;

  /** 判断当前焦点是否位于 Instagram 可编辑输入框内。 */
  const isInstagramComposerFocused = () => {
    const a = document.activeElement;
    if (!a) return false;
    if (a.getAttribute?.('role') === 'textbox' && a.isContentEditable) return true;
    return !!a.closest?.('[role="textbox"][contenteditable="true"]');
  };
  ctx.isInstagramComposerFocused = isInstagramComposerFocused;

  /** 同步 Instagram 个人在线状态/头像到主进程（用于卡片状态更新）。 */
  const syncInstagramProfileStatus = async () => {
    try {
      const readSvgImageHref = (image) =>
        String(
          image?.getAttribute?.('xlink:href') ||
            image?.getAttribute?.('href') ||
            image?.href?.baseVal ||
            image?.href?.animVal ||
            ''
        ).trim();
      const readImageUrl = (image) =>
        String(
          image?.currentSrc ||
            image?.src ||
            image?.getAttribute?.('src') ||
            readSvgImageHref(image) ||
            ''
        ).trim();
      const isVisibleAvatarImage = (image) => {
        if (!image) return false;
        const href = readImageUrl(image);
        if (!href) return false;
        const rect = image.getBoundingClientRect?.();
        return !!rect && rect.width >= 12 && rect.height >= 12;
      };
      const pickVisibleLeftBottomAvatar = () => {
        const images = Array.from(document.querySelectorAll('svg image, img'));
        const candidates = images
          .filter(isVisibleAvatarImage)
          .map((image) => ({ image, rect: image.getBoundingClientRect() }))
          .filter(({ rect }) => rect.left <= 120 && rect.top >= window.innerHeight * 0.45)
          .sort((a, b) => a.rect.left - b.rect.left || b.rect.top - a.rect.top || b.rect.width - a.rect.width);
        return candidates[0]?.image || null;
      };
      const normalizeAvatarUrlForShell = async (url) => {
        const raw = String(url || '').trim();
        if (!raw || raw.startsWith('data:image/')) return raw;
        if (typeof ctx.invokeWithPlatform === 'function' && /^(https?:|blob:)/i.test(raw)) {
          try {
            const res = await ctx.invokeWithPlatform('session-image-to-data-url', { url: raw });
            if (res?.success && String(res.dataUrl || '').startsWith('data:image/')) {
              return String(res.dataUrl);
            }
          } catch (error) {
            console.warn('[Instagram_1_Bootstrap] convert avatar to dataUrl failed:', error);
          }
        }
        return raw;
      };

      const profileButton =
        document.querySelector('[aria-controls*="inbox_settings"][role="button"]') ||
        document.querySelector('[aria-controls*="inbox_settings"]') ||
        document.querySelector('[aria-label*="Settings" i][role="button"]') ||
        document.querySelector('[aria-haspopup="menu"][role="button"]');
      const profileImage =
        profileButton?.querySelector?.('svg image') ||
        profileButton?.querySelector?.('img') ||
        profileButton?.querySelector?.('image') ||
        pickVisibleLeftBottomAvatar();

      let avatarUrl = readImageUrl(profileImage);
      if (!avatarUrl) {
        const fallbackImage = document.querySelector('div[aria-label][aria-haspopup="menu"][role="button"] svg image, div[aria-label][aria-haspopup="menu"][role="button"] img');
        avatarUrl = readImageUrl(fallbackImage);
      }
      if (!avatarUrl) return false;
      avatarUrl = await normalizeAvatarUrlForShell(avatarUrl);
      const isOnline = !!avatarUrl;
      const cardId = getCardId();
      const userId= ctx.getContent_UserId()
      const payload = {
        platform: 'Instagram',
        online: isOnline,
        avatarUrl,
        myPhone:  String(userId),
        unreadCount: 0,
      };
      if (cardId) payload.cardId = cardId;

      if (cardId && window.electronAPI?.notifyOnline) {
        window.electronAPI
          .notifyOnline(payload)
          .catch((error) => {
            console.error('[Instagram_1_Bootstrap] sync profile status failed:', error);
          });
        return true;
      }

      if (!window.electronAPI?.sendMsg) return;
      window.electronAPI
        .sendMsg(payload)
        .catch((error) => {
          console.error('[Instagram_1_Bootstrap] sync profile status failed:', error);
        });
      return true;
    } catch (error) {
      console.error('[Instagram_1_Bootstrap] sync profile status error:', error);
    }
    return false;
  };
  /** 页面就绪后短时重试同步在线状态，等待 Instagram 登录头像 DOM 渲染。 */
  const runProfileSyncOnPageReady = () => {
    const execute = () => {
      let attemptsLeft = 20;
      const retry = async () => {
        attemptsLeft -= 1;
        const synced = await syncInstagramProfileStatus();
        if (synced || attemptsLeft <= 0) return;
        window.setTimeout(retry, 500);
      };
      window.setTimeout(retry, 800);
    };
    if (document.readyState === 'complete') {
      execute();
      return;
    }
    window.addEventListener('load', execute, { once: true });
  };
  ctx.runProfileSyncOnPageReady = runProfileSyncOnPageReady;

  /** 通知外壳：Instagram URL / 会话线程变化（翻译独立配置主键 `instagram_${userId}_${chatId}` 与 drawerRightTranslateSetting 一致）。 */
  const emitInstagramUrlToShell = () => {
    try {
      const href = String(window.location?.href || '');
      const chatId = String(getContent_ChatId_CurrentChat() || '').trim();
      const uidRaw = getContent_UserId();
      const userId = uidRaw != null && uidRaw !== '' ? String(uidRaw) : '';
      const sessionKey =
        typeof ctx.getSessionKey === 'function'
          ? String(ctx.getSessionKey() || '').trim()
          : typeof ctx.buildInstagramTranslateSessionKey === 'function'
            ? String(ctx.buildInstagramTranslateSessionKey() || '').trim()
            : '';
      const friendId = String(getContent_FriendId_CurrentChat() || '').trim();
      ipc.send('webview-url-changed', {
        platform: ctx.getPlatform() ,
        href,
        chatId,
        userId,
        sessionKey,
        friendId,
      });
    } catch (_) {}
  };
  ctx.addEventListenerOnRouteChange?.(emitInstagramUrlToShell);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => emitInstagramUrlToShell(), { once: true });
  } else {
    emitInstagramUrlToShell();
  }
  //全局，方便前端vue调用
  window.chat365_getSessionKey = () => {//全局获取sessionKey的函数
    if (window.__chat365_instagram_ctx?.buildInstagramTranslateSessionKey){
      const sessionKey = window.__chat365_instagram_ctx.buildInstagramTranslateSessionKey();
      return {
        sessionKey,
        platform: ctx.getPlatform() 
      }
    } 
    return null;
  };

})();

