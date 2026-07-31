'use strict';

/**
 * 系统 Chrome 登录桥接：在本机 Chrome 完成密码登录，再把 Cookie 写回 Electron 会话。
 *
 * 默认仅对 X 启用（Castle/TLS 会拦 Electron 内嵌登录）。其它平台可通过
 * config.systemChromeLogin.platforms 按需加入。
 *
 * 约束：全进程同时只允许一个登录窗（避免连点会话反复弹窗）。
 */

const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { app } = require('electron');
const { getConfig } = require('ee-core/config');

let WebSocketImpl = null;
try {
  WebSocketImpl = require('ws');
} catch (_) {
  WebSocketImpl = global.WebSocket || null;
}

/** @type {{ cardId: string, platform: string, title: string, promise: Promise<any> } | null} */
let activeLoginJob = null;

/** 平台登录规则（可扩展；未登记的平台即使写进配置也不会启动） */
const PLATFORM_LOGIN_RULES = {
  x: {
    id: 'x',
    label: 'X',
    defaultLoginUrl: 'https://x.com/i/flow/login',
    cookieHostRe: /(^|\.)(x|twitter)\.com$/i,
    isAuthCookie(cookies) {
      return (cookies || []).some(
        (c) => String(c.name || '') === 'auth_token' && String(c.value || '').length > 10
      );
    },
    authCookieName: 'auth_token',
    sessionHasAuth(cookies) {
      return (cookies || []).some(
        (c) =>
          c.name === 'auth_token' &&
          String(c.value || '').length > 10 &&
          /(x|twitter)\.com/i.test(String(c.domain || ''))
      );
    },
    mapCookie(cookie) {
      return mapSiteCookie(cookie, /(^|\.)(x|twitter)\.com$/i);
    },
  },
};

function normalizePlatformKey(platform) {
  return String(platform || '').trim().toLowerCase();
}

function getSystemChromeLoginConfig() {
  let cfg = {};
  try {
    cfg = getConfig()?.systemChromeLogin || {};
  } catch (_) {
    cfg = {};
  }
  const platforms = Array.isArray(cfg.platforms)
    ? cfg.platforms.map(normalizePlatformKey).filter(Boolean)
    : ['x'];
  return {
    enable: cfg.enable !== false,
    platforms,
    singleInstance: cfg.singleInstance !== false,
    timeoutMs: Number(cfg.timeoutMs) > 0 ? Number(cfg.timeoutMs) : 5 * 60 * 1000,
    windowTitlePrefix: String(cfg.windowTitlePrefix || 'Chat365 登录').trim() || 'Chat365 登录',
    /** 是否启用强制跳转 URL（测代理出口用） */
    enableForceChromeOpenUrl: cfg.enableForceChromeOpenUrl === true,
    forceChromeOpenUrl: String(cfg.forceChromeOpenUrl || '').trim(),
  };
}

function isSystemChromeLoginEnabled(platform) {
  const key = normalizePlatformKey(platform);
  if (!key || !PLATFORM_LOGIN_RULES[key]) return false;
  const cfg = getSystemChromeLoginConfig();
  return cfg.enable && cfg.platforms.includes(key);
}

function getPlatformRule(platform) {
  return PLATFORM_LOGIN_RULES[normalizePlatformKey(platform)] || null;
}

function findChromeExecutable() {
  const envPath = String(process.env.CHROME_PATH || process.env.GOOGLE_CHROME_BIN || '').trim();
  const candidates = [
    envPath,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.PROGRAMFILES || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (_) {}
  }
  return '';
}

function getChromeProfileDir(platform, cardId) {
  const safePlatform = normalizePlatformKey(platform) || 'unknown';
  const safeId = String(cardId || 'default').replace(/[^\w.-]/g, '_');
  return path.join(app.getPath('userData'), 'system-chrome-profiles', safePlatform, safeId);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = addr && typeof addr === 'object' ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

function httpGetJson(url, timeoutMs = 2500) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        raw += chunk;
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(raw));
        } catch (error) {
          reject(error);
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
  });
}

