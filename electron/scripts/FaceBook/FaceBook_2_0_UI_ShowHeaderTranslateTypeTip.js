/**
 * FaceBook/Messenger 顶栏：只读展示收发语种（如「收:简体中文 - 发:英语」），数据来自 getTranslateConfigNew。
 * 挂载：提示条固定在 document.body，按顶栏锚点 getBoundingClientRect 定位。
 * 性能：切会话仅走短时 stabilize（位置变才写 DOM，稳定后提前结束）；配置变更单次防抖渲染。
 */
(() => {
  const ctx = window.__chat365_fb_ctx;
  if (!ctx?.ipc || window._state_fb_?.headerTransHintBound) return;
  (window._state_fb_ = window._state_fb_ || {}).headerTransHintBound = true;

  const ROOT_ID = '__chat365_fb_header_trans_hint__';
  const STYLE_ID = '__chat365_fb_header_trans_hint_style__';
  const ROOT_CLASS = '__chat365_fb_header_trans_hint__';
  const MOUNT_PARENT_LEVELS = 6;
  const STABILIZE_INTERVAL_MS = 300;
  const STABILIZE_MAX_TICKS = 12;
  const STABILIZE_STABLE_HITS = 3;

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
  let stabilizeGen = 0;
  let stabilizeTimer = 0;
  let labelSyncGen = 0;
  let lastPosKey = '';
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
      return typeof ctx.buildFbTranslateSessionKey === 'function'
        ? String(ctx.buildFbTranslateSessionKey() || '').trim()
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

  const getMountAnchor = () => {
    const getLink = ctx.getElement_FriendProfileLink_CurrentChat;
    if (typeof getLink !== 'function') return null;
    const link = getLink();
    if (!link?.isConnected) return null;
    let node = link;
    for (let i = 0; i < MOUNT_PARENT_LEVELS && node; i += 1) node = node.parentElement;
    return node?.isConnected ? node : null;
  };

  const getMountRect = () => {
    const anchor = getMountAnchor();
    if (!anchor) return null;
    const rect = anchor.getBoundingClientRect();
    if (!rect || (rect.width <= 0 && rect.height <= 0)) return null;
    return rect;
  };

  const hideHintRoot = () => {
    if (!hintRoot) return;
    hintRoot.style.opacity = '0';
    hintRoot.style.display = 'none';
    lastPosKey = '';
  };

  const isHintVisible = () => {
    if (!hintRoot?.isConnected || hintRoot.parentElement !== document.body) return false;
    return hintRoot.style.display !== 'none' && hintRoot.style.opacity !== '0';
  };

  const ensureStyle = () => {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${ROOT_CLASS}{position:fixed;transform:translate3d(-50%,-50%,0);z-index:2147483000;display:inline-flex;align-items:center;gap:8px;min-width:10em;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,.94);backdrop-filter:blur(12px);border:1px solid rgba(0,0,0,.08);box-shadow:0 6px 20px rgba(0,0,0,.12);font:12px/1.2 Helvetica,Arial,sans-serif;color:#65676b;user-select:none;pointer-events:none;white-space:nowrap;box-sizing:border-box;justify-content:center;transition:opacity .12s ease}
      .${ROOT_CLASS} .hint-left,.${ROOT_CLASS} .hint-right{padding:2px 4px;margin:0;font:inherit;color:#65676b;border-radius:6px;pointer-events:none}
      .${ROOT_CLASS} .hint-sep{opacity:.45;pointer-events:none}
    `;
    document.head.appendChild(style);
  };

  const ensureHintRoot = () => {
    if (hintRoot) return;
    hintRoot = document.createElement('div');
    hintRoot.id = ROOT_ID;
    hintRoot.className = ROOT_CLASS;
    hintRoot.setAttribute('data-chat365-fb-header-trans-hint', '1');
    hintRoot.innerHTML = `<span class="hint-left">收:${receiveDisplay}</span><span class="hint-sep" aria-hidden="true">-</span><span class="hint-right">发:${sendDisplay}</span>`;
  };

  const applyHintText = () => {
    if (!hintRoot) return;
    const leftEl = hintRoot.querySelector('.hint-left');
    const rightEl = hintRoot.querySelector('.hint-right');
    const leftText = `收:${receiveDisplay}`;
    const rightText = `发:${sendDisplay}`;
    if (leftEl && leftEl.textContent !== leftText) leftEl.textContent = leftText;
    if (rightEl && rightEl.textContent !== rightText) rightEl.textContent = rightText;
  };

  const showHintRoot = () => {
    if (!hintRoot) return;
    if (hintRoot.style.display !== 'inline-flex') hintRoot.style.display = 'inline-flex';
    if (hintRoot.style.opacity !== '1') hintRoot.style.opacity = '1';
  };

  const repositionHintIfNeeded = () => {
    const rect = getMountRect();
    if (!rect) return false;
    const cx = Math.round(rect.left + rect.width / 2);
    const cy = Math.round(rect.top + rect.height / 2);
    const posKey = `${cx},${cy}`;
    ensureStyle();
    ensureHintRoot();
    if (hintRoot.parentElement !== document.body) document.body.appendChild(hintRoot);
    if (posKey !== lastPosKey) {
      lastPosKey = posKey;
      hintRoot.style.left = `${cx}px`;
      hintRoot.style.top = `${cy}px`;
    }
    showHintRoot();
    return true;
  };

  const renderHeaderTranslateHint = async (refreshConfig = false, { hideIfNoMount = true } = {}) => {
    const routeKeyAtStart = sessionKey();
    if (refreshConfig) await syncHeaderLabels(true);
    else await syncHeaderLabels(false);
    if (routeKeyAtStart && sessionKey() !== routeKeyAtStart) return false;

    if (!repositionHintIfNeeded()) {
      if (hideIfNoMount) hideHintRoot();
      return false;
    }
    applyHintText();
    return isHintVisible();
  };

  const scheduleRender = (refreshConfig = false) => {
    if (renderTimer) window.clearTimeout(renderTimer);
    renderTimer = window.setTimeout(() => {
      renderTimer = 0;
      renderHeaderTranslateHint(refreshConfig, { hideIfNoMount: true }).catch(() => {});
    }, 150);
  };

  const stopRetry = () => {
    retrySeq += 1;
    if (retryTimer) {
      window.clearTimeout(retryTimer);
      retryTimer = 0;
    }
  };

  const stopStabilize = () => {
    stabilizeGen += 1;
    if (stabilizeTimer) {
      window.clearTimeout(stabilizeTimer);
      stabilizeTimer = 0;
    }
  };

  const runStabilizeWatch = (routeKey = '', { refreshConfigOnce = true } = {}) => {
    stopStabilize();
    const seq = stabilizeGen;
    const targetKey = String(routeKey || sessionKey() || '').trim();
    let stableHits = 0;
    let ticks = 0;
    let configRefreshed = !refreshConfigOnce;

    const step = async () => {
      if (seq !== stabilizeGen) return;
      ticks += 1;
      if (targetKey && sessionKey() !== targetKey) {
        stopStabilize();
        return;
      }

      let ok = false;
      if (!configRefreshed) {
        configRefreshed = true;
        ok = await renderHeaderTranslateHint(true, { hideIfNoMount: false }).catch(() => false);
      } else {
        ok = repositionHintIfNeeded();
        if (ok) applyHintText();
      }

      if (ok) stableHits += 1;
      else stableHits = 0;

      if (stableHits >= STABILIZE_STABLE_HITS || ticks >= STABILIZE_MAX_TICKS) {
        stopStabilize();
        return;
      }
      stabilizeTimer = window.setTimeout(() => {
        step().catch(() => {});
      }, STABILIZE_INTERVAL_MS);
    };

    step().catch(() => {});
  };

  const scheduleRenderRetry = (refreshConfig = false, { attempts = 8, intervalMs = 200 } = {}) => {
    stopRetry();
    const seq = retrySeq;
    let left = Math.max(1, Number(attempts) || 1);
    const run = async () => {
      if (seq !== retrySeq) return;
      const shouldRefreshConfig = refreshConfig && left === attempts;
      const hideIfNoMount = left <= 1;
      await renderHeaderTranslateHint(shouldRefreshConfig, { hideIfNoMount }).catch(() => false);
      if (seq !== retrySeq || isHintVisible() || left <= 1) return;
      left -= 1;
      retryTimer = window.setTimeout(run, intervalMs);
    };
    run();
  };

  const onRouteOrConversationSwitch = () => {
    const key = sessionKey();
    window.requestAnimationFrame(() => {
      runStabilizeWatch(key, { refreshConfigOnce: true });
    });
  };

  scheduleRenderRetry(false, { attempts: 6, intervalMs: 200 });

  ctx.addEventListenerOnRouteChange?.(onRouteOrConversationSwitch);

  try {
    ctx.ipc.on('translate-config-updated', (_e, payload) => {
      if (payload?.platform !== ctx.getPlatform()) return;
      if (payload?.type !== 'translateConfigNew') return;
      configCache = null;
      scheduleRender(true);
    });
  } catch (_) {}

  ctx.renderHeaderTranslateHint = (refreshConfig = true) => {
    if (refreshConfig) scheduleRender(true);
    else scheduleRenderRetry(false, { attempts: 6, intervalMs: 200 });
  };
})();
