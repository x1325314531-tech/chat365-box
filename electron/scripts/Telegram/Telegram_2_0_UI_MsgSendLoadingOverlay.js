/** Telegram 输入框「翻译中...」遮罩（挂在 .Composer 上） */
(() => {
  const ctx = window.__chat365_telegram_ctx;
  if (!ctx) return;

  const LINE_INPUT_FLOAT_COVER_ID = '__chat365_telegram_input_float-cover';
  const DEFAULT_TIMEOUT_MS = 20000;
  const DEFAULT_HIDE_DELAY_MS = 100;

  const createTelegramSendTranslateLoadingOverlay = (deps) => {
    const getElement_ChatInputWrap =
      typeof deps?.getElement_ChatInputWrap === 'function' ? deps.getElement_ChatInputWrap : () => null;
    const timeoutMs = Number(deps?.timeoutMs) > 0 ? Number(deps.timeoutMs) : DEFAULT_TIMEOUT_MS;
    const hideDelayMs = Number(deps?.hideDelayMs) >= 0 ? Number(deps.hideDelayMs) : DEFAULT_HIDE_DELAY_MS;

    let maxTimer = null;
    let hideTimer = null;
    let token = 0;

    const blockPointer = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };

    const show = () => {
      const host = getElement_ChatInputWrap();
      if (!host) return;
      const captionHost = host.querySelector?.('#caption-input-text');
      const isModalOverlay = !!captionHost;
      const composerRow = isModalOverlay ? captionHost.parentElement : null;
      try {
        if (getComputedStyle(host).position === 'static') {
          host.style.position = 'relative';
        }
      } catch (_) {}

      let floatDiv = document.getElementById(LINE_INPUT_FLOAT_COVER_ID);
      if (!floatDiv) {
        floatDiv = document.createElement('div');
        floatDiv.id = LINE_INPUT_FLOAT_COVER_ID;
        floatDiv.setAttribute('contenteditable', 'false');
        floatDiv.setAttribute('aria-hidden', 'true');
        ['pointerdown', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend', 'keydown'].forEach(
          (type) => floatDiv.addEventListener(type, blockPointer, true),
        );
        host.appendChild(floatDiv);
      } else if (floatDiv.parentElement !== host) {
        host.appendChild(floatDiv);
      }

      const borderRadius = isModalOverlay ? '30px' : '12px';
      let overlayTop = '0';
      let overlayHeight = '100%';
      if (isModalOverlay && composerRow && host.contains(composerRow)) {
        const hostRect = host.getBoundingClientRect();
        const rowRect = composerRow.getBoundingClientRect();
        overlayTop = `${Math.max(0, Math.round(rowRect.top - hostRect.top))}px`;
        overlayHeight = `${Math.max(Math.round(rowRect.height), 48)}px`;
      }

      floatDiv.style.cssText = `
        position: absolute;
        top: ${overlayTop};
        left: 0;
        width: 100%;
        height: ${overlayHeight};
        border-radius: ${borderRadius};
        background: rgba(242, 243, 245, 0.95);
        z-index: 999;
        pointer-events: auto;
        cursor: default;
        user-select: none;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 0;
        color: #999;
        font-size: 13px;
        text-align: center;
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
      const floatDiv = document.getElementById(LINE_INPUT_FLOAT_COVER_ID);
      if (floatDiv) floatDiv.style.display = 'none';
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

  ctx.createTelegramSendTranslateLoadingOverlay = createTelegramSendTranslateLoadingOverlay;
})();