async function isDebuggerAlive(port, timeoutMs = 800) {
  if (!port) return false;
  try {
    const version = await httpGetJson(`http://127.0.0.1:${port}/json/version`, timeoutMs);
    return !!(version && version.webSocketDebuggerUrl);
  } catch (_) {
    return false;
  }
}

function cancelLoginJob(job, reason) {
  if (!job) return;
  job.cancelled = true;
  try {
    job.killChrome?.();
  } catch (_) {}
  if (reason) {
    job.cancelReason = reason;
  }
}

async function waitForDebugger(port, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const version = await httpGetJson(`http://127.0.0.1:${port}/json/version`);
      if (version?.webSocketDebuggerUrl) return version;
    } catch (error) {
      lastError = error;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw lastError || new Error('Chrome 调试端口未就绪');
}

function unwrapCdpPayload(data) {
  if (data == null) return '';
  if (typeof data === 'string') return data;
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (typeof data === 'object') {
    if (typeof data.data === 'string') return data.data;
    if (Buffer.isBuffer(data.data)) return data.data.toString('utf8');
  }
  return String(data);
}

/**
 * 把会话 gost 本地 URL（http://127.0.0.1:port）转成 Chrome --proxy-server 值。
 */
function parseGostLocalToChromeProxyServer(gostLocalUrl) {
  try {
    const u = new URL(String(gostLocalUrl || '').trim());
    if (!u.hostname || !u.port) return '';
    return `${u.hostname}:${u.port}`;
  } catch (_) {
    return '';
  }
}

function isTcpPortOpen(host, port, timeoutMs = 500) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port: Number(port), timeout: timeoutMs }, () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

/**
 * 按会话代理运行时信息生成 Chrome 启动代理参数（对齐 Electron gost 链路）。
 * - gost：--proxy-server=127.0.0.1:port + bypass loopback（保证 CDP）
 * - direct/noproxy：--no-proxy-server
 * - system/未配：不传代理参数（走系统/TUN）
 *
 * @param {{ routeMode?: string, gostLocalUrl?: string, appliedProxyRules?: string }|null} proxyRuntime
 * @param {string} [gostCtxUrl]
 * @returns {{ mode: string, args: string[], proxyServer?: string, gostLocalUrl?: string, routeMode?: string }}
 */
function resolveChromeProxyLaunchArgs(proxyRuntime, gostCtxUrl) {
  const runtime = proxyRuntime && typeof proxyRuntime === 'object' ? proxyRuntime : {};
  const routeMode = String(runtime.routeMode || '').trim().toLowerCase();
  const rules = String(runtime.appliedProxyRules || '').trim().toLowerCase();
  const gostUrl = String(runtime.gostLocalUrl || gostCtxUrl || '').trim();

  if (routeMode === 'direct' || rules === 'direct://') {
    return {
      mode: 'direct',
      routeMode: routeMode || 'direct',
      args: ['--no-proxy-server'],
    };
  }

  if (gostUrl) {
    const proxyServer = parseGostLocalToChromeProxyServer(gostUrl);
    if (proxyServer) {
      return {
        mode: 'gost',
        routeMode: routeMode || 'gost',
        gostLocalUrl: gostUrl,
        proxyServer,
        // <-loopback>：CDP / 本机调试口不走代理，否则 Electron 连不上 Chrome
        args: [`--proxy-server=${proxyServer}`, '--proxy-bypass-list=<-loopback>'],
      };
    }
  }

  return {
    mode: 'system',
    routeMode: routeMode || 'system',
    args: [],
  };
}

/**
 * 从会话 webContents 解析 Chrome 代理参数；gost 口不通时回退 system 并打日志。
 */
