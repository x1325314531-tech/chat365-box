'use strict';

const { BrowserWindow } = require('electron');
const { getMainWindow } = require('ee-core/electron');

const TrayAddon = require('../addon/tray');
const SecurityAddon = require('../addon/security');

const windowAddon = {
  getMWCid() {
    const w = getMainWindow();
    if (!w || w.isDestroyed()) return null;
    return w.webContents.id;
  },
  create(name, opt) {
    return new BrowserWindow(opt || {});
  },
};

const instances = {
  tray: null,
  security: null,
};

function get(name) {
  if (name === 'window') {
    return windowAddon;
  }
  if (name === 'tray') {
    if (!instances.tray) instances.tray = new TrayAddon();
    return instances.tray;
  }
  if (name === 'security') {
    if (!instances.security) instances.security = new SecurityAddon();
    return instances.security;
  }
  throw new Error(`[shim/addon] unknown addon: ${name}`);
}

module.exports = { get };
