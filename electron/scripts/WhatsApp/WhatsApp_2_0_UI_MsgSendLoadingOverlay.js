/** 发送侧输入框「翻译中」漂浮提示（挂在 lexical 输入层容器上，盖在 contenteditable 之上） */
(() => {
  const ctx = window.__chat365_wa_ctx;
  if (!ctx) return;

  const WA_INPUT_FLOAT_COVER_ID = '__chat365_wa_input_float-cover';
  const DEFAULT_TIMEOUT_MS = 20000;
  const DEFAULT_HIDE_DELAY_MS = 100;

  /**
   * @param {{ getComposerElement: () => HTMLElement|null, timeoutMs?: number, hideDelayMs?: number }} deps
   */
  const createWaSendTranslateLoadingOverlay = (deps) => {
    const getComposerElement = deps?.getComposerElement;
    const timeoutMs = Number(deps?.timeoutMs) > 0 ? Number(deps.timeoutMs) : DEFAULT_TIMEOUT_MS;
    const hideDelayMs = Number(deps?.hideDelayMs) >= 0 ? Number(deps.hideDelayMs) : DEFAULT_HIDE_DELAY_MS;

    let maxTimer = null;
    let hideTimer = null;
    let token = 0;

    const getComposerInput = () => {
      const active =
        typeof getComposerElement === 'function' ? getComposerElement() : null;
      if (active?.matches?.('[contenteditable="true"]')) return active;
      return (
        document.querySelector(
          '[data-testid="conversation-compose-box-input"][contenteditable="true"]',
        ) ||
        document.querySelector(
          '[data-testid="media-caption-input-container"][contenteditable="true"]',
        ) ||
        null
      );
    };

    /** 与 contenteditable 同级的 lexical 外壳（不放进 contenteditable，避免被 Lexical 清掉） */
    const getInputFloatHost = () => {
      const input = getComposerInput();
      if (!input) return { host: null, input: null };
      const host =
        input.closest('.lexical-rich-text-input') ||
        input.parentElement ||
        input;
      return { host, input };
    };

    const show = () => {
      const { host, input } = getInputFloatHost();
      if (!host || !input) return;
      try {
        if (getComputedStyle(host).position === 'static') {
          host.style.position = 'relative';
        }
      } catch (_) {}
      const inputRect = input.getBoundingClientRect();
      const hostRect = host.getBoundingClientRect();
      const coverHeight = Math.max(
        Math.ceil(inputRect.height) || 0,
        Math.ceil(hostRect.height) || 0,
        Math.ceil(input.offsetHeight) || 0,
        24,
      );

      let floatDiv = document.getElementById(WA_INPUT_FLOAT_COVER_ID);
      if (!floatDiv) {
        floatDiv = document.createElement('div');
        floatDiv.id = WA_INPUT_FLOAT_COVER_ID;
        floatDiv.setAttribute('contenteditable', 'false');
        floatDiv.setAttribute('aria-hidden', 'true');
        floatDiv.setAttribute('data-chat365-wa-translate-loading', '1');
        host.appendChild(floatDiv);
      } else if (floatDiv.parentElement !== host) {
        host.appendChild(floatDiv);
      }

      floatDiv.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      width: 100%;
      height: ${coverHeight}px;
      min-height: ${coverHeight}px;
      background: #ffffff;
      z-index: 10000;
      pointer-events: none;
      display: flex;
      align-items: center;
      border: 0;
      color: #999;
      font-size: 12px;
      padding-left: 12px;
      box-sizing: border-box;
    `;
      floatDiv.innerText = '翻译中...';
      floatDiv.style.display = 'flex';
    };

    const clearTimers = () => {
      if (maxTimer) {
        clearTimeout(maxTimer);
        maxTimer = null;
      }
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
    };

    const hideDom = () => {
      const floatDiv = document.getElementById(WA_INPUT_FLOAT_COVER_ID);
      if (!floatDiv) return;
      floatDiv.style.display = 'none';
    };

    const hideImmediate = () => {
      token++;
      clearTimers();
      hideDom();
    };

    const endSession = () => {
      if (maxTimer) {
        clearTimeout(maxTimer);
        maxTimer = null;
      }
      if (hideTimer) clearTimeout(hideTimer);
      const sessionToken = token;
      hideTimer = window.setTimeout(() => {
        hideTimer = null;
        if (sessionToken !== token) return;
        hideDom();
      }, hideDelayMs);
    };

    const beginSession = () => {
      token++;
      clearTimers();
      show();
      const sessionToken = token;
      maxTimer = window.setTimeout(() => {
        maxTimer = null;
        if (sessionToken !== token) return;
        hideDom();
      }, timeoutMs);
    };

    return { show, beginSession, endSession, hideImmediate };
  };

  ctx.createWaSendTranslateLoadingOverlay = createWaSendTranslateLoadingOverlay;
})();
