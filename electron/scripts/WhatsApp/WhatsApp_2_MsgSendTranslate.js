/**
 * WhatsApp 发送侧翻译：接入 common_ui_translate.js，覆盖普通输入框与媒体 caption 输入框。
 */
(() => {
  const ctx = window.__chat365_wa_ctx;
  
  if (!ctx?.ipc) {return;}
  if (window._state_wa_?.sendTranslateBound) {;return;}
  (window._state_wa_ = window._state_wa_ || {}).sendTranslateBound = true;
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

  /** WhatsApp 专用下拉项：含 AI翻译(预览)，其他平台暂不展示 */
  const WA_FY_OPTIONS = [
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
  /** 程序化原生发送前锁定的译文；与输入框不一致或仍含中文时不放行 */
  let pendingNativeSendText = '';
  let isProcessingSend = false;
  let isBatchTranslatingMedia = false;
  /** 翻译/发送流程中禁止用户再次点发送或按 Enter（与遮罩 session 嵌套计数一致） */
  let sendTranslateBlockDepth = 0;
  let sendTranslateBlockUntil = 0;
  let mediaAutoBatchMode = false;
  let mediaBatchPendingKey = '';
  const mediaTranslationState = new Map();

  const getSessionKey = () => String(ctx.buildWhatsAppTranslateSessionKey?.() || '').trim();
  const optionalSessionKeyPayload = () => {
    const sessionKey = getSessionKey();
    return sessionKey ? { sessionKey } : {};
  };
  const getCurrentFyType = () => normalizeFyType(currentFyType);
  const setFyType = (value) => {
    currentFyType = normalizeFyType(value);
  };
  const containsChineseText = (text) => /[\u3400-\u9fff]/.test(String(text || ''));
  const isBlockChineseEnabled = () => !!translateConfigNewCache?.sendSettings?.send_blockChinese;
  const isTranslateSendMode = (fyType = getCurrentFyType()) =>
    [
      FT.NORMAL_DIRECT,
      FT.NORMAL_PREVIEW,
      FT.NORMAL_GOOGLE_DEEPL_PREVIEW,
      FT.AI_DIRECT,
      FT.AI_PREVIEW,
      FT.AI_POLISH,
    ].includes(fyType);
  const notify = (message, type = 'is-warning') => {
    try {
      window.electronAPI?.showNotification?.({ message, type, duration: 1500 });
    } catch (_) {}
  };
  /** 多文件轮询：刷新「翻译中」遮罩；已在 session 内时不再重复 begin */
  const notifyBatchTranslating = (batchIndex, batchTotal) => {
    try {
      void batchIndex;
      void batchTotal;
      if (sendTranslateBlockDepth > 0 && typeof sendTranslateLoadingOverlay.show === 'function') {
        sendTranslateLoadingOverlay.show();
        return;
      }
      beginSendTranslateLoadingSession();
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

  /** 输入框底部提示文案：不翻译 → 已关闭，其余模式 → 已开启 */  
  const getComposeInputTipText = () => {
    const mode = getCurrentFyType();
    if (mode === FT.NONE_CHECK_CN || mode === FT.NONE || mode === FT.LEGACY_NONE) {
      return '翻译已关闭';
    }
    return '翻译已开启';
  };

  /** 【主窗口的输入框-》翻译状态提示】 */
  const alterMainComposeInputTip = () => {
    const t = document.querySelector(
      'div[contenteditable="true"][data-testid="conversation-compose-box-input"]',
    )?.nextElementSibling?.children?.[0];
    if (t) t.innerHTML = getComposeInputTipText();
  };
  /** 【上传页的输入框-》翻译状态提示】 */
  const WA_COMPOSE_ATTACH_BTN_SEL = 'div[data-testid="compose-box"] button[aria-haspopup="menu"]';
  const WA_COMPOSE_PLUS_BTN_SEL = 'span[data-icon="plus"]';
  const isComposeAttachTriggerClick = (event) => {
    const target = event.target;
    if (target?.closest?.(WA_COMPOSE_ATTACH_BTN_SEL)) return true;//【主界面+号】
    if (target?.closest?.(WA_COMPOSE_PLUS_BTN_SEL)?.closest?.('button')) return true;//【文件弹窗+号】
    return false;
  };
  const WA_ATTACH_MENU_SEL = 'div[data-menu-content="true"]';
  let mediaCaptionInputTipObserver = null;
  let attachMenuObserver = null;
  const stopWatchMediaCaptionInputTip = () => {
    mediaCaptionInputTipObserver?.disconnect?.();
    mediaCaptionInputTipObserver = null;
  };
  const stopWatchAttachMenu = () => {
    attachMenuObserver?.disconnect?.();
    attachMenuObserver = null;
  };
  /** 附件「+」菜单关闭后恢复翻译条 z-index */
  const watchAttachMenuContent = () => {
    stopWatchAttachMenu();
    let seenMenu = !!document.querySelector(WA_ATTACH_MENU_SEL);
    const sync = () => {
      if (document.querySelector(WA_ATTACH_MENU_SEL)) {
        seenMenu = true;
        return;
      }
      if (!seenMenu) return;
      translateUi.positionTypeSelector(999);
      stopWatchAttachMenu();
    };
    attachMenuObserver = new MutationObserver(sync);
    attachMenuObserver.observe(document.body, { childList: true, subtree: true });
  };
  /** 上传 caption 出现后改提示；找到即 disconnect，避免卡页 */
  const watchMediaCaptionInputTipOnce = () => {

    stopWatchMediaCaptionInputTip();
    const existing = document.querySelector(
      'div[contenteditable="true"][data-testid="media-caption-input-container"]',
    );
    if (existing) {
      const t = existing.nextElementSibling?.children?.[0];
      if (t) t.innerHTML = getComposeInputTipText();
      return;
    }
    mediaCaptionInputTipObserver = new MutationObserver((_, obs) => {
      console.log('---------------------watchMediaCaptionInputTipOnce---------------------------------MutationObserver');
      const target = document.querySelector(
        'div[contenteditable="true"][data-testid="media-caption-input-container"]',
      );
      if (!target) return;
      obs.disconnect();
      mediaCaptionInputTipObserver = null;
      const t = target.nextElementSibling?.children?.[0];
      if (t) t.innerHTML = getComposeInputTipText();
    });
    mediaCaptionInputTipObserver.observe(document.body, { childList: true, subtree: true });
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

  const getAiPolishShowZh = () => !!(window._state_wa_ && window._state_wa_.aiRecommendShowZh);
  const setAiPolishShowZh = (value) => {
    (window._state_wa_ = window._state_wa_ || {}).aiRecommendShowZh = !!value;
  };

  const SEND_TRANSLATE_LOADING_NOOP = {
    beginSession: () => {},
    endSession: () => {},
    hideImmediate: () => {},
  };
  const sendTranslateLoadingOverlay =
    typeof ctx.createWaSendTranslateLoadingOverlay === 'function'
      ? ctx.createWaSendTranslateLoadingOverlay({
          getComposerElement: ctx.getElement_ChatInputWrap,
          timeoutMs: 20000,
          hideDelayMs: 100,
        })
      : SEND_TRANSLATE_LOADING_NOOP;
  const SEND_TRANSLATE_BLOCK_TAIL_MS = 450;  
  const NATIVE_SEND_BYPASS_MS = 900;

  const clearNativeSendBypass = () => {
    allowNativeSendOnce = false;
    pendingNativeSendText = '';
  };

  const composerTextEquals = (a, b) => normalizeComparableText(a) === normalizeComparableText(b);

  /** 翻译模式下默认拦截原生发送；仅 pending 与输入框一致且非中文时放行 */
  const mustBlockNativeSendForTranslate = () => {
    if (!isTranslateSendMode()) return false;
    if (allowNativeSendOnce && pendingNativeSendText) {
      const current = getComparableComposerText();
      if (composerTextEquals(current, pendingNativeSendText)) {
        if (isBlockChineseEnabled() && containsChineseText(current)) return true;
        return false;
      }
    }
    return true;
  };

  const blockNativeSendPointerWithoutPreventingClick = (event) => {
    event.stopPropagation();
    event.stopImmediatePropagation();
  };

  /**
   * 发送前读取配置 + 输入框实况，避免卡顿/竞态下仍发出中文原文。
   * strictMatch=false 时保留 Lexical「DOM 未确认但界面已是译文」的既有放行逻辑。
   */
  const assertComposerSafeBeforeNativeSend = async (expectedText, { strictMatch = true } = {}) => {
    const cfg = await fetchTranslateConfigNew();
    const blockChinese = !!cfg?.sendSettings?.send_blockChinese;
    const composerNow = getComparableComposerText();
    const expected = normalizeComparableText(expectedText);
    if (blockChinese && containsChineseText(composerNow)) {
      notify('输入框含有中文，被禁止发送', 'is-danger');
      clearNativeSendBypass();
      return false;
    }
    if (blockChinese && expected) {
      if (!composerTextEquals(composerNow, expected)) {
        if (containsChineseText(composerNow)) {
          notify('禁止发送中文！如要解除，请到右侧“翻译”设置中取消。', 'is-warning');
          clearNativeSendBypass();
          return false;
        }
        if (strictMatch) {
          // notify('译文尚未写入完成，未发送', 'is-warning');    
          clearNativeSendBypass();
          return false;
        }
      }
      if (containsChineseText(expected)) {
        notify('翻译结果有中文，禁止发送！重新翻译或编辑再发送。如要解除，请到设置中取消。', 'is-warning');
        clearNativeSendBypass();
        return false;
      }
    }
    return true;
  };

  const tryConsumeNativeSendBypass = (event) => {
    if (!allowNativeSendOnce) return false;
    const expected = normalizeComparableText(pendingNativeSendText);
    allowNativeSendOnce = false;
    if (!expected) {
      pendingNativeSendText = '';
      return true;
    }
    const current = getComparableComposerText();
    if (composerTextEquals(current, expected)) {
      if (isBlockChineseEnabled() && containsChineseText(current)) {
        clearNativeSendBypass();
        event?.preventDefault?.();
        event?.stopPropagation?.();
        event?.stopImmediatePropagation?.();
        notify('输入框含有中文，被禁止发送', 'is-danger');
        return false;
      }
      pendingNativeSendText = '';
      return true;
    }
    clearNativeSendBypass();
    event?.preventDefault?.();
    event?.stopPropagation?.();
    event?.stopImmediatePropagation?.();
    notify('已拦截：输入框内容异常，未发送原文', 'is-warning');
    return false;
  };

  const isSendInteractionBlocked = () =>
    sendTranslateBlockDepth > 0 ||
    isProcessingSend ||
    isBatchTranslatingMedia ||
    Date.now() < sendTranslateBlockUntil;
  const beginSendTranslateLoadingSession = () => {
    const first = sendTranslateBlockDepth === 0;
    sendTranslateBlockDepth++;
    sendTranslateBlockUntil = 0;
    if (first) sendTranslateLoadingOverlay.beginSession();
  };
  const endSendTranslateLoadingSession = () => {
    sendTranslateBlockDepth = Math.max(0, sendTranslateBlockDepth - 1);
    if (sendTranslateBlockDepth === 0) {
      sendTranslateLoadingOverlay.endSession();
      sendTranslateBlockUntil = Date.now() + SEND_TRANSLATE_BLOCK_TAIL_MS;
    }
  };
  const hideSendTranslateLoadingOverlayImmediate = () => {
    sendTranslateBlockDepth = 0;
    sendTranslateBlockUntil = 0;
    sendTranslateLoadingOverlay.hideImmediate();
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
  const runWithSendTranslateLoading = async (fn) => {
    if (!shouldShowSendTranslateLoadingOnSend()) return fn();
    beginSendTranslateLoadingSession();
    try {
      return await fn();
    } finally {
      endSendTranslateLoadingSession();
    }
  };

  const validateTranslatedTextBeforeSend = async (text) => {
    const cfg = await fetchTranslateConfigNew();
    if (cfg?.sendSettings?.send_blockChinese && containsChineseText(text)) {
      notify('翻译结果有中文，禁止发送！重新翻译或编辑再发送。如要解除，请到设置中取消。', 'is-warning');
      return false;
    }
    return true;
  };

  const WA_MSG_LIST_BOTTOM_GAP_DEFAULT = 25;
  const WA_MSG_LIST_BOTTOM_GAP_PANEL_EXTRA = 5;
  const WA_NORMAL_TRANSLATE_PANEL_ID = '__chat365_wa_normal_translate__';
  const WA_AI_POLISH_TRANSLATE_PANEL_ID = '__chat365_wa_ai_polish_translate__';

  const getVisibleTranslatePanelHeight = () => {
    let maxH = 0;
    for (const id of [WA_NORMAL_TRANSLATE_PANEL_ID, WA_AI_POLISH_TRANSLATE_PANEL_ID]) {
      const el = document.getElementById(id);
      if (!el || el.style.display === 'none') continue;
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > maxH) maxH = h;
    }
    return maxH;
  };

  const syncWaMessageListBottomSpacer = () => {
    const panelH = getVisibleTranslatePanelHeight();
    const gap =
      panelH > 0 ? panelH + WA_MSG_LIST_BOTTOM_GAP_PANEL_EXTRA : WA_MSG_LIST_BOTTOM_GAP_DEFAULT;
    ctx.setMainComposeSpacerHeight?.(gap);
    ctx.scheduleScrollWhatsAppConversationToBottom?.();
  };

  const scheduleSyncWaMessageListBottomSpacer = () => {
    const run = () => syncWaMessageListBottomSpacer();
    requestAnimationFrame(() => requestAnimationFrame(run));
    window.setTimeout(run, 60);
    window.setTimeout(run, 280);
  };

  let translateUi;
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
      translateUi.setAiPolishZhLineState(index, zhText ? { status: 'ok', text: zhText } : { status: 'error', msg: res?.msg || '翻译失败' });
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

  translateUi = window.createChat365TranslateSendUi({
    platform: 'WhatsApp', // 平台名（用于公共 UI 识别与日志）
    idPrefix: 'wa', // 组件 DOM id 前缀，避免多平台冲突
    themeColor: '#25D366', // UI 主色（WhatsApp 绿色）
    fyOptions: WA_FY_OPTIONS, // WhatsApp 含 AI翻译(预览)
    getCurrentFyType, // 读取当前翻译类型（直发/预览/润色等）
    setFyType, // 写入当前翻译类型（内存态）
    switchFyTypeForDoSomething, // 切换翻译类型后的平台侧联动处理
    onFyTypeChanged: () => alterMainComposeInputTip(), // 模式切换后刷新输入框提示
    getThreadComposer: ctx.getThreadComposer, // 类型切换条的定位锚点
    typeSelectorBottomOffset: 3, // 切换条底部偏移量（px）
    getComposerElement: ctx.getWhatsAppComposerElement, // 获取当前输入框（普通输入或媒体 caption）
    focusComposerCaretEnd: ctx.focusChatInputCaretEnd, // 将光标定位到输入框末尾
    hideLoadingOverlay: hideSendTranslateLoadingOverlayImmediate, // 强制隐藏“翻译中”输入框覆盖层
    getAiPolishShowZh, // 读取 AI 润色面板“显示中文”开关状态
    setAiPolishShowZh, // 设置 AI 润色面板“显示中文”开关状态
    fetchAiPolishZhOne, // 拉取单条 AI 候选的中文翻译
    syncAiPolishZhLines, // 批量刷新 AI 候选的中文翻译
    onTranslatePanelsLayoutChange: scheduleSyncWaMessageListBottomSpacer, // 面板布局变化时同步消息区底部留白
    onNormalPreviewSendClick: () => sendNormalPreviewSelectedText(), // 普通预览面板“确认/发送”按钮回调
    onNormalPreviewSendLabel: () => (isMultiMediaUploadMode() ? '确认' : ''), // 普通预览面板发送按钮文案
    onAiPolishSendLabel: () => (isMultiMediaUploadMode() ? '确认' : '发送'), // AI 润色项按钮文案（上传页=确认，主界面=发送）。这里是带表达式的函数，调用时会实时计算。
    onAiPolishSendClick: (index) => sendAiPolishSelectedText(index), // AI 润色项点击发送回调（按候选索引），
    onGearClick: () => {
      const sessionKey = String(ctx.resolveShellSessionKey?.() || '').trim(); 
      ipc.send('open-ai-drawer', {
        source: 'WhatsApp_2_MsgSendTranslate.gear',
        platform: ctx.SHELL_PLATFORM || 'WhatsApp',
        target: 'send',
        chatId: sessionKey,
        sessionKey,
        conversationId: sessionKey,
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

  const extractAiTranslateText = (res) =>
    String(
      res?.data?.content || res?.data?.translatedContent || res?.data?.translation || res?.data?.text || '',
    ).trim();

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

  const replaceComposerText = async (text) => {
    const input = ctx.getWhatsAppComposerElement?.();
    const ok = await ctx.replaceWhatsAppComposerText?.(input, text);
    return ok !== false;
  };

  const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
  const normalizeMediaKey = (keyOrIndex) => {
    const k = String(keyOrIndex ?? '').trim();
    return k ? `media:${k}` : '';
  };
  const getMediaUploadEntries = () => {
    const items = ctx.getElements_MediaUploadItems?.() || [];
    return items.map((item, index) => {
      const keyRaw = String(item?.getAttribute?.('data-key') || index).trim();
      const key = normalizeMediaKey(keyRaw || index);
      const selected = !!item?.querySelector?.('div[aria-selected="true"]');
      return { item, index, key, keyRaw, selected };
    });
  };
  const getActiveMediaEntry = () => {
    const entries = getMediaUploadEntries();
    if (!entries.length) return null;
    return entries.find((e) => e.selected) || entries[Math.max(0, Number(ctx.getActiveMediaUploadIndex?.() ?? 0))] || entries[0];
  };
  const clearMediaTranslationState = () => mediaTranslationState.clear();
  const clearMediaBatchPendingKey = () => {
    mediaBatchPendingKey = '';
  };
  const markMediaTranslated = (key, sourceText, translatedText = '') => {
    if (!key) return;
    mediaTranslationState.set(key, {
      sourceText: String(sourceText || ''),
      translatedText: String(translatedText || ''),
      translated: true,
      at: Date.now(),
    });
  };
  const markMediaDirty = (key) => {
    if (!key) return;
    const prev = mediaTranslationState.get(key) || {};
    mediaTranslationState.set(key, { ...prev, translated: false, at: Date.now() });
    mediaBatchPendingKey = key;
  };
  const isMediaTranslated = (key, sourceText) => {
    const hit = mediaTranslationState.get(key);
    if (!hit?.translated) return false;
    const current = String(sourceText || '');
    if (!current) return true;
    // 切回缩略图后，输入框可能是原文也可能已是译文；任一命中都视为已翻译。
    return current === String(hit.sourceText || '') || current === String(hit.translatedText || '');
  };
  const areAllMediaItemsTranslated = () => {
    const entries = getMediaUploadEntries();
    if (entries.length <= 1) return true;
    for (const e of entries) {
      if (!mediaTranslationState.get(e.key)?.translated) return false;
    }
    return true;
  };
  const getMediaTextForChineseCheck = async (entry) => {
    const hit = mediaTranslationState.get(entry?.key);
    if (hit?.translated && String(hit.translatedText || '').trim()) {
      return String(hit.translatedText || '').trim();
    }
    const switched = await switchMediaItem(entry?.index);
    if (!switched) return '';
    return String(ctx.getWhatsAppComposerText?.() || '').trim();
  };
  const isMultiMediaUploadMode = () =>
    !!ctx.getElement_MediaCaptionInput?.() && (ctx.getElements_MediaUploadItems?.().length || 0) > 1;
  const switchMediaItem = async (index) => {
    const ok = ctx.switchMediaUploadItemByIndex?.(index);
    if (!ok) return false;
    await delay(160);
    await waitComposerStateSettled();
    // 确认缩略图确实切到了目标项，避免读取到上一项文本。
    for (let i = 0; i < 6; i += 1) {
      const active = Number(ctx.getActiveMediaUploadIndex?.() ?? -1);
      if (active === index) break;
      await delay(100);
    }
    return true;
  };
  const normalizeComparableText = (value) =>
    String(value || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .trim();
  const waitComposerStateSettled = async () => {
    await new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
    await delay(120);
  };
  const getComparableComposerText = () => normalizeComparableText(ctx.getWhatsAppComposerText?.() || '');
  const waitUntilComposerTextEquals = async (expected, timeoutMs = 900) => {
    const target = normalizeComparableText(expected);
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      await waitComposerStateSettled();
      if (getComparableComposerText() === target) return true;
    }
    return getComparableComposerText() === target;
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

  const resolveSendOriginalText = (explicitSource = '', { polishIndex } = {}) => {
    if (getCurrentFyType() === FT.AI_POLISH && getAiPolishShowZh()) {
      translateUi.syncAiPolishOptionsFromDom?.();
      const state = translateUi.getAiPolishTranslateState?.() || {};
      const idx = Number.isFinite(Number(polishIndex)) ? Number(polishIndex) : Number(state.selectedIndex);
      const zhStates = translateUi.getAiPolishZhLineState?.() || [];
      const st = Number.isFinite(idx) && idx >= 0 ? zhStates[idx] : null;
      const zhText = st?.status === 'ok' ? String(st.text || '').trim() : '';
      if (zhText) return zhText;
    }
    return (
      String(explicitSource || '').trim() ||
      String(translateUi.getNormalTranslateState?.().normalTranslateSource || '').trim() ||
      String(translateUi.getAiPolishTranslateState?.().aiPolishTranslateSource || '').trim() ||
      ''
    );
  };

  const sendTranslatedText = async (
    text,
    { closeNormal = false, closeAiPolish = false, sourceText = '', polishIndex } = {},
  ) => {
    const translated = String(text || '').trim();
    if (!translated) return false;
    if (!(await validateTranslatedTextBeforeSend(translated))) return false;

    const ok = await replaceComposerText(translated);
    if (!ok) {
      notify('写入翻译结果失败，未发送', 'is-danger');
      return false;
    }
    // WhatsApp Lexical 输入框：界面已是译文时，DOM 读取可能仍不匹配，勿据此拦截（对齐 FaceBook 直发/润色发送）。
    const confirmed = await waitUntilComposerTextEquals(translated, 800);
    if (!confirmed) {
      const cfg = await fetchTranslateConfigNew();
      const now = getComparableComposerText();
      if (cfg?.sendSettings?.send_blockChinese && containsChineseText(now)) {
        //notify('译文写入未完成，未发送', 'is-warning');//不弹窗！！！
        console.log('译文写入未完成，未发送');
        return false;
      }
      console.warn('[WhatsApp_2_MsgSendTranslate] 译文已写入，DOM 读取未即时确认，继续发送。');
    }
    const receiveCacheOriginal = resolveSendOriginalText(sourceText, { polishIndex });
    if (closeNormal) translateUi.resetNormalTranslate();
    if (closeAiPolish) translateUi.hideAiPolishTranslateDialog();
    await waitComposerStateSettled();
    await delay(280);
    if (isMultiMediaUploadMode()) {
      const activeEntry = getActiveMediaEntry();
      const key = activeEntry?.key;
      const resolvedSource =
        String(sourceText || '').trim() ||
        String(translateUi.getNormalTranslateState?.().normalTranslateSource || '').trim() ||
        String(translateUi.getAiPolishTranslateState?.().aiPolishTranslateSource || '').trim() ||
        translated;
      markMediaTranslated(key, resolvedSource, translated);
      mediaBatchPendingKey = key;
      // 多文件：click 触发时继续自动轮询；enter 触发时仅回填不自动发送。
      if (mediaAutoBatchMode) {
        await processBatchMediaSend({ continueBatch: true });
        return true;
      }
      hideSendTranslateLoadingOverlayImmediate();
      return true;
    }
    if (!(await assertComposerSafeBeforeNativeSend(translated, { strictMatch: confirmed }))) return false;
    await nativeSend(translated, { strictMatch: confirmed });
    void saveSentMessageToReceiveCache(translated, receiveCacheOriginal);
    return true;
  };

  const sendAiPolishSelectedText = async (index) => {
    if (translateUi.isAiPolishSending?.()) return;
    translateUi.setAiPolishSending?.(true);
    try {
      if (Number.isFinite(Number(index))) translateUi.setAiPolishSelectedIndex(Number(index));
      const selected = String(translateUi.getSelectedAiPolishText?.() || '').trim();
      if (!selected) {
        notify('AI 推荐为空，请重试', 'is-warning');
        return;
      }
      translateUi.setAiPolishSendWatchdog?.(
        window.setTimeout(() => {
          translateUi.setAiPolishSending?.(false);
          clearNativeSendBypass();
        }, 3000),
      );
      const aiSource = String(translateUi.getAiPolishTranslateState?.().aiPolishTranslateSource || '').trim();
      await sendTranslatedText(selected, { closeAiPolish: true, sourceText: aiSource, polishIndex: index });
    } finally {
      window.setTimeout(() => {
        translateUi.setAiPolishSending?.(false);
        translateUi.clearAiPolishSendWatchdog?.();
      }, 180);
    }
  };

  const sendNormalPreviewSelectedText = async () => {
    const state = translateUi.getNormalTranslateState();
    const sourceText = String(state.normalTranslateSource || '').trim();
    const previewText = String(state.normalTranslateCurrentText || state.normalTranslateTranslation || '').trim();
    if (!previewText) {
      notify('预览内容为空，请先翻译', 'is-warning');
      return;
    }
    await sendTranslatedText(previewText, { closeNormal: true, sourceText });
  };

  /** 程序化发送成功后，延迟滚到会话消息列表底部 */
  const scheduleScrollAfterMessageSend = () => {
    ctx.scheduleScrollWhatsAppConversationToBottom?.();
  };

  const nativeSend = async (expectedText, { strictMatch = true } = {}) => {
    const expected = normalizeComparableText(expectedText ?? ctx.getWhatsAppComposerText?.() ?? '');
    if (!(await assertComposerSafeBeforeNativeSend(expected, { strictMatch }))) return;
    await waitComposerStateSettled();
    await delay(80);
    if (!(await assertComposerSafeBeforeNativeSend(expected, { strictMatch }))) return;
    if (strictMatch && expected && !composerTextEquals(getComparableComposerText(), expected)) {
      notify('已拦截：发送前校验失败，未发送', 'is-warning');
      clearNativeSendBypass();
      return;
    }
    pendingNativeSendText = expected;
    allowNativeSendOnce = true;
    const input = ctx.getWhatsAppComposerElement?.();
    const btn = ctx.getElement_ChatSendBtn?.();
    if (btn) {
      btn.click();
      scheduleScrollAfterMessageSend();
      window.setTimeout(() => clearNativeSendBypass(), NATIVE_SEND_BYPASS_MS);
      return;
    }
    if (input) {
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }),
      );
    }
    scheduleScrollAfterMessageSend();
    window.setTimeout(() => clearNativeSendBypass(), NATIVE_SEND_BYPASS_MS);
  };

  const handleNoneMode = async (sourceText) => {
    const cfg = await fetchTranslateConfigNew();
    if (cfg?.sendSettings?.send_blockChinese && containsChineseText(sourceText)) {
      notify('输入框含有中文，被禁止发送', 'is-danger');
      return;
    }
    await nativeSend(sourceText);
  };

  const handleNormalDirect = async (sourceText) => {
    await runWithSendTranslateLoading(async () => {
      const res = await normalTranslate(sourceText);
      const translated = String(res?.data?.translatedContent || '').trim();
      if (!res?.success || !translated) {
        notify(res?.msg || '翻译失败', 'is-danger');
        return;
      }
      await sendTranslatedText(translated, { sourceText });
    });
  };

  const handleNormalPreview = async (sourceText) => {
    const state = translateUi.getNormalTranslateState();
    const previewSource = String(state.normalTranslateSource || '').trim();
    const previewText = String(state.normalTranslateCurrentText || state.normalTranslateTranslation || '').trim();
    if (previewSource && previewSource === sourceText && previewText) {
      await sendTranslatedText(previewText, { closeNormal: true, sourceText });
      return;
    }
    await runWithSendTranslateLoading(async () => {
      const res = await normalTranslate(sourceText);
      const translated = String(res?.data?.translatedContent || '').trim();
      if (!res?.success || !translated) {
        notify(res?.msg || '翻译失败', 'is-danger');
        return;
      }
      translateUi.setNormalTranslateState(sourceText, translated, translated);
      if (getCurrentFyType() === FT.NORMAL_GOOGLE_DEEPL_PREVIEW) {
        translateUi.showNormalTranslateDialog(translated, ctx.getWhatsAppComposerElement?.(), {
          compareText: await fetchDeepLCompareText(translated),
        });
      } else {
        translateUi.showNormalTranslateDialog(translated, ctx.getWhatsAppComposerElement?.());
      }
    });
  };

  const handleAiDirect = async (sourceText) => {
    await runWithSendTranslateLoading(async () => {
      const res = await aiTranslateSimple(sourceText);
      const translated = extractAiTranslateText(res);
      if (!res?.success || !translated) {
        notify(res?.msg || 'AI 翻译失败', 'is-danger');
        return;
      }
      await sendTranslatedText(translated, { sourceText });
    });
  };

  const handleAiPreview = async (sourceText) => {
    const state = translateUi.getNormalTranslateState();
    const previewSource = String(state.normalTranslateSource || '').trim();
    const previewText = String(state.normalTranslateCurrentText || state.normalTranslateTranslation || '').trim();
    if (previewSource && previewSource === sourceText && previewText) {
      await sendTranslatedText(previewText, { closeNormal: true, sourceText });
      return;
    }
    await runWithSendTranslateLoading(async () => {
      const res = await aiTranslateSimple(sourceText);
      const translated = extractAiTranslateText(res);
      if (!res?.success || !translated) {
        notify(res?.msg || 'AI 翻译失败', 'is-danger');
        return;
      }
      translateUi.setNormalTranslateState(sourceText, translated, translated);
      translateUi.showNormalTranslateDialog(translated, ctx.getWhatsAppComposerElement?.());
    });
  };

  const handleAiPolish = async (sourceText) => {
    if (translateUi.hasActiveAiPolishTranslateDialog?.()) {
      await sendAiPolishSelectedText();
      return;
    }
    translateUi.resetNormalTranslate();
    await runWithSendTranslateLoading(async () => {
      const res = await aiTranslatePolishAndSuggest(sourceText);
      const aiContent = String(res?.data?.content || res?.data?.translatedContent || res?.data?.translation || res?.data?.text || '').trim();
      const suggestions = Array.isArray(res?.data?.suggestions) ? res.data.suggestions : [];
      const candidateList = [...suggestions, aiContent].filter((text) => typeof text === 'string' && text.trim());
      if (!res?.success || !candidateList.length) {
        notify(res?.msg || 'AI 翻译失败', 'is-danger');
        return;
      }
      translateUi.setAiPolishTranslateSource(sourceText);
      translateUi.showAiPolishTranslateDialog(candidateList, ctx.getWhatsAppComposerElement?.());
    });
  };

  const translateCurrentTextNoSend = async (sourceText) => {
    const mode = getCurrentFyType();
    if (mode === FT.NONE || mode === FT.NONE_CHECK_CN || mode === FT.LEGACY_NONE) return true;
    if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) return true;

    if (mode === FT.NORMAL_DIRECT || mode === FT.NORMAL_PREVIEW || mode === FT.NORMAL_GOOGLE_DEEPL_PREVIEW) {
      const res = await normalTranslate(sourceText);
      const translated = String(res?.data?.translatedContent || '').trim();
      if (!res?.success || !translated) return false;
      return replaceComposerText(translated);
    }

    if (mode === FT.AI_DIRECT || mode === FT.AI_POLISH) {
      const res =
        mode === FT.AI_DIRECT ? await aiTranslateSimple(sourceText) : await aiTranslatePolishAndSuggest(sourceText);
      const translated =
        mode === FT.AI_DIRECT
          ? extractAiTranslateText(res)
          : String(
              res?.data?.content ||
                res?.data?.translatedContent ||
                res?.data?.translation ||
                res?.data?.text ||
                (Array.isArray(res?.data?.suggestions) ? res.data.suggestions[0] : ''),
            ).trim();
      if (!res?.success || !translated) return false;
      return replaceComposerText(translated);
    }
    return true;
  };

  const translateCurrentTextWithConfirmNoSend = async (sourceText, { batchIndex, batchTotal } = {}) => {
    const mode = getCurrentFyType();
    if (mode === FT.NONE || mode === FT.NONE_CHECK_CN || mode === FT.LEGACY_NONE) return { ok: true, waiting: false };
    if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) {
      return { ok: true, waiting: false };
    }

    if (mode === FT.NORMAL_PREVIEW || mode === FT.NORMAL_GOOGLE_DEEPL_PREVIEW || mode === FT.AI_PREVIEW) {
      const state = translateUi.getNormalTranslateState();
      const previewSource = String(state.normalTranslateSource || '').trim();
      const previewText = String(state.normalTranslateCurrentText || state.normalTranslateTranslation || '').trim();
      if (previewSource && previewSource === sourceText && previewText) {
        const ok = await replaceComposerText(previewText);
        if (!ok) return { ok: false, waiting: false };
        translateUi.resetNormalTranslate();
        return { ok: true, waiting: false };
      }
      const res =
        mode === FT.NORMAL_PREVIEW || mode === FT.NORMAL_GOOGLE_DEEPL_PREVIEW
          ? await normalTranslate(sourceText)
          : await aiTranslateSimple(sourceText);
      const translated =
        mode === FT.NORMAL_PREVIEW || mode === FT.NORMAL_GOOGLE_DEEPL_PREVIEW
          ? String(res?.data?.translatedContent || '').trim()
          : extractAiTranslateText(res);
      console.log('译文',  translated);      
      if (!res?.success || !translated) return { ok: false, waiting: false };
      translateUi.setNormalTranslateState(sourceText, translated, translated);
      if (mode === FT.NORMAL_GOOGLE_DEEPL_PREVIEW) {
        translateUi.showNormalTranslateDialog(translated, ctx.getWhatsAppComposerElement?.(), {
          compareText: await fetchDeepLCompareText(translated),
        });
      } else {
        translateUi.showNormalTranslateDialog(translated, ctx.getWhatsAppComposerElement?.());
      }
      return { ok: true, waiting: true };
    }

    if (mode === FT.AI_POLISH) {
      if (translateUi.hasActiveAiPolishTranslateDialog?.()) {
        const selected = String(translateUi.getSelectedAiPolishText?.() || '').trim();
        if (!selected) return { ok: false, waiting: false };
        const ok = await replaceComposerText(selected);
        if (!ok) return { ok: false, waiting: false };
        translateUi.hideAiPolishTranslateDialog();
        return { ok: true, waiting: false };
      }
      const res = await aiTranslatePolishAndSuggest(sourceText);
      const aiContent = String(
        res?.data?.content || res?.data?.translatedContent || res?.data?.translation || res?.data?.text || '',
      ).trim();
      const suggestions = Array.isArray(res?.data?.suggestions) ? res.data.suggestions : [];
      const candidateList = [...suggestions, aiContent].filter((text) => typeof text === 'string' && text.trim());
      if (!res?.success || !candidateList.length) return { ok: false, waiting: false };
      translateUi.setAiPolishTranslateSource(sourceText);
      translateUi.showAiPolishTranslateDialog(candidateList, ctx.getWhatsAppComposerElement?.());
      return { ok: true, waiting: true };
    }

    const ok = await translateCurrentTextNoSend(sourceText);
    return { ok, waiting: false };
  };

  const validateAllMediaNoChineseBeforeSend = async () => {
    const cfg = await fetchTranslateConfigNew();
    if (!cfg?.sendSettings?.send_blockChinese) return true;
    const entries = getMediaUploadEntries();
    for (const entry of entries) {
      const text = await getMediaTextForChineseCheck(entry);
      if (text && containsChineseText(text)) {
        mediaBatchPendingKey = entry.key;
        markMediaDirty(entry.key);
        notify(`第 ${entry.index + 1} 个文件内容含中文，已禁止发送，请重新翻译`, 'is-danger');
        return false;
      }
    }
    return true;
  };

  const processBatchMediaSend = async ({ continueBatch = false } = {}) => {
    if (isBatchTranslatingMedia) return;
    const entries = getMediaUploadEntries();
    if (entries.length <= 1) {
      await processSendSingle();
      return;
    }
    isBatchTranslatingMedia = true;
    try {
      await runWithSendTranslateLoading(async () => {
        // 从当前选中的缩略图位置开始轮询（不再默认从第 1 张开始）。
        const activeEntry = getActiveMediaEntry();
        const startIndex = activeEntry ? activeEntry.index : 0;
        const pendingEntries = entries
          .slice(startIndex)
          .concat(entries.slice(0, startIndex))
          .filter((e) => !mediaTranslationState.get(e.key)?.translated);

        for (const entry of pendingEntries) {
          const switched = await switchMediaItem(entry.index);
          if (!switched) continue;
          // 严格按需求：轮询每一次（每个文件）都提示“翻译中...”
          notifyBatchTranslating(entry.index, entries.length);
          const sourceText = String(ctx.getWhatsAppComposerText?.() || '').trim();
          if (!sourceText) {
            markMediaTranslated(entry.key, '', '');
            continue;
          }
          if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) {
            markMediaTranslated(entry.key, sourceText, sourceText);
            continue;
          }
          if (isMediaTranslated(entry.key, sourceText)) continue;

          const result = await translateCurrentTextWithConfirmNoSend(sourceText, {
            batchIndex: entry.index,
            batchTotal: entries.length,
          });
          if (!result.ok) {
            notify(`第 ${entry.index + 1} 个文件翻译失败，已停止发送`, 'is-danger');
            return;
          }
          if (result.waiting) {
            mediaBatchPendingKey = entry.key;
            // notify(`请先确认第 ${entry.index + 1} 个文件的翻译结果，再按 Enter 继续`, 'is-warning');
            return;
          }
          const currentAfterTranslate = String(ctx.getWhatsAppComposerText?.() || '').trim();
          markMediaTranslated(entry.key, sourceText, currentAfterTranslate || sourceText);
          mediaBatchPendingKey = entry.key;
          await waitComposerStateSettled();
        }

        if (!areAllMediaItemsTranslated()) {
          if (!continueBatch) {
            notify('仍有文件未完成翻译，请继续按 Enter', 'is-warning');
          }
          return;
        }

        const passedChineseCheck = await validateAllMediaNoChineseBeforeSend();
        if (!passedChineseCheck) return;
        clearMediaBatchPendingKey();
        clearMediaTranslationState();
        const batchSendText = String(ctx.getWhatsAppComposerText?.() || '').trim();
        await nativeSend(batchSendText);
      });
    } finally {
      isBatchTranslatingMedia = false;
    }
  };

  /** 多文件 + Enter：只处理当前输入框翻译，不触发发送。 */
  const processCurrentMediaTranslateOnly = async () => {
    const activeEntry = getActiveMediaEntry();
    if (!activeEntry) return;
    const sourceText = String(ctx.getWhatsAppComposerText?.() || '').trim();
    if (!sourceText) {
      markMediaTranslated(activeEntry.key, '', '');
      return;
    }
    if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) {
      markMediaTranslated(activeEntry.key, sourceText, sourceText);
      return;
    }
    if (isMediaTranslated(activeEntry.key, sourceText)) return;
    notifyBatchTranslating(activeEntry.index, getMediaUploadEntries().length);
    const result = await translateCurrentTextWithConfirmNoSend(sourceText, {
      batchIndex: activeEntry.index,
      batchTotal: getMediaUploadEntries().length,
    });
    if (!result.ok) {
      notify(`第 ${activeEntry.index + 1} 个文件翻译失败`, 'is-danger');
      // 失败时立即收起输入框“翻译中...”覆盖层。
      hideSendTranslateLoadingOverlayImmediate();
      return;
    }
    if (result.waiting) {
      mediaBatchPendingKey = activeEntry.key;
      hideSendTranslateLoadingOverlayImmediate();
      return;
    }
    const currentAfterTranslate = String(ctx.getWhatsAppComposerText?.() || '').trim();
    markMediaTranslated(activeEntry.key, sourceText, currentAfterTranslate || sourceText);
    mediaBatchPendingKey = activeEntry.key;
    hideSendTranslateLoadingOverlayImmediate();
  };

  const processSendSingle = async () => {
    if (isProcessingSend) return;
    const sourceText = String(ctx.getWhatsAppComposerText?.() || '').trim();
    if (!sourceText) return;
    isProcessingSend = true;
    try {
      const mode = getCurrentFyType();
      if (mode === FT.NONE || mode === FT.NONE_CHECK_CN || mode === FT.LEGACY_NONE) await handleNoneMode(sourceText);
      else if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) {
        const cfg = await fetchTranslateConfigNew();
        if (cfg?.sendSettings?.send_blockChinese && containsChineseText(sourceText)) {
          notify('输入框含有中文，被禁止发送', 'is-danger');
          return;
        }
        await nativeSend(sourceText);
      } else if (mode === FT.NORMAL_DIRECT) await handleNormalDirect(sourceText);
      else if (mode === FT.NORMAL_PREVIEW || mode === FT.NORMAL_GOOGLE_DEEPL_PREVIEW) await handleNormalPreview(sourceText);
      else if (mode === FT.AI_DIRECT) await handleAiDirect(sourceText);
      else if (mode === FT.AI_PREVIEW) await handleAiPreview(sourceText);
      else if (mode === FT.AI_POLISH) await handleAiPolish(sourceText);
    } finally {
      isProcessingSend = false;
    }
  };

  const processSend = async ({ trigger = 'unknown' } = {}) => {
    if (isMultiMediaUploadMode()) {
      if (trigger === 'enter') {
        mediaAutoBatchMode = false;
        await processCurrentMediaTranslateOnly();
        return;
      }
      mediaAutoBatchMode = true;
      await processBatchMediaSend();
      return;
    }
    mediaAutoBatchMode = false;
    await processSendSingle();
  };

  const isComposerTarget = (target) =>
    !!target?.matches?.(
      '[data-testid="conversation-compose-box-input"][contenteditable="true"], [data-testid="media-caption-input-container"][contenteditable="true"]',
    );

  const isSendButtonTarget = (target) =>
    !!(
      target?.closest?.('button[aria-label="Send"]') ||
      target?.closest?.('button[aria-label="发送"]') ||
      target?.closest?.('[role="button"][aria-label^="Send"]') ||
      target?.closest?.('[data-testid="wds-ic-send-filled"]')
    );

  const onSendPointerDown = (event) => {
    if (!isSendButtonTarget(event.target)) return;
    if (tryConsumeNativeSendBypass(event)) return;
    if (mustBlockNativeSendForTranslate()) blockNativeSendPointerWithoutPreventingClick(event);
  };

  const onComposerKeyDown = (event) => {
    if (!isComposerTarget(event.target)) return;
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (tryConsumeNativeSendBypass(event)) return;
    if (isSendInteractionBlocked()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const text = String(ctx.getWhatsAppComposerText?.() || '').trim();
    if (!text && !isMultiMediaUploadMode()) return;
    event.preventDefault();
    event.stopPropagation();
    processSend({ trigger: 'enter' }).catch((err) => console.error('[WhatsApp_2_MsgSendTranslate] processSend:', err));
  };

  const onDocumentClick = (event) => {
    const btn = event.target?.closest?.('button[aria-label="Send"], button[aria-label="发送"], [role="button"][aria-label^="Send"]');
    const iconSend = event.target?.closest?.('[data-testid="wds-ic-send-filled"]');
    if (!btn && !iconSend) return;
    if (tryConsumeNativeSendBypass(event)) return;
    if (isSendInteractionBlocked()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const text = String(ctx.getWhatsAppComposerText?.() || '').trim();
    if (!text && !isMultiMediaUploadMode()) return;
    event.preventDefault();
    event.stopPropagation();
    processSend({ trigger: 'click' }).catch((err) => console.error('[WhatsApp_2_MsgSendTranslate] click processSend:', err));
  };

  document.addEventListener('keydown', onComposerKeyDown, true);
  document.addEventListener('pointerdown', onSendPointerDown, true);
  document.addEventListener('mousedown', onSendPointerDown, true);
  document.addEventListener('click', onDocumentClick, true);
  // 冒泡阶段、不拦截：附件菜单按钮点击后再监听上传 caption 出现
  document.addEventListener(
    'click',
    (event) => {
      if (!isComposeAttachTriggerClick(event)) return;
      translateUi.positionTypeSelector(99);
      watchAttachMenuContent();
      watchMediaCaptionInputTipOnce();
    },
    false,
  );
  document.addEventListener(
    'input',
    (event) => {
      if (!isComposerTarget(event.target)) return;
      const state = translateUi.getNormalTranslateState();
      const source = String(state.normalTranslateSource || '').trim();
      const now = String(ctx.getWhatsAppComposerText?.() || '').trim();
      if (source && now && now !== source) translateUi.resetNormalTranslate();
      if (isMultiMediaUploadMode()) {
        const activeEntry = getActiveMediaEntry();
        markMediaDirty(activeEntry?.key);
      }
    },
    true,
  );

  ctx.showTypeSelector = () => {
    translateUi.showTypeSelector();
    scheduleSyncWaMessageListBottomSpacer();
    alterMainComposeInputTip();
  };
  ctx.syncWaMessageListBottomSpacer = syncWaMessageListBottomSpacer;
  ctx.applyDefaultFyTypeFromPlatform = async () => {
    const fyType = await hydrateFyTypeFromConfigNew();
    translateUi.setDefaultFyTypeUi(fyType);
    return fyType;
  };
  ctx.hideNormalAndAiPolishTranslate = () => translateUi.hideNormalAndAiPolishTranslate();
  ctx.resetNormalTranslate = () => translateUi.resetNormalTranslate();

  ctx.addEventListenerOnRouteChange?.(() => {
    stopWatchAttachMenu();
    stopWatchMediaCaptionInputTip();
    mediaAutoBatchMode = false;
    hideSendTranslateLoadingOverlayImmediate();
    clearMediaBatchPendingKey();
    clearMediaTranslationState();
    translateUi.hideNormalAndAiPolishTranslate();
    translateUi.positionTypeSelector(100);
    scheduleSyncWaMessageListBottomSpacer();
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
  
})();
