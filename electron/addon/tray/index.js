const { Tray, Menu, app } = require('electron');
const path = require('path');
const { logger } = require('ee-core/log');
const { getMainWindow } = require('ee-core/electron');
const { getConfig } = require('ee-core/config');
const { getBaseDir } = require('ee-core/ps');
const appExtras = require('../../utils/appExtras');

class TrayAddon {
  constructor() {
    this.tray = null;
  }

  create() {
    logger.info('[addon:tray] load');
    const cfg = getConfig().addons?.tray || { title: app.getName(), icon: '/public/images/chat365-tray.png' };
    const mainWindow = getMainWindow();
    if (!mainWindow) {
      logger.warn('[addon:tray] main window not ready');
      return;
    }

    const iconRel = String(cfg.icon || '').replace(/^\//, '');
    const iconPath = path.join(getBaseDir(), iconRel);

    const appName = app.getName();
    const appVersion = app.getVersion();

    const trayMenuTemplate = [
      { label: `${appName} ${appVersion}`, enabled: false },
      { type: 'separator' },
      {
        label: '显示',
        click() {
          mainWindow.show();
        },
      },
      {
        label: '退出',
        click() {
          appExtras.closeWindow = true;
          app.quit();
        },
      },
    ];

    mainWindow.on('close', (event) => {
      if (appExtras.closeWindow === true) {
        return;
      }
      mainWindow.hide();
      event.preventDefault();
    });

    this.tray = new Tray(iconPath);
    this.tray.setToolTip(cfg.title || appName);
    this.tray.setContextMenu(Menu.buildFromTemplate(trayMenuTemplate));
    this.tray.on('double-click', () => {
      mainWindow.show();
    });
  }
}

TrayAddon.toString = () => '[class TrayAddon]';
module.exports = TrayAddon;
