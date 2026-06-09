/**
 * WhatsApp 注入链第 0 步：创建 __chat365_wa_ctx，并提供 WhatsApp Web 的 DOM / sessionKey 基础 API。
 */
(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  if (window._state_wa_?.bootstrap) return;
  (window._state_wa_ = window._state_wa_ || {}).bootstrap = true;

  const ipc = window.electronAPI.ipcRenderer;
  const ctx = (window.__chat365_wa_ctx = window.__chat365_wa_ctx || {});
  ctx.ipc = ipc;
  ctx.cardId = String(window.electronAPI?.cardId || '').trim();
  ctx.PLATFORM = 'whatsapp';
  ctx.SHELL_PLATFORM = 'WhatsApp';
  /** 获取当前平台标识（小写），用于 IPC 调用和配置查询 */
  ctx.getPlatform = () => String(ctx.PLATFORM).trim().toLowerCase();
  /** 带平台参数的 IPC invoke 封装：自动注入 platform 字段到 payload */
  ctx.invokeWithPlatform = (channel, payload) => {
    const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? { ...payload } : {};
    return ipc.invoke(channel, { ...data, platform: ctx.getPlatform() });
  };

  /** 清洗文本：移除零宽空格 ​、不间断空格   → 普通空格、\r\n → \n、去除首尾空白 */
  const cleanText = (value) =>
    String(value || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n/g, '\n')
      .trim();

  /** 安全读取 DOM 属性值，返回清洗后的字符串，元素不存在返回空串 */
  const safeAttr = (el, name) => String(el?.getAttribute?.(name) || '').trim();

  /** 获取 WhatsApp 聊天主面板 DOM 节点（#main） */
  const getElement_ChatMain = () =>
    document.querySelector('#main[data-testid="conversation-panel-wrapper"]') ||
    document.querySelector('#main');

  /** 获取普通消息输入框 DOM（contenteditable） */
  const getElement_ChatInput = () =>
    document.querySelector('[data-testid="conversation-compose-box-input"][contenteditable="true"]');

  /** 获取媒体附件 caption 输入框 DOM（contenteditable，上传图片/视频时的文字说明框） */
  const getElement_MediaCaptionInput = () =>
    document.querySelector('[data-testid="media-caption-input-container"][contenteditable="true"]');

  /** 获取多文件上传面板里的所有缩略图项（图片/视频/文件）。用于轮询逐个处理。 */
  const getElements_MediaUploadItems = () =>
    Array.from(document.querySelectorAll('div[draggable="true"][role="listitem"]'));

  /** 读取当前激活的缩略图索引。未找到时返回首项索引，便于后续容错。 */
  const getActiveMediaUploadIndex = () => {
    const items = getElements_MediaUploadItems();
    if (!items.length) return -1;
    const activeIdx = items.findIndex((item) => {
      const tab = item.querySelector('div[role="tab"]');
      if (!tab) return false;
      const selected = String(tab.getAttribute('aria-selected') || '').toLowerCase();
      if (selected === 'true') return true;
      const classes = String(tab.className || '');
      return /\bselected\b|\bactive\b/i.test(classes);
    });
    return activeIdx >= 0 ? activeIdx : 0;
  };

  /** 按索引切换多文件缩略图（模拟点击 tab 节点）。返回是否切换成功。 */
  const switchMediaUploadItemByIndex = (index) => {
    const items = getElements_MediaUploadItems();
    if (!items.length || index < 0 || index >= items.length) return false;
    const item = items[index];
    const tab = item?.querySelector?.('div[role="tab"]');
    const clickTarget = tab?.children?.[2] || tab || item;
    if (!clickTarget || typeof clickTarget.click !== 'function') return false;
    try {
      clickTarget.click();
      return true;
    } catch (_) {
      return false;
    }
  };

  /** 获取当前激活的输入框：媒体 caption 优先 → 普通输入框 → 兜底查找 */
  const getActiveComposerElement = () => {//支持两种方式，多媒体优先！！！
    const active = document.activeElement;
    if (active?.matches?.('[data-testid="media-caption-input-container"][contenteditable="true"]')) return active;
    if (active?.matches?.('[data-testid="conversation-compose-box-input"][contenteditable="true"]')) return active;
    return getElement_MediaCaptionInput() || getElement_ChatInput();
  };

  /** 获取输入框的 Lexical 外壳容器（.lexical-rich-text-input），用于定位输入区包裹层 */
  const getElement_ChatInputWrap = () =>
    getActiveComposerElement()?.closest?.('.lexical-rich-text-input') ||
    document.querySelector('[data-testid="compose-box"]') ||
    getActiveComposerElement()?.parentElement ||
    null;

  /** 获取聊天输入区整体容器（compose-box），用于挂载 UI 组件 */
  const getThreadComposer = () =>
    document.querySelector('[data-testid="compose-box"]') ||
    getElement_ChatInputWrap();

  /** 获取发送按钮 DOM：优先查找媒体发送图标 → footer 内 Send 按钮 → 全局兜底 */
  const getElement_ChatSendBtn = () => {
    const mediaSendIcon = document.querySelector('[data-testid="wds-ic-send-filled"]');
    const mediaSend = mediaSendIcon?.closest?.('[role="button"], button');
    if (mediaSend) return mediaSend;
    const footer = document.querySelector('footer');
    return (
      footer?.querySelector?.('button[aria-label="Send"]:not([disabled])') ||
      footer?.querySelector?.('button[aria-label="发送"]:not([disabled])') ||
      footer?.querySelector?.('[role="button"][aria-label^="Send"]') ||
      document.querySelector('button[aria-label="Send"]:not([disabled])')
    );
  };

  /** 读取输入框中的纯文本内容（克隆节点后移除 aria-hidden 子节点，避免翻译块污染） */
  const getComposerText = () => {
    const input = getActiveComposerElement();
    if (!input) return '';
    const clone = input.cloneNode(true);
    clone.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove());
    return cleanText(clone.innerText || clone.textContent || '');
  };

  /** 将光标定位到输入框末尾 */
  const focusComposerCaretEnd = (composerEl) => {
    const input = composerEl || getActiveComposerElement();
    if (!input || typeof input.focus !== 'function') return;
    try {
      input.focus();
      const range = document.createRange();
      range.selectNodeContents(input);
      range.collapse(false);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    } catch (_) {}
  };

  /** 清空 composer 的所有子节点（暴力清除 DOM，不影响 Lexical 内部状态） */
  const clearComposerDomChildren = (composerEl) => {
    while (composerEl?.firstChild) {
      try {
        composerEl.removeChild(composerEl.firstChild);
      } catch (_) {
        break;
      }
    }
  };

  /**
   * 全量替换输入框：先选中并删除（含 Lexical 内部状态），再 insertText 一次。
   * 禁止「先清 DOM + beforeinput + appendChild + input」——会导致 原文+译文+译文。
   */
  const replaceComposerText = (composerEl, text) =>
    new Promise((resolve) => {
      const input = composerEl || getActiveComposerElement();
      if (!input) {
        resolve(false);
        return;
      }
      const nextText = String(text || '');
      /** 全选输入框内容（Range API + execCommand 双保险） */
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
      /** 删除输入框中的全部内容（execCommand delete/cut + 暴力清 DOM） */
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
        return deleted;
      };
      /** 将文本写入输入框（execCommand insertText + 手动创建 TextNode 兜底 + 触发 input 事件） */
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
            focusComposerCaretEnd(input);
            resolve(true);
          }, 80);
        }, 120);
      }, 120);
    });

  /** 与全量替换相同；WhatsApp Lexical 不适用「轻量 DOM 写入」 */
  const replaceComposerTextLight = replaceComposerText;

  const getElement_CurrentChatHeaderName = () =>
    document.querySelector('[data-testid="conversation-info-header-chat-title"]') ||
    document.querySelector('[data-testid="conversation-info-header"] span[dir="auto"]');

  /** 标准化聊天 ID：移除非 ASCII 字符，首尾去下划线 */
  const normalizeChatId = (value) => cleanText(value).replace(/[^\dA-Za-z@._:+-]+/g, '_').replace(/^_+|_+$/g, '');

  /** 获取当前会话的聊天 ID（从 header 标题提取并标准化） */
  const getContent_ChatId_CurrentChat = () => {
    const title = safeAttr(getElement_CurrentChatHeaderName(), 'title') || cleanText(getElement_CurrentChatHeaderName()?.textContent);
    return normalizeChatId(title);
  };

  /** 获取当前登录用户 ID：从页面 HTML 中正则匹配 "me".id / USER_ID / wid */
  const getContent_UserId = () => {
    const html = document.documentElement?.innerHTML || '';
    const m =
      html.match(/"me"\s*:\s*\{[^}]*"id"\s*:\s*"([^"]+)"/) ||
      html.match(/"USER_ID"\s*:\s*"([^"]+)"/) ||
      html.match(/"wid"\s*:\s*"([^"]+)"/);
    return normalizeChatId(m?.[1] || 'web');
  };

  /** 获取当前聊天对象名称（从 header 标题提取） */
  const getContent_FriendName_CurrentChat = () =>
    safeAttr(getElement_CurrentChatHeaderName(), 'title') || cleanText(getElement_CurrentChatHeaderName()?.textContent);

  /** 获取当前聊天对象头像 URL */
  const getContent_FriendAvatar_CurrentChat = () => {
    const header = document.querySelector('[data-testid="conversation-header"]') || getElement_ChatMain();
    const img = header?.querySelector?.('img[src]');
    return String(img?.getAttribute('src') || img?.src || '').trim();
  };

  /** 获取左侧好友列表外层容器（#pane-side） */
  const getElement_FriendListWrap = () =>
    document.querySelector('#pane-side [data-testid="chat-list"]') ||
    document.querySelector('#pane-side') ||
    document.querySelector('[aria-label="Chat list"]');

  /** 获取左侧好友列表的所有列表项 DOM 数组 */
  const getElements_FriendListItem = () => {
    const wrap = getElement_FriendListWrap();
    if (!wrap) return [];
    return Array.from(wrap.querySelectorAll('[data-testid^="list-item-"]'));
  };

  /** 从好友列表项中获取昵称 DOM 节点 */
  const getElement_nickname_ByFriendListItem = (item) =>
    item?.querySelector?.('[data-testid="cell-frame-title"] span[title]') ||
    item?.querySelector?.('[data-testid="cell-frame-title"] span[dir="auto"]') ||
    item?.querySelector?.('span[title][dir="auto"]') ||
    null;

  /** 从好友列表项中获取头像 img DOM 节点 */
  const getElement_headImg_ByFriendListItem = (item) => item?.querySelector?.('img[src]') || null;

  /** 从好友列表项中解析聊天 ID：优先 data 属性 → 昵称 title/textContent */
  const getContent_ChatId_ByFriendListItem = (item) => {
    const rawStored = String(item?.getAttribute?.('chat_365_friend_item_raw_id') || '').trim();
    if (rawStored) return normalizeChatId(rawStored);
    const stored = String(item?.getAttribute?.('chat_365_friend_item_id') || '').trim();
    if (stored && !stored.startsWith('whatsapp:')) return normalizeChatId(stored);
    const nick = getElement_nickname_ByFriendListItem(item);
    return normalizeChatId(safeAttr(nick, 'title') || cleanText(nick?.textContent));
  };

  /** 获取当前所有可见好友列表项的聊天 ID 数组（去重） */
  const getContent_AllChatId = () => {
    const seen = new Set();
    const ids = [];
    getElements_FriendListItem().forEach((item) => {
      const id = getContent_ChatId_ByFriendListItem(item);
      if (!id || seen.has(id)) return;
      seen.add(id);
      ids.push(id);
    });
    return ids;
  };

  /** 根据 chatId 查找对应的好友列表项 DOM：支持 whatsapp: 前缀 和 纯号码格式 */
  const getElement_FriendListItem_ByChatId = (chatId) => {
    const raw = String(chatId || '').trim();
    if (!raw) return null;
    if (raw.startsWith('whatsapp:')) {
      return (
        getElements_FriendListItem().find((item) => {
          const stored = String(item?.getAttribute?.('chat_365_friend_item_id') || '').trim();
          if (stored === raw) return true;
          const sk =
            typeof ctx.resolveSessionKeyForFriendListItem === 'function'
              ? String(ctx.resolveSessionKeyForFriendListItem(item) || '').trim()
              : '';
          return sk === raw;
        }) || null
      );
    }
    const id = normalizeChatId(raw);
    return (
      getElements_FriendListItem().find((item) => {
        const sessionKey = String(item?.getAttribute?.('chat_365_friend_item_id') || '').trim();
        if (sessionKey === raw || (sessionKey.startsWith('whatsapp:') && sessionKey === raw)) return true;
        const rawId = String(item?.getAttribute?.('chat_365_friend_item_raw_id') || '').trim();
        if (rawId && normalizeChatId(rawId) === id) return true;
        return getContent_ChatId_ByFriendListItem(item) === id;
      }) || null
    );
  };

  /** 获取当前会话的所有消息项 DOM 数组 */
  const getConversationMessageItems = () =>
    Array.from((getElement_ChatMain() || document).querySelectorAll('[data-testid^="conv-msg-"]'));

  /** #main 内用于调节消息列表与输入区间距的占位 div（原 height:0） */
  const WA_MAIN_COMPOSE_SPACER_ID = 'chat365-wa-main-compose-spacer';
  const WA_MAIN_COMPOSE_SPACER_ATTR = 'data-chat365-wa-main-compose-spacer';

  const findMainComposeSpacer = () => {
    const main = getElement_ChatMain();
    if (!main) return null;
    const byId = document.getElementById(WA_MAIN_COMPOSE_SPACER_ID);
    if (byId && main.contains(byId)) return byId;
    const byAttr = main.querySelector(`[${WA_MAIN_COMPOSE_SPACER_ATTR}="1"]`);
    if (byAttr) return byAttr;
    for (const child of main.children) {
      if (child.tagName !== 'DIV') continue;
      const styleAttr = String(child.getAttribute('style') || '');
      if (/height\s*:\s*0(px)?\s*;?/i.test(styleAttr)) return child;
    }
    return null;
  };

  /** 确保 main compose spacer 存在并已标记（幂等），返回 spacer 节点 */
  const ensureMainComposeSpacer = () => {
    const el = findMainComposeSpacer();
    if (!el) return null;
    if (el.id !== WA_MAIN_COMPOSE_SPACER_ID) el.id = WA_MAIN_COMPOSE_SPACER_ID;
    el.setAttribute(WA_MAIN_COMPOSE_SPACER_ATTR, '1');
    el.setAttribute('aria-hidden', 'true');
    return el;
  };

  /** 设置 main compose spacer 的高度（px），用于调节消息列表与输入区间距 */
  const setMainComposeSpacerHeight = (heightPx) => {
    const el = ensureMainComposeSpacer();
    if (!el) return false;
    const px = Math.max(0, Math.round(Number(heightPx) || 0));
    el.style.height = `${px}px`;
    return true;
  };

  /** WhatsApp 会话消息列表滚动容器选择器（虚拟列表外层，优先用于滚底） */
  const WA_CONVERSATION_MESSAGES_SCROLL_SEL =
    'div[data-scrolltracepolicy="wa.web.conversation.messages"]';

  /** 获取当前会话的消息列表滚动容器 */
  const getWhatsAppConversationMessagesScrollEl = () =>
    document.querySelector(WA_CONVERSATION_MESSAGES_SCROLL_SEL);

  /**
   * 将指定消息列表容器滚到最底部。
   * 使用 requestAnimationFrame 等待布局更新后再 scrollTo，避免高度未算完滚不到底。
   * @param {HTMLElement|null} el
   * @returns {boolean} 是否已发起滚动
   */
  const scrollWhatsAppConversationMessagesEl = (el) => {
    if (!el) return false;
    requestAnimationFrame(() => {
      try {
        el.scrollTo(0, el.scrollHeight);
      } catch (_) {
        try {
          el.scrollTop = el.scrollHeight;
        } catch (_) {}
      }
    });
    return true;
  };

  /**
   * 将会话消息区滚到底部（发送成功、插入译文等场景通用）。
   * 优先 scrolltracepolicy 容器；失败则依次尝试「回到底部」按钮、最后一条消息、主区域 overflow 容器。
   */
  const scrollWhatsAppConversationToBottom = () => {
    const messagesScrollEl = getWhatsAppConversationMessagesScrollEl();
    if (scrollWhatsAppConversationMessagesEl(messagesScrollEl)) return;

    const scrollDownBtn =
      document.querySelector('[data-testid="chat-composer-scroll-to-bottom"]') ||
      document.querySelector('span[data-icon="chevron-down"]')?.closest('button, [role="button"]');
    if (scrollDownBtn) {
      try {
        scrollDownBtn.click();
      } catch (_) {}
      return;
    }
    const messages = getConversationMessageItems();
    if (messages.length) {
      try {
        messages[messages.length - 1].scrollIntoView({ behavior: 'instant', block: 'end' });
      } catch (_) {}
      return;
    }
    const main = getElement_ChatMain();
    if (!main) return;
    for (const div of main.querySelectorAll('div')) {
      const { overflowY } = window.getComputedStyle(div);
      if (overflowY !== 'auto' && overflowY !== 'scroll') continue;
      if (div.scrollHeight <= div.clientHeight) continue;
      div.scrollTop = div.scrollHeight;
      break;
    }
  };

  /**
   * 延迟多次滚底，适配 DOM 更新与新消息高度变化。
   * 发送成功、译文块插入、翻译面板撑高底部留白等场景请用此方法。
   */
  const scheduleScrollWhatsAppConversationToBottom = () => {
    const run = () => scrollWhatsAppConversationToBottom();
    requestAnimationFrame(() => requestAnimationFrame(run));
    window.setTimeout(run, 60);
    window.setTimeout(run, 280);
  };

  /** 判断文本是否为纯数字（含空格），用于跳过纯数字消息的翻译 */
  const isPureNumberText = (text) => /^\d[\d\s]*$/.test(cleanText(text));
  /** 判断文本是否仅由 emoji 组成（支持肤色修饰符、国旗序列、零宽连接符），用于跳过纯表情消息的翻译 */
  const isPureEmojiText = (text) => {
      const compact = cleanText(text).replace(/\s+/g, '');
      if (!compact) return false;
      // 支持：肤色 U+1F3FB–FF、国旗区域指示符 U+1F1E6–FF 均非 Extended_Pictographic，需单独分支
      const emojiUnit =
        '(?:\\p{Extended_Pictographic}(?:\\uFE0F|\\uFE0E)?(?:[\\u{1F3FB}-\\u{1F3FF}])?' +
        '(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F|\\uFE0E)?(?:[\\u{1F3FB}-\\u{1F3FF}])?)*' +
        '|[\\u{1F1E6}-\\u{1F1FF}]{2})';
      return new RegExp(`^${emojiUnit}+$`, 'u').test(compact);
  };

  /** 消息列表：整类消息体不参与接收侧翻译（后续在此追加 testId / selector） */
  const WA_MSG_BODY_NO_TRANSLATE_RULES = [
    { testId: 'vcard-msg' }, // 名片消息
    { testId: 'msg-notification-container' }, // 新联系人卡片等系统通知体
    { testId: 'fmx-card-trust-signals' }, // 新联系人卡片：Not a contact / 无共同群组
    { selector: '[aria-label="Profile picture. Click to view contact info"]' },
  ];
  const shouldSkipMsgListTranslation = (messageItem) => {
    if (!messageItem) return true;
    const root = messageItem.querySelector?.('[data-testid="msg-container"]') || messageItem;
    for (const rule of WA_MSG_BODY_NO_TRANSLATE_RULES) {
      if (rule.testId && root.querySelector?.(`[data-testid="${rule.testId}"]`)) return true;
      if (rule.selector && root.querySelector?.(rule.selector)) return true;
    }
    return false;
  };

  Object.assign(ctx, {
    getElement_ChatMain,
    getElement_ChatInput,
    getElement_MediaCaptionInput,
    getElements_MediaUploadItems,
    getActiveMediaUploadIndex,
    switchMediaUploadItemByIndex,
    getElement_ChatInputWrap,
    getElement_ChatSendBtn,
    getThreadComposer,
    getWhatsAppComposerElement: getActiveComposerElement,
    getWhatsAppComposerText: getComposerText,
    replaceWhatsAppComposerText: replaceComposerText,
    replaceWhatsAppComposerTextLight: replaceComposerTextLight,
    focusChatInputCaretEnd: () => focusComposerCaretEnd(),
    isWhatsAppComposerFocused: () => document.activeElement === getActiveComposerElement(),
    getContent_UserId,
    getContent_ChatId_CurrentChat,
    getContent_FriendName_CurrentChat,
    getContent_FriendAvatar_CurrentChat,
    getElement_CurrentChatHeaderName,
    getElement_FriendListWrap,
    getElements_FriendListItem,
    getElement_FriendListItem_ByChatId,
    getElement_nickname_ByFriendListItem,
    getElement_headImg_ByFriendListItem,
    getContent_ChatId_ByFriendListItem,
    getContent_AllChatId,
    getWhatsAppConversationMessageItems: getConversationMessageItems,
    findMainComposeSpacer,
    ensureMainComposeSpacer,
    setMainComposeSpacerHeight,
    WA_CONVERSATION_MESSAGES_SCROLL_SEL,
    getWhatsAppConversationMessagesScrollEl,
    scrollWhatsAppConversationMessagesEl,
    scrollWhatsAppConversationToBottom,
    scheduleScrollWhatsAppConversationToBottom,
    WA_MAIN_COMPOSE_SPACER_ID,
    isPureNumberText,
    isPureEmojiText,
    WA_MSG_BODY_NO_TRANSLATE_RULES,
    shouldSkipMsgListTranslation,
    shouldSkipTranslateContent: (text) => {
      const trimmed = cleanText(text);
      return !!trimmed && (isPureNumberText(trimmed) || isPureEmojiText(trimmed));
    },
  });

  let accountInfoCache = null;
  /**
   * 获取当前登录账号信息（带缓存）
   * 优先调用 electronAPI.getUserInfo()，其次通过 IPC invoke 通用路径
   * @param {object} [opts]
   * @param {boolean} [opts.force=false] - 是否强制刷新缓存
   * @returns {Promise<object|null>} 账号信息对象
   */
  ctx.fetchAccountInfo = async ({ force = false } = {}) => {
    if (!force && accountInfoCache) return accountInfoCache;
    try {
      const res =
        typeof window.electronAPI?.getUserInfo === 'function'
          ? await window.electronAPI.getUserInfo()
          : await ctx.invokeWithPlatform('controller.login.getUserInfo', {});
      accountInfoCache = res?.data && typeof res.data === 'object' ? res.data : null;
      return accountInfoCache;
    } catch (_) {
      return accountInfoCache;
    }
  };

  /**
   * 向 Electron 外壳发送当前 WhatsApp 会话的 URL、chatId、sessionKey
   * 用于前端侧边栏同步当前活跃会话信息
   */
  ctx.emitWhatsAppUrlToShell = () => {
    try {
      const chatId = String(getContent_ChatId_CurrentChat() || '').trim();
      const sessionKeyNew = String(ctx.buildWhatsAppTranslateSessionKey?.() || '').trim();
      const shellSessionKey = String(ctx.resolveShellSessionKey?.() || '').trim();
      ipc.send('webview-url-changed', {//后期考虑合并
        platform: ctx.SHELL_PLATFORM,
        href: String(window.location?.href || ''),
        chatId,
        userId: String(getContent_UserId() || ''),
        sessionKey: shellSessionKey || sessionKeyNew,
      });
      if (!shellSessionKey) return;
      ipc.send('chat-id-change', {//后期考虑合并
        platform: ctx.SHELL_PLATFORM,
        chatId,
        sessionKey: shellSessionKey,
        conversationId: shellSessionKey,
      });
    } catch (_) {}
  };

  /**
   * 全局函数：对外暴露新版 sessionKey（使用 buildWhatsAppTranslateSessionKey，更稳健的多源探测）
   * @returns {{ sessionKey: string, platform: string }|null}
   */
  window.chat365_getSessionKey_new = () => {
    const sessionKey = String(ctx.buildWhatsAppTranslateSessionKey?.() || '').trim();
    return sessionKey ? { sessionKey, platform: ctx.getPlatform() } : null;
  };

  // --- 旧版 whatsAppV1 同款 sessionKey（whatsapp:我的号:对方号），与历史独立配置兼容 ---
  /**
   * [旧版] 清洗 chatId：去掉 default 值、保留已是 whatsapp: 前缀的完整 key、空格标准化
   * @param {string} chatId - 原始聊天标识
   * @returns {string} 清洗后的 chatId
   */
  const old_normalizeWhatsAppChatId = (chatId) => {
    const raw = String(chatId || '').trim();
    if (!raw || raw === 'default') return '';
    if (raw.startsWith('whatsapp:')) return raw;
    return raw.replace(/\s+/g, ' ');
  };

  /**
   * [旧版] 对无法当号码的会话标识做 URI 编码，用于构建 sessionKey 的 raw 段
   * @param {string} value - 会话标识原始值
   * @returns {string} URI 编码后的字符串
   */
  const old_encodeWhatsAppSessionPart = (value) => {
    const normalized = String(value || '').trim();
    if (!normalized) return '';
    return encodeURIComponent(normalized);
  };

  /**
   * [旧版] 从 localStorage 读取当前登录账号的手机号
   * 探测顺序：last-wid-md → last-wid → last_known_my_phone
   * 自动补全 + 前缀（11 位以上纯数字自动加 +）
   * @returns {string} 手机号字符串
   */
  const old_getMyPhone = () => {
    let myPhone = '';
    try {
      const lastWidMd = localStorage.getItem('last-wid-md') || localStorage.getItem('last-wid');
      if (lastWidMd) {
        const cleanStr = String(lastWidMd).replace(/"/g, '');
        const match = cleanStr.match(/^(\+?\d+)/);
        if (match?.[1]) myPhone = match[1];
      }
    } catch (_) {}
    if (!myPhone) {
      try {
        myPhone = localStorage.getItem('last_known_my_phone') || '';
      } catch (_) {}
    }
    if (myPhone && !myPhone.startsWith('+') && myPhone.length >= 11) {
      myPhone = `+${myPhone}`;
    }
    return myPhone;
  };

  /**
   * [旧版] 将 chatId 拼成旧版 sessionKey 格式：whatsapp:本机号:对方号
   * 无号码时使用 raw 段：whatsapp:本机号:raw:编码后的名称
   * @param {string} chatId - 聊天标识
   * @returns {string} sessionKey
   */
  const old_formatSessionId = (chatId) => {
    const normalizedChatId = old_normalizeWhatsAppChatId(chatId);
    if (!normalizedChatId) return '';
    if (normalizedChatId.startsWith('whatsapp:')) return normalizedChatId;
    const myPhone = String(old_getMyPhone() || '').replace(/\D/g, '') || 'unknown';
    const contactPhone = normalizedChatId.replace(/\D/g, '');
    if (contactPhone) return `whatsapp:${myPhone}:${contactPhone}`;
    const encodedRawId = old_encodeWhatsAppSessionPart(normalizedChatId);
    return encodedRawId ? `whatsapp:${myPhone}:raw:${encodedRawId}` : '';
  };

  /**
   * [旧版] 从消息/列表节点的 data-id 字符串中解析 JID（xxx@xxx.xxx）或电话号码
   * @param {string} dataId - data-id 属性值
   * @returns {string|null} 解析出的 chatId
   */
  const old_extractChatIdFromDataId = (dataId) => {
    const raw = String(dataId || '').trim();
    if (!raw) return null;
    // 尝试匹配 JID 格式：xxx@xxx.xxx
    const jidMatch = raw.match(/([0-9A-Za-z._:+-]+@[0-9A-Za-z.-]+)/);
    if (jidMatch?.[1]) return jidMatch[1];
    // 尝试匹配带 + 前缀的电话号码
    const phoneMatch = raw.match(/\+\d[\d\s-]+/);
    if (phoneMatch) {
      const cleanPhone = phoneMatch[0].replace(/[\s-]/g, '');
      if (cleanPhone.length >= 8) return cleanPhone;
    }
    // 兜底：提取 8 位以上纯数字
    const digits = raw.replace(/[^\d]/g, '');
    if (digits.length >= 8) return digits.startsWith('+') ? digits : `+${digits}`;
    return raw;
  };

  /**
   * [旧版] 从联系人标题解析 chatId：优先号码 → 昵称映射表 → name: 前缀占位
   * @param {string} title - 联系人标题
   * @returns {string|null} 解析出的 chatId
   */
  const old_resolveChatIdFromTitle = (title) => {
    const normalizedTitle = String(title || '').trim();
    if (!normalizedTitle) return null;
    // 优先：标题中包含国际号码格式
    const phoneMatch = normalizedTitle.match(/\+\d[\d\s-]+/);
    if (phoneMatch) {
      const cleanPhone = phoneMatch[0].replace(/[\s-]/g, '');
      if (cleanPhone.length >= 8) return cleanPhone;
    }
    // 次优：通过 window 全局函数查找映射
    const mappedChatId =
      typeof window.getNameToChatId === 'function' ? window.getNameToChatId(normalizedTitle) : null;
    if (mappedChatId) return mappedChatId;
    const mappedPhone =
      typeof window.getNameToPhone === 'function' ? window.getNameToPhone(normalizedTitle) : null;
    if (mappedPhone) return mappedPhone;
    // 再次：标题本身就是号码
    const digits = normalizedTitle.replace(/[^\d]/g, '');
    if (digits.length >= 8) return digits.startsWith('+') ? digits : `+${digits}`;
    // 兜底：name: 前缀占位
    return `name:${normalizedTitle}`;
  };

  /**
   * [旧版] 从左侧会话列表某一项 DOM 的 title 或 data-id 属性解析对方 chatId
   * @param {HTMLElement} node - 列表项 DOM 节点
   * @returns {string|null} 解析出的 chatId
   */
  const old_getChatIdFromNode = (node) => {
    if (!node) return null;
    const titleSpan = node.querySelector('span[title]');
    if (titleSpan) {
      const title =
        titleSpan.getAttribute('data-original-title') || titleSpan.getAttribute('title') || '';
      const idFromTitle = old_resolveChatIdFromTitle(title);
      if (idFromTitle) return idFromTitle;
    }
    const dataId = (node.matches?.('[data-id]') ? node : node.querySelector?.('[data-id]'))?.getAttribute?.(
      'data-id',
    );
    if (dataId) {
      const idFromDataId = old_extractChatIdFromDataId(dataId);
      if (idFromDataId) return idFromDataId;
    }
    return null;
  };

  /**
   * [旧版] 多源探测当前会话的 chatId
   * 探测顺序：聊天头 header title → 选中列表项 → 消息 data-id → 标题兜底 → 'default'
   * @returns {string} chatId
   */
  const old_getCurrentChatId = () => {
    const headerTitleNode =
      document.querySelector('#main header [title]') ||
      document.querySelector('#main header [data-testid="conversation-info-header-chat-title"]') ||
      document.querySelector('header [data-testid="conversation-info-header-chat-title"]');
    if (headerTitleNode) {
      const fullTitle = headerTitleNode.getAttribute('title') || headerTitleNode.textContent || '';
      const idFromTitle = old_resolveChatIdFromTitle(fullTitle);
      if (idFromTitle && !String(idFromTitle).startsWith('name:')) return idFromTitle;
    }
    const activeChat = document.querySelector('div[aria-selected="true"]');
    if (activeChat) {
      const idFromNode = old_getChatIdFromNode(activeChat);
      if (idFromNode) return idFromNode;
    }
    const msgNode = document.querySelector('#main div[data-id]');
    if (msgNode) {
      const idFromDataId = old_extractChatIdFromDataId(msgNode.getAttribute('data-id'));
      if (idFromDataId) return idFromDataId;
    }
    if (headerTitleNode) {
      const fullTitle = headerTitleNode.getAttribute('title') || headerTitleNode.textContent || '';
      const fallbackTitleId = old_resolveChatIdFromTitle(fullTitle);
      if (fallbackTitleId) return fallbackTitleId;
    }
    return 'default';
  };

  /**
   * [旧版] 读取脚本缓存的 currentChatId（_state_wa_ / _chat365_state），无则返回空串
   * @returns {string} 缓存的 chatId
   */
  const old_getCachedCurrentChatId = () =>
    String(
      window._state_wa_?.currentChatId ||
        window._chat365_state?.currentChatId ||
        '',
    ).trim();

  /** 当前会话翻译 sessionKey（与 window.chat365_getSessionKey 同规则：whatsapp:本机号:对方号） */
  ctx.buildWhatsAppTranslateSessionKey = () => {
    const rawChatId = old_getCachedCurrentChatId() || old_getCurrentChatId();
    const sessionKey = old_formatSessionId(rawChatId);
    return sessionKey || null;
  };
  /** @deprecated 请使用 buildWhatsAppTranslateSessionKey */
  ctx.buildWhatsAppTranslateSessionKeyOld = () => ctx.buildWhatsAppTranslateSessionKey();
  /** [调试] 暴露旧版 getCurrentChatId 到 ctx */
  ctx.old_getCurrentChatId = old_getCurrentChatId;
  /** [调试] 暴露旧版 formatSessionId 到 ctx */
  ctx.old_formatSessionId = old_formatSessionId;
  /** [调试] 暴露旧版 getMyPhone 到 ctx */
  ctx.old_getMyPhone = old_getMyPhone;

  /**
   * 全局函数：对外暴露旧版 sessionKey（含 platform），与 whatsAppV1 的 chat365_getSessionKey 格式一致
   * @returns {{ sessionKey: string, platform: string }|null}
   */
  window.chat365_getSessionKey = () => {
    try {
      const rawChatId = old_getCachedCurrentChatId() || old_getCurrentChatId();
      const sessionKey = old_formatSessionId(rawChatId);
      if (!sessionKey) return null;
      return {
        sessionKey,
        platform: 'whatsapp',
      };
    } catch (error) {
      console.error('chat365_getSessionKey_old failed:', error);
      return null;
    }
  };

  /**
   * 解析当前会话的 shell sessionKey（用于 IPC 上报外壳时与 window.chat365_getSessionKey().sessionKey 保持一致）
   * @returns {string} sessionKey
   */
  ctx.resolveShellSessionKey = () => {
    try {
      const r = window.chat365_getSessionKey();
      return String(r?.sessionKey || '').trim();
    } catch (_) {
      return '';
    }
  };

  /**
   * 列表项原始 chatId（号码/JID/name:），与 sessionKey 分离存储
   * 多源探测：data 属性 → DOM title/data-id → 昵称节点 → 兜底 title
   * @param {HTMLElement} item - 好友列表项 DOM
   * @returns {string} 原始 chatId
   */
  ctx.getContent_RawChatId_ByFriendListItem = (item) => {
    if (!item) return '';
    const rawStored = String(item.getAttribute?.('chat_365_friend_item_raw_id') || '').trim();
    if (rawStored) return old_normalizeWhatsAppChatId(rawStored) || rawStored;
    const fromNode = old_getChatIdFromNode(item);
    if (fromNode) return String(fromNode).trim();
    const nick = getElement_nickname_ByFriendListItem(item);
    const sys = String(nick?.getAttribute?.('data-chat365-wa-system-name') || '').trim();
    const title = sys || safeAttr(nick, 'title') || cleanText(nick?.textContent);
    return old_resolveChatIdFromTitle(title) || String(title || '').trim();
  };

  /** 与 window.chat365_getSessionKey 同规则，为左侧单条会话生成 appId/sessionKey。 */
  ctx.resolveSessionKeyForFriendListItem = (item) => {
    if (!item) return '';
    const stored = String(item.getAttribute?.('chat_365_friend_item_id') || '').trim();
    if (stored.startsWith('whatsapp:')) return stored;
    const raw = ctx.getContent_RawChatId_ByFriendListItem(item);
    return raw ? String(old_formatSessionId(raw) || '').trim() : '';
  };
})();
