'use strict';

const { getMainWindow } = require('ee-core/electron');

function getMWCid() {
  const w = getMainWindow();
  if (!w || w.isDestroyed()) return null;
  return w.webContents.id;
}

module.exports = { getMWCid, getMainWindow };
