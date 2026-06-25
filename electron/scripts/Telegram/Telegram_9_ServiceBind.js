/**
 * Telegram 注入链最后一步：统一启动服务。
 */
(() => {
  const ctx = window.__chat365_telegram_ctx;
  if (!ctx?.ipc) return;
  if (window._state_telegram_?.servicesBound) return;
  (window._state_telegram_ = window._state_telegram_ || {}).servicesBound = true;

  let servicesStarted = false;
  const startServices = () => {
    if (servicesStarted) return;
    servicesStarted = true;
    ctx.runLocationMonitorOnPageReady?.();
    ctx.syncTelegramProfileStatus?.();
    ctx.emitTelegramUrlToShell?.();
    ctx.showTypeSelector?.();
    ctx.applyDefaultFyTypeFromPlatform?.();
    ctx.setupMessageTranslationUi?.();
    ctx.setupFriendListPersonaSync?.();
    ctx.renderHeaderTranslateHint?.(false);
  };

  const startWhenReady = () => {
    if (document.readyState === 'complete') {
      window.setTimeout(startServices, 1500);
      return;
    }
    window.addEventListener('load', () => window.setTimeout(startServices, 1500), { once: true });
  };

  startWhenReady();
  ctx.addEventListenerOnRouteChange?.(() => {
    window.setTimeout(() => {
      ctx.emitTelegramUrlToShell?.();
      ctx.showTypeSelector?.();
      ctx.renderHeaderTranslateHint?.(false);
    }, 500);
  });
  ctx.addEventListenerOnConversationChange?.(() => {
    window.setTimeout(() => ctx.syncTelegramProfileStatus?.(), 800);
    window.setTimeout(() => ctx.renderHeaderTranslateHint?.(true), 300);
  });

  try {
    ctx.ipc.on('telegram-debug-reinject-scripts', () => {
      try {
        delete window._state_telegram_;
        delete window.__chat365_telegram_ctx;
        const url = String(window.location.href || '');
        if (url && url !== 'about:blank') ctx.ipc.send('execute-js-operation', url);
      } catch (_) {}
    });
    ctx.ipc.on('telegram-auto-handle', () => {
      ctx.clearTelegramRenderedTranslations?.();
      ctx.setupMessageTranslationUi?.();
    });
    ctx.ipc.on('telegram-location-monitor', async () => {
      try {
        const geo = await ctx.runLocationMonitorFlow?.();
        const content = [
          '状态：成功',
          `IP：${geo?.ip || '-'}`,
          `国家/地区：${geo?.country || '-'}`,
          `城市：${geo?.city || '-'}`,
          `chatId: ${ctx.getContent_ChatId_CurrentChat?.() || '-'}`,
          `sessionKey: ${ctx.buildTelegramTranslateSessionKey?.() || '-'}`,
        ].join('\n');
        if (typeof window._sys_show_dialog_confirm_ === 'function') {
          await window._sys_show_dialog_confirm_('定位监听结果', content);
        }
      } catch (error) {
        if (typeof window._sys_show_dialog_confirm_ === 'function') {
          await window._sys_show_dialog_confirm_('定位监听失败', error?.message || '未知错误');
        }
      }
    });
    ctx.ipc.on('telegram-behavior-monitor', async () => {
      const content = [
        `URL：${window.location.href || '-'}`,
        `输入框：${ctx.getTelegramComposerText?.() || '(空)'}`,
        `chatId: ${ctx.getContent_ChatId_CurrentChat?.() || '-'}`,
      ].join('\n');
      if (typeof window._sys_show_dialog_confirm_ === 'function') {
        await window._sys_show_dialog_confirm_('行为监听结果', content);
      }
    });
  } catch (_) {}
})();
