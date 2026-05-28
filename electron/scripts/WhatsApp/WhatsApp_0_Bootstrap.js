/**
 * WhatsApp 注入链第 0 步：创建 __chat365_wa_ctx，并提供 WhatsApp Web 的 DOM / sessionKey 基础 API。
 */
(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  if (window._state_wa_?.bootstrap) return;
  (window._state_wa_ = window._state_wa_ || {}).bootstrap = true;

  const ipc = window.electronAPI.ipcRenderer;
  const ctx = (window.__chat365_wa_ctx = window.__chat365_wa_ctx || {});
  ctx.ipc = ipc;
  ctx.PLATFORM = 'whatsapp';
  ctx.SHELL_PLATFORM = 'WhatsApp';
  ctx.getPlatform = () => String(ctx.PLATFORM).trim().toLowerCase();
  ctx.invokeWithPlatform = (channel, payload) => {
    const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? { ...payload } : {};
    return ipc.invoke(channel, { ...data, platform: ctx.getPlatform() });
  };

  const cleanText = (value) =>
    String(value || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n/g, '\n')
      .trim();

  const safeAttr = (el, name) => String(el?.getAttribute?.(name) || '').trim();
  const encodeSessionPart = (value) =>
    encodeURIComponent(String(value || '').trim()).replace(/%/g, '_').slice(0, 120);

  const getElement_ChatMain = () =>
    document.querySelector('#main[data-testid="conversation-panel-wrapper"]') ||
    document.querySelector('#main');

  const getElement_ChatInput = () =>
    document.querySelector('[data-testid="conversation-compose-box-input"][contenteditable="true"]');

  const getElement_MediaCaptionInput = () =>
    document.querySelector('[data-testid="media-caption-input-container"][contenteditable="true"]');

  /** 获取多文件上传面板里的所有缩略图项（图片/视频/文件）。用于轮询逐个处理。 */
  const getElements_MediaUploadItems = () =>
    Array.from(document.querySelectorAll('div[draggable="true"][role="listitem"]'));

  /** 读取当前激活的缩略图索引。未找到时返回首项索引，便于后续容错。 */
  const getActiveMediaUploadIndex = () => {
    const items = getElements_MediaUploadItems();
    if (!items.length) return -1;
    const activeIdx = items.findIndex((item) => {
      const tab = item.querySelector('div[role="tab"]');
      if (!tab) return false;
      const selected = String(tab.getAttribute('aria-selected') || '').toLowerCase();
      if (selected === 'true') return true;
      const classes = String(tab.className || '');
      return /\bselected\b|\bactive\b/i.test(classes);
    });
    return activeIdx >= 0 ? activeIdx : 0;
  };

  /** 按索引切换多文件缩略图（模拟点击 tab 节点）。返回是否切换成功。 */
  const switchMediaUploadItemByIndex = (index) => {
    const items = getElements_MediaUploadItems();
    if (!items.length || index < 0 || index >= items.length) return false;
    const item = items[index];
    const tab = item?.querySelector?.('div[role="tab"]');
    const clickTarget = tab?.children?.[2] || tab || item;
    if (!clickTarget || typeof clickTarget.click !== 'function') return false;
    try {
      clickTarget.click();
      return true;
    } catch (_) {
      return false;
    }
  };

  const getActiveComposerElement = () => {//支持两种方式，多媒体优先！！！
    const active = document.activeElement;
    if (active?.matches?.('[data-testid="media-caption-input-container"][contenteditable="true"]')) return active;
    if (active?.matches?.('[data-testid="conversation-compose-box-input"][contenteditable="true"]')) return active;
    return getElement_MediaCaptionInput() || getElement_ChatInput();
  };

  const getElement_ChatInputWrap = () =>
    getActiveComposerElement()?.closest?.('.lexical-rich-text-input') ||
    document.querySelector('[data-testid="compose-box"]') ||
    getActiveComposerElement()?.parentElement ||
    null;

  const getThreadComposer = () =>
    document.querySelector('[data-testid="compose-box"]') ||
    getElement_ChatInputWrap();

  const getElement_ChatSendBtn = () => {
    const mediaSendIcon = document.querySelector('[data-testid="wds-ic-send-filled"]');
    const mediaSend = mediaSendIcon?.closest?.('[role="button"], button');
    if (mediaSend) return mediaSend;
    const footer = document.querySelector('footer');
    return (
      footer?.querySelector?.('button[aria-label="Send"]:not([disabled])') ||
      footer?.querySelector?.('button[aria-label="发送"]:not([disabled])') ||
      footer?.querySelector?.('[role="button"][aria-label^="Send"]') ||
      document.querySelector('button[aria-label="Send"]:not([disabled])')
    );
  };

  const getComposerText = () => {
    const input = getActiveComposerElement();
    if (!input) return '';
    const clone = input.cloneNode(true);
    clone.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove());
    return cleanText(clone.innerText || clone.textContent || '');
  };

  const focusComposerCaretEnd = (composerEl) => {
    const input = composerEl || getActiveComposerElement();
    if (!input || typeof input.focus !== 'function') return;
    try {
      input.focus();
      const range = document.createRange();
      range.selectNodeContents(input);
      range.collapse(false);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    } catch (_) {}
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

  /**
   * 全量替换输入框：先选中并删除（含 Lexical 内部状态），再 insertText 一次。
   * 禁止「先清 DOM + beforeinput + appendChild + input」——会导致 原文+译文+译文。
   */
  const replaceComposerText = (composerEl, text) =>
    new Promise((resolve) => {
      const input = composerEl || getActiveComposerElement();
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
            focusComposerCaretEnd(input);
            resolve(true);
          }, 80);
        }, 120);
      }, 120);
    });

  /** 与全量替换相同；WhatsApp Lexical 不适用「轻量 DOM 写入」 */
  const replaceComposerTextLight = replaceComposerText;

  const getElement_CurrentChatHeaderName = () =>
    document.querySelector('[data-testid="conversation-info-header-chat-title"]') ||
    document.querySelector('[data-testid="conversation-info-header"] span[dir="auto"]');

  const normalizeChatId = (value) => cleanText(value).replace(/[^\dA-Za-z@._:+-]+/g, '_').replace(/^_+|_+$/g, '');

  const getContent_ChatId_CurrentChat = () => {
    const title = safeAttr(getElement_CurrentChatHeaderName(), 'title') || cleanText(getElement_CurrentChatHeaderName()?.textContent);
    return normalizeChatId(title);
  };

  const getContent_UserId = () => {
    const html = document.documentElement?.innerHTML || '';
    const m =
      html.match(/"me"\s*:\s*\{[^}]*"id"\s*:\s*"([^"]+)"/) ||
      html.match(/"USER_ID"\s*:\s*"([^"]+)"/) ||
      html.match(/"wid"\s*:\s*"([^"]+)"/);
    return normalizeChatId(m?.[1] || 'web');
  };

  const getContent_FriendName_CurrentChat = () =>
    safeAttr(getElement_CurrentChatHeaderName(), 'title') || cleanText(getElement_CurrentChatHeaderName()?.textContent);

  const getContent_FriendAvatar_CurrentChat = () => {
    const header = document.querySelector('[data-testid="conversation-header"]') || getElement_ChatMain();
    const img = header?.querySelector?.('img[src]');
    return String(img?.getAttribute('src') || img?.src || '').trim();
  };

  const getElement_FriendListWrap = () =>
    document.querySelector('#pane-side [data-testid="chat-list"]') ||
    document.querySelector('#pane-side') ||
    document.querySelector('[aria-label="Chat list"]');

  const getElements_FriendListItem = () => {
    const wrap = getElement_FriendListWrap();
    if (!wrap) return [];
    return Array.from(wrap.querySelectorAll('[data-testid^="list-item-"]'));
  };

  const getElement_nickname_ByFriendListItem = (item) =>
    item?.querySelector?.('[data-testid="cell-frame-title"] span[title]') ||
    item?.querySelector?.('[data-testid="cell-frame-title"] span[dir="auto"]') ||
    item?.querySelector?.('span[title][dir="auto"]') ||
    null;

  const getElement_headImg_ByFriendListItem = (item) => item?.querySelector?.('img[src]') || null;

  const getContent_ChatId_ByFriendListItem = (item) => {
    const nick = getElement_nickname_ByFriendListItem(item);
    return normalizeChatId(safeAttr(nick, 'title') || cleanText(nick?.textContent));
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
    const id = normalizeChatId(chatId);
    if (!id) return null;
    return getElements_FriendListItem().find((item) => getContent_ChatId_ByFriendListItem(item) === id) || null;
  };

  const getConversationMessageItems = () =>
    Array.from((getElement_ChatMain() || document).querySelectorAll('[data-testid^="conv-msg-"]'));

  /** #main 内用于调节消息列表与输入区间距的占位 div（原 height:0） */
  const WA_MAIN_COMPOSE_SPACER_ID = 'chat365-wa-main-compose-spacer';
  const WA_MAIN_COMPOSE_SPACER_ATTR = 'data-chat365-wa-main-compose-spacer';

  const findMainComposeSpacer = () => {
    const main = getElement_ChatMain();
    if (!main) return null;
    const byId = document.getElementById(WA_MAIN_COMPOSE_SPACER_ID);
    if (byId && main.contains(byId)) return byId;
    const byAttr = main.querySelector(`[${WA_MAIN_COMPOSE_SPACER_ATTR}="1"]`);
    if (byAttr) return byAttr;
    for (const child of main.children) {
      if (child.tagName !== 'DIV') continue;
      const styleAttr = String(child.getAttribute('style') || '');
      if (/height\s*:\s*0(px)?\s*;?/i.test(styleAttr)) return child;
    }
    return null;
  };

  const ensureMainComposeSpacer = () => {
    const el = findMainComposeSpacer();
    if (!el) return null;
    if (el.id !== WA_MAIN_COMPOSE_SPACER_ID) el.id = WA_MAIN_COMPOSE_SPACER_ID;
    el.setAttribute(WA_MAIN_COMPOSE_SPACER_ATTR, '1');
    el.setAttribute('aria-hidden', 'true');
    return el;
  };

  const setMainComposeSpacerHeight = (heightPx) => {
    const el = ensureMainComposeSpacer();
    if (!el) return false;
    const px = Math.max(0, Math.round(Number(heightPx) || 0));
    el.style.height = `${px}px`;
    return true;
  };

  const scrollWhatsAppConversationToBottom = () => {
    const scrollDownBtn =
      document.querySelector('[data-testid="chat-composer-scroll-to-bottom"]') ||
      document.querySelector('span[data-icon="chevron-down"]')?.closest('button, [role="button"]');
    if (scrollDownBtn) {
      try {
        scrollDownBtn.click();
      } catch (_) {}
      return;
    }
    const messages = getConversationMessageItems();
    if (messages.length) {
      try {
        messages[messages.length - 1].scrollIntoView({ behavior: 'instant', block: 'end' });
      } catch (_) {}
      return;
    }
    const main = getElement_ChatMain();
    if (!main) return;
    for (const div of main.querySelectorAll('div')) {
      const { overflowY } = window.getComputedStyle(div);
      if (overflowY !== 'auto' && overflowY !== 'scroll') continue;
      if (div.scrollHeight <= div.clientHeight) continue;
      div.scrollTop = div.scrollHeight;
      break;
    }
  };

  const isPureNumberText = (text) => /^\d[\d\s]*$/.test(cleanText(text));
  const isPureEmojiText = (text) => {
      const compact = cleanText(text).replace(/\s+/g, '');
      if (!compact) return false;
      // 支持：肤色 U+1F3FB–FF、国旗区域指示符 U+1F1E6–FF 均非 Extended_Pictographic，需单独分支
      const emojiUnit =
        '(?:\\p{Extended_Pictographic}(?:\\uFE0F|\\uFE0E)?(?:[\\u{1F3FB}-\\u{1F3FF}])?' +
        '(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F|\\uFE0E)?(?:[\\u{1F3FB}-\\u{1F3FF}])?)*' +
        '|[\\u{1F1E6}-\\u{1F1FF}]{2})';
      return new RegExp(`^${emojiUnit}+$`, 'u').test(compact);
  };

  Object.assign(ctx, {
    getElement_ChatMain,
    getElement_ChatInput,
    getElement_MediaCaptionInput,
    getElements_MediaUploadItems,
    getActiveMediaUploadIndex,
    switchMediaUploadItemByIndex,
    getElement_ChatInputWrap,
    getElement_ChatSendBtn,
    getThreadComposer,
    getWhatsAppComposerElement: getActiveComposerElement,
    getWhatsAppComposerText: getComposerText,
    replaceWhatsAppComposerText: replaceComposerText,
    replaceWhatsAppComposerTextLight: replaceComposerTextLight,
    focusChatInputCaretEnd: () => focusComposerCaretEnd(),
    isWhatsAppComposerFocused: () => document.activeElement === getActiveComposerElement(),
    getContent_UserId,
    getContent_ChatId_CurrentChat,
    getContent_FriendName_CurrentChat,
    getContent_FriendAvatar_CurrentChat,
    getElement_CurrentChatHeaderName,
    getElement_FriendListWrap,
    getElements_FriendListItem,
    getElement_FriendListItem_ByChatId,
    getElement_nickname_ByFriendListItem,
    getElement_headImg_ByFriendListItem,
    getContent_ChatId_ByFriendListItem,
    getContent_AllChatId,
    getWhatsAppConversationMessageItems: getConversationMessageItems,
    findMainComposeSpacer,
    ensureMainComposeSpacer,
    setMainComposeSpacerHeight,
    scrollWhatsAppConversationToBottom,
    WA_MAIN_COMPOSE_SPACER_ID,
    isPureNumberText,
    isPureEmojiText,
    shouldSkipTranslateContent: (text) => {
      const trimmed = cleanText(text);
      return !!trimmed && (isPureNumberText(trimmed) || isPureEmojiText(trimmed));
    },
  });

  ctx.buildWhatsAppTranslateSessionKey = () => {
    const uid = encodeSessionPart(getContent_UserId() || 'web');
    const cid = encodeSessionPart(getContent_ChatId_CurrentChat());
    return cid ? `whatsapp_${uid}_${cid}` : null;
  };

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

  ctx.emitWhatsAppUrlToShell = () => {
    try {
      const chatId = String(getContent_ChatId_CurrentChat() || '').trim();
      const sessionKey = String(ctx.buildWhatsAppTranslateSessionKey?.() || '').trim();
      ipc.send('webview-url-changed', {
        platform: ctx.SHELL_PLATFORM,
        href: String(window.location?.href || ''),
        chatId,
        userId: String(getContent_UserId() || ''),
        sessionKey,
      });
      ipc.send('chat-id-change', {
        platform: ctx.SHELL_PLATFORM,
        chatId,
        conversationId: chatId,
      });
    } catch (_) {}
  };

  window.chat365_getSessionKey = () => {
    const sessionKey = String(ctx.buildWhatsAppTranslateSessionKey?.() || '').trim();
    return sessionKey ? { sessionKey, platform: ctx.getPlatform() } : null;
  };
})();
