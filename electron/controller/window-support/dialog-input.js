'use strict';

function escapeHtml(val) {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildInputDialogHtml(options = {}) {
  const {
    title = '输入内容',
    message = '',
    inputValue = '',
    inputPlaceholder = '',
    confirmText = '确定',
    cancelText = '取消',
    requiredMessage = '请输入内容',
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
      --danger: #dc2626;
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
      font-size: 12px;
      line-height: 1.45;
      color: var(--text-muted);
      white-space: pre-wrap;
      word-break: break-word;
    }
    .input {
      width: 100%;
      height: 40px;
      box-sizing: border-box;
      padding: 0 13px;
      border: 1px solid var(--line-strong);
      border-radius: 4px;
      background: #fff;
      font-size: 13px;
      color: var(--text);
      outline: none;
      transition: border-color 120ms ease, background-color 120ms ease;
    }
    .input:focus {
      border-color: rgba(47, 111, 237, 0.75);
      background: #fff;
    }
    .error {
      min-height: 16px;
      font-size: 11px;
      line-height: 1.4;
      color: var(--danger);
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
        <input id="inputField" class="input" value="${escapeHtml(inputValue)}" placeholder="${escapeHtml(inputPlaceholder)}" />
        <div id="errorText" class="error"></div>
      </div>
      <div class="footer">
        <button id="cancelBtn">${escapeHtml(cancelText)}</button>
        <button id="confirmBtn" class="primary">${escapeHtml(confirmText)}</button>
      </div>
    </div>
  </div>
  <script>
    const inputField = document.getElementById('inputField');
    const errorText = document.getElementById('errorText');
    const requiredMessage = ${JSON.stringify(String(requiredMessage || '请输入内容'))};

    const setError = (text) => {
      errorText.textContent = text || '';
    };

    const submit = () => {
      const nextValue = String(inputField.value || '').trim();
      if (!nextValue) {
        setError(requiredMessage);
        inputField.focus();
        return;
      }
      window.location.href = 'dialog-input://confirm?value=' + encodeURIComponent(nextValue);
    };

    document.getElementById('confirmBtn').addEventListener('click', submit);
    document.getElementById('cancelBtn').addEventListener('click', () => {
      window.location.href = 'dialog-input://cancel';
    });
    inputField.addEventListener('input', () => setError(''));
    inputField.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        window.location.href = 'dialog-input://cancel';
      }
    });
    window.addEventListener('load', () => {
      inputField.focus();
      inputField.setSelectionRange(0, inputField.value.length);
    });
  </script>
</body>
</html>`;
}

async function showInputDialog(args = {}, { BrowserWindow, Log }) {
  try {
    const parentWin = BrowserWindow.getFocusedWindow();
    if (!parentWin) {
      return { status: false, message: 'no focused window found' };
    }

    const {
      title = '输入内容',
      message = '',
      inputValue = '',
      inputPlaceholder = '',
      confirmText = '确定',
      cancelText = '取消',
      requiredMessage = '请输入内容',
      width = 460,
      height = 200,
    } = args;

    const dialogWin = new BrowserWindow({
      parent: parentWin,
      modal: true,
      show: false,
      width: Math.max(380, Number(width) || 460),
      height: Math.max(200, Number(height) || 200),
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

    const html = buildInputDialogHtml({
      title,
      message,
      inputValue,
      inputPlaceholder,
      confirmText,
      cancelText,
      requiredMessage,
    });
    const dataUrl = 'data:text/html;charset=utf-8,' + encodeURIComponent(html);

    return await new Promise((resolve) => {
      let settled = false;
      const done = (payload = {}) => {
        if (settled) return;
        settled = true;
        if (!dialogWin.isDestroyed()) dialogWin.close();
        resolve({ status: true, ...payload });
      };

      dialogWin.webContents.on('will-navigate', (e, url) => {
        const text = String(url || '');
        if (!text.startsWith('dialog-input://')) return;
        e.preventDefault();

        if (text.startsWith('dialog-input://confirm')) {
          let value = '';
          try {
            const parsed = new URL(text);
            value = String(parsed.searchParams.get('value') || '');
          } catch (_) {}
          done({ data: value, confirmed: true, action: 'confirm' });
          return;
        }

        done({ data: null, confirmed: false, action: 'cancel' });
      });

      dialogWin.on('closed', () => {
        if (!settled) {
          settled = true;
          resolve({ status: true, data: null, confirmed: false, action: 'closed' });
        }
      });

      dialogWin.loadURL(dataUrl).then(() => dialogWin.show()).catch((error) => {
        Log.error('showInputDialog loadURL error:', error);
        if (!settled) {
          settled = true;
          resolve({ status: false, message: error.message || 'load input dialog failed' });
        }
      });
    });
  } catch (error) {
    Log.error('showInputDialog error:', error);
    return { status: false, message: error.message || 'show input dialog failed' };
  }
}

module.exports = {
  showInputDialog,
};
