'use strict';

const fs = require('fs');
const path = require('path');
const { buildChat365AdditionalArguments } = require('../../lib/chat365-session-meta');
const { BrowserWindow, WebContentsView } = require('electron');
const { logger: Log } = require('ee-core/log');
const { resolveMainWindow } = require('../../lib/main-window');
const FingerprintProfile = require('../../utils/buildFingerprintProfile');
const { loadNetworkErrorPage, resetNetworkAutoRetry } = require('./network-error-page');
const { bindSessionContextMenu } = require('./session-context-menu');
const { isIntentCardId } = require('./user-session-intent');
const {
  loadingWave_bindSessionLoadingWaveListeners,
  loadingWave_onActiveSessionChanged,
  loadingWave_onSessionDestroyed,
  loadingWave_syncLoadingWaveOverlayBounds,
} = require('./ui-overlay-loading-wave');
const {
  gost_getSystemProxyForUrl, // 读 Windows 系统代理，按 URL 协议选出一条节点（不发起网络请求）
  gost_buildProxyNodeUrl, // 把会话代理配置拼成 gost 可用的上游节点 URL
  gost_ensureGostProxyChain, // 在 ctx 上起本地 gost：系统代理 -> 会话代理，返回 http://127.0.0.1:port
  gost_stopGostProxyChain, // 结束该 webContents 上的 gost 子进程并清空 ctx
  gost_toElectronProxyRulesFromUrl, // 本地代理 URL -> Electron session.setProxy 的 proxyRules
} = require('../../utils/TwoLevelProxyChain');
const {
  applySessionUserAgent,
  buildSessionPageScript,
  bindSessionPageScripts,
  mountMinimalSessionUserAgent,
} = require('../../utils/userAgentWorkerPreload');

// 清理旧代理认证监听，避免多次保存/刷新后 login handler 叠加。by 20260713
function clearProxyAuthHandler(webContents) {
  if (!webContents || !webContents.__chat365ProxyAuthHandler) return;
  webContents.removeListener('login', webContents.__chat365ProxyAuthHandler);
  webContents.__chat365ProxyAuthHandler = null;
}

// 代理配置变更后刷新 Chromium 连接池，避免继续复用旧代理连接/DNS/socket。by 20260713
async function closeSessionConnections(webContents, Log, reason) {
  const currentSession = webContents && webContents.session;
  if (!currentSession || typeof currentSession.closeAllConnections !== 'function') return;
  try {
    await currentSession.closeAllConnections();
    Log.info(`[Proxy] 已刷新会话连接池: ${reason}`);
  } catch (error) {
    Log.warn(`[Proxy] 刷新会话连接池失败: ${error.message}`);
  }
}

// 统一设置 Electron 会话代理，并在设置完成后关闭旧连接。by 20260713
async function setSessionProxy(webContents, proxyOptions, Log, message) {
  await webContents.session.setProxy(proxyOptions, () => {
    if (message) Log.info(message);
  });
  await closeSessionConnections(webContents, Log, message || '代理设置变更');
}

function resizeView(mainWin, view, layout = {}) {
  if (!(mainWin && view)) {
    return;
  }

  const [width, height] = mainWin.getContentSize();
  const hasCustomRightOverlayWidth = Number.isFinite(Number(layout.rightOverlayWidth));
  const reservedRightWidth = hasCustomRightOverlayWidth ? Math.max(0, Number(layout.rightOverlayWidth)) : 70;
  const titleBarHeight = 32;

  if (layout.isPlacedTop) {
    const xOffset = 76;
    const topSidebarHeight = 86;
    const yOffset = topSidebarHeight + titleBarHeight;
    const viewWidth = Math.max(0, width - xOffset - reservedRightWidth + 2);
    view.setBounds({ x: xOffset, y: yOffset, width: viewWidth, height: height - yOffset });
    return;
  }

  const xOffset = layout.isShrunk ? 176 : 341;
  const yOffset = titleBarHeight;
  const viewWidth = Math.max(0, width - xOffset - reservedRightWidth + 2);
  view.setBounds({ x: xOffset, y: yOffset, width: viewWidth, height: height - yOffset });
}

