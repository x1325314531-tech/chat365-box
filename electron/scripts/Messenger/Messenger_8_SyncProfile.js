/**
 * Messenger 平台：头像 / 未读数 / 在线状态同步到主进程（侧边栏卡片）。
 * 与 FaceBook_8_SyncProfile 对齐：
 * - 头像：侧栏「我的主页」SVG image（多语言 aria-label）+ 原 Bootstrap 兜底
 * - 未读：ctx.isUnread() 有未读则上报 999，否则 0（Messenger 仅蓝点无数字）
 * - 定时：页面就绪后延迟 2s 启动，每 10s 轮询
 */
(() => {
  const ctx = window.__chat365_messenger_ctx;
  if (!ctx?.ipc) return;
  if (window._state_messenger_?.profileSyncBound) return;
  (window._state_messenger_ = window._state_messenger_ || {}).profileSyncBound = true;

  const PROFILE_SYNC_INTERVAL_MS = 1000 * 10;
  const PROFILE_SYNC_START_DELAY_MS = 2000;

  /** 侧栏「我的头像」SVG：aria-label 随界面语言变化（与 FaceBook 相同） */
  const MY_PROFILE_SVG_ARIA_LABELS = [
    'Your profile',
    '你的个人主页',
    '自分のプロフィール',
    'Trang cá nhân của bạn',
  ];

  let profileSyncTimerId = null;

  const getCardId = () => String(ctx.cardId || window.electronAPI?.cardId || '').trim();

  const readSvgImageHref = (image) =>
    String(
      image?.getAttribute?.('xlink:href') ||
        image?.getAttribute?.('href') ||
        image?.href?.baseVal ||
        image?.href?.animVal ||
        '',
    ).trim();

  const isVisibleAvatarImage = (image) => {
    if (!image) return false;
    if (!readSvgImageHref(image) && !String(image?.src || image?.getAttribute?.('src') || '').trim()) return false;
    const rect = image.getBoundingClientRect?.();
    return !!rect && rect.width >= 16 && rect.height >= 16;
  };

  const pickVisibleLeftBottomAvatar = () => {
    const images = Array.from(document.querySelectorAll('svg image, img'));
    const candidates = images
      .filter(isVisibleAvatarImage)
      .map((image) => ({ image, rect: image.getBoundingClientRect() }))
      .filter(({ rect }) => rect.left <= 120 && rect.top >= window.innerHeight * 0.45)
      .sort((a, b) => a.rect.left - b.rect.left || b.rect.top - a.rect.top);
    return candidates[0]?.image || null;
  };

  const getAvatarUrl = () => {
    try {
      let profileSvg = null;
      for (const label of MY_PROFILE_SVG_ARIA_LABELS) {
        profileSvg = document.querySelector(
          `svg[aria-label="${label.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`,
        );
        if (profileSvg) break;
      }
      if (profileSvg) {
        const avatarImage = profileSvg.querySelector('image');
        const href = readSvgImageHref(avatarImage);
        if (href) return href;
      }

      // 原 Messenger Bootstrap 兜底
      const profileButton =
        document.querySelector('[aria-controls*="inbox_settings"][role="button"]') ||
        document.querySelector('[aria-controls*="inbox_settings"]') ||
        document.querySelector('[aria-label*="Settings" i][role="button"]') ||
        document.querySelector('[aria-haspopup="menu"][role="button"]');
      const profileImage =
        profileButton?.querySelector?.('svg image') ||
        profileButton?.querySelector?.('image') ||
        profileButton?.querySelector?.('img') ||
        pickVisibleLeftBottomAvatar();

      let avatarUrl = readSvgImageHref(profileImage);
      if (!avatarUrl) {
        avatarUrl = String(profileImage?.currentSrc || profileImage?.src || profileImage?.getAttribute?.('src') || '').trim();
      }
      if (!avatarUrl) {
        const fallbackImage = document.querySelector(
          'div[aria-label][aria-haspopup="menu"][role="button"] svg image, div[aria-label][aria-haspopup="menu"][role="button"] img',
        );
        avatarUrl = readSvgImageHref(fallbackImage) || String(fallbackImage?.src || '').trim();
      }
      return avatarUrl;
    } catch (_) {
      return '';
    }
  };

  /** 与 FaceBook SyncProfile 一致：有未读会话则 999，否则 0。 */
  const getUnreadCount = () => {
    try {
      if (typeof ctx.isUnread === 'function') {
        return ctx.isUnread() ? 999 : 0;
      }
    } catch (_) {}
    return 0;
  };

  const syncMessengerProfileStatus = () => {
    try {
      const avatarUrl = getAvatarUrl();
      const isOnline = !!avatarUrl;
      const payload = {
        platform: 'Messenger',
        online: isOnline,
        avatarUrl,
        myPhone: String(ctx.getContent_UserId?.() || '').trim(),
        unreadCount: getUnreadCount(),
      };
      const cardId = getCardId();
      if (cardId) payload.cardId = cardId;

      if (window.electronAPI?.notifyOnline && cardId) {
        window.electronAPI.notifyOnline(payload).catch((error) => {
          console.error('[Messenger_8_SyncProfile] sync profile status failed:', error);
        });
        return !!isOnline;
      }

      if (!window.electronAPI?.sendMsg) return false;
      window.electronAPI.sendMsg(payload).catch((error) => {
        console.error('[Messenger_8_SyncProfile] sync profile status failed:', error);
      });
      return !!isOnline;
    } catch (error) {
      console.error('[Messenger_8_SyncProfile] sync profile status error:', error);
      return false;
    }
  };

  const startMessengerProfileSyncScheduler = () => {
    if (profileSyncTimerId != null) return;
    syncMessengerProfileStatus();
    profileSyncTimerId = window.setInterval(syncMessengerProfileStatus, PROFILE_SYNC_INTERVAL_MS);
  };

  /** 页面就绪后启动 profile 定时同步（与 FaceBook 一致：延迟 2s）。 */
  const runProfileSyncOnPageReady = () => {
    const execute = () => {
      window.setTimeout(() => startMessengerProfileSyncScheduler(), PROFILE_SYNC_START_DELAY_MS);
    };
    if (document.readyState === 'complete') {
      execute();
      return;
    }
    window.addEventListener('load', execute, { once: true });
  };

  const setupMessengerProfileSync = () => {
    runProfileSyncOnPageReady();
  };

  ctx.getMessengerAvatarUrl = getAvatarUrl;
  ctx.getMessengerUnreadCount = getUnreadCount;
  ctx.syncMessengerProfileStatus = syncMessengerProfileStatus;
  ctx.setupMessengerProfileSync = setupMessengerProfileSync;
  // 兼容旧入口：Messenger_9_ServiceBind 仍调用 runProfileSyncOnPageReady
  ctx.runProfileSyncOnPageReady = runProfileSyncOnPageReady;
})();
