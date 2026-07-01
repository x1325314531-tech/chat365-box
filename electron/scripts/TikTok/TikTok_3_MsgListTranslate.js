/**
 * TikTok DM 消息列表接收侧翻译（仅文字消息）。
 */
(() => {
  const ctx = window.__chat365_tiktok_ctx;
  if (!ctx?.ipc) return;
  if (window._state_tiktok_?.msgListTranslateBound) return;
  (window._state_tiktok_ = window._state_tiktok_ || {}).msgListTranslateBound = true;

  const STYLE_ID = '__chat365_tiktok_msg_translate_style__';
  const TRANS_BLOCK_ATTR = 'data-chat365-tiktok-msg-trans-block';
  const TRANS_KEY_ATTR = 'data-chat365-tiktok-msg-trans-key';
  const TRANS_DONE_ATTR = 'data-chat365-tiktok-msg-trans-done';
  const TRANS_TEXT_ATTR = 'data-chat365-tiktok-msg-trans-text';
  const TRANS_DIR_ATTR = 'data-chat365-tiktok-msg-trans-dir';
  const TRANS_RETRY_ATTR = 'data-chat365-tiktok-msg-trans-retry';
  const TRANS_CLASS = '__chat365_tiktok_msg_translate__';
  const TRANS_IN_CLASS = '__chat365_tiktok_msg_translate_in__';
  const TRANS_OUT_CLASS = '__chat365_tiktok_msg_translate_out__';
  const RETRY_CLASS = '__chat365_tiktok_msg_translate_retry__';
  const RETRY_BTN_CLASS = '__chat365_tiktok_msg_translate_retry_btn__';

  const translationResultCache = new Map();
  const completedTranslationKeys = new Set();
  const translationPendingKeys = new Set();
  let translateConfigNewCache = null;
  let translateConfigNewCacheSessionKey = '';
  let currentTargetLang = 'zh';
  let lastToLang = currentTargetLang;
  let translateEpoch = 0;
  let langHydratePromise = null;

  const getSessionKey = () => String(ctx.buildTikTokTranslateSessionKey?.() || '').trim();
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
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${TRANS_CLASS} { margin-top: 6px; padding-top: 6px; font-size: 12px; line-height: 1.42; word-break: break-word; opacity: .96; pointer-events: none; }
      .${TRANS_CLASS}.${TRANS_OUT_CLASS} { border-top: 1px dashed rgba(22,24,35,.35); color: #161823; text-align: right; margin-right: 6px; }
      .${TRANS_CLASS}.${TRANS_IN_CLASS} { border-top: 1px dashed rgba(22,24,35,.35); color: #161823; text-align: left; margin-left: 8px; }
      .${TRANS_CLASS}.${RETRY_CLASS} { pointer-events: auto; display: flex; }
      .${RETRY_BTN_CLASS} { border: 0; cursor: pointer; border-radius: 999px; padding: 5px 9px; font-size: 12px; background: #161823; color: #fff; }
      [data-e2e="dm-new-message-text"][${TRANS_TEXT_ATTR}]::after { content: attr(${TRANS_TEXT_ATTR}); display: block; margin-top: 6px; padding-top: 6px; border-top: 1px dashed rgba(22,24,35,.35); color: #161823; font-size: 12px; line-height: 1.42; word-break: break-word; opacity: .96; white-space: pre-wrap; }
      [${TRANS_TEXT_ATTR}][${TRANS_DIR_ATTR}="outgoing"]::after { text-align: right; margin-right: 6px; }
      [${TRANS_TEXT_ATTR}][${TRANS_DIR_ATTR}="incoming"]::after { text-align: left; margin-left: 8px; }
      [${TRANS_RETRY_ATTR}="1"] { cursor: pointer; }
    `;
    (document.head || document.documentElement).appendChild(style);
  };

  const getConversationMessageItems = () => ctx.getTikTokConversationMessageItems?.() || [];

  const getMsgItemText = (messageItem) => {
    const textEl = messageItem?.querySelector?.('[data-e2e="dm-new-message-text"] p');
    return String(textEl?.textContent || '').trim();
  };

  const buildMessageKey = (messageItem, toLang) => {
    const indexWrap = messageItem?.closest?.('[data-index]');
    const index = String(indexWrap?.getAttribute('data-index') || '').trim();
    const source = getMsgItemText(messageItem);
    return `${ctx.getContent_ChatId_CurrentChat?.() || ''}|${index}|${toLang}|${source}`;
  };

  const resolveMessageTranslationHost = (messageItem) =>
    messageItem?.querySelector?.('[data-e2e="dm-new-message-text"]') || messageItem;

  const hasRenderedTranslation = (messageItem) =>
    !!(
      messageItem?.hasAttribute?.(TRANS_TEXT_ATTR) ||
      messageItem?.querySelector?.(`[${TRANS_TEXT_ATTR}]`)
    );

  const removeTranslationBlock = (messageItem) => {
    messageItem?.removeAttribute?.(TRANS_TEXT_ATTR);
    messageItem?.removeAttribute?.(TRANS_DIR_ATTR);
    messageItem?.removeAttribute?.(TRANS_RETRY_ATTR);
    messageItem?.querySelectorAll?.(`[${TRANS_TEXT_ATTR}], [${TRANS_DIR_ATTR}], [${TRANS_RETRY_ATTR}]`).forEach((node) => {
      node.removeAttribute(TRANS_TEXT_ATTR);
      node.removeAttribute(TRANS_DIR_ATTR);
      node.removeAttribute(TRANS_RETRY_ATTR);
    });
    messageItem?.querySelectorAll?.(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => {
      node.hidden = true;
      node.setAttribute('data-chat365-tiktok-msg-trans-hidden', '1');
    });
  };

  const insertTranslationBlock = (messageItem, host, realText, messageKey) => {
    const direction = ctx.getMessageDirection?.(messageItem) === 'outgoing' ? 'outgoing' : 'incoming';
    const target = host || resolveMessageTranslationHost(messageItem);
    messageItem.setAttribute(TRANS_KEY_ATTR, messageKey);
    target.setAttribute(TRANS_KEY_ATTR, messageKey);
    target.setAttribute(TRANS_TEXT_ATTR, realText);
    target.setAttribute(TRANS_DIR_ATTR, direction);
    target.removeAttribute(TRANS_RETRY_ATTR);
  };

  const insertRetryBlock = (messageItem, host, messageKey, reasonText = '') => {
    const direction = ctx.getMessageDirection?.(messageItem) === 'outgoing' ? 'outgoing' : 'incoming';
    const target = host || resolveMessageTranslationHost(messageItem);
    messageItem.setAttribute(TRANS_KEY_ATTR, messageKey);
    target.setAttribute(TRANS_KEY_ATTR, messageKey);
    target.setAttribute(TRANS_TEXT_ATTR, reasonText ? `${reasonText} / click to retry` : 'click to retry translate');
    target.setAttribute(TRANS_DIR_ATTR, direction);
    target.setAttribute(TRANS_RETRY_ATTR, '1');
    return;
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
    // Deprecated DOM mounting path intentionally disabled for TikTok React DOM safety.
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
    else if (hasRenderedTranslation(messageItem)) return;

    const sourceText = getMsgItemText(messageItem);
    if (ctx.shouldSkipMessageText?.(sourceText)) return;

    const messageKey = buildMessageKey(messageItem, currentTargetLang);
    messageItem.setAttribute(TRANS_KEY_ATTR, messageKey);
    const host = resolveMessageTranslationHost(messageItem);
    if (!host) return;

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
        if (!document.contains(messageItem) || hasRenderedTranslation(messageItem)) return;
        insertRetryBlock(messageItem, host, messageKey, res?.msg || '翻译失败');
        return;
      }
      if (!document.contains(messageItem) || hasRenderedTranslation(messageItem)) return;
      translationResultCache.set(messageKey, translated);
      completedTranslationKeys.add(messageKey);
      messageItem.setAttribute(TRANS_DONE_ATTR, '1');
      insertTranslationBlock(messageItem, host, translated, messageKey);
    } catch (err) {
      console.error('[TikTok_3_MsgListTranslate] message translation:', err);
      if (!document.contains(messageItem) || hasRenderedTranslation(messageItem)) return;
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
    document.querySelectorAll(`[${TRANS_TEXT_ATTR}]`).forEach((node) => {
      const messageItem = node.closest?.('[data-e2e="dm-new-chat-item"]') || node.closest?.('[data-index]') || node;
      removeTranslationBlock(messageItem);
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
    if (window._state_tiktok_?.msgTranslationUiStarted) return;
    (window._state_tiktok_ = window._state_tiktok_ || {}).msgTranslationUiStarted = true;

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

    run();
    const listRoot = () => document.querySelector('[data-e2e="dm-new-message-list"]');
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
      });
    };
    bindObserver();

    document.addEventListener(
      'click',
      (event) => {
        const item = event.target?.closest?.(`[${TRANS_RETRY_ATTR}="1"]`);
        if (!item) return;
        event.preventDefault();
        event.stopPropagation();
        const messageKey = item.getAttribute?.(TRANS_KEY_ATTR) || '';
        if (messageKey && translationPendingKeys.has(messageKey)) return;
        removeTranslationBlock(item);
        renderMessageTranslationLine(item, { force: true }).catch(() => {});
      },
      true,
    );

    ctx.addEventListenerOnRouteChange?.(scheduleRun);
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
        type: ctx.getMessageDirection?.(item) === 'outgoing' ? 'assistant' : 'user',
        content: getMsgItemText(item),
      }))
      .filter((item) => item.content && !ctx.shouldSkipMessageText?.(item.content))
      .slice(-count);
  };
  ctx.setupMessageTranslationUi = setupMessageTranslationUi;
})();
