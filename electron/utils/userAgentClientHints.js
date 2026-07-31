'use strict';

/**
 * userAgentClientHints.js — UA 字符串与 Client Hints 逻辑层（主进程，纯 Node）
 *
 * 【设计目的】
 * 1. 隐藏 Electron/Chat365 身份，使 UA 与内嵌 Chromium、Client Hints 尽量一致，降低指纹检测风险。
 * 2. 集中处理 UA 相关「数据」：版本读取、Windows NT 推断、DB/缺省解析、注入脚本生成。
 * 3. 与 userAgentWorkerPreload.js 分工：本文件不负责 session.setUserAgent / Worker 注册，只产出 UA 与脚本内容。
 *
 * 【UA 来源规则】（resolveSessionUserAgent）
 * - fingerprint_switch === 'true' 且 DB 有 user_agent → 使用数据库原文（不规范化）
 * - 否则 → buildDefaultDesktopUserAgent + normalizeUserAgentForChromium（缺省路径）
 *
 * 【调用方】view-manager.loadConfig、userAgentWorkerPreload 等。
 */

const os = require('os');
/** 默认语言 preset，改这一处即可 */
const DEFAULT_LOCALE = 'en-US';//'zh-CN'、'en-US'
/** Electron 内嵌 Chromium 版本（与 userAgentData 原生值一致） */
function getEmbeddedChromeVersion() {
  const full = String(process.versions?.chrome || '').trim();
  const major = full.split('.')[0] || '130';
  // 真实 Chrome UA 已冻结为 MAJOR.0.0.0；完整版本只走 Client Hints
  const reduced = `${major}.0.0.0`;
  return { major, full: full || reduced, reduced };
}

/** 会话配置 os 字段 → UA 里的 Windows NT 版本 */
const WINDOWS_NT_BY_OS_HINT = {
  Windows: '10.0',
  'Windows 10': '10.0',
  'Windows 11': '10.0',
  'Windows 8.1': '6.3',
  'Windows 7': '6.1',
  macOS: null,
  Mac: null,
  Linux: null,
};

/**
 * 从本机 Windows 版本推断 UA 应使用的 Windows NT 令牌。
 * Win10/Win11 在 Chrome UA 中均为 NT 10.0（Win11 不会写 NT 11.0）。
 */
function detectHostWindowsNtVersion() {
  if (process.platform !== 'win32') {
    return '10.0';
  }
  const release = String(os.release() || '').trim();
  const [majorStr, minorStr] = release.split('.');
  const major = parseInt(majorStr, 10);
  const minor = parseInt(minorStr, 10);
  if (major === 10 || (major === 6 && minor === 3) || (major === 6 && minor === 1)) {
    if (major === 6 && minor === 3) return '6.3';
    if (major === 6 && minor === 1) return '6.1';
    return '10.0';
  }
  return '10.0';
}

/** 解析 UA 中已有的 Windows NT 版本；无效值（如 11.x）返回 null */
function parseWindowsNtFromUa(userAgent) {
  const match = String(userAgent || '').match(/Windows NT ([\d.]+)/i);
  if (!match) return null;
  const nt = match[1];
  const major = parseFloat(nt);
  if (!Number.isFinite(major)) return null;
  if (major >= 11) return null;
  if (major === 10) return '10.0';
  if (major === 6.3 || nt.startsWith('6.3')) return '6.3';
  if (major === 6.1 || nt.startsWith('6.1')) return '6.1';
  return null;
}

/**
 * 决定 UA 应使用的 Windows NT 版本：优先 UA 内合法值 → 会话 os 配置 → 本机检测。
 * @param {string} [osHint] card_config.os，如 'Windows' / 'Windows 11'
 */
function resolveWindowsNtVersion(userAgent, osHint) {
  const fromUa = parseWindowsNtFromUa(userAgent);
  if (fromUa) return fromUa;

  const hint = String(osHint || '').trim();
  if (hint && WINDOWS_NT_BY_OS_HINT[hint]) {
    return WINDOWS_NT_BY_OS_HINT[hint];
  }

  return detectHostWindowsNtVersion();
}

