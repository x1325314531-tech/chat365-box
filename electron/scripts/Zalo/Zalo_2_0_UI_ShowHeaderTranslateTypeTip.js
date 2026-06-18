/**
 * Zalo 顶栏：只读展示收发语种（如「简体中文 - 英语」），数据来自 getTranslateConfigNew。
 * 挂载：#header
 * 配置变更：依赖 translate-config-updated IPC 触发重新拉取渲染。
 */
(() => {
  const ctx = window.__chat365_zalo_ctx;
  if (!ctx?.ipc || window._state_zalo_?.headerTransHintBound) return;
  (window._state_zalo_ = window._state_zalo_ || {}).headerTransHintBound = true;

  const ROOT_ID = '__chat365_zalo_header_trans_hint__';
  const STYLE_ID = '__chat365_zalo_header_trans_hint_style__';
  const ROOT_CLASS = '__chat365_zalo_header_trans_hint__';

  const SHORT_NAME_BY_CODE = {
    'zh-tw': '繁体中文',
    'zh-TW': '繁体中文',
    'zh-hk': '繁体中文',
    'zh-cn': '简体中文',
    zh: '简体中文',
    'zh-chs': '简体中文',
    'zh-cht': '繁体中文',
    vi: '越南语',
    vie: '越南语',
    'vi-vn': '越南语',
    'VI-VN': '越南语',
    uk: '乌克兰语',
    ukr: '乌克兰语',
    tr: '土耳其语',
    th: '泰语',
    sv: '瑞典语',
    ru: '俄语',
    ro: '罗马尼亚语',
    pt: '葡萄牙语',
    pl: '波兰语',
    nl: '荷兰语',
    ms: '马来语',
    ko: '韩语',
    ja: '日语',
    it: '意大利语',
    id: '印尼语',
    hu: '匈牙利语',
    hi: '印地语',
    he: '希伯来语',
    fr: '法语',
    fi: '芬兰语',
    es: '西班牙语',
    en: '英语',
    'en-us': '英语',
    'en-gb': '英语',
    'en-ca': '英语',
    'en-au': '英语',
    el: '希腊语',
    de: '德语',
    da: '丹麦语',
    cs: '捷克语',
    bg: '保加利亚语',
    ar: '阿拉伯语',
  };

  let hintRoot = null;
  let configCache = null;
  let configCacheSessionKey = '';
  let renderTimer = 0;
  let retryTimer = 0;
  let retrySeq = 0;
  let labelSyncGen = 0;
  let receiveDisplay = '简体中文';
  let sendDisplay = '英语';

  const normalizeLang = (code, fallback = '') => {
    if (code === undefined || code === null || String(code).trim() === '') return fallback;
    const n = String(code).toLowerCase();
    const map = { 'zh-cn': 'zh', 'zh-tw': 'zh-tw', 'zh-hk': 'zh-tw', 'en-us': 'en', 'en-gb': 'en' };
    return map[n] || n || fallback;
  };

  const shortNameForCode = (code) => {
    const raw = code === undefined || code === null ? '' : String(code).trim();
    if (!raw || raw.toLowerCase() === 'auto') return '自动';
    const key = raw.toLowerCase();
    if (SHORT_NAME_BY_CODE[key]) return SHORT_NAME_BY_CODE[key];
    const normalized = normalizeLang(raw, '');
    if (normalized && SHORT_NAME_BY_CODE[normalized]) return SHORT_NAME_BY_CODE[normalized];
    return raw.toUpperCase();
  };

  const sessionKey = () => {
    try {
      return typeof ctx.buildZaloTranslateSessionKey === 'function'
        ? String(ctx.buildZaloTranslateSessionKey() || '').trim()
        : '';
    } catch (_) {
      return '';
    }
  };

  const getPlatform = () => {
    try {
      return typeof ctx.getPlatform === 'function' ? String(ctx.getPlatform() || '').trim() : '';
    } catch (_) {
      return '';
    }
  };

  const buildReceiveSendDisplays = (cfg) => {
    const rs = cfg?.receiveSettings || {};
    const ss = cfg?.sendSettings || {};
    const recT = rs.rec_LanguageTarget ?? 'zh';
    const sendT = ss.send_languageTarget ?? 'en';
    return {
      receiveDisplay: shortNameForCode(recT),
      sendDisplay: shortNameForCode(sendT),
    };
  };

  const fetchConfig = async (force = false) => {
    const sk = sessionKey();
    if (!force && configCache && sk === configCacheSessionKey) return configCache;
    try {
      const platform = getPlatform();
      if (!platform) {
        configCache = null;
        configCacheSessionKey = '';
        return null;
      }
      const opts = {
        platform,
        ...(sk ? { sessionKey: sk } : {}),
      };
      const get =
        typeof window.electronAPI?.getTranslateConfigNew === 'function'
          ? () => window.electronAPI.getTranslateConfigNew(opts)
          : () => ctx.invokeWithPlatform('controller.translateConfigCtr.getTranslateConfigNew', opts);
      const latest = await get();
      if (!latest || typeof latest !== 'object' || latest.success === false) {
        configCache = null;
        configCacheSessionKey = '';
        return null;
      }
      configCache = latest;
      configCacheSessionKey = sk;
      return configCache;
    } catch (_) {
      configCache = null;
      configCacheSessionKey = '';
      return null;
    }
  };

  const syncHeaderLabels = async (force = false) => {
    const gen = (labelSyncGen += 1);
    const cfg = await fetchConfig(force);
    if (gen !== labelSyncGen) return;
    const next = buildReceiveSendDisplays(cfg || {});
    receiveDisplay = next.receiveDisplay;
    sendDisplay = next.sendDisplay;
  };

  const getMount = () => {
    const header = document.querySelector('#header');
    if (!header?.isConnected) return null;
    const hasChatTitle =
      header.querySelector('div-b18.header-title, div-b18[class*="header-title"], .header-title, .threadChat__title');
    if (!hasChatTitle) return null;
    return header;
  };

  const ensureStyle = () => {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${ROOT_CLASS}{position:absolute;left:50%;top:50%;transform:translate3d(-50%,-50%,0);z-index:20;display:inline-flex;align-items:center;gap:8px;min-width:10em;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,.94);backdrop-filter:blur(12px);border:1px solid rgba(0,0,0,.08);box-shadow:0 6px 20px rgba(0,0,0,.12);font:12px/1.2 Helvetica,Arial,sans-serif;color:#65676b;user-select:none;pointer-events:none;white-space:nowrap;box-sizing:border-box;justify-content:center;transition:opacity .12s ease,transform .12s ease;will-change:transform}
      .${ROOT_CLASS} .hint-left,.${ROOT_CLASS} .hint-right{padding:2px 4px;margin:0;font:inherit;color:#65676b;border-radius:6px;pointer-events:none;transition:color .1s ease}
      .${ROOT_CLASS} .hint-sep{opacity:.45;pointer-events:none}
    `;
    document.head.appendChild(style);
  };

  const ensureHintRoot = () => {
    if (hintRoot) return;
    hintRoot = document.createElement('div');
    hintRoot.id = ROOT_ID;
    hintRoot.className = ROOT_CLASS;
    hintRoot.setAttribute('data-chat365-zalo-header-trans-hint', '1');
    hintRoot.innerHTML = `<span class="hint-left">收:${receiveDisplay}</span><span class="hint-sep" aria-hidden="true">-</span><span class="hint-right">发:${sendDisplay}</span>`;
  };

  const renderHeaderTranslateHint = async (refreshConfig = false) => {
    if (refreshConfig) await syncHeaderLabels(true);
    else await syncHeaderLabels(false);

    const mount = getMount();
    if (!mount) {
      if (hintRoot) {
        hintRoot.style.opacity = '0';
        hintRoot.style.display = 'none';
      }
      return false;
    }

    ensureStyle();
    ensureHintRoot();
    if (hintRoot.parentElement !== mount) mount.appendChild(hintRoot);
    if (getComputedStyle(mount).position === 'static') mount.style.position = 'relative';
    hintRoot.style.display = 'inline-flex';
    hintRoot.style.opacity = '1';
    const leftEl = hintRoot.querySelector('.hint-left');
    const rightEl = hintRoot.querySelector('.hint-right');
    const applyText = () => {
      if (leftEl) leftEl.textContent = `收:${receiveDisplay}`;
      if (rightEl) rightEl.textContent = `发:${sendDisplay}`;
    };
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(applyText);
    } else {
      applyText();
    }
    return true;
  };

  const scheduleRender = (refreshConfig = false) => {
    if (renderTimer) window.clearTimeout(renderTimer);
    renderTimer = window.setTimeout(() => {
      renderTimer = 0;
      renderHeaderTranslateHint(refreshConfig).catch(() => {});
    }, 100);
  };

  const stopRetry = () => {
    retrySeq += 1;
    if (retryTimer) {
      window.clearTimeout(retryTimer);
      retryTimer = 0;
    }
  };

  const scheduleRenderRetry = (refreshConfig = false, { attempts = 20, intervalMs = 150 } = {}) => {
    stopRetry();
    const seq = retrySeq;
    let left = Math.max(1, Number(attempts) || 1);
    const run = async () => {
      if (seq !== retrySeq) return;
      const shouldRefreshConfig = refreshConfig && left === attempts;
      const mounted = await renderHeaderTranslateHint(shouldRefreshConfig).catch(() => false);
      if (seq !== retrySeq || mounted || left <= 1) return;
      left -= 1;
      retryTimer = window.setTimeout(run, intervalMs);
    };
    run();
  };

  const bindHeaderObserver = () => {
    const header = document.querySelector('#header');
    if (!header) {
      window.setTimeout(bindHeaderObserver, 1500);
      return;
    }
    new MutationObserver((mutations) => {
      for (const m of mutations) {
        const el = m.target instanceof Element ? m.target : m.target?.parentElement;
        if (el?.closest?.(`#${ROOT_ID}`)) continue;
        scheduleRender(false);
        break;
      }
    }).observe(header, { childList: true, subtree: true, characterData: true });
  };

  scheduleRenderRetry(false);
  bindHeaderObserver();

  window.addEventListener('resize', () => scheduleRender(false), { passive: true });
  window.addEventListener('scroll', () => scheduleRender(false), { passive: true });
  ctx.addEventListenerOnRouteChange?.(() => scheduleRenderRetry(false));
  ctx.addEventListenerOnConversationChange?.(() => scheduleRenderRetry(true, { attempts: 16, intervalMs: 120 }));

  try {
    ctx.ipc.on('translate-config-updated', (_e, payload) => {
      if (payload?.platform !== ctx.getPlatform()) return;
      if (payload?.type !== 'translateConfigNew') return;
      configCache = null;
      scheduleRenderRetry(true);
    });
  } catch (_) {}

  ctx.renderHeaderTranslateHint = (refreshConfig = true) =>
    scheduleRenderRetry(refreshConfig, { attempts: 12, intervalMs: 150 });
})();
