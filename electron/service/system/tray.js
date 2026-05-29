'use strict';

const { Tray, Menu, app } = require('electron');
const path = require('path');
const Ps = require('ee-core/ps');
const { logger: Log } = require('ee-core/log');

const { Service } = require('../../lib/framework');
const { resolveMainWindow } = require('../../lib/main-window');
const electronExtra = require('../../lib/electron-extra');
const {
  MIN_USER_ID,
  MAX_USER_ID,
  getInstanceUserId,
  launchOrFocusInstance,
} = require('../../lib/instance-profile');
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
    const currentUserId = getInstanceUserId();

    const userMenuItems = [];
    for (let userId = MIN_USER_ID; userId <= MAX_USER_ID; userId += 1) {
      userMenuItems.push({
        label: `用户 ${userId}`,
        type: 'radio',
        checked: userId === currentUserId,
        click: function () {
          if (userId === currentUserId) {
            if (mainWindow.isMinimized()) {
              mainWindow.restore();
            }
            mainWindow.show();
            mainWindow.focus();
            return;
          }
          launchOrFocusInstance(userId).then((result) => {
            Log.info(`[system:tray] launch user ${userId}: ${result.action}`);
          }).catch((err) => {
            Log.error(`[system:tray] launch user ${userId} failed:`, err);
          });
        },
      });
    }

    const trayMenuTemplate = [
      ...userMenuItems,
      { type: 'separator' },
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
    this.tray.setToolTip(`${cfg.title || 'Chat365'} - 用户 ${currentUserId}`);
    const contextMenu = Menu.buildFromTemplate(trayMenuTemplate);
    this.tray.setContextMenu(contextMenu);
    this.tray.on('double-click', () => {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
    });
  }
}

TrayService.toString = () => '[class TrayService]';
module.exports = TrayService;
