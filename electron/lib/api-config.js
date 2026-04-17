'use strict';

const { getConfig } = require('ee-core/config');

/**
 * 主进程 HTTP 与前端 axios（VITE_BASE_API / 代理）应指向同一后端，否则 box-token 会在错误域名校验失败。
 */
function getApiBaseUrl() {
  try {
    const cfg = getConfig();
    const url = cfg && cfg.apiBaseUrl;
    if (url && typeof url === 'string') {
      return url.replace(/\/$/, '');
    }
  } catch (e) {
    /* config 尚未加载或加载失败 */
  }

  // 兜底逻辑：根据环境变量判断环境，防止在打包后的 pre 环境下回退到 prod 或错误的硬编码
  const env = (process.env.EE_ENV || '').trim();
  if (env === 'pre') {
    return 'http://192.168.3.18:38080/box';
  }
  
  // 默认生产环境或本地开发环境的 fallback
  
  return 'http://192.168.3.18:38080/box';
}

module.exports = {
  getApiBaseUrl,
};
