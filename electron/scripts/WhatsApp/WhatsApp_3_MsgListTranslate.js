/**
 * WhatsApp 消息列表翻译：文字自动翻译，图片/语音挂载手动翻译入口；特殊消息体（名片等）不翻译。
 */
(() => {
  const ctx = window.__chat365_wa_ctx;
  if (!ctx?.ipc) return;
  if (window._state_wa_?.msgListTranslateBound) return;
  (window._state_wa_ = window._state_wa_ || {}).msgListTranslateBound = true;

  const STYLE_ID = '__chat365_wa_msg_translate_style__';
  const TRANS_BLOCK_ATTR = 'data-chat365-wa-msg-trans-block';
  const TRANS_KEY_ATTR = 'data-chat365-wa-msg-trans-key';
  const TRANS_PENDING_ATTR = 'data-chat365-wa-msg-trans-pending'; // 标记译文块是否为翻译中占位
  const MSG_TRANS_STATE_ATTR = 'data-chat365-wa-msg-trans-state';
  const MSG_TRANS_KEY_ATTR = 'data-chat365-wa-msg-trans-key';
  const TRANS_CLASS = '__chat365_wa_msg_translate__';
  const TRANS_IN_CLASS = '__chat365_wa_msg_translate_in__';
  const TRANS_OUT_CLASS = '__chat365_wa_msg_translate_out__';
  const TRANS_PENDING_CLASS = '__chat365_wa_msg_translate_pending__'; // 翻译中占位文本样式
  const RETRY_CLASS = '__chat365_wa_msg_translate_retry__';
  const RETRY_BTN_CLASS = '__chat365_wa_msg_translate_retry_btn__'; 
  const MEDIA_WRAP_ATTR = 'data-chat365-wa-media-trans-wrap';
  const MEDIA_RESULT_ATTR = 'data-chat365-wa-media-trans-result';
  const WA_MEDIA_BTN_LOADING_LABEL = '翻译中...';
  const WA_IMAGE_WRAP_CLASS = '__chat365_wa_image_wrap__';
  const WA_IMAGE_BTN_CLASS = '__chat365_wa_image_btn__';
  const WA_IMAGE_RESULT_CLASS = '__chat365_wa_image_result__';
  const WA_IMAGE_BTN_LABEL = '翻译图片';
  const WA_VOICE_WRAP_CLASS = '__chat365_wa_voice_wrap__';
  const WA_VOICE_BTN_CLASS = '__chat365_wa_voice_btn__';
  const WA_VOICE_RESULT_CLASS = '__chat365_wa_voice_result__';
  const WA_VOICE_BTN_LABEL = '翻译语音';

  const translationResultCache = new Map();
  const completedTranslationKeys = new Set();
  const translationPendingKeys = new Set();
  let translateConfigNewCache = null;
  let translateConfigNewCacheSessionKey = '';
  let currentTargetLang = 'zh';
  let translateEpoch = 0;
  let langHydratePromise = null;

  const getSessionKey = () => String(ctx.buildWhatsAppTranslateSessionKey?.() || '').trim();
  const optionalSessionKeyPayload = () => {
    const sessionKey = getSessionKey();
    return sessionKey ? { sessionKey } : {};
  };
  const normalizeText = (value) => String(value || '').replace(/\u200b/g, '').replace(/\s+/g, ' ').trim();
  const normalizeLangCode = (code, fallback = 'zh') => {
    if (!code) return fallback;
    // const normalized = String(code).toLowerCase();
    // const mapping = { 'zh-cn': 'zh', 'zh-tw': 'zh-tw', 'zh-hk': 'zh-tw', 'en-us': 'en', 'en-gb': 'en' };
    // return mapping[normalized]  || fallback;
    return String(code).trim();//不修改大小写和替换，完全跟接口一致！
  };

  const extractTranslatedText = (value) => {
    if (value == null) return '';
    if (typeof value === 'string') {
      const text = value.trim();
      if (text.startsWith('{') || text.startsWith('[')) {
        try {
          return extractTranslatedText(JSON.parse(text));
        } catch (_) {}
      }
      return text;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        const text = extractTranslatedText(item);
        if (text) return text;
      }
      return '';
    }
    if (typeof value === 'object') {
      const keys = ['translatedContent', 'sumDst', 'translatedText', 'translation', 'targetText', 'text', 'result', 'content', 'source', 'data', 'raw'];
      for (const key of keys) {
        const text = extractTranslatedText(value[key]);
        if (text) return text;
      }
    }
    return '';
  };

  const fetchTranslateConfigNew = async ({ force = false } = {}) => {
    const sessionKey = getSessionKey();
    if (!force && translateConfigNewCache && sessionKey === translateConfigNewCacheSessionKey) return translateConfigNewCache;
    try {
      const opts = { platform: ctx.getPlatform(), ...(sessionKey ? { sessionKey } : {}) };
      const latest =
        typeof window.electronAPI?.getTranslateConfigNew === 'function'
          ? await window.electronAPI.getTranslateConfigNew(opts)
          : await ctx.invokeWithPlatform('controller.translateConfigCtr.getTranslateConfigNew', opts);
      translateConfigNewCache = latest && typeof latest === 'object' ? latest : null;
      translateConfigNewCacheSessionKey = sessionKey;
      return translateConfigNewCache;
    } catch (_) {
      translateConfigNewCache = null;
      translateConfigNewCacheSessionKey = '';
      return null;
    }
  };

  const hydrateTargetLangFromConfig = async () => {
    const cfg = await fetchTranslateConfigNew({ force: true });
    currentTargetLang = normalizeLangCode(cfg?.receiveSettings?.rec_LanguageTarget, 'zh');
    return currentTargetLang;
  };

  const isReceiveAutoTranslateEnabled = (cfg) => {
    const raw = cfg?.receiveSettings?.rec_auto_translate;
    if (raw === true) return true;
    if (typeof raw === 'string') return raw.toLowerCase() === 'true';
    return false;
  };

  const ensureStyle = () => {
    document.getElementById(STYLE_ID)?.remove();
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      [${TRANS_BLOCK_ATTR}="1"] { display: block; clear: both; width: 100%; max-width: 100%; box-sizing: border-box; margin: 12px 0 0; padding: 8px 0 0; border-top: 1px dashed rgba(0,0,0,.3); pointer-events: none; }
      [${TRANS_BLOCK_ATTR}="1"].--in { align-self: flex-start; margin-right: auto; margin-left: 0; border-top-color: rgba(0,0,0,.35); }
      [${TRANS_BLOCK_ATTR}="1"].--out { align-self: flex-end; margin-left: auto; margin-right: 0; border-top-color: rgba(0,0,0,.26); }
      [${TRANS_BLOCK_ATTR}="1"].--in .${TRANS_CLASS} { text-align: left; }
      [${TRANS_BLOCK_ATTR}="1"].--in .${TRANS_CLASS}.${RETRY_CLASS} { justify-content: flex-start; }
      [${TRANS_BLOCK_ATTR}="1"].--out .${TRANS_CLASS} { text-align: right; }
      [${TRANS_BLOCK_ATTR}="1"].--out .${TRANS_CLASS}.${RETRY_CLASS} { justify-content: flex-end; }
      .${TRANS_CLASS} { margin: 0; font-size: 12px; line-height: 1.42; word-break: break-word; white-space: pre-wrap; opacity: .96; pointer-events: none; box-sizing: border-box; width: 100%; max-width: 100%; }
      .${TRANS_CLASS}.${TRANS_OUT_CLASS} { color: #25D366; text-align: right; }
      .${TRANS_CLASS}.${TRANS_IN_CLASS} { color: #25D366; text-align: left; }
      .${TRANS_CLASS}.${TRANS_PENDING_CLASS} { opacity: .58; }
      .${TRANS_CLASS}.${RETRY_CLASS} { pointer-events: auto; display: flex; justify-content: flex-end; }
      .${RETRY_BTN_CLASS} { border: 0; outline: none; cursor: pointer; border-radius: 999px; padding: 5px 10px; font-size: 12px; line-height: 16px; background: #25D366; color: #fff; }
      .${WA_IMAGE_WRAP_CLASS}, .${WA_VOICE_WRAP_CLASS} { margin-top: 8px; display: flex; flex-direction: column; gap: 6px; max-width: 280px; min-width: 120px; pointer-events: auto; clear: both; box-sizing: border-box; }
      .${WA_IMAGE_WRAP_CLASS}.--out, .${WA_VOICE_WRAP_CLASS}.--out { margin-left: auto; margin-right: 0; align-items: flex-end; }
      .${WA_IMAGE_WRAP_CLASS}.--in, .${WA_VOICE_WRAP_CLASS}.--in { margin-right: auto; margin-left: 0; align-items: flex-start; }
      .${WA_IMAGE_BTN_CLASS}, .${WA_VOICE_BTN_CLASS} { border: 0; outline: none; cursor: pointer; border-radius: 16px; padding: 6px 14px; font-size: 12px; line-height: 16px; font-weight: 600; color: #fff; background: #25D366; box-shadow: 0 1px 3px rgba(0,0,0,.12); transition: opacity .15s ease; }
      .${WA_IMAGE_BTN_CLASS} { margin-bottom: 3px; }
      .${WA_IMAGE_WRAP_CLASS}.--in .${WA_IMAGE_BTN_CLASS}, .${WA_VOICE_WRAP_CLASS}.--in .${WA_VOICE_BTN_CLASS} { background: #f0f2f5; color: #111b21; box-shadow: none; border: 1px solid rgba(0,0,0,.08); }
      .${WA_IMAGE_BTN_CLASS}:disabled, .${WA_VOICE_BTN_CLASS}:disabled { cursor: default; opacity: 0.65; }
      .${WA_IMAGE_RESULT_CLASS}, .${WA_VOICE_RESULT_CLASS} { box-sizing: border-box; width: 100%; padding: 8px 11px; border-radius: 12px; font-size: 13px; line-height: 1.45; white-space: pre-wrap; word-break: break-word; color: #111b21; }
      .${WA_IMAGE_WRAP_CLASS}.--out .${WA_IMAGE_RESULT_CLASS}, .${WA_VOICE_WRAP_CLASS}.--out .${WA_VOICE_RESULT_CLASS} { background: #fff; border: 1px solid rgba(0,0,0,.06); border-top-right-radius: 4px; }
      .${WA_IMAGE_WRAP_CLASS}.--in .${WA_IMAGE_RESULT_CLASS}, .${WA_VOICE_WRAP_CLASS}.--in .${WA_VOICE_RESULT_CLASS} { background: #f0f2f5; border: 1px solid rgba(0,0,0,.05); border-top-left-radius: 4px; }
      [data-testid="msg-container"] ._amk6 > [${TRANS_BLOCK_ATTR}="1"] { width: 100%; clear: both; margin-top: 8px; box-sizing: border-box; pointer-events: none; }
      [data-testid="msg-container"] ._amk6 > .${WA_IMAGE_WRAP_CLASS} { clear: both; margin-top: 6px; max-width: 300px; }
    `;
    (document.head || document.documentElement).appendChild(style);
  };

  const getConversationMessageItems = () =>
    typeof ctx.getWhatsAppConversationMessageItems === 'function'
      ? ctx.getWhatsAppConversationMessageItems()
      : Array.from(document.querySelectorAll('[data-testid^="conv-msg-"]'));

  const getMessageDirection = (messageItem) => {
    const cls = String(messageItem?.querySelector?.('.message-out, .message-in')?.className || messageItem?.className || '');
    if (/\bmessage-out\b/.test(cls)) return 'outgoing';
    if (/\bmessage-in\b/.test(cls)) return 'incoming';
    return 'incoming';
  };

  /** 消息项是否在会话滚动容器视口内可见（非 display:none、有尺寸且与滚动区相交）20260610新增 */
  const isMessageItemVisible = (messageItem) => {
    if (!messageItem?.isConnected || typeof messageItem.getBoundingClientRect !== 'function') return false;
    const rect = messageItem.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return false;
    const style = window.getComputedStyle?.(messageItem);
    if (style && (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)) {
      return false;
    }
    const scrollEl = ctx.getWhatsAppConversationMessagesScrollEl?.();
    if (scrollEl) {
      const scrollRect = scrollEl.getBoundingClientRect();
      return rect.bottom > scrollRect.top && rect.top < scrollRect.bottom;
    }
    return rect.bottom > 0 && rect.top < window.innerHeight;
  };

  /** 引用块内的 selectable-text 不参与正文翻译 */
  const isQuotedMessageTextNode = (node) => {
    if (!node) return false;
    if (node.closest?.('[data-testid="quoted-message"]')) return true;
    if (node.classList?.contains('quoted-mention')) return true;
    return false;
  };

  const getMessageTextNode = (messageItem) => {
    const nodes = Array.from(
      messageItem?.querySelectorAll?.('[data-testid*="selectable-text"]') || [],
    ).filter(
      (node) =>
        !node.closest(`[${TRANS_BLOCK_ATTR}="1"]`) &&
        !isQuotedMessageTextNode(node),
    );
    const imageCaption = nodes.find((node) =>
      String(node.getAttribute?.('data-testid') || '').includes('image-caption'),
    );
    if (imageCaption && normalizeText(imageCaption.textContent)) {
      return imageCaption;
    }
    // 引用回复：正文在 div._akbu 内，引用块在 quoted-message 内（已在上方排除）
    const akbuNode = nodes.find(
      (node) => node.closest?.('._akbu') && normalizeText(node.textContent),
    );
    if (akbuNode) return akbuNode;
    return nodes.find((node) => normalizeText(node.textContent)) || null;
  };

  const getMsgItemText = (messageItem) => {
    const textNode = getMessageTextNode(messageItem);
    if (!textNode) return '';
    const clone = textNode.cloneNode(true);
    clone.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"], [${MEDIA_WRAP_ATTR}], [aria-hidden="true"], svg`).forEach((node) => node.remove());
    return normalizeText(clone.innerText || clone.textContent || '');
  };

  const WA_EMOJI_STICKER_SRC_MARK = 'web.whatsapp.com/emoji/';

  const isWhatsAppEmojiStickerSrc = (src) => String(src || '').includes(WA_EMOJI_STICKER_SRC_MARK);

  const isWhatsAppEmojiStickerImage = (img) => {
    if (!img || img.closest?.(`[${MEDIA_WRAP_ATTR}]`)) return false;
    const src = String(img.currentSrc || img.src || img.getAttribute?.('src') || '');
    return isWhatsAppEmojiStickerSrc(src);
  };

  /** 仅有 WhatsApp 表情贴纸图、无可译文字时，与纯表情文本同等跳过 */
  const messageIsEmojiStickerOnly = (messageItem) => {
    if (!messageItem) return false;
    const imgs = Array.from(messageItem.querySelectorAll?.('img') || []).filter(
      (img) => !img.closest?.(`[${MEDIA_WRAP_ATTR}]`),
    );
    if (!imgs.some(isWhatsAppEmojiStickerImage)) return false;
    const text = getMsgItemText(messageItem);
    if (text && typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(text)) {
      return true;
    }
    if (text) return false;
    return !imgs.some((img) => {
      if (isWhatsAppEmojiStickerImage(img)) return false;
      const src = String(img.currentSrc || img.src || img.getAttribute?.('src') || '');
      if (!/^(data:image|blob:|https?:\/\/)/i.test(src)) return false;
      const rect = img.getBoundingClientRect?.();
      const w = Number(img.naturalWidth || rect?.width || 0);
      const h = Number(img.naturalHeight || rect?.height || 0);
      return w >= 80 && h >= 80;
    });
  };

  /** 纯数字、纯表情、表情贴纸：不自动译文字，也不注入「翻译图片」按钮（与发送侧 shouldSkipTranslateContent 一致） */
  const shouldSkipMsgListByTextContent = (messageItem) => {
    if (messageIsEmojiStickerOnly(messageItem)) return true;
    const text = getMsgItemText(messageItem);
    if (!text) return false;
    return typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(text);
  };

  /** 消息列表统一跳过：特殊消息体（名片等）+ 文本内容规则 */
  const shouldSkipMsgListItem = (messageItem) => {
    if (typeof ctx.shouldSkipMsgListTranslation === 'function' && ctx.shouldSkipMsgListTranslation(messageItem)) {
      return true;
    }
    return shouldSkipMsgListByTextContent(messageItem);
  };

  const removeMsgItemImageTranslateUi = (messageItem) => {
    messageItem?.querySelectorAll?.(`[${MEDIA_WRAP_ATTR}="image"]`).forEach((node) => node.remove());
  };

  const buildMessageKey = (messageItem, toLang) => {
    const id = String(messageItem?.getAttribute?.('data-id') || messageItem?.getAttribute?.('data-testid') || '').trim();
    return `${ctx.getContent_ChatId_CurrentChat?.() || ''}|${id}|${toLang}|${getMsgItemText(messageItem)}`;
  };

  const resolveTextHost = (messageItem) => {
    const textNode = getMessageTextNode(messageItem);
    return (
      textNode?.closest?.('[data-testid="msg-container"]') ||
      textNode?.closest?.('._akbu') ||
      textNode?.parentElement ||
      messageItem?.querySelector?.('[data-testid="msg-container"]') ||
      messageItem
    );
  };

  const findTranslationBlockByKey = (messageItem, messageKey) => {
    if (!messageItem || !messageKey) return null;
    return (
      [...messageItem.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"]`)].find(
        (node) => node.getAttribute(TRANS_KEY_ATTR) === messageKey,
      ) || null
    );
  };

  /** 判断译文块是否为翻译中占位 20260610新增 */
  const isPendingTranslationBlock = (node) => node?.getAttribute?.(TRANS_PENDING_ATTR) === '1';

  /** 移除指定消息的翻译中占位块 20260610新增 */
  const removePendingTranslationBlock = (messageItem, messageKey) => {
    const block = findTranslationBlockByKey(messageItem, messageKey);
    if (isPendingTranslationBlock(block)) block.remove();
  };

  const clearMessageTranslationState = (messageItem) => {
    messageItem?.removeAttribute?.(MSG_TRANS_STATE_ATTR);
    messageItem?.removeAttribute?.(MSG_TRANS_KEY_ATTR);
  };

  const markMessageTranslationState = (messageItem, state, messageKey) => {
    if (!messageItem) return;
    messageItem.setAttribute(MSG_TRANS_STATE_ATTR, state);
    if (messageKey) messageItem.setAttribute(MSG_TRANS_KEY_ATTR, messageKey);
  };

  /** 译文挂在 msg-meta 所在内层 div 的「再外一层」父节点尾部 */
  const resolveTranslationMountHost = (messageItem, host) => {
    const meta =
      host?.querySelector?.('[data-testid="msg-meta"]') ||
      messageItem?.querySelector?.('[data-testid="msg-meta"]');
    const innerParent = meta?.parentElement;
    const outerParent = innerParent?.parentElement;
    if (outerParent && messageItem.contains(outerParent)) return outerParent;
    if (innerParent && messageItem.contains(innerParent)) return innerParent;
    const msgContainer =
      host?.closest?.('[data-testid="msg-container"]') ||
      messageItem.querySelector?.('[data-testid="msg-container"]');
    if (msgContainer && messageItem.contains(msgContainer)) return msgContainer;
    if (host && messageItem.contains(host)) return host;
    return messageItem;
  };

  /** 图片+配文气泡（meta 在气泡内 absolute，译文须挂到气泡外） */
  const getImageWithTextCopyableBubble = (messageItem) => {
    if (!getMsgItemText(messageItem)) return null;
    const copyable = messageItem?.querySelector?.('[data-testid="msg-container"] .copyable-text');
    if (!copyable?.querySelector?.('[data-testid*="image-caption"]')) return null;
    if (!getMsgItemImage(messageItem)) return null;
    return copyable;
  };

  const mountTranslationBlock = (messageItem, host, wrapper) => {
    const copyableBubble = getImageWithTextCopyableBubble(messageItem);
    if (copyableBubble?.parentElement) {
      copyableBubble.parentElement.insertBefore(wrapper, copyableBubble.nextSibling);
      syncImageWithTextMediaOrder(messageItem);
      return;
    }
    const mountHost = resolveTranslationMountHost(messageItem, host);
    mountHost?.appendChild?.(wrapper);
  };

  /** 图片+配文：挂在 copyable-text 气泡外（_amk6 内），顺序：气泡 → 译文 → 翻译图片 */
  const syncImageWithTextMediaOrder = (messageItem) => {
    const copyableBubble = getImageWithTextCopyableBubble(messageItem);
    const host = copyableBubble?.parentElement;
    if (!copyableBubble || !host || !messageItem.contains(host)) return;

    const transBlocks = [...messageItem.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"]`)];
    const imageWrap = messageItem.querySelector(`[${MEDIA_WRAP_ATTR}="image"]`);

    let anchor = copyableBubble;
    for (const block of transBlocks) {
      if (!messageItem.contains(block)) continue;
      if (block.parentElement !== host) block.remove();
      if (block !== anchor.nextSibling) host.insertBefore(block, anchor.nextSibling);
      anchor = block;
    }
    if (imageWrap && messageItem.contains(imageWrap)) {
      if (imageWrap.parentElement !== host) imageWrap.remove();
      if (imageWrap !== anchor.nextSibling) host.insertBefore(imageWrap, anchor.nextSibling);
    }
  };

  const removeTranslationBlock = (messageItem) => {
    messageItem?.querySelectorAll?.(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());
    clearMessageTranslationState(messageItem);
  };

  /** 最后一条消息当前可见时滚到底部，让新消息译文也进入视口 */
  const scheduleScrollToBottomIfLatestVisible = (messageItem) => {
    const items = getConversationMessageItems();
    if (items.length && items[items.length - 1] === messageItem && isMessageItemVisible(messageItem)) {
      ctx.scheduleScrollWhatsAppConversationToBottom?.();
    }
  };

  /** 按原文长度预估翻译中占位高度 */
  const estimatePendingTranslationMinHeight = (sourceText) => {
    const len = normalizeText(sourceText).length;
    const rawLines = Math.min(6, Math.max(1, Math.ceil(len / 32)));
    const lines = rawLines > 1 ? rawLines - 1 : 1; // 翻译中占位少预留一行，避免占位过高
    return 1+ Math.ceil(lines * 12 * 1.42);//return 8 + Math.ceil(lines * 12 * 1.42);#12：译文样式里的字体大小是 12px。#1.42：译文样式里的 line-height: 1.42。//8：补一点额外高度，接近译文块自身的 padding/边距视觉空间。
  };

  /** 插入翻译请求期间的占位译文块 20260610新增  */
  const insertPendingTranslationBlock = (messageItem, host, sourceText, messageKey) => {
    if (findTranslationBlockByKey(messageItem, messageKey)) return;
    messageItem?.querySelectorAll?.(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());

    const direction = getMessageDirection(messageItem);
    const wrapper = document.createElement('div');
    wrapper.setAttribute(TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(TRANS_KEY_ATTR, messageKey);
    wrapper.setAttribute(TRANS_PENDING_ATTR, '1');
    wrapper.style.minHeight = `${estimatePendingTranslationMinHeight(sourceText)}px`;
    wrapper.classList.add(direction === 'incoming' ? '--in' : '--out');

    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${TRANS_PENDING_CLASS} ${direction === 'outgoing' ? TRANS_OUT_CLASS : TRANS_IN_CLASS}`;
    line.textContent = '翻译中...';
    wrapper.appendChild(line);
    mountTranslationBlock(messageItem, host, wrapper);
    scheduleScrollToBottomIfLatestVisible(messageItem);
  };

  const insertTranslationBlock = (messageItem, host, text, messageKey) => {
    const existing = findTranslationBlockByKey(messageItem, messageKey);
    if (existing) {
      const direction = getMessageDirection(messageItem);
      existing.removeAttribute(TRANS_PENDING_ATTR);
      existing.style.minHeight = '';
      const line = existing.querySelector(`.${TRANS_CLASS}`);
      if (line) {
        line.className = `${TRANS_CLASS} ${direction === 'outgoing' ? TRANS_OUT_CLASS : TRANS_IN_CLASS}`;
        line.textContent = text;
      }
      syncImageWithTextMediaOrder(messageItem);
      scheduleScrollToBottomIfLatestVisible(messageItem);
      return;
    }
    messageItem?.querySelectorAll?.(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());

    const direction = getMessageDirection(messageItem);
    const wrapper = document.createElement('div');
    wrapper.setAttribute(TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(TRANS_KEY_ATTR, messageKey);
    wrapper.classList.add(direction === 'incoming' ? '--in' : '--out');
    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${direction === 'outgoing' ? TRANS_OUT_CLASS : TRANS_IN_CLASS}`;
    line.textContent = text;
    wrapper.appendChild(line);
    mountTranslationBlock(messageItem, host, wrapper);
    scheduleScrollToBottomIfLatestVisible(messageItem);
  };

  const insertRetryBlock = (messageItem, host, messageKey, reasonText = '') => {
    const direction = getMessageDirection(messageItem);
    const wrapper = document.createElement('div');
    wrapper.setAttribute(TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(TRANS_KEY_ATTR, messageKey);
    wrapper.classList.add(direction === 'incoming' ? '--in' : '--out');
    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${RETRY_CLASS} ${direction === 'incoming' ? TRANS_IN_CLASS : TRANS_OUT_CLASS}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = RETRY_BTN_CLASS;
    btn.textContent = '翻译';
    btn.title = reasonText ? `${reasonText}，点击重试` : '点击翻译';
    btn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (translationPendingKeys.has(messageKey)) return;
      removeTranslationBlock(messageItem);
      await renderMessageTranslationLine(messageItem, { force: true }).catch(() => {});
    });
    line.appendChild(btn);
    wrapper.appendChild(line);
    mountTranslationBlock(messageItem, host, wrapper);
    scheduleScrollToBottomIfLatestVisible(messageItem);
  };

  const invokeNormalTranslate = async (content) => {
    await fetchTranslateConfigNew();
    return ctx.invokeWithPlatform('controller.translateWorkCtr.normalTranslate', {
      content,
      scene: 'receive',
      ...optionalSessionKeyPayload(),
    });
  };

  const shouldSkipMessageTranslation = (messageItem, messageKey, { force = false } = {}) => {
    if (!messageItem || !messageKey) return true;
    if (force) return false;

    const state = messageItem.getAttribute(MSG_TRANS_STATE_ATTR);
    const markedKey = messageItem.getAttribute(MSG_TRANS_KEY_ATTR);

    if (state === 'pending' && markedKey === messageKey) return true;
    if (state === 'done' && markedKey === messageKey) {
      if (findTranslationBlockByKey(messageItem, messageKey)) return true;
      if (translationResultCache.has(messageKey)) return false;
      return true;
    }
    if (findTranslationBlockByKey(messageItem, messageKey)) return true;
    if (messageItem.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`) && markedKey === messageKey) return true;
    return false;
  };

  const renderMessageTranslationLine = async (messageItem, options = {}) => {
    if (!messageItem || !document.contains(messageItem)) return;

    const sourceText = getMsgItemText(messageItem);
    if (!sourceText) return;
    if (shouldSkipMsgListItem(messageItem)) return;

    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;

    const messageKey = buildMessageKey(messageItem, currentTargetLang);
    const host = resolveTextHost(messageItem);
    if (!host) return;

    if (options.force) removeTranslationBlock(messageItem);

    if (shouldSkipMessageTranslation(messageItem, messageKey, { force: options.force })) {
      if (
        !options.force &&
        messageItem.getAttribute(MSG_TRANS_STATE_ATTR) === 'done' &&
        translationResultCache.has(messageKey) &&
        !findTranslationBlockByKey(messageItem, messageKey)
      ) {
        insertTranslationBlock(messageItem, host, translationResultCache.get(messageKey), messageKey);
      }
      return;
    }

    if (completedTranslationKeys.has(messageKey) && translationResultCache.has(messageKey)) {
      markMessageTranslationState(messageItem, 'done', messageKey);
      insertTranslationBlock(messageItem, host, translationResultCache.get(messageKey), messageKey);
      return;
    }
    if (translationPendingKeys.has(messageKey)) return;

    translationPendingKeys.add(messageKey);
    markMessageTranslationState(messageItem, 'pending', messageKey);
    insertPendingTranslationBlock(messageItem, host, sourceText, messageKey);
    const myEpoch = translateEpoch;
    try {
      const res = await invokeNormalTranslate(sourceText);
      if (myEpoch !== translateEpoch) {
        removePendingTranslationBlock(messageItem, messageKey);
        return;
      }
      if (!document.contains(messageItem)) return;

      const translated = String(res?.data?.translatedContent || '').trim();
      if (!res?.success || !translated) {
        markMessageTranslationState(messageItem, 'fail', messageKey);
        const existingBlock = findTranslationBlockByKey(messageItem, messageKey);
        if (!existingBlock || isPendingTranslationBlock(existingBlock)) {
          existingBlock?.remove?.();
          insertRetryBlock(messageItem, host, messageKey, res?.msg || '翻译失败');
        }
        return;
      }

      const existingBlock = findTranslationBlockByKey(messageItem, messageKey);
      if (existingBlock && !isPendingTranslationBlock(existingBlock)) {
        translationResultCache.set(messageKey, translated);
        completedTranslationKeys.add(messageKey);
        return;
      }

      translationResultCache.set(messageKey, translated);
      completedTranslationKeys.add(messageKey);
      markMessageTranslationState(messageItem, 'done', messageKey);
      insertTranslationBlock(messageItem, host, translated, messageKey);
    } catch (err) {
      markMessageTranslationState(messageItem, 'fail', messageKey);
      const existingBlock = findTranslationBlockByKey(messageItem, messageKey);
      if (document.contains(messageItem) && (!existingBlock || isPendingTranslationBlock(existingBlock))) {
        existingBlock?.remove?.();
        insertRetryBlock(messageItem, host, messageKey, err?.message || '翻译异常');
      }
    } finally {
      translationPendingKeys.delete(messageKey);
      if (messageItem?.getAttribute(MSG_TRANS_STATE_ATTR) === 'pending') {
        clearMessageTranslationState(messageItem);
      }
    }
  };

  const blobToDataUrl = (blob) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('读取媒体数据失败'));
      reader.readAsDataURL(blob);
    });

  const isMsgItemVoice = (messageItem) =>
    !!messageItem?.querySelector?.(
      '[aria-label="Voice message"], [aria-label="语音消息"], [aria-label="Play voice message"], [aria-label="播放语音消息"], [aria-label="Pause voice message"], [aria-label="暂停语音消息"], [data-testid="ptt-status"], [data-testid="ptt-play"], [aria-label="Voice note progress slider"]',
    );

  const getMsgItemImage = (messageItem) => {
    if (isMsgItemVoice(messageItem)) return null;
    if (typeof ctx.shouldSkipMsgListTranslation === 'function' && ctx.shouldSkipMsgListTranslation(messageItem)) {
      return null;
    }
    const imgs = Array.from(messageItem?.querySelectorAll?.('img') || []);
    return imgs.find((img) => {
      if (img.closest(`[${MEDIA_WRAP_ATTR}]`)) return false;
      const src = String(img.currentSrc || img.src || img.getAttribute('src') || '');
      if (isWhatsAppEmojiStickerSrc(src)) return false;
      if (!/^(data:image|blob:|https?:\/\/)/i.test(src)) return false;
      const rect = img.getBoundingClientRect?.();
      const w = Number(img.naturalWidth || rect?.width || 0);
      const h = Number(img.naturalHeight || rect?.height || 0);
      return w >= 80 && h >= 80;
    }) || null;
  };

  const isMsgItemImageWithText = (messageItem) => !!getMsgItemImage(messageItem) && !!getMsgItemText(messageItem);

  const getImageDataUrlForTranslate = async (imageEl) => {
    const src = String(imageEl?.currentSrc || imageEl?.src || imageEl?.getAttribute?.('src') || '').trim();
    if (src.startsWith('data:image/')) return src;
    if (src) {
      try {
        const res = await fetch(src, { credentials: 'include' });
        if (res?.ok) return await blobToDataUrl(await res.blob());
      } catch (_) {}
    }
    const target = imageEl.closest?.('[role="button"]') || imageEl.parentElement || imageEl;
    if (typeof window.html2canvas === 'function' && target) {
      const canvas = await window.html2canvas(target, { useCORS: true, allowTaint: true, backgroundColor: null, scale: 2, logging: false });
      const dataUrl = canvas.toDataURL('image/png', 0.92);
      if (dataUrl && dataUrl.length > 200) return dataUrl;
    }
    const canvas = document.createElement('canvas');
    canvas.width = imageEl.naturalWidth || imageEl.clientWidth;
    canvas.height = imageEl.naturalHeight || imageEl.clientHeight;
    const canvasCtx = canvas.getContext('2d');
    canvasCtx.drawImage(imageEl, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png', 0.92);
  };

  /** 图片消息整块容器（插在图片块下方，避免与图片重叠） */
  const findWhatsAppImageBlock = (messageItem, imageEl) => {
    if (!messageItem || !imageEl) return null;
    const anchor = imageEl.closest('[role="button"]') || imageEl.parentElement || imageEl;
    const msgContainer = messageItem.querySelector('[data-testid="msg-container"]') || messageItem;
    let node = anchor;
    let best = anchor;
    for (let depth = 0; depth < 18 && node && msgContainer.contains(node); depth += 1) {
      const hasImg = !!node.querySelector?.('img');
      const hasSelectableText = !!node.querySelector?.('[data-testid*="selectable-text"]');
      if (hasImg && !hasSelectableText && node !== msgContainer) best = node;
      node = node.parentElement;
    }
    return best;
  };

  const mountWrapperAfterImageUi = (messageItem, imageEl, wrapper) => {
    if (!messageItem || !imageEl || !wrapper) return;
    const block = findWhatsAppImageBlock(messageItem, imageEl);
    const mediaAnchor = imageEl.closest('[role="button"]') || imageEl;
    const width = Math.round(mediaAnchor.getBoundingClientRect?.().width || imageEl.getBoundingClientRect?.().width || 0);
    if (width > 0) wrapper.style.width = `${Math.min(Math.max(width, 140), 300)}px`;
    if (block?.parentElement && messageItem.contains(block.parentElement)) {
      const parent = block.parentElement;
      if (block.nextSibling) parent.insertBefore(wrapper, block.nextSibling);
      else parent.appendChild(wrapper);
      return;
    }
    const parent = mediaAnchor.parentElement;
    if (parent && messageItem.contains(parent)) {
      if (mediaAnchor.nextSibling) parent.insertBefore(wrapper, mediaAnchor.nextSibling);
      else parent.appendChild(wrapper);
      return;
    }
    (messageItem.querySelector('[data-testid="msg-container"]') || messageItem).appendChild(wrapper);
  };

  const ensureMsgItemTranslateImage = (messageItem) => {
    if (!messageItem) return;
    if (shouldSkipMsgListItem(messageItem)) {
      removeMsgItemImageTranslateUi(messageItem);
      return;
    }
    if (isMsgItemVoice(messageItem)) {
      removeMsgItemImageTranslateUi(messageItem);
      return;
    }
    const existingWrap = messageItem?.querySelector?.(`[${MEDIA_WRAP_ATTR}="image"]`);
    if (existingWrap) {
      syncImageWithTextMediaOrder(messageItem);
      return;
    }
    const imageEl = getMsgItemImage(messageItem);
    if (!imageEl) return;

    const direction = getMessageDirection(messageItem);
    const wrapper = document.createElement('div');
    wrapper.className = `${WA_IMAGE_WRAP_CLASS} ${direction === 'outgoing' ? '--out' : '--in'}`;
    wrapper.setAttribute(MEDIA_WRAP_ATTR, 'image');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = WA_IMAGE_BTN_CLASS;
    btn.textContent = WA_IMAGE_BTN_LABEL;
    btn.title = WA_IMAGE_BTN_LABEL;

    const resultLine = document.createElement('div');
    resultLine.className = WA_IMAGE_RESULT_CLASS;
    resultLine.setAttribute(MEDIA_RESULT_ATTR, '1');
    resultLine.style.display = 'none';

    const restoreImageBtn = () => {
      btn.textContent = WA_IMAGE_BTN_LABEL;
      btn.title = WA_IMAGE_BTN_LABEL;
      btn.disabled = false;
    };

    btn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (btn.disabled) return;
      const account = await ctx.fetchAccountInfo();
      if (account && Number(account.imageTranslated) === 0) {
        window.electronAPI?.showNotification?.({ message: '无图片翻译权限，请联系管理员开启', type: 'is-danger', duration: 1500 });
        return;
      }
      btn.disabled = true;
      btn.textContent = WA_MEDIA_BTN_LOADING_LABEL;
      btn.title = WA_MEDIA_BTN_LOADING_LABEL;
      resultLine.style.display = 'none';
      resultLine.textContent = '';
      try {
        const imageData = await getImageDataUrlForTranslate(imageEl);
        const res = await ctx.invokeWithPlatform('controller.translateWorkCtr.translateImage', {
          imageData,
          messageId: String(messageItem.getAttribute?.('data-id') || '').trim(),
          ...optionalSessionKeyPayload(),
        });
        if (!res?.success) throw new Error(res?.msg || '图片翻译失败');
        resultLine.textContent = extractTranslatedText(res?.data) || '图片翻译无返回';
        resultLine.style.display = '';
      } catch (error) {
        resultLine.textContent = error?.message || '图片翻译失败';
        resultLine.style.display = '';
      } finally {
        restoreImageBtn();
      }
    });

    wrapper.appendChild(btn);
    wrapper.appendChild(resultLine);
    if (isMsgItemImageWithText(messageItem)) {
      const mediaAnchor = imageEl.closest('[role="button"]') || imageEl;
      const width = Math.round(mediaAnchor.getBoundingClientRect?.().width || imageEl.getBoundingClientRect?.().width || 0);
      if (width > 0) wrapper.style.width = `${Math.min(Math.max(width, 140), 300)}px`;
      const copyableBubble = getImageWithTextCopyableBubble(messageItem);
      if (copyableBubble?.parentElement) {
        copyableBubble.parentElement.insertBefore(wrapper, copyableBubble.nextSibling);
        syncImageWithTextMediaOrder(messageItem);
      }
    } else {
      mountWrapperAfterImageUi(messageItem, imageEl, wrapper);
    }
  };

  /** 语音气泡整块容器（勿插在 play/ptt 行内，否则会与语音条重叠） */
  const findWhatsAppVoiceBubbleBlock = (messageItem) => {
    if (!messageItem) return null;
    const seed =
      messageItem.querySelector('[data-testid="ptt-status"]') ||
      messageItem.querySelector('[aria-label="Voice note progress slider"]') ||
      messageItem.querySelector('[aria-label="Play voice message"]') ||
      messageItem.querySelector('[aria-label="Voice message"]');
    if (!seed) return null;

    const msgContainer = messageItem.querySelector('[data-testid="msg-container"]') || messageItem;
    let node = seed;
    let best = null;
    for (let depth = 0; depth < 20 && node && msgContainer.contains(node); depth += 1) {
      const hasVoiceUi =
        !!node.querySelector?.('[data-testid="ptt-status"]') ||
        !!node.querySelector?.('[aria-label="Play voice message"]');
      const hasSelectableText = !!node.querySelector?.('[data-testid*="selectable-text"]');
      if (hasVoiceUi && !hasSelectableText && node !== msgContainer) best = node;
      node = node.parentElement;
    }
    return best || seed.closest('div') || seed;
  };

  const mountWrapperAfterVoiceUi = (messageItem, wrapper) => {
    if (!messageItem || !wrapper) return;
    const bubble = findWhatsAppVoiceBubbleBlock(messageItem);
    if (bubble?.parentElement && messageItem.contains(bubble.parentElement)) {
      const width = Math.round(bubble.getBoundingClientRect?.().width || 0);
      if (width > 0) wrapper.style.width = `${Math.min(Math.max(width, 140), 300)}px`;
      const parent = bubble.parentElement;
      if (bubble.nextSibling) parent.insertBefore(wrapper, bubble.nextSibling);
      else parent.appendChild(wrapper);
      return;
    }
    const host = messageItem.querySelector('[data-testid="msg-container"]') || messageItem;
    host.appendChild(wrapper);
  };

  const getVoicePcmPayloadForTranslate = async (messageItem) => {
    if (typeof window.__waVoiceSetTranslateTarget === 'function') {
      window.__waVoiceSetTranslateTarget(messageItem);
    }

    const voiceOpts = { triggerPlay: true, pauseAfterCapture: true, timeoutMs: 8000 };

    if (typeof window.getWAVoicePcmForMessageItem === 'function') {
      const pcm = await window.getWAVoicePcmForMessageItem(messageItem, voiceOpts);
      if (pcm?.pcmBase64) {
        return {
          audioData: pcm.pcmBase64,
          format: 'pcm',
          rate: pcm.targetSampleRate || 16000,
        };
      }
    }

    let blob = null;
    if (typeof window.getWAVoiceBlobForMessageItem === 'function') {
      blob = await window.getWAVoiceBlobForMessageItem(messageItem, voiceOpts);
    } else {
      const audio = messageItem.querySelector('audio');
      const src = String(audio?.currentSrc || audio?.src || '').trim();
      if (src.startsWith('blob:') && window.SCRM_BLOB_MAP?.has(src)) {
        blob = window.SCRM_BLOB_MAP.get(src);
      } else if (src) {
        try {
          const res = await fetch(src, { credentials: 'include' });
          if (res?.ok) blob = await res.blob();
        } catch (_) {}
      }
    }

    if (blob instanceof Blob && blob.size) {
      const pcm = await window.convertWAVoiceBlobToPcm(blob);
      return {
        audioData: pcm.pcmBase64,
        format: 'pcm',
        rate: pcm.targetSampleRate || 16000,
      };
    }

    throw new Error('未找到可读取的语音数据，请先播放该语音后重试');
  };

  const ensureMsgItemTranslateVoice = (messageItem) => {
    if (!isMsgItemVoice(messageItem) || messageItem.querySelector(`[${MEDIA_WRAP_ATTR}="voice"]`)) return;

    const direction = getMessageDirection(messageItem);
    const wrapper = document.createElement('div');
    wrapper.className = `${WA_VOICE_WRAP_CLASS} ${direction === 'outgoing' ? '--out' : '--in'}`;
    wrapper.setAttribute(MEDIA_WRAP_ATTR, 'voice');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = WA_VOICE_BTN_CLASS;
    btn.textContent = WA_VOICE_BTN_LABEL;
    btn.title = WA_VOICE_BTN_LABEL;

    const resultLine = document.createElement('div');
    resultLine.className = WA_VOICE_RESULT_CLASS;
    resultLine.setAttribute(MEDIA_RESULT_ATTR, '1');
    resultLine.style.display = 'none';

    const restoreVoiceBtn = () => {
      btn.textContent = WA_VOICE_BTN_LABEL;
      btn.title = WA_VOICE_BTN_LABEL;
      btn.disabled = false;
    };

    btn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (btn.disabled) return;
      const account = await ctx.fetchAccountInfo();
      if (account && Number(account.voiceTranslated) === 0) {
        window.electronAPI?.showNotification?.({ message: '无语音翻译权限，请联系管理员开启', type: 'is-danger', duration: 1500 });
        return;
      }
      btn.disabled = true;
      btn.textContent = WA_MEDIA_BTN_LOADING_LABEL;
      btn.title = WA_MEDIA_BTN_LOADING_LABEL;
      resultLine.style.display = 'none';
      resultLine.textContent = '';
      try {
        const { audioData, format, rate } = await getVoicePcmPayloadForTranslate(messageItem);
        const res = await ctx.invokeWithPlatform('controller.translateWorkCtr.translateVoice', {
          audioData,
          format,
          rate,
          messageId: String(messageItem.getAttribute?.('data-id') || '').trim(),
          scene: 'receive',
          ...optionalSessionKeyPayload(),
        });
        if (!res?.success) throw new Error(res?.msg || '语音翻译失败');
        const translated = extractTranslatedText(res?.data) || '语音翻译无返回';
        resultLine.textContent = translated;
        resultLine.style.display = '';
      } catch (error) {
        resultLine.textContent = error?.message || '语音翻译失败';
        resultLine.style.display = '';
      } finally {
        restoreVoiceBtn();
      }
    });

    wrapper.appendChild(btn);
    wrapper.appendChild(resultLine);
    mountWrapperAfterVoiceUi(messageItem, wrapper);
  };

  const renderTranslationUiForMessages = async ({ force = false } = {}) => {
    ensureStyle();
    if (!langHydratePromise) langHydratePromise = hydrateTargetLangFromConfig().catch(() => currentTargetLang);
    await langHydratePromise;
    const items = getConversationMessageItems();
    for (const item of items) {
      if (shouldSkipMsgListItem(item)) {
        removeTranslationBlock(item);
        removeMsgItemImageTranslateUi(item);
        continue;
      }
      if (isMsgItemVoice(item)) {
        removeMsgItemImageTranslateUi(item);
        ensureMsgItemTranslateVoice(item);
      } else {
        ensureMsgItemTranslateImage(item);
        ensureMsgItemTranslateVoice(item);
      }
      await renderMessageTranslationLine(item, { force }).catch(() => {});
      syncImageWithTextMediaOrder(item);
    }
  };

  const isInjectionDomNode = (node) => {
    if (!node) return false;
    if (node.nodeType === Node.TEXT_NODE) {
      return !!node.parentElement?.closest?.(`[${TRANS_BLOCK_ATTR}="1"], [${MEDIA_WRAP_ATTR}]`);
    }
    if (!(node instanceof Element)) return false;
    if (node.hasAttribute?.(TRANS_BLOCK_ATTR) || node.hasAttribute?.(MEDIA_WRAP_ATTR)) return true;
    if (node.id === STYLE_ID) return true;
    return !!(
      node.classList?.contains(TRANS_CLASS) ||
      node.classList?.contains(WA_IMAGE_WRAP_CLASS) ||
      node.classList?.contains(WA_VOICE_WRAP_CLASS) ||
      node.querySelector?.(`[${TRANS_BLOCK_ATTR}="1"], [${MEDIA_WRAP_ATTR}]`)
    );
  };

  /** 是否为译文/媒体翻译 UI 注入引起的 DOM 变更（此类变更不应再次触发翻译扫描） */
  const isTranslationInjectionMutation = (mutation) => {
    if (mutation.type === 'attributes') {
      const attr = mutation.attributeName;
      if (attr === MSG_TRANS_STATE_ATTR || attr === MSG_TRANS_KEY_ATTR) return true;
    }
    const changedNodes = [...mutation.addedNodes, ...mutation.removedNodes];
    if (changedNodes.length > 0) return changedNodes.every(isInjectionDomNode);
    const targetEl = mutation.target instanceof Element ? mutation.target : mutation.target?.parentElement;
    if (!targetEl) return false;
    if (targetEl.closest?.(`[${TRANS_BLOCK_ATTR}="1"]`)) return true;
    if (targetEl.closest?.(`[${MEDIA_WRAP_ATTR}]`)) return true;
    return targetEl.id === STYLE_ID;
  };

  const setupMessageTranslationUi = () => {
    ensureStyle();
    let scheduled = false;
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      //这是消息列表翻译最常用的防抖延时。DOM 变化后不会立刻翻译，而是等 200ms 再批量执行 renderTranslationUiForMessages()：
      window.setTimeout(() => {
        scheduled = false;
        renderTranslationUiForMessages().catch(() => {});
      }, 200);
    };
    const bindObserver = () => {
      const main = ctx.getElement_ChatMain?.();
      if (!main) {
        window.setTimeout(bindObserver, 2000);
        return;
      }
      const observer = new MutationObserver((mutations) => {
        let shouldSchedule = false;
        for (const mutation of mutations) {
          if (isTranslationInjectionMutation(mutation)) continue;
          shouldSchedule = true;
          break;
        }
        if (shouldSchedule) schedule();
      });
      observer.observe(main, { childList: true, subtree: true, characterData: true });
      schedule();
    };
    bindObserver();
    ctx.addEventListenerOnRouteChange?.(() => {
      translateEpoch += 1;
      langHydratePromise = hydrateTargetLangFromConfig().catch(() => currentTargetLang);
      //切换聊天后延迟强制重跑翻译
      window.setTimeout(() => renderTranslationUiForMessages({ force: true }).catch(() => {}), 200);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') schedule();
    });
  };

  const historyTypeFromMessageItem = (messageItem) => (getMessageDirection(messageItem) === 'outgoing' ? 'assistant' : 'user');
  ctx.getLatestConversationMessageTexts = (n, options = {}) => {
    const count = Math.max(0, Math.min(50, Math.floor(Number(n) || 0)));
    if (!count) return [];
    const { filterPureNumber = false, filterPureEmoji = false } = options;
    const picked = [];
    const items = getConversationMessageItems();
    for (let i = items.length - 1; i >= 0 && picked.length < count; i--) {
      const content = getMsgItemText(items[i]);
      if (!content) continue;
      if (filterPureNumber && ctx.isPureNumberText?.(content)) continue;
      if (filterPureEmoji && ctx.isPureEmojiText?.(content)) continue;
      picked.push({ type: historyTypeFromMessageItem(items[i]), content });
    }
    return picked.reverse();
  };

  ctx.setupMessageTranslationUi = setupMessageTranslationUi;
  ctx.renderWhatsAppTranslationUiForMessages = renderTranslationUiForMessages;
})();
