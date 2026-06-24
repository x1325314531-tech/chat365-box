// 使用 CommonJS 语法
// Browser 平台专用 preload（由 view-manager resolvePreloadPath 按平台加载）
const { contextBridge, ipcRenderer } = require('electron');

console.log('🌉 [Chat365] Bridge loaded for:', window.location.href);

// ========== 核心：独立通知函数（preload 作用域内） ==========
/** 通知自动隐藏默认时长（毫秒） */
const NOTIFICATION_DEFAULT_DURATION_MS = 3789;
/** 鼠标移出后重新计时的默认时长（毫秒） */
const NOTIFICATION_HOVER_RESUME_DURATION_MS = 2000;

const resolveNotificationDurationMs = (value, fallback) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
};

// 此函数在 preload 作用域中定义，contextBridge 和 IPC 监听器都可以直接调用
// 解决了 contextIsolation 下 preload 无法访问 window.electronAPI 的问题
function _showNotification({
  message = '默认通知',
  type = 'is-info',
  position = 'center',
  duration = NOTIFICATION_DEFAULT_DURATION_MS,
  hoverDuration = NOTIFICATION_HOVER_RESUME_DURATION_MS,
}) {
  const autoHideMs = resolveNotificationDurationMs(duration, NOTIFICATION_DEFAULT_DURATION_MS);
  const hoverHideMs = resolveNotificationDurationMs(hoverDuration, NOTIFICATION_HOVER_RESUME_DURATION_MS);
  const normalizedType = type.startsWith('is-') ? type : `is-${type}`;

  const types = {
    'is-info': { 
      bg: 'rgba(50, 152, 220, 0.9)', 
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>'
    },
    'is-success': { 
      bg: 'rgba(72, 199, 142, 0.9)', 
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>'
    },
    'is-warning': { 
      bg: 'rgba(255, 221, 87, 0.95)', 
      color: '#3b3108',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>'
    },
    'is-danger': { 
      bg: 'rgba(241, 70, 104, 0.9)', 
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>'
    }
  };

  const config = types[normalizedType] || types['is-info'];
  const isCenter = position === 'center';
  
  const notification = document.createElement('div');
  notification.id = 'system-notification-' + Date.now();
  
  Object.assign(notification.style, {
    position: 'fixed',
    top: isCenter ? '50%' : '32px',
    left: isCenter ? '50%' : 'auto',
    right: isCenter ? 'auto' : '32px',
    zIndex: '2147483647',
    width: '320px',
    minHeight: '56px',
    padding: '14px 18px',
    borderRadius: '14px',
    backgroundColor: config.bg,
    color: config.color || 'white',
    boxShadow: '0 12px 40px rgba(0, 0, 0, 0.35)',
    backdropFilter: 'blur(12px)',
    webkitBackdropFilter: 'blur(12px)',
    border: '1px solid rgba(255, 255, 255, 0.3)',
    display: 'flex',
    alignItems: 'start',
    gap: '14px',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    fontSize: '14px',
    fontWeight: '600',
    lineHeight: '1.4',
    opacity: '0',
    transform: isCenter ? 'translate(-50%, -50%) scale(0.95)' : 'translateX(60px)',
    transition: 'all 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
    cursor: 'default',
    userSelect: 'none',
    pointerEvents: 'none'
  });

  notification.innerHTML = `
    <div style="flex-shrink: 0; width: 22px; height: 22px; margin-top: 1px; opacity: 0.95;">
      ${config.icon}
    </div>
    <div style="flex-grow: 1; word-break: break-word;">
      ${message}
    </div>
    <div style="flex-shrink: 0; cursor: pointer; opacity: 0.6; transition: opacity 0.2s; margin-left: 4px; pointer-events: auto;" 
         onmouseover="this.style.opacity='1'" 
         onmouseout="this.style.opacity='0.6'">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
    </div>
  `;

  document.body.appendChild(notification);

  setTimeout(() => {
    notification.style.opacity = '1';
    notification.style.transform = isCenter ? 'translate(-50%, -50%) scale(1)' : 'translateX(0)';
  }, 10);

  let removeTimer;
  const closeHandler = () => {
    notification.style.opacity = '0';
    notification.style.transform = isCenter ? 'translate(-50%, -50%) scale(0.95)' : 'translateX(60px)';
    setTimeout(() => notification.remove(), 600);
  };

  notification.lastElementChild.onclick = closeHandler;
  const startTimer = (ms) => {
    clearTimeout(removeTimer);
    if (ms > 0) removeTimer = setTimeout(closeHandler, ms);
  };
  if (autoHideMs > 0) {
    startTimer(autoHideMs);
    notification.onmouseenter = () => clearTimeout(removeTimer);
    notification.onmouseleave = () => startTimer(hoverHideMs);
  }
}

