'use strict';

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow } = require('electron');

class DemoController {

  // 文本/对象回显（请求-响应）
  async echo(args) {
    return {
      status: true,
      message: 'echo ok',
      data: {
        serverTime: new Date().toISOString(),
        payload: args || null,
      },
    };
  }

  // 返回本地图片 base64（对象 + 大字段传输示例）
  async getSampleImage() {
    try {
      const imagePath = path.join(app.getAppPath(), 'public', 'images', 'chat365-logo-32.png');
      if (!fs.existsSync(imagePath)) {
        return { status: false, message: `image not found: ${imagePath}` };
      }
      const base64 = fs.readFileSync(imagePath).toString('base64');
      return {
        status: true,
        message: 'image loaded',
        data: {
          mime: 'image/png',
          dataUrl: `data:image/png;base64,${base64}`,
        },
      };
    } catch (error) {
      return { status: false, message: error.message || String(error) };
    }
  }

  // 主进程 -> 渲染进程主动推送（反向事件）
  async pushNotify(args) {
    const payload = {
      from: 'controller.demo.pushNotify',
      time: new Date().toISOString(),
      payload: args || {},
    };

    const focused = BrowserWindow.getFocusedWindow();
    const targetWin = focused || BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
    if (!targetWin || !targetWin.webContents) {
      return { status: false, message: 'no active window to push' };
    }

    targetWin.webContents.send('test-push-notify', payload);
    return { status: true, message: 'push sent', data: payload };
  }
}

DemoController.toString = () => '[class DemoController]';
module.exports = DemoController;
