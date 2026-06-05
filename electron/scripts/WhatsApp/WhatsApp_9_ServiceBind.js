/**
 * WhatsApp 注入链最后一步：统一启动前面分片挂到 ctx 上的服务。
 */
(() => {
  const ctx = window.__chat365_wa_ctx;
  if (!ctx?.ipc) return;
  if (window._state_wa_?.servicesBound) return;
  (window._state_wa_ = window._state_wa_ || {}).servicesBound = true;
  /** 获取未读消息数量：累加 span[data-testid="icon-unread-count"] 的文本数字。 */
  const getUnreadCount = () => {
    let total = 0;
    try {
      document.querySelectorAll('span[data-testid="icon-unread-count"]').forEach((el) => {
        const text = String(el.textContent || '').trim();
        if (/^\d+$/.test(text)) {
          total += parseInt(text, 10);
        }
      });
    } catch (_) {}
    return total;
  };
  const getAvatarUrl = () => {
    if (1==1) return  '';
    const meTab = document.querySelector('div[data-testid="navbar-item-me-tab-photo"]');
    if(meTab){
      const avatarImg = meTab.querySelector('img');
      const avatarUrl = String(avatarImg?.src || '').trim();
      return avatarUrl;
    }
    return '';
  };

  /** 同步 WhatsApp 登录状态/头像/手机号到主进程（用于侧边栏卡片 online-status）。 */
  const syncProfileStatus = () => {

    // try {
    //   const meTab = document.querySelector('div[data-testid="navbar-item-me-tab-photo"]');
    //   const isOnline = !!meTab;
    //   if (!window.electronAPI?.sendMsg) return;

    //   if (!isOnline) { 
    //     window.electronAPI
    //       .sendMsg({
    //         platform: 'WhatsApp',
    //         online: false,
    //         avatarUrl: '',
    //         myPhone: '',
    //         unreadCount: 0,
    //       })
    //       .catch((error) => {
    //         console.error('[WhatsApp_9_ServiceBind] sync profile status failed:', error);
    //       });
    //     return;
    //   }

    //   const payload = {
    //     platform: 'WhatsApp',
    //     online: true,
    //     myPhone: String(ctx.old_getMyPhone?.() || '').trim(),
    //     unreadCount: getUnreadCount(),
    //   };
    //   const avatarUrl = getAvatarUrl();
    //   if (avatarUrl) payload.avatarUrl = avatarUrl; 
    //   //console.log('.........syncProfileStatus.........1',payload);
    //   window.electronAPI.sendMsg(payload).catch((error) => {
    //     console.error('[WhatsApp_9_ServiceBind] sync profile status failed:', error);
    //   });
    //   is_tell_online = true;
    // } catch (error) {
    //   console.error('[WhatsApp_9_ServiceBind] sync profile status error:', error);
    // }
  };

  const PROFILE_SYNC_INTERVAL_MS = 1000*20;
  const PROFILE_SYNC_INITIAL_DELAY_MS = 1000*20;
  let profileSyncIntervalId = null;

  /** 页面就绪后启动唯一轮询：首次延迟同步，之后每 30 秒同步一次。 */
  const runProfileSyncOnPageReady = () => {
    if (profileSyncIntervalId != null) return;
    window.setTimeout(() => {
      if (profileSyncIntervalId != null) return;
      syncProfileStatus();
      profileSyncIntervalId = window.setInterval(syncProfileStatus, PROFILE_SYNC_INTERVAL_MS);
    }, PROFILE_SYNC_INITIAL_DELAY_MS);
  };





  let visibilitychange_create = false;
  let is_tell_online = false;
  let unreadBadgeProfileSyncObserver = null;
  const UNREAD_BADGE_SEL = 'span[data-testid="icon-unread-count"]';

  // /** 未读徽标出现后同步一次状态，随即取消监听（一次性）。 */
  // const watchUnreadBadgeOnceForProfileSync = () => {
  //   const stopWatch = () => {
  //     unreadBadgeProfileSyncObserver?.disconnect?.();
  //     unreadBadgeProfileSyncObserver = null;
  //   };
  //   try {
  //     if (document.querySelector(UNREAD_BADGE_SEL)) {
  //       syncProfileStatus();
  //       return;
  //     }
  //     if (unreadBadgeProfileSyncObserver) return;
  //     if(is_tell_online){
  //       return;
  //     }
  //     unreadBadgeProfileSyncObserver = new MutationObserver(() => {
  //       if (!document.querySelector(UNREAD_BADGE_SEL)) return;
  //       stopWatch();
  //       syncProfileStatus();
  //       if(is_tell_online){
  //         stopWatch();
  //       }
  //     });
  //     unreadBadgeProfileSyncObserver.observe(document.body, { childList: true, subtree: true });
  //   } catch (_) {
  //     stopWatch();
  //   }
  // };

  const bindProfileSyncOnVisibilityChange = () => {
    if (visibilitychange_create) return;
    visibilitychange_create = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') syncProfileStatus();
    });
    // watchUnreadBadgeOnceForProfileSync();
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
    runProfileSyncOnPageReady( );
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
      ctx.emitWhatsAppUrlToShell?.();
      ctx.showTypeSelector?.();
      ctx.setupMessageTranslationUi?.();
      ctx.setupWhatsAppFansSync?.(); 
    }, 500);
  });
})();
