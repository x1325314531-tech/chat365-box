'use strict';

const { BrowserWindow } = require('electron');

/**
 * FaceBook 平台主进程侧能力（Ctr = controller 缩写，与 electron/scripts/FaceBook.js 注入脚本区分）。
 * IPC：controller.facebookCtr.*
 */
class FacebookCtrController {

  /**
   * 请求-响应示例：
   * ipc.invoke('controller.facebookCtr.echo', args)
   */
  async echo(args = {}) {
    return {
      status: true,
      message: 'controller.facebookCtr.echo ok',
      data: {
        serverTime: new Date().toISOString(),
        payload: args,
      },
    };
  }

  /**
   * 主进程主动推送示例：
   * invoke 本方法后，由主进程向当前主窗口发送事件，前端 ipc.on 监听。
   */
  async pushToFrontend(args = {}) {
    const payload = {
      from: 'controller.facebookCtr.pushToFrontend',
      time: new Date().toISOString(),
      data: args,
    };

    const focused = BrowserWindow.getFocusedWindow();
    const targetWin = focused || BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
    if (!targetWin || !targetWin.webContents) {
      return { status: false, message: 'no active window to push' };
    }

    targetWin.webContents.send('facebook-main-push', payload);
    return { status: true, message: 'push sent', data: payload };
  }
}

FacebookCtrController.toString = () => '[class FacebookCtrController]';
module.exports = FacebookCtrController;
