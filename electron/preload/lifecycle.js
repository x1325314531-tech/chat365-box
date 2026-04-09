'use strict';

const { logger } = require('ee-core/log');
const { getConfig } = require('ee-core/config');
const { getMainWindow } = require('ee-core/electron');
const Chat365Index = require('../chat365/legacyApp');

let chat365;

class Lifecycle {

  async ready() {
    logger.info('[lifecycle] ready');
    chat365 = new Chat365Index();
    await chat365.ready();
  }

  async electronAppReady() {
    logger.info('[lifecycle] electron-app-ready');
    if (chat365) {
      await chat365.electronAppReady();
    }
  }

  async windowReady() {
    logger.info('[lifecycle] window-ready');
    const { windowsOption } = getConfig();
    if (windowsOption.show == false) {
      const win = getMainWindow();
      win.once('ready-to-show', () => {
        win.show();
        win.focus();
      });
    }

    const mainWin = getMainWindow();
    if (mainWin) {
      mainWin.on('maximize', () => {
        mainWin.webContents.send('window-maximize-change', { isMaximized: true });
      });
      mainWin.on('unmaximize', () => {
        mainWin.webContents.send('window-maximize-change', { isMaximized: false });
      });
      mainWin.on('enter-full-screen', () => {
        mainWin.webContents.send('window-maximize-change', { isMaximized: true });
      });
      mainWin.on('leave-full-screen', () => {
        mainWin.webContents.send('window-maximize-change', { isMaximized: false });
      });
    }

    if (chat365) {
      await chat365.windowReady();
    }
  }

  async beforeClose() {
    logger.info('[lifecycle] before-close');
    if (chat365) {
      await chat365.beforeClose();
    }
  }
}
Lifecycle.toString = () => '[class Lifecycle]';

module.exports = {
  Lifecycle
};
