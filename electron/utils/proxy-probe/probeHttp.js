'use strict';

const http = require('http');
const https = require('https');
const net = require('net');
const { classifyProbeError } = require('./errorClassify');

const DEFAULT_TIMEOUT_MS = 10000;
const REACHABLE_STATUS = (code) => Number(code) > 0 && Number(code) < 600;

/**
 * 临时屏蔽环境变量代理，避免 HTTP_PROXY/HTTPS_PROXY 把「直连/指定代理」探测拐去系统代理。
 */
async function withEnvProxyDisabled(fn) {
  const keys = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy'];
  const saved = {};
  for (const key of keys) {
    if (process.env[key] != null) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  }
  const prevNoProxy = process.env.NO_PROXY;
  const prevNoProxyL = process.env.no_proxy;
  process.env.NO_PROXY = '*';
  process.env.no_proxy = '*';
  try {
    return await fn();
  } finally {
    for (const key of keys) {
      if (saved[key] != null) process.env[key] = saved[key];
      else delete process.env[key];
    }
    if (prevNoProxy == null) delete process.env.NO_PROXY;
    else process.env.NO_PROXY = prevNoProxy;
    if (prevNoProxyL == null) delete process.env.no_proxy;
    else process.env.no_proxy = prevNoProxyL;
  }
}

/** TCP 探测主机端口是否可达（不经 HTTP 系统代理） */
function tcpConnectProbe(host, port, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const h = String(host || '').trim();
  const p = parseInt(String(port || '').trim(), 10);
  const startedAt = Date.now();
  if (!h || Number.isNaN(p)) {
    return Promise.resolve({
      ok: false,
      elapsedMs: 0,
      error: '主机或端口无效',
      errorKind: 'connect',
    });
  }
  return new Promise((resolve) => {
    const socket = net.connect({ host: h, port: p });
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch (_) {}
      resolve({ ...result, elapsedMs: Date.now() - startedAt, host: h, port: p });
    };
    socket.setTimeout(Math.max(500, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));
    socket.once('connect', () => done({ ok: true }));
    socket.once('timeout', () => {
      const err = new Error('timeout');
      err.code = 'ETIMEDOUT';
      const d = classifyProbeError(err);
      done({ ok: false, error: 'TCP 连接超时', errorKind: d.kind, errorTitle: d.title, errorHint: d.hint });
    });
    socket.once('error', (error) => {
      const d = classifyProbeError(error);
      done({
        ok: false,
        error: error.message || String(error),
        errorKind: d.kind,
        errorTitle: d.title,
        errorHint: d.hint,
      });
    });
  });
}

/**
 * 对 URL 发起 HEAD（失败或 405 时降级 GET），可选经代理。
 * 「可达」标准：拿到任意 HTTP 状态码（含 3xx/4xx），说明链路已通。
 */
async function probeOnce(url, opts = {}) {
  return withEnvProxyDisabled(async () => {
    const timeoutMs = opts.timeoutMs != null ? Number(opts.timeoutMs) : DEFAULT_TIMEOUT_MS;
    const proxyUrl = String(opts.proxyUrl || '').trim();
    const method = String(opts.method || 'HEAD').toUpperCase() === 'GET' ? 'GET' : 'HEAD';
    const startedAt = Date.now();

    try {
      const result = proxyUrl
        ? await requestViaProxy(url, proxyUrl, method, timeoutMs)
        : await requestDirect(url, method, timeoutMs);

      const elapsedMs = Date.now() - startedAt;
      const statusCode = result.statusCode;
      // HEAD 被拒绝时由上层改 GET；此处 405 仍算「主机可达」但标记 needGetFallback
      if (method === 'HEAD' && (statusCode === 405 || statusCode === 501)) {
        return {
          ok: true,
          reachable: true,
          needGetFallback: true,
          statusCode,
          method,
          elapsedMs,
          finalUrl: result.finalUrl || url,
          proxyUrl: proxyUrl || '',
        };
      }
      return {
        ok: REACHABLE_STATUS(statusCode),
        reachable: REACHABLE_STATUS(statusCode),
        needGetFallback: false,
        statusCode,
        method,
        elapsedMs,
        finalUrl: result.finalUrl || url,
        proxyUrl: proxyUrl || '',
      };
    } catch (error) {
      const elapsedMs = Date.now() - startedAt;
      const diagnosed = classifyProbeError(error, error?.statusCode);
      return {
        ok: false,
        reachable: false,
        needGetFallback: false,
        statusCode: error?.statusCode || 0,
        method,
        elapsedMs,
        error: error?.message || String(error),
        errorKind: diagnosed.kind,
        errorTitle: diagnosed.title,
        errorHint: diagnosed.hint,
        proxyUrl: proxyUrl || '',
      };
    }
  });
}