async function applyProxySettings(webContents, config, Log) {
  if (!webContents) {
    Log.error('webContents 是必须的');
    return;
  }

  if (!config) {
    Log.info('当前会话未提供代理config，删除现有的代理设置');
    // 切回系统代理前先移除旧认证监听，防止后续页面认证被误拦截。by 20260713
    clearProxyAuthHandler(webContents);
    if (webContents._twoLevelProxyCtx) {
      gost_stopGostProxyChain(webContents._twoLevelProxyCtx);
    }
    await setSessionProxy(webContents, { proxyRules: '', mode: 'system' }, Log, '代理设置已删除');
    return;
  }

  // 每次重新应用代理都先清理旧认证监听，后面按最新账号密码重新绑定。by 20260713
  clearProxyAuthHandler(webContents);

  const requiredFields = ['proxyType', 'host', 'port'];
  for (const field of requiredFields) {
    if (!config[field] || config[field].trim() === '') {
      Log.warn(`代理配置缺失或无效: ${field} 是必须的`);
      if (webContents._twoLevelProxyCtx) {
        gost_stopGostProxyChain(webContents._twoLevelProxyCtx);
      }
      // 配置无效时清空代理并刷新连接，避免残留旧代理继续生效。by 20260713
      await setSessionProxy(webContents, { proxyRules: '' }, Log, '代理设置已删除');
      return;
    }
  }

  if (config.proxyType === 'noProxy') {
    //noProxy 使用 direct:// 并提前 return 是合理的，能保证“不使用代理”就是强制直连，不被系统代理或二级代理链影响。
    if (webContents._twoLevelProxyCtx) {
      gost_stopGostProxyChain(webContents._twoLevelProxyCtx);
    }
    Log.info('配置代理：direct://');
    await setSessionProxy(webContents, { proxyRules: 'direct://' }, Log, '代理设置为: direct://');
    return;
  }

  let proxyConfig = '';
  switch (config.proxyType) {
    case 'http':
      proxyConfig = `http://${config.host}:${config.port}`;
      break;
    case 'https':
      // HTTPS 代理服务器按 https:// 传给 Electron，保持与检测链路语义一致。by 20260713
      proxyConfig = `https://${config.host}:${config.port}`;
      break;
    case 'socks4':
      proxyConfig = `socks4://${config.host}:${config.port}`;
      break;
    case 'socks5':
      proxyConfig = `socks5://${config.host}:${config.port}`;
      break;
    default:
      Log.warn('未知的代理类型，使用直接连接');
      proxyConfig = 'direct://';
      break;
  }
  //万一 ipapi.co 不能访问会怎样？不会有异常：因为代码路径里没有对 probeUrl 做网络探测，只有字符串判断。
  const probeUrl = 'https://ipapi.co/json/';//这里根本不会去访问 ipapi.co，所以那个网站能不能打开，对这段逻辑没有影响。
  const systemProxyNodeUrl = await gost_getSystemProxyForUrl(probeUrl).catch(() => null);
  let appliedProxyRules = proxyConfig;//应用的代理规则
  let isTwoLevelProxyApplied = false;//是否应该启用二级代理链路

  if (systemProxyNodeUrl) {//有系统代理节点（+windows平台），则启用二级代理链路
    try {
      const customProxyNodeUrl = gost_buildProxyNodeUrl({
        proxyType: config.proxyType,
        host: config.host,
        port: config.port,
        username: config.username,
        password: config.password,
      });
      if (customProxyNodeUrl) {//自定义代理节点 URL 不为空，则启用二级代理链路
        webContents._twoLevelProxyCtx = webContents._twoLevelProxyCtx || {};// 赋值 {}。下一次另一个会话也是赋值{}，是不是相同呢？答案：不是同一个对象。
        const localProxyUrl = await gost_ensureGostProxyChain(
          webContents._twoLevelProxyCtx,
          systemProxyNodeUrl,
          customProxyNodeUrl,
          20000
        );
        Log.info(`[ProxyDebug] localProxyUrl from gost_ensureGostProxyChain: ${localProxyUrl}`);
        const localProxyRules = gost_toElectronProxyRulesFromUrl(localProxyUrl);
        Log.info(`[ProxyDebug] localProxyRules from gost_toElectronProxyRulesFromUrl: ${localProxyRules}`);
        if (localProxyRules) {
          appliedProxyRules = localProxyRules;//应用的gost代理规则
          isTwoLevelProxyApplied = true;
          Log.info('检测到系统代理，已启用二级代理链路');
        }
      }
    } catch (error) {
      Log.warn(`启用二级代理失败，回退一级代理: ${error.message}`);
      if (webContents._twoLevelProxyCtx) {
        gost_stopGostProxyChain(webContents._twoLevelProxyCtx);
      }
    }
  } else if (webContents._twoLevelProxyCtx) {
    gost_stopGostProxyChain(webContents._twoLevelProxyCtx);
  }

  Log.info('[ProxyDebug] Final appliedProxyRules:', appliedProxyRules, '; isTwoLevelProxyApplied:', isTwoLevelProxyApplied);
  Log.info('配置代理：', appliedProxyRules);
  // setProxy 后立即关闭旧连接，确保新导航使用最新代理规则。by 20260713
  await setSessionProxy(webContents, { proxyRules: appliedProxyRules }, Log, `代理设置为: ${appliedProxyRules}`);

  if (!isTwoLevelProxyApplied && config.username && config.password) {
    // 只处理当前代理的认证请求，不拦截网页自身的 HTTP Basic 登录。by 20260713
    const proxyAuthHandler = (event, request, authInfo, callback) => {
      if (authInfo.isProxy && authInfo.host === config.host && authInfo.port === Number(config.port)) {
        event.preventDefault();
        Log.info('提供代理凭据');
        callback(config.username, config.password);
      }
    };
    webContents.__chat365ProxyAuthHandler = proxyAuthHandler;
    webContents.on('login', proxyAuthHandler);
  } else {
    Log.info('代理配置中没有提供用户名和密码，跳过身份验证配置');
  }
}//end applyProxySettings

