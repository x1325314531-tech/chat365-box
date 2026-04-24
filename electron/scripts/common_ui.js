// 由主进程在 FaceBook.js / Telegram.js 之前注入。命名：_inner_* 会话页内浮层；_sys_* 主进程系统级确认框（controller.window.showCustomDialog）。
(() => {
  /** 挂载 window._inner_show_dialog_tip_：会话页内顶部浮层（inner） */
  if (typeof window._inner_show_dialog_tip_ === 'function') {
    return;
  }
  window._inner_show_dialog_tip_ = (message = '', seconds = 3) => {
    const overlayId = 'session-geo-top-overlay';
    const oldNode = document.getElementById(overlayId);
    if (oldNode) {
      oldNode.remove();
    }

    const wrapper = document.createElement('div');
    wrapper.id = overlayId;
    const safeMessage = String(message || '').trim() || '-';
    const durationMs = Math.max(1, Number(seconds) || 3) * 1000;
    wrapper.innerHTML = `
      <div class="session-geo-card">
        <div class="session-geo-main">${safeMessage}</div>
      </div>
    `;

    const style = document.createElement('style');
    style.id = `${overlayId}-style`;
    style.textContent = `
      #${overlayId} {
        position: fixed;
        min-width: 200px;
        top: 16px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 2147483647;
        pointer-events: none;
        opacity: 0;
        transition: opacity .25s ease, transform .25s ease;
      }
      #${overlayId}.visible {
        opacity: 1;
        transform: translateX(-50%) translateY(0);
      }
      #${overlayId} .session-geo-card {
        max-width: 82vw;
        padding: 10px 14px;
        border-radius: 12px;
        background: linear-gradient(135deg, rgba(45, 108, 223, 0.92), rgba(17, 154, 187, 0.92));
        border: 1px solid rgba(255, 255, 255, 0.35);
        box-shadow: 0 10px 24px rgba(0, 0, 0, 0.28);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        color: #fff;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
        text-align: center;
      }
      #${overlayId} .session-geo-main {
        font-size: 14px;
        font-weight: 600;
        line-height: 1.4;
        word-break: break-word;
        text-align: center;
        display: flex;
        justify-content: center;
      }
    `;

    const oldStyle = document.getElementById(`${overlayId}-style`);
    if (!oldStyle) {
      document.head.appendChild(style);
    }
    document.body.appendChild(wrapper);
    requestAnimationFrame(() => {
      wrapper.classList.add('visible');
    });

    setTimeout(() => {
      wrapper.style.opacity = '0';
      wrapper.style.transform = 'translateX(-50%) translateY(-8px)';
      setTimeout(() => wrapper.remove(), 280);
    }, durationMs);
  };
})();

/** 挂载 window._sys_show_dialog_confirm_：主进程 showCustomDialog（系统级），供平台注入脚本复用 */
(() => {
  if (typeof window._sys_show_dialog_confirm_ === 'function') {
    return;
  }
  /**
   * @param {string} title
   * @param {string} message
   * @param {Record<string, unknown>} [dialogOptions] 合并进 showCustomDialog 参数（可覆盖 width 等）
   */
  window._sys_show_dialog_confirm_ = async (title, message, dialogOptions = {}) => {
    const ipc = window.electronAPI?.ipcRenderer;
    if (!ipc?.invoke) {
      console.error('[common_ui.js] _sys_show_dialog_confirm_: ipc unavailable');
      return;
    }
    try {
      await ipc.invoke('controller.window.showCustomDialog', {
        title,
        message,
        showCancel: false,
        confirmText: '确定',
        width: 560,
        height: 0,
        ...dialogOptions,
      });
    } catch (error) {
      console.error('[common_ui.js] show custom dialog failed:', error);
    }
  };
})();
