(() => { 
  if (!window.electronAPI?.ipcRenderer) {
    return;
  }

  const ipc = window.electronAPI.ipcRenderer;
  if (window.__facebookMonitorBound__) {
    return;
  }
  window.__facebookMonitorBound__ = true;

  /** 实现见 common_ui.js（主进程先于本脚本注入） */
  const showTopGeoOverlay = (geo = {}) => {
    const text = `${geo.ip || '-'}  ·  ${geo.country || '-'}  ·  ${geo.city || '-'}`;
    window._inner_show_dialog_tip_?.(text);
  };

  const getPageMeta = () => ({
    href: window.location.href || '',
    title: document.title || '',
    language: navigator.language || '',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
  });

  function geoToFloat(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number.parseFloat(value);
    return Number.isNaN(n) ? null : n;
  }

  /** 将主进程 session-geo-fetch-current 返回的数据整理为展示/弹窗用结构 */
  function normalizeSessionGeo(payload = {}, requestUrl = '') {
    const row = {
      ip: payload.ip || '',
      country: payload.country || '',
      city: payload.city || '',
      latitude: geoToFloat(payload.latitude),
      longitude: geoToFloat(payload.longitude),
      timezone: payload.timezone || '',
      url: requestUrl,
      languages: (navigator.languages || [navigator.language || '']).filter(Boolean).join(','),
    };
    if (!row.ip || !row.timezone) {
      throw new Error('missing required fields');
    }
    return row;
  }

  const fetchGeoViaSessionBridge = async () => {
    const res = await ipc.invoke('session-geo-fetch-current');
    if (!res?.status || !res?.data) {
      throw new Error(res?.message || '会话定位获取失败');
    }
    const row = res.data || {};
    return normalizeSessionGeo(
      {
        ip: row.ip,
        country: row.country,
        city: row.city,
        latitude: row.latitude,
        longitude: row.longitude,
        timezone: row.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      },
      row.url || 'main:session-geo-fetch-current'
    );
  };

  const runLocationMonitorFlow = async () => {
    // 由注入脚本发起 IPC，请主进程按“当前会话代理配置”获取 Geo，避免 Facebook CSP 拦截
    const geo = await fetchGeoViaSessionBridge();
    showTopGeoOverlay(geo);
    ipc.send('session-geo-update', {
      platform: 'FaceBook',
      ip: geo.ip || '',
      country: geo.country || '',
      city: geo.city || '',
    });
    return geo;
  };

  const runLocationMonitorOnPageReady = async () => {
    try {
      if (document.readyState === 'complete' || document.readyState === 'interactive') {
        await runLocationMonitorFlow();
        return;
      }
      window.addEventListener('load', () => {
        runLocationMonitorFlow().catch((error) => {
          console.error('[FaceBook.js] auto location monitor failed:', error);
        });
      }, { once: true });
    } catch (error) {
      console.error('[FaceBook.js] setup auto location monitor failed:', error);
    }
  };

  const runControllerEchoTestOnce = async () => {
    if (window.__facebookControllerEchoTested__) {
      return;
    }
    window.__facebookControllerEchoTested__ = true;
    try {
      const res = await ipc.invoke('controller.facebookCtr.echo', {
        source: 'electron/scripts/FaceBook.js',
        triggeredAt: Date.now(),
      });
      console.log('[FaceBook.js] controller.facebookCtr.echo:', res);
    } catch (error) {
      console.error('[FaceBook.js] controller.facebookCtr.echo failed:', error);
    }
  };

  const syncFaceBookProfileStatus = () => {
    try {
      const profileSvg = document.querySelector('svg[aria-label="Your profile"]');
      const avatarImage = profileSvg ? profileSvg.querySelector('image') : null;
      const avatarUrl = avatarImage?.getAttribute('xlink:href') || avatarImage?.getAttribute('href') || '';
      const isBlobAvatar = avatarUrl.startsWith('blob:');
      const isOnline = !!avatarUrl;

      if (!window.electronAPI?.sendMsg) {
        return;
      }
      console.log('syncFaceBookProfileStatus', avatarUrl, isOnline);
      /**注入脚本的调用链：window.electronAPI.sendMsg
       * ->bridge.js的sendMsg方法：ipcRenderer.invoke('online-notify', args);
       * ->register-window-ready-ipc.js：ipcMain.handle('online-notify', async (event, args) => {});
       * ->register-window-ready-ipc.js：mainWin.webContents.send('online-notify',{});
       * ->AsideCard.vue、Index.vue：ipc.on('online-notify')
      **/
      window.electronAPI.sendMsg({
        platform: 'FaceBook',
        online: isOnline,
        avatarUrl: isBlobAvatar ? avatarUrl : avatarUrl,
        myPhone: '',
        unreadCount: 0,
      }).catch((error) => {
        console.error('[FaceBook.js] sync profile status failed:', error);
      });
    } catch (error) {
      console.error('[FaceBook.js] sync profile status error:', error);
    }
  };

  const runProfileSyncOnPageReady = () => {
    const execute = () => {
      setTimeout(() => {
        syncFaceBookProfileStatus();
      }, 2000);
    };

    if (document.readyState === 'complete') {
      execute();
      return;
    }
    window.addEventListener('load', execute, { once: true });
  };

  runLocationMonitorOnPageReady();
  runProfileSyncOnPageReady();
  runControllerEchoTestOnce();

  ipc.on('facebook-location-monitor', async () => {
    try {
      const pageMeta = getPageMeta();
      const geo = await runLocationMonitorFlow();
      const content = [
        '状态：成功',
        `IP：${geo.ip || '-'}`,
        `国家/地区：${geo.country || '-'}`,
        `城市：${geo.city || '-'}`,
        `经纬度：${geo.latitude || '-'}, ${geo.longitude || '-'}`,
        `时区：${geo.timezone || '-'}`,
        `语言：${geo.languages || '-'}`,
        `来源：${geo.url || '-'}`,
        '',
        `页面标题：${pageMeta.title || '-'}`,
        `页面地址：${pageMeta.href || '-'}`,
        `页面语言：${pageMeta.language || '-'}`,
        `页面时区：${pageMeta.timeZone || '-'}`,
      ].join('\n');
      await window._sys_show_dialog_confirm_('定位监听结果', content);
    } catch (error) {
      await window._sys_show_dialog_confirm_('定位监听失败', error?.message || '未知错误');
    }
  });

  ipc.on('facebook-behavior-monitor', async () => {
    try {
      const activeElement = document.activeElement;
      const activeTag = activeElement?.tagName || '';
      const activeText = (activeElement?.innerText || activeElement?.value || '').slice(0, 120);
      const content = [
        `URL：${window.location.href || '-'}`,
        `页面标题：${document.title || '-'}`,
        `来源页：${document.referrer || '-'}`,
        `页面可见性：${document.visibilityState || '-'}`,
        `浏览器语言：${navigator.language || '-'}`,
        `当前焦点标签：${activeTag || '-'}`,
        `焦点文本片段：${activeText || '-'}`,
        `UserAgent：${navigator.userAgent || '-'}`,
        `采集时间：${new Date().toISOString()}`,
      ].join('\n');
      await window._sys_show_dialog_confirm_('行为监听结果', content);
    } catch (error) {
      await window._sys_show_dialog_confirm_('行为监听失败', error?.message || '未知错误');
    }
  });

  ipc.on('facebook-auto-handle', async () => {
    try {
      const root = document.body || document.documentElement;
      const isApplied = root.getAttribute('data-facebook-auto-test') === '1';
      if (isApplied) {
        root.removeAttribute('data-facebook-auto-test');
        root.style.backgroundColor = '';
        root.style.color = '';
        await window._sys_show_dialog_confirm_('自动处理结果', '已恢复默认样式');
        return;
      }

      root.setAttribute('data-facebook-auto-test', '1');
      root.style.backgroundColor = '#101828';
      root.style.color = '#67e8f9';
      await window._sys_show_dialog_confirm_('自动处理结果', '已应用测试样式：深色背景 + 亮色字体');
    } catch (error) {
      await window._sys_show_dialog_confirm_('自动处理失败', error?.message || '未知错误');
    }
  });
})();
