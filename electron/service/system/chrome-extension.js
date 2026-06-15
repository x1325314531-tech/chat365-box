'use strict';

const { app, session } = require('electron');
const _ = require('lodash');
const fs = require('fs');
const path = require('path');
const { logger: Log } = require('ee-core/log');

const { Service } = require('../../lib/framework');
const { getSystemFeatureConfig } = require('./config');

class ChromeExtensionService extends Service {
  constructor(ctx) {
    super(ctx);
    this.loadedSessionKeys = new Set();
  }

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

  getExtensionPath(extensionId = '') {
    if (_.isEmpty(extensionId)) {
      return '';
    }
    return path.join(this.getDirectory(), extensionId);
  }

  async load(extensionId = '', targetSession = session.defaultSession, sessionKey = 'default') {
    if (_.isEmpty(extensionId) || !targetSession || typeof targetSession.loadExtension !== 'function') {
      return false;
    }

    try {
      const extensionPath = this.getExtensionPath(extensionId);
      if (!fs.existsSync(path.join(extensionPath, 'manifest.json'))) {
        Log.info('[system:chrome-extension] manifest missing extensionId:%s, path:%s', extensionId, extensionPath);
        return false;
      }
      const cacheKey = `${String(sessionKey || 'default')}:${extensionId}`;
      if (this.loadedSessionKeys.has(cacheKey)) {
        return true;
      }
      Log.info('[system:chrome-extension] extensionPath:', extensionPath);
      await targetSession.loadExtension(extensionPath, { allowFileAccess: true });
      this.loadedSessionKeys.add(cacheKey);
      return true;
    } catch (e) {
      Log.info('[system:chrome-extension] load error extensionId:%s, errorInfo:%s', extensionId, e.toString());
      return false;
    }
  }

  async loadAll(targetSession = session.defaultSession, sessionKey = 'default') {
    const extensionIds = this.getAllIds();
    for (let i = 0; i < extensionIds.length; i++) {
      await this.load(extensionIds[i], targetSession, sessionKey);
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
