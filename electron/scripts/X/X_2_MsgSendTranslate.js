/**
 * X DM 发送侧翻译：接入 common_ui_translate.js，拦截 textarea Enter / 发送按钮点击。
 */
(() => {
  const ctx = window.__chat365_x_ctx;
  if (!ctx?.ipc) return;
  if (window._state_x_?.sendTranslateBound) return;
  (window._state_x_ = window._state_x_ || {}).sendTranslateBound = true;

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

  /** X 下拉项：与 WhatsApp/Zalo 一致，含 AI翻译(预览) */
  const X_FY_OPTIONS = [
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
  let isProcessingSend = false;

  const SEND_TRANSLATE_LOADING_NOOP = {
    beginSession: () => {},
    endSession: () => {},
    hideImmediate: () => {},
  };
  const sendTranslateLoadingOverlay =
    typeof ctx.createXSendTranslateLoadingOverlay === 'function'
      ? ctx.createXSendTranslateLoadingOverlay({
          getElement_ChatInputWrap: () => ctx.getThreadComposer?.() || ctx.getElement_ChatInputWrap?.() || null,
        })
      : SEND_TRANSLATE_LOADING_NOOP;
  const beginSendTranslateLoadingSession = () => sendTranslateLoadingOverlay.beginSession();
  const endSendTranslateLoadingSession = () => sendTranslateLoadingOverlay.endSession();
  const hideSendTranslateLoadingOverlayImmediate = () => sendTranslateLoadingOverlay.hideImmediate?.();
  const shouldShowSendTranslateLoadingOnSend = () =>
    [
      FT.NORMAL_DIRECT,
      FT.NORMAL_PREVIEW,
      FT.NORMAL_GOOGLE_DEEPL_PREVIEW,
      FT.AI_DIRECT,
      FT.AI_PREVIEW,
      FT.AI_POLISH,
    ].includes(getCurrentFyType());

  const getSessionKey = () => String(ctx.buildXTranslateSessionKey?.() || '').trim();
  const optionalSessionKeyPayload = () => {
    const sessionKey = getSessionKey();
    return sessionKey ? { sessionKey } : {};
  };
  const getCurrentFyType = () => normalizeFyType(currentFyType);
  const setFyType = (value) => {
    currentFyType = normalizeFyType(value);
  };

  const containsChineseText = (text) => /[\u3400-\u9fff]/.test(String(text || ''));
  const BLOCKED_MESSAGES = {
    sourceChineseBlocked: '禁止发送中文！如要解除，请到右侧“翻译”设置中取消。',
    translatedChineseBlocked: '翻译结果有中文，禁止发送！重新翻译或编辑再发送。如要解除，请到设置中取消。',
  };

  const showBlockedSendNotification = (messageKey) => {
    notify(BLOCKED_MESSAGES[messageKey] || BLOCKED_MESSAGES.translatedChineseBlocked, 'is-warning');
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

  const persistFyTypeToConfigNew = async (fyType) => {
    const sessionKey = getSessionKey();
    if (!sessionKey) return;
    try {
      const ret = await ipc.invoke('controller.translateConfigCtr.saveFyTypeByPlatform', {
        platform: ctx.getPlatform(),
        sessionKey,
        fyType: Number(fyType),
      });
      if (ret?.success && ret.config && typeof ret.config === 'object') {
        translateConfigNewCache = ret.config;
        translateConfigNewCacheSessionKey = sessionKey;
      }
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
    const next = normalizeFyType(value);
    const prev = getCurrentFyType();
    currentFyType = next;
    if (prev !== next) {
      translateConfigNewCache = null;
      translateConfigNewCacheSessionKey = '';
      fetchTranslateConfigNew({ force: true }).catch(() => {});
    }
    persistFyTypeToConfigNew(next).catch(() => {});
  };

  const getAiPolishShowZh = () => !!(window._state_x_ && window._state_x_.aiRecommendShowZh);
  const setAiPolishShowZh = (value) => {
    (window._state_x_ = window._state_x_ || {}).aiRecommendShowZh = !!value;
  };

  const validateTranslatedTextBeforeSend = async (text) => {
    const cfg = await fetchTranslateConfigNew();
    if (cfg?.sendSettings?.send_blockChinese && containsChineseText(text)) {
      showBlockedSendNotification('translatedChineseBlocked');
      return false;
    }
    return true;
  };

  const fetchAiPolishZhOne = async (index, sharedFromLang) => {
    const { options } = translateUi.getAiPolishTranslateState();
    const text = options[index];
    if (!text || !String(text).trim()) {
      translateUi.setAiPolishZhLineState(index, { status: 'error', msg: '内容为空' });
      translateUi.updateAiPolishZhRow(index);
      return;
    }
    let fromLang = sharedFromLang;
    if (fromLang == null || fromLang === '') {
      const cfg = await fetchTranslateConfigNew();
      fromLang = cfg?.sendSettings?.send_languageTarget || 'en';
    }
    try {
      const res = await ctx.invokeWithPlatform('controller.translateWorkCtr.normalTranslate', {
        content: String(text).trim(),
        fromLang,
        toLang: 'zh',
        skipChineseBlock: true,
        ...optionalSessionKeyPayload(),
      });
      const zhText = String(res?.data?.translatedContent || '').trim();
      if (res?.success && zhText) {
        translateUi.setAiPolishZhLineState(index, { status: 'ok', text: zhText });
      } else {
        translateUi.setAiPolishZhLineState(index, { status: 'error', msg: res?.msg || '翻译失败' });
      }
    } catch (error) {
      translateUi.setAiPolishZhLineState(index, { status: 'error', msg: error?.message || '翻译异常' });
    }
    translateUi.updateAiPolishZhRow(index);
  };

  const syncAiPolishZhLines = async () => {
    if (!getAiPolishShowZh()) return;
    const { options } = translateUi.getAiPolishTranslateState();
    if (!options.length) return;
    const cfg = await fetchTranslateConfigNew();
    const fromLang = cfg?.sendSettings?.send_languageTarget || 'en';
    await Promise.all(options.map((_, index) => fetchAiPolishZhOne(index, fromLang)));
  };

  const sendAiPolishSelectedText = async (index) => {
    if (Number.isFinite(Number(index))) translateUi.setAiPolishSelectedIndex(Number(index));
    const selected = String(translateUi.getSelectedAiPolishText?.() || '').trim();
    if (!selected) {
      notify('AI 推荐为空，请重试', 'is-warning');
      return;
    }
    if (!(await validateTranslatedTextBeforeSend(selected))) return;
    await replaceComposerText(selected);
    translateUi.hideAiPolishTranslateDialog();
    nativeSend();
  };

  const translateUi = window.createChat365TranslateSendUi({
    platform: 'X',
    idPrefix: 'x',
    themeColor: '#000000',
    fyOptions: X_FY_OPTIONS,
    getCurrentFyType,
    setFyType,
    switchFyTypeForDoSomething,
    getThreadComposer: ctx.getThreadComposer,
    getComposerElement: ctx.getXComposerElement,
    focusComposerCaretEnd: ctx.focusChatInputCaretEnd,
    getAiPolishShowZh,
    setAiPolishShowZh,
    fetchAiPolishZhOne,
    syncAiPolishZhLines,
    hideLoadingOverlay: hideSendTranslateLoadingOverlayImmediate,
    onAiPolishSendClick: sendAiPolishSelectedText,
    onGearClick: () => {
      ipc.send('open-ai-drawer', {
        source: 'X_2_MsgSendTranslate.gear',
        platform: ctx.SHELL_PLATFORM || 'X',
        target: 'send',
        chatId: String(ctx.getContent_ChatId_CurrentChat?.() || '').trim(),
        sessionKey: getSessionKey(),
      });
    },
  });

  const normalTranslate = (content, extra = {}) =>
    ctx.invokeWithPlatform('controller.translateWorkCtr.normalTranslate', {
      content,
      fyType: getCurrentFyType(),
      translatePlatform: 'Google',
      ...optionalSessionKeyPayload(),
      ...extra,
    });

  const aiTranslateSimple = (content) =>
    ctx.invokeWithPlatform('controller.translateWorkCtr.aiTranslateSimple', {
      content,
      ...optionalSessionKeyPayload(),
    });

  const aiTranslatePolishAndSuggest = (content) =>
    ctx.invokeWithPlatform('controller.translateWorkCtr.aiTranslatePolishAndSuggest', {
      content,
      suggestionCount: 3,
      fyType: FT.AI_POLISH,
      history:
        typeof ctx.getLatestConversationMessageTexts === 'function'
          ? ctx.getLatestConversationMessageTexts(3, { filterPureEmoji: true, filterPureNumber: false })
          : [],
      ...optionalSessionKeyPayload(),
    });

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

  const notify = (message, type = 'is-warning') => {
    try {
      window.electronAPI?.showNotification?.({ message, type, duration: 1500 });
    } catch (_) {}
  };

  const replaceComposerText = async (text) => {
    const input = ctx.getXComposerElement?.();
    const ok = await ctx.replaceXComposerText?.(input, text);
    return ok !== false;
  };

  const nativeSend = () => {
    const input = ctx.getXComposerElement?.();
    if (!input) return;
    allowNativeSendOnce = true;
    const btn = ctx.getElement_ChatSendBtn?.();
    if (btn) {
      btn.click();
      window.setTimeout(() => {
        allowNativeSendOnce = false;
      }, 300);
      return;
    }
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
      }),
    );
    window.setTimeout(() => {
      allowNativeSendOnce = false;
    }, 300);
  };

  const personaImageFileCache = new Map();
  const rememberPersonaImageFile = (key, file) => {
    personaImageFileCache.set(key, { file, cachedAt: Date.now() });
    while (personaImageFileCache.size > 12) {
      const firstKey = personaImageFileCache.keys().next().value;
      if (!firstKey) break;
      personaImageFileCache.delete(firstKey);
    }
    return file;
  };
  const getPersonaImageFileName = (url = '', mime = '') => {
    const mimeExt = String(mime || '').split('/')[1] || '';
    const ext = (mimeExt || 'png').replace(/[^a-z0-9]+/gi, '').toLowerCase() || 'png';
    try {
      const base = decodeURIComponent(new URL(String(url || ''), window.location.href).pathname.split('/').pop() || '')
        .replace(/[^\w.-]+/g, '_')
        .slice(0, 90);
      if (/\.[a-z0-9]{2,5}$/i.test(base)) return base;
    } catch (_) {}
    return `chat365-persona-${Date.now()}.${ext}`;
  };
  const personaImageDataUrlToFile = (dataUrl, sourceUrl = '') => {
    const [header = '', body = ''] = String(dataUrl || '').split(',');
    const mime = header.match(/^data:([^;]+);base64$/i)?.[1] || 'image/png';
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new File([bytes], getPersonaImageFileName(sourceUrl, mime), { type: mime });
  };
  const fetchPersonaImageFileBySession = async (url) => {
    const invoke = window.electronAPI?.ipcRenderer?.invoke;
    if (typeof invoke !== 'function') return null;
    let res = await invoke('persona-image-url-to-temp-file', { url });
    if (!res?.success) res = await invoke('session-image-to-data-url', { url });
    const dataUrl = String(res?.dataUrl || '').trim();
    if (!res?.success || !dataUrl) throw new Error(res?.msg || 'session image download failed');
    return personaImageDataUrlToFile(dataUrl, url);
  };
  const fetchPersonaImageFile = async (imageUrl) => {
    const url = String(imageUrl || '').trim();
    if (!url) throw new Error('empty image url');
    const cached = personaImageFileCache.get(url);
    if (cached?.file instanceof File) {
      cached.cachedAt = Date.now();
      return cached.file;
    }
    try {
      const res = await fetch(url, { credentials: 'omit', cache: 'force-cache' });
      if (!res.ok) throw new Error(`download image failed: ${res.status}`);
      const blob = await res.blob();
      const mime = String(blob.type || 'image/png');
      if (!/^image\//i.test(mime)) throw new Error(`not an image: ${mime || 'unknown'}`);
      return rememberPersonaImageFile(url, new File([blob], getPersonaImageFileName(url, mime), { type: mime }));
    } catch (error) {
      const file = await fetchPersonaImageFileBySession(url);
      if (file) return rememberPersonaImageFile(url, file);
      throw error;
    }
  };
  const createPersonaImageDataTransfer = (file) => {
    const transfer = new DataTransfer();
    transfer.items.add(file);
    return transfer;
  };
  const dispatchPersonaImagePaste = (target, file) => {
    if (!target || !(file instanceof File)) return false;
    target.focus?.();
    ctx.focusChatInputCaretEnd?.();
    const transfer = createPersonaImageDataTransfer(file);
    let event = null;
    try {
      event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer });
    } catch (_) {
      event = new Event('paste', { bubbles: true, cancelable: true });
    }
    try { Object.defineProperty(event, 'clipboardData', { value: transfer }); } catch (_) {}
    try { Object.defineProperty(event, 'dataTransfer', { value: transfer }); } catch (_) {}
    return target.dispatchEvent(event);
  };
  const getXImageFileInput = () => {
    const composer = ctx.getThreadComposer?.() || ctx.getElement_ChatInputWrap?.() || document;
    return (
      composer.querySelector?.('input[type="file"][accept*="image"]') ||
      composer.querySelector?.('input[type="file"]') ||
      document.querySelector('input[type="file"][accept*="image"]') ||
      document.querySelector('input[type="file"]')
    );
  };
  const fallbackPersonaImageFileInput = (file) => {
    const input = getXImageFileInput();
    if (!input || !(file instanceof File)) return false;
    const transfer = createPersonaImageDataTransfer(file);
    try {
      input.files = transfer.files;
    } catch (_) {
      try { Object.defineProperty(input, 'files', { value: transfer.files, configurable: true }); } catch (_) { return false; }
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };
  const hasPersonaImageReadyToSend = () => {
    const composer = ctx.getThreadComposer?.() || ctx.getElement_ChatInputWrap?.();
    if (!composer) return false;
    if (composer.querySelector?.('img[src^="blob:"], img[src^="data:"], video[src^="blob:"], canvas')) return true;
    if (composer.querySelector?.('[data-testid*="media"], [data-testid*="attachment"], [aria-label*="Remove" i]')) return true;
    return !!getXImageFileInput()?.files?.length;
  };
  const waitPersonaImageReadyToSend = async (timeoutMs = 12000) => {
    const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      if (hasPersonaImageReadyToSend() && ctx.getElement_ChatSendBtn?.()) return true;
      await wait(200);
    }
    return false;
  };
  const sendPersonaImageNative = async () => {
    const btn = ctx.getElement_ChatSendBtn?.();
    if (!btn) return false;
    ctx.prepareNativeXSend?.();
    btn.click();
    return true;
  };

  const handleNoneMode = async (sourceText) => {
    if (getCurrentFyType() !== FT.NONE_CHECK_CN) {
      nativeSend();
      return;
    }
    const cfg = await fetchTranslateConfigNew();
    if (cfg?.sendSettings?.send_blockChinese && containsChineseText(sourceText)) {
      notify('输入框含有中文，被禁止发送', 'is-danger');
      return;
    }
    nativeSend();
  };

  const handleNormalDirect = async (sourceText) => {
    const res = await normalTranslate(sourceText);
    const translated = String(res?.data?.translatedContent || '').trim();
    if (!res?.success || !translated) {
      notify(res?.msg || '翻译失败', 'is-danger');
      return;
    }
    if (!(await validateTranslatedTextBeforeSend(translated))) return;
    await replaceComposerText(translated);
    nativeSend();
  };

  const handleNormalPreview = async (sourceText) => {
    const state = translateUi.getNormalTranslateState();
    const previewSource = String(state.normalTranslateSource || '').trim();
    const previewText = String(state.normalTranslateCurrentText || state.normalTranslateTranslation || '').trim();
    if (previewSource && previewSource === sourceText && previewText) {
      if (!(await validateTranslatedTextBeforeSend(previewText))) return;
      await replaceComposerText(previewText);
      translateUi.resetNormalTranslate();
      nativeSend();
      return;
    }
    const res = await normalTranslate(sourceText);
    const translated = String(res?.data?.translatedContent || '').trim();
    if (!res?.success || !translated) {
      notify(res?.msg || '翻译失败', 'is-danger');
      return;
    }
    translateUi.setNormalTranslateState(sourceText, translated, translated);
    if (getCurrentFyType() === FT.NORMAL_GOOGLE_DEEPL_PREVIEW) {
      translateUi.showNormalTranslateDialog(translated, ctx.getXComposerElement?.(), {
        compareLabel: 'DeepL回译',
        compareText: await fetchDeepLCompareText(translated),
      });
    } else {
      translateUi.showNormalTranslateDialog(translated, ctx.getXComposerElement?.());
    }
  };

  const handleAiDirect = async (sourceText) => {
    const res = await aiTranslateSimple(sourceText);
    console.log('handleAiDirect res:', res);
    const translated = String(res?.data?.content || res?.data?.translatedContent || res?.data?.translation || res?.data?.text || '').trim();

    if (!res?.success || !translated) {
      notify(res?.msg || 'AI 翻译失败', 'is-danger');
      return;
    }
    if (!(await validateTranslatedTextBeforeSend(translated))) return;
    await replaceComposerText(translated);
    nativeSend();
  };

  const handleAiPreview = async (sourceText) => {
    const state = translateUi.getNormalTranslateState();
    const previewSource = String(state.normalTranslateSource || '').trim();
    const previewText = String(state.normalTranslateCurrentText || state.normalTranslateTranslation || '').trim();
    if (previewSource && previewSource === sourceText && previewText) {
      if (!(await validateTranslatedTextBeforeSend(previewText))) return;
      await replaceComposerText(previewText);
      translateUi.resetNormalTranslate();
      nativeSend();
      return;
    }
    const res = await aiTranslateSimple(sourceText);
    const translated = String(res?.data?.content || res?.data?.translatedContent || res?.data?.translation || res?.data?.text || '').trim();
    if (!res?.success || !translated) {
      notify(res?.msg || 'AI 翻译失败', 'is-danger');
      return;
    }
    translateUi.setNormalTranslateState(sourceText, translated, translated);
    translateUi.showNormalTranslateDialog(translated, ctx.getXComposerElement?.());
  };

  const handleAiPolish = async (sourceText) => {
    if (translateUi.hasActiveAiPolishTranslateDialog?.()) {
      await sendAiPolishSelectedText();
      return;
    }
    translateUi.resetNormalTranslate();
    const res = await aiTranslatePolishAndSuggest(sourceText);
    const aiContent = String(res?.data?.content || res?.data?.translatedContent || res?.data?.translation || res?.data?.text || '').trim();
    const suggestions = Array.isArray(res?.data?.suggestions) ? res.data.suggestions : [];
    const candidateList = [...suggestions, aiContent].filter((text) => typeof text === 'string' && text.trim());
    console.log('handleAiPolish res:', res);
    if (!res?.success || !candidateList.length) {
      notify(res?.msg || 'AI 翻译失败', 'is-danger');
      return;
    }
    translateUi.setAiPolishTranslateSource(sourceText);
    translateUi.showAiPolishTranslateDialog(candidateList, ctx.getXComposerElement?.());
  };

  const processSend = async () => {
    if (isProcessingSend) return;
    const sourceText = String(ctx.getXComposerText?.() || '').trim();
    if (!sourceText) return;
    if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) {
      nativeSend();
      return;
    }
    isProcessingSend = true;
    try {
      const mode = getCurrentFyType();
      if (mode === FT.NONE || mode === FT.NONE_CHECK_CN) await handleNoneMode(sourceText);
      else if (mode === FT.NORMAL_DIRECT) await handleNormalDirect(sourceText);
      else if (mode === FT.NORMAL_PREVIEW || mode === FT.NORMAL_GOOGLE_DEEPL_PREVIEW) await handleNormalPreview(sourceText);
      else if (mode === FT.AI_DIRECT) await handleAiDirect(sourceText);
      else if (mode === FT.AI_PREVIEW) await handleAiPreview(sourceText);
      else if (mode === FT.AI_POLISH) await handleAiPolish(sourceText);
    } finally {
      isProcessingSend = false;
    }
  };

  const runProcessSend = () => {
    const useLoadingOverlay = shouldShowSendTranslateLoadingOnSend();
    if (useLoadingOverlay) beginSendTranslateLoadingSession();
    return processSend()
      .catch((err) => console.error('[X_2_MsgSendTranslate] processSend:', err))
      .finally(() => {
        if (useLoadingOverlay) endSendTranslateLoadingSession();
      });
  };

  const isComposerSendEnterKey = (event) =>
    event.key === 'Enter' && !event.shiftKey && !event.isComposing;

  const onComposerKeyDown = (event) => {
    const target = event.target;
    if (!target || target !== ctx.getXComposerElement?.()) return;
    if (!isComposerSendEnterKey(event)) return;
    if (allowNativeSendOnce) {
      allowNativeSendOnce = false;
      return;
    }
    const text = String(ctx.getXComposerText?.() || '').trim();
    if (!text) return;
    event.preventDefault();
    event.stopPropagation();
    runProcessSend();
  };

  ctx.prepareNativeXSend = () => {
    allowNativeSendOnce = true;
  };

  const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, Math.max(0, Number(ms) || 0)));

  /** 人设话术：写入输入框后固定短暂等待再发送，不走翻译链路。 */
  const SCRIPT_GUIDE_AFTER_WRITE_SEND_MS = 500;
  const SCRIPT_GUIDE_MIN_TYPING_MS = 2000;

  const composerTextEquals = (actual, expected) =>
    String(actual || '').trim() === String(expected || '').trim();

  const splitTextForNativeTyping = (text) => {
    try {
      if (typeof Intl?.Segmenter === 'function') {
        return Array.from(
          new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(String(text || '')),
          (item) => item.segment,
        );
      }
    } catch (_) {}
    return Array.from(String(text || ''));
  };

  const typeXComposerText = async (input, text, { totalTypingMs = 0 } = {}) => {
    const expected = String(text || '').trim();
    if (!expected || !input) return false;
    const letters = splitTextForNativeTyping(expected);
    const safeTotalTypingMs = Math.max(0, Number(totalTypingMs) || 0);
    const perLetterDelayMs = letters.length > 1
      ? Math.max(18, Math.min(180, Math.floor(safeTotalTypingMs / letters.length)))
      : 0;
    const startedAt = Date.now();

    const cleared = await replaceComposerText('');
    if (!cleared) return false;
    input.focus?.();
    ctx.focusChatInputCaretEnd?.();

    let built = '';
    for (const letter of letters) {
      built += letter;
      const ok = await replaceComposerText(built);
      if (!ok) return false;
      ctx.focusChatInputCaretEnd?.();
      if (perLetterDelayMs > 0) await delay(perLetterDelayMs);
    }

    const elapsed = Date.now() - startedAt;
    if (safeTotalTypingMs > elapsed) await delay(safeTotalTypingMs - elapsed);

    await delay(80);
    if (composerTextEquals(ctx.getXComposerText?.(), expected)) return true;
    const fallbackOk = await replaceComposerText(expected);
    if (!fallbackOk) return false;
    await delay(80);
    return composerTextEquals(ctx.getXComposerText?.(), expected);
  };

  const triggerScriptGuideSendAfterWrite = async (expectedText) => {
    const expected = String(expectedText || '').trim();
    if (!expected) return false;
    const trigger = window.Chat365ScriptGuideSendTrigger?.triggerAfterWrite;
    if (typeof trigger !== 'function') return false;

    const isSent = () => {
      const current = String(ctx.getXComposerText?.() || '').trim();
      if (!current) return true;
      return !composerTextEquals(current, expected);
    };

    return !!(await trigger({
      delay,
      afterWriteSendMs: SCRIPT_GUIDE_AFTER_WRITE_SEND_MS,
      settleAfterSendMs: 220,
      maxAttempts: 4,
      isTextReady: () => composerTextEquals(ctx.getXComposerText?.(), expected),
      verifySent: isSent,
      armSendBypass: () => ctx.prepareNativeXSend?.(),
      onBeforeSend: () => {
        ctx.scriptGuideLoadingOverlay?.hideImmediate?.();
        try {
          ctx.getXComposerElement?.()?.focus?.();
          ctx.focusChatInputCaretEnd?.();
        } catch (_) {}
      },
      sendByClick: () => {
        ctx.prepareNativeXSend?.();
        const btn = ctx.getElement_ChatSendBtn?.();
        if (!btn?.click) return false;
        btn.click();
        return true;
      },
      sendByEnter: () => {
        ctx.prepareNativeXSend?.();
        return !!window.Chat365ScriptGuideSendTrigger?.dispatchNativeScriptGuideEnter?.(
          ctx.getXComposerElement?.(),
        );
      },
    }));
  };

  /**
   * 人设话术专用：FyType=0（不翻译、不校验中文），支持 immediate 直发与 typingMs 模拟打字。
   */
  ctx.sendScriptGuidePlainText = async (text, options = {}) => {
    const content = String(text || '').trim();
    if (!content) return false;
    const immediate = options?.immediate === true;
    const typingMs = Math.max(SCRIPT_GUIDE_MIN_TYPING_MS, Number(options?.typingMs) || 0);
    const input = ctx.getXComposerElement?.();
    if (!input) return false;
    const prevFyType = getCurrentFyType();
    try {
      setFyType(FT.NONE);
      translateUi?.setDefaultFyTypeUi?.(FT.NONE);
      if (immediate) {
        const ok = await replaceComposerText(content);
        if (!ok) return false;
        return !!(await triggerScriptGuideSendAfterWrite(content));
      }
      window.Chat365ScriptGuideLoadingOverlay?.showScriptGuideLoadingPhase?.(ctx, 'typing');
      const typed = await typeXComposerText(input, content, { totalTypingMs: typingMs });
      if (!typed) return false;
      return !!(await triggerScriptGuideSendAfterWrite(content));
    } catch (error) {
      console.error('[X_2_MsgSendTranslate] sendScriptGuidePlainText failed:', error);
      return false;
    } finally {
      ctx.scriptGuideLoadingOverlay?.hideImmediate?.();
      setFyType(prevFyType);
      translateUi?.setDefaultFyTypeUi?.(prevFyType);
    }
  };

  ctx.sendScriptGuideImage = async (imageUrl, options = {}) => {
    const url = String(imageUrl || '').trim();
    if (!url) return false;
    const input = ctx.getXComposerElement?.();
    if (!input) return false;
    const waitBeforeSendMs = Math.max(0, Number(options?.totalDuration || options?.typingMs) || 0);
    try {
      if (waitBeforeSendMs) await delay(waitBeforeSendMs);
      window.Chat365ScriptGuideLoadingOverlay?.showScriptGuideLoadingPhase?.(ctx, 'typing', 'AI人设  正在发送图片...');
      const file = await fetchPersonaImageFile(url);
      const pasted = dispatchPersonaImagePaste(input, file);
      let ready = await waitPersonaImageReadyToSend();
      if (!ready && !pasted) {
        fallbackPersonaImageFileInput(file);
        ready = await waitPersonaImageReadyToSend();
      }
      if (!ready) {
        fallbackPersonaImageFileInput(file);
        ready = await waitPersonaImageReadyToSend(8000);
      }
      if (!ready) return false;
      ctx.scriptGuideLoadingOverlay?.hideImmediate?.();
      return sendPersonaImageNative();
    } catch (error) {
      console.error('[X_2_MsgSendTranslate] sendScriptGuideImage failed:', error);
      return false;
    } finally {
      window.setTimeout(() => ctx.scriptGuideLoadingOverlay?.hideImmediate?.(), 500);
    }
  };

  const onDocumentClick = (event) => {
    const btn = event.target?.closest?.('button[data-testid="dm-composer-send-button"], button[aria-label="Send"], button[aria-label="发送"]');
    if (!btn) return;
    if (allowNativeSendOnce) {
      allowNativeSendOnce = false;
      return;
    }
    const text = String(ctx.getXComposerText?.() || '').trim();
    if (!text) return;
    event.preventDefault();
    event.stopPropagation();
    runProcessSend();
  };

  const bindSendHandlers = () => {
    document.addEventListener('keydown', onComposerKeyDown, true);
    document.addEventListener('click', onDocumentClick, true);
    document.addEventListener('input', (event) => {
      if (event.target !== ctx.getXComposerElement?.()) return;
      const state = translateUi.getNormalTranslateState();
      const source = String(state.normalTranslateSource || '').trim();
      const now = String(ctx.getXComposerText?.() || '').trim();
      if (source && now && now !== source) translateUi.resetNormalTranslate();
    }, true);
  };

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
    hideSendTranslateLoadingOverlayImmediate();
    translateUi.positionTypeSelector();
    ctx.applyDefaultFyTypeFromPlatform?.().catch(() => {});
  });

  try {
    ipc.on('translate-config-updated', (_event, payload) => {
      if (String(payload?.platform || '').trim().toLowerCase() !== ctx.getPlatform()) return;
      if (payload?.type !== 'translateConfigNew') return;
      translateConfigNewCache = null;
      translateConfigNewCacheSessionKey = '';
      ctx.applyDefaultFyTypeFromPlatform?.().catch(() => {});
    });
  } catch (_) {}

  bindSendHandlers();
})();
