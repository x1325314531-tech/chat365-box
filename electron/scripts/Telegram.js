(() => {
  if (!window.electronAPI?.ipcRenderer) {
    return;
  }

  const ipc = window.electronAPI.ipcRenderer;
  if (window.__telegramMonitorBound__) {
    return;
  }
  window.__telegramMonitorBound__ = true;

  const showDialog = async (title, message) => {
    try {
      await ipc.invoke('controller.window.showCustomDialog', {
        title,
        message,
        showCancel: false,
        confirmText: '确定',
        width: 560,
        height: 0,
      });
    } catch (error) {
      console.error('[Telegram.js] show dialog failed:', error);
    }
  };

  const showTopGeoOverlay = (geo = {}) => {
    const overlayId = 'tg-geo-top-overlay';
    const oldNode = document.getElementById(overlayId);
    if (oldNode) {
      oldNode.remove();
    }

    const wrapper = document.createElement('div');
    wrapper.id = overlayId;
    wrapper.innerHTML = `
      <div class="tg-geo-card"> 
        <div class="tg-geo-main">${geo.ip || '-'}  ·  ${geo.country || '-'}  ·  ${geo.city || '-'}</div>
      </div>
    `;

    const style = document.createElement('style');
    style.id = `${overlayId}-style`;
    style.textContent = `
      #${overlayId} {
        position: fixed;
        min-width: 200px;
        top: 16px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 2147483647;
        pointer-events: none;
        opacity: 0;
        transition: opacity .25s ease, transform .25s ease;
      }
      #${overlayId}.visible {
        opacity: 1;
        transform: translateX(-50%) translateY(0);
      }
      #${overlayId} .tg-geo-card {
     
        max-width: 82vw;
        padding: 10px 14px;
        border-radius: 12px;
        background: linear-gradient(135deg, rgba(45, 108, 223, 0.92), rgba(17, 154, 187, 0.92));
        border: 1px solid rgba(255, 255, 255, 0.35);
        box-shadow: 0 10px 24px rgba(0, 0, 0, 0.28);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        color: #fff;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
        text-align: center;
      } 
      #${overlayId} .tg-geo-main {
        font-size: 14px;
        font-weight: 600;
        line-height: 1.4;
        word-break: break-word;
        text-align: center;
        display: flex;
        justify-content: center;
      }
    `;

    const oldStyle = document.getElementById(`${overlayId}-style`);
    if (!oldStyle) {
      document.head.appendChild(style);
    }
    document.body.appendChild(wrapper);
    requestAnimationFrame(() => {
      wrapper.classList.add('visible');
    });

    setTimeout(() => {
      wrapper.style.opacity = '0';
      wrapper.style.transform = 'translateX(-50%) translateY(-8px)';
      setTimeout(() => wrapper.remove(), 280);
    }, 3000);
  };

  const getPageMeta = () => ({
    href: window.location.href || '',
    title: document.title || '',
    language: navigator.language || '',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
  });

  class GeoInfoClient {
    static toFloat(value) {
      if (value === null || value === undefined || value === '') return null;
      const n = Number.parseFloat(value);
      return Number.isNaN(n) ? null : n;
    }

    static normalizeGeo(payload = {}, requestUrl = '') {
      const row = {
        ip: payload.ip || '',
        country: payload.country || '',
        city: payload.city || '',
        latitude: GeoInfoClient.toFloat(payload.latitude),
        longitude: GeoInfoClient.toFloat(payload.longitude),
        timezone: payload.timezone || '',
        url: requestUrl,
        languages: (navigator.languages || [navigator.language || '']).filter(Boolean).join(','),
      };
      if (!row.ip || !row.timezone) {
        throw new Error('missing required fields');
      }
      return row;
    }

    static async getJson(url, timeoutMs = 5000) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`http ${response.status}`);
        }
        return response.json();
      } finally {
        clearTimeout(timer);
      }
    }

    static getProviders() {
      return [
        // {//如果会话是http，可以用这个
        //   url: 'http://ip-api.com/json?lang=en',
        //   parse: (data) => GeoInfoClient.normalizeGeo({
        //     ip: data.query,
        //     country: data.country,
        //     city: data.city,
        //     latitude: data.lat,
        //     longitude: data.lon,
        //     timezone: data.timezone,
        //   }, 'http://ip-api.com/json?lang=en'),
        // },
        {
          url: 'https://geo.kamero.ai/api/geo',
          parse: (data) => GeoInfoClient.normalizeGeo({
            ip: data.ip,
            country: data.country,
            city: data.city,
            latitude: data.latitude,
            longitude: data.longitude,
            timezone: data.timezone,
          }, 'https://geo.kamero.ai/api/geo'),
        },
        {
          url: 'https://myip.foo/api',
          parse: (data) => GeoInfoClient.normalizeGeo({
            ip: data.ip,
            country: data.location?.country,
            city: data.location?.city,
            latitude: data.location?.latitude,
            longitude: data.location?.longitude,
            timezone: data.location?.timezone,
          }, 'https://myip.foo/api'),
        },
        {
          url: 'https://api.ip.sb/geoip',
          parse: (data) => GeoInfoClient.normalizeGeo({
            ip: data.ip,
            country: data.country,
            city: data.city,
            latitude: data.latitude,
            longitude: data.longitude,
            timezone: data.timezone,
          }, 'https://api.ip.sb/geoip'),
        },
        {
          url: 'https://ipwho.is/',
          parse: (data) => GeoInfoClient.normalizeGeo({
            ip: data.ip,
            country: data.country,
            city: data.city,
            latitude: data.latitude,
            longitude: data.longitude,
            timezone: data.timezone?.id || data.timezone,
          }, 'https://ipwho.is/'),
        },
        {
          url: 'https://ipinfo.io/json',
          parse: (data) => {
            const loc = typeof data.loc === 'string' ? data.loc.split(',', 2) : [];
            return GeoInfoClient.normalizeGeo({
              ip: data.ip,
              country: data.country,
              city: data.city,
              latitude: loc[0],
              longitude: loc[1],
              timezone: data.timezone,
            }, 'https://ipinfo.io/json');
          },
        },
      ];
    }

    static async fetchGeo() {
      let lastError = null;
      const providers = GeoInfoClient.getProviders();
      for (const provider of providers) {
        try {
          const data = await GeoInfoClient.getJson(provider.url);
          return provider.parse(data);
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError || new Error('all providers failed');
    }
  }

  const runLocationMonitorFlow = async () => {
    const geo = await GeoInfoClient.fetchGeo();
    showTopGeoOverlay(geo);
    ipc.send('session-geo-update', {
      platform: 'Telegram',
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
          console.error('[Telegram.js] auto location monitor failed:', error);
        });
      }, { once: true });
    } catch (error) {
      console.error('[Telegram.js] setup auto location monitor failed:', error);
    }
  };

  const syncTelegramProfileStatus = () => {
    try {
      const profileDiv = document.querySelector('div[class*="account-avatar"]');
      const avatarImg = profileDiv ? profileDiv.querySelector('img') : null;
      const avatarUrl = avatarImg?.getAttribute('src') || '';
      const isBlobAvatar = avatarUrl.startsWith('blob:');
      const isOnline = !!avatarUrl;

      if (!window.electronAPI?.sendMsg) {
        return;
      }
      console.log('syncTelegramProfileStatus',avatarUrl,isOnline);
      window.electronAPI.sendMsg({
        platform: 'Telegram',
        online: isOnline,
        avatarUrl: isBlobAvatar ? avatarUrl : avatarUrl,
        myPhone: '',
        unreadCount: 0,
      }).catch((error) => {
        console.error('[Telegram.js] sync profile status failed:', error);
      });
    } catch (error) {
      console.error('[Telegram.js] sync profile status error:', error);
    }
  };

  const runProfileSyncOnPageReady = () => {
    const execute = () => {
      setTimeout(() => {
        syncTelegramProfileStatus();
      }, 1000);
    };

    if (document.readyState === 'complete') {
      execute();
      return;
    }
    window.addEventListener('load', execute, { once: true });
  };

  runLocationMonitorOnPageReady();
  runProfileSyncOnPageReady();

  ipc.on('telegram-location-monitor', async () => {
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
      await showDialog('定位监听结果', content);
    } catch (error) {
      await showDialog('定位监听失败', error?.message || '未知错误');
    }
  });

  ipc.on('telegram-behavior-monitor', async () => {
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
      await showDialog('行为监听结果', content);
    } catch (error) {
      await showDialog('行为监听失败', error?.message || '未知错误');
    }
  });

  ipc.on('telegram-auto-handle', async () => {
    try {
      const root = document.body || document.documentElement;
      const isApplied = root.getAttribute('data-telegram-auto-test') === '1';
      if (isApplied) {
        root.removeAttribute('data-telegram-auto-test');
        root.style.backgroundColor = '';
        root.style.color = '';
        await showDialog('自动处理结果', '已恢复默认样式');
        return;
      }

      root.setAttribute('data-telegram-auto-test', '1');
      root.style.backgroundColor = '#101828';
      root.style.color = '#67e8f9';
      await showDialog('自动处理结果', '已应用测试样式：深色背景 + 亮色字体');
    } catch (error) {
      await showDialog('自动处理失败', error?.message || '未知错误');
    }
  });
})();
