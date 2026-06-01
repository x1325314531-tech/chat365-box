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
  const RETRY_CLASS = '__chat365_x_msg_translate_retry__';
  const RETRY_BTN_CLASS = '__chat365_x_msg_translate_retry_btn__';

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
    const normalized = String(code).toLowerCase();
    const mapping = {
      'zh-cn': 'zh',
      'zh-tw': 'zh',
      'zh-hk': 'zh',
      'en-us': 'en',
      'en-gb': 'en',
    };
    return mapping[normalized] || normalized.split('-')[0] || fallback;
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

  const ensureMessageTranslationStyle = () => {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${TRANS_CLASS} { margin-top: 6px; padding-top: 6px; font-size: 12px; line-height: 1.42; word-break: break-word; opacity: .96; pointer-events: none; }
      .${TRANS_CLASS}.${TRANS_OUT_CLASS} { border-top: 1px dashed rgba(255,255,255,.72); color: #fff; text-align: right; }
      .${TRANS_CLASS}.${TRANS_IN_CLASS} { border-top: 1px dashed rgba(0,0,0,.45); color: rgb(15,20,25); text-align: left; }
      .${TRANS_CLASS}.${RETRY_CLASS} { pointer-events: auto; display: flex; justify-content: flex-end; }
      .${RETRY_BTN_CLASS} { border: 0; cursor: pointer; border-radius: 999px; padding: 5px 9px; font-size: 12px; background: #000; color: #fff; }
    `;
    (document.head || document.documentElement).appendChild(style);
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
        Array.from(contentWrap.children || []).find((child) => {
          const className = String(child.className || '');
          return /\babsolute\b/.test(className) && /\bbottom-0\b/.test(className) && /\bend-0\b/.test(className);
        }) || null;
      if (timeStatusEl) {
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

  const insertTranslationBlock = (messageItem, host, realText, messageKey) => {
    const direction = getMessageDirection(messageItem);
    const wrapper = document.createElement('div');
    wrapper.setAttribute(TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(TRANS_KEY_ATTR, messageKey);
    wrapper.style.cssText = 'display:block;flex:0 0 100%;width:100%;max-width:100%;box-sizing:border-box;';

    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${direction === 'outgoing' ? TRANS_OUT_CLASS : TRANS_IN_CLASS}`;
    line.textContent = realText;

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
      renderMessageTranslationLine(item).catch(() => {});
    });
  };

  const clearRenderedTranslations = () => {
    document.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());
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
