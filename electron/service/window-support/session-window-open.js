'use strict';

/**
 * 会话内 window.open（Google OAuth / 登录弹窗等）
 *
 * 偶发「This browser or app may not be secure」、点 Try again 又好：
 * 多为竞态——弹窗首跳时 Chat365 UA 尚未写入 session。
 *
 * 策略：
 * 1. 在 setWindowOpenHandler（窗口创建前）就锁定 session 为 Chat365 UA
 * 2. 子窗创建后再强制刷一次 webContents UA
 * 3. 检测到 Google「不安全」错误页时自动点 Try again / 刷新一次
 * 4. 弹窗关闭后恢复父会话纯 Chrome UA
 */

const { app } = require('electron');
const { logger: Log } = require('ee-core/log'); 
const {
  stripElectronFromUserAgent,
  buildChromeCompatibleUserAgent,
  buildNativeCompatibleUserAgent,
} = require('../../utils/userAgentClientHints');

/** @type {WeakMap<import('electron').Session, { count: number, prevUa: string }>} */
const googleUaLocks = new WeakMap();
/** @type {WeakMap<object, number>} 每个 view 待释放的 lock 次数 */
const pendingLockReleases = new WeakMap();
let googleGuardInstalled = false;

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

function isXLikeParent(view, parentWebContents) {
  if (/^(x|twitter)$/i.test(String(view?.__chat365_platform || ''))) return true;
  const platformUrl = String(view?.__chat365_platform_url || '');
  if (/(x|twitter)\.com/i.test(platformUrl)) return true;
  try {
    const href = String(parentWebContents?.getURL?.() || '');
    if (!href) return false;
    return /(^|\.)(x|twitter)\.com$/i.test(new URL(href).hostname);
  } catch (_) {
    return /(x|twitter)\.com/i.test(String(parentWebContents?.getURL?.() || ''));
  }
}

