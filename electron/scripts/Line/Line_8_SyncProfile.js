/**
 * Line platform: sync login status/avatar/unread count to the main process
 * so the sidebar cards can render the real avatar and online indicator.
 */
(() => {
  const ctx = window.__chat365_line_ctx;
  if (!ctx?.ipc) return;
  if (window._state_line_?.profileSyncBound) return;
  (window._state_line_ = window._state_line_ || {}).profileSyncBound = true;

  const PROFILE_SYNC_INTERVAL_MS = 1000 * 5;
  const PROFILE_SYNC_THROTTLE_MS = 1000 * 2;

  let profileSyncTimerId = null;
  let visibilityBound = false;
  let lastSyncedSnapshot = '';
  let lastSyncInvokeAt = 0;

  const isVisible = (el) => {
    if (!el || !document.contains(el)) return false;
    const rect = el.getBoundingClientRect?.();
    return !!rect && rect.width > 0 && rect.height > 0;
  };

  const getCardId = () => String(ctx.cardId || window.electronAPI?.cardId || '').trim();

  const readCssBackgroundUrl = (el) => {
    try {
      const value = String(window.getComputedStyle(el)?.backgroundImage || '');
      const match = value.match(/url\((['"]?)(.*?)\1\)/i);
      return String(match?.[2] || '').trim();
    } catch (_) {
      return '';
    }
  };

  const readImageUrl = (el) =>
    String(el?.currentSrc || el?.src || el?.getAttribute?.('src') || el?.getAttribute?.('data-src') || readCssBackgroundUrl(el) || '').trim();

  const queryAllDeep = (selectors) => {
    const roots = [document];
    const result = [];
    const seenRootHosts = new Set();
    const pushShadowRoots = (root) => {
      try {
        root.querySelectorAll?.('*')?.forEach((el) => {
          if (el.shadowRoot && !seenRootHosts.has(el)) {
            seenRootHosts.add(el);
            roots.push(el.shadowRoot);
          }
        });
      } catch (_) {}
    };

    for (let i = 0; i < roots.length; i += 1) {
      const root = roots[i];
      for (const selector of selectors) {
        try {
          root.querySelectorAll?.(selector)?.forEach((el) => result.push(el));
        } catch (_) {}
      }
      pushShadowRoots(root);
    }
    return result;
  };

  const getLineAvatarCandidates = () => {
    const selectors = [
      'img[class*="profile"]',
      'img[class*="avatar"]',
      'img[class*="user"]',
      'button img',
      '[role="button"] img',
      'img',
      '[class*="profile"][style*="background"]',
      '[class*="avatar"][style*="background"]',
      '[class*="user"][style*="background"]',
      '[style*="background-image"]',
    ];
    const seen = new Set();
    const list = [];
    queryAllDeep(selectors).forEach((el) => {
      if (seen.has(el)) return;
      seen.add(el);
      list.push(el);
    });
    return list;
  };

  const looksLikeUsableAvatar = (el) => {
    if (!isVisible(el)) return false;
    const url = readImageUrl(el);
    if (!url || url.startsWith('data:image/svg')) return false;
    const rect = el.getBoundingClientRect?.();
    if (!rect) return false;
    if (rect.width < 24 || rect.height < 24 || rect.width > 90 || rect.height > 90) return false;
    const alt = String(el.getAttribute?.('alt') || '').toLowerCase();
    const cls = String(el.className || '').toLowerCase();
    const src = url.toLowerCase();
    if (alt.includes('icon') || cls.includes('icon') || src.includes('/icon')) return false;
    return true;
  };

  const scoreAvatarCandidate = (el) => {
    const rect = el.getBoundingClientRect?.();
    if (!rect) return -Infinity;
    let score = 0;
    const cls = String(el.className || '').toLowerCase();
    const alt = String(el.getAttribute?.('alt') || '').toLowerCase();
    const parentText = String(el.closest?.('button,[role="button"],a,div')?.textContent || '').trim().toLowerCase();

    if (cls.includes('profile') || alt.includes('profile') || parentText.includes('profile')) score += 20;
    if (cls.includes('avatar') || alt.includes('avatar')) score += 16;
    if (readCssBackgroundUrl(el)) score += 10;
    if (rect.left < Math.max(420, window.innerWidth * 0.35)) score += 8;
    if (rect.top < Math.max(220, window.innerHeight * 0.35)) score += 8;
    score -= Math.abs(rect.width - 42);
    score -= rect.left * 0.01;
    score -= rect.top * 0.01;
    return score;
  };

  const getAvatarUrl = () => {
    try {
      const direct =
        queryAllDeep([
          '[class*="profile"] img',
          '[class*="avatar"] img',
          'button[aria-label*="profile" i] img',
          '[aria-label*="profile" i] img',
          '[class*="profile"][style*="background"]',
          '[class*="avatar"][style*="background"]',
        ])[0];
      if (looksLikeUsableAvatar(direct)) return readImageUrl(direct);

      const best = getLineAvatarCandidates()
        .filter(looksLikeUsableAvatar)
        .sort((a, b) => scoreAvatarCandidate(b) - scoreAvatarCandidate(a))[0];
      return readImageUrl(best);
    } catch (_) {
      return '';
    }
  };

  const blobToDataUrl = async (url) => {
    try {
      const response = await fetch(url);
      const blob = await response.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      });
    } catch (_) {
      return '';
    }
  };

  const normalizeAvatarUrlForSidebar = async (url) => {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (raw.startsWith('blob:')) {
      return (await blobToDataUrl(raw)) || '';
    }
    return raw;
  };

  const isLineLoggedIn = () =>
    !!(
      ctx.getLineComposerElement?.() ||
      ctx.getElements_FriendListItem?.()?.length ||
      document.querySelector('[class*="chatroomEditor-module__editor_area__"]') ||
      document.querySelector('[class*="talkList"]') ||
      document.querySelector('[class*="chatList"]') ||
      getAvatarUrl()
    );

  const buildSyncPayload = async () => {
    const cardId = getCardId();
    if (!cardId) return null;

    const rawAvatarUrl = getAvatarUrl();
    const isLogged = isLineLoggedIn();
    if (!isLogged) {
      return {
        cardId,
        platform: 'Line',
        online: false,
        avatarUrl: '',
        myPhone: '',
        unreadCount: 0,
      };
    }

    const avatarUrl = await normalizeAvatarUrlForSidebar(rawAvatarUrl);
    return {
      cardId,
      platform: 'Line',
      online: true,
      avatarUrl: avatarUrl || '',
      myPhone: String(ctx.getContent_UserIdCached?.() || ctx.getContent_UserId?.() || '').trim(),
      unreadCount: 0,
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

  const syncProfileStatus = async (options = {}) => {
    const force = !!options.force;
    try {
      if (!window.electronAPI?.notifyOnline && !window.electronAPI?.sendMsg) return false;

      const now = Date.now();
      if (!force && now - lastSyncInvokeAt < PROFILE_SYNC_THROTTLE_MS) return false;

      const payload = await buildSyncPayload();
      if (!payload) return false;

      const snapshot = toSyncSnapshot(payload);
      if (!force && snapshot === lastSyncedSnapshot) return !!payload.online;

      lastSyncInvokeAt = now;
      lastSyncedSnapshot = snapshot;

      const notify = window.electronAPI.notifyOnline || window.electronAPI.sendMsg;
      notify.call(window.electronAPI, payload).catch((error) => {
        console.error('[Line_8_SyncProfile] sync profile status failed:', error);
      });
      return !!payload.online;
    } catch (error) {
      console.error('[Line_8_SyncProfile] sync profile status error:', error);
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

  const bootProfileSyncWithRetry = () => {
    let attemptsLeft = 24;
    const retry = async () => {
      attemptsLeft -= 1;
      const synced = await syncProfileStatus({ force: true });
      if (synced || attemptsLeft <= 0) {
        startProfileSyncScheduler();
        return;
      }
      window.setTimeout(retry, 500);
    };
    window.setTimeout(retry, 800);
  };

  const setupLineProfileSync = () => {
    bootProfileSyncWithRetry();
    bindProfileSyncOnVisibilityChange();
  };

  ctx.getLineAvatarUrl = getAvatarUrl;
  ctx.syncLineProfileStatus = syncProfileStatus;
  ctx.setupLineProfileSync = setupLineProfileSync;
})();
