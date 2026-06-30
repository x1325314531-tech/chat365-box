(() => {//9_ServiceBind.js 是最后加载的“总装配/总绑定文件”。它本身不实现具体业务，而是把前面拆好的模块统一启动起来。
  const ctx = window.__chat365_instagram_ctx;//序号1-9业务逻辑的固定代码
  if (!ctx?.ipc) return;//序号1-9业务逻辑的固定代码
  if (window._state_instagram_?.servicesBound) return;//序号1-9业务逻辑的固定代码
  (window._state_instagram_ = window._state_instagram_ || {}).servicesBound = true;//序号1-9业务逻辑的固定代码
  const ipc = ctx.ipc;//序号1-9业务逻辑的固定代码

  const setupScriptGuideAutoReply = () => {
    if (ctx.scriptGuideAutoReply?.started) return;
    let last = { conversationId: '', signature: '' };
    const safeText = (value) => String(value == null ? '' : value).trim();
    const getHistory = () => {
      const list = ctx.getLatestConversationMessageTexts?.(10, {
        filterPureEmoji: true,
        filterPureNumber: false,
      });
      return Array.isArray(list) ? list.filter((item) => safeText(item?.content)) : [];
    };
    const tick = () => {
      const conversationId = safeText(ctx.getContent_ChatId_CurrentChat?.());
      if (!conversationId) {
        last = { conversationId: '', signature: '' };
        return;
      }
      const history = getHistory();
      const signature = JSON.stringify(history);
      if (last.conversationId !== conversationId) {
        last = { conversationId, signature };
        return;
      }
      if (!history.length || !signature || last.signature === signature) return;
      last.signature = signature;
      const latest = history[history.length - 1];
      if (latest?.type !== 'user' || !safeText(latest?.content)) return;
      ipc.send('script-guide-main-push', {
        action: 'persona-auto-reply-unread',
        source: 'current-chat-incoming',
        platform: 'Instagram',
        chatId: conversationId,
        conversationId,
        userId: safeText(ctx.getContent_UserId?.()),
        friendId: safeText(ctx.getContent_FriendId_CurrentChat?.()),
        friendName: safeText(ctx.getContent_FriendName_CurrentChat?.()),
        history,
      });
    };
    const timer = window.setInterval(tick, 1200);
    ctx.scriptGuideAutoReply = {
      started: true,
      stop: () => window.clearInterval(timer)
    };
    tick();
  };

  let servicesStarted = false;
  const startServices = () => {
    if (servicesStarted) return;
    servicesStarted = true;
    ctx.runLocationMonitorOnPageReady?.();//?.()存在且是可调用的，不存在跳过
    ctx.runProfileSyncOnPageReady?.();
    ctx.runControllerEchoTestOnce?.();
    ctx.showTypeSelector?.();//?.()存在且是可调用的，不存在跳过
    ctx.applyDefaultFyTypeFromPlatform?.();
    ctx.setupMessageTranslationUi?.();
    ctx.setupFriendListPersonaSync?.();
    ctx.setupInstagramFansSync?.();
    setupScriptGuideAutoReply();
  }; 

  const startServicesWhenPageReady = () => {
    if (document.readyState === 'complete') {
      window.setTimeout(startServices, 2000);
      return; 
    }
    window.addEventListener(
      'load',
      () => {
        window.setTimeout(startServices, 2000);
      },
      { once: true }
    );
  };
  startServicesWhenPageReady();

  const onIpcAliases = (channels, handler) => {
    channels.forEach((channel) => ipc.on(channel, handler));
  };

  onIpcAliases(['instagram-location-monitor', 'messenger-location-monitor'], async () => {
    try {
      const pageMeta = ctx.getPageMeta?.() || {};
      const geo = await ctx.runLocationMonitorFlow?.();
      const content = [
        '状态：成功',
        `IP：${geo?.ip || '-'}`,
        `国家/地区：${geo?.country || '-'}`,
        `城市：${geo?.city || '-'}`,
        `经纬度：${geo?.latitude || '-'}, ${geo?.longitude || '-'}`,
        `时区：${geo?.timezone || '-'}`,
        `语言：${geo?.languages || '-'}`,
        `来源：${geo?.url || '-'}`,
        '',
        `页面标题：${pageMeta.title || '-'}`,
        `页面地址：${pageMeta.href || '-'}`,
        `页面语言：${pageMeta.language || '-'}`,
        `页面时区：${pageMeta.timeZone || '-'}`,
      ].join('\n');
      await window._sys_show_dialog_confirm_('定位监听结果', content);
    } catch (error) {
      await window._sys_show_dialog_confirm_('定位监听失败', error?.message || '未知错误');
    }
  });

  onIpcAliases(['instagram-behavior-monitor', 'messenger-behavior-monitor'], async () => {
    try {
  

      const href = window.location.href || '';
 
      const userId =  ctx.getContent_UserId();
      const chatId = ctx.getContent_ChatId_CurrentChat();
      const friendId = ctx.getContent_FriendId_CurrentChat();
      const friendName = ctx.getContent_FriendName_CurrentChat();
      const friendAvatar = ctx.getContent_FriendAvatar_CurrentChat();
      const activeElement = document.activeElement;
      const activeTag = activeElement?.tagName || '';
      const activeText = (activeElement?.innerText || activeElement?.value || '').slice(0, 120);
      
      const content = [
        `URL：${href || '-'}`, 
        `userId：${userId != null ? userId : '-'}`,
        `friendName：${friendName || '-'}`,
        `friendId：${friendId || '-'}`,
        `chatId：${chatId || '-'}`,
        `friendAvatar：${friendAvatar || '-'}`,
        `页面标题：${document.title || '-'}`,
        `来源页：${document.referrer || '-'}`,
        `页面可见性：${document.visibilityState || '-'}`,
        `浏览器语言：${navigator.language || '-'}`,
        `当前焦点标签：${activeTag || '-'}`,
        `焦点文本片段：${activeText || '-'}`,
        `UserAgent：${navigator.userAgent || '-'}`,
        `采集时间：${new Date().toISOString()}`,
      ].join('\n');
      await window._sys_show_dialog_confirm_('行为监听结果', content);
    } catch (error) {
      await window._sys_show_dialog_confirm_('行为监听失败', error?.message || '未知错误');
    }
  });

  onIpcAliases(['instagram-auto-handle', 'messenger-auto-handle'], async () => {
    try {
      const root = document.body || document.documentElement;
      const isApplied = root.getAttribute('data-instagram-auto-test') === '1';
      if (isApplied) {
        root.removeAttribute('data-instagram-auto-test');
        root.style.backgroundColor = '';
        root.style.color = '';
        await window._sys_show_dialog_confirm_('自动处理结果', '已恢复默认样式');
        return;
      }
      root.setAttribute('data-instagram-auto-test', '1');
      root.style.backgroundColor = '#101828';
      root.style.color = '#67e8f9';
      await window._sys_show_dialog_confirm_('自动处理结果', '已应用测试样式：深色背景 + 亮色字体');
    } catch (error) {
      await window._sys_show_dialog_confirm_('自动处理失败', error?.message || '未知错误');
    }
  });

  onIpcAliases(['instagram-set-user-nickname', 'messenger-set-user-nickname'], async () => {
    try {
      const fn = ctx.instagramFriendListSetNicknameForCurrentUrl;
      if (typeof fn !== 'function') {
        await window._sys_show_dialog_confirm_('设置用户昵称', 'FriendList 脚本未就绪');
        return;
      }
      const res = fn();
      if (!res || res.ok === false) {
        await window._sys_show_dialog_confirm_('设置用户昵称', res?.reason || '操作失败');
        return;
      }
      const extra = res.headerSynced
        ? '\n聊天区标题已同步。'
        : res.headerSyncDetail
          ? `\n聊天区标题未同步：${res.headerSyncDetail}`
          : '';
      await window._sys_show_dialog_confirm_('设置用户昵称', `已设置为：${res.newLabel || ''}${extra}`);
    } catch (error) {
      await window._sys_show_dialog_confirm_('设置用户昵称', error?.message || '未知错误');
    }
  });

  /** 调试：请求主进程按当前 URL 重新执行 execute-js-operation 注入链（与首次加载一致）。 */
  onIpcAliases(['instagram-debug-reinject-scripts', 'messenger-debug-reinject-scripts'], () => {
    try {
      // 一键清理统一状态与旧上下文，保证重新注入时各分片能重新执行绑定。
      delete window._state_instagram_;
      delete window.__chat365_instagram_ctx;
      const url = window.location.href;
      if (url && url !== 'about:blank') {
        ipc.send('execute-js-operation', url);
      }
    } catch (_) {}
  });
})();