async function applySessionProxyConfig(webContents, config, Log, logLabel = '') {
  const label = logLabel ? `${logLabel} ` : '';
  if (config.proxyStatus === 'true' && config.proxyType && config.host && config.port) {
    await applyProxySettings(webContents, config, Log);
    Log.info(`${label}代理配置已应用:`, {
      proxyType: config.proxyType,
      host: config.host,
      port: config.port,
      username: config.username,
    });
    return true;
  }
  await applyProxySettings(webContents, null, Log);
  Log.info(`${label}代理配置已清除`);
  return false;
}

function isViewVisible(view) {
  if (!view || view.webContents.isDestroyed()) return false;
  return typeof view.getVisible !== 'function' || view.getVisible();
}

function isCardViewDisplayed(app, cardId) {
  return isViewVisible(app.viewsMap.get(cardId));
}

function hideOtherSessionViews(app, keepCardId) {
  app.viewsMap.forEach((view, id) => {
    if (!view || view.webContents.isDestroyed()) return;
    if (String(id) === String(keepCardId)) return;
    if (isIntentCardId(app, id)) return;
    view.setVisible(false);
  });
}

// 按 cardId 对齐会话显示：隐藏其他；目标未显示则展示并挂载，已显示则只更新布局
function syncSessionViewDisplay(app, cardId) {
  const targetView = app.viewsMap.get(cardId);
  if (!targetView || targetView.webContents.isDestroyed()) return false;

  const targetDisplayed = isCardViewDisplayed(app, cardId);
  hideOtherSessionViews(app, cardId);
  addListener(targetView, app, cardId);
  return targetDisplayed;
}

function addListener(view, app, cardId) {
  if (!view || view.webContents.isDestroyed() || !app) return;

  const mainWin = resolveMainWindow();
  if (!mainWin) return;

  const getLayoutState = typeof app.__chat365GetLayoutState === 'function'
    ? app.__chat365GetLayoutState
    : () => ({});
  const isPackaged = app.isPackaged;
  const resolvedCardId = String(cardId || view.__chat365_cardId || '').trim();
  const waveHelpers = { resolveMainWindow };
  const doResize = () => {
    resizeView(mainWin, view, getLayoutState());
    loadingWave_syncLoadingWaveOverlayBounds(resolvedCardId, view);
  };

  // 20260606【解决输入框频繁失去焦点】目标 cardId 已可见：只更新布局，避免 visibilitychange 抖动
  if (resolvedCardId && isCardViewDisplayed(app, resolvedCardId)) {
    doResize();
    mainWin.contentView.addChildView(view);
    mainWin.removeAllListeners('resize');
    mainWin.on('resize', doResize);
    doResize();
    loadingWave_onActiveSessionChanged(resolvedCardId, view, waveHelpers);
    return;
  }

  app.__chat365_activeViewId = view.webContents.id;

  hideOtherSessionViews(app, resolvedCardId);

  doResize();
  mainWin.contentView.addChildView(view);
  mainWin.removeAllListeners('resize');
  mainWin.on('resize', doResize);
  doResize();
  view.setVisible(true);
  if (!isPackaged) {
    view.webContents.openDevTools();
  }
  loadingWave_onActiveSessionChanged(resolvedCardId, view, waveHelpers);
}

