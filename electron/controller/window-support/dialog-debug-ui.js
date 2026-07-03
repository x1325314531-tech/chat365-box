'use strict';

const { app } = require('electron');
const os = require('os');
const { logger: Log } = require('ee-core/log');
const { getWindowService } = require('../../lib/runtime');
const { resolveMainWindow } = require('../../lib/main-window');
const { destroyView, addListener } = require('../../service/window-support/view-manager');

function escapeHtml(val) {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** @type {import('electron').BrowserWindow | null} */
let debugDialogWin = null;

/** @type {{ cardId: string, platform: string } | null} */
let debugDialogContext = null;

function focusDebugDialogWindow(win) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
}

function readViewVisible(view) {
  if (!view) return null;
  try {
    if (typeof view.getVisible === 'function') return view.getVisible();
  } catch (_) {}
  return null;
}

function resolveViewStatusTag(view) {
  if (!view?.webContents || view.webContents.isDestroyed()) return '未开';
  const visible = readViewVisible(view);
  if (visible === true) return '可见';
  return '隐藏';
}

function isViewInMainWindowContentView(view) {
  const mainWin = resolveMainWindow();
  if (!mainWin?.contentView || !view || view.webContents?.isDestroyed()) return false;
  const children = mainWin.contentView.children;
  return Array.isArray(children) && children.includes(view);
}

/** 从全局 app.viewsMap 汇总调试窗执行目标，显示名：[可见/隐藏/未开]平台名+会话名称 */
async function collectViewsMapTargetOptions(preferredCardId = '') {
  const preferred = String(preferredCardId || '').trim();
  const activeViewId = app.__chat365_activeViewId ?? null;
  const cardById = new Map();

  try {
    const rows = await app.sdb.select('cards', {});
    for (const row of rows || []) {
      if (row?.card_id) cardById.set(String(row.card_id), row);
    }
  } catch (_) {}

  const statusOrder = { 可见: 0, 隐藏: 1, 未开: 2 };
  const options = [];

  if (!app.viewsMap?.size) {
    return [{ cardId: '', label: '无可用 WebView', selected: true, statusTag: '未开' }];
  }

  for (const [cardId, view] of app.viewsMap) {
    const card = cardById.get(String(cardId));
    const platform = String(card?.platform || '').trim() || '未知平台';
    const cardName = String(card?.card_name || '').trim() || String(cardId);
    const statusTag = resolveViewStatusTag(view);
    const webContentsId = view?.webContents && !view.webContents.isDestroyed() ? view.webContents.id : null;
    const mainWindowTag = isViewInMainWindowContentView(view) ? '(已入MainWindow)' : '(未入MainWindow)';
    options.push({
      cardId: String(cardId),
      label: `[${statusTag}]${platform}${mainWindowTag}+${cardName}`,
      statusTag,
      inMainWindow: mainWindowTag === '(已入MainWindow)',
      isActiveView: webContentsId != null && activeViewId === webContentsId,
    });
  }

  options.sort((a, b) => {
    const ao = statusOrder[a.statusTag] ?? 9;
    const bo = statusOrder[b.statusTag] ?? 9;
    if (ao !== bo) return ao - bo;
    return String(a.label).localeCompare(String(b.label), 'zh-CN');
  });

  let selectedIndex = options.findIndex((o) => o.cardId === preferred);
  if (selectedIndex < 0) selectedIndex = options.findIndex((o) => o.isActiveView);
  if (selectedIndex < 0) selectedIndex = options.findIndex((o) => o.statusTag === '可见');
  if (selectedIndex < 0) selectedIndex = 0;

  return options.map((o, index) => ({
    ...o,
    selected: index === selectedIndex,
  }));
}

/** 汇总 viewsMap：platform、cardName、cardId、是否可见 */
async function collectViewsMapList() {
  const cardById = new Map();
  try {
    const rows = await app.sdb.select('cards', {});
    for (const row of rows || []) {
      if (row?.card_id) cardById.set(String(row.card_id), row);
    }
  } catch (_) {}

  const items = [];
  for (const [cardId, view] of app.viewsMap || []) {
    const card = cardById.get(String(cardId));
    const platform = String(card?.platform || view?.__chat365_platform || '').trim() || '未知平台';
    const cardName = String(card?.card_name || '').trim() || String(cardId);
    items.push({
      platform,
      cardName,
      cardId: String(cardId),
      visible: resolveViewStatusTag(view),
    });
  }

  items.sort((a, b) => {
    const p = String(a.platform).localeCompare(String(b.platform), 'zh-CN');
    if (p !== 0) return p;
    return String(a.cardName).localeCompare(String(b.cardName), 'zh-CN');
  });

  return {
    status: true,
    message: 'ok',
    data: {
      count: items.length,
      activeViewId: app.__chat365_activeViewId ?? null,
      items,
    },
  };
}

async function runListViewsMap(dialogWin) {
  const result = await collectViewsMapList();
  const text = formatResultPayload(result.data);
  await writeDialogResult(
    dialogWin,
    text,
    `viewsMap · ${result.data?.count ?? 0} 项`,
    true,
    null,
  );
}

function buildTargetSelectHtml(targetOptions = []) {
  if (!targetOptions.length) {
    return '<option value="" selected>[未开]无可用 WebView</option>';
  }
  return targetOptions.map((o) => {
    const val = escapeHtml(o.cardId);
    const lab = escapeHtml(o.label);
    const sel = o.selected ? ' selected' : '';
    return `<option value="${val}"${sel}>${lab}</option>`;
  }).join('\n        ');
}

async function refreshDialogTargetSelect(dialogWin, targetOptions) {
  if (!dialogWin || dialogWin.isDestroyed()) return;
  const html = buildTargetSelectHtml(targetOptions);
  const htmlLit = JSON.stringify(html);
  await dialogWin.webContents.executeJavaScript(
    `(() => {
      const sel = document.getElementById('targetSelect');
      if (!sel) return;
      sel.innerHTML = ${htmlLit};
    })()`,
    true,
  );
}

