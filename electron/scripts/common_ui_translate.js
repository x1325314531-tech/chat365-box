/**
 * 发送侧翻译公共 UI（common_ui_translate.js）
 *
 * 翻译模式见 window.Chat365FyType；模式下拉项见 window.Chat365FyOptions：
 * - NONE(0)：不翻译、不限制中文
 * - NONE_CHECK_CN(9)：不翻译、可限中文（send_blockChinese 等由平台 sendSettings 控制）
 * - NORMAL_DIRECT(1)：普通直发（无预览浮层）
 * - NORMAL_PREVIEW(2)：普通预览 → showNormalTranslateDialog
 * - NORMAL_GOOGLE_DEEPL_PREVIEW(3)：谷歌翻译 + DeepL 回译预览 → showNormalTranslateDialog
 * - AI_DIRECT(5)：AI 直发（aiTranslate，无 UI）
 * - AI_PREVIEW(7)：AI 预览 → showNormalTranslateDialog（接口同 AI 直发）
 * - AI_POLISH(6)：AI 润色 → showAiPolishTranslateDialog
 *
 * 使用：const ui = window.createChat365TranslateSendUi({ platform: 'X', ... });
 * 调试：localStorage.setItem('chat365_translate_ui_debug', '1')
 */
(() => {
  /** 全平台统一的 fyType 枚举（各平台脚本使用 window.Chat365FyType） */
  window.Chat365FyType = {
    NONE: 0,
    NONE_CHECK_CN: 9,
    NORMAL_DIRECT: 1,
    NORMAL_PREVIEW: 2,
    NORMAL_GOOGLE_DEEPL_PREVIEW: 3,
    AI_DIRECT: 5,
    AI_PREVIEW: 7, 
    AI_POLISH: 6,
    /** 与 NONE 同为 0，别名 */
    LEGACY_NONE: 0,
  };
  const FT = window.Chat365FyType;
  /** 模式切换器 typeSelector 默认下拉项（各平台可直接用；config.fyOptions 可覆盖） */
  window.Chat365FyOptions = [
    { value: FT.NONE_CHECK_CN, label: '不翻译' },
    { value: FT.NORMAL_GOOGLE_DEEPL_PREVIEW, label: '谷歌DEEPL互译' },
    { value: FT.NORMAL_DIRECT, label: '普通翻译(直发)' },
    { value: FT.NORMAL_PREVIEW, label: '普通翻译(预览)' },
    { value: FT.AI_DIRECT, label: 'AI翻译(直发)' },
    { value: FT.AI_POLISH, label: 'AI翻译(润色)' },
  ];
  /** 将 fyType 规范为合法值：仅允许 0、1、2、5、6、7、9 */
  window.Chat365NormalizeFyType = function Chat365NormalizeFyType(value) {
    const raw = Number(value);
    if (!Number.isFinite(raw)) return FT.NORMAL_DIRECT;
    const allowed = new Set([0, 1, 2, 3, 5, 6, 7, 9]);
    return allowed.has(raw) ? raw : FT.NORMAL_DIRECT;
  };

  /** 各平台默认 themeColor；idPrefix 默认为平台名小写（如 FaceBook → facebook） */
  const PLATFORM_UI_DEFAULTS = {
    FaceBook: { themeColor: '#1877f2' },
    Instagram: { themeColor: '#e1306c' },
    X: { themeColor: '#000000' },
    Telegram: { themeColor: '#3390ec' },
    TelegramK: { themeColor: '#3390ec' },
    Browser: { themeColor: '#5b6ef5' },
    WhatsApp: { themeColor: '#25D366' },
    Messenger: { themeColor: '#0084ff' },
    Line: { themeColor: '#06c755' },
  };

  const sanitizeIdPrefix = (raw) =>
    String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '') || 'common';

  const resolvePlatformUiSkin = (config) => {
    const platform = String(config?.platform || '').trim();
    const key = platform && PLATFORM_UI_DEFAULTS[platform] ? platform : '';
    const defaults = key ? PLATFORM_UI_DEFAULTS[key] : { themeColor: '#1877f2' };
    const idPrefixFromPlatform = platform ? sanitizeIdPrefix(platform) : 'common';
    const idPrefix = config?.idPrefix != null && String(config.idPrefix).trim() !== ''
      ? sanitizeIdPrefix(config.idPrefix)
      : idPrefixFromPlatform;
    const themeColor = String(config?.themeColor || defaults.themeColor || '#1877f2').trim();
    return { platform: platform || 'unknown', idPrefix, themeColor };
  };

  const isTranslateUiDebugEnabled = () => {
    try {
      return window.localStorage?.getItem('chat365_translate_ui_debug') === '1';
    } catch (_) {
      return false;
    }
  };

  if (typeof window.createChat365TranslateSendUi === 'function') {
    return;
  }

  const FY_GEAR_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.14 12.94c.04-.31.06-.63.06-.94 0-.31-.02-.63-.06-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.483.483 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87a.488.488 0 0 0 .12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>';

  const DEFAULT_RETRY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 8l6 6"></path>
      <path d="M4 14l6-6 2-3"></path>
      <path d="M2 5h12"></path>
      <path d="M7 2h1"></path>
      <path d="M22 22l-5-10-5 10"></path>
      <path d="M14 18h6"></path>
    </svg>`;

  const escapeTranslateHtml = (raw) =>
    String(raw ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  /**
   * @param {object} config
   * @param {string} config.platform 平台名（FaceBook / X / Telegram 等），用于调试日志与默认皮肤
   * @param {string} [config.idPrefix] 面板 DOM id 前缀；未传则使用 platform 名称小写（如 FaceBook → facebook）
   * @param {string} [config.themeColor] 主色；未传则按 platform 默认
   * @param {Array<{value:number,label:string}>} [config.fyOptions] 未传则用 window.Chat365FyOptions
   * @param {() => number} config.getCurrentFyType
   * @param {(value:number) => void} config.setFyType 仅更新平台侧当前 fyType（内存赋值）
   * @param {(value:number) => void} config.switchFyTypeForDoSomething 用户切换模式后由平台处理（更新当前模式、刷新配置、持久化等）
   * @param {() => HTMLElement|null} config.getThreadComposer 模式切换条定位锚点
   * @param {number} [config.typeSelectorBottomOffset] 切换器 bottom 额外偏移（px，正值上移）
   * @param {number} [config.typeSelectorLeftOffset] 切换器 left 额外偏移（px，负值左移）
   * @param {() => HTMLElement|null} [config.getComposerElement]
   * @param {() => void} [config.focusComposerCaretEnd]
   * @param {(nextValue:number) => Promise<number>|number} [config.onBeforeFyTypeChange] 权限校验，可改返回值
   * @param {(value:number) => void} [config.onFyTypeChanged]
   * @param {(mode:number) => void} [config.onGearClick]
   * @param {() => void} [config.onUpdateFyTypeUiExtra] 如修改输入框旁提示文案
   * @param {() => void} [config.hideLoadingOverlay]
   * @param {() => boolean} [config.getAiPolishShowZh]
   * @param {(v:boolean) => void} [config.setAiPolishShowZh]
   * @param {(index:number) => Promise<void>} [config.fetchAiPolishZhOne]
   * @param {() => Promise<void>} [config.syncAiPolishZhLines]
   * @param {() => void} [config.onTranslatePanelsLayoutChange] 翻译预览/润色面板布局变化（如消息列表底留白）
   * @param {() => void} [config.onAiPolishPanelLayoutChange] 同 onTranslatePanelsLayoutChange（兼容旧平台，与前者一并触发）
   * @param {() => Promise<void>|void} [config.onNormalPreviewSendClick] 预览弹窗右侧按钮回调（通常等价双按 Enter）
   * @param {string|(() => string)} [config.onNormalPreviewSendLabel] 预览弹窗右侧按钮文案（返回空串则隐藏按钮）
   * @param {string|(() => string)} [config.onAiPolishSendLabel] AI 润色项按钮文案（默认「发送」）
   * @param {string} [config.retryBtnClass]
   * @param {string} [config.retryBtnSvg]
   * @param {(panelEl:HTMLElement, composerEl:HTMLElement|null) => boolean} [config.placePanelNearComposer]
   *   平台自定义「预览/润色浮层」定位（可选，不传则始终走默认逻辑，不影响其他平台）。
   *   - panelEl：普通预览或 AI 润色面板根节点
   *   - composerEl：当前输入框元素（由平台 getComposerElement 提供）
   *   - 返回 true：表示本函数已设置 panelEl 的 position/left/width/bottom，跳过默认定位
   *   - 返回 false：未处理或当前场景不适用，继续用默认「贴在主输入框上方」算法
   *   示例：Telegram 附件弹窗发图时，caption 不在主输入框，需按弹窗内输入区单独定位（见 Telegram_2_MsgSendTranslate.placeAttachmentModalTranslatePanel）
   */
  window.createChat365TranslateSendUi = function createChat365TranslateSendUi(config) {
    const { platform, idPrefix, themeColor } = resolvePlatformUiSkin(config || {});
    const uiLog = (...args) => {
      if (!isTranslateUiDebugEnabled()) return;
      console.log(`[Chat365][${platform}][translate-ui]`, ...args);
    };
    uiLog('create instance', { idPrefix, themeColor });

    const FY_OPTIONS =
      Array.isArray(config?.fyOptions) && config.fyOptions.length
        ? config.fyOptions
        : window.Chat365FyOptions;
    const getCurrentFyType = typeof config?.getCurrentFyType === 'function' ? config.getCurrentFyType : () => FT.NONE_CHECK_CN;
    const setFyTypeFromPlatform = typeof config?.setFyType === 'function' ? config.setFyType : () => {};
    const switchFyTypeForDoSomething = typeof config?.switchFyTypeForDoSomething === 'function' ? config.switchFyTypeForDoSomething : () => {};
    const getThreadComposer = config.getThreadComposer;
    const typeSelectorBottomOffset = Number(config?.typeSelectorBottomOffset) || 0;
    const typeSelectorLeftOffset = Number(config?.typeSelectorLeftOffset) || 0;
    const getComposerElement =
      typeof config?.getComposerElement === 'function' ? config.getComposerElement : () => null;
    const focusComposerCaretEnd =
      typeof config?.focusComposerCaretEnd === 'function' ? config.focusComposerCaretEnd : () => {};
    const onBeforeFyTypeChange =
      typeof config?.onBeforeFyTypeChange === 'function' ? config.onBeforeFyTypeChange : async (v) => v;
    const onFyTypeChanged = typeof config?.onFyTypeChanged === 'function' ? config.onFyTypeChanged : () => {};
    const onGearClick = typeof config?.onGearClick === 'function' ? config.onGearClick : () => {};
    const onUpdateFyTypeUiExtra =
      typeof config?.onUpdateFyTypeUiExtra === 'function' ? config.onUpdateFyTypeUiExtra : () => {};
    const hideLoadingOverlay =
      typeof config?.hideLoadingOverlay === 'function' ? config.hideLoadingOverlay : () => {};
    const getAiPolishShowZh =
      typeof config?.getAiPolishShowZh === 'function' ? config.getAiPolishShowZh : () => false;
    const setAiPolishShowZh =
      typeof config?.setAiPolishShowZh === 'function' ? config.setAiPolishShowZh : () => {};
    const fetchAiPolishZhOne =
      typeof config?.fetchAiPolishZhOne === 'function' ? config.fetchAiPolishZhOne : async () => {};
    const syncAiPolishZhLines =
      typeof config?.syncAiPolishZhLines === 'function' ? config.syncAiPolishZhLines : async () => {};
    const onTranslatePanelsLayoutChange =
      typeof config?.onTranslatePanelsLayoutChange === 'function'
        ? config.onTranslatePanelsLayoutChange
        : () => {};
    const onAiPolishPanelLayoutChange =
      typeof config?.onAiPolishPanelLayoutChange === 'function' ? config.onAiPolishPanelLayoutChange : () => {};
    const onNormalPreviewSendClick =
      typeof config?.onNormalPreviewSendClick === 'function' ? config.onNormalPreviewSendClick : null;
    const resolveNormalPreviewSendLabel = () => {
      try {
        const raw =
          typeof config?.onNormalPreviewSendLabel === 'function'
            ? config.onNormalPreviewSendLabel()
            : config?.onNormalPreviewSendLabel;
        if (raw == null) return '发送';
        return String(raw).trim();
      } catch (_) {
        return '发送';
      }
    };
    const resolveAiPolishSendLabel = () => {
      try {
        const raw =
          typeof config?.onAiPolishSendLabel === 'function'
            ? config.onAiPolishSendLabel()
            : config?.onAiPolishSendLabel;
        return String(raw || '发送').trim() || '发送';
      } catch (_) {
        return '发送';
      }
    };
    const retryBtnClass = config?.retryBtnClass || '__chat365_translate_retry_btn__';
    const retryBtnSvg = config?.retryBtnSvg || DEFAULT_RETRY_SVG;
    /** 各平台可选的浮层定位钩子；未传时为 null，仅影响本 createChat365TranslateSendUi 实例 */
    const placePanelNearComposerOverride =
      typeof config?.placePanelNearComposer === 'function' ? config.placePanelNearComposer : null;

    const normalTranslatePanelId = `__chat365_${idPrefix}_normal_translate__`;
    const aiPolishTranslatePanelId = `__chat365_${idPrefix}_ai_polish_translate__`;
    const panelBaseStyle =
      'position:fixed;bottom:80px;left:12px;width:min(390px,calc(100vw - 55px));max-height:min(70vh,680px);background:rgba(255,255,255,.98);backdrop-filter:blur(15px);color:#1c1e21;padding:10px 10px 12px;font-size:14px;border:1px solid rgba(0,0,0,.08);border-bottom:none;border-radius:12px 12px 0 0;z-index:2147483001;box-shadow:0 -4px 15px rgba(0,0,0,.06);display:none;word-break:break-word;';

    let typeSelectorRoot = null;
    let typeSelectorMenu = null;
    let typeSelectorLabel = null;
    let typeSelectorZIndex = null;
    let _typeSelectorBound = false;
    let _typeSelectorRepositionTimer = null;
    let normalTranslateNode = null;
    let normalTranslateSource = '';
    let normalTranslateTranslation = '';
    let normalTranslateCurrentText = '';
    let aiPolishTranslateNode = null;
    let aiPolishOptions = [];
    let aiPolishSelectedIndex = 0;
    let aiPolishTranslateSource = '';
    let _translatePanelsPosBound = false;
    let _translateDialogsUrlHookBound = false;
    let aiPolishZhLineState = [];
    let aiPolishRowSelectTimer = null;
    let isAiPolishSendingFlag = false;
    let aiPolishSendWatchdog = null;

    const closeTypeSelectorMenu = () => {
      if (!typeSelectorMenu) return;
      typeSelectorMenu.style.opacity = '0';
      typeSelectorMenu.style.pointerEvents = 'none';
      typeSelectorMenu.style.transform = 'translateY(6px) scale(0.98)';
    };

    const openTypeSelectorMenu = () => {
      if (!typeSelectorMenu) return;
      hideNormalAndAiPolishTranslate();
      typeSelectorMenu.style.opacity = '1';
      typeSelectorMenu.style.pointerEvents = 'auto';
      typeSelectorMenu.style.transform = 'translateY(0) scale(1)';
    };

    const updateTypeSelector = () => {
      if (!typeSelectorLabel || !typeSelectorMenu) return;
      const current = getCurrentFyType();
      const selected = FY_OPTIONS.find((o) => o.value === current) || FY_OPTIONS[1];
      typeSelectorLabel.textContent = selected.label;
      typeSelectorMenu.querySelectorAll('[data-fy-option]').forEach((node) => {
        const active = Number(node.getAttribute('data-value')) === current;
        node.style.background = active ? `rgba(24, 119, 242, 0.1)` : 'transparent';
        node.style.color = active ? themeColor : '#1c1e21';
        node.style.fontWeight = active ? '600' : '500';
      });
      onUpdateFyTypeUiExtra();
    };

    /**
     * @param {number|string|null|undefined} [zIndex]
     * 有值时写入 typeSelectorZIndex；忽略 Event（误作 resize/scroll 监听器时传入）
     */
    const positionTypeSelector = (zIndex) => {
      const isEventArg = typeof Event !== 'undefined' && zIndex instanceof Event;
      if (zIndex !== undefined && zIndex !== null && !isEventArg) {
        typeSelectorZIndex = String(zIndex);
      }
      if (!typeSelectorRoot) return;
      const anchor = getThreadComposer?.();
      if (!anchor || !document.contains(anchor)) {
        typeSelectorRoot.style.display = 'none';
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const width = 105;
      const left = Math.max(12, Math.min(rect.left + typeSelectorLeftOffset, window.innerWidth - width - 12));
      const bottom = Math.max(10, window.innerHeight - rect.top + typeSelectorBottomOffset);
      typeSelectorRoot.style.display = 'block';
      typeSelectorRoot.style.position = 'fixed';
      typeSelectorRoot.style.left = `${left + 5}px`;
      typeSelectorRoot.style.width = `${width}px`;
      typeSelectorRoot.style.bottom = `${bottom}px`;
      typeSelectorRoot.style.zIndex = typeSelectorZIndex ?? '2147483200';
    };

    /** 将预览/润色面板贴在输入框附近；有平台钩子且返回 true 时不再执行下方默认定位 */
    const placePanelNearComposer = (panelEl, composerEl) => {
      if (!panelEl || !composerEl) return;
      if (placePanelNearComposerOverride?.(panelEl, composerEl)) return;
      // 默认：按主输入框 getBoundingClientRect，fixed 定位于输入框正上方
      const rect = composerEl.getBoundingClientRect();
      const width = Math.max(280, Math.min(rect.width - 39, window.innerWidth));
      const fyRight =
        typeSelectorRoot && typeSelectorRoot.style.display !== 'none'
          ? typeSelectorRoot.getBoundingClientRect().right + 5
          : 12;
      const left = Math.max(fyRight, Math.min(rect.left, window.innerWidth - width - 12));
      const bottom = Math.max(10, window.innerHeight - rect.top + 10);
      panelEl.style.position = 'fixed';
      panelEl.style.left = `${left}px`;
      panelEl.style.width = `${width}px`;
      panelEl.style.bottom = `${bottom}px`;
    };

    const placeNormalTranslateNearComposer = (composerEl) => placePanelNearComposer(normalTranslateNode, composerEl);
    const placeAiPolishNearComposer = (composerEl) => placePanelNearComposer(aiPolishTranslateNode, composerEl);

    const ensurePanelHost = () => {
      if (normalTranslateNode && normalTranslateNode.parentElement !== document.body) {
        document.body.appendChild(normalTranslateNode);
      }
      if (aiPolishTranslateNode && aiPolishTranslateNode.parentElement !== document.body) {
        document.body.appendChild(aiPolishTranslateNode);
      }
      return document.body;
    };

    const bindPanelDragHandle = (panelEl, handleSelector) => {
      if (!panelEl) return;
      const dragHandle = panelEl.querySelector(handleSelector);
      if (!dragHandle) return;
      dragHandle.onmousedown = (ev) => {
        if (ev.button !== 0 || !panelEl) return;
        ev.preventDefault();
        const rect = panelEl.getBoundingClientRect();
        const startX = ev.clientX;
        const startY = ev.clientY;
        const startLeft = rect.left;
        const startBottom = window.innerHeight - rect.bottom;
        const onMove = (e) => {
          const dx = e.clientX - startX;
          const dy = e.clientY - startY;
          let nextLeft = startLeft + dx;
          let nextBottom = startBottom - dy;
          const w = panelEl.offsetWidth;
          const h = panelEl.offsetHeight;
          nextLeft = Math.max(4, Math.min(nextLeft, window.innerWidth - w - 4));
          nextBottom = Math.max(10, Math.min(nextBottom, window.innerHeight - h - 10));
          panelEl.style.left = `${nextLeft}px`;
          panelEl.style.bottom = `${nextBottom}px`;
          panelEl.style.right = 'auto';
          panelEl.style.top = 'auto';
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          if (panelEl === aiPolishTranslateNode || panelEl === normalTranslateNode) scheduleTranslatePanelsLayoutSync();
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      };
    };

    const bindTranslatePanelsResizeScroll = () => {
      if (_translatePanelsPosBound) return;
      _translatePanelsPosBound = true;
      const reposition = () => {
        const composer = getComposerElement();
        placeNormalTranslateNearComposer(composer);
        placeAiPolishNearComposer(composer);
        scheduleTranslatePanelsLayoutSync();
      };
      window.addEventListener('resize', reposition, { passive: true });
      window.addEventListener('scroll', reposition, { passive: true });
    };

    // --- normalTranslate：普通翻译(预览) 浮层 ---
    const showNormalTranslateDialog = (text, composerEl, options = {}) => {
      const resolvedComposer = composerEl || getComposerElement();
      const compareLabel = String(options?.compareLabel || 'DeepL回译').trim();
      const compareText = String(options?.compareText || '').trim();
      const host = ensurePanelHost();
      if (!host) return;
      if (!normalTranslateNode) {
        normalTranslateNode = document.createElement('div');
        normalTranslateNode.id = normalTranslatePanelId;
        normalTranslateNode.style.cssText = panelBaseStyle;
        host.appendChild(normalTranslateNode);
        bindTranslatePanelsResizeScroll();
      }
      if (!text) {
        normalTranslateNode.style.display = 'none';
        normalTranslateNode.innerHTML = '';
        scheduleTranslatePanelsLayoutSync();
        return;
      }
      uiLog('showNormalTranslateDialog', { len: String(text).length });
      placeNormalTranslateNearComposer(resolvedComposer || getComposerElement());
      const safeText = escapeTranslateHtml(text);
      const previewSendLabel = resolveNormalPreviewSendLabel();
      const previewSendBtnHtml = onNormalPreviewSendClick && previewSendLabel
        ? `<button type="button" data-preview-send style="border:none;background:transparent;color:${themeColor};cursor:pointer;font-size:12px;font-weight:600;padding:0 2px;">${escapeTranslateHtml(previewSendLabel)}</button>`
        : '';
      const compareHtml = compareText
        ? `<div data-preview-compare style="margin-top:8px;border:1px solid rgba(37,211,102,.45);background:rgba(37,211,102,.09);border-radius:10px;padding:8px 10px;"><div style="font-size:12px;font-weight:700;color:${themeColor};margin-bottom:4px;">${escapeTranslateHtml(compareLabel)}</div><div style="color:#1c1e21;line-height:1.45;font-size:13px;font-weight:500;min-height:18px;word-break:break-word;">${escapeTranslateHtml(compareText)}</div></div>`
        : '';
      normalTranslateNode.innerHTML = `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;"><span style="flex-shrink:1;min-width:0;display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;"><span style="font-size:12px;font-weight:700;color:${themeColor};">谷歌翻译</span><span style="font-size:10px;color:#65676b;font-weight:400;line-height:1.2;margin-left:5px;">双击修改；双按Enter发送</span></span><div data-preview-drag-handle tabindex="-1" style="flex:1;min-height:26px;align-self:stretch;cursor:move;user-select:none;-webkit-user-select:none;border-radius:4px;" title="拖动面板"></div><div style="display:flex;align-items:center;gap:8px;flex-shrink:0;"><button type="button" data-preview-edit style="border:none;background:transparent;color:${themeColor};cursor:pointer;font-size:12px;font-weight:600;padding:0;">编辑</button>${previewSendBtnHtml}<button type="button" data-preview-close style="border:none;background:transparent;color:#65676b;cursor:pointer;font-size:16px;line-height:16px;padding:0 2px;">×</button></div></div><div style="border:1px solid rgba(24,119,242,.45);background:rgba(24,119,242,.1);border-radius:10px;padding:9px 10px;"><div data-preview-text style="color:#1c1e21;line-height:1.45;font-size:13px;font-weight:500;cursor:pointer;min-height:20px;word-break:break-word;" title="双击进行修改">${safeText}</div></div>${compareHtml}`;
      normalTranslateNode.style.display = 'block';
      scheduleTranslatePanelsLayoutSync();
      const textEl = normalTranslateNode.querySelector('[data-preview-text]');
      const editBtn = normalTranslateNode.querySelector('[data-preview-edit]');
      const sendBtn = normalTranslateNode.querySelector('[data-preview-send]');
      const closeBtn = normalTranslateNode.querySelector('[data-preview-close]');
      if (closeBtn) {
        closeBtn.onclick = (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          resetNormalTranslate();
        };
      }
      bindPanelDragHandle(normalTranslateNode, '[data-preview-drag-handle]');
      if (!textEl) return;
      const startEdit = () => {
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
          normalTranslateCurrentText = (textEl.innerText || '').trim();
          const refocusComposer = blurFromEnter;
          blurFromEnter = false;
          if (refocusComposer) {
            requestAnimationFrame(() => {
              try {
                focusComposerCaretEnd();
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
      if (editBtn) {
        editBtn.onclick = (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          startEdit();
        };
      }
      if (sendBtn) {
        sendBtn.onclick = async (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          if (typeof onNormalPreviewSendClick === 'function') {
            await onNormalPreviewSendClick();
          }
        };
      }
    };

    const resetNormalTranslate = () => {
      normalTranslateSource = '';
      normalTranslateTranslation = '';
      normalTranslateCurrentText = '';
      showNormalTranslateDialog(null);
    };

    const hideAiPolishTranslateDialog = () => {
      if (!aiPolishTranslateNode) return;
      aiPolishTranslateNode.style.display = 'none';
      aiPolishTranslateNode.innerHTML = '';
      aiPolishOptions = [];
      aiPolishSelectedIndex = 0;
      aiPolishTranslateSource = '';
      aiPolishZhLineState = [];
      if (aiPolishRowSelectTimer) {
        clearTimeout(aiPolishRowSelectTimer);
        aiPolishRowSelectTimer = null;
      }
      scheduleTranslatePanelsLayoutSync();
    };

    const hideNormalAndAiPolishTranslate = () => {
      try {
        hideLoadingOverlay();
        resetNormalTranslate();
        hideAiPolishTranslateDialog();
        isAiPolishSendingFlag = false;
        if (aiPolishSendWatchdog) {
          clearTimeout(aiPolishSendWatchdog);
          aiPolishSendWatchdog = null;
        }
        scheduleTranslatePanelsLayoutSync();
      } catch (_) {}
    };

    const hideTranslateDialogsOnRouteChange = () => hideNormalAndAiPolishTranslate();

    const bindTranslateDialogsOnRouteChange = () => {
      if (_translateDialogsUrlHookBound) return;
      _translateDialogsUrlHookBound = true;
      window.addEventListener('popstate', hideTranslateDialogsOnRouteChange, { passive: true });
      const scheduleHide = () => setTimeout(hideTranslateDialogsOnRouteChange, 0);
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

    const syncAiPolishOptionsFromDom = () => {
      if (!aiPolishTranslateNode || aiPolishTranslateNode.style.display === 'none') return;
      aiPolishTranslateNode.querySelectorAll('[data-ai-main-text]').forEach((el) => {
        const idx = Number(el.getAttribute('data-ai-main-text'));
        if (!Number.isFinite(idx) || idx < 0 || idx >= aiPolishOptions.length) return;
        const next = (el.innerText || '').trim();
        if (next) aiPolishOptions[idx] = next;
      });
    };

    const escapeHtmlForZhLine = (s) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/"/g, '&quot;');

    const buildZhRowInnerHtml = (index) => {
      const st = aiPolishZhLineState[index];
      if (!st || st.status === 'loading') {
        return `<span style="color:#65676b;">翻译中…</span>`;
      }
      if (st.status === 'ok') {
        return `<span style="color:#1c1e21;">${escapeHtmlForZhLine(st.text)}</span>`;
      }
      const reason = escapeHtmlForZhLine(st.msg || '翻译失败');
      return `<button type="button" data-ai-zh-retry="${index}" class="${retryBtnClass}" title="${reason}，点击重试" aria-label="重试翻译" style="border:none;outline:none;cursor:pointer;line-height:0;border-radius:8px;padding:5px;width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;background:#25D366;color:#ffffff;">${retryBtnSvg}</button><span style="font-size:11px;color:#e41e3f;margin-left:6px;">${reason}</span>`;
    };

    const buildZhRowHtml = (index) => {
      if (!getAiPolishShowZh()) return '';
      return `<div data-ai-zh-row="${index}" style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(0,0,0,.06);font-size:12px;line-height:1.45;display:flex;align-items:center;flex-wrap:wrap;">${buildZhRowInnerHtml(index)}</div>`;
    };

    const bindAiPolishZhRetryHandlers = () => {
      if (!aiPolishTranslateNode) return;
      aiPolishTranslateNode.querySelectorAll('[data-ai-zh-retry]').forEach((btn) => {
        btn.onclick = async (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          const idx = Number(btn.getAttribute('data-ai-zh-retry'));
          if (!Number.isFinite(idx)) return;
          aiPolishZhLineState[idx] = { status: 'loading' };
          updateAiPolishZhRow(idx);
          await fetchAiPolishZhOne(idx);
        };
      });
    };

    const updateAiPolishZhRow = (index) => {
      if (!aiPolishTranslateNode || !getAiPolishShowZh()) return;
      const row = aiPolishTranslateNode.querySelector(`[data-ai-zh-row="${index}"]`);
      if (!row) return;
      row.innerHTML = buildZhRowInnerHtml(index);
      bindAiPolishZhRetryHandlers();
    };

    const scheduleTranslatePanelsLayoutSync = () => {
      const run = () => {
        onTranslatePanelsLayoutChange();
        onAiPolishPanelLayoutChange();
      };
      requestAnimationFrame(() => requestAnimationFrame(run));
      window.setTimeout(run, 60);
      window.setTimeout(run, 280);
      window.setTimeout(run, 600);
    };
    const scheduleAiPanelLayoutSync = scheduleTranslatePanelsLayoutSync;

    const bindAiPolishMainTextHandlers = () => {
      if (!aiPolishTranslateNode) return;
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
          if (next) aiPolishOptions[optionIndex] = next;
          const refocusComposer = blurFromEnter;
          blurFromEnter = false;
          if (getAiPolishShowZh() && next) {
            aiPolishZhLineState[optionIndex] = { status: 'loading' };
            updateAiPolishZhRow(optionIndex);
            void fetchAiPolishZhOne(optionIndex);
          }
          if (refocusComposer) {
            requestAnimationFrame(() => {
              try {
                focusComposerCaretEnd();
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
      aiPolishTranslateNode.querySelectorAll('[data-ai-main-text]').forEach((textEl) => {
        const idx = Number(textEl.getAttribute('data-ai-main-text'));
        if (!Number.isFinite(idx)) return;
        textEl.ondblclick = (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          if (aiPolishRowSelectTimer) {
            clearTimeout(aiPolishRowSelectTimer);
            aiPolishRowSelectTimer = null;
          }
          syncAiPolishOptionsFromDom();
          const needRerender = aiPolishSelectedIndex !== idx;
          aiPolishSelectedIndex = idx;
          if (needRerender) {
            renderAiPolishItems();
            const row = aiPolishTranslateNode?.querySelector(`[data-ai-item="${idx}"]`);
            const fresh = row?.querySelector(`[data-ai-main-text="${idx}"]`);
            if (fresh) attachEditToMainText(fresh, idx);
            return;
          }
          attachEditToMainText(textEl, idx);
        };
      });
    };

    const renderAiPolishItems = () => {
      if (!aiPolishTranslateNode) return;
      if (aiPolishRowSelectTimer) {
        clearTimeout(aiPolishRowSelectTimer);
        aiPolishRowSelectTimer = null;
      }
      syncAiPolishOptionsFromDom();
      const zhOn = getAiPolishShowZh();
      const toggleTrackBg = zhOn ? themeColor : '#ccc';
      const toggleKnobX = zhOn ? 'translateX(16px)' : 'translateX(0)';
      const aiSendLabel = escapeTranslateHtml(resolveAiPolishSendLabel());
      const list = aiPolishOptions
        .map((text, index) => {
          const active = index === aiPolishSelectedIndex;
          const title = index === aiPolishOptions.length - 1 ? '默认' : `建议${index + 1}`;
          const safeMain = escapeTranslateHtml(text);
          return `<div data-ai-item="${index}" style="display:flex;flex-direction:row;align-items:center;gap:10px;border:1px solid ${active ? 'rgba(24,119,242,.45)' : 'rgba(0,0,0,.08)'};background:${active ? 'rgba(24,119,242,.1)' : '#fff'};color:#1c1e21;border-radius:10px;padding:8px 9px;line-height:1.45;cursor:pointer;transition:all .14s ease;"><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;"><div style="font-size:11px;color:${active ? themeColor : '#65676b'};font-weight:600;">${title}</div><div data-ai-main-text="${index}" style="font-size:13px;word-break:break-word;cursor:pointer;min-height:20px;color:#1c1e21;line-height:1.45;font-weight:500;" title="双击修改译文">${safeMain}</div>${buildZhRowHtml(index)}</div><button type="button" data-ai-send="${index}" style="flex-shrink:0;align-self:center;display:inline-flex;align-items:center;justify-content:center;min-height:36px;max-height:45px;padding:6px 14px;border:1px solid rgba(24,119,242,.4);background:${active ? themeColor : '#fff'};color:${active ? '#fff' : themeColor};border-radius:8px;font-size:12px;font-weight:600;line-height:1.2;cursor:pointer;white-space:nowrap;box-sizing:border-box;">${aiSendLabel}</button></div>`;
        })
        .join('');
      aiPolishTranslateNode.innerHTML = `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;"><span style="flex-shrink:1;min-width:0;display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;"><span style="font-size:12px;font-weight:700;color:${themeColor};">AI翻译润色</span><span style="font-size:10px;color:#65676b;font-weight:400;line-height:1.2;">双击修改译文；双按Enter发送</span></span><div data-ai-drag-handle tabindex="-1" style="flex:1;min-height:26px;align-self:stretch;cursor:move;user-select:none;-webkit-user-select:none;border-radius:4px;" title="拖动面板"></div><div style="display:flex;align-items:center;gap:20px;flex-shrink:0;"><button type="button" data-ai-zh-toggle aria-pressed="${zhOn}" style="display:flex;align-items:center;gap:8px;border:none;background:transparent;cursor:pointer;padding:0;"><span style="font-size:11px;color:#65676b;white-space:nowrap;">显示中文</span><span aria-hidden="true" style="width:36px;height:20px;border-radius:10px;background:${toggleTrackBg};position:relative;transition:background .2s;"><span style="position:absolute;left:2px;top:2px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .2s;transform:${toggleKnobX};box-shadow:0 1px 2px rgba(0,0,0,.2);"></span></span></button><button type="button" data-ai-close style="border:none;background:transparent;color:#65676b;cursor:pointer;font-size:16px;line-height:16px;padding:0 2px;">×</button></div></div><div style="display:flex;flex-direction:column;gap:8px;max-height:min(58vh,460px);overflow:auto;">${list}</div>`;
      aiPolishTranslateNode.querySelectorAll('[data-ai-item]').forEach((item) => {
        item.onclick = (ev) => {
          if (ev.target.closest('[data-ai-zh-retry]')) return;
          if (ev.target.closest('[data-ai-send]')) return;
          const idx = Number(item.getAttribute('data-ai-item'));
          if (!Number.isFinite(idx)) return;
          const mainHit = ev.target.closest('[data-ai-main-text]');
          if (mainHit && !mainHit.isContentEditable) {
            if (aiPolishRowSelectTimer) clearTimeout(aiPolishRowSelectTimer);
            aiPolishRowSelectTimer = window.setTimeout(() => {
              aiPolishRowSelectTimer = null;
              const row = aiPolishTranslateNode?.querySelector(`[data-ai-item="${idx}"]`);
              const main = row?.querySelector(`[data-ai-main-text="${idx}"]`);
              if (main?.isContentEditable) return;
              syncAiPolishOptionsFromDom();
              aiPolishSelectedIndex = idx;
              renderAiPolishItems();
            }, 320);
            return;
          }
          if (mainHit?.isContentEditable) return;
          syncAiPolishOptionsFromDom();
          aiPolishSelectedIndex = idx;
          renderAiPolishItems();
        };
      });
      aiPolishTranslateNode.querySelectorAll('[data-ai-send]').forEach((btn) => {
        btn.onclick = async (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          const idx = Number(btn.getAttribute('data-ai-send'));
          if (typeof config.onAiPolishSendClick === 'function') {
            await config.onAiPolishSendClick(idx);
          }
        };
      });
      const zhToggle = aiPolishTranslateNode.querySelector('[data-ai-zh-toggle]');
      if (zhToggle) {
        zhToggle.onclick = async (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          const next = !getAiPolishShowZh();
          setAiPolishShowZh(next);
          if (!next) {
            aiPolishZhLineState = [];
          } else {
            aiPolishZhLineState = aiPolishOptions.map(() => ({ status: 'loading' }));
          }
          renderAiPolishItems();
          if (next) void syncAiPolishZhLines().then(() => scheduleAiPanelLayoutSync());
          else scheduleAiPanelLayoutSync();
        };
      }
      bindAiPolishZhRetryHandlers();
      bindAiPolishMainTextHandlers();
      const closeBtn = aiPolishTranslateNode.querySelector('[data-ai-close]');
      if (closeBtn) {
        closeBtn.onclick = async (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          if (typeof config.onAiPolishCloseClick === 'function') {
            await config.onAiPolishCloseClick();
          } else {
            hideAiPolishTranslateDialog();
          }
        };
      }
      bindPanelDragHandle(aiPolishTranslateNode, '[data-ai-drag-handle]');
      if (aiPolishTranslateNode && aiPolishTranslateNode.style.display !== 'none') {
        scheduleAiPanelLayoutSync();
      }
    };

    // --- aiPolishTranslate：AI 翻译(润色) 推荐浮层 ---
    const showAiPolishTranslateDialog = (options = [], composerEl) => {
      if (!Array.isArray(options) || !options.length) {
        hideAiPolishTranslateDialog();
        return;
      }
      const host = ensurePanelHost();
      if (!host) return;
      if (!aiPolishTranslateNode) {
        aiPolishTranslateNode = document.createElement('div');
        aiPolishTranslateNode.id = aiPolishTranslatePanelId;
        aiPolishTranslateNode.style.cssText = panelBaseStyle.replace('word-break:break-word;', '');
        host.appendChild(aiPolishTranslateNode);
        bindTranslatePanelsResizeScroll();
      }
      if (aiPolishTranslateNode.parentElement !== host) host.appendChild(aiPolishTranslateNode);
      aiPolishOptions = options
        .filter((text) => typeof text === 'string' && text.trim())
        .map((text) => text.trim());
      aiPolishSelectedIndex = aiPolishOptions.length ? aiPolishOptions.length - 1 : 0;
      if (!aiPolishOptions.length) {
        hideAiPolishTranslateDialog();
        return;
      }
      if (getAiPolishShowZh()) {
        aiPolishZhLineState = aiPolishOptions.map(() => ({ status: 'loading' }));
      } else {
        aiPolishZhLineState = [];
      }
      renderAiPolishItems();
      aiPolishTranslateNode.style.display = 'block';
      uiLog('showAiPolishTranslateDialog', { count: aiPolishOptions.length });
      placeAiPolishNearComposer(composerEl || getComposerElement());
      if (getAiPolishShowZh()) {
        void syncAiPolishZhLines().then(() => scheduleAiPanelLayoutSync());
      } else {
        scheduleAiPanelLayoutSync();
      }
    };

    // --- typeSelector：翻译模式切换器 ---
    const showTypeSelector = () => {
      console.log(typeSelectorRoot);
      if (!typeSelectorRoot) {
        typeSelectorRoot = document.createElement('div');
        typeSelectorRoot.id = '__chat365_fy_setting__';
        typeSelectorRoot.style.cssText = 'display:none;font-family:Helvetica, Arial, sans-serif;user-select:none;';
        typeSelectorRoot.innerHTML = `<div id="fySettingBtn" style="display:flex;align-items:center;justify-content:center;gap:8px;background:rgba(255,255,255,.96);backdrop-filter:blur(14px);border:1px solid rgba(0,0,0,.1);border-radius:12px;padding:7px 10px;box-shadow:0 8px 24px rgba(0,0,0,.12);cursor:pointer;color:#1c1e21;"><div style="display:flex;align-items:center;justify-content:center;min-width:0;flex:1;"><span id="typeSelectorLabel" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center;max-width:100%;">翻译设置</span></div></div><div id="typeSelectorMenu" style="margin-bottom:4px;background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:12px;box-shadow:0 10px 28px rgba(0,0,0,.16);padding:6px;opacity:0;pointer-events:none;transform:translateY(6px) scale(.98);transform-origin:bottom left;transition:all .16s ease;position:absolute;left:0;bottom:100%;min-width:120px;width:max-content;max-width:min(320px,calc(100vw - 24px));">${FY_OPTIONS.map((opt) => {
          const hasGear = opt.value !== 0;
          const gearBtn = hasGear
            ? `<button type="button" data-fy-gear="${opt.value}" title="设置" aria-label="设置" style="flex-shrink:0;border:none;background:transparent;padding:4px;margin:0 -2px 0 2px;cursor:pointer;color:#65676b;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;line-height:0;">${FY_GEAR_SVG}</button>`
            : '';
          return `<div data-fy-option data-value="${opt.value}" style="display:flex;align-items:center;gap:2px;padding:8px 9px;border-radius:9px;cursor:pointer;font-size:12px;color:#1c1e21;"><span style="flex:1;min-width:0;white-space:nowrap">${opt.label}</span>${gearBtn}</div>`;
        }).join('')}</div>`;
        document.body.appendChild(typeSelectorRoot);
        typeSelectorMenu = typeSelectorRoot.querySelector('#typeSelectorMenu');
        typeSelectorLabel = typeSelectorRoot.querySelector('#typeSelectorLabel');
        typeSelectorRoot.addEventListener('click', (ev) => {
          if (ev.target.closest('[data-fy-gear]')) return;
          if (ev.target.closest('[data-fy-option]')) return;
          hideNormalAndAiPolishTranslate();
          ev.stopPropagation();
          if (typeSelectorMenu.style.pointerEvents === 'auto') closeTypeSelectorMenu();
          else openTypeSelectorMenu();
        });
        typeSelectorMenu.querySelectorAll('[data-fy-option]').forEach((node) => {
          node.onclick = async (ev) => {
            if (ev.target.closest('[data-fy-gear]')) return;
            ev.stopPropagation();
            let value = Number(node.getAttribute('data-value'));
            value = await onBeforeFyTypeChange(value);
            const prevFyType = getCurrentFyType();
            switchFyTypeForDoSomething(value);
            const isPreviewMode = (v) =>
              v === FT.NORMAL_PREVIEW || v === FT.NORMAL_GOOGLE_DEEPL_PREVIEW || v === FT.AI_PREVIEW;
            if (!isPreviewMode(value)) {
              resetNormalTranslate();
            } else if (isPreviewMode(prevFyType) && prevFyType !== value) {
              resetNormalTranslate();
            }
            if (value !== FT.AI_POLISH) hideAiPolishTranslateDialog();
            uiLog('fyType changed', value);
            onFyTypeChanged(value);
            updateTypeSelector();
            closeTypeSelectorMenu();
          };
        });
        typeSelectorMenu.querySelectorAll('[data-fy-gear]').forEach((gearBtn) => {
          gearBtn.onclick = (ev) => {
            ev.stopPropagation();
            ev.preventDefault();
            const mode = Number(gearBtn.getAttribute('data-fy-gear'));
            onGearClick(mode);
            closeTypeSelectorMenu();
          };
        });
      }
      updateTypeSelector();
      positionTypeSelector();
      if (_typeSelectorBound) return;
      _typeSelectorBound = true;
      document.addEventListener(
        'click',
        (e) => {
          if (typeSelectorRoot?.contains(e.target)) return;
          closeTypeSelectorMenu();
        },
        true
      );
      window.addEventListener('resize', () => positionTypeSelector(), { passive: true });
      window.addEventListener('scroll', () => positionTypeSelector(), { passive: true });
      const obs = new MutationObserver(() => positionTypeSelector());
      //childList: true	 子节点增删（例如切会话后标题内容换掉）
      //subtree: true	 子树里任意层级的变化都监听
      obs.observe(document.body, { childList: true, subtree: true });
      //setInterval(1200) 不是“只定义”，而是在首次 showTypeSelector() 成功走到绑定逻辑时就会执行并持续运行；目前代码里没有 clearInterval，所以会一直兜底 reposition。
      _typeSelectorRepositionTimer = window.setInterval(() => positionTypeSelector(), 1500);
    };

    const hasActiveAiPolishTranslateDialog = () =>
      !!(
        aiPolishTranslateNode &&
        aiPolishTranslateNode.style.display !== 'none' &&
        aiPolishOptions.length &&
        aiPolishOptions[aiPolishSelectedIndex]
      );

    const getSelectedAiPolishText = () => {
      syncAiPolishOptionsFromDom();
      return aiPolishOptions[aiPolishSelectedIndex] || '';
    };

    const setAiPolishSelectedIndex = (idx) => {
      if (Number.isFinite(Number(idx))) aiPolishSelectedIndex = Number(idx);
    };

    const setAiPolishSending = (v) => {
      isAiPolishSendingFlag = !!v;
    };

    const isAiPolishSending = () => isAiPolishSendingFlag;

    const setAiPolishSendWatchdog = (timerId) => {
      if (aiPolishSendWatchdog) clearTimeout(aiPolishSendWatchdog);
      aiPolishSendWatchdog = timerId;
    };

    const clearAiPolishSendWatchdog = () => {
      if (aiPolishSendWatchdog) {
        clearTimeout(aiPolishSendWatchdog);
        aiPolishSendWatchdog = null;
      }
    };

    const setNormalTranslateState = (source, translation, previewText) => {
      normalTranslateSource = source || '';
      normalTranslateTranslation = translation || '';
      normalTranslateCurrentText = previewText != null ? previewText : translation || '';
    };

    const setAiPolishTranslateSource = (source) => {
      aiPolishTranslateSource = source || '';
    };

    /** 设置默认翻译模式 UI：平台赋值 + 刷新模式切换器，无其它业务 */
    const setDefaultFyTypeUi = (fyType) => {
      const next = Number(fyType);
      if (!Number.isFinite(next)) return getCurrentFyType();
      setFyTypeFromPlatform(next);
      updateTypeSelector();
      return getCurrentFyType();
    };

    return {
      /** 创建时传入的平台名，便于平台脚本调试 */
      platform,
      idPrefix,
      themeColor,

      // ---------- typeSelector：翻译模式切换器 ----------
      /** 显示并绑定模式切换器（不翻译 / 普通 / AI 等） */
      showTypeSelector,
      /** 刷新切换器当前选中项文案与高亮 */
      updateTypeSelector,
      /** 设置默认翻译模式（仅赋值 + 刷新切换器 UI） */
      setDefaultFyTypeUi,
      /** 将切换器定位到输入框旁；可选 zIndex，会记住供后续无参重定位使用 */
      positionTypeSelector,
      closeTypeSelectorMenu,
      openTypeSelectorMenu,

      // ---------- normalTranslate：普通翻译(预览) 浮层；fyType=1 直发无此 UI ----------
      /** 显示普通翻译预览弹窗；传 null/空串则关闭 */
      showNormalTranslateDialog,
      /** 关闭预览并清空预览状态 */
      resetNormalTranslate,
      setNormalTranslateState,
      getNormalTranslateState: () => ({
        normalTranslateSource,
        normalTranslateTranslation,
        normalTranslateCurrentText,
      }),

      // ---------- aiPolishTranslate：AI 翻译(润色) 推荐浮层；fyType=5 aiTranslate 无 UI ----------
      /** 显示 AI 润色推荐弹窗（候选译文列表） */
      showAiPolishTranslateDialog,
      /** 关闭 AI 润色推荐弹窗并清空状态 */
      hideAiPolishTranslateDialog,
      /** 润色推荐弹窗是否处于打开且可选中状态 */
      hasActiveAiPolishTranslateDialog,
      syncAiPolishOptionsFromDom,
      getSelectedAiPolishText,
      setAiPolishSelectedIndex,
      setAiPolishTranslateSource,
      getAiPolishTranslateState: () => ({
        aiPolishTranslateSource,
        options: aiPolishOptions,
        selectedIndex: aiPolishSelectedIndex,
      }),
      getAiPolishTranslatePanelEl: () => aiPolishTranslateNode,
      isAiPolishTranslateVisible: () => !!(aiPolishTranslateNode && aiPolishTranslateNode.style.display !== 'none'),
      updateAiPolishZhRow,
      setAiPolishZhLineState: (index, state) => {
        aiPolishZhLineState[index] = state;
      },
      getAiPolishZhLineState: () => aiPolishZhLineState,

      // ---------- 发送过程辅助（润色面板点「发送」时防重入） ----------
      setAiPolishSending,
      isAiPolishSending,
      setAiPolishSendWatchdog,
      clearAiPolishSendWatchdog,

      // ---------- 通用：关闭浮层、路由变化时自动关闭 ----------
      /** 同时关闭 normalTranslate 预览与 aiPolishTranslate 润色浮层 */
      hideNormalAndAiPolishTranslate,
      /** SPA 路由变化时关闭上述浮层（popstate + pushState/replaceState） */
      bindTranslateDialogsOnRouteChange,
    };
  };
})();