/** 将 UA 中的 Windows NT 片段替换为规范版本 */
function applyWindowsNtToUa(userAgent, ntVersion) {
  const ua = String(userAgent || '');
  const token = `Windows NT ${ntVersion}`;
  if (/Windows NT [\d.]+/i.test(ua)) {
    return ua.replace(/Windows NT [\d.]+/i, token);
  }
  if (/Windows/i.test(ua)) {
    return ua.replace(/Windows[^;)]+/i, `${token}; Win64; x64`);
  }
  return ua;
}

/**
 * 仅去掉 Electron 标记。
 * @param {string} userAgent
 * @returns {string}
 */
function stripElectronFromUserAgent(userAgent) {
  return String(userAgent || '')
    .replace(/\s*Electron\/[\d.]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * 去掉 Gecko) 与 Chrome/ 之间的应用标识（如 Chat365/2.3.0）。
 * WhatsApp 会把该 token 的版本号误判为浏览器版本，从而提示「需 Chrome 100+」。
 * @param {string} userAgent
 * @returns {string}
 */
function stripAppTokenBeforeChrome(userAgent) {
  return String(userAgent || '')
    .replace(
      /(AppleWebKit\/537\.36 \(KHTML, like Gecko\))\s+[\w.-]+\/[\d.\w-]+\s+(Chrome\/)/i,
      '$1 $2'
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * WhatsApp / 常规站点：纯 Chrome UA（无 Electron、无 Chat365），Chrome 版本对齐内嵌内核。
 * @param {{ osHint?: string, rawUa?: string }} [options]
 * @returns {string}
 */
function buildChromeCompatibleUserAgent(options = {}) {
  const osHint = String(options.osHint || '').trim();
  let ua = stripAppTokenBeforeChrome(stripElectronFromUserAgent(options.rawUa || ''));
  if (!ua || !/Chrome\//i.test(ua)) {
    ua = buildDefaultDesktopUserAgent(osHint);
  }
  return normalizeUserAgentForChromium(ua, { osHint });
}

/**
 * 基于 Electron 原生 UA：去掉 Electron/，并确保 Gecko) 与 Chrome/ 之间有应用标识。
 * 形态对齐仍可登录 Google 的客户端：
 *   ... (KHTML, like Gecko) Chat365/2.3.0 Chrome/xxx Safari/537.36
 * 注意：勿用于 WhatsApp，会被误判版本过低。
 * @param {{ appName?: string, appVersion?: string, rawUa?: string }} [options]
 * @returns {string}
 */
function buildNativeCompatibleUserAgent(options = {}) {
  let raw = String(options.rawUa || '').trim();
  if (!raw) {
    try {
      const { app } = require('electron');
      raw = String(app.userAgentFallback || '').trim();
    } catch (_) {}
  }
  if (!raw) {
    try {
      const { session } = require('electron');
      raw = String(session.defaultSession.getUserAgent() || '').trim();
    } catch (_) {}
  }

  let ua = stripElectronFromUserAgent(raw);
  if (!ua) {
    ua = buildDefaultDesktopUserAgent('');
  }

  const appName = String(options.appName || 'Chat365').replace(/[^\w.-]/g, '') || 'Chat365';
  let appVersion = String(options.appVersion || '').trim();
  if (!appVersion) {
    try {
      const { app } = require('electron');
      appVersion = String(app.getVersion?.() || '').trim();
    } catch (_) {}
  }
  if (!appVersion) appVersion = '2.3.0';

  // 已有应用标识则先剥掉，再统一插入，避免重复/残留
  ua = stripAppTokenBeforeChrome(ua);

  // 纯 Chrome 形态：在 Chrome/ 前插入应用标识（Google Electron 弹窗需要）
  if (/AppleWebKit\/537\.36 \(KHTML, like Gecko\)\s+Chrome\//i.test(ua)) {
    ua = ua.replace(
      /(AppleWebKit\/537\.36 \(KHTML, like Gecko\))\s+(Chrome\/)/i,
      `$1 ${appName}/${appVersion} $2`
    );
  } else if (/Chrome\//i.test(ua) && !new RegExp(`${appName}/`, 'i').test(ua)) {
    ua = ua.replace(/Chrome\//i, `${appName}/${appVersion} Chrome/`);
  }

  return stripElectronFromUserAgent(ua);
}

/**
 * 将 UA 中的 Chrome 版本、Windows NT 规范化为与真实 Chromium / 目标 OS 一致，并去掉 Electron 标记。
 * @param {string} userAgent
 * @param {{ osHint?: string }} [options]
 */
function normalizeUserAgentForChromium(userAgent, options = {}) {
  let ua = stripElectronFromUserAgent(userAgent);
  if (!ua) return ua;

  const { reduced } = getEmbeddedChromeVersion();
  // UA 字符串用冻结版本 MAJOR.0.0.0（与系统 Chrome 一致）
  ua = ua.replace(/Chrome\/[\d.]+/i, `Chrome/${reduced}`);

  const ntVersion = resolveWindowsNtVersion(ua, options.osHint);
  ua = applyWindowsNtToUa(ua, ntVersion);

  return ua;
}

/** 无 DB 配置 UA 时，按本机/会话 os 生成默认桌面 Chrome UA */
function buildDefaultDesktopUserAgent(osHint, chromeFullVersion) {
  const { reduced } = getEmbeddedChromeVersion();
  const chromeVer = chromeFullVersion || reduced;
  const nt = resolveWindowsNtVersion('', osHint);
  return `Mozilla/5.0 (Windows NT ${nt}; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVer} Safari/537.36`;
}

/**
 * 将内嵌 Chromium 版本末段（build/patch）在 [min, max] 内随机。
 * 例：142.0.7444.265 → 142.0.7444.{10..299}
 * @param {{ min?: number, max?: number, full?: string }} [options]
 * @returns {string}
 */
function randomizeChromeBuildPatch(options = {}) {
  const min = Number.isFinite(options.min) ? options.min : 10;
  const max = Number.isFinite(options.max) ? options.max : 299;
  const base = String(options.full || getEmbeddedChromeVersion().full).trim();
  const parts = base.split('.');
  if (parts.length < 4) {
    return base;
  }
  const patch = Math.floor(Math.random() * (max - min + 1)) + min;
  parts[3] = String(patch);
  return parts.join('.');
}

/** 生成桌面 Chrome UA：结构与 buildDefaultDesktopUserAgent 一致，仅末段 patch 随机 */
function buildRandomizedDesktopUserAgent(osHint, options = {}) {
  const chromeFull = randomizeChromeBuildPatch(options);
  return buildDefaultDesktopUserAgent(osHint, chromeFull);
}

/** 全局 userAgentFallback 固定 patch（默认 100），主版本仍跟内嵌 Chromium */
const FIXED_CHROME_BUILD_PATCH = 100;

/**
 * 生成固定桌面 UA，供 app.userAgentFallback 使用（不随各会话 DB UA 变化）。
 * @param {string} [osHint]
 * @param {{ full?: string, patch?: number|string }} [options]
 */
function buildFixedDesktopUserAgent(osHint, options = {}) {
  const base = String(options.full || getEmbeddedChromeVersion().full).trim();
  const parts = base.split('.');
  if (parts.length < 4) {
    return buildDefaultDesktopUserAgent(osHint, base);
  }
  parts[3] = String(options.patch ?? FIXED_CHROME_BUILD_PATCH);
  const chromeFull = parts.join('.');
  return buildDefaultDesktopUserAgent(osHint, chromeFull);
}

/**
 * 标准手机浏览器 UA（Android Chrome）。
 * @param {string} [chromeFullVersion] 可选，传入后覆盖默认内嵌 Chromium 版本
 * 供指纹设置页生成；保存后由 mountMinimalSessionUserAgent 写入 session。
 */
function buildMobileBrowserUserAgent(chromeFullVersion) {
  const full = String(chromeFullVersion || getEmbeddedChromeVersion().full).trim();
  return (
    `Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) ` +
    `Chrome/${full} Mobile Safari/537.36`
  );
}

/** UA 是否像移动端 */
function isMobileUserAgent(userAgent) {
  return /Mobile|Android|iPhone|iPad/i.test(String(userAgent || ''));
}



/**
 * 语言 preset：navigator.languages + Accept-Language
 * 键名即 preset，如 'zh-CN' / 'en-US'
 */
const LOCALE_PRESETS = {
  'zh-CN': {
    acceptLanguages: 'zh-CN,zh,en-US,en',
    languages: ['zh-CN', 'zh-Hans-CN'],
  },
  'en-US': {
    acceptLanguages: 'en-US,en',
    languages: ['en-US', 'en'],
  },
  'en-GB': {
    acceptLanguages: 'en-GB,en',
    languages: ['en-GB', 'en'],
  },
  ja: {
    acceptLanguages: 'ja,en-US,en',
    languages: ['ja', 'en-US', 'en'],
  },
};

/** preset 键名 → locale 对象 */
function toLocalePreset(key) {
  const presetKey = String(key || '').trim();
  if (presetKey && LOCALE_PRESETS[presetKey]) {
    return { ...LOCALE_PRESETS[presetKey], preset: presetKey };
  }
  return { ...LOCALE_PRESETS[DEFAULT_LOCALE], preset: DEFAULT_LOCALE };
}

/**
 * 解析语言：preset 字符串 / { preset } / { languages } / { dbConfig } / 缺省
 */
function resolveSessionLocale(input = {}) {
  if (typeof input === 'string' && input) {
    return toLocalePreset(input);
  }

  const opts = input || {};
  if (opts.preset || opts.locale) {
    return toLocalePreset(opts.preset || opts.locale);
  }

  if (Array.isArray(opts.languages) && opts.languages.length) {
    const languages = opts.languages.map((s) => String(s).trim()).filter(Boolean);
    return {
      acceptLanguages: String(opts.acceptLanguages || languages.join(',')),
      languages,
      preset: null,
    };
  }

  if (opts.dbConfig) {
    return resolveLocaleFromDbConfig(opts.dbConfig);
  }

  return toLocalePreset(DEFAULT_LOCALE);
}

/** 从 card_config.language 读 preset；否则 JSON/逗号列表；再否则 DEFAULT_LOCALE */
function normalizeLocaleCode(raw) {
  const value = String(raw ?? '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/_/g, '-');
  if (!value) return '';
  const labelMap = {
    '中文': 'zh-CN',
    '简体中文': 'zh-CN',
    '繁体中文': 'zh-TW',
    '繁體中文': 'zh-TW',
    '英语': 'en',
    '英文': 'en',
    '英语 (美国)': 'en-US',
    '英语(美国)': 'en-US',
    English: 'en',
    Chinese: 'zh-CN',
  };
  if (labelMap[value]) return labelMap[value];
  if (value.toLowerCase() === 'zh') return 'zh-CN';
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(value)) return '';
  return value
    .split('-')
    .map((part, index) => {
      if (index === 0) return part.toLowerCase();
      if (part.length === 2) return part.toUpperCase();
      if (part.length === 4) return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
      return part;
    })
    .join('-');
}

function parseLanguageCustomList(raw) {
  if (Array.isArray(raw)) {
    return raw.map(normalizeLocaleCode).filter(Boolean);
  }
  const text = String(raw ?? '').trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) {
      return parsed.map(normalizeLocaleCode).filter(Boolean);
    }
  } catch (_) {}
  const payload = text.includes(':') || text.includes('：')
    ? text.split(/[:：]/).pop()
    : text;
  return payload
    .split(/[,\uFF0C;\uFF1B\s]+/)
    .map(normalizeLocaleCode)
    .filter(Boolean);
}

function buildLocaleFromLanguageList(list) {
  const languages = Array.from(new Set((Array.isArray(list) ? list : []).map(normalizeLocaleCode).filter(Boolean)));
  if (!languages.length) return null;
  return {
    acceptLanguages: languages.join(','),
    languages,
    preset: LOCALE_PRESETS[languages[0]] ? languages[0] : null,
  };
}

function resolveLocaleFromDbConfig(dbConfig) {
  const customLocale = buildLocaleFromLanguageList(parseLanguageCustomList(dbConfig?.language_custom));
  if (customLocale) {
    return customLocale;
  }

  const raw = dbConfig?.language;
  const mode = String(raw ?? '').trim();

  if (mode && LOCALE_PRESETS[mode]) {
    return toLocalePreset(mode);
  }

  if (mode && mode !== '自定义') {
    let list = [];
    try {
      const parsed = JSON.parse(mode);
      if (Array.isArray(parsed)) list = parsed;
    } catch (_) {
      if (mode.includes(',')) list = mode.split(',');
    }
    if (list.length) {
      const languages = list.map((s) => String(s).trim()).filter(Boolean);
      return {
        acceptLanguages: languages.join(','),
        languages,
        preset: null,
      };
    }
  }

  return toLocalePreset(DEFAULT_LOCALE);
}

/** 指纹开关是否开启（card_config.fingerprint_switch === 'true'） */
function isFingerprintSwitchEnabled(dbConfig) {
  return String(dbConfig?.fingerprint_switch ?? '').toLowerCase() === 'true';
}

/** 从 card_config 读取 user_agent 原文；空字符串视为未配置，返回 null */
function readDbUserAgent(dbConfig) {
  const ua = String(dbConfig?.user_agent ?? '').trim();
  return ua || null;
}

/**
 * 解析会话 UA：指纹开关开启且 DB 有 user_agent → 用原文；否则 → 缺省桌面 UA（规范化）。
 * @param {object} dbConfig card_config 表一行
 * @returns {{ ua: string, source: 'db' | 'default' }}
 */
function resolveSessionUserAgent(dbConfig) {
  const raw = readDbUserAgent(dbConfig);
  if (raw && isFingerprintSwitchEnabled(dbConfig)) {
    return { ua: raw, source: 'db' };
  }
  const osHint = String(dbConfig?.os ?? '').trim();
  const ua = normalizeUserAgentForChromium(buildDefaultDesktopUserAgent(osHint), { osHint });
  return { ua, source: 'default' };
}

/**
 * 拼接主线程注入脚本：UA + 语言 + 可选附加脚本（如指纹）。
 * @param {string} userAgent 已解析的最终 UA
 * @param {string|string[]} [extraScripts] 附加脚本
 * @param {object|string} [locale] resolveSessionLocale 参数或 preset 键名
 */
function buildSessionPageScript(userAgent, extraScripts = [], locale) {
  const localeOpts = typeof locale === 'string' ? { preset: locale } : locale;
  const uaScript = generateUserAgentSpoofScript(userAgent, localeOpts);
  return [uaScript, ...(Array.isArray(extraScripts) ? extraScripts : [extraScripts])]
    .filter(Boolean)
    .join('\n');
}

/** 从 UA 字符串解析 Chrome 主版本，供 userAgentData 对齐 */
function parseChromeMajorVersion(userAgent) {
  const match = String(userAgent || '').match(/Chrome\/(\d+)/);
  return match ? match[1] : getEmbeddedChromeVersion().major;
}

/** 从 UA 推断 userAgentData.platform */
function parseUaDataPlatform(userAgent) {
  const ua = String(userAgent || '');
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS';
  if (/Android/i.test(ua)) return 'Android';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Windows';
}

/** 从 UA 推断 platformVersion（Client Hints） */
function parsePlatformVersion(userAgent) {
  const nt = resolveWindowsNtVersion(userAgent);
  if (nt === '10.0') return '10.0.0';
  if (nt === '6.3') return '8.1.0';
  if (nt === '6.1') return '7.0.0';
  return '10.0.0';
}

/** 生成注入脚本：同步 userAgent / userAgentData / language / languages（主线程 + Worker 共用） */
function generateUserAgentSpoofScript(userAgent, localeInput) {
  const ua = String(userAgent || '').trim();
  if (!ua) return '';

  const locale = resolveSessionLocale(
    typeof localeInput === 'string' ? { preset: localeInput } : localeInput || {}
  );
  const chromeVersion = parseChromeMajorVersion(ua);
  const platform = parseUaDataPlatform(ua);
  const platformVersion = parsePlatformVersion(ua);
  const uaFullVersion = getEmbeddedChromeVersion().full;
  const navLanguage = locale.languages[0] || 'en-US';
  const navLanguages = locale.languages.length ? locale.languages : ['en-US', 'en'];
  const isMobile = isMobileUserAgent(ua);
  const navPlatform = isMobile
    ? (platform === 'iOS' ? 'iPhone' : 'Linux armv8l')
    : (platform === 'macOS' ? 'MacIntel' : 'Win32');

  return `(function(){
  try {
    const ua = ${JSON.stringify(ua)};
    const chromeVersion = ${JSON.stringify(chromeVersion)};
    const platform = ${JSON.stringify(platform)};
    const platformVersion = ${JSON.stringify(platformVersion)};
    const uaFullVersion = ${JSON.stringify(uaFullVersion)};
    const navLanguage = ${JSON.stringify(navLanguage)};
    const navLanguages = ${JSON.stringify(navLanguages)};
    const isMobile = ${isMobile ? 'true' : 'false'};
    const navPlatform = ${JSON.stringify(navPlatform)};
    const define = (obj, prop, descriptor) => {
      try {
        const existing = Object.getOwnPropertyDescriptor(obj, prop);
        if (existing && !existing.configurable) return;
        Object.defineProperty(obj, prop, descriptor);
      } catch (_) {}
    };
    define(navigator, 'userAgent', { get: () => ua, configurable: true });
    define(navigator, 'appVersion', {
      get: () => ua.replace(/^Mozilla\\//, ''),
      configurable: true,
    });
    define(navigator, 'platform', { get: () => navPlatform, configurable: true });
    define(navigator, 'language', { get: () => navLanguage, configurable: true });
    define(navigator, 'languages', {
      get: () => Object.freeze(navLanguages.slice()),
      configurable: true,
    });
    if (isMobile) {
      define(navigator, 'maxTouchPoints', { get: () => 5, configurable: true });
    }
    const brands = [
      { brand: 'Google Chrome', version: chromeVersion },
      { brand: 'Chromium', version: chromeVersion },
      { brand: 'Not_A Brand', version: '99' },
    ];
    const fullVersionList = [
      { brand: 'Google Chrome', version: uaFullVersion },
      { brand: 'Chromium', version: uaFullVersion },
      { brand: 'Not_A Brand', version: '99.0.0.0' },
    ];
    const userAgentData = {
      brands,
      mobile: isMobile,
      platform,
      getHighEntropyValues: async (hints) => {
        const values = { brands, mobile: isMobile, platform };
        if (!Array.isArray(hints)) return values;
        if (hints.includes('platformVersion')) values.platformVersion = platformVersion;
        if (hints.includes('architecture')) values.architecture = isMobile ? '' : 'x86';
        if (hints.includes('bitness')) values.bitness = isMobile ? '' : '64';
        if (hints.includes('model')) values.model = isMobile ? 'SM-G991B' : '';
        if (hints.includes('uaFullVersion')) values.uaFullVersion = uaFullVersion;
        if (hints.includes('fullVersionList')) values.fullVersionList = fullVersionList;
        return values;
      },
      toJSON: () => ({ brands, mobile: isMobile, platform }),
    };
    define(navigator, 'userAgentData', { get: () => userAgentData, configurable: true });
  } catch (_) {}
})();`;
}

module.exports = {
  getEmbeddedChromeVersion,
  detectHostWindowsNtVersion,
  resolveWindowsNtVersion,
  stripElectronFromUserAgent,
  stripAppTokenBeforeChrome,
  buildChromeCompatibleUserAgent,
  buildNativeCompatibleUserAgent,
  normalizeUserAgentForChromium,
  buildDefaultDesktopUserAgent,
  randomizeChromeBuildPatch,
  buildRandomizedDesktopUserAgent,
  buildFixedDesktopUserAgent,
  FIXED_CHROME_BUILD_PATCH,
  buildMobileBrowserUserAgent,
  isMobileUserAgent,
  LOCALE_PRESETS,
  DEFAULT_LOCALE,
  toLocalePreset,
  resolveSessionLocale,
  resolveLocaleFromDbConfig,
  isFingerprintSwitchEnabled,
  readDbUserAgent,
  resolveSessionUserAgent,
  buildSessionPageScript,
  parseChromeMajorVersion,
  parseUaDataPlatform,
  parsePlatformVersion,
  generateUserAgentSpoofScript,
};
