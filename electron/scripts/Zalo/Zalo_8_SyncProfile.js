/**
 * Zalo 平台：头像 / 未读数 / 在线状态同步到主进程（侧边栏卡片）。
 * 性能优先：轻量定时轮询 + 快照去重；不对整页做 MutationObserver。
 * 头像选择器沿用原 Zalo_0_1_Bootstrap.syncZaloProfileStatus。
 *
 * 未读特殊规则（见 .1planning/Zalo有消息提醒html）：
 * badge 是图标 class，如 fa-5_Plus_24_Line / fa-4 / fa-1，数字 N 表示未读条数，最多显示 5。
 */
(() => {
  const ctx = window.__chat365_zalo_ctx;
  if (!ctx?.ipc) return;
  if (window._state_zalo_?.profileSyncBound) return;
  (window._state_zalo_ = window._state_zalo_ || {}).profileSyncBound = true;

  const PROFILE_SYNC_INTERVAL_MS = 1000 * 5;
  const PROFILE_SYNC_THROTTLE_MS = 1000 * 2;
  const UNREAD_DISPLAY_MAX = 5;

  let profileSyncTimerId = null;
  let visibilityBound = false;
  let lastSyncedSnapshot = '';
  let lastSyncInvokeAt = 0;

  const getCardId = () => String(ctx.cardId || window.electronAPI?.cardId || '').trim();

  /**
   * 从 fa-N / fa-N_Plus_... 类名解析未读数。
   * 例：fa-5_Plus_24_Line → 5；fa-1 → 1。上限 5。
   */
  const parseUnreadFromFaClass = (className) => {
    const raw = String(className || '');
    const m = raw.match(/(?:^|\s)fa-(\d+)(?:_|\s|$)/);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.min(n, UNREAD_DISPLAY_MAX);
  };

  /** 未读：Messages Tab 角标 .z-noti-badge__content 的 fa-N 类。 */
  const getUnreadCount = () => {
    try {
      const icon =
        document.querySelector('[data-id="div_Main_TabMsg"] .z-noti-badge__content') ||
        document.querySelector('.leftbar-unread-badge .z-noti-badge__content') ||
        document.querySelector('.leftbar-tab .z-noti-badge .z-noti-badge__content') ||
        document.querySelector('.z-noti-badge.--counter .z-noti-badge__content');
      if (!icon) return 0;

      const fromClass = parseUnreadFromFaClass(icon.getAttribute?.('class') || icon.className);
      if (fromClass != null) return fromClass;

      // 兜底：若将来改成文本数字
      const text = String(icon.textContent || '').trim();
      const plain = text.match(/^(\d+)\+?$/);
      if (plain) {
        const n = parseInt(plain[1], 10);
        return Number.isFinite(n) ? Math.min(n, UNREAD_DISPLAY_MAX) : 0;
      }
    } catch (_) {}
    return 0;
  };

  /** 头像：沿用原 Bootstrap 选择器。 */
  const getAvatarUrl = () => {
    try {
      const img =
        document.querySelector('div[idelement="avatar"] img') ||
        document.querySelector('.nav__tabs__zalo [idelement="avatar"] img') ||
        document.querySelector('.zavatar-container[idelement="avatar"] img');
      return String(img?.currentSrc || img?.src || img?.getAttribute?.('src') || '').trim();
    } catch (_) {
      return '';
    }
  };

  const isZaloLoggedIn = () =>
    !!(
      document.querySelector('#chat-box-input-container-id') ||
      document.querySelector('#conversationListId') ||
      document.querySelector('#messageView') ||
      document.querySelector('#messageViewScroll') ||
      document.querySelector('[data-id="div_Main_TabMsg"]')
    );

  const buildSyncPayload = () => {
    const cardId = getCardId();
    if (!cardId) return null;

    const isLogged = isZaloLoggedIn();
    const avatarUrl = isLogged ? getAvatarUrl() : '';
    const myPhone = String(ctx.getContent_UserIdCached?.() || ctx.getContent_UserId?.() || '').trim();

    if (!isLogged) {
      return {
        cardId,
        platform: 'Zalo',
        online: false,
        avatarUrl: '',
        myPhone: '',
        unreadCount: 0,
      };
    }

    return {
      cardId,
      platform: 'Zalo',
      online: !!(avatarUrl || myPhone),
      avatarUrl: avatarUrl || '',
      myPhone,
      unreadCount: getUnreadCount(),
    };
  };

  const toSyncSnapshot = (payload) =>
    JSON.stringify({
      cardId: payload.cardId,
      online: payload.online,
      unreadCount: payload.unreadCount,
      myPhone: payload.myPhone || '',
      avatarUrl: payload.avatarUrl || '',
    });

  const syncProfileStatus = (options = {}) => {
    const force = !!options.force;
    try {
      if (!window.electronAPI?.notifyOnline && !window.electronAPI?.sendMsg) return false;

      const now = Date.now();
      if (!force && now - lastSyncInvokeAt < PROFILE_SYNC_THROTTLE_MS) return false;

      const payload = buildSyncPayload();
      if (!payload) return false;

      const snapshot = toSyncSnapshot(payload);
      if (!force && snapshot === lastSyncedSnapshot) return !!payload.online;

      lastSyncInvokeAt = now;
      lastSyncedSnapshot = snapshot;

      const notify = window.electronAPI.notifyOnline || window.electronAPI.sendMsg;
      notify.call(window.electronAPI, payload).catch((error) => {
        console.error('[Zalo_8_SyncProfile] sync profile status failed:', error);
      });
      return !!payload.online;
    } catch (error) {
      console.error('[Zalo_8_SyncProfile] sync profile status error:', error);
      return false;
    }
  };

  const startProfileSyncScheduler = () => {
    if (profileSyncTimerId != null) return;
    syncProfileStatus({ force: true });
    profileSyncTimerId = window.setInterval(() => syncProfileStatus(), PROFILE_SYNC_INTERVAL_MS);
  };

  const bindProfileSyncOnVisibilityChange = () => {
    if (visibilityBound) return;
    visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        syncProfileStatus({ force: true });
      }
    });
  };

  /** 启动后短时重试，等待登录头像 DOM，再进入定时轮询。 */
  const bootProfileSyncWithRetry = () => {
    let attemptsLeft = 24;
    const retry = () => {
      attemptsLeft -= 1;
      const synced = syncProfileStatus({ force: true });
      if (synced || attemptsLeft <= 0) {
        startProfileSyncScheduler();
        return;
      }
      window.setTimeout(retry, 500);
    };
    window.setTimeout(retry, 800);
  };

  const setupZaloProfileSync = () => {
    bootProfileSyncWithRetry();
    bindProfileSyncOnVisibilityChange();
  };

  /** 兼容旧入口：页面就绪后再启动（原 Bootstrap 延迟约 1.5s）。 */
  const runProfileSyncOnPageReady = () => {
    const execute = () => window.setTimeout(setupZaloProfileSync, 1500);
    if (document.readyState === 'complete') {
      execute();
      return;
    }
    window.addEventListener('load', execute, { once: true });
  };

  ctx.getZaloUnreadCount = getUnreadCount;
  ctx.getZaloAvatarUrl = getAvatarUrl;
  ctx.syncZaloProfileStatus = syncProfileStatus;
  ctx.setupZaloProfileSync = setupZaloProfileSync;
  ctx.runProfileSyncOnPageReady = runProfileSyncOnPageReady;
})();
