'use strict';

/**
 * 会话内 window.open（Google OAuth / 登录弹窗等）处理：
 * - 允许弹出，并与父会话共用同一 session（cookie / 代理）
 * - Google 登录弹窗：UA 带 Chat365（Google 需要）
 * - 其它弹窗：跟父会话 / 纯 Chrome（避免 WhatsApp 误判）
 * - 去掉 Electron 默认菜单栏
 */

const {
  stripElectronFromUserAgent,
  buildNativeCompatibleUserAgent,
  buildChromeCompatibleUserAgent,
} = require('../../utils/userAgentClientHints');

function isGoogleAuthUrl(url) {
  const raw = String(url || '').trim();
  if (!raw || raw === 'about:blank') return false;
  try {
    const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const host = new URL(href).hostname.toLowerCase();
    return /(^|\.)google\.[a-z.]{2,}$/i.test(host) || host === 'accounts.google.com';
  } catch (_) {
    return /accounts\.google\.|google\.[a-z.]+\/(?:o\/)?oauth/i.test(raw);
  }
}

function resolvePopupUserAgent(parentWebContents, url) {
  if (isGoogleAuthUrl(url)) {
    return buildNativeCompatibleUserAgent({});
  }
  try {
    const fromParent = stripElectronFromUserAgent(parentWebContents?.getUserAgent?.() || '');
    if (fromParent && !/Electron\//i.test(fromParent) && !/Chat365\//i.test(fromParent)) {
      return fromParent;
    }
    if (fromParent) {
      return buildChromeCompatibleUserAgent({ rawUa: fromParent });
    }
  } catch (_) {}
  return buildChromeCompatibleUserAgent({});
}

function applyCleanUaToWebContents(targetWc, ua) {
  if (!targetWc || targetWc.isDestroyed()) return;
  const clean = stripElectronFromUserAgent(ua) || buildChromeCompatibleUserAgent({});
  try {
    if (targetWc.session) {
      targetWc.session.setUserAgent(clean);
    }
  } catch (_) {}
  try {
    targetWc.setUserAgent(clean);
  } catch (_) {}
}

/**
 * @param {import('electron').WebContentsView} view
 * @param {{ Log?: { info: Function, warn: Function } }} [helpers]
 */
function bindSessionWindowOpenHandler(view, helpers = {}) {
  const Log = helpers.Log || console;
  const wc = view?.webContents;
  if (!wc || wc.isDestroyed()) return;
  if (wc.__chat365WindowOpenHandlerBound) return;
  wc.__chat365WindowOpenHandlerBound = true;

  wc.setWindowOpenHandler((details) => {
    const url = String(details?.url || '');
    Log.info?.('[window-open] allow popup:', url.slice(0, 180));
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 520,
        height: 740,
        autoHideMenuBar: true,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
        },
      },
    };
  });

  wc.on('did-create-window', (childWindow, details) => {
    try {
      if (childWindow && !childWindow.isDestroyed()) {
        childWindow.setMenuBarVisibility(false);
        childWindow.setAutoHideMenuBar(true);
      }
    } catch (_) {}

    const childWc = childWindow?.webContents;
    if (!childWc || childWc.isDestroyed()) return;

    const url = String(details?.url || '');
    const ua = resolvePopupUserAgent(wc, url);
    applyCleanUaToWebContents(childWc, ua);
    Log.info?.(
      '[window-open] popup UA applied:',
      url.slice(0, 120),
      ua.slice(0, 120)
    );

    const reapply = (event, navUrl) => {
      const nextUa = resolvePopupUserAgent(wc, navUrl || childWc.getURL());
      applyCleanUaToWebContents(childWc, nextUa);
    };
    childWc.on('did-start-navigation', reapply);
    childWc.once('destroyed', () => {
      try {
        childWc.removeListener('did-start-navigation', reapply);
      } catch (_) {}
    });
  });
}

module.exports = {
  bindSessionWindowOpenHandler,
  resolvePopupUserAgent,
  applyCleanUaToWebContents,
  isGoogleAuthUrl,
};
