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
const { getConfigJsonStorage } = require('../../lib/config-json-storage');
const { getSystemFeatureConfig } = require('./config');

function getLocalUserInfo() {
  if (app.userInfo) return app.userInfo;
  try {
    const configStorage = getConfigJsonStorage();
    const userInfo = configStorage.getItem('userInfo');
    if (userInfo) {
      app.userInfo = userInfo;
    }
    return userInfo;
  } catch (err) {
    Log.warn('[system:tray] get userInfo failed:', err);
    return null;
  }
}

function getCurrentClientUserName() {
  const userInfo = getLocalUserInfo();
  if (!userInfo || typeof userInfo !== 'object') {
    return '';
  }
  return String(userInfo.name || '').trim();
}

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
    const currentUserName = getCurrentClientUserName();
    const currentClientLabel = currentUserName
      ? `\u7528\u6237 ${currentUserId} - ${currentUserName}`
      : `\u7528\u6237 ${currentUserId}`;

    const userMenuItems = [];
    for (let userId = MIN_USER_ID; userId <= MAX_USER_ID; userId += 1) {
      const isCurrentUser = userId === currentUserId;
      userMenuItems.push({
        label: isCurrentUser ? `\u7528\u6237 ${userId}\uff08\u5f53\u524d\uff09` : `\u7528\u6237 ${userId}`,
        type: 'radio',
        checked: isCurrentUser,
        click: function () {
          if (isCurrentUser) {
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
      {
        label: `${currentClientLabel}`,
        enabled: false,
      },
      { type: 'separator' },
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
      this.tray.setToolTip(`${cfg.title || 'Chat365'} - ${currentClientLabel}`);
      const contextMenu = Menu.buildFromTemplate(trayMenuTemplate);
      this.tray.setContextMenu(contextMenu);
      return;
    }

    this.tray = new Tray(iconPath);
    this.tray.setToolTip(`${cfg.title || 'Chat365'} - ${currentClientLabel}`);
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
