'use strict';

function createBrowserInputFloatController(deps = {}) {
  const {
    ipcRenderer,
    window,
    document,
    showNotification,
    browserCtrIpc,
    chat365CardId,
    isInputTranslateEnabled,
    setHideInputFloatBar,
  } = deps;

  const STATE = {
    bar: null,
    activeInput: null,
    mode: 'translate',
    isTranslating: false,
    bypassEnterUntil: 0,
    positionRaf: 0,
    caretMirror: null,
    initialized: false,
  };

  const ENTER_BYPASS_MS = 900;
  const FLOAT_SIZE = 36;
  const FLOAT_GAP = 50;
  const FLOAT_SAFE = 8;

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

    if (caretRect) left = caretRect.right + FLOAT_GAP;
    else left = inputRect.right - barW - FLOAT_GAP;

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
    if (STATE.positionRaf) window.cancelAnimationFrame(STATE.positionRaf);
    STATE.positionRaf = window.requestAnimationFrame(() => {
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
    input.dispatchEvent(new window.KeyboardEvent('keydown', opts));
    input.dispatchEvent(new window.KeyboardEvent('keypress', opts));
    input.dispatchEvent(new window.KeyboardEvent('keyup', opts));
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
    if (STATE.isTranslating || !isInputTranslateEnabled()) return;
    const input = STATE.activeInput || resolveInput(document.activeElement);
    if (!isTextInput(input) || !isVisibleInput(input)) return;
    const source = getInputText(input);
    if (!source) return;

    STATE.isTranslating = true;
    setCircleTranslating(true);
    try {
      const res = await ipcRenderer.invoke(`${browserCtrIpc}.translateText`, {
        content: source,
        scene: 'send',
        sourceType: 'input',
        cardId: chat365CardId,
        platform: 'Browser',
        pageUrl: window.location.href,
        pageTitle: document.title || '',
      });
      const translated = cleanText(res?.data?.translatedText || res?.data?.translatedContent);
      if (!translated) {
        if (res?.msg) {
          showNotification({ message: res.msg, type: 'is-warning', duration: 1600 });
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

  const showForInput = (input) => {
    if (!input?.isConnected || !isVisibleInput(input) || !isInputTranslateEnabled()) {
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

  const handleSelectionChange = () => {
    if (!STATE.activeInput) return;
    const focused = resolveInput(document.activeElement);
    if (focused === STATE.activeInput) schedulePosition();
  };

  const handleEnterKeyDown = (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
    if (!event.isTrusted || isEnterBypassActive() || !isInputTranslateEnabled()) return;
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
  };

  const bindEvents = () => {
    document.addEventListener('focusin', handleInputEvent, true);
    document.addEventListener('pointerdown', handleInputEvent, true);
    document.addEventListener('mousedown', handleInputEvent, true);
    document.addEventListener('click', handleInputEvent, true);
    document.addEventListener('mouseover', handleInputEvent, true);
    document.addEventListener('input', handleActiveInputChange, true);
    document.addEventListener('keyup', handleActiveInputChange, true);
    document.addEventListener('keydown', handleActiveInputChange, true);
    document.addEventListener('selectionchange', handleSelectionChange);
    document.addEventListener('keydown', handleEnterKeyDown, true);
    document.addEventListener('scroll', schedulePosition, true);
    window.addEventListener('resize', schedulePosition, true);
  };

  const unbindEvents = () => {
    document.removeEventListener('focusin', handleInputEvent, true);
    document.removeEventListener('pointerdown', handleInputEvent, true);
    document.removeEventListener('mousedown', handleInputEvent, true);
    document.removeEventListener('click', handleInputEvent, true);
    document.removeEventListener('mouseover', handleInputEvent, true);
    document.removeEventListener('input', handleActiveInputChange, true);
    document.removeEventListener('keyup', handleActiveInputChange, true);
    document.removeEventListener('keydown', handleActiveInputChange, true);
    document.removeEventListener('selectionchange', handleSelectionChange);
    document.removeEventListener('keydown', handleEnterKeyDown, true);
    document.removeEventListener('scroll', schedulePosition, true);
    window.removeEventListener('resize', schedulePosition, true);
  };
  
  const init = () => {
    if (STATE.initialized) return;
    STATE.initialized = true;
    window.__chat365PreloadBrowserInputFloatInstalled = true;
    try {
      document.documentElement?.setAttribute?.('data-chat365-preload-input-ui', '1');
    } catch (_) {}
    if (typeof setHideInputFloatBar === 'function') setHideInputFloatBar(hideBar);
    bindEvents();
  };

  const destroy = () => {
    if (!STATE.initialized) return;
    STATE.initialized = false;
    unbindEvents();
    if (STATE.positionRaf) {
      window.cancelAnimationFrame(STATE.positionRaf);
      STATE.positionRaf = 0;
    }
    document.querySelectorAll('.chat365-preload-input-pop').forEach((node) => node.remove());
    if (STATE.bar) {
      STATE.bar.remove();
      STATE.bar = null;
    }
    if (STATE.caretMirror) {
      STATE.caretMirror.remove();
      STATE.caretMirror = null;
    }
    hideBar();
    window.__chat365PreloadBrowserInputFloatInstalled = false;
  };

  return {
    init,
    destroy,
    hideBar,
    showForInput,
    translateActiveInput,
    refreshPosition: schedulePosition,
  };
}

module.exports = {
  createBrowserInputFloatController,
};