function needsGoogleUa(view, parentWebContents, url) {
  // 1) 明确 Google OAuth 域名 → 任何平台都用 Chat365
  if (isGoogleAuthUrl(url)) return true;
  // 2) 仅 X：about:blank 常为 Google 登录前置窗，需提前锁 UA
  //    注意：不能对「所有平台的 blank 弹窗」锁 Chat365，否则会污染 WhatsApp 等
  if (isXLikeParent(view, parentWebContents) && isBlankUrl(url)) return true;
  return false;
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

function forceUaOnWebContents(wc, ua) {
  if (!wc || wc.isDestroyed()) return;
  const clean = stripElectronFromUserAgent(ua) || getGoogleCompatibleUa();
  try {
    wc.setUserAgent(clean);
  } catch (_) {}
  try {
    if (wc.session) wc.session.setUserAgent(clean);
  } catch (_) {}
  try {
    app.userAgentFallback = clean;
  } catch (_) {}
  return clean;
}

function acquireGoogleUaLock(ses, preferredPrevUa) {
  if (!ses) return getGoogleCompatibleUa();
  const googleUa = getGoogleCompatibleUa(preferredPrevUa);
  let lock = googleUaLocks.get(ses);
  if (!lock) {
    let prevUa = '';
    try {
      prevUa = String(preferredPrevUa || ses.getUserAgent?.() || '').trim();
    } catch (_) {}
    if (!prevUa || /Chat365\//i.test(prevUa)) {
      prevUa = buildChromeCompatibleUserAgent({});
    }
    lock = { count: 0, prevUa };
    googleUaLocks.set(ses, lock);
  }
  lock.count += 1;
  try {
    ses.setUserAgent(googleUa);
  } catch (_) {}
  try {
    app.userAgentFallback = googleUa;
  } catch (_) {}
  Log.info?.('[window-open] google UA lock +1', lock.count, googleUa.slice(0, 140));
  return googleUa;
}

function releaseGoogleUaLock(ses) {
  if (!ses) return;
  const lock = googleUaLocks.get(ses);
  if (!lock) return;
  lock.count = Math.max(0, lock.count - 1);
  if (lock.count > 0) return;
  try {
    ses.setUserAgent(lock.prevUa);
  } catch (_) {}
  try {
    app.userAgentFallback = lock.prevUa;
  } catch (_) {}
  googleUaLocks.delete(ses);
  Log.info?.('[window-open] google UA lock released, restored', lock.prevUa.slice(0, 120));
}

function bumpPendingRelease(view) {
  pendingLockReleases.set(view, (pendingLockReleases.get(view) || 0) + 1);
}

function consumePendingRelease(view, ses, parentWc) {
  const n = pendingLockReleases.get(view) || 0;
  if (n <= 0) {
    releaseGoogleUaLock(ses);
  } else {
    pendingLockReleases.set(view, n - 1);
    releaseGoogleUaLock(ses);
  }
  try {
    const lock = googleUaLocks.get(ses);
    const restored = lock?.prevUa || buildChromeCompatibleUserAgent({});
    if (!lock) {
      parentWc?.setUserAgent?.(restored);
    } else {
      // 仍有其它 Google 弹窗占用锁，保持 Chat365
      parentWc?.setUserAgent?.(getGoogleCompatibleUa(restored));
    }
  } catch (_) {}
}

/**
 * 检测到 Google「浏览器不安全」页时，自动 Try again / reload 一次
 */
function bindGoogleInsecureAutoRetry(wc, LogRef) {
  if (!wc || wc.isDestroyed() || wc.__chat365GoogleAutoRetryBound) return;
  wc.__chat365GoogleAutoRetryBound = true;

  const tryFix = async () => {
    if (wc.isDestroyed() || wc.__chat365GoogleRetryDone) return;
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
    wc.__chat365GoogleRetryDone = true;
    const ua = getGoogleCompatibleUa();
    forceUaOnWebContents(wc, ua);
    LogRef.info?.('[window-open] google insecure page → auto retry with', ua.slice(0, 140));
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
      LogRef.warn?.('[window-open] google auto retry failed:', error?.message || error);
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

function bindGoogleUaOnWebContents(wc) {
  if (!wc || wc.isDestroyed() || wc.__chat365GoogleUaBound) return;
  wc.__chat365GoogleUaBound = true;

  const applyIfGoogle = (_e, url) => {
    const href = String(url || '');
    if (!isGoogleAuthUrl(href)) return;
    forceUaOnWebContents(wc, getGoogleCompatibleUa());
  };

  // 若该 session 已处于 Google UA 锁，创建瞬间就挂上（抢在首请求前）
  try {
    if (googleUaLocks.has(wc.session)) {
      forceUaOnWebContents(wc, getGoogleCompatibleUa());
    }
  } catch (_) {}

  wc.on('did-start-navigation', applyIfGoogle);
  wc.on('will-redirect', applyIfGoogle);
  wc.on('did-navigate', applyIfGoogle);
  wc.on('did-frame-navigate', (event, url) => applyIfGoogle(event, url));
}

function installGoogleOAuthUserAgentGuard() {
  if (googleGuardInstalled) return;
  googleGuardInstalled = true;
  app.on('web-contents-created', (_event, contents) => {
    bindGoogleUaOnWebContents(contents);
    bindGoogleInsecureAutoRetry(contents, Log);
  });
  Log.info?.('[UA][google-guard] installed');
}

function resolvePopupUserAgent(parentWebContents, url, view) {
  if (needsGoogleUa(view, parentWebContents, url)) {
    return getGoogleCompatibleUa(parentWebContents?.getUserAgent?.());
  }
  try {
    const fromParent = stripElectronFromUserAgent(parentWebContents?.getUserAgent?.() || '');
    if (fromParent && !/Electron\//i.test(fromParent) && !/Chat365\//i.test(fromParent)) {
      return fromParent;
    }
    if (fromParent) return buildChromeCompatibleUserAgent({ rawUa: fromParent });
  } catch (_) {}
  return buildChromeCompatibleUserAgent({});
}

function applyCleanUaToWebContents(targetWc, ua) {
  forceUaOnWebContents(targetWc, ua);
}

/**
 * @param {import('electron').WebContentsView} view
 * @param {{ Log?: { info: Function, warn: Function } }} [helpers]
 */
function bindSessionWindowOpenHandler(view, helpers = {}) {
  installGoogleOAuthUserAgentGuard();
  const LogRef = helpers.Log || Log || console;
  const wc = view?.webContents;
  if (!wc || wc.isDestroyed()) return;
  if (wc.__chat365WindowOpenHandlerBound) return;
  wc.__chat365WindowOpenHandlerBound = true;

  wc.setWindowOpenHandler((details) => {
    const url = String(details?.url || '');
    LogRef.info?.('[window-open] allow popup:', url.slice(0, 180));

    // 关键：在窗口创建之前就把 session UA 切到 Chat365，避免首跳竞态
    if (needsGoogleUa(view, wc, url)) {
      const googleUa = acquireGoogleUaLock(wc.session, wc.getUserAgent?.() || '');
      forceUaOnWebContents(wc, googleUa);
      bumpPendingRelease(view);
      LogRef.info?.('[window-open] pre-lock Chat365 UA before popup create');
    }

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
    // closed/destroyed 回调触发时 webContents.session 会抛出 “Object has been destroyed”，
    // 因此在窗口仍存活时保存引用供 release 使用。
    const childSession = childWc.session;

    bindGoogleUaOnWebContents(childWc);
    bindGoogleInsecureAutoRetry(childWc, LogRef);

    const url = String(details?.url || '');
    const needGoogle = needsGoogleUa(view, wc, url);
    let ownsRelease = false;

    if (needGoogle) {
      // handler 里已 acquire；这里只再刷子窗 UA，不重复加锁
      const pending = pendingLockReleases.get(view) || 0;
      if (pending <= 0) {
        acquireGoogleUaLock(childWc.session, wc.getUserAgent?.() || '');
        bumpPendingRelease(view);
      }
      ownsRelease = true;
      const ua = getGoogleCompatibleUa(wc.getUserAgent?.());
      forceUaOnWebContents(childWc, ua);
      LogRef.info?.('[window-open] child forced Chat365 UA:', ua.slice(0, 160));
    } else {
      try {
        childWc.setUserAgent(resolvePopupUserAgent(wc, url, view));
      } catch (_) {}
    }

    const reapply = (_event, navUrl) => {
      const current = String(navUrl || childWc.getURL() || '');
      if (isGoogleAuthUrl(current) || (isXLikeParent(view, wc) && isBlankUrl(current))) {
        forceUaOnWebContents(childWc, getGoogleCompatibleUa());
      }
    };
    childWc.on('did-start-navigation', reapply);
    childWc.on('will-redirect', reapply);
    childWc.on('did-navigate', reapply);

    const release = () => {
      try {
        childWc.removeListener('did-start-navigation', reapply);
        childWc.removeListener('will-redirect', reapply);
        childWc.removeListener('did-navigate', reapply);
      } catch (_) {}
      if (ownsRelease) {
        consumePendingRelease(view, childSession, wc);
        ownsRelease = false;
      }
    };
    childWindow.on('closed', release);
    childWc.once('destroyed', release);
  });
}

module.exports = {
  bindSessionWindowOpenHandler,
  resolvePopupUserAgent,
  applyCleanUaToWebContents,
  isGoogleAuthUrl,
  installGoogleOAuthUserAgentGuard,
  getGoogleCompatibleUa,
};
