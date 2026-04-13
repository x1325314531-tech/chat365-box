'use strict';

const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { getUpdaterService } = require('../lib/runtime');

/**
 * Updater
 * @class
 */
class UpdaterController extends Controller {

    constructor(ctx) {
        super(ctx);
    }

    /**
     * 获取应用基础信息
     */
    appInfo() {
        const appInfo = {
            currentVersion: ""
        }
        appInfo.currentVersion = getUpdaterService().currentVersion();
        Log.info('当前版本信息：', appInfo.currentVersion);
        return appInfo;
    }

    /**
     * 检查是否有新版本
     */
    checkForUpdater() {
        getUpdaterService().checkUpdate();
        return;
    }

    /**
     * 下载新版本
     */
    downloadApp(args) {
        getUpdaterService().download(args);
        return;
    }

    /**
     * 安装新版本
     */
    relaunchApp() {
        getUpdaterService().relaunchApp();
        return;
    }
}

UpdaterController.toString = () => '[class UpdaterController]';
module.exports = UpdaterController;
