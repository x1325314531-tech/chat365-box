'use strict';

const { BrowserWindow } = require('electron');
const { getMainWindow } = require('ee-core/electron');

function resolveMainWindow() {
  const mainWindow = getMainWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow;
  }
  return BrowserWindow.getAllWindows().find((win) => !win.isDestroyed()) || null;
}

module.exports = {
  resolveMainWindow,
};
