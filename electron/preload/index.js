/*************************************************
 ** preload为预加载模块，该文件将会在程序启动时加载 **
 *************************************************/
const Addon = require('ee-core/addon');
const Services = require('ee-core/services');
const { logger } = require('ee-core/log');

function preload() {
  logger.info('[preload] Chat365 tray / security / updater');
  Addon.get('tray').create();
  Addon.get('security').create();
  Services.get('updater').load();
}

module.exports = {
  preload,
};