function buildDialogDebugHtml(options = {}) {
  const {
    title = '脚本调试',
    initialScript = '',
    targetOptions = [],
  } = options;
  const targetSelectHtml = buildTargetSelectHtml(targetOptions);

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      --bg: #f4f6f9;
      --surface: #ffffff;
      --surface-2: #f8fafc;
      --line: #e5e9f0;
      --line-strong: #cfd6e3;
      --text: #0f172a;
      --text-muted: #64748b;
      --primary: #2563eb;
      --primary-hover: #1d4ed8;
      --titlebar: #111827;
      --titlebar-text: #f8fafc;
      --success: #059669;
      --danger: #dc2626;
      --mono: "JetBrains Mono", "Cascadia Code", "Consolas", "Microsoft YaHei", monospace;
      --sans: "Inter", "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      height: 100%;
      overflow: hidden;
      background: var(--bg);
      color: var(--text);
      font-family: var(--sans);
      font-size: 13px;
    }
    .shell {
      height: 100vh;
      display: flex;
      flex-direction: column;
      border: 1px solid var(--line-strong);
      border-radius: 10px;
      overflow: hidden;
      box-shadow: 0 24px 48px rgba(15, 23, 42, 0.12);
    }
    .titlebar {
      height: 44px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 12px 0 16px;
      background: linear-gradient(180deg, #1f2937 0%, #111827 100%);
      color: var(--titlebar-text);
      -webkit-app-region: drag;
      user-select: none;
    }
    .titlebar-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .titlebar-badge {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #22c55e;
      box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.25);
      flex-shrink: 0;
    }
    .titlebar-title {
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.02em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .titlebar-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      -webkit-app-region: no-drag;
    }
    .win-btn {
      width: 32px;
      height: 28px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: #cbd5e1;
      cursor: pointer;
      font-size: 14px;
      line-height: 1;
      transition: background 120ms ease, color 120ms ease;
    }
    .win-btn:hover { background: rgba(255,255,255,0.1); color: #fff; }
    .win-btn.close:hover { background: #ef4444; color: #fff; }

    .menubar {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      padding: 10px 14px;
      background: var(--surface);
      border-bottom: 1px solid var(--line);
    }
    .menubar label {
      font-size: 12px;
      color: var(--text-muted);
      font-weight: 500;
    }
    .menubar select {
      min-width: 240px;
      height: 32px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid var(--line-strong);
      background: var(--surface-2);
      color: var(--text);
      font-size: 12px;
      outline: none;
    }
    .menubar select:focus {
      border-color: var(--primary);
      box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15);
    }
    .menubar .btn-refresh {
      height: 32px;
      padding: 0 12px;
      border-radius: 8px;
      border: 1px solid var(--line-strong);
      background: var(--surface-2);
      color: var(--text);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: all 120ms ease;
    }
    .menubar .btn-refresh:hover {
      border-color: var(--primary);
      background: #eff6ff;
      color: var(--primary);
    }
    .menubar-hint {
      font-size: 11px;
      color: var(--text-muted);
    }

    .main {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      padding: 12px 14px 14px;
    }
    .editor-row {
      flex: 1;
      min-height: 0;
      display: flex;
      gap: 12px;
    }
    .panel {
      flex: 1;
      min-width: 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
    }
    .panel-code textarea {
      background: var(--surface);
      color: var(--text);
    }
    .block-label {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 6px;
      font-size: 12px;
      font-weight: 600;
      color: var(--text);
      letter-spacing: 0.03em;
    }
    .block-label span.sub {
      font-weight: 400;
      color: var(--text-muted);
      font-size: 11px;
    }
    textarea {
      flex: 1;
      min-height: 0;
      width: 100%;
      resize: none;
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid var(--line-strong);
      background: var(--surface);
      color: var(--text);
      font-family: var(--mono);
      font-size: 12px;
      line-height: 1.55;
      outline: none;
      tab-size: 2;
    }
    textarea:focus {
      border-color: var(--primary);
      box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
    }
    #resultEditor {
      background: #0f172a;
      color: #e2e8f0;
      border-color: #334155;
    }
    #resultEditor:focus {
      border-color: #475569;
      box-shadow: 0 0 0 3px rgba(71, 85, 105, 0.35);
    }

    .panel-toolbar {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding-top: 8px;
      flex-wrap: wrap;
    }
    .snippet-bar {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      gap: 8px;
      padding-top: 10px;
      flex-wrap: wrap;
      border-top: 1px dashed var(--line);
      margin-top: 10px;
    }
    .snippet-label {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-muted);
      margin-right: 2px;
    }
    .btn-snippet {
      height: 30px;
      padding: 0 12px;
      font-size: 11px;
    }
    .btn {
      height: 34px;
      padding: 0 16px;
      border-radius: 8px;
      border: 1px solid var(--line-strong);
      background: var(--surface);
      color: var(--text);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: all 120ms ease;
    }
    .btn:hover {
      border-color: #b8c2d4;
      background: #f1f5f9;
    }
    .btn.primary {
      border-color: var(--primary);
      background: var(--primary);
      color: #fff;
    }
    .btn.primary:hover {
      background: var(--primary-hover);
      border-color: var(--primary-hover);
    }
    .btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
    .status-bar {
      flex-shrink: 0;
      padding: 4px 14px 6px;
      border-top: 1px solid var(--line);
      background: var(--surface-2);
    }
    .status {
      display: block;
      font-size: 10px;
      line-height: 1.4;
      color: var(--text-muted);
      font-family: var(--mono);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .status.ok { color: var(--success); }
    .status.err { color: var(--danger); }
  </style>
</head>
<body>
  <div class="shell">
    <header class="titlebar">
      <div class="titlebar-left">
        <span class="titlebar-badge" title="在线调试"></span>
        <span class="titlebar-title">${escapeHtml(title)}</span>
      </div>
      <div class="titlebar-actions">
        <button type="button" class="win-btn" id="btnMin" title="最小化">&#8722;</button>
        <button type="button" class="win-btn" id="btnMax" title="最大化">&#9633;</button>
        <button type="button" class="win-btn close" id="btnClose" title="关闭">&#10005;</button>
      </div>
    </header>

    <nav class="menubar">
      <label for="targetSelect">appMap会话</label>
      <select id="targetSelect">
        ${targetSelectHtml}
      </select>
      <button type="button" class="btn-refresh" id="btnRefreshTargets" title="刷新 app.viewsMap 列表">刷新</button>
      <button type="button" class="btn-refresh" id="btnGetSession" title="获取选中会话详情">获取会话</button>
      <button type="button" class="btn-refresh" id="btnHideSession" title="隐藏选中会话">隐藏会话</button>
      <button type="button" class="btn-refresh" id="btnShowSession" title="显示选中会话">显示会话</button>
      <button type="button" class="btn-refresh" id="btnRefreshSession" title="重建并刷新选中会话">刷新会话</button>
      <button type="button" class="btn-refresh" id="btnDestroySession" title="销毁选中会话 WebView">销毁会话</button>
      <button type="button" class="btn-refresh" id="btnOpenDevTools" title="打开选中会话 WebContentsView 的 DevTools">打开调试</button>
      <button type="button" class="btn-refresh" id="btnInspectContentView" title="查看 mainWin.contentView 及其子 View 属性">MainWindow</button>
    </nav>

    <main class="main">
      <div class="editor-row">
        <section class="panel panel-code">
          <div class="block-label">JS脚本(WebView内运行) <span class="sub">支持IIFE或表达式 · 支持Ctrl+Enter执行</span></div>
          <textarea id="jsCodeEditor" spellcheck="false" placeholder="(() => {&#10;  return { href: location.href };&#10;})()">${escapeHtml(initialScript)}</textarea>
          <div class="panel-toolbar">
            <button type="button" class="btn primary" id="btnRun">执行</button>
            <button type="button" class="btn" id="btnClearCode">清空代码</button>
          </div>
        </section>

        <section class="panel panel-result">
          <div class="block-label">操作结果 <span class="sub" id="resultMeta"></span></div>
          <textarea id="resultEditor" readonly spellcheck="false" placeholder="执行结果将显示在这里…"></textarea>
          <div class="panel-toolbar">
            <button type="button" class="btn" id="btnClearResult">清空结果</button>
            <button type="button" class="btn" id="btnCopyResult">复制结果</button>
          </div>
        </section>
      </div>

      <div class="snippet-bar">
        <span class="snippet-label">快捷代码</span>
        <button type="button" class="btn btn-snippet" id="btnSnippetSwitchSession" title="填入切换平台/会话脚本">切换会话</button>
        <button type="button" class="btn btn-snippet" id="btnSnippetGetFrontendSelection" title="填入获取前端选中位置脚本">获取前端位置</button>
        <button type="button" class="btn btn-snippet" id="btnListViewsMap" title="在结果框输出 viewsMap：platform、cardName、cardId、是否可见">查看viewsMap</button>
        <button type="button" class="btn btn-snippet" id="btnListMainWindowViews" title="在结果框输出挂到 mainWin.contentView 的子 View 常用属性">主窗口View</button>
        <button type="button" class="btn btn-snippet" id="btnInspectCurrentPerformance" title="查看当前选中会话的性能快照与风险分析">此性能</button>
        <button type="button" class="btn btn-snippet" id="btnInspectAllPerformance" title="查看所有会话的性能快照并分析最高风险项">所有性能</button>
        </div>

    </main>

    <footer class="status-bar">
      <span class="status" id="statusText">就绪</span>
    </footer>
  </div>
  <script>
    const go = (action) => { window.location.href = 'dialog-debug://' + action; };

    const jsCodeEditor = document.getElementById('jsCodeEditor');
    const resultEditor = document.getElementById('resultEditor');
    const statusText = document.getElementById('statusText');
    const resultMeta = document.getElementById('resultMeta');
    const btnRun = document.getElementById('btnRun');

    const formatStatusLine = (action) => {
      const d = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const time = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
      return time + ' ' + String(action || '').trim();
    };

    const setStatus = (action, type) => {
      statusText.textContent = formatStatusLine(action);
      statusText.className = 'status' + (type ? ' ' + type : '');
      statusText.title = String(action || '').trim();
    };

    window.__setDebugStatus = (action, type) => setStatus(action, type || '');

    const setRunning = (running) => {
      btnRun.disabled = running;
      btnRun.textContent = running ? '执行中…' : '执行';
    };

    document.getElementById('btnMin').addEventListener('click', () => go('minimize'));
    document.getElementById('btnMax').addEventListener('click', () => go('maximize'));
    document.getElementById('btnClose').addEventListener('click', () => go('close'));
    document.getElementById('btnRun').addEventListener('click', () => go('execute'));
    document.getElementById('btnRefreshTargets').addEventListener('click', () => go('refresh-targets'));
    document.getElementById('btnGetSession').addEventListener('click', () => go('get-session'));
    document.getElementById('btnHideSession').addEventListener('click', () => go('hide-session'));
    document.getElementById('btnShowSession').addEventListener('click', () => go('show-session'));
    document.getElementById('btnRefreshSession').addEventListener('click', () => go('refresh-session'));
    document.getElementById('btnDestroySession').addEventListener('click', () => go('destroy-session'));
    document.getElementById('btnOpenDevTools').addEventListener('click', () => go('open-devtools'));
    document.getElementById('btnInspectContentView').addEventListener('click', () => go('inspect-content-view'));
    document.getElementById('btnInspectCurrentPerformance').addEventListener('click', () => go('inspect-current-performance'));
    document.getElementById('btnInspectAllPerformance').addEventListener('click', () => go('inspect-all-performance'));
    document.getElementById('btnClearCode').addEventListener('click', () => {
      jsCodeEditor.value = '';
      jsCodeEditor.focus();
      setStatus('清空代码');
    });
    const SNIPPET_HINTS = {
      btnSnippetSwitchSession: '【切换会话】提示：需要cardId；【切换会话】提示：直接执行',
      btnSnippetGetFrontendSelection: '【获取前端位置】读取主窗口选中 platform/cardId；填入脚本后执行',
      btnListViewsMap: '【查看viewsMap】，提示：【查看viewsMap】viewsMap 里所有会话（含未挂到主窗口、仅后台预热的）',
      btnListMainWindowViews: '【主窗口View】 提示： 【主窗口View】只列已 addChildView 到主窗口的 View；MainWindow是当前界面。',
      btnInspectCurrentPerformance: '【此性能】输出当前选中会话的 CPU、内存、资源占用和风险分析',
      btnInspectAllPerformance: '【所有性能】输出所有会话性能参数，并给出最高风险会话',
    };
    const showSnippetHint = (key) => {
      const text = SNIPPET_HINTS[key] || '';
      if (!text) return;
      setStatus(text);
    };
    document.getElementById('btnSnippetSwitchSession').addEventListener('click', () => {
      showSnippetHint('btnSnippetSwitchSession');
      const cardId = 'Sot4LjRYuWu13ztNHkt2_';//document.getElementById('targetSelect')?.value || 
      jsCodeEditor.value = [
        '(async () => {',
        '  const res = await window.electronAPI?.ipcRenderer?.invoke(',
        "    'controller.window.setFrontendSelection',",
        '    {',
        "      platform: 'whatsApp',",
        '      cardId: ' + JSON.stringify(cardId) + ',',
        '    }',
        '  );',
        '  //【输出】返回结果',
        '  return {',
        '    ok: res,',
        '  };',
        '})()',
      ].join('\\n');
      jsCodeEditor.focus();
    });
    document.getElementById('btnSnippetGetFrontendSelection').addEventListener('click', () => {
      showSnippetHint('btnSnippetGetFrontendSelection');
      jsCodeEditor.value = [
        '(async () => {',
        '  const frontendSelectionRes = await window.electronAPI?.getFrontendSelection?.();',
        "  const frontendSelection = frontendSelectionRes?.data || { platform: '', cardId: '' };",
        "  console.log('打印frontendSelection', frontendSelection);",
        '  //【输出】返回结果',
        '  return {',
        '    ok: frontendSelectionRes,',
        '  };',
        '})()',
      ].join('\\n');
      jsCodeEditor.focus();
    });
    document.getElementById('btnListViewsMap').addEventListener('click', () => {
      showSnippetHint('btnListViewsMap');
      go('list-views-map');
    });
    document.getElementById('btnListMainWindowViews').addEventListener('click', () => {
      showSnippetHint('btnListMainWindowViews');
      go('list-main-window-views');
    });
    document.getElementById('btnClearResult').addEventListener('click', () => {
      resultEditor.value = '';
      resultMeta.textContent = '';
      setStatus('清空结果');
    });
    document.getElementById('btnCopyResult').addEventListener('click', async () => {
      const t = resultEditor.value || '';
      if (!t) {
        setStatus('复制结果（无内容）', 'err');
        return;
      }
      try {
        await navigator.clipboard.writeText(t);
        setStatus('复制结果', 'ok');
      } catch (_) {
        resultEditor.select();
        document.execCommand('copy');
        setStatus('复制结果', 'ok');
      }
    });

    setStatus('就绪');

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') go('close');
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        go('execute');
      }
    });

    window.__setDebugResult = (text, meta, ok, statusAction) => {
      resultEditor.value = text || '';
      resultMeta.textContent = meta || '';
      if (statusAction != null) {
        const action = statusAction || (ok ? '操作成功' : '操作失败');
        setStatus(action, ok ? 'ok' : 'err');
      }
      setRunning(false);
    };
    window.__setDebugRunning = (statusAction) => {
      setRunning(true);
      setStatus(statusAction || '正在执行脚本');
    };
  </script>
