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
  ensureCleanAppUserAgentFallback,
} = require('../../utils/userAgentWorkerPreload');
const { bindSessionWindowOpenHandler } = require('./session-window-open');
const { bindSessionWindowOpenHandlerX } = require('./session-window-open-x');
const { enqueueSessionNetworkLog } = require('../../utils/network-error-log');
const { isXPlatform, isXLoggedIn, bindXSessionHardening, refreshXSessionUserAgent } = require('../../utils/xSessionHardening');
const { buildChromeCompatibleUserAgent } = require('../../utils/userAgentClientHints');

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

// 会话销毁或刷新时结束专属 gost，避免启用代理的会话留下 tunnel.exe 孤儿进程。by 20260715
function stopWebContentsGostProxy(webContents) {
  if (!webContents || !webContents._twoLevelProxyCtx) return;
  gost_stopGostProxyChain(webContents._twoLevelProxyCtx);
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
    webContents.__chat365AppliedProxyRuntime = {
      routeMode: 'system',
      systemProxyNodeUrl: '',
      gostLocalUrl: '',
      appliedProxyRules: 'system',
      appliedAt: new Date().toISOString(),
    };
    return;
  }

  // 每次重新应用代理都先清理旧认证监听，后面按最新账号密码重新绑定。by 20260713
  clearProxyAuthHandler(webContents);

  const proxyType = String(config.proxyType || '').toLowerCase();
  // NO PROXY 不依赖主机和端口，必须在必填项校验前处理。by 20260715
  if (proxyType === 'noproxy') {
    if (webContents._twoLevelProxyCtx) {
      gost_stopGostProxyChain(webContents._twoLevelProxyCtx);
    }
    Log.info('配置代理：direct://');
    webContents.__chat365AppliedProxyRuntime = {
      routeMode: 'direct',
      systemProxyNodeUrl: '',
      gostLocalUrl: '',
      appliedProxyRules: 'direct://',
      appliedAt: new Date().toISOString(),
    };
    await setSessionProxy(webContents, { proxyRules: 'direct://' }, Log, '代理设置为: direct://');
    return;
  }

  const requiredFields = ['proxyType', 'host', 'port'];
  for (const field of requiredFields) {
    if (!config[field] || String(config[field]).trim() === '') {
      Log.warn(`代理配置缺失或无效: ${field} 是必须的`);
      if (webContents._twoLevelProxyCtx) {
        gost_stopGostProxyChain(webContents._twoLevelProxyCtx);
      }
      // 配置无效时清空代理并刷新连接，避免残留旧代理继续生效。by 20260713
      await setSessionProxy(webContents, { proxyRules: '' }, Log, '代理设置已删除');
      return;
    }
  }

  if (!['http', 'https', 'socks4', 'socks5', 'socks5h'].includes(proxyType)) {
    throw new Error(`不支持的会话代理协议: ${config.proxyType}`);
  }

  // 只要会话启用代理，统一经本地 gost 转发；有系统代理时自动形成「系统代理 -> 会话代理」。by 20260715
  const probeUrl = 'https://ipapi.co/json/'; // 仅用于选择 Windows 系统代理的 https 节点，不发起网络请求。
  const systemProxyNodeUrl = await gost_getSystemProxyForUrl(probeUrl).catch(() => null);
  const customProxyNodeUrl = gost_buildProxyNodeUrl({
    proxyType,
    host: config.host,
    port: config.port,
    username: config.username,
    password: config.password,
  });
  if (!customProxyNodeUrl) {
    throw new Error('会话代理配置无效，无法构建 gost 上游节点');
  }

  // 网络恢复时系统代理可能已切换；关闭旧 gost 后重建，避免复用旧链路。by 20260715
  if (webContents._twoLevelProxyCtx) {
    gost_stopGostProxyChain(webContents._twoLevelProxyCtx);
  }
  webContents._twoLevelProxyCtx = webContents._twoLevelProxyCtx || {};

  try {
    const localProxyUrl = await gost_ensureGostProxyChain(
      webContents._twoLevelProxyCtx,
      systemProxyNodeUrl,
      customProxyNodeUrl,
      20000
    );
    const appliedProxyRules = gost_toElectronProxyRulesFromUrl(localProxyUrl);
    if (!appliedProxyRules) {
      throw new Error('gost 本地代理地址无效');
    }
    Log.info(
      systemProxyNodeUrl
        ? `会话代理已启用 gost 二级链路: 系统代理 -> 会话代理 (${appliedProxyRules})`
        : `会话代理已启用 gost 链路: 会话代理 (${appliedProxyRules})`
    );
    webContents.__chat365AppliedProxyRuntime = {
      routeMode: systemProxyNodeUrl ? 'gost:system->session' : 'gost:session',
      systemProxyNodeUrl: String(systemProxyNodeUrl || ''),
      gostLocalUrl: String(localProxyUrl || ''),
      appliedProxyRules,
      appliedAt: new Date().toISOString(),
    };
    await setSessionProxy(webContents, { proxyRules: appliedProxyRules }, Log, `代理设置为 gost: ${appliedProxyRules}`);
  } catch (error) {
    // 启用会话代理时不允许回退为 Electron 直连/一级代理，确保流量始终遵循会话代理设置。by 20260715
    gost_stopGostProxyChain(webContents._twoLevelProxyCtx);
    throw new Error(`启动会话 gost 代理失败: ${error.message}`);
  }
}//end applyProxySettings

