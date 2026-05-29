'use strict';

const { getInstanceUserId } = require('../lib/instance-profile');

function initializeRuntimeConfigs({
  app,
  getConfigJsonStorage,
  defaultTranslateConfig,
  defaultAiConfig,
  defaultAiTranslateConfig,
}) {
  const configStorage = getConfigJsonStorage();

  app.translateConfig = configStorage.getItem('translateConfig');
  if (!app.translateConfig) {
    app.translateConfig = defaultTranslateConfig;
    configStorage.setItem('translateConfig', defaultTranslateConfig);
  }

  app.aiConfig = configStorage.getItem('aiConfig');
  if (!app.aiConfig) {
    app.aiConfig = defaultAiConfig;
    configStorage.setItem('aiConfig', defaultAiConfig);
  }

  app.aiTranslateConfig = configStorage.getItem('aiTranslateConfig');
  if (!app.aiTranslateConfig) {
    app.aiTranslateConfig = defaultAiTranslateConfig;
    configStorage.setItem('aiTranslateConfig', defaultAiTranslateConfig);
  }
}

function setupMainWindowBehavior({ app, getConfig, getMainWindow }) {
  const winOpt = getConfig().windowsOption;
  if (winOpt.show === false) {
    const win = getMainWindow();
    if (win) {
      win.once('ready-to-show', () => {
        win.show();
      });
    }
  }

  const mainWin = getMainWindow();
  if (mainWin) {
    const baseTitle = winOpt.title || 'Chat365';
    mainWin.setTitle(`${baseTitle} - 用户 ${getInstanceUserId()}`);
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

  app.sdb.update('cards', { online_status: 'false', avatar_url: '', show_badge: 'false' }, {});
}

module.exports = {
  initializeRuntimeConfigs,
  setupMainWindowBehavior,
};
