/**
 * 翻译设置等处共用数据：内存缓存（进程内、刷新页面前有效），避免每次打开抽屉都请求。
 * 含：语言列表、AI 模型字典（box_agent_models）。不落 localStorage；需强刷可传 force。
 */
import { get } from '@/utils/request';

/* ---------- 语言列表 ---------- */
let cachedLanguageList = null;
let inflightLanguageList = null;

export function getCachedTranslationLanguageList() {
  return cachedLanguageList;
}

/**
 * @param {boolean} [force] 为 true 时忽略缓存重新请求
 * @returns {Promise<Array|null>}
 */
export async function loadTranslationLanguageList(force = false) {
  if (!force && Array.isArray(cachedLanguageList) && cachedLanguageList.length) {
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
let inflightModelOptions = null;

/** @returns {Array<{label:string,value:string}>|null} */
export function getCachedBoxAgentModelOptions() {
  return cachedModelOptions;
}

/**
 * @param {boolean} [force]
 * @returns {Promise<Array<{label:string,value:string}>|null>}
 */
export async function loadBoxAgentModelOptions(force = false) {
  if (!force && Array.isArray(cachedModelOptions) && cachedModelOptions.length) {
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
