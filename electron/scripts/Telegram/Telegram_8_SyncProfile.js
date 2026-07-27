/**
 * Telegram 平台：头像 / 未读数 / 在线状态同步到主进程（侧边栏卡片）。
 * 性能优先：轻量定时轮询 + 快照去重；不对整页做 MutationObserver。
 * 头像选择器沿用原 Telegram_0_1_Bootstrap.syncTelegramProfileStatus。
 */
(() => {
  const ctx = window.__chat365_telegram_ctx;
  if (!ctx?.ipc) return;
  if (window._state_telegram_?.profileSyncBound) return;
  (window._state_telegram_ = window._state_telegram_ || {}).profileSyncBound = true;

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
   * 未读：累加好友列表项徽章数字（见 .1planning/TG有消息提醒）。
   * 优先用较稳定结构 `.chat-badge-transition`；`AZv7Grjw` 为构建哈希，仅作兼容，变了不影响。
   */
  const getUnreadCount = () => {
    let total = 0;
    try {
      const wrap =
        ctx.getElement_FriendListWrap?.() ||
        document.querySelector('.chat-list') ||
        document.querySelector('#LeftColumn') ||
        document;

      const badgeRoots = wrap.querySelectorAll(
        '.ListItem.Chat .chat-badge-transition, .chat-item-clickable .chat-badge-transition',
      );
      const seen = new Set();
      const addFromEl = (el) => {
        if (!el || seen.has(el)) return;
        const n = parseUnreadFromText(el.textContent);
        if (n == null) return;
        seen.add(el);
        total += n;
      };

      badgeRoots.forEach((root) => {
        const digitSpan =
          Array.from(root.querySelectorAll('span')).find((span) => parseUnreadFromText(span.textContent) != null) ||
          null;
        addFromEl(digitSpan || root);
      });

      // 兼容旧/变体：若结构选择器未命中，再试历史哈希 class
      if (!badgeRoots.length) {//可以删除
        wrap.querySelectorAll('.ListItem.Chat span.AZv7Grjw, .chat-item-clickable span.AZv7Grjw').forEach(addFromEl);
      }
    } catch (_) {}
    return total;
  };

  /** 头像：沿用原 Bootstrap 选择器。 */
  const getAvatarUrl = () => {
    try {
      const avatarImg =
        document.querySelector('.LeftMainHeader .Avatar img.Avatar__media') ||
        document.querySelector('.DropdownMenu.main-menu ~ .Avatar img') ||
        document.querySelector('div[class*="account-avatar"] img') ||
        document.querySelector('.LeftMainHeader .Avatar img');
      return String(avatarImg?.currentSrc || avatarImg?.src || avatarImg?.getAttribute?.('src') || '').trim();
    } catch (_) {
      return '';
    }
  };

  const isLoggedIn = () => !!getAvatarUrl() || !!document.querySelector('.LeftMainHeader .Avatar');

  const buildSyncPayload = () => {
    const cardId = getCardId();
    if (!cardId) return null;

    if (!isLoggedIn()) {
      return {
        cardId,
        platform: 'Telegram',
        online: false,
        avatarUrl: '',
        myPhone: '',
        unreadCount: 0,
      };
    }

    const payload = {
      cardId,
      platform: 'Telegram',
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
      if (!window.electronAPI?.notifyOnline && !window.electronAPI?.sendMsg) return;

      const now = Date.now();
      if (!force && now - lastSyncInvokeAt < PROFILE_SYNC_THROTTLE_MS) return;

      const payload = buildSyncPayload();
      if (!payload) return;

      const snapshot = toSyncSnapshot(payload);
      if (!force && snapshot === lastSyncedSnapshot) return;

      lastSyncInvokeAt = now;
      lastSyncedSnapshot = snapshot;

      const notify = window.electronAPI.notifyOnline || window.electronAPI.sendMsg;
      notify.call(window.electronAPI, payload).catch((error) => {
        console.error('[Telegram_8_SyncProfile] sync profile status failed:', error);
      });
    } catch (error) {
      console.error('[Telegram_8_SyncProfile] sync profile status error:', error);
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

  const setupTelegramProfileSync = () => {
    startProfileSyncScheduler();
    bindProfileSyncOnVisibilityChange();
  };

  ctx.getTelegramUnreadCount = getUnreadCount;
  ctx.getTelegramAvatarUrl = getAvatarUrl;
  ctx.syncTelegramProfileStatus = syncProfileStatus;
  ctx.setupTelegramProfileSync = setupTelegramProfileSync;
})();
