'use strict';
const ChromeExtensionService = require('../system/chrome-extension');
const { loadNetworkErrorPage } = require('./network-error-page');
const { syncSessionViewDisplay } = require('./view-manager');
const {
  setUserSessionIntent,
  clearUserSessionIntentIfMatch,
  isIntentCardId: isUserIntentCard,
} = require('./user-session-intent');
const { loadingWave_setSessionLoadingWave } = require('./ui-overlay-loading-wave');
const { resolveMainWindow } = require('../../lib/main-window');
const {
  isSystemChromeLoginEnabled,
  ensureSystemChromeLogin,
} = require('./system-chrome-login');

const LINE_EXTENSION_ID = 'ophjlpahpchlmihnnnihgmmeilfjmjjc';
const LINE_EXTENSION_HOME_URL = 'chrome-extension://ophjlpahpchlmihnnnihgmmeilfjmjjc/index.html';
const LINE_MANAGER_HOME_URL = 'https://manager.line.biz/';
const chromeExtensionService = new ChromeExtensionService({});

// =============================================================================
// 系统 Chrome 登录桥接（默认仅 X，见 config.systemChromeLogin.platforms）
// 其它平台不进入以下逻辑；业务细节在 system-chrome-login.js。
// =============================================================================

function isSystemChromeWaitingPage(url) {
  return String(url || '').startsWith('data:text/html');
}

/**
 * 统一入口：平台未启用 / 视图无效时直接 skip。
 */
async function ensureSystemChromeLoginForView(view, {
  cardId,
  platform,
  platformUrl,
  Log,
  forceRestart = false,
} = {}) {
  const platformKey = String(platform || view?.__chat365_platform || '').trim();
  if (!isSystemChromeLoginEnabled(platformKey)) {
    return { ok: true, skipped: true, reason: 'platform-disabled' };
  }
  if (!view || view.webContents.isDestroyed()) {
    return { ok: false, message: '无效的会话视图' };
  }
  return ensureSystemChromeLogin(view, {
    cardId: cardId || view.__chat365_cardId,
    platform: platformKey,
    platformUrl,
    Log,
    forceRestart: !!forceRestart,
  });
}

/**
 * safeLoadSessionUrl 前置门闩：无登录态则弹系统 Chrome 并回写 Cookie。
 * @returns {{ ok: true } | { ok: false, message: string, errorPageShown: false, chromeClosed?: boolean, cancelled?: boolean }}
 */
async function gateSystemChromeLoginBeforeLoad(view, url, {
  cardId,
  Log,
  forceChromeLoginRestart = false,
} = {}) {
  const result = await ensureSystemChromeLoginForView(view, {
    cardId,
    platform: view?.__chat365_platform,
    platformUrl: url,
    Log,
    forceRestart: forceChromeLoginRestart,
  });
  if (result.ok) return { ok: true, skipped: !!result.skipped };
  return {
    ok: false,
    message: result.message || '系统 Chrome 登录失败',
    errorPageShown: false,
    chromeClosed: !!result.chromeClosed,
    cancelled: !!result.cancelled,
  };
}

/**
 * selectCard 已有视图：先展示，再按需补登；决定是否需要随后 loadURL。
 * @returns {{ needReload: boolean, earlyReturn?: object }}
 */
async function prepareExistingViewSystemChromeLogin({
  app,
  currentView,
  cardId,
  platformKey,
  platformUrl,
  currentToken,
  canDisplaySessionView,
  needReload,
  Log,
}) {
  if (!isSystemChromeLoginEnabled(platformKey)) {
    return { needReload };
  }

  // 先展示会话区，避免登录等待期间界面空白
  if (canDisplaySessionView) {
    syncSessionViewDisplay(app, cardId);
  }

  const chromeLogin = await ensureSystemChromeLoginForView(currentView, {
    cardId,
    platform: platformKey,
    platformUrl,
    Log,
  });

  if (isStaleSessionToken(app, currentToken)) {
    return {
      needReload,
      earlyReturn: staleResult(app, Log, '忽略过期切换请求（系统 Chrome 登录后）', currentToken),
    };
  }

  if (!chromeLogin.ok) {
    if (canDisplaySessionView) syncSessionViewDisplay(app, cardId);
    if (chromeLogin.cancelled) {
      return {
        needReload,
        earlyReturn: { status: true, message: chromeLogin.message || '已切换会话' },
      };
    }
    return {
      needReload,
      earlyReturn: { status: false, message: chromeLogin.message || '系统 Chrome 登录失败' },
    };
  }

  return {
    needReload: !chromeLogin.skipped ? true : needReload,
  };
}