/** HEAD 优先，405/501 或连接类失败时再试 GET（仅当 HEAD 明确方法不支持） */
async function probeUrl(url, opts = {}) {
  const head = await probeOnce(url, { ...opts, method: 'HEAD' });
  if (head.ok && !head.needGetFallback) return head;
  if (head.needGetFallback || (!head.ok && head.errorKind === 'unknown' && /method|not allowed/i.test(String(head.error || '')))) {
    const getRes = await probeOnce(url, { ...opts, method: 'GET' });
    getRes.fallbackFrom = 'HEAD';
    return getRes;
  }
  // HEAD 失败且非「方法不支持」：再试一次 GET，部分代理对 HEAD 处理异常
  if (!head.ok && head.errorKind !== 'auth' && head.errorKind !== 'protocol') {
    const getRes = await probeOnce(url, { ...opts, method: 'GET' });
    if (getRes.ok) {
      getRes.fallbackFrom = 'HEAD';
      return getRes;
    }
  }
  return head;
}

function requestDirect(url, method, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const lib = /^https:/i.test(url) ? https : http;
    const req = lib.request(url, { method, timeout: timeoutMs }, (res) => {
      // 只关心状态，丢弃 body
      res.resume();
      res.on('end', () => {
        if (settled) return;
        settled = true;
        resolve({ statusCode: res.statusCode, finalUrl: url });
      });
    });
    req.on('timeout', () => {
      req.destroy();
      if (settled) return;
      settled = true;
      const err = new Error('timeout');
      err.code = 'ETIMEDOUT';
      reject(err);
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
    req.end();
  });
}

async function requestViaProxy(targetUrl, proxyUrl, method, timeoutMs) {
  const isSocks = /^socks/i.test(proxyUrl);
  if (isSocks) {
    const { SocksProxyAgent } = await import('socks-proxy-agent');
    const agent = new SocksProxyAgent(proxyUrl, { timeout: timeoutMs });
    return requestWithAgent(targetUrl, method, timeoutMs, agent, { rejectUnauthorized: false });
  }
  const isTargetHttps = /^https:/i.test(targetUrl);
  const { HttpsProxyAgent } = await import('https-proxy-agent');
  const { HttpProxyAgent } = await import('http-proxy-agent');
  const AgentCtor = isTargetHttps ? HttpsProxyAgent : HttpProxyAgent;
  const agent = new AgentCtor(proxyUrl, { rejectUnauthorized: false });
  return requestWithAgent(targetUrl, method, timeoutMs, agent, isTargetHttps ? { rejectUnauthorized: false } : {});
}

function requestWithAgent(url, method, timeoutMs, agent, extraOpts = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const lib = /^https:/i.test(url) ? https : http;
    const req = lib.request(url, { method, agent, timeout: timeoutMs, ...extraOpts }, (res) => {
      // 代理鉴权失败
      if (res.statusCode === 407) {
        res.resume();
        const err = new Error('HTTP 407 Proxy Authentication Required');
        err.statusCode = 407;
        err.code = 'ERR_PROXY_AUTH';
        if (settled) return;
        settled = true;
        reject(err);
        return;
      }
      res.resume();
      res.on('end', () => {
        if (settled) return;
        settled = true;
        resolve({ statusCode: res.statusCode, finalUrl: url });
      });
    });
    req.on('timeout', () => {
      req.destroy();
      if (settled) return;
      settled = true;
      const err = new Error('timeout');
      err.code = 'ETIMEDOUT';
      reject(err);
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
    req.end();
  });
}

module.exports = {
  probeUrl,
  probeOnce,
  tcpConnectProbe,
  withEnvProxyDisabled,
  DEFAULT_TIMEOUT_MS,
};
