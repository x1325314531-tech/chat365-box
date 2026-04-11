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
    mode:'detach',
   activate: true
  };

  /**
   * 应用程序顶部菜单
   */
  config.openAppMenu =  true;

  /**
   * jobs
   */
  config.jobs = {
    messageLog: true
  };

  /** 本地联调可改为你机器上的后端地址（与 frontend/vite 代理 target 一致） */
  // config.apiBaseUrl = 'http://192.168.3.18:38080/box';

  return {
    ...config
  };
};
