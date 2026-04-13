'use strict';

const { app: electronApp } = require('electron');
const { logger: Log } = require('ee-core/log');

const { Service } = require('../../lib/framework');
const { getSystemFeatureConfig } = require('./config');

class AwakenService extends Service {
  constructor(ctx) {
    super(ctx);
    this.protocol = '';
    this.initialized = false;
  }

  init() {
    const cfg = getSystemFeatureConfig('awaken');
    if (cfg.enable === false) {
      return;
    }

    this.protocol = cfg.protocol || '';
    if (!this.protocol || this.initialized) {
      return;
    }

    Log.info('[system:awaken] init');
    this.initialized = true;
    electronApp.setAsDefaultProtocolClient(this.protocol);

    this.handleArgv(process.argv);
    electronApp.on('second-instance', (event, argv) => {
      if (process.platform === 'win32') {
        this.handleArgv(argv);
      }
    });

    electronApp.on('open-url', (event, urlStr) => {
      this.handleUrl(urlStr);
    });
  }

  handleArgv(argv) {
    const offset = electronApp.isPackaged ? 1 : 2;
    const url = argv.find((arg, i) => i >= offset && arg.startsWith(this.protocol));
    this.handleUrl(url);
  }

  handleUrl(awakeUrlStr) {
    if (!awakeUrlStr) {
      return;
    }
    const { hostname, pathname, search } = new URL(awakeUrlStr);
    Log.info('[system:awaken] awakeUrlInfo:', {
      urlStr: awakeUrlStr,
      urlHost: hostname,
      urlPath: pathname,
      urlParams: search && search.slice(1),
    });
  }
}

AwakenService.toString = () => '[class AwakenService]';
module.exports = AwakenService;
