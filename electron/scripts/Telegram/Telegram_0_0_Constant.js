/**
 * Telegram 注入链第 0 步：初始化 __chat365_telegram_ctx（ipc / platform）。
 */
(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  if (window._state_telegram_?.bootstrapCore) return;
  (window._state_telegram_ = window._state_telegram_ || {}).bootstrapCore = true;

  const ipc = window.electronAPI.ipcRenderer;
  const ctx = (window.__chat365_telegram_ctx = window.__chat365_telegram_ctx || {});
  ctx.ipc = ipc;
  ctx.PLATFORM = 'telegram';
  ctx.SHELL_PLATFORM = 'Telegram';
  ctx.getPlatform = () => String(ctx.PLATFORM).trim().toLowerCase();
  ctx.invokeWithPlatform = (channel, payload) => {
    const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? { ...payload } : {};
    return ipc.invoke(channel, { ...data, platform: ctx.getPlatform() });
  };
})();
