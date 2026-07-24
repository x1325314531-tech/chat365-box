'use strict';

/**
 * 与会话 / netCheckCtr 一致：用隐藏 BrowserWindow + session.setProxy 探测。
 * 避免 Node http/HttpsProxyAgent 绕过代理或误走系统代理导致「改错密码仍成功」。
 */

const { BrowserWindow } = require('electron');
const {
  gost_ensureGostProxyChain,
  gost_stopGostProxyChain,
  gost_toElectronProxyRulesFromUrl,
} = require('../TwoLevelProxyChain');
const { classifyProbeError } = require('./errorClassify');

const DEFAULT_TIMEOUT_MS = 10000;

function toProxyRulesFromNodeUrl(proxyUrl) {
  const raw = String(proxyUrl || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    const hostPort = `${parsed.hostname}:${parsed.port || (parsed.protocol === 'https:' ? '443' : '80')}`;
    if (/^socks/i.test(parsed.protocol)) return `socks5://${hostPort}`;
    return `http=${hostPort};https=${hostPort}`;
  } catch (_) {
    return '';
  }
}

function errorText(error) {
  const code = error?.code || error?.errno || '';
  const message = error?.message || String(error || '未知网络错误');
  return code ? `${code}: ${message}` : message;
}

/**
 * 等待页面“可访问”：与肉眼打开网页更接近。
 * - did-finish-load / dom-ready 算成功
 * - 重定向常见的 ERR_ABORTED(-3) 不立刻判失败，继续等后续完成
 * - 超时但已落到同站 https 地址，也视为成功（慢站/首屏未完全 finish）
 */
function waitForPageReachable(wc, targetUrl, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let sawAbort = false;
    const targetHost = safeHostname(targetUrl);

    const finish = (ok, extra = {}) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (ok) resolve(extra);
      else reject(extra.error || new Error(extra.message || '页面加载失败'));
    };

    const onFinish = () => {
      const finalUrl = wc.isDestroyed() ? '' : (wc.getURL() || '');
      if (/^https?:\/\//i.test(finalUrl)) {
        finish(true, { finalUrl, note: 'did-finish-load' });
      }
    };

    const onDomReady = () => {
      const finalUrl = wc.isDestroyed() ? '' : (wc.getURL() || '');
      if (/^https?:\/\//i.test(finalUrl)) {
        finish(true, { finalUrl, note: 'dom-ready' });
      }
    };

    const onFail = (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame) return;
      // -3 ERR_ABORTED：跳转/取消导航，WhatsApp/Facebook 很常见，继续等
      if (Number(errorCode) === -3) {
        sawAbort = true;
        return;
      }
      const err = new Error(`${errorDescription || 'load failed'} (${errorCode})`);
      err.code = `ERR_${errorCode}`;
      finish(false, { error: err, finalUrl: validatedURL || '' });
    };

    const timer = setTimeout(() => {
      const finalUrl = wc.isDestroyed() ? '' : (wc.getURL() || '');
      const finalHost = safeHostname(finalUrl);
      // 超时但已打开目标同站页面：按“网页能开”处理
      if (/^https?:\/\//i.test(finalUrl) && targetHost && finalHost && (
        finalHost === targetHost
        || finalHost.endsWith(`.${targetHost}`)
        || targetHost.endsWith(`.${finalHost}`)
      )) {
        finish(true, { finalUrl, note: sawAbort ? 'timeout-but-same-host-after-redirect' : 'timeout-but-same-host' });
        return;
      }
      const err = new Error('timeout');
      err.code = 'ETIMEDOUT';
      finish(false, { error: err, finalUrl });
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      try { wc.removeListener('did-finish-load', onFinish); } catch (_) {}
      try { wc.removeListener('dom-ready', onDomReady); } catch (_) {}
      try { wc.removeListener('did-fail-load', onFail); } catch (_) {}
    };

    wc.on('did-finish-load', onFinish);
    wc.on('dom-ready', onDomReady);
    wc.on('did-fail-load', onFail);

    Promise.resolve(wc.loadURL(targetUrl)).catch((error) => {
      // loadURL reject 也可能是 -3 aborted，交给 did-fail-load / 后续 finish 判断
      const msg = String(error?.message || error || '');
      if (/ERR_ABORTED|-3|aborted/i.test(msg)) {
        sawAbort = true;
        return;
      }
      finish(false, { error });
    });
  });
}

