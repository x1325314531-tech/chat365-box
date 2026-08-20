'use strict';

const path = require('path');
const dayjs = require('dayjs');
const { app: electronApp } = require('electron');

const formatLogDayKey = () => dayjs().format('YYYYMMDD');

/**
 * 默认配置（V4 loader 传入 appInfo，含 baseDir）
 */
module.exports = (appInfo) => {

  const config = {};
  const baseDir = appInfo.baseDir || appInfo.root;

  /**
   * 开发者工具
   */
  config.openDevTools = false;

  /**
   * 应用程序顶部菜单
   */
  config.openAppMenu = false;

  /**
   * 主窗口
   */
  config.windowsOption = {
    title: 'Chat365',
    width: 1400,
    height: 780,
    minWidth: 1200,
    minHeight: 780,
    webPreferences: {
      //webSecurity: false,
      contextIsolation: false, // false -> 可在渲染进程中使用electron的api，true->需要bridge.js(contextBridge)
      nodeIntegration: true,
      devTools: true,
      //preload: path.join(appInfo.baseDir, 'preload', 'bridge.js'),
    },
    frame: false,
    show: false,
    icon: path.join(baseDir, 'public', 'images', 'chat365-logo-32.png'),
  };

  /**
   * ee框架日志
   */


  config.logger = {
    dir: path.join(electronApp.getPath('userData'), 'logs'),
    encoding: 'utf8',
    level: 'INFO',
    outputJSON: false,
    buffer: true,
    enablePerformanceTimer: false,
    rotator: 'day',
    appLogName: 'ee.log',
    coreLogName: 'ee-core.log',
    errorLogName: 'ee-error.log'
  }

  config.customLogger = {
    microsoftTranslateLogger: {
      file: `translate-microsoft-${formatLogDayKey()}.log`,
      level: 'INFO',
      consoleLevel: 'NONE',
    },
    googleTranslateLogger: {
      file: `translate-google-${formatLogDayKey()}.log`,
      level: 'INFO',
      consoleLevel: 'NONE',
    },
    aiReplyLogger: {
      file: `ai-reply-${formatLogDayKey()}.log`,
      level: 'INFO',
      consoleLevel: 'NONE',
    },
  };

  /**
   * V4 远程模式配置
   */
  config.remote = {
    enable: false,
    url: 'http://electron-egg.kaka996.com/'
  };

  /**
   * 内置socket服务
   */
  config.socketServer = {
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
    channel: 'c1'
  };

  /**
   * 内置http服务
   */
  config.httpServer = {
    enable: false,
    https: {
      enable: false,
      key: '/public/ssl/localhost+1.key',
      cert: '/public/ssl/localhost+1.pem'
    },
    host: '127.0.0.1',
    port: 7071,
    cors: {
      origin: "*"
    },
    body: {
      multipart: true,
      formidable: {
        keepExtensions: true
      }
    },
    filterRequest: {
      uris: [
        'favicon.ico'
      ],
      returnData: ''
    }
  };

  /**
   * 主进程
   */
  config.mainServer = {
    protocol: 'file://',
    indexPath: '/public/dist/index.html',
    /** 与前端 ipc.invoke('controller.window.xxx') 一致；V4 默认 '/' 会注册为 controller/window/xxx 导致无 handler */
    channelSeparator: '.',
  };

  /**
   * 硬件加速
   */
  config.hardGpu = {
    enable: true
  };

  /**
   * 异常捕获
   */
  config.exception = {
    mainExit: false,
    childExit: true,
    rendererExit: true,
  };

  /**
   * jobs
   */
  config.jobs = {
    messageLog: true
  };

  /**
   * 系统能力
   */
  config.system = {
    window: {
      enable: true,
    },
    tray: {
      enable: true,
      title: 'Chat365',
      icon: '/public/images/chat365-tray.png'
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
  };

  /**
   * 主进程 axios 根地址（须与前端 VITE_BASE_API / vite 代理一致）
   * 生产环境由 config.prod.js 覆盖为线上 API
   */
  config.apiBaseUrl = 'https://chat365.cc/api/box';

  /**
   * 系统 Chrome 登录桥接（密码登录在 Electron 内被风控时使用）
   * - platforms: 允许启用的平台 key（小写），默认仅 x；其它平台不要加入除非确认需要
   * - singleInstance: 同时只允许一个登录窗，避免连点会话反复弹窗
   * - enableForceChromeOpenUrl: 是否强制打开 forceChromeOpenUrl（测代理用；正式环境保持 false）
   */
  config.systemChromeLogin = {
    enable: true,
    platforms: ['x'],
    singleInstance: true,
    timeoutMs: 5 * 60 * 1000,
    windowTitlePrefix: 'Chat365 登录',
    enableForceChromeOpenUrl: false,
    forceChromeOpenUrl:
      'https://qifu.baidu.com/?activeKey=SEARCH_IP&trace=apistore_ip_aladdin&activeId=SEARCH_IP_ADDRESS&ip=',
  };

  return {
    ...config
  };
}
