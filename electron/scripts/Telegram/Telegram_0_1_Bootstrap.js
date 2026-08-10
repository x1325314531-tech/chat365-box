/**
 * Telegram Web A DOM 工具、composer、sessionKey、壳层上报。
 */
(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  const ctx = window.__chat365_telegram_ctx;
  if (!ctx?.ipc) return;
  if (window._state_telegram_?.bootstrapPage) return;
  (window._state_telegram_ = window._state_telegram_ || {}).bootstrapPage = true;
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

  const TG_MODAL_ROOT_SELECTOR = '.modal-dialog, .Modal, [role="dialog"]';

  /** 发送按钮图标在 telegram-tt 中为 iconName="new-send"，比 CSS Modules 哈希类名稳定。 */
  const findButtonWithNewSendIcon = (root) => {
    if (!root?.querySelector) return null;
    const icon = root.querySelector('button .icon-new-send, button .icon.icon-new-send');
    const btn = icon?.closest?.('button');
    return btn && isVisible(btn) ? btn : null;
  };

  const getAttachmentModalCaptionHost = () => {
    const captionHost = document.getElementById('caption-input-text');
    return captionHost && isVisible(captionHost) ? captionHost : null;
  };

  const getAttachmentModalComposerRow = (captionHost = getAttachmentModalCaptionHost()) => {
    if (!captionHost) return null;
    return captionHost.parentElement && isVisible(captionHost.parentElement) ? captionHost.parentElement : null;
  };

  /** 附件弹窗「翻译中...」遮罩宿主：优先用 dropzone 父容器（更宽、更稳） */
  const getAttachmentModalLoadingOverlayHost = (captionHost = getAttachmentModalCaptionHost()) => {
    if (!captionHost) return null;
    const dropzone = captionHost.closest('[data-dropzone="true"]');
    if (dropzone && isVisible(dropzone)) return dropzone;
    const modalContent = captionHost.closest('.modal-content');
    if (modalContent && isVisible(modalContent)) return modalContent;
    return getAttachmentModalComposerRow(captionHost) || captionHost;
  };

  const pickVisibleElement = (nodes) => {
    const list = Array.from(nodes || []).filter(isVisible);
    if (!list.length) return null;
    const active = document.activeElement;
    const activeHit = list.find((el) => el === active || el.contains?.(active));
    if (activeHit) return activeHit;
    const middleHit = list.find((el) => el.closest?.('#MiddleColumn'));
    return middleHit || list[list.length - 1] || null;
  };

  const getElement_ChatInputWrap = () =>
    pickVisibleElement(document.querySelectorAll('div.Composer.shown.mounted')) ||
    pickVisibleElement(document.querySelectorAll('div.Composer.shown')) ||
    pickVisibleElement(document.querySelectorAll('div.Composer')) ||
    null;

  const getElement_ChatInput = () => {
    const active = document.activeElement;
    if (active?.id === 'editable-message-text' && isVisible(active)) return active;
    const wrap = getElement_ChatInputWrap();
    const inWrap = pickVisibleElement(wrap?.querySelectorAll?.('#editable-message-text'));
    if (inWrap) return inWrap;
    return pickVisibleElement(document.querySelectorAll('#editable-message-text'));
  };

  const getElement_ChatSendBtn = () => {
    const composer = getElement_ChatInputWrap();
    if (!composer) return null;
    const byIcon = findButtonWithNewSendIcon(composer);
    if (byIcon) return byIcon;
    const byTitle = composer.querySelector('button[title="Send Message"]');
    return byTitle && isVisible(byTitle) ? byTitle : null;
  };

  const getElement_AttachmentModalCaptionInput = () => {
    const el = document.querySelector('#editable-message-text-modal');
    if (!el || !isVisible(el)) return null;
    const captionHost = document.getElementById('caption-input-text');
    const inDialog = el.closest(TG_MODAL_ROOT_SELECTOR);
    if (inDialog || (captionHost && isVisible(captionHost))) return el;
    return null;
  };

  /** 上传图片/文件对话框 caption 外围（挂「翻译中...」遮罩） */
  const getElement_AttachmentModalCaptionWrap = () => {
    const captionHost = getAttachmentModalCaptionHost();
    if (!captionHost) return null;
    return getAttachmentModalComposerRow(captionHost) || captionHost;
  };

  const getElement_AttachmentModalSendBtn = () => {
    const captionHost = getAttachmentModalCaptionHost();
    if (!captionHost) return null;

    // #caption-input-text 与发送按钮为同级：… <div id="caption-input-text"> … <div> <button><i class="icon-new-send">
    const sendFromNextSibling = findButtonWithNewSendIcon(captionHost.nextElementSibling);
    if (sendFromNextSibling) return sendFromNextSibling;

    const sendFromComposerRow = findButtonWithNewSendIcon(getAttachmentModalComposerRow(captionHost));
    if (sendFromComposerRow) return sendFromComposerRow;

    const modalRoot = captionHost.closest(TG_MODAL_ROOT_SELECTOR);
    return findButtonWithNewSendIcon(modalRoot);
  };

  const isAttachmentModalOpen = () => {
    if (getElement_AttachmentModalCaptionInput()) return true;
    const captionHost = document.getElementById('caption-input-text');
    return !!(captionHost && isVisible(captionHost));
  };

  const getTelegramActiveComposerElement = () => {
    const modalInput = getElement_AttachmentModalCaptionInput();
    if (modalInput) return modalInput;
    const active = document.activeElement;
    if (active?.id === 'editable-message-text-modal') return active;
    if (active?.id === 'editable-message-text' && isVisible(active)) return active;
    return getElement_ChatInput();
  };

  const getTelegramComposeInputWrap = () => {
    if (isAttachmentModalOpen()) {
      return getAttachmentModalLoadingOverlayHost() || getElement_ChatInputWrap();
    }
    return getElement_ChatInputWrap();
  };

  const getThreadComposer = () => getTelegramComposeInputWrap();

  const getTelegramComposerText = () => {
    if (isAttachmentModalOpen()) {
      const modalInput =
        getElement_AttachmentModalCaptionInput() || document.querySelector('#editable-message-text-modal');
      if (modalInput) return normalizeText(modalInput.innerText || modalInput.textContent || '');
    }
    const input = getTelegramActiveComposerElement();
    if (!input) return '';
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

  const focusChatInputCaretEnd = (composerEl) => {
    const input = composerEl || getTelegramActiveComposerElement();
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

  const replaceTelegramComposerText = (composerEl, text) =>
    new Promise((resolve) => {
      const input = composerEl || getTelegramActiveComposerElement();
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
          }
          input.dispatchEvent(
            new InputEvent('input', { bubbles: true, data: nextText, inputType: 'insertText' }),
          );
          focusChatInputCaretEnd(input);
          resolve(true);
        } catch (_) {
          resolve(false);
        }
      };
      requestAnimationFrame(() => requestAnimationFrame(apply));
    });

  /** Telegram peer id：私聊为正整数，群组/频道为负整数，如 #-5157859677、#-1004481760904 */
  const parseChatIdFromHref = (href) => {
    const raw = String(href || '').trim();
    if (!raw) return '';
    const hashMatch = raw.match(/^#(-?\d+)/);
    if (hashMatch) return hashMatch[1];
    const pathMatch = raw.match(/#(-?\d+)(?:[/?#]|$)/);
    return pathMatch ? pathMatch[1] : '';
  };

  const getChatIdFromFriendListItem = (item) => {
    const fromHref = parseChatIdFromHref(item?.getAttribute?.('href') || '');
    if (fromHref) return fromHref;
    const listItem = item?.closest?.('.ListItem.Chat') || item;
    const peerId = String(listItem?.querySelector?.('[data-peer-id]')?.getAttribute?.('data-peer-id') || '').trim();
    return /^-?\d+$/.test(peerId) ? peerId : '';
  };

  const getContent_ChatId_CurrentChat = () => {
    const fromHash = parseChatIdFromHref(window.location.hash || '');
    if (fromHash) return fromHash;
    const middle = document.querySelector('#MiddleColumn');
    const peerEl = pickVisibleElement(middle?.querySelectorAll?.('[data-peer-id]'));
    const peerId = String(peerEl?.getAttribute?.('data-peer-id') || '').trim();
    if (/^-?\d+$/.test(peerId)) return peerId;
    const middleHref = Array.from(middle?.querySelectorAll?.('a[href*="#"]') || [])
      .map((node) => parseChatIdFromHref(node.getAttribute('href') || ''))
      .find(Boolean);
    if (middleHref) return middleHref;
    const selected = document.querySelector('.chat-list .ListItem.Chat.selected a.ListItem-button');
    return getChatIdFromFriendListItem(selected);
  };

  const getElement_FriendListWrap = () => document.querySelector('.chat-list') || document.querySelector('#LeftColumn');

  const getElements_FriendListItem = () => {
    const wrap = getElement_FriendListWrap();
    if (!wrap) return [];
    return Array.from(wrap.querySelectorAll('.ListItem.Chat a.ListItem-button'));
  };

  const getContent_ChatId_ByFriendListItem = (item) => getChatIdFromFriendListItem(item);

  const getElement_FriendListItem_ByChatId = (chatId) => {
    const id = String(chatId || '').trim();
    if (!id) return null;
    const items = getElements_FriendListItem();
    const direct = items.find((item) => getContent_ChatId_ByFriendListItem(item) === id);
    if (direct) return direct;
    return (
      items.find((item) => {
        const listItem = item.closest?.('.ListItem.Chat');
        const peerId = String(listItem?.querySelector?.('[data-peer-id]')?.getAttribute?.('data-peer-id') || '').trim();
        return peerId === id;
      }) || null
    );
  };

  const getElement_nickname_ByFriendListItem = (item) =>
    item?.closest?.('.ListItem.Chat')?.querySelector?.('h3.fullName') ||
    item?.querySelector?.('h3.fullName') ||
    null;

  const getElement_headImg_ByFriendListItem = (item) =>
    item?.closest?.('.ListItem.Chat')?.querySelector?.('img.Avatar__media, img[src]') || null;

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

  const getElement_CurrentChatHeaderName = () =>
    document.querySelector('.MiddleHeader .ChatInfo h3.fullName') ||
    document.querySelector('.ChatInfo h3.fullName');

  const getContent_FriendName_CurrentChat = () =>
    String(getElement_CurrentChatHeaderName()?.textContent || '').replace(/\u00a0/g, ' ').trim();

  const getContent_FriendAvatar_CurrentChat = () => {
    const img = document.querySelector('.MiddleHeader .ChatInfo img.Avatar__media, .MiddleHeader .ChatInfo img[src]');
    return String(img?.getAttribute('src') || img?.src || '').trim();
  };

  const getElement_ChatMain = () =>
    pickVisibleElement(document.querySelectorAll('#MiddleColumn .Transition.MessageList.custom-scroll')) ||
    pickVisibleElement(document.querySelectorAll('.Transition.MessageList.custom-scroll')) ||
    pickVisibleElement(document.querySelectorAll('#MiddleColumn .MessageList')) ||
    pickVisibleElement(document.querySelectorAll('.MessageList')) ||
    document.querySelector('#MiddleColumn') ||
    null;

  const getTelegramMessageListRoot = () =>
    pickVisibleElement(document.querySelectorAll('#MiddleColumn .Transition.MessageList.custom-scroll')) ||
    pickVisibleElement(document.querySelectorAll('.Transition.MessageList.custom-scroll')) ||
    pickVisibleElement(document.querySelectorAll('#MiddleColumn .MessageList')) ||
    pickVisibleElement(document.querySelectorAll('.MessageList')) ||
    null;

  /** Telegram 会话消息滚动条所在容器（MessageList.custom-scroll）。 */
  const getTelegramConversationScrollEl = () => {
    const scrollEl =
      pickVisibleElement(document.querySelectorAll('#MiddleColumn .Transition.MessageList.custom-scroll')) ||
      pickVisibleElement(document.querySelectorAll('.Transition.MessageList.custom-scroll'));
    if (scrollEl) return scrollEl;
    const root = getTelegramMessageListRoot();
    if (root?.classList?.contains('custom-scroll')) return root;
    return root?.querySelector?.('.custom-scroll') || root;
  };

  const getTelegramUserIdFromStorage = () => {
    try {
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = String(localStorage.key(i) || '');
        const raw = String(localStorage.getItem(key) || '').trim();
        if (!raw) continue;
        if (/^\d{5,20}$/.test(raw)) return raw;
        try {
          const obj = JSON.parse(raw);
          const id = obj?.id || obj?.userId || obj?.user_id;
          if (id && /^\d{5,20}$/.test(String(id))) return String(id);
        } catch (_) {}
      }
    } catch (_) {}
    const html = document.documentElement?.innerHTML || '';
    const m = html.match(/"userId"\s*:\s*(\d{5,20})/) || html.match(/"id"\s*:\s*(\d{5,20})/);
    return m ? m[1] : '';
  };

  let cachedUserId = '';
  const getContent_UserId = () => {
    if (cachedUserId) return cachedUserId;
    cachedUserId = getTelegramUserIdFromStorage();
    return cachedUserId;
  };
  const getContent_UserIdCached = () => getContent_UserId();
  const invalidateTelegramUserIdCache = () => {
    cachedUserId = '';
  };

  const collectPersonaKeysForConversation = (convId, uid) => {
    const id = String(convId || '').trim();
    const keys = [];
    if (id) keys.push(id);
    const user = String(uid || getContent_UserId() || '').trim();
    if (user && id) keys.push(`${user}_${id}`);
    return keys;
  };

  const buildTelegramTranslateSessionKey = () => {
    const uid = String(getContent_UserId() || 'telegram').trim() || 'telegram';
    const cid = String(getContent_ChatId_CurrentChat() || '').trim();
    return cid ? `telegram_${uid}_${cid}` : null;
  };

  const isPureNumberText = (text) => /^\d+$/.test(String(text || '').trim());
  const isPureEmojiText = (text) => {
    const compact = String(text || '').trim().replace(/\s+/g, '');
    if (!compact) return false;
    return /^(?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?)*)+$/u.test(compact);
  };

  const getTelegramConversationMessageItems = () => {
    const main = getElement_ChatMain() || document;
    return Array.from(main.querySelectorAll('.Message.message-list-item[data-message-id]'));
  };

  const isMsgItemOutgoing = (item) => /\bown\b/.test(String(item?.className || ''));
  const isMsgItemVoice = (item) => !!item?.querySelector?.('.message-content.voice');
  const getMsgItemTextEl = (item) => item?.querySelector?.('.message-content.text .text-content, .text-content');
  const getMsgItemText = (item) => {
    const node = getMsgItemTextEl(item);
    if (!node) return '';
    const clone = node.cloneNode(true);
    clone.querySelectorAll('[data-chat365-telegram-msg-trans-block="1"], svg, .MessageMeta').forEach((n) => n.remove());
    return String(clone.textContent || '').replace(/\s+/g, ' ').trim();
  };
  const getMsgItemImageEl = (item) => {
    if (!item) return null;
    const mediaContent =
      item.querySelector('.message-content.media:not(.text)') ||
      item.querySelector('.message-content.no-text.media') ||
      item.querySelector('.message-content.media.photo');
    if (!mediaContent) return null;
    const img = mediaContent.querySelector('img.full-media, img[src]');
    if (!img || img.closest('.message-subheader, .EmbeddedMessage')) return null;
    const src = String(img.currentSrc || img.src || img.getAttribute('src') || '');
    if (!/^(blob:|https?:\/\/|data:image)/i.test(src)) return null;
    return img;
  };

  const TG_MSG_LIST_BOTTOM_GAP_PX = 50;
  const TG_MSG_LIST_BOTTOM_STYLE_ID = 'chat365-telegram-msglist-bottom-gap';

  /**
   * Telegram 虚拟列表由 .messages-container 高度驱动；.MessageList 的 padding-bottom 无效。
   * 扩展现有的 .list-bottom-marker（滚动锚点）高度，不往 .messages-container 内插额外节点。
   */
  const ensureMessageListBottomMargin = (explicitPx) => {
    const gapPx = Math.max(0, Math.round(Number(explicitPx ?? TG_MSG_LIST_BOTTOM_GAP_PX) || TG_MSG_LIST_BOTTOM_GAP_PX));
    const root = getTelegramMessageListRoot();
    if (!root) return;

    let styleEl = document.getElementById(TG_MSG_LIST_BOTTOM_STYLE_ID);
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = TG_MSG_LIST_BOTTOM_STYLE_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `
      .MessageList .messages-container .list-bottom-marker {
        min-height: ${gapPx}px !important;
        height: ${gapPx}px !important;
        flex-shrink: 0;
        pointer-events: none;
      }
    `;

    root.querySelectorAll('.messages-container .list-bottom-marker').forEach((marker) => {
      marker.style.minHeight = `${gapPx}px`;
      marker.style.height = `${gapPx}px`;
      marker.style.pointerEvents = 'none';
    });

    root.style.paddingBottom = '';
  };

  const scrollMessageListElToBottom = (scrollEl) => {
    if (!scrollEl) return;
    const run = () => {
      try {
        scrollEl.scrollTop = scrollEl.scrollHeight;
      } catch (_) {}
    };
    run();
    requestAnimationFrame(run);
  };

  /** 会话消息区滚到底部：仅操作 MessageList.custom-scroll 滚动容器。 */
  const scrollTelegramConversationToBottom = () => {
    scrollMessageListElToBottom(getTelegramConversationScrollEl());
    ensureMessageListBottomMargin();
  };

  const scheduleScrollTelegramConversationToBottom = (delayMs = 100) => {
    window.setTimeout(() => scrollTelegramConversationToBottom(), Math.max(0, Number(delayMs) || 0));
  };

  let accountInfoCache = null;
  const fetchAccountInfo = async ({ force = false } = {}) => {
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

  // 头像/未读同步已统一到 Telegram_8_SyncProfile.js（ctx.setupTelegramProfileSync）

  const emitTelegramUrlToShell = () => {
    try {
      const href = String(window.location?.href || '');
      const chatId = String(getContent_ChatId_CurrentChat() || '').trim();
      const userId = String(getContent_UserId() || '').trim();
      const sessionKey = String(buildTelegramTranslateSessionKey() || '').trim();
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

  ctx.getElement_ChatMain = getElement_ChatMain;
  ctx.getElement_ChatInput = getElement_ChatInput;
  ctx.getElement_ChatInputWrap = getElement_ChatInputWrap;
  ctx.getElement_ChatSendBtn = getElement_ChatSendBtn;
  ctx.getThreadComposer = getThreadComposer;
  ctx.getElement_AttachmentModalCaptionInput = getElement_AttachmentModalCaptionInput;
  ctx.getElement_AttachmentModalCaptionWrap = getElement_AttachmentModalCaptionWrap;
  ctx.getElement_AttachmentModalSendBtn = getElement_AttachmentModalSendBtn;
  ctx.isAttachmentModalOpen = isAttachmentModalOpen;
  ctx.getTelegramComposeInputWrap = getTelegramComposeInputWrap;
  ctx.getTelegramComposerText = getTelegramComposerText;
  ctx.getTelegramComposerElement = getTelegramActiveComposerElement;
  ctx.replaceTelegramComposerText = replaceTelegramComposerText;
  ctx.replaceTelegramComposerTextLight = replaceTelegramComposerText;
  ctx.focusChatInputCaretEnd = focusChatInputCaretEnd;
  ctx.isTelegramComposerFocused = () => {
    const active = document.activeElement;
    return active?.id === 'editable-message-text-modal' || active === getElement_ChatInput();
  };

  ctx.getContent_UserId = getContent_UserId;
  ctx.getContent_UserIdCached = getContent_UserIdCached;
  ctx.invalidateTelegramUserIdCache = invalidateTelegramUserIdCache;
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
  ctx.collectPersonaKeysForConversation = collectPersonaKeysForConversation;
  ctx.buildTelegramTranslateSessionKey = buildTelegramTranslateSessionKey;
  ctx.emitTelegramUrlToShell = emitTelegramUrlToShell;
  ctx.fetchAccountInfo = fetchAccountInfo;
  ctx.isPureNumberText = isPureNumberText;
  ctx.isPureEmojiText = isPureEmojiText;
  ctx.shouldSkipTranslateContent = (text) => {
    const trimmed = String(text || '').trim();
    return !!trimmed && (isPureNumberText(trimmed) || isPureEmojiText(trimmed));
  };
  ctx.getTelegramConversationMessageItems = getTelegramConversationMessageItems;
  ctx.isMsgItemOutgoing = isMsgItemOutgoing;
  ctx.isMsgItemVoice = isMsgItemVoice;
  ctx.getMsgItemTextEl = getMsgItemTextEl;
  ctx.getMsgItemText = getMsgItemText;
  ctx.getMsgItemImageEl = getMsgItemImageEl;
  ctx.ensureMessageListBottomMargin = ensureMessageListBottomMargin;
  ctx.scrollTelegramConversationToBottom = scrollTelegramConversationToBottom;
  ctx.scheduleScrollTelegramConversationToBottom = scheduleScrollTelegramConversationToBottom;
  ctx.TG_MSG_LIST_BOTTOM_GAP_PX = TG_MSG_LIST_BOTTOM_GAP_PX;

  window.chat365_getSessionKey = () => {
    const sessionKey = String(buildTelegramTranslateSessionKey() || '').trim();
    return sessionKey ? { sessionKey, platform: ctx.getPlatform() } : null;
  };
})();
