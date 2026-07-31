'use strict';

/**
 * X 平台会话内 window.open 处理。
 *
 * 与 session-window-open.js（Google OAuth 通用方案）分离：
 * - 禁止对共享 persist session / 父窗预锁 Chat365 UA
 * - 仅在弹窗 webContents 上、且导航到 Google 域名时挂 Chat365
 * - about:blank 保持纯 Chrome，避免污染 x.com 密码登录 begin_login
 *
 * X 账号密码登录请见 system-chrome-login.js。
 */

const { logger: Log } = require('ee-core/log');
const {
  stripElectronFromUserAgent,
  buildChromeCompatibleUserAgent,
  buildNativeCompatibleUserAgent,
} = require('../../utils/userAgentClientHints');

function isGoogleAuthUrl(url) {
  const raw = String(url || '').trim();
  if (!raw || raw === 'about:blank') return false;
  try {
    const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const host = new URL(href).hostname.toLowerCase();
    return (
      host === 'accounts.google.com' ||
      host === 'account.google.com' ||
      /(^|\.)google\.[a-z.]{2,}$/i.test(host) ||
      host.endsWith('.googleusercontent.com')
    );
  } catch (_) {
    return /accounts\.google\.|google\.[a-z.]+\/(?:o\/)?oauth|accounts\.youtube\./i.test(raw);
  }
}

function isBlankUrl(url) {
  const raw = String(url || '').trim();
  return !raw || raw === 'about:blank';
}

