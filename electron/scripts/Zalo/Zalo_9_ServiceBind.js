/**
 * Zalo injection final step: start services registered on ctx.
 */
(() => {
  const ctx = window.__chat365_zalo_ctx;
  if (!ctx?.ipc) return;
  if (window._state_zalo_?.servicesBound) return;
  (window._state_zalo_ = window._state_zalo_ || {}).servicesBound = true;
  const ipc = ctx.ipc;
  const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

  window.Chat365ScriptGuideLoadingOverlay?.bind?.(ctx);

  const applyZaloDraftText = async (text) => {
    const content = String(text || '').trim();
    if (!content) return false;
    const ok = await ctx.replaceZaloComposerText?.(null, content);
    if (ok) ctx.focusChatInputCaretEnd?.();
    return !!ok;
  };

  const sendZaloPlainTextMessage = async (text, options = {}) => {
    if (typeof ctx.sendScriptGuidePlainText === 'function') {
      return ctx.sendScriptGuidePlainText(text, options);
    }
    const content = String(text || '').trim();
    if (!content) return false;
    const ok = await ctx.replaceZaloComposerText?.(null, content);
    if (!ok) return false;
    ctx.prepareNativeZaloSend?.(content);
    await delay(120);
    return !!(ctx.sendZaloComposerByClick?.() || ctx.sendZaloComposerByEnter?.());
  };

  ctx.scriptGuide = {
    getHistory: (limit = 10) => {
      const count = Math.max(1, Math.min(50, Number(limit) || 10));
      const list = ctx.getLatestConversationMessageTexts?.(count);
      return Array.isArray(list) ? list : [];
    },
    applyDraft: applyZaloDraftText,
    sendMessage: sendZaloPlainTextMessage,
    sendImage: (imageUrl, options = {}) => {
      if (typeof ctx.sendScriptGuideImage === 'function') {
        return ctx.sendScriptGuideImage(imageUrl, options);
      }
      return false;
    },
  };

  ipc.on('script-guide-apply-draft', async (_event, text) => {
    try {
      await applyZaloDraftText(text);
    } catch (error) {
      console.error('[Zalo_9_ServiceBind] script-guide-apply-draft failed:', error);
    }
  });

  ipc.on('script-guide-send-message', async (_event, text, options = {}) => {
    try {
      await sendZaloPlainTextMessage(text, options);
    } catch (error) {
      console.error('[Zalo_9_ServiceBind] script-guide-send-message failed:', error);
    }
  });

  let servicesStarted = false;
  const startServices = () => {
    if (servicesStarted) return;
    servicesStarted = true;
    ctx.runLocationMonitorOnPageReady?.();
    ctx.setupZaloProfileSync?.();
    ctx.emitZaloUrlToShell?.();
    ctx.showTypeSelector?.();
    ctx.applyDefaultFyTypeFromPlatform?.();
    ctx.setupMessageTranslationUi?.();
    ctx.setupFriendListPersonaSync?.();
    ctx.renderHeaderTranslateHint?.(false);
    ctx.setupScriptGuideAutoReply?.();
  };

  const startWhenReady = () => {
    if (document.readyState === 'complete') {
      window.setTimeout(startServices, 2000);
      return;
    }
    window.addEventListener('load', () => window.setTimeout(startServices, 2000), { once: true });
  };

  startWhenReady();
  ctx.addEventListenerOnRouteChange?.(() => {
    window.setTimeout(() => {
      ctx.emitZaloUrlToShell?.();
      ctx.showTypeSelector?.();
      ctx.renderHeaderTranslateHint?.(false);
    }, 500);
  });
  ctx.addEventListenerOnConversationChange?.(() => {
    window.setTimeout(() => ctx.syncZaloProfileStatus?.(), 800);
    window.setTimeout(() => ctx.renderHeaderTranslateHint?.(true), 300);
  });

  try {
    ctx.ipc.on('zalo-debug-reinject-scripts', () => {
      try {
        delete window._state_zalo_;
        delete window.__chat365_zalo_ctx;
        const url = String(window.location.href || '');
        if (url && url !== 'about:blank') ctx.ipc.send('execute-js-operation', url);
      } catch (_) {}
    });
    ctx.ipc.on('zalo-auto-handle', () => {
      ctx.setupMessageTranslationUi?.();
      document.querySelectorAll('[data-chat365-zalo-msg-trans-block="1"]').forEach((n) => n.remove());
    });
    ctx.ipc.on('zalo-location-monitor', async () => {
      try {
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
          `URL: ${window.location.href || '-'}`,
          `userId: ${ctx.getContent_UserId?.() || '-'}`,
          `chatId: ${ctx.getContent_ChatId_CurrentChat?.() || '-'}`,
          `friendName: ${ctx.getContent_FriendName_CurrentChat?.() || '-'}`,
          `sessionKey: ${ctx.buildZaloTranslateSessionKey?.() || '-'}`,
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
    ctx.ipc.on('zalo-behavior-monitor', async () => {
      await ctx.ipc.invoke?.('controller.window.showCustomDialog', {
        title: 'Zalo 行为监听',
        message: `输入框：${ctx.getZaloComposerText?.() || '(空)'}`,
        showCancel: false,
        confirmText: '确定',
      }).catch(() => {});
    });
  } catch (_) {}
})();
