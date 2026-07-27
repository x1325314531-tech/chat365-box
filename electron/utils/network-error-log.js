'use strict';

const { enqueueClientLog } = require('./client-log-uploader');
const { gost_getSystemProxyForUrl } = require('./TwoLevelProxyChain');

const CHROMIUM_NET_ERROR_MAP = {
  '-2': 'ERR_FAILED',
  '-3': 'ERR_ABORTED',
  '-6': 'ERR_FILE_NOT_FOUND',
  '-7': 'ERR_TIMED_OUT',
  '-21': 'ERR_NETWORK_CHANGED',
  '-100': 'ERR_CONNECTION_CLOSED',
  '-101': 'ERR_CONNECTION_RESET',
  '-102': 'ERR_CONNECTION_REFUSED',
  '-105': 'ERR_NAME_NOT_RESOLVED',
  '-106': 'ERR_INTERNET_DISCONNECTED',
  '-118': 'ERR_CONNECTION_TIMED_OUT',
  '-130': 'ERR_PROXY_CONNECTION_FAILED',
  '-337': 'ERR_HTTP_RESPONSE_CODE_FAILURE',
};

const UNIFIED_ERROR_PAGE_LABEL = '统一错误页面';

function isUnifiedErrorPageUrl(url) {
  return /^data:text\/html/i.test(String(url || '').trim());
}

// 日志里不展开 data URL，统一显示为「统一错误页面」。by 20260716
function normalizeLogUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (isUnifiedErrorPageUrl(raw)) return UNIFIED_ERROR_PAGE_LABEL;
  return raw;
}