function isHttpUrl(url) {
  return /^https?:\/\//i.test(String(url || ''));
}
//直接判断页面是否处于“空白”或“损坏”状态的逻辑。
function isUsableSessionPageUrl(url) {
  const u = String(url || '').trim();
  if (!isHttpUrl(u)) return false;
  if (u.startsWith('chrome-error://') || u === 'about:blank') return false;
  return true;
}

const NETWORK_RECOVERY_RETRY_MARKER = '__chat365_network_recovery_retry=1';

function isNetworkRecoveryRetryUrl(url) {
  return String(url || '').includes(NETWORK_RECOVERY_RETRY_MARKER);
}

// 移除仅供主进程识别的 hash 标记，保留页面原有 hash 与人工重试标记。by 20260715
function stripNetworkRecoveryRetryMarker(url) {
  const raw = String(url || '').trim();
  try {
    const target = new URL(raw);
    const parts = String(target.hash || '')
      .replace(/^#/, '')
      .split('&')
      .filter((part) => part && part !== NETWORK_RECOVERY_RETRY_MARKER);
    target.hash = parts.length ? `#${parts.join('&')}` : '';
    return target.toString();
  } catch (_) {
    return raw.replace(NETWORK_RECOVERY_RETRY_MARKER, '');
  }
}

//处理可能导致空白页面的网络错误的核心区域。
function bindSessionNetworkErrorPage(view, cardId) {
  const wc = view.webContents;
  wc.__chat365LastGoodUrl = '';
  wc.__chat365HasStablePage = false; // 标记当前是否有稳定可用页面，避免“重试失败”时误判保留旧页
  wc.__chat365MainFrameLoadFailed = false; // 主导航失败时不能把自动重连计数误清零。by 20260714
  wc.__chat365ManualRetryInProgress = false; // 手动重试失败后禁止再次自动重连。by 20260714
  const showNetworkErrorPage = (failedUrl = '') => {//当发生网络错误或 webContents 导航到 chrome-error:// 页面时，此函数会被调用，以加载一个自定义的错误页面
    if (wc.isDestroyed()) return;
    // 统一加载自定义网络异常页，避免停在 chrome-error://chromewebdata/ 空白页
    loadNetworkErrorPage(wc, {
      retryUrl: failedUrl || view.__chat365_platform_url || wc.__chat365LastGoodUrl,
      backUrl: view.__chat365_platform_url || wc.__chat365LastGoodUrl,
    }).catch(() => {});
  };
  // 错误页的“网络恢复重试”在主进程完成，确保 VPN/系统代理变更后重新建立 gost、代理规则和连接池。by 20260715
  wc.on('will-navigate', (event, url) => {
    if (!isNetworkRecoveryRetryUrl(url) || wc.isDestroyed()) return;
    event.preventDefault();
    if (wc.__chat365NetworkRecoveryInProgress) return;

    wc.__chat365NetworkRecoveryInProgress = true;
    const targetUrl = stripNetworkRecoveryRetryMarker(url);
    Promise.resolve()
      .then(async () => {
        await applySessionProxyConfig(
          wc,
          wc.__chat365AppliedProxyConfig || null,
          Log,
          `[网络恢复重试 cardId=${cardId}]`
        );
        if (!wc.isDestroyed()) await wc.loadURL(targetUrl);
      })
      .catch((error) => {
        Log.warn(`[网络恢复重试] cardId=${cardId} 失败: ${error.message}`);
        if (!wc.isDestroyed()) showNetworkErrorPage(targetUrl);
      })
      .finally(() => {
        wc.__chat365NetworkRecoveryInProgress = false;
      });
  });
  wc.on('did-navigate', (_event, url) => {
    if (isHttpUrl(url)) wc.__chat365LastGoodUrl = url;
  });
  wc.on('did-start-navigation', (_event, url, _isInPlace, isMainFrame) => {
    if (isMainFrame === false || wc.isDestroyed()) return;
    // 主框架开始导航即重置稳定标记，避免旧状态导致错误页无法覆盖
    wc.__chat365HasStablePage = false;
    if (isHttpUrl(url)) {
      wc.__chat365MainFrameLoadFailed = false;
      // 手动重试 URL 中的 hash 标记可能在 did-fail-load 被移除，故在导航开始时保存状态。by 20260714
      wc.__chat365ManualRetryInProgress = String(url).includes('__chat365_manual_retry=1');
    }
  });
  wc.on('did-finish-load', () => {//如果 webContents 完成加载的 URL 是 chrome-error:// ，它会强制通过 showNetworkErrorPage('') 切换到自定义网络错误页面。
    if (wc.isDestroyed()) return;
    const currentUrl = String(wc.getURL() || '');
    if (currentUrl.startsWith('chrome-error://')) {
      // Chrome 内置错误页加载完成后，强制切换到自定义网络异常页
      showNetworkErrorPage('');
      return;
    }
    if (isUsableSessionPageUrl(currentUrl) && !wc.__chat365MainFrameLoadFailed) {
      wc.__chat365HasStablePage = true;
      resetNetworkAutoRetry(wc);
      wc.__chat365ManualRetryInProgress = false;
    }
  });
  wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {//它根据错误码、URL 等条件判断是否显示自定义网络错误页面，并尝试避免覆盖已有的可用页面。
    if (isMainFrame === false || errorCode === -3 || wc.isDestroyed()) return;
    wc.__chat365MainFrameLoadFailed = true;
    const validated = String(validatedURL || '');
    if (validated.startsWith('data:text/html')) return;
    // 已在正常 http(s) 页面上（含加载到一半仍停留该 URL）：勿用错误页覆盖
    const currentUrl = String(wc.getURL() || '');
    // 只有确实保留了“另一个稳定可用页面”时才跳过错误页覆盖
    const hasRetainedUsablePage = isUsableSessionPageUrl(currentUrl) && currentUrl !== validated && wc.__chat365HasStablePage;
    if (hasRetainedUsablePage) return;
    const failedUrl = validated.startsWith('chrome-error://') ? '' : validatedURL;
    showNetworkErrorPage(failedUrl);
  });
}