async function applySessionProxyConfig(webContents, config, Log, logLabel = '') {
  const label = logLabel ? `${logLabel} ` : '';
  const proxyType = String(config?.proxyType || '').toLowerCase();
  const hasEnabledProxy = config?.proxyStatus === 'true' &&
    (proxyType === 'noproxy' || (proxyType && config.host && config.port));
  if (hasEnabledProxy) {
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
  // X：开发态也不自动开 DevTools（CDP 附着是强自动化信号，易触发登录限流）
  const platformName = String(view.__chat365_platform || '').trim();
  if (!isPackaged && !isXPlatform(platformName)) {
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
  const showNetworkErrorPage = (failedUrl = '', logOptions = {}) => {//当发生网络错误或 webContents 导航到 chrome-error:// 页面时，此函数会被调用，以加载一个自定义的错误页面
    if (wc.isDestroyed()) return;
    enqueueSessionNetworkLog({
      code: 'SHOW_NETWORK_ERROR_PAGE',
      content: '会话进入网络异常页',
      webContents: wc,
      view,
      cardId,
      failedUrl,
      event: 'show_network_error_page',
      errorCode: logOptions.errorCode,
      errorDescription: logOptions.errorDescription,
      extra: logOptions.extra,
    });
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
        enqueueSessionNetworkLog({
          code: 'NETWORK_RECOVERY_RETRY_FAILED',
          content: error && error.message ? error.message : String(error),
          webContents: wc,
          view,
          cardId,
          failedUrl: targetUrl,
          event: 'network_recovery_retry_failed',
        });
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
    enqueueSessionNetworkLog({
      code: `MAIN_FRAME_FAIL_${String(errorCode)}`,
      content: String(errorDescription || 'did-fail-load'),
      webContents: wc,
      view,
      cardId,
      errorCode,
      errorDescription,
      failedUrl: validatedURL,
      event: 'did-fail-load',
    });
    const validated = String(validatedURL || '');
    if (validated.startsWith('data:text/html')) return;
    // 已在正常 http(s) 页面上（含加载到一半仍停留该 URL）：勿用错误页覆盖
    const currentUrl = String(wc.getURL() || '');
    // 只有确实保留了“另一个稳定可用页面”时才跳过错误页覆盖
    const hasRetainedUsablePage = isUsableSessionPageUrl(currentUrl) && currentUrl !== validated && wc.__chat365HasStablePage;
    if (hasRetainedUsablePage) return;
    const failedUrl = validated.startsWith('chrome-error://') ? '' : validatedURL;
    showNetworkErrorPage(failedUrl, { errorCode, errorDescription });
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
      // X：关闭 DevTools，避免 CDP 附着被 Castle.io 识别为自动化环境
      devTools: !isXPlatform(safePlatform),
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
  // 创建即刻挂原生兼容 UA（去 Electron/、留 Chat365），避免首屏请求仍带 Electron/
  try {
    const bootUa = ensureCleanAppUserAgentFallback('');
    if (view.webContents?.session) {
      view.webContents.session.setUserAgent(bootUa);
    }
    view.webContents.setUserAgent(bootUa);
  } catch (error) {
    Log.warn('[UA] createWebView boot UA failed:', error?.message || error);
  }
  // 非 destroyView 路径导致 WebContents 销毁时，同样释放该会话的 gost 子进程。by 20260715
  const sessionWebContents = view.webContents;
  sessionWebContents.once('destroyed', () => stopWebContentsGostProxy(sessionWebContents));
  bindSessionNetworkErrorPage(view, safeCardId);//处理可能导致空白页面的网络错误的核心区域
  if (isXPlatform(safePlatform)) {
    bindSessionWindowOpenHandlerX(view, { Log });
    bindXSessionHardening(view.webContents, { Log });
  } else {
    bindSessionWindowOpenHandler(view, { Log });
  }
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
    1. WhatsApp：UA 不能含 Chat365/x.x（会被当成浏览器版本 2.x → 提示需 Chrome 100+），用纯 Chrome + 内核版本
    2. Google：UA 需保留 Chat365/x.x 应用标识，否则易提示「浏览器不安全」
    3. 设置高级 ua(worker)，tiktok【登录有异常】…
  */
  const preferAppToken = isGooglePlatformUrl(platformUrl);
  // X：强制用内嵌 Chromium 版本的纯 Chrome UA，避免 DB 里旧版 Chrome/100–130 与 Client Hints 不一致
  const platformName = String(view.__chat365_platform || '').trim();
  const xSession = isXPlatform(platformName);
  const uaDbConfig = xSession
    ? {
        ...dbConfig,
        user_agent: buildChromeCompatibleUserAgent({
          rawUa: String(dbConfig.user_agent || '').trim() || undefined,
          osHint: String(dbConfig.os || '').trim(),
        }),
      }
    : dbConfig;
  const minimalUa = mountMinimalSessionUserAgent(view.webContents, uaDbConfig, cardId, { preferAppToken });
  Log.info(
    preferAppToken ? '[UA] Google 平台（含 Chat365）:' : '[UA] 纯 Chrome（内核版本）:',
    cardId,
    platformUrl,
    minimalUa
  );
  if (xSession) {
    bindXSessionHardening(view.webContents, { Log, userAgent: minimalUa });
    refreshXSessionUserAgent(view.webContents, minimalUa, Log);
  }
  const proxyApplied = await applySessionProxyConfig(view.webContents, config, Log);
  // X 且未配置会话代理：不要跟系统 HTTP 代理(如 127.0.0.1:7890)。
  // Clash「虚拟网卡/TUN」下系统 Chrome 是直连被 TUN 接管；Electron 若走 system 代理会变成
  // App→7890→Clash，TLS/链路指纹与 Chrome 不同，易被 Cloudflare/X 限流。
  if (xSession && !proxyApplied) {
    clearProxyAuthHandler(view.webContents);
    stopWebContentsGostProxy(view.webContents);
    await setSessionProxy(
      view.webContents,
      { mode: 'direct' },
      Log,
      '[X] 代理=direct（对齐系统 Chrome + TUN/虚拟网卡）'
    );
    view.webContents.__chat365AppliedProxyRuntime = {
      routeMode: 'direct',
      systemProxyNodeUrl: '',
      gostLocalUrl: '',
      appliedProxyRules: 'direct://',
      appliedAt: new Date().toISOString(),
      reason: 'x-tun-align',
    };
  }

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
    const portScanHandler = async () => {
      // X：登录前不注入端口扫描脚本，避免登录页出现额外自动化痕迹
      if (xSession) {
        const loggedIn = await isXLoggedIn(view.webContents);
        if (!loggedIn) return;
      }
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
      stopWebContentsGostProxy(view.webContents);
      loadingWave_onSessionDestroyed(cardId);
      app.viewsMap.delete(cardId);
      return;
    }
    if (app.__chat365_activeViewId === view.webContents.id) {
      app.__chat365_activeViewId = null;
    }
    view.setVisible(false);
    stopWebContentsGostProxy(view.webContents);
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
  // 指纹检测窗启用会话代理时同样会启动 gost，窗口销毁后必须回收该子进程。by 20260716
  const detectWebContents = detectWin.webContents;
  detectWebContents.once('destroyed', () => stopWebContentsGostProxy(detectWebContents));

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
