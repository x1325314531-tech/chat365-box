/**
 * Telegram 消息列表翻译：文字自动翻译、图片/语音手动翻译。
 */
(() => {
  const ctx = window.__chat365_telegram_ctx;
  if (!ctx?.ipc) return;
  if (window._state_telegram_?.msgListTranslateBound) return;
  (window._state_telegram_ = window._state_telegram_ || {}).msgListTranslateBound = true;

  const TRANS_BLOCK_ATTR = 'data-chat365-telegram-msg-trans-block';
  const TRANS_KEY_ATTR = 'data-chat365-telegram-msg-trans-key';
  const TRANS_ROW_ATTR = 'data-chat365-telegram-msg-trans-row';
  const TRANS_ROW_CLASS = '__chat365_tg_trans_row__';
  const TRANS_DOC_GROUP_CLASS = '__chat365_tg_trans_doc_group__';
  const WRAPPER_DOC_GROUP_ATTR = 'data-chat365-telegram-doc-group-trans';
  const TRANS_FLEX_BREAK_ATTR = 'data-chat365-telegram-msg-trans-flex-break';
  const TRANS_FLEX_BREAK_CLASS = '__chat365_tg_trans_flex_break__';
  const MEDIA_WRAP_ATTR = 'data-chat365-telegram-media-trans-wrap';
  const TRANS_CLASS = '__chat365_telegram_msg_translate__';
  const RETRY_CLASS = '__chat365_telegram_msg_translate_retry__';
  const RETRY_BTN_CLASS = '__chat365_tg_translate_retry_btn__';
  const IMG_WRAP_CLASS = '__chat365_tg_image_wrap__';
  const IMG_ROW_CLASS = '__chat365_tg_image_row__';
  const IMG_BTN_CLASS = '__chat365_tg_image_btn__';
  const IMG_RESULT_CLASS = '__chat365_tg_image_result__';
  const VOICE_WRAP_CLASS = '__chat365_tg_voice_wrap__';
  const VOICE_ROW_CLASS = '__chat365_tg_voice_row__';
  const VOICE_BTN_CLASS = '__chat365_tg_voice_btn__';
  const VOICE_RESULT_CLASS = '__chat365_tg_voice_result__';
  const MEDIA_OUT_CLASS = '--out';
  const MEDIA_IN_CLASS = '--in';
  const STYLE_ID = '__chat365_telegram_msg_style__';
  const TRANS_RESULT_BG_INCOMING = 'rgba(255,255,255)';
  const TRANS_RESULT_BG_OUTGOING = 'rgba(255,255,255)';
  const TRANS_RESULT_COLOR_INCOMING = 'rgb(79, 174, 78)';
  const TRANS_RESULT_COLOR_OUTGOING = 'rgb(79, 174, 78)';
  const TRANS_RESULT_TEXT = `
    font-size:13px;
    line-height:1.45;
    white-space:pre-wrap;
    word-break:break-word;
  `;
  const TRANS_DIVIDER = '1px dashed rgba(0,0,0,.35)';
  const TRANS_DIVIDER_OUT = 'rgba(0,0,0,.26)';

  const translationResultCache = new Map();
  const completedKeys = new Set();
  const pendingKeys = new Set();
  let translateConfigNewCache = null;
  let translateConfigNewCacheSessionKey = '';
  let currentTargetLang = 'zh';
  let lastToLang = '';
  let translateEpoch = 0;

  const getSessionKey = () => String(ctx.buildTelegramTranslateSessionKey?.() || '').trim();
  const optionalSessionKeyPayload = () => {
    const sessionKey = getSessionKey();
    return sessionKey ? { sessionKey } : {};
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
      return null;
    }
  };

  const isReceiveAutoTranslateEnabled = (cfg) => {
    const raw = cfg?.receiveSettings?.rec_auto_translate;
    return raw === true || String(raw).toLowerCase() === 'true';
  };

  const hydrateTargetLangFromConfig = async () => {
    const cfg = await fetchTranslateConfigNew({ force: true });
    const toLang = String(cfg?.receiveSettings?.rec_LanguageTarget || 'zh').trim() || 'zh';
    currentTargetLang = toLang;
    return toLang;
  };

  const getConversationMessageItems = () => ctx.getTelegramConversationMessageItems?.() || [];

  const getMessageDirection = (item) => (ctx.isMsgItemOutgoing?.(item) ? 'outgoing' : 'incoming');

  const buildMessageKey = (item, toLang) => {
    const id = String(item?.getAttribute?.('data-message-id') || '').trim();
    const source = ctx.getMsgItemText?.(item) || '';
    return `${ctx.getContent_ChatId_CurrentChat?.() || ''}|${id}|${toLang}|${source}`;
  };

  /** 译文展示后，若对应该会话底部最后一条消息且在视口内可见，则滚到底部以便看到译文。 */
  const isMessageItemVisible = (messageItem) => {
    if (!messageItem?.isConnected || typeof messageItem.getBoundingClientRect !== 'function') return false;
    const rect = messageItem.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return false;
    const style = window.getComputedStyle?.(messageItem);
    if (style && (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)) {
      return false;
    }
    const scrollEl =
      document.querySelector('#MiddleColumn .Transition.MessageList.custom-scroll') ||
      document.querySelector('.Transition.MessageList.custom-scroll');
    if (scrollEl) {
      const scrollRect = scrollEl.getBoundingClientRect();
      return rect.bottom > scrollRect.top && rect.top < scrollRect.bottom;
    }
    return rect.bottom > 0 && rect.top < window.innerHeight;
  };

  const scheduleScrollIfLatestMessageTranslated = (messageItem) => {
    const items = getConversationMessageItems();
    if (!items.length || items[items.length - 1] !== messageItem) return;
    if (!isMessageItemVisible(messageItem)) return;
    ctx.scheduleScrollTelegramConversationToBottom?.(100);
  };

  const ensureStyle = () => {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = `
      .message-content > .${TRANS_CLASS}{
        display:block;
        clear:both;
        width:100%;
        max-width:100%;
        box-sizing:border-box;
        margin:8px 0 0;
        padding-top:10px;
        border-top:${TRANS_DIVIDER};
        border-radius:0;
        background:transparent!important;
        flex:0 0 100%;
        align-self:stretch;
        ${TRANS_RESULT_TEXT}
        color:${TRANS_RESULT_COLOR_INCOMING};
        text-align:left;
      }
      .Message.own .message-content > .${TRANS_CLASS}{
        color:${TRANS_RESULT_COLOR_OUTGOING};
        border-top-color:${TRANS_DIVIDER_OUT};
        text-align:right;
      }
      .message-content-wrapper > .${IMG_WRAP_CLASS},
      .message-content-wrapper > .${VOICE_WRAP_CLASS}{
        display:flex;
        flex-direction:column;
        align-items:stretch;
        gap:6px;
        margin:6px 0 0;
        padding:0;
        border:0;
        border-radius:0;
        clear:both;
        box-sizing:border-box;
        pointer-events:auto;
        width:fit-content;
        max-width:100%;
        min-width:0;
        flex:0 0 auto;
      }
      .message-content-wrapper > .${IMG_WRAP_CLASS}.${MEDIA_OUT_CLASS},
      .message-content-wrapper > .${VOICE_WRAP_CLASS}.${MEDIA_OUT_CLASS}{
        margin-left:auto;
        margin-right:0;
        align-items:flex-end;
      }
      .message-content-wrapper > .${IMG_WRAP_CLASS}.${MEDIA_IN_CLASS},
      .message-content-wrapper > .${VOICE_WRAP_CLASS}.${MEDIA_IN_CLASS}{
        margin-right:auto;
        margin-left:0;
        align-items:flex-start;
      }
      .${IMG_ROW_CLASS}{
        display:flex;
        width:100%;
        justify-content:flex-start;
      }
      .${VOICE_ROW_CLASS}{
        display:flex;
        width:100%;
        justify-content:flex-start;
      }
      .message-content-wrapper > .${IMG_WRAP_CLASS}.${MEDIA_OUT_CLASS} .${IMG_ROW_CLASS},
      .message-content-wrapper > .${VOICE_WRAP_CLASS}.${MEDIA_OUT_CLASS} .${VOICE_ROW_CLASS}{
        justify-content:flex-end;
      }
      .${IMG_BTN_CLASS},.${VOICE_BTN_CLASS}{
        border:0;
        cursor:pointer;
        border-radius:999px;
        padding:6px 14px;
        font-size:12px;
        font-weight:600;
        color:#fff;
        background:#3390ec;
        white-space:nowrap;
        flex:0 0 auto;
      }
      .${IMG_RESULT_CLASS}{
        display:block;
        box-sizing:border-box;
        width:100%;
        min-width:0;
        flex:0 0 auto;
        margin:0;
        padding:0;
        border:0;
        border-radius:0;
        background:transparent!important;
        ${TRANS_RESULT_TEXT}
        color:${TRANS_RESULT_COLOR_INCOMING};
        text-align:left;
      }
      .message-content-wrapper > .${IMG_WRAP_CLASS} .${IMG_RESULT_CLASS},
      .message-content-wrapper > .${VOICE_WRAP_CLASS} .${VOICE_RESULT_CLASS}{
        padding:8px 11px;
        border:1px solid rgba(0,0,0,.08);
        border-radius:12px;
        background:${TRANS_RESULT_BG_INCOMING}!important;
      }
      .message-content-wrapper > .${IMG_WRAP_CLASS}.${MEDIA_OUT_CLASS} .${IMG_RESULT_CLASS},
      .message-content-wrapper > .${VOICE_WRAP_CLASS}.${MEDIA_OUT_CLASS} .${VOICE_RESULT_CLASS}{
        background:${TRANS_RESULT_BG_OUTGOING}!important;
        border-color:rgba(0,0,0,.06);
        color:${TRANS_RESULT_COLOR_OUTGOING};
        text-align:right;
      }
      .${VOICE_RESULT_CLASS}{
        display:block;
        box-sizing:border-box;
        width:100%;
        max-width:100%;
        min-width:0;
        flex:0 0 auto;
        margin:0;
        padding:0;
        border:0;
        border-radius:0;
        background:transparent!important;
        ${TRANS_RESULT_TEXT}
        color:${TRANS_RESULT_COLOR_INCOMING};
        text-align:left;
      }
      .message-content > .${TRANS_CLASS}.${RETRY_CLASS}{
        pointer-events:auto;
        background:transparent!important;
        padding:8px 11px 6px;
        display:flex;
        width:100%;
        clear:both;
        border-radius:0;
      }
      .${RETRY_BTN_CLASS}{border:0;cursor:pointer;border-radius:999px;padding:6px 14px;font-size:12px;font-weight:600;color:#fff;background:#3390ec;white-space:nowrap}
    `;
  };

  const removeTranslationBlock = (item) => {
    item?.querySelectorAll?.(`[${TRANS_BLOCK_ATTR}="1"], [${MEDIA_WRAP_ATTR}]`).forEach((node) => {
      const shell = getTranslationRowShell(node);
      (shell || node).remove();
    });
    item?.querySelectorAll?.(`[${TRANS_ROW_ATTR}="1"], [${TRANS_FLEX_BREAK_ATTR}="1"]`).forEach((node) => node.remove());
    clearDocumentGroupWrapperLayout(item?.querySelector('.message-content-wrapper'));
  };

  const getMessageContentEl = (messageItem) =>
    messageItem?.querySelector('.message-content-wrapper > .message-content') ||
    messageItem?.querySelector('.message-content') ||
    null;

  const getMessageContentWrapper = (messageItem) =>
    messageItem?.querySelector('.message-content-wrapper') || getMessageContentEl(messageItem)?.parentElement || null;

  const insertNodeAfter = (node, newNode) => {
    if (!node?.parentElement || !newNode) return false;
    if (node.nextSibling) node.parentElement.insertBefore(newNode, node.nextSibling);
    else node.parentElement.appendChild(newNode);
    return true;
  };

  const getTranslationRowShell = (block) => {
    const parent = block?.parentElement;
    if (parent?.getAttribute?.(TRANS_ROW_ATTR) === '1') return parent;
    return null;
  };

  const clearDocumentGroupWrapperLayout = (contentWrapper) => {
    if (!contentWrapper?.hasAttribute?.(WRAPPER_DOC_GROUP_ATTR)) return;
    contentWrapper.removeAttribute(WRAPPER_DOC_GROUP_ATTR);
    contentWrapper.style.flexWrap = '';
  };

  const unwrapTranslationFromShell = (node) => {
    const shell = getTranslationRowShell(node);
    if (!shell) return node;
    shell.removeChild(node);
    shell.remove();
    return node;
  };

  const clearDocumentGroupTranslationLayout = (node) => {
    node?.classList?.remove(TRANS_DOC_GROUP_CLASS);
  };

  const resetTextTranslationNodeLayout = (node) => {
    if (!node?.style) return;
    node.style.flex = '';
    node.style.flexBasis = '';
    node.style.flexShrink = '';
    node.style.width = '';
    node.style.maxWidth = '';
    node.style.minWidth = '';
    node.style.alignSelf = '';
    node.style.boxSizing = '';
    node.style.display = '';
    node.style.clear = '';
    node.style.marginLeft = '';
    node.style.marginRight = '';
    node.style.marginTop = '';
  };

  const isMediaTranslateWrapperCorrectlyMounted = (item, wrapper) => {
    const messageContent = getMessageContentEl(item);
    const contentWrapper = getMessageContentWrapper(item);
    if (!messageContent || !contentWrapper || !wrapper) return false;
    return wrapper.parentElement === contentWrapper && messageContent.nextSibling === wrapper;
  };

  /** 图片/语音翻译按钮挂在气泡外独立一行（避免与绝对定位的 MessageMeta 重叠）。 */
  const mountMediaTranslateWrapperOutsideBubble = (messageItem, anchorEl, wrapper) => {
    const messageContent = getMessageContentEl(messageItem);
    const contentWrapper = getMessageContentWrapper(messageItem);
    if (!contentWrapper || !wrapper) return false;

    resetMediaTranslateWrapperLayout(wrapper);
    unwrapTranslationFromShell(wrapper);
    clearDocumentGroupTranslationLayout(wrapper);

    if (wrapper.parentElement && wrapper.parentElement !== contentWrapper) {
      wrapper.remove();
    }

    const measured = Math.round(
      anchorEl?.getBoundingClientRect?.().width ||
        messageContent?.getBoundingClientRect?.().width ||
        0,
    );
    if (measured > 0) {
      wrapper.style.maxWidth = `${measured}px`;
    }

    if (messageContent && contentWrapper.contains(messageContent)) {
      if (wrapper.parentElement !== contentWrapper || messageContent.nextSibling !== wrapper) {
        insertNodeAfter(messageContent, wrapper);
      }
      return true;
    }

    contentWrapper.appendChild(wrapper);
    return true;
  };

  /** 文字译文挂在气泡内（.content-inner 之后）。 */
  const mountNodeInsideMessageBubble = (item, node) => {
    const messageContent = getMessageContentEl(item);
    if (!messageContent || !item.contains(messageContent) || !node) return false;

    unwrapTranslationFromShell(node);
    clearDocumentGroupTranslationLayout(node);
    resetTextTranslationNodeLayout(node);

    const contentInner = messageContent.querySelector(':scope > .content-inner');
    const tailAnchor =
      messageContent.querySelector(':scope > .message-action-buttons-container') ||
      messageContent.querySelector(':scope > .quick-reaction');

    if (tailAnchor?.parentElement === messageContent) {
      if (node.parentElement !== messageContent || node.nextSibling !== tailAnchor) {
        messageContent.insertBefore(node, tailAnchor);
      }
      return true;
    }

    if (contentInner) {
      if (node.parentElement !== messageContent || node.previousSibling !== contentInner) {
        insertNodeAfter(contentInner, node);
      }
      return true;
    }

    if (node.parentElement !== messageContent || node !== messageContent.lastElementChild) {
      messageContent.appendChild(node);
    }
    return true;
  };

  const isTranslationInsideMessageBubble = (item, node) => {
    const messageContent = getMessageContentEl(item);
    if (!messageContent || !node || !messageContent.contains(node)) return false;
    if (node.parentElement !== messageContent) return false;
    if (node.closest('.content-inner')) return false;
    return true;
  };

  const appendTextTranslationHost = (item, node) => {
    resetTextTranslationNodeLayout(node);
    if (!mountNodeInsideMessageBubble(item, node)) {
      item?.appendChild(node);
    }
  };

  const repositionTextTranslationBlock = (item) => {
    const block = item?.querySelector?.(`[${TRANS_BLOCK_ATTR}="1"]`);
    if (!block) return;
    if (!isTranslationInsideMessageBubble(item, block)) {
      mountNodeInsideMessageBubble(item, block);
    }
  };

  const insertTranslationBlock = (item, text, messageKey) => {
    removeTranslationBlock(item);
    const wrapper = document.createElement('div');
    wrapper.className = TRANS_CLASS;
    wrapper.setAttribute(TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(TRANS_KEY_ATTR, messageKey);
    wrapper.textContent = text;
    appendTextTranslationHost(item, wrapper);
    scheduleScrollIfLatestMessageTranslated(item);
  };

  const insertRetryBlock = (item, messageKey, reasonText = '') => {
    removeTranslationBlock(item);
    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${RETRY_CLASS}`;
    line.setAttribute(TRANS_BLOCK_ATTR, '1');
    line.setAttribute(TRANS_KEY_ATTR, messageKey);
    line.style.justifyContent = getMessageDirection(item) === 'outgoing' ? 'flex-end' : 'flex-start';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = RETRY_BTN_CLASS;
    btn.textContent = '重试';
    btn.title = reasonText ? `${reasonText}，点击重试` : '点击重试';
    btn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (pendingKeys.has(messageKey)) return;
      removeTranslationBlock(item);
      await renderMessageTranslationLine(item, { force: true }).catch(() => {});
    });
    line.appendChild(btn);
    appendTextTranslationHost(item, line);
  };

  const renderMessageTranslationLine = async (item, options = {}) => {
    if (!item || !document.contains(item)) return;
    if (options.force) removeTranslationBlock(item);
    if (!options.force && item.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) {
      repositionTextTranslationBlock(item);
      return;
    }
    const sourceText = ctx.getMsgItemText?.(item) || '';
    if (!sourceText || ctx.shouldSkipTranslateContent?.(sourceText)) return;

    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;
    currentTargetLang = String(cfg?.receiveSettings?.rec_LanguageTarget || 'zh').trim();

    const messageKey = buildMessageKey(item, currentTargetLang);
    if (completedKeys.has(messageKey) && translationResultCache.has(messageKey)) {
      insertTranslationBlock(item, translationResultCache.get(messageKey), messageKey);
      repositionTextTranslationBlock(item);
      return;
    }
    if (pendingKeys.has(messageKey)) return;
    pendingKeys.add(messageKey);
    const myEpoch = translateEpoch;
    try {
      const res = await ctx.invokeWithPlatform('controller.translateWorkCtr.normalTranslate', {
        content: sourceText,
        scene: 'receive',
        ...optionalSessionKeyPayload(),
      });
      if (myEpoch !== translateEpoch) return;
      const translated = String(res?.data?.translatedContent || '').trim();
      if (!res?.success || !translated) {
        if (!document.contains(item) || item.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;
        insertRetryBlock(item, messageKey, res?.msg || '翻译失败');
        return;
      }
      if (!document.contains(item)) return;
      const existingBlock = item.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`);
      if (existingBlock && !existingBlock.classList.contains(RETRY_CLASS)) return;
      translationResultCache.set(messageKey, translated);
      completedKeys.add(messageKey);
      insertTranslationBlock(item, translated, messageKey);
      repositionTextTranslationBlock(item);
    } catch (err) {
      if (!document.contains(item) || item.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;
      insertRetryBlock(item, messageKey, err?.message || '翻译异常');
    } finally {
      pendingKeys.delete(messageKey);
    }
  };

  const blobToDataUrl = (blob) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });

  const hasStandalonePhotoMedia = (item) => {
    if (!item) return false;
    return !!(
      item.querySelector('.message-content.media:not(.text) img') ||
      item.querySelector('.message-content.no-text.media img')
    );
  };

  const shouldSkipImageTranslateUi = (item) => {
    if (!item) return true;
    const hasTextTranslation = !!item.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`);
    if (!hasTextTranslation) return false;
    return !hasStandalonePhotoMedia(item);
  };

  const resetMediaTranslateWrapperLayout = (wrapper) => {
    if (!wrapper?.style) return;
    wrapper.style.width = '';
    wrapper.style.maxWidth = '';
    wrapper.style.minWidth = '';
    wrapper.style.flexShrink = '';
    wrapper.style.flexBasis = '';
    wrapper.style.boxSizing = '';
    wrapper.style.alignSelf = '';
    wrapper.style.marginLeft = '';
    wrapper.style.marginRight = '';
    wrapper.style.marginTop = '';
  };

  /** 图片/语音翻译控件挂在气泡下方独立一行。 */
  const mountMediaTranslateWrapper = (messageItem, anchorEl, wrapper, kind = 'image') => {
    if (!messageItem || !wrapper) return;
    if (!mountMediaTranslateWrapperOutsideBubble(messageItem, anchorEl, wrapper)) {
      messageItem?.appendChild(wrapper);
    }
  };

  const repositionMediaTranslateWrapper = (messageItem, anchorEl, wrapper, kind) => {
    if (!messageItem || !wrapper) return;
    if (!isMediaTranslateWrapperCorrectlyMounted(messageItem, wrapper)) {
      mountMediaTranslateWrapper(messageItem, anchorEl, wrapper, kind);
    }
  };

  const ensureImageTranslateUi = async (item) => {
    if (!item) return;
    if (shouldSkipImageTranslateUi(item)) {
      item.querySelector(`[${MEDIA_WRAP_ATTR}="image"]`)?.remove();
      return;
    }
    if (item.querySelector(`[${MEDIA_WRAP_ATTR}="image"]`)) {
      const existing = item.querySelector(`[${MEDIA_WRAP_ATTR}="image"]`);
      const imageEl = ctx.getMsgItemImageEl?.(item);
      if (existing && imageEl) repositionMediaTranslateWrapper(item, imageEl, existing, 'image');
      return;
    }
    const imageEl = ctx.getMsgItemImageEl?.(item);
    if (!imageEl) return;
    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;

    const wrapper = document.createElement('div');
    wrapper.className = `${IMG_WRAP_CLASS} ${getMessageDirection(item) === 'outgoing' ? MEDIA_OUT_CLASS : MEDIA_IN_CLASS}`;
    wrapper.setAttribute(MEDIA_WRAP_ATTR, 'image');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = IMG_BTN_CLASS;
    btn.textContent = '翻译图片';
    const result = document.createElement('div');
    result.className = IMG_RESULT_CLASS;
    result.style.display = 'none';
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      const account = await ctx.fetchAccountInfo?.();
      if (account && Number(account.imageTranslated) === 0) {
        window.electronAPI?.showNotification?.({ message: '无图片翻译权限', type: 'is-danger', duration: 1500 });
        return;
      }
      btn.disabled = true;
      btn.textContent = '翻译中...';
      result.style.display = 'none';
      try {
        const src = String(imageEl.currentSrc || imageEl.src || '');
        if (!isTrustedTelegramImageSrc(src)) {
          throw new Error('unsupported image source');
        }
        let dataUrl = src.startsWith('data:image/') ? src : '';
        if (!dataUrl && src) {
          const res = await fetch(src, { credentials: 'include' });
          if (res.ok) dataUrl = await blobToDataUrl(await res.blob());
        }
        const tr = await ctx.invokeWithPlatform('controller.translateWorkCtr.translateImage', {
          imageData: dataUrl,
          ...optionalSessionKeyPayload(),
        });
        const text = String(tr?.data?.translatedContent || tr?.data?.content || tr?.data?.text || '').trim();
        if (tr?.success && text) {
          result.textContent = text;
          result.style.display = 'block';
          btn.style.display = 'none';
        } else {
          btn.style.display = '';
          btn.textContent = '重试';
          window.electronAPI?.showNotification?.({ message: tr?.msg || '图片翻译失败', type: 'is-danger', duration: 1500 });
        }
      } catch (e) {
        btn.style.display = '';
        btn.textContent = '重试';
        window.electronAPI?.showNotification?.({ message: e?.message || '图片翻译异常', type: 'is-danger', duration: 1500 });
      } finally {
        btn.disabled = false;
      }
    });
    const btnRow = document.createElement('div');
    btnRow.className = IMG_ROW_CLASS;
    btnRow.appendChild(btn);
    wrapper.append(btnRow, result);
    mountMediaTranslateWrapper(item, imageEl, wrapper, 'image');
  };

  const ensureVoiceTranslateUi = async (item) => {
    if (!item || !ctx.isMsgItemVoice?.(item)) return;
    if (item.querySelector(`[${MEDIA_WRAP_ATTR}="voice"]`)) {
      const existing = item.querySelector(`[${MEDIA_WRAP_ATTR}="voice"]`);
      const voiceEl = item.querySelector('.message-content.voice');
      if (existing && voiceEl) repositionMediaTranslateWrapper(item, voiceEl, existing, 'voice');
      return;
    }
    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;

    const getVoicePcmPayloadForTranslate = async (messageItem) => {
      if (typeof window.__telegramVoiceSetTranslateTarget === 'function') {
        window.__telegramVoiceSetTranslateTarget(messageItem);
      }
      const voiceOpts = { triggerPlay: true, pauseAfterCapture: true, timeoutMs: 15000 };

      if (typeof window.getTelegramVoicePcmForMessageItem !== 'function') {
        throw new Error('语音采集模块未就绪');
      }
      const pcm = await window.getTelegramVoicePcmForMessageItem(messageItem, voiceOpts);
      if (!pcm?.pcmBase64) {
        throw new Error('未找到可读取的语音数据，请先播放该语音后重试');
      }
      return {
        audioData: pcm.pcmBase64,
        format: 'pcm',
        rate: pcm.targetSampleRate || 16000,
      };
    };

    const wrapper = document.createElement('div');
    wrapper.className = `${VOICE_WRAP_CLASS} ${getMessageDirection(item) === 'outgoing' ? MEDIA_OUT_CLASS : MEDIA_IN_CLASS}`;
    wrapper.setAttribute(MEDIA_WRAP_ATTR, 'voice');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = VOICE_BTN_CLASS;
    btn.textContent = '翻译语音';
    const result = document.createElement('div');
    result.className = VOICE_RESULT_CLASS;
    result.style.display = 'none';
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      const account = await ctx.fetchAccountInfo?.();
      if (account && Number(account.voiceTranslated) === 0) {
        window.electronAPI?.showNotification?.({ message: '无语音翻译权限', type: 'is-danger', duration: 1500 });
        return;
      }
      btn.disabled = true;
      btn.textContent = '翻译中...';
      result.style.display = 'none';
      try {
        const { audioData, format, rate } = await getVoicePcmPayloadForTranslate(item);
        const tr = await ctx.invokeWithPlatform('controller.translateWorkCtr.translateVoice', {
          audioData,
          format,
          rate,
          ...optionalSessionKeyPayload(),
        });
        const text = String(tr?.data?.translatedContent || tr?.data?.content || tr?.data?.text || '').trim();
        if (tr?.success && text) {
          result.textContent = text;
          result.style.display = 'block';
          btn.style.display = 'none';
          window.closeTelegramVoicePlayer?.();
        } else {
          btn.style.display = '';
          btn.textContent = '重试';
          window.electronAPI?.showNotification?.({ message: tr?.msg || '语音翻译失败', type: 'is-danger', duration: 1500 });
        }
      } catch (e) {
        btn.style.display = '';
        btn.textContent = '重试';
        window.electronAPI?.showNotification?.({ message: e?.message || '语音翻译异常', type: 'is-danger', duration: 1500 });
      } finally {
        btn.disabled = false;
        window.stopTelegramVoicePlaybackInItem?.(item);
      }
    });
    const btnRow = document.createElement('div');
    btnRow.className = VOICE_ROW_CLASS;
    btnRow.appendChild(btn);
    wrapper.append(btnRow, result);
    const voiceEl = item.querySelector('.message-content.voice');
    mountMediaTranslateWrapper(item, voiceEl, wrapper, 'voice');
  };

  const renderTranslationUiForMessages = () => {
    ensureStyle();
    const runForItem = async (item) => {
      await renderMessageTranslationLine(item).catch(() => {});
      await ensureImageTranslateUi(item).catch(() => {});
      await ensureVoiceTranslateUi(item).catch(() => {});
    };
    getConversationMessageItems().forEach((item) => {
      runForItem(item).catch(() => {});
    });
  };

  const isTrustedTelegramImageSrc = (src) => {
    const u = String(src || '').trim();
    if (!u) return false;
    if (u.startsWith('data:image/') || u.startsWith('blob:')) return true;
    try {
      const host = new URL(u, window.location.origin).hostname;
      return host === 'web.telegram.org' || host.endsWith('.telegram.org') || host.endsWith('.telesco.pe');
    } catch (_) {
      return false;
    }
  };

  const clearRenderedTranslations = () => {
    document.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"], [${MEDIA_WRAP_ATTR}]`).forEach((n) => {
      const shell = getTranslationRowShell(n);
      (shell || n).remove();
    });
    document.querySelectorAll(`[${TRANS_ROW_ATTR}="1"], [${TRANS_FLEX_BREAK_ATTR}="1"]`).forEach((n) => n.remove());
    document.querySelectorAll(`[${WRAPPER_DOC_GROUP_ATTR}]`).forEach((w) => clearDocumentGroupWrapperLayout(w));
    completedKeys.clear();
    translationResultCache.clear();
    pendingKeys.clear();
    translateEpoch += 1;
  };

  const setupMessageTranslationUi = () => {
    if (window._state_telegram_?.msgTranslationUiStarted) return;
    (window._state_telegram_ = window._state_telegram_ || {}).msgTranslationUiStarted = true;
    let scheduled = false;
    const scheduleRun = () => {
      if (scheduled) return;
      scheduled = true;
      window.setTimeout(() => {
        scheduled = false;
        ctx.ensureMessageListBottomMargin?.();
        renderTranslationUiForMessages();
      }, 400);
    };
    const applyBottomMargin = () => {
      ctx.ensureMessageListBottomMargin?.();
    };
    const shouldIgnoreMutationTarget = (node) => {
      if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
      const el = /** @type {Element} */ (node);
      if (el.hasAttribute?.(TRANS_BLOCK_ATTR)) return true;
      if (el.hasAttribute?.(TRANS_ROW_ATTR)) return true;
      if (el.hasAttribute?.(TRANS_FLEX_BREAK_ATTR)) return true;
      if (el.classList?.contains(TRANS_ROW_CLASS)) return true;
      if (el.classList?.contains(TRANS_DOC_GROUP_CLASS)) return true;
      if (el.hasAttribute?.(MEDIA_WRAP_ATTR)) return true;
      if (el.closest?.(`[${TRANS_BLOCK_ATTR}="1"]`)) return true;
      if (el.closest?.(`[${TRANS_ROW_ATTR}="1"]`)) return true;
      if (el.closest?.(`[${MEDIA_WRAP_ATTR}]`)) return true;
      if (el.classList?.contains(TRANS_CLASS)) return true;
      if (el.classList?.contains(RETRY_CLASS)) return true;
      if (el.classList?.contains(RETRY_BTN_CLASS)) return true;
      return false;
    };
    const isMessageListMutationTarget = (node) => {
      if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
      const el = /** @type {Element} */ (node);
      if (el.matches?.('.Message.message-list-item[data-message-id]')) return true;
      if (el.matches?.('.MessageList, .Transition.MessageList, .messages-container')) return true;
      return !!el.querySelector?.('.Message.message-list-item[data-message-id]');
    };
    const isRelevantDomMutation = (node) => {
      if (shouldIgnoreMutationTarget(node)) return false;
      return isMessageListMutationTarget(node);
    };
    const scheduleRunSeries = () => {
      scheduleRun();
      [800, 1600, 2800].forEach((ms) => window.setTimeout(scheduleRun, ms));
    };
    renderTranslationUiForMessages();
    applyBottomMargin();
    const observer = new MutationObserver((mutations) => {
      let shouldRun = false;
      for (const mutation of mutations) {
        const nodes = [...(mutation.addedNodes || []), ...(mutation.removedNodes || [])];
        if (nodes.some((n) => isRelevantDomMutation(n))) {
          shouldRun = true;
          break;
        }
        if (mutation.target && isRelevantDomMutation(mutation.target)) {
          shouldRun = true;
          break;
        }
      }
      if (shouldRun) {
        applyBottomMargin();
        scheduleRun();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    ctx.addEventListenerOnConversationChange?.(() => {
      clearRenderedTranslations();
      applyBottomMargin();
      scheduleRunSeries();
    });
    ctx.addEventListenerOnRouteChange?.(() => {
      clearRenderedTranslations();
      applyBottomMargin();
      scheduleRunSeries();
    });
  };

  ctx.getLatestConversationMessageTexts = (n) => {
    const count = Math.max(0, Math.min(50, Math.floor(Number(n) || 0)));
    if (!count) return [];
    return getConversationMessageItems()
      .map((item) => ({
        type: getMessageDirection(item) === 'outgoing' ? 'assistant' : 'user',
        content: ctx.getMsgItemText?.(item) || '',
      }))
      .filter((row) => row.content)
      .slice(-count);
  };

  const restartMessageTranslationUi = () => {
    clearRenderedTranslations();
    ctx.ensureMessageListBottomMargin?.();
    renderTranslationUiForMessages();
  };

  const onTranslateConfigNewUpdated = async () => {
    const toLang = await hydrateTargetLangFromConfig().catch(() => currentTargetLang);
    if (toLang === lastToLang) return;
    lastToLang = toLang;
    clearRenderedTranslations();
    renderTranslationUiForMessages();
  };

  ctx.setupMessageTranslationUi = setupMessageTranslationUi;
  ctx.clearTelegramRenderedTranslations = clearRenderedTranslations;
  ctx.restartMessageTranslationUi = restartMessageTranslationUi;

  void hydrateTargetLangFromConfig()
    .then((toLang) => {
      lastToLang = toLang;
    })
    .catch(() => {});

  try {
    ctx.ipc.on('translate-config-updated', (_e, payload) => {
      if (String(payload?.platform || '').trim().toLowerCase() !== ctx.getPlatform()) return;
      if (payload?.type !== 'translateConfigNew') return;
      translateConfigNewCache = null;
      onTranslateConfigNewUpdated().catch(() => {});
    });
  } catch (_) {}
})();
