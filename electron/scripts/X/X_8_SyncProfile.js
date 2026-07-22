/**
 * X 平台：头像 / 未读数 / 在线状态同步到主进程（侧边栏卡片）。
 * 性能优先：轻量定时轮询 + 快照去重；不对整页做 MutationObserver（X SPA 重绘频繁，开销更大）。
 */
(() => {
  const ctx = window.__chat365_x_ctx;
  if (!ctx?.ipc) return;
  if (window._state_x_?.profileSyncBound) return;
  (window._state_x_ = window._state_x_ || {}).profileSyncBound = true;

  const PROFILE_SYNC_INTERVAL_MS = 1000 * 5;
  const PROFILE_SYNC_THROTTLE_MS = 1000 * 2;

  const DM_TAB_SELECTOR = 'a[data-testid="AppTabBar_DirectMessage_Link"]';
  const ACCOUNT_BTN_SELECTOR = 'button[data-testid="SideNav_AccountSwitcher_Button"]';

  let profileSyncTimerId = null;
  let visibilityBound = false;
  let lastSyncedSnapshot = '';
  let lastSyncInvokeAt = 0;

  const getCardId = () => String(ctx.cardId || window.electronAPI?.cardId || '').trim();

  /** 提取未读整数；兼容 `6`、`20+`、`6 unread items` 等。 */
  const parseUnreadFromText = (text) => {
    const raw = String(text || '').trim();
    if (!raw) return null;
    // 可见徽章优先：整段就是数字或 20+
    const plain = raw.match(/^(\d+)\+?$/);
    if (plain) {
      const n = parseInt(plain[1], 10);
      return Number.isFinite(n) ? n : null;
    }
    const m =
      raw.match(/(\d+)\s*\+?\s*unread/i) ||
      raw.match(/(\d+)\s*\+?\s*未读/) ||
      raw.match(/(\d+)\s*\+/);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    return Number.isFinite(n) ? n : null;
  };

  /** 未读：优先读页面可见徽章（可能是 20+），不要先信 tab aria-label（常为未封顶真实总数）。 */
  const getUnreadCount = () => {
    try {
      const dmTab = document.querySelector(DM_TAB_SELECTOR);
      if (!dmTab) return 0;

      const badge =
        dmTab.querySelector('[aria-live="polite"]') ||
        dmTab.querySelector('[aria-label*="unread" i], [aria-label*="未读"]');

      const digitSpan =
        badge?.querySelector?.('span') ||
        dmTab.querySelector('[aria-live="polite"] span');
      const fromSpan = parseUnreadFromText(String(digitSpan?.textContent || '').trim());
      if (fromSpan != null) return fromSpan;

      const fromBadgeLabel = parseUnreadFromText(badge?.getAttribute?.('aria-label'));
      if (fromBadgeLabel != null) return fromBadgeLabel;

      const fromTabLabel = parseUnreadFromText(dmTab.getAttribute('aria-label'));
      if (fromTabLabel != null) return fromTabLabel;
    } catch (_) {}
    return 0;
  };

  /** 头像：Account menu 按钮内 img.src（见 .1planning/X头像）。 */
  const getAvatarUrl = () => {
    try {
      const accountBtn = document.querySelector(ACCOUNT_BTN_SELECTOR);
      if (!accountBtn) return '';
      const img = accountBtn.querySelector('img[src]');
      const src = String(img?.currentSrc || img?.src || img?.getAttribute?.('src') || '').trim();
      if (src) return src;

      const bgNode = accountBtn.querySelector('[style*="background-image"]');
      const styleText = String(bgNode?.getAttribute?.('style') || bgNode?.style?.backgroundImage || '');
      const m = styleText.match(/url\(["']?(https?:\/\/[^"')]+)["']?\)/i);
      return m ? String(m[1] || '').trim() : '';
    } catch (_) {
      return '';
    }
  };

  const isLoggedIn = () => !!document.querySelector(ACCOUNT_BTN_SELECTOR);

  const buildSyncPayload = () => {
    const cardId = getCardId();
    if (!cardId) return null;

    if (!isLoggedIn()) {
      return {
        cardId,
        platform: 'X',
        online: false,
        avatarUrl: '',
        myPhone: '',
        unreadCount: 0,
      };
    }

    const payload = {
      cardId,
      platform: 'X',
      online: true,
      myPhone: String(ctx.getContent_UserIdCached?.() || ctx.getContent_UserId?.() || '').trim(),
      unreadCount: getUnreadCount(),
    };
    const avatarUrl = getAvatarUrl();
    if (avatarUrl) payload.avatarUrl = avatarUrl;
    return payload;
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
        console.error('[X_8_SyncProfile] sync profile status failed:', error);
      });
    } catch (error) {
      console.error('[X_8_SyncProfile] sync profile status error:', error);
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

  const setupXProfileSync = () => {
    startProfileSyncScheduler();
    bindProfileSyncOnVisibilityChange();
  };

  ctx.getXUnreadCount = getUnreadCount;
  ctx.getXAvatarUrl = getAvatarUrl;
  ctx.syncXProfileStatus = syncProfileStatus;
  ctx.setupXProfileSync = setupXProfileSync;
})();
