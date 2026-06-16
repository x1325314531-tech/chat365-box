'use strict';

// 生成会话内网络错误提示页，避免 chrome-error://chromewebdata/ 空白 新增by 20260611
function buildNetworkErrorPageDataUrl({ retryUrl, backUrl, message }) {
  const retryJson = JSON.stringify(String(retryUrl || ''));
  const backJson = JSON.stringify(String(backUrl || ''));
  const hasBackUrl = Boolean(String(backUrl || '').trim());
  const backButtonHtml = hasBackUrl ? '<button class="back" id="back">首页</button>' : '';
  const backButtonScript = hasBackUrl ? "document.getElementById('back').onclick = () => { const btn=document.getElementById('back'); if (!backUrl || btn.disabled) return; btn.textContent='首页...'; btn.disabled=true; location.href = backUrl; };" : '';
  const safeMessage2 = '';
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;height:100%;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",Arial,sans-serif;background:#f7f8fa;color:#303133}
    .wrap{height:100%;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}
    .card{width:min(440px,100%);background:#fff;border:1px solid #ebeef5;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.08);padding:28px}
    h2{margin:0 0 14px;font-size:20px;color:#f56c6c}.msg{white-space:pre-line;color:#606266;margin-bottom:16px;line-height:1.5}
    ol{margin:0 0 22px 20px;padding:0;line-height:1.9;color:#303133}.actions{display:flex;gap:12px;justify-content:center}
    button{border:0;border-radius:6px;padding:9px 18px;cursor:pointer;font-size:14px}.back{background:#f2f3f5;color:#303133}.retry{background:#409eff;color:#fff}button:disabled{opacity:.6;cursor:not-allowed}
  </style></head><body><div class="wrap"><div class="card">
    <h2>网络连接异常</h2>
    <div class="msg" style="display:none">${safeMessage2}</div>
    <ol><li>请检查本地网络是否可用</li><li>如当前会话设置代理，请检查代理是否可用</li><li>如本地网络使用代理/VPN，请开启全局或TUN模式</li></ol>
    <div class="actions">${backButtonHtml}<button class="retry" id="retry">重试</button></div>
  </div></div><script>
    const retryUrl=${retryJson}; const backUrl=${backJson};
    ${backButtonScript}
    document.getElementById('retry').onclick = () => { const btn=document.getElementById('retry'); if (!retryUrl || btn.disabled) return; btn.textContent='重试中...'; btn.disabled=true; location.href = retryUrl; };
  </script></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

module.exports = {
  buildNetworkErrorPageDataUrl,
};
