/** X DM 输入框「翻译中...」遮罩（挂在 composer 外层容器上） */
(() => {
  const ctx = window.__chat365_x_ctx;
  if (!ctx) return;

  const X_INPUT_FLOAT_COVER_ID = '__chat365_x_input_float-cover';
  const DEFAULT_TIMEOUT_MS = 20000;
  const DEFAULT_HIDE_DELAY_MS = 100;

  const createXSendTranslateLoadingOverlay = (deps) => {
    const getElement_ChatInputWrap =
      typeof deps?.getElement_ChatInputWrap === 'function' ? deps.getElement_ChatInputWrap : () => null;
    const timeoutMs = Number(deps?.timeoutMs) > 0 ? Number(deps.timeoutMs) : DEFAULT_TIMEOUT_MS;
    const hideDelayMs = Number(deps?.hideDelayMs) >= 0 ? Number(deps.hideDelayMs) : DEFAULT_HIDE_DELAY_MS;

    let maxTimer = null;
    let hideTimer = null;
    let token = 0;

    const resolveOverlayHost = () => {
      const fromDep = getElement_ChatInputWrap();
      if (fromDep) return fromDep;
      return (
        document.querySelector('[data-testid="dm-composer-container"]') ||
        document.querySelector('[data-testid="dm-composer-form"]') ||
        document.querySelector('[data-testid="dm-composer-input-container"]') ||
        null
      );
    };

    const blockPointer = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };

    const show = () => {
      const host = resolveOverlayHost();
      if (!host) return;
      try {
        if (getComputedStyle(host).position === 'static') {
          host.style.position = 'relative';
        }
      } catch (_) {}

      const coverHeight = Math.max(
        Math.ceil(host.offsetHeight) || 0,
        Math.ceil(host.getBoundingClientRect().height) || 0,
        48,
      );

      let floatDiv = document.getElementById(X_INPUT_FLOAT_COVER_ID);
      if (!floatDiv) {
        floatDiv = document.createElement('div');
        floatDiv.id = X_INPUT_FLOAT_COVER_ID;
        floatDiv.setAttribute('contenteditable', 'false');
        floatDiv.setAttribute('aria-hidden', 'true');
        ['pointerdown', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend', 'keydown'].forEach(
          (type) => floatDiv.addEventListener(type, blockPointer, true),
        );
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
        border-radius: 3px;
        background: rgba(242, 243, 245, 0.95);
        z-index: 10000;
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
      const floatDiv = document.getElementById(X_INPUT_FLOAT_COVER_ID);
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

  ctx.createXSendTranslateLoadingOverlay = createXSendTranslateLoadingOverlay;
})();
