'use strict';

const path = require('path');
const { getBaseDir } = require('ee-core/ps');

module.exports = () => {
  return {
    openDevTools: false,
    singleLock: true,
    windowsOption: {
      title: 'Chat365',
      width: 1400,
      height: 780,
      minWidth: 1200,
      minHeight: 780,
      webPreferences: {
        contextIsolation: false,
        nodeIntegration: true,
        devTools: true,
      },
      frame: false,
      show: false,
      icon: path.join(getBaseDir(), 'public', 'images', 'chat365-logo-32.png'),
    },
    logger: {
      level: 'INFO',
      outputJSON: false,
      appLogName: 'ee.log',
      coreLogName: 'ee-core.log',
      errorLogName: 'ee-error.log'
    },
    remote: {
      enable: false,
      url: 'http://electron-egg.kaka996.com/'
    },
    socketServer: {
      enable: false,
      port: 7070,
      path: "/socket.io/",
      connectTimeout: 45000,
      pingTimeout: 30000,
      pingInterval: 25000,
      maxHttpBufferSize: 1e8,
      transports: ["polling", "websocket"],
      cors: {
        origin: true,
      },
      channel: 'socket-channel'
    },
    httpServer: {
      enable: false,
      https: {
        enable: false,
        key: '/public/ssl/localhost+1.key',
        cert: '/public/ssl/localhost+1.pem'
      },
      host: '127.0.0.1',
      port: 7071,
    },
    mainServer: {
      indexPath: '/public/dist/index.html',
      // 与前端 ipc.invoke('controller.login.xxx') 一致；'/' 会导致频道变为 controller/login/xxx 而无法匹配
      channelSeparator: '.',
    },
    jobs: {
      messageLog: true
    },
    addons: {
      window: {
        enable: true,
      },
      tray: {
        enable: true,
        title: 'Chat365',
        icon: 'public/images/chat365-tray.png'
      },
      security: {
        enable: true,
      },
      awaken: {
        enable: true,
        protocol: 'ee',
        args: []
      },
      autoUpdater: {
        enable: true,
        windows: false,
        macOS: false,
        linux: false,
        options: {
          provider: 'generic',
          url: 'http://kodo.qiniu.com/'
        },
        force: false,
      }
    },
  };
};
