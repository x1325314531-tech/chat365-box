/** TikTok 输入框「翻译中...」遮罩（挂在 getElement_ChatInputWrap 上） */
(() => {
  const ctx = window.__chat365_tiktok_ctx;
  if (!ctx) return;

  const TK_INPUT_FLOAT_COVER_ID = '__chat365_tk_input_float-cover';
  const DEFAULT_TIMEOUT_MS = 20000;
  const DEFAULT_HIDE_DELAY_MS = 100;

  const createTkSendTranslateLoadingOverlay = (deps) => {
    const getElement_ChatInputWrap =
      typeof deps?.getElement_ChatInputWrap === 'function' ? deps.getElement_ChatInputWrap : () => null;
    const getTikTokComposerElement =
      typeof deps?.getTikTokComposerElement === 'function' ? deps.getTikTokComposerElement : () => null;
    const timeoutMs = Number(deps?.timeoutMs) > 0 ? Number(deps.timeoutMs) : DEFAULT_TIMEOUT_MS;
    const hideDelayMs = Number(deps?.hideDelayMs) >= 0 ? Number(deps.hideDelayMs) : DEFAULT_HIDE_DELAY_MS;

    let maxTimer = null;
    let hideTimer = null;
    let token = 0;

    const blockPointer = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };

    const getSafeRect = () => {
      const candidates = [
        getElement_ChatInputWrap(),
        getTikTokComposerElement()?.closest?.('[data-e2e="dm-new-chat-bottom"]'),
        getTikTokComposerElement()?.closest?.('[role="textbox"]') || getTikTokComposerElement(),
      ].filter(Boolean);
      for (const target of candidates) {
        const rect = target.getBoundingClientRect?.();
        if (rect && rect.width > 0 && rect.height > 0) return rect;
      }
      const width = Math.min(Math.max(window.innerWidth - 96, 320), 1120);
      return {
        top: Math.max(0, window.innerHeight - 74),
        left: Math.max(16, (window.innerWidth - width) / 2),
        width,
        height: 52,
      };
    };

    const show = (label) => {
      const rect = getSafeRect();

      let floatDiv = document.getElementById(TK_INPUT_FLOAT_COVER_ID);
      if (!floatDiv) {
        floatDiv = document.createElement('div');
        floatDiv.id = TK_INPUT_FLOAT_COVER_ID;
        floatDiv.setAttribute('contenteditable', 'false');
        floatDiv.setAttribute('aria-hidden', 'true');
        ['pointerdown', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend', 'keydown'].forEach(
          (type) => floatDiv.addEventListener(type, blockPointer, true),
        );
        (document.body || document.documentElement).appendChild(floatDiv);
      } else if (floatDiv.parentElement !== document.body) {
        (document.body || document.documentElement).appendChild(floatDiv);
      }

      floatDiv.style.cssText = `
        position: fixed;
        top: ${Math.max(0, rect.top)}px;
        left: ${Math.max(0, rect.left)}px;
        width: ${Math.max(1, rect.width)}px;
        height: ${Math.max(1, rect.height)}px;
        border-radius: 8px;
        background: rgba(242, 243, 245, 0.95);
        z-index: 2147483647;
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
      floatDiv.textContent = String(label || '\u7ffb\u8bd1\u4e2d...');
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

    const beginSession = (label) => {
      token++;
      clearTimers();
      show(label);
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
