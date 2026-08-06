/**
 * TikTok DM 发送侧翻译。
 */
(() => {
  const ctx = window.__chat365_tiktok_ctx;
  if (!ctx?.ipc) return;
  if (window._state_tiktok_?.sendTranslateBound) return;
  (window._state_tiktok_ = window._state_tiktok_ || {}).sendTranslateBound = true;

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

  /** TikTok 下拉项：与 WhatsApp/Zalo 一致，含 AI翻译(预览) */
  const TIKTOK_FY_OPTIONS = [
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
  let lastConfigFyType = null;
  let allowNativeSendOnce = false;
  let isProcessingSend = false;
  let isBlock = false;
  let _isConfirmingPreview = false;
  let translateUi;
  let personaNativeSending = false;
  let personaNativeSendSeq = 0;
  let personaNativeBypassUntil = 0;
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
  let sendTranslateLoadingOverlay = null;
  const getSendTranslateLoadingOverlay = () => {
    if (sendTranslateLoadingOverlay) return sendTranslateLoadingOverlay;
    if (typeof ctx.createTkSendTranslateLoadingOverlay !== 'function') return SEND_TRANSLATE_LOADING_NOOP;
    sendTranslateLoadingOverlay = ctx.createTkSendTranslateLoadingOverlay({
      getElement_ChatInputWrap: ctx.getElement_ChatInputWrap,
      getTikTokComposerElement: ctx.getTikTokComposerElement,
    });
    return sendTranslateLoadingOverlay || SEND_TRANSLATE_LOADING_NOOP;
  };
  const beginSendTranslateLoadingSession = (label) => {
    sendTranslateBlockDepth++;
    sendTranslateBlockUntil = 0;
    getSendTranslateLoadingOverlay().beginSession(label);
  };
  const endSendTranslateLoadingSession = () => {
    getSendTranslateLoadingOverlay().endSession();
    sendTranslateBlockDepth = Math.max(0, sendTranslateBlockDepth - 1);
    if (sendTranslateBlockDepth === 0) {
      sendTranslateBlockUntil = Date.now() + SEND_TRANSLATE_BLOCK_TAIL_MS;
    }
  };
  const hideSendTranslateLoadingOverlayImmediate = () => {
    sendTranslateBlockDepth = 0;
    sendTranslateBlockUntil = 0;
    getSendTranslateLoadingOverlay().hideImmediate?.();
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

  const isPersonaNativeBypassActive = () => personaNativeSending || Date.now() < personaNativeBypassUntil;
  const extendPersonaNativeBypass = (ms = 1800) => {
    personaNativeBypassUntil = Math.max(personaNativeBypassUntil, Date.now() + ms);
  };
  const clearPersonaNativeTranslateUi = () => {
    translateUi?.hideAiPolishTranslateDialog?.();
    translateUi?.resetNormalTranslate?.();
    translateUi?.setAiPolishSending?.(false);
    translateUi?.clearAiPolishSendWatchdog?.();
  };

  const isSendInteractionBlocked = () =>
    isBlock ||
    isProcessingSend ||
    _isConfirmingPreview ||
    translateUi?.isAiPolishSending?.() === true ||
    sendTranslateBlockDepth > 0 ||
    Date.now() < sendTranslateBlockUntil;

  const getComposerText = () => String(ctx.getTikTokComposerText?.() || '').trim();

  const clearNativeSendBypass = () => {
    allowNativeSendOnce = false;
    pendingNativeSendText = '';
  };

  /** 仅当输入框已与 pending 译文一致时才放行 TikTok 原生发送 */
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
    if (isPersonaNativeBypassActive()) return false;
    if (!isTranslateSendMode()) return false;
    if (allowNativeSendOnce && pendingNativeSendText) {
      const current = getComposerText();
      if (composerTextEquals(current, pendingNativeSendText)) return false;
    }
    if (isSendInteractionBlocked()) return true;
    return true;
  };

  const routeUserSendAction = () => {
    if (isPersonaNativeBypassActive()) {
      clearPersonaNativeTranslateUi();
      return;
    }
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

  const replaceFacebookComposerTextLight = ctx.replaceTikTokComposerTextLight || ctx.replaceTikTokComposerText;
  const replaceFacebookComposerText = ctx.replaceTikTokComposerText;

  const ensureTranslatedTextReadyToSend = async (composer, translatedText, useHeavyFallback = true) => {
    const expected = normalizeComposerText(translatedText);
    if (!expected) return false;
    const expectedLoose = normalizeComposerTextLoose(expected);
    const isMatch = () => {
      const current = normalizeComposerText(ctx.getTikTokComposerText?.());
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

  const waitComposerStateSettled = async () => {
    await new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
    await delay(120);
  };

  const waitForSendButtonReady = async (timeoutMs = 1500) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const svg = document.querySelector('svg[data-e2e="dm-new-send-btn"]');
      if (svg && svg.offsetParent !== null) {
        const host = svg.closest('[role="button"]') || svg;
        if (host.getAttribute?.('aria-disabled') !== 'true' && !host.hasAttribute?.('disabled')) return host;
      }
      await delay(40);
    }
    return ctx.getElement_ChatSendBtn?.();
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
    if (cached?.file instanceof File) return cached.file;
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
  const getTikTokFileInput = () => {
    const wrap = ctx.getElement_ChatInputWrap?.() || ctx.getThreadComposer?.() || document;
    return wrap.querySelector?.('input[type="file"]') || document.querySelector('input[type="file"]');
  };
  const pastePersonaImageToTikTokComposer = (composer, file) => {
    if (!composer || !(file instanceof File)) return false;
    composer.focus?.();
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
    return composer.dispatchEvent(event);
  };
  const fallbackPersonaImageFileInput = (file) => {
    const input = getTikTokFileInput();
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
    const wrap = ctx.getElement_ChatInputWrap?.() || ctx.getThreadComposer?.();
    if (!wrap) return false;
    if (wrap.querySelector?.('[role="list"], img, video, canvas')) return true;
    return !!getTikTokFileInput()?.files?.length;
  };
  const waitPersonaImageReadyToSend = async (timeoutMs = 12000) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (hasPersonaImageReadyToSend()) return true;
      if (await waitForSendButtonReady(120)) return true;
      await delay(180);
    }
    return false;
  };
  const clickTikTokSendForPersonaImage = async () => {
    const btn = await waitForSendButtonReady(2500);
    if (!btn) return false;
    allowNativeSendOnce = true;
    pendingNativeSendText = '';
    dispatchPointerClick(btn);
    window.setTimeout(() => clearNativeSendBypass(), NATIVE_SEND_BYPASS_MS);
    return true;
  };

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

  const clearTikTokComposerTextForTyping = async (composer) => {
    if (!composer) return false;
    const currentText = getComposerText();
    if (!currentText) return true;
    if (typeof window.electronAPI?.simulateTyping === 'function') {
      try {
        composer.focus?.();
        ctx.focusChatInputCaretEnd?.();
        const result = await window.electronAPI.simulateTyping({ text: '', clearFirst: true });
        await delay(120);
        if (result?.success !== false && !getComposerText()) return true;
      } catch (_) {}
    }
    try {
      composer.focus?.();
      ctx.focusChatInputCaretEnd?.();
      document.execCommand('selectAll', false, null);
      document.execCommand('delete', false, null);
    } catch (_) {}
    await delay(80);
    if (!getComposerText()) return true;
    if (typeof ctx.replaceTikTokComposerText === 'function') {
      await ctx.replaceTikTokComposerText(composer, '');
      await delay(80);
      return !getComposerText();
    }
    return false;
  };

  const insertTikTokComposerText = async (composer, text) => {
    const chunk = String(text || '');
    if (!chunk) return true;
    if (typeof window.electronAPI?.simulateTyping === 'function') {
      try {
        composer.focus?.();
        ctx.focusChatInputCaretEnd?.();
        const result = await window.electronAPI.simulateTyping({ text: chunk, clearFirst: false });
        return result?.success !== false;
      } catch (_) {
        return false;
      }
    }
    try {
      composer.focus?.();
      ctx.focusChatInputCaretEnd?.();
      return document.execCommand('insertText', false, chunk);
    } catch (_) {
      return false;
    }
  };

  const typeTikTokComposerText = async (composer, text, { totalTypingMs = 0 } = {}) => {
    const expected = normalizeComposerText(text);
    if (!expected || !composer) return false;
    const letters = splitTextForNativeTyping(expected);
    const safeTotalTypingMs = Math.max(0, Number(totalTypingMs) || 0);
    const perLetterDelayMs =
      letters.length > 1 ? Math.max(18, Math.min(180, Math.floor(safeTotalTypingMs / letters.length))) : 0;

    const cleared = await clearTikTokComposerTextForTyping(composer);
    if (!cleared) return false;
    try {
      composer.focus?.();
      ctx.focusChatInputCaretEnd?.();
    } catch (_) {}

    for (const letter of letters) {
      if (!(await insertTikTokComposerText(composer, letter))) {
        const ok = await ensureTranslatedTextReadyToSend(composer, expected, true);
        if (!ok) return false;
        break;
      }
      if (perLetterDelayMs > 0) await delay(perLetterDelayMs);
    }

    await delay(180);
    const current = getComposerText();
    if (composerTextEquals(current, expected)) {
      const btn = await waitForSendButtonReady(2200);
      return !!btn;
    }
    const fallbackOk = await ensureTranslatedTextReadyToSend(composer, expected, true);
    await delay(80);
    if (!fallbackOk || !composerTextEquals(getComposerText(), expected)) return false;
    const btn = await waitForSendButtonReady(2200);
    return !!btn;
  };

  const dispatchPointerClick = (el) => {
    if (!el) return;
    try {
      if (typeof el.focus === 'function') el.focus({ preventScroll: true });
    } catch (_) {}
    const rect = el.getBoundingClientRect();
    const cx = rect.left + Math.max(1, rect.width / 2);
    const cy = rect.top + Math.max(1, rect.height / 2);
    const base = { bubbles: true, cancelable: true, clientX: cx, clientY: cy, view: window };
    try {
      el.dispatchEvent(
        new PointerEvent('pointerdown', { ...base, pointerId: 1, buttons: 1, pointerType: 'mouse' }),
      );
      el.dispatchEvent(new MouseEvent('mousedown', { ...base, button: 0, buttons: 1 }));
      el.dispatchEvent(
        new PointerEvent('pointerup', { ...base, pointerId: 1, buttons: 0, pointerType: 'mouse' }),
      );
      el.dispatchEvent(new MouseEvent('mouseup', { ...base, button: 0, buttons: 0 }));
      el.dispatchEvent(new MouseEvent('click', { ...base, button: 0, detail: 1 }));
    } catch (_) {
      el.click();
    }
  };

  const dispatchEnterOnComposer = (input) => {
    if (!input) return;
    try {
      input.focus();
      ctx.focusChatInputCaretEnd?.();
    } catch (_) {}
    const init = {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      charCode: 13,
      bubbles: true,
      cancelable: true,
    };
    input.dispatchEvent(new KeyboardEvent('keydown', init));
    try {
      input.dispatchEvent(new KeyboardEvent('keypress', init));
    } catch (_) {}
    input.dispatchEvent(new KeyboardEvent('keyup', init));
  };

  /** 译文写入后等待 Draft.js 状态就绪，再触发 TikTok 原生发送 */
  const triggerNativeSendAfterWrite = async (expectedText) => {
    const expected = String(expectedText || '').trim();
    if (!expected) return false;
    if (!composerTextEquals(getComposerText(), expected)) {
      notify('已拦截：译文未就绪，未发送', 'is-danger');
      return false;
    }
    await waitComposerStateSettled();
    await delay(220);
    const input = ctx.getTikTokComposerElement?.();
    const btn = await waitForSendButtonReady();
    if (input) {
      try {
        input.focus();
        ctx.focusChatInputCaretEnd?.();
      } catch (_) {}
    }
    if (!composerTextEquals(getComposerText(), expected)) {
      // notify('已拦截：输入框内容异常，未发送原文', 'is-danger');
      return false;
    }
    armNativeSendBypass(expected);
    if (btn) dispatchPointerClick(btn);
    await delay(100);
    if (!composerTextEquals(getComposerText(), expected)) {
      clearNativeSendBypass();
      notify('已拦截：发送前校验失败，未发送', 'is-danger');
      return false;
    }
    armNativeSendBypass(expected);
    dispatchEnterOnComposer(input);
    return true;
  };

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

  const getSessionKey = () => String(ctx.buildTikTokTranslateSessionKey?.() || '').trim();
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
      ].includes(
        saved,
      )
    ) {
      currentFyType = saved;
    }
    return currentFyType;
  };

  /** 从主进程按 sessionKey 读取已保存的 fyType，恢复模式切换器选中项（对齐 FaceBook_2） */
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
    if (!(window._state_tiktok_ && window._state_tiktok_.aiRecommendShowZh)) return;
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
      await sendTranslatedTextDirectly(ctx.getTikTokComposerElement?.(), normalTranslateCurrentText, {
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
      await sendTranslatedTextDirectly(ctx.getTikTokComposerElement?.(), selected, {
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
    const composer = ctx.getTikTokComposerElement?.();
    if (composer) await ctx.replaceTikTokComposerText?.(composer, '');
  };

  const shouldConfirmNormalPreviewSend = (sourceText) => {
    const fyType = getCurrentFyType();
    if (fyType !== FT.NORMAL_PREVIEW && fyType !== FT.NORMAL_GOOGLE_DEEPL_PREVIEW && fyType !== FT.AI_PREVIEW) return false;
    const { normalTranslateSource, normalTranslateTranslation } = translateUi.getNormalTranslateState();
    const current = String(sourceText || ctx.getTikTokComposerText?.() || '').trim();
    return !!(normalTranslateTranslation && normalTranslateSource && current && current === normalTranslateSource);
  };

  translateUi = window.createChat365TranslateSendUi({
    platform: 'TikTok',
    idPrefix: 'tiktok',
    themeColor: '#161823',
    fyOptions: TIKTOK_FY_OPTIONS,
    getCurrentFyType,
    setFyType,
    switchFyTypeForDoSomething,
    getThreadComposer: ctx.getThreadComposer,
    getComposerElement: ctx.getTikTokComposerElement,
    focusComposerCaretEnd: ctx.focusChatInputCaretEnd,
    getAiPolishShowZh: () => !!(window._state_tiktok_ && window._state_tiktok_.aiRecommendShowZh),
    setAiPolishShowZh: (value) => {
      (window._state_tiktok_ = window._state_tiktok_ || {}).aiRecommendShowZh = !!value;
    },
    fetchAiPolishZhOne,
    syncAiPolishZhLines,
    hideLoadingOverlay: hideSendTranslateLoadingOverlayImmediate,
    onNormalPreviewSendClick: () => sendNormalPreviewSelectedText(),
    onAiPolishSendClick: (idx) => sendAiPolishSelectedText(idx),
    onAiPolishCloseClick: () => closeAiPolishTranslateAndClearComposer(),
    onGearClick: () => {
      ipc.send('open-ai-drawer', {
        source: 'TikTok_2_MsgSendTranslate.gear',
        platform: ctx.SHELL_PLATFORM || 'TikTok',
        target: 'send',
        conversationId: String(ctx.getContent_ChatId_CurrentChat?.() || '').trim(),
        sessionKey: getSessionKey(),
      });
    },
  });

  /** 发送成功后写入 translate_cache_receive，供消息列表 scene=receive 命中缓存 */
  const saveSentMessageToReceiveCache = async (sentText, originalText) => {
    const content = String(sentText || '').trim();
    const translatedContent = String(originalText || '').trim();
    if (!content || !translatedContent || content === translatedContent) return;
    try {
      await ctx.invokeWithPlatform('controller.translateWorkCtr.saveReceiveTranslateCache', {
        content,
        translatedContent,
        ...optionalSessionKeyPayload(),
      });
    } catch (_) {}
  };

  const getAiPolishShowZh = () => !!(window._state_tiktok_ && window._state_tiktok_.aiRecommendShowZh);

  /** AI 润色弹窗已开启「显示中文」且当前候选有中文译文时，取弹窗内中文作为原文 */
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

  const replaceComposerText = async (text) => {
    const input = ctx.getTikTokComposerElement?.();
    return ensureTranslatedTextReadyToSend(input, text, true);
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
      console.error('[TikTok_2_MsgSendTranslate] nativeSend:', err),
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
    await sendTranslatedTextDirectly(ctx.getTikTokComposerElement?.(), translated, { sourceText });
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
    const composer = ctx.getTikTokComposerElement?.();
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
    await sendTranslatedTextDirectly(ctx.getTikTokComposerElement?.(), translated, { sourceText });
  };

  const handleAiPreview = async (sourceText) => {
    if (shouldConfirmNormalPreviewSend(sourceText)) {
      await confirmPreviewAndSend();
      return;
    }
    const res = await aiTranslateSimple(sourceText);
    const translated = String(res?.data?.content || res?.data?.translatedContent || '').trim();
    if (!res?.success || !translated) {
      notify(res?.msg || 'AI 翻译失败', 'is-danger');
      return;
    }
    translateUi.setNormalTranslateState(sourceText, translated, translated);
    translateUi.showNormalTranslateDialog(translated, ctx.getTikTokComposerElement?.());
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
    translateUi.showAiPolishTranslateDialog(candidateList, ctx.getTikTokComposerElement?.());
  };

  const processSend = async () => {
    if (isPersonaNativeBypassActive()) {
      clearPersonaNativeTranslateUi();
      return;
    }
    if (isProcessingSend) return;
    const sourceText = String(ctx.getTikTokComposerText?.() || '').trim();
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
      .catch((err) => console.error('[TikTok_2_MsgSendTranslate] processSend:', err))
      .finally(() => {
        if (useLoadingOverlay) endSendTranslateLoadingSession();
      });
  };

  const runConfirmPreviewAndSend = () => {
    isBlock = true;
    return confirmPreviewAndSend()
      .catch((err) => console.error('[TikTok_2_MsgSendTranslate] confirmPreviewAndSend:', err))
      .finally(() => {
        isBlock = false;
      });
  };

  const runSendAiPolishSelection = (optionIndex) => {
    isBlock = true;
    return sendAiPolishSelectedText(optionIndex)
      .catch((err) => console.error('[TikTok_2_MsgSendTranslate] sendAiPolishSelectedText:', err))
      .finally(() => {
        isBlock = false;
      });
  };

  const isComposerTarget = (target) => {
    const input = ctx.getTikTokComposerElement?.();
    return !!input && (target === input || input.contains(target));
  };

  const onSendPointerDown = (event) => {
    const sendBtn =
      event.target?.closest?.('svg[data-e2e="dm-new-send-btn"]') ||
      event.target?.closest?.('[data-e2e="dm-new-send-btn"]');
    if (!sendBtn) return;
    if (tryConsumeNativeSendBypass(event)) return;
    if (mustBlockNativeSendForTranslate()) blockNativeSendEvent(event);
  };

  const isComposerSendEnterKey = (event) =>
    event.key === 'Enter' && !event.shiftKey && !event.isComposing;

  const onComposerKeyDown = (event) => {
    if (!isComposerTarget(event.target)) return;
    if (!isComposerSendEnterKey(event)) return;
    if (tryConsumeNativeSendBypass(event)) return;
    if (isPersonaNativeBypassActive()) {
      clearPersonaNativeTranslateUi();
      blockNativeSendEvent(event);
      return;
    }
    if (translateUi.isAiPolishSending?.()) {
      blockNativeSendEvent(event);
      return;
    }
    if (isSendInteractionBlocked()) {
      blockNativeSendEvent(event);
      return;
    }
    const text = getComposerText();
    if (!text) return;
    blockNativeSendEvent(event);
    routeUserSendAction();
  };

  const onDocumentClick = (event) => {
    const sendBtn =
      event.target?.closest?.('svg[data-e2e="dm-new-send-btn"]') ||
      event.target?.closest?.('[data-e2e="dm-new-send-btn"]');
    if (!sendBtn) return;
    if (tryConsumeNativeSendBypass(event)) return;
    if (isPersonaNativeBypassActive()) {
      clearPersonaNativeTranslateUi();
      blockNativeSendEvent(event);
      return;
    }
    if (translateUi.isAiPolishSending?.()) {
      blockNativeSendEvent(event);
      return;
    }
    if (isSendInteractionBlocked()) {
      blockNativeSendEvent(event);
      return;
    }
    const text = getComposerText();
    if (!text) return;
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
      if (isPersonaNativeBypassActive()) {
        clearPersonaNativeTranslateUi();
        return;
      }
      const state = translateUi.getNormalTranslateState();
      const source = String(state.normalTranslateSource || '').trim();
      const now = String(ctx.getTikTokComposerText?.() || '').trim();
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
  ctx.sendTikTokNativeComposerText = async (text, typingMs = 80, totalDuration) => {
    const content = String(text || '').trim();
    if (!content) return false;
    const composer = ctx.getTikTokComposerElement?.();
    if (!composer) return false;
    const sendSeq = ++personaNativeSendSeq;
    personaNativeSending = true;
    extendPersonaNativeBypass(6000);
    clearPersonaNativeTranslateUi();
    beginSendTranslateLoadingSession('AI 正在为您输入话术...');
    try {
      const waitTypingMs = Math.max(0, Number(totalDuration) || Number(typingMs) || 0);
      const ready = await typeTikTokComposerText(composer, content, { totalTypingMs: waitTypingMs });
      if (!ready) return false;
      if (!composerTextEquals(getComposerText(), content)) return false;
      const sent = await triggerNativeSendAfterWrite(content);
      extendPersonaNativeBypass(2500);
      clearPersonaNativeTranslateUi();
      return sent;
    } finally {
      endSendTranslateLoadingSession();
      extendPersonaNativeBypass(2500);
      window.setTimeout(() => {
        if (sendSeq !== personaNativeSendSeq) return;
        personaNativeSending = false;
        clearPersonaNativeTranslateUi();
      }, 1200);
    }
  };
  ctx.sendChat365PersonaText = async (text, options = {}) =>
    ctx.sendTikTokNativeComposerText(text, options?.typingMs, options?.totalDuration);
  ctx.sendChat365PersonaImage = async (imageUrl, options = {}) => {
    const url = String(imageUrl || '').trim();
    if (!url) return false;
    const composer = ctx.getTikTokComposerElement?.();
    if (!composer) return false;
    const sendSeq = ++personaNativeSendSeq;
    personaNativeSending = true;
    extendPersonaNativeBypass(10000);
    clearPersonaNativeTranslateUi();
    beginSendTranslateLoadingSession('AI 正在为您发送图片...');
    try {
      const waitBeforeSendMs = Math.max(0, Number(options?.totalDuration || options?.typingMs) || 0);
      if (waitBeforeSendMs) await delay(waitBeforeSendMs);
      const file = await fetchPersonaImageFile(url);
      const pasted = pastePersonaImageToTikTokComposer(composer, file);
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
      const sent = await clickTikTokSendForPersonaImage();
      extendPersonaNativeBypass(2500);
      return sent;
    } catch (error) {
      console.error('[TikTok_2_MsgSendTranslate] send persona image failed:', error);
      return false;
    } finally {
      endSendTranslateLoadingSession();
      extendPersonaNativeBypass(2500);
      window.setTimeout(() => {
        if (sendSeq !== personaNativeSendSeq) return;
        personaNativeSending = false;
        clearPersonaNativeTranslateUi();
      }, 1200);
    }
  };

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
