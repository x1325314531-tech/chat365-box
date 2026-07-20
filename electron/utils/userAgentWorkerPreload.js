'use strict';

/**
 * userAgentWorkerPreload.js — UA / 语言挂载与页面/Worker 注入层（主进程 + Electron API）
 *
 * 【设计目的】
 * 1. 将 UA + Accept-Language 写入 session / webContents / Worker preload。
 * 2. 与 userAgentClientHints 配合，主线程与 Worker 注入同一套 userAgent + language/languages。
 * 3. 切换语言：LOCALE_PRESETS 预设键名，或 DEFAULT_LOCALE 缺省。
 *
 * 【典型调用链】
 * applySessionUserAgent → resolveSessionUserAgent + resolveLocaleFromDbConfig
 *   → mountSessionUserAgent（setUserAgent + acceptLanguages + Worker preload）
 * bindSessionPageScripts → generateUserAgentSpoofScript（含 navigator.language/languages）
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');
const { logger: Log } = require('ee-core/log');
const {
  generateUserAgentSpoofScript,
  resolveSessionUserAgent,
  resolveSessionLocale,
  resolveLocaleFromDbConfig,
  buildSessionPageScript,
  buildDefaultDesktopUserAgent,
  buildFixedDesktopUserAgent,
  normalizeUserAgentForChromium,
} = require('./userAgentClientHints');

/** Worker preload 脚本临时目录（按 cardId 分文件） */
const WORKER_UA_PRELOAD_DIR = path.join(os.tmpdir(), 'chat365-worker-ua-preload');

/**
 * 将 UA + 语言 spoof 脚本写入临时文件，供 registerPreloadScript 引用。
 */
function buildWorkerUserAgentPreloadFile(cardId, userAgent, locale) {
  const safeId = String(cardId || 'default').replace(/[^\w-]/g, '_');
  fs.mkdirSync(WORKER_UA_PRELOAD_DIR, { recursive: true });
  const filePath = path.join(WORKER_UA_PRELOAD_DIR, `${safeId}.js`);
  fs.writeFileSync(filePath, generateUserAgentSpoofScript(userAgent, locale), 'utf8');
  return filePath;
}

/** 为 session 注册 service-worker / shared-worker / worker 三类 preload */
function registerWorkerUserAgentPreload(ses, cardId, userAgent, locale) {
  if (!ses || typeof ses.registerPreloadScript !== 'function') {
    return;
  }
  const filePath = buildWorkerUserAgentPreloadFile(cardId, userAgent, locale);
  const baseId = `chat365-ua-${String(cardId || '').replace(/[^\w-]/g, '_')}`;
  const workerTypes = ['service-worker', 'shared-worker', 'worker'];
  for (const type of workerTypes) {
    const scriptId = `${baseId}-${type}`;
    try {
      if (typeof ses.unregisterPreloadScript === 'function') {
        ses.unregisterPreloadScript(scriptId);
      }
    } catch (_) {}
    try {
      ses.registerPreloadScript({ type, id: scriptId, filePath });
    } catch (_) {}
  }
}

/**
 * 挂载 UA + Accept-Language（HTTP）到 session / webContents / Worker。
 * @param {import('electron').WebContents} webContents
 * @param {string} ua
 * @param {string} [cardId]
 * @param {object|string} [locale] preset 键名或 resolveSessionLocale 结果
 */
function mountSessionUserAgent(webContents, ua, cardId, locale) {
  if (!webContents || webContents.isDestroyed()) {
    return ua;
  }
  const resolvedLocale = typeof locale === 'object' && locale?.acceptLanguages
    ? locale
    : resolveSessionLocale(typeof locale === 'string' ? { preset: locale } : locale || {});

  const ses = webContents.session;
  if (ses) {
    ses.setUserAgent(ua, resolvedLocale.acceptLanguages);
    if (cardId) {
      registerWorkerUserAgentPreload(ses, cardId, ua, resolvedLocale);
    }
  }
  webContents.setUserAgent(ua);
  const osHint = '';
  app.userAgentFallback = buildFixedDesktopUserAgent(osHint);
  return ua;
}

