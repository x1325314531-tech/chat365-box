'use strict';

/**
 * 二级代理链（TwoLevelProxyChain）
 *
 * 场景：Windows 上系统代理（IE 设置）与用户在应用里填的「自定义代理」需要串联时，用本地 gost 进程：
 *   监听 127.0.0.1:随机端口 → -F 系统代理 → -F 自定义代理，上游请求通过该本地代理发出。
 *
 * 典型调用方：NetGetIpGeo（fetchIpGeo）在 ctx.useProxy 且存在系统代理时走 ensureGostProxyChain。
 *
 * ctx 上由本文件维护的字段（与一次探测/请求生命周期绑定）：
 *   _gostProc      ChildProcess，当前 gost 子进程
 *   _gostProxyUrl  形如 http://127.0.0.1:port，本地监听地址
 *   _gostPromise   正在进行的启动 Promise，避免并发重复 spawn
 */

const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { logger } = require('ee-core/log');
const {
    buildProxyAuthUrl,
    buildSocksAuthUrl,
    fetchTextViaProxyUrl,
    fetchTextViaSocksProxy,
} = require('./proxyFetch');

/** HTTPS 经代理拉取时 TLS 校验选项（与项目其它代理一致） */
const TLS_INSECURE = { rejectUnauthorized: false };
/** 对外统一错误提示（ensureGostProxyChain 失败时抛给上层） */
const GOST_TIMEOUT_MSG = '系统采用代理，连接失败！请检查网络或重试！';
/** 单次 waitForTcpOpen 最多等多久（秒级切片，便于总时限内再试一轮） */
const GOST_SINGLE_WAIT_MS = 5000;
/** 端口未就绪时最多额外重试几轮（不含首轮） */
const GOST_MAX_RETRY = 1;

/** 执行系统命令并返回 stdout+stderr 文本（Windows 隐藏窗口） */
function execFileText(file, args, timeoutMs) {
    return new Promise((resolve, reject) => {
        execFile(file, args, { windowsHide: true, timeout: timeoutMs }, (err, stdout, stderr) => {
            if (err) {
                reject(err);
                return;
            }
            resolve(`${stdout || ''}${stderr || ''}`);
        });
    });
}

/** 将「host:port」或已有 scheme 的字符串规范成完整代理 URL（http/socks5） */
function normalizeProxyNodeUrl(kind, raw) {
    const s = String(raw || '').trim();
    if (!s) {
        return '';
    }
    if (s.includes('://')) {
        return s;
    }
    if (String(kind || '').toLowerCase().startsWith('socks')) {
        return `socks5://${s}`;
    }
    return `http://${s}`;
}

/** 解析注册表 ProxyServer 字符串为 { http, https, socks5? } */
function parseWindowsProxyServerString(raw) {
    const t = String(raw || '').trim();
    if (!t) {
        return {};
    }
    if (!t.includes('=')) {
        const one = normalizeProxyNodeUrl('http', t);
        return { http: one, https: one };
    }
    const map = {};
    for (const part of t.split(';')) {
        if (!part.includes('=')) {
            continue;
        }
        const [k0, v0] = part.split('=', 2);
        const k = String(k0 || '').trim().toLowerCase();
        const v = String(v0 || '').trim();
        if (!v) {
            continue;
        }
        if (k === 'http' || k === 'https') {
            map[k] = normalizeProxyNodeUrl(k, v);
        } else if (k === 'socks' || k === 'socks5' || k === 'socks5h') {
            const socks = normalizeProxyNodeUrl('socks5', v);
            map.http = socks;
            map.https = socks;
            map.socks5 = socks;
        }
    }
    return map;
}

/** 读 Windows 当前用户 IE 代理开关与 ProxyServer，返回代理映射（未开启则 {}） */
async function getWindowsSystemProxyMap() {
    if (process.platform !== 'win32') {
        return {};
    }
    const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
    const outEnable = await execFileText('reg', ['query', key, '/v', 'ProxyEnable'], 2000).catch(() => '');
    const mEnable = /^\s*ProxyEnable\s+REG_DWORD\s+(\S+)/im.exec(outEnable);
    const enabled = mEnable ? String(mEnable[1] || '').toLowerCase() : '';
    if (!(enabled === '0x1' || enabled === '1' || enabled === '0x00000001')) {
        return {};
    }
    const outServer = await execFileText('reg', ['query', key, '/v', 'ProxyServer'], 2000).catch(() => '');
    const mServer = /^\s*ProxyServer\s+REG_SZ\s+(.+)$/im.exec(outServer);
    const raw = mServer ? String(mServer[1] || '').trim() : '';
    if (!raw) {
        return {};
    }
    return parseWindowsProxyServerString(raw);
}

