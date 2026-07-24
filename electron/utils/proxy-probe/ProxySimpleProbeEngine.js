'use strict';

/**
 * C 端「代理网络检测」：与会话同一条线路（有系统代理则 gost→系统→配置代理，否则 gost→配置代理），
 * 只报两步结果——公网通不通、平台目标通不通。
 *
 * 出口 IP：优先用与步骤②相同的 Electron+gost 会话拉取 Geo JSON（避免 Node 被 HTTP_PROXY/系统代理拐走）；
 * 失败时再走与「本地网络检测」同源的 NetGetIpGeoSimple（经 gost，并屏蔽环境变量代理）。
 */

const net = require('net');
const { app } = require('electron');
const {
  gost_getSystemProxyForUrl,
  gost_buildProxyNodeUrl,
  gost_ensureGostProxyChain,
  gost_stopGostProxyChain,
  gost_toElectronProxyRulesFromUrl,
  gost_fetchTextViaProxyNode,
} = require('../TwoLevelProxyChain');
const { get_ip_country_city_latitude_longitude_timezone_languages } = require('../NetGetIpGeoSimple');
const { getFullGeoProviderDefs } = require('../NetGetIpGeoProviders');
const { getPlatformUrl, DEFAULT_PLATFORMS } = require('../../service/window-support/platforms');
const {
  probePublicAnyElectron,
  probeTargetWithRetriesElectron,
  sleep,
} = require('./probeElectron');
const { withEnvProxyDisabled } = require('./probeHttp');
const { classifyProbeError } = require('./errorClassify');

const PUBLIC_PROBE_URLS = [
  'https://www.baidu.com',
  'https://www.apple.com',
  'https://1.1.1.1',
  'https://www.cloudflare.com',
];

/** 与本地网络检测同源的 HTTPS Geo 接口（走 Electron 会话，保证与访问平台同线路） */
const EXIT_IP_JSON_URLS = getFullGeoProviderDefs()
  .filter((d) => d && d.weight !== -1 && /^https:/i.test(String(d.url || '')))
  .map((d) => d.url);

const SETTLE_MS = 500;
const PUBLIC_TIMEOUT_MS = 15000;
const TARGET_TIMEOUT_MS = 16000;
const TARGET_RETRIES = 3;

function normalizeHttpUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (/^(chrome-extension:|about:|file:)/i.test(value)) return '';
  if (/^https?:\/\//i.test(value)) return value;
  return `https://${value}`;
}

function buildProxyConfig(args = {}) {
  const proxyType = String(args.proxy || args.proxyType || 'noProxy').trim().toLowerCase() || 'noproxy';
  const host = String(args.host || args.proxyHost || '').trim();
  const port = String(args.port || args.proxyPort || '').trim();
  const username = String(args.username || args.proxyUsername || '').trim();
  const password = String(args.password != null ? args.password : (args.proxyPassword || ''));
  return { proxyType, host, port, username, password };
}

function validateProxyConfig(cfg) {
  if (!cfg.proxyType || cfg.proxyType === 'noproxy') {
    return { ok: false, message: '请先选择 HTTP / HTTPS / SOCKS5，并填写主机与端口' };
  }
  const portNum = parseInt(cfg.port, 10);
  if (!cfg.host || Number.isNaN(portNum)) {
    return { ok: false, message: '请填写有效的代理主机与端口' };
  }
  return { ok: true };
}

function platformDisplayName(platform) {
  const key = String(platform || '').trim().toLowerCase();
  const map = {
    whatsapp: 'WhatsApp',
    telegram: 'Telegram',
    facebook: 'Facebook',
    messenger: 'Messenger',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    line: 'Line',
    x: 'X',
    twitter: 'X',
    zalo: 'Zalo',
    browser: 'Browser',
  };
  if (map[key]) return map[key];
  if (!key) return '目标站点';
  return key.charAt(0).toUpperCase() + key.slice(1);
}

function safeHostname(url) {
  try {
    return new URL(String(url || '')).hostname.replace(/^www\./i, '');
  } catch (_) {
    return '';
  }
}

/** 从 Geo JSON 正文取公网 IP（与 NetGetIpGeoProviders 字段对齐） */
function parseExitIpFromBody(text) {
  try {
    const data = JSON.parse(String(text || '').trim());
    const candidates = [
      data.ip,
      data.query,
      data.origin,
      data.address,
      data?.data?.ip,
    ];
    for (const raw of candidates) {
      const ip = String(raw || '').trim();
      if (ip && net.isIP(ip)) return ip;
    }
  } catch (_) {}
  return '';
}

