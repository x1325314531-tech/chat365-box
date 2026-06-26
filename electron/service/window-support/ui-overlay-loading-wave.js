'use strict';

const { WebContentsView, app: electronApp } = require('electron');

/** 顶部波浪叠加层高度（px） */
const LOADING_WAVE_OVERLAY_HEIGHT = 2;
/** 最短展示时长，避免一闪而过 */
const LOADING_WAVE_MIN_VISIBLE_MS = 1000;

/** 全局单例波浪 WebContentsView */
let globalWaveView = null;
/** 当前波浪条归属的 cardId（仅该会话可见时才展示） */
let globalWaveOwnerCardId = null;
/** cardId -> { isLoading, shownAt } */
const sessionLoadingState = new Map();
/** cardId -> hide timer */
const hideTimers = new Map();

function normalizeCardId(cardId) {
  return String(cardId || '').trim();
}

function resolveCardId(cardId, sessionView) {
  return normalizeCardId(cardId || sessionView?.__chat365_cardId);
}

/** 与 card-lifecycle 一致：Home / TalkNow 等非会话页为 false */
function canDisplaySessionWave() {
  return electronApp.allowSessionViewDisplay !== false;
}

/** data: 内联样式，不受目标页 CSP 限制 */
function buildLoadingWaveDataUrl() {
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>*{box-sizing:border-box}html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent!important}#bar{position:absolute;left:0;top:0;right:0;height:100%;overflow:hidden;pointer-events:none;box-shadow:0 1px 8px rgba(67,132,255,0.35)}#bar::before{content:'';position:absolute;inset:0;background:linear-gradient(90deg,rgba(77,199,255,0.15) 0%,rgba(67,132,255,0.95) 20%,rgba(78,227,191,0.92) 50%,rgba(67,132,255,0.95) 80%,rgba(77,199,255,0.15) 100%);background-size:260% 100%;animation:chat365-wave-move 1.2s ease-in-out infinite;filter:drop-shadow(0 0 8px rgba(67,132,255,0.65))}@keyframes chat365-wave-move{0%{transform:translateX(-100%);background-position:0% 50%}50%{transform:translateX(-20%);background-position:100% 50%}100%{transform:translateX(100%);background-position:0% 50%}}</style></head><body><div id="bar"></div></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function clearHideTimer(cardId) {
  const safeCardId = normalizeCardId(cardId);
  const timer = hideTimers.get(safeCardId);
  if (timer) {
    clearTimeout(timer);
    hideTimers.delete(safeCardId);
  }
}

function isSessionViewVisible(sessionView) {
  if (!sessionView || sessionView.webContents.isDestroyed()) return false;
  try {
    return typeof sessionView.getVisible === 'function' && sessionView.getVisible() === true;
  } catch (_) {
    return false;
  }
}

function isSessionViewAttachedToContentView(mainWin, sessionView) {
  if (!mainWin?.contentView || !sessionView) return false;
  const children = mainWin.contentView.children;
  return Array.isArray(children) && children.includes(sessionView);
}

function syncGlobalWaveBounds(sessionView) {
  if (!globalWaveView || globalWaveView.webContents.isDestroyed() || !sessionView) {
    return;
  }
  let bounds = null;
  try {
    bounds = sessionView.getBounds();
  } catch (_) {}
  if (!bounds) return;
  globalWaveView.setBounds({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: LOADING_WAVE_OVERLAY_HEIGHT,
  });
}

function ensureGlobalWaveOverlay(resolveMainWindow) {
  if (globalWaveView && !globalWaveView.webContents.isDestroyed()) {
    return globalWaveView;
  }
  globalWaveView = new WebContentsView({
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      partition: 'session:chat365-loading-wave',
    },
  });
  globalWaveView.__chat365_isGlobalLoadingWave = true;
  globalWaveView.setVisible(false);
  const dataUrl = buildLoadingWaveDataUrl();
  globalWaveView.webContents
    .loadURL(dataUrl)
    .then(() => {
      try {
        globalWaveView.webContents.setBackgroundColor('#00000000');
      } catch (_) {}
    })
    .catch(() => {});

  const mainWin = resolveMainWindow();
  if (mainWin && mainWin.contentView) {
    try {
      mainWin.contentView.addChildView(globalWaveView);
    } catch (_) {}
  }
  return globalWaveView;
}

