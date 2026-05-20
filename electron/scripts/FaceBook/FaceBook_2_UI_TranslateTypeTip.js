/**
 * Messenger 顶栏：接收翻译目标语漂浮提示（转中文 / 转英文）。
 * 挂载：getElement_FriendProfileLink_CurrentChat 向上 6 层父节点。
 * 配置变更后通知消息列表：chat365-fb-receive-target-lang-changed（由 FaceBook_3 监听）。
 */
(() => {
  const ctx = window.__chat365_fb_ctx;
  if (!ctx?.ipc || window._state_fb_?.headerTransHintBound) return;
  (window._state_fb_ = window._state_fb_ || {}).headerTransHintBound = true;

  const ROOT_ID = '__chat365_fb_header_trans_hint__';
  const STYLE_ID = '__chat365_fb_header_trans_hint_style__';
  const ROOT_CLASS = '__chat365_fb_header_trans_hint__';
  const MOUNT_PARENT_LEVELS = 6;
  const LANG_OPTIONS = [
    { code: 'zh', label: '转中文' },
    { code: 'en', label: '转英文' },
  ];

  let hintRoot = null;
  let configCache = null;
  let configCacheSessionKey = '';
  let targetLang = 'zh';
  let renderTimer = 0;

  const normalizeLang = (code, fallback = 'zh') => {
    if (!code) return fallback;
    const n = String(code).toLowerCase();
    const map = { 'zh-cn': 'zh', 'zh-tw': 'zh', 'zh-hk': 'zh', 'en-us': 'en', 'en-gb': 'en' };
    return map[n] || n || fallback;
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

  const fetchConfig = async (force = false) => {
    const sk = sessionKey();
    if (!force && configCache && sk === configCacheSessionKey) return configCache;
    try {
      const opts = sk ? { sessionKey: sk } : {};
      const get =
        typeof window.electronAPI?.getTranslateConfigNew === 'function'
          ? () => window.electronAPI.getTranslateConfigNew(opts)
          : () => ctx.invokeWithPlatform('controller.translateConfigCtr.getTranslateConfigNew', opts);
      const latest = await get();
      configCache = latest && typeof latest === 'object' ? latest : null;
      configCacheSessionKey = sk;
      return configCache;
    } catch (_) {
      configCache = null;
      configCacheSessionKey = '';
      return null;
    }
  };

  const syncTargetLang = async (force = false) => {
    const cfg = await fetchConfig(force);
    targetLang = normalizeLang(cfg?.receiveSettings?.rec_LanguageTarget, 'zh');
    return targetLang;
  };

  const getMount = () => {
    const getLink = ctx.getElement_FriendProfileLink_CurrentChat;
    if (typeof getLink !== 'function') return null;
    const link = getLink();
    if (!link?.isConnected) return null;
    let node = link;
    for (let i = 0; i < MOUNT_PARENT_LEVELS && node; i += 1) node = node.parentElement;
    return node;
  };

  const ensureStyle = () => {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${ROOT_CLASS}{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:12;display:inline-flex;align-items:center;gap:8px;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,.94);backdrop-filter:blur(12px);border:1px solid rgba(0,0,0,.08);box-shadow:0 6px 20px rgba(0,0,0,.12);font:12px/1.2 Helvetica,Arial,sans-serif;color:#65676b;user-select:none;pointer-events:auto;white-space:nowrap}
      .${ROOT_CLASS} [data-rec-lang]{border:none;background:transparent;padding:2px 4px;margin:0;cursor:pointer;font:inherit;color:#65676b;border-radius:6px}
      .${ROOT_CLASS} [data-rec-lang].is-active{color:#1877f2;font-weight:600}
      .${ROOT_CLASS} [data-rec-lang]:hover{background:rgba(24,119,242,.08)}
      .${ROOT_CLASS} .hint-sep{opacity:.45;pointer-events:none}
    `;
    document.head.appendChild(style);
  };

  const applyActiveState = () => {
    if (!hintRoot) return;
    const active = normalizeLang(targetLang, 'zh');
    hintRoot.querySelectorAll('[data-rec-lang]').forEach((btn) => {
      btn.classList.toggle('is-active', normalizeLang(btn.getAttribute('data-rec-lang'), '') === active);
    });
  };

  const ensureHintRoot = () => {
    if (hintRoot) return;
    hintRoot = document.createElement('div');
    hintRoot.id = ROOT_ID;
    hintRoot.className = ROOT_CLASS;
    hintRoot.setAttribute('data-chat365-fb-header-trans-hint', '1');
    hintRoot.innerHTML = LANG_OPTIONS.map(
      (opt, i) =>
        `${i ? '<span class="hint-sep" aria-hidden="true">-</span>' : ''}<button type="button" data-rec-lang="${opt.code}">${opt.label}</button>`,
    ).join('');
    hintRoot.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-rec-lang]');
      if (!btn) return;
      ev.preventDefault();
      ev.stopPropagation();
      persistLang(btn.getAttribute('data-rec-lang')).catch(() => {});
    });
  };

  const notifyLangChanged = () => {
    window.dispatchEvent(
      new CustomEvent('chat365-fb-receive-target-lang-changed', { detail: { lang: targetLang } }),
    );
  };

  const persistLang = async (langCode) => {
    const next = normalizeLang(langCode, 'zh');
    try {
      const base = (await fetchConfig(true)) || {};
      const nextConfig = {
        ...base,
        receiveSettings: { ...(base.receiveSettings || {}), rec_LanguageTarget: next },
      };
      if (typeof window.electronAPI?.saveTranslateConfigNew === 'function') {
        await window.electronAPI.saveTranslateConfigNew(nextConfig);
      } else {
        await ctx.invokeWithPlatform('controller.translateConfigCtr.saveTranslateConfigNew', nextConfig);
      }
      configCache = nextConfig;
      configCacheSessionKey = sessionKey();
      targetLang = next;
      if (hintRoot && getMount()) applyActiveState();
      else await renderHeaderTranslateHint(false);
      notifyLangChanged();
    } catch (err) {
      console.error('[FaceBook_2_UI_TranslateTypeTip] persistLang failed:', err);
    }
  };

  const renderHeaderTranslateHint = async (refreshConfig = false) => {
    if (refreshConfig) await syncTargetLang(true);
    else await syncTargetLang(false);

    const mount = getMount();
    if (!mount) {
      if (hintRoot) hintRoot.style.display = 'none';
      return;
    }

    ensureStyle();
    ensureHintRoot();
    if (hintRoot.parentElement !== mount) mount.appendChild(hintRoot);
    if (getComputedStyle(mount).position === 'static') mount.style.position = 'relative';
    hintRoot.style.display = 'inline-flex';
    applyActiveState();
  };

  const scheduleRender = (refreshConfig = false) => {
    if (renderTimer) window.clearTimeout(renderTimer);
    renderTimer = window.setTimeout(() => {
      renderTimer = 0;
      renderHeaderTranslateHint(refreshConfig).catch(() => {});
    }, 320);
  };

  renderHeaderTranslateHint(false).catch(() => {});

  window.addEventListener('resize', () => scheduleRender(false), { passive: true });
  window.addEventListener('scroll', () => scheduleRender(false), { passive: true });
  window.addEventListener('chat365-fb-route-change', () => scheduleRender(false), { passive: true });

  new MutationObserver((mutations) => {
    for (const m of mutations) {
      const el = m.target instanceof Element ? m.target : m.target?.parentElement;
      if (el?.closest?.(`#${ROOT_ID}`)) continue;
      scheduleRender(false);
      break;
    }
  }).observe(document.body, { childList: true, subtree: true });

  try {
    ctx.ipc.on('translate-config-updated', (_e, payload) => {
      if (payload?.type !== 'translateConfigNew') return;
      configCache = null;
      scheduleRender(true);
    });
  } catch (_) {}

  ctx.renderHeaderTranslateHint = (refreshConfig = true) =>
    renderHeaderTranslateHint(refreshConfig).catch(() => {});
})();
