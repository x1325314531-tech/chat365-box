'use strict';

const { logger } = require('ee-core/log');
const { updaterService } = require('../service/updater');

class UpdaterController {

    appInfo() {
        const appInfo = {
            currentVersion: updaterService.currentVersion()
        };
        logger.info('当前版本信息：', appInfo.currentVersion);
        return appInfo;
    }

    checkForUpdater() {
        updaterService.checkUpdate();
    }

    downloadApp(args) {
        updaterService.download(args);
    }

    relaunchApp() {
        updaterService.relaunchApp();
    }
}

UpdaterController.toString = () => '[class UpdaterController]';
module.exports = UpdaterController;
