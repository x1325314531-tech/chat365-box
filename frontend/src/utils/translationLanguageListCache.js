/**
 * 翻译设置等处共用的语言列表：内存缓存（进程内、刷新页面前有效），避免每次打开抽屉都请求。
 * 不落 localStorage：列表随服务端变更时，用户重启应用或刷新即可拿到新数据；需要强刷可传 force。
 */
import { get } from '@/utils/request';

let cachedList = null;
let inflightPromise = null;

export function getCachedTranslationLanguageList() {
  return cachedList;
}

/**
 * @param {boolean} [force] 为 true 时忽略缓存重新请求
 * @returns {Promise<Array|null>}
 */
export async function loadTranslationLanguageList(force = false) {
  if (!force && Array.isArray(cachedList) && cachedList.length) {
    return cachedList;
  }
  if (inflightPromise) {
    return inflightPromise;
  }
  inflightPromise = (async () => {
    try {
      const res = await get('/app/languageList/languageList');
      if (res?.code === 200 && Array.isArray(res.data) && res.data.length) {
        cachedList = res.data;
      }
    } catch (_) {
      /* keep previous cachedList if any */
    }
    return cachedList;
  })();
  try {
    return await inflightPromise;
  } finally {
    inflightPromise = null;
  }
}