function loadingWave_ensureLoadingWaveOnTop(mainWin, sessionView) {
  if (!mainWin || !mainWin.contentView || !globalWaveView || globalWaveView.webContents.isDestroyed()) {
    return;
  }
  try {
    // 仅调整已挂到主窗口的会话 View 层级；一键启动等后台预热不得 addChildView
    if (
      sessionView
      && !sessionView.webContents.isDestroyed()
      && isSessionViewAttachedToContentView(mainWin, sessionView)
    ) {
      mainWin.contentView.removeChildView(sessionView);
      mainWin.contentView.addChildView(sessionView);
    }
    mainWin.contentView.removeChildView(globalWaveView);
    mainWin.contentView.addChildView(globalWaveView);
  } catch (_) {}
}

function hideGlobalWaveImmediate() {
  if (globalWaveView && !globalWaveView.webContents.isDestroyed()) {
    globalWaveView.setVisible(false);
  }
  globalWaveOwnerCardId = null;
}

function showWaveForCard(cardId, sessionView, resolveMainWindow) {
  const safeCardId = normalizeCardId(cardId);
  if (!safeCardId || !sessionView || sessionView.webContents.isDestroyed()) {
    return;
  }
  if (!canDisplaySessionWave() || !isSessionViewVisible(sessionView)) {
    return;
  }
  const mainWin = resolveMainWindow();
  ensureGlobalWaveOverlay(resolveMainWindow);
  globalWaveOwnerCardId = safeCardId;
  syncGlobalWaveBounds(sessionView);
  if (mainWin) {
    loadingWave_ensureLoadingWaveOnTop(mainWin, sessionView);
  }
  globalWaveView.setVisible(true);
}

function scheduleHideForCard(cardId) {
  const safeCardId = normalizeCardId(cardId);
  if (globalWaveOwnerCardId !== safeCardId) {
    return;
  }
  const state = sessionLoadingState.get(safeCardId);
  const elapsed = Date.now() - (state?.shownAt || 0);
  const delay = Math.max(0, LOADING_WAVE_MIN_VISIBLE_MS - elapsed);
  clearHideTimer(safeCardId);
  hideTimers.set(safeCardId, setTimeout(() => {
    hideTimers.delete(safeCardId);
    if (globalWaveOwnerCardId !== safeCardId) return;
    if (sessionLoadingState.get(safeCardId)?.isLoading) return;
    hideGlobalWaveImmediate();
  }, delay));
}

/** 会话切换为当前可见时：仅当该 cardId 仍在 loading 才展示波浪，避免串到其他会话 */
function loadingWave_onActiveSessionChanged(cardId, sessionView, { resolveMainWindow }) {
  const safeCardId = normalizeCardId(cardId);
  if (!safeCardId || !canDisplaySessionWave()) {
    hideGlobalWaveImmediate();
    return;
  }
  const state = sessionLoadingState.get(safeCardId);
  if (state?.isLoading && sessionView && !sessionView.webContents.isDestroyed()) {
    showWaveForCard(safeCardId, sessionView, resolveMainWindow);
    return;
  }
  if (globalWaveOwnerCardId === safeCardId) {
    hideGlobalWaveImmediate();
  }
}

function loadingWave_syncLoadingWaveOverlayBounds(cardId, sessionView) {
  const safeCardId = normalizeCardId(cardId);
  if (globalWaveOwnerCardId !== safeCardId || !sessionView) {
    return;
  }
  syncGlobalWaveBounds(sessionView);
}

function loadingWave_hideLoadingWaveOverlay(cardId) {
  const safeCardId = normalizeCardId(cardId);
  if (globalWaveOwnerCardId === safeCardId) {
    clearHideTimer(safeCardId);
    hideGlobalWaveImmediate();
  }
}

