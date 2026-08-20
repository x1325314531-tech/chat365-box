/**
 * X 注入链最后一步：统一启动前面分片挂到 ctx 上的服务。
 */
(() => {
  const ctx = window.__chat365_x_ctx;
  if (!ctx?.ipc) return;
  if (window._state_x_?.servicesBound) return;
  (window._state_x_ = window._state_x_ || {}).servicesBound = true;
  const ipc = ctx.ipc;

  window.Chat365ScriptGuideLoadingOverlay?.bind?.(ctx);

  const applyXDraftText = async (text) => {
    const content = String(text || '').trim();
    if (!content) return false;
    const ok = await ctx.replaceXComposerText?.(null, content);
    if (ok) ctx.focusChatInputCaretEnd?.();
    return !!ok;
  };

  const sendXPlainTextMessage = async (text, options = {}) => {
    if (typeof ctx.sendScriptGuidePlainText === 'function') {
      return ctx.sendScriptGuidePlainText(text, options);
    }
    console.warn('[X_9_ServiceBind] sendScriptGuidePlainText missing');
    return false;
  };

  const sendXImageMessage = async (imageUrl, options = {}) => {
    if (typeof ctx.sendScriptGuideImage === 'function') {
      return ctx.sendScriptGuideImage(imageUrl, options);
    }
    console.warn('[X_9_ServiceBind] sendScriptGuideImage missing');
    return false;
  };

  ctx.scriptGuide = {
    getHistory: (limit = 10) => {
      const count = Math.max(1, Math.min(50, Number(limit) || 10));
      const list = ctx.getLatestConversationMessageTexts?.(count);
      return Array.isArray(list) ? list : [];
    },
    applyDraft: applyXDraftText,
    sendMessage: sendXPlainTextMessage,
    sendImage: sendXImageMessage,
  };

  ipc.on('script-guide-apply-draft', async (_event, text) => {
    try {
      await applyXDraftText(text);
    } catch (error) {
      console.error('[X_9_ServiceBind] script-guide-apply-draft failed:', error);
    }
  });

  ipc.on('script-guide-send-message', async (_event, text, options = {}) => {
    try {
      await sendXPlainTextMessage(text, options);
    } catch (error) {
      console.error('[X_9_ServiceBind] script-guide-send-message failed:', error);
    }
  });

  let servicesStarted = false;
  const startServices = () => {
    if (servicesStarted) return;
    servicesStarted = true;
    ctx.emitXUrlToShell?.();
    ctx.showTypeSelector?.();
    ctx.applyDefaultFyTypeFromPlatform?.();
    ctx.setupMessageTranslationUi?.();
    ctx.setupPostTranslationUi?.();
    ctx.setupPostReplyUi?.();
    ctx.setupFriendListPersonaSync?.();
    ctx.setupScriptGuideAutoReply?.();
    ctx.setupXProfileSync?.();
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
      ctx.emitXUrlToShell?.();
      ctx.showTypeSelector?.();
      ctx.setupMessageTranslationUi?.();
      ctx.setupPostTranslationUi?.();
      ctx.setupPostReplyUi?.();
      ctx.renderXPostTranslations?.().catch?.(() => {});
      ctx.syncXProfileStatus?.();
    }, 500);
  });
})();

