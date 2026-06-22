/**
 * Line 消息列表接收侧翻译（仅文字消息）。
 */
(() => {
  const ctx = window.__chat365_line_ctx;
  if (!ctx?.ipc) return;
  if (window._state_line_?.msgListTranslateBound) return;
  (window._state_line_ = window._state_line_ || {}).msgListTranslateBound = true;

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

  const getConversationMessageItems = () => ctx.getLineConversationMessageItems?.() || [];

  const getMsgItemText = (messageItem) => {
    return String(ctx.getLineMessageText?.(messageItem) || '').trim();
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
    if (window._state_line_?.msgTranslationUiStarted) return;
    (window._state_line_ = window._state_line_ || {}).msgTranslationUiStarted = true;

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
})();
