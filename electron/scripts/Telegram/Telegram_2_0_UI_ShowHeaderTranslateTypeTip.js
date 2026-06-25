/**
 * Telegram 顶栏：收发语种提示，挂载 .MiddleHeader
 */
(() => {
  const ctx = window.__chat365_telegram_ctx;
  if (!ctx?.ipc || window._state_telegram_?.headerTransHintBound) return;
  (window._state_telegram_ = window._state_telegram_ || {}).headerTransHintBound = true;

  const ROOT_ID = '__chat365_telegram_header_trans_hint__';
  const STYLE_ID = '__chat365_telegram_header_trans_hint_style__';
  const ROOT_CLASS = '__chat365_telegram_header_trans_hint__';

  const SHORT_NAME_BY_CODE = {
    // 中文（最容易出错，已修正）
    'zh-tw': '繁体中文',
    'zh-TW': '繁体中文',
    'zh-hk': '繁体中文',
    'zh-cn': '简体中文',
    'zh': '简体中文',
    'zh-chs': '简体中文',
    'zh-cht': '繁体中文',
  
    // 越南语
    'vi': '越南语',
    'vie': '越南语',  
    'vi-VN': '越南语',
  
    // 乌克兰语
    'uk': '乌克兰语',
    'ukr': '乌克兰语',
  
    // 其他语言（标准双平台兼容）
    'tr': '土耳其语',
    'th': '泰语',
    'sv': '瑞典语',
    'ru': '俄语',
    'ro': '罗马尼亚语',
    'pt': '葡萄牙语',
    'pl': '波兰语',
    'nl': '荷兰语',
    'ms': '马来语',
    'ko': '韩语',
    'ja': '日语',
    'it': '意大利语',
    'id': '印尼语',
    'hu': '匈牙利语',
    'hi': '印地语',
    'he': '希伯来语',
    'fr': '法语',
    'fi': '芬兰语',
    'es': '西班牙语',
  
    // 英语（兼容各种变体）
    'en': '英语',
    'en-us': '英语',
    'en-gb': '英语',
    'en-ca': '英语',
    'en-au': '英语',
  
    'el': '希腊语',
    'de': '德语',
    'da': '丹麦语',
    'cs': '捷克语',
    'bg': '保加利亚语',
    'ar': '阿拉伯语',
  };

  let hintRoot = null;
  let configCache = null;
  let configCacheSessionKey = '';
  let renderTimer = 0;
  let receiveDisplay = '简体中文';
  let sendDisplay = '英语';

  const shortNameForCode = (code) => {
    const raw = code === undefined || code === null ? '' : String(code).trim();
    if (!raw || raw.toLowerCase() === 'auto') return '自动';
    const key = raw.toLowerCase();
    return SHORT_NAME_BY_CODE[key] || raw.toUpperCase();
  };

  const sessionKey = () => String(ctx.buildTelegramTranslateSessionKey?.() || '').trim();

  const fetchConfig = async (force = false) => {
    const sk = sessionKey();
    if (!force && configCache && sk === configCacheSessionKey) return configCache;
    try {
      const opts = { platform: ctx.getPlatform(), ...(sk ? { sessionKey: sk } : {}) };
      const latest =
        typeof window.electronAPI?.getTranslateConfigNew === 'function'
          ? await window.electronAPI.getTranslateConfigNew(opts)
          : await ctx.invokeWithPlatform('controller.translateConfigCtr.getTranslateConfigNew', opts);
      configCache = latest && typeof latest === 'object' ? latest : null;
      configCacheSessionKey = sk;
      return configCache;
    } catch (_) {
      configCache = null;
      configCacheSessionKey = '';
      return null;
    }
  };

  const syncHeaderLabels = async (force = false) => {
    const cfg = await fetchConfig(force);
    const rs = cfg?.receiveSettings || {};
    const ss = cfg?.sendSettings || {};
    receiveDisplay = shortNameForCode(rs.rec_LanguageTarget ?? 'zh');
    sendDisplay = shortNameForCode(ss.send_languageTarget ?? 'en');
  };

  const getMount = () => {
    const header = document.querySelector('.MiddleHeader');
    if (!header?.isConnected) return null;
    if (!header.querySelector('.ChatInfo h3.fullName')) return null;
    return header;
  };

  const ensureStyle = () => {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${ROOT_CLASS}{position:absolute;left:50%;top:50%;transform:translate3d(-50%,-50%,0);z-index:20;display:inline-flex;align-items:center;gap:8px;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,.94);border:1px solid rgba(0,0,0,.08);font:12px/1.2 Helvetica,Arial,sans-serif;color:#65676b;user-select:none;pointer-events:none;white-space:nowrap}
      .${ROOT_CLASS} .hint-sep{opacity:.45}
    `;
    document.head.appendChild(style);
  };

  const renderHeaderTranslateHint = async (refreshConfig = false) => {
    if (refreshConfig) await syncHeaderLabels(true);
    else await syncHeaderLabels(false);
    const mount = getMount();
    if (!mount) {
      if (hintRoot) hintRoot.style.display = 'none';
      return false;
    }
    ensureStyle();
    if (!hintRoot) {
      hintRoot = document.createElement('div');
      hintRoot.id = ROOT_ID;
      hintRoot.className = ROOT_CLASS;
      hintRoot.innerHTML = `<span class="hint-left"></span><span class="hint-sep">-</span><span class="hint-right"></span>`;
    }
    if (hintRoot.parentElement !== mount) mount.appendChild(hintRoot);
    if (getComputedStyle(mount).position === 'static') mount.style.position = 'relative';
    hintRoot.style.display = 'inline-flex';
    const leftEl = hintRoot.querySelector('.hint-left');
    const rightEl = hintRoot.querySelector('.hint-right');
    if (leftEl) leftEl.textContent = `收:${receiveDisplay}`;
    if (rightEl) rightEl.textContent = `发:${sendDisplay}`;
    return true;
  };

  const scheduleRender = (refreshConfig = false) => {
    if (renderTimer) window.clearTimeout(renderTimer);
    renderTimer = window.setTimeout(() => {
      renderTimer = 0;
      renderHeaderTranslateHint(refreshConfig).catch(() => {});
    }, 150);
  };

  scheduleRender(false);
  ctx.addEventListenerOnRouteChange?.(() => scheduleRender(false));
  ctx.addEventListenerOnConversationChange?.(() => scheduleRender(true));

  try {
    ctx.ipc.on('translate-config-updated', (_e, payload) => {
      if (payload?.platform !== ctx.getPlatform()) return;
      if (payload?.type !== 'translateConfigNew') return;
      configCache = null;
      scheduleRender(true);
    });
  } catch (_) {}

  ctx.renderHeaderTranslateHint = (refreshConfig = true) => scheduleRender(refreshConfig);
})();
