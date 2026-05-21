(() => {
  const ctx = window.__chat365_fb_ctx;//序号1-9业务逻辑的固定代码
  if (!ctx?.ipc) return;//序号1-9业务逻辑的固定代码
  if (window._state_fb_?.translatePanelBound) return;//序号1-9业务逻辑的固定代码
  (window._state_fb_ = window._state_fb_ || {}).translatePanelBound = true;//序号1-9业务逻辑的固定代码//防止脚本被重复注入时，重复绑定事件、重复创建定时器、重复发请求。
  const ipc = ctx.ipc;//序号1-9业务逻辑的固定代码

  let currentFyType = 2;// 0 不翻译不限制；9 不翻译限中文；
  const FY_OPTIONS = [
    { value: 9, label: '不翻译' },    //    { value: 0, label: '不翻译' },
    { value: 1, label: '普通翻译(直发)' },
    { value: 2, label: '普通翻译(预览)' },
    { value: 5, label: 'AI翻译(直发)' },
    { value: 6, label: 'AI翻译(润色)' },
  ];

  /** 独立翻译配置 sessionKey，与 FaceBook_0_Bootstrap `ctx.buildFbTranslateSessionKey` 同源（fb_${userId}_${chatId}） */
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
  // 规范化翻译模式值并兼容旧值映射。
  const normalizeFyType = (value) => {
    const raw = Number(value);
    const normalized = raw === 3 ? 6 : raw === 4 ? 9 : raw;
    return [0, 1, 2, 5, 6, 9].includes(normalized) ? normalized : 1;
  };
  // 获取当前翻译模式（返回规范化后的值）。
  const getFyType = () => normalizeFyType(currentFyType);

  const SEND_TRANSLATE_LOADING_NOOP = {
    beginSession: () => {},
    endSession: () => {},
    hideImmediate: () => {},
  };
  const sendTranslateLoadingOverlay =
    typeof ctx.createFbSendTranslateLoadingOverlay === 'function'
      ? ctx.createFbSendTranslateLoadingOverlay({
          getElement_ChatInput,
          timeoutMs: 10000,
          hideDelayMs: 500,
        })
      : SEND_TRANSLATE_LOADING_NOOP;
  const beginSendTranslateLoadingSession = () => sendTranslateLoadingOverlay.beginSession();
  const endSendTranslateLoadingSession = () => sendTranslateLoadingOverlay.endSession();
  const hideSendTranslateLoadingOverlayImmediate = () => sendTranslateLoadingOverlay.hideImmediate();
  const shouldShowSendTranslateLoadingOnSend = () => [1, 2, 5, 6].includes(getFyType());


  // 切换翻译模式并触发配置缓存刷新与持久化。
  const setFyType = (val) => {
    const prev = getFyType();
    const next = normalizeFyType(val);
    currentFyType = next;
    if (prev !== next) {
      translateConfigNewCache = null;
      translateConfigNewCacheSessionKey = '';
      lastConfigFyType = null;
      fetchTranslateConfigNew({ force: true }).catch(() => {});
    }
    persistFyTypeToConfigNew(next).catch(() => {});
  };



  const FY_GEAR_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.14 12.94c.04-.31.06-.63.06-.94 0-.31-.02-.63-.06-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.483.483 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87a.488.488 0 0 0 .12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>';

  let fySettingRoot = null; // 翻译模式浮层根节点。
  let fySettingMenu = null; // 翻译模式下拉菜单节点。
  let fySettingLabel = null; // 当前翻译模式显示文本节点。
  let _fyUiBound = false; // 是否已完成模式 UI 事件绑定。
  let _fyRepositionTimer = null; // 模式浮层自动重定位定时器。
  let previewNode = null; // 普通翻译预览面板节点。
  let lastPreviewedSource = ''; // 最近一次预览对应的原文。
  let lastPreviewedTranslation = ''; // 最近一次预览生成的译文。
  let currentPreviewText = ''; // 预览面板中当前可发送文本。
  let aiRecommendNode = null; // AI 推荐弹窗节点。
  let aiRecommendOptions = []; // AI 推荐候选译文列表。
  let aiRecommendSelectedIndex = 0; // AI 推荐当前选中项索引。
  let lastAiRecommendedSource = ''; // 最近一次生成 AI 推荐时的原文。
  let _isConfirmingPreview = false; // 预览确认发送流程锁。
  let _previewPosBound = false; // 预览/推荐面板定位事件是否已绑定。
  let _translateDialogsUrlHookBound = false; // popstate + History API 关闭翻译浮层是否已绑定。
  let allowNativeComposerSendOnce = false; // 允许原生发送事件放行一次。
  let isBlock = false; // 全局发送拦截锁，防重复进入。
  let isSendingAiRecommend = false; // AI 推荐发送流程进行中标记。
  let aiRecommendSendWatchdog = null; // AI 推荐发送看门狗定时器。
  let aiRecommendZhLineState = []; // AI 推荐「显示中文」各行状态（仅内存）。
  let aiRecommendRowSelectTimer = null; // 单击译文区延迟选中行，避免打断双击进入编辑。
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

  // 将当前翻译模式写回 translateConfigNew（config.json 键 translateConfigNewV2）的 uiState。
  const persistFyTypeToConfigNew = async (fyType) => {
    console.log('--------persistFyTypeToConfigNew-----------', fyType);
    try {
      const baseConfig = (await fetchTranslateConfigNew({ force: true })) || {};
      const nextConfig = {
        ...baseConfig,
        uiState: {
          ...(baseConfig.uiState || {}),
          fyType: Number(fyType),
        },
      };
      await ctx.invokeWithPlatform('controller.translateConfigCtr.saveTranslateConfigNew', nextConfig);
      translateConfigNewCache = nextConfig;
    } catch (_) {console.log('--------persistFyTypeToConfigNew--error-----------', fyType);}
  };

  // 启动时从配置文件恢复翻译模式。
  const hydrateFyTypeFromConfigNew = async () => {
    const account = await ctx.fetchAccountInfo(); 
    if(account && account.translated===0 && account.aiTranslated===0 &&account.aiPolishing===0){
      currentFyType = 9;//强制切换到9不翻译
      window.electronAPI?.showNotification?.({ message: '无翻译权限，请联系管理员开启', type: 'is-danger',duration:1500 });
      return;
    } 
    try {
      const cfg = await fetchTranslateConfigNew({ force: true });
      const savedFyType = Number(cfg?.uiState?.fyType);
      if ([0, 1, 2, 5, 6, 9].includes(savedFyType)) {
        currentFyType = savedFyType;
      }
      if( (currentFyType===1 || currentFyType===2) && account && account.translated===0){
        currentFyType = 9;//强制切换到9不翻译
      }else if(currentFyType===5 && account && account.aiTranslated===0){
        currentFyType = 9;//强制切换到9不翻译
      }else if(currentFyType===6 && account && account.aiPolishing===0){ 
        currentFyType = 9;//强制切换到9不翻译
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

  // 将译文写入输入框并校验是否写入成功。
  const ensureTranslatedTextReadyToSend = async (sendBtn, composer, translatedText, useHeavyFallback = true) => {
    const expected = normalizeComposerText(translatedText);
    if (!expected) return false;
    const expectedLoose = normalizeComposerTextLoose(expected);

    const isMatch = () => {
      const current = normalizeComposerText(getFacebookComposerText(sendBtn));
      if (current === expected) return true;
      return normalizeComposerTextLoose(current) === expectedLoose;
    };

    await replaceFacebookComposerTextLight(composer, expected);
    for (let i = 0; i < 7; i++) {
      await delay(45);
      if (isMatch()) return true;
    }

    if (!useHeavyFallback) {
      return false;
    }

    // 轻量写入未生效时，再走一次原有替换流程兜底
    await replaceFacebookComposerText(composer, expected);
    for (let i = 0; i < 6; i++) {
      await delay(55);
      if (isMatch()) return true;
    }
    return false;
  };

  // 直发模式：写入译文成功后立即触发发送。
  const sendTranslatedTextDirectly = async (sendBtnEl, composer, translatedText) => {
    const ready = await ensureTranslatedTextReadyToSend(sendBtnEl, composer, translatedText, true);
    if (!ready) {
      window.electronAPI?.showNotification?.({ message: '译文写入失败，已取消发送', type: 'is-warning' });
      return false;
    }
    allowNativeComposerSendOnce = true;
    window.setTimeout(() => sendBtnEl.click(), 0);
    return true;
  };

  // 判断文本是否包含中文汉字。
  const containsChineseText = (text) => /[\u4e00-\u9fff]/.test(String(text || ''));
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

  // 关闭翻译模式下拉菜单。
  const closeFyMenu = () => {
    if (!fySettingMenu) return;
    fySettingMenu.style.opacity = '0';
    fySettingMenu.style.pointerEvents = 'none';
    fySettingMenu.style.transform = 'translateY(6px) scale(0.98)';
  };

  // 打开翻译模式下拉菜单。
  const openFyMenu = () => {
    if (!fySettingMenu) return;
    hidePreviewAndAiRecommendPanels();
    fySettingMenu.style.opacity = '1';
    fySettingMenu.style.pointerEvents = 'auto';
    fySettingMenu.style.transform = 'translateY(0) scale(1)';
  };

  // 刷新翻译模式按钮与菜单高亮状态。
  const updateFyTypeUi = () => {
    if (!fySettingLabel || !fySettingMenu) return;
    const current = getFyType();
    const selected = FY_OPTIONS.find((o) => o.value === current) || FY_OPTIONS[1];
    fySettingLabel.textContent = selected.label;
    fySettingMenu.querySelectorAll('[data-fy-option]').forEach((node) => {
      const active = Number(node.getAttribute('data-value')) === current;
      node.style.background = active ? 'rgba(24, 119, 242, 0.1)' : 'transparent';
      node.style.color = active ? '#1877f2' : '#1c1e21';
      node.style.fontWeight = active ? '600' : '500';
    });
    if(current in [ 0,9 ]) {
      injectUi_alterInputTip();
    }else{
      injectUi_alterInputTip();
    }
  };

  // 将翻译模式控件定位到输入框附近。
  const positionFyTypeUi = () => {
    if (!fySettingRoot) return;
    const anchor = getThreadComposer();
    if (!anchor || !document.contains(anchor)) {
      fySettingRoot.style.display = 'none';
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const width = 105;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const bottom = Math.max(10, window.innerHeight - rect.top);
    fySettingRoot.style.display = 'block';
    fySettingRoot.style.position = 'fixed';
    fySettingRoot.style.left = `${left + 5}px`;
    fySettingRoot.style.width = `${width}px`;
    fySettingRoot.style.bottom = `${bottom}px`;
    fySettingRoot.style.zIndex = '2147483200';
  };

  // 将普通翻译预览面板定位到输入框附近。
  const placePreviewNearComposer = (composerEl) => {
    if (!previewNode || !composerEl) return;
    const rect = composerEl.getBoundingClientRect();
    const width = Math.max(280, Math.min(rect.width - 39, window.innerWidth));
    const fyRight = fySettingRoot && fySettingRoot.style.display !== 'none' ? fySettingRoot.getBoundingClientRect().right + 5 : 12;
    const left = Math.max(fyRight, Math.min(rect.left, window.innerWidth - width - 12));
    const bottom = Math.max(10, window.innerHeight - rect.top + 10);
    previewNode.style.position = 'fixed';
    previewNode.style.left = `${left}px`;
    previewNode.style.width = `${width}px`;
    previewNode.style.bottom = `${bottom}px`;
  };

  // 确保预览面板挂载到页面 body。
  const ensurePreviewHost = () => {
    if (previewNode && previewNode.parentElement !== document.body) document.body.appendChild(previewNode);
    return document.body;
  };

  const escapeFbPreviewHtml = (raw) =>
    String(raw ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const bindPreviewPanelDragHandle = () => {
    if (!previewNode) return;
    const dragHandle = previewNode.querySelector('[data-preview-drag-handle]');
    if (!dragHandle) return;
    dragHandle.onmousedown = (ev) => {
      if (ev.button !== 0 || !previewNode) return;
      ev.preventDefault();
      const rect = previewNode.getBoundingClientRect();
      const startX = ev.clientX;
      const startY = ev.clientY;
      const startLeft = rect.left;
      const startBottom = window.innerHeight - rect.bottom;
      const onMove = (e) => {
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        let nextLeft = startLeft + dx;
        let nextBottom = startBottom - dy;
        const w = previewNode.offsetWidth;
        const h = previewNode.offsetHeight;
        nextLeft = Math.max(4, Math.min(nextLeft, window.innerWidth - w - 4));
        nextBottom = Math.max(10, Math.min(nextBottom, window.innerHeight - h - 10));
        previewNode.style.left = `${nextLeft}px`;
        previewNode.style.bottom = `${nextBottom}px`;
        previewNode.style.right = 'auto';
        previewNode.style.top = 'auto';
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };
  };

  // 更新普通翻译预览面板内容与编辑交互（外壳与 AI 润色面板一致）。
  const showDialog_NormalTranslate = (text, composerEl) => {
    const resolvedComposer = composerEl || getFacebookComposerElement();
    const host = ensurePreviewHost();
    if (!host) return;
    if (!previewNode) {
      previewNode = document.createElement('div');
      previewNode.id = '__chat365_fb_preview__';
      previewNode.style.cssText =
        'position:fixed;bottom:80px;left:12px;width:min(390px,calc(100vw - 55px));max-height:min(70vh,680px);background:rgba(255,255,255,.98);backdrop-filter:blur(15px);color:#1c1e21;padding:10px 10px 12px;font-size:14px;border:1px solid rgba(0,0,0,.08);border-bottom:none;border-radius:12px 12px 0 0;z-index:2147483001;box-shadow:0 -4px 15px rgba(0,0,0,.06);display:none;word-break:break-word;';
      host.appendChild(previewNode);
      if (!_previewPosBound) {
        _previewPosBound = true;
        window.addEventListener('resize', () => {
          const composer = getFacebookComposerElement();
          placePreviewNearComposer(composer);
          placeAiRecommendNearComposer(composer);
        }, { passive: true });
        window.addEventListener('scroll', () => {
          const composer = getFacebookComposerElement();
          placePreviewNearComposer(composer);
          placeAiRecommendNearComposer(composer);
        }, { passive: true });
      }
    }
    if (!text) {
      previewNode.style.display = 'none';
      previewNode.innerHTML = '';
      return;
    }
    placePreviewNearComposer(resolvedComposer || getFacebookComposerElement());
    const safeText = escapeFbPreviewHtml(text);
    previewNode.innerHTML = `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;"><span style="flex-shrink:1;min-width:0;display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;"><span style="font-size:12px;font-weight:700;color:#1877f2;">翻译预览</span><span style="font-size:10px;color:#65676b;font-weight:400;line-height:1.2;margin-left:5px;">双击修改；双按Enter发送</span></span><div data-preview-drag-handle tabindex="-1" style="flex:1;min-height:26px;align-self:stretch;cursor:move;user-select:none;-webkit-user-select:none;border-radius:4px;" title="拖动面板"></div><div style="display:flex;align-items:center;gap:12px;flex-shrink:0;"><button type="button" id="fbPreviewEditBtn" style="border:none;background:transparent;color:#1877f2;cursor:pointer;font-size:12px;font-weight:600;padding:0;">编辑</button><button type="button" data-preview-close style="border:none;background:transparent;color:#65676b;cursor:pointer;font-size:16px;line-height:16px;padding:0 2px;">×</button></div></div><div style="border:1px solid rgba(24,119,242,.45);background:rgba(24,119,242,.1);border-radius:10px;padding:9px 10px;"><div id="fbPreviewText" style="color:#1c1e21;line-height:1.45;font-size:13px;font-weight:500;cursor:pointer;min-height:20px;word-break:break-word;" title="双击进行修改">${safeText}</div></div>`;
    previewNode.style.display = 'block';
    const textEl = previewNode.querySelector('#fbPreviewText');
    const editBtn = previewNode.querySelector('#fbPreviewEditBtn');
    const closeBtn = previewNode.querySelector('[data-preview-close]');
    if (closeBtn) {
      closeBtn.onclick = (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        resetPreviewState();
      };
    }
    bindPreviewPanelDragHandle();
    if (!textEl) return;
    const startEdit = () => {
      if (!textEl) return;
      let blurFromEnter = false;
      textEl.contentEditable = 'true';
      textEl.style.outline = 'none';
      textEl.style.background = '#f5f7fa';
      textEl.style.padding = '4px 6px';
      textEl.style.borderRadius = '4px';
      textEl.focus();
      const range = document.createRange();
      range.selectNodeContents(textEl);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      textEl.onblur = () => {
        textEl.contentEditable = 'false';
        textEl.style.background = 'transparent';
        textEl.style.padding = '0';
        currentPreviewText = (textEl.innerText || '').trim();
        const refocusComposer = blurFromEnter;
        blurFromEnter = false;
        if (refocusComposer) {
          requestAnimationFrame(() => {
            try {
              focusChatInputCaretEnd();
            } catch (_) {}
          });
        }
      };
      textEl.onkeydown = (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          blurFromEnter = true;
          textEl.blur();
        }
      };
    };
    textEl.ondblclick = startEdit;
    if (editBtn) editBtn.onclick = (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      startEdit();
    };
  };

  // 重置普通翻译预览相关状态。
  const resetPreviewState = () => {
    lastPreviewedSource = '';
    lastPreviewedTranslation = '';
    currentPreviewText = '';
    showDialog_NormalTranslate(null);
  };

  /** 与 FaceBook_3 `ensureMessageListBottomMargin` 联动：AI 面板打开时用面板高度撑开列表底留白；关闭后清除状态并恢复默认高度 */
  const syncAiRecommendMessageListBottomMargin = () => {
    try {
      const gapDefault =
        typeof ctx.FB_MSG_LIST_BOTTOM_GAP_PX === 'number' ? ctx.FB_MSG_LIST_BOTTOM_GAP_PX : 30;
      window._state_fb_ = window._state_fb_ || {};
      if (!aiRecommendNode || aiRecommendNode.style.display === 'none') {
        delete window._state_fb_.fbAiRecommendBottomGapPx;
        if (typeof ctx.ensureMessageListBottomMargin === 'function') ctx.ensureMessageListBottomMargin();
        return;
      }
      const h = Math.ceil(aiRecommendNode.getBoundingClientRect().height);
      window._state_fb_.fbAiRecommendBottomGapPx = Math.max(gapDefault, h);
      if (typeof ctx.ensureMessageListBottomMargin === 'function') ctx.ensureMessageListBottomMargin();
    } catch (_) {}
  };

  const scheduleSyncAiRecommendMessageListBottomMargin = () => {
    const run = () => syncAiRecommendMessageListBottomMargin();
    requestAnimationFrame(() => requestAnimationFrame(run));
    window.setTimeout(run, 60);
    window.setTimeout(run, 280);
    window.setTimeout(run, 600);
  };

  // 隐藏并清空 AI 推荐面板状态。
  const hideAiRecommendUI = () => {
    try {
      if (window._state_fb_) delete window._state_fb_.fbAiRecommendBottomGapPx;
      if (typeof ctx.ensureMessageListBottomMargin === 'function') ctx.ensureMessageListBottomMargin();
    } catch (_) {}
    if (!aiRecommendNode) return;
    aiRecommendNode.style.display = 'none';
    aiRecommendNode.innerHTML = '';
    aiRecommendOptions = [];
    aiRecommendSelectedIndex = 0;
    lastAiRecommendedSource = '';
    if (aiRecommendRowSelectTimer) {
      clearTimeout(aiRecommendRowSelectTimer);
      aiRecommendRowSelectTimer = null;
    }
  };

  /** 关闭「普通翻译(预览)」与「AI翻译(润色)」浮层（与路由变化、翻译类型控件交互共用）。 */
  const hidePreviewAndAiRecommendPanels = () => {
    try {
      hideSendTranslateLoadingOverlayImmediate();
      resetPreviewState();
      hideAiRecommendUI();
      isSendingAiRecommend = false;
      if (aiRecommendSendWatchdog) {
        clearTimeout(aiRecommendSendWatchdog);
        aiRecommendSendWatchdog = null;
      }
    } catch (_) {}
  };

  /** URL / 路由变化时关闭上述两浮层。 */
  const hideTranslateDialogsOnRouteChange = () => {
    hidePreviewAndAiRecommendPanels();
  };

  // 路由或地址变化时关闭上述两浮层；脚本末尾调用一次，内部防重复绑定。
  // 除 popstate 外再包一层 pushState/replaceState（SPA 改址不触发 popstate）。
  const bindTranslateDialogsPopstate = () => {
    if (_translateDialogsUrlHookBound) return;
    _translateDialogsUrlHookBound = true;
    window.addEventListener('popstate', hideTranslateDialogsOnRouteChange, { passive: true });
    const scheduleHide = () => {
      setTimeout(hideTranslateDialogsOnRouteChange, 0);
    };
    try {
      const origPush = History.prototype.pushState;
      const origReplace = History.prototype.replaceState;
      History.prototype.pushState = function patchedPushState(...args) {
        const ret = origPush.apply(this, args);
        scheduleHide();
        return ret;
      };
      History.prototype.replaceState = function patchedReplaceState(...args) {
        const ret = origReplace.apply(this, args);
        scheduleHide();
        return ret;
      };
    } catch (_) {}
  };

  // 从当前面板 DOM 回写各候选项「译文」到 aiRecommendOptions（发送/重绘前调用）。
  const syncAiRecommendOptionsFromDom = () => {
    if (!aiRecommendNode || aiRecommendNode.style.display === 'none') return;
    aiRecommendNode.querySelectorAll('[data-ai-main-text]').forEach((el) => {
      const idx = Number(el.getAttribute('data-ai-main-text'));
      if (!Number.isFinite(idx) || idx < 0 || idx >= aiRecommendOptions.length) return;
      const next = (el.innerText || '').trim();
      if (next) aiRecommendOptions[idx] = next;
    });
  };

  // 将 AI 推荐面板定位到输入框附近。
  const placeAiRecommendNearComposer = (composerEl) => {
    if (!aiRecommendNode || !composerEl) return;
    const rect = composerEl.getBoundingClientRect();
    const width = Math.max(280, Math.min(rect.width - 39, window.innerWidth));
    const fyRight = fySettingRoot && fySettingRoot.style.display !== 'none' ? fySettingRoot.getBoundingClientRect().right + 5 : 12;
    const left = Math.max(fyRight, Math.min(rect.left, window.innerWidth - width - 12));
    const bottom = Math.max(10, window.innerHeight - rect.top + 10);
    aiRecommendNode.style.position = 'fixed';
    aiRecommendNode.style.left = `${left}px`;
    aiRecommendNode.style.width = `${width}px`;
    aiRecommendNode.style.bottom = `${bottom}px`;
  };

  // 发送 AI 推荐面板中当前选中的候选译文。
  const sendAiRecommendSelection = async (sendBtnEl, optionIndex) => {
    if (isSendingAiRecommend) return;
    isSendingAiRecommend = true;
    const sendBtn = sendBtnEl || getElement_ChatSendBtn();
    if (!sendBtn) {
      isSendingAiRecommend = false;
      return;
    }
    const composer = getFacebookComposerElement(sendBtn);
    if (!composer) {
      isSendingAiRecommend = false;
      return;
    }
    if (Number.isFinite(Number(optionIndex))) aiRecommendSelectedIndex = Number(optionIndex);
    syncAiRecommendOptionsFromDom();
    const selected = aiRecommendOptions[aiRecommendSelectedIndex] || '';
    if (!selected) {
      isSendingAiRecommend = false;
      return;
    }
    const aiBlockChinese = !!translateConfigNewCache?.sendSettings?.send_blockChinese;
    if (aiBlockChinese && containsChineseText(selected)) {
      showBlockedSendNotification('translatedChineseBlocked'); 
      isSendingAiRecommend = false;
      return;
    }
    try {
      await replaceFacebookComposerText(composer, selected);
      hideAiRecommendUI();
      // 与普通翻译(预览)确认发送保持一致：写入后放行一次原生发送
      allowNativeComposerSendOnce = true;
      if (aiRecommendSendWatchdog) clearTimeout(aiRecommendSendWatchdog);
      aiRecommendSendWatchdog = window.setTimeout(() => {
        isSendingAiRecommend = false;
        isBlock = false;
        allowNativeComposerSendOnce = false;
      }, 3000);
      window.setTimeout(() => sendBtn.click(), 0);
    } finally {
      // 留一点缓冲时间，避免 click/keydown 双路径重复进入
      window.setTimeout(() => {
        isSendingAiRecommend = false;
        if (aiRecommendSendWatchdog) {
          clearTimeout(aiRecommendSendWatchdog);
          aiRecommendSendWatchdog = null;
        }
      }, 120);
    }
  };

  // 关闭 AI 推荐面板并清空输入框内容。
  const closeAiRecommendAndClearComposer = async () => {
    const composer = getFacebookComposerElement();
    hideAiRecommendUI();
    if (!composer) return;
    await replaceFacebookComposerText(composer, '');
  };

  // 判断 AI 推荐面板是否处于可发送状态。
  const hasActiveAiRecommendPanel = () =>
    !!(aiRecommendNode && aiRecommendNode.style.display !== 'none' && aiRecommendOptions.length && aiRecommendOptions[aiRecommendSelectedIndex]);

  // AI 推荐「显示中文」：会话内开关落在 window._state_fb_.aiRecommendShowZh；重试按钮 class 与 FaceBook_3 列表翻译一致。
  const FB_AI_RECOMMEND_RETRY_BTN_CLASS = '__chat365_fb_msg_translation_retry_btn__';
  const FB_AI_RECOMMEND_RETRY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 8l6 6"></path>
      <path d="M4 14l6-6 2-3"></path>
      <path d="M2 5h12"></path>
      <path d="M7 2h1"></path>
      <path d="M22 22l-5-10-5 10"></path>
      <path d="M14 18h6"></path>
    </svg>`;
  const escapeHtmlForZhLine = (s) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/"/g, '&quot;');
  const getAiRecommendShowZh = () => !!(window._state_fb_ && window._state_fb_.aiRecommendShowZh);
  const setAiRecommendShowZh = (v) => {
    (window._state_fb_ = window._state_fb_ || {}).aiRecommendShowZh = !!v;
  };
  const buildZhRowInnerHtml = (index) => {
    const st = aiRecommendZhLineState[index];
    if (!st || st.status === 'loading') {
      return `<span style="color:#65676b;">翻译中…</span>`;
    }
    if (st.status === 'ok') {
      return `<span style="color:#1c1e21;">${escapeHtmlForZhLine(st.text)}</span>`;
    }
    const reason = escapeHtmlForZhLine(st.msg || '翻译失败');
    return `<button type="button" data-ai-zh-retry="${index}" class="${FB_AI_RECOMMEND_RETRY_BTN_CLASS}" title="${reason}，点击重试" aria-label="重试翻译" style="border:none;outline:none;cursor:pointer;line-height:0;border-radius:8px;padding:5px;width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;background:#25D366;color:#ffffff;">${FB_AI_RECOMMEND_RETRY_SVG}</button><span style="font-size:11px;color:#e41e3f;margin-left:6px;">${reason}</span>`;
  };
  const buildZhRowHtml = (index) => {
    if (!getAiRecommendShowZh()) return '';
    return `<div data-ai-zh-row="${index}" style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(0,0,0,.06);font-size:12px;line-height:1.45;display:flex;align-items:center;flex-wrap:wrap;">${buildZhRowInnerHtml(index)}</div>`;
  };
  const bindAiRecommendZhRetryHandlers = () => {
    if (!aiRecommendNode) return;
    aiRecommendNode.querySelectorAll('[data-ai-zh-retry]').forEach((btn) => {
      btn.onclick = async (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        const idx = Number(btn.getAttribute('data-ai-zh-retry'));
        if (!Number.isFinite(idx)) return;
        aiRecommendZhLineState[idx] = { status: 'loading' };
        updateAiRecommendZhRow(idx);
        await fetchAiRecommendZhOne(idx);
      };
    });
  };
  const updateAiRecommendZhRow = (index) => {
    if (!aiRecommendNode || !getAiRecommendShowZh()) return;
    const row = aiRecommendNode.querySelector(`[data-ai-zh-row="${index}"]`);
    if (!row) return;
    row.innerHTML = buildZhRowInnerHtml(index);
    bindAiRecommendZhRetryHandlers();
  };
  const resolveFacebookTranslateInvoker = (p) =>
    ctx.invokeWithPlatform('controller.facebookCtr.normalTranslate', p);
  const fetchAiRecommendZhOne = async (index, sharedFromLang, sharedTranslate) => {
    const translate = typeof sharedTranslate === 'function' ? sharedTranslate : resolveFacebookTranslateInvoker;
    let fromLang = sharedFromLang;
    if (fromLang == null || fromLang === '') {
      const cfg = await fetchTranslateConfigNew();
      fromLang = cfg?.sendSettings?.send_languageTarget || 'en';
    }
    const text = aiRecommendOptions[index];
    if (!text || !String(text).trim()) {
      aiRecommendZhLineState[index] = { status: 'error', msg: '内容为空' };
      updateAiRecommendZhRow(index);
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
        aiRecommendZhLineState[index] = { status: 'ok', text: okText };
      } else {
        aiRecommendZhLineState[index] = { status: 'error', msg: res?.msg || '翻译失败' };
      }
    } catch (e) {
      aiRecommendZhLineState[index] = { status: 'error', msg: e?.message || '翻译异常' };
    }
    updateAiRecommendZhRow(index);
  };
  const syncAiRecommendZhLines = async () => {
    if (!getAiRecommendShowZh() || !aiRecommendOptions.length) return;
    const cfg = await fetchTranslateConfigNew();
    const fromLang = cfg?.sendSettings?.send_languageTarget || 'en';
    const translate = resolveFacebookTranslateInvoker;
    await Promise.all(aiRecommendOptions.map((_, i) => fetchAiRecommendZhOne(i, fromLang, translate)));
  };

  // 绑定候选项「译文」区：单击延迟选中行；双击进入编辑且同步选中该行（高亮与发送按钮一致）。
  const bindAiRecommendMainTextHandlers = () => {
    if (!aiRecommendNode) return;
    const attachEditToMainText = (el, optionIndex) => {
      if (!el || !Number.isFinite(optionIndex)) return;
      let blurFromEnter = false;
      el.contentEditable = 'true';
      el.style.outline = 'none';
      el.style.background = '#f5f7fa';
      el.style.padding = '4px 6px';
      el.style.borderRadius = '4px';
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      if (!sel) return;
      sel.removeAllRanges();
      sel.addRange(range);
      el.onblur = () => {
        el.contentEditable = 'false';
        el.style.background = 'transparent';
        el.style.padding = '0';
        el.style.borderRadius = '0';
        const next = (el.innerText || '').trim();
        if (next) aiRecommendOptions[optionIndex] = next;
        const refocusComposer = blurFromEnter;
        blurFromEnter = false;
        if (getAiRecommendShowZh() && next) {
          aiRecommendZhLineState[optionIndex] = { status: 'loading' };
          updateAiRecommendZhRow(optionIndex);
          void fetchAiRecommendZhOne(optionIndex);
        }
        if (refocusComposer) {
          requestAnimationFrame(() => {
            try {
              focusChatInputCaretEnd();
            } catch (_) {}
          });
        }
      };
      el.onkeydown = (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          ev.stopPropagation();
          blurFromEnter = true;
          el.blur();
        }
      };
    };
    aiRecommendNode.querySelectorAll('[data-ai-main-text]').forEach((textEl) => {
      const idx = Number(textEl.getAttribute('data-ai-main-text'));
      if (!Number.isFinite(idx)) return;
      textEl.ondblclick = (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        if (aiRecommendRowSelectTimer) {
          clearTimeout(aiRecommendRowSelectTimer);
          aiRecommendRowSelectTimer = null;
        }
        syncAiRecommendOptionsFromDom();
        const needRerender = aiRecommendSelectedIndex !== idx;
        aiRecommendSelectedIndex = idx;
        if (needRerender) {
          renderAiRecommendItems();
          const row = aiRecommendNode?.querySelector(`[data-ai-item="${idx}"]`);
          const fresh = row?.querySelector(`[data-ai-main-text="${idx}"]`);
          if (fresh) attachEditToMainText(fresh, idx);
          return;
        }
        attachEditToMainText(textEl, idx);
      };
    });
  };

  // 渲染 AI 推荐候选项列表与交互按钮。
  const renderAiRecommendItems = () => {
    if (!aiRecommendNode) return;
    if (aiRecommendRowSelectTimer) {
      clearTimeout(aiRecommendRowSelectTimer);
      aiRecommendRowSelectTimer = null;
    }
    syncAiRecommendOptionsFromDom();
    const zhOn = getAiRecommendShowZh();
    const toggleTrackBg = zhOn ? '#1877f2' : '#ccc';
    const toggleKnobX = zhOn ? 'translateX(16px)' : 'translateX(0)';
    const list = aiRecommendOptions
      .map((text, index) => {
        const active = index === aiRecommendSelectedIndex;
        const title = index === aiRecommendOptions.length - 1 ? '默认' : `建议${index + 1}`;
        const safeMain = escapeFbPreviewHtml(text);
        return `<div data-ai-item="${index}" style="display:flex;flex-direction:row;align-items:center;gap:10px;border:1px solid ${active ? 'rgba(24,119,242,.45)' : 'rgba(0,0,0,.08)'};background:${active ? 'rgba(24,119,242,.1)' : '#fff'};color:#1c1e21;border-radius:10px;padding:8px 9px;line-height:1.45;cursor:pointer;transition:all .14s ease;"><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;"><div style="font-size:11px;color:${active ? '#1877f2' : '#65676b'};font-weight:600;">${title}</div><div data-ai-main-text="${index}" style="font-size:13px;word-break:break-word;cursor:pointer;min-height:20px;color:#1c1e21;line-height:1.45;font-weight:500;" title="双击修改译文">${safeMain}</div>${buildZhRowHtml(index)}</div><button type="button" data-ai-send="${index}" style="flex-shrink:0;align-self:center;display:inline-flex;align-items:center;justify-content:center;min-height:36px;max-height:45px;padding:6px 14px;border:1px solid rgba(24,119,242,.4);background:${active ? '#1877f2' : '#fff'};color:${active ? '#fff' : '#1877f2'};border-radius:8px;font-size:12px;font-weight:600;line-height:1.2;cursor:pointer;white-space:nowrap;box-sizing:border-box;">发送</button></div>`;
      })
      .join('');
    aiRecommendNode.innerHTML = `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;"><span style="flex-shrink:1;min-width:0;display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;"><span style="font-size:12px;font-weight:700;color:#1877f2;">AI翻译润色</span><span style="font-size:10px;color:#65676b;font-weight:400;line-height:1.2;">双击修改译文；双按Enter发送</span></span><div data-ai-drag-handle tabindex="-1" style="flex:1;min-height:26px;align-self:stretch;cursor:move;user-select:none;-webkit-user-select:none;border-radius:4px;" title="拖动面板"></div><div style="display:flex;align-items:center;gap:20px;flex-shrink:0;"><button type="button" data-ai-zh-toggle aria-pressed="${zhOn}" style="display:flex;align-items:center;gap:8px;border:none;background:transparent;cursor:pointer;padding:0;"><span style="font-size:11px;color:#65676b;white-space:nowrap;">显示中文</span><span aria-hidden="true" style="width:36px;height:20px;border-radius:10px;background:${toggleTrackBg};position:relative;transition:background .2s;"><span style="position:absolute;left:2px;top:2px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .2s;transform:${toggleKnobX};box-shadow:0 1px 2px rgba(0,0,0,.2);"></span></span></button><button type="button" data-ai-close style="border:none;background:transparent;color:#65676b;cursor:pointer;font-size:16px;line-height:16px;padding:0 2px;">×</button></div></div><div style="display:flex;flex-direction:column;gap:8px;max-height:min(58vh,460px);overflow:auto;">${list}</div>`;
    aiRecommendNode.querySelectorAll('[data-ai-item]').forEach((item) => {
      item.onclick = (ev) => {
        if (ev.target.closest('[data-ai-zh-retry]')) return;
        if (ev.target.closest('[data-ai-send]')) return;
        const idx = Number(item.getAttribute('data-ai-item'));
        if (!Number.isFinite(idx)) return;
        const mainHit = ev.target.closest('[data-ai-main-text]');
        if (mainHit && !mainHit.isContentEditable) {
          if (aiRecommendRowSelectTimer) clearTimeout(aiRecommendRowSelectTimer);
          aiRecommendRowSelectTimer = window.setTimeout(() => {
            aiRecommendRowSelectTimer = null;
            const row = aiRecommendNode?.querySelector(`[data-ai-item="${idx}"]`);
            const main = row?.querySelector(`[data-ai-main-text="${idx}"]`);
            if (main?.isContentEditable) return;
            syncAiRecommendOptionsFromDom();
            aiRecommendSelectedIndex = idx;
            renderAiRecommendItems();
          }, 320);
          return;
        }
        if (mainHit?.isContentEditable) return;
        syncAiRecommendOptionsFromDom();
        aiRecommendSelectedIndex = idx;
        renderAiRecommendItems();
      };
    });
    aiRecommendNode.querySelectorAll('[data-ai-send]').forEach((btn) => {
      btn.onclick = async (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        await sendAiRecommendSelection(undefined, Number(btn.getAttribute('data-ai-send')));
      };
    });
    const zhToggle = aiRecommendNode.querySelector('[data-ai-zh-toggle]');
    if (zhToggle) {
      zhToggle.onclick = async (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        const next = !getAiRecommendShowZh();
        setAiRecommendShowZh(next);
        if (!next) {
          aiRecommendZhLineState = [];
        } else {
          aiRecommendZhLineState = aiRecommendOptions.map(() => ({ status: 'loading' }));
        }
        renderAiRecommendItems();
        if (next) void syncAiRecommendZhLines().then(() => scheduleSyncAiRecommendMessageListBottomMargin());
        else scheduleSyncAiRecommendMessageListBottomMargin();
      };
    }
    bindAiRecommendZhRetryHandlers();
    bindAiRecommendMainTextHandlers();
    const closeBtn = aiRecommendNode.querySelector('[data-ai-close]');
    if (closeBtn) {
      closeBtn.onclick = async (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        await closeAiRecommendAndClearComposer();
      };
    }
    const dragHandle = aiRecommendNode.querySelector('[data-ai-drag-handle]');
    if (dragHandle) {
      dragHandle.onmousedown = (ev) => {
        if (ev.button !== 0 || !aiRecommendNode) return;
        ev.preventDefault();
        const rect = aiRecommendNode.getBoundingClientRect();
        const startX = ev.clientX;
        const startY = ev.clientY;
        const startLeft = rect.left;
        const startBottom = window.innerHeight - rect.bottom;
        const onMove = (e) => {
          const dx = e.clientX - startX;
          const dy = e.clientY - startY;
          let nextLeft = startLeft + dx;
          let nextBottom = startBottom - dy;
          const w = aiRecommendNode.offsetWidth;
          const h = aiRecommendNode.offsetHeight;
          nextLeft = Math.max(4, Math.min(nextLeft, window.innerWidth - w - 4));
          nextBottom = Math.max(10, Math.min(nextBottom, window.innerHeight - h - 10));
          aiRecommendNode.style.left = `${nextLeft}px`;
          aiRecommendNode.style.bottom = `${nextBottom}px`;
          aiRecommendNode.style.right = 'auto';
          aiRecommendNode.style.top = 'auto';
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          scheduleSyncAiRecommendMessageListBottomMargin();
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      };
    }
    if (aiRecommendNode && aiRecommendNode.style.display !== 'none') {
      scheduleSyncAiRecommendMessageListBottomMargin();
    }
  };

  // 展示 AI 推荐面板并注入候选译文。
  const showDialog_AiTranslate = (options = [], composerEl) => {
    if (!Array.isArray(options) || !options.length) {
      hideAiRecommendUI();
      return;
    }
    const host = ensurePreviewHost();
    if (!host) return;
    if (!aiRecommendNode) {
      aiRecommendNode = document.createElement('div');
      aiRecommendNode.id = '__chat365_fb_ai_recommend__';
      aiRecommendNode.style.cssText = 'position:fixed;bottom:80px;left:12px;width:min(390px,calc(100vw - 55px));max-height:min(70vh,680px);background:rgba(255,255,255,.98);backdrop-filter:blur(15px);color:#1c1e21;padding:10px 10px 12px;font-size:14px;border:1px solid rgba(0,0,0,.08);border-bottom:none;border-radius:12px 12px 0 0;z-index:2147483001;box-shadow:0 -4px 15px rgba(0,0,0,.06);display:none;';
      host.appendChild(aiRecommendNode);
    }
    if (aiRecommendNode.parentElement !== host) host.appendChild(aiRecommendNode);
    aiRecommendOptions = options.filter((text) => typeof text === 'string' && text.trim()).map((text) => text.trim());
    aiRecommendSelectedIndex = aiRecommendOptions.length ? aiRecommendOptions.length - 1 : 0;
    if (!aiRecommendOptions.length) {
      hideAiRecommendUI();
      return;
    }
    if (getAiRecommendShowZh()) {
      aiRecommendZhLineState = aiRecommendOptions.map(() => ({ status: 'loading' }));
    } else {
      aiRecommendZhLineState = [];
    }
    renderAiRecommendItems();
    aiRecommendNode.style.display = 'block';
    placeAiRecommendNearComposer(composerEl || getFacebookComposerElement());
    if (getAiRecommendShowZh()) {
      void syncAiRecommendZhLines().then(() => scheduleSyncAiRecommendMessageListBottomMargin());
    } else {
      scheduleSyncAiRecommendMessageListBottomMargin();
    }
  };

  // 普通翻译预览确认发送：校验后写入并发送。
  const confirmPreviewAndSend = async (sendBtnEl) => {
    if (_isConfirmingPreview || !lastPreviewedSource || !currentPreviewText) return;
    _isConfirmingPreview = true;
    try {
      const normalBlockChinese = !!translateConfigNewCache?.sendSettings?.send_blockChinese;
      if (normalBlockChinese && containsChineseText(currentPreviewText)) {
        showBlockedSendNotification('translatedChineseBlocked');
        return;
      }
      const composer = getFacebookComposerElement(sendBtnEl);
      await replaceFacebookComposerText(composer, currentPreviewText);
      resetPreviewState();
      allowNativeComposerSendOnce = true;
      sendBtnEl.click();
    } finally {
      setTimeout(() => {
        _isConfirmingPreview = false;
      }, 300);
    }
  };

  // 发送主流程：按当前模式执行翻译、预览或直发。
  const runTranslateThenSend = async (sendBtnEl) => {
    const fyType = getFyType();
    const forceReloadConfig = lastConfigFyType !== fyType;
    const translateConfigNew = await fetchTranslateConfigNew({ force: forceReloadConfig });
    lastConfigFyType = fyType;
    const sendSettings = translateConfigNew?.sendSettings || {};
    const receiveSettings = translateConfigNew?.receiveSettings || {};
    debugFbTranslate('fyType/config selected', {
      fyType,
      sendLanguageChannel:
        fyType === 5 || fyType === 6 ? sendSettings.send_ai_LanguageChannel : sendSettings.send_normal_LanguageChannel,
      sendLanguageSource: sendSettings.send_languageSource,
      sendLanguageTarget: sendSettings.send_languageTarget,
      receiveLanguageChannel: receiveSettings.rec_LanguageChannel,
      receiveLanguageSource: receiveSettings.rec_LanguageSource,
      receiveLanguageTarget: receiveSettings.rec_LanguageTarget,
    });
    if (fyType === 0) {
      allowNativeComposerSendOnce = true;
      sendBtnEl.click();
      return;
    }
    const source = (getFacebookComposerText(sendBtnEl) || '').trim();
    if (!source) {
      window._inner_show_dialog_tip_?.('（输入框为空，未发送）');
      return;
    }
    // 纯数字或纯表情：不走翻译，直接发送。
    if (typeof shouldSkipTranslateContent === 'function' && shouldSkipTranslateContent(source)) {
      allowNativeComposerSendOnce = true;
      sendBtnEl.click();
      return;
    }
    if (fyType === 9) {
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
      allowNativeComposerSendOnce = true;
      sendBtnEl.click();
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

    const translate = (p) => ctx.invokeWithPlatform('controller.facebookCtr.normalTranslate', p);
    const composer = getFacebookComposerElement(sendBtnEl);
    if (fyType === 5 ) {
      resetPreviewState();
      const aiTranslateSimple = (p) => ctx.invokeWithPlatform('controller.facebookCtr.aiTranslateSimple', p);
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
      hideAiRecommendUI();
      await replaceFacebookComposerText(composer, aiContent);
      allowNativeComposerSendOnce = true;
      sendBtnEl.click();
      return;
    }
    else if (fyType === 6) {
      resetPreviewState();
      const aiTranslatePolishAndSuggest = (p) =>
        ctx.invokeWithPlatform('controller.facebookCtr.aiTranslatePolishAndSuggest', p);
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
      lastAiRecommendedSource = source;
      showDialog_AiTranslate(candidateList, composer);
      return;
    }
    hideAiRecommendUI();
    debugFbTranslate('normal/msg translate request', {
      fyType,
      from: sendSettings.send_languageSource,
      to: sendSettings.send_languageTarget,
    });
    const tTranslate0 = performance.now();
    const res = await translate({ content: source, fyType, ...optionalSessionKeyPayload() });
    const translateMs = Math.round(performance.now() - tTranslate0);
    if (!res?.success || !res.data?.translatedContent) {
      logTranslateTiming(translateMs);
      window.electronAPI?.showNotification?.({ message: res?.msg || '翻译失败，未发送', type: 'is-danger' });
      return;
    }
    const translated = String(res.data.translatedContent).trim();
    //window._inner_show_dialog_tip_?.(`原文：${source}\n译文：${translated}`);===》测试
    if (fyType === 2) {
      logTranslateTiming(translateMs);
      lastPreviewedSource = source;
      lastPreviewedTranslation = translated;
      currentPreviewText = translated;
      showDialog_NormalTranslate(translated, composer);
      return;
    }
    const normalBlockChinese = !!translateConfigNew?.sendSettings?.send_blockChinese;
    if (normalBlockChinese && containsChineseText(translated)) {
      logTranslateTiming(translateMs);
      showBlockedSendNotification('translatedChineseBlocked');
      return;
    }
    logTranslateTiming(translateMs);
    await replaceFacebookComposerText(composer, translated);
    allowNativeComposerSendOnce = true;
    sendBtnEl.click();
  };

  const FB_INPUT_TIP_ALTERED_ATTR = 'data-chat365-fb-input-tip-altered';

  /** 将输入框同级下一节点内的子 div（原文案 Aa）改为「翻译已开启」。 */
  const injectUi_alterInputTip = () => {
    if (currentFyType==9 || currentFyType==0){
      text='翻译已关闭';
    }else if (currentFyType==5 || currentFyType==6){
      text='Ai翻译已开启';
    }else{
      text='翻译已开启';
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

  // 注入并初始化翻译模式选择 UI。
  const injectUiMutilSelecter = () => {
    if (!fySettingRoot) {
      fySettingRoot = document.createElement('div');
      fySettingRoot.id = '__chat365_fy_setting__';
      fySettingRoot.style.cssText = 'display:none;font-family:Helvetica, Arial, sans-serif;user-select:none;';
      fySettingRoot.innerHTML = `<div id="fySettingBtn" style="display:flex;align-items:center;justify-content:center;gap:8px;background:rgba(255,255,255,.96);backdrop-filter:blur(14px);border:1px solid rgba(0,0,0,.1);border-radius:12px;padding:7px 10px;box-shadow:0 8px 24px rgba(0,0,0,.12);cursor:pointer;color:#1c1e21;"><div style="display:flex;align-items:center;justify-content:center;min-width:0;flex:1;"><span id="fySettingLabel" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center;max-width:100%;">翻译设置</span></div></div><div id="fySettingMenu" style="margin-bottom:4px;background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:12px;box-shadow:0 10px 28px rgba(0,0,0,.16);padding:6px;opacity:0;pointer-events:none;transform:translateY(6px) scale(.98);transform-origin:bottom left;transition:all .16s ease;position:absolute;left:0;bottom:100%;min-width:120px;width:max-content;max-width:min(320px,calc(100vw - 24px));">${FY_OPTIONS.map((opt) => {
        const hasGear = opt.value !== 0;
        const gearBtn = hasGear ? `<button type="button" data-fy-gear="${opt.value}" title="设置" aria-label="设置" style="flex-shrink:0;border:none;background:transparent;padding:4px;margin:0 -2px 0 2px;cursor:pointer;color:#65676b;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;line-height:0;">${FY_GEAR_SVG}</button>` : '';
        return `<div data-fy-option data-value="${opt.value}" style="display:flex;align-items:center;gap:2px;padding:8px 9px;border-radius:9px;cursor:pointer;font-size:12px;color:#1c1e21;"><span style="flex:1;min-width:0;white-space:nowrap">${opt.label}</span>${gearBtn}</div>`;
      }).join('')}</div>`;
      document.body.appendChild(fySettingRoot);
      fySettingMenu = fySettingRoot.querySelector('#fySettingMenu');
      fySettingLabel = fySettingRoot.querySelector('#fySettingLabel');
      fySettingRoot.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-fy-gear]')) return;
        if (ev.target.closest('[data-fy-option]')) return;
        hidePreviewAndAiRecommendPanels();
        ev.stopPropagation();
        if (fySettingMenu.style.pointerEvents === 'auto') closeFyMenu();
        else openFyMenu();
      });
      fySettingMenu.querySelectorAll('[data-fy-option]').forEach((node) => {
        node.onclick = async (ev) => {
          if (ev.target.closest('[data-fy-gear]')) return;
          ev.stopPropagation();
          let value = Number(node.getAttribute('data-value'));
          const account = await ctx.fetchAccountInfo();
          //account.translated=0;//测试用的
          if( ( value===1 || value===2 )  &&  account?.translated===0        ){
            window.electronAPI?.showNotification?.({ message: '无普通翻译权限，请联系管理员开启', type: 'is-danger',duration:1500 });
            value=9;//强制切换到9不翻译
          }else if(  value===5 &&  account?.aiTranslated===0        ){
            window.electronAPI?.showNotification?.({ message: '无Ai翻译权限，请联系管理员开启', type: 'is-danger' ,duration:1500});
            value=9;//强制切换到9不翻译
          }else if(  value===6 &&  account?.aiPolishing===0        ){
            window.electronAPI?.showNotification?.({ message: '无Ai润色权限，请联系管理员开启', type: 'is-danger',duration:1500 });
            value=9;//强制切换到9不翻译
          }
          console.log('------fetchAccountInfo------',);
          setFyType(value);
          if (value !== 2) resetPreviewState();
          if (value !== 6) hideAiRecommendUI();
          updateFyTypeUi();
          closeFyMenu();
        };
      });
      fySettingMenu.querySelectorAll('[data-fy-gear]').forEach((gearBtn) => {
        gearBtn.onclick = (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          const mode = Number(gearBtn.getAttribute('data-fy-gear'));
          // 点击齿轮：打开主窗口“翻译”抽屉并跳到对应发送设置模式。
          ipc.send('open-ai-drawer', {
            source: 'FaceBook_2_MsgSendTranslate.gear',
            platform: 'FaceBook',
            target: 'send',
          });
          closeFyMenu();
        };
      });
    }
    updateFyTypeUi();
    positionFyTypeUi();
    injectUi_alterInputTip();
    if (_fyUiBound) return;
    _fyUiBound = true;
    document.addEventListener(
      'click',
      (e) => {
        if (fySettingRoot?.contains(e.target)) return;
        closeFyMenu();
      },
      true
    );
    window.addEventListener('resize', positionFyTypeUi, { passive: true });
    window.addEventListener('scroll', positionFyTypeUi, { passive: true });
    const obs = new MutationObserver(() => positionFyTypeUi());
    obs.observe(document.body, { childList: true, subtree: true });
    _fyRepositionTimer = window.setInterval(positionFyTypeUi, 1200);
  };//end injectUiMutilSelecter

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

  document.addEventListener(
    'click',
    function (e) {
      if (allowNativeComposerSendOnce) {
        allowNativeComposerSendOnce = false;
        return;
      }
      if (isSendingAiRecommend) {
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      const sendRoot = getElement_ChatSendBtn();
      const el = sendRoot?.contains(e.target) ? sendRoot : null;
      if (!el) return;
      if (isBlock) {
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      const fyType = getFyType();
      const currentInput = (getFacebookComposerText(el) || '').trim();
      if (fyType === 2 && lastPreviewedTranslation && lastPreviewedSource && currentInput && currentInput === lastPreviewedSource) {
        e.stopImmediatePropagation();
        e.preventDefault();
        isBlock = true;
        confirmPreviewAndSend(el).finally(() => (isBlock = false));
        return;
      }
      if (fyType === 6 && hasActiveAiRecommendPanel()) {
        e.stopImmediatePropagation();
        e.preventDefault();
        isBlock = true;
        sendAiRecommendSelection(el).finally(() => (isBlock = false));
        return;
      }
      e.stopImmediatePropagation();
      e.preventDefault();
      isBlock = true;
      runTranslateThenSendFromUserAction(el).finally(() => (isBlock = false));
    },
    true
  );

  document.addEventListener(
    'keydown',
    function (e) {
      if (allowNativeComposerSendOnce) {
        allowNativeComposerSendOnce = false;
        return;
      }
      if (isSendingAiRecommend) {
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      if (e.key !== 'Enter' || e.shiftKey) return;
      const sendBtn = getElement_ChatSendBtn();
      if (!sendBtn || !isMessengerComposerFocused()) return;
      if (isBlock) {
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      const fyType = getFyType();
      const currentInput = (getFacebookComposerText(sendBtn) || '').trim();
      if (fyType === 2 && lastPreviewedTranslation && lastPreviewedSource && currentInput && currentInput === lastPreviewedSource) {
        e.stopImmediatePropagation();
        e.preventDefault();
        isBlock = true;
        confirmPreviewAndSend(sendBtn).finally(() => (isBlock = false));
        return;
      }
      if (fyType === 6 && hasActiveAiRecommendPanel()) {
        e.stopImmediatePropagation();
        e.preventDefault();
        isBlock = true;
        sendAiRecommendSelection(sendBtn).finally(() => (isBlock = false));
        return;
      }
      e.stopImmediatePropagation();
      e.preventDefault();
      isBlock = true;
      runTranslateThenSendFromUserAction(sendBtn).finally(() => (isBlock = false));
    },
    true
  );

  document.addEventListener(
    'input',
    (e) => {
      const t = e.target;
      const inComposer = t?.getAttribute?.('role') === 'textbox' || !!t?.closest?.('[role="textbox"][contenteditable="true"]');
      if (!inComposer) return;
      const now = (getFacebookComposerText() || '').trim();
      if (lastPreviewedSource && (!now || now !== lastPreviewedSource)) resetPreviewState();
      if (lastAiRecommendedSource && now !== lastAiRecommendedSource) hideAiRecommendUI();
    },
    true
  );

  ctx.injectUiMutilSelecter = injectUiMutilSelecter;

  ipc.on('translate-config-updated', (_event, payload) => {
    if (payload?.type !== 'translateConfigNew') return;
    translateConfigNewCache = null;
    translateConfigNewCacheSessionKey = '';
    lastConfigFyType = null;
    fetchTranslateConfigNew({ force: true }).catch(() => {});
    hydrateFyTypeFromConfigNew().catch(() => {});
  });
  hydrateFyTypeFromConfigNew().catch(() => {});
  bindTranslateDialogsPopstate();
})();

