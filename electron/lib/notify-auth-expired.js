'use strict';

/**
 * V4 风格：使用 ee-core 的 getMainWindow，避免依赖 V2 Addon.window。
 * 在主进程 HTTP 返回 401 时通知渲染进程跳转登录，并休眠 viewsMap 全部会话。
 */
const { app } = require('electron');
const { getMainWindow } = require('ee-core/electron');
const { logger: Log } = require('ee-core/log');
const { sleepAllViewsMapSessions } = require('../service/window-support/sleep-all-sessions');
//前端也有一个notify-auth-expired.js处理登录过期
let authExpiredHandling = false;

async function clearMainTokenAndNotifyRenderer() {
  if (authExpiredHandling) {
    return;
  }
  authExpiredHandling = true;

  app.boxToken = null;

  try {
    await sleepAllViewsMapSessions({ app, Log });
  } catch (error) {
    Log.error('[auth-expired] sleepAllViewsMapSessions failed:', error);
  }

  const win = getMainWindow();
  if (win && !win.isDestroyed() && win.webContents) {
    win.webContents.send('auth-expired', {
      code: 401,
      message: '登录已过期，请重新登录',
    });
  }

  // 允许后续再次登录过期后再次触发
  setTimeout(() => {
    authExpiredHandling = false;
  }, 3000);
}

module.exports = {
  clearMainTokenAndNotifyRenderer,
};
