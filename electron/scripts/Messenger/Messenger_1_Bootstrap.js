/**
 * Messenger 注入链第 1 步：DOM 工具、composer、sessionKey、壳层 URL 上报等（依赖 0_Bootstrap 的 ctx）。
 * 注入顺序：Messenger_0_Bootstrap → Messenger_0_EventRoute → 本文件 → …
 */
(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  const ctx = window.__chat365_messenger_ctx;
  if (!ctx?.ipc) return;
  if (window._state_messenger_?.bootstrapPage) return;
  (window._state_messenger_ = window._state_messenger_ || {}).bootstrapPage = true;
  const ipc = ctx.ipc;
  const getCardId = () => String(window.electronAPI?.cardId || '').trim();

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

  //-----------------------------------------------Messenger 左侧好友列表（tabpanel 唯一；供 Messenger_4 画像列表）---------------------------------------------------//
  const normalizeHrefPath_FB = (hrefAttr) => {
    try {
      const u = new URL(String(hrefAttr || '').trim(), window.location.origin || 'https://www.messenger.com');
      return u.pathname || '';
    } catch (_) {
      return String(hrefAttr || '');
    }
  };

  /** 列表容器已应用画像同步；缺失表示 DOM 已换（切 tab / 重绘）需 Messenger_4 重新拉取 */
  const MESSENGER_FRIEND_LIST_WRAP_SYNC_ATTR = 'chat_365_friend_list';

  /** 好友列表外层：产品确认唯一 `tabpanel`。 */
  const getElement_FriendListWrap = () => document.querySelector('div[role="tabpanel"]');
  const FRIEND_LIST_ITEM_SELECTOR = 'a[href*="/t/"]';

  const clearFriendListWrapSynced = () => {
    const w = getElement_FriendListWrap();
    if (w) w.removeAttribute(MESSENGER_FRIEND_LIST_WRAP_SYNC_ATTR);
  };

  const markFriendListWrapSynced = () => {
    const w = getElement_FriendListWrap();
    if (w && w.isConnected) w.setAttribute(MESSENGER_FRIEND_LIST_WRAP_SYNC_ATTR, '1');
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
    return Array.from(wrap.querySelectorAll(FRIEND_LIST_ITEM_SELECTOR));
  };

  const getElement_FriendListItem_ByChatId = (chatId) => {
    const tid = String(chatId || '').trim();
    if (!tid) return null;
    const wrap = getElement_FriendListWrap();
    if (!wrap) return null;
    const hits = [];
    for (const a of wrap.querySelectorAll(FRIEND_LIST_ITEM_SELECTOR)) {
      if (getContent_ChatId_ByFriendListItem(a) === tid) hits.push(a);
    }
    if (hits.length > 2) {
      console.warn('[Chat365][FB] getElement_FriendListItem_ByChatId 匹配超过 2 个锚点', tid, hits.length);
    }
    return hits[0] || null;
  };

  /** 与 Messenger_4 一致：8px 占位 div 的上一同级节点内取展示昵称 span。 */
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

  const getContent_AllChatId = () => {
    const wrap = getElement_FriendListWrap();
    if (!wrap) return [];
    const seen = new Set();
    const ids = [];
    for (const a of wrap.querySelectorAll(FRIEND_LIST_ITEM_SELECTOR)) {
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
  ctx.getContent_ChatId_ByFriendListItem = getContent_ChatId_ByFriendListItem;
  ctx.getContent_AllChatId = getContent_AllChatId;
  ctx.clearFriendListWrapSynced = clearFriendListWrapSynced;
  ctx.markFriendListWrapSynced = markFriendListWrapSynced;
  ctx.MESSENGER_FRIEND_LIST_WRAP_SYNC_ATTR = MESSENGER_FRIEND_LIST_WRAP_SYNC_ATTR;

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
  //-----------------------------------------------Messenger 消息列表底部留白（列表容器末尾 spacer；Messenger_2/3 只调 ctx）---------------------------------------------------//
  const MESSENGER_MSG_LIST_BOTTOM_SPACER_ATTR = 'data-chat365-messenger-msglist-bottom-spacer';
  const MESSENGER_MSG_LIST_BOTTOM_GAP_PX = 30;

  const isMessengerChatMessageItem = (messageEl) => {
    if (!messageEl) return false;
    if (!messageEl.hasAttribute('aria-roledescription')) return false;
    return true;
  };

  /** 从串文容器向上找会话主区域（与 Messenger_3 原 getConversationSearchRoot 一致）。 */
  const getMessengerConversationSearchRoot = () => {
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

  /** 当前可见消息气泡节点列表（与 Messenger_3 原 getConversationMessageItems 一致）。 */
  const getMessengerConversationMessageItems = () => {
    const searchRoot = getMessengerConversationSearchRoot();
    if (!searchRoot) return [];
    const items = Array.from(searchRoot.querySelectorAll('[aria-roledescription]'));
    return items.filter((item) => {
      if (!isMessengerChatMessageItem(item)) return false;
      const rect = item.getBoundingClientRect();
      return !!rect && rect.width >= 30 && rect.height >= 12;
    });
  };

  /** 列表底部占位条高度（px）：显式参数 > AI 面板覆盖 `_state_messenger_.fbAiRecommendBottomGapPx` > 默认 MESSENGER_MSG_LIST_BOTTOM_GAP_PX。 */
  const resolveMessengerMessageListBottomGapPx = (explicitPx) => {
    if (typeof explicitPx === 'number' && Number.isFinite(explicitPx) && explicitPx >= 0) {
      return Math.round(explicitPx);
    }
    const ov = window._state_messenger_?.fbAiRecommendBottomGapPx;
    if (typeof ov === 'number' && Number.isFinite(ov) && ov >= 0) return Math.round(ov);
    return MESSENGER_MSG_LIST_BOTTOM_GAP_PX;
  };

  /**
   * 在消息列表内层容器末尾插入/更新白底占位条，避免底部浮层挡住末尾消息；Messenger_2 打开 AI 面板时通过 `_state_messenger_.fbAiRecommendBottomGapPx` 撑高。
   * @param {number} [explicitPx] 可选像素高度
   */
  const ensureMessageListBottomMargin = (explicitPx) => {
    const gapPx = resolveMessengerMessageListBottomGapPx(explicitPx);
    const searchRoot = getMessengerConversationSearchRoot();
    const items = getMessengerConversationMessageItems();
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

    const spacerSel = `[${MESSENGER_MSG_LIST_BOTTOM_SPACER_ATTR}]`;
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
      spacer.setAttribute(MESSENGER_MSG_LIST_BOTTOM_SPACER_ATTR, '1');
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
  ctx.MESSENGER_MSG_LIST_BOTTOM_GAP_PX = MESSENGER_MSG_LIST_BOTTOM_GAP_PX;
  ctx.getMessengerConversationSearchRoot = getMessengerConversationSearchRoot;
  ctx.getMessengerConversationMessageItems = getMessengerConversationMessageItems;


  /** 与主进程 `messenger_${userId}_${chatId}` 独立翻译配置主键一致；无 userId/chatId 时返回 null */
  ctx.buildMessengerTranslateSessionKey = () => {
    const uid = getContent_UserId();
    const cid = getContent_ChatId_CurrentChat();
    if (uid == null || uid === '' || cid == null || cid === '') return null;
    return `messenger_${String(uid)}_${cid}`;
  };
  ctx.getContent_FriendName_CurrentChat = getContent_FriendName_CurrentChat;
  ctx.getContent_FriendAvatar_CurrentChat = getContent_FriendAvatar_CurrentChat;
  ctx.getElement_FriendProfileLink_CurrentChat = getElement_FriendProfileLink_CurrentChat;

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
        source: 'electron/scripts/Messenger/Messenger_1_Bootstrap.js',
        triggeredAt: Date.now(),
      });
    } catch (error) {
      console.error('[Messenger_1_Bootstrap] ensure translate config failed:', error);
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
  const getMessengerComposerText = (sendBtnEl) => {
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
  ctx.getMessengerComposerText = getMessengerComposerText;

  /** 定位当前会话输入框 DOM（用于写入翻译后的内容）。 */
  const getMessengerComposerElement = (sendBtnEl) => {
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
  ctx.getMessengerComposerElement = getMessengerComposerElement;

  const clearComposerDomChildren = (composerEl) => {
    while (composerEl?.firstChild) {
      try {
        composerEl.removeChild(composerEl.firstChild);
      } catch (_) {
        break;
      }
    }
  };

  const focusMessengerComposerCaretEnd = (composerEl) => {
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
  const replaceMessengerComposerTextExclusive = (composerEl, text, { stepDelayMs = 80 } = {}) =>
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
            focusMessengerComposerCaretEnd(input);
            resolve(true);
          }, stepDelayMs);
        }, stepDelayMs);
      }, stepDelayMs);
    });

  const replaceMessengerComposerText = (composerEl, text) =>
    replaceMessengerComposerTextExclusive(composerEl, text, { stepDelayMs: 100 });

  const replaceMessengerComposerTextLight = (composerEl, text) =>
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
          focusMessengerComposerCaretEnd(input);
          resolve(true);
        } catch (_) {
          resolve(false);
        }
      };
      requestAnimationFrame(() => requestAnimationFrame(apply));
    });

  ctx.replaceMessengerComposerText = replaceMessengerComposerText;
  ctx.replaceMessengerComposerTextLight = replaceMessengerComposerTextLight;
  ctx.focusMessengerComposerCaretEnd = focusMessengerComposerCaretEnd;

  /** 判断当前焦点是否位于 Messenger 可编辑输入框内。 */
  const isMessengerComposerFocused = () => {
    const a = document.activeElement;
    if (!a) return false;
    if (a.getAttribute?.('role') === 'textbox' && a.isContentEditable) return true;
    return !!a.closest?.('[role="textbox"][contenteditable="true"]');
  };
  ctx.isMessengerComposerFocused = isMessengerComposerFocused;

  /** 同步 Messenger 个人在线状态/头像到主进程（用于卡片状态更新）。 */
  const syncMessengerProfileStatus = () => {
    try {
      const readSvgImageHref = (image) =>
        String(
          image?.getAttribute?.('xlink:href') ||
            image?.getAttribute?.('href') ||
            image?.href?.baseVal ||
            image?.href?.animVal ||
            ''
        ).trim();
      const isVisibleAvatarImage = (image) => {
        if (!image) return false;
        const href = readSvgImageHref(image);
        if (!href) return false;
        const rect = image.getBoundingClientRect?.();
        return !!rect && rect.width >= 16 && rect.height >= 16;
      };
      const pickVisibleLeftBottomAvatar = () => {
        const images = Array.from(document.querySelectorAll('svg image'));
        const candidates = images
          .filter(isVisibleAvatarImage)
          .map((image) => ({ image, rect: image.getBoundingClientRect() }))
          .filter(({ rect }) => rect.left <= 120 && rect.top >= window.innerHeight * 0.45)
          .sort((a, b) => a.rect.left - b.rect.left || b.rect.top - a.rect.top);
        return candidates[0]?.image || null;
      };

      const profileButton =
        document.querySelector('[aria-controls*="inbox_settings"][role="button"]') ||
        document.querySelector('[aria-controls*="inbox_settings"]') ||
        document.querySelector('[aria-label*="Settings" i][role="button"]') ||
        document.querySelector('[aria-haspopup="menu"][role="button"]');
      const profileImage =
        profileButton?.querySelector?.('svg image') ||
        profileButton?.querySelector?.('image') ||
        pickVisibleLeftBottomAvatar();
      console.log('profileButton', profileButton);
      console.log('profileImage', profileImage);

      let avatarUrl = readSvgImageHref(profileImage);
      if (!avatarUrl) {
        const fallbackImage = document.querySelector('div[aria-label][aria-haspopup="menu"][role="button"] svg image');
        avatarUrl = readSvgImageHref(fallbackImage);
      }
      if (!avatarUrl) return false;
      const isBlobAvatar = avatarUrl.startsWith('blob:');
      const isOnline = !!avatarUrl;
      const cardId = getCardId();
      const userId= ctx.getContent_UserId()
      const payload = {
        platform: 'Messenger',
        online: isOnline,
        avatarUrl: isBlobAvatar ? avatarUrl : avatarUrl,
        myPhone:  String(userId),
        unreadCount: 0,
      };
      if (cardId) payload.cardId = cardId;

      if (cardId && window.electronAPI?.notifyOnline) {
        window.electronAPI
          .notifyOnline(payload)
          .catch((error) => {
            console.error('[Messenger_1_Bootstrap] sync profile status failed:', error);
          });
        return true;
      }

      if (!window.electronAPI?.sendMsg) return;
      window.electronAPI
        .sendMsg(payload)
        .catch((error) => {
          console.error('[Messenger_1_Bootstrap] sync profile status failed:', error);
        });
      return true;
    } catch (error) {
      console.error('[Messenger_1_Bootstrap] sync profile status error:', error);
    }
    return false;
  };
  /** 页面就绪后短时重试同步在线状态，等待 Messenger 登录头像 DOM 渲染。 */
  const runProfileSyncOnPageReady = () => {
    const execute = () => {
      let attemptsLeft = 20;
      const retry = () => {
        attemptsLeft -= 1;
        const synced = syncMessengerProfileStatus();
        if (synced || attemptsLeft <= 0) return;
        window.setTimeout(retry, 500);
      };
      window.setTimeout(retry, 800);
    };
    if (document.readyState === 'complete') {
      execute();
      return;
    }
    window.addEventListener('load', execute, { once: true });
  };
  ctx.runProfileSyncOnPageReady = runProfileSyncOnPageReady;

  /** 通知外壳：Messenger URL / 会话线程变化（翻译独立配置主键 `messenger_${userId}_${chatId}` 与 drawerRightTranslateSetting 一致）。 */
  const emitMessengerUrlToShell = () => {
    try {
      const href = String(window.location?.href || '');
      const chatId = String(getContent_ChatId_CurrentChat() || '').trim();
      const uidRaw = getContent_UserId();
      const userId = uidRaw != null && uidRaw !== '' ? String(uidRaw) : '';
      const sessionKey =
        typeof ctx.getSessionKey === 'function'
          ? String(ctx.getSessionKey() || '').trim()
          : typeof ctx.buildMessengerTranslateSessionKey === 'function'
            ? String(ctx.buildMessengerTranslateSessionKey() || '').trim()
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
  ctx.addEventListenerOnRouteChange?.(emitMessengerUrlToShell);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => emitMessengerUrlToShell(), { once: true });
  } else {
    emitMessengerUrlToShell();
  }
  //全局，方便前端vue调用
  window.chat365_getSessionKey = () => {//全局获取sessionKey的函数
    if (window.__chat365_messenger_ctx?.buildMessengerTranslateSessionKey){
      const sessionKey = window.__chat365_messenger_ctx.buildMessengerTranslateSessionKey();
      return {
        sessionKey,
        platform: ctx.getPlatform() 
      }
    } 
    return null;
  };

})();

