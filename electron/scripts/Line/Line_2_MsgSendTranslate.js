/**
 * Line DM 发送侧翻译。
 */
(() => {
  const ctx = window.__chat365_line_ctx;
  if (!ctx?.ipc) return;
  if (window._state_line_?.sendTranslateBound) return;
  (window._state_line_ = window._state_line_ || {}).sendTranslateBound = true;

  const ipc = ctx.ipc;
  const FT = window.Chat365FyType;
  if (!FT || typeof window.createChat365TranslateSendUi !== 'function') return;

  /** Line 下拉项：与 FaceBook/WhatsApp/Zalo 一致，含 AI翻译(预览) */
  const LINE_FY_OPTIONS = [
    { value: FT.NONE_CHECK_CN, label: '不翻译' },
    { value: FT.NORMAL_GOOGLE_DEEPL_PREVIEW, label: '谷歌DEEPL互译' },
    { value: FT.NORMAL_DIRECT, label: '普通翻译(直发)' },
    { value: FT.NORMAL_PREVIEW, label: '普通翻译(预览)' },
    { value: FT.AI_DIRECT, label: 'AI翻译(直发)' },
    { value: FT.AI_PREVIEW, label: 'AI翻译(预览)' },
    { value: FT.AI_POLISH, label: 'AI翻译(润色)' },
  ];

  const normalizeFyType =
    typeof window.Chat365NormalizeFyType === 'function'
      ? window.Chat365NormalizeFyType
      : (value) => {
          const raw = Number(value);
          return [0, 1, 2, 3, 5, 6, 7, 9].includes(raw) ? raw : 1;
        };

  let currentFyType = FT.NORMAL_PREVIEW;
  let translateConfigNewCache = null;
  let translateConfigNewCacheSessionKey = '';
  let lastConfigFyType = null;
  let allowNativeSendOnce = false;
  let isProcessingSend = false;
  let isBlock = false;
  let _isConfirmingPreview = false;
  let translateUi;
  let sendTranslateBlockDepth = 0;
  let sendTranslateBlockUntil = 0;
  /** 程序化原生发送前锁定的译文；与输入框不一致时绝不放行 */
  let pendingNativeSendText = '';

  const SEND_TRANSLATE_BLOCK_TAIL_MS = 220;

  const SEND_TRANSLATE_LOADING_NOOP = {
    beginSession: () => {},
    endSession: () => {},
    hideImmediate: () => {},
  };

  const sendTranslateLoadingOverlay =
    typeof ctx.createLineSendTranslateLoadingOverlay === 'function'
      ? ctx.createLineSendTranslateLoadingOverlay({ getElement_ChatInputWrap: ctx.getElement_ChatInputWrap })
      : SEND_TRANSLATE_LOADING_NOOP;

  const beginSendTranslateLoadingSession = () => {
    sendTranslateBlockDepth++;
    sendTranslateBlockUntil = 0;
    sendTranslateLoadingOverlay.beginSession();
  };

  const endSendTranslateLoadingSession = () => {
    sendTranslateLoadingOverlay.endSession();
    sendTranslateBlockDepth = Math.max(0, sendTranslateBlockDepth - 1);
    if (sendTranslateBlockDepth === 0) {
      sendTranslateBlockUntil = Date.now() + SEND_TRANSLATE_BLOCK_TAIL_MS;
    }
  };

  const hideSendTranslateLoadingOverlayImmediate = () => {
    sendTranslateBlockDepth = 0;
    sendTranslateBlockUntil = 0;
    sendTranslateLoadingOverlay.hideImmediate?.();
  };

  const shouldShowSendTranslateLoadingOnSend = () =>
    [
      FT.NORMAL_DIRECT,
      FT.NORMAL_PREVIEW,
      FT.NORMAL_GOOGLE_DEEPL_PREVIEW,
      FT.AI_DIRECT,
      FT.AI_PREVIEW,
      FT.AI_POLISH,
    ].includes(getCurrentFyType());

  const isTranslateSendMode = (fyType = getCurrentFyType()) =>
    [
      FT.NORMAL_DIRECT,
      FT.NORMAL_PREVIEW,
      FT.NORMAL_GOOGLE_DEEPL_PREVIEW,
      FT.AI_DIRECT,
      FT.AI_PREVIEW,
      FT.AI_POLISH,
    ].includes(fyType);

  const composerTextEquals = (a, b) => {
    const left = normalizeComposerText(a);
    const right = normalizeComposerText(b);
    if (left === right) return true;
    return normalizeComposerTextLoose(left) === normalizeComposerTextLoose(right);
  };

  const isSendInteractionBlocked = () =>
    isBlock ||
    isProcessingSend ||
    _isConfirmingPreview ||
    translateUi?.isAiPolishSending?.() === true ||
    sendTranslateBlockDepth > 0 ||
    Date.now() < sendTranslateBlockUntil;

  const getComposerText = () => String(ctx.getLineComposerText?.() || '').trim();

  const clearNativeSendBypass = () => {
    allowNativeSendOnce = false;
    pendingNativeSendText = '';
  };

  /** 仅当输入框已与 pending 译文一致时才放行 Line 原生发送 */
  const tryConsumeNativeSendBypass = (event) => {
    if (!allowNativeSendOnce) return false;
    const expected = String(pendingNativeSendText || '').trim();
    allowNativeSendOnce = false;
    if (!expected) return true;
    const current = getComposerText();
    if (composerTextEquals(current, expected)) {
      pendingNativeSendText = '';
      return true;
    }
    pendingNativeSendText = '';
    event?.preventDefault?.();
    event?.stopPropagation?.();
    event?.stopImmediatePropagation?.();
    notify('已拦截：检测到原文或未完成的译文，未发送', 'is-warning');
    return false;
  };

  const mustBlockNativeSendForTranslate = () => {
    if (!isTranslateSendMode()) return false;
    if (allowNativeSendOnce && pendingNativeSendText) {
      const current = getComposerText();
      if (composerTextEquals(current, pendingNativeSendText)) return false;
    }
    if (isSendInteractionBlocked()) return true;
    return true;
  };

  const routeUserSendAction = () => {
    const text = getComposerText();
    if (!text) return;
    if (shouldConfirmNormalPreviewSend(text)) {
      runConfirmPreviewAndSend();
      return;
    }
    if (getCurrentFyType() === FT.AI_POLISH && hasActiveAiPolishTranslateDialog()) {
      runSendAiPolishSelection();
      return;
    }
    isBlock = true;
    runProcessSend().finally(() => {
      isBlock = false;
    });
  };

  const blockNativeSendEvent = (event) => {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  };

  const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
  const normalizeComposerText = (value) =>
    String(value || '').replace(/\u200b/g, '').replace(/\r\n/g, '\n').trim();
  const normalizeComposerTextLoose = (value) => normalizeComposerText(value).replace(/\s+/g, ' ');

  const replaceFacebookComposerTextLight = ctx.replaceLineComposerTextLight || ctx.replaceLineComposerText;
  const replaceFacebookComposerText = ctx.replaceLineComposerText;

  const ensureTranslatedTextReadyToSend = async (composer, translatedText, useHeavyFallback = true) => {
    const expected = normalizeComposerText(translatedText);
    if (!expected) return false;
    const expectedLoose = normalizeComposerTextLoose(expected);
    const isMatch = () => {
      const current = normalizeComposerText(ctx.getLineComposerText?.());
      if (current === expected) return true;
      return normalizeComposerTextLoose(current) === expectedLoose;
    };

    await replaceFacebookComposerTextLight(composer, expected);
    for (let i = 0; i < 7; i++) {
      await delay(45);
      if (isMatch()) return true;
    }
    if (!useHeavyFallback) return false;

    await replaceFacebookComposerText(composer, expected);
    for (let i = 0; i < 6; i++) {
      await delay(55);
      if (isMatch()) return true;
    }
    return false;
  };

  const NATIVE_SEND_BYPASS_MS = 800;

  const armNativeSendBypass = (expectedText) => {
    const expected = String(expectedText || '').trim();
    if (!expected) {
      clearNativeSendBypass();
      return;
    }
    pendingNativeSendText = expected;
    allowNativeSendOnce = true;
    window.setTimeout(() => {
      if (allowNativeSendOnce) clearNativeSendBypass();
    }, NATIVE_SEND_BYPASS_MS);
  };

  const armNativeAttachmentSendBypass = () => {
    pendingNativeSendText = '';
    allowNativeSendOnce = true;
    window.setTimeout(() => {
      if (allowNativeSendOnce) clearNativeSendBypass();
    }, NATIVE_SEND_BYPASS_MS);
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
    const ext = (String(mime || '').split('/')[1] || 'png').replace(/[^a-z0-9]+/gi, '') || 'png';
    try {
      const base = decodeURIComponent(new URL(String(url || ''), window.location.href).pathname.split('/').pop() || '');
      if (/\.[a-z0-9]{2,5}$/i.test(base)) return base.replace(/[^\w.-]+/g, '_').slice(0, 90);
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
  const uniqueElements = (items) => {
    const seen = new Set();
    return items.filter((item) => {
      if (!item || seen.has(item)) return false;
      seen.add(item);
      return true;
    });
  };
  const getLinePersonaImagePasteTargets = (composer) => {
    const input = composer || ctx.getLineComposerElement?.();
    const root = input?.getRootNode?.();
    const host = root instanceof ShadowRoot ? root.host : input;
    return uniqueElements([
      input,
      host,
      ctx.getElement_ChatInputWrap?.(),
      ctx.getThreadComposer?.(),
    ]);
  };
  const dispatchPersonaImagePaste = (composer, file) => {
    if (!(file instanceof File)) return false;
    const transfer = createPersonaImageDataTransfer(file);
    let dispatched = false;
    for (const target of getLinePersonaImagePasteTargets(composer)) {
      try {
        target.focus?.();
        ctx.focusChatInputCaretEnd?.();
      } catch (_) {}
      let event = null;
      try {
        event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: transfer });
      } catch (_) {
        event = new Event('paste', { bubbles: true, cancelable: true, composed: true });
      }
      try { Object.defineProperty(event, 'clipboardData', { value: transfer }); } catch (_) {}
      try { Object.defineProperty(event, 'dataTransfer', { value: transfer }); } catch (_) {}
      try {
        dispatched = target.dispatchEvent(event) || dispatched;
      } catch (_) {}
    }
    return dispatched;
  };
  const getLinePersonaFileInput = () => {
    const roots = uniqueElements([
      ctx.getElement_ChatInputWrap?.(),
      ctx.getThreadComposer?.(),
      document,
    ]);
    for (const root of roots) {
      const input =
        root.querySelector?.('input[type="file"][accept*="image" i]') ||
        root.querySelector?.('input[type="file"]');
      if (input) return input;
    }
    return null;
  };
  const fallbackPersonaImageFileInput = (file) => {
    const input = getLinePersonaFileInput();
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
  const isVisiblePersonaMedia = (node) => {
    const rect = node?.getBoundingClientRect?.();
    if (!rect || rect.width < 32 || rect.height < 32) return false;
    if (rect.bottom < window.innerHeight - 360) return false;
    return true;
  };
  const hasPersonaImageReadyToSend = () => {
    if (getLinePersonaFileInput()?.files?.length) return true;
    const roots = uniqueElements([
      ctx.getElement_ChatInputWrap?.(),
      ctx.getThreadComposer?.(),
      document.querySelector?.('div[class*="chatroomEditor-module__editor_area__"]'),
    ]);
    for (const root of roots) {
      const media = Array.from(root.querySelectorAll?.('img, video, canvas') || []);
      if (media.some(isVisiblePersonaMedia)) return true;
      if (root.querySelector?.('[aria-label*="remove" i], [aria-label*="delete" i], [title*="remove" i], [title*="delete" i]')) {
        return true;
      }
    }
    return false;
  };
  const waitPersonaImageReadyToSend = async ({ timeoutMs = 12000 } = {}) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (hasPersonaImageReadyToSend()) return true;
      await delay(180);
    }
    return false;
  };
  const clickLineSendForPersonaImage = async () => {
    let sendBtn = null;
    for (let i = 0; i < 24; i += 1) {
      sendBtn = ctx.getElement_ChatSendBtn?.();
      if (sendBtn) break;
      await delay(100);
    }
    armNativeAttachmentSendBypass();
    if (sendBtn?.click) {
      sendBtn.click();
      return true;
    }
    return !!ctx.sendLineComposerByEnter?.();
  };

  const waitComposerStateSettled = async () => {
    await new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
    await delay(120);
  };

  const waitComposerTextStable = async (expectedText, { timeoutMs = 650, intervalMs = 50 } = {}) => {
    const expected = String(expectedText || '').trim();
    const deadline = Date.now() + timeoutMs;
    let stableCount = 0;
    while (Date.now() < deadline) {
      await delay(intervalMs);
      if (composerTextEquals(getComposerText(), expected)) {
        stableCount += 1;
        if (stableCount >= 3) return true;
      } else {
        stableCount = 0;
      }
    }
    return composerTextEquals(getComposerText(), expected);
  };

  const triggerNativeSendAfterWrite = async (expectedText) => {
    const expected = String(expectedText || '').trim();
    if (!expected) return false;
    if (!composerTextEquals(getComposerText(), expected)) {
      notify('已拦截：译文未就绪，未发送', 'is-danger');
      return false;
    }
    await waitComposerStateSettled();
    await delay(200);
    const input = ctx.getLineComposerElement?.();
    if (input) {
      try {
        input.focus();
        ctx.focusChatInputCaretEnd?.();
      } catch (_) {}
    }
    if (!composerTextEquals(getComposerText(), expected)) {
      return false;
    }
    if (!(await waitComposerTextStable(expected))) {
      clearNativeSendBypass();
      return false;
    }
    armNativeSendBypass(expected);
    await delay(100);
    if (!composerTextEquals(getComposerText(), expected)) {
      clearNativeSendBypass();
      notify('已拦截：发送前校验失败，未发送', 'is-danger');
      return false;
    }
    armNativeSendBypass(expected);
    ctx.sendLineComposerByEnter?.();
    return true;
  };

  ctx.armLineNativeSendBypass = armNativeSendBypass;

  const sendTranslatedTextDirectly = async (
    composer,
    translatedText,
    { sourceText = '', polishIndex, cacheOriginalText } = {},
  ) => {
    const expected = String(translatedText || '').trim();
    if (!expected) return false;
    const ready = await ensureTranslatedTextReadyToSend(composer, expected, true);
    if (!ready) {
      notify('译文写入失败，已取消发送', 'is-danger');
      return false;
    }
    if (!composerTextEquals(getComposerText(), expected)) {
      notify('已拦截：译文写入校验失败，未发送', 'is-danger');
      return false;
    }
    const ok = await triggerNativeSendAfterWrite(expected);
    if (ok) {
      const originalText =
        cacheOriginalText != null && String(cacheOriginalText).trim()
          ? String(cacheOriginalText).trim()
          : resolveSendOriginalText(sourceText, { polishIndex });
      void saveSentMessageToReceiveCache(expected, originalText);
    }
    return ok;
  };

  const getSessionKey = () => String(ctx.buildLineTranslateSessionKey?.() || '').trim();
  const optionalSessionKeyPayload = () => {
    const sessionKey = getSessionKey();
    return sessionKey ? { sessionKey } : {};
  };
  const getCurrentFyType = () => normalizeFyType(currentFyType);
  const setFyType = (value) => {
    currentFyType = normalizeFyType(value);
  };

  const containsChineseText = (text) => /[\u3400-\u9fff]/.test(String(text || ''));
  const notify = (message, type = 'is-warning') => {
    try {
      window.electronAPI?.showNotification?.({ message, type, duration: 1500 });
    } catch (_) {}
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
    try {
      const skInfo =
        typeof window.chat365_getSessionKey === 'function' ? window.chat365_getSessionKey() : null;
      const platform = skInfo?.platform || ctx.getPlatform();
      const sessionKey = String(skInfo?.sessionKey || getSessionKey() || '').trim();
      if (!sessionKey) return;
      const ret = await ipc.invoke('controller.translateConfigCtr.saveFyTypeByPlatform', {
        platform,
        sessionKey,
        fyType: Number(fyType),
      });
      if (ret?.success && ret.config) {
        translateConfigNewCache = ret.config;
        translateConfigNewCacheSessionKey = sessionKey;
      }
    } catch (_) {}
  };

  const invalidateTranslateConfigCacheIfSessionChanged = () => {
    const sessionKey = getSessionKey();
    if (sessionKey && sessionKey !== translateConfigNewCacheSessionKey) {
      translateConfigNewCache = null;
      translateConfigNewCacheSessionKey = '';
      lastConfigFyType = null;
    }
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

  const applyDefaultFyTypeFromPlatform = async () => {
    invalidateTranslateConfigCacheIfSessionChanged();
    const skInfo =
      typeof window.chat365_getSessionKey === 'function' ? window.chat365_getSessionKey() : null;
    const platform = skInfo?.platform || ctx.getPlatform();
    const sessionKey = String(skInfo?.sessionKey || getSessionKey() || '').trim();
    if (!sessionKey) {
      const fyType = await hydrateFyTypeFromConfigNew();
      translateUi?.setDefaultFyTypeUi?.(fyType);
      return fyType;
    }
    try {
      const va = await ipc.invoke('controller.translateConfigCtr.getFyTypeByPlatform', {
        platform,
        sessionKey,
      });
      if (va?.success && Number.isFinite(Number(va.fyType))) {
        const next = normalizeFyType(Number(va.fyType));
        setFyType(next);
        translateUi?.setDefaultFyTypeUi?.(next);
        return next;
      }
    } catch (_) {}
    const fyType = await hydrateFyTypeFromConfigNew();
    translateUi?.setDefaultFyTypeUi?.(fyType);
    return fyType;
  };

  const switchFyTypeForDoSomething = (value) => {
    const next = normalizeFyType(value);
    const prev = getCurrentFyType();
    clearNativeSendBypass();
    sendTranslateBlockUntil = Date.now() + 400;
    translateUi?.hideNormalAndAiPolishTranslate?.();
    translateUi?.resetNormalTranslate?.();
    currentFyType = next;
    if (prev !== next) {
      translateConfigNewCache = null;
      translateConfigNewCacheSessionKey = '';
      lastConfigFyType = null;
      fetchTranslateConfigNew({ force: true }).catch(() => {});
    }
    persistFyTypeToConfigNew(next).catch(() => {});
  };

  const validateTranslatedTextBeforeSend = async (text) => {
    const cfg = await fetchTranslateConfigNew();
    if (cfg?.sendSettings?.send_blockChinese && containsChineseText(text)) {
      notify('翻译结果有中文，禁止发送！请到设置中取消限制。', 'is-danger');
      return false;
    }
    return true;
  };

  const fetchAiPolishZhOne = async (index, sharedFromLang) => {
    const { options } = translateUi.getAiPolishTranslateState();
    const text = String(options[index] || '').trim();
    if (!text) {
      translateUi.setAiPolishZhLineState(index, { status: 'error', msg: '内容为空' });
      translateUi.updateAiPolishZhRow(index);
      return;
    }
    try {
      const cfg = await fetchTranslateConfigNew();
      const fromLang = sharedFromLang || cfg?.sendSettings?.send_languageTarget || 'en';
      const res = await ctx.invokeWithPlatform('controller.translateWorkCtr.normalTranslate', {
        content: text,
        fromLang,
        toLang: 'zh',
        skipChineseBlock: true,
        ...optionalSessionKeyPayload(),
      });
      const zhText = String(res?.data?.translatedContent || '').trim();
      translateUi.setAiPolishZhLineState(
        index,
        zhText ? { status: 'ok', text: zhText } : { status: 'error', msg: res?.msg || '翻译失败' },
      );
    } catch (error) {
      translateUi.setAiPolishZhLineState(index, { status: 'error', msg: error?.message || '翻译异常' });
    }
    translateUi.updateAiPolishZhRow(index);
  };

  const syncAiPolishZhLines = async () => {
    if (!(window._state_line_ && window._state_line_.aiRecommendShowZh)) return;
    const { options } = translateUi.getAiPolishTranslateState();
    if (!options.length) return;
    const cfg = await fetchTranslateConfigNew();
    const fromLang = cfg?.sendSettings?.send_languageTarget || 'en';
    await Promise.all(options.map((_, index) => fetchAiPolishZhOne(index, fromLang)));
  };

  const hasActiveAiPolishTranslateDialog = () => translateUi?.hasActiveAiPolishTranslateDialog?.() === true;

  const sendNormalPreviewSelectedText = async () => {
    const state = translateUi.getNormalTranslateState();
    const previewText = String(state.normalTranslateCurrentText || state.normalTranslateTranslation || '').trim();
    if (!previewText) {
      notify('预览内容为空，请先翻译', 'is-warning');
      return;
    }
    if (!(await validateTranslatedTextBeforeSend(previewText))) return;
    await confirmPreviewAndSend();
  };

  const confirmPreviewAndSend = async () => {
    const { normalTranslateSource, normalTranslateCurrentText } = translateUi.getNormalTranslateState();
    if (_isConfirmingPreview || !normalTranslateSource || !normalTranslateCurrentText) return;
    _isConfirmingPreview = true;
    try {
      if (!(await validateTranslatedTextBeforeSend(normalTranslateCurrentText))) return;
      const sourceText = normalTranslateSource;
      translateUi.resetNormalTranslate();
      await sendTranslatedTextDirectly(ctx.getLineComposerElement?.(), normalTranslateCurrentText, {
        sourceText,
      });
    } finally {
      window.setTimeout(() => {
        _isConfirmingPreview = false;
      }, 300);
    }
  };

  const sendAiPolishSelectedText = async (optionIndex) => {
    if (translateUi.isAiPolishSending?.()) return;
    translateUi.setAiPolishSending?.(true);
    try {
      if (Number.isFinite(Number(optionIndex))) translateUi.setAiPolishSelectedIndex(Number(optionIndex));
      const selected = String(translateUi.getSelectedAiPolishText?.() || '').trim();
      if (!selected) {
        notify('AI 推荐为空，请重试', 'is-warning');
        return;
      }
      if (!(await validateTranslatedTextBeforeSend(selected))) return;
      const sourceText = String(translateUi.getAiPolishTranslateState?.().aiPolishTranslateSource || '').trim();
      const polishIdx = Number.isFinite(Number(optionIndex))
        ? Number(optionIndex)
        : Number(translateUi.getAiPolishTranslateState?.().selectedIndex);
      const cacheOriginalText = resolveSendOriginalText(sourceText, { polishIndex: polishIdx });
      translateUi.setAiPolishSendWatchdog?.(
        window.setTimeout(() => {
          translateUi.setAiPolishSending?.(false);
          clearNativeSendBypass();
          isBlock = false;
        }, 3000),
      );
      translateUi.hideAiPolishTranslateDialog?.();
      await sendTranslatedTextDirectly(ctx.getLineComposerElement?.(), selected, {
        sourceText,
        polishIndex: polishIdx,
        cacheOriginalText,
      });
    } finally {
      window.setTimeout(() => {
        translateUi.setAiPolishSending?.(false);
        translateUi.clearAiPolishSendWatchdog?.();
      }, 180);
    }
  };

  const closeAiPolishTranslateAndClearComposer = async () => {
    translateUi.hideAiPolishTranslateDialog?.();
    const composer = ctx.getLineComposerElement?.();
    if (composer) await ctx.replaceLineComposerText?.(composer, '');
  };

  const shouldConfirmNormalPreviewSend = (sourceText) => {
    const fyType = getCurrentFyType();
    if (fyType !== FT.NORMAL_PREVIEW && fyType !== FT.NORMAL_GOOGLE_DEEPL_PREVIEW && fyType !== FT.AI_PREVIEW) return false;
    const { normalTranslateSource, normalTranslateTranslation } = translateUi.getNormalTranslateState();
    const current = String(sourceText || ctx.getLineComposerText?.() || '').trim();
    return !!(normalTranslateTranslation && normalTranslateSource && current && current === normalTranslateSource);
  };

  const placeLineTranslatePanel = (panelEl, composerEl) => {
    if (!panelEl || !composerEl) return false;
    const rect = composerEl.getBoundingClientRect();
    const margin = 12;
    const listRect = ctx.getLineMessageListElement?.()?.getBoundingClientRect?.();
    const composerWrapRect = ctx.getElement_ChatInputWrap?.()?.getBoundingClientRect?.();
    const panelRightBoundary = Number.isFinite(composerWrapRect?.right)
      ? composerWrapRect.right
      : Number.isFinite(rect?.right)
        ? rect.right
        : window.innerWidth;
    const usableRight = Math.max(
      margin + 320,
      Math.min(
        window.innerWidth - margin,
        panelRightBoundary - margin,
      ),
    );
    const usableLeft = Math.max(
      margin,
      Math.min(
        Number.isFinite(listRect?.left) ? listRect.left : rect.left,
        Number.isFinite(composerWrapRect?.left) ? composerWrapRect.left : rect.left,
        rect.left,
      ),
    );
    const maxWidth = Math.max(320, usableRight - usableLeft);
    const desiredWidth = Math.min(760, Math.max(360, rect.width || 420), maxWidth);
    const left = Math.max(usableLeft, usableRight - desiredWidth);
    const bottom = Math.max(10, window.innerHeight - rect.top + 10);
    const maxHeight = Math.max(220, rect.top - 24);
    panelEl.style.position = 'fixed';
    panelEl.style.left = `${left}px`;
    panelEl.style.right = 'auto';
    panelEl.style.width = `${desiredWidth}px`;
    panelEl.style.maxWidth = `${Math.max(320, usableRight - left)}px`;
    panelEl.style.maxHeight = `${maxHeight}px`;
    panelEl.style.bottom = `${bottom}px`;
    panelEl.style.boxSizing = 'border-box';
    return true;
  };

  const fitLineAiPolishPanelLayout = () => {
    const panel = translateUi?.getAiPolishTranslatePanelEl?.();
    if (!panel || panel.style.display === 'none') return;
    const compact = panel.getBoundingClientRect().width < 620;
    const list = panel.querySelector('div[style*="flex-direction:column"]');
    if (list) list.style.maxHeight = 'min(50vh, 430px)';
    panel.querySelectorAll('[data-ai-item]').forEach((item) => {
      item.style.flexDirection = compact ? 'column' : 'row';
      item.style.alignItems = compact ? 'stretch' : 'center';
    });
    panel.querySelectorAll('[data-ai-send]').forEach((btn) => {
      btn.style.alignSelf = compact ? 'flex-end' : 'center';
      btn.style.minWidth = compact ? '56px' : '';
      btn.style.marginTop = compact ? '2px' : '';
    });
  };

  translateUi = window.createChat365TranslateSendUi({
    platform: 'Line',
    fyOptions: LINE_FY_OPTIONS,
    idPrefix: 'line',
    themeColor: '#06c755',
    getCurrentFyType,
    setFyType,
    switchFyTypeForDoSomething,
    getThreadComposer: ctx.getThreadComposer,
    getComposerElement: ctx.getLineComposerElement,
    focusComposerCaretEnd: ctx.focusChatInputCaretEnd,
    placePanelNearComposer: placeLineTranslatePanel,
    getAiPolishShowZh: () => !!(window._state_line_ && window._state_line_.aiRecommendShowZh),
    setAiPolishShowZh: (value) => {
      (window._state_line_ = window._state_line_ || {}).aiRecommendShowZh = !!value;
    },
    fetchAiPolishZhOne,
    syncAiPolishZhLines,
    onAiPolishPanelLayoutChange: scheduleSyncAiPolishMessageListBottomMargin,
    hideLoadingOverlay: hideSendTranslateLoadingOverlayImmediate,
    onNormalPreviewSendClick: () => sendNormalPreviewSelectedText(),
    onAiPolishSendClick: (idx) => sendAiPolishSelectedText(idx),
    onAiPolishCloseClick: () => closeAiPolishTranslateAndClearComposer(),
    onGearClick: () => {
      ipc.send('open-ai-drawer', {
        source: 'Line_2_MsgSendTranslate.gear',
        platform: ctx.SHELL_PLATFORM || 'Line',
        target: 'send',
        chatId: String(ctx.getContent_ChatId_CurrentChat?.() || '').trim(),
        sessionKey: getSessionKey(),
      });
    },
  });

  const saveSentMessageToReceiveCache = async (sentText, originalText) => {
    const content = String(sentText || '').trim();
    const translatedContent = String(originalText || '').trim();
    if (!content || !translatedContent || content === translatedContent) return;
    try {
      const sessionKey = getSessionKey();
      const map = (ctx.lineSentOriginalTextCache = ctx.lineSentOriginalTextCache || new Map());
      const normalizedContent = content.replace(/\u200b/g, '').replace(/\s+/g, ' ').trim();
      if (sessionKey) map.set(`${sessionKey}::${content}`, translatedContent);
      if (sessionKey && normalizedContent) map.set(`${sessionKey}::${normalizedContent}`, translatedContent);
      map.set(content, translatedContent);
      if (normalizedContent) map.set(normalizedContent, translatedContent);
      window.dispatchEvent(
        new CustomEvent('chat365-line-sent-original-cache-updated', {
          detail: { sessionKey, content, originalText: translatedContent },
        }),
      );
    } catch (_) {}
    try {
      await ctx.invokeWithPlatform('controller.translateWorkCtr.saveReceiveTranslateCache', {
        content,
        translatedContent,
        ...optionalSessionKeyPayload(),
      });
    } catch (_) {}
  };

  const getAiPolishShowZh = () => !!(window._state_line_ && window._state_line_.aiRecommendShowZh);

  function syncAiPolishMessageListBottomMargin() {
    try {
      fitLineAiPolishPanelLayout();
      const gapDefault =
        typeof ctx.LINE_MSG_LIST_BOTTOM_GAP_PX === 'number' ? ctx.LINE_MSG_LIST_BOTTOM_GAP_PX : 30;
      window._state_line_ = window._state_line_ || {};
      const aiPanel = translateUi.getAiPolishTranslatePanelEl?.();
      if (!translateUi.isAiPolishTranslateVisible?.() || !aiPanel) {
        delete window._state_line_.lineAiRecommendBottomGapPx;
        if (typeof ctx.ensureMessageListBottomMargin === 'function') ctx.ensureMessageListBottomMargin();
        return;
      }
      const h = Math.ceil(aiPanel.getBoundingClientRect().height);
      window._state_line_.lineAiRecommendBottomGapPx = Math.max(gapDefault, h);
      if (typeof ctx.ensureMessageListBottomMargin === 'function') ctx.ensureMessageListBottomMargin();
    } catch (_) {}
  }

  function scheduleSyncAiPolishMessageListBottomMargin() {
    const run = () => syncAiPolishMessageListBottomMargin();
    window.requestAnimationFrame(() => window.requestAnimationFrame(run));
    window.setTimeout(run, 60);
    window.setTimeout(run, 280);
    window.setTimeout(run, 600);
  }

  const resolveAiPolishZhOriginalText = (polishIndex) => {
    if (getCurrentFyType() !== FT.AI_POLISH || !getAiPolishShowZh()) return '';
    translateUi.syncAiPolishOptionsFromDom?.();
    const state = translateUi.getAiPolishTranslateState?.() || {};
    const idx = Number.isFinite(Number(polishIndex)) ? Number(polishIndex) : Number(state.selectedIndex);
    if (!Number.isFinite(idx) || idx < 0) return '';
    const zhStates = translateUi.getAiPolishZhLineState?.() || [];
    const st = zhStates[idx];
    if (st?.status === 'ok') return String(st.text || '').trim();
    const panel = translateUi.getAiPolishTranslatePanelEl?.();
    if (panel && panel.style.display !== 'none') {
      const row = panel.querySelector(`[data-ai-zh-row="${idx}"]`);
      const domText = String(row?.innerText || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (domText && domText !== '翻译中…') return domText;
    }
    return '';
  };

  const resolveSendOriginalText = (explicitSource = '', { polishIndex } = {}) => {
    if (getCurrentFyType() === FT.AI_POLISH) {
      const zhOriginal = resolveAiPolishZhOriginalText(polishIndex);
      if (zhOriginal) return zhOriginal;
    }
    return (
      String(explicitSource || '').trim() ||
      String(translateUi.getNormalTranslateState?.().normalTranslateSource || '').trim() ||
      String(translateUi.getAiPolishTranslateState?.().aiPolishTranslateSource || '').trim() ||
      ''
    );
  };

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
      fyType: getCurrentFyType(),
      ...optionalSessionKeyPayload(),
    });

  const aiTranslatePolishAndSuggest = (content) =>
    ctx.invokeWithPlatform('controller.translateWorkCtr.aiTranslatePolishAndSuggest', {
      content,
      suggestionCount: 3,
      fyType: FT.AI_POLISH,
      history:
        typeof ctx.getLatestConversationMessageTexts === 'function'
          ? ctx.getLatestConversationMessageTexts(3)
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
    if (!text) return '';
    const translateText =
      typeof window.electronAPI?.translateText === 'function'
        ? (args) => window.electronAPI.translateText(args)
        : typeof window.electronAPI?.ipcRenderer?.invoke === 'function'
          ? (args) => window.electronAPI.ipcRenderer.invoke('translate-text', args)
          : null;
    if (!translateText) return '';
    try {
      const cfg = await fetchTranslateConfigNew();
      const receive = cfg?.receiveSettings || {};
      const fromLang = String(receive.rec_LanguageSource || 'en').trim() || 'en';
      const targetLang = String(receive.rec_LanguageTarget || 'zh').trim() || 'zh';
      const res = await translateText({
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

  const nativeSend = ({ allowInTranslateMode = false } = {}) => {
    const text = getComposerText();
    if (!text) return;
    if (isTranslateSendMode() && !allowInTranslateMode) {
      notify('翻译模式下不能直接发送原文，请先完成翻译', 'is-warning');
      return;
    }
    clearNativeSendBypass();
    armNativeSendBypass(text);
    triggerNativeSendAfterWrite(text).catch((err) =>
      console.error('[Line_2_MsgSendTranslate] nativeSend:', err),
    );
  };

  const handleNoneMode = async (sourceText) => {
    if (getCurrentFyType() !== FT.NONE_CHECK_CN) {
      nativeSend();
      return;
    }
    const forceReload = lastConfigFyType !== getCurrentFyType();
    const cfg = await fetchTranslateConfigNew({ force: forceReload });
    lastConfigFyType = getCurrentFyType();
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
    await sendTranslatedTextDirectly(ctx.getLineComposerElement?.(), translated, { sourceText });
  };

  const handleNormalPreview = async (sourceText) => {
    if (shouldConfirmNormalPreviewSend(sourceText)) {
      await confirmPreviewAndSend();
      return;
    }
    const res = await normalTranslate(sourceText);
    const translated = String(res?.data?.translatedContent || '').trim();
    if (!res?.success || !translated) {
      notify(res?.msg || '翻译失败', 'is-danger');
      return;
    }
    translateUi.setNormalTranslateState(sourceText, translated, translated);
    const composer = ctx.getLineComposerElement?.();
    if (getCurrentFyType() === FT.NORMAL_GOOGLE_DEEPL_PREVIEW) {
      const compareOptions = {
        compareLabel: 'DeepL回译',
        compareText: 'DeepL回译中...',
      };
      translateUi.showNormalTranslateDialog(translated, composer, compareOptions);
      const deepLCompareText = await fetchDeepLCompareText(translated);
      translateUi.showNormalTranslateDialog(translated, composer, {
        ...compareOptions,
        compareText: deepLCompareText || 'DeepL回译获取失败',
      });
    } else {
      translateUi.showNormalTranslateDialog(translated, composer);
    }
  };

  const handleAiDirect = async (sourceText) => {
    const res = await aiTranslateSimple(sourceText);
    const translated = String(res?.data?.content || res?.data?.translatedContent || '').trim();
    if (!res?.success || !translated) {
      notify(res?.msg || 'AI 翻译失败', 'is-danger');
      return;
    }
    if (!(await validateTranslatedTextBeforeSend(translated))) return;
    await sendTranslatedTextDirectly(ctx.getLineComposerElement?.(), translated, { sourceText });
  };

  const handleAiPreview = async (sourceText) => {
    translateUi.resetNormalTranslate();
    const res = await aiTranslateSimple(sourceText);
    const translated = String(res?.data?.content || res?.data?.translatedContent || '').trim();
    if (!res?.success || !translated) {
      notify(res?.msg || 'AI 翻译失败', 'is-danger');
      return;
    }
    if (!(await validateTranslatedTextBeforeSend(translated))) return;
    translateUi.setNormalTranslateState(sourceText, translated, translated);
    translateUi.showNormalTranslateDialog(translated, ctx.getLineComposerElement?.());
  };

  const handleAiPolish = async (sourceText) => {
    if (hasActiveAiPolishTranslateDialog()) {
      await sendAiPolishSelectedText();
      return;
    }
    translateUi.resetNormalTranslate();
    const res = await aiTranslatePolishAndSuggest(sourceText);
    const aiContent = String(res?.data?.content || res?.data?.translatedContent || '').trim();
    const suggestions = Array.isArray(res?.data?.suggestions) ? res.data.suggestions : [];
    const candidateList = [...suggestions, aiContent].filter((text) => typeof text === 'string' && text.trim());
    if (!res?.success || !candidateList.length) {
      notify(res?.msg || 'AI 翻译失败', 'is-danger');
      return;
    }
    translateUi.setAiPolishTranslateSource(sourceText);
    translateUi.showAiPolishTranslateDialog(candidateList, ctx.getLineComposerElement?.());
  };

  const processSend = async () => {
    if (isProcessingSend) return;
    const sourceText = String(ctx.getLineComposerText?.() || '').trim();
    if (!sourceText) return;
    if (ctx.shouldSkipTranslateContent?.(sourceText)) {
      nativeSend({ allowInTranslateMode: true });
      return;
    }
    const mode = getCurrentFyType();
    const forceReloadConfig = lastConfigFyType !== mode;
    await fetchTranslateConfigNew({ force: forceReloadConfig });
    lastConfigFyType = mode;
    isProcessingSend = true;
    try {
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
      .catch((err) => console.error('[Line_2_MsgSendTranslate] processSend:', err))
      .finally(() => {
        if (useLoadingOverlay) endSendTranslateLoadingSession();
      });
  };

  const runConfirmPreviewAndSend = () => {
    isBlock = true;
    return confirmPreviewAndSend()
      .catch((err) => console.error('[Line_2_MsgSendTranslate] confirmPreviewAndSend:', err))
      .finally(() => {
        isBlock = false;
      });
  };

  const runSendAiPolishSelection = (optionIndex) => {
    isBlock = true;
    return sendAiPolishSelectedText(optionIndex)
      .catch((err) => console.error('[Line_2_MsgSendTranslate] sendAiPolishSelectedText:', err))
      .finally(() => {
        isBlock = false;
      });
  };

  const isComposerTarget = (target) => {
    const input = ctx.getElement_ChatInput?.();
    if (!input) return false;
    const host = ctx.getInputHost?.(input) || input;
    const inShadow = input.shadowRoot && (target === input.shadowRoot || input.shadowRoot.contains(target));
    return target === input || input.contains(target) || target === host || host.contains(target) || inShadow;
  };

  const onSendPointerDown = (event) => {
    const sendBtn = ctx.getElement_ChatSendBtn?.();
    if (!sendBtn) return;
    const isSendBtn = event.target === sendBtn || sendBtn.contains(event.target);
    if (!isSendBtn) return;
    if (tryConsumeNativeSendBypass(event)) return;
    if (!getComposerText() && hasPersonaImageReadyToSend()) {
      armNativeAttachmentSendBypass();
      return;
    }
    if (mustBlockNativeSendForTranslate()) blockNativeSendEvent(event);
  };

  const isComposerSendEnterKey = (event) =>
    event.key === 'Enter' && !event.shiftKey && !event.isComposing;

  const onComposerKeyDown = (event) => {
    if (!isComposerTarget(event.target)) return;
    if (!isComposerSendEnterKey(event)) return;
    if (tryConsumeNativeSendBypass(event)) return;
    if (translateUi.isAiPolishSending?.()) {
      blockNativeSendEvent(event);
      return;
    }
    if (isSendInteractionBlocked()) {
      blockNativeSendEvent(event);
      return;
    }
    const text = getComposerText();
    if (!text) {
      if (hasPersonaImageReadyToSend()) {
        armNativeAttachmentSendBypass();
        return;
      }
      return;
    }
    blockNativeSendEvent(event);
    routeUserSendAction();
  };

  const onDocumentClick = (event) => {
    const sendBtn = ctx.getElement_ChatSendBtn?.();
    if (!sendBtn) return;
    const isSendBtn = event.target === sendBtn || sendBtn.contains(event.target);
    if (!isSendBtn) return;
    if (tryConsumeNativeSendBypass(event)) return;
    if (translateUi.isAiPolishSending?.()) {
      blockNativeSendEvent(event);
      return;
    }
    if (isSendInteractionBlocked()) {
      blockNativeSendEvent(event);
      return;
    }
    const text = getComposerText();
    if (!text) {
      if (hasPersonaImageReadyToSend()) {
        armNativeAttachmentSendBypass();
        return;
      }
      return;
    }
    blockNativeSendEvent(event);
    routeUserSendAction();
  };

  document.addEventListener('keydown', onComposerKeyDown, true);
  document.addEventListener('pointerdown', onSendPointerDown, true);
  document.addEventListener('mousedown', onSendPointerDown, true);
  document.addEventListener('click', onDocumentClick, true);
  document.addEventListener(
    'input',
    (event) => {
      if (!isComposerTarget(event.target)) return;
      const state = translateUi.getNormalTranslateState();
      const source = String(state.normalTranslateSource || '').trim();
      const now = String(ctx.getLineComposerText?.() || '').trim();
      if (source && now && now !== source) translateUi.resetNormalTranslate();
      const { aiPolishTranslateSource } = translateUi.getAiPolishTranslateState();
      if (aiPolishTranslateSource && now !== aiPolishTranslateSource) translateUi.hideAiPolishTranslateDialog();
    },
    true,
  );

  ctx.showTypeSelector = () => translateUi.showTypeSelector();
  ctx.applyDefaultFyTypeFromPlatform = applyDefaultFyTypeFromPlatform;
  ctx.hideNormalAndAiPolishTranslate = () => translateUi.hideNormalAndAiPolishTranslate();
  ctx.resetNormalTranslate = () => translateUi.resetNormalTranslate();
  ctx.sendLinePersonaImage = async (imageUrl, options = {}) => {
    const url = String(imageUrl || '').trim();
    if (!url) return false;
    const composer = ctx.getLineComposerElement?.();
    if (!composer) return false;
    beginSendTranslateLoadingSession('AI is sending image...');
    try {
      const waitBeforeSendMs = Math.max(0, Number(options?.totalDuration || options?.typingMs) || 0);
      if (waitBeforeSendMs) await delay(waitBeforeSendMs);
      const file = await fetchPersonaImageFile(url);
      const pasted = dispatchPersonaImagePaste(composer, file);
      let ready = await waitPersonaImageReadyToSend();
      if (!ready && !pasted) {
        fallbackPersonaImageFileInput(file);
        ready = await waitPersonaImageReadyToSend();
      }
      if (!ready) {
        fallbackPersonaImageFileInput(file);
        ready = await waitPersonaImageReadyToSend({ timeoutMs: 8000 });
      }
      if (!ready) return false;
      return clickLineSendForPersonaImage();
    } catch (error) {
      console.error('[Line_2_MsgSendTranslate] send persona image failed:', error);
      return false;
    } finally {
      endSendTranslateLoadingSession();
    }
  };
  ctx.sendChat365PersonaImage = async (imageUrl, options = {}) =>
    ctx.sendLinePersonaImage(imageUrl, options);
  ctx.armLineNativeAttachmentSendBypass = armNativeAttachmentSendBypass;

  const { bindTranslateDialogsOnRouteChange } = translateUi;
  bindTranslateDialogsOnRouteChange?.();

  ctx.addEventListenerOnRouteChange?.(() => {
    translateUi.hideNormalAndAiPolishTranslate();
    translateUi.positionTypeSelector();
    applyDefaultFyTypeFromPlatform().catch(() => {});
  });

  try {
    ipc.on('translate-config-updated', (_event, payload) => {
      if (String(payload?.platform || '').trim().toLowerCase() !== ctx.getPlatform()) return;
      if (payload?.type !== 'translateConfigNew') return;
      translateConfigNewCache = null;
      translateConfigNewCacheSessionKey = '';
      lastConfigFyType = null;
      applyDefaultFyTypeFromPlatform().catch(() => {});
    });
  } catch (_) {}
})();
