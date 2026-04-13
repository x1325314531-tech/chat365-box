'use strict';

const { app, session } = require('electron');
const _ = require('lodash');
const fs = require('fs');
const path = require('path');
const { logger: Log } = require('ee-core/log');

const { Service } = require('../../lib/framework');
const { getSystemFeatureConfig } = require('./config');

class ChromeExtensionService extends Service {
  async init() {
    const cfg = getSystemFeatureConfig('chromeExtension');
    if (!cfg || cfg.enable === false) {
      return;
    }

    Log.info('[system:chrome-extension] init');
    const extensionIds = this.getAllIds();
    for (let i = 0; i < extensionIds.length; i++) {
      await this.load(extensionIds[i]);
    }
  }

  getAllIds() {
    return this.getDirs(this.getDirectory());
  }

  getDirectory() {
    const variablePath = app.isPackaged ? '..' : 'build';
    return path.join(app.getAppPath(), variablePath, 'extraResources', 'chromeExtension');
  }

  async load(extensionId = '') {
    if (_.isEmpty(extensionId)) {
      return false;
    }

    try {
      const extensionPath = path.join(this.getDirectory(), extensionId);
      Log.info('[system:chrome-extension] extensionPath:', extensionPath);
      await session.defaultSession.loadExtension(extensionPath, { allowFileAccess: true });
      return true;
    } catch (e) {
      Log.info('[system:chrome-extension] load error extensionId:%s, errorInfo:%s', extensionId, e.toString());
      return false;
    }
  }

  getDirs(dir) {
    if (!dir || !fs.existsSync(dir)) {
      return [];
    }

    const components = [];
    const files = fs.readdirSync(dir);
    files.forEach((item) => {
      const stat = fs.lstatSync(path.join(dir, item));
      if (stat.isDirectory()) {
        components.push(item);
      }
    });

    return components;
  }
}

ChromeExtensionService.toString = () => '[class ChromeExtensionService]';
module.exports = ChromeExtensionService;
