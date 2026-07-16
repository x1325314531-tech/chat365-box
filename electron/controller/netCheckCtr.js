'use strict';

// 测试阶段：网络检测逻辑集中于此控制器，后续稳定后再按职责拆分。by 20260714
const path = require('path');
const net = require('net');
const { app, BrowserWindow } = require('electron');
const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const {
  gost_getSystemProxyForUrl,
  gost_buildProxyNodeUrl,
  gost_ensureGostProxyChain,
  gost_stopGostProxyChain,
  gost_toElectronProxyRulesFromUrl,
} = require('../utils/TwoLevelProxyChain');

const DEFAULT_TARGET_URL = 'https://qifu.baidu.com/api/v1/ip-portrait/brief-info/local';
// 仅用于当前网络检测窗口的默认测试代理；不会保存或回写到会话配置。by 20260715
const DEFAULT_PROXY_LINE = '207.228.202.171:6012:cgnb7gzm8fx1:ckQvKQ7wIgHUY5eU';
const PROBE_TIMEOUT_MS = 30000;
const BAIDU_IP_INFO_URL = 'https://qifu.baidu.com/api/v1/ip-portrait/brief-info/local';
const BAIDU_IP_INFO_REFERER = 'https://qifu.baidu.com/?activeKey=SEARCH_IP&trace=apistore_ip_aladdin&activeId=SEARCH_IP_ADDRESS&ip=';

function normalizeHttpUrl(raw) {
  const value = String(raw || '').trim() || DEFAULT_TARGET_URL;
  const normalized = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  const parsed = new URL(normalized);
  if (!/^https?:$/i.test(parsed.protocol)) {
    throw new Error('仅支持 HTTP 或 HTTPS 测试链接');
  }
  return parsed.toString();
}

// 百度 IP 接口需要来源页；Host 由 Chromium 根据目标 URL 自动生成，无需手动设置。by 20260715
function getTargetLoadOptions(targetUrl) {
  const normalized = String(targetUrl || '').replace(/\/$/, '');
  if (normalized === BAIDU_IP_INFO_URL) {
    return { httpReferrer: BAIDU_IP_INFO_REFERER };
  }
  return {};
}

function resolveCardId(args = {}) {
  const requested = String(args.cardId || args.card_id || '').trim();
  if (requested) return requested;
  const activeId = app.__chat365_activeViewId;
  for (const [cardId, view] of (app.viewsMap || new Map())) {
    if (view?.webContents?.id === activeId) return String(cardId);
  }
  return '';
}

async function resolveTargetUrl(args = {}) {
  if (String(args.url || '').trim()) return normalizeHttpUrl(args.url);
  const cardId = resolveCardId(args);
  if (cardId) {
    const card = await app.sdb.selectOne('cards', { card_id: cardId });
    if (String(card?.platform_url || '').trim()) {
      return normalizeHttpUrl(card.platform_url);
    }
  }
  return DEFAULT_TARGET_URL;
}

function hasSessionProxy(config) {
  return config?.proxy_status === 'true' &&
    Boolean(config.proxy_type && config.proxy_host && config.proxy_port) &&
    String(config.proxy_type).toLowerCase() !== 'noproxy';
}

// 支持 host:port:username:password；IPv6 必须写为 [IPv6]:port:username:password。by 20260715
function parseProxyLine(raw, proxyType = 'http') {
  const value = String(raw || '').trim();
  if (!value) return null;
  let host = '';
  let parts = [];
  if (value.startsWith('[')) {
    const closeIndex = value.indexOf(']');
    if (closeIndex <= 1 || value[closeIndex + 1] !== ':') return null;
    host = value.slice(0, closeIndex + 1);
    parts = value.slice(closeIndex + 2).split(':');
  } else {
    parts = value.split(':');
    host = String(parts.shift() || '').trim();
  }
  if (!host || !parts[0]) return null;
  return {
    proxy_status: 'true',
    proxy_type: String(proxyType || 'http').toLowerCase(),
    proxy_host: host,
    proxy_port: String(parts[0]).trim(),
    proxy_username: String(parts[1] || '').trim(),
    proxy_password: parts.slice(2).join(':'),
  };
}

