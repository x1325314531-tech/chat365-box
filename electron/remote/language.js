'use strict';

const request = require('../utils/request');
const { logger: Log } = require('ee-core/log');

/** 主进程 referenceData 缓存（见 electron/remote/language.js、dict.js） */
const CACHE_TTL_MS =  1000 * 60 * 120;

let cachedLanguageResponse = null;
let languageListCachedAt = 0;
let inflightLanguageList = null;

const isLanguageCacheFresh = () => {
  const data = cachedLanguageResponse?.data;
  return (
    cachedLanguageResponse?.code === 200 &&
    Array.isArray(data) &&
    data.length > 0 &&
    languageListCachedAt > 0 &&
    Date.now() - languageListCachedAt < CACHE_TTL_MS
  );
};

/** 同步读取缓存（未命中或过期返回 null） */
function getCachedLanguages() {
  if (!isLanguageCacheFresh()) return null;
  return cachedLanguageResponse;
}

/** 清除语言列表缓存（登出、切换账号等场景可调用） */
function clearLanguageListCache() {
  cachedLanguageResponse = null;
  languageListCachedAt = 0;
  inflightLanguageList = null;
}

/**
 * 获取语言列表（带内存缓存 + 并发去重）。
 * @param {boolean} [force=false] 为 true 时忽略缓存，强制请求
 * @returns {Promise<object>} API 原始响应 { code, data, msg }
 */
async function getLanguages(force = false) {
  if (!force && isLanguageCacheFresh()) {
    return cachedLanguageResponse;
  }
  if (inflightLanguageList) {
    return inflightLanguageList;
  }

  inflightLanguageList = (async () => {
    try {
      const res = await request.get('/app/languageList/languageList');
      //Log.info('[language.getLanguages] response:', res?.code);
      if (res?.code === 200 && Array.isArray(res.data) && res.data.length) {
        cachedLanguageResponse = res;
        languageListCachedAt = Date.now();
        return res;
      }
      if (cachedLanguageResponse) {
        Log.warn('[language.getLanguages] 接口异常，返回过期缓存');
        return cachedLanguageResponse;
      }
      return res;
    } catch (error) {
      if (cachedLanguageResponse) {
        Log.warn('[language.getLanguages] 请求失败，返回过期缓存:', error?.message || error);
        return cachedLanguageResponse;
      }
      throw error;
    }
  })();

  try {
    return await inflightLanguageList;
  } finally {
    inflightLanguageList = null;
  }
}

 

module.exports = {
  getLanguages,
  getCachedLanguages,
  clearLanguageListCache 
};
