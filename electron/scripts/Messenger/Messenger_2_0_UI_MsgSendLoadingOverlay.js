/**----  在输入框，添加遮罩层，用于提示：翻译中 -----**/
(() => {
  const ctx = window.__chat365_messenger_ctx;
  if (!ctx) return;

  const MESSENGER_INPUT_FLOAT_COVER_ID = '__chat365_messenger_input_float-cover';
  const DEFAULT_TIMEOUT_MS = 20000;
  const DEFAULT_HIDE_DELAY_MS = 100;

  /**
   * 发送侧输入框「翻译中...」遮罩（DOM + 定时器）。
   * @param {{ getElement_ChatInputWrap: () => HTMLElement|null, timeoutMs?: number, hideDelayMs?: number }} deps
   */
  const createMessengerSendTranslateLoadingOverlay = (deps) => {
    const getElement_ChatInputWrap = deps?.getElement_ChatInputWrap;
    const timeoutMs = Number(deps?.timeoutMs) > 0 ? Number(deps.timeoutMs) : DEFAULT_TIMEOUT_MS;
    const hideDelayMs = Number(deps?.hideDelayMs) >= 0 ? Number(deps.hideDelayMs) : DEFAULT_HIDE_DELAY_MS;

    let maxTimer = null;
    let hideTimer = null;
    let token = 0;

    const getOverlayMountRoot = () =>
      typeof getElement_ChatInputWrap === 'function' ? getElement_ChatInputWrap() : null;

    const OVERLAY_STYLE = `
      position: absolute;
      top: 10px;
      left: 6px;
      right: 6px;
      bottom: 10px;
      border-radius: 30px;
      background: #F2F3F5;
      opacity: 0.9;
      z-index: 999;
      pointer-events: auto;
      display: flex;
      align-items: center;
      justify-content: center;
      border: 0;
      color: #999;
      font-size: 12px;
      box-sizing: border-box;
    `;

    const show = (text) => {
      const mountRoot = getOverlayMountRoot();
      if (!mountRoot) return;
      try {
        if (getComputedStyle(mountRoot).position === 'static') {
          mountRoot.style.position = 'relative';
        }
      } catch (_) {}
      let floatDiv = document.getElementById(MESSENGER_INPUT_FLOAT_COVER_ID);
      if (!floatDiv) {
        floatDiv = document.createElement('div');
        floatDiv.id = MESSENGER_INPUT_FLOAT_COVER_ID;
        floatDiv.style.cssText = OVERLAY_STYLE;
        if (mountRoot.firstElementChild) {
          mountRoot.insertBefore(floatDiv, mountRoot.firstElementChild);
        } else {
          mountRoot.appendChild(floatDiv);
        }
      }
      floatDiv.style.cssText = OVERLAY_STYLE;
      floatDiv.setAttribute('data-chat365-overlay-text', String(text || ''));
      floatDiv.innerText = '翻译中...';
      floatDiv.innerText = String(text || floatDiv.innerText || 'Translating...');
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
      const floatDiv = document.getElementById(MESSENGER_INPUT_FLOAT_COVER_ID);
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

    const beginSession = (text) => {
      token++;
      clearTimers();
      show(text);
      const sessionToken = token;
      maxTimer = window.setTimeout(() => {
        maxTimer = null;
        if (sessionToken !== token) return;
        hideDom();
      }, timeoutMs);
    };

    return { show, beginSession, endSession, hideImmediate };
  };

  ctx.createMessengerSendTranslateLoadingOverlay = createMessengerSendTranslateLoadingOverlay;
})();
