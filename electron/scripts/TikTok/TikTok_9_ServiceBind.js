/**
 * TikTok 注入链最后一步：统一启动前面分片挂到 ctx 上的服务。
 */
(() => {
  const ctx = window.__chat365_tiktok_ctx;
  if (!ctx?.ipc) return;
  if (window._state_tiktok_?.servicesBound) return;
  (window._state_tiktok_ = window._state_tiktok_ || {}).servicesBound = true;

  const PROFILE_SYNC_INTERVAL_MS = 1000 * 10;
  const PROFILE_SYNC_THROTTLE_MS = 1000 * 3;
  let profileSyncTimerId = null;
  let lastSyncedProfileSnapshot = '';
  let lastProfileSyncInvokeAt = 0;

  const getCardId = () => String(ctx.cardId || window.electronAPI?.cardId || '').trim();

  const readImageUrl = (image) =>
    String(
      image?.currentSrc ||
        image?.src ||
        image?.getAttribute?.('src') ||
        image?.getAttribute?.('href') ||
        image?.getAttribute?.('xlink:href') ||
        ''
    ).trim();

  const isVisibleImage = (image) => {
    if (!image) return false;
    const url = readImageUrl(image);
    if (!url) return false;
    const rect = image.getBoundingClientRect?.();
    return !!rect && rect.width >= 18 && rect.height >= 18;
  };

  const pickTikTokProfileAvatar = () => {
    const selectors = [
      '[data-e2e="nav-profile"] img',
      '[data-e2e="profile-icon"] img',
      '[data-e2e*="profile" i] img',
      'a[href^="/@"] img',
      'img[alt*="avatar" i]',
    ];
    for (const selector of selectors) {
      const image = Array.from(document.querySelectorAll(selector)).find(isVisibleImage);
      if (image) return image;
    }

    const images = Array.from(document.querySelectorAll('img[src]'));
    const candidates = images
      .filter(isVisibleImage)
      .map((image) => ({ image, rect: image.getBoundingClientRect() }))
      .filter(({ rect }) => rect.left <= 120 && rect.width <= 96 && rect.height <= 96)
      .sort((a, b) => a.rect.left - b.rect.left || b.rect.top - a.rect.top);
    return candidates[0]?.image || null;
  };

  const hasTikTokLoggedInSignal = (avatarUrl) =>
    !!(
      avatarUrl ||
      document.querySelector('[data-e2e="dm-new-chatbox"]') ||
      document.querySelector('[data-e2e="dm-new-conversation-list"]') ||
      document.querySelector('[data-e2e="dm-new-message-list"]') ||
      document.querySelector('[data-e2e="nav-profile"]')
    );

  const buildProfileSyncPayload = () => {
    const cardId = getCardId();
    if (!cardId) return null;

    const avatarUrl = readImageUrl(pickTikTokProfileAvatar());
    if (!hasTikTokLoggedInSignal(avatarUrl)) return null;

    return {
      cardId,
      platform: 'TikTok',
      online: true,
      avatarUrl,
      myPhone: String(ctx.getContent_UserIdCached?.() || ctx.getContent_UserId?.() || '').trim(),
      unreadCount: 0,
    };
  };

  const toProfileSnapshot = (payload) => JSON.stringify({
    cardId: payload.cardId,
    online: payload.online,
    avatarUrl: payload.avatarUrl || '',
    myPhone: payload.myPhone || '',
    unreadCount: payload.unreadCount || 0,
  });

  const syncTikTokProfileStatus = (options = {}) => {
    const force = !!options.force;
    try {
      if (!window.electronAPI?.notifyOnline) return false;
      const now = Date.now();
      if (!force && now - lastProfileSyncInvokeAt < PROFILE_SYNC_THROTTLE_MS) return false;

      const payload = buildProfileSyncPayload();
      if (!payload) return false;

      const snapshot = toProfileSnapshot(payload);
      if (!force && snapshot === lastSyncedProfileSnapshot) return true;

      lastProfileSyncInvokeAt = now;
      lastSyncedProfileSnapshot = snapshot;
      window.electronAPI.notifyOnline(payload).catch((error) => {
        console.error('[TikTok_9_ServiceBind] sync profile status failed:', error);
      });
      return true;
    } catch (error) {
      console.error('[TikTok_9_ServiceBind] sync profile status error:', error);
      return false;
    }
  };

  const startProfileSync = () => {
    syncTikTokProfileStatus({ force: true });
    if (profileSyncTimerId) return;
    profileSyncTimerId = window.setInterval(() => syncTikTokProfileStatus(), PROFILE_SYNC_INTERVAL_MS);
  };
  ctx.syncTikTokProfileStatus = syncTikTokProfileStatus;
  ctx.startTikTokProfileSync = startProfileSync;

  let servicesStarted = false;
  const startServices = () => {
    if (servicesStarted) return;
    servicesStarted = true;
    startProfileSync();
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
      syncTikTokProfileStatus({ force: true });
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
