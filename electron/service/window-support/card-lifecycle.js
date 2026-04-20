'use strict';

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

  return cardInfo;
}

async function addCard(args, { app, getPlatformUrl, defaultPlatforms, generateRandomDesktopUA, Log }) {
  const { cardId, platform, online, name, sessionId, accountId } = args;
  const url = getPlatformUrl(app.platforms || defaultPlatforms, platform);
  if (!url) {
    return { message: '未找到对应平台的URL', status: false };
  }

  const cardCache = await app.sdb.selectOne('cards', { card_id: cardId, account_id: accountId });
  if (cardCache) {
    return { status: false, message: '创建失败，已存在该窗口' };
  }

  const userAgent = generateRandomDesktopUA();
  await app.sdb.insert('cards', {
    card_id: cardId,
    platform,
    platform_url: url,
    active_status: 'false',
    online_status: online ? 'true' : 'false',
    show_badge: 'false',
    card_name: name || '',
    session_id: sessionId || '',
    account_id: accountId || ''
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
  const { app, createWebView, destroyView, loadConfig, addListener } = helpers;
  const { cardId } = args;
  const cardInfo = await findCardWithPlatformFallback(app, args);

  if (!cardInfo) {
    return { status: false, message: '找不到会话信息' };
  }

  try {
    destroyView(cardId);
    const view = createWebView(cardId);
    app.viewsMap.set(cardId, view);
    const id = view.webContents.id;
    await app.sdb.update('cards', { window_id: id }, { card_id: cardId });
    await loadConfig(cardId);
    await view.webContents.loadURL(cardInfo.platform_url);
    if (cardInfo.active_status === 'true') {
      addListener(view);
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

async function selectCard(args, { app, createWebView, loadConfig, addListener, Log }) {
  const { cardId, platform, accountId } = args;
  Log.info('卡片切换：', args);
  // 2026041315: 读取“显示许可”快照，避免会话加载中用户已切到 Home 时仍被异步回调重新显示。
  const canDisplaySessionView = app.allowSessionViewDisplay !== false;

  const cardInfo = await app.sdb.selectOne('cards', { card_id: cardId, platform, account_id: accountId });
  if (!cardInfo) {
    return { status: false, message: '没有找到该会话信息' };
  }

  const currentView = app.viewsMap.get(cardId);
  if (currentView && !currentView.webContents.isDestroyed()) {
    if (canDisplaySessionView) {
      addListener(currentView);
    } else {
      currentView.setVisible(false);
    }
    await app.sdb.update('cards', { active_status: 'false' }, { platform });
    await app.sdb.update('cards', { active_status: 'true', show_badge: 'false' }, { card_id: cardId, platform });
    return { status: true, message: canDisplaySessionView ? '切换会话成功' : '切换会话成功（当前页面不展示）' };
  }

  Log.info('创建新会话：', cardId);
  const view = createWebView(cardId);
  app.viewsMap.set(cardId, view);
  const id = view.webContents.id;
  await app.sdb.update('cards', { active_status: 'false' }, { platform });
  await app.sdb.update('cards', { window_id: id, active_status: 'true' }, { card_id: cardId, platform });
  await loadConfig(cardId);
  await view.webContents.loadURL(cardInfo.platform_url);
  // 2026041315: 二次校验显示许可（加载完成后再判断一次），彻底拦截竞态导致的遮挡问题。
  if (!canDisplaySessionView || app.allowSessionViewDisplay === false) {
    view.setVisible(false);
    return { status: true, message: '加载新会话成功（当前页面不展示）' };
  }
  addListener(view);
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
  await view.webContents.loadURL(cardInfo.platform_url);
  return { status: true, message: '启动会话成功' };
}

async function openCardWithUrl(args, { app, createWebView, loadConfig, addListener, Log }) {
  const { cardId, platform, accountId, url } = args;
  Log.info('按 URL 打开会话：', args);

  const cardInfo = await findCardWithPlatformFallback(app, { cardId, platform, accountId });
  if (!cardInfo) {
    return { status: false, message: '没有找到该会话信息' };
  }

  const canDisplaySessionView = app.allowSessionViewDisplay !== false;
  const platformKey = cardInfo.platform;

  await app.sdb.update('cards', { platform_url: url }, { card_id: cardId, platform: platformKey });

  const currentView = app.viewsMap.get(cardId);
  if (currentView && !currentView.webContents.isDestroyed()) {
    if (canDisplaySessionView) {
      addListener(currentView);
    } else {
      currentView.setVisible(false);
    }
    await currentView.webContents.loadURL(url);
    return {
      status: true,
      message: canDisplaySessionView ? '已打开指定 URL' : '已打开指定 URL（当前页面不展示）',
    };
  }

  const view = createWebView(cardId);
  app.viewsMap.set(cardId, view);
  const id = view.webContents.id;
  await app.sdb.update('cards', { active_status: 'false' }, { platform: platformKey });
  await app.sdb.update(
    'cards',
    { window_id: id, active_status: 'true', show_badge: 'false' },
    { card_id: cardId, platform: platformKey }
  );
  await loadConfig(cardId);
  await view.webContents.loadURL(url);
  if (!canDisplaySessionView || app.allowSessionViewDisplay === false) {
    view.setVisible(false);
    return { status: true, message: '加载成功（当前页面不展示）' };
  }
  addListener(view);
  return { status: true, message: '已打开指定 URL' };
}

module.exports = {
  addCard,
  refreshCard,
  deleteCard,
  selectCard,
  initCard,
  openCardWithUrl,
};
