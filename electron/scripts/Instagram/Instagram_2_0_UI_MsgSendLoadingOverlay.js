/**----  在输入框，添加遮罩层，用于提示：翻译中 -----**/
(() => {
  const ctx = window.__chat365_instagram_ctx;
  if (!ctx) return;

  const INSTAGRAM_INPUT_FLOAT_COVER_ID = '__chat365_instagram_input_float-cover';
  const DEFAULT_TIMEOUT_MS = 20000;
  const DEFAULT_HIDE_DELAY_MS = 100;

  /**
   * 发送侧输入框「翻译中...」遮罩（DOM + 定时器）。
   * @param {{ getElement_ChatInputWrap: () => HTMLElement|null, timeoutMs?: number, hideDelayMs?: number }} deps
   */
  const createInstagramSendTranslateLoadingOverlay = (deps) => {
    const getElement_ChatInputWrap = deps?.getElement_ChatInputWrap;
    const timeoutMs = Number(deps?.timeoutMs) > 0 ? Number(deps.timeoutMs) : DEFAULT_TIMEOUT_MS;
    const hideDelayMs = Number(deps?.hideDelayMs) >= 0 ? Number(deps.hideDelayMs) : DEFAULT_HIDE_DELAY_MS;

    let maxTimer = null;
    let hideTimer = null;
    let token = 0;

    const getOverlayMountRoot = () => {
      const inputWrap =
        typeof getElement_ChatInputWrap === 'function' ? getElement_ChatInputWrap() : null;
      if (!inputWrap) return null;

      const sendBtn = ctx.getElement_ChatSendBtn?.();
      const input = ctx.getElement_ChatInput?.();
      let commonRoot = inputWrap;
      if (sendBtn && !commonRoot.contains(sendBtn)) {
        let root = commonRoot.parentElement;
        for (let depth = 0; depth < 10 && root; depth += 1) {
          if (root.contains(sendBtn)) {
            commonRoot = root;
            break;
          }
          root = root.parentElement;
        }
      }

      // role="region" 通常只是内层输入控件。继续向上找尺寸接近的外层编辑栏，
      // 将左侧表情区、输入区和右侧发送按钮一起纳入遮罩。
      let fullComposerRoot = commonRoot;
      let currentRect = fullComposerRoot.getBoundingClientRect?.();
      for (let depth = 0; depth < 4; depth += 1) {
        const parent = fullComposerRoot.parentElement;
        if (!parent || parent === document.body || parent.getAttribute?.('role') === 'main') break;
        if (input && !parent.contains(input)) break;
        if (sendBtn && !parent.contains(sendBtn)) break;
        const parentRect = parent.getBoundingClientRect?.();
        if (!currentRect || !parentRect || parentRect.width <= 0 || parentRect.height <= 0) break;
        const widthGrowth = parentRect.width - currentRect.width;
        const heightGrowth = parentRect.height - currentRect.height;
        if (widthGrowth > 80 || heightGrowth > 48 || parentRect.height > 180) break;
        fullComposerRoot = parent;
        currentRect = parentRect;
      }
      return fullComposerRoot;
    };

    const OVERLAY_STYLE = `
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      min-height: 100%;
      border-radius: inherit;
      background: rgba(255, 255, 255, 0.9);
      z-index: 2147483646;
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
        mountRoot.style.isolation = 'isolate';
        mountRoot.style.overflow = 'visible';
      } catch (_) {}
      let floatDiv = document.getElementById(INSTAGRAM_INPUT_FLOAT_COVER_ID);
      if (!floatDiv) {
        floatDiv = document.createElement('div');
        floatDiv.id = INSTAGRAM_INPUT_FLOAT_COVER_ID;
        floatDiv.style.cssText = OVERLAY_STYLE;
        mountRoot.appendChild(floatDiv);
      }
      // 每次显示都移动到最后，确保盖住 Instagram 后续重渲染出的表情和发送按钮。
      mountRoot.appendChild(floatDiv);
      floatDiv.style.cssText = OVERLAY_STYLE;
      floatDiv.innerText = String(text || '翻译中...');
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
      const floatDiv = document.getElementById(INSTAGRAM_INPUT_FLOAT_COVER_ID);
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

  ctx.createInstagramSendTranslateLoadingOverlay = createInstagramSendTranslateLoadingOverlay;
})();
