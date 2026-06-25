(() => {
  const ctx = window.__chat365_telegram_ctx;
  if (!ctx?.ipc) return;
  if (window._state_telegram_?.ipgeoBound) return;
  (window._state_telegram_ = window._state_telegram_ || {}).ipgeoBound = true;
  const ipc = ctx.ipc;

  const showTopGeoOverlay = (geo = {}) => {
    const text = `${geo.ip || '-'}  ·  ${geo.country || '-'}  ·  ${geo.city || '-'}`;
    window._inner_show_dialog_tip_?.(text);
  };

  const geoToFloat = (value) => {
    if (value === null || value === undefined || value === '') return null;
    const n = Number.parseFloat(value);
    return Number.isNaN(n) ? null : n;
  };

  const normalizeSessionGeo = (payload = {}, requestUrl = '') => {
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
    if (!row.ip || !row.timezone) throw new Error('missing required fields');
    return row;
  };

  const fetchGeoViaSessionBridge = async () => {
    const res = await ctx.invokeWithPlatform('session-geo-fetch-current');
    if (!res?.status || !res?.data) throw new Error(res?.message || '会话定位获取失败');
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
      row.url || 'main:session-geo-fetch-current',
    );
  };

  const getPageMeta = () => ({
    href: window.location.href || '',
    title: document.title || '',
    language: navigator.language || '',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
  });

  const runLocationMonitorFlow = async () => {
    const geo = await fetchGeoViaSessionBridge();
    showTopGeoOverlay(geo);
    ipc.send('session-geo-update', {
      platform: 'Telegram',
      ip: geo.ip || '',
      country: geo.country || '',
      city: geo.city || '',
    });
    return geo;
  };
  ctx.runLocationMonitorFlow = runLocationMonitorFlow;
  ctx.getPageMeta = getPageMeta;

  const runLocationMonitorOnPageReady = async () => {
    try {
      if (document.readyState === 'complete' || document.readyState === 'interactive') {
        await runLocationMonitorFlow();
        return;
      }
      window.addEventListener(
        'load',
        () => {
          runLocationMonitorFlow().catch((error) => {
            console.error('[Telegram_0_3_IpGeo] auto location monitor failed:', error);
          });
        },
        { once: true },
      );
    } catch (error) {
      console.error('[Telegram_0_3_IpGeo] setup auto location monitor failed:', error);
    }
  };
  ctx.runLocationMonitorOnPageReady = runLocationMonitorOnPageReady;
})();
