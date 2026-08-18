'use strict';

const axios = require('axios');
const os = require('os');
const { logger: Log } = require('ee-core/log');

const MICROSOFT_TRANSLATE_BASE_URL = 'https://edge.microsoft.com/translate/translatetext';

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

const extractTranslatedText = (item) => {
  const list = item?.translations;
  if (!Array.isArray(list) || !list.length) return '';
  return String(list[0]?.text || '').trim();
};

/**
 * 批量调用 Microsoft Edge 翻译接口。
 * @param {string[]} texts
 * @param {{ toLang?: string }} options
 * @returns {Promise<{ success: boolean, data?: string[], msg?: string }>}
 */
async function translateBatch(texts, { toLang } = {}) {
  const body = (Array.isArray(texts) ? texts : [])
    .map((text) => String(text || ''))
    .filter((text) => text.trim());
  if (!body.length) {
    return { success: true, data: [] };
  }

  const targetLang = mapToMicrosoftLang(toLang);
  const url = `${MICROSOFT_TRANSLATE_BASE_URL}?from=&to=${encodeURIComponent(targetLang)}&isEnterpriseClient=false`;

  try {
    const response = await axios.post(url, body, {
      headers: buildHeaders(),
      timeout: 30000,
      validateStatus: () => true,
    });

    if (response.status < 200 || response.status >= 300) {
      Log.warn('[microsoftEdgeTranslate] HTTP error:', response.status, String(response.data || '').slice(0, 300));
      return { success: false, msg: `Microsoft 翻译 HTTP ${response.status}` };
    }

    const data = response.data;
    if (!Array.isArray(data)) {
      Log.warn('[microsoftEdgeTranslate] invalid response:', typeof data, String(data || '').slice(0, 300));
      return { success: false, msg: 'Microsoft 翻译响应格式异常' };
    }

    return {
      success: true,
      data: data.map((item) => extractTranslatedText(item)),
    };
  } catch (error) {
    Log.error('[microsoftEdgeTranslate] request failed:', error?.message || error);
    return { success: false, msg: error?.message || 'Microsoft 翻译请求失败' };
  }
}

module.exports = {
  translateBatch,
  mapToMicrosoftLang,
};