/** 按平台选择 preload；默认 bridge.js，Browser 平台使用 bridge_Browser.js */
const DEFAULT_PRELOAD_FILE = 'bridge.js';
const PRELOAD_FILE_BY_PLATFORM = {
  browser: 'bridge_Browser.js',
};

function resolvePreloadPath(platform) {
  const key = String(platform || '').trim().toLowerCase();
  const fileName = PRELOAD_FILE_BY_PLATFORM[key] || DEFAULT_PRELOAD_FILE;
  const bundledPath = path.join(__dirname, '../../preload-bundled', fileName); // 运行产物目录
  if (fs.existsSync(bundledPath)) {
    return bundledPath;
  }
  return path.join(__dirname, '../../preload', fileName);
}
/**创建 WebContentsView 时，通过 additionalArguments 注入会话元数据，preload 中读取并暴露给页面脚本。
 * 主进程 view 上同时挂载 __chat365_*，与 argv 注入值在创建时一致；platform_url 变更后可走 getSessionMeta IPC 取最新值。
 */
function createWebView(cardId, platform, platformUrl) {
  const safeCardId = String(cardId || '').trim();
  const safePlatform = String(platform || '').trim();
  const safePlatformUrl = String(platformUrl || '').trim();
  const view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      devTools: true,
      partition: `persist:${safeCardId}`,
      additionalArguments: buildChat365AdditionalArguments(safeCardId, safePlatform, safePlatformUrl),
      nodeIntegration: false,
      contextIsolation: true,
      preload: resolvePreloadPath(platform),
    },
  });
  view.__chat365_cardId = safeCardId;
  view.__chat365_platform = safePlatform;
  view.__chat365_platform_url = safePlatformUrl;
  bindSessionNetworkErrorPage(view, safeCardId);//处理可能导致空白页面的网络错误的核心区域
  if (safePlatform && safePlatform.toLowerCase() == 'browser') {
    bindSessionContextMenu(view);
  }
  loadingWave_bindSessionLoadingWaveListeners(view, safeCardId, { resolveMainWindow });
  return view;
}

function generateRandomDesktopUA() {
  const browsers = [
    {
      name: 'Chrome',
      versions: Array.from({ length: 31 }, (_, i) => 100 + i),
      userAgentTemplate: 'Mozilla/5.0 ({os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{version}.0.0.0 Safari/537.36'
    }
  ];
  const operatingSystems = [
    'Windows NT 10.0; Win64; x64',
    'Windows NT 6.1; Win64; x64',
  ];

  const browser = browsers[Math.floor(Math.random() * browsers.length)];
  const version = browser.versions[Math.floor(Math.random() * browser.versions.length)];
  const os = operatingSystems[Math.floor(Math.random() * operatingSystems.length)];
  return browser.userAgentTemplate.replace('{version}', version).replace('{os}', os);
}