// 如 ERR_FAILED (-2) loading 'data:text/html;...' 统一改写，避免日志过长。by 20260716
function normalizeLogContent(content) {
  const raw = String(content || '').trim();
  if (!raw) return '';
  const loadingMatch = raw.match(/^([A-Z_]+(?:\s*\(-?\d+\))?)\s+loading\s+['"]data:text\/html/i);
  if (loadingMatch) {
    return `${loadingMatch[1]} loading '${UNIFIED_ERROR_PAGE_LABEL}'`;
  }
  if (/data:text\/html/i.test(raw)) return UNIFIED_ERROR_PAGE_LABEL;
  return raw;
}

const LOG_URL_EXTRA_KEYS = ['failedUrl', 'currentUrl', 'retryUrl', 'backUrl', 'validatedURL', 'targetUrl'];

function normalizeLogExtra(extra = {}) {
  const out = { ...extra };
  for (const key of LOG_URL_EXTRA_KEYS) {
    if (out[key] != null) out[key] = normalizeLogUrl(out[key]);
  }
  return out;
}

function describeChromiumNetError(errorCode) {
  const key = String(errorCode);
  return CHROMIUM_NET_ERROR_MAP[key] || `ERR_UNKNOWN_${key}`;
}

function sanitizeProxyConfig(config = {}) {
  const proxyType = String(config.proxyType || config.proxy_type || '').toLowerCase();
  const proxyStatus = String(config.proxyStatus || config.proxy_status || '').toLowerCase();
  const host = String(config.host || config.proxy_host || '').trim();
  const port = String(config.port || config.proxy_port || '').trim();
  const hasAuth = Boolean(String(config.username || config.proxy_username || '').trim());
  return {
    proxyEnabled: proxyStatus === 'true' && proxyType !== 'noproxy' && Boolean(host && port),
    proxyStatus,
    proxyType,
    host,
    port,
    hasAuth,
    isNoProxy: proxyType === 'noproxy',
  };
}

function buildGostRuntime(webContents) {
  const ctx = webContents && webContents._twoLevelProxyCtx;
  if (!ctx) {
    return {
      gostRunning: false,
      gostLocalUrl: '',
    };
  }
  const proc = ctx._gostProc;
  const gostRunning = Boolean(ctx._gostProxyUrl && proc && !proc.killed);
  return {
    gostRunning,
    gostLocalUrl: String(ctx._gostProxyUrl || ''),
  };
}

async function collectSessionNetworkLogContext({
  webContents,
  view,
  cardId,
  errorCode,
  errorDescription,
  failedUrl,
  event,
} = {}) {
  const config = (webContents && webContents.__chat365AppliedProxyConfig) || {};
  const proxy = sanitizeProxyConfig(config);
  const runtime = (webContents && webContents.__chat365AppliedProxyRuntime) || {};
  const gost = buildGostRuntime(webContents);
  const rawFailedUrl = String(failedUrl || '');
  const probeUrl = isUnifiedErrorPageUrl(rawFailedUrl)
    ? String(view?.__chat365_platform_url || 'https://example.com/')
    : (rawFailedUrl || String(view?.__chat365_platform_url || 'https://example.com/'));
  let systemProxyUrl = runtime.systemProxyNodeUrl || '';
  if (!systemProxyUrl) {
    systemProxyUrl = await gost_getSystemProxyForUrl(probeUrl).catch(() => '');
  }
  let chromiumResolvedProxy = '';
  if (webContents && !webContents.isDestroyed() && typeof webContents.session?.resolveProxy === 'function') {
    try {
      chromiumResolvedProxy = String(await webContents.session.resolveProxy(probeUrl) || '');
    } catch (_) {}
  }

  const routeMode = runtime.routeMode ||
    (proxy.proxyEnabled
      ? (systemProxyUrl ? 'gost:system->session' : 'gost:session')
      : (systemProxyUrl ? 'system' : 'direct_or_tun'));

  return {
    cardId: String(cardId || view?.__chat365_cardId || ''),
    platform: String(view?.__chat365_platform || ''),
    event: String(event || ''),
    failedUrl: normalizeLogUrl(rawFailedUrl),
    currentUrl: normalizeLogUrl(
      webContents && !webContents.isDestroyed() ? String(webContents.getURL() || '') : ''
    ),
    errorCode: errorCode == null ? '' : String(errorCode),
    errorName: errorCode == null ? '' : describeChromiumNetError(errorCode),
    errorDescription: normalizeLogContent(errorDescription || ''),
    proxy,
    proxyRuntime: {
      routeMode,
      systemProxyEnabled: Boolean(systemProxyUrl),
      systemProxyUrl: String(systemProxyUrl || ''),
      gostRunning: gost.gostRunning,
      gostLocalUrl: gost.gostLocalUrl,
      chromiumResolvedProxy,
      appliedAt: runtime.appliedAt || '',
    },
    retry: {
      attempts: Number(webContents?.__chat365NetworkAutoRetryAttempts || 0),
      manualRetryInProgress: Boolean(webContents?.__chat365ManualRetryInProgress),
      networkRecoveryInProgress: Boolean(webContents?.__chat365NetworkRecoveryInProgress),
    },
  };
}

function enqueueSessionNetworkLog({
  code,
  content,
  webContents,
  view,
  cardId,
  errorCode,
  errorDescription,
  failedUrl,
  event,
  extra = {},
} = {}) {
  const codeText = String(code || 'SESSION_NETWORK_ERROR');
  const cardKey = String(cardId || view?.__chat365_cardId || 'global');
  const failedKey = normalizeLogUrl(failedUrl || '');
  const dedupeMs = codeText.startsWith('MAIN_FRAME_FAIL_') ? 20 * 1000 : 60 * 1000;
  const dedupeKey = `session-network:${cardKey}:${codeText}:${failedKey || 'none'}`;
  Promise.resolve()
    .then(() => collectSessionNetworkLogContext({
      webContents,
      view,
      cardId,
      errorCode,
      errorDescription,
      failedUrl,
      event,
    }))
    .then((context) => {
      enqueueClientLog({
        type: 'SESSION_NETWORK',
        code: codeText,
        content: normalizeLogContent(content || ''),
        dedupeKey,
        dedupeMs,
        extra: {
          ...context,
          ...normalizeLogExtra(extra),
        },
      });
    })
    .catch(() => {});
}

module.exports = {
  describeChromiumNetError,
  normalizeLogUrl,
  normalizeLogContent,
  collectSessionNetworkLogContext,
  enqueueSessionNetworkLog,
};