async function resolveChromeProxyArgsFromWebContents(webContents, Log) {
  const runtime = webContents?.__chat365AppliedProxyRuntime || null;
  const gostCtxUrl = webContents?._twoLevelProxyCtx?._gostProxyUrl || '';
  const resolved = resolveChromeProxyLaunchArgs(runtime, gostCtxUrl);

  if (resolved.mode === 'gost' && resolved.proxyServer) {
    const [host, port] = String(resolved.proxyServer).split(':');
    const alive = await isTcpPortOpen(host, port, 600);
    if (!alive) {
      Log?.warn?.(
        '[system-chrome-login] session gost proxy not reachable, fallback to system:',
        resolved.gostLocalUrl
      );
      return {
        mode: 'system',
        routeMode: 'system-fallback',
        args: [],
        fallbackReason: 'gost-unreachable',
        gostLocalUrl: resolved.gostLocalUrl,
      };
    }
  }

  return resolved;
}

function cdpSend(ws, id, method, params = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`CDP timeout: ${method}`)), 12000);
    const onMessage = (data) => {
      try {
        const raw = unwrapCdpPayload(data);
        if (!raw || raw === '[object MessageEvent]') return;
        const msg = JSON.parse(raw);
        if (msg.id !== id) return;
        clearTimeout(timer);
        detach();
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result || {});
      } catch (_) {}
    };
    const detach = () => {
      try {
        if (typeof ws.off === 'function') ws.off('message', onMessage);
        else if (typeof ws.removeListener === 'function') ws.removeListener('message', onMessage);
        else if (typeof ws.removeEventListener === 'function') ws.removeEventListener('message', onMessage);
      } catch (_) {}
    };
    if (typeof ws.on === 'function') ws.on('message', onMessage);
    else ws.addEventListener('message', onMessage);
    try {
      ws.send(JSON.stringify({ id, method, params }));
    } catch (error) {
      clearTimeout(timer);
      detach();
      reject(error);
    }
  });
}

function openCdpSocket(debuggerUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocketImpl(debuggerUrl);
    const timer = setTimeout(() => reject(new Error('CDP WebSocket 连接超时')), 10000);
    const ok = () => {
      clearTimeout(timer);
      resolve(ws);
    };
    const fail = (err) => {
      clearTimeout(timer);
      reject(err || new Error('CDP WebSocket 失败'));
    };
    if (typeof ws.once === 'function') {
      ws.once('open', ok);
      ws.once('error', fail);
    } else {
      ws.addEventListener('open', ok, { once: true });
      ws.addEventListener('error', fail, { once: true });
    }
  });
}

async function fetchCookiesViaCdp(debuggerUrl) {
  if (!WebSocketImpl) throw new Error('当前运行时不支持 WebSocket，无法读取 Chrome Cookie');
  const ws = await openCdpSocket(debuggerUrl);
  let id = 1;
  try {
    try {
      const r = await cdpSend(ws, id++, 'Storage.getCookies', {});
      if (Array.isArray(r.cookies) && r.cookies.length) return r.cookies;
    } catch (_) {}
    try {
      await cdpSend(ws, id++, 'Network.enable', {});
    } catch (_) {}
    try {
      const r = await cdpSend(ws, id++, 'Network.getAllCookies', {});
      if (Array.isArray(r.cookies) && r.cookies.length) return r.cookies;
    } catch (_) {}
    const r = await cdpSend(ws, id++, 'Network.getCookies', {
      urls: [
        'https://x.com/',
        'https://www.x.com/',
        'https://twitter.com/',
        'https://www.twitter.com/',
        'https://api.x.com/',
      ],
    });
    return Array.isArray(r.cookies) ? r.cookies : [];
  } finally {
    try {
      ws.close();
    } catch (_) {}
  }
}

async function setChromeWindowTitle(debuggerUrl, title) {
  if (!debuggerUrl || !title || !WebSocketImpl) return;
  let ws;
  try {
    ws = await openCdpSocket(debuggerUrl);
    let id = 1;
    try {
      await cdpSend(ws, id++, 'Runtime.enable', {});
    } catch (_) {}
    await cdpSend(ws, id++, 'Runtime.evaluate', {
      expression: `(() => { try { document.title = ${JSON.stringify(title)}; } catch (e) {} })()`,
    });
  } catch (_) {
  } finally {
    try {
      ws?.close();
    } catch (_) {}
  }
}

