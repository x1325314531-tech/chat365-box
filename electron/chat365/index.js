'use strict';

const { logger } = require('ee-core/log');
const { app } = require('electron');
const Database = require('../utils/DatabaseUtils');
const Storage = require('../utils/jsonFileStorage');
const { initializeChat365Tables } = require('./database/initTables');
const { registerElectronAppIpc } = require('./ipc/registerElectronApp');
const { registerWindowReadyIpc } = require('./ipc/registerWindowReady');

/**
 * Chat365 主进程业务入口（原 Application / legacyApp 单文件，已按 database / ipc 拆分）
 */
class Index {
  constructor() {
    app.sdb = new Database();
    app.viewsMap = new Map();
    app.platforms = [
      { platform: 'Telegram', url: 'https://web.telegram.org/a/' },
      { platform: 'TelegramK', url: 'https://web.telegram.org/k/' },
      { platform: 'WhatsApp', url: 'https://web.whatsapp.com/' },
      { platform: 'Zalo', url: 'https://chat.zalo.me/' },
    ];

    process.on('uncaughtException', (err) => {
      logger.error('[Main] Uncaught Exception:', err.stack || err);
    });

    process.on('unhandledRejection', (reason) => {
      logger.error('[Main] Unhandled Rejection:', reason instanceof Error ? reason.stack : reason);
    });

    app.commandLine.appendSwitch('enable-unsafe-webgpu');
    app.commandLine.appendSwitch('ignore-gpu-blocklist');
  }

  async ready() {}

  async electronAppReady() {
    logger.info('Chat365 electronAppReady STARTing...');
    await initializeChat365Tables(app);
    registerElectronAppIpc();
  }

  async windowReady() {
    logger.info('[legacyApp] windowReady: IPC / 业务初始化（主窗展示与最大化事件由 preload/lifecycle 统一处理）');
    app.translateConfig = Storage.connection('config.json').getItem('translateConfig');
    app.aiConfig = Storage.connection('config.json').getItem('aiConfig');

    app.sdb.update('cards', { online_status: 'false', avatar_url: '', show_badge: 'false' }, {});

    registerWindowReadyIpc();
  }

  async beforeClose() {}
}

Index.toString = () => '[class Index]';

module.exports = Index;
