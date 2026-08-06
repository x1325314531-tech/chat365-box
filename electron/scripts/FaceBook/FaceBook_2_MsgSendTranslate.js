(() => {
  const ctx = window.__chat365_fb_ctx;//序号1-9业务逻辑的固定代码
  if (!ctx?.ipc) return;//序号1-9业务逻辑的固定代码
  if (window._state_fb_?.translatePanelBound) return;//序号1-9业务逻辑的固定代码
  (window._state_fb_ = window._state_fb_ || {}).translatePanelBound = true;//序号1-9业务逻辑的固定代码//防止脚本被重复注入时，重复绑定事件、重复创建定时器、重复发请求。
  const ipc = ctx.ipc;//序号1-9业务逻辑的固定代码
  const FT = window.Chat365FyType;

  /** FaceBook 下拉项：与 WhatsApp/Zalo 一致，含 AI翻译(预览) */
  const FB_FY_OPTIONS = [
    { value: FT.NONE_CHECK_CN, label: '不翻译' },
    { value: FT.NORMAL_GOOGLE_DEEPL_PREVIEW, label: '谷歌DEEPL互译' },
    { value: FT.NORMAL_DIRECT, label: '普通翻译(直发)' },
    { value: FT.NORMAL_PREVIEW, label: '普通翻译(预览)' },
    { value: FT.AI_DIRECT, label: 'AI翻译(直发)' },
    { value: FT.AI_PREVIEW, label: 'AI翻译(预览)' },
    { value: FT.AI_POLISH, label: 'AI翻译(润色)' },
  ];

  let currentFyType = FT.NORMAL_PREVIEW;

  /** 独立翻译配置 sessionKey，与 FaceBook_1_Bootstrap `ctx.buildFbTranslateSessionKey` 同源（fb_${userId}_${chatId}） */
  const buildFbTranslateSessionKey = () => {
    try {
      if (typeof ctx.buildFbTranslateSessionKey === 'function') {
        return String(ctx.buildFbTranslateSessionKey() || '').trim();
      }
    } catch (_) {}
    return '';
  };

  /** IPC 传入后主进程按 sessionKey 解析全局/独立 translateConfigNew，发送侧与接收侧分别用 sendSettings / receiveSettings */
  const optionalSessionKeyPayload = () => {
    const sk = buildFbTranslateSessionKey();
    const base = { platform: ctx.getPlatform() };
    return sk ? { ...base, sessionKey: sk } : base;
  };

  const getThreadComposer = ctx.getThreadComposer;
  const getFacebookComposerText = ctx.getFacebookComposerText;
  const getFacebookComposerElement = ctx.getFacebookComposerElement;
  const replaceFacebookComposerText = ctx.replaceFacebookComposerText;
  const replaceFacebookComposerTextLight = ctx.replaceFacebookComposerTextLight || ctx.replaceFacebookComposerText;
  const isMessengerComposerFocused = ctx.isMessengerComposerFocused;
  const shouldSkipTranslateContent = ctx.shouldSkipTranslateContent;
  const getElement_ChatSendBtn =
    typeof ctx.getElement_ChatSendBtn === 'function'
      ? ctx.getElement_ChatSendBtn.bind(ctx)
      : () => document.querySelector('div[aria-label="Press enter to send"]');
  const getElement_ChatInput =
    typeof ctx.getElement_ChatInput === 'function'
      ? ctx.getElement_ChatInput.bind(ctx)
      : () => null;
  const getElement_ChatInputWrap =
    typeof ctx.getElement_ChatInputWrap === 'function'
      ? ctx.getElement_ChatInputWrap.bind(ctx)
      : () => null;
  const personaImageFileCache = new Map();
  const PERSONA_IMAGE_FILE_CACHE_MAX = 12;

  const hasPendingFileUploadInComposer = () => {
    const wrap =
      typeof ctx.getElement_ChatInputWrap === 'function'
        ? ctx.getElement_ChatInputWrap()
        : getThreadComposer?.();
    const fileInput = wrap?.querySelector?.('input[type="file"]');
    const parent = fileInput?.parentElement;
    if (!fileInput || !parent) return false;
    return Array.from(parent.children || []).some(
      (node) => node !== fileInput && node.matches?.('div[role="list"]')
    );
  };

  /** 聚焦 Messenger 输入框并将光标移到正文末尾（contenteditable）。 */
  const focusChatInputCaretEnd = () => {
    const input = getElement_ChatInput();
    if (!input || typeof input.focus !== 'function') return;
    try {
      input.focus();
      const range = document.createRange();
      range.selectNodeContents(input);
      range.collapse(false);
      const sel = window.getSelection();
      if (!sel) return;
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (_) {}
  };
  // 规范化翻译模式（与 common_ui_translate.js 中 Chat365NormalizeFyType 一致）
  const sanitizePersonaImageFileNamePart = (value) =>
    String(value || '')
      .replace(/[^\w.-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80);

  const getPersonaImageExt = (url = '', mime = '') => {
    const mimeExt = String(mime || '').split('/')[1] || '';
    if (mimeExt) return mimeExt.replace(/[^a-z0-9]+/gi, '').toLowerCase() || 'png';
    try {
      const path = new URL(String(url || ''), window.location.href).pathname;
      const match = path.match(/\.([a-z0-9]{2,5})$/i);
      if (match?.[1]) return match[1].toLowerCase();
    } catch (_) {}
    return 'png';
  };

  const getPersonaImageFileName = (url = '', mime = '') => {
    const ext = getPersonaImageExt(url, mime);
    let base = '';
    try {
      const path = new URL(String(url || ''), window.location.href).pathname;
      base = sanitizePersonaImageFileNamePart(decodeURIComponent(path.split('/').pop() || ''));
    } catch (_) {}
    if (!base || !/\.[a-z0-9]{2,5}$/i.test(base)) {
      base = `chat365-persona-${Date.now()}.${ext}`;
    }
    return base;
  };

  const rememberPersonaImageFile = (key, file) => {
    personaImageFileCache.set(key, { file, cachedAt: Date.now() });
    while (personaImageFileCache.size > PERSONA_IMAGE_FILE_CACHE_MAX) {
      const firstKey = personaImageFileCache.keys().next().value;
      if (!firstKey) break;
      personaImageFileCache.delete(firstKey);
    }
    return file;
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
    if (!res?.success) {
      res = await invoke('session-image-to-data-url', { url });
    }
    const dataUrl = String(res?.dataUrl || '').trim();
    if (!res?.success || !dataUrl) {
      throw new Error(res?.msg || 'session image download failed');
    }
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
      const file = new File([blob], getPersonaImageFileName(url, mime), { type: mime });
      return rememberPersonaImageFile(url, file);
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

  const dispatchPersonaImagePaste = (composer, file) => {
    if (!composer || !(file instanceof File)) return false;
    composer.focus?.();
    focusChatInputCaretEnd();
    const transfer = createPersonaImageDataTransfer(file);
    let event = null;
    try {
      event = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      });
    } catch (_) {
      event = new Event('paste', { bubbles: true, cancelable: true });
    }
    try {
      Object.defineProperty(event, 'clipboardData', { value: transfer });
    } catch (_) {}
    try {
      Object.defineProperty(event, 'dataTransfer', { value: transfer });
    } catch (_) {}
    return composer.dispatchEvent(event);
  };

  const tryPersonaImageFileInputFallback = (file) => {
    const wrap = getElement_ChatInputWrap() || getThreadComposer?.();
    const input = wrap?.querySelector?.('input[type="file"]');
    if (!input || !(file instanceof File)) return false;
    const transfer = createPersonaImageDataTransfer(file);
    try {
      input.files = transfer.files;
    } catch (_) {
      try {
        Object.defineProperty(input, 'files', { value: transfer.files, configurable: true });
      } catch (_) {
        return false;
      }
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };

  const waitPersonaImageUploadReady = async ({ timeoutMs = 12000 } = {}) => {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      if (hasPendingFileUploadInComposer()) return true;
      await delay(200);
    }
    return false;
  };

  const clickFacebookSendForPersonaImage = async () => {
    let sendBtn = null;
    for (let i = 0; i < 20; i += 1) {
      sendBtn = getElement_ChatSendBtn();
      if (sendBtn) break;
      await delay(100);
    }
    if (!sendBtn?.click) return false;
    allowNativeComposerSendOnce = true;
    pendingNativeSendText = '';
    sendBtn.click();
    window.setTimeout(() => clearNativeSendBypass(), NATIVE_SEND_BYPASS_MS);
    return true;
  };

  const normalizeFyType =
    typeof window.Chat365NormalizeFyType === 'function'
      ? window.Chat365NormalizeFyType
      : (value) => {
          const raw = Number(value);
          if (!Number.isFinite(raw)) return FT.NORMAL_DIRECT;
          return [0, 1, 2, 3, 5, 6, 7, 9].includes(raw) ? raw : FT.NORMAL_DIRECT;
        };
  // 获取当前翻译模式（返回规范化后的值）。
  const getCurrentFyType = () => normalizeFyType(currentFyType);

  const SEND_TRANSLATE_LOADING_NOOP = {
    beginSession: () => {},
    endSession: () => {},
    hideImmediate: () => {},
  };
  const sendTranslateLoadingOverlay =
    typeof ctx.createFbSendTranslateLoadingOverlay === 'function'
      ? ctx.createFbSendTranslateLoadingOverlay({
          getElement_ChatInputWrap,
          timeoutMs: 10000,
          hideDelayMs: 500,
        })
      : SEND_TRANSLATE_LOADING_NOOP;
  const SEND_TRANSLATE_BLOCK_TAIL_MS = 450;
  const NATIVE_SEND_BYPASS_MS = 900;
  let sendTranslateBlockDepth = 0;
  let sendTranslateBlockUntil = 0;
  const FB_COMPOSER_SUPPRESS_ATTR = 'data-chat365-fb-suppress-composer-visible';
  const ensureComposerSuppressStyle = () => {
    const id = '__chat365_fb_composer_suppress_style__';
    if (document.getElementById(id)) return;
    const style = document.createElement('style');
    style.id = id;
    style.textContent =
      `[role="textbox"][contenteditable="true"][${FB_COMPOSER_SUPPRESS_ATTR}="1"]{color:transparent!important;caret-color:transparent!important;-webkit-text-fill-color:transparent!important;}`;
    (document.head || document.documentElement).appendChild(style);
  };
  const suppressComposerTextVisible = () => {
    ensureComposerSuppressStyle();
    const input = getElement_ChatInput();
    input?.setAttribute(FB_COMPOSER_SUPPRESS_ATTR, '1');
  };
  const restoreComposerTextVisible = () => {
    getElement_ChatInput()?.removeAttribute(FB_COMPOSER_SUPPRESS_ATTR);
  };

  const beginSendTranslateLoadingSession = (text, { suppressText = true } = {}) => {
    sendTranslateBlockDepth++;
    sendTranslateBlockUntil = 0;
    if (suppressText) suppressComposerTextVisible();
    sendTranslateLoadingOverlay.beginSession(text);
  };
  const endSendTranslateLoadingSession = () => {
    sendTranslateBlockDepth = Math.max(0, sendTranslateBlockDepth - 1);
    sendTranslateLoadingOverlay.endSession();
    if (sendTranslateBlockDepth === 0) {
      sendTranslateBlockUntil = Date.now() + SEND_TRANSLATE_BLOCK_TAIL_MS;
      restoreComposerTextVisible();
    }
  };
  const hideSendTranslateLoadingOverlayImmediate = () => {
    sendTranslateBlockDepth = 0;
    sendTranslateBlockUntil = 0;
    sendTranslateLoadingOverlay.hideImmediate();
    restoreComposerTextVisible();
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


  /** 仅更新当前翻译模式（内存），供 setDefaultFyTypeUi 使用 */
  const setFyType = (val) => {
    currentFyType = normalizeFyType(val);
  };

  /** 用户切换翻译模式：更新 currentFyType，并在模式变化时刷新配置缓存与持久化 */
  const switchFyTypeForDoSomething = (val) => {
    const prev = getCurrentFyType();
    const next = normalizeFyType(val);
    currentFyType = next;
    console.log('[FaceBook_2] switchFyTypeForDoSomething', prev, next, currentFyType);
    if (prev !== next) {//模式真的变了才刷新配置缓存
      translateConfigNewCache = null;//清空 translateConfigNewCache 等	
      translateConfigNewCacheSessionKey = '';
      lastConfigFyType = null;
      fetchTranslateConfigNew({ force: true }).catch(() => {});//按新模式重新拉 translateConfigNew
    }
    persistFyTypeToConfigNew(next).catch(() => {});//把新模式写入 config.json 的 uiState.fyType，下次打开还能恢复
  };



  let _isConfirmingPreview = false; // 预览确认发送流程锁。
  let allowNativeComposerSendOnce = false; // 允许原生发送事件放行一次。
  /** 程序化原生发送前锁定的期望输入框内容；与实况不一致时绝不放行 */
  let pendingNativeSendText = '';
  let isBlock = false; // 全局发送拦截锁，防重复进入。
  let translateConfigNewCache = null; // translateConfigNew 本地缓存。
  /** 与缓存对应的会话键；切换聊天后与当前 sessionKey 不一致时会强制重新拉配置 */
  let translateConfigNewCacheSessionKey = '';
  let lastConfigFyType = null; // 上次读取配置时对应的翻译模式。

  // 判断是否开启 Facebook 翻译调试日志。
  const isFbTranslateDebugEnabled = () => {
    try {
      return window.localStorage?.getItem('chat365_fb_translate_debug') === '1';
    } catch (_) {
      return false;
    }
  };

  // 按开关输出翻译流程调试日志。
  const debugFbTranslate = (...args) => {
    if (!isFbTranslateDebugEnabled()) return;
    console.log('[FaceBook_2_MsgSendTranslate][debug]', ...args);
  };

  // 读取并缓存 translateConfigNew 配置（支持强制刷新）。
  const fetchTranslateConfigNew = async ({ force = false } = {}) => {
    const sessionKey = buildFbTranslateSessionKey();
    if (
      !force &&
      translateConfigNewCache &&
      sessionKey === translateConfigNewCacheSessionKey
    ) {
      return translateConfigNewCache;
    }
    try {
      const opts = {
        platform: ctx.getPlatform(),
        ...(sessionKey ? { sessionKey } : {}),
      };
      const getConfig =
        typeof window.electronAPI?.getTranslateConfigNew === 'function'
          ? () => window.electronAPI.getTranslateConfigNew(opts)
          : () => ctx.invokeWithPlatform('controller.translateConfigCtr.getTranslateConfigNew', opts);
      const latest = await getConfig();
      translateConfigNewCache = latest && typeof latest === 'object' ? latest : null;
      translateConfigNewCacheSessionKey = sessionKey;
      return translateConfigNewCache;
    } catch (_) {
      translateConfigNewCache = null;
      translateConfigNewCacheSessionKey = '';
      return null;
    }
  };

  // 将当前翻译模式写回配置（独立会话 → session.db，否则 → config.json）。
  const persistFyTypeToConfigNew = async (fyType) => {
    console.log('[FaceBook_2] persistFyTypeToConfigNew', fyType);
    try {
      const skInfo =
        typeof window.chat365_getSessionKey === 'function' ? window.chat365_getSessionKey() : null;
      const platform = skInfo?.platform || ctx.getPlatform();
      const sessionKey = String(skInfo?.sessionKey || buildFbTranslateSessionKey() || '').trim();
      if (!sessionKey) {
        console.log('[FaceBook_2] persistFyTypeToConfigNew skip: no sessionKey', fyType);
        return;
      }
      const p_sk = { platform, sessionKey, fyType: Number(fyType) };
      console.log('---》[FaceBook_2] persistFyTypeToConfigNew-1', p_sk);
      const va = await ipc.invoke('controller.translateConfigCtr.saveFyTypeByPlatform', p_sk);
      if (va?.success && va.config && typeof va.config === 'object') {
        console.log('[FaceBook_2] persistFyTypeToConfigNew config', va.config);
        translateConfigNewCache = va.config;
        console.log('---》[FaceBook_2] persistFyTypeToConfigNew-2', translateConfigNewCache);
        translateConfigNewCacheSessionKey = sessionKey;
      } else {
        console.log('[FaceBook_2] persistFyTypeToConfigNew failed', fyType, va);
      }
    } catch (_) {
      console.log('[FaceBook_2] persistFyTypeToConfigNew error', fyType);
    }
  };

  // 启动时从配置文件恢复翻译模式。
  const hydrateFyTypeFromConfigNew = async () => {
    const account = await ctx.fetchAccountInfo(); 
    if(account && account.translated===0 && account.aiTranslated===0 &&account.aiPolishing===0){
      currentFyType = FT.NONE_CHECK_CN;
      window.electronAPI?.showNotification?.({ message: '无翻译权限，请联系管理员开启', type: 'is-danger',duration:1500 });
      return;
    } 
    try {
      const cfg = await fetchTranslateConfigNew({ force: true });
      const savedFyType = Number(cfg?.uiState?.fyType);
      if (
        [
          FT.LEGACY_NONE,
          FT.NORMAL_DIRECT,
          FT.NORMAL_PREVIEW,
          FT.NORMAL_GOOGLE_DEEPL_PREVIEW,
          FT.AI_DIRECT,
          FT.AI_PREVIEW,
          FT.AI_POLISH,
          FT.NONE,
        ].includes(savedFyType)
      ) {
        currentFyType = savedFyType;
      }
      if (
        (
          currentFyType === FT.NORMAL_DIRECT ||
          currentFyType === FT.NORMAL_PREVIEW ||
          currentFyType === FT.NORMAL_GOOGLE_DEEPL_PREVIEW
        ) &&
        account &&
        account.translated === 0
      ) {
        currentFyType = FT.NONE_CHECK_CN;
      } else if (
        (currentFyType === FT.AI_DIRECT || currentFyType === FT.AI_PREVIEW) &&
        account &&
        account.aiTranslated === 0
      ) {
        currentFyType = FT.NONE_CHECK_CN;
      } else if (currentFyType === FT.AI_POLISH && account && account.aiPolishing === 0) {
        currentFyType = FT.NONE_CHECK_CN;
      }
      return;
    } catch (_) {}
  };

  // 异步等待指定毫秒数。
  const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

  // 标准化输入框文本（去零宽字符/统一换行/去首尾空白）。
  const normalizeComposerText = (value) =>
    String(value || '').replace(/\u200b/g, '').replace(/\r\n/g, '\n').trim();
  // 宽松标准化文本（额外合并连续空白）。
  const normalizeComposerTextLoose = (value) => normalizeComposerText(value).replace(/\s+/g, ' ');

  const looksLikeComposerSourcePlusTranslation = (current, expected) => {
    const c = normalizeComposerText(current);
    const e = normalizeComposerText(expected);
    if (!e || c === e) return false;
    if (c.endsWith(e) && c.length > e.length) return true;
    const looseC = normalizeComposerTextLoose(current);
    const looseE = normalizeComposerTextLoose(expected);
    return looseC.endsWith(looseE) && looseC.length > looseE.length;
  };

  // 发送瞬间独占写入译文；翻译过程中输入框文字已隐藏，避免 原文→原文+译文→译文 闪烁。
  const ensureTranslatedTextReadyToSend = async (sendBtn, composer, translatedText) => {
    const expected = normalizeComposerText(translatedText);
    if (!expected) return false;
    const expectedLoose = normalizeComposerTextLoose(expected);

    const isMatch = () => {
      const current = normalizeComposerText(getFacebookComposerText(sendBtn));
      if (looksLikeComposerSourcePlusTranslation(current, expected)) return false;
      if (current === expected) return true;
      return normalizeComposerTextLoose(current) === expectedLoose;
    };

    await replaceFacebookComposerText(composer, expected);
    for (let i = 0; i < 8; i++) {
      await delay(50);
      if (isMatch()) return true;
      if (looksLikeComposerSourcePlusTranslation(getFacebookComposerText(sendBtn), expected)) {
        await replaceFacebookComposerText(composer, expected);
      }
    }
    return false;
  };
   //人设话术自动回复： 分割文本
  const  splitTextForNativeTyping= (text) => {
    try {
      if (typeof Intl?.Segmenter === 'function') {
        return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(String(text || '')), (item) => item.segment);
      }
    } catch (_) {}
    return Array.from(String(text || ''));
  };
  // 人设话术自动回复：分发输入事件
  const dispatchNativeComposerInput = (composer, text, inputType = 'insertText') => {
    try {
      composer.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, data: text, inputType }));
    } catch (_) {}
    try {
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType }));
    } catch (_) {}
  };
  //人设话术自动回复： 插入文本
  const insertNativeComposerText = (composer, text) => {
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
      dispatchNativeComposerInput(composer, chunk, 'insertText');
      return true;
    } catch (_) {
      return false;
    }
  };
  //人设话术自动回复： 清空文本
  const clearNativeComposerText = async (composer) => {
    if (!composer) return false;
    try {
      composer.focus();
      const range = document.createRange();
      range.selectNodeContents(composer);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      try {
        document.execCommand('selectAll', false, null);
      } catch (_) {}
      try {
        document.execCommand('delete', false, null);
      } catch (_) {}
      dispatchNativeComposerInput(composer, '', 'deleteContent');
      await delay(30);
      return true;
    } catch (_) {
      return false;
    }
  };
  //人设话术自动回复： 打字输入
  const typeFacebookComposerText = async (composer, text, { totalTypingMs = 0 } = {}) => {
    const expected = normalizeComposerText(text);
    if (!expected || !composer) return false;
    const letters = splitTextForNativeTyping(expected);
    const safeTotalTypingMs = Math.max(0, Number(totalTypingMs) || 0);
    const perLetterDelayMs = letters.length > 1
      ? Math.max(18, Math.min(180, Math.floor(safeTotalTypingMs / letters.length)))
      : 0;

    await clearNativeComposerText(composer);
    composer.focus();
    ctx.focusFacebookComposerCaretEnd?.(composer);

    for (const letter of letters) {
      if (!insertNativeComposerText(composer, letter)) return false;
      ctx.focusFacebookComposerCaretEnd?.(composer);
      if (perLetterDelayMs > 0) await delay(perLetterDelayMs);
    }

    await delay(80);
    const current = normalizeComposerText(getFacebookComposerText(null));
    if (current === expected || normalizeComposerTextLoose(current) === normalizeComposerTextLoose(expected)) return true;
    await replaceFacebookComposerText(composer, expected);
    await delay(80);
    const fallbackCurrent = normalizeComposerText(getFacebookComposerText(null));
    return fallbackCurrent === expected || normalizeComposerTextLoose(fallbackCurrent) === normalizeComposerTextLoose(expected);
  };

  // 直发模式：写入译文成功后立即触发发送。
  const sendTranslatedTextDirectly = async (
    sendBtnEl,
    composer,
    translatedText,
    { sourceText = '', polishIndex } = {},
  ) => {
    const ready = await ensureTranslatedTextReadyToSend(sendBtnEl, composer, translatedText);
    if (!ready) {
      window.electronAPI?.showNotification?.({ message: '译文写入失败，已取消发送', type: 'is-warning' });
      return false;
    }
    return nativeComposerSend(sendBtnEl, translatedText, { sourceText, polishIndex });
  };

  // 判断文本是否包含中文汉字（含扩展区，与 TikTok 一致）。
  const containsChineseText = (text) => /[\u3400-\u9fff]/.test(String(text || ''));

  const isBlockChineseEnabled = () => !!translateConfigNewCache?.sendSettings?.send_blockChinese;

  const waitComposerStateSettled = async () => {
    await new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
    await delay(120);
  };

  const rejectChineseSourceIfBlocked = (sourceText, cfg) => {
    if (!!cfg?.sendSettings?.send_blockChinese && containsChineseText(sourceText)) {
      showBlockedSendNotification('sourceChineseBlocked');
      return true;
    }
    return false;
  };
  const BLOCKED_MESSAGES = {
    sourceChineseBlocked: '禁止发送中文！如要解除，请到右侧“翻译”设置中取消。',
    translatedChineseBlocked:
      '翻译结果有中文，禁止发送！重新翻译或编辑再发送。如要解除，请到设置中取消。',
  };
  // 展示被中文拦截时的统一提示。
  const showBlockedSendNotification = (messageKey) => {
    const message = BLOCKED_MESSAGES[messageKey] || BLOCKED_MESSAGES.translatedChineseBlocked;
    window.electronAPI?.showNotification?.({ message, type: 'is-warning' });
  };

  const composerTextEquals = (a, b) => {
    const left = normalizeComposerText(a);
    const right = normalizeComposerText(b);
    if (left === right) return true;
    return normalizeComposerTextLoose(a) === normalizeComposerTextLoose(b);
  };

  const clearNativeSendBypass = () => {
    allowNativeComposerSendOnce = false;
    pendingNativeSendText = '';
  };

  const isTranslateSendMode = (fyType = getCurrentFyType()) =>
    [
      FT.NORMAL_DIRECT,
      FT.NORMAL_PREVIEW,
      FT.NORMAL_GOOGLE_DEEPL_PREVIEW,
      FT.AI_DIRECT,
      FT.AI_PREVIEW,
      FT.AI_POLISH,
    ].includes(fyType);

  const isSendInteractionBlocked = () =>
    isBlock ||
    _isConfirmingPreview ||
    translateUi?.isAiPolishSending?.() === true ||
    sendTranslateBlockDepth > 0 ||
    Date.now() < sendTranslateBlockUntil;

  /** 翻译模式下默认拦截原生发送；仅 pending 与输入框一致且非中文时放行 */
  const mustBlockNativeSendForTranslate = () => {
    if (!isTranslateSendMode()) return false;
    if (allowNativeComposerSendOnce && pendingNativeSendText) {
      const sendBtn = getElement_ChatSendBtn();
      const current = normalizeComposerText(getFacebookComposerText(sendBtn));
      if (composerTextEquals(current, pendingNativeSendText)) {
        if (isBlockChineseEnabled() && containsChineseText(current)) return true;
        return false;
      }
    }
    return true;
  };

  const blockNativeSendEvent = (event) => {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  };

  /** pointerdown 拦截 FB 原生抢先发送，不 preventDefault 以保留 click 由本脚本接管 */
  const blockNativeSendPointerWithoutPreventingClick = (event) => {
    event.stopPropagation();
    event.stopImmediatePropagation();
  };

  /** 所有模式统一兜底：最终待发送文本只要仍含中文，就绝不放行。 */
  const validateFinalSendText = async (text, messageKey = 'translatedChineseBlocked') => {
    const cfg = await fetchTranslateConfigNew();
    if (!!cfg?.sendSettings?.send_blockChinese && containsChineseText(text)) {
      showBlockedSendNotification(messageKey);
      clearNativeSendBypass();
      return false;
    }
    return true;
  };

  /** 发送前读取配置 + 输入框实况，避免卡顿/竞态下仍发出中文原文 */
  const assertComposerSafeBeforeNativeSend = async (sendBtnEl, expectedText) => {
    const cfg = await fetchTranslateConfigNew();
    const blockChinese = !!cfg?.sendSettings?.send_blockChinese;
    const composerNow = normalizeComposerText(getFacebookComposerText(sendBtnEl));
    const expected = normalizeComposerText(expectedText);
    if (blockChinese && containsChineseText(composerNow)) {
      showBlockedSendNotification('sourceChineseBlocked');
      clearNativeSendBypass();
      return false;
    }
    if (blockChinese && expected) {
      if (!composerTextEquals(composerNow, expected)) {
        window.electronAPI?.showNotification?.({
          message: containsChineseText(composerNow)
            ? '禁止发送中文！如要解除，请到右侧“翻译”设置中取消。'
            : '译文尚未写入完成，未发送',
          type: 'is-warning',
        });
        clearNativeSendBypass();
        return false;
      }
      if (!(await validateFinalSendText(expected, 'translatedChineseBlocked'))) return false;
    }
    return true;
  };

  const tryConsumeNativeSendBypass = (event) => {
    if (!allowNativeComposerSendOnce) return false;
    const expected = normalizeComposerText(pendingNativeSendText);
    allowNativeComposerSendOnce = false;
    const sendBtn = getElement_ChatSendBtn();
    const current = normalizeComposerText(getFacebookComposerText(sendBtn));
    if (!expected) {
      if (isBlockChineseEnabled() && containsChineseText(current)) {
        clearNativeSendBypass();
        event?.preventDefault?.();
        event?.stopPropagation?.();
        event?.stopImmediatePropagation?.();
        showBlockedSendNotification('sourceChineseBlocked');
        return false;
      }
      pendingNativeSendText = '';
      return true;
    }
    if (composerTextEquals(current, expected)) {
      if (isBlockChineseEnabled() && containsChineseText(current)) {
        clearNativeSendBypass();
        event?.preventDefault?.();
        event?.stopPropagation?.();
        event?.stopImmediatePropagation?.();
        showBlockedSendNotification('sourceChineseBlocked');
        return false;
      }
      pendingNativeSendText = '';
      return true;
    }
    clearNativeSendBypass();
    event?.preventDefault?.();
    event?.stopPropagation?.();
    event?.stopImmediatePropagation?.();
    window.electronAPI?.showNotification?.({
      message: '已拦截：输入框内容异常，未发送原文',
      type: 'is-warning',
    });
    return false;
  };

  /** 发送成功后写入 translate_cache_receive，供消息列表接收翻译命中缓存 */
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

  /** AI 润色开启「显示中文」时，原文取弹窗内对应候选的中文行 */
  const resolveSendOriginalText = (explicitSource = '', { polishIndex } = {}) => {
    if (getCurrentFyType() === FT.AI_POLISH && getAiPolishShowZh()) {
      translateUi?.syncAiPolishOptionsFromDom?.();
      const state = translateUi?.getAiPolishTranslateState?.() || {};
      const idx = Number.isFinite(Number(polishIndex)) ? Number(polishIndex) : Number(state.selectedIndex);
      const zhStates = translateUi?.getAiPolishZhLineState?.() || [];
      const st = Number.isFinite(idx) && idx >= 0 ? zhStates[idx] : null;
      const zhText = st?.status === 'ok' ? String(st.text || '').trim() : '';
      if (zhText) return zhText;
    }
    return (
      String(explicitSource || '').trim() ||
      String(translateUi?.getNormalTranslateState?.().normalTranslateSource || '').trim() ||
      String(translateUi?.getAiPolishTranslateState?.().aiPolishTranslateSource || '').trim() ||
      ''
    );
  };

  const nativeComposerSend = async (
    sendBtnEl,
    expectedText,
    { sourceText = '', polishIndex, receiveCacheOriginal, skipReceiveCache = false } = {},
  ) => {
    const sendBtn = sendBtnEl || getElement_ChatSendBtn();
    if (!sendBtn) return false;
    const expected = normalizeComposerText(expectedText ?? getFacebookComposerText(sendBtn));
    if (!(await assertComposerSafeBeforeNativeSend(sendBtn, expected))) return false;
    await waitComposerStateSettled();
    await delay(80);
    if (!(await assertComposerSafeBeforeNativeSend(sendBtn, expected))) return false;
    if (!composerTextEquals(normalizeComposerText(getFacebookComposerText(sendBtn)), expected)) {
      window.electronAPI?.showNotification?.({
        message: '已拦截：发送前校验失败，未发送',
        type: 'is-warning',
      });
      clearNativeSendBypass();
      return false;
    }
    pendingNativeSendText = expected;
    allowNativeComposerSendOnce = true;
    sendBtn.click();
    window.setTimeout(() => clearNativeSendBypass(), NATIVE_SEND_BYPASS_MS);
    if (!skipReceiveCache) {
      const original =
        receiveCacheOriginal !== undefined
          ? String(receiveCacheOriginal || '').trim()
          : resolveSendOriginalText(sourceText, { polishIndex });
      void saveSentMessageToReceiveCache(expected, original);
    }
    return true;
  };

  /** 耗时日志中的正文摘要（与 WhatsApp 敏感拦截思路一致，便于排查）。 */
  const truncateFbTimingContent = (text, maxLen = 160) => {
    const t = String(text || '').replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim();
    if (!t) return '（空）';
    if (t.length <= maxLen) return t;
    return `${t.slice(0, maxLen)}…`;
  };

  /** 输出：敏感词校验 / 翻译 / 累计毫秒 + 内容摘要（控制台）。 */
  const buildFbTranslateTimingLogLine = (sensitiveMs, translateMs, sourceText) => {
    const total = sensitiveMs + translateMs;
    const body = truncateFbTimingContent(sourceText);
    return `敏感词校验用${sensitiveMs}毫秒，翻译用${translateMs}毫秒，累计总时间${total}毫秒。内容是：${body}`;
  };

  /** 拉取租户触发/拦截开关（与 WhatsApp `initTenantConfig` 同源）。 */
  const initFbTenantConfigMerged = async () => {
    try {
      const fetchFn =
        typeof window.electronAPI?.fetchTenantSetting === 'function'
          ? () => window.electronAPI.fetchTenantSetting({ platform: ctx.getPlatform() })
          : () => ctx.invokeWithPlatform('fetch-tenant-setting', {});
      const result = await fetchFn();
      if (result && result.success && result.data) {
        return {
          ...JSON.parse(result.data.triggerSetting || '{}'),
          ...JSON.parse(result.data.interceptedSetting || '{}'),
        };
      }
    } catch (e) {
      console.warn('[FaceBook_2_MsgSendTranslate] initFbTenantConfigMerged:', e);
    }
    return {};
  };

  const invokeCheckSensitiveContent = async (payload) => {
    const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? { ...payload } : {};
    const withPlatform = { ...data, platform: ctx.getPlatform() };
    if (typeof window.electronAPI?.checkSensitiveContent === 'function') {
      return window.electronAPI.checkSensitiveContent(withPlatform);
    }
    return ctx.invokeWithPlatform('check-sensitive-content', withPlatform);
  };

  /** 发送/翻译前敏感与合规检测（主进程 remote/tenant.checkSensitiveContent）。异常时放行，与 WhatsApp 注入脚本一致。 */
  const runFbSensitiveCheckForSend = async (text) => {
    try {
      const tenantConfig = await initFbTenantConfigMerged();
      const result = await invokeCheckSensitiveContent({
        content: String(text || ''),
        tenantConfig,
      });
      console.log('敏感词result', result);
      if (result && result.success && result.data) {
        return {
          isSensitive: !!result.data.isSensitive,
          reason: String(result.data.reason || ''),
        };
      }
      return { isSensitive: false, reason: '' };
    } catch (err) {
      console.error('[FaceBook_2_MsgSendTranslate] runFbSensitiveCheckForSend:', err);
      return { isSensitive: false, reason: '' };
    }
  };

  /** 命中敏感策略时：FaceBook 统一确认框 + 角标通知（对齐 WhatsApp 提醒）。 */
  const showFbSensitiveBlockedUi = async (reason, timingLine) => {
    const title = '发送拦截';
    const body = `${reason || '检测到敏感或受限内容，已禁止翻译或发送。'}\n\n${timingLine}`;
    // try {
    //   if (typeof window._sys_show_dialog_confirm_ === 'function') {
    //     await window._sys_show_dialog_confirm_(title, body);
    //   } else {
    //     window._inner_show_dialog_tip_?.(body);
    //   }
    // } catch (_) {
    //   window._inner_show_dialog_tip_?.(body);
    // }
    // window._inner_show_dialog_tip_?.(body);
    window.electronAPI?.showNotification?.({ message: `⚠️ ${reason || '敏感内容'}`, type: 'is-danger' });
  };

  const FB_AI_RECOMMEND_RETRY_BTN_CLASS = '__chat365_fb_msg_translation_retry_btn__';
  const FB_AI_RECOMMEND_RETRY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 8l6 6"></path>
      <path d="M4 14l6-6 2-3"></path>
      <path d="M2 5h12"></path>
      <path d="M7 2h1"></path>
      <path d="M22 22l-5-10-5 10"></path>
      <path d="M14 18h6"></path>
    </svg>`;

  const getAiPolishShowZh = () => !!(window._state_fb_ && window._state_fb_.aiRecommendShowZh);
  const setAiPolishShowZh = (v) => {
    (window._state_fb_ = window._state_fb_ || {}).aiRecommendShowZh = !!v;
  };

  const syncAiPolishMessageListBottomMargin = () => {
    try {
      const gapDefault =
        typeof ctx.FB_MSG_LIST_BOTTOM_GAP_PX === 'number' ? ctx.FB_MSG_LIST_BOTTOM_GAP_PX : 30;
      window._state_fb_ = window._state_fb_ || {};
      const aiPanel = translateUi.getAiPolishTranslatePanelEl();
      if (!translateUi.isAiPolishTranslateVisible() || !aiPanel) {
        delete window._state_fb_.fbAiRecommendBottomGapPx;
        if (typeof ctx.ensureMessageListBottomMargin === 'function') ctx.ensureMessageListBottomMargin();
        return;
      }
      const h = Math.ceil(aiPanel.getBoundingClientRect().height);
      window._state_fb_.fbAiRecommendBottomGapPx = Math.max(gapDefault, h);
      if (typeof ctx.ensureMessageListBottomMargin === 'function') ctx.ensureMessageListBottomMargin();
    } catch (_) {}
  };

  const scheduleSyncAiPolishMessageListBottomMargin = () => {
    const run = () => syncAiPolishMessageListBottomMargin();
    requestAnimationFrame(() => requestAnimationFrame(run));
    window.setTimeout(run, 60);
    window.setTimeout(run, 280);
    window.setTimeout(run, 600);
  };

  const resolveFacebookTranslateInvoker = (p) =>
    ctx.invokeWithPlatform('controller.translateWorkCtr.normalTranslate', p);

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

  const fetchAiPolishZhOne = async (index, sharedFromLang, sharedTranslate) => {
    const translate = typeof sharedTranslate === 'function' ? sharedTranslate : resolveFacebookTranslateInvoker;
    let fromLang = sharedFromLang;
    if (fromLang == null || fromLang === '') {
      const cfg = await fetchTranslateConfigNew();
      fromLang = cfg?.sendSettings?.send_languageTarget || 'en';
    }
    const { options } = translateUi.getAiPolishTranslateState();
    const text = options[index];
    if (!text || !String(text).trim()) {
      translateUi.setAiPolishZhLineState(index, { status: 'error', msg: '内容为空' });
      translateUi.updateAiPolishZhRow(index);
      return;
    }
    try {
      const res = await translate({
        content: String(text).trim(),
        fromLang,
        toLang: 'zh',
        skipChineseBlock: true,
        ...optionalSessionKeyPayload(),
      });
      const okText = String(res?.data?.translatedContent || '').trim();
      if (res?.success && okText) {
        translateUi.setAiPolishZhLineState(index, { status: 'ok', text: okText });
      } else {
        translateUi.setAiPolishZhLineState(index, { status: 'error', msg: res?.msg || '翻译失败' });
      }
    } catch (e) {
      translateUi.setAiPolishZhLineState(index, { status: 'error', msg: e?.message || '翻译异常' });
    }
    translateUi.updateAiPolishZhRow(index);
  };

  const syncAiPolishZhLines = async () => {
    if (!getAiPolishShowZh()) return;
    const { options } = translateUi.getAiPolishTranslateState();
    if (!options.length) return;
    const cfg = await fetchTranslateConfigNew();
    const fromLang = cfg?.sendSettings?.send_languageTarget || 'en';
    const translate = resolveFacebookTranslateInvoker;
    await Promise.all(options.map((_, i) => fetchAiPolishZhOne(i, fromLang, translate)));
  };

  const sendAiPolishTranslateSelection = async (sendBtnEl, optionIndex) => {
    if (translateUi.isAiPolishSending()) return;
    translateUi.setAiPolishSending(true);
    const sendBtn = sendBtnEl || getElement_ChatSendBtn();
    if (!sendBtn) {
      translateUi.setAiPolishSending(false);
      return;
    }
    const composer = getFacebookComposerElement(sendBtn);
    if (!composer) {
      translateUi.setAiPolishSending(false);
      return;
    }
    if (Number.isFinite(Number(optionIndex))) translateUi.setAiPolishSelectedIndex(optionIndex);
    const selected = translateUi.getSelectedAiPolishText();
    if (!selected) {
      translateUi.setAiPolishSending(false);
      return;
    }
    if (!(await validateFinalSendText(selected, 'translatedChineseBlocked'))) {
      translateUi.setAiPolishSending(false);
      return;
    }
    const aiSource = String(translateUi.getAiPolishTranslateState?.().aiPolishTranslateSource || '').trim();
    const polishIdx = Number.isFinite(Number(optionIndex))
      ? Number(optionIndex)
      : Number(translateUi.getAiPolishTranslateState?.().selectedIndex);
    const receiveCacheOriginal = resolveSendOriginalText(aiSource, { polishIndex: polishIdx });
    try {
      suppressComposerTextVisible();
      translateUi.hideAiPolishTranslateDialog();
      const ready = await ensureTranslatedTextReadyToSend(sendBtn, composer, selected);
      if (!ready) {
        window.electronAPI?.showNotification?.({ message: '译文写入失败，已取消发送', type: 'is-warning' });
        return;
      }
      translateUi.setAiPolishSendWatchdog(
        window.setTimeout(() => {
          translateUi.setAiPolishSending(false);
          isBlock = false;
          clearNativeSendBypass();
        }, 3000),
      );
      await nativeComposerSend(sendBtn, selected, { receiveCacheOriginal });
    } finally {
      restoreComposerTextVisible();
      window.setTimeout(() => {
        translateUi.setAiPolishSending(false);
        translateUi.clearAiPolishSendWatchdog();
      }, 120);
    }
  };

  const closeAiPolishTranslateAndClearComposer = async () => {
    const composer = getFacebookComposerElement();
    translateUi.hideAiPolishTranslateDialog();
    if (!composer) return;
    await replaceFacebookComposerText(composer, '');
  };

  const hasActiveAiPolishTranslateDialog = () => translateUi.hasActiveAiPolishTranslateDialog();

  /** 从主进程读取 fyType 并设置默认模式 UI（不写盘、不拉全量配置） */
  const applyDefaultFyTypeFromPlatform = async () => {
    console.log('applyDefaultFyTypeFromPlatform---------');
    const skInfo =
      typeof window.chat365_getSessionKey === 'function' ? window.chat365_getSessionKey() : null;
    if (!skInfo?.platform || !skInfo?.sessionKey) return;
    const p_sk = { platform: skInfo.platform, sessionKey: skInfo.sessionKey };
    try {
      const va = await ipc.invoke('controller.translateConfigCtr.getFyTypeByPlatform', p_sk);
      if (!va?.success || !Number.isFinite(Number(va.fyType))) return;
      console.log('applyDefaultFyTypeFromPlatform---------', Number(va.fyType));
      translateUi?.setDefaultFyTypeUi?.(Number(va.fyType));
    } catch (_) {}
  };

  let translateUi = null;
  if (typeof window.createChat365TranslateSendUi === 'function') {
    translateUi = window.createChat365TranslateSendUi({
      platform: 'FaceBook',
      fyOptions: FB_FY_OPTIONS,
      getCurrentFyType,
      setFyType,
      switchFyTypeForDoSomething,
      getThreadComposer,
      getComposerElement: getFacebookComposerElement,
      focusComposerCaretEnd: focusChatInputCaretEnd,
      hideLoadingOverlay: hideSendTranslateLoadingOverlayImmediate,
      getAiPolishShowZh,
      setAiPolishShowZh,
      fetchAiPolishZhOne,
      syncAiPolishZhLines,
      onAiPolishPanelLayoutChange: scheduleSyncAiPolishMessageListBottomMargin,
      retryBtnClass: FB_AI_RECOMMEND_RETRY_BTN_CLASS,
      retryBtnSvg: FB_AI_RECOMMEND_RETRY_SVG,
      onBeforeFyTypeChange: async (value) => {
        const account = await ctx.fetchAccountInfo();
        if (
          (
            value === FT.NORMAL_DIRECT ||
            value === FT.NORMAL_PREVIEW ||
            value === FT.NORMAL_GOOGLE_DEEPL_PREVIEW
          ) &&
          account?.translated === 0
        ) {
          window.electronAPI?.showNotification?.({ message: '无普通翻译权限，请联系管理员开启', type: 'is-danger', duration: 1500 });
          return FT.NONE_CHECK_CN;
        }
        if ((value === FT.AI_DIRECT || value === FT.AI_PREVIEW) && account?.aiTranslated === 0) {
          window.electronAPI?.showNotification?.({ message: '无Ai翻译权限，请联系管理员开启', type: 'is-danger', duration: 1500 });
          return FT.NONE_CHECK_CN;
        }
        if (value === FT.AI_POLISH && account?.aiPolishing === 0) {
          window.electronAPI?.showNotification?.({ message: '无Ai润色权限，请联系管理员开启', type: 'is-danger', duration: 1500 });
          return FT.NONE_CHECK_CN;
        }
        return value;
      },
      onUpdateFyTypeUiExtra: () => injectUi_alterInputTip(),
      onGearClick: () => {
        ipc.send('open-ai-drawer', {
          source: 'FaceBook_2_MsgSendTranslate.gear',
          platform: 'FaceBook',
          target: 'send',
        });
      },
      onAiPolishSendClick: (idx) => sendAiPolishTranslateSelection(undefined, idx),
      onAiPolishCloseClick: () => closeAiPolishTranslateAndClearComposer(),
    });
  } else {
    console.error('[FaceBook_2_MsgSendTranslate] common_ui_translate.js 未注入');
    translateUi = {
      showTypeSelector: () => {},
      setDefaultFyTypeUi: () => {},
      hideNormalAndAiPolishTranslate: () => {},
      bindTranslateDialogsOnRouteChange: () => {},
      showNormalTranslateDialog: () => {},
      resetNormalTranslate: () => {},
      showAiPolishTranslateDialog: () => {},
      hideAiPolishTranslateDialog: () => {},
      hasActiveAiPolishTranslateDialog: () => false,
      getNormalTranslateState: () => ({ normalTranslateSource: '', normalTranslateTranslation: '', normalTranslateCurrentText: '' }),
      setNormalTranslateState: () => {},
      setAiPolishTranslateSource: () => {},
      getAiPolishTranslateState: () => ({ aiPolishTranslateSource: '' }),
      isAiPolishSending: () => false,
      getAiPolishTranslatePanelEl: () => null,
      isAiPolishTranslateVisible: () => false,
    };
  }

  const {
    showTypeSelector,
    hideNormalAndAiPolishTranslate,
    bindTranslateDialogsOnRouteChange,
    showNormalTranslateDialog,
    resetNormalTranslate,
    showAiPolishTranslateDialog,
    hideAiPolishTranslateDialog,
  } = translateUi;
  const isComposerTarget = (target) => {
    if (target?.getAttribute?.('role') === 'textbox' && target?.isContentEditable) return true;
    return !!target?.closest?.('[role="textbox"][contenteditable="true"]');
  };

  const isComposerEnterSendKey = (event) =>
    event.key === 'Enter' &&
    !event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.isComposing;

  /** 与 WhatsApp 一致：预览确认时优先取用户编辑后的 currentText */
  const getPreviewConfirmState = () => {
    const state = translateUi.getNormalTranslateState();
    const previewSource = String(state.normalTranslateSource || '').trim();
    const previewText = String(state.normalTranslateCurrentText || state.normalTranslateTranslation || '').trim();
    return { previewSource, previewText };
  };

  const shouldConfirmPreviewSend = (fyType, currentInput, previewSource, previewText) =>
    (fyType === FT.NORMAL_PREVIEW || fyType === FT.NORMAL_GOOGLE_DEEPL_PREVIEW || fyType === FT.AI_PREVIEW) &&
    !!previewText &&
    !!previewSource &&
    !!currentInput &&
    currentInput === previewSource;

  // 普通翻译预览确认发送：校验后写入并发送。
  const confirmPreviewAndSend = async (sendBtnEl) => {
    const { previewSource: normalTranslateSource, previewText: normalTranslateCurrentText } = getPreviewConfirmState();
    if (_isConfirmingPreview || !normalTranslateSource || !normalTranslateCurrentText) return;
    _isConfirmingPreview = true;
    try {
      if (!(await validateFinalSendText(normalTranslateCurrentText, 'translatedChineseBlocked'))) return;
      suppressComposerTextVisible();
      const composer = getFacebookComposerElement(sendBtnEl);
      const ready = await ensureTranslatedTextReadyToSend(sendBtnEl, composer, normalTranslateCurrentText);
      if (!ready) {
        window.electronAPI?.showNotification?.({ message: '译文写入失败，已取消发送', type: 'is-warning' });
        return;
      }
      const previewSource = normalTranslateSource;
      resetNormalTranslate();
      await nativeComposerSend(sendBtnEl, normalTranslateCurrentText, { sourceText: previewSource });
    } finally {
      restoreComposerTextVisible();
      setTimeout(() => {
        _isConfirmingPreview = false;
      }, 300);
    }
  };

  // 发送主流程：按当前模式执行翻译、预览或直发。
  const runTranslateThenSend = async (sendBtnEl) => {
    const fyType = getCurrentFyType();
    const forceReloadConfig = lastConfigFyType !== fyType;
    const translateConfigNew = await fetchTranslateConfigNew({ force: forceReloadConfig });
    lastConfigFyType = fyType;
    const sendSettings = translateConfigNew?.sendSettings || {};
    const receiveSettings = translateConfigNew?.receiveSettings || {};
    debugFbTranslate('fyType/config selected', {
      fyType,
      sendLanguageChannel:
        fyType === FT.AI_DIRECT || fyType === FT.AI_PREVIEW || fyType === FT.AI_POLISH
          ? sendSettings.send_ai_LanguageChannel
          : sendSettings.send_normal_LanguageChannel,
      sendLanguageSource: sendSettings.send_languageSource,
      sendLanguageTarget: sendSettings.send_languageTarget,
      receiveLanguageChannel: receiveSettings.rec_LanguageChannel,
      receiveLanguageSource: receiveSettings.rec_LanguageSource,
      receiveLanguageTarget: receiveSettings.rec_LanguageTarget,
    });
    const source = (getFacebookComposerText(sendBtnEl) || '').trim();
    if (fyType === FT.NONE || fyType === FT.LEGACY_NONE) {
      if (rejectChineseSourceIfBlocked(source, translateConfigNew)) return;
      await nativeComposerSend(sendBtnEl, source, { sourceText: source });
      return;
    }
    if (!source) {
      if (hasPendingFileUploadInComposer()) {
        await nativeComposerSend(sendBtnEl, '', { skipReceiveCache: true });
        return;
      }
      window._inner_show_dialog_tip_?.('输入框为空，未发送');
      return;
    }
    // 纯数字或纯表情：不走翻译，直接发送。
    if (typeof shouldSkipTranslateContent === 'function' && shouldSkipTranslateContent(source)) {
      if (rejectChineseSourceIfBlocked(source, translateConfigNew)) return;
      await nativeComposerSend(sendBtnEl, source, { sourceText: source });
      return;
    }
    // 预览模式二次确认：与 WhatsApp handleNormalPreview 一致，避免走重复翻译且漏拦原生发送。
    if (fyType === FT.NORMAL_PREVIEW || fyType === FT.NORMAL_GOOGLE_DEEPL_PREVIEW || fyType === FT.AI_PREVIEW) {
      const { previewSource, previewText } = getPreviewConfirmState();
      if (shouldConfirmPreviewSend(fyType, source, previewSource, previewText)) {
        await confirmPreviewAndSend(sendBtnEl);
        return;
      }
    }
    if (fyType === FT.NONE_CHECK_CN) {
      const blockChinese = !!translateConfigNew?.sendSettings?.send_blockChinese;
      if (blockChinese && containsChineseText(source)) {
        showBlockedSendNotification('sourceChineseBlocked');
        return;
      }
      const tSens9 = performance.now();
      const sens9 = await runFbSensitiveCheckForSend(source);
      const sensitiveMs9 = Math.round(performance.now() - tSens9);
      if (sens9.isSensitive) {
        const line9 = buildFbTranslateTimingLogLine(sensitiveMs9, 0, source);
        console.log(line9);
        await showFbSensitiveBlockedUi(sens9.reason, line9);
        return;
      }
      console.log(buildFbTranslateTimingLogLine(sensitiveMs9, 0, source));
      await nativeComposerSend(sendBtnEl, source, { sourceText: source });
      return;
    }
    const tSensitive0 = performance.now();
    const sensitivePeek = await runFbSensitiveCheckForSend(source);
    const sensitiveMs = Math.round(performance.now() - tSensitive0);
    if (sensitivePeek.isSensitive) {
      const lineBlock = buildFbTranslateTimingLogLine(sensitiveMs, 0, source);
      console.log(lineBlock);
      await showFbSensitiveBlockedUi(sensitivePeek.reason, lineBlock);
      return;
    }
    const logTranslateTiming = (translateMs) => {
      console.log(buildFbTranslateTimingLogLine(sensitiveMs, translateMs, source));
      debugFbTranslate('translate-timing-ms', { sensitiveMs, translateMs, total: sensitiveMs + translateMs });
    };

    const translate = (p) => ctx.invokeWithPlatform('controller.translateWorkCtr.normalTranslate', p);
    const composer = getFacebookComposerElement(sendBtnEl);
    if (fyType === FT.AI_DIRECT || fyType === FT.AI_PREVIEW) {
      resetNormalTranslate();
      const aiTranslateSimple = (p) => ctx.invokeWithPlatform('controller.translateWorkCtr.aiTranslateSimple', p);
      let history = [];
      if (
        !!sendSettings.send_ai_historyCountToggle &&
        typeof ctx.getLatestConversationMessageTexts === 'function'
      ) {
        let historyCount = Math.floor(Number(sendSettings.send_ai_historyCount) || 0);
        if (!historyCount) historyCount = 3;
        history = ctx.getLatestConversationMessageTexts(historyCount, {
          filterPureEmoji: true,
          filterPureNumber: false,
        });
      }
      debugFbTranslate('ai translate request', {
        model: sendSettings.send_ai_LanguageChannel,
        aiTarget: sendSettings.send_languageTarget,
        historyLen: history.length,
        historyToggle: !!sendSettings.send_ai_historyCountToggle,
      });
      const tTranslate0 = performance.now();
      const aiRes = await aiTranslateSimple({
        content: source,
        fyType,
        history: Array.isArray(history) ? history : [],
        ...optionalSessionKeyPayload(),
      });
      const translateMs = Math.round(performance.now() - tTranslate0);
      const aiContent = String(aiRes?.data?.content || '').trim();
      if (!aiRes?.success || !aiContent) {
        logTranslateTiming(translateMs);
        window.electronAPI?.showNotification?.({ message: aiRes?.msg || 'AI 翻译失败，未发送', type: 'is-danger' });
        return;
      }
      const aiBlockChinese = !!translateConfigNew?.sendSettings?.send_blockChinese;
      if (aiBlockChinese && containsChineseText(aiContent)) {
        logTranslateTiming(translateMs);
        showBlockedSendNotification('translatedChineseBlocked');
        return;
      }
      logTranslateTiming(translateMs);
      hideAiPolishTranslateDialog();
      if (fyType === FT.AI_PREVIEW) {
        translateUi.setNormalTranslateState(source, aiContent, aiContent);
        showNormalTranslateDialog(aiContent, composer);
        return;
      }
      const aiReady = await ensureTranslatedTextReadyToSend(sendBtnEl, composer, aiContent);
      if (!aiReady) {
        window.electronAPI?.showNotification?.({ message: '译文写入失败，已取消发送', type: 'is-warning' });
        return;
      }
      await nativeComposerSend(sendBtnEl, aiContent, { sourceText: source });
      return;
    }
    else if (fyType === FT.AI_POLISH) {
      resetNormalTranslate();
      const aiTranslatePolishAndSuggest = (p) =>
        ctx.invokeWithPlatform('controller.translateWorkCtr.aiTranslatePolishAndSuggest', p);
      const suggestionCount =3;

      let history = [];
      if (
        !!sendSettings.send_ai_historyCountToggle &&
        typeof ctx.getLatestConversationMessageTexts === 'function'
      ) {
        let historyCount = Math.floor(Number(sendSettings.send_ai_historyCount) || 0);
        if (!historyCount) historyCount = 3;
        history = ctx.getLatestConversationMessageTexts(historyCount, {
          filterPureEmoji: true,
          filterPureNumber: false,
        });
      }
      debugFbTranslate('ai translate request', {
        suggestionCount,
        model: sendSettings.send_ai_LanguageChannel,
        aiTarget: sendSettings.send_languageTarget,
        historyLen: history.length,
        historyToggle: !!sendSettings.send_ai_historyCountToggle,
      });
      const tTranslate0 = performance.now();
      const aiRes = await aiTranslatePolishAndSuggest({
        content: source,
        suggestionCount,
        fyType,
        history: Array.isArray(history) ? history : [],
        ...optionalSessionKeyPayload(),
      });
      const translateMs = Math.round(performance.now() - tTranslate0);
      const aiContent = String(aiRes?.data?.content || '').trim();
      if (!aiRes?.success || !aiContent) {
        logTranslateTiming(translateMs);
        window.electronAPI?.showNotification?.({ message: aiRes?.msg || 'AI 翻译失败，未发送', type: 'is-danger' });
        return;
      }
      const aiBlockChinese = !!translateConfigNew?.sendSettings?.send_blockChinese;
      const suggestions = Array.isArray(aiRes?.data?.suggestions) ? aiRes.data.suggestions : [];
      const candidateList = [...suggestions, aiContent].filter((text) => typeof text === 'string' && text.trim());
      if (!candidateList.length) {
        logTranslateTiming(translateMs);
        window.electronAPI?.showNotification?.({ message: 'AI 推荐为空，请重试', type: 'is-warning' });
        return;
      }
      logTranslateTiming(translateMs);
      translateUi.setAiPolishTranslateSource(source);
      showAiPolishTranslateDialog(candidateList, composer);
      return;
    }
    hideAiPolishTranslateDialog();
    debugFbTranslate('normal/msg translate request', {
      fyType,
      from: sendSettings.send_languageSource,
      to: sendSettings.send_languageTarget,
    });
    const tTranslate0 = performance.now();
    const res = await translate({
      content: source,
      fyType,
      translatePlatform: 'Google',
      ...optionalSessionKeyPayload(),
    });
    const translateMs = Math.round(performance.now() - tTranslate0);
    if (!res?.success || !res.data?.translatedContent) {
      logTranslateTiming(translateMs);
      window.electronAPI?.showNotification?.({ message: res?.msg || '翻译失败，未发送', type: 'is-danger' });
      return;
    }
    const translated = String(res.data.translatedContent).trim();
    //window._inner_show_dialog_tip_?.(`原文：${source}\n译文：${translated}`);===》测试
    if (fyType === FT.NORMAL_PREVIEW || fyType === FT.NORMAL_GOOGLE_DEEPL_PREVIEW) {
      logTranslateTiming(translateMs);
      translateUi.setNormalTranslateState(source, translated, translated);
      if (fyType === FT.NORMAL_GOOGLE_DEEPL_PREVIEW) {
        showNormalTranslateDialog(translated, composer, {
          compareLabel: 'DeepL回译',
          compareText: await fetchDeepLCompareText(translated),
        });
      } else {
        showNormalTranslateDialog(translated, composer);
      }
      return;
    }
    const normalBlockChinese = !!translateConfigNew?.sendSettings?.send_blockChinese;
    if (normalBlockChinese && containsChineseText(translated)) {
      logTranslateTiming(translateMs);
      showBlockedSendNotification('translatedChineseBlocked');
      return;
    }
    logTranslateTiming(translateMs);
    const directReady = await ensureTranslatedTextReadyToSend(sendBtnEl, composer, translated);
    if (!directReady) {
      window.electronAPI?.showNotification?.({ message: '译文写入失败，已取消发送', type: 'is-warning' });
      return;
    }
    await nativeComposerSend(sendBtnEl, translated, { sourceText: source });
  };

  const FB_INPUT_TIP_ALTERED_ATTR = 'data-chat365-fb-input-tip-altered';

  /** 将输入框同级下一节点内的子 div（原文案 Aa）改为「翻译已开启」。 */
  const injectUi_alterInputTip = () => {
    let text;
    if (currentFyType === FT.NONE_CHECK_CN || currentFyType === FT.NONE || currentFyType === FT.LEGACY_NONE) {
      text = '翻译已关闭';
    } else if (currentFyType === FT.AI_DIRECT || currentFyType === FT.AI_PREVIEW || currentFyType === FT.AI_POLISH) {
      text = 'Ai翻译已开启';
    } else {
      text = '翻译已开启';
    }
    //if (document.querySelector(`[${FB_INPUT_TIP_ALTERED_ATTR}="1"]`)) return true;//这个会导致不会更新文字。
    const input = getElement_ChatInput();
    if (!input) return false;
    const sibling = input.nextElementSibling;
    if (!sibling || sibling.nodeType !== Node.ELEMENT_NODE) return false;
    const tipDiv = Array.from(sibling.children).find((el) => el.tagName === 'DIV');
    if (!tipDiv) return false;
    const html = String(tipDiv.innerHTML || '').trim();
    // if (html !== 'Aa') return false;
    tipDiv.textContent = text;
    tipDiv.setAttribute(FB_INPUT_TIP_ALTERED_ATTR, '1');
    return true;
  };



  const runTranslateThenSendFromUserAction = (sendBtnEl) => {
    const useLoadingOverlay = shouldShowSendTranslateLoadingOnSend();
    if (useLoadingOverlay) beginSendTranslateLoadingSession();
    return runTranslateThenSend(sendBtnEl)
      .catch((err) => {
        console.error('[FaceBook_2_TranslatePanel] translate-send:', err);
        window.electronAPI?.showNotification?.({ message: '翻译或发送异常', type: 'is-danger' });
      })
      .finally(() => {
        if (useLoadingOverlay) {
          endSendTranslateLoadingSession();
          injectUi_alterInputTip();
        }
      });
  };

  const isSendButtonTarget = (target) => {
    const sendRoot = getElement_ChatSendBtn();
    return !!sendRoot && sendRoot.contains(target);
  };

  const onSendPointerDown = (event) => {
    if (!isSendButtonTarget(event.target)) return;
    if (tryConsumeNativeSendBypass(event)) return;
    if (mustBlockNativeSendForTranslate()) blockNativeSendPointerWithoutPreventingClick(event);
  };

  document.addEventListener('pointerdown', onSendPointerDown, true);
  document.addEventListener('mousedown', onSendPointerDown, true);

  document.addEventListener(
    'click',
    function (e) {
      if (tryConsumeNativeSendBypass(e)) return;
      if (translateUi.isAiPolishSending()) {
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      const sendRoot = getElement_ChatSendBtn();
      const el = sendRoot?.contains(e.target) ? sendRoot : null;
      if (!el) return;
      if (isSendInteractionBlocked()) {
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      const fyType = getCurrentFyType();
      const currentInput = (getFacebookComposerText(el) || '').trim();
      const { previewSource, previewText } = getPreviewConfirmState();
      if (shouldConfirmPreviewSend(fyType, currentInput, previewSource, previewText)) {
        e.stopImmediatePropagation();
        e.preventDefault();
        isBlock = true;
        confirmPreviewAndSend(el).finally(() => (isBlock = false));
        return;
      }
      if (fyType === FT.AI_POLISH && hasActiveAiPolishTranslateDialog()) {
        e.stopImmediatePropagation();
        e.preventDefault();
        isBlock = true;
        sendAiPolishTranslateSelection(el).finally(() => (isBlock = false));
        return;
      }
      e.stopImmediatePropagation();
      e.preventDefault();
      isBlock = true;
      runTranslateThenSendFromUserAction(el).finally(() => (isBlock = false));
    },
    true
  );

  const onComposerKeyDown = (e) => {
    if (!isComposerTarget(e.target) && !isMessengerComposerFocused()) return;
    if (!isComposerEnterSendKey(e)) return;
    if (tryConsumeNativeSendBypass(e)) return;
    if (translateUi.isAiPolishSending()) {
      e.stopImmediatePropagation();
      e.preventDefault();
      return;
    }
    const sendBtn = getElement_ChatSendBtn();
    const currentInput = (getFacebookComposerText(sendBtn) || '').trim();
    if (!currentInput && !hasPendingFileUploadInComposer()) return;
    // 翻译模式下必须先拦截原生 Enter 发送，避免网络慢时中文抢先发出（对齐 WhatsApp onComposerKeyDown）。
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    if (isSendInteractionBlocked()) return;
    if (!sendBtn) {
      window.electronAPI?.showNotification?.({ message: '未找到发送按钮，已拦截发送', type: 'is-warning' });
      return;
    }
    const fyType = getCurrentFyType();
    const { previewSource, previewText } = getPreviewConfirmState();
    if (shouldConfirmPreviewSend(fyType, currentInput, previewSource, previewText)) {
      isBlock = true;
      confirmPreviewAndSend(sendBtn).finally(() => (isBlock = false));
      return;
    }
    if (fyType === FT.AI_POLISH && hasActiveAiPolishTranslateDialog()) {
      isBlock = true;
      sendAiPolishTranslateSelection(sendBtn).finally(() => (isBlock = false));
      return;
    }
    isBlock = true;
    runTranslateThenSendFromUserAction(sendBtn).finally(() => (isBlock = false));
  };

  document.addEventListener('keydown', onComposerKeyDown, true);

  document.addEventListener(
    'input',
    (e) => {
      const t = e.target;
      const inComposer = t?.getAttribute?.('role') === 'textbox' || !!t?.closest?.('[role="textbox"][contenteditable="true"]');
      if (!inComposer) return;
      const now = (getFacebookComposerText() || '').trim();
      const { normalTranslateSource } = translateUi.getNormalTranslateState();
      const { aiPolishTranslateSource } = translateUi.getAiPolishTranslateState();
      if (normalTranslateSource && (!now || now !== normalTranslateSource)) resetNormalTranslate();
      if (aiPolishTranslateSource && now !== aiPolishTranslateSource) hideAiPolishTranslateDialog();
    },
    true
  );
 //人设话术自动回复：发送文本
  ctx.validateFacebookFinalSendText = validateFinalSendText;
  ctx.sendFacebookNativeComposerText = async (text, typingMs = 80, totalDuration) => {
    console.log( '---sendFacebookNativeComposerText', typingMs);
    
    const content = String(text || '').trim();
    if (!content) return false;
    if (!(await validateFinalSendText(content, 'sourceChineseBlocked'))) return false;
    const composer = getFacebookComposerElement() || ctx.getElement_ChatInput?.();
    if (!composer) return false;
    beginSendTranslateLoadingSession('AI 正在为您输入话术...', { suppressText: false });
    try {
      const waitTypingMs = Math.max(0, Number(totalDuration) || 0);
      const ready = await typeFacebookComposerText(composer, content, { totalTypingMs: waitTypingMs });
      if (!ready) return false;
      let sendBtn = null;
      for (let i = 0; i < 16; i++) {
        sendBtn = getElement_ChatSendBtn();
        if (sendBtn) break;
        await delay(80);
      }
      if (!sendBtn) return false;
      return nativeComposerSend(sendBtn, content, { sourceText: content });
    } finally {
      endSendTranslateLoadingSession();
    }
  };
  ctx.sendFacebookPersonaImage = async (imageUrl, options = {}) => {
    const url = String(imageUrl || '').trim();
    if (!url) return false;
    const composer = getFacebookComposerElement() || ctx.getElement_ChatInput?.();
    if (!composer) return false;
    beginSendTranslateLoadingSession('AI 正在为您发送图片...', { suppressText: false });
    try {
      const waitBeforeSendMs = Math.max(0, Number(options?.totalDuration || options?.typingMs) || 0);
      if (waitBeforeSendMs) await delay(waitBeforeSendMs);
      const file = await fetchPersonaImageFile(url);
      const pasted = dispatchPersonaImagePaste(composer, file);
      let ready = await waitPersonaImageUploadReady();
      if (!ready && !pasted) {
        tryPersonaImageFileInputFallback(file);
        ready = await waitPersonaImageUploadReady();
      }
      if (!ready) {
        tryPersonaImageFileInputFallback(file);
        ready = await waitPersonaImageUploadReady({ timeoutMs: 8000 });
      }
      if (!ready) return false;
      return clickFacebookSendForPersonaImage();
    } catch (error) {
      console.error('[FaceBook_2_MsgSendTranslate] send persona image failed:', error);
      return false;
    } finally {
      endSendTranslateLoadingSession();
    }
  };
  ctx.sendChat365PersonaImage = async (imageUrl, options = {}) =>
    ctx.sendFacebookPersonaImage(imageUrl, options);
  ctx.sendChat365PersonaText = async (text, options = {}) =>
    ctx.sendFacebookNativeComposerText(text, options?.typingMs, options?.totalDuration);

  ctx.showTypeSelector = showTypeSelector;
  ctx.applyDefaultFyTypeFromPlatform = applyDefaultFyTypeFromPlatform;

  ipc.on('translate-config-updated', (_event, payload) => {
    if (payload?.platform !== ctx.getPlatform()) return;
    if (payload?.type !== 'translateConfigNew') return;
    translateConfigNewCache = null;
    translateConfigNewCacheSessionKey = '';
    lastConfigFyType = null;
    fetchTranslateConfigNew({ force: true }).catch(() => {});
    applyDefaultFyTypeFromPlatform().catch(() => {});
  });

  bindTranslateDialogsOnRouteChange();
  ctx.addEventListenerOnRouteChange?.(function(){
    translateUi?.hideNormalAndAiPolishTranslate();
    applyDefaultFyTypeFromPlatform();
  });
})();

