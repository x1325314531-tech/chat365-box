'use strict';

const { logger: Log } = require('ee-core/log');
const { syncSessionViewDisplay } = require('./view-manager');

function normalizeIntent({ platform, cardId } = {}) {
  const normalizedCardId = String(cardId || '').trim();
  if (!normalizedCardId) return null;
  return {
    platform: String(platform || '').trim(),
    cardId: normalizedCardId,
    updatedAt: Date.now(),
  };
}

function setUserSessionIntent(app, payload = {}) {
  const intent = normalizeIntent(payload);
  if (!intent) return null;
  app.__chat365_userSessionIntent = intent;
  return intent;
}

function clearUserSessionIntent(app, reason = '') {
  if (!app.__chat365_userSessionIntent) return;
  if (reason) {
    Log.info('[userSessionIntent] cleared:', reason, app.__chat365_userSessionIntent.cardId);
  }
  app.__chat365_userSessionIntent = null;
}

function clearUserSessionIntentIfMatch(app, cardId, reason = '') {
  const intent = app.__chat365_userSessionIntent;
  if (!intent?.cardId || String(intent.cardId) !== String(cardId || '').trim()) return;
  clearUserSessionIntent(app, reason || `cardId=${cardId}`);
}

function getUserSessionIntent(app) {
  const intent = app.__chat365_userSessionIntent;
  if (!intent?.cardId) return null;
  return { ...intent };
}

function shouldSkipHideForUserIntent(app, args = {}) {
  if (args?.ignoreUserIntent === true || args?.force === true) return false;
  if (app.allowSessionViewDisplay === false) return false;
  return !!app.__chat365_userSessionIntent?.cardId;
}

function isIntentCardId(app, cardId) {
  const intentId = app.__chat365_userSessionIntent?.cardId;
  if (!intentId || !cardId) return false;
  return String(intentId) === String(cardId);
}

function restoreUserSessionIntentView(app) {
  const intent = app.__chat365_userSessionIntent;
  if (!intent?.cardId || app.allowSessionViewDisplay === false) return false;
  const view = app.viewsMap?.get(intent.cardId);
  if (!view || view.webContents.isDestroyed()) return false;
  syncSessionViewDisplay(app, intent.cardId);
  return true;
}

module.exports = {
  setUserSessionIntent,
  clearUserSessionIntent,
  clearUserSessionIntentIfMatch,
  getUserSessionIntent,
  shouldSkipHideForUserIntent,
  restoreUserSessionIntentView,
  isIntentCardId,
};