function getGoogleCompatibleUa(hintUa) {
  const base = buildChromeCompatibleUserAgent({
    rawUa: String(hintUa || '').trim() || undefined,
  });
  const withApp = buildNativeCompatibleUserAgent({ rawUa: base, appName: 'Chat365' });
  if (!/Chat365\//i.test(withApp)) {
    return String(base).replace(/Chrome\//i, 'Chat365/2.3.0 Chrome/');
  }
  return withApp;
}

/** 只改弹窗 webContents，绝不碰 session / app.userAgentFallback */
function forceUaOnWebContentsOnly(wc, ua) {
  if (!wc || wc.isDestroyed()) return;
  const clean = stripElectronFromUserAgent(ua) || getGoogleCompatibleUa();
  try {
    wc.setUserAgent(clean);
  } catch (_) {}
  return clean;
}

function getCleanChromeUa(hintUa) {
  return buildChromeCompatibleUserAgent({
    rawUa: stripElectronFromUserAgent(hintUa || ''),
  });
}

function restoreParentCleanUa(parentWc) {
  if (!parentWc || parentWc.isDestroyed()) return;
  try {
    const cur = String(parentWc.getUserAgent?.() || '');
    if (!/Chat365\//i.test(cur) && !/Electron\//i.test(cur)) return;
    const clean = getCleanChromeUa(cur);
    parentWc.setUserAgent(clean);
    if (parentWc.session) {
      parentWc.session.setUserAgent(clean);
    }
  } catch (_) {}
}

/**
 * Google「不安全」页自动重试：只改当前弹窗 UA，不锁 session。
 */
function bindXGoogleInsecureAutoRetry(wc, LogRef) {
  if (!wc || wc.isDestroyed() || wc.__chat365XGoogleAutoRetryBound) return;
  wc.__chat365XGoogleAutoRetryBound = true;

  const tryFix = async () => {
    if (wc.isDestroyed() || wc.__chat365XGoogleRetryDone) return;
    let hit = false;
    try {
      hit = await wc.executeJavaScript(`(() => {
        const t = (document.body && (document.body.innerText || document.body.textContent)) || '';
        return /may not be secure|Couldn't sign you in|无法为你登录|此浏览器或应用可能不安全/i.test(t);
      })()`);
    } catch (_) {
      return;
    }
    if (!hit) return;
    wc.__chat365XGoogleRetryDone = true;
    const ua = getGoogleCompatibleUa();
    forceUaOnWebContentsOnly(wc, ua);
    LogRef.info?.('[window-open-x] google insecure page → auto retry with', ua.slice(0, 140));
    try {
      const clicked = await wc.executeJavaScript(`(() => {
        const nodes = Array.from(document.querySelectorAll('button, a, div[role="button"]'));
        const btn = nodes.find((el) => /try again|重试|再试一次/i.test((el.textContent || '').trim()));
        if (btn) { btn.click(); return true; }
        return false;
      })()`);
      if (!clicked) {
        const url = wc.getURL();
        if (url && /^https?:/i.test(url)) {
          wc.loadURL(url);
        } else {
          wc.reload();
        }
      }
    } catch (error) {
      LogRef.warn?.('[window-open-x] google auto retry failed:', error?.message || error);
    }
  };

  wc.on('did-finish-load', () => {
    setTimeout(() => {
      tryFix().catch(() => {});
    }, 400);
  });
  wc.on('did-navigate', () => {
    setTimeout(() => {
      tryFix().catch(() => {});
    }, 500);
  });
}

/**
 * @param {import('electron').WebContentsView} view
 * @param {{ Log?: { info: Function, warn: Function } }} [helpers]
 */
function bindSessionWindowOpenHandlerX(view, helpers = {}) {
  const LogRef = helpers.Log || Log || console;
  const wc = view?.webContents;
  if (!wc || wc.isDestroyed()) return;
  if (wc.__chat365WindowOpenHandlerBound) return;
  wc.__chat365WindowOpenHandlerBound = true;

  // 标记：便于排查；不依赖通用 Google guard 的 session 锁
  try {
    if (wc.session) wc.session.__chat365IsXSession = true;
  } catch (_) {}

  wc.setWindowOpenHandler((details) => {
    const url = String(details?.url || '');
    LogRef.info?.('[window-open-x] allow popup:', url.slice(0, 180));
    // 明确不预锁 session / 父窗 Chat365
    LogRef.info?.('[window-open-x] skip session/parent Chat365 lock');

    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 520,
        height: 720,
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

    bindXGoogleInsecureAutoRetry(childWc, LogRef);

    const url = String(details?.url || '');
    let lastChildUaMode = '';

    const applyChildUa = (_event, navUrl) => {
      const current = String(navUrl || childWc.getURL() || '');
      if (isBlankUrl(current)) return;
      const mode = isGoogleAuthUrl(current) ? 'google' : 'chrome';
      if (mode === lastChildUaMode) return;
      lastChildUaMode = mode;
      if (mode === 'google') {
        forceUaOnWebContentsOnly(childWc, getGoogleCompatibleUa());
        LogRef.info?.('[window-open-x] child Google UA (webContents only)');
      } else {
        try {
          childWc.setUserAgent(getCleanChromeUa(wc.getUserAgent?.() || ''));
        } catch (_) {}
      }
    };

    if (isGoogleAuthUrl(url)) {
      lastChildUaMode = 'google';
      forceUaOnWebContentsOnly(childWc, getGoogleCompatibleUa());
    } else if (!isBlankUrl(url)) {
      lastChildUaMode = 'chrome';
      try {
        childWc.setUserAgent(getCleanChromeUa(wc.getUserAgent?.() || ''));
      } catch (_) {}
    }

    childWc.on('did-start-navigation', applyChildUa);
    childWc.on('will-redirect', applyChildUa);
    childWc.on('did-navigate', applyChildUa);

    const releaseX = () => {
      try {
        childWc.removeListener('did-start-navigation', applyChildUa);
        childWc.removeListener('will-redirect', applyChildUa);
        childWc.removeListener('did-navigate', applyChildUa);
      } catch (_) {}
      restoreParentCleanUa(wc);
    };
    childWindow.on('closed', releaseX);
    childWc.once('destroyed', releaseX);
  });
}

module.exports = {
  bindSessionWindowOpenHandlerX,
  isGoogleAuthUrl,
  getGoogleCompatibleUa,
};
