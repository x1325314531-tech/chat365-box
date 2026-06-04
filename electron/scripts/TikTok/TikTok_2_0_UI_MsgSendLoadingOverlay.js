/**----  TikTok 输入框「翻译中...」遮罩 -----**/
(() => {
  const ctx = window.__chat365_tiktok_ctx;
  if (!ctx) return;

  const TK_INPUT_FLOAT_COVER_ID = '__chat365_tk_input_float-cover';
  const DEFAULT_TIMEOUT_MS = 20000;
  const DEFAULT_HIDE_DELAY_MS = 100;

  const createTkSendTranslateLoadingOverlay = (deps) => {
    const getElement_ChatInput = deps?.getElement_ChatInput;
    const timeoutMs = Number(deps?.timeoutMs) > 0 ? Number(deps.timeoutMs) : DEFAULT_TIMEOUT_MS;
    const hideDelayMs = Number(deps?.hideDelayMs) >= 0 ? Number(deps.hideDelayMs) : DEFAULT_HIDE_DELAY_MS;

    let maxTimer = null;
    let hideTimer = null;
    let token = 0;

    const getInputFloatParent = () => {
      const input = typeof getElement_ChatInput === 'function' ? getElement_ChatInput() : null;
      if (!input) return null;
      return (
        input.closest('[data-e2e="message-input-area"]') ||
        input.closest('[data-e2e="dm-new-input-editor"]') ||
        input.parentElement?.parentElement?.parentElement ||
        null
      );
    };

    const show = () => {
      const inputParent = getInputFloatParent();
      if (!inputParent) return;
      try {
        if (getComputedStyle(inputParent).position === 'static') {
          inputParent.style.position = 'relative';
        }
      } catch (_) {}
      let floatDiv = document.getElementById(TK_INPUT_FLOAT_COVER_ID);
      if (!floatDiv) {
        floatDiv = document.createElement('div');
        floatDiv.id = TK_INPUT_FLOAT_COVER_ID;
        floatDiv.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      border-radius: 8px;
      background: rgba(242, 243, 245, 0.95);
      z-index: 999;
      pointer-events: none;
      display: flex;
      align-items: center;
      border: 0;
      color: #999;
      font-size: 12px;
      padding-left: 12px;
      box-sizing: border-box;
    `;
        inputParent.appendChild(floatDiv);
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
      const floatDiv = document.getElementById(TK_INPUT_FLOAT_COVER_ID);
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

  ctx.createTkSendTranslateLoadingOverlay = createTkSendTranslateLoadingOverlay;
})();