async function resolveTargetUrlAsync(args = {}) {
  const fromArgs = normalizeHttpUrl(args.targetUrl || args.url);
  if (fromArgs) return fromArgs;
  const platform = String(args.platform || '').trim();
  const platforms = (app && app.platforms) || DEFAULT_PLATFORMS;
  let url = normalizeHttpUrl(getPlatformUrl(platforms, platform)) || '';
  if (url) return url;
  const cardId = String(args.cardId || args.card_id || '').trim();
  if (cardId && app?.sdb) {
    try {
      const card = await app.sdb.selectOne('cards', { card_id: cardId });
      url = normalizeHttpUrl(card?.platform_url);
      if (url) return url;
      return normalizeHttpUrl(getPlatformUrl(platforms, card?.platform || args.platform)) || '';
    } catch (_) {}
  }
  return '';
}

function createState(platformLabel, targetUrl) {
  return {
    proxy: {
      status: 'pending',
      detail: '',
      exitIp: '',
      elapsedMs: 0,
      errorKind: '',
      sourceUrl: '',
    },
    target: {
      status: 'pending',
      detail: '',
      host: safeHostname(targetUrl),
      elapsedMs: 0,
      attempt: 0,
      errorKind: '',
      advice: '',
    },
    platformLabel,
    targetUrl: targetUrl || '',
    systemProxyUrl: '',
    proxyRules: '',
    routeLabel: '',
  };
}

/**
 * 优先：在已 setProxy 的隐藏页里用 fetch 拉 Geo JSON（与访问平台同 Chromium 代理栈，比 loadURL 解析 body 更稳）
 */
