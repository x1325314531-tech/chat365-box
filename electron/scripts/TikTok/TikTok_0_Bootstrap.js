/**
 * TikTok 注入链第 0 步：创建 __chat365_tiktok_ctx，并提供 DM 页面 DOM / sessionKey 基础 API。
 */
(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  if (window._state_tiktok_?.bootstrap) return;
  (window._state_tiktok_ = window._state_tiktok_ || {}).bootstrap = true;

  const ipc = window.electronAPI.ipcRenderer;
  const ctx = (window.__chat365_tiktok_ctx = window.__chat365_tiktok_ctx || {});
  ctx.ipc = ipc;
  ctx.PLATFORM = 'tiktok';
  ctx.SHELL_PLATFORM = 'TikTok';
  if (!window.__chat365_tiktok_safe_remove_child__) {
    window.__chat365_tiktok_safe_remove_child__ = true;
    const nativeRemoveChild = Node.prototype.removeChild;
    Node.prototype.removeChild = function patchedRemoveChild(child) {
      try {
        return nativeRemoveChild.call(this, child);
      } catch (error) {
        const isNotChildError =
          error?.name === 'NotFoundError' &&
          /not a child of this node/i.test(String(error?.message || ''));
        if (!isNotChildError) throw error;
        if (child?.parentNode && child.parentNode !== this) {
          try {
            return nativeRemoveChild.call(child.parentNode, child);
          } catch (_) {}
        }
        return child;
      }
    };
  }
  ctx.getPlatform = () => String(ctx.PLATFORM).trim().toLowerCase();
  ctx.invokeWithPlatform = (channel, payload) => {
    const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? { ...payload } : {};
    return ipc.invoke(channel, { ...data, platform: ctx.getPlatform() });
  };

  const UNSUPPORTED_MSG_RE =
    /This message type isn['']t supported|Download TikTok app to view this message|Message unavailable/i;

  const normalizeText = (value) =>
    String(value || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n/g, '\n')
      .trimEnd();

  const getElement_ChatMain = () =>
    document.querySelector('[data-e2e="dm-new-chatbox"]') ||
    document.querySelector('[data-e2e="dm-new-message-list"]')?.closest('[data-e2e="dm-new-chatbox"]');

  const getElement_ChatInputWrap = () => document.querySelector('[data-e2e="dm-new-chat-bottom"]');

  const getElement_ChatInput = () => {
    const wrap = getElement_ChatInputWrap();
    if (!wrap) return null;
    return (
      wrap.querySelector('[data-e2e="dm-new-input-editor"] [contenteditable="true"][role="textbox"]') ||
      wrap.querySelector('.public-DraftEditor-content[contenteditable="true"]') ||
      wrap.querySelector('[contenteditable="true"][role="textbox"]')
    );
  };

  const getElement_ChatSendBtn = () => {
    const svg = document.querySelector('svg[data-e2e="dm-new-send-btn"]');
    if (!svg) return null;
    return svg.closest('[role="button"]') || svg.closest('button') || svg.parentElement;
  };

  const getThreadComposer = () => getElement_ChatInputWrap();

  const getTikTokComposerText = () => normalizeText(getElement_ChatInput()?.innerText || getElement_ChatInput()?.textContent);

  const clearComposerDomChildren = (composerEl) => {
    try {
      composerEl?.focus?.();
      document.execCommand('selectAll', false, null);
      document.execCommand('delete', false, null);
    } catch (_) {}
  };

  /** Draft.js 输入框：优先 execCommand，同步 React 内部 state */
  const replaceTikTokComposerText = (composerEl, text) =>
    new Promise((resolve) => {
      const el = composerEl || getElement_ChatInput();
      if (!el) {
        resolve(false);
        return;
      }
      const nextText = String(text || '');
      if (nextText.length > 1200) {
        el.focus();
        clearComposerDomChildren(el);
        const ok = document.execCommand('insertText', false, nextText);
        if (ok) {
          resolve(true);
          return;
        }
        try {
          el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, data: nextText, inputType: 'insertText' }));
          el.dispatchEvent(new InputEvent('input', { bubbles: true, data: nextText, inputType: 'insertText' }));
        } catch (_) {}
        resolve(false);
        return;
      }
      el.focus();
      window.setTimeout(() => {
        try {
          document.execCommand('selectAll', false, null);
        } catch (_) {}
        window.setTimeout(() => {
          try {
            document.execCommand('delete', false, null);
          } catch (_) {}
          window.setTimeout(() => {
            try {
              document.execCommand('insertText', false, nextText);
            } catch (_) {
              clearComposerDomChildren(el);
              try {
                el.dispatchEvent(new InputEvent('input', { bubbles: true, data: nextText, inputType: 'insertText' }));
              } catch (_) {}
            }
            resolve(true);
          }, 50);
        }, 100);
      }, 150);
    });

  /** 轻量写入：单次 selectAll + insertText，适合发送前快速替换 */
  const replaceTikTokComposerTextLight = (composerEl, text) =>
    new Promise((resolve) => {
      const el = composerEl || getElement_ChatInput();
      if (!el) {
        resolve(false);
        return;
      }
      const nextText = String(text || '');
      const apply = () => {
        try {
          el.focus();
          if (!nextText.length) {
            document.execCommand('selectAll', false, null);
            document.execCommand('delete', false, null);
            resolve(true);
            return;
          }
          document.execCommand('selectAll', false, null);
          const ok = document.execCommand('insertText', false, nextText);
          if (!ok) {
            clearComposerDomChildren(el);
            el.dispatchEvent(new InputEvent('input', { bubbles: true, data: nextText, inputType: 'insertText' }));
          }
          resolve(true);
        } catch (_) {
          resolve(false);
        }
      };
      requestAnimationFrame(() => requestAnimationFrame(apply));
    });

  const focusChatInputCaretEnd = () => {
    const el = getElement_ChatInput();
    if (!el) return;
    try {
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (_) {}
  };

  const getConversationIdFromNode = (node) => {
    let cur = node;
    for (let i = 0; i < 8 && cur; i++) {
      const id = String(cur.getAttribute?.('data-conversation-id') || '').trim();
      if (id) return id;
      cur = cur.parentElement;
    }
    return '';
  };

  const getContent_ChatId_CurrentChat = () => {
    const selected = document.querySelector('[data-e2e="dm-new-conversation-item"][aria-selected="true"]');
    const fromList = getConversationIdFromNode(selected);
    if (fromList) return fromList;
    const chatBox = getElement_ChatMain();
    if (chatBox) {
      const inChatSelected = chatBox.closest('[data-conversation-id]');
      const id = String(inChatSelected?.getAttribute('data-conversation-id') || '').trim();
      if (id) return id;
    }
    return '';
  };

  const getContent_UserId = () => {
    const html = document.documentElement?.innerHTML || '';
    const m =
      html.match(/"user_id"\s*:\s*"(\d+)"/) ||
      html.match(/"uid"\s*:\s*"(\d+)"/) ||
      html.match(/"USER_ID"\s*:\s*"(\d+)"/);
    if (m) return String(m[1]).trim();
    const conv = getContent_ChatId_CurrentChat();
    const parts = String(conv || '').split(':');
    return parts.length >= 3 ? String(parts[2]).trim() : '';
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

  const getElement_CurrentChatHeaderName = () => document.querySelector('[data-e2e="dm-new-chat-nickname"]');

  const getContent_FriendName_CurrentChat = () =>
    String(getElement_CurrentChatHeaderName()?.textContent || '').trim();

  const getContent_FriendUniqueId_CurrentChat = () => {
    const el = document.querySelector('[data-e2e="chat-uniqueid"]');
    return String(el?.textContent || '').trim().replace(/^@/, '');
  };

  const getElement_FriendListWrap = () => document.querySelector('[data-e2e="dm-new-conversation-list"]');

  const getElements_FriendListItem = () => {
    const wrap = getElement_FriendListWrap();
    if (!wrap) return [];
    return Array.from(wrap.querySelectorAll('[data-e2e="dm-new-conversation-item"]'));
  };

  const getContent_ChatId_ByFriendListItem = (item) => getConversationIdFromNode(item);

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
    item?.querySelector?.('[data-e2e="dm-new-conversation-nickname"] span') ||
    item?.querySelector?.('[data-e2e="dm-new-conversation-nickname"]') ||
    null;

  const getElement_headImg_ByFriendListItem = (item) => item?.querySelector?.('img[src]') || null;

  const getTikTokConversationMessageItems = () => {
    const list = document.querySelector('[data-e2e="dm-new-message-list"]');
    if (!list) return [];
    return Array.from(list.querySelectorAll('[data-e2e="dm-new-chat-item"]')).filter((item) => {
      if (item.querySelector('[class*="StickerContainer"], [class*="DivCommonContainer"] img[alt="sticker"]')) {
        return false;
      }
      const textEl = item.querySelector('[data-e2e="dm-new-message-text"] p');
      if (!textEl) return false;
      return !shouldSkipMessageText(String(textEl.textContent || '').trim());
    });
  };

  const getMyHandle = () => {
    const html = document.documentElement?.innerHTML || '';
    const m =
      html.match(/"uniqueId"\s*:\s*"([^"]+)"/i) ||
      html.match(/"unique_id"\s*:\s*"([^"]+)"/i) ||
      html.match(/"uniqueid"\s*:\s*"([^"]+)"/i);
    if (m) return String(m[1]).trim().replace(/^@/, '');
    return '';
  };

  const getMessageDirection = (messageItem) => {
    const row = messageItem?.querySelector?.('[data-area="Actions"]');
    const cls = String(row?.className || '');
    if (/vu6ueq/i.test(cls)) return 'incoming';
    if (/1bjct94/i.test(cls)) return 'outgoing';
    const my = getMyHandle();
    const link = messageItem?.querySelector?.('a[href^="/@"]');
    const handle = String(link?.getAttribute('href') || '')
      .replace(/^\/@/, '')
      .split('/')[0]
      .trim();
    if (my && handle) return handle === my ? 'outgoing' : 'incoming';
    return 'incoming';
  };

  const shouldSkipMessageText = (text) => {
    const trimmed = String(text || '').trim();
    if (!trimmed) return true;
    if (UNSUPPORTED_MSG_RE.test(trimmed)) return true;
    if (ctx.shouldSkipTranslateContent?.(trimmed)) return true;
    return false;
  };

  ctx.buildTikTokTranslateSessionKey = () => {
    const uid = String(getContent_UserIdCached() || 'tk').trim() || 'tk';
    const cid = String(getContent_ChatId_CurrentChat() || '').trim();
    return cid ? `tk_${uid}_${cid}` : null;
  };

  const resolveSessionKeyForFriendListItem = (item, uidCached) => {
    const cid = String(getContent_ChatId_ByFriendListItem(item) || '').trim();
    if (!cid) return '';
    const uid = String(uidCached || getContent_UserIdCached() || 'tk').trim() || 'tk';
    return `tk${uid}_${cid}`;
  };

  const collectPersonaKeysForConversation = (convId, uidCached) => {
    const id = String(convId || '').trim();
    if (!id) return [];
    const keys = new Set([id]);
    const uid = String(uidCached || getContent_UserIdCached() || '').trim();
    if (uid) keys.add(`tk_${uid}_${id}`);
    const parts = id.split(':');
    if (parts.length >= 3) keys.add(String(parts[2]).trim());
    return [...keys].filter(Boolean);
  };

  const isPureNumberText = (text) => /^\d[\d\s]*$/.test(String(text || '').trim());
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
  ctx.shouldSkipMessageText = shouldSkipMessageText;
  ctx.UNSUPPORTED_MSG_RE = UNSUPPORTED_MSG_RE;

  let accountInfoCache = null;
  ctx.fetchAccountInfo = async ({ force = false } = {}) => {
    if (!force && accountInfoCache) return accountInfoCache;
    try {
      const res =
        typeof window.electronAPI?.getUserInfo === 'function'
          ? await window.electronAPI.getUserInfo()
          : await ctx.invokeWithPlatform('controller.login.getUserInfo', {});
      accountInfoCache = res?.data && typeof res.data === 'object' ? res.data : null;
      return accountInfoCache;
    } catch (_) {
      return accountInfoCache;
    }
  };

  const initCtrOnWebStartup = async () => {
    try {
      await ctx.invokeWithPlatform('controller.translateWorkCtr.initCtrOnWebStartup', {
        source: 'electron/scripts/TikTok/TikTok_0_Bootstrap.js',
        triggeredAt: Date.now(),
      });
    } catch (error) {
      console.error('[TikTok_0_Bootstrap] init translate config failed:', error);
    }
  };
  initCtrOnWebStartup();

  const emitTikTokUrlToShell = () => {
    try {
      const href = String(window.location?.href || '');
      const chatId = String(getContent_ChatId_CurrentChat() || '').trim();
      const userId = String(getContent_UserId() || '').trim();
      const sessionKey = String(ctx.buildTikTokTranslateSessionKey?.() || '').trim();
      ipc.send('webview-url-changed', {
        platform: ctx.SHELL_PLATFORM,
        href,
        chatId,
        userId,
        sessionKey,
      });
      if (chatId) {
        ipc.send('chat-id-change', {
          platform: ctx.SHELL_PLATFORM || 'TikTok',
          chatId,
          conversationId: chatId,
          sessionKey,
        });
      }
    } catch (_) {}
  };
  ctx.emitTikTokUrlToShell = emitTikTokUrlToShell;

  ctx.getElement_ChatMain = getElement_ChatMain;
  ctx.getElement_ChatInput = getElement_ChatInput;
  ctx.getElement_ChatInputWrap = getElement_ChatInputWrap;
  ctx.getElement_ChatSendBtn = getElement_ChatSendBtn;
  ctx.getThreadComposer = getThreadComposer;
  ctx.getTikTokComposerText = getTikTokComposerText;
  ctx.getTikTokComposerElement = getElement_ChatInput;
  ctx.replaceTikTokComposerText = replaceTikTokComposerText;
  ctx.replaceTikTokComposerTextLight = replaceTikTokComposerTextLight;
  ctx.focusChatInputCaretEnd = focusChatInputCaretEnd;
  ctx.isTikTokComposerFocused = () => {
    const el = getElement_ChatInput();
    const active = document.activeElement;
    return !!el && (active === el || el.contains(active));
  };
  ctx.getContent_UserId = getContent_UserId;
  ctx.getContent_UserIdCached = getContent_UserIdCached;
  ctx.getContent_ChatId_CurrentChat = getContent_ChatId_CurrentChat;
  ctx.getContent_FriendName_CurrentChat = getContent_FriendName_CurrentChat;
  ctx.getElement_CurrentChatHeaderName = getElement_CurrentChatHeaderName;
  ctx.getElement_FriendListWrap = getElement_FriendListWrap;
  ctx.getElements_FriendListItem = getElements_FriendListItem;
  ctx.getElement_FriendListItem_ByChatId = getElement_FriendListItem_ByChatId;
  ctx.getElement_nickname_ByFriendListItem = getElement_nickname_ByFriendListItem;
  ctx.getElement_headImg_ByFriendListItem = getElement_headImg_ByFriendListItem;
  ctx.getContent_ChatId_ByFriendListItem = getContent_ChatId_ByFriendListItem;
  ctx.getContent_AllChatId = getContent_AllChatId;
  ctx.resolveSessionKeyForFriendListItem = resolveSessionKeyForFriendListItem;
  ctx.resolveShellSessionKey = () => String(ctx.buildTikTokTranslateSessionKey?.() || '').trim();
  ctx.collectPersonaKeysForConversation = collectPersonaKeysForConversation;
  ctx.getTikTokConversationMessageItems = getTikTokConversationMessageItems;
  ctx.getMessageDirection = getMessageDirection;
  ctx.getMyHandle = getMyHandle;

  window.chat365_getSessionKey = () => {
    const sessionKey = String(ctx.buildTikTokTranslateSessionKey?.() || '').trim();
    return sessionKey ? { sessionKey, platform: ctx.getPlatform() } : null;
  };
})();
