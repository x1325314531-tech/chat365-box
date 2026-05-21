/**
 * 翻译设置等处共用数据：内存缓存（进程内），避免每次打开抽屉都请求。
 * 含：语言列表、AI 模型字典（box_agent_models）。不落 localStorage。
 * 有效期 120 分钟，过期后自动重新请求；force=true 立即刷新。
 */
import { get } from '@/utils/request';

/** 缓存有效期（毫秒） */
const CACHE_TTL_MS = 120 * 60 * 1000;

/* ---------- 语言列表 ---------- */
let cachedLanguageList = null;
let languageListCachedAt = 0;
let inflightLanguageList = null;

const isLanguageCacheFresh = () =>
  Array.isArray(cachedLanguageList) &&
  cachedLanguageList.length > 0 &&
  languageListCachedAt > 0 &&
  Date.now() - languageListCachedAt < CACHE_TTL_MS;

export function getCachedTranslationLanguageList() {
  if (!isLanguageCacheFresh()) return null;
  return cachedLanguageList;
}

/**
 * @param {boolean} [force] 为 true 时忽略缓存与有效期，重新请求
 * @returns {Promise<Array|null>}
 */
export async function loadTranslationLanguageList(force = false) {
  if (!force && isLanguageCacheFresh()) {
    return cachedLanguageList;
  }
  if (inflightLanguageList) {
    return inflightLanguageList;
  }
  inflightLanguageList = (async () => {
    try {
      const res = await get('/app/languageList/languageList');
      if (res?.code === 200 && Array.isArray(res.data) && res.data.length) {
        cachedLanguageList = res.data;
        languageListCachedAt = Date.now();
      }
    } catch (_) {
      /* keep previous */
    }
    return cachedLanguageList;
  })();
  try {
    return await inflightLanguageList;
  } finally {
    inflightLanguageList = null;
  }
}

/* ---------- AI 模型（dictType=box_agent_models）---------- */
let cachedModelOptions = null;
let modelOptionsCachedAt = 0;
let inflightModelOptions = null;

const isModelCacheFresh = () =>
  Array.isArray(cachedModelOptions) &&
  cachedModelOptions.length > 0 &&
  modelOptionsCachedAt > 0 &&
  Date.now() - modelOptionsCachedAt < CACHE_TTL_MS;

/** @returns {Array<{label:string,value:string}>|null} */
export function getCachedBoxAgentModelOptions() {
  if (!isModelCacheFresh()) return null;
  return cachedModelOptions;
}

/**
 * @param {boolean} [force]
 * @returns {Promise<Array<{label:string,value:string}>|null>}
 */
export async function loadBoxAgentModelOptions(force = false) {
  if (!force && isModelCacheFresh()) {
    return cachedModelOptions;
  }
  if (inflightModelOptions) {
    return inflightModelOptions;
  }
  inflightModelOptions = (async () => {
    try {
      const res = await get('/app/dict/listData?dictType=box_agent_models');
      if (res?.code === 200 && Array.isArray(res.data)) {
        cachedModelOptions = res.data.map((item) => ({
          label: item.dictLabel,
          value: item.dictValue,
        }));
        modelOptionsCachedAt = Date.now();
      }
    } catch (_) {
      /* keep previous */
    }
    return cachedModelOptions;
  })();
  try {
    return await inflightModelOptions;
  } finally {
    inflightModelOptions = null;
  }
}

/* ---------- AI 情感字典（box_agent_tone / theme / role）---------- */
const AGENT_DICT_TYPES = ['box_agent_tone', 'box_agent_theme', 'box_agent_role'];

/** @type {Record<string, { data: Array|null, at: number, inflight: Promise|null }>} */
const dictCaches = Object.fromEntries(
  AGENT_DICT_TYPES.map((t) => [t, { data: null, at: 0, inflight: null }]),
);

const isDictCacheFresh = (dictType) => {
  const c = dictCaches[dictType];
  if (!c) return false;
  return (
    Array.isArray(c.data) &&
    c.data.length > 0 &&
    c.at > 0 &&
    Date.now() - c.at < CACHE_TTL_MS
  );
};

/** @returns {Array<{label:string,value:string}>|null} */
export function getCachedBoxAgentDictOptions(dictType) {
  if (!isDictCacheFresh(dictType)) return null;
  return dictCaches[dictType].data;
}

/**
 * @param {string} dictType box_agent_tone | box_agent_theme | box_agent_role
 * @param {boolean} [force]
 * @returns {Promise<Array<{label:string,value:string}>|null>}
 */
export async function loadBoxAgentDictOptions(dictType, force = false) {
  console.log('参数',dictCaches, dictType);
  const cache = dictCaches[dictType];
  console.log('本地存储', cache);
  
  if (!cache) return null;
  if (!force && isDictCacheFresh(dictType)) {
    return cache.data;
  }
  if (cache.inflight) {
    return cache.inflight;
  }
  cache.inflight = (async () => {
    try {
      const res = await get(`/app/dict/listData?dictType=${dictType}`);
      if (res?.code === 200 && Array.isArray(res.data)) {
        cache.data = res.data.map((item) => ({
          label: item.dictLabel,
          value: item.dictValue,
        }));
        cache.at = Date.now();
      }
    } catch (_) {
      /* keep previous */
    }
    return cache.data;
  })();
  try {
    return await cache.inflight;
  } finally {
    cache.inflight = null;
  }
}

export const getCachedBoxAgentToneOptions = () => getCachedBoxAgentDictOptions('box_agent_tone');
export const loadBoxAgentToneOptions = (force) => loadBoxAgentDictOptions('box_agent_tone', force);
export const getCachedBoxAgentThemeOptions = () => getCachedBoxAgentDictOptions('box_agent_theme');
export const loadBoxAgentThemeOptions = (force) => loadBoxAgentDictOptions('box_agent_theme', force);
export const getCachedBoxAgentRoleOptions = () => getCachedBoxAgentDictOptions('box_agent_role');
export const loadBoxAgentRoleOptions = (force) => loadBoxAgentDictOptions('box_agent_role', force);
