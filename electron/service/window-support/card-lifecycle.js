'use strict';
const ChromeExtensionService = require('../system/chrome-extension');

const LINE_EXTENSION_ID = 'ophjlpahpchlmihnnnihgmmeilfjmjjc';
const LINE_EXTENSION_HOME_URL = 'chrome-extension://ophjlpahpchlmihnnnihgmmeilfjmjjc/index.html';
const LINE_MANAGER_HOME_URL = 'https://manager.line.biz/';
const chromeExtensionService = new ChromeExtensionService({});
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

async function addCard(args, { app, getPlatformUrl, defaultPlatforms, generateRandomDesktopUA, Log }) {
  const { cardId, platform, online, name, sessionId, accountId } = args;
  console.log('33333333', args)
  const url = getPlatformUrl(app.platforms || defaultPlatforms, platform);
  if (!url) {
    return { message: '未找到对应平台的URL', status: false };
  }

  const cardCache = await app.sdb.selectOne('cards', { card_id: cardId, account_id: accountId });
  if (cardCache) {
    return { status: false, message: '创建失败，已存在该窗口' };
  }

  const userAgent = generateRandomDesktopUA();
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
    browser: 'Chrome随机版本',
    os: 'Windows'
  });
  Log.info('新窗口创建成功');
  return { status: true, message: '创建成功' };
}

async function refreshCard(args, helpers) {
  const { app, createWebView, destroyView, loadConfig, addListener, Log } = helpers;
  const { cardId } = args;
  const cardInfo = await findCardWithPlatformFallback(app, args);

  if (!cardInfo) {
    return { status: false, message: '找不到会话信息' };
  }

  try {
    Log.info('会话刷新：', cardId);
    destroyView(cardId);
    const view = createWebView(cardId);
    app.viewsMap.set(cardId, view);
    const id = view.webContents.id;
    await app.sdb.update('cards', { window_id: id }, { card_id: cardId });
    await loadConfig(cardId);
    await loadUrlAfterExtensionsReady(view, cardInfo.platform_url);
    // 刷新较慢时用户可能已切到其他菜单：不能用开头的 cardInfo.active_status，必须用当前库里的激活状态，否则会 addListener(旧卡) 盖住新会话。
    const latest = await findCardWithPlatformFallback(app, args);
    if (latest && latest.active_status === 'true') {
      addListener(view);//作用:隐藏所有会话，获取mainWin，resizeView，setVisible(true)。
    } else {
      if (view && !view.webContents.isDestroyed()) {
        view.setVisible(false);
      }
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
      destroyView(cardId);
      return { status: true, message: '删除会话成功' };
    }

    return { status: false, message: '没有找到符合条件的会话' };
  } catch (error) {
    Log.error('删除数据时出错:', error);
    return { status: false, message: '删除会话时出错' };
  }
}
//addListener作用:隐藏所有会话，获取mainWin，resizeView，setVisible(true)。
async function selectCard(args, { app, createWebView, loadConfig, addListener, Log }) {
  const { cardId, platform, accountId } = args;
  Log.info('卡片切换：', args);
  // 20260420【解决会话新旧交叉叠加】使用单调递增令牌拦截过期切换请求，避免旧请求晚返回后反向覆盖最新视图。
  const currentToken = bumpSessionToken(app);
  // 2026041315: 读取“显示许可”快照，避免会话加载中用户已切到 Home 时仍被异步回调重新显示。
  const canDisplaySessionView = app.allowSessionViewDisplay !== false;//允许显示（含 undefined / true），包括「未设置 / 默认允许」，避免漏判
  
  const cardInfo = await app.sdb.selectOne('cards', { card_id: cardId, platform, account_id: accountId });
  if (!cardInfo) {
    return { status: false, message: '没有找到该会话信息' };
  }

  // 20260420【解决会话新旧交叉叠加】selectOne 会 await，若期间用户已切到别的卡片，token 已变；必须在此之后立刻判断，否则下面会 hide 全部视图，把新会话也藏起来，表现为仍像「上一个会话」或空白。
  if (isStaleSessionToken(app, currentToken)) {
    return staleResult(app, Log, '忽略过期切换请求（selectOne 之后）', currentToken);
  }

  const currentView = app.viewsMap.get(cardId);
  // 20260606【解决输入框频繁失去焦点】切换开始先隐藏旧会话；已是当前展示会话则跳过，避免频繁触发visibilitychange抖动
  const isSameActiveView = currentView && !currentView.webContents.isDestroyed() 
      && app.__chat365_activeViewId === currentView.webContents.id;
  if (!isSameActiveView) {//相同会话，不设置setVisible，避免触发visibilitychange事件
    Log.info('切换会话：隐藏旧会话=>循环执行....');
    app.viewsMap.forEach((view) => {
      if (view && !view.webContents.isDestroyed()) {
        view.setVisible(false);
      }
    });
  }

  if (currentView && !currentView.webContents.isDestroyed()) {
    if (canDisplaySessionView) {
      addListener(currentView);
    } else {
      currentView.setVisible(false);
    }
    await app.sdb.update('cards', { active_status: 'false' }, { platform });
    await app.sdb.update('cards', { active_status: 'true', show_badge: 'false' }, { card_id: cardId, platform });
    if (isStaleSessionToken(app, currentToken)) {
      return staleResult(app, Log, '忽略过期切换请求（已有视图 DB 更新后）', currentToken);
    }
    return { status: true, message: canDisplaySessionView ? '切换会话成功' : '切换会话成功（当前页面不展示）' };
  }

  Log.info('创建新会话：', cardId);
  const view = createWebView(cardId);
  app.viewsMap.set(cardId, view);
  const id = view.webContents.id;
  await app.sdb.update('cards', { active_status: 'false' }, { platform });
  await app.sdb.update('cards', { window_id: id, active_status: 'true' }, { card_id: cardId, platform });
  if (isStaleSessionToken(app, currentToken)) {  // 20260420【解决会话新旧交叉叠加】每个关键 await 后的过期判断
    view.setVisible(false);
    return staleResult(app, Log, '忽略过期切换请求（新建视图 DB 后）', currentToken);
  }
  await loadConfig(cardId);
  if (isStaleSessionToken(app, currentToken)) {  // 20260420【解决会话新旧交叉叠加】每个关键 await 后的过期判断
    view.setVisible(false);
    return staleResult(app, Log, '忽略过期切换请求（loadConfig 后）', currentToken);
  }
  await loadUrlAfterExtensionsReady(view, cardInfo.platform_url);
  if (isStaleSessionToken(app, currentToken)) {  // 20260420【解决会话新旧交叉叠加】每个关键 await 后的过期判断
    view.setVisible(false);
    return staleResult(app, Log, '忽略过期切换请求（loadURL 后）', currentToken);
  }
  // 2026041315: 二次校验显示许可（加载完成后再判断一次），彻底拦截竞态导致的遮挡问题。
  if (!canDisplaySessionView || app.allowSessionViewDisplay === false) {
    view.setVisible(false);
    return { status: true, message: '加载新会话成功（当前页面不展示）' };
  }
  addListener(view);//作用:隐藏所有会话，获取mainWin，resizeView，setVisible(true)。
  return { status: true, message: '加载新会话成功' };
}

