'use strict';

/**
 * V2 ee-core API 兼容：在加载 ee-core 之前注册，供 Chat365 主进程代码使用。
 */
const path = require('path');
const Module = require('module');

const origLoad = Module._load;
const shimDir = __dirname;

Module._load = function (request, parent, isMain) {
  if (request === 'ee-core/addon') {
    return origLoad.apply(this, [path.join(shimDir, 'addon.js'), parent, isMain]);
  }
  if (request === 'ee-core/services') {
    return origLoad.apply(this, [path.join(shimDir, 'services.js'), parent, isMain]);
  }
  if (request === 'ee-core/ee') {
    return origLoad.apply(this, [path.join(shimDir, 'ee_core_ee.js'), parent, isMain]);
  }
  if (request === 'ee-core/jobs/baseJobClass') {
    return origLoad.apply(this, [path.join(shimDir, 'jobs_base_job.js'), parent, isMain]);
  }

  const loaded = origLoad.apply(this, arguments);

  if (request === 'ee-core/storage') {
    const json = require(path.join(shimDir, 'json_config_storage.js'));
    loaded.connection = json.connection;
    return loaded;
  }

  if (request === 'ee-core') {
    class Controller {}
    class Service {
      constructor(ctx) {
        this.ctx = ctx || {};
      }
    }
    class Application {}
    loaded.Controller = Controller;
    loaded.Service = Service;
    loaded.Application = Application;
    return loaded;
  }

  if (request === 'ee-core/log') {
    const logger = loaded.logger;
    return {
      ...loaded,
      info: (...args) => logger.info(...args),
      error: (...args) => logger.error(...args),
      warn: (...args) => logger.warn(...args),
      debug: (...args) => logger.debug(...args),
    };
  }

  if (request === 'ee-core/config') {
    const { getConfig } = loaded;
    const utils = origLoad.apply(this, ['ee-core/utils', parent, isMain]);
    loaded.getValue = function getValue(keyPath) {
      const keys = keyPath.split('.');
      let c = getConfig();
      for (const k of keys) {
        if (c == null) return undefined;
        c = c[k];
      }
      return c;
    };
    loaded.isFileProtocol = utils.isFileProtocol;
    return loaded;
  }

  if (request === 'ee-core/electron') {
    if (!loaded.extra) {
      loaded.extra = { closeWindow: false };
    }
    return loaded;
  }

  if (request === 'ee-core/ps') {
    const { getBaseDir } = loaded;
    if (typeof loaded.getHomeDir !== 'function') {
      loaded.getHomeDir = getBaseDir;
    }
    loaded.isHotReload = () => false;
    return loaded;
  }

  return loaded;
};
