/**
 * FaceBook 注入链第 1 步：DOM 工具、composer、sessionKey、壳层 URL 上报等（依赖 0_Bootstrap 的 ctx）。
 * 注入顺序：FaceBook_0_Bootstrap → FaceBook_0_EventRoute → 本文件 → …
 */
(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  const ctx = window.__chat365_fb_ctx;
  if (!ctx?.ipc) return;
  if (window._state_fb_?.bootstrapPage) return;
  (window._state_fb_ = window._state_fb_ || {}).bootstrapPage = true;
  const ipc = ctx.ipc;

  //-----------------------------------------------通用：获取元素---------------------------------------------------//
  /** Messenger 会话页统一 DOM 入口：带 `[aria-hidden]` 的 main（属性存在即可，不限定取值）。 */
  const getElement_ChatMain = () => document.querySelector('[role="main"][aria-hidden]');

  const getElement_ChatInput = () => {
    const main = getElement_ChatMain();
    if (!main) return null;
    return main.querySelector('[role="textbox"][contenteditable="true"]');
  };

  /** 从输入框沿父链向上，第一个 role="region" 即为串文区域（见 .1planning/0508）。 */
  const getElement_ChatInputWrap = () => {
    const tb = getElement_ChatInput();
    //console.log('url变化触发：555555555555555555555555==>输入框为空：'+(!tb) );
    if (!tb || tb.nodeType !== Node.ELEMENT_NODE) return null;
    const main = tb.closest?.('[role="main"]');
    let n = tb.parentElement;
    for (let depth = 0; depth < 32 && n; depth++) {
      if (n.getAttribute?.('role') === 'region') {
        if (!main || main.contains(n)) return n;
      }
      n = n.parentElement;
    }
    return tb.parentElement || null;
  };

  /**
   * 发送按钮相关节点：在串文容器内取首个 `title`（多为 SVG 无障碍标题），返回其父级的父级（见 .1planning/0508）。
   */
  const getElement_ChatSendBtn = () => {
    const wrap = getElement_ChatInputWrap();
    if (!wrap) return null;
    const titleEl = wrap.querySelector('title');
    const pp = titleEl?.parentElement?.parentElement;
    return pp || null;
  };

  ctx.getElement_ChatMain = getElement_ChatMain;
  ctx.getElement_ChatInput = getElement_ChatInput;
  ctx.getElement_ChatInputWrap = getElement_ChatInputWrap;
  ctx.getElement_ChatSendBtn = getElement_ChatSendBtn;
  /** 串文容器（同 getElement_ChatInputWrap）。 */
  const getThreadComposer = () => getElement_ChatInputWrap();
  ctx.getThreadComposer = getThreadComposer;
  //-----------------------------------------------通用：获取内容---------------------------------------------------//
  const getContent_UserId = () => {
      const html = document.documentElement?.innerHTML || '';
      if (!html || typeof html !== 'string') return null;
      const m = html.match(/"USER_ID"\s*:\s*"(\d+)"/);
      if (!m) return null;
      const n = Number(m[1]);
      return Number.isFinite(n) ? n : null;
  };
  /** 当前会话线程 ID：从地址栏 URL 中取第一段连续数字（≥8 位），不依赖 /messages、e2ee 等前缀。 */
  const getContent_ChatId_CurrentChat = () => {
    const href = String(window.location?.href || '');
    const m = href.match(/\d{8,}/);
    return m ? m[0] : '';
  };

  /** pathname 为 `/连续数字(≥6 位)/` 的个人主页式链接（与 FriendId / Name / Avatar 共用同一锚点）。 */
  const FRIEND_PROFILE_PATH_RE = /^\/(\d{6,})\/?$/;

  const getElement_FriendProfileLink_CurrentChat = () => {
    const main = getElement_ChatMain();
    if (!main) return null;
    const base = window.location?.origin || '';
    for (const a of main.querySelectorAll('a[href]')) {
      const raw = String(a.getAttribute('href') || '').trim();
      if (!raw) continue;
      try {
        const path = new URL(raw, base).pathname || '';
        if (FRIEND_PROFILE_PATH_RE.test(path)) return a;
      } catch (_) {}
    }
    return null;
  };

  /**
   * 消息列表容器：输入框向上 closest 至 div[role="region"]（串文区），
   * 再取其父节点的前一个同级 div（消息列表通常在串文区上方）。
   */
  const getElement_MsgListWrap = () => {
    const tb = getElement_ChatInput();
    if (!tb || tb.nodeType !== Node.ELEMENT_NODE) return null;
    const regionDiv = tb.closest?.('div[role="region"]');
    if (!regionDiv?.parentElement) return null;
    const main = tb.closest?.('[role="main"]');
    if (main && !main.contains(regionDiv)) return null;
    const parent = regionDiv.parentElement;
    if (main && !main.contains(parent)) return null;
    let prev = parent.previousElementSibling;
    while (prev) {
      if (String(prev.tagName).toUpperCase() === 'DIV') return prev;
      prev = prev.previousElementSibling;
    }
    return null;
  };

  /**
   * 当前聊天「对方用户 ID」：在 main 内取上述链接 pathname 中的数字段。
   */
  const getContent_FriendId_CurrentChat = () => {
    const a = getElement_FriendProfileLink_CurrentChat();
    if (!a) return '';
    const base = window.location?.origin || '';
    try {
      const path = new URL(String(a.getAttribute('href') || '').trim(), base).pathname || '';
      const m = path.match(FRIEND_PROFILE_PATH_RE);
      return m ? m[1] : '';
    } catch (_) {
      return '';
    }
  };

  /** 对方显示名：同上链接节点 `a` 的文本（trim）。 */
  const getContent_FriendName_CurrentChat = () => {
    const a = getElement_FriendProfileLink_CurrentChat();
    if (!a) return '';
    return String(a.textContent || '').trim();
  };

  /** 对方头像 URL：同上链接节点 `a` 内首个 `img` 的 `src`。 */
  const getContent_FriendAvatar_CurrentChat = () => {
    const a = getElement_FriendProfileLink_CurrentChat();
    if (!a) return '';
    const img = a.querySelector('img');
    if (!img) return '';
    return String(img.getAttribute('src') || img.src || '').trim();
  };

  ctx.getContent_UserId = getContent_UserId;
  ctx.getContent_FriendId_CurrentChat = getContent_FriendId_CurrentChat;
  ctx.getContent_ChatId_CurrentChat = getContent_ChatId_CurrentChat;

  //-----------------------------------------------Messenger 左侧好友列表（tabpanel 唯一；供 FaceBook_4 画像列表）---------------------------------------------------//
  const normalizeHrefPath_FB = (hrefAttr) => {
    try {
      const u = new URL(String(hrefAttr || '').trim(), window.location.origin || 'https://www.facebook.com');
      return u.pathname || '';
    } catch (_) {
      return String(hrefAttr || '');
    }
  };

  /** 列表容器已应用画像同步；缺失表示 DOM 已换（切 tab / 重绘）需 FaceBook_4 重新拉取 */
  const FB_FRIEND_LIST_WRAP_SYNC_ATTR = 'chat_365_friend_list';

  /** 好友列表外层：产品确认唯一 `tabpanel`。 */
  const getElement_FriendListWrap = () => document.querySelector('div[role="tabpanel"]');

  const clearFriendListWrapSynced = () => {
    const w = getElement_FriendListWrap();
    if (w) w.removeAttribute(FB_FRIEND_LIST_WRAP_SYNC_ATTR);
  };

  const markFriendListWrapSynced = () => {
    const w = getElement_FriendListWrap();
    if (w && w.isConnected) w.setAttribute(FB_FRIEND_LIST_WRAP_SYNC_ATTR, '1');
  };

  const getContent_ChatId_ByFriendListItem = (item) => {
    if (!item || typeof item.getAttribute !== 'function') return '';
    const path = normalizeHrefPath_FB(item.getAttribute('href'));
    const m = path.match(/\/t\/(\d{8,})(?:\/|$)/);
    return m ? m[1] : '';
  };

  const getElements_FriendListItem = () => {
    const wrap = getElement_FriendListWrap();
    if (!wrap) return [];
    return Array.from(wrap.querySelectorAll('a[href*="/messages/"][href*="/t/"]'));
  };

  const getElement_FriendListItem_ByChatId = (chatId) => {
    const tid = String(chatId || '').trim();
    if (!tid) return null;
    const wrap = getElement_FriendListWrap();
    if (!wrap) return null;
    const hits = [];
    for (const a of wrap.querySelectorAll('a[href*="/messages/"][href*="/t/"]')) {
      if (getContent_ChatId_ByFriendListItem(a) === tid) hits.push(a);
    }
    if (hits.length > 2) {
      console.warn('[Chat365][FB] getElement_FriendListItem_ByChatId 匹配超过 2 个锚点', tid, hits.length);
    }
    return hits[0] || null;
  };

  /** 与 FaceBook_4 一致：8px 占位 div 的上一同级节点内取展示昵称 span。 */
  const getElement_nickname_ByFriendListItem = (item) => {
    if (!item) return null;
    const divs = item.querySelectorAll('div[style]');
    for (const div of divs) {
      if (!/height\s*:\s*8px/i.test(String(div.getAttribute('style') || ''))) continue;
      const prev = div.previousElementSibling;
      if (!prev) continue;
      const nested = prev.querySelector('span span');
      if (nested) return nested;
      const one = prev.querySelector('span');
      if (one) return one;
    }
    return null;
  };

  const getElement_headImg_ByFriendListItem = (item) => (item && item.querySelector ? item.querySelector('img') : null);

  const parseRgbColor_FB = (value) => {
    const m = String(value || '').match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
    if (!m) return null;
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
    };
  };

  const isBlueUnreadDotColor_FB = (value) => {
    const rgb = parseRgbColor_FB(value);
    if (!rgb) return false;
    return rgb.b >= 140 && rgb.b > rgb.r + 25 && rgb.b >= rgb.g - 10;
  };

  const isRoundUnreadDotCandidate_FB = (item, node) => {
    if (!item || !node || node === item || typeof node.getBoundingClientRect !== 'function') return false;
    if (node.querySelector?.('img, svg, video, canvas')) return false;
    const rect = node.getBoundingClientRect();
    if (!rect || rect.width < 5 || rect.height < 5 || rect.width > 18 || rect.height > 18) return false;
    const ratio = rect.width / rect.height;
    if (ratio < 0.72 || ratio > 1.38) return false;
    const itemRect = item.getBoundingClientRect?.();
    if (!itemRect || rect.left < itemRect.left - 1 || rect.right > itemRect.right + 1) return false;
    if (rect.top < itemRect.top - 1 || rect.bottom > itemRect.bottom + 1) return false;
    const style = window.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || 1) <= 0) return false;
    if (!isBlueUnreadDotColor_FB(style.backgroundColor)) return false;
    const radius = String(style.borderRadius || '');
    return radius.includes('%') || parseFloat(radius) >= Math.min(rect.width, rect.height) / 3;
  };

  /** 单个好友列表项是否未读：优先使用右侧未读标记结构，失败时回退圆点特征判断。 */
  const isUnreadByItem = (item) => {
    if (!item || !item.querySelector) return false;
    const unreadMarker = item.querySelector(
      'div[role="button"][aria-hidden="true"] > span[data-visualcompletion="ignore"]'
    );
    if (unreadMarker) {
      const markerText = String(unreadMarker.textContent || '').trim();
      console.log('未读标记',markerText);
      if (!markerText) return true;
    }
    return !!getElement_unreadNode_ByFriendListItem(item);
  };

  /** 页面好友列表是否存在未读会话。 */
  const isUnread = () => getElements_FriendListItem().some((item) => isUnreadByItem(item));



  
  const getElement_unreadNode_ByFriendListItem = (item) => {
    if (!item || !item.querySelectorAll) return null;
    const nodes = Array.from(item.querySelectorAll('div, span, i'));
    return nodes.find((node) => isRoundUnreadDotCandidate_FB(item, node)) || null;
  };

  const hasUnread_ByFriendListItem = (item) => isUnreadByItem(item);

  const getElements_UnreadFriendListItem = () =>
    getElements_FriendListItem().filter((item) => hasUnread_ByFriendListItem(item));

  const getContent_UnreadChatId = () => { 
    console.log('未读信息',getElements_UnreadFriendListItem()
      .map((item) => getContent_ChatId_ByFriendListItem(item))
      .filter(Boolean));
    return getElements_UnreadFriendListItem()
      .map((item) => getContent_ChatId_ByFriendListItem(item))
      .filter(Boolean);
  }
    

  const getContent_AllChatId = () => {
    const wrap = getElement_FriendListWrap();
    if (!wrap) return [];
    const seen = new Set();
    const ids = [];
    for (const a of wrap.querySelectorAll('a[href*="/messages/"][href*="/t/"]')) {
      const id = getContent_ChatId_ByFriendListItem(a);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    return ids;
  };

  ctx.getElement_FriendListWrap = getElement_FriendListWrap;
  ctx.getElements_FriendListItem = getElements_FriendListItem;
  ctx.getElement_FriendListItem_ByChatId = getElement_FriendListItem_ByChatId;
  ctx.getElement_nickname_ByFriendListItem = getElement_nickname_ByFriendListItem;
  ctx.getElement_headImg_ByFriendListItem = getElement_headImg_ByFriendListItem;
  ctx.isUnreadByItem = isUnreadByItem;
  ctx.isUnread = isUnread;
  ctx.getElement_unreadNode_ByFriendListItem = getElement_unreadNode_ByFriendListItem;
  ctx.hasUnread_ByFriendListItem = hasUnread_ByFriendListItem;
  ctx.getElements_UnreadFriendListItem = getElements_UnreadFriendListItem;
  ctx.getContent_ChatId_ByFriendListItem = getContent_ChatId_ByFriendListItem;
  ctx.getContent_AllChatId = getContent_AllChatId;
  ctx.getContent_UnreadChatId = getContent_UnreadChatId;
  ctx.clearFriendListWrapSynced = clearFriendListWrapSynced;
  ctx.markFriendListWrapSynced = markFriendListWrapSynced;
  ctx.FB_FRIEND_LIST_WRAP_SYNC_ATTR = FB_FRIEND_LIST_WRAP_SYNC_ATTR;

  //-----------------------------------------------通用：账户信息（/app/account/getInfo；页面缓存）---------------------------------------------------//
  let accountInfoCache = null;
  const normalizeAccountInfoPayload = (res) => {
    if (!res || typeof res !== 'object') return null;
    const ok = res.status === true || res.code === 200;
    const data = res.data;
    if (data && typeof data === 'object' && !Array.isArray(data) && ok) {
      return data;
    }
    return null;
  };

  /**
   * 获取账户信息（结构同 /app/account/getInfo 的 data）。
   * 有页面缓存则直接返回；无缓存时才走 electronAPI / IPC，成功后写入缓存。
   * @param {{ force?: boolean }} [opts] force 为 true 时忽略缓存重新拉取
   * @returns {Promise<object|null>} data 含 translated / imageTranslated / voiceTranslated / aiPolishing / aiTranslated
   */
  const  fetchAccountInfo = async (opts = {}) => {
    const force = !!opts?.force;
    if (!force && accountInfoCache) return accountInfoCache;
    try {
      const res =
        typeof window.electronAPI?.getUserInfo === 'function'
          ? await window.electronAPI.getUserInfo()
          : await ctx.invokeWithPlatform('controller.login.getUserInfo', {});
      const data = normalizeAccountInfoPayload(res);
      if (data) {
        accountInfoCache = data;
        return accountInfoCache;
      }
    } catch (_) {}
    return accountInfoCache;
  };
  ctx.fetchAccountInfo = fetchAccountInfo; 
  //-----------------------------------------------Messenger 消息列表底部留白（列表容器末尾 spacer；FaceBook_2/3 只调 ctx）---------------------------------------------------//
  const FB_MSG_LIST_BOTTOM_SPACER_ATTR = 'data-chat365-fb-msglist-bottom-spacer';
  const FB_MSG_LIST_BOTTOM_GAP_PX = 30;

  const isFbMessengerChatMessageItem = (messageEl) => {
    if (!messageEl) return false;
    if (!messageEl.hasAttribute('aria-roledescription')) return false;
    return true;
  };

  /** 从串文容器向上找会话主区域（与 FaceBook_3 原 getConversationSearchRoot 一致）。 */
  const getFbMessengerConversationSearchRoot = () => {
    const composer = getThreadComposer();
    if (!composer) return null;
    return (
      composer.closest('div[role="main"]') ||
      composer.closest('main') ||
      composer.closest('[aria-label*="conversation" i]') ||
      composer.closest('[aria-label*="聊天"]') ||
      document.body
    );
  };

  /** 当前可见消息气泡节点列表（与 FaceBook_3 原 getConversationMessageItems 一致）。 */
  const getFbMessengerConversationMessageItems = () => {
    const searchRoot = getFbMessengerConversationSearchRoot();
    if (!searchRoot) return [];
    const items = Array.from(searchRoot.querySelectorAll('[aria-roledescription]'));
    return items.filter((item) => {
      if (!isFbMessengerChatMessageItem(item)) return false;
      const rect = item.getBoundingClientRect();
      return !!rect && rect.width >= 30 && rect.height >= 12;
    });
  };

  /** 列表底部占位条高度（px）：显式参数 > AI 面板覆盖 `_state_fb_.fbAiRecommendBottomGapPx` > 默认 FB_MSG_LIST_BOTTOM_GAP_PX。 */
  const resolveFbMessengerMessageListBottomGapPx = (explicitPx) => {
    if (typeof explicitPx === 'number' && Number.isFinite(explicitPx) && explicitPx >= 0) {
      return Math.round(explicitPx);
    }
    const ov = window._state_fb_?.fbAiRecommendBottomGapPx;
    if (typeof ov === 'number' && Number.isFinite(ov) && ov >= 0) return Math.round(ov);
    return FB_MSG_LIST_BOTTOM_GAP_PX;
  };

  /**
   * 在消息列表内层容器末尾插入/更新白底占位条，避免底部浮层挡住末尾消息；FaceBook_2 打开 AI 面板时通过 `_state_fb_.fbAiRecommendBottomGapPx` 撑高。
   * @param {number} [explicitPx] 可选像素高度
   */
  const ensureMessageListBottomMargin = (explicitPx) => {
    const gapPx = resolveFbMessengerMessageListBottomGapPx(explicitPx);
    const searchRoot = getFbMessengerConversationSearchRoot();
    const items = getFbMessengerConversationMessageItems();
    if (!searchRoot || !items.length) return;

    let roleNoneNode = null;
    let walk = items[0];
    while (walk) {
      if (walk.getAttribute?.('aria-live') === 'polite') {
        roleNoneNode = walk;
        break;
      }
      walk = walk.parentElement;
    }
    if (!roleNoneNode?.parentElement) return;
    const target = roleNoneNode.firstElementChild?.firstElementChild?.firstElementChild;
    if (!target || !searchRoot.contains(target)) return;

    const spacerSel = `[${FB_MSG_LIST_BOTTOM_SPACER_ATTR}]`;
    const allSpacers = [...target.querySelectorAll(spacerSel)];
    const soleSpacer = allSpacers.length === 1 ? allSpacers[0] : null;
    const spacerAtBottom =
      soleSpacer &&
      soleSpacer.parentElement === target &&
      soleSpacer.nextSibling === null &&
      soleSpacer === target.lastChild;

    let spacer = soleSpacer;
    if (!spacerAtBottom) {
      allSpacers.forEach((el) => el.remove());
      spacer = document.createElement('div');
      spacer.setAttribute(FB_MSG_LIST_BOTTOM_SPACER_ATTR, '1');
      spacer.setAttribute('aria-hidden', 'true');
      target.appendChild(spacer);
    }

    spacer.style.cssText = [
      'display:block',
      'flex-shrink:0',
      `height:${gapPx}px`,
      `min-height:${gapPx}px`,
      'width:100%',
      'background-color:#ffffff',
      'pointer-events:none',
      'box-sizing:border-box',
    ].join(';');
  };

  ctx.ensureMessageListBottomMargin = ensureMessageListBottomMargin;
  ctx.FB_MSG_LIST_BOTTOM_GAP_PX = FB_MSG_LIST_BOTTOM_GAP_PX;
  ctx.getFbMessengerConversationSearchRoot = getFbMessengerConversationSearchRoot;
  ctx.getFbMessengerConversationMessageItems = getFbMessengerConversationMessageItems;


  /** 与主进程 `fb_${userId}_${chatId}` 独立翻译配置主键一致；无 userId/chatId 时返回 null */
  ctx.buildFbTranslateSessionKey = () => {
    const uid = getContent_UserId();
    const cid = getContent_ChatId_CurrentChat();
    if (uid == null || uid === '' || cid == null || cid === '') return null;
    return `fb_${String(uid)}_${cid}`;
  };
  ctx.getContent_FriendName_CurrentChat = getContent_FriendName_CurrentChat;
  ctx.getContent_FriendAvatar_CurrentChat = getContent_FriendAvatar_CurrentChat;
  ctx.getElement_FriendProfileLink_CurrentChat = getElement_FriendProfileLink_CurrentChat;
  ctx.getElement_MsgListWrap = getElement_MsgListWrap;

  //-----------------------------------------------通用：内容判断---------------------------------------------------//
  /** 通用判断：去空白后是否纯数字。 */
  const isPureNumberText = (text) => /^\d[\d\s]*$/.test(cleanText(text));
  /** 通用判断：去空白后是否纯表情。 */
  const isPureEmojiText = (text) => {
    const compact = String(text || '').trim().replace(/\s+/g, '');
    if (!compact) return false;
    const pureEmojiPattern = /^(?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?)*)+$/u;
    return pureEmojiPattern.test(compact);
  };
  const cleanText = (value) =>
    String(value || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n/g, '\n')
      .trim();
  /** 通用判断：该文本是否应跳过翻译（纯数字或纯表情）。 */
  const shouldSkipTranslateContent = (text) => {
    const trimmed = String(text || '').trim();
    if (!trimmed) return false;
    return isPureNumberText(trimmed) || isPureEmojiText(trimmed);
  };
  ctx.isPureNumberText = isPureNumberText;
  ctx.isPureEmojiText = isPureEmojiText;
  ctx.shouldSkipTranslateContent = shouldSkipTranslateContent;

  /** 启动自检：通知主进程确保当前平台翻译配置存在（translateConfig_V3_{platform}）；若缺失则写入默认配置。 */
  const initCtrOnWebStartup = async () => {
    try {
      await ctx.invokeWithPlatform('controller.translateWorkCtr.initCtrOnWebStartup', {
        source: 'electron/scripts/FaceBook/FaceBook_1_Bootstrap.js',
        triggeredAt: Date.now(),
      });
    } catch (error) {
      console.error('[FaceBook_1_Bootstrap] ensure translate config failed:', error);
    }
  };
  initCtrOnWebStartup();

  /** 当前会话输入框（同 getElement_ChatInput）。 */
  const getMessengerThreadTextbox = () => getElement_ChatInput();
  ctx.getMessengerThreadTextbox = getMessengerThreadTextbox;



  /**
   * 读取当前会话输入框文本：
   * 优先焦点元素；若无焦点则从发送按钮向上回溯定位输入框。
   */
  const getFacebookComposerText = (sendBtnEl) => {
    const normalize = (s) => String(s || '').replace(/\u200b/g, '').replace(/\r\n/g, '\n').trimEnd();
    const threadTb = getElement_ChatInput();
    const active = document.activeElement;
    if (threadTb) {
      if (active && threadTb.contains(active) && active.isContentEditable) {
        return normalize(active.innerText || active.textContent);
      }
      return normalize(threadTb.innerText || threadTb.textContent);
    }
    if (active) {
      if (active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && active.type === 'text')) {
        return normalize(active.value);
      }
      if (active.isContentEditable) return normalize(active.innerText || active.textContent);
    }
    let node = sendBtnEl;
    for (let i = 0; i < 50 && node; i++) {
      const parent = node.parentElement;
      if (!parent) break;
      const tb = parent.querySelector('[role="textbox"][contenteditable="true"]');
      if (tb) return normalize(tb.innerText || tb.textContent);
      node = parent;
    }
    const fallback = document.querySelector('[role="textbox"][contenteditable="true"]');
    return fallback ? normalize(fallback.innerText || fallback.textContent) : '';
  };
  ctx.getFacebookComposerText = getFacebookComposerText;

  /** 定位当前会话输入框 DOM（用于写入翻译后的内容）。 */
  const getFacebookComposerElement = (sendBtnEl) => {
    const threadTb = getElement_ChatInput();
    if (threadTb) return threadTb;
    const active = document.activeElement;
    if (active) {
      if (active.getAttribute?.('role') === 'textbox' && active.isContentEditable) return active;
      const inner = active.closest?.('[role="textbox"][contenteditable="true"]');
      if (inner) return inner;
    }
    let node = sendBtnEl;
    for (let i = 0; i < 50 && node; i++) {
      const parent = node.parentElement;
      if (!parent) break;
      const tb = parent.querySelector('[role="textbox"][contenteditable="true"]');
      if (tb) return tb;
      node = parent;
    }
    return document.querySelector('[role="textbox"][contenteditable="true"]');
  };
  ctx.getFacebookComposerElement = getFacebookComposerElement;

  const clearComposerDomChildren = (composerEl) => {
    while (composerEl?.firstChild) {
      try {
        composerEl.removeChild(composerEl.firstChild);
      } catch (_) {
        break;
      }
    }
  };

  const focusFacebookComposerCaretEnd = (composerEl) => {
    if (!composerEl) return;
    try {
      const range = document.createRange();
      range.selectNodeContents(composerEl);
      range.collapse(false);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    } catch (_) {}
  };

  /**
   * 独占替换 Messenger 输入框全文（selectAll → delete → insertText）。
   * 禁止「清 DOM + appendChild」——会与 React 草稿叠加成 原文+译文。
   */
  const replaceFacebookComposerTextExclusive = (composerEl, text, { stepDelayMs = 80 } = {}) =>
    new Promise((resolve) => {
      const input = composerEl;
      if (!input) {
        resolve(false);
        return;
      }
      const nextText = String(text || '');
      const selectAllInComposer = () => {
        try {
          const range = document.createRange();
          range.selectNodeContents(input);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
        } catch (_) {}
        try {
          document.execCommand('selectAll', false, null);
        } catch (_) {}
      };
      const deleteComposerContent = () => {
        let deleted = false;
        try {
          deleted = document.execCommand('delete', false, null);
        } catch (_) {}
        if (!deleted) {
          try {
            deleted = document.execCommand('cut', false, null);
          } catch (_) {}
        }
        clearComposerDomChildren(input);
        if (!nextText.length) {
          try {
            input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContent' }));
          } catch (_) {}
        }
        return deleted;
      };
      const insertComposerContent = () => {
        if (!nextText.length) return true;
        try {
          if (document.execCommand('insertText', false, nextText)) return true;
        } catch (_) {}
        clearComposerDomChildren(input);
        input.appendChild(document.createTextNode(nextText));
        try {
          input.dispatchEvent(new InputEvent('input', { bubbles: true, data: nextText, inputType: 'insertText' }));
        } catch (_) {}
        return true;
      };
      input.focus();
      window.setTimeout(() => {
        selectAllInComposer();
        window.setTimeout(() => {
          deleteComposerContent();
          window.setTimeout(() => {
            insertComposerContent();
            focusFacebookComposerCaretEnd(input);
            resolve(true);
          }, stepDelayMs);
        }, stepDelayMs);
      }, stepDelayMs);
    });

  const replaceFacebookComposerText = (composerEl, text) =>
    replaceFacebookComposerTextExclusive(composerEl, text, { stepDelayMs: 100 });

  const replaceFacebookComposerTextLight = (composerEl, text) =>
    new Promise((resolve) => {
      const input = composerEl;
      if (!input) {
        resolve(false);
        return;
      }
      const nextText = String(text || '');
      const apply = () => {
        try {
          input.focus();
          const range = document.createRange();
          range.selectNodeContents(input);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
          document.execCommand('selectAll', false, null);
          document.execCommand('delete', false, null);
          clearComposerDomChildren(input);
          if (!nextText.length) {
            resolve(true);
            return;
          }
          if (!document.execCommand('insertText', false, nextText)) {
            input.appendChild(document.createTextNode(nextText));
            input.dispatchEvent(
              new InputEvent('input', { bubbles: true, data: nextText, inputType: 'insertText' })
            );
          }
          focusFacebookComposerCaretEnd(input);
          resolve(true);
        } catch (_) {
          resolve(false);
        }
      };
      requestAnimationFrame(() => requestAnimationFrame(apply));
    });

  ctx.replaceFacebookComposerText = replaceFacebookComposerText;
  ctx.replaceFacebookComposerTextLight = replaceFacebookComposerTextLight;
  ctx.focusFacebookComposerCaretEnd = focusFacebookComposerCaretEnd;

  /** 判断当前焦点是否位于 Messenger 可编辑输入框内。 */
  const isMessengerComposerFocused = () => {
    const a = document.activeElement;
    if (!a) return false;
    if (a.getAttribute?.('role') === 'textbox' && a.isContentEditable) return true;
    return !!a.closest?.('[role="textbox"][contenteditable="true"]');
  };
  ctx.isMessengerComposerFocused = isMessengerComposerFocused;
  const PROFILE_SYNC_INTERVAL_MS = 1000 * 10;
  let profileSyncTimerId = null;

  /** 同步 FaceBook 个人在线状态/头像到主进程（用于卡片状态更新）。 */
  const syncFaceBookProfileStatus = () => {
    try {
      /** Messenger 侧栏「我的头像」SVG：aria-label 随界面语言变化 */
      const MY_PROFILE_SVG_ARIA_LABELS = [
        'Your profile',
        '你的个人主页',
        '自分のプロフィール',
        'Trang cá nhân của bạn',
      ];
      let profileSvg = null;
      for (const label of MY_PROFILE_SVG_ARIA_LABELS) {
        profileSvg = document.querySelector(`svg[aria-label="${label.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`);
        if (profileSvg) break;
      }
      const avatarImage = profileSvg ? profileSvg.querySelector('image') : null;
      const avatarUrl = avatarImage?.getAttribute('xlink:href') || avatarImage?.getAttribute('href') || '';
      const isBlobAvatar = avatarUrl.startsWith('blob:');
      const isOnline = !!avatarUrl;
      if (!window.electronAPI?.sendMsg) return;
      window.electronAPI
        .sendMsg({
          platform: 'FaceBook',
          online: isOnline,
          avatarUrl: isBlobAvatar ? avatarUrl : avatarUrl,
          myPhone: '',
          unreadCount: isUnread() ? 999 : 0,
        })
        .catch((error) => {
          console.error('[FaceBook_1_Bootstrap] sync profile status failed:', error);
        });
    } catch (error) {
      console.error('[FaceBook_1_Bootstrap] sync profile status error:', error);
    }
  };
  const tickFaceBookProfileSync = () => {
    syncFaceBookProfileStatus();
  };
  const startFaceBookProfileSyncScheduler = () => {
    if (profileSyncTimerId != null) return;
    syncFaceBookProfileStatus();
    profileSyncTimerId = window.setInterval(tickFaceBookProfileSync, PROFILE_SYNC_INTERVAL_MS);
  };

  /** 页面就绪后启动 profile 定时同步。 */
  const runProfileSyncOnPageReady = () => {
    const execute = () => {
      setTimeout(() => startFaceBookProfileSyncScheduler(), 2000);
    };
    if (document.readyState === 'complete') {
      execute();
      return;
    }
    window.addEventListener('load', execute, { once: true });
  };
  ctx.runProfileSyncOnPageReady = runProfileSyncOnPageReady;

  /** 通知外壳：Messenger URL / 会话线程变化（翻译独立配置主键 `fb_${userId}_${chatId}` 与 drawerRightTranslateSetting 一致）。 */
  const emitFbMessengerUrlToShell = () => {
    try {
      const href = String(window.location?.href || '');
      const chatId = String(getContent_ChatId_CurrentChat() || '').trim();
      const uidRaw = getContent_UserId();
      const userId = uidRaw != null && uidRaw !== '' ? String(uidRaw) : '';
      const sessionKey =
        typeof ctx.getSessionKey === 'function'
          ? String(ctx.getSessionKey() || '').trim()
          : typeof ctx.buildFbTranslateSessionKey === 'function'
            ? String(ctx.buildFbTranslateSessionKey() || '').trim()
            : '';
      const friendId = String(getContent_FriendId_CurrentChat() || '').trim();
      ipc.send('webview-url-changed', {
        platform: ctx.getPlatform() ,
        href,
        chatId,
        userId,
        sessionKey,
        friendId,
      });
    } catch (_) {}
  };
  ctx.addEventListenerOnRouteChange?.(emitFbMessengerUrlToShell);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => emitFbMessengerUrlToShell(), { once: true });
  } else {
    emitFbMessengerUrlToShell();
  }
  //全局，方便前端vue调用
  window.chat365_getSessionKey = () => {//全局获取sessionKey的函数
    if (window.__chat365_fb_ctx?.buildFbTranslateSessionKey){
      const sessionKey = window.__chat365_fb_ctx.buildFbTranslateSessionKey();
      return {
        sessionKey,
        platform: ctx.getPlatform() 
      }
    } 
    return null;
  };

})(); 

