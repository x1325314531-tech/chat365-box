'use strict';

const { app } = require('electron');
const { logger: Log } = require('ee-core/log');

const { Service } = require('../../lib/framework');
const { getSystemFeatureConfig } = require('./config');

class SecurityService extends Service {
  init() {
    const cfg = getSystemFeatureConfig('security');
    if (cfg.enable === false) {
      return;
    }

    Log.info('[system:security] init');
    const runWithDebug = process.argv.find((arg) => (
      arg.includes('--inspect') ||
      arg.includes('--inspect-brk') ||
      arg.includes('--remote-debugging-port')
    ));

    if (runWithDebug) {
      Log.error('[security] Remote debugging is not allowed:', runWithDebug);
      app.quit();
    }
  }
}

SecurityService.toString = () => '[class SecurityService]';
module.exports = SecurityService;
