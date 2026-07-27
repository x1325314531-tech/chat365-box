'use strict';

const { enqueueClientLog } = require('../../utils/client-log-uploader');
const { collectSessionNetworkLogContext, normalizeLogUrl, normalizeLogContent } = require('../../utils/network-error-log');

// 生成会话内网络错误提示页，避免 chrome-error://chromewebdata/ 空白 新增by 20260611
// 自动重连最大组数；每组依次执行「普通重试 → 网络恢复重试」。by 20260715
const DEFAULT_AUTO_RETRY_MAX = 4;
// 从首次失败开始的自动重连总时间窗口；超过后恢复人工「重试」按钮。by 20260715
const DEFAULT_AUTO_RETRY_WINDOW_MS = 60 * 1000;
const NORMAL_RETRY_DELAY_MS = 2000;
const NETWORK_RECOVERY_RETRY_DELAY_MS = 2000;
const MANUAL_RETRY_MARKER = '__chat365_manual_retry=1';
const NETWORK_RECOVERY_RETRY_MARKER = '__chat365_network_recovery_retry=1';

function normalizeAutoRetryMax(value) {
  const max = Number.parseInt(String(value), 10);
  return Number.isFinite(max) ? Math.max(0, max) : DEFAULT_AUTO_RETRY_MAX;
}

function normalizeAutoRetryWindowMs(value) {
  const ms = Number.parseInt(String(value), 10);
  return Number.isFinite(ms) && ms > 0 ? ms : DEFAULT_AUTO_RETRY_WINDOW_MS;
}

// 手动重试时在 URL hash 写入标记；hash 不会发送给平台服务器。by 20260714
function buildManualRetryUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  try {
    const target = new URL(raw);
    if (target.hash.includes(MANUAL_RETRY_MARKER)) return target.toString();
    target.hash = `${target.hash || '#'}${target.hash ? '&' : ''}${MANUAL_RETRY_MARKER}`;
    return target.toString();
  } catch (_) {
    return raw;
  }
}

function isManualRetryUrl(url) {
  return String(url || '').includes(MANUAL_RETRY_MARKER);
}

// 网络恢复标记仅供主进程拦截；hash 不会发送给平台服务器。by 20260715
function buildNetworkRecoveryRetryUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  try {
    const target = new URL(raw);
    if (target.hash.includes(NETWORK_RECOVERY_RETRY_MARKER)) return target.toString();
    target.hash = `${target.hash || '#'}${target.hash ? '&' : ''}${NETWORK_RECOVERY_RETRY_MARKER}`;
    return target.toString();
  } catch (_) {
    return raw;
  }
}