// ========== IPC 监听：在 contextBridge 之前注册，直接调用 _showNotification ==========
// 不依赖 window.electronAPI，不依赖页面 load 事件，确保第一时间接收消息
ipcRenderer.on('show-notify', (_event, args) => {
  console.log('🌉 [Chat365] show-notify received (preload scope):', args);
  const { type, message, position = 'center', duration, hoverDuration } = args || {};
  _showNotification({ message, type, position, duration, hoverDuration });
});

// ========== 会话元数据（createWebView 通过 additionalArguments 注入；勿 require 外部文件，沙箱 preload 不支持） ==========
const CHAT365_CARD_ID_ARG_PREFIX = '--chat365-card-id=';
const CHAT365_PLATFORM_ARG_PREFIX = '--chat365-platform=';
const CHAT365_PLATFORM_URL_ARG_PREFIX = '--chat365-platform-url=';
function readChat365ArgValue(argv, prefix, decode) {
  const arg = (argv || []).find(
    (item) => typeof item === 'string' && item.startsWith(prefix)
  );
  if (!arg) return '';
  const raw = arg.slice(prefix.length);
  if (!decode) return raw;
  try {
    return decodeURIComponent(raw);
  } catch (_) {
    return raw;
  }
}
const CHAT365_SESSION_META = {
  cardId: readChat365ArgValue(process.argv, CHAT365_CARD_ID_ARG_PREFIX, false),
  platform: readChat365ArgValue(process.argv, CHAT365_PLATFORM_ARG_PREFIX, true),
  platformUrl: readChat365ArgValue(process.argv, CHAT365_PLATFORM_URL_ARG_PREFIX, true),
};
const CHAT365_CARD_ID = CHAT365_SESSION_META.cardId;
const CHAT365_PLATFORM = CHAT365_SESSION_META.platform;
const CHAT365_PLATFORM_URL = CHAT365_SESSION_META.platformUrl;

const BROWSER_CTR_IPC = 'controller.browserCtr';
let browserSettingsCache = null;
let browserSettingsLoaded = false;
const fetchBrowserSettings = async (force = false) => {
  if (!force && browserSettingsCache) return browserSettingsCache;
  try {
    const res = await ipcRenderer.invoke(`${BROWSER_CTR_IPC}.getTranslateSettings`, { force: !!force });
    browserSettingsCache = res?.data && typeof res.data === 'object' ? res.data : null;
  } catch (_) {
    browserSettingsCache = null;
  } finally {
    browserSettingsLoaded = true;
    if (!isInputTranslateEnabled()) hideInputFloatBar?.();
  }
  return browserSettingsCache;
};
const isInputTranslateEnabled = () => {
  if (!browserSettingsLoaded) return true;
  return browserSettingsCache?.featureToggles?.enableInputTranslate !== false;
};
let hideInputFloatBar = null;
ipcRenderer.on('translate-config-updated', (_event, payload) => {
  if (String(payload?.platform || '').toLowerCase() !== 'browser') return;
  browserSettingsCache = null;
  fetchBrowserSettings(true).catch(() => {});
});
fetchBrowserSettings().catch(() => {});