/**
 * 最小 UA 挂载：仅 HTTP 层（session / webContents），不注入页面或 Worker 脚本。
 * Chrome 版本与内嵌 Chromium 一致，供 WhatsApp 等站点版本检测；避免完整伪装触发 Google/TikTok 拦截。
 * 注入Worker 脚本，TK有问题！！！
 */
function mountMinimalSessionUserAgent(webContents, dbConfig) {
  if (!webContents || webContents.isDestroyed()) {
    return '';
  }
  let userAgent = String(dbConfig?.user_agent ?? '').trim();
  const locale = resolveLocaleFromDbConfig(dbConfig);
  if (!userAgent) {
    const osHint = String(dbConfig?.os ?? '').trim();
    const builtUa = buildDefaultDesktopUserAgent(osHint);
    userAgent = normalizeUserAgentForChromium(builtUa, { osHint });
    Log.info('[UA][minimal] osHint=', osHint || '(empty)');
    Log.info('[UA][minimal] buildDefaultDesktopUserAgent(osHint)=', builtUa);
    Log.info('[UA][minimal] normalize options=', { osHint });
    Log.info('[UA][minimal] final ua=', userAgent);
    Log.info('[UA][minimal] acceptLanguages=', locale.acceptLanguages);
  }
  const ses = webContents.session;
  if (ses) {
    ses.setUserAgent(userAgent, locale.acceptLanguages);
  }
  webContents.setUserAgent(userAgent);
  const osHint = String(dbConfig?.os ?? '').trim();
  // 本来是设置userAgent（UA方面，不会被指纹识别到伪装），但app.userAgentFallback会影响全局，所以这里设置固定ua.
  app.userAgentFallback = userAgent ;
  //  app.userAgentFallback=buildFixedDesktopUserAgent(osHint);
  return userAgent;
}

/**
 * 统一应用会话 UA + 语言（HTTP Accept-Language + 页面/Worker navigator.language）。
 * @param {import('electron').WebContents} webContents
 * @param {object} dbConfig card_config 一行
 * @param {string} cardId
 * @param {string|object} [localeOverride] 如 'en-US'，覆盖 DB 语言配置
 * @returns {{ ua: string, source: 'db'|'default', locale: object }}
 */
function applySessionUserAgent(webContents, dbConfig, cardId, localeOverride) {
  const { ua, source } = resolveSessionUserAgent(dbConfig);
  const locale = localeOverride != null
    ? resolveSessionLocale(typeof localeOverride === 'string' ? { preset: localeOverride } : localeOverride)
    : resolveLocaleFromDbConfig(dbConfig);
  mountSessionUserAgent(webContents, ua, cardId, locale);
  return { ua, source, locale };
}

/** 在 did-start-navigation / dom-ready 向主线程注入页面脚本 */
function bindSessionPageScripts(view, pageScript, Log, label = '会话页面') {
  const combined = String(pageScript || '').trim();
  if (!view?.webContents || !combined) return;

  const inject = () => {
    if (view.webContents.isDestroyed()) return Promise.resolve();
    return view.webContents.executeJavaScript(combined).catch((err) => {
      Log.error(`${label}脚本注入失败:`, err);
    });
  };

  view.webContents.removeAllListeners('did-start-navigation');
  view.webContents.removeAllListeners('dom-ready');
  view.webContents.on('did-start-navigation', () => {
    inject().then(() => Log.info(`${label}脚本已注入 (did-start-navigation)`));
  });
  view.webContents.on('dom-ready', () => {
    inject().then(() => Log.info(`${label}脚本已确认 (dom-ready)`));
  });
  if (!view.webContents.isLoading()) {
    inject();
  }
}

module.exports = {
  registerWorkerUserAgentPreload,
  mountSessionUserAgent,
  mountMinimalSessionUserAgent,
  applySessionUserAgent,
  bindSessionPageScripts,
  buildSessionPageScript,
};
