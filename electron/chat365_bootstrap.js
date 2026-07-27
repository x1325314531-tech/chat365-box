const { logger: Log } = require('ee-core/log');
const { getMainWindow } = require('ee-core/electron');
const { getConfig } = require('ee-core/config');
const { app, BrowserWindow, webContents, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const {translateText,checkSensitiveContent,translateImage,translateVoice,getTenantSetting, syncNewFan, batchAddFans, getHeavyFans, agentChat, agentChatTranslate} = require('./remote')
const Database = require('./utils/DatabaseUtils');
const { getConfigJsonStorage } = require('./lib/config-json-storage');
const { getWindowService, getUserService } = require('./lib/runtime');
const {
  getInstanceUserId,
  handleDuplicateStartup,
  startInstanceIpcServer,
  stopInstanceIpcServer,
} = require('./lib/instance-profile');
const { resolveMainWindow } = require('./lib/main-window');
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
    this.pendingInstanceShow = false;
    app.sdb = new Database();
    app.viewsMap = new Map();//是全局的：整个主进程共用一份，不持久。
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
    /**   改成：electronAppReady
    这句话可用，是全局默认 UA，避免未设置时出现 Chat365/Electron（含 Worker 上下文）=>userAgentFallback 一直在给主窗口用；
    目前改成：全局默认 UA（Worker 进程启动参数）；各会话 applyUserAgent 会按 cardId 再覆盖
    app.userAgentFallback = 'Mozilla/5.0 (Windows NT 99.9; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
    **/
  }

  /**
   * core app have been loaded
   */
  async ready () {
  }
  /**
   * electron app ready
   */
  async electronAppReady () {
    Log.info(`Chat365 electronAppReady STARTing... user ${getInstanceUserId()}`);
    // 必须在窗口/会话创建前：全局默认纯 Chrome（无 Electron/Chat365），WhatsApp 才不会误判版本
    // Google 会话 / OAuth 弹窗在各自路径再挂带 Chat365 的 UA
    try {
      const { session } = require('electron');
      const { buildChromeCompatibleUserAgent } = require('./utils/userAgentClientHints');
      const nativeRaw = String(app.userAgentFallback || session.defaultSession.getUserAgent() || '');
      const fallbackUa = buildChromeCompatibleUserAgent({ rawUa: nativeRaw });
      app.userAgentFallback = fallbackUa;
      session.defaultSession.setUserAgent(fallbackUa);
      Log.info('[UA] app.userAgentFallback (chromeCompatible):', fallbackUa);
    } catch (error) {
      Log.warn('[UA] set clean userAgentFallback failed:', error?.message || error);
    }
    startInstanceIpcServer(() => this.showMainWindowFromInstanceSignal());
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
    if (this.pendingInstanceShow) {
      this.showMainWindowFromInstanceSignal();
    }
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
    });
  }
  /**
   * before app close
   */
  async beforeClose () {
    stopInstanceIpcServer();
  }

  showMainWindowFromInstanceSignal() {
    const mainWindow = resolveMainWindow() || getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed()) {
      this.pendingInstanceShow = true;
      return;
    }
    this.pendingInstanceShow = false;
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
  }


}
Chat365App.toString = () => '[class Chat365App]';

/** 延迟到首个生命周期钩子再实例化，确保 EE_* 已由 ElectronEgg 注入（否则 SqliteStorage/getDataDir 失败） */
let _chat365 = null;
let _duplicateInstance = null;

async function ensureNotDuplicate() {
  if (_duplicateInstance === null) {
    _duplicateInstance = await handleDuplicateStartup();
    if (_duplicateInstance) {
      Log.info(`[instance] user ${getInstanceUserId()} already running, exiting duplicate process`);
    }
  }
  return _duplicateInstance;
}

function getChat365() {
  if (!_chat365) {
    _chat365 = new Chat365App();
  }
  return _chat365;
}

module.exports = {
  ready: async (...args) => {
    if (await ensureNotDuplicate()) return;
    return getChat365().ready(...args);
  },
  electronAppReady: async (...args) => {
    if (await ensureNotDuplicate()) return;
    return getChat365().electronAppReady(...args);
  },
  windowReady: async (...args) => {
    if (await ensureNotDuplicate()) return;
    return getChat365().windowReady(...args);
  },
  beforeClose: async (...args) => {
    if (await ensureNotDuplicate()) return;
    return getChat365().beforeClose(...args);
  },
};
