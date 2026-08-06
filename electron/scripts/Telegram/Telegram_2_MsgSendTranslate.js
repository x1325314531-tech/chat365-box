/**
 * Telegram 发送侧翻译：6 种模式，拦截 Send 按钮与 Enter。
 */
(() => {
  const ctx = window.__chat365_telegram_ctx;
  if (!ctx?.ipc) return;
  if (window._state_telegram_?.sendTranslateBound) return;
  (window._state_telegram_ = window._state_telegram_ || {}).sendTranslateBound = true;

  const ipc = ctx.ipc;
  const FT = window.Chat365FyType;
  if (!FT || typeof window.createChat365TranslateSendUi !== 'function') return;

  const normalizeFyType =
    typeof window.Chat365NormalizeFyType === 'function'
      ? window.Chat365NormalizeFyType
      : (value) => {
          const raw = Number(value);
          return [0, 1, 2, 3, 5, 6, 7, 9].includes(raw) ? raw : 1;
        };

  const TG_FY_OPTIONS = [
    { value: FT.NONE_CHECK_CN, label: '不翻译' },
    { value: FT.NORMAL_GOOGLE_DEEPL_PREVIEW, label: '谷歌DEEPL互译' },
    { value: FT.NORMAL_DIRECT, label: '普通翻译(直发)' },
    { value: FT.NORMAL_PREVIEW, label: '普通翻译(预览)' },
    { value: FT.AI_DIRECT, label: 'AI翻译(直发)' },
    { value: FT.AI_PREVIEW, label: 'AI翻译(预览)' },
    { value: FT.AI_POLISH, label: 'AI翻译(润色)' },
  ];

  let currentFyType = FT.NORMAL_PREVIEW;
  let translateConfigNewCache = null;
  let translateConfigNewCacheSessionKey = '';
  let allowNativeSendOnce = false;
  let pendingNativeSendText = '';
  let isProcessingSend = false;
  let sendTranslateBlockUntil = 0;
  const NATIVE_SEND_EVENT_FLAG = '__chat365_tg_native_send__';
  const NATIVE_SEND_BYPASS_MS = 700;
  let pendingComposerTranslation = null;
  let pendingAttachmentSendScroll = false;
  const clearPendingComposerTranslation = () => {
    pendingComposerTranslation = null;
  };

  const readComposerTextForSend = () => normalizeSendText(ctx.getTelegramComposerText?.());

  const TELEGRAM_NORMAL_PREVIEW_PANEL_ID = '__chat365_telegram_normal_translate__';
  const getTelegramNormalPreviewPanel = () => document.getElementById(TELEGRAM_NORMAL_PREVIEW_PANEL_ID);
  const isTelegramNormalPreviewPanelVisible = () => {
    const node = getTelegramNormalPreviewPanel();
    return !!(node && node.style.display !== 'none');
  };
  let syncTelegramNormalPreviewFromDom = () => {};
  let isTelegramNormalPreviewVisible = () => isTelegramNormalPreviewPanelVisible();

  const overlay =
    typeof ctx.createTelegramSendTranslateLoadingOverlay === 'function'
      ? ctx.createTelegramSendTranslateLoadingOverlay({
          getElement_ChatInputWrap: () =>
            ctx.getTelegramComposeInputWrap?.() || ctx.getElement_ChatInputWrap?.(),
        })
      : { beginSession: () => {}, endSession: () => {}, hideImmediate: () => {} };

  const isComposerTarget = (target) => {
    if (!target) return false;
    if (target.id === 'editable-message-text-modal') return true;
    if (target.id === 'editable-message-text') return true;
    return target === ctx.getElement_ChatInput?.() || !!target.closest?.('#editable-message-text-modal');
  };

  const isSendButtonTarget = (target) => {
    if (!target) return false;
    if (ctx.isAttachmentModalOpen?.()) {
      const modalSend = ctx.getElement_AttachmentModalSendBtn?.();
      if (modalSend && (target === modalSend || modalSend.contains(target))) return true;
      const inModal = target.closest?.('.modal-dialog, .Modal, [role="dialog"]');
      const sendBtn = target.closest?.('button');
      if (inModal && sendBtn?.querySelector?.('.icon-new-send')) return true;
    }
    if (target.closest?.('div.Composer button .icon-new-send')) return true;
    return !!target.closest?.('button[title="Send Message"]');
  };

  const shouldInterceptSendForTranslate = () => !!normalizeSendText(ctx.getTelegramComposerText?.());

  const isAttachmentModalFileOnlySend = () =>
    !!ctx.isAttachmentModalOpen?.() && !normalizeSendText(ctx.getTelegramComposerText?.());

  const shouldPassthroughNativeSendWithScroll = (text = '') => {
    const normalized = normalizeSendText(text);
    if (isAttachmentModalFileOnlySend()) return true;
    return !!normalized && !!ctx.shouldSkipTranslateContent?.(normalized);
  };

  const blockNativeSendPointer = (event) => {
    event.stopPropagation();
    event.stopImmediatePropagation();
  };

  const onSendPointerDown = (event) => {
    if (!isSendButtonTarget(event.target)) return;
    if (allowNativeSendOnce && pendingNativeSendText) {
      const current = normalizeSendText(ctx.getTelegramComposerText?.());
      if (current === pendingNativeSendText) return;
    }
    if (!mustBlockNativeSendPointerForTranslate()) return;
    blockNativeSendPointer(event);
  };

  const getSessionKey = () => String(ctx.buildTelegramTranslateSessionKey?.() || '').trim();
  const optionalSessionKeyPayload = () => {
    const sessionKey = getSessionKey();
    return sessionKey ? { sessionKey } : {};
  };
  const getCurrentFyType = () => normalizeFyType(currentFyType);
  const setFyType = (value) => { currentFyType = normalizeFyType(value); };
  const shouldShowLoading = () =>
    [
      FT.NORMAL_DIRECT,
      FT.NORMAL_PREVIEW,
      FT.NORMAL_GOOGLE_DEEPL_PREVIEW,
      FT.AI_DIRECT,
      FT.AI_PREVIEW,
      FT.AI_POLISH,
    ].includes(getCurrentFyType());

  const containsChineseText = (text) => /[\u3400-\u9fff]/.test(String(text || ''));

  const normalizeSendText = (value) =>
    String(value || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n/g, '\n')
      .replace(/\s+/g, ' ')
      .trim();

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

  const persistFyTypeToConfigNew = async (fyType) => {
    const sessionKey = getSessionKey();
    if (!sessionKey) return;
    try {
      await ipc.invoke('controller.translateConfigCtr.saveFyTypeByPlatform', {
        platform: ctx.getPlatform(),
        sessionKey,
        fyType: Number(fyType),
      });
    } catch (_) {}
  };

  const hydrateFyTypeFromConfigNew = async () => {
    const cfg = await fetchTranslateConfigNew({ force: true });
    const saved = Number(cfg?.uiState?.fyType);
    if (
      [
        FT.LEGACY_NONE,
        FT.NORMAL_DIRECT,
        FT.NORMAL_PREVIEW,
        FT.NORMAL_GOOGLE_DEEPL_PREVIEW,
        FT.AI_DIRECT,
        FT.AI_PREVIEW,
        FT.AI_POLISH,
        FT.NONE_CHECK_CN,
      ].includes(saved)
    ) {
      currentFyType = saved;
    }
    return currentFyType;
  };

  const switchFyTypeForDoSomething = (value) => {
    currentFyType = normalizeFyType(value);
    translateConfigNewCache = null;
    clearPendingComposerTranslation();
    persistFyTypeToConfigNew(currentFyType).catch(() => {});
  };

  const getAiPolishShowZh = () => !!(window._state_telegram_ && window._state_telegram_.aiRecommendShowZh);
  const setAiPolishShowZh = (value) => { (window._state_telegram_ = window._state_telegram_ || {}).aiRecommendShowZh = !!value; };

  const notify = (message, type = 'is-warning') => {
    try { window.electronAPI?.showNotification?.({ message, type, duration: 1500 }); } catch (_) {}
  };

  const validateTranslatedTextBeforeSend = async (text) => {
    const cfg = await fetchTranslateConfigNew();
    if (cfg?.sendSettings?.send_blockChinese && containsChineseText(text)) {
      notify('翻译结果有中文，禁止发送', 'is-warning');
      return false;
    }
    return true;
  };

  const fetchAiPolishZhOne = async (index, sharedFromLang) => {
    const { options } = translateUi.getAiPolishTranslateState();
    const text = options[index];
    if (!text?.trim()) return;
    let fromLang = sharedFromLang ?? (await fetchTranslateConfigNew())?.sendSettings?.send_languageTarget ?? 'en';
    try {
      const res = await ctx.invokeWithPlatform('controller.translateWorkCtr.normalTranslate', {
        content: String(text).trim(),
        fromLang,
        toLang: 'zh',
        skipChineseBlock: true,
        ...optionalSessionKeyPayload(),
      });
      const zhText = String(res?.data?.translatedContent || '').trim();
      translateUi.setAiPolishZhLineState(index, res?.success && zhText ? { status: 'ok', text: zhText } : { status: 'error', msg: res?.msg || '翻译失败' });
    } catch (e) {
      translateUi.setAiPolishZhLineState(index, { status: 'error', msg: e?.message || '翻译异常' });
    }
    translateUi.updateAiPolishZhRow(index);
  };

  const syncAiPolishZhLines = async () => {
    if (!getAiPolishShowZh()) return;
    const { options } = translateUi.getAiPolishTranslateState();
    const cfg = await fetchTranslateConfigNew();
    const fromLang = cfg?.sendSettings?.send_languageTarget || 'en';
    await Promise.all(options.map((_, i) => fetchAiPolishZhOne(i, fromLang)));
  };

  /** 发送成功后写入 translate_cache_receive，供消息列表接收翻译命中缓存 */
  const saveSentMessageToReceiveCache = async (sentText, originalText) => {
    const content = normalizeSendText(sentText);
    const translatedContent = normalizeSendText(originalText);
    if (!content || !translatedContent || content === translatedContent) return;
    try {
      await ctx.invokeWithPlatform('controller.translateWorkCtr.saveReceiveTranslateCache', {
        content,
        translatedContent,
        ...optionalSessionKeyPayload(),
      });
    } catch (_) {}
  };

  const resolveSendOriginalText = (explicitSource = '', { polishIndex } = {}) => {
    if (getCurrentFyType() === FT.AI_POLISH && getAiPolishShowZh()) {
      translateUi.syncAiPolishOptionsFromDom?.();
      const state = translateUi.getAiPolishTranslateState?.() || {};
      const idx = Number.isFinite(Number(polishIndex)) ? Number(polishIndex) : Number(state.selectedIndex);
      const zhStates = translateUi.getAiPolishZhLineState?.() || [];
      const st = Number.isFinite(idx) && idx >= 0 ? zhStates[idx] : null;
      const zhText = st?.status === 'ok' ? normalizeSendText(st.text) : '';
      if (zhText) return zhText;
    }
    return (
      normalizeSendText(explicitSource) ||
      normalizeSendText(translateUi.getNormalTranslateState?.().normalTranslateSource) ||
      normalizeSendText(translateUi.getAiPolishTranslateState?.().aiPolishTranslateSource) ||
      ''
    );
  };

  const sendAiPolishSelectedText = async (index) => {
    if (translateUi.isAiPolishSending?.()) return;
    translateUi.setAiPolishSending?.(true);
    try {
      if (Number.isFinite(Number(index))) translateUi.setAiPolishSelectedIndex(Number(index));
      const selected = normalizeSendText(translateUi.getSelectedAiPolishText?.());
      if (!selected) {
        notify('AI 推荐为空', 'is-warning');
        return;
      }
      const aiSource = normalizeSendText(translateUi.getAiPolishTranslateState?.().aiPolishTranslateSource);
      await sendTranslatedText(selected, { closeAiPolish: true, sourceText: aiSource, polishIndex: index });
    } finally {
      window.setTimeout(() => translateUi.setAiPolishSending?.(false), 180);
    }
  };

  const rememberPendingComposerTranslation = (source, translated) => {
    const src = normalizeSendText(source);
    const tr = normalizeSendText(translated);
    if (!src || !tr || src === tr) {
      pendingComposerTranslation = null;
      return;
    }
    pendingComposerTranslation = { source: src, translated: tr };
  };

  const sendTranslatedText = async (
    text,
    { closeNormal = false, closeAiPolish = false, sourceText = '', polishIndex, receiveCacheOriginal, skipReceiveCache = false } = {},
  ) => {
    const translated = normalizeSendText(text);
    if (!translated) return false;
    if (!(await validateTranslatedTextBeforeSend(translated))) return true;
    const receiveCacheOriginalText =
      receiveCacheOriginal !== undefined
        ? normalizeSendText(receiveCacheOriginal)
        : resolveSendOriginalText(sourceText, { polishIndex });
    sendTranslateBlockUntil = Date.now() + NATIVE_SEND_BYPASS_MS;
    overlay.hideImmediate?.();
    const composer =
      ctx.getElement_AttachmentModalCaptionInput?.() || ctx.getTelegramComposerElement?.();
    const ok = await ctx.replaceTelegramComposerText?.(composer, translated);
    if (ok === false) {
      notify('译文写入失败', 'is-warning');
      return true;
    }
    rememberPendingComposerTranslation(receiveCacheOriginalText, translated);
    ctx.focusChatInputCaretEnd?.(composer);
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
    await new Promise((resolve) => window.setTimeout(resolve, ctx.isAttachmentModalOpen?.() ? 260 : 100));
    if (closeNormal) {
      translateUi.resetNormalTranslate();
      clearPendingComposerTranslation();
    }
    if (closeAiPolish) {
      translateUi.hideAiPolishTranslateDialog();
      clearPendingComposerTranslation();
    }
    const actualInComposer = readComposerTextForSend();
    await triggerNativeSend(actualInComposer || translated);
    if (!skipReceiveCache) {
      void saveSentMessageToReceiveCache(translated, receiveCacheOriginalText);
    }
    return true;
  };

  const focusActiveComposer = () => {
    ctx.focusChatInputCaretEnd?.(ctx.getTelegramComposerElement?.());
  };

  const ATTACHMENT_MODAL_PREVIEW_MIN_WIDTH = 385;

  const placeAttachmentModalTranslatePanel = (panelEl, composerEl) => {
    if (!ctx.isAttachmentModalOpen?.()) return false;
    const anchor =
      ctx.getElement_AttachmentModalCaptionWrap?.() ||
      ctx.getElement_AttachmentModalCaptionInput?.() ||
      composerEl;
    if (!anchor) return false;
    const rect = anchor.getBoundingClientRect();
    if (!rect.width) return false;
    const left = Math.max(12, rect.left);
    const width = Math.min(
      Math.max(ATTACHMENT_MODAL_PREVIEW_MIN_WIDTH, rect.width),
      window.innerWidth - left - 12,
    );
    const bottom = Math.max(10, window.innerHeight - rect.top + 10);
    panelEl.style.position = 'fixed';
    panelEl.style.left = `${left}px`;
    panelEl.style.width = `${width}px`;
    panelEl.style.bottom = `${bottom}px`;
    panelEl.style.right = 'auto';
    panelEl.style.top = 'auto';
    return true;
  };

  const trySendIfPreviewReady = async (sourceText) => {
    syncTelegramNormalPreviewFromDom();
    const raw = normalizeSendText(sourceText);
    const state = translateUi.getNormalTranslateState();
    const previewText = normalizeSendText(state.normalTranslateCurrentText || state.normalTranslateTranslation);
    const previewSource = normalizeSendText(state.normalTranslateSource);
    const pending = pendingComposerTranslation;
    const confirmSend = (text, original) =>
      sendTranslatedText(text, { closeNormal: true, sourceText: original });

    if (previewText) {
      if (raw === previewText) return confirmSend(previewText, previewSource);
      if (previewSource && raw === previewSource) return confirmSend(previewText, previewSource);
      if (isTelegramNormalPreviewVisible() && previewSource) {
        return confirmSend(previewText, previewSource);
      }
    }
    if (pending?.translated) {
      if (raw === pending.translated) return confirmSend(pending.translated, pending.source);
      if (raw === pending.source) return confirmSend(pending.translated, pending.source);
    }
    return false;
  };

  const trySendIfAiPolishReady = async (sourceText) => {
    if (translateUi.hasActiveAiPolishTranslateDialog?.()) {
      await sendAiPolishSelectedText();
      return true;
    }
    const raw = normalizeSendText(sourceText);
    const polishState = translateUi.getAiPolishTranslateState();
    const polishSource = normalizeSendText(polishState.aiPolishTranslateSource);
    const selected = normalizeSendText(translateUi.getSelectedAiPolishText?.());
    if (selected && raw === selected) {
      return sendTranslatedText(selected, { closeAiPolish: true, sourceText: polishSource });
    }
    if (polishSource && polishSource === raw && selected) {
      return sendTranslatedText(selected, { closeAiPolish: true, sourceText: polishSource });
    }
    return false;
  };

  const tryConfirmTranslationBeforeRetranslate = async (sourceText) => {
    const mode = getCurrentFyType();
    if (mode === FT.AI_POLISH) return trySendIfAiPolishReady(sourceText);
    if ([FT.NORMAL_DIRECT, FT.NORMAL_PREVIEW, FT.NORMAL_GOOGLE_DEEPL_PREVIEW, FT.AI_DIRECT, FT.AI_PREVIEW].includes(mode)) {
      return trySendIfPreviewReady(sourceText);
    }
    return false;
  };

  const shouldHandleSendKeydown = (target) => {
    if (isComposerTarget(target)) return true;
    if (isTelegramNormalPreviewVisible()) return true;
    if (translateUi.hasActiveAiPolishTranslateDialog?.()) return true;
    return false;
  };

  const sendNormalPreviewSelectedText = async () => {
    const sourceText = normalizeSendText(ctx.getTelegramComposerText?.());
    if (!sourceText) return;
    await trySendIfPreviewReady(sourceText);
  };

  const translateUi = window.createChat365TranslateSendUi({
    platform: 'Telegram',
    idPrefix: 'telegram',
    themeColor: '#3390ec',
    typeSelectorBottomOffset: 2,
    fyOptions: TG_FY_OPTIONS,
    getCurrentFyType,
    setFyType,
    switchFyTypeForDoSomething,
    onFyTypeChanged: clearPendingComposerTranslation,
    getThreadComposer: ctx.getThreadComposer,
    getComposerElement: ctx.getTelegramComposerElement,
    focusComposerCaretEnd: ctx.focusChatInputCaretEnd,
    getAiPolishShowZh,
    setAiPolishShowZh,
    fetchAiPolishZhOne,
    syncAiPolishZhLines,
    hideLoadingOverlay: () => overlay.hideImmediate?.(),
    onAiPolishSendClick: sendAiPolishSelectedText,
    onNormalPreviewSendClick: sendNormalPreviewSelectedText,
    placePanelNearComposer: placeAttachmentModalTranslatePanel,
    onGearClick: () => {
      ipc.send('open-ai-drawer', {
        source: 'Telegram_2_MsgSendTranslate.gear',
        platform: ctx.SHELL_PLATFORM || 'Telegram',
        target: 'send',
        chatId: String(ctx.getContent_ChatId_CurrentChat?.() || '').trim(),
        sessionKey: getSessionKey(),
      });
    },
  });

  isTelegramNormalPreviewVisible = () => {
    if (!isTelegramNormalPreviewPanelVisible()) return false;
    const state = translateUi.getNormalTranslateState?.() || {};
    return !!normalizeSendText(state.normalTranslateSource);
  };

  syncTelegramNormalPreviewFromDom = () => {
    if (!isTelegramNormalPreviewVisible()) return;
    const textEl = getTelegramNormalPreviewPanel()?.querySelector('[data-preview-text]');
    if (!textEl) return;
    const next = normalizeSendText(textEl.innerText || textEl.textContent || '');
    if (!next) return;
    const state = translateUi.getNormalTranslateState();
    const source = normalizeSendText(state.normalTranslateSource);
    if (!source) return;
    translateUi.setNormalTranslateState(source, state.normalTranslateTranslation, next);
  };

  const normalTranslate = (content) =>
    ctx.invokeWithPlatform('controller.translateWorkCtr.normalTranslate', {
      content,
      fyType: getCurrentFyType(),
      translatePlatform: 'Google',
      ...optionalSessionKeyPayload(),
    });

  const aiTranslateSimple = (content) =>
    ctx.invokeWithPlatform('controller.translateWorkCtr.aiTranslateSimple', { content, ...optionalSessionKeyPayload() });

  const aiTranslatePolishAndSuggest = (content) =>
    ctx.invokeWithPlatform('controller.translateWorkCtr.aiTranslatePolishAndSuggest', {
      content,
      suggestionCount: 3,
      fyType: FT.AI_POLISH,
      history: typeof ctx.getLatestConversationMessageTexts === 'function' ? ctx.getLatestConversationMessageTexts(3) : [],
      ...optionalSessionKeyPayload(),
    });

  const extractAiText = (res) =>
    String(res?.data?.content || res?.data?.translatedContent || res?.data?.translation || res?.data?.text || '').trim();

  const extractTranslateText = (res) =>
    String(
      (typeof res?.data === 'string' ? res.data : '') ||
        res?.data?.data ||
        res?.data?.translatedContent ||
        res?.data?.translation ||
        res?.data?.text ||
        '',
    ).trim();

  const fetchDeepLCompareText = async (sourceText) => {
    const text = String(sourceText || '').trim();
    if (!text || typeof window.electronAPI?.translateText !== 'function') return '';
    try {
      const cfg = await fetchTranslateConfigNew();
      const receive = cfg?.receiveSettings || {};
      const fromLang = String(receive.rec_LanguageSource || 'en').trim() || 'en';
      const targetLang = String(receive.rec_LanguageTarget || 'zh').trim() || 'zh';
      const res = await window.electronAPI.translateText({
        text,
        targetLang,
        fromLang,
        local: fromLang,
        target: targetLang,
        platform: 'Deepl',
      });
      if (res?.success === false || (res?.code && Number(res.code) !== 200)) return '';
      return extractTranslateText(res);
    } catch (_) {
      return '';
    }
  };

  const clearNativeSendBypass = () => {
    allowNativeSendOnce = false;
    pendingNativeSendText = '';
  };

  const armNativeSendBypass = (expectedText = '') => {
    pendingNativeSendText = normalizeSendText(expectedText);
    allowNativeSendOnce = true;
    sendTranslateBlockUntil = Date.now() + NATIVE_SEND_BYPASS_MS;
  };

  const isSendInteractionBlocked = () => {
    if (allowNativeSendOnce) return false;
    return (
      isProcessingSend ||
      translateUi.isAiPolishSending?.() === true ||
      Date.now() < sendTranslateBlockUntil
    );
  };

  const tryConsumeNativeSendBypass = () => {
    if (!allowNativeSendOnce) return false;
    const expected = pendingNativeSendText;
    const current = readComposerTextForSend();
    if (!expected || current === expected) {
      allowNativeSendOnce = false;
      pendingNativeSendText = '';
      scheduleScrollAfterMessageSend();
      return true;
    }
    return false;
  };

  const mustBlockNativeSendPointerForTranslate = () => {
    if (allowNativeSendOnce) return false;
    if (!shouldInterceptSendForTranslate()) return false;
    if (shouldPassthroughNativeSendWithScroll(ctx.getTelegramComposerText?.())) return false;
    return true;
  };

  const dispatchComposerEnter = (input) => {
    if (!input) return;
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
    });
    event[NATIVE_SEND_EVENT_FLAG] = true;
    input.dispatchEvent(event);
  };

  const clickAttachmentModalSendBtn = (btn) => {
    if (!btn) return false;
    try {
      btn.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window, button: 0 }),
      );
      btn.dispatchEvent(
        new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window, button: 0 }),
      );
      btn.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }),
      );
      return true;
    } catch (_) {
      try {
        btn.click();
        return true;
      } catch (_) {
        return false;
      }
    }
  };

  const scheduleScrollAfterMessageSend = () => {
    [ 500, 1000].forEach((ms) => ctx.scheduleScrollTelegramConversationToBottom?.(ms));
  };

  const triggerNativeSend = async (expectedText = '') => {
    overlay.hideImmediate?.();
    const attempt = () => {
      const expected = normalizeSendText(expectedText || readComposerTextForSend());
      armNativeSendBypass(expected);
      if (ctx.isAttachmentModalOpen?.()) {
        const btn = ctx.getElement_AttachmentModalSendBtn?.();
        if (clickAttachmentModalSendBtn(btn)) return true;
        dispatchComposerEnter(ctx.getElement_AttachmentModalCaptionInput?.());
        return true;
      }
      const btn = ctx.getElement_ChatSendBtn?.();
      if (btn) {
        btn.click();
        return true;
      }
      dispatchComposerEnter(ctx.getTelegramComposerElement?.());
      return true;
    };

    attempt();
    if (ctx.isAttachmentModalOpen?.()) pendingAttachmentSendScroll = true;
    scheduleScrollAfterMessageSend();
    await new Promise((resolve) => window.setTimeout(resolve, 300));
    if (ctx.isAttachmentModalOpen?.()) {
      attempt();
      scheduleScrollAfterMessageSend();
    }
    window.setTimeout(clearNativeSendBypass, NATIVE_SEND_BYPASS_MS);
  };

  const nativeSend = async (expectedText = '') => {
    await triggerNativeSend(expectedText);
  };

  const processSend = async () => {
    if (isSendInteractionBlocked()) return;
    if (isProcessingSend) return;
    const sourceText = normalizeSendText(ctx.getTelegramComposerText?.());
    if (!sourceText) return;
    if (ctx.shouldSkipTranslateContent?.(sourceText)) { await nativeSend(sourceText); return; }
    isProcessingSend = true;
    try {
      const mode = getCurrentFyType();
      if ([FT.NORMAL_DIRECT, FT.NORMAL_PREVIEW, FT.NORMAL_GOOGLE_DEEPL_PREVIEW, FT.AI_DIRECT, FT.AI_PREVIEW, FT.AI_POLISH].includes(mode)) {
        if (await tryConfirmTranslationBeforeRetranslate(sourceText)) return;
      }
      if (mode === FT.NONE || mode === FT.NONE_CHECK_CN) {
        const cfg = await fetchTranslateConfigNew();
        if (mode === FT.NONE_CHECK_CN && cfg?.sendSettings?.send_blockChinese && containsChineseText(sourceText)) {
          notify('输入框含有中文，被禁止发送', 'is-danger');
          return;
        }
        await nativeSend(sourceText);
      } else if (mode === FT.NORMAL_DIRECT) {
        const res = await normalTranslate(sourceText);
        const translated = normalizeSendText(res?.data?.translatedContent);
        if (!res?.success || !translated) { notify(res?.msg || '翻译失败', 'is-danger'); return; }
        await sendTranslatedText(translated, { sourceText });
      } else if (mode === FT.NORMAL_PREVIEW || mode === FT.NORMAL_GOOGLE_DEEPL_PREVIEW) {
        const res = await normalTranslate(sourceText);
        const translated = normalizeSendText(res?.data?.translatedContent);
        if (!res?.success || !translated) { notify(res?.msg || '翻译失败', 'is-danger'); return; }
        translateUi.setNormalTranslateState(sourceText, translated, translated);
        rememberPendingComposerTranslation(sourceText, translated);
        if (mode === FT.NORMAL_GOOGLE_DEEPL_PREVIEW) {
          translateUi.showNormalTranslateDialog(translated, ctx.getTelegramComposerElement?.(), {
            compareLabel: 'DeepL回译',
            compareText: await fetchDeepLCompareText(translated),
          });
        } else {
          translateUi.showNormalTranslateDialog(translated, ctx.getTelegramComposerElement?.());
        }
        focusActiveComposer();
      } else if (mode === FT.AI_DIRECT) {
        const res = await aiTranslateSimple(sourceText);
        const translated = normalizeSendText(extractAiText(res));
        if (!res?.success || !translated) { notify(res?.msg || 'AI 翻译失败', 'is-danger'); return; }
        await sendTranslatedText(translated, { sourceText });
      } else if (mode === FT.AI_PREVIEW) {
        const res = await aiTranslateSimple(sourceText);
        const translated = normalizeSendText(extractAiText(res));
        if (!res?.success || !translated) { notify(res?.msg || 'AI 翻译失败', 'is-danger'); return; }
        translateUi.setNormalTranslateState(sourceText, translated, translated);
        rememberPendingComposerTranslation(sourceText, translated);
        translateUi.showNormalTranslateDialog(translated, ctx.getTelegramComposerElement?.());
        focusActiveComposer();
      } else if (mode === FT.AI_POLISH) {
        const res = await aiTranslatePolishAndSuggest(sourceText);
        const suggestions = Array.isArray(res?.data?.suggestions) ? res.data.suggestions : [];
        const candidateList = [...suggestions, extractAiText(res)].filter((t) => normalizeSendText(t));
        if (!res?.success || !candidateList.length) { notify(res?.msg || 'AI 翻译失败', 'is-danger'); return; }
        translateUi.setAiPolishTranslateSource(sourceText);
        translateUi.showAiPolishTranslateDialog(candidateList, ctx.getTelegramComposerElement?.());
        focusActiveComposer();
      }
    } finally {
      isProcessingSend = false;
    }
  };

  const runProcessSend = () => {
    if (shouldShowLoading()) overlay.beginSession();
    return processSend().finally(() => { if (shouldShowLoading()) overlay.endSession(); });
  };

  document.addEventListener('keydown', (event) => {
    if (event[NATIVE_SEND_EVENT_FLAG]) return;
    if (!shouldHandleSendKeydown(event.target)) return;
    if (event.target?.closest?.('[data-preview-text]')?.isContentEditable) return;
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    if (allowNativeSendOnce) {
      if (tryConsumeNativeSendBypass()) return;
      return;
    }
    if (tryConsumeNativeSendBypass()) return;
    const text = normalizeSendText(ctx.getTelegramComposerText?.());
    if (shouldPassthroughNativeSendWithScroll(text)) {
      scheduleScrollAfterMessageSend();
      if (isAttachmentModalFileOnlySend()) pendingAttachmentSendScroll = true;
      return;
    }
    if (isSendInteractionBlocked()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!text) return;
    event.preventDefault();
    event.stopPropagation();
    runProcessSend();
  }, true);

  document.addEventListener('pointerdown', onSendPointerDown, true);
  document.addEventListener('mousedown', onSendPointerDown, true);

  document.addEventListener('click', (event) => {
    if (!isSendButtonTarget(event.target)) return;
    if (allowNativeSendOnce) {
      if (tryConsumeNativeSendBypass()) return;
      return;
    }
    if (tryConsumeNativeSendBypass()) return;
    const text = normalizeSendText(ctx.getTelegramComposerText?.());
    if (shouldPassthroughNativeSendWithScroll(text)) {
      pendingAttachmentSendScroll = !!ctx.isAttachmentModalOpen?.();
      scheduleScrollAfterMessageSend();
      return;
    }
    if (isSendInteractionBlocked()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!text) return;
    event.preventDefault();
    event.stopPropagation();
    runProcessSend();
  }, true);

  document.addEventListener('input', (event) => {
    if (!isComposerTarget(event.target)) return;
    const state = translateUi.getNormalTranslateState();
    const source = normalizeSendText(state.normalTranslateSource);
    const now = normalizeSendText(ctx.getTelegramComposerText?.());
    if (source && now && now !== source) translateUi.resetNormalTranslate();
    const { aiPolishTranslateSource } = translateUi.getAiPolishTranslateState();
    if (aiPolishTranslateSource && now !== normalizeSendText(aiPolishTranslateSource)) {
      translateUi.hideAiPolishTranslateDialog?.();
    }
  }, true);

  ctx.showTypeSelector = () => translateUi.showTypeSelector();
  ctx.applyDefaultFyTypeFromPlatform = async () => {
    const fyType = await hydrateFyTypeFromConfigNew();
    translateUi.setDefaultFyTypeUi(fyType);
    return fyType;
  };
  ctx.hideNormalAndAiPolishTranslate = () => translateUi.hideNormalAndAiPolishTranslate();
  ctx.resetNormalTranslate = () => translateUi.resetNormalTranslate();

  ctx.addEventListenerOnRouteChange?.(() => {
    translateUi.hideNormalAndAiPolishTranslate();
    clearPendingComposerTranslation();
    overlay.hideImmediate?.();
    translateUi.positionTypeSelector();
    ctx.applyDefaultFyTypeFromPlatform?.().catch(() => {});
  });

  let attachmentModalWasOpen = false;
  let attachmentModalObserver = null;
  const onAttachmentModalVisibilityChange = () => {
    const open = !!ctx.isAttachmentModalOpen?.();
    if (open === attachmentModalWasOpen) return;
    const wasOpen = attachmentModalWasOpen;
    attachmentModalWasOpen = open;
    if (!open) {
      translateUi.hideNormalAndAiPolishTranslate();
      clearPendingComposerTranslation();
      if (wasOpen && pendingAttachmentSendScroll) {
        pendingAttachmentSendScroll = false;
        scheduleScrollAfterMessageSend();
        window.setTimeout(() => scheduleScrollAfterMessageSend(), 450);
      }
      return;
    }
    window.requestAnimationFrame(() => {
      void (async () => {
      const composer = ctx.getTelegramComposerElement?.();
      if (!composer) return;
      const state = translateUi.getNormalTranslateState();
      const previewText = String(state.normalTranslateCurrentText || state.normalTranslateTranslation || '').trim();
      if (previewText) {
        const source = String(state.normalTranslateSource || '').trim();
        translateUi.showNormalTranslateDialog(previewText, composer, {
          compareLabel: 'DeepL回译',
          compareText:
            getCurrentFyType() === FT.NORMAL_GOOGLE_DEEPL_PREVIEW
              ? await fetchDeepLCompareText(previewText)
              : '',
        });
      }
      if (translateUi.hasActiveAiPolishTranslateDialog?.()) {
        const { options } = translateUi.getAiPolishTranslateState();
        if (options?.length) translateUi.showAiPolishTranslateDialog(options, composer);
      }
      })();
    });
  };
  const watchAttachmentModal = () => {
    if (attachmentModalObserver) return;
    attachmentModalObserver = new MutationObserver(() => onAttachmentModalVisibilityChange());
    attachmentModalObserver.observe(document.body, { childList: true, subtree: true });
    onAttachmentModalVisibilityChange();
  };
  watchAttachmentModal();

  try {
    ipc.on('translate-config-updated', (_e, payload) => {
      if (String(payload?.platform || '').trim().toLowerCase() !== ctx.getPlatform()) return;
      if (payload?.type !== 'translateConfigNew') return;
      translateConfigNewCache = null;
      ctx.applyDefaultFyTypeFromPlatform?.().catch(() => {});
    });
  } catch (_) {}
})();