</body>
</html>`;
}

function formatResultPayload(res) {
  if (res == null) return '';
  if (typeof res === 'string') return res;
  try {
    return JSON.stringify(res, null, 2);
  } catch (_) {
    return String(res);
  }
}

async function readDialogFields(dialogWin) {
  const code = await dialogWin.webContents.executeJavaScript(
    `document.getElementById('jsCodeEditor')?.value ?? ''`,
    true,
  );
  const target = await dialogWin.webContents.executeJavaScript(
    `document.getElementById('targetSelect')?.value ?? ''`,
    true,
  );
  return { code: String(code || ''), target: String(target || '').trim() };
}

async function writeDialogStatus(dialogWin, action, type = '') {
  if (!dialogWin || dialogWin.isDestroyed()) return;
  const actionLit = JSON.stringify(String(action || ''));
  const typeLit = JSON.stringify(String(type || ''));
  await dialogWin.webContents.executeJavaScript(
    `window.__setDebugStatus && window.__setDebugStatus(${actionLit}, ${typeLit})`,
    true,
  );
}

async function writeDialogResult(dialogWin, text, meta, ok, statusAction) {
  const payload = JSON.stringify(text ?? '');
  const metaStr = JSON.stringify(meta ?? '');
  const statusLit = statusAction == null
    ? 'null'
    : JSON.stringify(String(statusAction || meta || (ok ? '操作成功' : '操作失败')));
  await dialogWin.webContents.executeJavaScript(
    `window.__setDebugResult(${payload}, ${metaStr}, ${ok ? 'true' : 'false'}, ${statusLit})`,
    true,
  );
}

async function readSelectedTarget(dialogWin) {
  if (!dialogWin || dialogWin.isDestroyed()) return { cardId: '', label: '' };
  const raw = await dialogWin.webContents.executeJavaScript(
    `(() => {
      const sel = document.getElementById('targetSelect');
      if (!sel) return { cardId: '', label: '' };
      const opt = sel.options[sel.selectedIndex];
      return {
        cardId: String(sel.value || '').trim(),
        label: String(opt?.textContent || '').trim(),
      };
    })()`,
    true,
  );
  return {
    cardId: String(raw?.cardId || '').trim(),
    label: String(raw?.label || '').trim(),
  };
}

function formatActionResult(label, cardId, ok, message, extra = '') {
  const lines = [
    `【选项】${label || cardId || '(未选择)'}`,
    `【cardId】${cardId || '(空)'}`,
    `【结果】${ok ? '成功' : '失败'} - ${message}`,
  ];
  if (extra) lines.push(`【详情】\n${extra}`);
  return lines.join('\n');
}

function safeRead(getter, fallback = null) {
  try {
    return getter();
  } catch (error) {
    return fallback ?? { error: error.message || String(error) };
  }
}

function resolveCardIdByView(view) {
  if (!view || !app.viewsMap) return null;
  for (const [cardId, mappedView] of app.viewsMap) {
    if (mappedView === view) return cardId;
  }
  return null;
}

function collectChildViewSnapshot(view, index) {
  const cardId = resolveCardIdByView(view);
  const info = {
    index,
    type: view?.constructor?.name || 'View',
    cardId,
    inViewsMap: !!cardId,
    bounds: safeRead(() => (typeof view?.getBounds === 'function' ? view.getBounds() : null)),
    visible: safeRead(() => (typeof view?.getVisible === 'function' ? view.getVisible() : null)),
    hasWaveOverlay: !!view?.__chat365_isGlobalLoadingWave,
  };

  const wc = view?.webContents;
  if (wc) {
    const destroyed = wc.isDestroyed();
    info.webContents = {
      id: destroyed ? null : wc.id,
      destroyed,
      url: destroyed ? '' : safeRead(() => wc.getURL?.() || '', ''),
      title: destroyed ? '' : safeRead(() => wc.getTitle?.() || '', ''),
      osProcessId: destroyed ? null : safeRead(() => (typeof wc.getOSProcessId === 'function' ? wc.getOSProcessId() : null)),
      isActiveView: !destroyed && app.__chat365_activeViewId === wc.id,
    };
  }

  if (!cardId && view?.__chat365_isGlobalLoadingWave) {
    try {
      const { loadingWave_getOwnerCardId } = require('../../service/window-support/ui-overlay-loading-wave');
      const ownerCardId = loadingWave_getOwnerCardId();
      if (ownerCardId) {
        info.overlayForCardId = ownerCardId;
        info.isLoadingWaveOverlay = true;
      }
    } catch (_) {}
  }

  return info;
}

/** mainWin.contentView 已挂载的子 View 常用属性 */
async function collectMainWindowAttachedViews() {
  const mainWin = resolveMainWindow();
  if (!mainWin || mainWin.isDestroyed()) {
    return { status: false, message: '主窗口不存在或已销毁', data: null };
  }

  const contentView = mainWin.contentView;
  if (!contentView) {
    return { status: false, message: 'mainWin.contentView 不存在', data: null };
  }

  const cardById = new Map();
  try {
    const rows = await app.sdb.select('cards', {});
    for (const row of rows || []) {
      if (row?.card_id) cardById.set(String(row.card_id), row);
    }
  } catch (_) {}

  const children = Array.isArray(contentView.children) ? contentView.children : [];
  const activeViewId = app.__chat365_activeViewId ?? null;
  const items = children.map((view, idx) => {
    const mappedCardId = resolveCardIdByView(view);
    const cardId = String(mappedCardId || view?.__chat365_cardId || '').trim();
    const card = cardId ? cardById.get(cardId) : null;
    const wc = view?.webContents;
    const destroyed = !wc || wc.isDestroyed();
    const webContentsId = destroyed ? null : wc.id;

    let viewRole = 'other';
    if (view?.__chat365_isGlobalLoadingWave) viewRole = 'loadingWave';
    else if (cardId) viewRole = 'session';

    const item = {
      index: idx + 1,
      viewRole,
      type: view?.constructor?.name || 'View',
      cardId,
      platform: String(card?.platform || view?.__chat365_platform || '').trim(),
      cardName: String(card?.card_name || '').trim(),
      platformUrl: String(view?.__chat365_platform_url || card?.platform_url || '').trim(),
      visible: resolveViewStatusTag(view),
      bounds: safeRead(() => (typeof view?.getBounds === 'function' ? view.getBounds() : null)),
      webContentsId,
      isActiveView: webContentsId != null && activeViewId === webContentsId,
      inViewsMap: !!mappedCardId,
      url: destroyed ? '' : safeRead(() => wc.getURL?.() || '', ''),
      title: destroyed ? '' : safeRead(() => wc.getTitle?.() || '', ''),
      destroyed,
    };

    if (view?.__chat365_isGlobalLoadingWave) {
      try {
        const { loadingWave_getOwnerCardId } = require('../../service/window-support/ui-overlay-loading-wave');
        const ownerCardId = loadingWave_getOwnerCardId();
        if (ownerCardId) item.overlayForCardId = ownerCardId;
      } catch (_) {}
    }

    return item;
  });

  return {
    status: true,
    message: 'ok',
    data: {
      count: items.length,
      activeViewId,
      allowSessionViewDisplay: app.allowSessionViewDisplay !== false,
      contentViewBounds: safeRead(() => (typeof contentView.getBounds === 'function' ? contentView.getBounds() : null)),
      items,
    },
  };
}

async function runListMainWindowViews(dialogWin) {
  const result = await collectMainWindowAttachedViews();
  if (!result.status) {
    await writeDialogResult(dialogWin, result.message || '读取失败', '主窗口 View', false, null);
    return;
  }
  const text = formatResultPayload(result.data);
  await writeDialogResult(
    dialogWin,
    text,
    `contentView 子 View · ${result.data?.count ?? 0} 项`,
    true,
    null,
  );
}

async function collectContentViewInfo() {
  const mainWin = resolveMainWindow();
  if (!mainWin || mainWin.isDestroyed()) {
    return { status: false, message: '主窗口不存在或已销毁', data: null };
  }

  const contentView = mainWin.contentView;
  if (!contentView) {
    return { status: false, message: 'mainWin.contentView 不存在', data: null };
  }

  const children = Array.isArray(contentView.children) ? contentView.children : [];
  const childSnapshots = children.map((child, idx) => collectChildViewSnapshot(child, idx + 1));
  const childWebContentsIds = new Set(
    childSnapshots
      .map((item) => item.webContents?.id)
      .filter((id) => id != null),
  );

  const viewsMapEntries = [];
  for (const [cardId, view] of app.viewsMap || []) {
    const wcId = view?.webContents?.isDestroyed() ? null : view?.webContents?.id;
    viewsMapEntries.push({
      cardId,
      webContentsId: wcId,
      inContentViewChildren: wcId != null && childWebContentsIds.has(wcId),
      visible: readViewVisible(view),
      destroyed: !view || view.webContents?.isDestroyed(),
    });
  }

  const data = {
    timestamp: new Date().toISOString(),
    mainWindow: {
      id: mainWin.id,
      title: safeRead(() => mainWin.getTitle(), ''),
      bounds: safeRead(() => mainWin.getBounds()),
      contentBounds: safeRead(() => mainWin.getContentBounds()),
      contentSize: safeRead(() => mainWin.getContentSize()),
      isVisible: safeRead(() => mainWin.isVisible()),
      isFocused: safeRead(() => mainWin.isFocused()),
      isMaximized: safeRead(() => mainWin.isMaximized()),
      isMinimized: safeRead(() => mainWin.isMinimized()),
    },
    contentView: {
      type: contentView.constructor?.name || 'View',
      bounds: safeRead(() => (typeof contentView.getBounds === 'function' ? contentView.getBounds() : null)),
      visible: safeRead(() => (typeof contentView.getVisible === 'function' ? contentView.getVisible() : null)),
      childrenCount: children.length,
      childViewPropertyNames: ['bounds', 'visible', 'webContents', 'type', 'cardId', 'inViewsMap'],
    },
    runtime: {
      activeViewId: app.__chat365_activeViewId ?? null,
      viewsMapSize: app.viewsMap?.size ?? 0,
      allowSessionViewDisplay: app.allowSessionViewDisplay !== false,
    },
    children: childSnapshots,
    viewsMapEntries,
  };

  return { status: true, message: 'ok', data };
}

async function runInspectContentView(dialogWin) {
  const result = await collectContentViewInfo();
  const text = formatResultPayload(result.data || { message: result.message });
  await writeDialogResult(
    dialogWin,
    text,
    result.status ? 'mainWin.contentView 快照' : 'contentView 读取失败',
    !!result.status,
    '查看 contentView',
  );
}

async function collectSessionDetailInfo(cardId) {
  const card = await app.sdb.selectOne('cards', { card_id: cardId });
  const view = app.viewsMap?.get(cardId);
  const activeViewId = app.__chat365_activeViewId ?? null;

  const info = {
    cardId,
    timestamp: new Date().toISOString(),
    global: {
      viewsMapSize: app.viewsMap?.size ?? 0,
      activeViewId,
      allowSessionViewDisplay: app.allowSessionViewDisplay !== false,
      selectSessionToken: app.selectSessionToken ?? null,
    },
    card: card || null,
    webView: { exists: false, destroyed: true },
    memory: null,
    resourceUsage: null,
  };

  if (!view) return info;

  if (view.webContents?.isDestroyed()) {
    info.webView = { exists: true, destroyed: true };
    return info;
  }

  const wc = view.webContents;
  let bounds = null;
  try {
    bounds = typeof view.getBounds === 'function' ? view.getBounds() : null;
  } catch (_) {}

  const osProcessId = typeof wc.getOSProcessId === 'function' ? wc.getOSProcessId() : null;
  const appMetrics = typeof app.getAppMetrics === 'function' ? app.getAppMetrics() : [];
  const processMetric = osProcessId != null
    ? appMetrics.find((m) => m.pid === osProcessId)
    : null;

  info.webView = {
    exists: true,
    destroyed: false,
    webContentsId: wc.id,
    osProcessId,
    url: wc.getURL?.() || '',
    title: wc.getTitle?.() || '',
    visible: readViewVisible(view),
    isActiveView: activeViewId === wc.id,
    isLoading: wc.isLoading?.() ?? null,
    isWaitingForResponse: wc.isWaitingForResponse?.() ?? null,
    canGoBack: wc.canGoBack?.() ?? null,
    canGoForward: wc.canGoForward?.() ?? null,
    partition: `persist:${cardId}`,
    bounds,
    appMetrics: processMetric || null,
  };

  try {
    if (typeof wc.getProcessMemoryInfo === 'function') {
      info.memory = await wc.getProcessMemoryInfo();
    }
  } catch (error) {
    info.memory = { error: error.message || String(error) };
  }

  try {
    if (typeof wc.getResourceUsage === 'function') {
      info.resourceUsage = wc.getResourceUsage();
    }
  } catch (error) {
    info.resourceUsage = { error: error.message || String(error) };
  }

  return info;
}

function roundMetric(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const base = Math.pow(10, digits);
  return Math.round(n * base) / base;
}

function normalizeMetricMb(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  if (n > 1024 * 1024 * 16) return roundMetric(n / 1024 / 1024, 1);
  return roundMetric(n / 1024, 1);
}

function readCpuPercentFromMetric(metric) {
  const candidates = [
    metric?.cpu?.percentCPUUsage,
    metric?.percentCPUUsage,
    metric?.cpuPercent,
  ];
  for (const item of candidates) {
    const n = Number(item);
    if (Number.isFinite(n)) return roundMetric(n, 1);
  }
  return null;
}

function describeMemoryAbnormal(workingSetMb, privateBytesMb) {
  const current = workingSetMb ?? null;
  const exclusive = privateBytesMb ?? null;
  if (current != null && current >= 1200) return '是，高风险';
  if (current != null && current >= 700) return '是，较高';
  if (exclusive != null && exclusive >= 600) return '是，较高';
  if (current != null && current >= 400) return '有压力';
  return '否';
}

function describeCpuAbnormal(cpuPercent, detail) {
  if (cpuPercent == null) return '未知';
  const waiting = !!(detail?.webView?.isLoading && detail?.webView?.isWaitingForResponse);
  if (cpuPercent >= 80) return waiting ? '是，高风险，疑似加载卡顿' : '是，高风险';
  if (cpuPercent >= 40) return waiting ? '是，较高，疑似加载卡顿' : '是，较高';
  if (cpuPercent >= 20) return waiting ? '有压力，且在等待响应' : '有压力';
  return waiting ? '否，但当前在等待响应' : '否';
}

function sumFiniteNumbers(values) {
  return values.reduce((acc, item) => {
    const n = Number(item);
    return Number.isFinite(n) ? acc + n : acc;
  }, 0);
}

function summarizeSessionPerformance(detail) {
  const metric = detail?.webView?.appMetrics || null;
  const memory = detail?.memory || null;
  const resourceUsage = detail?.resourceUsage || null;
  const workingSetMb = normalizeMetricMb(metric?.memory?.workingSetSize);
  const peakWorkingSetMb = normalizeMetricMb(metric?.memory?.peakWorkingSetSize);
  const privateBytesMb = normalizeMetricMb(metric?.memory?.privateBytes);
  const sharedBytesMb = normalizeMetricMb(metric?.memory?.sharedBytes);
  const memoryPrivateMb = normalizeMetricMb(memory?.private);
  const memorySharedMb = normalizeMetricMb(memory?.shared);
  const memoryResidentMb = normalizeMetricMb(memory?.residentSet);
  const cpuPercent = readCpuPercentFromMetric(metric);

  const riskReasons = [];
  let riskScore = 0;
  if (!detail?.webView?.exists) {
    riskScore += 100;
    riskReasons.push('会话未创建');
  } else if (detail?.webView?.destroyed) {
    riskScore += 100;
    riskReasons.push('WebContents 已销毁');
  }
  if (cpuPercent != null) {
    if (cpuPercent >= 80) {
      riskScore += 90;
      riskReasons.push(`CPU 偏高 ${cpuPercent}%`);
    } else if (cpuPercent >= 40) {
      riskScore += 55;
      riskReasons.push(`CPU 较高 ${cpuPercent}%`);
    } else if (cpuPercent >= 20) {
      riskScore += 25;
      riskReasons.push(`CPU 有压力 ${cpuPercent}%`);
    }
  }
  const primaryMemoryMb = workingSetMb ?? memoryResidentMb ?? privateBytesMb ?? memoryPrivateMb;
  if (primaryMemoryMb != null) {
    if (primaryMemoryMb >= 1200) {
      riskScore += 85;
      riskReasons.push(`内存占用很高 ${primaryMemoryMb} MB`);
    } else if (primaryMemoryMb >= 700) {
      riskScore += 55;
      riskReasons.push(`内存占用较高 ${primaryMemoryMb} MB`);
    } else if (primaryMemoryMb >= 400) {
      riskScore += 25;
      riskReasons.push(`内存占用偏高 ${primaryMemoryMb} MB`);
    }
  }
  if (detail?.webView?.visible === false && cpuPercent != null && cpuPercent >= 20) {
    riskScore += 20;
    riskReasons.push('后台会话仍有明显 CPU 占用');
  }
  if (detail?.webView?.isLoading && detail?.webView?.isWaitingForResponse) {
    riskScore += 20;
    riskReasons.push('正在等待网络响应');
  }

  let riskLevel = '正常';
  let riskSummary = '当前未见明显卡顿风险';
  if (riskScore >= 120) {
    riskLevel = '高风险';
    riskSummary = '疑似高负载或异常，容易卡顿';
  } else if (riskScore >= 70) {
    riskLevel = '中风险';
    riskSummary = '负载偏高，建议重点关注';
  } else if (riskScore >= 25) {
    riskLevel = '关注';
    riskSummary = '有一定压力，暂未达到高风险';
  }

  const blinkUsage = resourceUsage && typeof resourceUsage === 'object'
    ? Object.keys(resourceUsage).reduce((acc, key) => {
        const n = Number(resourceUsage[key]);
        if (Number.isFinite(n)) acc[key] = n;
        return acc;
      }, {})
    : null;

  return {
    cardId: detail?.cardId || '',
    cardName: String(detail?.card?.card_name || '').trim() || String(detail?.cardId || ''),
    platform: String(detail?.card?.platform || '').trim() || '未知平台',
    pid: detail?.webView?.osProcessId ?? null,
    webContentsId: detail?.webView?.webContentsId ?? null,
    url: detail?.webView?.url || '',
    title: detail?.webView?.title || '',
    visible: detail?.webView?.visible ?? null,
    isActiveView: !!detail?.webView?.isActiveView,
    isLoading: detail?.webView?.isLoading ?? null,
    isWaitingForResponse: detail?.webView?.isWaitingForResponse ?? null,
    cpuPercent,
    cpuNote: {
      当前CPU: cpuPercent != null ? `${cpuPercent}%` : '-',
      是否异常: describeCpuAbnormal(cpuPercent, detail),
      是否疑似卡顿: riskScore >= 120 ? '是' : (riskScore >= 70 ? '有风险' : '否'),
    },
    memoryMb: {
      workingSetMb,
      peakWorkingSetMb,
      privateBytesMb,
      sharedBytesMb,
      processPrivateMb: memoryPrivateMb,
      processSharedMb: memorySharedMb,
      residentSetMb: memoryResidentMb,
    },
    memoryNote: {
      当前内存: workingSetMb != null ? `${workingSetMb} MB` : '-',
      历史峰值: peakWorkingSetMb != null ? `${peakWorkingSetMb} MB` : '-',
      独占内存: privateBytesMb != null ? `${privateBytesMb} MB` : '-',
      是否异常: describeMemoryAbnormal(workingSetMb, privateBytesMb),
    },
    resourceUsage: blinkUsage,
    risk: {
      score: riskScore,
      level: riskLevel,
      summary: riskSummary,
      reasons: riskReasons,
    },
    raw: {
      appMetrics: metric,
      processMemoryInfo: memory,
      resourceUsage,
    },
  };
}

async function collectCurrentSessionPerformance(dialogWin) {
  const { cardId, label } = await readSelectedTarget(dialogWin);
  if (!cardId) {
    return { status: false, message: '请先选择会话', meta: label || '此性能', data: null };
  }
  const detail = await collectSessionDetailInfo(cardId);
  const summary = summarizeSessionPerformance(detail);
  return {
    status: true,
    message: 'ok',
    meta: `${label || cardId} · 此性能`,
    data: {
      timestamp: new Date().toISOString(),
      selected: {
        label: label || cardId,
        cardId,
      },
      summary,
    },
  };
}

async function collectAllSessionsPerformance() {
  const entries = Array.from(app.viewsMap?.keys?.() || []).map((cardId) => String(cardId || '').trim()).filter(Boolean);
  const details = await Promise.all(entries.map((cardId) => collectSessionDetailInfo(cardId)));
  const sessions = details.map((detail) => summarizeSessionPerformance(detail));
  const totalSessionsMemoryMb = roundMetric(sumFiniteNumbers(
    sessions.map((item) => item?.memoryMb?.workingSetMb ?? item?.memoryMb?.residentSetMb ?? item?.memoryMb?.privateBytesMb)
  ), 1);
  const systemTotalMemoryMb = roundMetric(os.totalmem() / 1024 / 1024, 1);
  const sessionsMemoryPercent = systemTotalMemoryMb > 0
    ? roundMetric((totalSessionsMemoryMb / systemTotalMemoryMb) * 100, 1)
    : null;
  sessions.sort((a, b) => {
    const diff = Number(b?.risk?.score || 0) - Number(a?.risk?.score || 0);
    if (diff !== 0) return diff;
    return String(a.cardName || a.cardId).localeCompare(String(b.cardName || b.cardId), 'zh-CN');
  });
  const topRisk = sessions[0] || null;
  return {
    status: true,
    message: 'ok',
    data: {
      timestamp: new Date().toISOString(),
      sessionsCount: sessions.length,
      memoryOverview: {
        系统总内存: systemTotalMemoryMb != null ? `${systemTotalMemoryMb} MB` : '-',
        会话总占用内存: totalSessionsMemoryMb != null ? `${totalSessionsMemoryMb} MB` : '-',
        占比: sessionsMemoryPercent != null ? `${sessionsMemoryPercent}%` : '-',
      },
      topRisk: topRisk
        ? {
            cardId: topRisk.cardId,
            cardName: topRisk.cardName,
            platform: topRisk.platform,
            pid: topRisk.pid,
            cpuPercent: topRisk.cpuPercent,
            workingSetMb: topRisk.memoryMb?.workingSetMb ?? null,
            risk: topRisk.risk,
          }
        : null,
      overallConclusion: topRisk
        ? `最高风险会话：${topRisk.platform}/${topRisk.cardName}，评级=${topRisk.risk.level}，原因=${topRisk.risk.reasons.join('；') || '无明显异常'}`
        : '当前无可分析会话',
      sessions,
    },
  };
}

async function runInspectCurrentPerformance(dialogWin) {
  const result = await collectCurrentSessionPerformance(dialogWin);
  if (!result.status) {
    await writeDialogResult(dialogWin, result.message || '读取失败', result.meta || '此性能', false, '此性能');
    return;
  }
  await writeDialogResult(
    dialogWin,
    formatResultPayload(result.data),
    result.meta || '此性能',
    true,
    '此性能',
  );
}

async function runInspectAllPerformance(dialogWin) {
  const result = await collectAllSessionsPerformance();
  await writeDialogResult(
    dialogWin,
    formatResultPayload(result.data),
    `所有性能 · ${result.data?.sessionsCount ?? 0} 项`,
    true,
    '所有性能',
  );
}

async function runSessionGetInfo(dialogWin) {
  const { cardId, label } = await readSelectedTarget(dialogWin);
  if (!cardId) {
    await writeDialogResult(dialogWin, '请先选择会话', label || '获取会话', false);
    return;
  }
  const detail = await collectSessionDetailInfo(cardId);
  const text = formatResultPayload(detail);
  await writeDialogResult(dialogWin, text, `${label || cardId} · 会话详情`, true, '获取会话');
}

async function runSessionSetVisible(dialogWin, visible) {
  const actionName = visible ? '显示会话' : '隐藏会话';
  const { cardId, label } = await readSelectedTarget(dialogWin);
  if (!cardId) {
    await writeDialogResult(dialogWin, formatActionResult(label, cardId, false, '未选择会话'), actionName, false);
    return;
  }
  const card = await app.sdb.selectOne('cards', { card_id: cardId });
  if (!card) {
    await writeDialogResult(
      dialogWin,
      formatActionResult(label, cardId, false, '数据库中未找到该卡片'),
      actionName,
      false,
    );
    return;
  }
  const view = app.viewsMap?.get(cardId);
  if (!view || view.webContents?.isDestroyed()) {
    await writeDialogResult(
      dialogWin,
      formatActionResult(label, cardId, false, 'WebView 不存在或已销毁'),
      actionName,
      false,
    );
    return;
  }
  try {
    if (visible) {
      if (app.allowSessionViewDisplay === false) {
        view.setVisible(false);
        await refreshDialogTargetSelect(dialogWin, await collectViewsMapTargetOptions(cardId));
        await writeDialogResult(
          dialogWin,
          formatActionResult(label, cardId, true, '当前页面不允许展示会话', `activeViewId=${app.__chat365_activeViewId ?? 'null'}`),
          actionName,
          true,
        );
        return;
      }
      // 一键启动仅 initCard，不会 addChildView；须走 addListener 挂载，不能仅 setVisible(true)
      const viewId = view.webContents.id;
      if (app.__chat365_activeViewId === viewId) {
        try {
          if (typeof view.getVisible !== 'function' || !view.getVisible()) {
            app.__chat365_activeViewId = null;
          }
        } catch (_) {
          app.__chat365_activeViewId = null;
        }
      }
      addListener(view, app, cardId);
      const afterVisible = readViewVisible(view);
      await refreshDialogTargetSelect(dialogWin, await collectViewsMapTargetOptions(cardId));
      await writeDialogResult(
        dialogWin,
        formatActionResult(
          label,
          cardId,
          true,
          '已挂载并显示',
          `activeViewId=${app.__chat365_activeViewId ?? 'null'}\nvisible=${afterVisible}`,
        ),
        actionName,
        true,
      );
      return;
    }
    view.setVisible(false);
    if (app.__chat365_activeViewId === view.webContents.id) {
      app.__chat365_activeViewId = null;
    }
    const afterVisible = readViewVisible(view);
    await refreshDialogTargetSelect(dialogWin, await collectViewsMapTargetOptions(cardId));
    await writeDialogResult(
      dialogWin,
      formatActionResult(label, cardId, true, '已隐藏', `activeViewId=${app.__chat365_activeViewId ?? 'null'}\nvisible=${afterVisible}`),
      actionName,
      true,
    );
  } catch (error) {
    await writeDialogResult(
      dialogWin,
      formatActionResult(label, cardId, false, error.message || String(error)),
      actionName,
      false,
    );
  }
}

async function runSessionRefresh(dialogWin) {
  const { cardId, label } = await readSelectedTarget(dialogWin);
  if (!cardId) {
    await writeDialogResult(dialogWin, formatActionResult(label, cardId, false, '未选择会话'), '刷新会话', false);
    return;
  }
  const card = await app.sdb.selectOne('cards', { card_id: cardId });
  if (!card) {
    await writeDialogResult(
      dialogWin,
      formatActionResult(label, cardId, false, '数据库中未找到该卡片'),
      '刷新会话',
      false,
    );
    return;
  }
  try {
    const res = await getWindowService().refreshCard({
      cardId,
      platform: card.platform,
      accountId: card.account_id,
    });
    await refreshDialogTargetSelect(dialogWin, await collectViewsMapTargetOptions(cardId));
    await writeDialogResult(
      dialogWin,
      formatActionResult(label, cardId, !!res?.status, res?.message || (res?.status ? '刷新完成' : '刷新失败')),
      '刷新会话',
      !!res?.status,
    );
  } catch (error) {
    await writeDialogResult(
      dialogWin,
      formatActionResult(label, cardId, false, error.message || String(error)),
      '刷新会话',
      false,
    );
  }
}

async function runSessionOpenDevTools(dialogWin) {
  const actionName = '打开调试';
  const { cardId, label } = await readSelectedTarget(dialogWin);
  if (!cardId) {
    await writeDialogResult(dialogWin, formatActionResult(label, cardId, false, '未选择会话'), actionName, false);
    return;
  }
  const view = app.viewsMap?.get(cardId);
  if (!view || view.webContents?.isDestroyed()) {
    await writeDialogResult(
      dialogWin,
      formatActionResult(label, cardId, false, 'WebView 不存在或已销毁'),
      actionName,
      false,
    );
    return;
  }
  try {
    view.webContents.openDevTools({ mode: 'detach', activate: true });
    const wcId = view.webContents.id;
    const url = view.webContents.getURL?.() || '';
    await writeDialogResult(
      dialogWin,
      formatActionResult(label, cardId, true, '已打开 DevTools（独立窗口）', `webContentsId=${wcId}\nurl=${url}`),
      actionName,
      true,
    );
  } catch (error) {
    await writeDialogResult(
      dialogWin,
      formatActionResult(label, cardId, false, error.message || String(error)),
      actionName,
      false,
    );
  }
}

async function runSessionDestroy(dialogWin) {
  const { cardId, label } = await readSelectedTarget(dialogWin);
  if (!cardId) {
    await writeDialogResult(dialogWin, formatActionResult(label, cardId, false, '未选择会话'), '销毁会话', false);
    return;
  }
  const existed = app.viewsMap?.has(cardId);
  try {
    destroyView(cardId, { app, Log });
    const stillExists = app.viewsMap?.has(cardId);
    await refreshDialogTargetSelect(dialogWin, await collectViewsMapTargetOptions(''));
    await writeDialogResult(
      dialogWin,
      formatActionResult(
        label,
        cardId,
        existed && !stillExists,
        existed ? (stillExists ? '销毁未完成，viewsMap 仍存在' : '已从 viewsMap 移除并销毁 WebContents') : 'viewsMap 中本不存在该会话',
      ),
      '销毁会话',
      existed && !stillExists,
    );
  } catch (error) {
    await writeDialogResult(
      dialogWin,
      formatActionResult(label, cardId, false, error.message || String(error)),
      '销毁会话',
      false,
    );
  }
}

async function runScriptInContext(code, context) {
  const trimmed = String(code || '').trim();
  if (!trimmed) {
    return { status: false, message: '请输入要执行的 JS 代码' };
  }

  const cardId = String(context?.cardId || '').trim();

  const jsBody =
    trimmed.startsWith('(') || trimmed.startsWith('function') || trimmed.startsWith('async')
      ? trimmed
      : `(() => { ${trimmed} })()`;

  const started = Date.now();
  const runArgs = { code: jsBody };
  if (cardId) runArgs.cardId = cardId;
  const res = await getWindowService().sendToWebViewAndRunJS(runArgs);
  const ms = Date.now() - started;

  if (!res?.status) {
    return {
      status: false,
      message: res?.message || '执行失败',
      meta: `${ms} ms`,
      data: res?.data,
    };
  }

  return {
    status: true,
    message: 'ok',
    meta: `${ms} ms`,
    data: res.data,
  };
}

async function handleDebugAction(action, dialogWin, { Log }) {
  if (action === 'minimize') {
    if (!dialogWin.isDestroyed()) dialogWin.minimize();
    return;
  }
  if (action === 'maximize') {
    if (!dialogWin.isDestroyed()) {
      if (dialogWin.isMaximized()) dialogWin.unmaximize();
      else dialogWin.maximize();
    }
    return;
  }
  if (action === 'close') {
    if (!dialogWin.isDestroyed()) dialogWin.close();
    return;
  }
  if (action === 'refresh-targets') {
    try {
      const current = await dialogWin.webContents.executeJavaScript(
        `document.getElementById('targetSelect')?.value ?? ''`,
        true,
      );
      const targetOptions = await collectViewsMapTargetOptions(
        String(current || '').trim() || debugDialogContext?.cardId || '',
      );
      await refreshDialogTargetSelect(dialogWin, targetOptions);
      await writeDialogStatus(dialogWin, '刷新 app.viewsMap 列表', 'ok');
    } catch (error) {
      Log.error('[showDialogDebug] refresh-targets error:', error);
      try {
        await writeDialogStatus(dialogWin, '刷新 app.viewsMap 列表失败', 'err');
      } catch (_) {}
    }
    return;
  }
  if (action === 'get-session') {
    try {
      await runSessionGetInfo(dialogWin);
    } catch (error) {
      Log.error('[showDialogDebug] get-session error:', error);
      await writeDialogResult(dialogWin, error.message || String(error), '获取会话', false);
    }
    return;
  }
  if (action === 'hide-session') {
    try {
      await runSessionSetVisible(dialogWin, false);
    } catch (error) {
      Log.error('[showDialogDebug] hide-session error:', error);
      await writeDialogResult(dialogWin, error.message || String(error), '隐藏会话', false);
    }
    return;
  }
  if (action === 'show-session') {
    try {
      await runSessionSetVisible(dialogWin, true);
    } catch (error) {
      Log.error('[showDialogDebug] show-session error:', error);
      await writeDialogResult(dialogWin, error.message || String(error), '显示会话', false);
    }
    return;
  }
  if (action === 'refresh-session') {
    try {
      await runSessionRefresh(dialogWin);
    } catch (error) {
      Log.error('[showDialogDebug] refresh-session error:', error);
      await writeDialogResult(dialogWin, error.message || String(error), '刷新会话', false);
    }
    return;
  }
  if (action === 'destroy-session') {
    try {
      await runSessionDestroy(dialogWin);
    } catch (error) {
      Log.error('[showDialogDebug] destroy-session error:', error);
      await writeDialogResult(dialogWin, error.message || String(error), '销毁会话', false);
    }
    return;
  }
  if (action === 'open-devtools') {
    try {
      await runSessionOpenDevTools(dialogWin);
    } catch (error) {
      Log.error('[showDialogDebug] open-devtools error:', error);
      await writeDialogResult(dialogWin, error.message || String(error), '打开调试', false);
    }
    return;
  }
  if (action === 'inspect-content-view') {
    try {
      await runInspectContentView(dialogWin);
    } catch (error) {
      Log.error('[showDialogDebug] inspect-content-view error:', error);
      await writeDialogResult(dialogWin, error.message || String(error), '查看 contentView', false);
    }
    return;
  }
  if (action === 'inspect-current-performance') {
    try {
      await runInspectCurrentPerformance(dialogWin);
    } catch (error) {
      Log.error('[showDialogDebug] inspect-current-performance error:', error);
      await writeDialogResult(dialogWin, error.message || String(error), '此性能', false, '此性能');
    }
    return;
  }
  if (action === 'inspect-all-performance') {
    try {
      await runInspectAllPerformance(dialogWin);
    } catch (error) {
      Log.error('[showDialogDebug] inspect-all-performance error:', error);
      await writeDialogResult(dialogWin, error.message || String(error), '所有性能', false, '所有性能');
    }
    return;
  }
  if (action === 'list-views-map') {
    try {
      await runListViewsMap(dialogWin);
    } catch (error) {
      Log.error('[showDialogDebug] list-views-map error:', error);
      await writeDialogResult(dialogWin, error.message || String(error), '查看 viewsMap', false);
    }
    return;
  }
  if (action === 'list-main-window-views') {
    try {
      await runListMainWindowViews(dialogWin);
    } catch (error) {
      Log.error('[showDialogDebug] list-main-window-views error:', error);
      await writeDialogResult(dialogWin, error.message || String(error), '查看主窗口 View', false);
    }
    return;
  }
  if (action === 'execute') {
    try {
      await dialogWin.webContents.executeJavaScript(
        'window.__setDebugRunning && window.__setDebugRunning("正在执行脚本")',
        true,
      );
      const { code, target } = await readDialogFields(dialogWin);
      const execRes = await runScriptInContext(code, {
        ...debugDialogContext,
        cardId: target || debugDialogContext?.cardId || '',
      });
      const text = execRes.status
        ? formatResultPayload(execRes.data)
        : `${execRes.message || '执行失败'}${execRes.data != null ? '\n\n' + formatResultPayload(execRes.data) : ''}`;
      await writeDialogResult(
        dialogWin,
        text,
        execRes.meta || '',
        !!execRes.status,
        execRes.status ? '执行脚本' : '执行脚本失败',
      );
    } catch (error) {
      Log.error('[showDialogDebug] execute error:', error);
      try {
        await writeDialogResult(dialogWin, error.message || String(error), '', false, '执行脚本失败');
      } catch (_) {}
    }
  }
}

/**
 * 脚本在线调试窗（非模态，可最小化/最大化）
 * @param {object} args
 * @param {string} [args.title]
 * @param {string} [args.initialScript]
 * @param {string} [args.cardId]
 * @param {string} [args.platform]
 * @param {number} [args.widthPercent=60]
 * @param {number} [args.heightPercent=70]
 */
async function showDialogDebug(args = {}, { BrowserWindow, Log, screen }) {
  try {
    const parentWin = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
    if (!parentWin) {
      return { status: false, message: 'no focused window found' };
    }

    const cardId = String(args.cardId || '').trim();
    const {
      title = '脚本调试',
      initialScript = '',
      widthPercent = 60,
      heightPercent = 70,
    } = args;

    const targetOptions = await collectViewsMapTargetOptions(cardId);

    debugDialogContext = {
      cardId,
      platform: String(args.platform || '').trim(),
    };

    if (debugDialogWin && !debugDialogWin.isDestroyed()) {
      focusDebugDialogWindow(debugDialogWin);
      await refreshDialogTargetSelect(debugDialogWin, targetOptions);
      if (initialScript) {
        const scriptLit = JSON.stringify(String(initialScript));
        await debugDialogWin.webContents.executeJavaScript(
          `document.getElementById('jsCodeEditor').value = ${scriptLit}`,
          true,
        );
      }
      return { status: true, message: 'debug dialog focused', reused: true };
    }

    const display = screen?.getDisplayMatching?.(parentWin.getBounds());
    const workArea = display?.workArea || parentWin.getBounds();
    const wp = Math.min(95, Math.max(40, Number(widthPercent) || 60)) / 100;
    const hp = Math.min(95, Math.max(40, Number(heightPercent) || 70)) / 100;
    const width = Math.max(720, Math.floor(workArea.width * wp));
    const height = Math.max(520, Math.floor(workArea.height * hp));
    const x = Math.floor(workArea.x + (workArea.width - width) / 2);
    const y = Math.floor(workArea.y + (workArea.height - height) / 2);

    const html = buildDialogDebugHtml({
      title,
      initialScript: String(initialScript || ''),
      targetOptions,
    });
    const dataUrl = 'data:text/html;charset=utf-8,' + encodeURIComponent(html);

    debugDialogWin = new BrowserWindow({
      modal: false,
      show: false,
      x,
      y,
      width,
      height,
      minWidth: 640,
      minHeight: 480,
      resizable: true,
      minimizable: true,
      maximizable: true,
      fullscreenable: false,
      frame: false,
      titleBarStyle: 'hidden',
      backgroundColor: '#f4f6f9',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });

    return await new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };

      const onNavigate = (e, url) => {
        if (!String(url).startsWith('dialog-debug://')) return;
        e.preventDefault();
        const action = String(url).replace('dialog-debug://', '').split('?')[0];
        handleDebugAction(action, debugDialogWin, { Log }).catch((err) => {
          Log.error('[showDialogDebug] action error:', err);
        });
        if (action === 'close') {
          finish({ status: true, action: 'close' });
        }
      };

      debugDialogWin.webContents.on('will-navigate', onNavigate);
      debugDialogWin.webContents.on('will-redirect', onNavigate);
      debugDialogWin.on('closed', () => {
        debugDialogWin = null;
        debugDialogContext = null;
        if (!settled) finish({ status: true, action: 'closed' });
      });

      debugDialogWin
        .loadURL(dataUrl)
        .then(() => {
          debugDialogWin.show();
          finish({ status: true, action: 'opened' });
        })
        .catch((error) => {
          Log.error('[showDialogDebug] loadURL error:', error);
          if (!debugDialogWin.isDestroyed()) debugDialogWin.close();
          finish({ status: false, message: error.message || 'load debug dialog failed' });
        });
    });
  } catch (error) {
    Log.error('[showDialogDebug] error:', error);
    return { status: false, message: error.message || 'show debug dialog failed' };
  }
}

module.exports = {
  buildDialogDebugHtml,
  collectViewsMapTargetOptions,
  showDialogDebug,
};
