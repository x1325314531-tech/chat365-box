'use strict';

/**
 * 根据探测错误推断「密码 / 协议 / 连通 / 超时」等原因。
 * 无法 100% 断言密码错误，但 407 / SOCKS 鉴权失败可高度提示账号密码问题。
 */

function textOf(error) {
  if (!error) return '';
  const code = error.code || error.errno || '';
  const msg = error.message || String(error);
  return `${code} ${msg}`.toLowerCase();
}

function classifyProbeError(error, httpStatus) {
  const status = Number(httpStatus) || 0;
  const t = textOf(error);

  if (status === 407 || /407|proxy authentication required|authentication failed|auth failed|not authorized|socks.*auth|username.*password/i.test(t)) {
    return {
      kind: 'auth',
      title: '代理账号或密码可能不正确',
      hint: '请核对用户名、密码；若代理商要求无认证，请清空账号密码后再试。',
    };
  }

  if (/wrong protocol|unsupported protocol|eproto|err_ssl|ssl_|tls_|unexpected token|malformed|bad response|parse error|http\/1|not a socks|socks.*version|connect.*failed.*http|tunneling socket could not be established/i.test(t)) {
    return {
      kind: 'protocol',
      title: '代理协议可能选错',
      hint: '请确认是 HTTP / HTTPS / SOCKS5。常见情况：填了 SOCKS5 却选 HTTP，或反过来。',
    };
  }

  if (/etimedout|timeout|timed out|esockettimedout/i.test(t)) {
    return {
      kind: 'timeout',
      title: '连接超时',
      hint: '代理节点较慢、不可达，或当前网络到该代理不稳定。',
    };
  }

  if (/econnrefused|enotfound|eai_again|getaddrinfo|ehostunreach|enetunreach|econnreset/i.test(t)) {
    return {
      kind: 'connect',
      title: '无法连接到代理或目标',
      hint: '请检查主机、端口是否正确，以及本机/VPN 是否能访问该代理 IP。',
    };
  }

  return {
    kind: 'unknown',
    title: '探测失败',
    hint: error?.message || String(error || '未知错误'),
  };
}

module.exports = {
  classifyProbeError,
};
