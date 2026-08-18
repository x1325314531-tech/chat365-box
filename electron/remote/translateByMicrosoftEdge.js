'use strict';

const axios = require('axios');
const os = require('os');
const { loadLog } = require('ee-core/log');

let microsoftTranslateLog = null;
/** 获取微软翻译专用日志器 */
const getMicrosoftTranslateLog = () => {
  if (!microsoftTranslateLog) {
    microsoftTranslateLog = loadLog().get('microsoftTranslateLogger');
  }
  return microsoftTranslateLog;
};

const MICROSOFT_TRANSLATE_BASE_URL = 'https://edge.microsoft1.com/translate/translatetext';

/** 把系统语言码转成微软接口语言码 */
const mapToMicrosoftLang = (code, fallback = 'zh-Hans') => {
  const raw = String(code || '').trim();
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
  const mapping = {
    zh: 'zh-Hans',
    'zh-cn': 'zh-Hans',
    'zh-hans': 'zh-Hans',
    'zh-tw': 'zh-Hant',
    'zh-hk': 'zh-Hant',
    'zh-hant': 'zh-Hant',
    en: 'en',
    'en-us': 'en',
    'en-gb': 'en-GB',
    ja: 'ja',
    ko: 'ko',
    fr: 'fr',
    de: 'de',
    es: 'es',
    ru: 'ru',
    pt: 'pt',
    vi: 'vi',
    th: 'th',
    id: 'id',
    ar: 'ar',
    it: 'it',
    nl: 'nl',
    pl: 'pl',
    tr: 'tr',
    hi: 'hi',
  };
  if (mapping[lower]) return mapping[lower];
  if (/^zh-hans/i.test(raw)) return 'zh-Hans';
  if (/^zh-hant/i.test(raw)) return 'zh-Hant';
  return raw;
};

/** 组装微软翻译请求头 */
const buildHeaders = () => {
  const platform = os.platform();
  const release = os.release();
  const arch = os.arch() === 'arm64' ? 'arm64' : 'x86_64';
  const meshOs = platform === 'win32' ? 'Windows' : platform === 'darwin' ? 'macOS' : 'Linux';

  return {
    Host: 'edge.microsoft.com',
    Connection: 'keep-alive',
    'sec-ch-ua-platform': '"Windows"',
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36',
    'sec-ch-ua': '"Not=A?Brand";v="99", "Google Chrome";v="151", "Chromium";v="151"',
    'Content-Type': 'application/json',
    'sec-ch-ua-mobile': '?0',
    Accept: '*/*',
    'Sec-Mesh-Client-Edge-Version': '151.0.4129.78',
    'Sec-Mesh-Client-Edge-Channel': 'stable',
    'Sec-Mesh-Client-OS': meshOs,
    'Sec-Mesh-Client-OS-Version': release,
    'Sec-Mesh-Client-Arch': arch,
    'Sec-Mesh-Client-WebView': '0',
    Origin: 'https://www.google.com.hk',
    'X-Edge-Shopping-Flag': '1',
    'Sec-Fetch-Site': 'cross-site',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Dest': 'empty',
    Referer: 'https://www.google.com.hk/',
    'Accept-Encoding': 'gzip, deflate, br, zstd',
    'Accept-Language': 'en-GB,en;q=0.9,zh-CN;q=0.8,zh;q=0.7,en-US;q=0.6',
  };
};

/** 从微软单条响应里取出译文 */
const extractTranslatedText = (item) => {
  const list = item?.translations;
  if (!Array.isArray(list) || !list.length) return '';
  return String(list[0]?.text || '').trim();
};

/** 统计字符串数组总字数 */
const countChars = (list) => list.reduce((sum, text) => sum + String(text || '').length, 0);

/** 记录一次翻译成功日志 */
const logTranslateSuccess = (sourceTexts, translations, toLang, extra = '') => {
  getMicrosoftTranslateLog().info(`[translateByMicrosoftEdge] success: count=${sourceTexts.length} sourceChars=${countChars(sourceTexts)} translatedChars=${countChars(translations)} toLang=${toLang} ${extra}`.trim());
};

/* ---------- 进程内 LRU 缓存：按「目标语言 + 单条原文」命中，失败不入缓存 ---------- */
const TRANSLATE_CACHE_MAX = 2000;
const translateCache = new Map();

/** 生成缓存 key：目标语言 + 原文 */
const buildCacheKey = (toLang, text) => `${toLang}\0${text}`;

/** 读取单条缓存，命中则提到最近使用 */
const getCachedTranslation = (toLang, text) => {
  const key = buildCacheKey(toLang, text);
  if (!translateCache.has(key)) return '';
  const cached = translateCache.get(key);
  translateCache.delete(key);
  translateCache.set(key, cached);
  return cached;
};

