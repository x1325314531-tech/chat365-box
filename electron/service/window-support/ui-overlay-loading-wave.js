'use strict';

const { WebContentsView } = require('electron');

/** 顶部波浪叠加层高度（px） */
const LOADING_WAVE_OVERLAY_HEIGHT = 2;
/** 最短展示时长，避免一闪而过 */
const LOADING_WAVE_MIN_VISIBLE_MS = 1000;

/** data: 内联样式，不受目标页 CSP 限制 */
function buildLoadingWaveDataUrl() {
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>*{box-sizing:border-box}html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent!important}#bar{position:absolute;left:0;top:0;right:0;height:100%;overflow:hidden;pointer-events:none;box-shadow:0 1px 8px rgba(67,132,255,0.35)}#bar::before{content:'';position:absolute;inset:0;background:linear-gradient(90deg,rgba(77,199,255,0.15) 0%,rgba(67,132,255,0.95) 20%,rgba(78,227,191,0.92) 50%,rgba(67,132,255,0.95) 80%,rgba(77,199,255,0.15) 100%);background-size:260% 100%;animation:chat365-wave-move 1.2s ease-in-out infinite;filter:drop-shadow(0 0 8px rgba(67,132,255,0.65))}@keyframes chat365-wave-move{0%{transform:translateX(-100%);background-position:0% 50%}50%{transform:translateX(-20%);background-position:100% 50%}100%{transform:translateX(100%);background-position:0% 50%}}</style></head><body><div id="bar"></div></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function loadingWave_syncLoadingWaveOverlayBounds(view, bounds) {
  const ov = view && view.__chat365WaveOverlay;
  if (!ov || ov.webContents.isDestroyed() || !bounds) {
    return;
  }
  ov.setBounds({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: LOADING_WAVE_OVERLAY_HEIGHT,
  });
}

function loadingWave_ensureLoadingWaveOnTop(mainWin, view) {
  const ov = view && view.__chat365WaveOverlay;
  if (!mainWin || !mainWin.contentView || !ov || ov.webContents.isDestroyed()) {
    return;
  }
  try {
    mainWin.contentView.removeChildView(ov);
    mainWin.contentView.addChildView(ov);
  } catch (_) {}
}

function loadingWave_hideLoadingWaveOverlay(view) {
  const ov = view && view.__chat365WaveOverlay;
  if (ov && !ov.webContents.isDestroyed()) {
    ov.setVisible(false);
  }
}

function clearLoadingWaveHideTimer(view) {
  if (view && view.__chat365WaveHideTimer) {
    clearTimeout(view.__chat365WaveHideTimer);
    view.__chat365WaveHideTimer = null;
  }
}

/** 随会话 WebContentsView 一并移除 */
function loadingWave_disposeLoadingWaveOverlay(view, mainWindow) {
  if (!view) {
    return;
  }
  clearLoadingWaveHideTimer(view);
  const ov = view.__chat365WaveOverlay;
  if (!ov || ov.webContents.isDestroyed()) {
    view.__chat365WaveOverlay = null;
    return;
  }
  try {
    if (mainWindow && mainWindow.contentView) {
      mainWindow.contentView.removeChildView(ov);
    }
  } catch (_) {}
  try {
    ov.webContents.destroy();
  } catch (_) {}
  view.__chat365WaveOverlay = null;
}

function ensureLoadingWaveOverlay(view, resolveMainWindow) {
  if (!view || view.webContents.isDestroyed()) {
    return;
  }
  if (view.__chat365WaveOverlay) {
    if (!view.__chat365WaveOverlay.webContents.isDestroyed()) {
      return;
    }
    view.__chat365WaveOverlay = null;
  }
  const wave = new WebContentsView({
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      partition: 'session:chat365-loading-wave',
    },
  });
  view.__chat365WaveOverlay = wave;
  wave.setVisible(false);
  const dataUrl = buildLoadingWaveDataUrl();
  wave.webContents
    .loadURL(dataUrl)
    .then(() => {
      try {
        wave.webContents.setBackgroundColor('#00000000');
      } catch (_) {}
    })
    .catch(() => {});

  const mainWin = resolveMainWindow();
  if (mainWin && mainWin.contentView) {
    try {
      mainWin.contentView.addChildView(wave);
    } catch (_) {}
    loadingWave_ensureLoadingWaveOnTop(mainWin, view);
  }
  const b = view.__chat365LastSessionBounds;
  if (b) {
    loadingWave_syncLoadingWaveOverlayBounds(view, b);
  }
}

