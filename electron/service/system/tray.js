'use strict';

const { Tray, Menu, app } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const Ps = require('ee-core/ps');
const { logger: Log } = require('ee-core/log');

const { Service } = require('../../lib/framework');
const { resolveMainWindow } = require('../../lib/main-window');
const electronExtra = require('../../lib/electron-extra');
const { getSystemFeatureConfig } = require('./config');

class TrayService extends Service {
  constructor(ctx) {
    super(ctx);
    this.tray = null;
    this.boundWindow = null;
  }

  init() {
    const cfg = getSystemFeatureConfig('tray');
    if (cfg.enable === false) {
      return;
    }

    Log.info('[system:tray] init');
    const mainWindow = resolveMainWindow();
    if (!mainWindow) {
      Log.warn('[system:tray] main window not ready');
      return;
    }

    const iconPath = path.join(Ps.getBaseDir(), cfg.icon || '/public/images/chat365-tray.png');
    const appName = app.getName();
    const appVersion = app.getVersion();

    const launchInstance = (userId) => {
      const exePath = app.getPath('exe');
      const args = [`--user-id=${userId}`];
      if (!app.isPackaged) {
        args.unshift(app.getAppPath());
      }
      Log.info(`启动新实例: ${exePath} ${args.join(' ')}`);
      spawn(exePath, args, {
        detached: true,
        stdio: 'ignore'
      }).unref();
    };

    const trayMenuTemplate = [
      {
        label: `${appName} ${appVersion}`,
        enabled: false
      },
      { type: 'separator' },
      {
        label: '显示',
        click: function () {
          mainWindow.show();
        }
      },
      {
        label: '退出',
        click: function () {
          // 2026041418: 从托盘主动退出时允许关闭窗口，避免 close 事件被隐藏逻辑拦截
          electronExtra.closeWindow = true;
          app.quit();
        }
      }
    ];

    if (!this.boundWindow || this.boundWindow.isDestroyed()) {
      mainWindow.on('close', (event) => {
        if (electronExtra.closeWindow === true) {
          return;
        }
        mainWindow.hide();
        event.preventDefault();
      });
      this.boundWindow = mainWindow;
    }

    if (this.tray) {
      return;
    }

    this.tray = new Tray(iconPath);
    this.tray.setToolTip(cfg.title || 'Chat365');
    const contextMenu = Menu.buildFromTemplate(trayMenuTemplate);
    this.tray.setContextMenu(contextMenu);
    this.tray.on('double-click', () => {
      mainWindow.show();
    });

    void launchInstance;
  }
}

TrayService.toString = () => '[class TrayService]';
module.exports = TrayService;
