'use strict';

const path = require('path');
const { app: electronApp } = require('electron');
const { Controller } = require('ee-core');
const Log = require('ee-core/log');
const Services = require('ee-core/services');
const Addon = require('ee-core/addon');
const Ps = require('ee-core/ps');
const Conf = require('ee-core/config');

/**
 * example
 * @class
 */
class ExampleController extends Controller {

  constructor(ctx) {
    super(ctx);
  }

  /**
   * test
   */
  async test (args, event) {
    const result = await Services.get('example').test('electron');
    Log.info('service result:', result);

    return 'hello electron-egg';
  }

  async addWindow(args, event) {
    const windowOptions = {
      type: args.type,
      content: args.content,
      windowName: args.windowName,
      windowTitle: args.windowTitle,
    };

    const winContentsId = this.createWindow(windowOptions);

    return winContentsId;
  }

  /**
   * 打开新窗口
   */
  createWindow (args) {
    const { type, content, windowName, windowTitle } = args;
    let contentUrl = null;
    if (type == 'html') {
      contentUrl = path.join('file://', electronApp.getAppPath(), content);
    } else if (type == 'web') {
      contentUrl = content;
    } else if (type == 'vue') {
      let addr = 'http://localhost:8080';
      if (Ps.isProd()) {
        const mainServer = Conf.getValue('mainServer');
        if (mainServer && Conf.isFileProtocol(mainServer.protocol)) {
          addr = mainServer.protocol + path.join(Ps.getHomeDir(), mainServer.indexPath);
        } else if (mainServer) {
          addr = mainServer.protocol + mainServer.host + ':' + mainServer.port;
        }
      }
      contentUrl = addr + content;
    } else {
      // some
    }
    console.log('contentUrl: ', contentUrl);
    let opt = {
      title: windowTitle
    };
    const win = Addon.get('window').create(windowName, opt);

    const winContentsId = win.webContents.id;

    win.loadURL(contentUrl);

    return winContentsId;
  }

}

ExampleController.toString = () => '[class ExampleController]';
module.exports = ExampleController;