function mapSiteCookie(cookie, hostRe) {
  const domainRaw = String(cookie.domain || '').trim();
  const name = String(cookie.name || '').trim();
  if (!name || !domainRaw) return null;
  const host = domainRaw.replace(/^\./, '');
  if (!hostRe.test(host)) return null;

  const cookiePath = cookie.path || '/';
  const secure = cookie.secure !== false;
  const scheme = secure ? 'https' : 'http';
  const out = {
    url: `${scheme}://${host}${cookiePath.startsWith('/') ? cookiePath : `/${cookiePath}`}`,
    name,
    value: String(cookie.value || ''),
    domain: domainRaw,
    path: cookiePath,
    secure,
    httpOnly: !!cookie.httpOnly,
  };
  if (cookie.expires && cookie.expires > 0 && cookie.session !== true) {
    out.expirationDate = cookie.expires;
  }
  if (cookie.sameSite) {
    const ss = String(cookie.sameSite).toLowerCase();
    if (ss === 'no_restriction' || ss === 'none') out.sameSite = 'no_restriction';
    else if (ss === 'lax') out.sameSite = 'lax';
    else if (ss === 'strict') out.sameSite = 'strict';
    else out.sameSite = 'unspecified';
  }
  return out;
}

function buildWaitingPageHtml({ platformLabel, windowTitle, statusText }) {
  const label = String(platformLabel || '平台');
  const title = String(windowTitle || `Chat365 登录 · ${label}`);
  const status = String(statusText || `请在「${title}」Chrome 窗口中完成登录。`);
  const safeStatus = status.replace(/[<>&]/g, '');
  const html = `<!doctype html><html><head><meta charset="utf-8"/>
<title>${title.replace(/[<>&]/g, '')}</title>
<style>
  html,body{height:100%;margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
  background:#0f1419;color:#e7e9ea;display:flex;align-items:center;justify-content:center}
  .box{max-width:520px;padding:28px 32px;border:1px solid #2f3336;border-radius:16px;background:#15202b}
  h1{font-size:20px;margin:0 0 12px}
  p{line-height:1.6;margin:0 0 10px;color:#8b98a5;font-size:14px}
  .ok{color:#00ba7c}
</style></head><body><div class="box">
  <h1>正在通过系统 Chrome 登录 ${label.replace(/[<>&]/g, '')}</h1>
  <p> 1.系统会弹出「Chrome登录窗口」，请完成登录。</p>
  <p> 2.登录成功后，会自动同步到本会话，并关闭「Chrome登录窗口」。</p>
  <p> 3.如「Chrome登录窗口」已关闭，可刷新会话重开。</p>
  <p class="ok"> 提醒：如2FA登录，请在有效时间内登录，避免超时。</p>
 
  
</div></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function killChromeProcess({ port, profileDir, child }) {
  try {
    if (process.platform === 'win32') {
      const safeProfile = String(profileDir || '').replace(/'/g, "''");
      spawn(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*--remote-debugging-port=${port}*' -or $_.CommandLine -like '*${safeProfile}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
        ],
        { stdio: 'ignore', windowsHide: true }
      );
      if (child?.pid) {
        spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      }
    } else if (child?.pid) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch (_) {
        child.kill();
      }
    }
  } catch (_) {
    try {
      child?.kill();
    } catch (__) {}
  }
}

async function runSystemChromeLogin({
  platform,
  cardId,
  platformUrl,
  windowTitle,
  Log,
  timeoutMs,
  isCancelled,
  registerKill,
  registerPort,
  chromeProxy,
}) {
  const rule = getPlatformRule(platform);
  if (!rule) return { ok: false, message: `平台 ${platform} 未配置系统 Chrome 登录规则` };

  const chromePath = findChromeExecutable();
  if (!chromePath) {
    return { ok: false, message: '未找到本机 Google Chrome，请安装 Chrome 或设置环境变量 CHROME_PATH' };
  }
  if (!WebSocketImpl) {
    return { ok: false, message: '缺少 WebSocket 实现，无法同步 Chrome 登录态' };
  }

  const profileDir = getChromeProfileDir(platform, cardId);
  fs.mkdirSync(profileDir, { recursive: true });
  const port = await getFreePort();
  try {
    registerPort?.(port);
  } catch (_) {}

  const loginCfg = getSystemChromeLoginConfig();
  const forcedUrl =
    loginCfg.enableForceChromeOpenUrl && loginCfg.forceChromeOpenUrl
      ? loginCfg.forceChromeOpenUrl
      : '';
  const targetUrl =
    String(forcedUrl || platformUrl || rule.defaultLoginUrl).trim() || rule.defaultLoginUrl;
  if (forcedUrl) {
    Log?.warn?.('[system-chrome-login] forceChromeOpenUrl enabled:', targetUrl);
  }
  const title = windowTitle || `${loginCfg.windowTitlePrefix} · ${rule.label}`;
  const proxyArgs = Array.isArray(chromeProxy?.args) ? chromeProxy.args : [];

  const args = [
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${port}`,
    '--remote-allow-origins=*',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-blink-features=AutomationControlled',
    `--window-name=${title}`,
    ...proxyArgs,
    '--new-window',
    targetUrl,
  ];

  Log?.info?.('[system-chrome-login] spawn', {
    platform,
    cardId,
    port,
    title,
    profileDir,
    proxyMode: chromeProxy?.mode || 'system',
    proxyArgs,
  });
  const child = spawn(chromePath, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();

  const killChrome = () => killChromeProcess({ port, profileDir, child });
  try {
    registerKill?.(killChrome);
  } catch (_) {}

  const aborted = () => typeof isCancelled === 'function' && isCancelled();

  try {
    if (aborted()) {
      killChrome();
      return { ok: false, cancelled: true, message: '登录已取消' };
    }

    const version = await waitForDebugger(port);
    if (aborted()) {
      killChrome();
      return { ok: false, cancelled: true, message: '登录已取消' };
    }

    const browserWs = version.webSocketDebuggerUrl;
    Log?.info?.('[system-chrome-login] debugger ready');

    try {
      const targets = await httpGetJson(`http://127.0.0.1:${port}/json/list`);
      const page = (Array.isArray(targets) ? targets : []).find(
        (t) => t.type === 'page' && t.webSocketDebuggerUrl
      );
      if (page?.webSocketDebuggerUrl) {
        await setChromeWindowTitle(page.webSocketDebuggerUrl, title);
      }
    } catch (_) {}

    const deadline = Date.now() + timeoutMs;
    let consecutiveErrors = 0;
    let consecutiveDebuggerFails = 0;
    let titleApplied = false;

    while (Date.now() < deadline) {
      if (aborted()) {
        killChrome();
        return { ok: false, cancelled: true, message: '已切换会话，登录已取消' };
      }

      try {
        const targets = await httpGetJson(`http://127.0.0.1:${port}/json/list`);
        consecutiveDebuggerFails = 0;
        const list = Array.isArray(targets) ? targets : [];
        const page = list.find(
          (t) => t.type === 'page' && t.webSocketDebuggerUrl && rule.cookieHostRe.test(
            (() => {
              try {
                return new URL(t.url).hostname;
              } catch (_) {
                return '';
              }
            })()
          )
        ) || list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);

        if (!titleApplied && page?.webSocketDebuggerUrl) {
          await setChromeWindowTitle(page.webSocketDebuggerUrl, title);
          titleApplied = true;
        }

        const wsUrl = browserWs || page?.webSocketDebuggerUrl;
        if (!wsUrl) {
          await new Promise((r) => setTimeout(r, 1200));
          continue;
        }

        let cookies = await fetchCookiesViaCdp(wsUrl);
        consecutiveErrors = 0;

        if (rule.isAuthCookie(cookies)) {
          if (aborted()) {
            killChrome();
            return { ok: false, cancelled: true, message: '已切换会话，登录已取消' };
          }
          await new Promise((r) => setTimeout(r, 800));
          try {
            cookies = await fetchCookiesViaCdp(wsUrl);
          } catch (_) {}
          const mapped = cookies.map((c) => rule.mapCookie(c)).filter(Boolean);
          Log?.info?.('[system-chrome-login] auth captured', { platform, cardId, cookies: mapped.length });
          killChrome();
          return { ok: true, cookies: mapped };
        }
      } catch (error) {
        consecutiveErrors += 1;
        consecutiveDebuggerFails += 1;
        // 用户手动关掉 Chrome 后调试口会消失，应尽快结束任务，便于刷新/重试重新拉起
        if (consecutiveDebuggerFails >= 2 || !(await isDebuggerAlive(port))) {
          Log?.info?.('[system-chrome-login] chrome window closed by user', { platform, cardId, port });
          killChrome();
          return {
            ok: false,
            chromeClosed: true,
            message: '登录窗口已关闭，请刷新会话重新打开登录窗',
          };
        }
        if (consecutiveErrors <= 3 || consecutiveErrors % 10 === 0) {
          Log?.warn?.('[system-chrome-login] poll failed:', error?.message || error);
        }
      }
      await new Promise((r) => setTimeout(r, 1200));
    }

    killChrome();
    return { ok: false, message: `等待「${title}」登录超时，请重试` };
  } catch (error) {
    killChrome();
    if (aborted()) {
      return { ok: false, cancelled: true, message: '登录已取消' };
    }
    return { ok: false, message: error?.message || String(error) };
  }
}

