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