function resolveProbeProxyConfig(args, savedConfig) {
  const fromLine = parseProxyLine(args.proxyLine, args.proxyType);
  if (fromLine) return fromLine;
  const host = String(args.proxyHost || '').trim();
  const port = String(args.proxyPort || '').trim();
  if (!host || !port) return savedConfig;
  return {
    proxy_status: 'true',
    proxy_type: String(args.proxyType || 'http').toLowerCase(),
    proxy_host: host,
    proxy_port: port,
    proxy_username: String(args.proxyUsername || '').trim(),
    proxy_password: String(args.proxyPassword || ''),
  };
}

function toProxyRules(proxyUrl) {
  const parsed = new URL(String(proxyUrl || ''));
  const hostPort = `${parsed.hostname}:${parsed.port || (parsed.protocol === 'https:' ? '443' : '80')}`;
  if (/^socks/i.test(parsed.protocol)) return `socks5=${hostPort}`;
  return `http=${hostPort};https=${hostPort}`;
}

function buildNativeSessionProxyRules(config) {
  const type = String(config?.proxy_type || '').toLowerCase();
  const host = String(config?.proxy_host || '').trim();
  const port = String(config?.proxy_port || '').trim();
  if (!host || !port) return '';
  const hostPort = host.includes(':') && !host.startsWith('[') ? `[${host}]:${port}` : `${host}:${port}`;
  // 与 view-manager 旧的 Electron 原生代理规则保持一致，用于和 gost 通道做真实对比。by 20260716
  if (type === 'socks4') return `socks4://${hostPort}`;
  if (type === 'socks5' || type === 'socks5h') return `socks5://${hostPort}`;
  if (type === 'https') return `https://${hostPort}`;
  return `http://${hostPort}`;
}

function errorText(error) {
  const code = error?.code || error?.errno || '';
  const message = error?.message || String(error || '未知网络错误');
  return code ? `${code}: ${message}` : message;
}

// 从页面返回文本提取首个有效 IPv4 或 IPv6；目标站不返回 IP 时返回空字符串。by 20260715
function extractIp(text) {
  const value = String(text || '');
  const ipv4Candidates = value.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || [];
  const ipv4 = ipv4Candidates.find((ip) => net.isIP(ip) === 4);
  if (ipv4) return ipv4;
  const ipv6Candidates = value.match(/[0-9a-fA-F:]{2,}/g) || [];
  return ipv6Candidates.find((ip) => net.isIP(ip) === 6) || '';
}

