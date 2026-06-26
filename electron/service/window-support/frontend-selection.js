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

function buildSetFrontendSelectionScript(platform, cardId) {
  const payload = JSON.stringify({
    platform: String(platform || '').trim(),
    cardId: String(cardId || '').trim(),
  });
  return `(() => {
    const input = ${payload};
    return (async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const readSelection = () => {
        const platformEl = document.querySelector('[data-chat365-platform-selected="true"]')
          || document.querySelector('.nav-item.active[data-chat365-platform-id]');
        const cardEl = document.querySelector('[data-chat365-card-selected="true"]')
          || document.querySelector('.selected-card[data-chat365-card-id]');
        return {
          platform: String(platformEl?.getAttribute('data-chat365-platform-id') || '').trim(),
          cardId: String(cardEl?.getAttribute('data-chat365-card-id') || '').trim(),
        };
      };
      const platformValue = input.platform;
      const cardValue = input.cardId;
      if (!platformValue && !cardValue) {
        return { ok: false, message: 'platform 与 cardId 不能同时为空' };
      }
      if (platformValue) {
        const current = readSelection();
        if (current.platform !== platformValue) {
          const platformEl = document.querySelector('[data-chat365-platform-id="' + platformValue + '"]');
          if (!platformEl) {
            return { ok: false, message: '未找到平台菜单: ' + platformValue, ...current };
          }
          platformEl.click();
          await sleep(200);
        }
      }
      if (cardValue) {
        let cardEl = null;
        for (let i = 0; i < 10; i += 1) {
          cardEl = document.querySelector('[data-chat365-card-id="' + cardValue + '"]');
          if (cardEl) break;
          await sleep(200);
        }
        if (!cardEl) {
          const current = readSelection();
          return { ok: false, message: '未找到会话卡片: ' + cardValue, ...current };
        }
        if (cardEl.getAttribute('data-chat365-card-selected') !== 'true') {
          cardEl.click();
          await sleep(200);
        }
      }
      const result = readSelection();
      return { ok: true, ...result };
    })();
  })()`;
}

function resolveMainWebContents() {
  const mainWin = resolveMainWindow();
  if (!mainWin || mainWin.isDestroyed() || !mainWin.webContents || mainWin.webContents.isDestroyed()) {
    return null;
  }
  return mainWin.webContents;
}

async function readFrontendSelectionFromDom() {
  const webContents = resolveMainWebContents();
  if (!webContents) {
    return { platform: '', cardId: '' };
  }
  try {
    const result = await webContents.executeJavaScript(READ_SELECTION_SCRIPT, true);
    return {
      platform: String(result?.platform || '').trim(),
      cardId: String(result?.cardId || '').trim(),
    };
  } catch (error) {
    Log.warn('[readFrontendSelectionFromDom] executeJavaScript failed:', error?.message || error);
    return { platform: '', cardId: '' };
  }
}

async function setFrontendSelectionByDom({ platform, cardId } = {}) {
  const webContents = resolveMainWebContents();
  if (!webContents) {
    return { ok: false, message: '主窗口不可用', platform: '', cardId: '' };
  }
  const platformValue = String(platform || '').trim();
  const cardIdValue = String(cardId || '').trim();
  if (!platformValue && !cardIdValue) {
    return { ok: false, message: 'platform 与 cardId 不能同时为空', platform: '', cardId: '' };
  }
  try {
    const script = buildSetFrontendSelectionScript(platformValue, cardIdValue);
    const result = await webContents.executeJavaScript(script, true);
    return {
      ok: !!result?.ok,
      message: String(result?.message || '').trim(),
      platform: String(result?.platform || '').trim(),
      cardId: String(result?.cardId || '').trim(),
    };
  } catch (error) {
    Log.warn('[setFrontendSelectionByDom] executeJavaScript failed:', error?.message || error);
    return {
      ok: false,
      message: error?.message || 'setFrontendSelectionByDom failed',
      platform: '',
      cardId: '',
    };
  }
}

module.exports = {
  readFrontendSelectionFromDom,
  setFrontendSelectionByDom,
};