function buildRefreshLoadHelpers({ cardId, destroyView, Log }) {
  // 刷新：强制重启系统 Chrome 登录（用户关掉登录窗后应能再次弹出）
  return { cardId, destroyView, Log, forceChromeLoginRestart: true };
}

// =============================================================================

// allowSessionViewDisplay：解决会话页面会挡住设置页面的问题。
// selectSessionToken：解决会话新旧交叉叠加。
function bumpSessionToken(app) {
  app.selectSessionToken = (app.selectSessionToken || 0) + 1;
  return app.selectSessionToken;
}

function isStaleSessionToken(app, token) {
  return token !== app.selectSessionToken;
}

function staleResult(app, Log, reason, requestToken) {
  if (Log) {
    if (requestToken !== undefined) {
      Log.info(reason || '忽略过期切换请求', requestToken, app && app.selectSessionToken);
    } else {
      Log.info(reason || '忽略过期切换请求', app && app.selectSessionToken);
    }
  }
  return { status: true, message: '忽略过期切换请求' };
}

function isLineExtensionUrl(url) {
  try {
    const u = new URL(String(url || ''));
    return u.protocol === 'chrome-extension:' && u.hostname === LINE_EXTENSION_ID;
  } catch (_) {
    return false;
  }
}

async function loadUrlAfterExtensionsReady(view, url) {
  if (isLineExtensionUrl(url) && view?.webContents?.session) {
    if (!view.__chat365_extensionsReady) {
      const cardId = String(view.__chat365_cardId || '').trim();
      view.__chat365_extensionsReady = chromeExtensionService.loadAll(
        view.webContents.session,
        cardId ? `persist:${cardId}` : 'session-webview'
      );
    }
    await view.__chat365_extensionsReady;
  }
  return view.webContents.loadURL(url);
}

// 判断 URL 是否为加载失败页（chrome-error、about:blank 等）新增by 20260610
function isBrokenPageUrl(url) {
  const u = String(url || '').trim();
  return !u || u.startsWith('chrome-error://') || u === 'about:blank';
}

// 一键启动时跳过当前展示/选中的会话，避免 destroy + setVisible(false) 打断正在加载的会话
function shouldSkipInitForActiveDisplay(app, cardId, cardInfo) {
  if (isUserIntentCard(app, cardId)) return true;
  if (String(cardInfo?.active_status) === 'true') return true;
  const view = app.viewsMap.get(cardId);
  if (view?.webContents && !view.webContents.isDestroyed()) {
    if (app.__chat365_activeViewId === view.webContents.id) return true;
  }
  return false;
}

function hideViewUnlessUserIntent(app, view, cardId) {
  if (!view || view.webContents.isDestroyed()) return;
  if (isUserIntentCard(app, cardId)) return;
  view.setVisible(false);
}

// 判断 URL 是否为可用的 http/https 正常页面地址 新增by 20260610
function isNavigableHttpUrl(url) {
  const u = String(url || '').trim();
  return /^https?:\/\//i.test(u) && !isBrokenPageUrl(u);
}

// 等待 webContents 加载完成并落到稳定可用的页面 URL 新增by 20260610
async function waitForStablePageUrl(webContents, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!webContents || webContents.isDestroyed()) {
      return '';
    }
    const currentUrl = webContents.getURL();
    if (isNavigableHttpUrl(currentUrl) && !webContents.isLoading()) {
      return currentUrl;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!webContents || webContents.isDestroyed()) {
    return '';
  }
  const finalUrl = webContents.getURL();
  return isNavigableHttpUrl(finalUrl) ? finalUrl : '';
}

// 日志里缩短 loadURL 错误中的超长 URL（如 data:text/html 错误页）新增by 20260616
function shortenLogUrl(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  if (u.startsWith('data:text/html')) return 'data:text/html,(网络错误页)';
  if (u.startsWith('chrome-error://')) return u.split('?')[0] || u;
  if (u.length > 120) return `${u.slice(0, 120)}...`;
  return u;
}