function buildResultHtml(targetUrl, windowId) {
  const target = JSON.stringify(targetUrl).replace(/</g, '\\u003c');
  const defaultProxyLine = JSON.stringify(DEFAULT_PROXY_LINE).replace(/</g, '\\u003c');
  const netCheckWindowId = JSON.stringify(windowId);
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><head><meta charset="utf-8">
  <style>
    body{margin:0;padding:10px;font:14px "Microsoft YaHei",Arial,sans-serif;background:#f5f7fa;color:#303133}
    h2{margin:0 0 14px}.form{display:flex;flex-direction:column;gap:8px;background:#fff;border:1px solid #ebeef5;border-radius:8px;padding:15px}.row{display:flex;align-items:center;gap:8px;min-width:0}.field-label{flex:0 0 76px;color:#606266;text-align:right}
    input,select{min-width:0;box-sizing:border-box;height:32px;border:1px solid #dcdfe6;border-radius:4px;padding:0 9px;font:13px inherit}.grow{flex:1}.medium{flex:0 1 180px}.port{flex:0 0 90px}.output-ip{display:flex;align-items:center;gap:5px;white-space:nowrap;font-size:12px}.output-ip input{height:auto}.run{background:#409eff;color:#fff;border:0;border-radius:4px;height:32px;width:100px;cursor:pointer}@media(max-width:650px){.row{flex-wrap:wrap}.field-label{flex-basis:68px}.grow{min-width:180px}}
    .hint{color:#909399;margin:5px 0}.item{background:#fff;border:1px solid #ebeef5;border-radius:8px;padding:15px;margin:10px 0}
    .title{font-weight:600}.ok{color:#67c23a}.bad{color:#f56c6c}.skip{color:#909399}.meta{margin-top:8px;color:#606266;font-size:12px;line-height:1.7;white-space:pre-wrap;word-break:break-all}
  </style></head><body>
  <div class="form">
    <div class="row"><label class="field-label">测试链接</label><input id="url" class="grow"><label class="output-ip"><input id="outputIp" type="checkbox">输出返回值中的 IP</label><button id="run" class="run">执行检测</button></div>
    <div class="row"><label class="field-label">一行代理</label><input id="proxyLine" class="grow" placeholder="IP:端口:账号:密码；IPv6 请用 [IPv6]:端口:账号:密码"></div>
    <div class="row"><label class="field-label">协议</label><select id="proxyType" class="medium"><option value="http">HTTP</option><option value="https">HTTPS</option><option value="socks5">SOCKS5</option><option value="socks5h">SOCKS5H（远程 DNS）</option></select><label class="field-label">IP / 域名</label><input id="proxyHost" class="grow" placeholder="IPv4、域名或 [2001:db8::1]"><label class="field-label">端口</label><input id="proxyPort" class="port" placeholder="6012"></div>
    <div class="row"><label class="field-label">账号</label><input id="proxyUsername" class="grow" placeholder="可选"><label class="field-label">密码 / 密钥</label><input id="proxyPassword" class="grow" type="password" placeholder="可选"></div>
  </div><div id="content" class="hint">正在准备检测环境…</div>
  <script>
    const content=document.getElementById('content');
    const $=(id)=>document.getElementById(id);
    const esc=(value)=>String(value??'').replace(/[&<>"']/g,(char)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
    $('url').value=${target};
    $('proxyLine').value=${defaultProxyLine};
    $('proxyLine').oninput=()=>{const p=$('proxyLine').value.trim().split(':');if(p.length>=2){$('proxyHost').value=p[0]||'';$('proxyPort').value=p[1]||'';$('proxyUsername').value=p[2]||'';$('proxyPassword').value=p.slice(3).join(':');}};
    $('proxyLine').dispatchEvent(new Event('input'));
    window.__chat365RenderNetCheck=(data)=>{const results=data.results||[];const progress=data.progressText||'';content.innerHTML='<div class="hint">'+esc(progress)+'</div>'+results.map((r,i)=>{const loading=r.status==='loading';const state=loading?'skip':r.status==='success'?'ok':r.status==='skipped'?'skip':'bad';const label=loading?'⏳ 检测中':r.status==='success'?'✓ 可连接':r.status==='skipped'?'－ 已跳过':'✕ 不可连接';const geoLine=r.ip!==undefined?'\\n地理位置：'+esc(r.ip||'未从页面内容识别到 IP'):'';const responseLine=r.responseText!==undefined?'\\n页面返回：'+esc(r.responseText)+(r.responseTruncated?'\\n（返回值过长，仅显示前 20000 个字符）':''):'';return '<div class="item"><div class="title">'+(i+1)+'. '+esc(r.name)+' <span class="'+state+'">'+label+'</span></div><div class="meta">链路类型：'+esc(r.route)+'\\n最终地址：'+esc(r.finalUrl||'-')+'\\n耗费时间：'+(loading?'-':r.elapsedMs+'ms')+'\\n链路说明：'+esc(r.message)+geoLine+responseLine+'</div></div>';}).join('');};
    $('run').onclick=async()=>{const btn=$('run');btn.disabled=true;btn.textContent='检测中...';window.__chat365RenderNetCheck({results:[],progressText:'正在按当前输入执行五条通道检测…'});try{const invoke=window.electronAPI?.ipcRenderer?.invoke;if(!invoke)throw new Error('检测窗口 IPC 不可用');const data=await invoke('controller.netCheckCtr.runNetCheck',{netCheckWindowId:${netCheckWindowId},url:$('url').value,outputIp:$('outputIp').checked,proxyLine:$('proxyLine').value,proxyType:$('proxyType').value,proxyHost:$('proxyHost').value,proxyPort:$('proxyPort').value,proxyUsername:$('proxyUsername').value,proxyPassword:$('proxyPassword').value});if(!data?.status)throw new Error(data?.message||'检测失败');window.__chat365RenderNetCheck(data);}catch(e){content.textContent='检测失败：'+(e?.message||e);}finally{btn.disabled=false;btn.textContent='执行检测';}};
  </script></body></html>`)}`;
}

async function testChannel({ name, route, targetUrl, proxyRules, config, useGost, systemProxyUrl, outputIp }) {
  const startedAt = Date.now();
  const partition = `netcheck-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const probeWin = new BrowserWindow({
    show: false,
    webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  const wc = probeWin.webContents;
  const gostCtx = {};
  let authHandler = null;

  try {
    let rules = proxyRules || 'direct://';
    if (useGost) {
      const customNode = gost_buildProxyNodeUrl({
        // gost 工具使用 socks5://；SOCKS5H 在检测层代表远程 DNS，不应被当作 HTTP 上游。by 20260715
        proxyType: String(config.proxy_type).toLowerCase() === 'socks5h' ? 'socks5' : config.proxy_type,
        host: config.proxy_host,
        port: config.proxy_port,
        username: config.proxy_username,
        password: config.proxy_password,
      });
      const localProxyUrl = await gost_ensureGostProxyChain(gostCtx, systemProxyUrl, customNode, PROBE_TIMEOUT_MS);
      rules = gost_toElectronProxyRulesFromUrl(localProxyUrl);
      route = `${route}（gost: ${rules}）`;
    }
    // 显式 fixed_servers，确保第三条不会继承 Windows 系统代理或回退到 direct。by 20260715
    await wc.session.setProxy({
      mode: rules === 'direct://' ? 'direct' : 'fixed_servers',
      proxyRules: rules,
    });
    await wc.session.closeAllConnections();
    const resolvedProxy = await wc.session.resolveProxy(targetUrl);
    route = `${route}（Chromium 解析：${resolvedProxy}）`;

    if (!useGost && config?.proxy_username && config?.proxy_password) {
      authHandler = (event, _request, authInfo, callback) => {
        if (!authInfo.isProxy) return;
        event.preventDefault();
        callback(config.proxy_username, config.proxy_password);
      };
      wc.on('login', authHandler);
    }

    const loadedUrl = await Promise.race([
      wc.loadURL(targetUrl, getTargetLoadOptions(targetUrl)),
      new Promise((_, reject) => setTimeout(() => reject(new Error('ERR_TIMED_OUT: 网络检测超时')), PROBE_TIMEOUT_MS)),
    ]);
    const pageText = outputIp
      ? await wc.executeJavaScript('document.body ? document.body.innerText : ""').catch(() => '')
      : '';
    const responseText = outputIp ? pageText.slice(0, 20000) : '';
    return {
      name, route, status: 'success', finalUrl: loadedUrl || wc.getURL(),
      message: '主页面可成功加载（重定向、登录页或平台限制页也视为网络已建立）',
      elapsedMs: Date.now() - startedAt,
      ...(outputIp ? {
        ip: extractIp(pageText),
        responseText,
        responseTruncated: pageText.length > responseText.length,
      } : {}),
    };
  } catch (error) {
    return {
      name, route, status: 'failed', finalUrl: wc.isDestroyed() ? '' : wc.getURL(),
      message: errorText(error), elapsedMs: Date.now() - startedAt,
    };
  } finally {
    if (authHandler) wc.removeListener('login', authHandler);
    gost_stopGostProxyChain(gostCtx);
    if (!wc.isDestroyed()) wc.destroy();
    if (!probeWin.isDestroyed()) probeWin.destroy();
  }
}

function pushNetCheckProgress(resultWin, payload) {
  if (!resultWin || resultWin.isDestroyed()) return;
  const safePayload = JSON.stringify(payload).replace(/</g, '\\u003c');
  resultWin.webContents.executeJavaScript(`window.__chat365RenderNetCheck(${safePayload})`).catch(() => {});
}

class NetCheckCtrController extends Controller {
  // 顶栏入口：打开结果窗并异步执行，避免 IPC 长时间阻塞。by 20260714
  async openNetCheckWindow(args = {}) {
    let targetUrl;
    try {
      targetUrl = await resolveTargetUrl(args);
    } catch (error) {
      return { status: false, message: error.message };
    }

    const resultWin = new BrowserWindow({
      width: 720, height: 600, minWidth: 580, minHeight: 460,
      title: '网络通道检测',
      autoHideMenuBar: true, // 独立检测窗隐藏 File/Edit/View 等原生菜单。by 20260715
      // 使用受限 bridge 仅暴露 ipcRenderer.invoke，供检测窗提交当前输入。by 20260714
      webPreferences: {
        sandbox: true, contextIsolation: true, nodeIntegration: false,
        preload: path.join(__dirname, '../preload/bridge.js'),
      },
    });
    resultWin.setMenuBarVisibility(false);
    await resultWin.loadURL(buildResultHtml(targetUrl, resultWin.id));
    this.runNetCheck({ ...args, url: targetUrl, netCheckWindowId: resultWin.id })
      .then((data) => pushNetCheckProgress(resultWin, data))
      .catch((error) => Log.error('[netCheckCtr] 检测执行失败:', error));
    return { status: true, message: '网络检测已打开', data: { targetUrl } };
  }

  // 可供前端或调试工具直接调用，返回五条通道的结构化检测结果。by 20260716
  async runNetCheck(args = {}) {
    const targetUrl = await resolveTargetUrl(args);
    const cardId = resolveCardId(args);
    const savedConfig = cardId ? await app.sdb.selectOne('card_config', { card_id: cardId }) : null;
    // 独立检测窗填写的代理仅用于本次检测，不回写会话配置。by 20260714
    const config = resolveProbeProxyConfig(args, savedConfig);
    const systemProxyUrl = await gost_getSystemProxyForUrl(targetUrl).catch(() => null);
    const sessionProxyEnabled = hasSessionProxy(config);
    const outputIp = args.outputIp === true;
    // 五条通道各自使用独立 BrowserWindow/partition，可安全并行检测。by 20260716
    const results = [
      { name: '本地直连(或TUN路由)', status: 'loading', route: 'direct://（绕过 Windows 系统代理；TUN/VPN 路由无法由应用绕过）', finalUrl: '', elapsedMs: 0, message: '正在建立直连测试…' },
      { name: 'Windows系统代理', status: 'loading', route: systemProxyUrl ? `系统代理：${systemProxyUrl}` : '未检测到 Windows 系统代理', finalUrl: '', elapsedMs: 0, message: '正在检测系统代理…' },
      { name: '本地直连(或TUN路由) + 会话代理（自身）', status: 'loading', route: sessionProxyEnabled ? `本地网络 → 会话代理：${config.proxy_type}://${config.proxy_host}:${config.proxy_port}` : '会话未启用有效代理配置', finalUrl: '', elapsedMs: 0, message: '正在检测原生会话代理…' },
      { name: '本地直连(或TUN路由) + 会话代理（gost）', status: 'loading', route: sessionProxyEnabled ? `本地网络 → gost → 会话代理：${config.proxy_type}://${config.proxy_host}:${config.proxy_port}` : '会话未启用有效代理配置', finalUrl: '', elapsedMs: 0, message: '正在检测 gost 会话代理…' },
      { name: 'Windows系统代理 + 会话代理', status: 'loading', route: '系统代理 → gost → 会话代理', finalUrl: '', elapsedMs: 0, message: '正在检测 gost 二级链路…' },
    ];
    const resultWin = args.netCheckWindowId ? BrowserWindow.fromId(Number(args.netCheckWindowId)) : null;
    const publish = () => {
      const completedCount = results.filter((item) => item.status !== 'loading').length;
      pushNetCheckProgress(resultWin, {
        status: true,
        results: [...results],
        progressText: completedCount === 5
          ? '五条通道检测完成'
          : `五条通道正在并行检测，已完成 ${completedCount}/5`,
      });
    };
    const complete = async (index, promise) => {
      try {
        results[index] = await promise;
      } catch (error) {
        results[index] = {
          ...results[index],
          status: 'failed',
          message: errorText(error),
          elapsedMs: 0,
        };
      }
      publish();
    };

    publish();
    const directTask = complete(0, testChannel({
      name: '本地直连(或TUN路由)', route: 'direct://（绕过 Windows 系统代理；TUN/VPN 路由无法由应用绕过）',
      targetUrl, proxyRules: 'direct://', outputIp,
    }));

    const systemTask = systemProxyUrl
      ? complete(1, testChannel({
        name: 'Windows系统代理', route: `系统代理：${systemProxyUrl}`,
        targetUrl, proxyRules: toProxyRules(systemProxyUrl), outputIp,
      }))
      : complete(1, Promise.resolve({ name: 'Windows系统代理', status: 'skipped', route: '未检测到 Windows 系统代理',
        finalUrl: '', elapsedMs: 0, message: 'TUN/WireGuard 等路由型 VPN 无法单独识别；直连流量可能仍经过该 VPN。' }));

    const nativeSessionTask = sessionProxyEnabled
      ? complete(2, testChannel({
        name: '本地直连(或TUN路由) + 会话代理（自身）', route: `本地网络 → 会话代理：${config.proxy_type}://${config.proxy_host}:${config.proxy_port}`,
        targetUrl, proxyRules: buildNativeSessionProxyRules(config), config, outputIp,
      }))
      : complete(2, Promise.resolve({ name: '本地直连(或TUN路由) + 会话代理（自身）', status: 'skipped', route: '会话未启用有效代理配置',
        finalUrl: '', elapsedMs: 0, message: '请在会话设置中开启代理并填写协议、主机和端口。' }));

    const gostSessionTask = sessionProxyEnabled
      ? complete(3, testChannel({
        name: '本地直连(或TUN路由) + 会话代理（gost）', route: `本地网络 → gost → 会话代理：${config.proxy_type}://${config.proxy_host}:${config.proxy_port}`,
        targetUrl, config, useGost: true, systemProxyUrl: null, outputIp,
      }))
      : complete(3, Promise.resolve({ name: '本地直连(或TUN路由) + 会话代理（gost）', status: 'skipped', route: '会话未启用有效代理配置',
        finalUrl: '', elapsedMs: 0, message: '请在会话设置中开启代理并填写协议、主机和端口。' }));

    const twoLevelTask = systemProxyUrl && sessionProxyEnabled
      ? complete(4, testChannel({
        name: 'Windows系统代理 + 会话代理', route: `系统代理 → 会话代理`,
        targetUrl, config, useGost: true, systemProxyUrl, outputIp,
      }))
      : complete(4, Promise.resolve({ name: 'Windows系统代理 + 会话代理', status: 'skipped',
        route: '需要同时具备 Windows 系统代理与有效会话代理', finalUrl: '', elapsedMs: 0,
        message: '缺少系统代理或会话代理，无法建立 gost 二级链路。' }));

    await Promise.all([directTask, systemTask, nativeSessionTask, gostSessionTask, twoLevelTask]);
    const completed = { status: true, message: '网络检测完成', data: { targetUrl, cardId, results }, results, progressText: '五条通道检测完成' };
    pushNetCheckProgress(resultWin, completed);
    return completed;
  }
}

NetCheckCtrController.toString = () => '[class NetCheckCtrController]';
module.exports = NetCheckCtrController;
