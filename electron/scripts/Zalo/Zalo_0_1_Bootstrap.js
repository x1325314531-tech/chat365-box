/**
 * Zalo DOM 工具、composer、sessionKey、壳层上报。
 * 元素参考：.1planning/0618.元素定位
 */
(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  const ctx = window.__chat365_zalo_ctx;
  if (!ctx?.ipc) return;
  if (window._state_zalo_?.bootstrapPage) return;
  (window._state_zalo_ = window._state_zalo_ || {}).bootstrapPage = true;
  const ipc = ctx.ipc;

  const normalizeText = (value) =>
    String(value || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n/g, '\n')
      .trimEnd();

  const isVisible = (el) => {
    if (!el || !document.contains(el)) return false;
    const rect = el.getBoundingClientRect?.();
    return !!rect && rect.width > 0 && rect.height > 0;
  };

  const getElement_ChatInputWrap = () =>
    document.querySelector('#chat-box-input-container-id') ||
    document.querySelector('.chat-input-container') ||
    document.querySelector('#chat-input-content-id')?.closest('.chat-input-container') ||
    null;

  const getElement_ChatInput = () => {
    const wrap = getElement_ChatInputWrap();
    const scoped = wrap?.querySelector?.('[contenteditable="true"].input-v4, [data-component="rtf-container"][contenteditable="true"]');
    if (scoped && isVisible(scoped)) return scoped;
    const rich = document.querySelector('#richInput, #rich-input');
    if (rich && isVisible(rich)) return rich;
    const fallback = document.querySelector('#chat-input-content-id [contenteditable="true"]');
    return fallback && isVisible(fallback) ? fallback : null;
  };

  const getElement_ChatSendBtn = () => {
    const container = document.querySelector('#chat-box-input-container-id') || getElement_ChatInputWrap();
    if (!container) return null;
    const icon = container.querySelector('[icon="Sent-msg_24_Line"], [icon*="Sent-msg"]');
    if (icon) {
      return icon.closest('[role="button"]') || icon.closest('.chat-box-toolbar-button') || icon.parentElement;
    }
    return container.querySelector('[data-translate-title="STR_SEND"], [title*="Send"], [title*="Gửi"]');
  };

  const getThreadComposer = () => getElement_ChatInputWrap();

  const getZaloComposerText = () => {
    const input = getElement_ChatInput();
    if (!input) return '';
    const textSpans = input.querySelectorAll(
      '[data-component="text-container"] span.text, span.text[data-text="true"], span.text',
    );
    if (textSpans.length) {
      const merged = Array.from(textSpans)
        .map((node) => String(node.textContent || '').replace(/\u00a0/g, ' '))
        .join('')
        .replace(/\u200b/g, '');
      if (merged.trim()) return normalizeText(merged);
    }
    return normalizeText(input.innerText || input.textContent || '');
  };

  const clearComposerDomChildren = (composerEl) => {
    while (composerEl?.firstChild) {
      try {
        composerEl.removeChild(composerEl.firstChild);
      } catch (_) {
        break;
      }
    }
  };

  const focusChatInputCaretEnd = () => {
    const input = getElement_ChatInput();
    if (!input) return;
    try {
      input.focus();
      const range = document.createRange();
      range.selectNodeContents(input);
      range.collapse(false);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    } catch (_) {}
  };

  const replaceZaloComposerText = (composerEl, text) =>
    new Promise((resolve) => {
      const input = composerEl || getElement_ChatInput();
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
            input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContent' }));
            resolve(true);
            return;
          }
          if (!document.execCommand('insertText', false, nextText)) {
            input.appendChild(document.createTextNode(nextText));
            input.dispatchEvent(new InputEvent('input', { bubbles: true, data: nextText, inputType: 'insertText' }));
          }
          focusChatInputCaretEnd();
          resolve(true);
        } catch (_) {
          resolve(false);
        }
      };
      requestAnimationFrame(() => requestAnimationFrame(apply));
    });

  const sendZaloComposerByClick = () => {
    const btn = getElement_ChatSendBtn();
    if (!btn?.click) return false;
    btn.click();
    return true;
  };

  const sendZaloComposerByEnter = () => {
    const input = getElement_ChatInput();
    if (!input) return false;
    try {
      input.focus();
      const opts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
      input.dispatchEvent(new KeyboardEvent('keydown', opts));
      input.dispatchEvent(new KeyboardEvent('keypress', opts));
      input.dispatchEvent(new KeyboardEvent('keyup', opts));
      return true;
    } catch (_) {
      return false;
    }
  };

  const getElement_ConversationList = () => document.querySelector('#conversationListId');

  const getElements_FriendListItem = () => {
    const wrap = getElement_ConversationList();
    if (!wrap) return [];
    return Array.from(wrap.querySelectorAll('.msg-item[anim-data-id]'));
  };

  const getContent_ChatId_ByFriendListItem = (item) =>
    String(item?.getAttribute?.('anim-data-id') || '').trim();

  const getElement_FriendListItem_ByChatId = (chatId) => {
    const id = String(chatId || '').trim();
    if (!id) return null;
    return getElements_FriendListItem().find((item) => getContent_ChatId_ByFriendListItem(item) === id) || null;
  };

  const getElement_nickname_ByFriendListItem = (item) =>
    item?.querySelector?.('.conv-item .truncate, .conv-item .title, .conv-item [class*="title"], .conv-item span') || null;

  const getElement_headImg_ByFriendListItem = (item) => item?.querySelector?.('img') || null;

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

  const getContent_ChatId_CurrentChat = () => {
    const selectedWrap =
      document.querySelector('#conversationListId .conv-item.selected')?.closest('.msg-item[anim-data-id]') ||
      document.querySelector('#conversationListId .msg-item .conv-item.selected')?.closest('.msg-item[anim-data-id]');
    if (selectedWrap) return getContent_ChatId_ByFriendListItem(selectedWrap);

    const activeMsg = document.querySelector('#messageView .chat-message[data-qid], #messageViewScroll .chat-message[data-qid]');
    const qid = String(activeMsg?.getAttribute?.('data-qid') || '').trim();
    if (qid) {
      const parts = qid.split('_');
      const tail = parts[parts.length - 1];
      if (/^\d{5,}$/.test(tail)) return tail;
    }
    return '';
  };

  const getElement_CurrentChatHeaderName = () =>
    document.querySelector(
      '#header div-b18.header-title, #header div-b18[class*="header-title"], #header .header-title, #header .threadChat__title',
    );

  const getContent_FriendName_CurrentChat = () =>
    String(getElement_CurrentChatHeaderName()?.textContent || '').replace(/\u00a0/g, ' ').trim();

  const getZaloUserIdFromStorage = (storage) => {
    if (!storage) return '';
    const directKeys = ['last_user_id', 'uid', 'z_uid', 'Z_UID', 'current_user_id', 'zalo_uid'];
    for (const key of directKeys) {
      const val = String(storage.getItem(key) || '').trim();
      if (/^\d{5,20}$/.test(val)) return val;
    }
    try {
      for (let i = 0; i < storage.length; i += 1) {
        const key = String(storage.key(i) || '');
        const raw = String(storage.getItem(key) || '').trim();
        if (!raw) continue;
        if (/^\d{10,20}$/.test(raw)) return raw;
        const m =
          raw.match(/"uid"\s*:\s*"?(\d{5,20})/) ||
          raw.match(/"userId"\s*:\s*"?(\d{5,20})/) ||
          raw.match(/"zuid"\s*:\s*"?(\d{5,20})/);
        if (m?.[1]) return m[1];
      }
    } catch (_) {}
    return '';
  };

  const getContent_UserId = () => {
    const fromLocal = getZaloUserIdFromStorage(localStorage);
    if (fromLocal) return fromLocal;
    const fromSession = getZaloUserIdFromStorage(sessionStorage);
    if (fromSession) return fromSession;

    const html = document.documentElement?.innerHTML || '';
    const m =
      html.match(/"uid"\s*:\s*"?(\d{5,20})/) ||
      html.match(/"userId"\s*:\s*"?(\d{5,20})/) ||
      html.match(/"zuid"\s*:\s*"?(\d{5,20})/);
    if (m?.[1]) return m[1];

    const meMsg = document.querySelector('#messageView .chat-message.me[data-qid], #messageViewScroll .chat-message.me[data-qid]');
    const qid = String(meMsg?.getAttribute?.('data-qid') || '').trim();
    if (qid.includes('@')) {
      const head = qid.split('@')[0];
      if (/^\d{5,20}$/.test(head)) return head;
    }
    return '';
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

  const isPureNumberText = (text) => /^\d[\d\s]*$/.test(String(text || '').trim());
  const isPureEmojiText = (text) => {
    const compact = String(text || '').trim().replace(/\s+/g, '');
    if (!compact) return false;
    return /^(?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?)*)+$/u.test(
      compact,
    );
  };
  const shouldSkipTranslateContent = (text) => {
    const trimmed = String(text || '').trim();
    if (!trimmed) return false;
    return isPureNumberText(trimmed) || isPureEmojiText(trimmed);
  };
  const shouldSkipMessageText = (text) => {
    const trimmed = String(text || '').trim();
    if (!trimmed) return true;
    return shouldSkipTranslateContent(trimmed);
  };

  const getMsgItemTextEl = (messageItem) => {
    if (!messageItem) return null;
    return (
      messageItem.querySelector('[data-component="text-container"] span.text') ||
      messageItem.querySelector('.text-message__container span.text') ||
      messageItem.querySelector('.text-message__container .text') ||
      messageItem.querySelector('span.text')
    );
  };

  const ZALO_IMAGE_TRANSLATE_WRAP_ATTR = 'data-chat365-zalo-image-translate-wrap';

  const getMsgItemImage = (messageItem) => {
    if (!messageItem || typeof messageItem.querySelector !== 'function') return null;
    if (isMsgItemVoice(messageItem)) return null;
    try {
      const isPhotoImage = (img) => {
        if (!img || !messageItem.contains(img)) return false;
        if (img.closest(`[${ZALO_IMAGE_TRANSLATE_WRAP_ATTR}="1"]`)) return false;
        if (img.closest('.react-icon, .reaction-emoji-list, .emoji-sizer, .msg-reaction-icon')) return false;
        if (img.closest('.zavatar, [idelement="avatar"], .avatar')) return false;
        const width = Number(
          img.getAttribute('width') ||
            Math.round(img.getBoundingClientRect?.().width || 0) ||
            img.naturalWidth ||
            0,
        );
        const height = Number(
          img.getAttribute('height') ||
            Math.round(img.getBoundingClientRect?.().height || 0) ||
            img.naturalHeight ||
            0,
        );
        return width >= 80 && height >= 80;
      };

      const photoRoot = messageItem.querySelector(
        '[data-id="div_SentMsg_Photo"], [data-id="div_LastSentMsg_Photo"], .chatImageMessage--audit, .photo-message-v2, .img-msg-v2',
      );
      if (photoRoot) {
        const img =
          photoRoot.querySelector('img.zimg-el[data-z-element-type="image"]') ||
          photoRoot.querySelector('img.zimg-el');
        if (isPhotoImage(img)) return img;
      }

      const imgs = Array.from(
        messageItem.querySelectorAll('img.zimg-el[data-z-element-type="image"], img.zimg-el'),
      ).filter(isPhotoImage);
      return imgs[0] || null;
    } catch (_) {
      return null;
    }
  };

  const isMsgItemImage = (messageItem) => !!getMsgItemImage(messageItem);

  const isMsgItemVoice = (messageItem) => {
    if (!messageItem || typeof messageItem.querySelector !== 'function') return false;
    return !!messageItem.querySelector(
      '.voice-message-old, .voice-message-normal-old, [id^="voice-mCntr_"], .voice-message-normal-old__player-control-wrapper',
    );
  };

  const getMsgItemVoiceEl = (messageItem) => {
    if (!messageItem) return null;
    return (
      messageItem.querySelector('.voice-message-old') ||
      messageItem.querySelector('[id^="voice-mCntr_"]') ||
      messageItem.querySelector('.voice-message-normal-old')?.closest?.('.voice-message-old') ||
      messageItem.querySelector('.voice-message-normal-old')
    );
  };

  const getZaloVoiceBlobUrl = (messageItem) => {
    if (typeof window.getZaloVoiceBlobUrlFromMessageItem === 'function') {
      return String(window.getZaloVoiceBlobUrlFromMessageItem(messageItem) || '').trim();
    }
    const voiceEl = messageItem?.querySelector?.('.voice-message-normal-old');
    const id = String(voiceEl?.id || voiceEl?.getAttribute?.('id') || '').trim();
    return id.startsWith('blob:') ? id : '';
  };

  const getZaloConversationMessageItems = () => {
    const root = document.querySelector('#messageViewScroll') || document.querySelector('#messageView');
    if (!root) return [];
    const itemSet = new Set();
    Array.from(
      root.querySelectorAll('.chat-message[data-component="bubble-message"], .chat-message.chat-message-v2'),
    ).forEach((item) => {
      if (isMsgItemImage(item) || isMsgItemVoice(item)) {
        itemSet.add(item);
        return;
      }
      const textEl = getMsgItemTextEl(item);
      const text = String(textEl?.textContent || '').trim();
      if (text && !shouldSkipMessageText(text)) itemSet.add(item);
    });
    Array.from(root.querySelectorAll('img.zimg-el[data-z-element-type="image"], img.zimg-el')).forEach((img) => {
      const item = img.closest('.chat-message[data-component="bubble-message"], .chat-message.chat-message-v2');
      if (item && isMsgItemImage(item)) itemSet.add(item);
    });
    Array.from(
      root.querySelectorAll('.voice-message-old, .voice-message-normal-old, [id^="voice-mCntr_"]'),
    ).forEach((node) => {
      const item = node.closest('.chat-message[data-component="bubble-message"], .chat-message.chat-message-v2');
      if (item && isMsgItemVoice(item)) itemSet.add(item);
    });
    return Array.from(itemSet);
  };

  const getMessageDirection = (messageItem) => {
    if (!messageItem) return 'incoming';
    if (messageItem.classList.contains('me')) return 'outgoing';
    if (messageItem.querySelector('.message-wrapper--me')) return 'outgoing';
    if (messageItem.closest('.chat-item.me')) return 'outgoing';
    return 'incoming';
  };

  ctx.buildZaloTranslateSessionKey = () => {
    const uid = String(getContent_UserIdCached() || 'zalo').trim() || 'zalo';
    const cid = String(getContent_ChatId_CurrentChat() || 'default').trim() || 'default';
    return `zalo_${uid}_${cid}`;
  };

  const collectPersonaKeysForConversation = (convId, uidCached) => {
    const id = String(convId || '').trim();
    if (!id) return [];
    const keys = new Set([id]);
    const uid = String(uidCached || getContent_UserIdCached() || '').trim();
    if (uid) keys.add(`zalo_${uid}_${id}`);
    return [...keys].filter(Boolean);
  };

  const emitZaloUrlToShell = () => {
    try {
      const href = String(window.location?.href || '');
      const chatId = String(getContent_ChatId_CurrentChat() || '').trim();
      const userId = String(getContent_UserIdCached() || '').trim();
      const sessionKey = String(ctx.buildZaloTranslateSessionKey?.() || '').trim();
      const friendName = String(getContent_FriendName_CurrentChat() || '').trim();
      ipc.send('webview-url-changed', {
        platform: ctx.SHELL_PLATFORM,
        href,
        chatId,
        userId,
        sessionKey,
        friendName,
      });
      ipc.send('chat-id-change', {
        platform: ctx.SHELL_PLATFORM,
        conversationId: chatId,
        chatId,
        sessionKey,
      });
    } catch (_) {}
  };

  ctx.emitZaloUrlToShell = emitZaloUrlToShell;
  ctx.getElement_ChatInput = getElement_ChatInput;
  ctx.getElement_ChatInputWrap = getElement_ChatInputWrap;
  ctx.getElement_ChatSendBtn = getElement_ChatSendBtn;
  ctx.getThreadComposer = getThreadComposer;
  ctx.getZaloComposerText = getZaloComposerText;
  ctx.getZaloComposerElement = getElement_ChatInput;
  ctx.replaceZaloComposerText = replaceZaloComposerText;
  ctx.replaceZaloComposerTextLight = replaceZaloComposerText;
  ctx.focusChatInputCaretEnd = focusChatInputCaretEnd;
  ctx.sendZaloComposerByClick = sendZaloComposerByClick;
  ctx.sendZaloComposerByEnter = sendZaloComposerByEnter;
  ctx.getContent_UserId = getContent_UserId;
  ctx.getContent_UserIdCached = getContent_UserIdCached;
  ctx.getContent_ChatId_CurrentChat = getContent_ChatId_CurrentChat;
  ctx.getElement_CurrentChatHeaderName = getElement_CurrentChatHeaderName;
  ctx.getContent_FriendName_CurrentChat = getContent_FriendName_CurrentChat;
  ctx.getElements_FriendListItem = getElements_FriendListItem;
  ctx.getContent_ChatId_ByFriendListItem = getContent_ChatId_ByFriendListItem;
  ctx.getElement_FriendListItem_ByChatId = getElement_FriendListItem_ByChatId;
  ctx.getElement_nickname_ByFriendListItem = getElement_nickname_ByFriendListItem;
  ctx.getElement_headImg_ByFriendListItem = getElement_headImg_ByFriendListItem;
  ctx.getContent_AllChatId = getContent_AllChatId;
  ctx.collectPersonaKeysForConversation = collectPersonaKeysForConversation;
  let accountInfoCache = null;
  const normalizeAccountInfoPayload = (res) => {
    if (!res || typeof res !== 'object') return null;
    const ok = res.status === true || res.code === 200;
    const data = res.data;
    if (data && typeof data === 'object' && !Array.isArray(data) && ok) return data;
    return null;
  };

  const fetchAccountInfo = async (opts = {}) => {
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

  ctx.getZaloConversationMessageItems = getZaloConversationMessageItems;
  ctx.getMsgItemTextEl = getMsgItemTextEl;
  ctx.getMsgItemImage = getMsgItemImage;
  ctx.isMsgItemImage = isMsgItemImage;
  ctx.isMsgItemVoice = isMsgItemVoice;
  ctx.getMsgItemVoiceEl = getMsgItemVoiceEl;
  ctx.getZaloVoiceBlobUrl = getZaloVoiceBlobUrl;
  ctx.getMessageDirection = getMessageDirection;
  ctx.fetchAccountInfo = fetchAccountInfo;
  ctx.isPureNumberText = isPureNumberText;
  ctx.isPureEmojiText = isPureEmojiText;
  ctx.shouldSkipTranslateContent = shouldSkipTranslateContent;
  ctx.shouldSkipMessageText = shouldSkipMessageText;

  const getZaloProfileAvatarUrl = () => {
    const img =
      document.querySelector('div[idelement="avatar"] img') ||
      document.querySelector('.nav__tabs__zalo [idelement="avatar"] img') ||
      document.querySelector('.zavatar-container[idelement="avatar"] img');
    return String(img?.getAttribute('src') || img?.src || '').trim();
  };

  const isZaloLoggedIn = () =>
    !!(
      document.querySelector('#chat-box-input-container-id') ||
      document.querySelector('#conversationListId') ||
      document.querySelector('#messageView') ||
      document.querySelector('#messageViewScroll')
    );

  /** 同步 Zalo 登录头像/在线状态到主进程（AsideCard 会话列表展示）。 */
  const syncZaloProfileStatus = () => {
    try {
      const isLogged = isZaloLoggedIn();
      const avatarUrl = isLogged ? getZaloProfileAvatarUrl() : '';
      const myId = String(getContent_UserIdCached() || '').trim();
      const payload = {
        platform: 'Zalo',
        online: isLogged && (!!avatarUrl || !!myPhone),
        avatarUrl: avatarUrl || '',
        //myPhone,
        unreadCount: 0,
      };
      const cardId = String(window.electronAPI?.cardId || '').trim();
      if (cardId) payload.cardId = cardId;

      if (!window.electronAPI?.notifyOnline) return false;
      window.electronAPI.notifyOnline(payload).catch((error) => {
        console.error('[Zalo_0_1_Bootstrap] sync profile status failed:', error);
      });
      return !!(isLogged && avatarUrl);
    } catch (error) {
      console.error('[Zalo_0_1_Bootstrap] sync profile status error:', error);
      return false;
    }
  };

  /** 页面就绪后短时重试同步，等待 Zalo 头像 DOM 渲染完成。 */
  const runProfileSyncOnPageReady = () => {
    const execute = () => {
      let attemptsLeft = 24;
      const retry = () => {
        attemptsLeft -= 1;
        const synced = syncZaloProfileStatus();
        if (synced || attemptsLeft <= 0) return;
        window.setTimeout(retry, 500);
      };
      retry();
    };
    if (document.readyState === 'complete') {
      window.setTimeout(execute, 1500);
      return;
    }
    window.addEventListener('load', () => window.setTimeout(execute, 1500), { once: true });
  };
  ctx.syncZaloProfileStatus = syncZaloProfileStatus;
  ctx.runProfileSyncOnPageReady = runProfileSyncOnPageReady;

  window.chat365_getSessionKey = () => {
    const sessionKey = String(ctx.buildZaloTranslateSessionKey?.() || '').trim();
    return sessionKey ? { sessionKey, platform: ctx.getPlatform() } : null;
  };

  try {
    ctx.invokeWithPlatform('controller.translateWorkCtr.initCtrOnWebStartup', {
      source: 'electron/scripts/Zalo/Zalo_0_1_Bootstrap.js',
      triggeredAt: Date.now(),
    }).catch(() => {});
  } catch (_) {}

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => emitZaloUrlToShell(), { once: true });
  } else {
    emitZaloUrlToShell();
  }
})();