function installChat365BrowserInputFloat() {
  if (window.__chat365PreloadBrowserInputFloatInstalled) return;
  window.__chat365PreloadBrowserInputFloatInstalled = true;
  try {
    document.documentElement?.setAttribute?.('data-chat365-preload-input-ui', '1');
  } catch (_) {}

  const STATE = {
    bar: null,
    activeInput: null,
    mode: 'translate',
    isTranslating: false,
    bypassEnterUntil: 0,
    positionRaf: 0,
  };
  const ENTER_BYPASS_MS = 900;
  const isEnterBypassActive = () => Date.now() < STATE.bypassEnterUntil;
  const armEnterBypass = (ms = ENTER_BYPASS_MS) => {
    STATE.bypassEnterUntil = Date.now() + ms;
  };

  const cleanText = (value) =>
    String(value || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const escapeHtml = (value) =>
    String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  const isTextInput = (el) => {
    if (!el || el.nodeType !== 1) return false;
    if (el.matches?.('textarea, [contenteditable="true"], [contenteditable=""], [role="textbox"]')) return true;
    if (!el.matches?.('input')) return false;
    const type = String(el.getAttribute('type') || 'text').toLowerCase();
    return ['text', 'search', 'email', 'url', 'tel', 'password', ''].includes(type);
  };
  const isVisibleInput = (el) => {
    if (!el?.isConnected || !el.getBoundingClientRect) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    let node = el;
    while (node && node.nodeType === 1) {
      const style = window.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || 1) === 0) return false;
      node = node.parentElement;
    }
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    return rect.bottom > 0 && rect.right > 0 && rect.top < vh && rect.left < vw;
  };
  const resolveInput = (target, event) => {
    const path = typeof event?.composedPath === 'function' ? event.composedPath() : [];
    for (const node of path) {
      if (isTextInput(node)) return node;
      const nested = node?.querySelector?.('textarea, input, [contenteditable="true"], [contenteditable=""], [role="textbox"]');
      if (isTextInput(nested)) return nested;
    }
    const el = target?.nodeType === 1 ? target : target?.parentElement;
    const candidate = el?.closest?.('textarea, input, [contenteditable="true"], [contenteditable=""], [role="textbox"]');
    return isTextInput(candidate) ? candidate : null;
  };
  const getInputText = (el) => cleanText(el?.value ?? el?.innerText ?? el?.textContent ?? '');
  const dispatchEditEvents = (el, value) => {
    try {
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, inputType: 'insertText' }));
    } catch (_) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const setInputText = (el, text) => {
    const value = String(text || '');
    const writeOnce = () => {
      if ('value' in el) {
        const proto = el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : el instanceof HTMLInputElement
            ? HTMLInputElement.prototype
            : null;
        const setter = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : null;
        if (setter) setter.call(el, value);
        else el.value = value;
        dispatchEditEvents(el, value);
        return;
      }
      el.focus?.();
      try {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(el);
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.execCommand('insertText', false, value);
      } catch (_) {
        el.textContent = value;
      }
      dispatchEditEvents(el, value);
    };
    writeOnce();
    [80, 220, 420].forEach((delay) => {
      window.setTimeout(() => {
        if (el.isConnected && getInputText(el) !== cleanText(value)) writeOnce();
      }, delay);
    });
  };
  const setCircleGlyph = (char) => {
    const el = STATE.bar?.querySelector?.('.chat365-float-glyph');
    if (!el) return;
    const isLatin = char === 'A';
    el.textContent = isLatin ? 'A' : '文';
    el.style.fontSize = isLatin ? '14px' : '13px';
    el.style.letterSpacing = isLatin ? '.04em' : '.01em';
  };
  const setCircleTranslating = (on) => {
    const btn = STATE.bar?.querySelector?.('.chat365-preload-input-float-btn');
    if (btn) btn.classList.toggle('is-translating', !!on);
    setCircleGlyph(on ? 'A' : '文');
  };
  const ensureStyle = () => {
    if (document.getElementById('__chat365_preload_input_float_style__')) return;
    const style = document.createElement('style');
    style.id = '__chat365_preload_input_float_style__';
    style.textContent = `
      .chat365-preload-input-float{position:fixed;z-index:2147483646;display:block;padding:0;margin:0;background:transparent;border:0;box-shadow:none}
      .chat365-preload-input-float-btn{position:relative;width:36px;height:36px;padding:0;border:0;border-radius:50%;cursor:pointer;background:transparent;outline:none;-webkit-tap-highlight-color:transparent}
      .chat365-preload-input-float-btn:focus-visible{box-shadow:0 0 0 3px rgba(91,110,245,.35)}
      .chat365-preload-input-float-btn .chat365-float-ring{position:absolute;inset:0;border-radius:50%;background:linear-gradient(145deg,#5b6ef5 0%,#7c8ff7 100%);box-shadow:0 4px 14px rgba(91,110,245,.38);transition:opacity .2s ease,transform .2s ease}
      .chat365-preload-input-float-btn .chat365-float-core{position:absolute;inset:6px;border-radius:50%;background:#fff;pointer-events:none;display:flex;align-items:center;justify-content:center;transition:inset .2s ease,background .2s ease,box-shadow .2s ease;box-shadow:inset 0 0 0 1px rgba(91,110,245,.08)}
      .chat365-preload-input-float-btn .chat365-float-glyph{font-family:Roboto,"Segoe UI","Helvetica Neue",Arial,sans-serif;font-size:13px;font-weight:600;line-height:1;letter-spacing:.02em;color:#5b6ef5;user-select:none;transition:color .2s ease,transform .2s ease;font-feature-settings:"kern"}
      .chat365-preload-input-float-btn:hover .chat365-float-glyph{transform:scale(1.06)}
      .chat365-preload-input-float-btn.is-translating .chat365-float-glyph{color:#22d3ee;transform:scale(1.08)}
      .chat365-preload-input-float-btn:hover .chat365-float-ring{transform:scale(1.06);box-shadow:0 6px 18px rgba(91,110,245,.45)}
      .chat365-preload-input-float-btn:active .chat365-float-ring{transform:scale(.96)}
      .chat365-preload-input-float-btn.is-translating:hover .chat365-float-ring{transform:none}
      .chat365-preload-input-float-btn.is-translating .chat365-float-ring{background:conic-gradient(from 0deg,#5b6ef5,#22d3ee,#c084fc,#5b6ef5);animation:chat365-float-spin .85s linear infinite;box-shadow:0 4px 16px rgba(34,211,238,.35)}
      .chat365-preload-input-float-btn.is-translating .chat365-float-core{inset:6px;background:#fff}
      @keyframes chat365-float-spin{to{transform:rotate(360deg)}}
      .chat365-preload-input-pop{position:fixed;z-index:2147483646;max-width:min(420px,calc(100vw - 24px));padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.98);color:#202124;box-shadow:0 10px 32px rgba(0,0,0,.22);border:1px solid rgba(0,0,0,.08);font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;word-break:break-word}
    `;
    document.documentElement.appendChild(style);
  };
  const FLOAT_SIZE = 36;
  const FLOAT_GAP = 50;
  const FLOAT_SAFE = 8;
  const getCaretClientRect = (input) => {
    if (!input?.isConnected) return null;
    const inputRect = input.getBoundingClientRect();
    if (input.isContentEditable) {
      const sel = window.getSelection();
      if (!sel?.rangeCount) return null;
      const range = sel.getRangeAt(0);
      if (!input.contains(range.commonAncestorContainer)) return null;
      const rects = range.getClientRects();
      const caret = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
      if (!caret || (caret.width === 0 && caret.height === 0 && caret.top === 0 && caret.left === 0)) {
        return { left: inputRect.left, right: inputRect.left, top: inputRect.top, bottom: inputRect.bottom, width: 0, height: inputRect.height || 20 };
      }
      return caret;
    }
    if (!('selectionStart' in input)) return null;
    const value = String(input.value ?? '');
    const pos = Number.isFinite(input.selectionStart) ? input.selectionStart : value.length;
    let mirror = STATE.caretMirror;
    if (!mirror) {
      mirror = document.createElement('div');
      mirror.setAttribute('data-chat365-browser-ui', '1');
      mirror.style.position = 'fixed';
      mirror.style.visibility = 'hidden';
      mirror.style.pointerEvents = 'none';
      mirror.style.overflow = 'hidden';
      mirror.style.whiteSpace = input.tagName === 'TEXTAREA' ? 'pre-wrap' : 'pre';
      mirror.style.wordWrap = 'break-word';
      document.documentElement.appendChild(mirror);
      STATE.caretMirror = mirror;
    }
    const cs = window.getComputedStyle(input);
    [
      'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'textTransform',
      'wordSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
      'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
      'boxSizing', 'lineHeight', 'textIndent',
    ].forEach((key) => { mirror.style[key] = cs[key]; });
    mirror.style.top = `${inputRect.top}px`;
    mirror.style.left = `${inputRect.left}px`;
    mirror.style.width = `${inputRect.width}px`;
    mirror.style.height = `${inputRect.height}px`;
    mirror.style.whiteSpace = input.tagName === 'TEXTAREA' ? 'pre-wrap' : 'pre';
    mirror.scrollTop = input.scrollTop;
    mirror.scrollLeft = input.scrollLeft;
    mirror.textContent = '';
    mirror.append(document.createTextNode(value.slice(0, pos)));
    const marker = document.createElement('span');
    marker.textContent = value.slice(pos) || '\u200b';
    mirror.append(marker);
    const markerRect = marker.getBoundingClientRect();
    mirror.textContent = '';
    return markerRect;
  };
  const positionBar = () => {
    const bar = STATE.bar;
    const input = STATE.activeInput;
    if (!bar || !input?.isConnected) return;
    if (!isVisibleInput(input)) {
      bar.style.display = 'none';
      return;
    }
    bar.style.display = '';
    const inputRect = input.getBoundingClientRect();
    const barRect = bar.getBoundingClientRect();
    const barW = barRect.width || FLOAT_SIZE;
    const barH = barRect.height || FLOAT_SIZE;
    const caretRect = getCaretClientRect(input);
    let left;
    const top = inputRect.top + (inputRect.height - barH) / 2;
    if (caretRect) {
      left = caretRect.right + FLOAT_GAP;
    } else {
      left = inputRect.right - barW - FLOAT_GAP;
    }
    if (left + barW > window.innerWidth - FLOAT_SAFE) {
      if (caretRect) left = caretRect.left - barW - FLOAT_GAP;
      else left = inputRect.right - barW - FLOAT_GAP;
    }
    if (left < FLOAT_SAFE && caretRect) {
      left = Math.min(caretRect.right + FLOAT_GAP, window.innerWidth - barW - FLOAT_SAFE);
    }
    bar.style.left = `${Math.max(FLOAT_SAFE, Math.min(left, window.innerWidth - barW - FLOAT_SAFE))}px`;
    bar.style.top = `${Math.max(FLOAT_SAFE, Math.min(top, window.innerHeight - barH - FLOAT_SAFE))}px`;
  };
  const schedulePosition = () => {
    if (STATE.positionRaf) cancelAnimationFrame(STATE.positionRaf);
    STATE.positionRaf = requestAnimationFrame(() => {
      STATE.positionRaf = 0;
      positionBar();
    });
  };
  const showPopover = (input, html) => {
    document.querySelectorAll('.chat365-preload-input-pop').forEach((node) => node.remove());
    const rect = input.getBoundingClientRect();
    const pop = document.createElement('div');
    pop.className = 'chat365-preload-input-pop';
    pop.innerHTML = html;
    document.body.appendChild(pop);
    pop.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - pop.getBoundingClientRect().width - 8))}px`;
    pop.style.top = `${Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - pop.getBoundingClientRect().height - 8))}px`;
    return pop;
  };
  const dispatchEnterToInput = (input) => {
    if (!input?.isConnected) return;
    armEnterBypass();
    const opts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    input.dispatchEvent(new KeyboardEvent('keydown', opts));
    input.dispatchEvent(new KeyboardEvent('keypress', opts));
    input.dispatchEvent(new KeyboardEvent('keyup', opts));
    const form = input.closest?.('form');
    if (form) {
      const submitBtn = form.querySelector('button[type="submit"], input[type="submit"]');
      if (submitBtn && !submitBtn.disabled) submitBtn.click();
      else if (typeof form.requestSubmit === 'function') {
        try { form.requestSubmit(); } catch (_) {}
      }
    }
  };
  const translateActiveInput = async ({ execute = false } = {}) => {
    if (STATE.isTranslating) return;
    if (!isInputTranslateEnabled()) return;
    const input = STATE.activeInput || resolveInput(document.activeElement);
    if (!isTextInput(input) || !isVisibleInput(input)) return;
    const source = getInputText(input);
    if (!source) return;
    STATE.isTranslating = true;
    setCircleTranslating(true);
    try {
      const res = await ipcRenderer.invoke(`${BROWSER_CTR_IPC}.translateText`, {
        content: source,
        scene: 'send',
        sourceType: 'input',
        cardId: CHAT365_CARD_ID,
        platform: 'Browser',
        pageUrl: window.location.href,
        pageTitle: document.title || '',
      });
      const translated = cleanText(res?.data?.translatedText || res?.data?.translatedContent);
      if (!translated) {
        if (res?.msg) {
          _showNotification({ message: res.msg, type: 'is-warning', duration: 1600 });
        }
        return;
      }
      if (STATE.mode === 'preview') {
        const pop = showPopover(input, `<div style="margin-bottom:8px">${escapeHtml(translated)}</div><button data-use-translate="1">写入输入框</button>`);
        pop.addEventListener('click', (event) => {
          if (event.target?.getAttribute?.('data-use-translate') === '1') setInputText(input, translated);
        });
      } else {
        setInputText(input, translated);
        if (execute) {
          armEnterBypass();
          window.setTimeout(() => dispatchEnterToInput(input), 80);
        }
      }
    } finally {
      STATE.isTranslating = false;
      setCircleTranslating(false);
    }
  };
  const ensureBar = () => {
    document.querySelectorAll('.chat365-browser-input-switch').forEach((node) => node.remove());
    if (STATE.bar) return STATE.bar;
    ensureStyle();
    const bar = document.createElement('div');
    bar.id = '__chat365_browser_preload_input_switch__';
    bar.className = 'chat365-preload-input-float';
    bar.setAttribute('data-chat365-browser-ui', '1');
    bar.innerHTML = '<button type="button" class="chat365-preload-input-float-btn" aria-label="翻译"><span class="chat365-float-ring"></span><span class="chat365-float-core"><span class="chat365-float-glyph">文</span></span></button>';
    const btn = bar.querySelector('.chat365-preload-input-float-btn');
    btn.addEventListener('click', () => translateActiveInput({ execute: false }));
    btn.addEventListener('mousedown', (event) => event.preventDefault());
    document.body.appendChild(bar);
    STATE.bar = bar;
    return bar;
  };
  const hideBar = () => {
    if (STATE.bar) STATE.bar.style.display = 'none';
    STATE.activeInput = null;
  };
  hideInputFloatBar = hideBar;
  const showForInput = (input) => {
    if (!input?.isConnected || !isVisibleInput(input)) {
      hideBar();
      return;
    }
    if (!isInputTranslateEnabled()) {
      hideBar();
      return;
    }
    STATE.activeInput = input;
    ensureBar();
    STATE.bar.style.display = '';
    schedulePosition();
    window.setTimeout(schedulePosition, 50);
  };
  const handleInputEvent = (event) => {
    const input = resolveInput(event.target, event);
    if (input && isVisibleInput(input)) showForInput(input);
  };
  const handleActiveInputChange = (event) => {
    if (!STATE.activeInput) return;
    const input = resolveInput(event.target, event);
    if (input === STATE.activeInput) schedulePosition();
  };
  document.addEventListener('focusin', handleInputEvent, true);
  document.addEventListener('pointerdown', handleInputEvent, true);
  document.addEventListener('mousedown', handleInputEvent, true);
  document.addEventListener('click', handleInputEvent, true);
  document.addEventListener('mouseover', handleInputEvent, true);
  document.addEventListener('input', handleActiveInputChange, true);
  document.addEventListener('keyup', handleActiveInputChange, true);
  document.addEventListener('keydown', handleActiveInputChange, true);
  document.addEventListener('selectionchange', () => {
    if (!STATE.activeInput) return;
    const focused = resolveInput(document.activeElement);
    if (focused === STATE.activeInput) schedulePosition();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
    if (!event.isTrusted || isEnterBypassActive()) return;
    if (!isInputTranslateEnabled()) return;
    const input = resolveInput(event.target, event);
    if (!isTextInput(input) || !isVisibleInput(input) || STATE.mode === 'off') return;
    if (STATE.isTranslating) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      return;
    }
    STATE.activeInput = input;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    translateActiveInput({ execute: STATE.mode === 'translate' });
  }, true);
  document.addEventListener('scroll', schedulePosition, true);
  window.addEventListener('resize', schedulePosition, true);
}

function initChat365BrowserInputFloatInPreload() {
  installChat365BrowserInputFloat();
}

// ========== contextBridge：暴露 API 给渲染进程 ==========
/*
（1）脚本可以通过直接获取（静态值），不需要通过 IPC 调用，也不用await：
window.electronAPI?.cardId 会话ID
window.electronAPI?.platform 平台
window.electronAPI?.platformUrl 平台URL
(2)也可以通过IPC调用：get-session-meta，获取会话元数据，需要await：
const sessionMeta = await window.electronAPI.getSessionMeta();
console.log('打印sessionMeta', sessionMeta);
注意两者区别：
A:WhatsApp、Messenger、Line、X等平台，platformUrl不会变化，是固定的url，直接通过（1）方案获取
B:Browser平台，platformUrl可能会变化（允许修改），可通过（2）方案获取最新值
*/
contextBridge.exposeInMainWorld('electronAPI', {
  cardId: CHAT365_CARD_ID,
  platform: CHAT365_PLATFORM,
  platformUrl: CHAT365_PLATFORM_URL,
  getSessionMeta: () => ipcRenderer.invoke('get-session-meta'),
  getFrontendSelection: () => ipcRenderer.invoke('controller.window.getFrontendSelection'),
  ipcRenderer: {
    send: (channel, ...args) => ipcRenderer.send(channel, ...args),
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
    on: (channel, listener) => {
      if (typeof listener !== 'function') return;
      ipcRenderer.on(channel, (_event, ...args) => listener(undefined, ...args));
    },
    once: (channel, listener) => {
      if (typeof listener !== 'function') return;
      ipcRenderer.once(channel, (_event, ...args) => listener(undefined, ...args));
    },
    removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel),
  },
  sendFilterNotify: (data) => {
    ipcRenderer.send('filter-notify', data);
  },
  // 暴露给渲染进程的通知函数，内部调用同一个 _showNotification
  showNotification: (opts) => _showNotification(opts),
  languageList: (force = false) => {
    return ipcRenderer.invoke('controller.referenceDataCtr.getLanguageList', { force: !!force });
  },
  translateText: (args) => {
    return ipcRenderer.invoke('translate-text', args);
  },
  sendMsg: (args) => {//后期要删除，统一调用：notifyOnline  //return ipcRenderer.invoke('online-notify', args);
    return ipcRenderer.invoke('notify-online', args);   
  },
  notifyOnline: (args) => {//新代码
    return ipcRenderer.invoke('notify-online', args);
  },
  newMsgNotify: (args) => {
    return ipcRenderer.invoke('new-message-notify', args);
  },
  //打开用户画像弹窗
  showUserPortraitPanel: (args) => {
    return ipcRenderer.invoke('show-user-portrait-panel', args);
  },
  // 模拟键盘输入 - 用于绕过 Lexical 编辑器限制
  simulateTyping: (args) => {
    return ipcRenderer.invoke('simulate-typing', args);
  },
  //翻译配置
  getTranslateConfig: () => {
    return ipcRenderer.invoke('get-translate-config');
  },
  //租房配置
  getTenantConfig:()=> { 
    return ipcRenderer.invoke('get-tenant-config')
  },
  fetchTenantSetting: (payload) => {
    return ipcRenderer.invoke('fetch-tenant-setting', payload || {});
  },
  getUserInfo: () => {
    return ipcRenderer.invoke('controller.login.getUserInfo');
  },
  saveTenantConfig: (args) => {
    return ipcRenderer.invoke('save-tenant-config', args);
  },
  // AI配置
  getAiConfig: () => {
    return ipcRenderer.invoke('get-ai-config');
  },
  saveAiConfig: (args) => {
    return ipcRenderer.invoke('save-ai-config', args);
  },
  // AI翻译配置
  getAiTranslateConfig: () => {
    return ipcRenderer.invoke('get-ai-translate-config');
  },
  saveAiTranslateConfig: (args) => {
    return ipcRenderer.invoke('save-ai-translate-config', args);
  },
  // 敏感词检测
  checkSensitiveContent: (args) => {
    return ipcRenderer.invoke('check-sensitive-content', args);
  },
  // 图片翻译
  translateImage: (args) => {
    return ipcRenderer.invoke('translate-image', args);
  },
  getScriptContent: (scriptName) => {
    return ipcRenderer.invoke('get-script-content', scriptName);
  },
  translateVoice: (args) => {
    return ipcRenderer.invoke('translate-voice', args);
  },
  saveCapturedAudio: (args) => {
    return ipcRenderer.invoke('save-captured-audio', args);
  },
  syncNewFan: (args) => {
    return ipcRenderer.invoke('sync-new-fan', args);
  },
  syncWhatsAppContacts: (args) => {
    return ipcRenderer.invoke('sync-whatsapp-contacts', args);
  },
  getSessions: (args) => {
    return ipcRenderer.invoke('controller.window.getSessions', args);
  },
  getHeavyFans: (args) => {
    return ipcRenderer.invoke('get-heavy-fans', args);
  },
  agentChat: (args) => {
    return ipcRenderer.invoke('agent-chat', args);
  },
  agentChatTranslate: (args) => {
    return ipcRenderer.invoke('agent-chat-translate', args);
  },
  getDictData: (dictType, force = false) => {
    const type = typeof dictType === 'string' ? dictType : dictType?.dictType;
    return ipcRenderer.invoke('controller.referenceDataCtr.getDictList', {
      dictType: type,
      force: !!force,
    });
  },
  // 数据库操作接口
  dbGet: (tableName, conditions) => {
    return ipcRenderer.invoke('db-get', { tableName, conditions });
  },
  dbPut: (tableName, data) => {
    return ipcRenderer.invoke('db-put', { tableName, data });
  },
  dbGetAll: (tableName) => {
    return ipcRenderer.invoke('db-get-all', { tableName });
  },
  dbBulkPut: (tableName, dataArray) => {
    return ipcRenderer.invoke('db-bulk-put', { tableName, dataArray });
  }

});

//requestScriptInjection 在同文件被调用了 3 次（其中 2 次是兜底监听），目的是尽快调用execute-js-operation，且保证只运行一次！
let hasRequestedScriptInjection = false;
let lastScriptInjectionUrl = '';
let lastScriptInjectionAt = 0;
const requestScriptInjection = (opts = {}) => {
  const currentURL = window.location.href;
  if (!currentURL || currentURL === 'about:blank') return;
  const force = !!opts.force;
  const now = Date.now();
  if (!force && hasRequestedScriptInjection) return;
  if (force && currentURL === lastScriptInjectionUrl && now - lastScriptInjectionAt < 350) return;
  hasRequestedScriptInjection = true;
  lastScriptInjectionUrl = currentURL;
  lastScriptInjectionAt = now;
  ipcRenderer.send('execute-js-operation', currentURL);
};

// preload 阶段尽早触发一次，保证首次加载可注入到页面生命周期内。
requestScriptInjection();
initChat365BrowserInputFloatInPreload();
// 兜底：DOMContentLoaded / load 阶段再次尝试，避免初始化时 URL 为空。
const requestScriptInjectionForce = () => requestScriptInjection({ force: true });
window.addEventListener('DOMContentLoaded', requestScriptInjectionForce, { once: true });
window.addEventListener('load', requestScriptInjectionForce, { once: true });
// Browser 自定义网址里，用户可能在 SPA/搜索结果页尚未完全 load 时就点击输入框；
// 这里用捕获阶段事件补触发注入，确保输入框浮窗脚本尽早绑定。
window.addEventListener('focusin', requestScriptInjectionForce, true);
window.addEventListener('pointerdown', requestScriptInjectionForce, true);
window.addEventListener('mousedown', requestScriptInjectionForce, true);

// ========== 全局渲染进程错误上报 ==========
// 捕获未处理的同步错误（JS 运行时错误）
window.addEventListener('error', (event) => {
  ipcRenderer.send('renderer-log-error', {
    type: 'window-error',
    message: event.message,
    filename: event.filename,
    lineno: event.lineno,
    colno: event.colno,
    stack: event.error ? event.error.stack : '',
    url: window.location.href,
  });
});

// 捕获未处理的 Promise rejection
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  ipcRenderer.send('renderer-log-error', {
    type: 'unhandled-rejection',
    message: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack : '',
    url: window.location.href,
  });
});
