'use strict';

/**
 * gost 代理工具：通过本地 gost（tunnel.exe）转发会话代理。
 * 有 Windows 系统代理时链路为「系统代理 -> 自定义代理」；没有时为「自定义代理」。
 * 供 Node 侧探测或 Electron session.setProxy 使用。
 */

const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn, execFile } = require('child_process');
const {
    buildProxyAuthUrl,
    buildSocksAuthUrl,
    fetchTextViaProxyUrl,
    fetchTextViaSocksProxy,
} = require('./proxyFetch');

/** 经 HTTPS 代理做 CONNECT 时传给底层 fetch 的 TLS 选项（不校验服务端证书，与 proxyFetch 一致） */
const TLS_INSECURE = { rejectUnauthorized: false };

/** 执行外部命令，合并 stdout/stderr 为字符串返回（带超时，隐藏窗口） */
function gost_execFileText(file, args, timeoutMs) {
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

/** 把注册表里的 host:port 或裸字符串规范成带协议的代理节点 URL（http / socks5） */
function gost_normalizeProxyNodeUrl(kind, raw) {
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

/** 解析 Windows「Internet 设置」里 ProxyServer 字符串为 { http, https, socks5? } */
function gost_parseWindowsProxyServerString(raw) {
    const t = String(raw || '').trim();
    if (!t) {
        return {};
    }
    if (!t.includes('=')) {
        const one = gost_normalizeProxyNodeUrl('http', t);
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
            map[k] = gost_normalizeProxyNodeUrl(k, v);
        } else if (k === 'socks' || k === 'socks5' || k === 'socks5h') {
            const socks = gost_normalizeProxyNodeUrl('socks5', v);
            map.http = socks;
            map.https = socks;
            map.socks5 = socks;
        }
    }
    return map;
}

/** 读注册表 HKCU Internet Settings：若系统代理未启用则返回 {}，否则返回 parse 后的 map（仅 win32） */
async function gost_getWindowsSystemProxyMap() {
    if (process.platform !== 'win32') {
        return {};
    }
    const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
    const outEnable = await gost_execFileText('reg', ['query', key, '/v', 'ProxyEnable'], 2000).catch(() => '');
    const mEnable = /^\s*ProxyEnable\s+REG_DWORD\s+(\S+)/im.exec(outEnable);
    const enabled = mEnable ? String(mEnable[1] || '').toLowerCase() : '';
    if (!(enabled === '0x1' || enabled === '1' || enabled === '0x00000001')) {
        return {};
    }
    const outServer = await gost_execFileText('reg', ['query', key, '/v', 'ProxyServer'], 2000).catch(() => '');
    const mServer = /^\s*ProxyServer\s+REG_SZ\s+(.+)$/im.exec(outServer);
    const raw = mServer ? String(mServer[1] || '').trim() : '';
    if (!raw) {
        return {};
    }
    return gost_parseWindowsProxyServerString(raw);
}

/**
 * 根据目标 URL 的协议（是否 https）在系统代理 map 里选一条节点 URL；
 * 仅做字符串判断，不会对 targetUrl 发起网络请求。
 */
function gost_pickSystemProxyForUrl(targetUrl, proxyMap) {
    const u = String(targetUrl || '').trim().toLowerCase();
    const isHttps = u.startsWith('https:');
    if (isHttps) {
        return proxyMap.https || proxyMap.http || proxyMap.socks5 || '';
    }
    return proxyMap.http || proxyMap.https || proxyMap.socks5 || '';
}

/**
 * 返回适用于给定 targetUrl 的「系统代理节点」完整 URL 字符串；无系统代理或非 Windows 返回 null。
 * targetUrl 只用于区分 http/https 分支以匹配注册表里的多路配置。
 */
async function gost_getSystemProxyForUrl(targetUrl) {
    const proxyMap = await gost_getWindowsSystemProxyMap().catch(() => ({}));
    const picked = gost_pickSystemProxyForUrl(targetUrl, proxyMap || {});
    return String(picked || '').trim() || null;
}

/** 根据会话代理类型/主机/端口/账号密码拼出 gost -F 可用的「自定义代理」节点 URL */
function gost_buildProxyNodeUrl(opts) {
    const pType = String(opts && opts.proxyType ? opts.proxyType : 'http').toLowerCase();
    const h = String(opts && opts.host ? opts.host : '').trim();
    const pt = parseInt(String(opts && opts.port != null ? opts.port : '').trim(), 10);
    const u = String(opts && opts.username ? opts.username : '').trim();
    const p = String(opts && opts.password ? opts.password : '').trim();
    if (!h || Number.isNaN(pt)) {
        return '';
    }
    if (pType === 'socks5' || pType === 'socks5h') {
        return buildSocksAuthUrl(h, pt, u, p);
    }
    // SOCKS4 不支持用户名密码认证；保留协议语义，避免被错误转换为 HTTP 上游。by 20260715
    if (pType === 'socks4') {
        return `socks4://${h}:${pt}`;
    }
    if (pType !== 'http' && pType !== 'https') {
        return '';
    }
    const scheme = pType === 'https' ? 'https' : 'http';
    return buildProxyAuthUrl(scheme, h, pt, u, p);
}

/** 在 127.0.0.1 上临时 listen(0) 得到空闲端口，用于本地 gost 监听 */
async function gost_pickFreeLocalPort() {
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

/** 轮询 TCP 连接直到成功或超时（用于等待 gost 本地端口就绪） */
async function gost_waitForTcpOpen(host, port, timeoutMs) {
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
    throw new Error('gost 启动超时');
}

/** 按打包路径与开发路径依次查找 tunnel.exe（gost） */
function gost_resolveGostExePath() {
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

/** 结束 ctx 上关联的 gost 子进程并清空 _gost* 缓存，避免泄漏或复用已死进程 */
function gost_stopGostProxyChain(ctx) {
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

/** 启动 gost 时去掉环境代理变量，避免「直通链路」实际仍经 HTTP_PROXY/系统代理拐弯。 */
function gost_spawnCleanEnv() {
    const env = { ...process.env };
    for (const key of [
        'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY',
        'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy',
    ]) {
        delete env[key];
    }
    // 强制不走环境代理；上游只认 -F 参数
    env.NO_PROXY = '*';
    env.no_proxy = '*';
    return env;
}

/**
 * 在 ctx（如 webContents._twoLevelProxyCtx）上确保有一条本地 gost：
 * -L 本地 http 代理；有系统代理时依次 -F 系统代理、-F 自定义代理，
 * 无系统代理时仅 -F 自定义代理；返回本地监听 URL（http://127.0.0.1:port）。
 * 同一 ctx 重复调用会复用未退出的进程与 URL。
 */
async function gost_ensureGostProxyChain(ctx, systemProxyNodeUrl, customProxyNodeUrl, timeoutMs) {
    if (!ctx) {
        throw new Error('ctx 是必须的');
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
    const upstreams = [systemProxyNodeUrl, customProxyNodeUrl]
        .map((value) => String(value || '').trim())
        .filter(Boolean);
    if (!String(customProxyNodeUrl || '').trim()) {
        throw new Error('会话代理节点无效，无法启动 gost');
    }
    ctx._gostPromise = (async () => {
        const port = await gost_pickFreeLocalPort();
        const listenUrl = `http://127.0.0.1:${port}`;
        const exe = gost_resolveGostExePath();
        const args = ['-L', listenUrl];
        for (const upstream of upstreams) {
            args.push('-F', upstream);
        }
        const proc = spawn(exe, args, {
            windowsHide: true,
            stdio: ['ignore', 'ignore', 'ignore'],
            env: gost_spawnCleanEnv(),
        });
        ctx._gostProc = proc;
        ctx._gostProxyUrl = listenUrl;
        proc.once('exit', () => {
            if (ctx._gostProc === proc) {
                ctx._gostProc = null;
                ctx._gostProxyUrl = null;
                ctx._gostPromise = null;
            }
        });
        const ready = gost_waitForTcpOpen('127.0.0.1', port, Math.min(3000, Number(timeoutMs) || 20000));
        const failed = new Promise((_, reject) => {
            proc.once('error', reject);
            proc.once('exit', (code) => {
                if (code && Number(code) !== 0) {
                    reject(new Error(`gost 退出 code=${code}`));
                }
            });
        });
        await Promise.race([ready, failed]);
        return listenUrl;
    })();
    return ctx._gostPromise;
}

/** 使用单个代理节点 URL（http/https/socks）请求 targetUrl，返回响应正文文本 */
async function gost_fetchTextViaProxyNode(targetUrl, proxyNodeUrl) {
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

/** 把 http://host:port 形式的本地代理 URL 转成 Electron setProxy 用的 proxyRules（http 与 https 同一条） */
function gost_toElectronProxyRulesFromUrl(proxyUrl) {
    const u = new URL(String(proxyUrl));
    const host = u.hostname;
    const port = u.port ? parseInt(String(u.port), 10) : 0;
    if (!host || !port) {
        return '';
    }
    return `http=${host}:${port};https=${host}:${port}`;
}

/** 可复用实例：封装单条「系统 -> 自定义」本地 gost 链路的启动、停止与生成 Electron proxyRules */
class GostProxyChain {
    /** @param {{ timeoutMs?: number, exePath?: string }} [opts] timeoutMs 等待本地端口就绪；exePath 可覆盖 gost 路径 */
    constructor(opts = {}) {
        this.timeoutMs = opts.timeoutMs != null ? opts.timeoutMs : 20000;
        this.exePath = opts.exePath || null;
        this.proc = null;
        this.localProxyUrl = null;
        this._startPromise = null;
    }

    /** 启动或复用本地 gost，返回 http://127.0.0.1:port */
    async start(systemProxyNodeUrl, customProxyNodeUrl) {
        if (this.localProxyUrl && this.proc && !this.proc.killed) {
            return this.localProxyUrl;
        }
        if (this.localProxyUrl && (!this.proc || this.proc.killed)) {
            this.localProxyUrl = null;
            this._startPromise = null;
            this.proc = null;
        }
        if (this._startPromise) {
            return this._startPromise;
        }
        this._startPromise = (async () => {
            const port = await gost_pickFreeLocalPort();
            const listenUrl = `http://127.0.0.1:${port}`;
            const exe = this.exePath || gost_resolveGostExePath();
            const upstreams = [systemProxyNodeUrl, customProxyNodeUrl]
                .map((value) => String(value || '').trim())
                .filter(Boolean);
            if (!String(customProxyNodeUrl || '').trim()) {
                throw new Error('会话代理节点无效，无法启动 gost');
            }
            const args = ['-L', listenUrl];
            for (const upstream of upstreams) {
                args.push('-F', upstream);
            }
            const proc = spawn(exe, args, {
                windowsHide: true,
                stdio: ['ignore', 'ignore', 'ignore'],
                env: gost_spawnCleanEnv(),
            });
            this.proc = proc;
            this.localProxyUrl = listenUrl;
            proc.once('exit', () => {
                if (this.proc === proc) {
                    this.proc = null;
                    this.localProxyUrl = null;
                    this._startPromise = null;
                }
            });
            const ready = gost_waitForTcpOpen('127.0.0.1', port, Math.min(3000, Number(this.timeoutMs) || 20000));
            const failed = new Promise((_, reject) => {
                proc.once('error', reject);
                proc.once('exit', (code) => {
                    if (code && Number(code) !== 0) {
                        reject(new Error(`gost 退出 code=${code}`));
                    }
                });
            });
            await Promise.race([ready, failed]);
            return listenUrl;
        })();
        return this._startPromise;
    }

    /** 终止 gost 子进程并清空本地 URL */
    stop() {
        if (this.proc && !this.proc.killed) {
            try {
                this.proc.kill();
            } catch (_) {}
        }
        this.proc = null;
        this.localProxyUrl = null;
        this._startPromise = null;
    }

    /** 若已 start 成功，返回与 toElectronProxyRulesFromUrl 相同格式的 proxyRules 字符串 */
    getElectronProxyRules() {
        if (!this.localProxyUrl) {
            return '';
        }
        try {
            return gost_toElectronProxyRulesFromUrl(this.localProxyUrl);
        } catch (_) {
            return '';
        }
    }
}

/** 工厂：new GostProxyChain(opts) 的简写 */
function gost_createGostProxyChain(opts) {
    return new GostProxyChain(opts);
}

module.exports = {
    TLS_INSECURE, // HTTPS 代理 CONNECT 场景下关闭 TLS 证书校验（与项目其它代理请求一致）
    gost_getSystemProxyForUrl, // 读 Windows 系统代理，按 targetUrl 协议选出一条节点 URL；不发起网络请求
    gost_buildProxyNodeUrl, // 把会话代理配置拼成 gost -F 可用的节点 URL（含 socks5/http/https）
    gost_ensureGostProxyChain, // 在 ctx 上启动本地 gost：系统代理 -> 自定义代理，返回本地 http 代理地址
    gost_stopGostProxyChain, // 杀掉 ctx 上的 gost 并清空状态，防止进程残留
    gost_fetchTextViaProxyNode, // 经「单个」代理节点拉取 URL 正文（供 NetGetIpGeo 等 Node 侧探测）
    gost_toElectronProxyRulesFromUrl, // 本地代理 URL -> Electron session.setProxy 的 proxyRules 字符串
    GostProxyChain, // 类：实例级管理一条 gost 链（start/stop/getElectronProxyRules）
    gost_createGostProxyChain, // 工厂函数，等价于 new GostProxyChain(opts)
};
