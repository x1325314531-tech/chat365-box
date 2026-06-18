/**
 * Zalo 消息列表接收侧翻译（仅文字消息）。
 */
(() => {
  const ctx = window.__chat365_zalo_ctx;
  if (!ctx?.ipc) return;
  if (window._state_zalo_?.msgListTranslateBound) return;
  (window._state_zalo_ = window._state_zalo_ || {}).msgListTranslateBound = true;

  const STYLE_ID = '__chat365_zalo_msg_translate_style__';
  const TRANS_BLOCK_ATTR = 'data-chat365-zalo-msg-trans-block';
  const TRANS_KEY_ATTR = 'data-chat365-zalo-msg-trans-key';
  const TRANS_DONE_ATTR = 'data-chat365-zalo-msg-trans-done';
  const TRANS_CLASS = '__chat365_zalo_msg_translate__';
  const TRANS_IN_CLASS = '__chat365_zalo_msg_translate_in__';
  const TRANS_OUT_CLASS = '__chat365_zalo_msg_translate_out__';
  const RETRY_CLASS = '__chat365_zalo_msg_translate_retry__';
  const RETRY_BTN_CLASS = '__chat365_zalo_msg_translate_retry_btn__';

  const translationResultCache = new Map();
  const completedTranslationKeys = new Set();
  const translationPendingKeys = new Set();
  let translateConfigNewCache = null;
  let translateConfigNewCacheSessionKey = '';
  let currentTargetLang = 'zh';
  let lastToLang = currentTargetLang;
  let translateEpoch = 0;
  let langHydratePromise = null;

  const getSessionKey = () => String(ctx.buildZaloTranslateSessionKey?.() || '').trim();
  const optionalSessionKeyPayload = () => {
    const sessionKey = getSessionKey();
    return sessionKey ? { sessionKey } : {};
  };
  const normalizeCacheText = (value) => String(value || '').replace(/\u200b/g, '').replace(/\s+/g, ' ').trim();

  const getSentOriginalTextFromMemory = (sentText) => {
    const text = normalizeCacheText(sentText);
    if (!text) return '';
    const map = ctx.zaloSentOriginalTextCache;
    if (!map || typeof map.get !== 'function') return '';
    const sessionKey = getSessionKey();
    const exact = sessionKey ? map.get(`${sessionKey}::${text}`) : '';
    return String(exact || map.get(text) || '').trim();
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
      .${TRANS_CLASS}.${TRANS_OUT_CLASS} { border-top: 1px dashed rgba(6,199,85,.35); color: #111; text-align: right; margin-right: 6px; }
      .${TRANS_CLASS}.${TRANS_IN_CLASS} { border-top: 1px dashed rgba(6,199,85,.35); color: #111; text-align: left; margin-left: 8px; }
      .${TRANS_CLASS}.${RETRY_CLASS} { pointer-events: auto; display: flex; }
      .${RETRY_BTN_CLASS} { border: 0; cursor: pointer; border-radius: 999px; padding: 5px 9px; font-size: 12px; background: #06c755; color: #fff; }
    `;
    (document.head || document.documentElement).appendChild(style);
  };

  const getConversationMessageItems = () => ctx.getZaloConversationMessageItems?.() || [];

  const getMsgItemText = (messageItem) => {
    const textEl = ctx.getMsgItemTextEl?.(messageItem);
    return String(textEl?.textContent || '').trim();
  };

  const buildMessageKey = (messageItem, toLang) => {
    const indexWrap = messageItem?.closest?.('[data-index]') || messageItem?.closest?.('[data-id]') || messageItem;
    // 获取相对唯一的属性以避免错位
    const index = String(indexWrap?.getAttribute('data-index') || indexWrap?.getAttribute('data-id') || indexWrap?.getAttribute('class') || '').trim();
    const source = getMsgItemText(messageItem);
    return `${ctx.getContent_ChatId_CurrentChat?.() || ''}|${index}|${toLang}|${source}`;
  };

  const resolveMessageTranslationHost = (messageItem) =>
    ctx.getMsgItemTextEl?.(messageItem)?.parentElement || messageItem;

  const mountTranslationBlock = (messageItem, host, wrapper) => {
    const textWrap = ctx.getMsgItemTextEl?.(messageItem);
    if (textWrap?.parentElement) {
      textWrap.parentElement.appendChild(wrapper);
      return;
    }
    host.appendChild(wrapper);
  };

  const removeTranslationBlock = (messageItem) => {
    messageItem?.querySelectorAll?.(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());
  };

  const insertTranslationBlock = (messageItem, host, realText, messageKey) => {
    const direction = ctx.getMessageDirection?.(messageItem) === 'outgoing' ? 'outgoing' : 'incoming';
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

    const direction = ctx.getMessageDirection?.(messageItem) === 'outgoing' ? 'outgoing' : 'incoming';
    if (direction === 'outgoing') {
      const originalText = getSentOriginalTextFromMemory(sourceText);
      if (originalText) {
        translationResultCache.set(messageKey, originalText);
        completedTranslationKeys.add(messageKey);
        messageItem.setAttribute(TRANS_DONE_ATTR, '1');
        insertTranslationBlock(messageItem, host, originalText, messageKey);
        return;
      }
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
      console.error('[Zalo_3_MsgListTranslate] message translation:', err);
      if (!document.contains(messageItem) || messageItem.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;
      insertRetryBlock(messageItem, host, messageKey, '翻译异常');
    } finally {
      translationPendingKeys.delete(messageKey);
    }
  };

  const renderTranslationUiForMessages = (options = {}) => {
    ensureMessageTranslationStyle();
    getConversationMessageItems().forEach((item) => {
      renderMessageTranslationLine(item, { force: !!options.force }).catch(() => {});
    });
  };

  const resetTranslationStateForConversationSwitch = () => {
    translateEpoch += 1;
    translateConfigNewCache = null;
    translateConfigNewCacheSessionKey = '';
    completedTranslationKeys.clear();
    translationResultCache.clear();
    translationPendingKeys.clear();
    clearRenderedTranslations();
    document
      .querySelectorAll(`.chat-message[${TRANS_DONE_ATTR}], .chat-message[${TRANS_KEY_ATTR}]`)
      .forEach((node) => {
        node.removeAttribute(TRANS_DONE_ATTR);
        node.removeAttribute(TRANS_KEY_ATTR);
      });
    langHydratePromise = hydrateTargetLangFromConfig().catch(() => currentTargetLang);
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
    if (window._state_zalo_?.msgTranslationUiStarted) return;
    (window._state_zalo_ = window._state_zalo_ || {}).msgTranslationUiStarted = true;

    let scheduled = false;
    let observedRoot = null;
    const run = (options = {}) => {
      const render = () => renderTranslationUiForMessages(options);
      if (langHydratePromise) {
        langHydratePromise.then(() => render()).catch(() => render());
      } else {
        render();
      }
    };
    const scheduleRun = (options = {}) => {
      if (scheduled) return;
      scheduled = true;
      window.setTimeout(() => {
        scheduled = false;
        run(options);
      }, 500);
    };

    const listRoot = () =>
      document.querySelector('#messageViewScroll') ||
      document.querySelector('#messageView') ||
      document.querySelector('#messageViewContainer');

    const isMessageListMutationTarget = (targetEl) => {
      if (!targetEl) return false;
      if (targetEl.closest?.(`[${TRANS_BLOCK_ATTR}="1"]`)) return false;
      return !!(
        targetEl.closest?.('#messageViewScroll') ||
        targetEl.closest?.('#messageView') ||
        targetEl.closest?.('#messageViewContainer') ||
        targetEl.closest?.('.chat-message')
      );
    };

    const observer = new MutationObserver((mutations) => {
      let shouldRun = false;
      for (const mutation of mutations) {
        const targetEl = mutation.target instanceof Element ? mutation.target : mutation.target?.parentElement;
        if (!isMessageListMutationTarget(targetEl)) continue;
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
      if (root !== observedRoot) {
        observer.disconnect();
        observedRoot = root;
        observer.observe(root, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      }
    };

    const onConversationChanged = () => {
      resetTranslationStateForConversationSwitch();
      bindObserver();
      window.setTimeout(() => run({ force: true }), 250);
      window.setTimeout(() => run({ force: true }), 900);
      window.setTimeout(() => run({ force: true }), 1800);
    };

    run();
    bindObserver();
    ctx.addEventListenerOnConversationChange?.(onConversationChanged);
    ctx.addEventListenerOnRouteChange?.(() => {
      resetTranslationStateForConversationSwitch();
      bindObserver();
      window.setTimeout(() => run({ force: true }), 250);
    });
    window.addEventListener('chat365-zalo-sent-original-cache-updated', () => scheduleRun());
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