async function setCookies(webContents, cookie, targetUrl, Log) {
  const currentSession = webContents.session;
  if (!currentSession || !cookie) return;

  let cookieItems = [];
  const trimmed = cookie.trim();
  if (trimmed.startsWith('[')) {
    try {
      cookieItems = JSON.parse(trimmed);
      if (!Array.isArray(cookieItems)) cookieItems = [];
    } catch (e) {
      Log.warn('Cookie JSON 解析失败，将按字符串格式处理:', e.message);
      cookieItems = [];
    }
  }

  if (cookieItems.length === 0 && trimmed.length > 0 && !trimmed.startsWith('[')) {
    const pairs = trimmed.split(';').map((s) => s.trim()).filter((s) => s);
    for (const pair of pairs) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx > 0) {
        const name = pair.substring(0, eqIdx).trim();
        const value = pair.substring(eqIdx + 1).trim();
        cookieItems.push({ name, value });
      }
    }
  }

  if (cookieItems.length === 0) {
    Log.warn('Cookie 解析结果为空，未设置任何 cookie');
    return;
  }

  let defaultUrl = targetUrl || '';
  if (!defaultUrl) {
    try {
      const currentUrl = webContents.getURL();
      if (currentUrl && currentUrl.startsWith('http')) {
        defaultUrl = currentUrl;
      }
    } catch (_) {}
  }
  if (!defaultUrl) {
    defaultUrl = 'https://web.whatsapp.com';
  }

  let successCount = 0;
  for (const item of cookieItems) {
    try {
      const cookieDetail = {
        url: item.url || defaultUrl,
        name: item.name || '',
        value: item.value || '',
      };
      if (item.domain) cookieDetail.domain = item.domain;
      if (item.path) cookieDetail.path = item.path;
      if (item.secure !== undefined) cookieDetail.secure = item.secure;
      if (item.httpOnly !== undefined) cookieDetail.httpOnly = item.httpOnly;
      if (item.expirationDate) cookieDetail.expirationDate = item.expirationDate;
      if (!cookieDetail.name) continue;
      await currentSession.cookies.set(cookieDetail);
      successCount++;
    } catch (error) {
      Log.error(`设置 Cookie [${item.name}] 时出错:`, error.message);
    }
  }

  Log.info(`Cookies 设置完成: 成功 ${successCount}/${cookieItems.length}`);
}
/** Google 系域名：不修改 UA（OAuth 校验极严） */
const GOOGLE_HOST_RE = /(^|\.)google\.[a-z.]{2,}$/i;
function isGooglePlatformUrl(platformUrl) {
  const raw = String(platformUrl || '').trim();
  if (!raw) return false;
  try {
    const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    return GOOGLE_HOST_RE.test(new URL(href).hostname.toLowerCase());
  } catch (_) {
    return false;
  }
}
async function loadConfig(cardId, { app, Log, getPlatformUrl }) {
  const view = app.viewsMap.get(cardId);
  if (!view || !view.webContents) {
    Log.error('无效的 view 对象，无法加载配置');
    return;
  }
  // 平台链接：优先 view 挂载值，其次 cards 表
  let platformUrl = String(view.__chat365_platform_url || '').trim();
  if (!platformUrl) {
    try {
      const card = await app.sdb.selectOne('cards', { card_id: cardId });
      platformUrl = String(card?.platform_url || '').trim();
      if (platformUrl) {
        view.__chat365_platform_url = platformUrl;
      }
    } catch (_) {}
  }

  const dbConfig = await app.sdb.selectOne('card_config', { card_id: cardId });
  if (!dbConfig) {
    Log.warn('未找到配置，未进行任何设置');
    return;
  }

  const config = {
    userAgent: dbConfig.user_agent || null,
    cookie: dbConfig.cookie || null,
    proxyType: dbConfig.proxy_type || null,
    proxyStatus: dbConfig.proxy_status || null,
    host: dbConfig.proxy_host || null,
    port: dbConfig.proxy_port || null,
    username: dbConfig.proxy_username || null,
    password: dbConfig.proxy_password || null,
    fingerprintSwitch: dbConfig.fingerprint_switch === 'true',
    browser: dbConfig.browser || null,
    os: dbConfig.os || null,
    webglMetadata: dbConfig.webgl_metadata || null,
    webglVendor: dbConfig.webgl_vendor || null,
    webglRenderer: dbConfig.webgl_renderer || null,
    webgpu: dbConfig.webgpu || null,
    webglImage: dbConfig.webgl_image || null,
    webrtc: dbConfig.webrtc || null,
    timezone: dbConfig.timezone || null,
    geolocation: dbConfig.geolocation || null,
    geolocationCustom: dbConfig.geolocation_custom === 'true',
    language: dbConfig.language || null,
    resolution: dbConfig.resolution || null,
    resolutionWidth: dbConfig.resolution_width || null,
    resolutionHeight: dbConfig.resolution_height || null,
    font: dbConfig.font || null,
    fontCustom: dbConfig.font_custom || null,
    canvas: dbConfig.canvas || null,
    audioContext: dbConfig.audio_context || null,
    mediaDevices: dbConfig.media_devices || null,
    clientRects: dbConfig.client_rects || null,
    speechVoices: dbConfig.speech_voices || null,
    cpuCores: dbConfig.cpu_cores || null,
    cpuCoresCustom: dbConfig.cpu_cores_custom || null,
    memory: dbConfig.memory || null,
    memoryCustom: dbConfig.memory_custom || null,
    doNotTrack: dbConfig.do_not_track === 'true',
    screen: dbConfig.screen || null,
    battery: dbConfig.battery || null,
    portScanProtection: dbConfig.port_scan_protection === 'true',
    portScanProtectionCustom: dbConfig.port_Scan_Protection_Custom || null,
    geolocationLatitude: dbConfig.geolocation_latitude || '',
    geolocationLongitude: dbConfig.geolocation_longitude || '',
    geolocationAccuracy: dbConfig.geolocation_accuracy || '1000',
    canvasCustom: dbConfig.canvas_custom || null,
    audioContextCustom: dbConfig.audio_context_custom || null,
    mediaDevicesCustom: dbConfig.media_devices_custom || null,
    clientRectsCustom: dbConfig.client_rects_custom || null,
    speechVoicesCustom: dbConfig.speech_voices_custom || null,
    webglImageCustom: dbConfig.webgl_image_custom || null,
    webgpuCustom: dbConfig.webgpu_custom || null,
    timezoneCustom: dbConfig.timezone_custom || null,
    bluetoothCustom: dbConfig.bluetooth_custom || null
  };
  // 缓存当前已读取的代理配置，网络异常页触发“网络恢复重试”时无需销毁会话即可重新应用。by 20260715
  view.webContents.__chat365AppliedProxyConfig = config;
  /*
    1. 不显示设置ua，whatsapp会提醒【版本太低】
    2. 设置ua（不管有没有含worker），google会提醒【浏览器不安全】
    3. 设置高级ua(worker)，tiktok【登录有异常】，提示：webapp-desktop.ffd98fe6.js:1 Login: account-api error: [7] 访问太频繁。
  */
  if (isGooglePlatformUrl(platformUrl)) {// google 校验非常严格，会提醒浏览器不安全，因此不设置 UA
    Log.info('[UA] Google 平台，跳过 UA 修改:', cardId, platformUrl);
  } else if (true) {// 常规修改 UA（不含 worker preload）
    const minimalUa = mountMinimalSessionUserAgent(view.webContents, dbConfig);
    Log.info('[UA] 最小配置（真实 Chromium）:', cardId, platformUrl, minimalUa);
  } else {
    const { ua: resolvedUserAgent, source: uaSource, locale } = applySessionUserAgent(
      view.webContents,
      dbConfig,
      cardId
    );
    Log.info(
      uaSource === 'db' ? '[UA] 使用 DB 配置:' : '[UA] 使用缺省配置:',
      cardId,
      platformUrl,
      resolvedUserAgent,
      `[语言] ${locale.preset || locale.acceptLanguages}`
    );

    const pageScript = buildSessionPageScript(
      resolvedUserAgent,
      config.fingerprintSwitch ? FingerprintProfile.generateInjectionScript(config) : '',
      locale
    );
    bindSessionPageScripts(view, pageScript, Log, config.fingerprintSwitch ? 'UA/指纹' : 'UA');
    if (config.fingerprintSwitch) {
      Log.info('会话指纹保护已启用');
    }
  }
  await applySessionProxyConfig(view.webContents, config, Log);

  if (config.cookie) {
    let platformUrl = '';
    try {
      const card = await app.sdb.selectOne('cards', { card_id: cardId });
      if (card && card.platform) {
        platformUrl = getPlatformUrl(app.platforms || [], card.platform) || '';
      }
    } catch (_) {}
    await setCookies(view.webContents, config.cookie, platformUrl, Log);
    Log.info('Cookies 已设置');
  }

  // 仅移除端口扫描保护自己的 did-finish-load 监听，避免误删网络错误页等其他监听
  if (view.webContents.__chat365PortScanProtectionHandler) {
    view.webContents.removeListener('did-finish-load', view.webContents.__chat365PortScanProtectionHandler);
    view.webContents.__chat365PortScanProtectionHandler = null;
  }

  if (config.portScanProtection) {
    const PortScanProtection = require('../../utils/PortScanProtection');
    const protectionScript = PortScanProtection.generatePortScanProtectionScript(true, []);
    const portScanHandler = () => {
      view.webContents.executeJavaScript(protectionScript)
        .then(() => Log.info('端口扫描保护脚本已注入'))
        .catch((err) => Log.error('注入端口扫描保护脚本失败:', err));
    };
    // 保存 handler 引用，后续配置变更时可精确 removeListener
    view.webContents.__chat365PortScanProtectionHandler = portScanHandler;
    view.webContents.on('did-finish-load', portScanHandler);
    Log.info('端口扫描保护已启用');
  }
}

