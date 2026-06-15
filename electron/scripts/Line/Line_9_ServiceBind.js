/**
 * Line injection final step: start services registered on ctx.
 */
(() => {
  const ctx = window.__chat365_line_ctx;
  if (!ctx?.ipc) return;
  if (window._state_line_?.servicesBound) return;
  (window._state_line_ = window._state_line_ || {}).servicesBound = true;

  let servicesStarted = false;
  const startServices = () => {
    if (servicesStarted) return;
    servicesStarted = true;
    ctx.emitLineUrlToShell?.();
    ctx.showTypeSelector?.();
    ctx.applyDefaultFyTypeFromPlatform?.();
    ctx.setupMessageTranslationUi?.();
    ctx.setupFriendListPersonaSync?.();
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
      ctx.emitLineUrlToShell?.();
      ctx.showTypeSelector?.();
    }, 500);
  });

  try {
    ctx.ipc.on('line-debug-reinject-scripts', () => {
      try {
        ctx.ipc.send('execute-js-operation', String(window.location.href || ''));
      } catch (_) {}
    });
    ctx.ipc.on('line-auto-handle', () => {
      ctx.setupMessageTranslationUi?.();
      document.querySelectorAll('[data-chat365-line-msg-trans-block="1"]').forEach((n) => n.remove());
    });
    ctx.ipc.on('line-location-monitor', async () => {
      const content = [
        `URL: ${window.location.href || '-'}`,
        `userId: ${ctx.getContent_UserId?.() || '-'}`,
        `chatId: ${ctx.getContent_ChatId_CurrentChat?.() || '-'}`,
        `friendName: ${ctx.getContent_FriendName_CurrentChat?.() || '-'}`,
        `sessionKey: ${ctx.buildLineTranslateSessionKey?.() || '-'}`,
        `composer: ${ctx.getLineComposerText?.() || '(empty)'}`,
      ].join('\n');
      if (typeof window._sys_show_dialog_confirm_ === 'function') {
        await window._sys_show_dialog_confirm_('Line info', content);
      }
    });
    ctx.ipc.on('line-behavior-monitor', async () => {
      await ctx.ipc.invoke?.('controller.window.showCustomDialog', {
        title: 'Line 行为监听',
        message: `输入框：${ctx.getLineComposerText?.() || '(空)'}`,
        showCancel: false,
        confirmText: '确定',
      }).catch(() => {});
    });
  } catch (_) {}
})();
