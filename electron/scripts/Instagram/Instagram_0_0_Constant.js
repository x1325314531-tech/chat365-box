/**
 * Instagram 注入链第 0 步：仅初始化 __chat365_instagram_ctx（ipc / platform）。
 * 须在 Instagram_0_EventRoute.js 之前执行；DOM 与业务 API 见 Instagram_1_Bootstrap.js。
 */
(() => {
  if (!window.electronAPI?.ipcRenderer) return;
  if (window._state_instagram_?.bootstrapCore) return;//分片执行标记，避免重复注入！！
  (window._state_instagram_ = window._state_instagram_ || {}).bootstrapCore = true;//分片执行标记，避免重复注入！！

  const ipc = window.electronAPI.ipcRenderer;
  const ctx = (window.__chat365_instagram_ctx = window.__chat365_instagram_ctx || {});
  ctx.ipc = ipc;
  ctx.PLATFORM = 'instagram';
  ctx.getPlatform = () => String(ctx.PLATFORM).trim().toLowerCase();
  ctx.invokeWithPlatform = (channel, payload) => {
    const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? { ...payload } : {};
    return ipc.invoke(channel, { ...data, platform: ctx.getPlatform() });
  };
})();
