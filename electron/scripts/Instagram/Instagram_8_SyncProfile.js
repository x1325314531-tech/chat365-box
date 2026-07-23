/**
 * Instagram 平台：头像 / 未读数 / 在线状态同步到主进程（侧边栏卡片）。
 * 性能优先：轻量定时轮询 + 快照去重；不对整页做 MutationObserver。
 * 头像选择器沿用原 Instagram_1_Bootstrap.syncInstagramProfileStatus。
 */
(() => {
  const ctx = window.__chat365_instagram_ctx;
  if (!ctx?.ipc) return;
  if (window._state_instagram_?.profileSyncBound) return;
  (window._state_instagram_ = window._state_instagram_ || {}).profileSyncBound = true;

  const PROFILE_SYNC_INTERVAL_MS = 1000 * 5;
  const PROFILE_SYNC_THROTTLE_MS = 1000 * 2;

  let profileSyncTimerId = null;
  let visibilityBound = false;
  let lastSyncedSnapshot = '';
  let lastSyncInvokeAt = 0;

  const getCardId = () => String(ctx.cardId || window.electronAPI?.cardId || '').trim();

  /** 提取未读整数；兼容 `6`、`20+`、`私信 - 1 条新通知链接`。 */
  const parseUnreadFromText = (text) => {
    const raw = String(text || '').trim();
    if (!raw) return null;
    const plain = raw.match(/^(\d+)\+?$/);
    if (plain) {
      const n = parseInt(plain[1], 10);
      return Number.isFinite(n) ? n : null;
    }
    const m =
      raw.match(/(\d+)\s*\+?\s*条?\s*新通知/) ||
      raw.match(/(\d+)\s*\+?\s*new\s*notif/i) ||
      raw.match(/(\d+)\s*\+?\s*unread/i) ||
      raw.match(/(\d+)\s*\+?\s*未读/) ||
      raw.match(/(\d+)\s*\+/);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    return Number.isFinite(n) ? n : null;
  };

  /**
   * 未读：侧栏「消息 / Direct」入口徽章（见 .1planning/INS有消息提醒）。
   * 优先读可见数字 span，再回退 aria-label；避免依赖易变的 x* 哈希 class。
   */
  const getUnreadCount = () => {
    try {
      const inboxLink =
        document.querySelector('a[href="/direct/inbox/"]') ||
        document.querySelector('a[href*="/direct/inbox"]') ||
        document.querySelector('a[href="/direct/inbox"]');
      if (!inboxLink) return 0;

      const badge =
        inboxLink.querySelector('[aria-label*="新通知"]') ||
        inboxLink.querySelector('[aria-label*="通知"]') ||
        inboxLink.querySelector('[aria-label*="notification" i]') ||
        inboxLink.querySelector('[aria-label*="Direct" i]') ||
        inboxLink.querySelector('[aria-label*="私信"]');

      const digitSpan =
        (badge &&
          Array.from(badge.querySelectorAll('span')).find((span) => parseUnreadFromText(span.textContent) != null)) ||
        null;
      const fromSpan = parseUnreadFromText(digitSpan?.textContent);
      if (fromSpan != null) return fromSpan;

      const fromBadgeLabel = parseUnreadFromText(badge?.getAttribute?.('aria-label'));
      if (fromBadgeLabel != null) return fromBadgeLabel;

      const fromLinkLabel = parseUnreadFromText(inboxLink.getAttribute('aria-label'));
      if (fromLinkLabel != null) return fromLinkLabel;
    } catch (_) {}
    return 0;
  };

  const readSvgImageHref = (image) =>
    String(
      image?.getAttribute?.('xlink:href') ||
        image?.getAttribute?.('href') ||
        image?.href?.baseVal ||
        image?.href?.animVal ||
        '',
    ).trim();

  const readImageUrl = (image) =>
    String(
      image?.currentSrc ||
        image?.src ||
        image?.getAttribute?.('src') ||
        readSvgImageHref(image) ||
        '',
    ).trim();

  const isVisibleAvatarImage = (image) => {
    if (!image) return false;
    if (!readImageUrl(image)) return false;
    const rect = image.getBoundingClientRect?.();
    return !!rect && rect.width >= 12 && rect.height >= 12;
  };

  const pickVisibleLeftBottomAvatar = () => {
    const images = Array.from(document.querySelectorAll('svg image, img'));
    const candidates = images
      .filter(isVisibleAvatarImage)
      .map((image) => ({ image, rect: image.getBoundingClientRect() }))
      .filter(({ rect }) => rect.left <= 120 && rect.top >= window.innerHeight * 0.45)
      .sort((a, b) => a.rect.left - b.rect.left || b.rect.top - a.rect.top || b.rect.width - a.rect.width);
    return candidates[0]?.image || null;
  };

  /** 头像：沿用原 Bootstrap 选择器。 */
  const getAvatarUrl = () => {
    try {
      const profileButton =
        document.querySelector('[aria-controls*="inbox_settings"][role="button"]') ||
        document.querySelector('[aria-controls*="inbox_settings"]') ||
        document.querySelector('[aria-label*="Settings" i][role="button"]') ||
        document.querySelector('[aria-haspopup="menu"][role="button"]');
      const profileImage =
        profileButton?.querySelector?.('svg image') ||
        profileButton?.querySelector?.('img') ||
        profileButton?.querySelector?.('image') ||
        pickVisibleLeftBottomAvatar();

      let avatarUrl = readImageUrl(profileImage);
      if (!avatarUrl) {
        const fallbackImage = document.querySelector(
          'div[aria-label][aria-haspopup="menu"][role="button"] svg image, div[aria-label][aria-haspopup="menu"][role="button"] img',
        );
        avatarUrl = readImageUrl(fallbackImage);
      }
      return avatarUrl;
    } catch (_) {
      return '';
    }
  };

  const isLoggedIn = () => !!getAvatarUrl();

  const buildSyncPayload = () => {
    const cardId = getCardId();
    if (!cardId) return null;

    const avatarUrl = getAvatarUrl();
    if (!avatarUrl) {
      return {
        cardId,
        platform: 'Instagram',
        online: false,
        avatarUrl: '',
        myPhone: '',
        unreadCount: 0,
      };
    }

    return {
      cardId,
      platform: 'Instagram',
      online: true,
      avatarUrl,
      myPhone: String(ctx.getContent_UserId?.() || '').trim(),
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
        console.error('[Instagram_8_SyncProfile] sync profile status failed:', error);
      });
      return !!payload.online;
    } catch (error) {
      console.error('[Instagram_8_SyncProfile] sync profile status error:', error);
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

  /** 启动后短时重试，等待登录头像 DOM 渲染，再进入定时轮询。 */
  const bootProfileSyncWithRetry = () => {
    let attemptsLeft = 20;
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

  const setupInstagramProfileSync = () => {
    bootProfileSyncWithRetry();
    bindProfileSyncOnVisibilityChange();
  };

  ctx.getInstagramUnreadCount = getUnreadCount;
  ctx.getInstagramAvatarUrl = getAvatarUrl;
  ctx.syncInstagramProfileStatus = syncProfileStatus;
  ctx.setupInstagramProfileSync = setupInstagramProfileSync;
  // 兼容旧入口名
  ctx.runProfileSyncOnPageReady = setupInstagramProfileSync;
})();