async function initCard(args, { app, createWebView, loadConfig, Log }) {
  const { cardId, platform, accountId } = args;
  Log.info('初始化卡片会话：', args);

  const cardInfo = await app.sdb.selectOne('cards', { card_id: cardId, platform, account_id: accountId });
  if (!cardInfo) {
    return { status: false, message: '找不到该会话信息' };
  }

  const currentView = app.viewsMap.get(cardId);
  if (currentView && !currentView.webContents.isDestroyed()) {
    return { status: true, message: '启动会话成功' };
  }

  const view = createWebView(cardId);
  app.viewsMap.set(cardId, view);
  const id = view.webContents.id;
  await app.sdb.update('cards', { window_id: id }, { card_id: cardId, platform });
  await loadConfig(cardId);
  await loadUrlAfterExtensionsReady(view, cardInfo.platform_url);
  return { status: true, message: '启动会话成功' };
}

async function openCardWithUrl(args, { app, createWebView, loadConfig, addListener, Log }) {
  Log.info(`[-----openCardWithUrl-----] 根据URL打开会话`, args);
  const { cardId, platform, accountId, url } = args; 
  const nowMs = () => Date.now();
  const cardInfo = await findCardWithPlatformFallback(app, { cardId, platform, accountId });
  if (!cardInfo) {
    return { status: false, message: '没有找到该会话信息' };
  }
  const canDisplaySessionView = app.allowSessionViewDisplay !== false;
  const platformKey = cardInfo.platform;
  const safeBackfillPlatformUrl = async () => {
    try {
      await app.sdb.update('cards', { platform_url: url }, { card_id: cardId, platform: platformKey });
    } catch (error) {
      if (Log) Log.warn('回写 platform_url 失败:', error?.message || error);
    }
  };
  const safeAddListener = (view) => {
    if (!view || view.webContents.isDestroyed()) return;
    const viewId = view.webContents.id;
    if (app.__chat365_last_attached_view_id === viewId) {
      view.setVisible(true);
      return;
    }
    addListener(view);
    app.__chat365_last_attached_view_id = viewId;
  };
  const currentView = app.viewsMap.get(cardId);
  if (currentView && !currentView.webContents.isDestroyed()) {//会话已存在
    safeBackfillPlatformUrl();
    const tLoadUrlStart = nowMs();
    const loadUrlPromise = loadUrlAfterExtensionsReady(currentView, url);
    if (canDisplaySessionView) {
      safeAddListener(currentView);
    } else {
      currentView.setVisible(false);
    }
    await loadUrlPromise;
    Log.info(`[-----openCardWithUrl-----][reuse-view] loadURL: ${nowMs() - tLoadUrlStart}ms`);
    return {
      status: true,
      message: canDisplaySessionView ? '已打开指定 URL' : '已打开指定 URL（当前页面不展示）',
    };
  }
  const view = createWebView(cardId);
  app.viewsMap.set(cardId, view);
  const id = view.webContents.id;
  await loadConfig(cardId);
  const tLoadUrlStart = nowMs();
  const loadUrlPromise = loadUrlAfterExtensionsReady(view, url);
  await Promise.all([
    app.sdb.update('cards', { active_status: 'false' }, { platform: platformKey }),
    app.sdb.update(
      'cards',
      { window_id: id, active_status: 'true', show_badge: 'false' },
      { card_id: cardId, platform: platformKey }
    ),
    safeBackfillPlatformUrl(),
  ]);
  await loadUrlPromise;
  Log.info(`[-----openCardWithUrl-----][new-view] loadURL: ${nowMs() - tLoadUrlStart}ms`);
  if (!canDisplaySessionView || app.allowSessionViewDisplay === false) {
    view.setVisible(false);
    return { status: true, message: '加载成功（当前页面不展示）' };
  }
  safeAddListener(view);
  return { status: true, message: '已打开指定 URL' };
}//end openCardWithUrl

module.exports = {
  addCard,
  refreshCard,
  deleteCard,
  selectCard,
  initCard,
  openCardWithUrl,
};
