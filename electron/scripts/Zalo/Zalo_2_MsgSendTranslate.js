/**
 * Zalo 发送侧翻译。
 */
(() => {
  const ctx = window.__chat365_zalo_ctx;
  if (!ctx?.ipc) return;
  if (window._state_zalo_?.sendTranslateBound) return;
  (window._state_zalo_ = window._state_zalo_ || {}).sendTranslateBound = true;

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

  /** Zalo 下拉项：与 WhatsApp 一致，含 AI翻译(预览) */
  const ZALO_FY_OPTIONS = [
    { value: FT.NONE_CHECK_CN, label: '不翻译' },
    { value: FT.NORMAL_GOOGLE_DEEPL_PREVIEW, label: '谷歌DEEPL互译' },
    { value: FT.NORMAL_DIRECT, label: '普通翻译(直发)' },
    { value: FT.NORMAL_PREVIEW, label: '普通翻译(预览)' },
    { value: FT.AI_DIRECT, label: 'AI翻译(直发)' },
    { value: FT.AI_PREVIEW, label: 'AI翻译(预览)' },
    { value: FT.AI_POLISH, label: 'AI翻译(润色)' },
  ];

  const extractAiTranslateText = (res) =>
    String(
      res?.data?.content ||
        res?.data?.translatedContent ||
        res?.data?.translation ||
        res?.data?.text ||
        '',
    ).trim();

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
  let scriptGuideSending = false;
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
    typeof ctx.createZaloSendTranslateLoadingOverlay === 'function'
      ? ctx.createZaloSendTranslateLoadingOverlay({ getElement_ChatInputWrap: ctx.getElement_ChatInputWrap })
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

  const getComposerText = () => String(ctx.getZaloComposerText?.() || '').trim();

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
    if (!text && !shouldConfirmPreviewSend('')) return;
    if (shouldConfirmPreviewSend(text)) {
      runConfirmPreviewAndSend();
      return;
    }
    if (shouldSendPendingTranslatedText(text)) {
      isBlock = true;
      sendPendingTranslatedFromComposer().finally(() => {
        isBlock = false;
      });
      return;
    }
    if (!text) return;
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

  const replaceFacebookComposerTextLight = ctx.replaceZaloComposerTextLight || ctx.replaceZaloComposerText;
  const replaceFacebookComposerText = ctx.replaceZaloComposerText;

  const ensureTranslatedTextReadyToSend = async (composer, translatedText, useHeavyFallback = true) => {
    const expected = normalizeComposerText(translatedText);
    if (!expected) return false;
    const expectedLoose = normalizeComposerTextLoose(expected);
    const isMatch = () => {
      const current = normalizeComposerText(ctx.getZaloComposerText?.());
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

  const NATIVE_SEND_BYPASS_MS = 15000;

  const shouldAllowNativeSendNow = () => {
    if (!allowNativeSendOnce) return false;
    const expected = String(pendingNativeSendText || '').trim();
    if (!expected) return true;
    return composerTextEquals(getComposerText(), expected);
  };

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
    const ext = (String(mime || '').split('/')[1] || 'png').replace(/[^a-z0-9]+/gi, '').toLowerCase() || 'png';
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
  const uniqueElements = (items) => {
    const seen = new Set();
    return items.filter((item) => {
      if (!item || seen.has(item)) return false;
      seen.add(item);
      return true;
    });
  };
  const dispatchPersonaImagePaste = (composer, file) => {
    if (!(file instanceof File)) return false;
    const transfer = createPersonaImageDataTransfer(file);
    const targets = uniqueElements([composer, ctx.getElement_ChatInputWrap?.(), ctx.getThreadComposer?.()]);
    let dispatched = false;
    for (const target of targets) {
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
  const getZaloPersonaFileInput = () => {
    const roots = uniqueElements([
      ctx.getElement_ChatInputWrap?.(),
      ctx.getThreadComposer?.(),
      document.querySelector?.('#chat-box-input-container-id'),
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
    const input = getZaloPersonaFileInput();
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
    if (getZaloPersonaFileInput()?.files?.length) return true;
    const roots = uniqueElements([
      ctx.getElement_ChatInputWrap?.(),
      ctx.getThreadComposer?.(),
      document.querySelector?.('#chat-box-input-container-id'),
    ]);
    for (const root of roots) {
      if (root.querySelector?.('img[src^="blob:"], img[src^="data:"], video[src^="blob:"], canvas')) return true;
      if (root.querySelector?.('[class*="preview" i], [class*="attachment" i], [aria-label*="remove" i], [title*="remove" i]')) return true;
    }
    return false;
  };
  const waitPersonaImageReadyToSend = async ({ timeoutMs = 12000 } = {}) => {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      if (hasPersonaImageReadyToSend() && ctx.getElement_ChatSendBtn?.()) return true;
      await delay(200);
    }
    return false;
  };
  const sendPersonaImageNative = async () => {
    armNativeAttachmentSendBypass();
    ctx.scriptGuideLoadingOverlay?.hideImmediate?.();
    if (dispatchZaloSendButtonClick()) return true;
    return !!ctx.sendZaloComposerByEnter?.();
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

  /** 人设话术：写入输入框后固定短暂等待再发送，不走翻译链路的长稳定检测。 */
  const SCRIPT_GUIDE_AFTER_WRITE_SEND_MS = 500;
  const SCRIPT_GUIDE_MIN_TYPING_MS = 2000;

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

  const dispatchZaloComposerInput = (composer, text, inputType = 'insertText') => {
    try {
      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, data: text, inputType }));
    } catch (_) {}
    try {
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType }));
    } catch (_) {}
  };

  const insertZaloComposerText = (composer, text) => {
    const chunk = String(text || '');
    if (!chunk) return true;
    try {
      if (document.execCommand('insertText', false, chunk)) return true;
    } catch (_) {}
    try {
      const sel = window.getSelection();
      const range = sel?.rangeCount ? sel.getRangeAt(0) : null;
      if (range) {
        range.deleteContents();
        range.insertNode(document.createTextNode(chunk));
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      } else {
        composer.appendChild(document.createTextNode(chunk));
      }
      dispatchZaloComposerInput(composer, chunk, 'insertText');
      return true;
    } catch (_) {
      return false;
    }
  };

  const typeZaloComposerText = async (composer, text, { totalTypingMs = 0 } = {}) => {
    const expected = normalizeComposerText(text);
    if (!expected || !composer) return false;
    const safeTotalTypingMs = Math.max(0, Number(totalTypingMs) || 0);
    const letters = splitTextForNativeTyping(expected);
    const perLetterDelayMs = letters.length > 1
      ? Math.max(18, Math.min(180, Math.floor(safeTotalTypingMs / letters.length)))
      : 0;
    const startedAt = Date.now();

    const cleared = await ctx.replaceZaloComposerText?.(composer, '');
    if (!cleared) return false;
    composer.focus?.();
    ctx.focusChatInputCaretEnd?.();

    for (const letter of letters) {
      if (!insertZaloComposerText(composer, letter)) return false;
      ctx.focusChatInputCaretEnd?.();
      if (perLetterDelayMs > 0) await delay(perLetterDelayMs);
    }

    const elapsed = Date.now() - startedAt;
    if (safeTotalTypingMs > elapsed) await delay(safeTotalTypingMs - elapsed);

    await delay(80);
    const current = normalizeComposerText(ctx.getZaloComposerText?.());
    if (current === expected || normalizeComposerTextLoose(current) === normalizeComposerTextLoose(expected)) {
      return true;
    }
    const fallbackOk = await ctx.replaceZaloComposerText?.(composer, expected);
    if (!fallbackOk) return false;
    await delay(80);
    const fallbackCurrent = normalizeComposerText(ctx.getZaloComposerText?.());
    return fallbackCurrent === expected
      || normalizeComposerTextLoose(fallbackCurrent) === normalizeComposerTextLoose(expected);
  };

  const isScriptGuideComposerSent = (expectedText) => {
    const expected = String(expectedText || '').trim();
    const current = getComposerText();
    if (!current) return true;
    if (!expected) return false;
    return !composerTextEquals(current, expected);
  };

  const dispatchZaloSendButtonClick = () => {
    const btn = ctx.getElement_ChatSendBtn?.();
    if (!btn) return false;
    try {
      const common = { bubbles: true, cancelable: true, composed: true, view: window };
      btn.dispatchEvent(new PointerEvent('pointerdown', {
        ...common, pointerId: 1, pointerType: 'mouse', isPrimary: true,
      }));
      btn.dispatchEvent(new MouseEvent('mousedown', { ...common, button: 0, buttons: 1 }));
      btn.dispatchEvent(new PointerEvent('pointerup', {
        ...common, pointerId: 1, pointerType: 'mouse', isPrimary: true,
      }));
      btn.dispatchEvent(new MouseEvent('mouseup', { ...common, button: 0, buttons: 0 }));
      btn.dispatchEvent(new MouseEvent('click', { ...common, button: 0 }));
      btn.click?.();
      return true;
    } catch (_) {
      try {
        btn.click?.();
        return true;
      } catch (_) {
        return false;
      }
    }
  };

  const triggerScriptGuideSendAfterWrite = async (expectedText) => {
    const expected = String(expectedText || '').trim();
    if (!expected) return false;
    const trigger = window.Chat365ScriptGuideSendTrigger?.triggerAfterWrite;
    if (typeof trigger !== 'function') return false;

    scriptGuideSending = true;
    try {
      const triggerOk = !!(await trigger({
        delay,
        afterWriteSendMs: SCRIPT_GUIDE_AFTER_WRITE_SEND_MS,
        settleAfterSendMs: 220,
        maxAttempts: 4,
        isTextReady: () => composerTextEquals(getComposerText(), expected),
        verifySent: () => isScriptGuideComposerSent(expected),
        armSendBypass: () => armNativeSendBypass(expected),
        clearSendBypass: () => clearNativeSendBypass(),
        onBeforeSend: () => {
          ctx.scriptGuideLoadingOverlay?.hideImmediate?.();
          try {
            ctx.getZaloComposerElement?.()?.focus?.();
            ctx.focusChatInputCaretEnd?.();
          } catch (_) {}
        },
        sendByClick: () => dispatchZaloSendButtonClick(),
        sendByEnter: () => {
          const input = ctx.getZaloComposerElement?.();
          try {
            input?.focus?.();
            ctx.focusChatInputCaretEnd?.();
          } catch (_) {}
          return !!(
            ctx.sendZaloComposerByEnter?.()
            || window.Chat365ScriptGuideSendTrigger?.dispatchNativeScriptGuideEnter?.(input)
          );
        },
      }));

      if (triggerOk || isScriptGuideComposerSent(expected)) return true;
      if (!composerTextEquals(getComposerText(), expected)) return false;

      await triggerNativeSendAfterWrite(expected);
      await delay(250);
      return isScriptGuideComposerSent(expected);
    } finally {
      scriptGuideSending = false;
      clearNativeSendBypass();
    }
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
    const input = ctx.getZaloComposerElement?.();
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
    if (!ctx.sendZaloComposerByEnter?.()) {
      ctx.sendZaloComposerByClick?.();
    }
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

  const getSessionKey = () => String(ctx.buildZaloTranslateSessionKey?.() || '').trim();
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
    if (!(window._state_zalo_ && window._state_zalo_.aiRecommendShowZh)) return;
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
      await sendTranslatedTextDirectly(ctx.getZaloComposerElement?.(), normalTranslateCurrentText, {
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
      await sendTranslatedTextDirectly(ctx.getZaloComposerElement?.(), selected, {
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
    const composer = ctx.getZaloComposerElement?.();
    if (composer) await ctx.replaceZaloComposerText?.(composer, '');
  };

  const shouldConfirmPreviewSend = (sourceText) => {
    const fyType = getCurrentFyType();
    if (fyType !== FT.NORMAL_PREVIEW && fyType !== FT.NORMAL_GOOGLE_DEEPL_PREVIEW && fyType !== FT.AI_PREVIEW) return false;
    const { normalTranslateSource, normalTranslateTranslation, normalTranslateCurrentText } =
      translateUi.getNormalTranslateState();
    const preview = String(normalTranslateCurrentText || normalTranslateTranslation || '').trim();
    if (!preview || !normalTranslateSource) return false;
    const current = String(sourceText || getComposerText() || '').trim();
    if (!current) return true;
    return (
      composerTextEquals(current, normalTranslateSource) ||
      composerTextEquals(current, preview) ||
      composerTextEquals(current, normalTranslateTranslation)
    );
  };

  /** 直发模式：译文已写入输入框，再次发送应直接发出而非重译 */
  const shouldSendPendingTranslatedText = (sourceText) => {
    const fyType = getCurrentFyType();
    if (fyType !== FT.NORMAL_DIRECT && fyType !== FT.AI_DIRECT) return false;
    const { normalTranslateSource, normalTranslateTranslation, normalTranslateCurrentText } =
      translateUi.getNormalTranslateState();
    const translated = String(normalTranslateCurrentText || normalTranslateTranslation || '').trim();
    const source = String(normalTranslateSource || '').trim();
    if (!translated || !source) return false;
    const current = String(sourceText || getComposerText() || '').trim();
    if (!current) return false;
    if (composerTextEquals(current, source)) return false;
    return composerTextEquals(current, translated);
  };

  const sendPendingTranslatedFromComposer = async () => {
    const { normalTranslateSource, normalTranslateCurrentText, normalTranslateTranslation } =
      translateUi.getNormalTranslateState();
    const text = String(
      normalTranslateCurrentText || normalTranslateTranslation || getComposerText() || '',
    ).trim();
    if (!text) return;
    if (!(await validateTranslatedTextBeforeSend(text))) return;
    const sourceText = String(normalTranslateSource || '').trim();
    translateUi.resetNormalTranslate();
    await sendTranslatedTextDirectly(ctx.getZaloComposerElement?.(), text, { sourceText });
  };

  translateUi = window.createChat365TranslateSendUi({
    platform: 'Zalo',
    idPrefix: 'zalo',
    themeColor: '#0068ff',
    fyOptions: ZALO_FY_OPTIONS,
    getCurrentFyType,
    setFyType,
    switchFyTypeForDoSomething,
    getThreadComposer: ctx.getThreadComposer,
    getComposerElement: ctx.getZaloComposerElement,
    focusComposerCaretEnd: ctx.focusChatInputCaretEnd,
    getAiPolishShowZh: () => !!(window._state_zalo_ && window._state_zalo_.aiRecommendShowZh),
    setAiPolishShowZh: (value) => {
      (window._state_zalo_ = window._state_zalo_ || {}).aiRecommendShowZh = !!value;
    },
    fetchAiPolishZhOne,
    syncAiPolishZhLines,
    hideLoadingOverlay: hideSendTranslateLoadingOverlayImmediate,
    onNormalPreviewSendClick: () => sendNormalPreviewSelectedText(),
    onAiPolishSendClick: (idx) => sendAiPolishSelectedText(idx),
    onAiPolishCloseClick: () => closeAiPolishTranslateAndClearComposer(),
    onGearClick: () => {
      ipc.send('open-ai-drawer', {
        source: 'Zalo_2_MsgSendTranslate.gear',
        platform: ctx.SHELL_PLATFORM || 'Zalo',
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
      const map = (ctx.zaloSentOriginalTextCache = ctx.zaloSentOriginalTextCache || new Map());
      const normalizedContent = content.replace(/\u200b/g, '').replace(/\s+/g, ' ').trim();
      if (sessionKey) map.set(`${sessionKey}::${content}`, translatedContent);
      if (sessionKey && normalizedContent) map.set(`${sessionKey}::${normalizedContent}`, translatedContent);
      map.set(content, translatedContent);
      if (normalizedContent) map.set(normalizedContent, translatedContent);
      window.dispatchEvent(
        new CustomEvent('chat365-zalo-sent-original-cache-updated', {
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

  const getAiPolishShowZh = () => !!(window._state_zalo_ && window._state_zalo_.aiRecommendShowZh);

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
      console.error('[Zalo_2_MsgSendTranslate] nativeSend:', err),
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
    translateUi.setNormalTranslateState(sourceText, translated, translated);
    await sendTranslatedTextDirectly(ctx.getZaloComposerElement?.(), translated, { sourceText });
  };

  const handleNormalPreview = async (sourceText) => {
    if (shouldConfirmPreviewSend(sourceText)) {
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
    if (getCurrentFyType() === FT.NORMAL_GOOGLE_DEEPL_PREVIEW) {
      translateUi.showNormalTranslateDialog(translated, ctx.getZaloComposerElement?.(), {
        compareLabel: 'DeepL回译',
        compareText: await fetchDeepLCompareText(sourceText),
      });
    } else {
      translateUi.showNormalTranslateDialog(translated, ctx.getZaloComposerElement?.());
    }
  };

  const handleAiDirect = async (sourceText) => {
    const res = await aiTranslateSimple(sourceText);
    const translated = extractAiTranslateText(res);
    if (!res?.success || !translated) {
      notify(res?.msg || 'AI 翻译失败', 'is-danger');
      return;
    }
    if (!(await validateTranslatedTextBeforeSend(translated))) return;
    translateUi.setNormalTranslateState(sourceText, translated, translated);
    await sendTranslatedTextDirectly(ctx.getZaloComposerElement?.(), translated, { sourceText });
  };

  const handleAiPreview = async (sourceText) => {
    if (shouldConfirmPreviewSend(sourceText)) {
      await confirmPreviewAndSend();
      return;
    }
    const res = await aiTranslateSimple(sourceText);
    const translated = extractAiTranslateText(res);
    if (!res?.success || !translated) {
      notify(res?.msg || 'AI 翻译失败', 'is-danger');
      return;
    }
    translateUi.setNormalTranslateState(sourceText, translated, translated);
    translateUi.showNormalTranslateDialog(translated, ctx.getZaloComposerElement?.());
  };

  const handleAiPolish = async (sourceText) => {
    if (hasActiveAiPolishTranslateDialog()) {
      await sendAiPolishSelectedText();
      return;
    }
    translateUi.resetNormalTranslate();
    const res = await aiTranslatePolishAndSuggest(sourceText);
    const aiContent = extractAiTranslateText(res);
    const suggestions = Array.isArray(res?.data?.suggestions) ? res.data.suggestions : [];
    const candidateList = [...suggestions, aiContent].filter((text) => typeof text === 'string' && text.trim());
    if (!res?.success || !candidateList.length) {
      notify(res?.msg || 'AI 翻译失败', 'is-danger');
      return;
    }
    translateUi.setAiPolishTranslateSource(sourceText);
    translateUi.showAiPolishTranslateDialog(candidateList, ctx.getZaloComposerElement?.());
  };

  const processSend = async () => {
    if (isProcessingSend) return;
    const sourceText = String(ctx.getZaloComposerText?.() || '').trim();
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
      .catch((err) => console.error('[Zalo_2_MsgSendTranslate] processSend:', err))
      .finally(() => {
        if (useLoadingOverlay) endSendTranslateLoadingSession();
      });
  };

  const runConfirmPreviewAndSend = () => {
    isBlock = true;
    return confirmPreviewAndSend()
      .catch((err) => console.error('[Zalo_2_MsgSendTranslate] confirmPreviewAndSend:', err))
      .finally(() => {
        isBlock = false;
      });
  };

  const runSendAiPolishSelection = (optionIndex) => {
    isBlock = true;
    return sendAiPolishSelectedText(optionIndex)
      .catch((err) => console.error('[Zalo_2_MsgSendTranslate] sendAiPolishSelectedText:', err))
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

  const tryRouteConfirmedSend = (event) => {
    const text = getComposerText();
    if (shouldConfirmPreviewSend(text)) {
      blockNativeSendEvent(event);
      runConfirmPreviewAndSend();
      return true;
    }
    if (shouldSendPendingTranslatedText(text)) {
      blockNativeSendEvent(event);
      isBlock = true;
      sendPendingTranslatedFromComposer().finally(() => {
        isBlock = false;
      });
      return true;
    }
    return false;
  };

  const onSendPointerDown = (event) => {
    if (scriptGuideSending) return;
    const sendBtn = ctx.getElement_ChatSendBtn?.();
    if (!sendBtn) return;
    const isSendBtn = event.target === sendBtn || sendBtn.contains(event.target);
    if (!isSendBtn) return;
    if (shouldAllowNativeSendNow()) return;
    if (!getComposerText() && hasPersonaImageReadyToSend()) {
      armNativeAttachmentSendBypass();
      return;
    }
    if (mustBlockNativeSendForTranslate()) blockNativeSendEvent(event);
  };

  const isComposerSendEnterKey = (event) =>
    event.key === 'Enter' && !event.shiftKey && !event.isComposing;

  const onComposerKeyDown = (event) => {
    if (scriptGuideSending) return;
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
    if (tryRouteConfirmedSend(event)) return;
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
    if (scriptGuideSending) return;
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
    if (tryRouteConfirmedSend(event)) return;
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
      const translation = String(state.normalTranslateCurrentText || state.normalTranslateTranslation || '').trim();
      const now = String(ctx.getZaloComposerText?.() || '').trim();
      if (
        source &&
        now &&
        !composerTextEquals(now, source) &&
        !(translation && composerTextEquals(now, translation))
      ) {
        translateUi.resetNormalTranslate();
      }
      const { aiPolishTranslateSource } = translateUi.getAiPolishTranslateState();
      if (aiPolishTranslateSource && now !== aiPolishTranslateSource) translateUi.hideAiPolishTranslateDialog();
    },
    true,
  );

  ctx.showTypeSelector = () => translateUi.showTypeSelector();
  ctx.applyDefaultFyTypeFromPlatform = applyDefaultFyTypeFromPlatform;
  ctx.hideNormalAndAiPolishTranslate = () => translateUi.hideNormalAndAiPolishTranslate();
  ctx.resetNormalTranslate = () => translateUi.resetNormalTranslate();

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

  ctx.prepareNativeZaloSend = (text) => armNativeSendBypass(String(text || '').trim());

  /**
   * 人设话术专用：FyType=0（不翻译、不校验中文），写入后直接原生发送。
   */
  ctx.sendScriptGuidePlainText = async (text, options = {}) => {
    const content = String(text || '').trim();
    if (!content) return false;
    const immediate = options?.immediate === true;
    const typingMs = Math.max(SCRIPT_GUIDE_MIN_TYPING_MS, Number(options?.typingMs) || 0);
    const prevFyType = getCurrentFyType();
    try {
      setFyType(FT.NONE);
      translateUi?.setDefaultFyTypeUi?.(FT.NONE);
      const composer = ctx.getZaloComposerElement?.();
      if (!composer) return false;
      if (immediate) {
        const ok = await ctx.replaceZaloComposerText?.(null, content);
        if (!ok) return false;
        return !!(await triggerScriptGuideSendAfterWrite(content));
      }
      window.Chat365ScriptGuideLoadingOverlay?.showScriptGuideLoadingPhase?.(ctx, 'typing');
      const typed = await typeZaloComposerText(composer, content, { totalTypingMs: typingMs });
      if (!typed) return false;
      await ctx.replaceZaloComposerText?.(composer, content);
      await waitComposerStateSettled();
      if (!(await waitComposerTextStable(content, { timeoutMs: 1200 }))) return false;
      return !!(await triggerScriptGuideSendAfterWrite(content));
    } catch (error) {
      console.error('[Zalo_2_MsgSendTranslate] sendScriptGuidePlainText failed:', error);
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
    const composer = ctx.getZaloComposerElement?.();
    if (!composer) return false;
    const waitBeforeSendMs = Math.max(0, Number(options?.totalDuration || options?.typingMs) || 0);
    try {
      if (waitBeforeSendMs) await delay(waitBeforeSendMs);
      window.Chat365ScriptGuideLoadingOverlay?.showScriptGuideLoadingPhase?.(ctx, 'typing', 'AI is sending image...');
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
      return !!(await sendPersonaImageNative());
    } catch (error) {
      console.error('[Zalo_2_MsgSendTranslate] sendScriptGuideImage failed:', error);
      return false;
    } finally {
      window.setTimeout(() => ctx.scriptGuideLoadingOverlay?.hideImmediate?.(), 500);
    }
  };
  ctx.sendChat365PersonaImage = async (imageUrl, options = {}) =>
    ctx.sendScriptGuideImage(imageUrl, options);
})();