/** 会话销毁：清理该 cardId 的 loading 状态，若波浪正归属此会话则隐藏 */
function loadingWave_onSessionDestroyed(cardId) {
  const safeCardId = normalizeCardId(cardId);
  clearHideTimer(safeCardId);
  sessionLoadingState.delete(safeCardId);
  if (globalWaveOwnerCardId === safeCardId) {
    hideGlobalWaveImmediate();
  }
}

/** @deprecated 保留旧导出名，内部转调 onSessionDestroyed */
function loadingWave_disposeLoadingWaveOverlay(_view, _mainWindow, cardId) {
  loadingWave_onSessionDestroyed(cardId || _view?.__chat365_cardId);
}

function loadingWave_setSessionLoadingWave(cardId, sessionView, isLoading, { resolveMainWindow }) {
  const safeCardId = resolveCardId(cardId, sessionView);
  if (!safeCardId) return;

  if (isLoading) {
    clearHideTimer(safeCardId);
    sessionLoadingState.set(safeCardId, { isLoading: true, shownAt: Date.now() });
    if (
      canDisplaySessionWave()
      && sessionView
      && !sessionView.webContents.isDestroyed()
      && isSessionViewVisible(sessionView)
    ) {
      showWaveForCard(safeCardId, sessionView, resolveMainWindow);
    }
    return;
  }

  const prev = sessionLoadingState.get(safeCardId);
  sessionLoadingState.set(safeCardId, { isLoading: false, shownAt: prev?.shownAt || Date.now() });
  scheduleHideForCard(safeCardId);
}

function loadingWave_bindSessionLoadingWaveListeners(sessionView, cardId, { resolveMainWindow }) {
  if (!sessionView || sessionView.__chat365LoadingWaveBound) {
    return;
  }
  const safeCardId = resolveCardId(cardId, sessionView);
  if (!safeCardId) return;

  sessionView.__chat365LoadingWaveBound = true;
  sessionView.webContents.on('did-start-loading', () => {
    if (!sessionView.webContents.isDestroyed()) {
      loadingWave_setSessionLoadingWave(safeCardId, sessionView, true, { resolveMainWindow });
    }
    if (!canDisplaySessionWave() || !isSessionViewVisible(sessionView)) {
      return;
    }
    const mainWin = resolveMainWindow();
    if (mainWin && mainWin.webContents && !mainWin.webContents.isDestroyed()) {
      mainWin.webContents.send('chat365-session-loading', { cardId: safeCardId, isLoading: true });
    }
  });
  sessionView.webContents.on('did-stop-loading', () => {
    if (!sessionView.webContents.isDestroyed()) {
      loadingWave_setSessionLoadingWave(safeCardId, sessionView, false, { resolveMainWindow });
    }
    if (!canDisplaySessionWave() || !isSessionViewVisible(sessionView)) {
      return;
    }
    const mainWin = resolveMainWindow();
    if (mainWin && mainWin.webContents && !mainWin.webContents.isDestroyed()) {
      mainWin.webContents.send('chat365-session-loading', { cardId: safeCardId, isLoading: false });
    }
  });
}

/** Home / TalkNow 等切走时：立即隐藏波浪（保留 cardId loading 状态，回平台页可恢复） */
function loadingWave_onSessionViewDisplayAllowedChanged(allowed) {
  if (allowed === false) {
    hideGlobalWaveImmediate();
  }
}

function loadingWave_hideGlobalOverlay() {
  hideGlobalWaveImmediate();
}

function loadingWave_getGlobalWaveView() {
  return globalWaveView;
}

function loadingWave_getOwnerCardId() {
  return globalWaveOwnerCardId;
}

module.exports = {
  loadingWave_bindSessionLoadingWaveListeners,
  loadingWave_disposeLoadingWaveOverlay,
  loadingWave_ensureLoadingWaveOnTop,
  loadingWave_getGlobalWaveView,
  loadingWave_getOwnerCardId,
  loadingWave_hideGlobalOverlay,
  loadingWave_hideLoadingWaveOverlay,
  loadingWave_onActiveSessionChanged,
  loadingWave_onSessionDestroyed,
  loadingWave_onSessionViewDisplayAllowedChanged,
  loadingWave_setSessionLoadingWave,
  loadingWave_syncLoadingWaveOverlayBounds,
};