/** 按目标 URL 协议（http/https）从映射里选一条系统代理 URL */
function pickSystemProxyForUrl(targetUrl, proxyMap) {
    const u = String(targetUrl || '').trim().toLowerCase();
    const isHttps = u.startsWith('https:');
    if (isHttps) {
        return proxyMap.https || proxyMap.http || proxyMap.socks5 || '';
    }
    return proxyMap.http || proxyMap.https || proxyMap.socks5 || '';
}

/** 对外：根据目标 URL 获取当前系统代理节点 URL（无则 null），供二级链上游 -F 使用 */
async function getSystemProxyForUrl(targetUrl) {
    const proxyMap = await getWindowsSystemProxyMap().catch(() => ({}));
    const picked = pickSystemProxyForUrl(targetUrl, proxyMap || {});
    return String(picked || '').trim() || null;
}

/** 将应用内填写的代理类型/主机/端口/账号转为标准 proxy URL（与 proxyFetch 一致） */
function buildProxyNodeUrl(opts) {
    const pType = String(opts && opts.proxyType ? opts.proxyType : 'http').toLowerCase();
    const h = String(opts && opts.host ? opts.host : '').trim();
    const pt = parseInt(String(opts && opts.port != null ? opts.port : '').trim(), 10);
    const u = String(opts && opts.username ? opts.username : '').trim();
    const p = String(opts && opts.password ? opts.password : '').trim();
    if (!h || Number.isNaN(pt)) {
        return '';
    }
    if (pType === 'socks5') {
        return buildSocksAuthUrl(h, pt, u, p);
    }
    const scheme = pType === 'https' ? 'https' : 'http';
    return buildProxyAuthUrl(scheme, h, pt, u, p);
}

/** 在 127.0.0.1 上临时 listen 0 拿到空闲端口，用于 gost -L */
async function pickFreeLocalPort() {
    return new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.unref();
        srv.on('error', reject);
        srv.listen(0, '127.0.0.1', () => {
            const a = srv.address();
            const port = a && typeof a === 'object' ? a.port : 0;
            srv.close(() => resolve(port));
        });
    });
}

/**
 * 轮询 TCP 是否可连（用于判断 gost 是否已在本机端口监听）。
 * 超时则打日志并抛 GOST_TIMEOUT_MSG。
 */
async function waitForTcpOpen(host, port, timeoutMs) {
    const deadline = Date.now() + Math.max(300, Number(timeoutMs) || 20000);
    while (Date.now() <= deadline) {
        const ok = await new Promise((resolve) => {
            const s = net.connect({ host, port });
            const done = (v) => {
                try {
                    s.destroy();
                } catch (_) {}
                resolve(v);
            };
            s.once('connect', () => done(true));
            s.once('error', () => done(false));
            s.setTimeout(300, () => done(false));
        });
        if (ok) {
            return;
        }
        await new Promise((r) => setTimeout(r, 120));
    }
    const budget = Math.max(300, Number(timeoutMs) || 20000);
    logger.warn(
        `[TwoLevelProxyChain] ${GOST_TIMEOUT_MSG} ${host}:${port} 在 ${budget}ms 内未连通`
    );
    throw new Error(GOST_TIMEOUT_MSG);
}

/** 总时限内剩余时间不足该值则不再重试 gost，避免无意义空转 */
const GOST_RETRY_MIN_REMAIN_MS = 1500;

/** 打包/开发环境下解析 gost.exe 路径（按候选路径依次 exists） */
function resolveGostExePath() {
    const candidates = [];
    if (process.resourcesPath) {
        candidates.push(path.join(process.resourcesPath, 'tunnel', 'tunnel.exe'));
        candidates.push(path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'resources', 'tunnel', 'tunnel.exe'));
        candidates.push(path.join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'tunnel', 'tunnel.exe'));
    }
    candidates.push(path.join(__dirname, '..', 'resources', 'tunnel', 'tunnel.exe'));
    for (const p of candidates) {
        try {
            if (fs.existsSync(p)) {
                return p;
            }
        } catch (_) {}
    }
    return candidates[candidates.length - 1];
}

/** 结束 gost 子进程并清空 ctx 上的 _gost* 状态（探测结束或需重建链时调用） */
function stopGostProxyChain(ctx) {
    const proc = ctx && ctx._gostProc;
    if (proc && !proc.killed) {
        try {
            proc.kill();
        } catch (_) {}
    }
    if (ctx) {
        ctx._gostProc = null;
        ctx._gostProxyUrl = null;
        ctx._gostPromise = null;
    }
}

/**
 * 确保本机 gost 二级代理链已启动并返回本地监听 URL（http://127.0.0.1:port）。
 * @param ctx 调用方传入的上下文对象，用于挂载 _gostProc / _gostProxyUrl / _gostPromise
 * @param systemProxyNodeUrl gost -F 第一跳（系统代理 URL）
 * @param customProxyNodeUrl gost -F 第二跳（用户配置的代理 URL）
 * @param timeoutMs 整次启动的总时间上限（毫秒）
 */