function safeHostname(url) {
  try {
    return new URL(String(url || '')).hostname.replace(/^www\./i, '').toLowerCase();
  } catch (_) {
    return '';
  }
}

/**
 * @param {{
 *   targetUrl: string,
 *   mode?: 'direct' | 'fixed_servers' | 'system',
 *   proxyRules?: string,
 *   useGost?: boolean,
 *   systemProxyNodeUrl?: string|null,
 *   customProxyNodeUrl?: string,
 *   timeoutMs?: number,
 * }} opts
 */
async function probeViaElectronSession(opts = {}) {
  const targetUrl = String(opts.targetUrl || '').trim();
  const timeoutMs = opts.timeoutMs != null ? Number(opts.timeoutMs) : DEFAULT_TIMEOUT_MS;
  if (!targetUrl) {
    return { ok: false, error: '缺少目标 URL', errorKind: 'unknown', elapsedMs: 0 };
  }

  const startedAt = Date.now();
  const partition = `checknet-probe-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const probeWin = new BrowserWindow({
    show: false,
    webPreferences: {
      partition,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const wc = probeWin.webContents;
  const gostCtx = {};

  try {
    let rules = String(opts.proxyRules || '').trim();
    let mode = opts.mode || 'direct';
    let localGostUrl = '';
    let resolvedProxy = '';

    if (opts.useGost) {
      const customNode = String(opts.customProxyNodeUrl || '').trim();
      if (!customNode) {
        throw new Error('gost 上游会话代理节点无效');
      }
      localGostUrl = await gost_ensureGostProxyChain(
        gostCtx,
        opts.systemProxyNodeUrl || null,
        customNode,
        Math.max(timeoutMs, 8000)
      );
      rules = gost_toElectronProxyRulesFromUrl(localGostUrl);
      if (!rules) {
        throw new Error('gost 本地代理地址无效');
      }
      mode = 'fixed_servers';
    } else if (mode === 'fixed_servers' && !rules && opts.systemProxyNodeUrl) {
      rules = toProxyRulesFromNodeUrl(opts.systemProxyNodeUrl);
    }

    // 与 netCheckCtr / 会话一致：显式 mode，禁止静默回退系统代理
    if (mode === 'direct') {
      await wc.session.setProxy({ mode: 'direct' });
    } else if (mode === 'system') {
      await wc.session.setProxy({ mode: 'system' });
    } else {
      if (!rules) {
        throw new Error('fixed_servers 模式缺少 proxyRules');
      }
      await wc.session.setProxy({
        mode: 'fixed_servers',
        proxyRules: rules,
      });
    }
    if (typeof wc.session.closeAllConnections === 'function') {
      await wc.session.closeAllConnections();
    }
    try {
      resolvedProxy = await wc.session.resolveProxy(targetUrl);
    } catch (_) {
      resolvedProxy = '';
    }

    // 探测窗口忽略证书问题，减少「浏览器能开、检测因证书失败」的偏差
    try {
      wc.session.setCertificateVerifyProc((_req, callback) => callback(0));
    } catch (_) {}

    const loaded = await waitForPageReachable(wc, targetUrl, timeoutMs);

    let bodyText = '';
    if (opts.readBodyText) {
      try {
        bodyText = await wc.executeJavaScript(
          'document.body ? (document.body.innerText || document.body.textContent || "") : ""'
        );
        bodyText = String(bodyText || '').slice(0, 20000);
      } catch (_) {
        bodyText = '';
      }
    }

    return {
      ok: true,
      statusCode: 200,
      elapsedMs: Date.now() - startedAt,
      finalUrl: loaded.finalUrl || wc.getURL() || targetUrl,
      resolvedProxy,
      localGostUrl,
      proxyRules: rules || mode,
      method: 'LOAD',
      note: loaded.note || '',
      bodyText,
    };
  } catch (error) {
    const diagnosed = classifyProbeError(error);
    return {
      ok: false,
      statusCode: 0,
      elapsedMs: Date.now() - startedAt,
      error: errorText(error),
      errorKind: diagnosed.kind,
      errorTitle: diagnosed.title,
      errorHint: diagnosed.hint,
      finalUrl: wc.isDestroyed() ? '' : (wc.getURL() || ''),
    };
  } finally {
    gost_stopGostProxyChain(gostCtx);
    try {
      if (!wc.isDestroyed()) wc.destroy();
    } catch (_) {}
    try {
      if (!probeWin.isDestroyed()) probeWin.destroy();
    } catch (_) {}
  }
}

/**
 * 公网 URL 探测：任一成功即可。
 * @param {object} baseOpts Electron 代理选项
 * @param {string[]} publicUrls
 * @param {(url: string, meta?: { round?: number, parallel?: boolean }) => void} [onAttempt]
 * @param {{
 *   parallel?: boolean,
 *   concurrency?: number,
 *   retries?: number,
 *   retryDelayMs?: number,
 * }} [probeOpts]
 * - parallel：多 URL 并行竞速（默认 true），避免某一站卡住拖死整轮
 * - retries：整轮失败后再试次数（不含首轮，默认 0）
 */
async function probePublicAnyElectron(baseOpts, publicUrls, onAttempt, probeOpts = {}) {
  const urls = (Array.isArray(publicUrls) ? publicUrls : []).filter(Boolean);
  const parallel = probeOpts.parallel !== false;
  const concurrency = Math.max(1, Math.min(urls.length || 1, Number(probeOpts.concurrency) || 2));
  const retries = Math.max(0, Number(probeOpts.retries) || 0);
  const retryDelayMs = Math.max(0, Number(probeOpts.retryDelayMs) || 400);
  const tried = [];
  const startedAt = Date.now();
  const rounds = 1 + retries;

  const preferFail = () => {
    const last = tried[tried.length - 1] || {};
    const authHit = tried.find((t) => t.errorKind === 'auth');
    const protoHit = tried.find((t) => t.errorKind === 'protocol');
    return authHit || protoHit || last;
  };

  const toFailResult = () => {
    const prefer = preferFail();
    const diagnosed = classifyProbeError({ message: prefer.error || '全部公网探测失败' });
    return {
      ok: false,
      hitUrl: '',
      statusCode: 0,
      elapsedMs: Date.now() - startedAt,
      tried,
      error: prefer.error || diagnosed.hint,
      errorKind: prefer.errorKind || diagnosed.kind,
      errorTitle: prefer.errorKind === 'auth'
        ? '代理账号或密码可能不正确'
        : prefer.errorKind === 'protocol'
          ? '代理协议可能选错'
          : diagnosed.title,
      errorHint: prefer.errorKind === 'auth'
        ? '请核对用户名、密码。'
        : prefer.errorKind === 'protocol'
          ? '请确认是 HTTP / HTTPS / SOCKS5。'
          : diagnosed.hint,
    };
  };

  const toOkResult = (url, res) => ({
    ok: true,
    hitUrl: url,
    statusCode: res.statusCode,
    elapsedMs: Date.now() - startedAt,
    method: res.method,
    resolvedProxy: res.resolvedProxy,
    localGostUrl: res.localGostUrl,
    proxyRules: res.proxyRules,
    tried,
  });

  const probeOne = async (url, round) => {
    if (typeof onAttempt === 'function') {
      onAttempt(url, { round, parallel });
    }
    const res = await probeViaElectronSession({ ...baseOpts, targetUrl: url });
    const entry = {
      url,
      ok: res.ok,
      elapsedMs: res.elapsedMs,
      error: res.error || '',
      errorKind: res.errorKind || '',
      resolvedProxy: res.resolvedProxy || '',
      round,
    };
    tried.push(entry);
    return { url, res, entry };
  };

  /** 有限并发：任一成功立即返回；其余继续跑完但不阻塞成功路径 */
  const raceBatch = async (batchUrls, round) => {
    if (!batchUrls.length) return null;
    return new Promise((resolve) => {
      let pending = batchUrls.length;
      let settled = false;
      for (const url of batchUrls) {
        probeOne(url, round).then(({ url: hit, res }) => {
          if (!settled && res.ok) {
            settled = true;
            resolve({ url: hit, res });
            return;
          }
          pending -= 1;
          if (!settled && pending <= 0) resolve(null);
        }).catch(() => {
          pending -= 1;
          if (!settled && pending <= 0) resolve(null);
        });
      }
    });
  };

  for (let round = 1; round <= rounds; round += 1) {
    if (round > 1 && retryDelayMs > 0) {
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }

    if (!parallel || urls.length <= 1) {
      for (const url of urls) {
        const { url: hit, res } = await probeOne(url, round);
        if (res.ok) return toOkResult(hit, res);
      }
      continue;
    }

    // 分批并行竞速（默认每批 2 个，减轻本地 Clash/gost 瞬时压力）
    for (let i = 0; i < urls.length; i += concurrency) {
      const batch = urls.slice(i, i + concurrency);
      const hit = await raceBatch(batch, round);
      if (hit) return toOkResult(hit.url, hit.res);
    }
  }

  return toFailResult();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
}

async function probeTargetWithRetriesElectron(baseOpts, targetUrl, retries, onAttempt) {
  const max = Math.max(1, Number(retries) || 3);
  const attempts = [];
  for (let i = 1; i <= max; i += 1) {
    if (typeof onAttempt === 'function') onAttempt(i, max);
    // 重试前短暂间隔，给双跳链路 / 本地 VPN 喘息
    if (i > 1) await sleep(350);
    const res = await probeViaElectronSession({ ...baseOpts, targetUrl });
    attempts.push({
      attempt: i,
      ok: res.ok,
      elapsedMs: res.elapsedMs,
      error: res.error || '',
      errorKind: res.errorKind || '',
      resolvedProxy: res.resolvedProxy || '',
    });
    if (res.ok) {
      return {
        ok: true,
        attempt: i,
        statusCode: res.statusCode || 200,
        elapsedMs: attempts.reduce((s, a) => s + a.elapsedMs, 0),
        attempts,
        method: 'LOAD',
        resolvedProxy: res.resolvedProxy,
        localGostUrl: res.localGostUrl,
      };
    }
  }
  const last = attempts[attempts.length - 1] || {};
  const authHit = attempts.find((a) => a.errorKind === 'auth');
  const prefer = authHit || last;
  return {
    ok: false,
    attempt: max,
    statusCode: 0,
    elapsedMs: attempts.reduce((s, a) => s + a.elapsedMs, 0),
    attempts,
    error: prefer.error || '目标不可达',
    errorKind: prefer.errorKind || 'unknown',
    errorTitle: prefer.errorKind === 'auth' ? '代理账号或密码可能不正确' : '目标网址访问失败',
    errorHint: prefer.errorKind === 'auth'
      ? '请核对用户名、密码。'
      : '若浏览器能开但检测失败：请看是「直通代理」还是「系统代理」列失败；浏览器通常走系统代理。也可再测一次或略增超时。',
  };
}

module.exports = {
  probeViaElectronSession,
  probePublicAnyElectron,
  probeTargetWithRetriesElectron,
  toProxyRulesFromNodeUrl,
  DEFAULT_TIMEOUT_MS,
  sleep,
};
