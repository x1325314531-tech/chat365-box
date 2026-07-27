/**
 * TikTok 注入链最后一步：统一启动前面分片挂到 ctx 上的服务。
 */
(() => {
  const ctx = window.__chat365_tiktok_ctx;
  if (!ctx?.ipc) return;
  if (window._state_tiktok_?.servicesBound) return;
  (window._state_tiktok_ = window._state_tiktok_ || {}).servicesBound = true;

  let servicesStarted = false;
  const startServices = () => {
    if (servicesStarted) return;
    servicesStarted = true;
    ctx.setupTikTokProfileSync?.();
    ctx.emitTikTokUrlToShell?.();
    ctx.showTypeSelector?.();
    ctx.applyDefaultFyTypeFromPlatform?.();
    ctx.setupMessageTranslationUi?.();
    ctx.setupFriendListPersonaSync?.();
    ctx.setupScriptGuideAutoReply?.();
  };

  const startWhenReady = () => {
    if (document.readyState === 'complete') {
      window.setTimeout(startServices, 800);
      return;
    }
    window.addEventListener('load', () => window.setTimeout(startServices, 800), { once: true });
  };

  startWhenReady();
  ctx.addEventListenerOnRouteChange?.(() => {
    window.setTimeout(() => {
      ctx.syncTikTokProfileStatus?.({ force: true });
      ctx.showTypeSelector?.();
    }, 500);
  });

  try {
    ctx.ipc.on('tiktok-debug-reinject-scripts', () => {
      try {
        ctx.ipc.send('execute-js-operation', String(window.location.href || ''));
      } catch (_) {}
    });
    ctx.ipc.on('tiktok-auto-handle', () => {
      ctx.setupMessageTranslationUi?.();
      document.querySelectorAll('[data-chat365-tiktok-msg-trans-block="1"]').forEach((n) => {
        n.hidden = true;
        n.setAttribute('data-chat365-tiktok-msg-trans-hidden', '1');
      });
      document.querySelectorAll('[data-chat365-tiktok-msg-trans-text]').forEach((n) => {
        n.removeAttribute('data-chat365-tiktok-msg-trans-text');
        n.removeAttribute('data-chat365-tiktok-msg-trans-dir');
        n.removeAttribute('data-chat365-tiktok-msg-trans-retry');
      });
    });
    ctx.ipc.on('tiktok-location-monitor', async () => {
      const content = [
        `URL：${window.location.href || '-'}`,
        `userId：${ctx.getContent_UserId?.() || '-'}`,
        `chatId：${ctx.getContent_ChatId_CurrentChat?.() || '-'}`,
        `friendName：${ctx.getContent_FriendName_CurrentChat?.() || '-'}`,
        `sessionKey：${ctx.buildTikTokTranslateSessionKey?.() || '-'}`,
      ].join('\n');
      if (typeof window._sys_show_dialog_confirm_ === 'function') {
        await window._sys_show_dialog_confirm_('TikTok 基本信息', content);
      }
    });
    ctx.ipc.on('tiktok-behavior-monitor', async () => {
      await ctx.ipc.invoke?.('controller.window.showCustomDialog', {
        title: 'TikTok 行为监听',
        message: `输入框：${ctx.getTikTokComposerText?.() || '(空)'}`,
        showCancel: false,
        confirmText: '确定',
      }).catch(() => {});
    });
  } catch (_) {}
})();
