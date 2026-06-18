'use strict';

const { logger } = require('ee-core/log');

const {
  getTrayService,
  getSecurityService,
  getAwakenService,
  getChromeExtensionService,
  getUpdaterService,
} = require('../../lib/runtime');

async function initializeSystemServices() {
  logger.info('[system] initialize services');

  getSecurityService().init();
  getTrayService().init();
  getAwakenService().init();
  // await getChromeExtensionService().init();
  getUpdaterService().load();
}

module.exports = {
  initializeSystemServices,
};
