'use strict';

const { logger: Log } = require('ee-core/log');
const { resolveMainWindow } = require('../../lib/main-window');

const READ_SELECTION_SCRIPT = `(() => {
  const platformEl = document.querySelector('[data-chat365-platform-selected="true"]')
    || document.querySelector('.nav-item.active[data-chat365-platform-id]');
  const platform = String(platformEl?.getAttribute('data-chat365-platform-id') || '').trim();
  const cardEl = document.querySelector('[data-chat365-card-selected="true"]')
    || document.querySelector('.selected-card[data-chat365-card-id]');
  const cardId = String(cardEl?.getAttribute('data-chat365-card-id') || '').trim();
  return { platform, cardId };
})()`;

async function readFrontendSelectionFromDom() {
  const mainWin = resolveMainWindow();
  if (!mainWin || mainWin.isDestroyed() || !mainWin.webContents || mainWin.webContents.isDestroyed()) {
    return { platform: '', cardId: '' };
  }
  try {
    const result = await mainWin.webContents.executeJavaScript(READ_SELECTION_SCRIPT, true);
    return {
      platform: String(result?.platform || '').trim(),
      cardId: String(result?.cardId || '').trim(),
    };
  } catch (error) {
    Log.warn('[readFrontendSelectionFromDom] executeJavaScript failed:', error?.message || error);
    return { platform: '', cardId: '' };
  }
}

module.exports = {
  readFrontendSelectionFromDom,
};