function destroyView(cardId, { app, Log }) {
  try {
    const view = app.viewsMap.get(cardId);
    if (!view) {
      // 刷新/删除前清理：视图可能尚未创建（用户未切到过该会话）
      return;
    }
    if (view.webContents.isDestroyed()) {
      // 加载失败等路径可能已销毁 webContents，仅清理 viewsMap 残留
      loadingWave_onSessionDestroyed(cardId);
      app.viewsMap.delete(cardId);
      return;
    }
    if (app.__chat365_activeViewId === view.webContents.id) {
      app.__chat365_activeViewId = null;
    }
    view.setVisible(false);
    const mainWindow = resolveMainWindow();
    if (mainWindow) {
      loadingWave_onSessionDestroyed(cardId);
      view.webContents.destroy();
      mainWindow.contentView.removeChildView(view);
      app.viewsMap.delete(cardId);
    }
  } catch (error) {
    Log.error(`销毁 WebContentsView 时出错: ${error.message}`);
  }
}

async function openFingerprintDetectWindow(args, { app, Log }) {
  Log.info('[Service] detectFingerprint starting for cardId:', args.cardId, 'URL:', args.url);
  const { cardId, url } = args;
  const dbConfig = await app.sdb.selectOne('card_config', { card_id: cardId });
  if (!dbConfig) {
    return { status: false, message: '未找到配置信息' };
  }

  const config = FingerprintProfile.mapConfig(dbConfig);
  const injectionScript = FingerprintProfile.generateInjectionScript({ ...config, fingerprintSwitch: true });

  const detectWin = new BrowserWindow({
    width: 1200,
    height: 800,
    title: '指纹检测 - Chat365',
    webPreferences: {
      partition: `persist:detect_${cardId}_${Date.now()}`,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });

  const { ua: resolvedUserAgent, locale } = applySessionUserAgent(detectWin.webContents, dbConfig, cardId);

  if (config.proxyStatus === 'true' && config.proxyType && config.host && config.port) {
    await applyProxySettings(detectWin.webContents, config, Log);
  }

  const pageScript = buildSessionPageScript(resolvedUserAgent, injectionScript, locale);
  if (pageScript) {
    detectWin.webContents.on('dom-ready', () => {
      detectWin.webContents.executeJavaScript(pageScript).catch((err) => {
        Log.error('指纹检测窗口脚本注入失败:', err);
      });
    });
  }

  detectWin.loadURL(url || 'https://amiunique.org/fingerprint');
  detectWin.show();

  return { status: true, message: '检测窗口已打开' };
}

module.exports = {
  resizeView,
  applyProxySettings,
  addListener,
  syncSessionViewDisplay,
  createWebView,
  resolvePreloadPath,
  generateRandomDesktopUA,
  loadConfig,
  setCookies,
  destroyView,
  openFingerprintDetectWindow,
};
