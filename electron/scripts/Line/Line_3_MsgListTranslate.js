/**
 * Line 消息列表接收侧翻译（仅文字消息）。
 */
(() => {
  const ctx = window.__chat365_line_ctx;
  if (!ctx?.ipc) return;
  const SCRIPT_VERSION = '20260623-image-translate-v4';
  if (window._state_line_?.msgListTranslateVersion === SCRIPT_VERSION) return;
  document
    .querySelectorAll('[data-chat365-line-image-translate-wrap="1"]')
    .forEach((node) => node.remove());
  (window._state_line_ = window._state_line_ || {}).msgListTranslateBound = true;
  window._state_line_.msgListTranslateVersion = SCRIPT_VERSION;

  const STYLE_ID = '__chat365_line_msg_translate_style__';
  const TRANS_BLOCK_ATTR = 'data-chat365-line-msg-trans-block';
  const TRANS_KEY_ATTR = 'data-chat365-line-msg-trans-key';
  const TRANS_DONE_ATTR = 'data-chat365-line-msg-trans-done';
  const TRANS_TEXT_ATTR = 'data-chat365-line-rendered-text';
  const TRANS_DIRECTION_ATTR = 'data-chat365-line-rendered-direction';
  const TRANS_CLASS = '__chat365_line_msg_translate__';
  const TRANS_IN_CLASS = '__chat365_line_msg_translate_in__';
  const TRANS_OUT_CLASS = '__chat365_line_msg_translate_out__';
  const RETRY_CLASS = '__chat365_line_msg_translate_retry__';
  const RETRY_BTN_CLASS = '__chat365_line_msg_translate_retry_btn__';
  const IMAGE_WRAP_ATTR = 'data-chat365-line-image-translate-wrap';
  const IMAGE_BTN_ATTR = 'data-chat365-line-image-translate-btn';
  const IMAGE_RESULT_ATTR = 'data-chat365-line-image-translate-result';
  const IMAGE_WRAP_CLASS = '__chat365_line_image_translate_wrap__';
  const IMAGE_ROW_CLASS = '__chat365_line_image_translate_row__';
  const IMAGE_RESULT_CLASS = '__chat365_line_image_translate_result__';

  const translationResultCache = new Map();
  const completedTranslationKeys = new Set();
  const translationPendingKeys = new Set();
  let translateConfigNewCache = null;
  let translateConfigNewCacheSessionKey = '';
  let currentTargetLang = 'zh';
  let lastToLang = currentTargetLang;
  let translateEpoch = 0;
  let langHydratePromise = null;

  const getSessionKey = () => String(ctx.buildLineTranslateSessionKey?.() || '').trim();
  const optionalSessionKeyPayload = () => {
    const sessionKey = getSessionKey();
    return sessionKey ? { sessionKey } : {};
  };
  const normalizeCacheText = (value) => String(value || '').replace(/\u200b/g, '').replace(/\s+/g, ' ').trim();

  const getSentOriginalTextFromMemory = (sentText) => {
    const text = normalizeCacheText(sentText);
    if (!text) return '';
    const map = ctx.lineSentOriginalTextCache;
    if (!map || typeof map.get !== 'function') return '';
    const sessionKey = getSessionKey();
    const exact = sessionKey ? map.get(`${sessionKey}::${text}`) : '';
    return String(exact || map.get(text) || '').trim();
  };

  const getSentOriginalTextFromDatabase = async (sentText) => {
    const content = normalizeCacheText(sentText);
    if (!content) return '';
    try {
      const res = await ctx.invokeWithPlatform('controller.translateWorkCtr.getReceiveTranslateCache', {
        content,
        toLang: currentTargetLang,
        ...optionalSessionKeyPayload(),
      });
      return String(res?.found ? res?.data?.translatedContent || '' : '').trim();
    } catch (error) {
      console.error('[Line_3_MsgListTranslate] read sent original cache:', error);
      return '';
    }
  };

  const fetchTranslateConfigNew = async ({ force = false } = {}) => {
    const sessionKey = getSessionKey();
    if (!force && translateConfigNewCache && sessionKey === translateConfigNewCacheSessionKey) {
      return translateConfigNewCache;
    }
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
    const toLang = String(cfg?.receiveSettings?.rec_LanguageTarget || 'zh').trim() || 'zh';
    currentTargetLang = toLang;
    return toLang;
  };

  const isReceiveAutoTranslateEnabled = (cfg) => {
    const raw = cfg?.receiveSettings?.rec_auto_translate;
    if (raw === true) return true;
    if (typeof raw === 'string') return raw.toLowerCase() === 'true';
    return false;
  };

  const ensureMessageTranslationStyle = () => {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = `
      .${TRANS_CLASS} { margin-top: 6px; padding-top: 6px; font-size: 12px; line-height: 1.42; word-break: break-word; opacity: .96; pointer-events: none; }
      .${TRANS_CLASS}.${TRANS_OUT_CLASS} { border-top: 1px dashed rgba(6,199,85,.35); color: #111; text-align: right; margin-right: 6px; }
      .${TRANS_CLASS}.${TRANS_IN_CLASS} { border-top: 1px dashed rgba(6,199,85,.35); color: #111; text-align: left; margin-left: 8px; }
      .${TRANS_CLASS}.${RETRY_CLASS} { pointer-events: auto; display: flex; }
      .${RETRY_BTN_CLASS} { border: 0; cursor: pointer; border-radius: 999px; padding: 5px 9px; font-size: 12px; background: #06c755; color: #fff; }
      .${RETRY_BTN_CLASS} svg { display: block; width: 16px; height: 16px; }
      .${IMAGE_WRAP_CLASS} { box-sizing: border-box; display: flex; flex-direction: column; gap: 6px; margin-top: 4px; max-width: 300px; pointer-events: auto; }
      .${IMAGE_WRAP_CLASS}.${TRANS_OUT_CLASS} { align-self: flex-end; align-items: flex-end; margin-left: auto; text-align: right; }
      .${IMAGE_WRAP_CLASS}.${TRANS_IN_CLASS} { align-self: flex-start; align-items: flex-start; margin-right: auto; text-align: left; }
      .${IMAGE_ROW_CLASS} { display: flex; width: 100%; justify-content: flex-end; }
      .${IMAGE_RESULT_CLASS} { box-sizing: border-box; width: 100%; padding: 8px 10px; border-radius: 12px; background: #fff; color: #111; font-size: 13px; line-height: 18px; text-align: left; white-space: pre-wrap; word-break: break-word; box-shadow: 0 1px 3px rgba(0,0,0,.12); }
      pre[${TRANS_TEXT_ATTR}]::after {
        content: attr(${TRANS_TEXT_ATTR});
        display: block;
        margin-top: 6px;
        padding-top: 6px;
        border-top: 1px dashed rgba(6,199,85,.35);
        color: #111;
        font-family: inherit;
        font-size: 12px;
        font-weight: 400;
        line-height: 1.42;
        white-space: pre-wrap;
        word-break: break-word;
        opacity: .96;
        pointer-events: none;
      }
      pre[${TRANS_TEXT_ATTR}][${TRANS_DIRECTION_ATTR}="outgoing"]::after { text-align: right; }
      pre[${TRANS_TEXT_ATTR}][${TRANS_DIRECTION_ATTR}="incoming"]::after { text-align: left; }
    `;
  };

  const getConversationMessageItems = () => {
    const items = new Set(ctx.getLineConversationMessageItems?.() || []);
    document
      .querySelectorAll(
        [
          '[class*="imageMessageContent-module__item__"] img',
          '[class*="imageMessageContent-module__thumbnail__"] img',
          'button[aria-label="Show image"] img',
        ].join(','),
      )
      .forEach((imageEl) => {
        const messageItem =
          imageEl.closest?.('div[data-message-content-prefix][data-message-select-id]') ||
          imageEl.closest?.('div[class*="message-module__message_"]') ||
          imageEl.closest?.('div[class*="messageLayout-module__message__"]') ||
          null;
        if (messageItem) items.add(messageItem);
      });
    return [...items];
  };

  const getMsgItemText = (messageItem) => {
    return String(ctx.getLineMessageText?.(messageItem) || '').trim();
  };

  const getMsgItemImage = (messageItem) => {
    if (!messageItem?.querySelector) return null;
    return (
      messageItem.querySelector('[class*="imageMessageContent-module__item__"] img') ||
      messageItem.querySelector('[class*="imageMessageContent-module__thumbnail__"] img') ||
      messageItem.querySelector('button[aria-label="Show image"] img') ||
      null
    );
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
      const keys = [
        'translatedContent',
        'translatedText',
        'sumDst',
        'translation',
        'targetText',
        'text',
        'result',
        'content',
        'dst',
        'data',
        'raw',
      ];
      for (const key of keys) {
        const text = extractTranslatedText(value[key]);
        if (text) return text;
      }
    }
    return '';
  };

  const fetchAccountInfo = async () => {
    try {
      const res =
        typeof window.electronAPI?.getUserInfo === 'function'
          ? await window.electronAPI.getUserInfo()
          : await ctx.invokeWithPlatform('controller.login.getUserInfo', {});
      if (!res || typeof res !== 'object') return null;
      if (res.status === true || res.code === 200) return res.data && typeof res.data === 'object' ? res.data : null;
    } catch (_) {}
    return null;
  };

  const blobToDataUrl = (blob) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('读取图片数据失败'));
      reader.readAsDataURL(blob);
    });

  const getImageDataUrlForTranslate = async (imageEl) => {
    const src = String(imageEl?.currentSrc || imageEl?.src || imageEl?.getAttribute?.('src') || '').trim();
    if (src.startsWith('data:image/')) return src;

    if (src) {
      try {
        const response = await fetch(src, { credentials: 'include' });
        if (response?.ok) {
          const blob = await response.blob();
          if (blob?.size > 0) return await blobToDataUrl(blob);
        }
      } catch (error) {
        console.warn('[LINE图片翻译] 读取图片地址失败，尝试画布读取:', error);
      }
    }

    const width = Number(imageEl?.naturalWidth || imageEl?.clientWidth || 0);
    const height = Number(imageEl?.naturalHeight || imageEl?.clientHeight || 0);
    if (!width || !height) throw new Error('图片尚未加载完成');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const canvasContext = canvas.getContext('2d');
    canvasContext.drawImage(imageEl, 0, 0, width, height);
    return canvas.toDataURL('image/png', 0.92);
  };

  const getMessageId = (messageItem) => {
    const idNode =
      messageItem?.querySelector?.('[data-message-id]') ||
      messageItem?.closest?.('[data-message-select-id]') ||
      messageItem;
    return String(
      idNode?.getAttribute?.('data-message-id') ||
        idNode?.getAttribute?.('data-message-select-id') ||
        idNode?.getAttribute?.('data-timestamp') ||
        '',
    ).trim();
  };

  const mountImageTranslateWrapper = (messageItem, imageEl, wrapper) => {
    const contentWrap = imageEl.closest?.('[class*="imageMessageContent-module__content_wrap__"]');
    if (contentWrap && messageItem.contains(contentWrap)) {
      contentWrap.style.overflow = 'visible';
      wrapper.style.width = 'auto';
      wrapper.style.maxWidth = '100%';
      wrapper.style.alignSelf =
        ctx.getMessageDirection?.(messageItem) === 'outgoing' ? 'flex-end' : 'flex-start';
      contentWrap.appendChild(wrapper);
      return;
    }

    const imageArea =
      imageEl.closest?.('[class*="imageMessageContent-module__image_group__"]') ||
      imageEl.closest?.('[class*="imageMessageContent-module__item__"]') ||
      imageEl.closest?.('button') ||
      imageEl;
    const width = Math.round(imageEl.getBoundingClientRect?.().width || imageEl.clientWidth || 0);
    if (width > 0) wrapper.style.width = `${Math.min(width, 300)}px`;
    const parent = imageArea?.parentElement;
    if (parent && messageItem.contains(parent)) {
      if (imageArea.nextSibling) parent.insertBefore(wrapper, imageArea.nextSibling);
      else parent.appendChild(wrapper);
      return;
    }
    messageItem.appendChild(wrapper);
  };

  const ensureMsgItemTranslateImage = (messageItem) => {
    if (!messageItem?.isConnected || messageItem.querySelector(`[${IMAGE_BTN_ATTR}="1"]`)) return;
    const imageEl = getMsgItemImage(messageItem);
    if (!imageEl) return;

    const direction = ctx.getMessageDirection?.(messageItem) === 'outgoing' ? 'outgoing' : 'incoming';
    const wrapper = document.createElement('div');
    wrapper.className = `${IMAGE_WRAP_CLASS} ${direction === 'outgoing' ? TRANS_OUT_CLASS : TRANS_IN_CLASS}`;
    wrapper.setAttribute(IMAGE_WRAP_ATTR, '1');

    const buttonRow = document.createElement('div');
    buttonRow.className = IMAGE_ROW_CLASS;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = RETRY_BTN_CLASS;
    button.setAttribute(IMAGE_BTN_ATTR, '1');
    button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 8l6 6"></path>
      <path d="M4 14l6-6 2-3"></path>
      <path d="M2 5h12"></path>
      <path d="M7 2h1"></path>
      <path d="M22 22l-5-10-5 10"></path>
      <path d="M14 18h6"></path>
    </svg>`;
    button.title = '点击翻译图片';
    button.setAttribute('aria-label', '点击翻译图片');
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (button.disabled) return;

      const account = await fetchAccountInfo();
      if (account && Number(account.imageTranslated) === 0) {
        window.electronAPI?.showNotification?.({
          message: '无图片翻译权限，请联系管理员开启',
          type: 'is-danger',
          duration: 1500,
        });
        return;
      }

      button.disabled = true;
      let result = wrapper.querySelector(`[${IMAGE_RESULT_ATTR}="1"]`);
      if (!result) {
        result = document.createElement('div');
        result.className = IMAGE_RESULT_CLASS;
        result.setAttribute(IMAGE_RESULT_ATTR, '1');
        wrapper.appendChild(result);
      }
      result.textContent = '正在识别图片并翻译...';

      try {
        const imageData = await getImageDataUrlForTranslate(imageEl);
        const response = await ctx.invokeWithPlatform('controller.translateWorkCtr.translateImage', {
          imageData,
          messageId: getMessageId(messageItem),
          ...optionalSessionKeyPayload(),
        });
        if (!response?.success) throw new Error(response?.msg || '图片翻译失败');
        result.textContent = extractTranslatedText(response.data) || '图片翻译无返回内容';
      } catch (error) {
        console.error('[LINE图片翻译] 翻译失败:', error);
        result.textContent = `图片翻译失败：${error?.message || '服务异常'}`;
      } finally {
        button.disabled = false;
        button.title = '重新翻译图片';
        button.setAttribute('aria-label', '重新翻译图片');
      }
    });

    buttonRow.appendChild(button);
    wrapper.appendChild(buttonRow);
    mountImageTranslateWrapper(messageItem, imageEl, wrapper);
  };

  const buildMessageKey = (messageItem, toLang) => {
    const identityNode =
      messageItem?.closest?.('[data-message-select-id]') ||
      messageItem?.querySelector?.('[data-message-id]') ||
      messageItem?.closest?.('[data-index]') ||
      messageItem?.closest?.('[data-id]') ||
      messageItem;
    const index = String(
      identityNode?.getAttribute('data-message-select-id') ||
      identityNode?.getAttribute('data-message-id') ||
      identityNode?.getAttribute('data-index') ||
      identityNode?.getAttribute('data-id') ||
      identityNode?.getAttribute('data-timestamp') ||
      identityNode?.getAttribute('class') ||
      '',
    ).trim();
    const source = getMsgItemText(messageItem);
    return `${ctx.getContent_ChatId_CurrentChat?.() || ''}|${index}|${toLang}|${source}`;
  };

  const resolveMessageTranslationHost = (messageItem) => {
    const textEl = ctx.getMsgItemTextEl?.(messageItem);
    return (
      textEl?.closest?.('[class*="textMessageContent-module__content_wrap__"]') ||
      textEl?.closest?.('[data-message-id]') ||
      textEl?.parentElement ||
      messageItem
    );
  };

  const resolveStableTranslationTarget = (messageItem) => {
    const textEl = ctx.getMsgItemTextEl?.(messageItem);
    return textEl?.closest?.('pre[class*="textMessageContent-module__text"]') || null;
  };

  const mountTranslationBlock = (messageItem, host, wrapper) => {
    host.appendChild(wrapper);
  };

  const removeTranslationBlock = (messageItem) => {
    messageItem?.querySelectorAll?.(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());
    const target = resolveStableTranslationTarget(messageItem);
    target?.removeAttribute?.(TRANS_TEXT_ATTR);
    target?.removeAttribute?.(TRANS_DIRECTION_ATTR);
  };

  const insertTranslationBlock = (messageItem, host, realText, messageKey) => {
    const direction = ctx.getMessageDirection?.(messageItem) === 'outgoing' ? 'outgoing' : 'incoming';
    const stableTarget = resolveStableTranslationTarget(messageItem);
    if (stableTarget) {
      stableTarget.setAttribute(TRANS_TEXT_ATTR, String(realText || '').trim());
      stableTarget.setAttribute(TRANS_DIRECTION_ATTR, direction);
      stableTarget.setAttribute(TRANS_KEY_ATTR, messageKey);
      return;
    }
    const wrapper = document.createElement('div');
    wrapper.setAttribute(TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(TRANS_KEY_ATTR, messageKey);
    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${direction === 'outgoing' ? TRANS_OUT_CLASS : TRANS_IN_CLASS}`;
    line.textContent = realText;
    wrapper.appendChild(line);
    mountTranslationBlock(messageItem, host, wrapper);
  };

  const insertRetryBlock = (messageItem, host, messageKey, reasonText = '') => {
    const direction = ctx.getMessageDirection?.(messageItem) === 'outgoing' ? 'outgoing' : 'incoming';
    const wrapper = document.createElement('div');
    wrapper.setAttribute(TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(TRANS_KEY_ATTR, messageKey);
    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${RETRY_CLASS}`;
    line.style.justifyContent = direction === 'outgoing' ? 'flex-end' : 'flex-start';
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
  };

  const invokeNormalTranslate = async (content) =>
    ctx.invokeWithPlatform('controller.translateWorkCtr.normalTranslate', {
      content,
      scene: 'receive',
      ...optionalSessionKeyPayload(),
    });

  const renderMessageTranslationLine = async (messageItem, options = {}) => {
    if (!messageItem || !document.contains(messageItem)) return;
    if (options.force) removeTranslationBlock(messageItem);
    else if (messageItem.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;

    ensureMsgItemTranslateImage(messageItem);
    const sourceText = getMsgItemText(messageItem);
    if (ctx.shouldSkipMessageText?.(sourceText)) return;

    const messageKey = buildMessageKey(messageItem, currentTargetLang);
    messageItem.setAttribute(TRANS_KEY_ATTR, messageKey);
    const host = resolveMessageTranslationHost(messageItem);
    if (!host) return;
    const stableTarget = resolveStableTranslationTarget(messageItem);
    if (!options.force && stableTarget?.hasAttribute(TRANS_TEXT_ATTR)) return;

    const direction = ctx.getMessageDirection?.(messageItem) === 'outgoing' ? 'outgoing' : 'incoming';
    if (direction === 'outgoing') {
      const originalText =
        getSentOriginalTextFromMemory(sourceText) ||
        (await getSentOriginalTextFromDatabase(sourceText));
      if (originalText) {
        const map = (ctx.lineSentOriginalTextCache = ctx.lineSentOriginalTextCache || new Map());
        const sessionKey = getSessionKey();
        if (sessionKey) map.set(`${sessionKey}::${normalizeCacheText(sourceText)}`, originalText);
        map.set(normalizeCacheText(sourceText), originalText);
        translationResultCache.set(messageKey, originalText);
        completedTranslationKeys.add(messageKey);
        messageItem.setAttribute(TRANS_DONE_ATTR, '1');
        insertTranslationBlock(messageItem, host, originalText, messageKey);
      }
      return;
    }

    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;

    if (completedTranslationKeys.has(messageKey) && translationResultCache.has(messageKey)) {
      const cached = String(translationResultCache.get(messageKey) || '').trim();
      if (cached && document.contains(messageItem)) {
        messageItem.setAttribute(TRANS_DONE_ATTR, '1');
        insertTranslationBlock(messageItem, host, cached, messageKey);
      }
      return;
    }

    if (translationPendingKeys.has(messageKey)) return;
    translationPendingKeys.add(messageKey);
    const myEpoch = translateEpoch;
    try {
      const res = await invokeNormalTranslate(sourceText);
      if (myEpoch !== translateEpoch) return;
      const translated = String(res?.data?.translatedContent || '').trim();
      if (!res?.success || !translated) {
        if (!document.contains(messageItem) || messageItem.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;
        insertRetryBlock(messageItem, host, messageKey, res?.msg || '翻译失败');
        return;
      }
      if (!document.contains(messageItem) || messageItem.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;
      translationResultCache.set(messageKey, translated);
      completedTranslationKeys.add(messageKey);
      messageItem.setAttribute(TRANS_DONE_ATTR, '1');
      insertTranslationBlock(messageItem, host, translated, messageKey);
    } catch (err) {
      console.error('[Line_3_MsgListTranslate] message translation:', err);
      if (!document.contains(messageItem) || messageItem.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;
      insertRetryBlock(messageItem, host, messageKey, '翻译异常');
    } finally {
      translationPendingKeys.delete(messageKey);
    }
  };

  const renderTranslationUiForMessages = () => {
    ensureMessageTranslationStyle();
    getConversationMessageItems().forEach((item) => {
      renderMessageTranslationLine(item).catch(() => {});
    });
  };

  const clearRenderedTranslations = () => {
    document.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());
    document.querySelectorAll(`[${IMAGE_WRAP_ATTR}="1"]`).forEach((node) => node.remove());
    document.querySelectorAll(`[${TRANS_TEXT_ATTR}]`).forEach((node) => {
      node.removeAttribute(TRANS_TEXT_ATTR);
      node.removeAttribute(TRANS_DIRECTION_ATTR);
    });
  };

  const onTranslateConfigNewUpdated = async () => {
    const toLang = await hydrateTargetLangFromConfig().catch(() => currentTargetLang);
    if (toLang === lastToLang) return;
    lastToLang = toLang;
    translateEpoch += 1;
    completedTranslationKeys.clear();
    translationResultCache.clear();
    translationPendingKeys.clear();
    clearRenderedTranslations();
    renderTranslationUiForMessages();
  };

  const setupMessageTranslationUi = () => {
    if (window._state_line_?.msgTranslationUiVersion === SCRIPT_VERSION) return;
    (window._state_line_ = window._state_line_ || {}).msgTranslationUiStarted = true;
    window._state_line_.msgTranslationUiVersion = SCRIPT_VERSION;

    let scheduled = false;
    const run = () => {
      if (langHydratePromise) {
        langHydratePromise.then(() => renderTranslationUiForMessages()).catch(() => renderTranslationUiForMessages());
      } else {
        renderTranslationUiForMessages();
      }
    };
    const scheduleRun = () => {
      if (scheduled) return;
      scheduled = true;
      window.setTimeout(() => {
        scheduled = false;
        run();
      }, 500);
    };

    const listRoot = () =>
      document.querySelector('div.message_list[role="log"]') ||
      document.querySelector('div.message_list') ||
      document.querySelector('div[class*="messageList-module__list__"]') ||
      document.querySelector('div[class*="messageList-module__"]') ||
      document.querySelector('div[class*="chat-list" i]') ||
      document.querySelector('[class*="message-list" i]');

    run();
    const observer = new MutationObserver((mutations) => {
      let shouldRun = false;
      for (const mutation of mutations) {
        const targetEl = mutation.target instanceof Element ? mutation.target : mutation.target?.parentElement;
        if (targetEl?.closest?.(`[${TRANS_BLOCK_ATTR}="1"]`)) continue;
        if (!listRoot()?.contains?.(targetEl)) continue;
        shouldRun = true;
        break;
      }
      if (shouldRun) scheduleRun();
    });
    const bindObserver = () => {
      const root = listRoot();
      if (!root) {
        window.setTimeout(bindObserver, 800);
        return;
      }
      observer.observe(root, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: [TRANS_TEXT_ATTR, TRANS_DIRECTION_ATTR],
      });
    };
    bindObserver();

    ctx.addEventListenerOnRouteChange?.(scheduleRun);
    window.addEventListener('chat365-line-sent-original-cache-updated', scheduleRun);
  };

  try {
    ctx.ipc.on('translate-config-updated', (_event, payload) => {
      if (String(payload?.platform || '').trim().toLowerCase() !== ctx.getPlatform()) return;
      if (payload?.type !== 'translateConfigNew') return;
      translateConfigNewCache = null;
      translateConfigNewCacheSessionKey = '';
      onTranslateConfigNewUpdated().catch(() => {});
    });
  } catch (_) {}

  langHydratePromise = hydrateTargetLangFromConfig().catch(() => currentTargetLang);

  ctx.setupMessageTranslationUi = setupMessageTranslationUi;
  window.setTimeout(() => setupMessageTranslationUi(), 0);
})();