function formatLoadUrlErrorForLog(error) {
  if (!error) return '(unknown)';
  const code = error.code || error.errno || '';
  const failedUrl = shortenLogUrl(error.url);
  let message = String(error.message || '');
  if (error.url) {
    message = message.split(String(error.url)).join(failedUrl);
  }
  message = message.replace(/data:text\/html[^'"]*/g, 'data:text/html,(网络错误页)');
  if (message.length > 160) {
    message = `${message.slice(0, 160)}...`;
  }
  const parts = [];
  if (code) parts.push(`code=${code}`);
  if (failedUrl) parts.push(`failedUrl=${failedUrl}`);
  if (message) parts.push(`message=${message}`);
  return parts.join(' ');
}

// 将 loadURL 网络错误码转为前端可展示的中文提示 新增by 20260610
function formatLoadUrlErrorMessage(error) {
  const code = error && (error.code || error.errno);
  if (code === 'ERR_CONNECTION_CLOSED' || code === -100) {
    return '网络不稳定，请检查网络或代理设置';//'连接被关闭，请检查网络是否稳定，或代理是否可用';
  }
  if (code === 'ERR_PROXY_CONNECTION_FAILED') {
    return '连接失败，请检查网络或代理设置';//'代理连接失败，请检查会话代理配置';
  }
  if (code === 'ERR_TIMED_OUT' || code === 'ERR_CONNECTION_TIMED_OUT') {
    return '连接超时，请检查网络后重试';//'连接超时，请检查网络后重试';
  }
  if (code === 'ERR_NAME_NOT_RESOLVED') {
    return '域名解析失败，请检查网络或 DNS 设置';
  }
  const detail = error && (error.message || String(code || ''));
  //return detail ? `页面加载失败，请检查网络或代理设置\n${detail}` : '页面加载失败，请检查网络或代理设置后重试';
  return detail ? `页面加载失败，请检查网络或代理设置` : '页面加载失败，请检查网络或代理设置后重试';
}

function shouldForceNetworkErrorPage(error) {
  // 明确的网络/代理失败码：直接强制展示网络异常页，避免落到 chrome-error 空白
  const code = String(error && (error.code || error.errno) || '').trim();
  return code === 'ERR_TUNNEL_CONNECTION_FAILED' ||
    code === 'ERR_PROXY_CONNECTION_FAILED' ||
    code === 'ERR_TIMED_OUT' ||
    code === 'ERR_CONNECTION_TIMED_OUT' ||
    code === 'ERR_CONNECTION_CLOSED' ||
    code === 'ERR_NAME_NOT_RESOLVED' ||
    code === '-111' ||
    code === '-100';
}

// ERR_ABORTED 时检查重定向后页面是否已成功加载 新增by 20260610
async function tryRecoverLoadAfterAbort(view, { Log, requestedUrl }) {
  const stableUrl = await waitForStablePageUrl(view.webContents);
  if (!stableUrl) {
    return null;
  }
  if (Log) {
    Log.info(`loadURL 返回 ERR_ABORTED，但页面已落到 ${stableUrl}（请求 ${requestedUrl}），视为加载成功`);
  }
  return stableUrl;
}

// 安全加载会话 URL：失败时销毁坏视图并返回可读错误信息 新增by 20260610
async function safeLoadSessionUrl(view, url, { cardId, destroyView, Log, homeUrl, forceChromeLoginRestart }) {
  const previousUrl = view && !view.webContents.isDestroyed() ? view.webContents.getURL() : '';
  const hadUsablePageBefore = isNavigableHttpUrl(previousUrl);
  const failMessageFrom = (error) => formatLoadUrlErrorMessage(error);
  const sessionHomeUrl = String(homeUrl || url || '');
  if (view && !view.webContents.isDestroyed()) {
    view.__chat365_platform_url = sessionHomeUrl;
    view.webContents.__chat365HasStablePage = false; // 每次 loadURL 前清理稳定标记，避免复用旧状态影响错误页判断
  }

  // 配置启用的平台（默认仅 X）：无登录态时先走系统 Chrome 登录门闩
  const chromeGate = await gateSystemChromeLoginBeforeLoad(view, url, {
    cardId: cardId || view?.__chat365_cardId,
    Log,
    forceChromeLoginRestart,
  });
  if (!chromeGate.ok) {
    return chromeGate;
  }

  try {
    await loadUrlAfterExtensionsReady(view, url);
  } catch (error) {
    const code = error && (error.code || error.errno);
    const forceNetworkErrorPage = shouldForceNetworkErrorPage(error); // 命中明确网络错误时，不走“保留旧页”逻辑
    if ((code === 'ERR_ABORTED' || code === -3) && !view.webContents.isDestroyed()) {
      const recoveredUrl = await tryRecoverLoadAfterAbort(view, { Log, requestedUrl: url });
      if (recoveredUrl) {
        return { ok: true, url: recoveredUrl };
      }
    }
    if (Log) {
      Log.error(`会话页面加载失败#1 cardId=${cardId} url=${url}: ${formatLoadUrlErrorForLog(error)}`);
    }
    // 加载失败时优先保留已有正常页面；如果已落到 chrome-error，先尝试后退恢复旧页。
    let shouldDestroyView = true;
    if (!view.webContents.isDestroyed()) {
      const currentUrl = view.webContents.getURL();
      let restoredOldPage = false;
      if (hadUsablePageBefore && isBrokenPageUrl(currentUrl) && view.webContents.canGoBack()) {
        view.webContents.goBack();
        restoredOldPage = Boolean(await waitForStablePageUrl(view.webContents, 1500));
        if (restoredOldPage && Log) {
          Log.info(`会话加载失败，已从错误页恢复旧视图 cardId=${cardId} previousUrl=${previousUrl}`);
        }
      }
      shouldDestroyView = forceNetworkErrorPage || (!restoredOldPage && (isBrokenPageUrl(view.webContents.getURL()) || !hadUsablePageBefore));
      if (!shouldDestroyView && Log) {
        Log.info(`会话加载失败但保留原视图 cardId=${cardId} currentUrl=${view.webContents.getURL()}`);
      }
    }
    let errorPageShown = false;
    if (shouldDestroyView && !view.webContents.isDestroyed()) {//destroyView(cardId);//之前设计是销毁webContentsView，现在统一显示！！
      // 原来：加载失败 → 销毁 WebContentsView=》destroyView(cardId);
      // 现在：加载失败 → 不直接销毁，改为在当前会话里加载统一的网络错误提示页
      await loadNetworkErrorPage(view.webContents, {
        retryUrl: url,
        backUrl: sessionHomeUrl,
        message: failMessageFrom(error),
      });
      errorPageShown = true;
    }
    return { ok: false, message: failMessageFrom(error), error, errorPageShown };
  }

  if (view.webContents.isDestroyed()) {
    return { ok: false, message: '页面加载失败，会话视图已销毁' };
  }
  let currentUrl = view.webContents.getURL();
  if (isBrokenPageUrl(currentUrl) && view.webContents.isLoading()) {
    currentUrl = await waitForStablePageUrl(view.webContents) || currentUrl;
  }
  if (isBrokenPageUrl(currentUrl)) {
    if (hadUsablePageBefore && !view.webContents.isDestroyed() && view.webContents.canGoBack()) {
      view.webContents.goBack();
      const restoredUrl = await waitForStablePageUrl(view.webContents, 1500);
      if (restoredUrl) {
        if (Log) {
          Log.info(`会话 loadURL 无效但已恢复上一页 cardId=${cardId} url=${restoredUrl}`);
        }
        return { ok: true, url: restoredUrl };
      }
    }
    if (hadUsablePageBefore && isNavigableHttpUrl(view.webContents.getURL())) {
      if (Log) {
        Log.info(`会话 loadURL 无效但当前页仍可用，保留原页面 cardId=${cardId}`);
      }
      return { ok: true, url: view.webContents.getURL() };
    }
    if (Log) {
      Log.error(`会话页面加载失败#2 cardId=${cardId} url=${url}: 落到无效地址 ${currentUrl}`);
    }
    let errorPageShown = false;
    if (!view.webContents.isDestroyed()) {
      await loadNetworkErrorPage(view.webContents, {
        retryUrl: url,
        backUrl: sessionHomeUrl,
        message: '页面加载失败，请检查网络或代理设置后重试',
      });
      errorPageShown = true;
    }
    return { ok: false, message: '页面加载失败，请检查网络或代理设置后重试', errorPageShown };
  }
  return { ok: true, url: currentUrl };
}//end loadUrlAfterExtensionsReady

async function findCardWithPlatformFallback(app, { cardId, platform, accountId }) {
  const query = { card_id: cardId, platform, account_id: accountId };
  let cardInfo = await app.sdb.selectOne('cards', query);

  if (!cardInfo) {
    const allCards = await app.sdb.select('cards', { card_id: cardId });
    const matchedCard = allCards.find((card) => card.platform.toLowerCase() === String(platform || '').toLowerCase());
    if (matchedCard) {
      cardInfo = matchedCard;
    }
  }

  if (
    cardInfo &&
    String(cardInfo.platform || platform || '').toLowerCase() === 'line' &&
    String(cardInfo.platform_url || '').trim() !== LINE_EXTENSION_HOME_URL
  ) {
    const oldUrl = String(cardInfo.platform_url || '').trim();
    if (!oldUrl || oldUrl === 'https://manager.line.biz' || oldUrl === LINE_MANAGER_HOME_URL) {
      cardInfo.platform_url = LINE_EXTENSION_HOME_URL;
      await app.sdb.update('cards', { platform_url: LINE_EXTENSION_HOME_URL }, { card_id: cardInfo.card_id, platform: cardInfo.platform });
    }
  }

  return cardInfo;
}

async function updateCardPlatformUrl(args, { app, Log }) {
  const { cardId, platform, accountId, platformUrl } = args;
  if (!cardId || !platform) {
    return { status: false, message: '参数不能为空' };
  }
  const url = String(platformUrl || '').trim();
  try {
    const conditions = { card_id: cardId, platform };
    if (accountId) conditions.account_id = accountId;
    const count = await app.sdb.update('cards', { platform_url: url }, conditions);
    if (count === 0) {
      const allCards = await app.sdb.select('cards', { card_id: cardId });
      const matched = allCards.find((c) => String(c.platform || '').toLowerCase() === String(platform).toLowerCase());
      if (!matched) return { status: false, message: '未找到会话' };
      await app.sdb.update('cards', { platform_url: url }, { card_id: cardId, platform: matched.platform });
    }
    const existingView = app.viewsMap.get(cardId);
    if (existingView) existingView.__chat365_platform_url = url;
    return { status: true, message: '网址已更新', platformUrl: url };
  } catch (error) {
    Log?.error?.('更新 platform_url 失败:', error);
    return { status: false, message: error.message || '更新网址失败' };
  }
}

async function addCard(args, { app, getPlatformUrl, defaultPlatforms, generateRandomDesktopUA, Log }) {
  const { cardId, platform, online, name, sessionId, accountId, platformUrl } = args;
  console.log('33333333', args)
  const customUrl = String(platformUrl || '').trim();
  const url = customUrl || getPlatformUrl(app.platforms || defaultPlatforms, platform);
  if (!url) {
    return { message: '未找到对应平台的URL', status: false };
  }

  const cardCache = await app.sdb.selectOne('cards', { card_id: cardId, account_id: accountId });
  if (cardCache) {
    return { status: false, message: '创建失败，已存在该窗口' };
  }

  const userAgent = /^x$/i.test(String(platform || '').trim())
    ? (() => {
        try {
          const { buildChromeCompatibleUserAgent } = require('../../utils/userAgentClientHints');
          return buildChromeCompatibleUserAgent({ osHint: 'Windows' });
        } catch (_) {
          return generateRandomDesktopUA();
        }
      })()
    : generateRandomDesktopUA();
  const existingCards = await app.sdb.select('cards', { platform, account_id: accountId });
  const maxSortOrder = existingCards.reduce((max, card) => {   
    const n = Number(card.sort_order) || 0;
    return n > max ? n : max;
  }, 0);
  await app.sdb.insert('cards', {
    card_id: cardId,
    platform,
    platform_url: url,
    active_status: 'false',
    online_status: online ? 'true' : 'false',
    show_badge: 'false',
    card_name: name || '',
    session_id: sessionId || '',
    account_id: accountId || '',
    sort_order: maxSortOrder + 1,
  });
  await app.sdb.insert('card_config', {
    card_id: cardId,
    user_agent: userAgent,
    browser: /^x$/i.test(String(platform || '').trim()) ? 'Chrome' : 'Chrome随机版本',
    os: 'Windows'
  });
  Log.info('新窗口创建成功');
  return { status: true, message: '创建成功' };
}

async function refreshCard(args, helpers) {
  const { app, createWebView, destroyView, loadConfig, Log } = helpers;
  const loadHelpers = buildRefreshLoadHelpers({ cardId: args.cardId, destroyView, Log });
  const { cardId } = args;
  const cardInfo = await findCardWithPlatformFallback(app, args);

  if (!cardInfo) {
    return { status: false, message: '找不到会话信息' };
  }

  try {
    Log.info('会话刷新：', cardId);
    destroyView(cardId);
    const view = createWebView(cardId, cardInfo.platform, cardInfo.platform_url);
    app.viewsMap.set(cardId, view);
    const id = view.webContents.id;
    await app.sdb.update('cards', { window_id: id }, { card_id: cardId });
    await loadConfig(cardId);
    const canDisplaySessionView = app.allowSessionViewDisplay !== false;
    const wasInitiallyActive = cardInfo.active_status === 'true'; 

    if (wasInitiallyActive && canDisplaySessionView) {
      syncSessionViewDisplay(app, cardId);
      loadingWave_setSessionLoadingWave(cardId, view, true, { resolveMainWindow });
    }
    const loadResult = await safeLoadSessionUrl(view, cardInfo.platform_url, loadHelpers);
    // 刷新较慢时用户可能已切到其他菜单：不能用开头的 cardInfo.active_status，必须用当前库里的激活状态，否则会 syncSessionViewDisplay(旧卡) 盖住新会话。
    const latest = await findCardWithPlatformFallback(app, args);
    if (!loadResult.ok) {
      if (wasInitiallyActive && canDisplaySessionView) syncSessionViewDisplay(app, cardId);
      return { status: false, message: loadResult.message };
    }
    if (latest && latest.active_status === 'true') {
      syncSessionViewDisplay(app, cardId);
    } else if (!isUserIntentCard(app, cardId)) {
      hideViewUnlessUserIntent(app, view, cardId);
      if (Log) {
        Log.info('刷新完成但会话已非当前选中，不抢占前台', cardId);
      }
    }
    return { status: true, message: '刷新成功' };
  } catch (error) {
    return { status: false, message: error.message };
  }
}

async function deleteCard(args, { app, destroyView, Log }) {
  const { platform, cardId, accountId } = args;

  try {
    let count = await app.sdb.delete('cards', { card_id: cardId, platform, account_id: accountId });
    if (count === 0) {
      const allCards = await app.sdb.select('cards', { card_id: cardId });
      const matchedCard = allCards.find((card) => card.platform.toLowerCase() === String(platform || '').toLowerCase());
      if (matchedCard) {
        count = await app.sdb.delete('cards', { card_id: cardId, platform: matchedCard.platform });
      }
    }

    await app.sdb.delete('card_config', { card_id: cardId });
    await app.sdb.delete('number_record', { card_id: cardId, platform });
    if (count > 0) {
      clearUserSessionIntentIfMatch(app, cardId, 'deleteCard');
      destroyView(cardId);
      return { status: true, message: '删除会话成功' };
    }

    return { status: false, message: '没有找到符合条件的会话' };
  } catch (error) {
    Log.error('删除数据时出错:', error);
    return { status: false, message: '删除会话时出错' };
  }
}
async function selectCard(args, { app, createWebView, destroyView, loadConfig, Log }) {
  const { cardId, platform, accountId } = args;
  Log.info('卡片切换：', args);
  // 20260420【解决会话新旧交叉叠加】使用单调递增令牌拦截过期切换请求，避免旧请求晚返回后反向覆盖最新视图。
  const currentToken = bumpSessionToken(app);
  // 2026041315: 读取“显示许可”快照，避免会话加载中用户已切到 Home 时仍被异步回调重新显示。
  const canDisplaySessionView = app.allowSessionViewDisplay !== false;//允许显示（含 undefined / true），包括「未设置 / 默认允许」，避免漏判
  
  const cardInfo = await findCardWithPlatformFallback(app, { cardId, platform, accountId });
  if (!cardInfo) {
    return { status: false, message: '没有找到该会话信息' };
  }
  const platformKey = cardInfo.platform;
  setUserSessionIntent(app, { platform: platformKey, cardId });

  // 20260420【解决会话新旧交叉叠加】selectOne 会 await，若期间用户已切到别的卡片，token 已变；必须在此之后立刻判断，否则下面会 hide 全部视图，把新会话也藏起来，表现为仍像「上一个会话」或空白。
  if (isStaleSessionToken(app, currentToken)) {
    return staleResult(app, Log, '忽略过期切换请求（selectOne 之后）', currentToken);
  }

  const currentView = app.viewsMap.get(cardId);

  if (currentView && !currentView.webContents.isDestroyed()) {//会话已存在
      const loadHelpers = { cardId, destroyView, Log };
      const currentUrl = currentView.webContents.getURL();
      let needReload = isBrokenPageUrl(currentUrl) || isSystemChromeWaitingPage(currentUrl);

      const chromePrep = await prepareExistingViewSystemChromeLogin({
        app,
        currentView,
        cardId,
        platformKey,
        platformUrl: cardInfo.platform_url,
        currentToken,
        canDisplaySessionView,
        needReload,
        Log,
      });
      if (chromePrep.earlyReturn) {
        return chromePrep.earlyReturn;
      }
      needReload = chromePrep.needReload;

      if (needReload) {
        await loadConfig(cardId);
        if (isStaleSessionToken(app, currentToken)) {
          return staleResult(app, Log, '忽略过期切换请求（错误页重载 loadConfig 后）', currentToken);
        }
        const loadResult = await safeLoadSessionUrl(currentView, cardInfo.platform_url, loadHelpers);
        if (!loadResult.ok) {
          if (canDisplaySessionView) syncSessionViewDisplay(app, cardId);
          return { status: false, message: loadResult.message };
        }
        if (isStaleSessionToken(app, currentToken)) {
          return staleResult(app, Log, '忽略过期切换请求（错误页重载后）', currentToken);
        }
      }
      if (canDisplaySessionView) {
        const targetDisplayed = syncSessionViewDisplay(app, cardId);
        Log.info(targetDisplayed
          ? `切换会话：cardId=${cardId} 已显示，隐藏其他会话`
          : `切换会话：cardId=${cardId} 未显示，隐藏其他并显示目标`);
      } else {
        currentView.setVisible(false);
      }
      await app.sdb.update('cards', { active_status: 'false' }, { platform: platformKey });
      await app.sdb.update('cards', { active_status: 'true', show_badge: 'false' }, { card_id: cardId, platform: platformKey });
      if (isStaleSessionToken(app, currentToken)) {
        return staleResult(app, Log, '忽略过期切换请求（已有视图 DB 更新后）', currentToken);
      }
      return { status: true, message: canDisplaySessionView ? '切换会话成功' : '切换会话成功（当前页面不展示）' };
  }else{// 新会话
      Log.info('创建新会话：', cardId);
      const view = createWebView(cardId, platformKey, cardInfo.platform_url);
      app.viewsMap.set(cardId, view);
      const id = view.webContents.id;
      await app.sdb.update('cards', { active_status: 'false' }, { platform: platformKey });
      await app.sdb.update('cards', { window_id: id, active_status: 'true' }, { card_id: cardId, platform: platformKey });
      if (isStaleSessionToken(app, currentToken)) {
        hideViewUnlessUserIntent(app, view, cardId);
        return staleResult(app, Log, '忽略过期切换请求（新建视图 DB 后）', currentToken);
      }
      await loadConfig(cardId);
      if (isStaleSessionToken(app, currentToken)) {
        hideViewUnlessUserIntent(app, view, cardId);
        return staleResult(app, Log, '忽略过期切换请求（loadConfig 后）', currentToken);
      }
      // 尽早展示会话区域，避免 loadURL 完成前长时间空白；顶部波浪条由 loadingWave 监听 did-start-loading 驱动
      if (canDisplaySessionView) {
        syncSessionViewDisplay(app, cardId);
        loadingWave_setSessionLoadingWave(cardId, view, true, { resolveMainWindow });
      }
      const loadResult = await safeLoadSessionUrl(view, cardInfo.platform_url, { cardId, destroyView, Log });
      if (!loadResult.ok) {
        // 系统 Chrome 登录等待页也要保持可见
        if (canDisplaySessionView && app.allowSessionViewDisplay !== false) {
          syncSessionViewDisplay(app, cardId);
        }
        return { status: false, message: loadResult.message };
      }
      if (isStaleSessionToken(app, currentToken)) {
        hideViewUnlessUserIntent(app, view, cardId);
        return staleResult(app, Log, '忽略过期切换请求（loadURL 后）', currentToken);
      }
      // 2026041315: 二次校验显示许可（加载完成后再判断一次），彻底拦截竞态导致的遮挡问题。
      if (!canDisplaySessionView || app.allowSessionViewDisplay === false) {
        view.setVisible(false);
        return { status: true, message: '加载新会话成功（当前页面不展示）' };
      }
      syncSessionViewDisplay(app, cardId);
      return { status: true, message: '加载新会话成功' };
  }
}//end selectCard

async function initCard(args, { app, createWebView, destroyView, loadConfig, Log }) {
  const { cardId, platform, accountId } = args;
  Log.info('初始化卡片会话：', args);

  const cardInfo = await app.sdb.selectOne('cards', { card_id: cardId, platform, account_id: accountId });
  if (!cardInfo) {
    return { status: false, message: '找不到该会话信息' };
  }

  if (shouldSkipInitForActiveDisplay(app, cardId, cardInfo)) {
    return { status: true, message: '当前展示会话跳过一键启动' };
  }

  const currentView = app.viewsMap.get(cardId);
  if (currentView && !currentView.webContents.isDestroyed()) {
    if (!isBrokenPageUrl(currentView.webContents.getURL())) {
      return { status: true, message: '启动会话成功' };
    }
    destroyView(cardId);
  }

  const view = createWebView(cardId, platform, cardInfo.platform_url);
  app.viewsMap.set(cardId, view);
  // 一键启动仅后台预热：不展示、不触发 loading 波浪挂载 contentView
  if (typeof view.setVisible === 'function') {
    view.setVisible(false);
  }
  const id = view.webContents.id;
  await app.sdb.update('cards', { window_id: id }, { card_id: cardId, platform });
  await loadConfig(cardId);
  const loadResult = await safeLoadSessionUrl(view, cardInfo.platform_url, { cardId, destroyView, Log });
  if (!loadResult.ok) {
    return { status: false, message: loadResult.message };
  }
  return { status: true, message: '启动会话成功' };
}

async function openCardWithUrl(args, { app, createWebView, destroyView, loadConfig, Log }) {
  Log.info(`[-----openCardWithUrl-----] 根据URL打开会话`, args);
  const { cardId, platform, accountId, url } = args; 
  const nowMs = () => Date.now();
  const cardInfo = await findCardWithPlatformFallback(app, { cardId, platform, accountId });
  if (!cardInfo) {
    return { status: false, message: '没有找到该会话信息' };
  }
  const canDisplaySessionView = app.allowSessionViewDisplay !== false;
  const platformKey = cardInfo.platform;
  const safeUrl = String(url || '').trim();
  const safeBackfillPlatformUrl = async () => {
    try {
      await app.sdb.update('cards', { platform_url: safeUrl }, { card_id: cardId, platform: platformKey });
      const existingView = app.viewsMap.get(cardId);
      if (existingView) existingView.__chat365_platform_url = safeUrl;
    } catch (error) {
      if (Log) Log.warn('回写 platform_url 失败:', error?.message || error);
    }
  };
  const currentView = app.viewsMap.get(cardId);
  if (currentView && !currentView.webContents.isDestroyed()) {//会话已存在
    safeBackfillPlatformUrl();
    const tLoadUrlStart = nowMs();
    if (canDisplaySessionView) {
      syncSessionViewDisplay(app, cardId);
    } else {
      currentView.setVisible(false);
    }
    const loadResult = await safeLoadSessionUrl(currentView, safeUrl, { cardId, destroyView, Log, homeUrl: safeUrl });
    Log.info(`[-----openCardWithUrl-----][reuse-view] loadURL: ${nowMs() - tLoadUrlStart}ms`);
    if (!loadResult.ok) {
      return { status: false, message: loadResult.message };
    }
    return {
      status: true,
      message: canDisplaySessionView ? '已打开指定 URL' : '已打开指定 URL（当前页面不展示）',
    };
  }
  const view = createWebView(cardId, platformKey, safeUrl);
  app.viewsMap.set(cardId, view);
  const id = view.webContents.id;
  await loadConfig(cardId);
  const tLoadUrlStart = nowMs();
  await Promise.all([
    app.sdb.update('cards', { active_status: 'false' }, { platform: platformKey }),
    app.sdb.update(
      'cards',
      { window_id: id, active_status: 'true', show_badge: 'false' },
      { card_id: cardId, platform: platformKey }
    ),
    safeBackfillPlatformUrl(),
  ]);
  const loadResult = await safeLoadSessionUrl(view, safeUrl, { cardId, destroyView, Log, homeUrl: safeUrl });
  Log.info(`[-----openCardWithUrl-----][new-view] loadURL: ${nowMs() - tLoadUrlStart}ms`);
  if (!loadResult.ok) {
    if (loadResult.errorPageShown && canDisplaySessionView && app.allowSessionViewDisplay !== false) {
      syncSessionViewDisplay(app, cardId);
    }
    return { status: false, message: loadResult.message };
  }
  if (!canDisplaySessionView || app.allowSessionViewDisplay === false) {
    view.setVisible(false);
    return { status: true, message: '加载成功（当前页面不展示）' };
  }
  syncSessionViewDisplay(app, cardId);
  return { status: true, message: '已打开指定 URL' };
}//end openCardWithUrl

module.exports = {
  addCard,
  updateCardPlatformUrl,
  refreshCard,
  deleteCard,
  selectCard,
  initCard,
  openCardWithUrl,
};
