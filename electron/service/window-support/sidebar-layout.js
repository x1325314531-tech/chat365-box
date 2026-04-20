'use strict';

function notifySidebarState(mainWin, state) {
  if (mainWin && mainWin.webContents) {
    mainWin.webContents.send('sidebar-state-change', state);
  }
}

function resizeAllViews(app, mainWin, resizeView) {
  app.viewsMap.forEach((view) => {
    if (view && !view.webContents.isDestroyed()) {
      resizeView(mainWin, view);
    }
  });
}

async function changeSidebarWidth(isShrunk, { app, resolveMainWindow, getState, setState, resizeView, Log }) {
  setState({ isShrunk });
  Log.info('侧边栏状态变更:', isShrunk ? '收缩' : '展开');

  const mainWin = resolveMainWindow();
  if (!mainWin || !mainWin.webContents) {
    return { status: false, message: 'main window not found' };
  }

  notifySidebarState(mainWin, getState());
  resizeAllViews(app, mainWin, resizeView);
  return { status: true };
}

async function changeSidebarLayout(isPlacedTop, { app, resolveMainWindow, getState, setState, resizeView, Log }) {
  setState({ isPlacedTop });
  Log.info('侧边栏布局变更:', isPlacedTop ? '顶部' : '侧边');

  const mainWin = resolveMainWindow();
  if (!mainWin || !mainWin.webContents) {
    return { status: false, message: 'main window not found' };
  }

  notifySidebarState(mainWin, getState());
  resizeAllViews(app, mainWin, resizeView);
  return { status: true };
}

function getSidebarState({ getState }) {
  const state = getState();
  return {
    isShrunk: state.isShrunk,
    isPlacedTop: state.isPlacedTop,
    topOverlayHeight: state.topOverlayHeight || 0,
  };
}

async function setRightOverlayWidth(width = 0, { app, resolveMainWindow, getState, setState, resizeView, Log }) {
  const normalizedWidth = Number.isFinite(Number(width)) ? Math.max(0, Number(width)) : 0;
  const previousWidth = getState().rightOverlayWidth || 0;
  setState({ rightOverlayWidth: normalizedWidth });
  Log.info('rightOverlayWidth changed:', previousWidth, '->', normalizedWidth);

  const mainWin = resolveMainWindow();
  if (!mainWin) {
    return { status: false, message: 'main window not found' };
  }

  if (!mainWin.isMaximized() && !mainWin.isFullScreen()) {
    const delta = normalizedWidth - previousWidth;
    if (delta !== 0) {
      const bounds = mainWin.getBounds();
      const newWidth = Math.max(bounds.width + delta, 800);
      mainWin.setBounds({
        x: bounds.x,
        y: bounds.y,
        width: newWidth,
        height: bounds.height
      });
      Log.info('Window resized by delta:', delta, '-> new width:', newWidth);
    }
  }

  resizeAllViews(app, mainWin, resizeView);
  return { status: true };
}

async function setTopOverlayHeight(height = 0, { app, resolveMainWindow, getState, setState, resizeView, Log }) {
  const normalizedHeight = Number.isFinite(Number(height)) ? Math.max(0, Number(height)) : 0;
  const previousHeight = getState().topOverlayHeight || 0;
  setState({ topOverlayHeight: normalizedHeight });
  Log.info('topOverlayHeight changed:', previousHeight, '->', normalizedHeight);

  const mainWin = resolveMainWindow();
  if (!mainWin) {
    return { status: false, message: 'main window not found' };
  }

  resizeAllViews(app, mainWin, resizeView);
  return { status: true };
}

module.exports = {
  changeSidebarWidth,
  changeSidebarLayout,
  getSidebarState,
  setRightOverlayWidth,
  setTopOverlayHeight,
};