async function sessionHasPlatformAuth(ses, platform) {
  const rule = getPlatformRule(platform);
  if (!rule || !ses?.cookies?.get) return false;
  try {
    const all = await ses.cookies.get({});
    return rule.sessionHasAuth(all);
  } catch (_) {
    return false;
  }
}

async function applyCookiesToSession(ses, cookies, authCookieName, Log) {
  let ok = 0;
  let authOk = false;
  for (const c of cookies || []) {
    try {
      await ses.cookies.set(c);
      ok += 1;
      if (c.name === authCookieName) authOk = true;
    } catch (error) {
      try {
        const { domain, ...rest } = c;
        await ses.cookies.set(rest);
        ok += 1;
        if (c.name === authCookieName) authOk = true;
      } catch (error2) {
        Log?.warn?.('[system-chrome-login] set cookie failed', c.name, error2?.message || error?.message || error2);
      }
    }
  }
  try {
    if (typeof ses.cookies.flushStore === 'function') {
      await ses.cookies.flushStore();
    }
  } catch (_) {}
  return { ok, authOk };
}

/**
 * 若当前会话未登录且平台已启用，则走系统 Chrome 登录并回写 Cookie。
 * - 同卡连点：复用进行中的任务（不重复弹窗）
 * - 同卡但 Chrome 已被关掉 / 刷新强制重启：取消旧任务并重新拉起
 * - 切到其他未登录卡：取消旧登录并关闭旧 Chrome，为当前卡新开登录窗
 */
