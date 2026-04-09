/*************************************************
 ** preload为预加载模块，该文件将会在程序启动时加载 **
 *************************************************/

const { logger } = require('ee-core/log');
const TrayAddon = require('../addon/tray');
const SecurityAddon = require('../addon/security');
const { updaterService } = require('../service/updater');

function preload() {
  logger.info('[preload] Chat365 addons');
  new SecurityAddon().create();
  new TrayAddon().create();
  updaterService.load();
}

module.exports = {
  preload
};
