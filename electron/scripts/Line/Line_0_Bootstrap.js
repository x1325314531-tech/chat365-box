/**
 * Line injection step 0: create __chat365_line_ctx and provide composer helpers.
 */
(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  if (window._state_line_?.bootstrap) return;
  (window._state_line_ = window._state_line_ || {}).bootstrap = true;

  const ipc = window.electronAPI.ipcRenderer;
  const ctx = (window.__chat365_line_ctx = window.__chat365_line_ctx || {});
  ctx.ipc = ipc;
  ctx.PLATFORM = 'line';
  ctx.SHELL_PLATFORM = 'Line';
  ctx.getPlatform = () => String(ctx.PLATFORM).trim().toLowerCase();
  ctx.invokeWithPlatform = (channel, payload) => {
    const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? { ...payload } : {};
    return ipc.invoke(channel, { ...data, platform: ctx.getPlatform() });
  };

  const normalizeText = (value) =>
    String(value || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n/g, '\n')
      .trimEnd();

  const LINE_EDITOR_AREA_SELECTOR = 'div[class*="chatroomEditor-module__editor_area__"]';
  const LINE_TEXTAREA_EX_SELECTOR = [
    'textarea-ex.text[class*="chatroomEditor-module__textarea__"]',
    'textarea-ex[class*="chatroomEditor-module__textarea__"]',
    'textarea-ex[placeholder="输入消息"]',
    'textarea-ex[inputmode="text"]',
  ].join(',');
  const LINE_ACTION_BOX_SELECTOR = 'div[class*="actionGroup-module__action_box__"]';
  const LINE_MSG_LIST_BOTTOM_SPACER_ATTR = 'data-chat365-line-msglist-bottom-spacer';
  const LINE_MSG_LIST_BOTTOM_GAP_PX = 30;

  const isVisible = (el) => {
    if (!el || !document.contains(el instanceof ShadowRoot ? el.host : el)) return false;
    const target = el instanceof ShadowRoot ? el.host : el;
    const rect = target.getBoundingClientRect?.();
    return !!rect && rect.width > 0 && rect.height > 0;
  };

  const getTextareaExHost = () => {
    const scoped = Array.from(document.querySelectorAll(`${LINE_EDITOR_AREA_SELECTOR} ${LINE_TEXTAREA_EX_SELECTOR}`));
    const fallback = Array.from(document.querySelectorAll(LINE_TEXTAREA_EX_SELECTOR));
    return scoped.find((el) => isVisible(el)) || fallback.find((el) => isVisible(el)) || null;
  };

  const getShadowTextarea = (host) => {
    try {
      return host?.shadowRoot?.querySelector?.('textarea[part="input"].input, textarea[part="input"], textarea.input, textarea');
    } catch (_) {
      return null;
    }
  };

  const getElement_ChatInput = () => {
    const host = getTextareaExHost();
    const shadowTextarea = getShadowTextarea(host);
    if (shadowTextarea) return shadowTextarea;
    if (host) return host;
    return (
      Array.from(document.querySelectorAll('textarea:not([disabled])')).find((el) => isVisible(el)) ||
      Array.from(document.querySelectorAll('[contenteditable="true"][role="textbox"], [contenteditable="true"]')).find((el) =>
        isVisible(el),
      ) ||
      Array.from(document.querySelectorAll('input[type="text"]:not([disabled])')).find((el) => isVisible(el)) ||
      null
    );
  };

  const getInputHost = (input) => {
    if (!input) return null;
    const root = input.getRootNode?.();
    return root instanceof ShadowRoot ? root.host : input;
  };

  const findComposerWrapFrom = (node) => {
    let cur = getInputHost(node);
    for (let i = 0; i < 8 && cur; i += 1) {
      if (!(cur instanceof HTMLElement)) break;
      const rect = cur.getBoundingClientRect?.();
      if (rect && rect.width >= 220 && rect.height >= 32) return cur;
      cur = cur.parentElement;
    }
    return getInputHost(node);
  };

  const findNamedComposerWrapFrom = (node) => {
    let cur = getInputHost(node);
    for (let i = 0; i < 8 && cur; i += 1) {
      if (!(cur instanceof HTMLElement)) break;
      const cls = String(cur.className || '').toLowerCase();
      if (cls.includes('compose') || cls.includes('input') || cls.includes('message') || cls.includes('chat')) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  };

  const getElement_ChatInputWrap = () => {
    const input = getElement_ChatInput();
    if (!input) return null;
    const host = getInputHost(input);
    return (
      host?.closest?.(LINE_EDITOR_AREA_SELECTOR) ||
      host?.closest?.('form') ||
      findNamedComposerWrapFrom(host) ||
      findComposerWrapFrom(host)
    );
  };

  const getThreadComposer = () => getElement_ChatInputWrap();

  const getElement_ChatSendBtn = () => {
    const input = getElement_ChatInput();
    const host = getInputHost(input);
    const actionBox =
      host?.closest?.(LINE_EDITOR_AREA_SELECTOR)?.querySelector?.(LINE_ACTION_BOX_SELECTOR) ||
      document.querySelector(LINE_ACTION_BOX_SELECTOR);
    if (!actionBox) return null;
    return (
      Array.from(actionBox.querySelectorAll('button:not([disabled]), [role="button"]:not([aria-disabled="true"])')).find((el) => {
        if (!isVisible(el)) return false;
        const text = [
          el.getAttribute?.('aria-label'),
          el.getAttribute?.('title'),
          el.getAttribute?.('data-testid'),
          el.className,
          el.textContent,
        ]
          .map((value) => String(value || '').toLowerCase())
          .join(' ');
        return /\bsend\b|submit/.test(text);
      }) || null
    );
  };

  const getLineComposerText = () => {
    const input = getElement_ChatInput();
    const host = getInputHost(input);
    if (!input) return '';
    if ('value' in input) return normalizeText(input.value);
    if (host && 'value' in host) return normalizeText(host.value);
    if (host && 'rawValue' in host) return normalizeText(host.rawValue);
    return normalizeText(input.innerText || input.textContent || host?.textContent || '');
  };

  const dispatchInputLikeEvent = (el, type, text, inputType) => {
    try {
      el.dispatchEvent(
        new InputEvent(type, {
          bubbles: true,
          cancelable: type === 'beforeinput',
          composed: true,
          data: text,
          inputType,
        }),
      );
      return true;
    } catch (_) {
      try {
        el.dispatchEvent(new Event(type, { bubbles: true, cancelable: type === 'beforeinput', composed: true }));
        return true;
      } catch (_) {}
    }
    return false;
  };

  const dispatchComposerInput = (el, text, inputType = 'insertText') => {
    dispatchInputLikeEvent(el, 'beforeinput', text, inputType);
    dispatchInputLikeEvent(el, 'input', text, inputType);
    try {
      el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    } catch (_) {}
  };

  const dispatchComposerKey = (el, type, key, init = {}) => {
    try {
      const code = key === 'Enter' ? 'Enter' : key.length === 1 ? `Key${key.toUpperCase()}` : key;
      el.dispatchEvent(
        new KeyboardEvent(type, {
          key,
          code,
          keyCode: key === 'Enter' ? 13 : 0,
          which: key === 'Enter' ? 13 : 0,
          bubbles: true,
          cancelable: true,
          composed: true,
          ...init,
        }),
      );
      return true;
    } catch (_) {
      return false;
    }
  };

  const setNativeValue = (el, value) => {
    if (!el) return false;
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : el instanceof HTMLInputElement
          ? HTMLInputElement.prototype
          : Object.getPrototypeOf(el);
    const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
    if (descriptor?.set) {
      descriptor.set.call(el, value);
      return true;
    }
    if ('value' in el) {
      el.value = value;
      return true;
    }
    return false;
  };

  const syncTextareaExHostValue = (host, text) => {
    if (!host || host === document || host === window) return;
    try {
      if ('rawValue' in host) host.rawValue = text;
      if ('value' in host) host.value = text;
      host.setAttribute?.('data-is-empty', text ? 'false' : 'true');
      dispatchComposerInput(host, text, text ? 'insertFromPaste' : 'deleteContentBackward');
    } catch (_) {}
  };

  const replaceTextareaValueLikeUserInput = (input, host, nextText) => {
    input.focus?.();
    const oldValue = String(input.value || '');
    try {
      input.setSelectionRange?.(0, oldValue.length);
    } catch (_) {}
    dispatchComposerKey(input, 'keydown', 'Backspace');
    dispatchInputLikeEvent(input, 'beforeinput', '', 'deleteContentBackward');
    setNativeValue(input, '');
    dispatchInputLikeEvent(input, 'input', '', 'deleteContentBackward');
    dispatchComposerKey(input, 'keyup', 'Backspace');

    dispatchComposerKey(input, 'keydown', nextText.slice(-1) || 'Process');
    dispatchInputLikeEvent(input, 'beforeinput', nextText, 'insertFromPaste');
    setNativeValue(input, nextText);
    dispatchInputLikeEvent(input, 'input', nextText, 'insertFromPaste');
    dispatchComposerKey(input, 'keyup', nextText.slice(-1) || 'Process');
    try {
      input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    } catch (_) {}
    syncTextareaExHostValue(host, nextText);
    const len = nextText.length;
    try {
      input.setSelectionRange?.(len, len);
    } catch (_) {}
    return true;
  };

  const dispatchEnterKey = (el, type) => {
    try {
      el.dispatchEvent(
        new KeyboardEvent(type, {
          key: 'Enter',
          code: 'Enter',
          keyCode: 13,
          which: 13,
          bubbles: true,
          cancelable: true,
          composed: true,
        }),
      );
      return true;
    } catch (_) {
      return false;
    }
  };

  const sendLineComposerByEnter = () => {
    const input = getElement_ChatInput();
    if (!input) return false;
    try {
      input.focus?.();
      dispatchEnterKey(input, 'keydown');
      dispatchEnterKey(input, 'keypress');
      dispatchEnterKey(input, 'keyup');
      return true;
    } catch (_) {
      return false;
    }
  };

  const replaceLineComposerText = (composerEl, text) =>
    new Promise((resolve) => {
      const input = composerEl || getElement_ChatInput();
      if (!input) {
        resolve(false);
        return;
      }
      const nextText = String(text || '');
      const host = getInputHost(input);
      try {
        const editable = input.isContentEditable ? input : null;
        if (editable) {
          editable.focus();
          document.execCommand('selectAll', false, null);
          document.execCommand('insertText', false, nextText);
          dispatchComposerInput(editable, nextText);
          resolve(true);
          return;
        }
        if ('value' in input) {
          replaceTextareaValueLikeUserInput(input, host, nextText);
        } else {
          if (host && 'rawValue' in host) host.rawValue = nextText;
          if (host && 'value' in host) host.value = nextText;
          dispatchComposerInput(input, nextText);
          if (host && host !== input) dispatchComposerInput(host, nextText);
          input.focus?.();
        }
        resolve(true);
      } catch (_) {
        resolve(false);
      }
    });

  const focusChatInputCaretEnd = () => {
    const input = getElement_ChatInput();
    if (!input) return;
    try {
      input.focus?.();
      if (input.isContentEditable) {
        const range = document.createRange();
        range.selectNodeContents(input);
        range.collapse(false);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        return;
      }
      const len = String(input.value || '').length;
      if (typeof input.setSelectionRange === 'function') input.setSelectionRange(len, len);
    } catch (_) {}
  };

  const getContent_ChatId_CurrentChat = () => {
    const selected =
      document.querySelector('[aria-selected="true"][data-chat-mid]') ||
      document.querySelector('[aria-selected="true"][data-mid]') ||
      document.querySelector('[aria-current="true"][data-mid]') ||
      document.querySelector('[data-testid*="selected" i]');
    const attr =
      selected?.getAttribute?.('data-chat-mid') ||
      selected?.getAttribute?.('data-mid') ||
      selected?.getAttribute?.('data-id') ||
      '';
    return String(attr || '').trim();
  };

  const isLikelyLineAccountId = (value) => {
    const text = String(value || '').trim();
    return /^[A-Za-z0-9_-]{8,96}$/.test(text);
  };

  const getLineAccountIdFromStorage = (storage) => {
    if (!storage) return '';
    try {
      for (let i = 0; i < storage.length; i += 1) {
        const key = String(storage.key(i) || '');
        const keyMatch = key.match(/^lcs_(?:secure|plain|cert)_(.+)$/);
        if (keyMatch && isLikelyLineAccountId(keyMatch[1])) return keyMatch[1].trim();

        const val = String(storage.getItem(key) || '').trim();
        if (!val) continue;
        if (isLikelyLineAccountId(val)) return val;

        const jsonMatch =
          val.match(/"mid"\s*:\s*"([^"]+)"/) ||
          val.match(/"userMid"\s*:\s*"([^"]+)"/) ||
          val.match(/"userId"\s*:\s*"([^"]+)"/);
        if (jsonMatch && isLikelyLineAccountId(jsonMatch[1])) return jsonMatch[1].trim();
      }
    } catch (_) {}
    return '';
  };

  const getContent_UserId = () => {
    // 1. 优先从全局 HTML 提取初始化数据中的 mid 或 userMid (Line 默认注入配置中)
    const raw = document.documentElement?.innerHTML || '';
    const m = raw.match(/"mid"\s*:\s*"([^"]+)"/) || raw.match(/"userMid"\s*:\s*"([^"]+)"/);
    if (m && m[1]) return String(m[1]).trim();

    const fromLocalStorage = getLineAccountIdFromStorage(localStorage);
    if (fromLocalStorage) return fromLocalStorage;

    const fromSessionStorage = getLineAccountIdFromStorage(sessionStorage);
    if (fromSessionStorage) return fromSessionStorage;

    // 2. 兜底A：尝试从本地存储中寻找所有包含账号信息与 mid 相关的存储项，提取 mid 结构
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.includes('mid') || key.includes('user') || key.includes('lcs_secure_') || key.includes('profile'))) {
          const val = localStorage.getItem(key);
          if (val && typeof val === 'string') {
            if (val.startsWith('U') && val.length === 33) {
              return val.trim();
            }
            const subMatch = val.match(/"mid"\s*:\s*"([^"]+)"/);
            if (subMatch && subMatch[1]) return subMatch[1].trim();
          }
        }
      }
    } catch (_) {}

    // 3. 兜底B：若页面被重新渲染且以上方法均失效，从任意好友会话节点的 data-mid/data-chat-mid 中提取出包含我与好友 mid 的字段
    // 二人单聊的 mid 通常是 33位(U开头)+下划线+33位(U开头)。我们遍历这些节点提取第一个满足 U 开头且长度为 33 位的 mid
    try {
      const items = document.querySelectorAll('[data-chat-mid], [data-mid]');
      for (const item of items) {
        const val = String(item.getAttribute('data-chat-mid') || item.getAttribute('data-mid') || '');
        if (val) {
          const parts = val.split('_');
          for (const p of parts) {
            const trimmed = p.trim();
            if (trimmed.startsWith('U') && trimmed.length === 33) {
              return trimmed;
            }
          }
        }
      }
    } catch (_) {}

    return '';
  };

  let cachedUserId = '';
  let cachedUserIdAt = 0;
  const getContent_UserIdCached = () => {
    const now = Date.now();
    if (cachedUserId && now - cachedUserIdAt < 60000) return cachedUserId;
    cachedUserId = String(getContent_UserId() || '').trim();
    cachedUserIdAt = now;
    return cachedUserId;
  };

  const getElement_CurrentChatHeaderName = () => {
    return (
      document.querySelector('[class*="chatroomHeader-module__name__"] pre > span') ||
      document.querySelector('[class*="chatroomHeader-module__name__"] pre') ||
      document.querySelector('[class*="chatroomHeader-module__name__"]') ||
      document.querySelector('div[class*="chatroomHeader-module__title__"]') ||
      document.querySelector('[class*="chatroomHeader" i] [class*="title" i]') ||
      document.querySelector('div[class*="header__"] div[class*="title__"]') ||
      null
    );
  };

  const getContent_FriendName_CurrentChat = () =>
    String(getElement_CurrentChatHeaderName()?.textContent || '').trim();

  const getElements_FriendListItem = () => {
    return Array.from(document.querySelectorAll('[data-chat-mid], [data-mid]')).filter((el) => isVisible(el));
  };

  const getContent_ChatId_ByFriendListItem = (item) => {
    return String(item?.getAttribute?.('data-chat-mid') || item?.getAttribute?.('data-mid') || '').trim();
  };

  const getElement_FriendListItem_ByChatId = (chatId) => {
    const id = String(chatId || '').trim();
    if (!id) return null;
    return getElements_FriendListItem().find((item) => getContent_ChatId_ByFriendListItem(item) === id) || null;
  };

  const getElement_nickname_ByFriendListItem = (item) => {
    return (
      item?.querySelector?.('[class*="chatlistItem-module__title_box__"] [class*="chatlistItem-module__text__"] pre > span') ||
      item?.querySelector?.('[class*="chatlistItem-module__title_box__"] [class*="chatlistItem-module__text__"] pre') ||
      item?.querySelector?.('[class*="chatlistItem-module__title_box__"] [class*="chatlistItem-module__text__"]') ||
      item?.querySelector?.('[class*="friendlistItem-module__text__"]') ||
      item?.querySelector?.('[class*="name_box" i] [class*="text" i]') ||
      item?.querySelector?.('div[class*="name" i]') ||
      item?.querySelector?.('span[class*="name" i]') ||
      item?.querySelector?.('div[class*="title" i]') ||
      item?.querySelector?.('span[class*="title" i]') ||
      item?.querySelector?.('[class*="nickname" i]') ||
      null
    );
  };

  const getElement_headImg_ByFriendListItem = (item) => item?.querySelector?.('img') || null;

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

  const getMsgItemTextEl = (messageItem) => {
    if (!messageItem) return null;
    return (
      messageItem.querySelector('span[data-message-content][data-is-message-text="true"]') ||
      messageItem.querySelector('pre[class*="textMessageContent-module__text"]') ||
      messageItem.querySelector('[class*="textMessageContent-module__content_wrap__"] span[data-message-content]') ||
      messageItem.querySelector('[class*="textMessageContent-module__content_wrap__"] pre') ||
      messageItem.querySelector('[data-message-content]') ||
      messageItem.querySelector('div[class*="bubble-module__text__"]') ||
      messageItem.querySelector('span[class*="text__"]') ||
      messageItem.querySelector('[class*="message-text" i]') ||
      messageItem.querySelector('[class*="bubble-text" i]') ||
      messageItem.querySelector('div[class*="bubble-module__"] p') ||
      messageItem.querySelector('div[class*="bubble-module__"]')
    );
  };

  const getLineMessageText = (messageItem) => {
    const textEl = getMsgItemTextEl(messageItem);
    if (!textEl) return '';
    const readNode = (node) => {
      if (node.nodeType === Node.TEXT_NODE) return String(node.nodeValue || '');
      if (node.nodeType !== Node.ELEMENT_NODE) return '';
      if (node.tagName === 'IMG') return String(node.getAttribute('alt') || '');
      if (node.tagName === 'BR') return '\n';
      return Array.from(node.childNodes || []).map(readNode).join('');
    };
    return String(readNode(textEl) || '').trim();
  };

  const getLineMessageListElement = () =>
      document.querySelector('div.message_list[role="log"]') ||
      document.querySelector('div.message_list') ||
      document.querySelector('div[class*="messageList-module__list__"]') ||
      document.querySelector('div[class*="messageList-module__"]') ||
      document.querySelector('div[class*="chat-list" i]') ||
      document.querySelector('[class*="message-list" i]');

  const getLineConversationMessageItems = () => {
    const list = getLineMessageListElement();
    if (!list) return [];
    const items = Array.from(
      list.querySelectorAll(
        [
          'div[data-message-content-prefix][data-message-select-id]',
          'div[class*="message-module__message_"]',
          'div[class*="messageLayout-module__message__"]',
          'div[class*="messageRow-module__"]',
          'div[class*="messageItem-module__"]',
          '[class*="message-item" i]',
          '[class*="message-row" i]',
        ].join(',')
      )
    );
    return items.filter((item) => {
      const text = getLineMessageText(item);
      const hasMessageImage = !!item.querySelector(
        [
          '[class*="imageMessageContent-module__item__"] img',
          '[class*="imageMessageContent-module__thumbnail__"] img',
          'button[aria-label="Show image"] img',
        ].join(','),
      );
      return hasMessageImage || (text && !shouldSkipMessageText(text));
    });
  };

  const resolveLineMessageListBottomGapPx = (explicitPx) => {
    if (typeof explicitPx === 'number' && Number.isFinite(explicitPx) && explicitPx >= 0) {
      return Math.round(explicitPx);
    }
    const ov = window._state_line_?.lineAiRecommendBottomGapPx;
    if (typeof ov === 'number' && Number.isFinite(ov) && ov >= 0) return Math.round(ov);
    return LINE_MSG_LIST_BOTTOM_GAP_PX;
  };

  const ensureMessageListBottomMargin = (explicitPx) => {
    const list = getLineMessageListElement();
    if (!list) return;
    const gapPx = resolveLineMessageListBottomGapPx(explicitPx);
    const items = getLineConversationMessageItems();
    const lastItem = items[items.length - 1] || null;
    const target = lastItem?.parentElement && list.contains(lastItem.parentElement) ? lastItem.parentElement : list;
    const targetStyle = window.getComputedStyle?.(target);
    const isReverse = String(targetStyle?.flexDirection || '').includes('reverse');
    const spacerSel = `[${LINE_MSG_LIST_BOTTOM_SPACER_ATTR}]`;
    const allSpacers = [...list.querySelectorAll(spacerSel)];
    const soleSpacer = allSpacers.length === 1 ? allSpacers[0] : null;
    const spacerAtBottom =
      soleSpacer &&
      soleSpacer.parentElement === target &&
      (isReverse
        ? soleSpacer.previousSibling === null && soleSpacer === target.firstChild
        : soleSpacer.nextSibling === null && soleSpacer === target.lastChild);

    let spacer = soleSpacer;
    if (!spacerAtBottom) {
      allSpacers.forEach((el) => el.remove());
      spacer = document.createElement('div');
      spacer.setAttribute(LINE_MSG_LIST_BOTTOM_SPACER_ATTR, '1');
      spacer.setAttribute('aria-hidden', 'true');
      if (isReverse) target.insertBefore(spacer, target.firstChild);
      else target.appendChild(spacer);
    }
    list.style.scrollPaddingBottom = `${gapPx}px`;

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

  const getMessageDirection = (messageItem) => {
    if (!messageItem) return 'unknown';
    const directionNode =
      (messageItem.matches?.('[data-direction]') ? messageItem : null) ||
      messageItem.closest?.('[data-direction]') ||
      messageItem.querySelector?.('[data-direction]') ||
      null;
    const direction = String(directionNode?.getAttribute?.('data-direction') || '').trim().toLowerCase();
    if (['reverse', 'outgoing', 'sender', 'sent', 'right'].includes(direction)) return 'outgoing';
    if (['normal', 'incoming', 'receiver', 'received', 'left'].includes(direction)) return 'incoming';

    const cls = String(messageItem.className || '').toLowerCase();
    if (
      cls.includes('my') ||
      cls.includes('self') ||
      cls.includes('send') ||
      cls.includes('mine') ||
      cls.includes('outgoing') ||
      cls.includes('reverse')
    ) {
      return 'outgoing';
    }
    try {
      const textEl = getMsgItemTextEl(messageItem);
      const list =
        messageItem.closest?.('div[class*="messageList-module__"]') ||
        document.querySelector('div[class*="messageList-module__list__"]');
      const listRect = list?.getBoundingClientRect?.();
      const rectNodes = [];
      let node = textEl;
      while (node && node !== messageItem?.parentElement) {
        if (node.nodeType === Node.ELEMENT_NODE) rectNodes.push(node);
        if (node === messageItem) break;
        node = node.parentElement;
      }
      if (messageItem && !rectNodes.includes(messageItem)) rectNodes.push(messageItem);
      const rects = rectNodes
        .map((el) => el.getBoundingClientRect?.())
        .filter((rect) => rect && rect.width > 0 && rect.height > 0);
      if (listRect && listRect.width > 0 && rects.length) {
        const listCenter = listRect.left + listRect.width / 2;
        const narrowRects = rects.filter((rect) => rect.width < listRect.width * 0.82);
        const targetRect = narrowRects[0] || rects[0];
        const textCenter = targetRect.left + targetRect.width / 2;
        if (textCenter > listCenter + 24 || targetRect.left > listCenter) return 'outgoing';
        if (textCenter < listCenter - 24 || targetRect.right < listCenter) return 'incoming';
      }
    } catch (_) {}
    try {
      const style = window.getComputedStyle(messageItem);
      if (style.justifyContent === 'flex-end' || style.textAlign === 'right' || style.alignItems === 'flex-end') {
        return 'outgoing';
      }
    } catch (_) {}
    return 'unknown';
  };

  const UNSUPPORTED_MSG_RE =
    /This message type isn['']t supported|Download app to view this message|Message unavailable/i;

  const isPureNumberText = (text) => /^\d[\d\s]*$/.test(String(text || '').trim());
  const isPureEmojiText = (text) => {
    const compact = String(text || '').trim().replace(/\s+/g, '');
    if (!compact) return false;
    return /^(?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?)*)+$/u.test(compact);
  };
  
  const shouldSkipTranslateContent = (text) => {
    const trimmed = String(text || '').trim();
    return !!trimmed && (isPureNumberText(trimmed) || isPureEmojiText(trimmed));
  };
  
  const shouldSkipMessageText = (text) => {
    const trimmed = String(text || '').trim();
    if (!trimmed) return true;
    if (UNSUPPORTED_MSG_RE.test(trimmed)) return true;
    if (shouldSkipTranslateContent(trimmed)) return true;
    return false;
  };

  ctx.buildLineTranslateSessionKey = () => {
    const uid = String(getContent_UserIdCached() || 'line').trim() || 'line';
    const cid = String(getContent_ChatId_CurrentChat() || 'default').trim() || 'default';
    return `line_${uid}_${cid}`;
  };

  const resolveSessionKeyForFriendListItem = (item, uidCached) => {
    const cid = String(getContent_ChatId_ByFriendListItem(item) || '').trim();
    if (!cid) return '';
    const uid = String(uidCached || getContent_UserIdCached() || 'line').trim() || 'line';
    return `line_${uid}_${cid}`;
  };

  const collectPersonaKeysForConversation = (convId, uidCached) => {
    const id = String(convId || '').trim();
    if (!id) return [];
    const keys = new Set([id]);
    const uid = String(uidCached || getContent_UserIdCached() || '').trim();
    if (uid) keys.add(`line_${uid}_${id}`);
    return [...keys].filter(Boolean);
  };

  const getLatestConversationMessageTexts = (n) => {
    const count = Math.max(0, Math.min(50, Math.floor(Number(n) || 0)));
    if (!count) return [];
    return getLineConversationMessageItems()
      .map((item) => {
        const direction = getMessageDirection(item);
        return {
          type: direction === 'incoming' ? 'user' : 'assistant',
          direction,
          content: getLineMessageText(item),
        };
      })
      .filter((item) => item.content && !shouldSkipMessageText(item.content))
      .slice(-count);
  };

  const emitLineUrlToShell = () => {
    try {
      const href = String(window.location?.href || '');
      const chatId = String(getContent_ChatId_CurrentChat() || '').trim();
      const userId = String(getContent_UserId() || '').trim();
      const sessionKey = String(ctx.buildLineTranslateSessionKey?.() || '').trim();

      ipc.send('webview-url-changed', {
        platform: ctx.SHELL_PLATFORM,
        href,
        chatId,
        userId,
        sessionKey,
      });
      ipc.send('chat-id-change', {
        platform: ctx.SHELL_PLATFORM,
        conversationId: chatId,
        chatId,
        translateSessionKey: sessionKey,
      });
    } catch (_) {}
  };

  ctx.emitLineUrlToShell = emitLineUrlToShell;
  ctx.getElement_ChatInput = getElement_ChatInput;
  ctx.getElement_ChatInputWrap = getElement_ChatInputWrap;
  ctx.getElement_ChatSendBtn = getElement_ChatSendBtn;
  ctx.getThreadComposer = getThreadComposer;
  ctx.getLineComposerText = getLineComposerText;
  ctx.getLineComposerElement = getElement_ChatInput;
  ctx.sendLineComposerByEnter = sendLineComposerByEnter;
  ctx.replaceLineComposerText = replaceLineComposerText;
  ctx.replaceLineComposerTextLight = replaceLineComposerText;
  ctx.focusChatInputCaretEnd = focusChatInputCaretEnd;
  ctx.getInputHost = getInputHost;
  ctx.getContent_UserId = getContent_UserId;
  ctx.getContent_UserIdCached = getContent_UserIdCached;
  ctx.getContent_ChatId_CurrentChat = getContent_ChatId_CurrentChat;
  ctx.getElement_CurrentChatHeaderName = getElement_CurrentChatHeaderName;
  ctx.getContent_FriendName_CurrentChat = getContent_FriendName_CurrentChat;
  ctx.getElements_FriendListItem = getElements_FriendListItem;
  ctx.getContent_ChatId_ByFriendListItem = getContent_ChatId_ByFriendListItem;
  ctx.getElement_FriendListItem_ByChatId = getElement_FriendListItem_ByChatId;
  ctx.getElement_nickname_ByFriendListItem = getElement_nickname_ByFriendListItem;
  ctx.getElement_headImg_ByFriendListItem = getElement_headImg_ByFriendListItem;
  ctx.getContent_AllChatId = getContent_AllChatId;
  ctx.getLineMessageListElement = getLineMessageListElement;
  ctx.getLineConversationMessageItems = getLineConversationMessageItems;
  ctx.ensureMessageListBottomMargin = ensureMessageListBottomMargin;
  ctx.LINE_MSG_LIST_BOTTOM_GAP_PX = LINE_MSG_LIST_BOTTOM_GAP_PX;
  ctx.getMsgItemTextEl = getMsgItemTextEl;
  ctx.getLineMessageText = getLineMessageText;
  ctx.getMessageDirection = getMessageDirection;
  ctx.isPureNumberText = isPureNumberText;
  ctx.isPureEmojiText = isPureEmojiText;
  ctx.shouldSkipTranslateContent = shouldSkipTranslateContent;
  ctx.shouldSkipMessageText = shouldSkipMessageText;
  ctx.resolveSessionKeyForFriendListItem = resolveSessionKeyForFriendListItem;
  ctx.collectPersonaKeysForConversation = collectPersonaKeysForConversation;
  ctx.getLatestConversationMessageTexts = getLatestConversationMessageTexts;

  window.chat365_getSessionKey = () => {
    const sessionKey = String(ctx.buildLineTranslateSessionKey?.() || '').trim();
    return sessionKey ? { sessionKey, platform: ctx.getPlatform() } : null;
  };

  try {
    ctx.invokeWithPlatform('controller.translateWorkCtr.initCtrOnWebStartup', {
      source: 'electron/scripts/Line/Line_0_Bootstrap.js',
      triggeredAt: Date.now(),
    }).catch(() => {});
  } catch (_) {}
})();
