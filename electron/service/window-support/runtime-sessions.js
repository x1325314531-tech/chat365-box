'use strict';

const { loadingWave_hideGlobalOverlay } = require('./ui-overlay-loading-wave');
const {
  shouldSkipHideForUserIntent,
  restoreUserSessionIntentView,
} = require('./user-session-intent');

async function hideAllWindow({ app }, args = {}) {
  if (shouldSkipHideForUserIntent(app, args)) {
    restoreUserSessionIntentView(app);
    return { status: true, message: '已跳过隐藏（用户会话意图保护）', skipped: true };
  }

  app.viewsMap.forEach((view) => {
    if (view && !view.webContents.isDestroyed()) {
      view.setVisible(false);
    }
  });
  loadingWave_hideGlobalOverlay();
  return { status: true, message: '隐藏所有窗口成功' };
}

async function logOut(args, { app, session, resolveMainWindow, destroyView, Log }) {
  const { accountId } = args || {};
  Log.info('开始执行全局退出注销流程...');

  const allCards = await app.sdb.select('cards', { account_id: accountId });

  app.viewsMap.forEach((view, key) => {
    destroyView(key);
  });

  for (const card of allCards) {
    const cardId = card.card_id;
    const partitionKey = `persist:${cardId}`;
    const cardSession = session.fromPartition(partitionKey);

    try {
      // await cardSession.clearStorageData({
      //   storages: ['cookies', 'localstorage', 'cachestorage', 'serviceworkers', 'websql'],
      //   quotas: ['persistent', 'temporary', 'syncable']
      // });
      // Log.info(`已注销分区存储(保留IndexedDB): ${partitionKey}`);
    } catch (error) {
      Log.error(`注销分区数据失败 ${partitionKey}:`, error);
    }
  }

  await app.sdb.update('cards', { show_badge: 'false', online_status: 'false', avatar_url: '' }, {});

  const mainWin = resolveMainWindow();
  if (mainWin) {
    mainWin.setTitle('Chat365');
  }

  app.boxToken = null;
  Log.info('✅ 全局退出完成，所有 WhatsApp 会话已注销。');
}

async function getRunningSessionsCount({ app, Log }) {
  try {
    let count = 0;
    if (app.viewsMap) {
      app.viewsMap.forEach((view) => {
        if (view && !view.webContents.isDestroyed()) {
          count++;
        }
      });
    }
    return count;
  } catch (error) {
    Log.error('获取运行中会话数量出错:', error);
    return 0;
  }
}

async function restoreActiveViews({ app, initCard, Log }) {
  try {
    const activeCards = await app.sdb.select('cards', { active_status: 'true' });
    for (const card of activeCards) {
      const existing = app.viewsMap && app.viewsMap.get(card.card_id);
      if (!existing || existing.webContents.isDestroyed()) {
        await initCard({ cardId: card.card_id, platform: card.platform });
      }
    }
    return { status: true };
  } catch (error) {
    Log.error('恢复活跃视图出错:', error);
    return { status: false };
  }
}

module.exports = {
  hideAllWindow,
  logOut,
  getRunningSessionsCount,
  restoreActiveViews,
};
