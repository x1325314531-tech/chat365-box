/**----  在输入框，添加遮罩层，用于提示：翻译中 -----**/
(() => {
  const ctx = window.__chat365_fb_ctx;
  if (!ctx) return;

  const FB_INPUT_FLOAT_COVER_ID = '__chat365_fb_input_float-cover';
  const DEFAULT_TIMEOUT_MS = 12000;
  const DEFAULT_HIDE_DELAY_MS = 100;

  /**
   * 发送侧输入框「翻译中...」遮罩（DOM + 定时器）。
   * @param {{ getElement_ChatInput: () => HTMLElement|null, timeoutMs?: number, hideDelayMs?: number }} deps
   */
  const createFbSendTranslateLoadingOverlay = (deps) => {
    const getElement_ChatInput = deps?.getElement_ChatInput;
    const timeoutMs = Number(deps?.timeoutMs) > 0 ? Number(deps.timeoutMs) : DEFAULT_TIMEOUT_MS;
    const hideDelayMs = Number(deps?.hideDelayMs) >= 0 ? Number(deps.hideDelayMs) : DEFAULT_HIDE_DELAY_MS;

    let maxTimer = null;
    let hideTimer = null;
    let token = 0;

    const getInputFloatParent = () => {
      const input = typeof getElement_ChatInput === 'function' ? getElement_ChatInput() : null;
      return input?.parentElement?.parentElement || null;
    };

    const show = () => {
      const inputParent = getInputFloatParent();
      if (!inputParent) return;
      try {
        if (getComputedStyle(inputParent).position === 'static') {
          inputParent.style.position = 'relative';
        }
      } catch (_) {}
      let floatDiv = document.getElementById(FB_INPUT_FLOAT_COVER_ID);
      if (!floatDiv) {
        floatDiv = document.createElement('div');
        floatDiv.id = FB_INPUT_FLOAT_COVER_ID;
        floatDiv.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      width: 80%;
      height: 100%;
      border-radius: 9999px;
      background: #F2F3F5;
      z-index: 999;
      pointer-events: none;
      display: flex;
      align-items: center;
      border: 0;
      color: #999;
      font-size: 12px;
      padding-left: 10px;
      box-sizing: border-box;
      margin-left: 5px;
    `;
        if (inputParent.firstElementChild) {
          inputParent.insertBefore(floatDiv, inputParent.firstElementChild);
        } else {
          inputParent.appendChild(floatDiv);
        }
      }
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
      const floatDiv = document.getElementById(FB_INPUT_FLOAT_COVER_ID);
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

  ctx.createFbSendTranslateLoadingOverlay = createFbSendTranslateLoadingOverlay;
})();
