'use strict';

const { app } = require('electron');
const {
  gost_getSystemProxyForUrl,
  gost_buildProxyNodeUrl,
  gost_ensureGostProxyChain,
  gost_stopGostProxyChain,
  gost_toElectronProxyRulesFromUrl,
} = require('../TwoLevelProxyChain');
const { getPlatformUrl, DEFAULT_PLATFORMS } = require('../../service/window-support/platforms');
const { tcpConnectProbe, DEFAULT_TIMEOUT_MS } = require('./probeHttp');
const {
  probePublicAnyElectron,
  probeTargetWithRetriesElectron,
  toProxyRulesFromNodeUrl,
  sleep,
} = require('./probeElectron');
const { classifyProbeError } = require('./errorClassify');

const PUBLIC_PROBE_URLS = [
  'https://www.baidu.com',
  'https://www.apple.com',
  'https://1.1.1.1',
  'https://www.cloudflare.com',
];

const TARGET_RETRIES = 3;
/** 目标网址单次探测超时（略长于公网探测） */
const TARGET_TIMEOUT_MS = 11000;
/** 直通代理列：公网/目标超时略放宽，配合预热+重试 */
const CHAIN_A_TIMEOUT_MS = 15000;
const CHAIN_A_TARGET_TIMEOUT_MS = 16000;
/** 双跳（系统代理→配置代理）更慢，超时与直通列同级 */
const CHAIN_B_TIMEOUT_MS = 15000;
const CHAIN_B_TARGET_TIMEOUT_MS = 16000;
/** gost 刚起来时预热，降低冷启动假失败 */
const GOST_SETTLE_MS = 500;
/** 公网整轮失败后再试次数（不含首轮；左右列共用） */
const PUBLIC_PROBE_RETRIES = 2;

function createStep(id, title, group) {
  return {
    id,
    title,
    group: group || 'main',
    status: 'pending',
    detail: '',
    elapsedMs: 0,
    errorKind: '',
    meta: {},
  };
}

function normalizeHttpUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (/^(chrome-extension:|about:|file:)/i.test(value)) return '';
  if (/^https?:\/\//i.test(value)) return value;
  return `https://${value}`;
}

function resolveTargetUrl(args = {}) {
  const fromArgs = normalizeHttpUrl(args.targetUrl || args.url);
  if (fromArgs) return fromArgs;
  const platform = String(args.platform || '').trim();
  const platforms = (app && app.platforms) || DEFAULT_PLATFORMS;
  return normalizeHttpUrl(getPlatformUrl(platforms, platform)) || '';
}

