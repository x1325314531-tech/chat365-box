/**
 * WhatsApp 注入链最后一步：统一启动前面分片挂到 ctx 上的服务。
 */
(() => {
  const ctx = window.__chat365_wa_ctx;
  if (!ctx?.ipc) return;
  if (window._state_wa_?.servicesBound) return;
  (window._state_wa_ = window._state_wa_ || {}).servicesBound = true;

  const PROFILE_SYNC_INTERVAL_MS = 1000 * 5;
  const PROFILE_SYNC_THROTTLE_MS = 1000 * 2;    

  /** 获取未读消息数量：累加 span[data-testid="icon-unread-count"] 的文本数字。 */
  const getUnreadCount = () => {
    let total = 0;
    try {
      document.querySelectorAll('span[data-testid="icon-unread-count"]').forEach((el) => {
        const text = String(el.textContent || '').trim();
        if (/^\d+$/.test(text)) {
          const container = el.closest('div[data-testid="cell-frame-container"]');
          if (!container || container.querySelector('span[data-testid="archive-refreshed"]')) {
            return;
          }
          if (el.parentElement?.parentElement?.parentElement?.parentElement?.tagName === 'BUTTON') {
            return;
          }
          total += parseInt(text, 10);
        }
      });
    } catch (_) {}
    return total;
  };

  const getAvatarUrl = () => {
    if (1 == 1) return '';
    const meTab = document.querySelector('div[data-testid="navbar-item-me-tab-photo"]');
    if (meTab) {
      const avatarImg = meTab.querySelector('img');
      return String(avatarImg?.src || '').trim();
    }
    return '';
  };

  /** 定时轮询 syncProfileStatus 的 setInterval 句柄；非 null 表示调度器已启动 */
  let profileSyncTimerId = null;
  /** 是否已绑定 visibilitychange 监听，避免重复注册 */
  let visibilityBound = false;
  /** 上次成功上报的 profile 快照（JSON），与本次一致则跳过 notifyOnline，减少无效 IPC */
  let lastSyncedSnapshot = '';
  /** 上次执行 syncProfileStatus 的时间戳（ms），配合 PROFILE_SYNC_THROTTLE_MS 做调用节流 */
  let lastSyncInvokeAt = 0;

  const getCardId = () => String(ctx.cardId || window.electronAPI?.cardId || '').trim();

  const buildSyncPayload = () => {
    const cardId = getCardId();
    if (!cardId) return null;

    const meTab = document.querySelector('div[data-testid="navbar-item-me-tab-photo"]');
    const isOnline = !!meTab;
    if (!isOnline) {
      return {
        cardId,
        platform: 'WhatsApp',
        online: false,
        avatarUrl: '',
        myPhone: '',
        unreadCount: 0,
      };
    }

    const payload = {
      cardId,
      platform: 'WhatsApp',
      online: true,
      myPhone: String(ctx.old_getMyPhone?.() || '').trim(),
      unreadCount: getUnreadCount(),
    };
    const avatarUrl = getAvatarUrl();
    if (avatarUrl) payload.avatarUrl = avatarUrl;
    return payload;
  };

  const toSyncSnapshot = (payload) => JSON.stringify({
    cardId: payload.cardId,
    online: payload.online,
    unreadCount: payload.unreadCount,
    myPhone: payload.myPhone || '',
    avatarUrl: payload.avatarUrl || '',
  });

  /** 同步 WhatsApp 登录状态/头像/手机号/未读数到主进程（用于侧边栏卡片 online-status）。 */
  const syncProfileStatus = (options = {}) => {
    console.log('.........syncProfileStatus.........0', options);
    const force = !!options.force;
    try {
      if (!window.electronAPI?.notifyOnline) return;

      const now = Date.now();
      if (!force && now - lastSyncInvokeAt < PROFILE_SYNC_THROTTLE_MS) return;

      const payload = buildSyncPayload();
      if (!payload) return;

      const snapshot = toSyncSnapshot(payload);
      if (!force && snapshot === lastSyncedSnapshot) return;

      lastSyncInvokeAt = now;
      lastSyncedSnapshot = snapshot;

      window.electronAPI.notifyOnline(payload).catch((error) => {
        console.error('[WhatsApp_9_ServiceBind] sync profile status failed:', error);
      });
    } catch (error) {
      console.error('[WhatsApp_9_ServiceBind] sync profile status error:', error);
    }
  };

  /** 定时轮询同步 profile 状态（不判断 visible，hidden 时也执行）。 */
  const tickProfileSync = () => {
    syncProfileStatus();
  };

  /** 启动后立即同步一次，之后每 20 秒轮询。 */
  const startProfileSyncScheduler = () => {
    if (profileSyncTimerId != null) return;
    syncProfileStatus({ force: true });
    profileSyncTimerId = window.setInterval(tickProfileSync, PROFILE_SYNC_INTERVAL_MS);
  };

  /** 切回 visible 时立即同步一次。 */
  const bindProfileSyncOnVisibilityChange = () => {
    if (visibilityBound) return;
    visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        syncProfileStatus({ force: true });
      }
    });
  };

  let servicesStarted = false;
  const startServices = () => {
    if (servicesStarted) return;
    servicesStarted = true;
    ctx.emitWhatsAppUrlToShell?.();
    ctx.showTypeSelector?.();
    ctx.applyDefaultFyTypeFromPlatform?.();
    ctx.setupMessageTranslationUi?.();
    ctx.setupFriendListPersonaSync?.();
    ctx.setupWhatsAppFansSync?.();
    ctx.renderHeaderTranslateHint?.(false);
    startProfileSyncScheduler();
    bindProfileSyncOnVisibilityChange();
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
      ctx.showTypeSelector?.();
      ctx.setupMessageTranslationUi?.();
      ctx.setupWhatsAppFansSync?.();
      syncProfileStatus(); 
    }, 500);
  });
})();
