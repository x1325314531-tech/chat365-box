'use strict';

const request = require('../utils/request');
const { logger: Log } = require('ee-core/log');

/** 与 language.js 一致：主进程内存缓存 */
const CACHE_TTL_MS =  1000 * 60 * 120;

const AGENT_DICT_TYPES = ['box_agent_tone', 'box_agent_theme', 'box_agent_role', 'box_agent_models'];

/** @type {Record<string, { response: object|null, cachedAt: number, inflight: Promise|null }>} */
const dictCaches = Object.fromEntries(
  AGENT_DICT_TYPES.map((dictType) => [dictType, { response: null, cachedAt: 0, inflight: null }]),
);

const normalizeDictType = (dictType) => String(dictType || '').trim();

const getDictCacheBucket = (dictType) => {
  const key = normalizeDictType(dictType);
  if (!key) return null;
  if (!dictCaches[key]) {
    dictCaches[key] = { response: null, cachedAt: 0, inflight: null };
  }
  return dictCaches[key];
};

const isDictCacheFresh = (dictType) => {
  const bucket = getDictCacheBucket(dictType);
  if (!bucket) return false;
  const data = bucket.response?.data;
  return (
    bucket.response?.code === 200 &&
    Array.isArray(data) &&
    data.length > 0 &&
    bucket.cachedAt > 0 &&
    Date.now() - bucket.cachedAt < CACHE_TTL_MS
  );
};

/** 同步读取指定 dictType 缓存（未命中或过期返回 null） */
function getCachedDictData(dictType) {
  if (!isDictCacheFresh(dictType)) return null;
  return getDictCacheBucket(dictType)?.response || null;
}

/** 清除字典缓存；不传 dictType 时清空全部已知类型 */
function clearDictDataCache(dictType) {
  const key = normalizeDictType(dictType);
  if (!key) {
    Object.keys(dictCaches).forEach((type) => {
      dictCaches[type].response = null;
      dictCaches[type].cachedAt = 0;
      dictCaches[type].inflight = null;
    });
    return;
  }
  const bucket = getDictCacheBucket(key);
  if (!bucket) return;
  bucket.response = null;
  bucket.cachedAt = 0;
  bucket.inflight = null;
}

/**
 * 获取字典数据（带内存缓存 + 并发去重）。
 * @param {string} dictType box_agent_tone | box_agent_theme | box_agent_role
 * @param {boolean} [force=false] 为 true 时忽略缓存，强制请求
 * @returns {Promise<object>} API 原始响应 { code, data, msg }
 */
async function getDictData(dictType, force = false) {
  const key = normalizeDictType(dictType);
  if (!key) {
    return { code: 400, msg: 'dictType is required', data: [] };
  }

  const bucket = getDictCacheBucket(key);
  if (!force && isDictCacheFresh(key)) {
    return bucket.response;
  }
  if (bucket.inflight) {
    return bucket.inflight;
  }

  bucket.inflight = (async () => {
    try {
      const res = await request.get(`/app/dict/listData?dictType=${encodeURIComponent(key)}`);
      //Log.info('网络请求（getDictData）=》', res);
      if (res?.code === 200 && Array.isArray(res.data) && res.data.length) {
        bucket.response = res;
        bucket.cachedAt = Date.now();
        return res;
      }
      if (bucket.response) {
        Log.warn(`[dict.getDictData] ${key} 接口异常，返回过期缓存`);
        return bucket.response;
      }
      return res || { code: 500, msg: '字典数据为空', data: [] };
    } catch (error) {
      Log.error(`[dict.getDictData] ${key} 请求异常:`, error);
      if (bucket.response) {
        Log.warn(`[dict.getDictData] ${key} 请求失败，返回过期缓存`);
        return bucket.response;
      }
      return { code: 500, msg: error?.message || '网络请求失败', data: [] };
    }
  })();

  try {
    return await bucket.inflight;
  } finally {
    bucket.inflight = null;
  }
}

const getBoxAgentToneCached = () => getCachedDictData('box_agent_tone');
const getBoxAgentThemeCached = () => getCachedDictData('box_agent_theme');
const getBoxAgentRoleCached = () => getCachedDictData('box_agent_role');

const getBoxAgentTone = (force = false) => getDictData('box_agent_tone', force);
const getBoxAgentTheme = (force = false) => getDictData('box_agent_theme', force);
const getBoxAgentRole = (force = false) => getDictData('box_agent_role', force);
const getBoxAgentModelsCached = () => getCachedDictData('box_agent_models');
const getBoxAgentModels = (force = false) => getDictData('box_agent_models', force);

module.exports = {
  AGENT_DICT_TYPES,
  getDictData,
  getCachedDictData,
  clearDictDataCache,
  getBoxAgentToneCached,
  getBoxAgentThemeCached,
  getBoxAgentRoleCached,
  getBoxAgentModelsCached,
  getBoxAgentTone,
  getBoxAgentTheme,
  getBoxAgentRole,
  getBoxAgentModels,
};
