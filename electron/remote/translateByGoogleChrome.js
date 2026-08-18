'use strict';

const axios = require('axios');
const { loadLog } = require('ee-core/log');

let googleTranslateLog = null;
/** 获取 Google 翻译专用日志器 */
const getGoogleTranslateLog = () => {
  if (!googleTranslateLog) {
    googleTranslateLog = loadLog().get('googleTranslateLogger');
  }
  return googleTranslateLog;
};

const GOOGLE_TRANSLATE_URL = 'https://translate-pa.googleapis.com/v1/translateHtml';
const GOOGLE_API_KEYS = [
  process.env.GOOGLE_TRANSLATE_API_KEY || 'AIzaSyATBXajvzQLTDHEQbcpq0Ihe0vWDHmO520',
];
const HEADER_MODES = ['minimal', 'full'];
const MAX_RETRIES = 1;
const RETRY_BASE_DELAY_MS = 1000;
const RETRY_JITTER_MAX_MS = 400;
const REQUEST_TIMEOUT_MS = 30000;
const BATCH_SIZE = 50;

/** 把系统语言码转成 Google 接口语言码 */
const mapToGoogleLang = (code, fallback = 'zh-CN') => {
  const raw = String(code || '').trim();
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
  const mapping = {
    zh: 'zh-CN',
    'zh-cn': 'zh-CN',
    'zh-hans': 'zh-CN',
    'zh-tw': 'zh-TW',
    'zh-hk': 'zh-TW',
    'zh-hant': 'zh-TW',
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
  if (/^zh-hans/i.test(raw)) return 'zh-CN';
  if (/^zh-hant/i.test(raw)) return 'zh-TW';
  return raw;
};

/** 源语言：空值必须用 auto，空字符串会被接口判为 invalid argument */
const mapToGoogleSourceLang = (code) => {
  const raw = String(code || '').trim();
  if (!raw || raw.toLowerCase() === 'auto') return 'auto';
  return mapToGoogleLang(raw, 'auto');
};

/** 组装 Google translateHtml 请求头 */
const buildHeaders = (apiKey, mode = 'minimal') => {
  if (mode === 'full') {
    return {
      Host: 'translate-pa.googleapis.com',
      Connection: 'keep-alive',
      'X-goog-api-key': apiKey,
      'sec-ch-ua-platform': '"Windows"',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36',
      'sec-ch-ua': '"Not=A?Brand";v="99", "Google Chrome";v="151", "Chromium";v="151"',
      'Content-Type': 'application/json+protobuf',
      'sec-ch-ua-mobile': '?0',
      Accept: '*/*',
      Origin: 'https://www.google.com.hk',
      'X-Browser-Channel': 'stable',
      'X-Browser-Year': '2026',
      'X-Browser-Validation': 'UnE0jsLmyOUuqSXxegAkM63DjAc=',
      'X-Browser-Copyright': 'Copyright 2026 Google LLC. All Rights Reserved.',
      'X-Client-Data': 'CKmdygEIlKHLAQiFoM0BCLnCzwEIh9OUMAjt35QwGIe7zwEYrN+UMA==',
      'Sec-Fetch-Site': 'cross-site',
      'Sec-Fetch-Mode': 'cors',
      'Sec-Fetch-Dest': 'empty',
      Referer: 'https://www.google.com.hk/',
      'Accept-Encoding': 'gzip, deflate, br, zstd',
      'Accept-Language': 'en-US,en;q=0.9',
    };
  }
  return {
    'Content-Type': 'application/json+protobuf',
    'X-goog-api-key': apiKey,
    Origin: 'https://www.google.com.hk',
    Referer: 'https://www.google.com.hk/',
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36',
  };
};

/** 组装 Google translateHtml 请求体 */
const buildBody = (texts, fromLang, toLang) => [[texts, fromLang, toLang], 'te_lib'];

/** 从 Google 响应里取出译文数组 */
const extractTranslations = (data) => {
  if (!Array.isArray(data) || !data.length) return [];
  const first = data[0];
  if (Array.isArray(first)) {
    if (first.length && typeof first[0] === 'string') return first.map((x) => String(x));
    if (first.length && Array.isArray(first[0])) return first[0].map((x) => String(x));
  }
  return [];
};

/** 校验译文数量与内容是否合理 */
const validateTranslation = (srcList, dstList) => {
  if (dstList.length !== srcList.length) {
    return { ok: false, msg: `译文数量不匹配: 期望 ${srcList.length}，实际 ${dstList.length}` };
  }
  let unchanged = 0;
  srcList.forEach((src, i) => {
    if (String(src).trim() === String(dstList[i] || '').trim()) unchanged += 1;
  });
  if (srcList.length >= 2 && unchanged === srcList.length) {
    return { ok: false, msg: '全部文本未变化，疑似翻译失败' };
  }
  return { ok: true, msg: 'ok' };
};

/** 判断 HTTP/API 响应是否应重试 */
const looksLikeRejection = (httpStatus, bodyText, parsed) => {
  const lower = String(bodyText || '').toLowerCase();
  if (httpStatus === 429) return { retryable: true, msg: '请求过于频繁 (429)' };
  if (httpStatus === 403) return { retryable: true, msg: '访问被拒绝 (403)' };
  if (httpStatus === 502 || httpStatus === 503) return { retryable: true, msg: `服务不可用 (${httpStatus})` };
  if (httpStatus >= 500) return { retryable: true, msg: `服务端错误 (${httpStatus})` };
  if (httpStatus >= 400) return { retryable: httpStatus === 408 || httpStatus === 425, msg: `HTTP 错误 (${httpStatus}): ${String(bodyText || '').slice(0, 200)}` };
  if (parsed == null) return { retryable: true, msg: '响应不是有效 JSON' };
  if (typeof parsed === 'object' && !Array.isArray(parsed)) {
    const err = parsed.error || {};
    const code = err.code;
    const msg = err.message || String(parsed).slice(0, 200);
    if (code === 429 || code === 8) return { retryable: true, msg: `API 限流: ${msg}` };
    if (code === 403 || code === 7 || code === 16) return { retryable: true, msg: `API 拒绝: ${msg}` };
    return { retryable: true, msg: `API 错误: ${msg}` };
  }
  const translations = extractTranslations(parsed);
  if (!translations.length) return { retryable: true, msg: '响应格式异常，未找到译文数组' };
  if (lower.includes('error') || lower.includes('quota')) {
    return { retryable: true, msg: `疑似拒绝响应: ${String(bodyText || '').slice(0, 200)}` };
  }
  return { retryable: false, msg: 'ok', translations };
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const retryDelayMs = (attempt) => {
  const jitter = Math.random() * RETRY_JITTER_MAX_MS;
  return RETRY_BASE_DELAY_MS * (2 ** (attempt - 1)) + jitter;
};

const pickStrategy = (attempt, apiKeys) => {
  const headerMode = HEADER_MODES[(attempt - 1) % HEADER_MODES.length];
  const apiKey = apiKeys[(attempt - 1) % apiKeys.length];
  return { headerMode, apiKey };
};

/** 统计字符串数组总字数 */
const countChars = (list) => list.reduce((sum, text) => sum + String(text || '').length, 0);

/** 记录一次翻译成功日志 */
const logTranslateSuccess = (sourceTexts, translations, toLang, extra = '') => {
  getGoogleTranslateLog().info(`[translateByGoogleChrome] success: count=${sourceTexts.length} sourceChars=${countChars(sourceTexts)} translatedChars=${countChars(translations)} toLang=${toLang} ${extra}`.trim());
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

/** 把 Google 返回的 miss 译文写回结果数组并入缓存 */
const writeMissTranslationsToCache = ({ missTexts, missIndexes, missSeen, results, toLang, translations }) => {
  missTexts.forEach((text, missIndex) => {
    const translated = String(translations?.[missIndex] || '').trim();
    const indexes = missSeen.get(text) || [missIndexes[missIndex]];
    indexes.forEach((bodyIndex) => {
      results[bodyIndex] = translated;
    });
    setCachedTranslation(toLang, text, translated);
  });
};

/** 向 Google 接口请求一批原文，含重试与请求头轮换 */
const requestGoogleTranslateChunk = async (texts, fromLang, toLang) => {
  const apiKeys = GOOGLE_API_KEYS.filter(Boolean);
  let lastMsg = 'Google 翻译失败';

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    const { headerMode, apiKey } = pickStrategy(attempt, apiKeys);
    try {
      const response = await axios.post(GOOGLE_TRANSLATE_URL, buildBody(texts, fromLang, toLang), {
        headers: buildHeaders(apiKey, headerMode),
        timeout: REQUEST_TIMEOUT_MS,
        validateStatus: () => true,
      });

      const bodyText = typeof response.data === 'string' ? response.data : JSON.stringify(response.data || '');
      let parsed = response.data;
      if (typeof parsed === 'string') {
        try {
          parsed = JSON.parse(parsed);
        } catch {
          parsed = null;
        }
      }

      const rejection = looksLikeRejection(response.status, bodyText, parsed);
      if (rejection.retryable || !rejection.translations) {
        lastMsg = rejection.msg || lastMsg;
        getGoogleTranslateLog().warn(`[translateByGoogleChrome] attempt ${attempt}/${MAX_RETRIES} failed: ${headerMode} HTTP ${response.status} ${lastMsg}`);
        if (attempt < MAX_RETRIES) {
          await sleep(retryDelayMs(attempt));
          continue;
        }
        return { success: false, msg: lastMsg };
      }

      const validation = validateTranslation(texts, rejection.translations);
      if (!validation.ok) {
        lastMsg = validation.msg;
        getGoogleTranslateLog().warn(`[translateByGoogleChrome] attempt ${attempt}/${MAX_RETRIES} invalid: ${lastMsg}`);
        if (attempt < MAX_RETRIES) {
          await sleep(retryDelayMs(attempt));
          continue;
        }
        return { success: false, msg: lastMsg };
      }

      return { success: true, data: rejection.translations };
    } catch (error) {
      lastMsg = error?.message || 'Google 翻译请求失败';
      getGoogleTranslateLog().warn(`[translateByGoogleChrome] attempt ${attempt}/${MAX_RETRIES} network error: ${lastMsg}`);
      if (attempt < MAX_RETRIES) {
        await sleep(retryDelayMs(attempt));
        continue;
      }
      return { success: false, msg: lastMsg };
    }
  }

  return { success: false, msg: lastMsg };
};

/** 向 Google 接口请求未缓存的原文数组（自动分批） */
const requestGoogleTranslate = async (missTexts, { fromLang = '', toLang } = {}) => {
  const merged = [];
  for (let i = 0; i < missTexts.length; i += BATCH_SIZE) {
    const chunk = missTexts.slice(i, i + BATCH_SIZE);
    const chunkResult = await requestGoogleTranslateChunk(chunk, fromLang, toLang);
    if (!chunkResult.success) {
      return { success: false, msg: chunkResult.msg, data: merged };
    }
    merged.push(...chunkResult.data);
  }
  return { success: true, data: merged };
};

/** 批量翻译：已缓存的复用，未命中的才请求 Google */
async function translateBatch(texts, { fromLang = '', toLang } = {}) {
  const body = (Array.isArray(texts) ? texts : [])
    .map((text) => String(text || ''))
    .filter((text) => text.trim());
  if (!body.length) {
    return { success: true, data: [] };
  }

  const targetLang = mapToGoogleLang(toLang);
  const sourceLang = mapToGoogleSourceLang(fromLang);
  const split = splitTextsByCache(body, targetLang);
  const { results, missTexts, hitCount } = split;

  if (!missTexts.length) {
    logTranslateSuccess(body, results, targetLang, `cacheHit=${hitCount} cacheMiss=0`);
    return { success: true, data: results };
  }

  try {
    const remote = await requestGoogleTranslate(missTexts, { fromLang: sourceLang, toLang: targetLang });
    if (!remote.success) {
      if (!hitCount) return { success: false, msg: remote.msg };
      getGoogleTranslateLog().warn(`[translateByGoogleChrome] miss request failed, keep cache hits: cacheHit=${hitCount} cacheMiss=${missTexts.length} ${remote.msg}`);
      return { success: true, data: results };
    }

    writeMissTranslationsToCache({ ...split, toLang: targetLang, translations: remote.data });
    logTranslateSuccess(body, results, targetLang, `cacheHit=${hitCount} cacheMiss=${missTexts.length}`);
    return { success: true, data: results };
  } catch (error) {
    const errMsg = error?.message || error;
    if (!hitCount) {
      getGoogleTranslateLog().error(`[translateByGoogleChrome] request failed: ${errMsg}`);
      return { success: false, msg: error?.message || 'Google 翻译请求失败' };
    }
    getGoogleTranslateLog().error(`[translateByGoogleChrome] request failed, keep cache hits: cacheHit=${hitCount} cacheMiss=${missTexts.length} ${errMsg}`);
    return { success: true, data: results };
  }
}

module.exports = {
  translateBatch,
  mapToGoogleLang,
};