/** 写入单条缓存，超过 2000 条淘汰最久未用的 */
const setCachedTranslation = (toLang, text, translated) => {
  const value = String(translated || '').trim();
  if (!text || !value) return;
  const key = buildCacheKey(toLang, text);
  if (translateCache.has(key)) translateCache.delete(key);
  translateCache.set(key, value);
  while (translateCache.size > TRANSLATE_CACHE_MAX) {
    const oldestKey = translateCache.keys().next().value;
    translateCache.delete(oldestKey);
  }
};

/** 按条拆分数组：命中直接填结果，未命中待请求，重复原文只请求一次 */
const splitTextsByCache = (texts, toLang) => {
  const results = new Array(texts.length).fill('');
  const missIndexes = [];
  const missTexts = [];
  const missSeen = new Map();
  let hitCount = 0;

  texts.forEach((text, index) => {
    const cached = getCachedTranslation(toLang, text);
    if (cached) {
      results[index] = cached;
      hitCount += 1;
      return;
    }
    if (missSeen.has(text)) {
      missSeen.get(text).push(index);
      return;
    }
    missSeen.set(text, [index]);
    missIndexes.push(index);
    missTexts.push(text);
  });

  return { results, missIndexes, missTexts, missSeen, hitCount };
};

/** 把微软返回的 miss 译文写回结果数组并入缓存 */
const writeMissTranslationsToCache = ({ missTexts, missIndexes, missSeen, results, toLang, data }) => {
  missTexts.forEach((text, missIndex) => {
    const translated = extractTranslatedText(data?.[missIndex]);
    const indexes = missSeen.get(text) || [missIndexes[missIndex]];
    indexes.forEach((bodyIndex) => {
      results[bodyIndex] = translated;
    });
    setCachedTranslation(toLang, text, translated);
  });
};

/* ---------- 微软请求 ---------- */
/** 向微软接口请求未缓存的原文数组 */
const requestMicrosoftTranslate = async (missTexts, toLang) => {
  const url = `${MICROSOFT_TRANSLATE_BASE_URL}?from=&to=${encodeURIComponent(toLang)}&isEnterpriseClient=false`;
  const response = await axios.post(url, missTexts, {
    headers: buildHeaders(),
    timeout: 30000,
    validateStatus: () => true,
  });

  if (response.status < 200 || response.status >= 300) {
    getMicrosoftTranslateLog().warn(`[translateByMicrosoftEdge] HTTP error: ${response.status} ${String(response.data || '').slice(0, 300)}`);
    return { success: false, msg: `Microsoft 翻译 HTTP ${response.status}` };
  }

  if (!Array.isArray(response.data)) {
    getMicrosoftTranslateLog().warn(`[translateByMicrosoftEdge] invalid response: ${typeof response.data} ${String(response.data || '').slice(0, 300)}`);
    return { success: false, msg: 'Microsoft 翻译响应格式异常' };
  }

  return { success: true, data: response.data };
};

/** 批量翻译：已缓存的复用，未命中的才请求微软 */
async function translateBatch(texts, { toLang } = {}) {
  const body = (Array.isArray(texts) ? texts : [])
    .map((text) => String(text || ''))
    .filter((text) => text.trim());
  if (!body.length) {
    return { success: true, data: [] };
  }

  const targetLang = mapToMicrosoftLang(toLang);
  const split = splitTextsByCache(body, targetLang);
  const { results, missTexts, hitCount } = split;

  if (!missTexts.length) {
    logTranslateSuccess(body, results, targetLang, `cacheHit=${hitCount} cacheMiss=0`);
    return { success: true, data: results };
  }

  try {
    const remote = await requestMicrosoftTranslate(missTexts, targetLang);
    if (!remote.success) {
      if (!hitCount) return { success: false, msg: remote.msg };
      getMicrosoftTranslateLog().warn(`[translateByMicrosoftEdge] miss request failed, keep cache hits: cacheHit=${hitCount} cacheMiss=${missTexts.length} ${remote.msg}`);
      return { success: true, data: results };
    }

    writeMissTranslationsToCache({ ...split, toLang: targetLang, data: remote.data });
    logTranslateSuccess(body, results, targetLang, `cacheHit=${hitCount} cacheMiss=${missTexts.length}`);
    return { success: true, data: results };
  } catch (error) {
    const errMsg = error?.message || error;
    if (!hitCount) {
      getMicrosoftTranslateLog().error(`[translateByMicrosoftEdge] request failed: ${errMsg}`);
      return { success: false, msg: error?.message || 'Microsoft 翻译请求失败' };
    }
    getMicrosoftTranslateLog().error(`[translateByMicrosoftEdge] request failed, keep cache hits: cacheHit=${hitCount} cacheMiss=${missTexts.length} ${errMsg}`);
    return { success: true, data: results };
  }
}

module.exports = {
  translateBatch,
  mapToMicrosoftLang,
};
