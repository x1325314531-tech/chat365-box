'use strict';

/**
 * X（Twitter）会话登录加固：仅作用于 platform === X。
 *
 * - 登录前不暴露 electronAPI、不注入业务脚本
 * - 纯 Chrome UA，请求头剥 Chat365/Electron
 * - 取消无效 viewer.json，避免重试风暴
 * - Passkey 由 chromium-feature-flags 处理；X 会话默认关闭 DevTools
 */

const { app } = require('electron');
const {
  buildChromeCompatibleUserAgent,
  stripElectronFromUserAgent,
  stripAppTokenBeforeChrome,
} = require('./userAgentClientHints');

function isXPlatform(platform) {
  return /^x$/i.test(String(platform || '').trim());
}

/** 页面侧：是否已登录 X（与 scripts/X/X_8_SyncProfile 对齐） */
const X_LOGGED_IN_CHECK_JS = `(() => {
  try {
    return !!(
      document.querySelector('button[data-testid="SideNav_AccountSwitcher_Button"]') ||
      document.querySelector('a[data-testid="AppTabBar_Home_Link"]') ||
      document.querySelector('a[data-testid="AppTabBar_Profile_Link"]') ||
      document.querySelector('a[data-testid="AppTabBar_DirectMessage_Link"]')
    );
  } catch (_) {
    return false;
  }
})()`;

async function isXLoggedIn(webContents) {
  if (!webContents || webContents.isDestroyed()) return false;
  try {
    return !!(await webContents.executeJavaScript(X_LOGGED_IN_CHECK_JS));
  } catch (_) {
    return false;
  }
}

function resolveXCleanUserAgent(preferredUa) {
  return buildChromeCompatibleUserAgent({
    rawUa: stripAppTokenBeforeChrome(stripElectronFromUserAgent(preferredUa || '')),
  });
}

/** 仅在 UA 确有污染时写一次，避免无意义 setUserAgent 触发重载 */
function applyXCleanUserAgent(webContents, preferredUa, Log) {
  if (!webContents || webContents.isDestroyed()) return '';
  const clean = resolveXCleanUserAgent(preferredUa || webContents.getUserAgent?.() || '');
  let current = '';
  try {
    current = String(webContents.getUserAgent?.() || '');
  } catch (_) {}

  if (current === clean) {
    webContents.__chat365XHardeningUa = clean;
    return clean;
  }

  try {
    webContents.setUserAgent(clean);
  } catch (_) {}
  try {
    if (webContents.session) {
      webContents.session.setUserAgent(clean);
    }
  } catch (_) {}
  webContents.__chat365XHardeningUa = clean;
  if (/Chat365\//i.test(current) || /Electron\//i.test(current)) {
    Log?.info?.('[X][hardening] stripped Chat365/Electron from UA →', clean.slice(0, 120));
  }
  return clean;
}

/**
 * 只改 HTTP 头，不在导航事件里改 session UA（防止请求风暴）。
 */
function bindXCleanUserAgentGuard(webContents, Log) {
  if (!webContents || webContents.isDestroyed()) return;

  const ses = webContents.session;
  if (!ses?.webRequest || ses.__chat365XUaHeaderGuardBound) return;
  ses.__chat365XUaHeaderGuardBound = true;

  const filter = {
    urls: [
      '*://x.com/*',
      '*://*.x.com/*',
      '*://twitter.com/*',
      '*://*.twitter.com/*',
      '*://api.x.com/*',
      '*://api.twitter.com/*',
    ],
  };

  try {
    ses.webRequest.onBeforeSendHeaders(filter, (details, callback) => {
      const headers = { ...(details.requestHeaders || {}) };
      let uaKey = 'User-Agent';
      let uaVal = '';
      for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === 'user-agent') {
          uaKey = key;
          uaVal = String(headers[key] || '');
          break;
        }
      }
      if (/Chat365\//i.test(uaVal) || /Electron\//i.test(uaVal)) {
        headers[uaKey] = resolveXCleanUserAgent(
          uaVal || webContents.__chat365XHardeningUa || ''
        );
      }
      callback({ requestHeaders: headers });
    });
    Log?.info?.('[X][hardening] User-Agent header guard bound (strip Chat365 only)');
  } catch (error) {
    Log?.warn?.('[X][hardening] UA header guard failed:', error?.message || error);
  }
}

/**
 * 拦截已确认无效的 viewer.json（固定 404/code34），避免客户端无限重试 + Sentry 风暴。
 * 登录成功前/后该接口在当前 Electron 环境下均不可用，取消不会损失有效功能。
 */
function bindXViewerJsonStormGuard(webContents, Log) {
  if (!webContents || webContents.isDestroyed()) return;
  const ses = webContents.session;
  if (!ses?.webRequest || ses.__chat365XViewerStormGuardBound) return;
  ses.__chat365XViewerStormGuardBound = true;

  const filter = {
    urls: [
      '*://api.x.com/1.1/flow/viewer.json*',
      '*://api.twitter.com/1.1/flow/viewer.json*',
    ],
  };

  try {
    ses.webRequest.onBeforeRequest(filter, (_details, callback) => {
      callback({ cancel: true });
    });
    Log?.info?.('[X][hardening] viewer.json storm guard bound (cancel code-34 endpoint)');
  } catch (error) {
    Log?.warn?.('[X][hardening] viewer.json storm guard failed:', error?.message || error);
  }
}

/**
 * 绑定 X 会话加固（可重复调用，内部去重）。
 * @param {import('electron').WebContents} webContents
 * @param {{ Log?: { info?: Function, warn?: Function }, userAgent?: string }} [opts]
 */
function bindXSessionHardening(webContents, opts = {}) {
  const Log = opts.Log || console;
  if (!webContents || webContents.isDestroyed()) return;

  const cleanUa = applyXCleanUserAgent(webContents, opts.userAgent, Log);
  bindXCleanUserAgentGuard(webContents, Log);
  bindXViewerJsonStormGuard(webContents, Log);

  if (webContents.__chat365XHardeningBound) return;
  webContents.__chat365XHardeningBound = true;

  Log.info?.('[X][hardening] bound', {
    chrome: process.versions?.chrome,
    electron: process.versions?.electron,
    packaged: !!app.isPackaged,
    ua: cleanUa.slice(0, 120),
  });
}

function refreshXSessionUserAgent(webContents, userAgent, Log = console) {
  if (!webContents || webContents.isDestroyed()) return;
  applyXCleanUserAgent(webContents, userAgent, Log);
  bindXCleanUserAgentGuard(webContents, Log);
  bindXViewerJsonStormGuard(webContents, Log);
}

module.exports = {
  isXPlatform,
  X_LOGGED_IN_CHECK_JS,
  isXLoggedIn,
  bindXSessionHardening,
  refreshXSessionUserAgent,
  resolveXCleanUserAgent,
  applyXCleanUserAgent,
};
