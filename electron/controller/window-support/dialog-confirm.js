'use strict';

function escapeHtml(val) {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function estimateConfirmDialogHeight(message = '') {
  const text = String(message || '');
  const rawLines = text.split(/\r?\n/);
  let visualLines = 0;
  for (const line of rawLines) {
    const len = line.length || 1;
    visualLines += Math.max(1, Math.ceil(len / 36));
  }
  return Math.max(170, 118 + visualLines * 18);
}

function buildConfirmDialogHtml(options = {}) {
  const {
    title = '确认操作',
    message = '',
    confirmText = '确定',
    cancelText = '取消',
  } = options;

  return `<!doctype html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      --line: #eef1f4;
      --line-strong: #d5dbe3;
      --bg-soft: #f8f9fb;
      --text: #20242b;
      --text-muted: #7f8793;
      --primary: #2f6fed;
      --primary-hover: #245fd4;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: var(--text);
      font-family: "Inter", "Segoe UI", "Helvetica Neue", Arial, "Microsoft YaHei", "PingFang SC", sans-serif;
    }
    .wrap {
      height: 100vh;
      display: flex;
    }
    .card {
      flex: 1;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      background: #fff;
    }
    .header {
      padding: 14px 18px 12px;
      border-bottom: 1px solid var(--line);
      font-size: 14px;
      font-weight: 500;
      color: var(--text);
      letter-spacing: 0.01em;
      -webkit-app-region: drag;
      user-select: none;
    }
    .body {
      flex: 1;
      min-height: 0;
      padding: 16px 18px 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      -webkit-app-region: no-drag;
    }
    .message {
      min-height: 16px;
      font-size: 13px;
      line-height: 1.45;
      color: var(--text);
      white-space: pre-wrap;
      word-break: break-word;
    }
    .footer {
      border-top: 1px solid var(--line);
      padding: 12px 18px 14px;
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      background: #fff;
      -webkit-app-region: no-drag;
    }
    button {
      min-width: 88px;
      height: 32px;
      border-radius: 4px;
      border: 1px solid var(--line-strong);
      background: #fff;
      color: var(--text);
      cursor: pointer;
      font-size: 12px;
      font-weight: 500;
      transition: all 120ms ease;
    }
    button:hover {
      border-color: #c7ced8;
      background: var(--bg-soft);
    }
    button.primary {
      border-color: var(--primary);
      background: var(--primary);
      color: #fff;
    }
    button.primary:hover {
      border-color: var(--primary-hover);
      background: var(--primary-hover);
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="header">${escapeHtml(title)}</div>
      <div class="body">
        <div class="message">${escapeHtml(message)}</div>
      </div>
      <div class="footer">
        <button id="cancelBtn">${escapeHtml(cancelText)}</button>
        <button id="confirmBtn" class="primary">${escapeHtml(confirmText)}</button>
      </div>
    </div>
  </div>
  <script>
    document.getElementById('confirmBtn').addEventListener('click', () => {
      window.location.href = 'dialog-confirm://confirm';
    });
    document.getElementById('cancelBtn').addEventListener('click', () => {
      window.location.href = 'dialog-confirm://cancel';
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        window.location.href = 'dialog-confirm://cancel';
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        window.location.href = 'dialog-confirm://confirm';
      }
    });
  </script>
</body>
</html>`;
}

async function showConfirmDialog(args = {}, { BrowserWindow, Log, screen }) {
  try {
    const parentWin = BrowserWindow.getFocusedWindow();
    if (!parentWin) {
      return { status: false, message: 'no focused window found' };
    }

    const {
      title = '确认操作',
      message = '',
      confirmText = '确定',
      cancelText = '取消',
      width = 420,
      height = 0,
    } = args;

    const display = screen?.getDisplayMatching?.(parentWin.getBounds());
    const screenHeight =
      display?.workAreaSize?.height ||
      display?.size?.height ||
      parentWin.getBounds().height ||
      900;
    const maxHeight = Math.max(180, Math.floor(screenHeight * 0.7));
    const requestedHeight = Number(height);
    const finalHeight = Number.isFinite(requestedHeight) && requestedHeight > 0
      ? Math.min(maxHeight, Math.max(170, requestedHeight))
      : Math.min(maxHeight, estimateConfirmDialogHeight(message));

    const dialogWin = new BrowserWindow({
      parent: parentWin,
      modal: true,
      show: false,
      width: Math.max(360, Number(width) || 420),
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

    const html = buildConfirmDialogHtml({
      title,
      message,
      confirmText,
      cancelText,
    });
    const dataUrl = 'data:text/html;charset=utf-8,' + encodeURIComponent(html);

    return await new Promise((resolve) => {
      let settled = false;
      const done = (confirmed, action) => {
        if (settled) return;
        settled = true;
        if (!dialogWin.isDestroyed()) dialogWin.close();
        resolve({ status: true, data: !!confirmed, action });
      };

      dialogWin.webContents.on('will-navigate', (e, url) => {
        const text = String(url || '');
        if (!text.startsWith('dialog-confirm://')) return;
        e.preventDefault();
        const action = text.replace('dialog-confirm://', '').split('?')[0];
        done(action === 'confirm', action === 'confirm' ? 'confirm' : 'cancel');
      });

      dialogWin.on('closed', () => {
        if (!settled) {
          settled = true;
          resolve({ status: true, data: false, action: 'closed' });
        }
      });

      dialogWin.loadURL(dataUrl).then(() => dialogWin.show()).catch((error) => {
        Log.error('showConfirmDialog loadURL error:', error);
        if (!settled) {
          settled = true;
          resolve({ status: false, message: error.message || 'load confirm dialog failed' });
        }
      });
    });
  } catch (error) {
    Log.error('showConfirmDialog error:', error);
    return { status: false, message: error.message || 'show confirm dialog failed' };
  }
}

module.exports = {
  showConfirmDialog,
};
