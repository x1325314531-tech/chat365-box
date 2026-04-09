'use strict';
const { app: electronApp, shell } = require('electron');
const { logger } = require('ee-core/log');
const { getMainWindow } = require('ee-core/electron');
const fs = require('fs');
const path = require('path');
const axios = require('axios');

class UpdaterService {

    constructor() {
        this.downloading = false;
    }

    load() {
    }

    async checkUpdate() {
        logger.info('触发检查更新');
    }

    async download(args) {
        if (this.downloading) {
            logger.warn('已经有一个下载任务在进行中');
            return;
        }

        const { url } = args;
        if (!url) {
            logger.error('下载地址不能为空');
            return;
        }

        this.downloading = true;
        logger.info('开始下载更新包:', url);

        try {
            const tempDir = path.join(electronApp.getPath('temp'), 'chat365_updates');
            if (!fs.existsSync(tempDir)) {
                fs.mkdirSync(tempDir, { recursive: true });
            }

            const fileName = path.basename(url) || 'Chat365-update.exe';
            const filePath = path.join(tempDir, fileName);
            const writer = fs.createWriteStream(filePath);

            logger.info('准备发起 axios 请求...');
            const response = await axios({
                url,
                method: 'GET',
                responseType: 'stream',
                timeout: 60000,
                maxRedirects: 5,
            });

            const totalBytes = parseInt(response.headers['content-length'], 10) || 0;
            logger.info('响应成功, totalBytes:', totalBytes);

            let downloadedBytes = 0;
            let lastDownloadedBytes = 0;
            let startTime = Date.now();

            const progressInterval = setInterval(() => {
                if (!this.downloading) {
                    clearInterval(progressInterval);
                    return;
                }

                const now = Date.now();
                const duration = (now - startTime) / 1000;
                const chunkBytes = downloadedBytes - lastDownloadedBytes;
                const speedBytes = chunkBytes / (duration || 1);

                let speedText = '0.0MB/秒';
                if (speedBytes > 1024 * 1024) {
                    speedText = (speedBytes / (1024 * 1024)).toFixed(1) + 'MB/秒';
                } else if (speedBytes > 1024) {
                    speedText = (speedBytes / 1024).toFixed(1) + 'KB/秒';
                } else {
                    speedText = speedBytes.toFixed(0) + 'B/秒';
                }

                const percent = totalBytes > 0 ? Math.round((downloadedBytes / totalBytes) * 100) : 0;

                const content = {
                    status: 3,
                    percent: String(percent),
                    speed: speedText,
                    transferredSize: this.formatBytes(downloadedBytes),
                    totalSize: this.formatBytes(totalBytes),
                };

                this._sendToWindow(content);

                lastDownloadedBytes = downloadedBytes;
                startTime = now;
            }, 1000);

            response.data.on('data', (chunk) => {
                downloadedBytes += chunk.length;
            });

            response.data.pipe(writer);

            writer.on('finish', () => {
                this.downloading = false;
                clearInterval(progressInterval);
                logger.info('下载流任务结束, 已下载:', downloadedBytes);

                this._sendToWindow({
                    status: 4,
                    desc: '下载完成',
                    percent: '100',
                    transferredSize: this.formatBytes(downloadedBytes),
                    totalSize: this.formatBytes(totalBytes)
                });

                this.installApp(filePath);
            });

            writer.on('error', (err) => {
                this.downloading = false;
                clearInterval(progressInterval);
                logger.error('文件写入错误:', err);
                this._sendToWindow({ status: -1, error: '文件保存失败: ' + err.message });
            });

            response.data.on('error', (err) => {
                this.downloading = false;
                clearInterval(progressInterval);
                logger.error('下载响应流错误:', err);
                this._sendToWindow({ status: -1, error: '下载中断: ' + err.message });
            });

        } catch (error) {
            this.downloading = false;
            logger.error('下载初始化失败:', error);
            const msg = error.code === 'ECONNABORTED' ? '网络请求超时' : '网络连接失败';
            this._sendToWindow({ status: -1, error: msg });
        }
    }

    async relaunchApp() {
        logger.info('正在重启应用...');
        electronApp.relaunch();
        electronApp.quit();
    }

    async installApp(filePath) {
        logger.info('准备拉起安装程序:', filePath);
        try {
            if (!fs.existsSync(filePath)) {
                logger.error('安装包文件不存在:', filePath);
                return;
            }
            await shell.openPath(filePath);
            logger.info('安装程序已启动，即将退出当前应用');
            electronApp.quit();
        } catch (err) {
            logger.error('调起安装程序失败:', err);
        }
    }

    formatBytes(bytes) {
        if (!bytes || bytes <= 0 || isNaN(bytes)) return '0B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        const res = parseFloat((bytes / Math.pow(k, i)).toFixed(1));
        return res + sizes[i];
    }

    currentVersion() {
        return electronApp.getVersion();
    }

    _sendToWindow(content = {}) {
        const textJson = JSON.stringify(content);
        const channel = 'custom.app.updater';
        const win = getMainWindow();
        if (win && win.webContents) {
            win.webContents.send(channel, textJson);
        }
    }
}

UpdaterService.toString = () => '[class UpdaterService]';
const updaterService = new UpdaterService();
module.exports = { UpdaterService, updaterService };
