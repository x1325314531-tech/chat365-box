'use strict';

const { getWindowService } = require('../../lib/runtime');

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

function buildDialogDebugHtml(options = {}) {
  const {
    title = '脚本调试',
    initialScript = '',
    targetLabel = '当前 FaceBook 会话 WebView',
  } = options;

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
      gap: 12px;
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
      gap: 10px;
    }
    .block {
      display: flex;
      flex-direction: column;
      min-height: 0;
      flex: 1;
    }
    .block.half { flex: 1; }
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
      min-height: 120px;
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

    .toolbar {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      padding: 4px 0;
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
    .status {
      font-size: 11px;
      color: var(--text-muted);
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
      <label for="targetSelect">执行目标</label>
      <select id="targetSelect">
        <option value="active-webview" selected>${escapeHtml(targetLabel)}</option>
      </select>
      <span class="menubar-hint">Ctrl+Enter 执行 · 脚本在 WebView 内运行</span>
    </nav>

    <main class="main">
      <section class="block half">
        <div class="block-label">js代码 <span class="sub">支持 IIFE 或表达式</span></div>
        <textarea id="jsCodeEditor" spellcheck="false" placeholder="(() => {&#10;  return { href: location.href };&#10;})()">${escapeHtml(initialScript)}</textarea>
      </section>

      <div class="toolbar">
        <button type="button" class="btn primary" id="btnRun">执行</button>
        <button type="button" class="btn" id="btnClearCode">清空代码</button>
        <button type="button" class="btn" id="btnClearResult">清空结果</button>
        <button type="button" class="btn" id="btnCopyResult">复制结果</button>
        <span class="status" id="statusText">就绪</span>
      </div>

      <section class="block half">
        <div class="block-label">结果 <span class="sub" id="resultMeta"></span></div>
        <textarea id="resultEditor" readonly spellcheck="false" placeholder="执行结果将显示在这里…"></textarea>
      </section>
    </main>
  </div>
  <script>
    const go = (action) => { window.location.href = 'dialog-debug://' + action; };

    const jsCodeEditor = document.getElementById('jsCodeEditor');
    const resultEditor = document.getElementById('resultEditor');
    const statusText = document.getElementById('statusText');
    const resultMeta = document.getElementById('resultMeta');
    const btnRun = document.getElementById('btnRun');

    const setStatus = (text, type) => {
      statusText.textContent = text;
      statusText.className = 'status' + (type ? ' ' + type : '');
    };

    const setRunning = (running) => {
      btnRun.disabled = running;
      btnRun.textContent = running ? '执行中…' : '执行';
    };

    document.getElementById('btnMin').addEventListener('click', () => go('minimize'));
    document.getElementById('btnMax').addEventListener('click', () => go('maximize'));
    document.getElementById('btnClose').addEventListener('click', () => go('close'));
    document.getElementById('btnRun').addEventListener('click', () => go('execute'));
    document.getElementById('btnClearCode').addEventListener('click', () => { jsCodeEditor.value = ''; jsCodeEditor.focus(); });
    document.getElementById('btnClearResult').addEventListener('click', () => { resultEditor.value = ''; resultMeta.textContent = ''; setStatus('就绪'); });
    document.getElementById('btnCopyResult').addEventListener('click', async () => {
      const t = resultEditor.value || '';
      if (!t) return;
      try {
        await navigator.clipboard.writeText(t);
        setStatus('已复制', 'ok');
      } catch (_) {
        resultEditor.select();
        document.execCommand('copy');
        setStatus('已复制', 'ok');
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') go('close');
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        go('execute');
      }
    });

    window.__setDebugResult = (text, meta, ok) => {
      resultEditor.value = text || '';
      resultMeta.textContent = meta || '';
      setStatus(ok ? '执行成功' : '执行失败', ok ? 'ok' : 'err');
      setRunning(false);
    };
    window.__setDebugRunning = () => {
      setRunning(true);
      setStatus('正在执行…');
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
    `document.getElementById('targetSelect')?.value ?? 'active-webview'`,
    true,
  );
  return { code: String(code || ''), target: String(target || 'active-webview') };
}

async function writeDialogResult(dialogWin, text, meta, ok) {
  const payload = JSON.stringify(text ?? '');
  const metaStr = JSON.stringify(meta ?? '');
  await dialogWin.webContents.executeJavaScript(
    `window.__setDebugResult(${payload}, ${metaStr}, ${ok ? 'true' : 'false'})`,
    true,
  );
}

async function runScriptInContext(code, context) {
  const trimmed = String(code || '').trim();
  if (!trimmed) {
    return { status: false, message: '请输入要执行的 JS 代码' };
  }

  const cardId = String(context?.cardId || '').trim();
  if (!cardId) {
    return { status: false, message: '未指定会话 cardId，请从 FaceBook 页打开调试窗口' };
  }

  const jsBody =
    trimmed.startsWith('(') || trimmed.startsWith('function') || trimmed.startsWith('async')
      ? trimmed
      : `(() => { ${trimmed} })()`;

  const started = Date.now();
  const res = await getWindowService().sendToWebViewAndRunJS({
    cardId,
    code: jsBody,
  });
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
  if (action === 'execute') {
    try {
      await dialogWin.webContents.executeJavaScript('window.__setDebugRunning && window.__setDebugRunning()', true);
      const { code } = await readDialogFields(dialogWin);
      const execRes = await runScriptInContext(code, debugDialogContext);
      const text = execRes.status
        ? formatResultPayload(execRes.data)
        : `${execRes.message || '执行失败'}${execRes.data != null ? '\n\n' + formatResultPayload(execRes.data) : ''}`;
      await writeDialogResult(dialogWin, text, execRes.meta || '', !!execRes.status);
    } catch (error) {
      Log.error('[showDialogDebug] execute error:', error);
      try {
        await writeDialogResult(dialogWin, error.message || String(error), '', false);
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

    const {
      title = '脚本调试',
      initialScript = '',
      cardId = '',
      platform = 'FaceBook',
      widthPercent = 60,
      heightPercent = 70,
      targetLabel = '当前 FaceBook 会话 WebView',
    } = args;

    debugDialogContext = {
      cardId: String(cardId || '').trim(),
      platform: String(platform || 'FaceBook').trim(),
    };

    if (debugDialogWin && !debugDialogWin.isDestroyed()) {
      focusDebugDialogWindow(debugDialogWin);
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
      targetLabel,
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
  showDialogDebug,
};
