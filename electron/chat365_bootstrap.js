const { logger: Log } = require('ee-core/log');
const { getMainWindow } = require('ee-core/electron');
const { getConfig } = require('ee-core/config');
const { app, BrowserWindow, webContents, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const {translateText,getLanguages,checkSensitiveContent,translateImage,translateVoice,getTenantSetting, syncNewFan, batchAddFans, getHeavyFans, agentChat, agentChatTranslate, getDictData} = require('./remote')
const Database = require('./utils/DatabaseUtils');
const { getConfigJsonStorage } = require('./lib/config-json-storage');
const { getWindowService, getUserService } = require('./lib/runtime');
const {
  DEFAULT_TRANSLATE_CONFIG,
  DEFAULT_AI_CONFIG,
  DEFAULT_AI_TRANSLATE_CONFIG,
  DEFAULT_PLATFORMS,
} = require('./bootstrap/defaults');
const { initializeChat365Database } = require('./bootstrap/database-schema');
const { registerElectronAppIpc } = require('./bootstrap/register-electron-app-ipc');
const { initializeRuntimeConfigs, setupMainWindowBehavior } = require('./bootstrap/runtime-config');
const { registerWindowReadyIpc } = require('./bootstrap/register-window-ready-ipc');
class Chat365App {
  constructor() {
    app.sdb = new Database();
    app.viewsMap = new Map();
    app.platforms = DEFAULT_PLATFORMS;
    initializeChat365Database(app);

    // ========== 主进程全局异常捕获 ==========
    process.on('uncaughtException', (err) => {
      Log.error('[Main] Uncaught Exception:', err.stack || err);
    });

    process.on('unhandledRejection', (reason) => {
      Log.error('[Main] Unhandled Rejection:', reason instanceof Error ? reason.stack : reason);
    });

    // 启用 WebGPU 支持和忽略 GPU 黑名单
    app.commandLine.appendSwitch('enable-unsafe-webgpu');
    app.commandLine.appendSwitch('ignore-gpu-blocklist');
  }

  /**
   * core app have been loaded
   */
  async ready () {
    // do some things
   

  }
  /**
   * electron app ready
   */
  async electronAppReady () {
    Log.info('Chat365 electronAppReady STARTing...');
    registerElectronAppIpc({
      Log,
      app,
      BrowserWindow,
      webContents,
      ipcMain,
      shell: require('electron').shell,
      getMainWindow,
      getWindowService,
      getConfigJsonStorage,
      defaultAiConfig: DEFAULT_AI_CONFIG,
      defaultAiTranslateConfig: DEFAULT_AI_TRANSLATE_CONFIG,
    });
  }

  /**
   * main window have been loaded
   */
  async windowReady () {
    console.log('--- windowReady START ---');
    initializeRuntimeConfigs({
      app,
      getConfigJsonStorage,
      defaultTranslateConfig: DEFAULT_TRANSLATE_CONFIG,
      defaultAiConfig: DEFAULT_AI_CONFIG,
      defaultAiTranslateConfig: DEFAULT_AI_TRANSLATE_CONFIG,
    });

    setupMainWindowBehavior({
      app,
      getConfig,
      getMainWindow,
    });

    registerWindowReadyIpc({
      Log,
      app,
      ipcMain,
      fs,
      path,
      scriptsDir: path.join(__dirname, 'scripts'),
      getMainWindow,
      getUserService,
      getConfigJsonStorage,
      getLanguages,
      translateText,
      checkSensitiveContent,
      translateImage,
      translateVoice,
      getTenantSetting,
      syncNewFan,
      batchAddFans,
      getHeavyFans,
      agentChat,
      agentChatTranslate,
      getDictData,
    });
  }
  /**
   * before app close
   */
  async beforeClose () {
    // do some things

  }


}
Chat365App.toString = () => '[class Chat365App]';

/** 延迟到首个生命周期钩子再实例化，确保 EE_* 已由 ElectronEgg 注入（否则 SqliteStorage/getDataDir 失败） */
let _chat365 = null;
function getChat365() {
  if (!_chat365) {
    _chat365 = new Chat365App();
  }
  return _chat365;
}

module.exports = {
  ready: (...args) => getChat365().ready(...args),
  electronAppReady: (...args) => getChat365().electronAppReady(...args),
  windowReady: (...args) => getChat365().windowReady(...args),
  beforeClose: (...args) => getChat365().beforeClose(...args),
};
