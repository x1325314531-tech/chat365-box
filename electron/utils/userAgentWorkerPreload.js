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
  buildNativeCompatibleUserAgent,
  buildChromeCompatibleUserAgent,
  normalizeUserAgentForChromium,
  stripElectronFromUserAgent,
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
  // 不要注册 type:'frame'：会覆盖主世界 navigator，与 webContents.setUserAgent
  // / Google OAuth 弹窗冲突，易触发「This browser or app may not be secure」。
  // 仍要 unregister 旧的 frame，避免历史会话残留。
  const workerTypes = ['frame', 'service-worker', 'shared-worker', 'worker'];
  const enableTypes = new Set(['service-worker', 'shared-worker', 'worker']);
  for (const type of workerTypes) {
    const scriptId = `${baseId}-${type}`;
    try {
      if (typeof ses.unregisterPreloadScript === 'function') {
        ses.unregisterPreloadScript(scriptId);
      }
    } catch (_) {}
    if (!enableTypes.has(type)) continue;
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

  const cleanUa = stripElectronFromUserAgent(ua);
  const ses = webContents.session;
  if (ses) {
    ses.setUserAgent(cleanUa, resolvedLocale.acceptLanguages);
    if (cardId) {
      registerWorkerUserAgentPreload(ses, cardId, cleanUa, resolvedLocale);
    }
  }
  webContents.setUserAgent(cleanUa);
  ensureCleanAppUserAgentFallback('');
  return cleanUa;
}

/**
 * 写入全局 fallback UA：默认纯 Chrome（无 Electron、无 Chat365），避免 WhatsApp 误判版本。
 * Google 会话 / OAuth 弹窗会单独挂带 Chat365 的 UA。
 */
function ensureCleanAppUserAgentFallback(osHint = '') {
  const clean = buildChromeCompatibleUserAgent({ osHint: String(osHint || '').trim() });
  app.userAgentFallback = clean;
  return clean;
}

/**
 * 最小 UA 挂载：仅 HTTP 层（session / webContents），不注入页面或 Worker 脚本。
 * @param {import('electron').WebContents} webContents
 * @param {object} dbConfig
 * @param {{ preferAppToken?: boolean }} [options]
 *   - preferAppToken=true：Google，UA 含 Chat365/x.x
 *   - preferAppToken=false/缺省：WhatsApp 等，纯 Chrome（内核版本），勿插 Chat365
 */
function mountMinimalSessionUserAgent(webContents, dbConfig, cardIdOrOptions = {}, maybeOptions = {}) {
  if (!webContents || webContents.isDestroyed()) {
    return '';
  }
  const hasCardId = typeof cardIdOrOptions === 'string' || typeof cardIdOrOptions === 'number';
  const cardId = hasCardId ? String(cardIdOrOptions) : '';
  const options = hasCardId ? maybeOptions : (cardIdOrOptions || {});
  const preferAppToken = options.preferAppToken === true;
  let userAgent = String(dbConfig?.user_agent ?? '').trim();
  const locale = resolveLocaleFromDbConfig(dbConfig);
  const osHint = String(dbConfig?.os ?? '').trim();

  if (preferAppToken) {
    // Google：保留/补上应用标识
    userAgent = userAgent
      ? buildNativeCompatibleUserAgent({ rawUa: stripElectronFromUserAgent(userAgent) })
      : buildNativeCompatibleUserAgent({});
    userAgent = normalizeUserAgentForChromium(userAgent, { osHint });
    Log.info('[UA][minimal][google] ua=', userAgent);
  } else {
    // WhatsApp 等：Chat365/2.3.0 会被当成浏览器版本 2.3 → 提示需 Chrome 100+
    userAgent = buildChromeCompatibleUserAgent({
      rawUa: userAgent || undefined,
      osHint,
    });
    Log.info('[UA][minimal][chrome] osHint=', osHint || '(empty)', 'ua=', userAgent);
    Log.info('[UA][minimal] acceptLanguages=', locale.acceptLanguages);
  }

  userAgent = stripElectronFromUserAgent(userAgent);
  const ses = webContents.session;
  if (ses) {
    ses.setUserAgent(userAgent, locale.acceptLanguages);
    if (cardId) {
      registerWorkerUserAgentPreload(ses, cardId, userAgent, locale);
    }
  }
  webContents.setUserAgent(userAgent);
  // 全局 fallback 保持纯 Chrome，避免污染其它会话/弹窗的默认值
  ensureCleanAppUserAgentFallback(osHint);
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
  ensureCleanAppUserAgentFallback,
  applySessionUserAgent,
  bindSessionPageScripts,
  buildSessionPageScript,
};
