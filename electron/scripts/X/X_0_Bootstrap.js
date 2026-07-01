/**
 * X 注入链第 0 步：创建 __chat365_x_ctx，并提供 X DM 页面的 DOM / sessionKey 基础 API。
 */
(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  if (window._state_x_?.bootstrap) return;
  (window._state_x_ = window._state_x_ || {}).bootstrap = true;

  const ipc = window.electronAPI.ipcRenderer;
  const ctx = (window.__chat365_x_ctx = window.__chat365_x_ctx || {});
  ctx.ipc = ipc;
  ctx.PLATFORM = 'x';
  ctx.SHELL_PLATFORM = 'X';
  ctx.getPlatform = () => String(ctx.PLATFORM).trim().toLowerCase();
  ctx.invokeWithPlatform = (channel, payload) => {
    const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? { ...payload } : {};
    return ipc.invoke(channel, { ...data, platform: ctx.getPlatform() });
  };

  const normalizeText = (value) =>
    String(value || '')
      .replace(/\u200b/g, '')
      .replace(/\r\n/g, '\n')
      .trimEnd();

  const getElement_ChatMain = () =>
    document.querySelector('[data-testid="dm-conversation-panel"]') ||
    document.querySelector('[data-testid="dm-conversation-content"]');

  const getElement_ChatInput = () =>
    document.querySelector('textarea[data-testid="dm-composer-textarea"]');

  const getElement_ChatInputWrap = () =>
    document.querySelector('[data-testid="dm-composer-input-container"]') ||
    document.querySelector('[data-testid="dm-composer-form"]') ||
    getElement_ChatInput()?.parentElement ||
    null;

  const getThreadComposer = () =>
    document.querySelector('[data-testid="dm-composer-container"]') ||
    getElement_ChatInputWrap();

  const getElement_ChatSendBtn = () => {
    const composer = document.querySelector('[data-testid="dm-composer-container"]');
    if (!composer) return null;
    return (
      composer.querySelector('button[data-testid="dm-composer-send-button"]:not([disabled])') ||
      composer.querySelector('button[aria-label="Send"]:not([disabled])') ||
      composer.querySelector('button[aria-label="发送"]:not([disabled])')
    );
  };

  const getXComposerText = () => normalizeText(getElement_ChatInput()?.value || '');

  const replaceXComposerText = (composerEl, text) =>
    new Promise((resolve) => {
      const input = composerEl || getElement_ChatInput();
      if (!input) {
        resolve(false);
        return;
      }
      const nextText = String(text || '');
      try {
        const proto = Object.getPrototypeOf(input);
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(input, nextText);
        else input.value = nextText;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.focus();
        const len = nextText.length;
        if (typeof input.setSelectionRange === 'function') input.setSelectionRange(len, len);
        resolve(true);
      } catch (_) {
        try {
          input.value = nextText;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          resolve(true);
        } catch (err) {
          resolve(false);
        }
      }
    });

  const focusChatInputCaretEnd = () => {
    const input = getElement_ChatInput();
    if (!input) return;
    try {
      input.focus();
      const len = String(input.value || '').length;
      if (typeof input.setSelectionRange === 'function') input.setSelectionRange(len, len);
    } catch (_) {}
  };

  const parseChatIdFromHref = (href) => {
    const raw = String(href || '').trim();
    if (!raw) return '';
    try {
      const url = new URL(raw, window.location.origin || 'https://x.com');
      const path = url.pathname || '';
      const m = path.match(/^\/(?:i\/)?(?:chat|messages)\/([^/?#]+)/i);
      if (m) return m[1];
      if (path === '/messages' || path === '/i/chat') return '';
    } catch (_) {}
    const fallback = raw.match(/\/(?:i\/)?(?:chat|messages)\/([^/?#]+)/i);
    return fallback ? fallback[1] : '';
  };

  const getContent_ChatId_CurrentChat = () => parseChatIdFromHref(window.location.href);

  const getContent_UserId = () => {
    const html = document.documentElement?.innerHTML || '';
    const m =
      html.match(/"USER_ID"\s*:\s*"([^"]+)"/) ||
      html.match(/"user_id"\s*:\s*"([^"]+)"/) ||
      html.match(/"rest_id"\s*:\s*"([^"]+)"/);
    return m ? String(m[1] || '').trim() : '';
  };

  let cachedUserId = '';
  let cachedUserIdAt = 0;
  const getContent_UserIdCached = () => {
    const now = Date.now();
    if (cachedUserId && now - cachedUserIdAt < 60000) return cachedUserId;
    cachedUserId = String(getContent_UserId() || '').trim();
    cachedUserIdAt = now;
    return cachedUserId;
  };

  const getConversationHeader = () => document.querySelector('[data-testid="dm-conversation-header"]');
  const getElement_CurrentChatHeaderName = () => {
    const header = getConversationHeader();
    if (!header) return null;
    return (
      header.querySelector('[data-testid="dm-conversation-username"] .font-medium') ||
      header.querySelector('[data-testid="dm-conversation-username"] [class*="text-headline"]') ||
      header.querySelector('[data-testid="dm-conversation-username"] div')
    );
  };
  const getContent_FriendName_CurrentChat = () => {
    return String(getElement_CurrentChatHeaderName()?.textContent || '').trim();
  };
  const getContent_FriendAvatar_CurrentChat = () => {
    const header = getConversationHeader();
    const img = header?.querySelector('img[src]');
    return String(img?.getAttribute('src') || img?.src || '').trim();
  };

  const getElement_FriendListWrap = () =>
    document.querySelector('[data-testid="dm-inbox-panel"]') ||
    document.querySelector('[data-testid="dm-inbox-header"]')?.parentElement ||
    null;

  const getElements_FriendListItem = () => {
    const seen = new Set();
    const items = [];
    const push = (node) => {
      if (!node || seen.has(node)) return;
      seen.add(node);
      items.push(node);
    };
    document.querySelectorAll('[data-testid^="dm-conversation-item-"]').forEach(push);
    const wrap = getElement_FriendListWrap();
    if (wrap) {
      wrap.querySelectorAll('[data-testid^="dm-conversation-item-"]').forEach(push);
    }
    return items;
  };

  const getContent_ChatId_ByFriendListItem = (item) => {
    const fromCustom = String(item?.getAttribute?.('chat_365_friend_item_id') || '').trim();
    if (fromCustom) return fromCustom;
    const a = item?.querySelector?.('a[href*="/i/chat/"], a[href*="/messages/"]');
    const fromHref = parseChatIdFromHref(a?.getAttribute('href') || '');
    if (fromHref) return fromHref;
    const testId = String(item?.getAttribute?.('data-testid') || '');
    const matched = testId.match(/^dm-conversation-item-(.+)$/i);
    if (matched?.[1]) return matched[1].replace(/:/g, '-');
    return '';
  };

  const getContent_AllChatId = () => {
    const seen = new Set();
    const ids = [];
    getElements_FriendListItem().forEach((item) => {
      const id = getContent_ChatId_ByFriendListItem(item);
      if (!id || seen.has(id)) return;
      seen.add(id);
      ids.push(id);
    });
    return ids;
  };

  const getElement_FriendListItem_ByChatId = (chatId) => {
    const id = String(chatId || '').trim();
    if (!id) return null;
    return getElements_FriendListItem().find((item) => getContent_ChatId_ByFriendListItem(item) === id) || null;
  };

  const getElement_nickname_ByFriendListItem = (item) =>
    item?.querySelector?.('.font-bold') ||
    item?.querySelector?.('[class*="font-bold"]') ||
    null;

  const getElement_headImg_ByFriendListItem = (item) => item?.querySelector?.('img[src]') || null;

  ctx.getElement_ChatMain = getElement_ChatMain;
  ctx.getElement_ChatInput = getElement_ChatInput;
  ctx.getElement_ChatInputWrap = getElement_ChatInputWrap;
  ctx.getElement_ChatSendBtn = getElement_ChatSendBtn;
  ctx.getThreadComposer = getThreadComposer;
  ctx.getXComposerText = getXComposerText;
  ctx.getXComposerElement = getElement_ChatInput;
  ctx.replaceXComposerText = replaceXComposerText;
  ctx.replaceXComposerTextLight = replaceXComposerText;
  ctx.focusChatInputCaretEnd = focusChatInputCaretEnd;
  ctx.isXComposerFocused = () => document.activeElement === getElement_ChatInput();

  ctx.getContent_UserId = getContent_UserId;
  ctx.getContent_UserIdCached = getContent_UserIdCached;
  ctx.getContent_ChatId_CurrentChat = getContent_ChatId_CurrentChat;
  ctx.getContent_FriendName_CurrentChat = getContent_FriendName_CurrentChat;
  ctx.getContent_FriendAvatar_CurrentChat = getContent_FriendAvatar_CurrentChat;
  ctx.getElement_CurrentChatHeaderName = getElement_CurrentChatHeaderName;
  ctx.getElement_FriendListWrap = getElement_FriendListWrap;
  ctx.getElements_FriendListItem = getElements_FriendListItem;
  ctx.getElement_FriendListItem_ByChatId = getElement_FriendListItem_ByChatId;
  ctx.getElement_nickname_ByFriendListItem = getElement_nickname_ByFriendListItem;
  ctx.getElement_headImg_ByFriendListItem = getElement_headImg_ByFriendListItem;
  ctx.getContent_ChatId_ByFriendListItem = getContent_ChatId_ByFriendListItem;
  ctx.getContent_AllChatId = getContent_AllChatId;

  ctx.buildXTranslateSessionKey = () => {
    const uid = String(getContent_UserId() || 'x').trim() || 'x';
    const cid = String(getContent_ChatId_CurrentChat() || '').trim();
    return cid ? `x_${uid}_${cid}` : null;
  };

  const isPureNumberText = (text) => /^\d+$/.test(String(text || '').trim());
  const isPureEmojiText = (text) => {
    const compact = String(text || '').trim().replace(/\s+/g, '');
    if (!compact) return false;
    return /^(?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?)*)+$/u.test(compact);
  };
  ctx.isPureNumberText = isPureNumberText;
  ctx.isPureEmojiText = isPureEmojiText;
  ctx.shouldSkipTranslateContent = (text) => {
    const trimmed = String(text || '').trim();
    return !!trimmed && (isPureNumberText(trimmed) || isPureEmojiText(trimmed));
  };

  let accountInfoCache = null;
  ctx.fetchAccountInfo = async ({ force = false } = {}) => {
    if (!force && accountInfoCache) return accountInfoCache;
    try {
      const res =
        typeof window.electronAPI?.getUserInfo === 'function'
          ? await window.electronAPI.getUserInfo()
          : await ctx.invokeWithPlatform('controller.login.getUserInfo', {});
      const data = res?.data && typeof res.data === 'object' ? res.data : null;
      accountInfoCache = data;
      return data;
    } catch (_) {
      return accountInfoCache;
    }
  };

  const emitXUrlToShell = () => {
    try {
      const href = String(window.location?.href || '');
      const chatId = String(getContent_ChatId_CurrentChat() || '').trim();
      const userId = String(getContent_UserId() || '').trim();
      const sessionKey = String(ctx.buildXTranslateSessionKey?.() || '').trim();
      ipc.send('webview-url-changed', {
        platform: ctx.SHELL_PLATFORM,
        href,
        chatId,
        userId,
        sessionKey,
      });
      ipc.send('chat-id-change', {
        platform: ctx.SHELL_PLATFORM,
        conversationId: chatId,
      });
    } catch (_) {}
  };
  ctx.emitXUrlToShell = emitXUrlToShell;

  window.chat365_getSessionKey = () => {
    const sessionKey = String(ctx.buildXTranslateSessionKey?.() || '').trim();
    return sessionKey ? { sessionKey, platform: ctx.getPlatform() } : null;
  };
})();
