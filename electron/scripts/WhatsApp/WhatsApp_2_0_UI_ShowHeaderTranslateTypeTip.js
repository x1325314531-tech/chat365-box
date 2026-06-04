/**
 * WhatsApp 顶栏：只读展示收发语种（如「收:简体中文 - 发:英语」），数据来自 getTranslateConfigNew。
 * 挂载：copyable-area 内部，作为绝对定位的居中悬浮条。
 * 配置变更：依赖 translate-config-updated IPC 触发重新拉取渲染。
 * 布局联动：自动为消息面板 message-panel 增加上边距，避免遮挡最新消息。
 */
(() => {
  // 获取 WhatsApp 共享上下文（由 WhatsApp_0_Bootstrap.js 初始化）
  const ctx = window.__chat365_wa_ctx;
  // 守卫：ctx 不存在或已绑定则跳过，防止重复初始化
  if (!ctx?.ipc || window._state_wa_?.headerTransHintBound) return;
  (window._state_wa_ = window._state_wa_ || {}).headerTransHintBound = true;

  // ==================== DOM 相关常量 ====================
  const ROOT_ID = '__chat365_wa_header_trans_hint__';                   // 提示条 DOM 节点 ID
  const STYLE_ID = '__chat365_wa_header_trans_hint_style__';           // 样式表 DOM 节点 ID
  const ROOT_CLASS = '__chat365_wa_header_trans_hint__';               // 提示条 CSS 类名
  const MESSAGE_PANEL_SEL = '[data-testid="conversation-panel-messages"]'; // 消息面板选择器
  // 消息面板偏移量相关 data 属性（用于缓存原始样式值，支持恢复）
  const PANEL_OFFSET_ATTR = 'data-chat365-wa-header-trans-hint-offset';
  const PANEL_OFFSET_BASE_ATTR = 'data-chat365-wa-header-trans-hint-margin-base';
  const PANEL_OFFSET_BOTTOM_BASE_ATTR = 'data-chat365-wa-header-trans-hint-padding-bottom-base';
  const PANEL_INLINE_MARGIN_ATTR = 'data-chat365-wa-header-trans-hint-inline-margin-top';
  const PANEL_INLINE_PADDING_BOTTOM_ATTR = 'data-chat365-wa-header-trans-hint-inline-padding-bottom';
  const PANEL_INLINE_SCROLL_PAD_ATTR = 'data-chat365-wa-header-trans-hint-inline-scroll-padding-top';
  const PANEL_INLINE_SCROLL_PAD_BOTTOM_ATTR = 'data-chat365-wa-header-trans-hint-inline-scroll-padding-bottom';
  // 滚动容器偏移量相关 data 属性
  const SCROLL_OFFSET_ATTR = 'data-chat365-wa-header-trans-hint-scroll-offset';
  const SCROLL_INLINE_BOTTOM_ATTR = 'data-chat365-wa-header-trans-hint-inline-scroll-bottom';
  const SCROLL_INLINE_HEIGHT_ATTR = 'data-chat365-wa-header-trans-hint-inline-scroll-height';
  const SCROLL_INLINE_MAX_HEIGHT_ATTR = 'data-chat365-wa-header-trans-hint-inline-scroll-max-height';
  const SCROLL_INLINE_SCROLL_PAD_BOTTOM_ATTR = 'data-chat365-wa-header-trans-hint-inline-scroll-el-padding-bottom';
  const SPACER_HEIGHT_ATTR = 'data-chat365-wa-header-trans-hint-spacer-height';
  const PANEL_TOP_GAP = 6;   // 提示条与消息面板之间的上间距（px）
  const PANEL_BOTTOM_GAP = 8; // 消息面板底部额外留白（px）

  /** 语种码 → 中文简称（用于「收:xx」「发:xx」） */
  const SHORT_NAME_BY_CODE = {
    // 中文（最容易出错，已修正）
    'zh-tw': '繁体中文',
    'zh-hk': '繁体中文',
    'zh-cn': '简体中文',
    'zh': '简体中文',
    'zh-chs': '简体中文',
    'zh-cht': '繁体中文',
  
    // 越南语
    'vi-vn':'越南语',
    'vi': '越南语',
    'vie': '越南语',  
  
    // 乌克兰语
    'uk': '乌克兰语',
    'ukr': '乌克兰语',
  
    // 其他语言（标准双平台兼容）
    'tr': '土耳其语',
    'th': '泰语',
    'sv': '瑞典语',
    'ru': '俄语',
    'ro': '罗马尼亚语',
    'pt': '葡萄牙语',
    'pl': '波兰语',
    'nl': '荷兰语',
    'ms': '马来语',
    'ko': '韩语',
    'ja': '日语',
    'it': '意大利语',
    'id': '印尼语',
    'hu': '匈牙利语',
    'hi': '印地语',
    'he': '希伯来语',
    'fr': '法语',
    'fi': '芬兰语',
    'es': '西班牙语',
  
    // 英语（兼容各种变体）
    'en': '英语',
    'en-us': '英语',
    'en-gb': '英语',
    'en-ca': '英语',
    'en-au': '英语',
  
    'el': '希腊语',
    'de': '德语',
    'da': '丹麦语',
    'cs': '捷克语',
    'bg': '保加利亚语',
    'ar': '阿拉伯语',
  };

  // ==================== 模块内部状态变量 ====================
  let hintRoot = null;              // 提示条 DOM 节点引用（单例）
  let configCache = null;           // 翻译配置缓存对象
  let configCacheSessionKey = '';   // 缓存对应的 sessionKey，切换会话时用于判断缓存是否有效
  let renderTimer = 0;              // 防抖定时器 ID
  let paddedMessagePanel = null;    // 当前被增加了上边距的消息面板 DOM 引用
  let adjustedSpacer = null;        // 当前被调整了高度的 spacer DOM 引用
  let adjustedScrollEl = null;      // 当前被调整了布局的滚动容器 DOM 引用
  let appliedSpacerHeight = -1;     // 已应用的 spacer 高度（-1 表示未应用）
  let appliedScrollBottom = -1;     // 已应用的滚动容器 bottom 值（-1 表示未应用）
  let appliedScrollLayout = '';     // 已应用的滚动布局快照标识（用于去重）
  let labelSyncGen = 0;             // 标签同步代数（防止异步竞态，旧请求覆盖新结果）
  let receiveDisplay = '中文';       // 当前显示的接收目标语言中文名
  let sendDisplay = '英文';           // 当前显示的发送目标语言中文名

  /**
   * 将语种代码规范化为标准短码（如 zh-cn → zh，en-us → en）
   * @param {string} code - 原始语种代码
   * @param {string} fallback - 无法识别时的兜底值
   * @returns {string} 规范化后的语种短码
   */
  const normalizeLang = (code, fallback = '') => {
    if (code === undefined || code === null || String(code).trim() === '') return fallback;
    const n = String(code).toLowerCase();
    const map = { 'zh-cn': 'zh', 'zh-tw': 'zh', 'zh-hk': 'zh', 'en-us': 'en', 'en-gb': 'en' };
    return map[n] || n || fallback;
  };

  /**
   * 根据语种代码返回中文简称（如 zh → 简体中文，en → 英语）
   * @param {string} code - 语种代码
   * @returns {string} 中文简称，未知代码返回大写代码本身或"自动"
   */
  const shortNameForCode = (code) => {
    const c = normalizeLang(code, '');
    if (!c) return '自动';
    return SHORT_NAME_BY_CODE[c] || c.toUpperCase();
  };

  /**
   * 获取当前 WhatsApp 会话的翻译 sessionKey
   * 格式：whatsapp:本机号:对方号（由 ctx.buildWhatsAppTranslateSessionKey 生成）
   * @returns {string} sessionKey，失败返回空字符串
   */
  const sessionKey = () => {
    try {
      return typeof ctx.buildWhatsAppTranslateSessionKey === 'function'
        ? String(ctx.buildWhatsAppTranslateSessionKey() || '').trim()
        : '';
    } catch (_) {
      return '';
    }
  };

  /**
   * 从翻译配置对象中解析收发语种的中文显示名
   * 左（接收）：receiveSettings.rec_LanguageTarget，默认 zh
   * 右（发送）：sendSettings.send_languageTarget，默认 en
   * @param {object} cfg - getTranslateConfigNew 返回的配置对象
   * @returns {{ receiveDisplay: string, sendDisplay: string }}
   */
  const buildReceiveSendDisplays = (cfg) => {
    const rs = cfg?.receiveSettings || {};
    const ss = cfg?.sendSettings || {};
    const recT = normalizeLang(rs.rec_LanguageTarget, 'zh') || 'zh';
    const sendT = normalizeLang(ss.send_languageTarget, 'en') || 'en';
    const left = `${shortNameForCode(recT)}`;
    const right = `${shortNameForCode(sendT)}`;
    return { receiveDisplay: left, sendDisplay: right };
  };

  /**
   * 异步获取翻译配置（优先使用缓存，跨会话自动失效）
   * 支持两种获取路径：electronAPI.getTranslateConfigNew（直接调用）或 IPC invoke（通用路径）
   * @param {boolean} [force=false] - 是否强制刷新，忽略缓存
   * @returns {Promise<object|null>} 配置对象，失败或无数据返回 null
   */
  const fetchConfig = async (force = false) => {
    const sk = sessionKey();
    // 缓存命中：同一会话 + 非强制刷新 → 直接返回缓存
    if (!force && configCache && sk === configCacheSessionKey) return configCache;
    try {
      const platform = ctx.getPlatform();
      if (!platform) {
        configCache = null;
        configCacheSessionKey = '';
        return null;
      }
      const opts = {
        platform,
        ...(sk ? { sessionKey: sk } : {}),
      };
      // 优先使用 electronAPI 直接调用，失败则回退到 IPC invoke
      const get =
        typeof window.electronAPI?.getTranslateConfigNew === 'function'
          ? () => window.electronAPI.getTranslateConfigNew(opts)
          : () => ctx.invokeWithPlatform('controller.translateConfigCtr.getTranslateConfigNew', opts);
      const latest = await get();
      if (!latest || typeof latest !== 'object' || latest.success === false) {
        configCache = null;
        configCacheSessionKey = '';
        return null;
      }
      configCache = latest;
      configCacheSessionKey = sk;
      return configCache;
    } catch (_) {
      configCache = null;
      configCacheSessionKey = '';
      return null;
    }
  };

  /**
   * 同步收发语种标签到模块内部状态（receiveDisplay / sendDisplay）
   * 使用 labelSyncGen 代数机制：只应用最新一次调用的结果，丢弃过期的异步响应
   * @param {boolean} [force=false] - 是否强制重新拉取配置
   */
  const syncHeaderLabels = async (force = false) => {
    const gen = (labelSyncGen += 1);  // 递增代数，标记本次调用
    const cfg = await fetchConfig(force);
    if (gen !== labelSyncGen) return; // 代数不匹配：已有更新调用，丢弃本次结果
    const next = buildReceiveSendDisplays(cfg || {});
    receiveDisplay = next.receiveDisplay;
    sendDisplay = next.sendDisplay;
  };

  /**
   * 获取提示条的挂载容器：.copyable-area（WhatsApp 聊天主区域根节点）
   * 该节点覆盖整个右侧聊天面板（header + message list + compose）
   * @returns {HTMLElement|null} 挂载容器 DOM 节点，未找到返回 null
   */
  const getMount = () => {
    const main =
      (typeof ctx.getElement_ChatMain === 'function' && ctx.getElement_ChatMain()) ||
      document.querySelector('#main[data-testid="conversation-panel-wrapper"]') ||
      document.querySelector('#main');
    if (!main?.isConnected) return null;

    const refs = [getMessagePanel(), getMessageScrollEl(), getComposeFooter()].filter(Boolean);
    const candidates = Array.from(main.querySelectorAll('.copyable-area')).filter((node) => node?.isConnected);
    const matched = candidates.find((node) => refs.some((ref) => node.contains(ref) || ref.contains(node)));
    if (matched) return matched;

    if (main.matches?.('.copyable-area')) return main;

    const visible = candidates.find((node) => {
      const rect = node.getBoundingClientRect?.();
      return rect && rect.width > 0 && rect.height > 0;
    });
    return visible || main;
  };

  /**
   * 获取当前会话的消息列表面板 DOM 节点
   * 选择器：[data-testid="conversation-panel-messages"]
   * @returns {HTMLElement|null} 消息面板节点，未找到返回 null
   */
  const getMessagePanel = () => {
    const panel = document.querySelector(MESSAGE_PANEL_SEL);
    if (!panel?.isConnected) return null;
    return panel;
  };

  /**
   * 获取 WhatsApp 消息列表的滚动容器（优先使用 ctx 暴露的公共方法）
   * 选择器：div[data-scrolltracepolicy="wa.web.conversation.messages"]
   * @returns {HTMLElement|null} 滚动容器节点，未找到返回 null
   */
  const getMessageScrollEl = () => {
    const fromCtx =
      typeof ctx.getWhatsAppConversationMessagesScrollEl === 'function'
        ? ctx.getWhatsAppConversationMessagesScrollEl()
        : null;
    const scrollEl =
      fromCtx ||
      document.querySelector(ctx.WA_CONVERSATION_MESSAGES_SCROLL_SEL || 'div[data-scrolltracepolicy="wa.web.conversation.messages"]');
    return scrollEl?.isConnected ? scrollEl : null;
  };

  /**
   * 获取聊天输入区底栏（footer）DOM 节点
   * 先通过 #main 查找 footer 子节点，失败则全局查找或通过 compose-box 向上追溯
   * 用于计算消息滚动容器的底部偏移量，确保提示条不遮挡输入区
   * @returns {HTMLElement|null} footer 节点，未找到返回 null
   */
  const getComposeFooter = () => {
    const main =  ctx.getElement_ChatMain();
    const footer = main?.querySelector?.('footer') || document.querySelector('footer');
    if (footer?.isConnected) return footer;
    const compose = document.querySelector('[data-testid="compose-box"]');
    return compose?.closest?.('footer') || null;
  };

  /**
   * 获取 #main 内用于调节消息列表与输入区间距的占位 div（spacer）
   * 优先通过 ctx.ensureMainComposeSpacer() 获取（带自动标记），其次按 ID/属性查找
   * @returns {HTMLElement|null} spacer 节点，未找到返回 null
   */
  const getMainComposeSpacer = () => {
    const spacer =
      (typeof ctx.ensureMainComposeSpacer === 'function' && ctx.ensureMainComposeSpacer()) ||
      document.getElementById(ctx.WA_MAIN_COMPOSE_SPACER_ID || 'chat365-wa-main-compose-spacer') ||
      document.querySelector('[data-chat365-wa-main-compose-spacer="1"]');
    return spacer?.isConnected ? spacer : null;
  };

  /**
   * 设置 spacer 占位 div 的高度
   * 优先使用 ctx.setMainComposeSpacerHeight 公共方法（带验证），其次直接操作 DOM
   * @param {number} heightPx - 目标高度（px）
   * @returns {boolean} 是否设置成功
   */
  const setMainComposeSpacerHeight = (heightPx) => {
    if (typeof ctx.setMainComposeSpacerHeight === 'function') {
      return ctx.setMainComposeSpacerHeight(heightPx);
    }
    const spacer = getMainComposeSpacer();
    if (!spacer) return false;
    spacer.style.height = `${Math.max(0, Math.round(Number(heightPx) || 0))}px`;
    return true;
  };

  /**
   * 恢复 spacer 占位 div 到提示条插入前的原始高度
   * 从 SPACER_HEIGHT_ATTR data 属性读取缓存的原始值并回写，然后清理标记
   */
  const restoreMainComposeSpacer = () => {
    if (!adjustedSpacer) return;  // 未曾调整过，无需恢复
    const inlineHeight = adjustedSpacer.getAttribute(SPACER_HEIGHT_ATTR);
    if (inlineHeight === null) adjustedSpacer.style.height = '';
    else adjustedSpacer.style.height = inlineHeight;
    adjustedSpacer.removeAttribute(SPACER_HEIGHT_ATTR);
    adjustedSpacer = null;
    appliedSpacerHeight = -1;
  };

  /**
   * 恢复消息滚动容器到提示条插入前的原始布局
   * 逐项回写缓存的 bottom / height / maxHeight / scrollPaddingBottom 原始值
   * 清理所有追踪 data 属性，重置 adjustedScrollEl 引用
   */
  const restoreMessageScrollOffset = () => {
    if (!adjustedScrollEl) return;  // 未曾调整过，无需恢复
    const inlineBottom = adjustedScrollEl.getAttribute(SCROLL_INLINE_BOTTOM_ATTR);
    const inlineHeight = adjustedScrollEl.getAttribute(SCROLL_INLINE_HEIGHT_ATTR);
    const inlineMaxHeight = adjustedScrollEl.getAttribute(SCROLL_INLINE_MAX_HEIGHT_ATTR);
    const inlineScrollPaddingBottom = adjustedScrollEl.getAttribute(SCROLL_INLINE_SCROLL_PAD_BOTTOM_ATTR);
    adjustedScrollEl.style.bottom = inlineBottom === null ? '' : inlineBottom;
    adjustedScrollEl.style.height = inlineHeight === null ? '' : inlineHeight;
    adjustedScrollEl.style.maxHeight = inlineMaxHeight === null ? '' : inlineMaxHeight;
    adjustedScrollEl.style.scrollPaddingBottom =
      inlineScrollPaddingBottom === null ? '' : inlineScrollPaddingBottom;
    // 清理所有追踪属性
    adjustedScrollEl.removeAttribute(SCROLL_OFFSET_ATTR);
    adjustedScrollEl.removeAttribute(SCROLL_INLINE_BOTTOM_ATTR);
    adjustedScrollEl.removeAttribute(SCROLL_INLINE_HEIGHT_ATTR);
    adjustedScrollEl.removeAttribute(SCROLL_INLINE_MAX_HEIGHT_ATTR);
    adjustedScrollEl.removeAttribute(SCROLL_INLINE_SCROLL_PAD_BOTTOM_ATTR);
    adjustedScrollEl = null;
    appliedScrollBottom = -1;
    appliedScrollLayout = '';
  };

  /**
   * 调整 spacer 占位 div 高度，为消息面板底部留出额外空间
   * 保存原始高度到 data 属性（首次），然后设置为 PANEL_BOTTOM_GAP
   * 去重：同一 spacer + 同一高度值不重复设置
   * @returns {number} 实际应用的 spacer 高度（px）
   */
  const applyMainComposeSpacer = () => {
    const spacer = getMainComposeSpacer();
    if (!spacer) {
      // 无 spacer 时返回上次已应用的值或 0
      return appliedSpacerHeight > 0 ? appliedSpacerHeight : 0;
    }
    // 如果 spacer 对象变了，先恢复旧的
    if (adjustedSpacer && adjustedSpacer !== spacer) restoreMainComposeSpacer();
    // 首次调整：缓存内联原始高度
    if (!spacer.hasAttribute(SPACER_HEIGHT_ATTR)) {
      spacer.setAttribute(SPACER_HEIGHT_ATTR, spacer.style.height || '');
    }
    const spacerHeight = PANEL_BOTTOM_GAP;
    // 去重：同一 spacer + 同一高度值不重复设置
    if (adjustedSpacer !== spacer || appliedSpacerHeight !== spacerHeight) {
      setMainComposeSpacerHeight(spacerHeight);
      appliedSpacerHeight = spacerHeight;
    }
    adjustedSpacer = spacer;
    return spacerHeight;
  };

  /**
   * 调整消息滚动容器的布局（bottom + height），补偿提示条占用的纵向空间
   * 根据 footer 位置动态计算滚动区域高度，确保消息列表底部不被输入区遮挡
   * 逻辑：bottom = footer 高度 + 间隙，height = footer 顶部 - 滚动容器顶部（最小 120px）
   * 去重：同一容器 + 同一布局值不重复设置
   * @returns {number} 实际应用的 bottom 值（px）
   */
  const applyMessageScrollOffset = () => {
    const scrollEl = getMessageScrollEl();
    const footer = getComposeFooter();
    const footerRect = footer?.getBoundingClientRect?.();
    // 缺少关键元素时返回上次已应用的值
    if (!scrollEl || !footerRect || footerRect.width <= 0 || footerRect.height <= 0) {
      return appliedScrollBottom > 0 ? appliedScrollBottom : 0;
    }
    // 如果滚动容器变了，先恢复旧的
    if (adjustedScrollEl && adjustedScrollEl !== scrollEl) restoreMessageScrollOffset();
    // 首次调整：缓存内联原始样式值
    if (!scrollEl.hasAttribute(SCROLL_OFFSET_ATTR)) {
      scrollEl.setAttribute(SCROLL_OFFSET_ATTR, '1');
      scrollEl.setAttribute(SCROLL_INLINE_BOTTOM_ATTR, scrollEl.style.bottom || '');
      scrollEl.setAttribute(SCROLL_INLINE_HEIGHT_ATTR, scrollEl.style.height || '');
      scrollEl.setAttribute(SCROLL_INLINE_MAX_HEIGHT_ATTR, scrollEl.style.maxHeight || '');
      scrollEl.setAttribute(SCROLL_INLINE_SCROLL_PAD_BOTTOM_ATTR, scrollEl.style.scrollPaddingBottom || '');
    }
    // 计算新的滚动区域布局
    const bottom = Math.ceil(footerRect.height + PANEL_BOTTOM_GAP);
    const scrollRect = scrollEl.getBoundingClientRect();
    const desiredBottom = Math.max(scrollRect.top + 120, footerRect.top - PANEL_BOTTOM_GAP);
    const height = Math.max(120, Math.floor(desiredBottom - scrollRect.top));
    const nextLayout = `${bottom}:${height}`;
    // 去重：同一容器 + 同一布局值不重复设置
    if (adjustedScrollEl !== scrollEl || appliedScrollLayout !== nextLayout) {
      scrollEl.style.bottom = `${bottom}px`;
      scrollEl.style.height = `${height}px`;
      scrollEl.style.maxHeight = `${height}px`;
      scrollEl.style.scrollPaddingBottom = `${PANEL_BOTTOM_GAP}px`;
      appliedScrollBottom = bottom;
      appliedScrollLayout = nextLayout;
    }
    adjustedScrollEl = scrollEl;
    return bottom;
  };

  /**
   * 恢复消息面板到提示条插入前的原始样式（marginTop / paddingBottom / scrollPadding）
   * 从 data 属性读取缓存的原始值并逐项回写，清理所有追踪属性
   * @param {object} [opts]
   * @param {boolean} [opts.keepSpacer=false] - 是否保留 spacer 和滚动容器的调整
   */
  const restoreMessagePanelOffset = ({ keepSpacer = false } = {}) => {
    if (!paddedMessagePanel) {
      // 未曾调整过消息面板，但仍需清理 spacer/滚动偏移（除非显式要求保留）
      if (!keepSpacer) {
        restoreMainComposeSpacer();
        restoreMessageScrollOffset();
      }
      return;
    }
    const panel = paddedMessagePanel;
    // 从 data 属性读取缓存的原始内联样式值
    const inlineMarginTop = panel.getAttribute(PANEL_INLINE_MARGIN_ATTR);
    const inlinePaddingBottom = panel.getAttribute(PANEL_INLINE_PADDING_BOTTOM_ATTR);
    const inlineScrollPaddingTop = panel.getAttribute(PANEL_INLINE_SCROLL_PAD_ATTR);
    const inlineScrollPaddingBottom = panel.getAttribute(PANEL_INLINE_SCROLL_PAD_BOTTOM_ATTR);
    // 逐项回写原始值
    panel.style.marginTop = inlineMarginTop === null ? '' : inlineMarginTop;
    panel.style.paddingBottom = inlinePaddingBottom === null ? '' : inlinePaddingBottom;
    panel.style.scrollPaddingTop = inlineScrollPaddingTop === null ? '' : inlineScrollPaddingTop;
    panel.style.scrollPaddingBottom = inlineScrollPaddingBottom === null ? '' : inlineScrollPaddingBottom;
    // 清理所有追踪属性
    panel.removeAttribute(PANEL_OFFSET_ATTR);
    panel.removeAttribute(PANEL_OFFSET_BASE_ATTR);
    panel.removeAttribute(PANEL_OFFSET_BOTTOM_BASE_ATTR);
    panel.removeAttribute(PANEL_INLINE_MARGIN_ATTR);
    panel.removeAttribute(PANEL_INLINE_PADDING_BOTTOM_ATTR);
    panel.removeAttribute(PANEL_INLINE_SCROLL_PAD_ATTR);
    panel.removeAttribute(PANEL_INLINE_SCROLL_PAD_BOTTOM_ATTR);
    paddedMessagePanel = null;
    // 根据参数决定是否同时恢复 spacer 和滚动偏移
    if (!keepSpacer) {
      restoreMainComposeSpacer();
      restoreMessageScrollOffset();
    }
  };

  /**
   * 为消息面板增加上边距，补偿提示条占用的纵向空间，避免遮挡最新消息
   * 流程：获取提示条实际高度 → 缓存消息面板原始样式到 data 属性 → 累加 marginTop
   * 联动调用 applyMessageScrollOffset 调整滚动容器布局
   */
  const applyMessagePanelOffset = () => {
    const panel = getMessagePanel();
    // 提示条不可见或面板不存在 → 恢复原始样式
    if (!panel || !hintRoot || hintRoot.style.display === 'none') {
      restoreMessagePanelOffset({ keepSpacer: !!getComposeFooter() && !!hintRoot && hintRoot.style.display !== 'none' });
      return;
    }
    // 如果面板对象变了，先恢复旧的
    if (paddedMessagePanel && paddedMessagePanel !== panel) restoreMessagePanelOffset({ keepSpacer: true });

    const hintHeight = hintRoot.getBoundingClientRect().height || 44;
    const extraTop = Math.ceil(hintHeight + PANEL_TOP_GAP);
    // 首次偏移：缓存消息面板的原始计算样式 + 内联样式
    if (!panel.hasAttribute(PANEL_OFFSET_ATTR)) {
      const computed = window.getComputedStyle(panel);
      panel.setAttribute(PANEL_OFFSET_ATTR, '1');
      panel.setAttribute(PANEL_OFFSET_BASE_ATTR, String(parseFloat(computed.marginTop) || 0));
      panel.setAttribute(PANEL_OFFSET_BOTTOM_BASE_ATTR, String(parseFloat(computed.paddingBottom) || 0));
      panel.setAttribute(PANEL_INLINE_MARGIN_ATTR, panel.style.marginTop || '');
      panel.setAttribute(PANEL_INLINE_PADDING_BOTTOM_ATTR, panel.style.paddingBottom || '');
      panel.setAttribute(PANEL_INLINE_SCROLL_PAD_ATTR, panel.style.scrollPaddingTop || '');
      panel.setAttribute(PANEL_INLINE_SCROLL_PAD_BOTTOM_ATTR, panel.style.scrollPaddingBottom || '');
    }

    // 计算新的样式值：基础值 + 偏移量
    const baseTop = parseFloat(panel.getAttribute(PANEL_OFFSET_BASE_ATTR) || '0') || 0;
    const baseBottom = parseFloat(panel.getAttribute(PANEL_OFFSET_BOTTOM_BASE_ATTR) || '0') || 0;
    panel.style.marginTop = `${baseTop + extraTop}px`;
    const extraBottom = applyMessageScrollOffset();
    panel.style.paddingBottom = `${baseBottom + PANEL_BOTTOM_GAP}px`;
    panel.style.scrollPaddingTop = `${PANEL_TOP_GAP}px`;
    panel.style.scrollPaddingBottom = `${extraBottom || PANEL_BOTTOM_GAP}px`;
    paddedMessagePanel = panel;
  };

  /**
   * 确保提示条的 CSS 样式已注入到 <head>（幂等，只注入一次）
   * 样式：绝对定位悬浮在 copyable-area 顶部，毛玻璃背景，居中对齐
   */
  const ensureStyle = () => {
    if (document.getElementById(STYLE_ID)) return;  // 已注入，跳过
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${ROOT_CLASS}{position:absolute;left:50%;top:12px; transform:translate3d(-50%,-50%,0);z-index:999999;display:inline-flex;align-items:center;gap:6px;min-width:8em; width: 100%;padding:16px 10px; margin:10px 0 0;border-radius:0;background:rgba(255,255,255,.94);backdrop-filter:blur(12px);border:1px solid rgba(0,0,0,.08);box-shadow:0 4px 16px rgba(0,0,0,.1);font:12px/1.2 Helvetica,Arial,sans-serif;color:#667781;user-select:none;pointer-events:none;white-space:nowrap;box-sizing:border-box;justify-content:center;transition:opacity .12s ease,transform .12s ease;will-change:transform}
      .${ROOT_CLASS} .hint-left,.${ROOT_CLASS} .hint-right{padding:2px 4px;margin:0;font:inherit;color:#667781;border-radius:6px;pointer-events:none;transition:color .1s ease, text-decoration: underline,}
      .${ROOT_CLASS} .hint-sep{opacity:.45;pointer-events:none}
      .${ROOT_CLASS} .hint-label{font-size:10px;opacity:.7;margin-right:2px}
    `;
    document.head.appendChild(style);
  };

  /**
   * 确保提示条 DOM 节点已创建（幂等，单例模式）
   * 内部结构：收: <语种名> - 发: <语种名>
   */
  const ensureHintRoot = () => {
    if (hintRoot) return;
    hintRoot = document.createElement('div');
    hintRoot.id = ROOT_ID;
    hintRoot.className = ROOT_CLASS;
    hintRoot.setAttribute('data-chat365-wa-header-trans-hint', '1');
    hintRoot.innerHTML = `<span class="hint-label">接收 语言</span><span class="hint-left">${receiveDisplay}</span><span class="hint-sep" aria-hidden="true">-</span><span class="hint-label">发送 语言</span><span class="hint-right">${sendDisplay}</span>`;
  };

  /**
   * 核心渲染函数：拉取配置 → 更新标签文本 → 挂载/更新 DOM → 调整消息面板偏移
   * 1. 同步收发语种标签到内部状态
   * 2. 查找挂载容器 .copyable-area，不存在则隐藏提示条并恢复面板
   * 3. 确保样式和 DOM 节点已创建
   * 4. 将提示条挂载到容器内（如位置变了则移动）
   * 5. 更新语种文本内容
   * 6. 联动调整消息面板 marginTop，避免提示条遮挡最新消息
   * @param {boolean} [refreshConfig=false] - 是否强制重新拉取配置
   */
  const renderHeaderTranslateHint = async (refreshConfig = false) => {
    // 1. 同步语种标签
    if (refreshConfig) await syncHeaderLabels(true);
    else await syncHeaderLabels(false);

    // 2. 查找挂载容器
    const mount = getMount();
    if (!mount) {
      // 无挂载点 → 隐藏提示条并恢复面板偏移
      if (hintRoot) {
        hintRoot.style.opacity = '0';
        hintRoot.style.display = 'none';
      }
      restoreMessagePanelOffset();
      return;
    }

    // 3. 确保样式和 DOM 节点已创建
    ensureStyle();
    ensureHintRoot();
    // 4. 挂载提示条到容器内
    if (hintRoot.parentElement !== mount) mount.appendChild(hintRoot);
    if (getComputedStyle(mount).position === 'static') mount.style.position = 'relative';
    hintRoot.style.display = 'inline-flex';
    hintRoot.style.opacity = '1';
    // 5. 更新语种文本 + 6. 联动调整消息面板偏移
    const leftEl = hintRoot.querySelector('.hint-left');
    const rightEl = hintRoot.querySelector('.hint-right');
    const applyText = () => {
      if (leftEl) leftEl.textContent = receiveDisplay;
      if (rightEl) rightEl.textContent = sendDisplay;
      applyMessagePanelOffset();
    };
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(applyText);
    } else {
      applyText();
    }
  };

  /**
   * 防抖调度渲染（延迟执行，多次连续调用只执行最后一次）
   * @param {boolean} [refreshConfig=false] - 是否强制刷新配置
   * @param {number} [delay=100] - 防抖延迟（ms）
   */
  const scheduleRender = (refreshConfig = false, delay = 100) => {
    if (renderTimer) window.clearTimeout(renderTimer);
    renderTimer = window.setTimeout(() => {
      renderTimer = 0;
      renderHeaderTranslateHint(refreshConfig).catch(() => {});
    }, delay);
  };

  /**
   * 会话切换时的渲染调度（立即执行 + 180ms 后再执行一次补丁）
   * WhatsApp 会话切换后 DOM 可能延迟渲染，两次调度确保覆盖
   */
  const scheduleRouteRender = () => {
    scheduleRender(false, 0);      // 立即执行
    window.setTimeout(() => scheduleRender(false, 0), 180);  // 180ms 后补刀
  };

  // ==================== 初始化入口 ====================
  // 首次渲染
  renderHeaderTranslateHint(false).catch(() => {});

  // 监听窗口尺寸变化（resize）
  window.addEventListener('resize', () => scheduleRender(false), { passive: true });
  // 监听页面滚动（可能影响 header 布局）
  window.addEventListener('scroll', () => scheduleRender(false), { passive: true });
  // 监听 WhatsApp 会话切换事件（由 WhatsApp_1_EventRoute.js 派发）
  ctx.addEventListenerOnRouteChange?.(scheduleRouteRender);

  // 监听 DOM 变化：header 被重建或切换会话时自动重新渲染
  // 忽略提示条自身的变化，避免死循环
  new MutationObserver((mutations) => {
    for (const m of mutations) {
      const el = m.target instanceof Element ? m.target : m.target?.parentElement;
      if (el?.closest?.(`#${ROOT_ID}`)) continue;  // 忽略提示条自身的变化
      scheduleRender(false);
      break;
    }
  }).observe(document.body, { childList: true, subtree: true });

  // 监听翻译配置变更 IPC 事件（由设置面板保存后触发）
  try {
    ctx.ipc.on('translate-config-updated', (_e, payload) => {
      if (payload?.platform !== ctx.getPlatform()) return;
      if (payload?.type !== 'translateConfigNew') return;
      configCache = null;       // 清空缓存，强制重新拉取
      scheduleRender(true);     // 强制刷新配置并重新渲染
    });
  } catch (_) {}

  // 暴露公共方法到 ctx，供其他模块（如 ServiceBind）调用
  ctx.renderHeaderTranslateHint = (refreshConfig = true) =>
    renderHeaderTranslateHint(refreshConfig).catch(() => {});
})();
