'use strict';

function escapeHtml(val) {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildCustomDialogHtml(options = {}) {
  const {
    title = '提示',
    message = '',
    confirmText = '确定',
    cancelText = '取消',
    showCancel = false,
  } = options;

  return `<!doctype html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      --bg: #ffffff;
      --line: #eef1f5;
      --line-strong: #d9dee7;
      --text: #111827;
      --text-muted: #374151;
      --primary: #2563eb;
      --primary-hover: #1d4ed8;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: var(--text);
      font-family: "Inter", "Microsoft YaHei", "PingFang SC", Arial, sans-serif;
    }
    .wrap {
      height: 100vh;
      box-sizing: border-box;
      padding: 0;
      display: flex;
      align-items: stretch;
      justify-content: stretch;
    }
    .card {
      flex: 1;
      min-height: 0;
      background: #fff;
      border: none;
      border-radius: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-shadow: none;
    }
    .header {
      padding: 14px 16px;
      border-bottom: 1px solid var(--line);
      font-size: 16px;
      font-weight: 600;
      letter-spacing: 0.2px;
      color: var(--text);
      -webkit-app-region: drag;
      user-select: none;
    }
    .body {
      flex: 1;
      min-height: 0;
      margin: 0;
      padding: 14px 16px;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 13px;
      line-height: 1.6;
      color: var(--text-muted);
      background: #ffffff;
      overflow: auto;
      -webkit-app-region: no-drag;
    }
    .footer {
      border-top: 1px solid var(--line);
      padding: 12px 16px;
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      background: #fff;
      -webkit-app-region: no-drag;
    }
    button {
      min-width: 86px;
      height: 34px;
      border-radius: 9px;
      border: 1px solid var(--line-strong);
      background: #fff;
      color: var(--text);
      cursor: pointer;
      font-size: 13px;
      font-weight: 500;
      transition: all 120ms ease;
    }
    button:hover {
      border-color: #c7ced9;
      background: #f9fafb;
    }
    button.primary {
      border-color: var(--primary);
      background: var(--primary);
      color: #fff;
      box-shadow: none;
    }
    button.primary:hover {
      border-color: var(--primary-hover);
      background: var(--primary-hover);
    }
    button:focus-visible {
      outline: 2px solid rgba(37, 99, 235, 0.35);
      outline-offset: 1px;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="header">${escapeHtml(title)}</div>
      <pre class="body">${escapeHtml(message)}</pre>
      <div class="footer">
        ${showCancel ? `<button id="cancelBtn">${escapeHtml(cancelText)}</button>` : ''}
        <button id="confirmBtn" class="primary">${escapeHtml(confirmText)}</button>
      </div>
    </div>
  </div>
  <script>
    const go = (action) => { window.location.href = 'dialog-action://' + action; };
    const c = document.getElementById('confirmBtn');
    if (c) c.addEventListener('click', () => go('confirm'));
    const x = document.getElementById('cancelBtn');
    if (x) x.addEventListener('click', () => go('cancel'));
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') go('cancel');
      if (e.key === 'Enter') go('confirm');
    });
  </script>
</body>
</html>`;
}

function estimateDialogHeight(message = '', showCancel = false) {
  const text = String(message || '');
  const rawLines = text.split(/\r?\n/);
  let visualLines = 0;
  for (const line of rawLines) {
    const len = line.length || 1;
    // 按 520 宽窗口估算每行约 56 字符可见
    visualLines += Math.max(1, Math.ceil(len / 56));
  }
  const headerHeight = 56;
  const footerHeight = showCancel ? 62 : 58;
  const bodyPadding = 28;
  const lineHeight = 21;
  return headerHeight + footerHeight + bodyPadding + visualLines * lineHeight;
}

async function showCustomDialog(args = {}, { BrowserWindow, Log, screen }) {
  try {
    const parentWin = BrowserWindow.getFocusedWindow();
    if (!parentWin) {
      return { status: false, message: 'no focused window found' };
    }

    const {
      title = '提示',
      message = '',
      confirmText = '确定',
      cancelText = '取消',
      showCancel = false,
      width = 520,
      height = 300,
    } = args;

    const display = screen?.getDisplayMatching?.(parentWin.getBounds());
    const screenHeight =
      display?.workAreaSize?.height ||
      display?.size?.height ||
      parentWin.getBounds().height ||
      900;
    const maxHeight = Math.max(220, Math.floor(screenHeight * 0.8));
    const requestedHeight = Number(height);
    const isAutoHeight = Number.isFinite(requestedHeight) && requestedHeight === 0;
    const finalHeight = isAutoHeight
      ? Math.min(maxHeight, Math.max(220, estimateDialogHeight(message, showCancel)))
      : Math.min(maxHeight, Math.max(220, Number.isFinite(requestedHeight) ? requestedHeight : 300));

    const dialogWin = new BrowserWindow({
      parent: parentWin,
      modal: true,
      show: false,
      width: Math.max(360, Number(width) || 520),
      height: finalHeight,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      frame: false,
      titleBarStyle: 'hidden',
      backgroundColor: '#ffffff',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });

    const html = buildCustomDialogHtml({
      title,
      message,
      confirmText,
      cancelText,
      showCancel,
    });
    const dataUrl = 'data:text/html;charset=utf-8,' + encodeURIComponent(html);

    return await new Promise((resolve) => {
      let settled = false;
      const done = (ok, action) => {
        if (settled) return;
        settled = true;
        if (!dialogWin.isDestroyed()) dialogWin.close();
        resolve({ status: true, data: !!ok, action });
      };

      dialogWin.webContents.on('will-navigate', (e, url) => {
        if (String(url).startsWith('dialog-action://')) {
          e.preventDefault();
          const action = String(url).replace('dialog-action://', '');
          done(action === 'confirm', action === 'confirm' ? 'confirm' : 'cancel');
        }
      });

      dialogWin.on('closed', () => {
        if (!settled) {
          settled = true;
          resolve({ status: true, data: false, action: 'closed' });
        }
      });

      dialogWin.loadURL(dataUrl).then(() => dialogWin.show()).catch((error) => {
        Log.error('showCustomDialog loadURL error:', error);
        if (!settled) {
          settled = true;
          resolve({ status: false, message: error.message || 'load custom dialog failed' });
        }
      });
    });
  } catch (error) {
    Log.error('showCustomDialog error:', error);
    return { status: false, message: error.message || 'show custom dialog failed' };
  }
}

function buildDialogTipHtml(text = '') {
  return `<!doctype html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>消息提示</title>
  <style>
    html, body {
      margin: 0;
      padding: 0;
      background: transparent;
      overflow: hidden;
      font-family: "Inter", "Microsoft YaHei", "PingFang SC", Arial, sans-serif;
    }
    .tip {
      box-sizing: border-box;
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 10px 20px;
      color: #ffffff;
      background: linear-gradient(135deg, rgba(36, 193, 125, 0.96), rgba(20, 167, 104, 0.94));
      border: 1px solid rgba(255, 255, 255, 0.28);
      border-radius: 14px;
      font-size: 14px;
      font-weight: 600;
      line-height: 1.4;
      text-align: center;
      word-break: break-word;
      box-shadow: 0 16px 34px rgba(0, 0, 0, 0.24);
      backdrop-filter: blur(8px);
      user-select: none;
    }
    .content {
      flex: 0 1 auto;
      min-width: 0;
      letter-spacing: 0.2px;
      white-space: normal;
      overflow: hidden;
      text-overflow: clip;
    }
  </style>
</head>
<body>
  <div class="tip">
    <span class="content">${escapeHtml(text)}</span>
  </div>
</body>
</html>`;
}

async function showDialogTip(args = {}, { BrowserWindow, Log, screen }) {
  try {
    const parentWin = BrowserWindow.getFocusedWindow();
    if (!parentWin) {
      return { status: false, message: 'no focused window found' };
    }

    const text = String(args?.text || '').trim() || '操作成功';
    const rawTime = Number(args?.time);
    const timeMs = Number.isFinite(rawTime) ? Math.max(300, Math.min(10000, rawTime)) : 2000;
    const width = Math.max(260, Math.min(520, 180 + text.length * 14));
    const height = 62;

    // 位置以当前软件窗口为基准：未最大化时也能在窗口内居中显示，并略微靠上。
    const parentBounds = parentWin.getBounds();
    const display = screen?.getDisplayMatching?.(parentBounds);
    const workArea = display?.workArea || parentBounds;
    const idealX = Math.round(parentBounds.x + (parentBounds.width - width) / 2);
    const idealY = Math.round(parentBounds.y + Math.max(24, Math.min(88, parentBounds.height * 0.12)));
    const x = Math.max(workArea.x + 8, Math.min(idealX, workArea.x + workArea.width - width - 8));
    const y = Math.max(workArea.y + 8, Math.min(idealY, workArea.y + workArea.height - height - 8));

    const tipWin = new BrowserWindow({
      parent: parentWin,
      modal: false,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      alwaysOnTop: true,
      width,
      height,
      x,
      y,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });

    const html = buildDialogTipHtml(text);
    const dataUrl = 'data:text/html;charset=utf-8,' + encodeURIComponent(html);

    return await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve({ status: true, data: true });
      };

      const closeTimer = setTimeout(() => {
        if (!tipWin.isDestroyed()) {
          tipWin.close();
        } else {
          done();
        }
      }, timeMs);

      tipWin.on('closed', () => {
        clearTimeout(closeTimer);
        done();
      });

      tipWin.loadURL(dataUrl).then(() => {
        if (!tipWin.isDestroyed()) tipWin.showInactive();
      }).catch((error) => {
        clearTimeout(closeTimer);
        Log.error('showDialogTip loadURL error:', error);
        if (!settled) {
          settled = true;
          resolve({ status: false, message: error.message || 'load dialog tip failed' });
        }
      });
    });
  } catch (error) {
    Log.error('showDialogTip error:', error);
    return { status: false, message: error.message || 'show dialog tip failed' };
  }
}

module.exports = {
  buildCustomDialogHtml,
  showCustomDialog,
  showDialogTip,
};

