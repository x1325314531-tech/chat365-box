'use strict';

/**
 * V4 风格：使用 ee-core 的 getMainWindow，避免依赖 V2 Addon.window。
 * 在主进程 HTTP 返回 401 时通知渲染进程跳转登录。
 */
const { app } = require('electron');
const { getMainWindow } = require('ee-core/electron');

function clearMainTokenAndNotifyRenderer() {
  app.boxToken = null;
  const win = getMainWindow();
  if (win && !win.isDestroyed() && win.webContents) {
    win.webContents.send('auth-expired', {
      code: 401,
      message: '登录已过期，请重新登录',
    });
  }
}

module.exports = {
  clearMainTokenAndNotifyRenderer,
};