function buildNetworkErrorPageDataUrl({ retryUrl, backUrl, message, autoRetry, autoRetryDelayMs, autoRetryNeedsRecovery }) {
  const retryJson = JSON.stringify(String(retryUrl || ''));
  // 人工点击也执行一次网络恢复，解决 VPN/系统代理刚恢复时旧连接池仍不可用的问题。by 20260715
  const manualRetryJson = JSON.stringify(buildManualRetryUrl(buildNetworkRecoveryRetryUrl(retryUrl)));
  const autoRetryJson = JSON.stringify(
    autoRetryNeedsRecovery ? buildNetworkRecoveryRetryUrl(retryUrl) : String(retryUrl || '')
  );
  const backJson = JSON.stringify(String(backUrl || ''));
  const hasBackUrl = Boolean(String(backUrl || '').trim());
  const shouldAutoRetry = Boolean(autoRetry) && Boolean(String(retryUrl || '').trim());
  const retryDelayMs = Math.max(0, Number(autoRetryDelayMs) || 0);
  const backButtonHtml = hasBackUrl ? '<button class="back" id="back">首页</button>' : '';
  const safeMessage2 = '';
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;height:100%;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",Arial,sans-serif;background:#f7f8fa;color:#303133}
    .wrap{height:100%;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}
    .card{width:min(440px,100%);background:#fff;border:1px solid #ebeef5;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.08);padding:28px}
    h2{margin:0 0 14px;font-size:20px;color:#f56c6c}.msg{white-space:pre-line;color:#606266;margin-bottom:16px;line-height:1.5}
    ol{margin:0 0 22px 20px;padding:0;line-height:1.9;color:#303133}.actions{display:flex;gap:12px;justify-content:center}
    button{border:0;border-radius:6px;padding:9px 18px;cursor:pointer;font-size:14px}.back{background:#f2f3f5;color:#303133}.retry{background:#409eff;color:#fff}button:disabled{opacity:.6;cursor:not-allowed}
    /* .actions 的 display:flex 会覆盖 hidden 默认样式，必须强制隐藏。by 20260714 */
    [hidden]{display:none!important}
    .networking{min-height:36px;display:flex;align-items:center;justify-content:center;color:#409eff;font-size:14px}.networking::before{content:'';width:14px;height:14px;margin-right:8px;border:2px solid #bcdcff;border-top-color:#409eff;border-radius:50%;animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}
  </style></head><body><div class="wrap"><div class="card">
    <h2>网络连接异常</h2>
    <div class="msg" style="display:none">${safeMessage2}</div>
    <ol><li>请检查本地网络是否可用</li><li>如当前会话设置代理，请检查代理是否可用</li><li>如本地网络使用代理/VPN，请开启全局或TUN模式</li></ol>
    <div class="networking" id="networking" hidden></div>
    <div class="actions" id="actions">${backButtonHtml}<button class="retry" id="retry">重试</button></div>
  </div></div><script>
    const retryUrl=${retryJson}; const manualRetryUrl=${manualRetryJson}; const autoRetryUrl=${autoRetryJson}; const backUrl=${backJson}; const autoRetry=${shouldAutoRetry ? 'true' : 'false'}; const retryDelayMs=${retryDelayMs}; const autoRetryNeedsRecovery=${autoRetryNeedsRecovery ? 'true' : 'false'};
    const retryBtn = document.getElementById('retry');
    const actions = document.getElementById('actions');
    const networking = document.getElementById('networking');
    let restoreTimer = null;
    // 联网过程中用独立状态标签替代操作按钮，避免用户重复触发导航。by 20260714
    const showNetworking = (text, restoreDelayMs = 8000) => {
      actions.hidden = true;
      networking.hidden = false;
      networking.textContent = text;
      if (restoreTimer) clearTimeout(restoreTimer);
      // 导航未离开错误页时恢复初始操作，防止状态标签永久停留。by 20260714
      restoreTimer = setTimeout(() => {
        networking.hidden = true;
        actions.hidden = false;
      }, restoreDelayMs);
    };
    const doRetry = (url, text) => {
      if (!url || retryBtn.disabled) return;
      retryBtn.disabled = true;
      showNetworking(text);
      location.href = url;
    };
    retryBtn.onclick = () => doRetry(manualRetryUrl, '正在刷新网络配置并重试...');
    const backBtn = document.getElementById('back');
    if (backBtn) {
      backBtn.onclick = () => {
        if (!backUrl || backBtn.disabled) return;
        backBtn.disabled = true;
        showNetworking('返回首页中...');
        location.href = backUrl;
      };
    }
    // 仅由主进程传入一次；再次失败时不再自动重试，按钮恢复为初始「重试」。by 20260714
    if (autoRetry) {
      retryBtn.disabled = true;
      showNetworking(autoRetryNeedsRecovery ? '即将刷新网络配置并重试...' : '努力联网中，稍后自动重试...', retryDelayMs + 2000);
      setTimeout(() => {
        if (!document.body.contains(retryBtn)) return;
        location.href = autoRetryUrl;
      }, retryDelayMs);
    }
  </script></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

// 统一控制每个 WebContents 的自动重连组数与时间窗口；达到任一上限后恢复人工重试。by 20260715
function loadNetworkErrorPage(webContents, { retryUrl, backUrl, message, maxRetries, retryWindowMs } = {}) {
  if (!webContents || webContents.isDestroyed()) return Promise.resolve();

  const maxGroups = normalizeAutoRetryMax(
    maxRetries === undefined ? process.env.CHAT365_NETWORK_AUTO_RETRY_MAX : maxRetries
  );
  const windowMs = normalizeAutoRetryWindowMs(
    retryWindowMs === undefined ? process.env.CHAT365_NETWORK_AUTO_RETRY_WINDOW_MS : retryWindowMs
  );
  const attempts = Number(webContents.__chat365NetworkAutoRetryAttempts || 0);
  const now = Date.now();
  const startedAt = Number(webContents.__chat365NetworkAutoRetryStartedAt || 0) || now;
  const elapsedMs = Math.max(0, now - startedAt);
  const maxAttempts = maxGroups * 2;
  // 用户手动重试失败时不再触发自动重连，避免「重试」后重新循环显示自动重试。by 20260714
  const autoRetry = Boolean(String(retryUrl || '').trim()) &&
    !isManualRetryUrl(retryUrl) &&
    !webContents.__chat365ManualRetryInProgress &&
    attempts < maxAttempts &&
    elapsedMs < windowMs;

  // 每组固定两步：等待 1 秒普通重试，失败后等待 2 秒执行网络恢复重试。by 20260715
  const retryNumber = attempts + 1;
  const autoRetryNeedsRecovery = autoRetry && retryNumber % 2 === 0;
  const remainingMs = Math.max(0, windowMs - elapsedMs);
  const autoRetryDelayMs = autoRetry
    ? Math.min(
      autoRetryNeedsRecovery ? NETWORK_RECOVERY_RETRY_DELAY_MS : NORMAL_RETRY_DELAY_MS,
      remainingMs
    )
    : 0;

  // 达到组数或时间上限后保留状态，只恢复错误页的「重试」按钮，避免同一次失败事件重新自动重连。by 20260715
  // 只有平台页真正加载成功时，才通过 resetNetworkAutoRetry 清零并开启下一轮自动重连。
  if (autoRetry) {
    webContents.__chat365NetworkAutoRetryAttempts = attempts + 1;
    webContents.__chat365NetworkAutoRetryStartedAt = startedAt;
  }
  return webContents.loadURL(buildNetworkErrorPageDataUrl({
    retryUrl,
    backUrl,
    message,
    autoRetry,
    autoRetryDelayMs,
    autoRetryNeedsRecovery,
  })).catch(async (error) => {
    // const context = await collectSessionNetworkLogContext({
    //   webContents,
    //   errorDescription: error && error.message ? error.message : String(error),
    //   failedUrl: retryUrl,
    //   event: 'load_network_error_page_failed',
    // }).catch(() => ({}));
    // enqueueClientLog({
    //   type: 'NETWORK_ERROR_PAGE',
    //   code: 'LOAD_ERROR_PAGE_FAILED',
    //   content: normalizeLogContent(error && error.message ? error.message : String(error)),
    //   dedupeKey: `network-error-page:load-failed:${normalizeLogUrl(retryUrl) || 'none'}`,
    //   dedupeMs: 60 * 1000,
    //   extra: {
    //     retryUrl: normalizeLogUrl(retryUrl),
    //     backUrl: normalizeLogUrl(backUrl),
    //     message: String(message || ''),
    //     autoRetry: Boolean(autoRetry),
    //     autoRetryNeedsRecovery: Boolean(autoRetryNeedsRecovery),
    //     retryAttempts: Number(webContents.__chat365NetworkAutoRetryAttempts || 0),
    //     ...context,
    //   },
    // });
    throw error;
  });
}

// 页面成功加载后重置次数，下一次独立网络故障可按配置再次自动重连。by 20260714
function resetNetworkAutoRetry(webContents) {
  if (!webContents) return;
  webContents.__chat365NetworkAutoRetryAttempts = 0;
  webContents.__chat365NetworkAutoRetryStartedAt = 0;
}

module.exports = {
  buildNetworkErrorPageDataUrl,
  loadNetworkErrorPage,
  resetNetworkAutoRetry,
};