async function resolveTargetUrlAsync(args = {}) {
  let url = resolveTargetUrl(args);
  if (url) return url;
  const cardId = String(args.cardId || args.card_id || '').trim();
  if (cardId && app?.sdb) {
    try {
      const card = await app.sdb.selectOne('cards', { card_id: cardId });
      url = normalizeHttpUrl(card?.platform_url);
      if (url) return url;
      const platforms = (app && app.platforms) || DEFAULT_PLATFORMS;
      return normalizeHttpUrl(getPlatformUrl(platforms, card?.platform || args.platform)) || '';
    } catch (_) {}
  }
  return '';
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

/**
 * 执行完整代理网络检测。
 * 代理相关步骤与会话一致：gost 起链 + Electron session.setProxy(fixed_servers)。
 */
async function runProxyNetCheck(args = {}, onProgress) {
  const timeoutMs = args.timeoutMs != null ? Number(args.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const targetTimeoutMs = args.targetTimeoutMs != null ? Number(args.targetTimeoutMs) : TARGET_TIMEOUT_MS;
  const targetRetries = args.targetRetries != null ? Number(args.targetRetries) : TARGET_RETRIES;
  const chainATimeoutMs = args.chainATimeoutMs != null ? Number(args.chainATimeoutMs) : Math.max(timeoutMs, CHAIN_A_TIMEOUT_MS);
  const chainATargetTimeoutMs = args.chainATargetTimeoutMs != null
    ? Number(args.chainATargetTimeoutMs)
    : Math.max(targetTimeoutMs, CHAIN_A_TARGET_TIMEOUT_MS);
  const chainBTimeoutMs = args.chainBTimeoutMs != null ? Number(args.chainBTimeoutMs) : Math.max(timeoutMs, CHAIN_B_TIMEOUT_MS);
  const chainBTargetTimeoutMs = args.chainBTargetTimeoutMs != null
    ? Number(args.chainBTargetTimeoutMs)
    : Math.max(targetTimeoutMs, CHAIN_B_TARGET_TIMEOUT_MS);
  const cfg = buildProxyConfig(args);
  const valid = validateProxyConfig(cfg);
  if (!valid.ok) {
    return { status: false, message: valid.message, steps: [], summary: null };
  }

  const targetUrl = await resolveTargetUrlAsync(args);
  const customNode = gost_buildProxyNodeUrl({
    proxyType: cfg.proxyType === 'socks5h' ? 'socks5' : cfg.proxyType,
    host: cfg.host,
    port: cfg.port,
    username: cfg.username,
    password: cfg.password,
  });
  if (!customNode) {
    return { status: false, message: '无法根据当前配置构建代理节点', steps: [], summary: null };
  }

  const systemProxyUrl = await gost_getSystemProxyForUrl(targetUrl || 'https://www.cloudflare.com').catch(() => null);
  const chainALabel = `gost → ${cfg.proxyType}://${cfg.host}:${cfg.port}（直通，不含系统代理）`;
  const chainBLabel = systemProxyUrl
    ? `gost → 系统代理 → ${cfg.proxyType}://${cfg.host}:${cfg.port}`
    : '';

  const steps = [
    createStep('env.system', '检测系统代理环境', 'env'),
    createStep('local.direct', '本地直连公网', 'local'),
    createStep('proxy.auth', 'TCP直连代理IP:端口', 'lineA'),
    createStep('A.public', '直通代理 · 公网（gost）', 'lineA'),
    createStep('A.target', '直通代理 · 平台网址（gost）', 'lineA'),
    createStep('B.system', '系统代理公网', 'lineB'),
    createStep('B.public', '系统代理+配置代理 · 公网（gost）', 'lineB'),
    createStep('B.target', '系统代理+配置代理 · 平台网址（gost）', 'lineB'),
  ];

  const publish = (extra = {}) => {
    if (typeof onProgress === 'function') {
      onProgress({
        steps: steps.map((s) => ({ ...s })),
        targetUrl,
        systemProxyUrl: systemProxyUrl || '',
        proxyLabel: `${cfg.proxyType.toUpperCase()} ${cfg.host}:${cfg.port}`,
        ...extra,
      });
    }
  };

  const setRunning = (id, detail) => {
    const step = steps.find((s) => s.id === id);
    if (!step) return;
    step.status = 'running';
    step.detail = detail || '检测中…';
    publish({ currentStepId: id });
  };

  const setDone = (id, status, detail, extra = {}) => {
    const step = steps.find((s) => s.id === id);
    if (!step) return;
    step.status = status;
    step.detail = detail || '';
    step.elapsedMs = extra.elapsedMs || step.elapsedMs || 0;
    step.errorKind = extra.errorKind || '';
    step.meta = { ...(step.meta || {}), ...extra };
    publish({ currentStepId: id });
  };

  setRunning('env.system', '正在读取 Windows 系统代理…');
  if (systemProxyUrl) {
    setDone('env.system', 'success', `已检测到系统代理：${systemProxyUrl}`, { systemProxyUrl });
  } else {
    setDone('env.system', 'success', '未检测到系统代理（将跳过右侧系统代理相关步骤）');
  }

  // —— 本地直连：Electron mode=direct，强制绕过系统代理 ——
  setRunning('local.direct', '正在以 direct 模式探测公网…');
  const localRes = await probePublicAnyElectron(
    { mode: 'direct', timeoutMs },
    PUBLIC_PROBE_URLS,
    (url) => setRunning('local.direct', `直连访问 ${url} …`),
    { parallel: true, concurrency: 2 }
  );
  if (localRes.ok) {
    setDone('local.direct', 'success', `本地直连正常（命中 ${localRes.hitUrl}，Chromium: ${localRes.resolvedProxy || 'DIRECT'}）`, {
      elapsedMs: localRes.elapsedMs,
      hitUrl: localRes.hitUrl,
    });
  } else {
    setDone('local.direct', 'failed', `本地直连异常：${localRes.errorTitle || localRes.error}`, {
      elapsedMs: localRes.elapsedMs,
      errorKind: localRes.errorKind,
      errorHint: localRes.errorHint,
    });
  }

  const gostCtxA = {};
  const gostCtxB = {};
  let lineAPublicOk = false;
  let lineATargetOk = false;
  let lineBPublicOk = false;
  let lineBTargetOk = false;
  let lineBSkipped = !systemProxyUrl;

  try {
    setRunning('proxy.auth', `正在 TCP 连接 ${cfg.host}:${cfg.port} …`);
    const tcpProbe = await tcpConnectProbe(cfg.host, cfg.port, timeoutMs);
    if (tcpProbe.ok) {
      setDone('proxy.auth', 'success', `TCP 可连通 ${cfg.host}:${cfg.port}`, {
        elapsedMs: tcpProbe.elapsedMs,
      });
    } else {
      setDone('proxy.auth', 'failed', `TCP 无法直连 ${cfg.host}:${cfg.port}：${tcpProbe.error || '失败'}`, {
        elapsedMs: tcpProbe.elapsedMs,
        errorKind: tcpProbe.errorKind || 'connect',
        errorHint: '直通代理列若也失败，说明必须经系统代理才能连上该代理。',
      });
    }

    // —— 左右两列并行：各自独立 gost 进程 / Electron partition，互不共用 ——
    const runLineA = async () => {
      let rulesA = '';
      setRunning('A.public', `正在启动 ${chainALabel} …`);
      try {
        // 第二个参数 null：本列 gost 上游不含系统代理
        const localProxyA = await gost_ensureGostProxyChain(gostCtxA, null, customNode, Math.max(chainATimeoutMs, 8000));
        rulesA = gost_toElectronProxyRulesFromUrl(localProxyA);
        if (!rulesA) throw new Error('gost 本地代理地址无效');
      } catch (error) {
        const d = classifyProbeError(error);
        setDone('A.public', 'failed', `gost 启动失败：${d.title}。${error.message || d.hint}`, {
          errorKind: d.kind,
          errorHint: d.hint,
          chain: chainALabel,
        });
        setDone('A.target', 'skipped', '因 gost 启动失败而跳过');
        return;
      }

      // 与系统代理列相同：预热 + 公网并行竞速 + 整轮重试
      setRunning('A.public', `直通代理预热 ${GOST_SETTLE_MS}ms…`);
      await sleep(GOST_SETTLE_MS);

      setRunning('A.public', `Electron 经 ${rulesA} 探测公网（并行+重试）…`);
      const aPublic = await probePublicAnyElectron(
        { mode: 'fixed_servers', proxyRules: rulesA, timeoutMs: chainATimeoutMs },
        PUBLIC_PROBE_URLS,
        (url, meta) => {
          const round = meta?.round > 1 ? `第${meta.round}轮 ` : '';
          setRunning('A.public', `${round}直通代理访问 ${url} …`);
        },
        {
          parallel: true,
          concurrency: 2,
          retries: PUBLIC_PROBE_RETRIES,
          retryDelayMs: 500,
        }
      );
      if (aPublic.ok) {
        lineAPublicOk = true;
        setDone('A.public', 'success', `直通代理公网正常 · ${chainALabel} · 命中 ${aPublic.hitUrl} · ${aPublic.resolvedProxy || rulesA}`, {
          elapsedMs: aPublic.elapsedMs,
          hitUrl: aPublic.hitUrl,
          chain: chainALabel,
          proxyRules: rulesA,
          resolvedProxy: aPublic.resolvedProxy,
        });
      } else {
        setDone('A.public', 'failed', `直通代理公网失败：${aPublic.errorTitle || aPublic.error}（请核对主机/端口/账号密码；${chainALabel}）`, {
          elapsedMs: aPublic.elapsedMs,
          errorKind: aPublic.errorKind,
          errorHint: aPublic.errorHint,
          chain: chainALabel,
          proxyRules: rulesA,
        });
      }

      if (!targetUrl) {
        setDone('A.target', 'skipped', '当前平台无有效目标网址，已跳过');
        return;
      }
      setRunning('A.target', `直通代理访问目标 ${targetUrl}…`);
      const aTarget = await probeTargetWithRetriesElectron(
        { mode: 'fixed_servers', proxyRules: rulesA, timeoutMs: chainATargetTimeoutMs },
        targetUrl,
        Math.max(targetRetries, 3),
        (i, max) => setRunning('A.target', `目标第 ${i}/${max} 次：${targetUrl}`)
      );
      if (aTarget.ok) {
        lineATargetOk = true;
        setDone('A.target', 'success', `直通代理目标可达（第 ${aTarget.attempt} 次 · ${aTarget.resolvedProxy || rulesA}）`, {
          elapsedMs: aTarget.elapsedMs,
          chain: chainALabel,
          proxyRules: rulesA,
        });
      } else {
        setDone('A.target', 'failed', `直通代理下目标异常：${aTarget.errorTitle || aTarget.error}`, {
          elapsedMs: aTarget.elapsedMs,
          errorKind: aTarget.errorKind,
          errorHint: aTarget.errorHint,
          chain: chainALabel,
        });
      }
    };

    const runLineB = async () => {
      if (!systemProxyUrl) {
        setDone('B.system', 'skipped', '无系统代理，跳过');
        setDone('B.public', 'skipped', '无系统代理，跳过');
        setDone('B.target', 'skipped', '无系统代理，跳过');
        lineBSkipped = true;
        return;
      }

      const sysRules = toProxyRulesFromNodeUrl(systemProxyUrl);
      setRunning('B.system', '正在经系统代理探测公网…');
      const bSys = await probePublicAnyElectron(
        { mode: 'fixed_servers', proxyRules: sysRules, timeoutMs },
        PUBLIC_PROBE_URLS,
        (url) => setRunning('B.system', `系统代理访问 ${url} …`),
        { parallel: true, concurrency: 2 }
      );
      if (bSys.ok) {
        setDone('B.system', 'success', `系统代理公网正常（命中 ${bSys.hitUrl} · ${bSys.resolvedProxy || sysRules}）`, {
          elapsedMs: bSys.elapsedMs,
          hitUrl: bSys.hitUrl,
        });
      } else {
        setDone('B.system', 'failed', `系统代理异常：${bSys.errorTitle || bSys.error}`, {
          elapsedMs: bSys.elapsedMs,
          errorKind: bSys.errorKind,
          errorHint: bSys.errorHint,
        });
      }

      let rulesB = '';
      setRunning('B.public', `正在启动 ${chainBLabel} …`);
      try {
        const localProxyB = await gost_ensureGostProxyChain(
          gostCtxB,
          systemProxyUrl,
          customNode,
          Math.max(chainBTimeoutMs, 8000)
        );
        rulesB = gost_toElectronProxyRulesFromUrl(localProxyB);
        if (!rulesB) throw new Error('gost 本地代理地址无效');
      } catch (error) {
        const d = classifyProbeError(error);
        setDone('B.public', 'failed', `gost 二级链路启动失败：${d.title}`, {
          errorKind: d.kind,
          errorHint: d.hint,
          chain: chainBLabel,
        });
        setDone('B.target', 'skipped', '因 gost 启动失败而跳过');
        return;
      }

      // 与直通列相同：预热 + 公网并行竞速 + 整轮重试
      setRunning('B.public', `二级链路预热 ${GOST_SETTLE_MS}ms…`);
      await sleep(GOST_SETTLE_MS);

      setRunning('B.public', `Electron 经 ${rulesB} 探测公网（并行+重试）…`);
      const bPublic = await probePublicAnyElectron(
        { mode: 'fixed_servers', proxyRules: rulesB, timeoutMs: chainBTimeoutMs },
        PUBLIC_PROBE_URLS,
        (url, meta) => {
          const round = meta?.round > 1 ? `第${meta.round}轮 ` : '';
          setRunning('B.public', `${round}二级链路访问 ${url} …`);
        },
        {
          parallel: true,
          concurrency: 2,
          retries: PUBLIC_PROBE_RETRIES,
          retryDelayMs: 500,
        }
      );
      if (bPublic.ok) {
        lineBPublicOk = true;
        setDone('B.public', 'success', `二级链路公网正常 · ${chainBLabel} · 命中 ${bPublic.hitUrl} · ${bPublic.resolvedProxy || rulesB}`, {
          elapsedMs: bPublic.elapsedMs,
          hitUrl: bPublic.hitUrl,
          chain: chainBLabel,
          proxyRules: rulesB,
          resolvedProxy: bPublic.resolvedProxy,
        });
      } else {
        setDone('B.public', 'failed', `二级链路公网失败：${bPublic.errorTitle || bPublic.error}（请核对配置代理；${chainBLabel}）`, {
          elapsedMs: bPublic.elapsedMs,
          errorKind: bPublic.errorKind,
          errorHint: bPublic.errorHint,
          chain: chainBLabel,
          proxyRules: rulesB,
        });
      }

      if (!targetUrl) {
        setDone('B.target', 'skipped', '当前平台无有效目标网址，已跳过');
        return;
      }
      setRunning('B.target', `二级链路访问目标 ${targetUrl}…`);
      const bTarget = await probeTargetWithRetriesElectron(
        { mode: 'fixed_servers', proxyRules: rulesB, timeoutMs: chainBTargetTimeoutMs },
        targetUrl,
        Math.max(targetRetries, 3),
        (i, max) => setRunning('B.target', `目标第 ${i}/${max} 次：${targetUrl}`)
      );
      if (bTarget.ok) {
        lineBTargetOk = true;
        setDone('B.target', 'success', `二级链路目标可达（第 ${bTarget.attempt} 次 · ${bTarget.resolvedProxy || rulesB}）`, {
          elapsedMs: bTarget.elapsedMs,
          chain: chainBLabel,
          proxyRules: rulesB,
        });
      } else {
        setDone('B.target', 'failed', `二级链路下目标异常：${bTarget.errorTitle || bTarget.error}`, {
          elapsedMs: bTarget.elapsedMs,
          errorKind: bTarget.errorKind,
          errorHint: bTarget.errorHint,
        });
      }
    };

    // 同时开测；任一列内部异常不影响另一列
    await Promise.all([
      runLineA().catch((error) => {
        setDone('A.public', 'failed', `直通代理列异常：${error?.message || error}`);
        setDone('A.target', 'skipped', '因直通代理列异常而跳过');
      }),
      runLineB().catch((error) => {
        setDone('B.public', 'failed', `系统代理列异常：${error?.message || error}`);
        setDone('B.target', 'skipped', '因系统代理列异常而跳过');
      }),
    ]);
  } finally {
    gost_stopGostProxyChain(gostCtxA);
    gost_stopGostProxyChain(gostCtxB);
  }

  const summary = buildSummary({
    localOk: localRes.ok,
    lineAPublicOk,
    lineATargetOk,
    lineBPublicOk,
    lineBTargetOk,
    lineBSkipped,
    targetUrl,
    steps,
    systemProxyUrl,
  });

  publish({ done: true, summary });
  return {
    status: true,
    message: summary.headline,
    steps,
    summary,
    targetUrl,
    systemProxyUrl: systemProxyUrl || '',
    proxyLabel: `${cfg.proxyType.toUpperCase()} ${cfg.host}:${cfg.port}`,
  };
}

function buildSummary({ localOk, lineAPublicOk, lineATargetOk, lineBPublicOk, lineBTargetOk, lineBSkipped, targetUrl, steps, systemProxyUrl }) {
  const lineAOk = Boolean(lineATargetOk || (lineAPublicOk && !targetUrl));
  const lineBOk = !lineBSkipped && Boolean(lineBTargetOk || (lineBPublicOk && !targetUrl));
  const directText = lineAOk ? '正常' : '异常';
  const systemText = lineBSkipped ? '跳过' : (lineBOk ? '正常' : '异常');

  const lines = [];
  let level = 'warning';
  if (lineAOk && lineBOk) {
    lines.push('网络正常！');
    lines.push('直通代理：正常。');
    lines.push('系统代理线路：正常。');
    level = 'success';
  } else if (lineAOk && lineBSkipped) {
    lines.push('网络正常！');
    lines.push('直通代理：正常。');
    lines.push('系统代理线路：跳过。');
    level = 'success';
  } else {
    lines.push(`直通代理：${directText}`);
    lines.push(`系统代理线路：${systemText}`);
    level = lineAOk || lineBOk ? 'warning' : 'error';
  }

  const usableLines = [];
  if (lineAOk) usableLines.push('直通代理');
  if (lineBOk) usableLines.push('系统代理线路');

  const advice = [];
  const authStep = steps.find((s) => s.errorKind === 'auth' && s.status === 'failed');
  const protoStep = steps.find((s) => s.errorKind === 'protocol' && s.status === 'failed');
  if (authStep) advice.push('检测到代理鉴权失败：请核对用户名/密码。');
  if (protoStep) advice.push('检测到疑似协议不匹配：请在 HTTP / HTTPS / SOCKS5 之间切换后再测。');
  if (lineAPublicOk && !lineATargetOk && targetUrl) {
    advice.push('直通代理公网通但目标不通：换一个能访问该平台的代理节点。');
  }
  if (!lineBSkipped && !lineBPublicOk && systemProxyUrl) {
    advice.push('系统代理线路失败：请确认 VPN 系统代理与配置代理是否正确。');
  }
  if (!localOk) {
    advice.push('本地直连失败：请检查本机网络或 VPN。');
  }

  return {
    level,
    headline: lines.join('\n'),
    lines,
    advice,
    usableLines,
    localOk,
    lineAOk,
    lineBOk,
    lineAPublicOk,
    lineATargetOk,
    lineBPublicOk,
    lineBTargetOk,
    lineBSkipped,
    targetUrl: targetUrl || '',
  };
}

module.exports = {
  runProxyNetCheck,
  PUBLIC_PROBE_URLS,
  TARGET_RETRIES,
  TARGET_TIMEOUT_MS,
  CHAIN_A_TIMEOUT_MS,
  CHAIN_A_TARGET_TIMEOUT_MS,
  CHAIN_B_TIMEOUT_MS,
  CHAIN_B_TARGET_TIMEOUT_MS,
  GOST_SETTLE_MS,
  PUBLIC_PROBE_RETRIES,
  validateProxyConfig,
  buildProxyConfig,
  resolveTargetUrlAsync,
};
