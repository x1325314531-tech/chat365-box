/**
 * Messenger 注入链第 0 步：仅初始化 __chat365_messenger_ctx（ipc / platform）。
 * 须在 Messenger_0_EventRoute.js 之前执行；DOM 与业务 API 见 Messenger_1_Bootstrap.js。
 */
(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  if (window._state_messenger_?.bootstrapCore) return;//分片执行标记，避免重复注入！！
  (window._state_messenger_ = window._state_messenger_ || {}).bootstrapCore = true;//分片执行标记，避免重复注入！！

  const ipc = window.electronAPI.ipcRenderer;
  const ctx = (window.__chat365_messenger_ctx = window.__chat365_messenger_ctx || {});
  ctx.ipc = ipc;
  ctx.PLATFORM = 'messenger';
  ctx.getPlatform = () => String(ctx.PLATFORM).trim().toLowerCase();
  ctx.invokeWithPlatform = (channel, payload) => {
    const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? { ...payload } : {};
    return ipc.invoke(channel, { ...data, platform: ctx.getPlatform() });
  };
})();
