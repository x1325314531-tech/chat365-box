(() => {//9_ServiceBind.js 是最后加载的“总装配/总绑定文件”。它本身不实现具体业务，而是把前面拆好的模块统一启动起来。
  const ctx = window.__chat365_fb_ctx;//序号1-9业务逻辑的固定代码
  if (!ctx?.ipc) return;//序号1-9业务逻辑的固定代码
  if (window._state_fb_?.servicesBound) return;//序号1-9业务逻辑的固定代码
  (window._state_fb_ = window._state_fb_ || {}).servicesBound = true;//序号1-9业务逻辑的固定代码
  const ipc = ctx.ipc;//序号1-9业务逻辑的固定代码

  const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

  const sendFacebookPlainTextMessage = async (text, typingMs, totalDuration = 0) => {
    console.log('acebookPlainTextMessage', text,typingMs);
    
    const content = String(text || '').trim();
    if (!content) return false;
    if (typeof ctx.sendFacebookNativeComposerText === 'function') {
      return ctx.sendFacebookNativeComposerText(content, typingMs, totalDuration);
    }
    const initialSendBtn = ctx.getElement_ChatSendBtn?.();
    const composer = ctx.getFacebookComposerElement?.(initialSendBtn) || ctx.getElement_ChatInput?.();
    if (!composer) return false;
    const replace = ctx.replaceFacebookComposerText || ctx.replaceFacebookComposerTextLight;
    if (typeof replace !== 'function') return false;
    const ok = await replace(composer, content);
    if (!ok) return false;
    await delay(typingMs);
    const sendBtn = ctx.getElement_ChatSendBtn?.() || initialSendBtn;
    if (!sendBtn?.click) return false;
    sendBtn.click();
    return true;
  };

  const applyFacebookDraftText = async (text) => {
    const content = String(text || '').trim();
    if (!content) return false;
    const composer = ctx.getFacebookComposerElement?.() || ctx.getElement_ChatInput?.();
    if (!composer) return false;
    const replace = ctx.replaceFacebookComposerText || ctx.replaceFacebookComposerTextLight;
    if (typeof replace !== 'function') return false;
    const ok = await replace(composer, content);
    if (ok) {
      composer.focus?.();
    }
    return !!ok;
  };

  ctx.sendFacebookPlainTextMessage = sendFacebookPlainTextMessage;
  ctx.sendChat365PersonaText = async (text, options = {}) =>
    sendFacebookPlainTextMessage(text, options?.typingMs, options?.totalDuration);
  ctx.sendChat365PersonaImage = async (imageUrl, options = {}) => {
    if (typeof ctx.sendFacebookPersonaImage !== 'function') return false;
    return ctx.sendFacebookPersonaImage(imageUrl, options);
  };
  ctx.applyFacebookDraftText = applyFacebookDraftText;

  let servicesStarted = false;
  const startServices = () => {
    if (!servicesStarted) {
      servicesStarted = true;
      ctx.runLocationMonitorOnPageReady?.();
      ctx.runProfileSyncOnPageReady?.();
      ctx.runControllerEchoTestOnce?.();
      ctx.showTypeSelector?.();
      ctx.applyDefaultFyTypeFromPlatform?.();
      ctx.setupMessageTranslationUi?.();
      ctx.setupFriendListPersonaSync?.();
      ctx.renderHeaderTranslateHint?.(false);
      ctx.getContent_UnreadChatId?.();
      ctx.setupScriptGuideAutoReply?.();
    }
    ctx.setupPostTranslationUi?.();
    ctx.setupPostReplyUi?.();
  }; 

  const startServicesWhenPageReady = () => {
    startServices();
    window.setTimeout(startServices, 800);
    window.setTimeout(startServices, 2500);
    if (document.readyState !== 'complete') {
      window.addEventListener('load', () => window.setTimeout(startServices, 300), { once: true });
    }
  };
  startServicesWhenPageReady();

  ipc.on('facebook-location-monitor', async () => {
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

  ipc.on('facebook-behavior-monitor', async () => {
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

  ipc.on('facebook-auto-handle', async () => {
    try {
      const root = document.body || document.documentElement;
      const isApplied = root.getAttribute('data-facebook-auto-test') === '1';
      if (isApplied) {
        root.removeAttribute('data-facebook-auto-test');
        root.style.backgroundColor = '';
        root.style.color = '';
        await window._sys_show_dialog_confirm_('自动处理结果', '已恢复默认样式');
        return;
      }
      root.setAttribute('data-facebook-auto-test', '1');
      root.style.backgroundColor = '#101828';
      root.style.color = '#67e8f9';
      await window._sys_show_dialog_confirm_('自动处理结果', '已应用测试样式：深色背景 + 亮色字体');
    } catch (error) {
      await window._sys_show_dialog_confirm_('自动处理失败', error?.message || '未知错误');
    }
  });

  ipc.on('facebook-set-user-nickname', async () => {
    try {
      const fn = ctx.fbFriendListSetNicknameForCurrentUrl;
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
  // ipc.on('facebook-debug-reinject-scripts', () => {
  //   try {
  //     // 一键清理统一状态与旧上下文，保证重新注入时各分片能重新执行绑定。
  //     delete window._state_fb_;
  //     delete window.__chat365_fb_ctx;
  //     const url = window.location.href;
  //     if (url && url !== 'about:blank') {
  //       ipc.send('execute-js-operation', url);
  //     }
  //   } catch (_) {}
  // });

  ipc.on('facebook-send-persona-guide-reply', async (_event, text) => {
    console.log('[FaceBook_9_ServiceBind] send persona guide reply:',_event, text);
    try {
      await sendFacebookPlainTextMessage(text);
    } catch (error) {
      console.error('[FaceBook_9_ServiceBind] send persona guide reply failed:', error);
    }
  });

  // 接收右侧人设话术面板的“填入对话框”操作，只写入当前 Facebook 输入框，不点击发送。
  ipc.on('apply-polish-to-draft', async (_event, text) => {
    try {
      await applyFacebookDraftText(text);
    } catch (error) {
      console.error('[FaceBook_9_ServiceBind] apply polish draft failed:', error);
    }
  });

  // 接收右侧人设话术面板的“一键直接发送”操作，复用 Facebook 原生输入框发送逻辑。
  ipc.on('send-polished-message', async (_event, text) => {
    try {
      await sendFacebookPlainTextMessage(text);
    } catch (error) {
      console.error('[FaceBook_9_ServiceBind] send polished message failed:', error);
    }
  });
})();

