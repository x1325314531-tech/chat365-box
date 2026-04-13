'use strict';

const { logger } = require('ee-core/log');
const chat365 = require('../chat365_bootstrap');

class Lifecycle {
  async ready() {
    logger.info('[lifecycle] ready');
    await chat365.ready();
  }

  async electronAppReady() {
    logger.info('[lifecycle] electron-app-ready');
    await chat365.electronAppReady();
  }

  async windowReady() {
    logger.info('[lifecycle] window-ready');
    await chat365.windowReady();
  }

  async beforeClose() {
    logger.info('[lifecycle] before-close');
    await chat365.beforeClose();
  }
}

Lifecycle.toString = () => '[class Lifecycle]';

module.exports = {
  Lifecycle,
};