async function ensureSystemChromeLogin(view, { cardId, platform, platformUrl, Log, forceRestart = false }) {
  const platformKey = normalizePlatformKey(platform || view?.__chat365_platform);
  if (!isSystemChromeLoginEnabled(platformKey)) {
    return { ok: true, skipped: true, reason: 'platform-disabled' };
  }

  const rule = getPlatformRule(platformKey);
  const wc = view?.webContents;
  if (!wc || wc.isDestroyed()) {
    return { ok: false, message: '无效的会话视图' };
  }

  const ses = wc.session;
  if (await sessionHasPlatformAuth(ses, platformKey)) {
    return { ok: true, skipped: true, reason: 'already-logged-in' };
  }

  const cfg = getSystemChromeLoginConfig();
  const title = `${cfg.windowTitlePrefix} · ${rule.label}`;
  const jobCardId = String(cardId || view.__chat365_cardId || '');

  // 同卡：Chrome 仍在则复用；已关闭或强制重启则清掉旧任务再开
  if (activeLoginJob?.promise && activeLoginJob.cardId === jobCardId) {
    const chromeAlive = activeLoginJob.port
      ? await isDebuggerAlive(activeLoginJob.port)
      : false;
    if (!forceRestart && chromeAlive && !activeLoginJob.cancelled) {
      Log?.info?.('[system-chrome-login] reuse in-flight job', jobCardId);
      try {
        await wc.loadURL(
          buildWaitingPageHtml({
            platformLabel: rule.label,
            windowTitle: activeLoginJob.title,
            statusText: `登录窗口「${activeLoginJob.title}」已打开，请在该窗口完成登录。`,
          })
        );
      } catch (_) {}
      return activeLoginJob.promise;
    }
    Log?.info?.('[system-chrome-login] restart same-card login', {
      cardId: jobCardId,
      forceRestart,
      chromeAlive,
    });
    cancelLoginJob(activeLoginJob, forceRestart ? 'force-restart' : 'chrome-closed');
    activeLoginJob = null;
  }

  // 异卡：取消旧任务，关掉旧 Chrome，再为当前卡开新窗（保持同时只有一个登录窗）
  if (activeLoginJob?.promise && cfg.singleInstance) {
    Log?.info?.(
      '[system-chrome-login] switch card, cancel previous',
      activeLoginJob.cardId,
      '->',
      jobCardId
    );
    cancelLoginJob(activeLoginJob, 'switch-card');
    activeLoginJob = null;
  }

  const job = {
    cardId: jobCardId,
    platform: platformKey,
    title,
    cancelled: false,
    killChrome: null,
    port: null,
    promise: null,
  };

  job.promise = (async () => {
    try {
      await wc.loadURL(
        buildWaitingPageHtml({
          platformLabel: rule.label,
          windowTitle: title,
          statusText: `请在 Chrome 窗口「${title}」中完成账号密码登录。`,
        })
      );
    } catch (_) {}

    const chromeProxy = await resolveChromeProxyArgsFromWebContents(wc, Log);
    Log?.info?.('[system-chrome-login] chrome proxy for login', {
      mode: chromeProxy.mode,
      routeMode: chromeProxy.routeMode,
      proxyServer: chromeProxy.proxyServer || '',
      gostLocalUrl: chromeProxy.gostLocalUrl || '',
      args: chromeProxy.args,
    });

    const result = await runSystemChromeLogin({
      platform: platformKey,
      cardId: jobCardId,
      platformUrl,
      windowTitle: title,
      Log,
      timeoutMs: cfg.timeoutMs,
      chromeProxy,
      isCancelled: () => job.cancelled,
      registerKill: (killFn) => {
        job.killChrome = killFn;
      },
      registerPort: (port) => {
        job.port = port;
      },
    });

    if (job.cancelled || result.cancelled) {
      return { ok: false, cancelled: true, message: '已切换到其他会话，登录已取消' };
    }
    if (!result.ok) return result;

    // 写 Cookie 前再确认任务仍属当前卡（避免切走后把 Cookie 写进旧会话）
    if (job.cancelled || activeLoginJob !== job) {
      return { ok: false, cancelled: true, message: '已切换到其他会话，登录已取消' };
    }

    const authName = rule.authCookieName || 'auth_token';
    const applied = await applyCookiesToSession(ses, result.cookies, authName, Log);
    if (applied.ok <= 0 || !applied.authOk) {
      return { ok: false, message: '已检测到 Chrome 登录，但 Cookie 写入失败' };
    }
    if (!(await sessionHasPlatformAuth(ses, platformKey))) {
      return { ok: false, message: 'Cookie 已写入但会话中仍读不到登录态' };
    }

    Log?.info?.('[system-chrome-login] synced', { platform: platformKey, cardId: jobCardId, cookies: applied.ok });
    return { ok: true, cookieCount: applied.ok };
  })().finally(() => {
    if (activeLoginJob === job) activeLoginJob = null;
  });

  activeLoginJob = job;
  return job.promise;
}

module.exports = {
  isSystemChromeLoginEnabled,
  ensureSystemChromeLogin,
  getSystemChromeLoginConfig,
  findChromeExecutable,
  parseGostLocalToChromeProxyServer,
  resolveChromeProxyLaunchArgs,
  resolveChromeProxyArgsFromWebContents,
};