async function ensureGostProxyChain(ctx, systemProxyNodeUrl, customProxyNodeUrl, timeoutMs) {
    if (!ctx) {
        throw new Error(GOST_TIMEOUT_MSG);
    }
    if (ctx._gostProxyUrl && ctx._gostProc && !ctx._gostProc.killed) {
        return ctx._gostProxyUrl;
    }
    if (ctx._gostProxyUrl && (!ctx._gostProc || ctx._gostProc.killed)) {
        ctx._gostProxyUrl = null;
        ctx._gostPromise = null;
        ctx._gostProc = null;
    }
    if (ctx._gostPromise) {
        return ctx._gostPromise;
    }
    const overallMs = Math.max(300, Number(timeoutMs) || 20000);
    const startedAt = Date.now();
    let retryCount = 0;
    ctx._gostPromise = (async () => {
        try {
            while (true) {
                const elapsed = Date.now() - startedAt;
                const remain = overallMs - elapsed;
                if (remain < 300) {
                    logger.warn(`[TwoLevelProxyChain] ${GOST_TIMEOUT_MSG} 已超过总时限，不再重试`);
                    throw new Error(GOST_TIMEOUT_MSG);
                }
                const attemptNo = retryCount + 1;
                const waitMs = Math.min(GOST_SINGLE_WAIT_MS, Math.max(300, remain));
                const port = await pickFreeLocalPort();
                const listenUrl = `http://127.0.0.1:${port}`;
                const exe = resolveGostExePath();
                const args = ['-L', listenUrl, '-F', systemProxyNodeUrl, '-F', customProxyNodeUrl];
                logger.info(
                    `[TwoLevelProxyChain] gost 启动尝试 #${attemptNo}，wait=${waitMs}ms，remain=${Math.round(remain)}ms`
                );
                const proc = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] });
                ctx._gostProc = proc;
                ctx._gostProxyUrl = listenUrl;
                proc.once('exit', () => {
                    if (ctx._gostProc === proc) {
                        ctx._gostProc = null;
                        ctx._gostProxyUrl = null;
                        ctx._gostPromise = null;
                    }
                });
                try {
                    const ready = waitForTcpOpen('127.0.0.1', port, waitMs);
                    const failed = new Promise((_, reject) => {
                        proc.once('error', reject);
                        proc.once('exit', (code) => {
                            if (code && Number(code) !== 0) {
                                reject(new Error(`gost 退出 code=${code}`));
                            }
                        });
                    });
                    await Promise.race([ready, failed]);
                    const totalCost = Date.now() - startedAt;
                    logger.info(
                        `[TwoLevelProxyChain] gost 启动成功，累计重试 ${retryCount} 次，总耗时 ${totalCost}ms`
                    );
                    return listenUrl;
                } catch (e) {
                    try {
                        proc.kill();
                    } catch (_) {}
                    if (ctx._gostProc === proc) {
                        ctx._gostProc = null;
                        ctx._gostProxyUrl = null;
                    }
                    const isTimeout = e && e.message === GOST_TIMEOUT_MSG;
                    const left = overallMs - (Date.now() - startedAt);
                    if (isTimeout && retryCount < GOST_MAX_RETRY && left >= GOST_RETRY_MIN_REMAIN_MS) {
                        retryCount += 1;
                        logger.warn(
                            `[TwoLevelProxyChain] ${GOST_TIMEOUT_MSG} 触发第 ${retryCount} 次重试，剩余 ${Math.round(left)}ms`
                        );
                        continue;
                    }
                    throw new Error(GOST_TIMEOUT_MSG);
                }
            }
        } catch (e) {
            logger.warn(`[TwoLevelProxyChain] gost 启动失败，累计重试 ${retryCount} 次`);
            ctx._gostPromise = null;
            throw new Error(GOST_TIMEOUT_MSG);
        }
    })();
    return ctx._gostPromise;
}

/**
 * 使用「单个代理节点 URL」拉取目标 URL 文本（直连系统代理或单跳代理时用 proxyFetch）。
 */
async function fetchTextViaProxyNode(targetUrl, proxyNodeUrl) {
    const u = String(proxyNodeUrl || '').trim().toLowerCase();
    if (!u) {
        throw new Error('系统代理无效');
    }
    if (u.startsWith('socks5://') || u.startsWith('socks://') || u.startsWith('socks5h://')) {
        return fetchTextViaSocksProxy(targetUrl, proxyNodeUrl, TLS_INSECURE);
    }
    if (u.startsWith('https://')) {
        return fetchTextViaProxyUrl(targetUrl, proxyNodeUrl, TLS_INSECURE);
    }
    return fetchTextViaProxyUrl(targetUrl, proxyNodeUrl);
}

/** 对外导出：系统代理探测、自定义代理 URL 构建、gost 链生命周期、经代理拉取正文 */
module.exports = {
    TLS_INSECURE,
    getSystemProxyForUrl,
    buildProxyNodeUrl,
    ensureGostProxyChain,
    stopGostProxyChain,
    fetchTextViaProxyNode,
};