function loadingWave_setSessionLoadingWave(view, isLoading, { resolveMainWindow }) {
  if (!view || view.webContents.isDestroyed()) {
    return;
  }
  ensureLoadingWaveOverlay(view, resolveMainWindow);
  const ov = view.__chat365WaveOverlay;
  if (!ov || ov.webContents.isDestroyed()) {
    return;
  }
  const mainWin = resolveMainWindow();
  if (isLoading) {
    clearLoadingWaveHideTimer(view);
    view.__chat365WaveShownAt = Date.now();
    const b = view.__chat365LastSessionBounds;
    if (b) {
      loadingWave_syncLoadingWaveOverlayBounds(view, b);
    } else if (mainWin) {
      try {
        const raw = view.getBounds();
        loadingWave_syncLoadingWaveOverlayBounds(view, raw);
      } catch (_) {}
    }
    if (mainWin && mainWin.contentView) {
      loadingWave_ensureLoadingWaveOnTop(mainWin, view);
    }
    ov.setVisible(true);
    return;
  }
  const elapsed = Date.now() - (view.__chat365WaveShownAt || 0);
  const delay = Math.max(0, LOADING_WAVE_MIN_VISIBLE_MS - elapsed);
  view.__chat365WaveHideTimer = setTimeout(() => {
    view.__chat365WaveHideTimer = null;
    if (!view.__chat365WaveOverlay || view.__chat365WaveOverlay.webContents.isDestroyed()) {
      return;
    }
    view.__chat365WaveOverlay.setVisible(false);
  }, delay);
}

function loadingWave_bindSessionLoadingWaveListeners(view, cardId, { resolveMainWindow }) {
  if (!view || view.__chat365LoadingWaveBound) {
    return;
  }
  view.__chat365LoadingWaveBound = true;
  view.webContents.on('did-start-loading', () => {
    if (!view.webContents.isDestroyed()) {
      loadingWave_setSessionLoadingWave(view, true, { resolveMainWindow });
    }
    const mainWin = resolveMainWindow();
    if (mainWin && mainWin.webContents && !mainWin.webContents.isDestroyed()) {
      mainWin.webContents.send('chat365-session-loading', { cardId, isLoading: true });
    }
  });
  view.webContents.on('did-stop-loading', () => {
    if (!view.webContents.isDestroyed()) {
      loadingWave_setSessionLoadingWave(view, false, { resolveMainWindow });
    }
    const mainWin = resolveMainWindow();
    if (mainWin && mainWin.webContents && !mainWin.webContents.isDestroyed()) {
      mainWin.webContents.send('chat365-session-loading', { cardId, isLoading: false });
    }
  });
}

module.exports = {
  loadingWave_bindSessionLoadingWaveListeners, // 给会话 webContents 绑定 did-start/stop-loading，自动控制波浪叠加层显隐（并可选通知渲染进程）
  loadingWave_disposeLoadingWaveOverlay, // 销毁该会话的波浪 WebContentsView，从主窗口移除并清定时器
  loadingWave_ensureLoadingWaveOnTop, // 把波浪叠加层挪到同一会话主视图之上，避免被盖住
  loadingWave_hideLoadingWaveOverlay, // 立即隐藏某会话的波浪层（切卡隐藏其它会话时用）
  loadingWave_setSessionLoadingWave, // 显式打开/关闭波浪；关闭时带最短展示时长，避免一闪而过
  loadingWave_syncLoadingWaveOverlayBounds, // 主会话视图 bounds 变化时，把波浪条宽度与 y 对齐到会话顶边
};