async function fetchExitIpViaElectron(proxyRules, timeoutMs) {
  const { BrowserWindow } = require('electron');
  const startedAt = Date.now();
  const urls = EXIT_IP_JSON_URLS.length
    ? EXIT_IP_JSON_URLS
    : ['https://api.ip.sb/geoip', 'https://ipwho.is/', 'https://ipinfo.io/json'];

  const partition = `checknet-exitip-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      partition,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const wc = win.webContents;

  try {
    await wc.session.setProxy({ mode: 'fixed_servers', proxyRules });
    if (typeof wc.session.closeAllConnections === 'function') {
      await wc.session.closeAllConnections();
    }
    try {
      wc.session.setCertificateVerifyProc((_req, callback) => callback(0));
    } catch (_) {}

    await wc.loadURL('about:blank');

    for (const url of urls) {
      try {
        const bodyText = await Promise.race([
          wc.executeJavaScript(
            `fetch(${JSON.stringify(url)},{cache:'no-store',credentials:'omit'})
              .then((r)=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.text();})`
          ),
          new Promise((_, reject) => {
            const err = new Error('timeout');
            err.code = 'ETIMEDOUT';
            setTimeout(() => reject(err), Math.max(3000, Number(timeoutMs) || 15000));
          }),
        ]);
        const exitIp = parseExitIpFromBody(bodyText);
        if (exitIp) {
          return {
            ok: true,
            exitIp,
            sourceUrl: url,
            method: 'electron-fetch',
            elapsedMs: Date.now() - startedAt,
          };
        }
      } catch (_) {
        // try next provider
      }
    }

    return {
      ok: false,
      exitIp: '',
      sourceUrl: '',
      method: 'electron-fetch',
      elapsedMs: Date.now() - startedAt,
    };
  } finally {
    try {
      if (!wc.isDestroyed()) wc.destroy();
    } catch (_) {}
    try {
      if (!win.isDestroyed()) win.destroy();
    } catch (_) {}
  }
}

/**
 * 回退：与本地网络检测同一套 NetGetIpGeoSimple；强制屏蔽 HTTP_PROXY 等环境变量，经 gost 本地口请求
 */
async function fetchExitIpViaLocalGost(localProxyUrl, timeoutMs) {
  const startedAt = Date.now();
  return withEnvProxyDisabled(async () => {
    const row = await get_ip_country_city_latitude_longitude_timezone_languages({
      timeoutMs,
      requestJson: async (url) => {
        const bodyText = await gost_fetchTextViaProxyNode(url, localProxyUrl);
        return JSON.parse(String(bodyText || '{}'));
      },
    });
    const exitIp = String(row?.ip || '').trim();
    return {
      ok: Boolean(exitIp && net.isIP(exitIp)),
      exitIp: exitIp && net.isIP(exitIp) ? exitIp : '',
      country: String(row?.country || ''),
      city: String(row?.city || ''),
      sourceUrl: String(row?.url || ''),
      method: 'gost-node',
      elapsedMs: Date.now() - startedAt,
    };
  });
}

/**
 * C 端简易代理检测（会话同线路）
 */
async function runProxyNetSimpleCheck(args = {}, onProgress) {
  const cfg = buildProxyConfig(args);
  const valid = validateProxyConfig(cfg);
  if (!valid.ok) {
    return { status: false, message: valid.message, result: null };
  }

  const timeoutMs = args.timeoutMs != null ? Number(args.timeoutMs) : PUBLIC_TIMEOUT_MS;
  const targetTimeoutMs = args.targetTimeoutMs != null ? Number(args.targetTimeoutMs) : TARGET_TIMEOUT_MS;
  const targetRetries = args.targetRetries != null ? Number(args.targetRetries) : TARGET_RETRIES;
  const targetUrl = await resolveTargetUrlAsync(args);
  const platformLabel = platformDisplayName(args.platform || args.platformName);
  const customNode = gost_buildProxyNodeUrl({
    proxyType: cfg.proxyType === 'socks5h' ? 'socks5' : cfg.proxyType,
    host: cfg.host,
    port: cfg.port,
    username: cfg.username,
    password: cfg.password,
  });
  if (!customNode) {
    return { status: false, message: '无法根据当前配置构建代理节点', result: null };
  }

  const systemProxyUrl = await gost_getSystemProxyForUrl(targetUrl || 'https://www.cloudflare.com').catch(() => null);
  const state = createState(platformLabel, targetUrl);
  state.systemProxyUrl = systemProxyUrl || '';
  state.routeLabel = systemProxyUrl
    ? `gost → 系统代理 → ${cfg.proxyType}://${cfg.host}:${cfg.port}`
    : `gost → ${cfg.proxyType}://${cfg.host}:${cfg.port}`;

  const publish = (extra = {}) => {
    if (typeof onProgress === 'function') {
      onProgress({ result: { ...state, proxy: { ...state.proxy }, target: { ...state.target } }, ...extra });
    }
  };

  const gostCtx = {};
  let rules = '';
  let localProxyUrl = '';

  try {
    state.proxy.status = 'running';
    state.proxy.detail = '正在按会话线路启动代理…';
    publish({ currentStep: 'proxy' });

    try {
      localProxyUrl = await gost_ensureGostProxyChain(
        gostCtx,
        systemProxyUrl || null,
        customNode,
        Math.max(timeoutMs, 8000)
      );
      rules = gost_toElectronProxyRulesFromUrl(localProxyUrl);
      if (!rules) throw new Error('gost 本地代理地址无效');
      state.proxyRules = rules;
    } catch (error) {
      const d = classifyProbeError(error);
      state.proxy.status = 'failed';
      state.proxy.detail = `代理启动失败：${d.title || error.message || '未知错误'}`;
      state.proxy.errorKind = d.kind;
      state.target.status = 'skipped';
      state.target.detail = '因代理未就绪而跳过';
      publish({ done: true, currentStep: 'proxy' });
      return {
        status: true,
        message: state.proxy.detail,
        result: state,
        proxyOk: false,
        targetOk: false,
      };
    }

    await sleep(SETTLE_MS);

    // —— 步骤 1：出口 IP ——
    state.proxy.detail = '正在获取出口 IP…';
    publish({ currentStep: 'proxy' });

    let exitIp = '';
    let publicElapsed = 0;
    let publicOk = false;
    let sourceUrl = '';
    const ipStartedAt = Date.now();

    try {
      const electronIp = await fetchExitIpViaElectron(rules, timeoutMs);
      publicElapsed = electronIp.elapsedMs;
      if (electronIp.ok && electronIp.exitIp) {
        exitIp = electronIp.exitIp;
        sourceUrl = electronIp.sourceUrl || '';
        publicOk = true;
      }
    } catch (error) {
      publicElapsed = Date.now() - ipStartedAt;
      state.proxy.errorKind = classifyProbeError(error).kind;
    }

    if (!publicOk) {
      try {
        const gostIp = await fetchExitIpViaLocalGost(localProxyUrl, timeoutMs);
        publicElapsed += gostIp.elapsedMs || 0;
        if (gostIp.ok && gostIp.exitIp) {
          exitIp = gostIp.exitIp;
          sourceUrl = gostIp.sourceUrl || '';
          publicOk = true;
        }
      } catch (error) {
        publicElapsed = Date.now() - ipStartedAt;
        state.proxy.errorKind = classifyProbeError(error).kind;
      }
    }

    // Geo 失败时再做公网可达兜底（不伪造 IP）
    if (!publicOk) {
      const anyRes = await probePublicAnyElectron(
        { mode: 'fixed_servers', proxyRules: rules, timeoutMs },
        PUBLIC_PROBE_URLS,
        null,
        { parallel: true, concurrency: 2, retries: 1, retryDelayMs: 400 }
      );
      publicElapsed += anyRes.elapsedMs || 0;
      if (anyRes.ok) {
        publicOk = true;
      } else {
        state.proxy.status = 'failed';
        state.proxy.elapsedMs = publicElapsed;
        state.proxy.detail = anyRes.errorTitle || anyRes.error || '公网不可达';
        state.proxy.errorKind = anyRes.errorKind || state.proxy.errorKind || '';
        state.target.status = 'skipped';
        state.target.detail = '因公网不通已跳过';
        state.target.advice = '请检查代理主机/端口/账号密码，或更换节点后再试。';
        publish({ done: true, currentStep: 'proxy' });
        return {
          status: true,
          message: state.proxy.detail,
          result: state,
          proxyOk: false,
          targetOk: false,
        };
      }
    }

    state.proxy.status = 'success';
    state.proxy.exitIp = exitIp;
    state.proxy.elapsedMs = publicElapsed;
    state.proxy.sourceUrl = sourceUrl;
    state.proxy.detail = exitIp
      ? `出口 IP：${exitIp}（${publicElapsed} ms）`
      : `公网可达（${publicElapsed} ms）`;
    publish({ currentStep: 'proxy' });

    // —— 步骤 2：平台目标网址 ——
    if (!targetUrl) {
      state.target.status = 'skipped';
      state.target.detail = '未指定平台网址，已跳过';
      publish({ done: true, currentStep: 'target' });
      return {
        status: true,
        message: '代理公网正常',
        result: state,
        proxyOk: true,
        targetOk: false,
      };
    }

    state.target.status = 'running';
    state.target.detail = `正在访问 ${safeHostname(targetUrl) || targetUrl}…`;
    publish({ currentStep: 'target' });

    const targetRes = await probeTargetWithRetriesElectron(
      { mode: 'fixed_servers', proxyRules: rules, timeoutMs: targetTimeoutMs },
      targetUrl,
      targetRetries,
      (i) => {
        state.target.attempt = i;
        state.target.detail = `第 ${i} 次访问 ${safeHostname(targetUrl) || targetUrl}…`;
        publish({ currentStep: 'target' });
      }
    );

    if (targetRes.ok) {
      state.target.status = 'success';
      state.target.elapsedMs = targetRes.elapsedMs;
      state.target.attempt = targetRes.attempt;
      state.target.host = safeHostname(targetUrl);
      state.target.detail = `可访问 ${state.target.host || targetUrl}（${targetRes.elapsedMs} ms）`;
      publish({ done: true, currentStep: 'target' });
      return {
        status: true,
        message: '网络正常',
        result: state,
        proxyOk: true,
        targetOk: true,
      };
    }

    state.target.status = 'failed';
    state.target.elapsedMs = targetRes.elapsedMs;
    state.target.attempt = targetRes.attempt;
    state.target.host = safeHostname(targetUrl);
    state.target.errorKind = targetRes.errorKind || '';
    state.target.detail = '代理可用，但无法访问该平台';
    state.target.advice = '建议：出口 IP 可能被该平台限制或屏蔽，建议更换代理节点';
    publish({ done: true, currentStep: 'target' });
    return {
      status: true,
      message: state.target.detail,
      result: state,
      proxyOk: true,
      targetOk: false,
    };
  } finally {
    gost_stopGostProxyChain(gostCtx);
  }
}

module.exports = {
  runProxyNetSimpleCheck,
  validateProxyConfig,
  buildProxyConfig,
  resolveTargetUrlAsync,
  platformDisplayName,
};
