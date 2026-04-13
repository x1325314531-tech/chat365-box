/*************************************************
 ** preload为预加载模块，该文件将会在程序启动时加载 **
 *************************************************/
const { logger } = require('ee-core/log');
const { initializeSystemServices } = require('../service/system');

async function preload() {
  logger.info('[preload] initialize system services');
  await initializeSystemServices();
}

module.exports = {
  preload,
};
