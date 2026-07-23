/**
 * TikTok 平台：头像 / 未读数 / 在线状态同步到主进程（侧边栏卡片）。
 * 性能优先：轻量定时轮询 + 快照去重；不对整页做 MutationObserver。
 * 头像选择器沿用原 TikTok_9_ServiceBind 逻辑。
 */
(() => {
  const ctx = window.__chat365_tiktok_ctx;
  if (!ctx?.ipc) return;
  if (window._state_tiktok_?.profileSyncBound) return;
  (window._state_tiktok_ = window._state_tiktok_ || {}).profileSyncBound = true;

  const PROFILE_SYNC_INTERVAL_MS = 1000 * 5;
  const PROFILE_SYNC_THROTTLE_MS = 1000 * 2;

  let profileSyncTimerId = null;
  let visibilityBound = false;
  let lastSyncedSnapshot = '';
  let lastSyncInvokeAt = 0;

  const getCardId = () => String(ctx.cardId || window.electronAPI?.cardId || '').trim();

  /** 提取未读整数；兼容 `6`、`20+`。 */
  const parseUnreadFromText = (text) => {
    const raw = String(text || '').trim();
    if (!raw) return null;
    const plain = raw.match(/^(\d+)\+?$/);
    if (plain) {
      const n = parseInt(plain[1], 10);
      return Number.isFinite(n) ? n : null;
    }
    const m = raw.match(/(\d+)\s*\+/);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    return Number.isFinite(n) ? n : null;
  };

  /**
   * 未读：Messages 导航按钮角标（见 .1planning/TK有消息提醒html）。
   * 优先稳定 data-e2e="nav-messages"；避免依赖 css-*-hashed class。
   */
  const getUnreadCount = () => {
    try {
      const messagesBtn =
        document.querySelector('button[data-e2e="nav-messages"]') ||
        document.querySelector('[data-e2e="nav-messages"]') ||
        document.querySelector('button[aria-label="Messages"]') ||
        document.querySelector('button[aria-label*="消息" i]');
      if (!messagesBtn) return 0;

      const badgeRoot =
        messagesBtn.querySelector('sup') ||
        messagesBtn.querySelector('[class*="RedDot"]') ||
        messagesBtn.querySelector('[class*="Badge"]');

      const digitEl =
        (badgeRoot &&
          Array.from(badgeRoot.querySelectorAll('p, span')).find(
            (el) => parseUnreadFromText(el.textContent) != null,
          )) ||
        null;
      const fromDigit = parseUnreadFromText(digitEl?.textContent);
      if (fromDigit != null) return fromDigit;

      const fromBadge = parseUnreadFromText(badgeRoot?.textContent);
      if (fromBadge != null) return fromBadge;
    } catch (_) {}
    return 0;
  };

  const readImageUrl = (image) =>
    String(
      image?.currentSrc ||
        image?.src ||
        image?.getAttribute?.('src') ||
        image?.getAttribute?.('href') ||
        image?.getAttribute?.('xlink:href') ||
        '',
    ).trim();

  const isVisibleImage = (image) => {
    if (!image) return false;
    if (!readImageUrl(image)) return false;
    const rect = image.getBoundingClientRect?.();
    return !!rect && rect.width >= 18 && rect.height >= 18;
  };

  /** 头像：沿用原 ServiceBind 选择器。 */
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

  const getAvatarUrl = () => readImageUrl(pickTikTokProfileAvatar());

  const hasTikTokLoggedInSignal = (avatarUrl) =>
    !!(
      avatarUrl ||
      document.querySelector('[data-e2e="dm-new-chatbox"]') ||
      document.querySelector('[data-e2e="dm-new-conversation-list"]') ||
      document.querySelector('[data-e2e="dm-new-message-list"]') ||
      document.querySelector('[data-e2e="nav-profile"]') ||
      document.querySelector('button[data-e2e="nav-messages"]')
    );

  const buildSyncPayload = () => {
    const cardId = getCardId();
    if (!cardId) return null;

    const avatarUrl = getAvatarUrl();
    if (!hasTikTokLoggedInSignal(avatarUrl)) {
      return {
        cardId,
        platform: 'TikTok',
        online: false,
        avatarUrl: '',
        myPhone: '',
        unreadCount: 0,
      };
    }

    const payload = {
      cardId,
      platform: 'TikTok',
      online: true,
      myPhone: String(ctx.getContent_UserIdCached?.() || ctx.getContent_UserId?.() || '').trim(),
      unreadCount: getUnreadCount(),
    };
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
        console.error('[TikTok_8_SyncProfile] sync profile status failed:', error);
      });
      return !!payload.online;
    } catch (error) {
      console.error('[TikTok_8_SyncProfile] sync profile status error:', error);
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

  const setupTikTokProfileSync = () => {
    startProfileSyncScheduler();
    bindProfileSyncOnVisibilityChange();
  };

  ctx.getTikTokUnreadCount = getUnreadCount;
  ctx.getTikTokAvatarUrl = getAvatarUrl;
  ctx.syncTikTokProfileStatus = syncProfileStatus;
  ctx.setupTikTokProfileSync = setupTikTokProfileSync;
  // 兼容旧入口名
  ctx.startTikTokProfileSync = setupTikTokProfileSync;
})();
