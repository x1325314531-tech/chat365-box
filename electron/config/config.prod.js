'use strict';

/**
 * 生产环境配置，覆盖 config.default.js
 */
module.exports = (appInfo) => {
  const config = {};

  /**
   * 开发者工具
   */
  config.openDevTools = false;

  /**
   * 应用程序顶部菜单
   */
  config.openAppMenu = false;

  /**
   * jobs
   */
  config.jobs = {
    messageLog: true
  };

  /** 生产环境主进程 HTTP 根路径 */
  // config.apiBaseUrl = 'https://chat365.cc/api/box';
config.apiBaseUrl='http://192.168.3.18:38080/box'

  return {
    ...config
  };
};
