'use strict';

/**
 * 开发环境配置，覆盖 config.default.js
 */
module.exports = (appInfo) => {
  const config = {};

  /**
   * 开发者工具
   */
  config.openDevTools = {
    // mode: 'undocked'
    mode: 'detach',
    activate: true
  };

  /**
   * 应用程序顶部菜单
   */
  config.openAppMenu = true;

  /**
   * jobs
   */
  config.jobs = {
    messageLog: true
  };

  /** 开发环境主进程 HTTP 根地址，需与 frontend/vite 代理 target 保持一致 */
  config.apiBaseUrl = 'https://chat365.cc/api/box';

  return {
    ...config
  };
};
