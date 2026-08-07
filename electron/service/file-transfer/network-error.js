'use strict';

/** 对用户展示的统一网络异常文案 */
const NETWORK_FRIENDLY_MESSAGE = '网络异常，稍后再试';

const NETWORK_ERROR_PATTERNS = [
  /socket hang up/i,
  /socket disconnected/i,
  /network socket/i,
  /Client network socket/i,
  /ECONNRESET/i,
  /ECONNREFUSED/i,
  /ECONNABORTED/i,
  /ENOTFOUND/i,
  /ETIMEDOUT/i,
  /ESOCKETTIMEDOUT/i,
  /EAI_AGAIN/i,
  /ENETUNREACH/i,
  /EHOSTUNREACH/i,
  /EPIPE/i,
  /network\s*(error|unreachable|timeout)/i,
  /getaddrinfo/i,
  /TLS|SSL.*(error|fail|disconnect)/i,
  /request timed out/i,
  /timeout of \d+ms exceeded/i,
  /\btimeout\b/i,
  /FetchError/i,
  /Failed to fetch/i,
  /net::ERR_/i,
  /disconnected before/i,
  // axios/http 流被对端或本机 destroy 时常见，仅匹配独立单词，避免误伤 DOWNLOAD_ABORTED
  /(^|[^a-z])aborted([^a-z]|$)/i,
  /AbortError/i,
  // 网关/服务端临时不可用（axios: Request failed with status code 502）
  /Request failed with status code (408|425|429|5\d{2})/i,
  /status code (408|425|429|5\d{2})/i,
  /Bad Gateway/i,
  /Service Unavailable/i,
  /Gateway Timeout/i,
];

function normalizeErrorText(error) {
  if (error == null) return '';
  if (typeof error === 'string') return error;
  const status = error.response?.status ?? error.status;
  const parts = [
    error.message,
    error.code,
    error.errno,
    error.syscall,
    error.name,
    status != null ? `status code ${status}` : '',
    error.cause?.message,
    error.cause?.code,
  ];
  return parts.filter(Boolean).map(String).join(' ');
}

function isUserAbortTransferError(error) {
  const text = normalizeErrorText(error);
  return /UPLOAD_ABORTED|DOWNLOAD_ABORTED|UPLOAD_PAUSED|DOWNLOAD_PAUSED|DOWNLOAD_STOPPED/i.test(text);
}

function isNetworkTransferError(error) {
  const text = normalizeErrorText(error);
  if (!text) return false;
  if (text === NETWORK_FRIENDLY_MESSAGE) return true;
  // 用户主动取消/暂停，不走网络重试
  if (isUserAbortTransferError(text)) return false;
  return NETWORK_ERROR_PATTERNS.some((re) => re.test(text));
}

function friendlyTransferErrorMessage(error) {
  if (isNetworkTransferError(error)) return NETWORK_FRIENDLY_MESSAGE;
  const text = normalizeErrorText(error).trim();
  return text || '传输失败';
}

module.exports = {
  NETWORK_FRIENDLY_MESSAGE,
  isNetworkTransferError,
  friendlyTransferErrorMessage,
  isUserAbortTransferError,
  normalizeErrorText,
};
