/**
 * X DM 消息列表接收侧翻译：扫描当前会话消息气泡并插入译文块。
 */
(() => {
  const ctx = window.__chat365_x_ctx;
  if (!ctx?.ipc) return;
  if (window._state_x_?.msgListTranslateBound) return;
  (window._state_x_ = window._state_x_ || {}).msgListTranslateBound = true;

  const STYLE_ID = '__chat365_x_msg_translate_style__';
  const TRANS_BLOCK_ATTR = 'data-chat365-x-msg-trans-block';
  const TRANS_KEY_ATTR = 'data-chat365-x-msg-trans-key';
  const TRANS_DONE_ATTR = 'data-chat365-x-msg-trans-done';
  const TRANS_CLASS = '__chat365_x_msg_translate__';
  const TRANS_IN_CLASS = '__chat365_x_msg_translate_in__';
  const TRANS_OUT_CLASS = '__chat365_x_msg_translate_out__';
  const TRANS_TIME_RESERVED_CLASS = '__chat365_x_msg_translate_time_reserved__';
  const TRANS_TEXT_CLASS = '__chat365_x_msg_translate_text__';
  const RETRY_CLASS = '__chat365_x_msg_translate_retry__';
  const RETRY_BTN_CLASS = '__chat365_x_msg_translate_retry_btn__';
  const MEDIA_WRAP_ATTR = 'data-chat365-x-media-trans-wrap';
  const MEDIA_RESULT_ATTR = 'data-chat365-x-media-trans-result';
  const X_IMAGE_WRAP_CLASS = '__chat365_x_image_wrap__';
  const X_IMAGE_BTN_CLASS = '__chat365_x_image_btn__';
  const X_IMAGE_RESULT_CLASS = '__chat365_x_image_result__';
  const X_IMAGE_BTN_LABEL = '翻译图片';
  const X_MEDIA_BTN_LOADING_LABEL = '翻译中...';

  const translationResultCache = new Map();
  const completedTranslationKeys = new Set();
  const translationPendingKeys = new Set();
  let translateConfigNewCache = null;
  let translateConfigNewCacheSessionKey = '';
  let currentTargetLang = 'zh';
  let lastToLang = currentTargetLang;
  let translateEpoch = 0;
  let langHydratePromise = null;

  const normalizeLangCode = (code, fallback = 'zh') => {
    if (!code) return fallback;
    // const normalized = String(code).toLowerCase();
    // const mapping = {
    //   'zh-cn': 'zh',
    //   'zh-tw': 'zh-tw',
    //   'zh-hk': 'zh-tw',
    //   'en-us': 'en',
    //   'en-gb': 'en',
    // };
    // return mapping[normalized] || normalized.split('-')[0] || fallback;
    return String(code).trim();//不修改大小写和替换，完全跟接口一致！
  };

  const getSessionKey = () => String(ctx.buildXTranslateSessionKey?.() || '').trim();
  const optionalSessionKeyPayload = () => {
    const sessionKey = getSessionKey();
    return sessionKey ? { sessionKey } : {};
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
    const receive = cfg?.receiveSettings || {};
    const toLang = normalizeLangCode(receive.rec_LanguageTarget, 'zh');
    currentTargetLang = toLang;
    return toLang;
  };

  const isReceiveAutoTranslateEnabled = (cfg) => {
    const raw = cfg?.receiveSettings?.rec_auto_translate;
    if (raw === true) return true;
    if (typeof raw === 'string') return raw.toLowerCase() === 'true';
    return false;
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

  const ensureMessageTranslationStyle = () => {
    const style = document.getElementById(STYLE_ID) || document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${TRANS_CLASS} { display: flex; width: 100%; margin-top: 6px; padding-top: 6px; font-size: 12px; line-height: 1.42; word-break: break-word; opacity: .96; pointer-events: none; box-sizing: border-box; }
      .${TRANS_CLASS}.${TRANS_OUT_CLASS} { justify-content: flex-end; border-top: 1px dashed rgba(255,255,255,.72); color: #fff; text-align: right !important; }
      .${TRANS_CLASS}.${TRANS_IN_CLASS} { justify-content: flex-start; border-top: 1px dashed rgba(0,0,0,.45); color: rgb(15,20,25); text-align: left !important; }
      .${TRANS_TEXT_CLASS} { display: block; max-width: 100%; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; box-sizing: border-box; }
      .${TRANS_OUT_CLASS} .${TRANS_TEXT_CLASS} { margin-left: auto; text-align: right !important; }
      .${TRANS_IN_CLASS} .${TRANS_TEXT_CLASS} { margin-right: auto; text-align: left !important; }
      .${TRANS_CLASS}.${TRANS_TIME_RESERVED_CLASS} { width: 100%; }
      .${TRANS_CLASS}.${RETRY_CLASS} { pointer-events: auto; display: flex; justify-content: flex-end; }
      .${RETRY_BTN_CLASS} { border: 0; cursor: pointer; border-radius: 999px; padding: 5px 9px; font-size: 12px; background: #000; color: #fff; }
      .${X_IMAGE_WRAP_CLASS} { margin-top: 8px; display: flex; flex-direction: column; gap: 6px; max-width: 100%; pointer-events: auto; box-sizing: border-box; }
      .${X_IMAGE_WRAP_CLASS}.--out { margin-left: auto; align-items: flex-end; }
      .${X_IMAGE_WRAP_CLASS}.--in { margin-right: auto; align-items: flex-start; }
      .${X_IMAGE_BTN_CLASS} { border: 0; outline: none; cursor: pointer; border-radius: 999px; padding: 6px 14px; font-size: 12px; line-height: 16px; font-weight: 600; color: #fff; background: #000; transition: opacity .15s ease; margin-bottom: 3px; }
      .${X_IMAGE_WRAP_CLASS}.--in .${X_IMAGE_BTN_CLASS} { background: rgb(239, 243, 244); color: rgb(15, 20, 25); border: 1px solid rgba(0,0,0,.08); }
      .${X_IMAGE_BTN_CLASS}:disabled { cursor: default; opacity: 0.65; }
      .${X_IMAGE_RESULT_CLASS} { box-sizing: border-box; width: 100%; padding: 8px 11px; border-radius: 16px; font-size: 13px; line-height: 1.45; white-space: pre-wrap; word-break: break-word; color: #000; }
      .${X_IMAGE_WRAP_CLASS}.--out .${X_IMAGE_RESULT_CLASS},
      .${X_IMAGE_WRAP_CLASS}.--in .${X_IMAGE_RESULT_CLASS} { background: rgb(239, 243, 244); border: 1px solid rgba(0,0,0,.06); }
    `;
    if (!style.parentNode) {
      (document.head || document.documentElement).appendChild(style);
    }
  };

  const getConversationMessageItems = () => {
    const main = ctx.getElement_ChatMain?.() || document;
    return Array.from(main.querySelectorAll('[data-testid^="message-"]')).filter((el) => {
      const tid = String(el.getAttribute('data-testid') || '');
      return /^message-(?!text-)/.test(tid);
    });
  };

  ctx.getXConversationMessageItems = getConversationMessageItems;

  const getMessageDirection = (messageItem) => {
    const classText = String(messageItem?.className || '');
    if (/\bjustify-end\b/.test(classText)) return 'outgoing';
    if (/\bjustify-start\b/.test(classText)) return 'incoming';
    const grid = messageItem?.querySelector?.('[style*="grid-template-areas"]');
    const gridClass = String(grid?.className || '');
    return /\b-me-4\b/.test(gridClass) ? 'outgoing' : 'incoming';
  };

  const getMessageTextNode = (messageItem) =>
    messageItem?.querySelector?.('[data-testid^="message-text-"]') || null;

  const getMsgItemText = (messageItem) => {
    const textNode = getMessageTextNode(messageItem);
    if (!textNode) return '';
    const clone = textNode.cloneNode(true);
    clone.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"], [aria-hidden="true"], svg`).forEach((node) => node.remove());
    const dirAuto = clone.querySelector('span[dir="auto"]');
    const text = dirAuto ? dirAuto.textContent : clone.textContent;
    return String(text || '').replace(/\s+/g, ' ').trim();
  };

  const buildMessageKey = (messageItem, toLang) => {
    const id = String(messageItem?.getAttribute?.('data-testid') || '').trim();
    const source = getMsgItemText(messageItem);
    return `${ctx.getContent_ChatId_CurrentChat?.() || ''}|${id}|${toLang}|${source}`;
  };

  const resolveMessageTranslationHost = (messageItem) => {
    const textNode = getMessageTextNode(messageItem);
    return textNode || messageItem;
  };

  const mountTranslationBlock = (messageItem, host, wrapper) => {
    const textNode = getMessageTextNode(messageItem);
    const contentWrap = textNode?.querySelector?.('.relative.inline-flex') || textNode?.firstElementChild || textNode;
    if (contentWrap && messageItem.contains(contentWrap)) {
      const timeStatusEl =
        Array.from(contentWrap.querySelectorAll?.('*') || []).find((child) => {
          const className = String(child.className || '');
          return /\babsolute\b/.test(className) && /\bbottom-0\b/.test(className) && (/\bend-0\b/.test(className) || /\bright-0\b/.test(className));
        }) || null;
      if (timeStatusEl) {
        wrapper.classList.add(TRANS_TIME_RESERVED_CLASS);
        wrapper.querySelector?.(`.${TRANS_CLASS}`)?.classList?.add(TRANS_TIME_RESERVED_CLASS);
        wrapper.style.marginBottom = '20px';
        contentWrap.insertBefore(wrapper, timeStatusEl);
        return;
      }
      contentWrap.appendChild(wrapper);
      return;
    }
    host.appendChild(wrapper);
  };

  const removeTranslationBlock = (messageItem) => {
    messageItem?.querySelectorAll?.(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());
  };

  const removeMsgItemImageTranslateUi = (messageItem) => {
    messageItem?.querySelectorAll?.(`[${MEDIA_WRAP_ATTR}="image"]`).forEach((node) => node.remove());
  };

  const getMsgItemImage = (messageItem) => {
    if (!messageItem) return null;
    const imgs = Array.from(messageItem.querySelectorAll('img')).filter((img) => {
      if (img.closest(`[${MEDIA_WRAP_ATTR}="image"]`)) return false;
      if (img.closest(`[${TRANS_BLOCK_ATTR}="1"]`)) return false;
      const alt = String(img.getAttribute('alt') || '').trim().toLowerCase();
      if (alt && !/attachment|photo|image|图片|照片/.test(alt)) return false;
      const src = String(img.currentSrc || img.src || img.getAttribute('src') || '');
      if (!/^(data:image|blob:|https?:\/\/)/i.test(src)) return false;
      const rect = img.getBoundingClientRect?.();
      const w = Number(img.naturalWidth || rect?.width || 0);
      const h = Number(img.naturalHeight || rect?.height || 0);
      return w >= 64 && h >= 64;
    });
    return imgs[0] || null;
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
        const res = await fetch(src, { credentials: 'include' });
        if (res?.ok) return await blobToDataUrl(await res.blob());
      } catch (_) {}
    }
    if (typeof window.html2canvas === 'function') {
      const target = imageEl.closest('.relative') || imageEl.parentElement || imageEl;
      const canvas = await window.html2canvas(target, {
        useCORS: true,
        allowTaint: true,
        backgroundColor: null,
        scale: 2,
        logging: false,
      });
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

  const mountWrapperBelowImage = (messageItem, imageEl, wrapper) => {
    if (!messageItem || !imageEl || !wrapper) return;
    const relativeWrap = imageEl.closest('.relative');
    const width = Math.round(imageEl.getBoundingClientRect?.().width || 0);
    if (width > 0) wrapper.style.width = `${Math.min(Math.max(width, 120), 400)}px`;
    if (relativeWrap && messageItem.contains(relativeWrap)) {
      relativeWrap.appendChild(wrapper);
      return;
    }
    const parent = imageEl.parentElement;
    if (parent && messageItem.contains(parent)) {
      if (imageEl.nextSibling) parent.insertBefore(wrapper, imageEl.nextSibling);
      else parent.appendChild(wrapper);
      return;
    }
    messageItem.appendChild(wrapper);
  };

  const ensureMsgItemTranslateImage = async (messageItem) => {
    if (!messageItem || !document.contains(messageItem)) return;
    if (messageItem.querySelector(`[${MEDIA_WRAP_ATTR}="image"]`)) return;
    const imageEl = getMsgItemImage(messageItem);
    if (!imageEl) return;

    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;

    const direction = getMessageDirection(messageItem);
    const wrapper = document.createElement('div');
    wrapper.className = `${X_IMAGE_WRAP_CLASS} ${direction === 'outgoing' ? '--out' : '--in'}`;
    wrapper.setAttribute(MEDIA_WRAP_ATTR, 'image');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = X_IMAGE_BTN_CLASS;
    btn.textContent = X_IMAGE_BTN_LABEL;
    btn.title = X_IMAGE_BTN_LABEL;

    const resultLine = document.createElement('div');
    resultLine.className = X_IMAGE_RESULT_CLASS;
    resultLine.setAttribute(MEDIA_RESULT_ATTR, '1');
    resultLine.style.display = 'none';

    const runImageTranslate = async () => {
      if (btn.disabled) return;
      const account = await ctx.fetchAccountInfo?.();
      if (account && Number(account.imageTranslated) === 0) {
        window.electronAPI?.showNotification?.({
          message: '无图片翻译权限，请联系管理员开启',
          type: 'is-danger',
          duration: 1500,
        });
        return;
      }
      btn.disabled = true;
      btn.textContent = X_MEDIA_BTN_LOADING_LABEL;
      btn.title = X_MEDIA_BTN_LOADING_LABEL;
      resultLine.style.display = 'none';
      resultLine.textContent = '';
      try {
        const imageData = await getImageDataUrlForTranslate(imageEl);
        const messageId = String(messageItem.getAttribute('data-testid') || '').replace(/^message-/, '');
        const res = await ctx.invokeWithPlatform('controller.translateWorkCtr.translateImage', {
          imageData,
          messageId,
          ...optionalSessionKeyPayload(),
        });
        if (!res?.success) throw new Error(res?.msg || '图片翻译失败');
        resultLine.textContent = extractTranslatedText(res?.data) || '图片翻译无返回';
        resultLine.style.display = '';
      } catch (error) {
        resultLine.textContent = error?.message || '图片翻译失败';
        resultLine.style.display = '';
      } finally {
        btn.disabled = false;
        btn.textContent = X_IMAGE_BTN_LABEL;
        btn.title = X_IMAGE_BTN_LABEL;
      }
    };

    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      void runImageTranslate();
    });

    wrapper.appendChild(btn);
    wrapper.appendChild(resultLine);
    mountWrapperBelowImage(messageItem, imageEl, wrapper);
  };

  const insertTranslationBlock = (messageItem, host, realText, messageKey) => {
    const direction = getMessageDirection(messageItem);
    const wrapper = document.createElement('div');
    wrapper.setAttribute(TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(TRANS_KEY_ATTR, messageKey);
    wrapper.style.cssText = 'display:block;flex:0 0 100%;width:100%;max-width:100%;box-sizing:border-box;';

    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${direction === 'outgoing' ? TRANS_OUT_CLASS : TRANS_IN_CLASS}`;
    if (direction === 'outgoing') {
      wrapper.classList.add(TRANS_TIME_RESERVED_CLASS);
      line.classList.add(TRANS_TIME_RESERVED_CLASS);
      wrapper.style.marginBottom = '20px';
    }
    const textEl = document.createElement('span');
    textEl.className = TRANS_TEXT_CLASS;
    textEl.textContent = realText;
    line.appendChild(textEl);

    wrapper.appendChild(line);
    mountTranslationBlock(messageItem, host, wrapper);
  };

  const insertRetryBlock = (messageItem, host, messageKey, reasonText = '') => {
    const wrapper = document.createElement('div');
    wrapper.setAttribute(TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(TRANS_KEY_ATTR, messageKey);
    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${RETRY_CLASS}`;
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

  const invokeNormalTranslate = async (content) => {
    await fetchTranslateConfigNew();
    return ctx.invokeWithPlatform('controller.translateWorkCtr.normalTranslate', {
      content,
      scene: 'receive',
      ...optionalSessionKeyPayload(),
    });
  };

  const renderMessageTranslationLine = async (messageItem, options = {}) => {
    if (!messageItem || !document.contains(messageItem)) return;
    if (options.force) {
      removeTranslationBlock(messageItem);
    } else if (messageItem.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) {
      return;
    }

    const sourceText = getMsgItemText(messageItem);
    if (!sourceText) return;
    if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) return;

    const messageKey = buildMessageKey(messageItem, currentTargetLang);
    messageItem.setAttribute(TRANS_KEY_ATTR, messageKey);
    const host = resolveMessageTranslationHost(messageItem);
    if (!host) return;

    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;

    const fromCache = completedTranslationKeys.has(messageKey) && translationResultCache.has(messageKey);
    if (fromCache) {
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
      console.error('[X_3_MsgListTranslate] message translation:', err);
      if (!document.contains(messageItem) || messageItem.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;
      insertRetryBlock(messageItem, host, messageKey, '翻译异常');
    } finally {
      translationPendingKeys.delete(messageKey);
    }
  };

  const renderTranslationUiForMessages = () => {
    ensureMessageTranslationStyle();
    getConversationMessageItems().forEach((item) => {
      ensureMsgItemTranslateImage(item).catch(() => {});
      renderMessageTranslationLine(item).catch(() => {});
    });
  };

  const clearRenderedTranslations = () => {
    document.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());
    document.querySelectorAll(`[${MEDIA_WRAP_ATTR}="image"]`).forEach((node) => node.remove());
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
    if (window._state_x_?.msgTranslationUiStarted) return;
    (window._state_x_ = window._state_x_ || {}).msgTranslationUiStarted = true;
    let scheduled = false;
    let lastHref = String(window.location.href || '');
    const run = () => {
      if (langHydratePromise) {
        langHydratePromise
          .then(() => renderTranslationUiForMessages())
          .catch(() => renderTranslationUiForMessages());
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

    run();
    const observer = new MutationObserver((mutations) => {
      let shouldRun = false;
      for (const mutation of mutations) {
        const targetEl = mutation.target instanceof Element ? mutation.target : mutation.target?.parentElement;
        if (targetEl?.closest?.(`[${TRANS_BLOCK_ATTR}="1"]`)) continue;
        if (targetEl?.closest?.(`[${MEDIA_WRAP_ATTR}="image"]`)) continue;
        shouldRun = true;
        break;
      }
      if (shouldRun) scheduleRun();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['data-testid', 'class'],
    });

    ctx.addEventListenerOnRouteChange?.(() => {
      const nextHref = String(window.location.href || '');
      if (nextHref === lastHref) return;
      lastHref = nextHref;
      scheduleRun();
    });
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
  ctx.getLatestConversationMessageTexts = (n) => {
    const count = Math.max(0, Math.min(50, Math.floor(Number(n) || 0)));
    if (!count) return [];
    return getConversationMessageItems()
      .map((item) => ({
        type: getMessageDirection(item) === 'outgoing' ? 'assistant' : 'user',
        content: getMsgItemText(item),
      }))
      .filter((item) => item.content)
      .slice(-count);
  };
  ctx.setupMessageTranslationUi = setupMessageTranslationUi;
})();
