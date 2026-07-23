/**
 * FaceBook 平台：头像 / 未读数 / 在线状态同步到主进程（侧边栏卡片）。
 * 从 FaceBook_1_Bootstrap 迁出，行为保持一致：
 * - 头像：侧栏「我的主页」SVG image
 * - 未读：ctx.isUnread() 有未读则上报 999，否则 0
 * - 定时：页面就绪后延迟 2s 启动，每 10s 轮询
 */
(() => {
  const ctx = window.__chat365_fb_ctx;
  if (!ctx?.ipc) return;
  if (window._state_fb_?.profileSyncBound) return;
  (window._state_fb_ = window._state_fb_ || {}).profileSyncBound = true;

  const PROFILE_SYNC_INTERVAL_MS = 1000 * 10;
  const PROFILE_SYNC_START_DELAY_MS = 2000;

  /** Messenger 侧栏「我的头像」SVG：aria-label 随界面语言变化 */
  const MY_PROFILE_SVG_ARIA_LABELS = [
    'Your profile',
    '你的个人主页',
    '自分のプロフィール',
    'Trang cá nhân của bạn',
  ];

  let profileSyncTimerId = null;

  const getCardId = () => String(ctx.cardId || window.electronAPI?.cardId || '').trim();

  const getAvatarUrl = () => {
    try {
      let profileSvg = null;
      for (const label of MY_PROFILE_SVG_ARIA_LABELS) {
        profileSvg = document.querySelector(
          `svg[aria-label="${label.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`,
        );
        if (profileSvg) break;
      }
      const avatarImage = profileSvg ? profileSvg.querySelector('image') : null;
      return String(
        avatarImage?.getAttribute('xlink:href') || avatarImage?.getAttribute('href') || '',
      ).trim();
    } catch (_) {
      return '';
    }
  };

  /** 与原 Bootstrap 一致：有未读会话则 999，否则 0。 */
  const getUnreadCount = () => {
    try {
      if (typeof ctx.isUnread === 'function') {
        return ctx.isUnread() ? 999 : 0;
      }
    } catch (_) {}
    return 0;
  };

  const syncFaceBookProfileStatus = () => {
    try {
      const avatarUrl = getAvatarUrl();
      const isOnline = !!avatarUrl;
      const payload = {
        platform: 'FaceBook',
        online: isOnline,
        avatarUrl,
        myPhone: '',
        unreadCount: getUnreadCount(),
      };
      const cardId = getCardId();
      if (cardId) payload.cardId = cardId;

      if (window.electronAPI?.notifyOnline && cardId) {
        window.electronAPI.notifyOnline(payload).catch((error) => {
          console.error('[FaceBook_8_SyncProfile] sync profile status failed:', error);
        });
        return;
      }

      if (!window.electronAPI?.sendMsg) return;
      window.electronAPI.sendMsg(payload).catch((error) => {
        console.error('[FaceBook_8_SyncProfile] sync profile status failed:', error);
      });
    } catch (error) {
      console.error('[FaceBook_8_SyncProfile] sync profile status error:', error);
    }
  };

  const startFaceBookProfileSyncScheduler = () => {
    if (profileSyncTimerId != null) return;
    syncFaceBookProfileStatus();
    profileSyncTimerId = window.setInterval(syncFaceBookProfileStatus, PROFILE_SYNC_INTERVAL_MS);
  };

  /** 页面就绪后启动 profile 定时同步（与原 Bootstrap 一致：延迟 2s）。 */
  const runProfileSyncOnPageReady = () => {
    const execute = () => {
      window.setTimeout(() => startFaceBookProfileSyncScheduler(), PROFILE_SYNC_START_DELAY_MS);
    };
    if (document.readyState === 'complete') {
      execute();
      return;
    }
    window.addEventListener('load', execute, { once: true });
  };

  const setupFaceBookProfileSync = () => {
    runProfileSyncOnPageReady();
  };

  ctx.getFaceBookAvatarUrl = getAvatarUrl;
  ctx.getFaceBookUnreadCount = getUnreadCount;
  ctx.syncFaceBookProfileStatus = syncFaceBookProfileStatus;
  ctx.setupFaceBookProfileSync = setupFaceBookProfileSync;
  // 兼容旧入口：FaceBook_9_ServiceBind 仍调用 runProfileSyncOnPageReady
  ctx.runProfileSyncOnPageReady = runProfileSyncOnPageReady;
})();
