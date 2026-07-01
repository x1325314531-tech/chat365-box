(() => {
  const ipc = window.__chat365_tiktok_ctx?.ipc || window.electronAPI?.ipcRenderer;
  if (!ipc?.on) return;
  if (window._state_tiktok_?.behaviorTestBound) return;
  (window._state_tiktok_ = window._state_tiktok_ || {}).behaviorTestBound = true;

  ipc.on('tiktok-behavior-monitor', async () => {
    try {
      const href = window.location.href || '';
 
    //   const userId =  ctx.getContent_UserId();
    //   const chatId = ctx.getContent_ChatId_CurrentChat();
    //   const friendId = ctx.getContent_FriendId_CurrentChat();
    //   const friendName = ctx.getContent_FriendName_CurrentChat();
    //   const friendAvatar = ctx.getContent_FriendAvatar_CurrentChat();
    //   const activeElement = document.activeElement;
    //   const activeTag = activeElement?.tagName || '';
    //   const activeText = (activeElement?.innerText || activeElement?.value || '').slice(0, 120);
      
    //   const content = [
    //     `URL：${href || '-'}`, 
    //     `userId：${userId != null ? userId : '-'}`,
    //     `friendName：${friendName || '-'}`,
    //     `friendId：${friendId || '-'}`,
    //     `chatId：${chatId || '-'}`,
    //     `friendAvatar：${friendAvatar || '-'}`,
    //     `页面标题：${document.title || '-'}`,
    //     `来源页：${document.referrer || '-'}`,
    //     `页面可见性：${document.visibilityState || '-'}`,
    //     `浏览器语言：${navigator.language || '-'}`,
    //     `当前焦点标签：${activeTag || '-'}`,
    //     `焦点文本片段：${activeText || '-'}`,
    //     `UserAgent：${navigator.userAgent || '-'}`,
    //     `采集时间：${new Date().toISOString()}`,
    //   ].join('\n');
      await window._sys_show_dialog_confirm_('行为监听结果', href);
    } catch (error) {
      await window._sys_show_dialog_confirm_('行为监听失败', error?.message || '未知错误');
    }
  });
})();
