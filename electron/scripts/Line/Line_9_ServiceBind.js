/**
 * Line injection final step: start services registered on ctx.
 */
(() => {
  const ctx = window.__chat365_line_ctx;
  if (!ctx?.ipc) return;
  if (window._state_line_?.servicesBound) return;
  (window._state_line_ = window._state_line_ || {}).servicesBound = true;

  const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, Math.max(0, Number(ms) || 0)));

  const sendLinePlainTextMessage = async (text, typingMs = 0) => {
    const content = String(text || '').trim();
    if (!content) return false;
    const composer = ctx.getLineComposerElement?.();
    if (!composer || typeof ctx.replaceLineComposerText !== 'function') return false;
    const ok = await ctx.replaceLineComposerText(composer, content);
    if (!ok) return false;
    ctx.focusChatInputCaretEnd?.();
    await delay(typingMs);
    ctx.armLineNativeSendBypass?.(content);
    return !!ctx.sendLineComposerByEnter?.();
  };

  const applyLineDraftText = async (text) => {
    const content = String(text || '').trim();
    if (!content) return false;
    const composer = ctx.getLineComposerElement?.();
    if (!composer || typeof ctx.replaceLineComposerText !== 'function') return false;
    const ok = await ctx.replaceLineComposerText(composer, content);
    if (ok) ctx.focusChatInputCaretEnd?.();
    return !!ok;
  };

  ctx.sendLinePlainTextMessage = sendLinePlainTextMessage;
  ctx.sendChat365PersonaText = async (text, options = {}) =>
    sendLinePlainTextMessage(text, options?.typingMs, options?.totalDuration);
  ctx.applyLineDraftText = applyLineDraftText;

  const TRANSLATE_PANEL_WIDTH_STYLE_ID = '__chat365_line_translate_panel_width_style__';
  const ensureTranslatePanelWidthStyle = () => {
    if (document.getElementById(TRANSLATE_PANEL_WIDTH_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = TRANSLATE_PANEL_WIDTH_STYLE_ID;
    style.textContent = `
      #__chat365_line_normal_translate__,
      #__chat365_line_ai_polish_translate__ {
        max-width: min(760px, calc(100vw - 120px)) !important;
        box-sizing: border-box !important;
        overflow: hidden !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  };

  let servicesStarted = false;
  const startServices = () => {
    if (servicesStarted) return;
    servicesStarted = true;
    ensureTranslatePanelWidthStyle();
    ctx.emitLineUrlToShell?.();
    ctx.showTypeSelector?.();
    ctx.applyDefaultFyTypeFromPlatform?.();
    ctx.setupMessageTranslationUi?.();
    ctx.setupFriendListPersonaSync?.();
    ctx.setupScriptGuideAutoReply?.();
    ctx.setupLineProfileSync?.();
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
      ensureTranslatePanelWidthStyle();
      ctx.emitLineUrlToShell?.();
      ctx.showTypeSelector?.();
      ctx.syncLineProfileStatus?.({ force: true });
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
    ctx.ipc.on('apply-polish-to-draft', async (_event, text) => {
      try {
        await applyLineDraftText(text);
      } catch (error) {
        console.error('[Line_9_ServiceBind] apply polish draft failed:', error);
      }
    });
    ctx.ipc.on('send-polished-message', async (_event, text) => {
      try {
        await sendLinePlainTextMessage(text);
      } catch (error) {
        console.error('[Line_9_ServiceBind] send polished message failed:', error);
      }
    });
  } catch (_) {}
})();
