'use strict';

const WindowService = require('../service/window');
const UserService = require('../service/user');
const LoginService = require('../service/login');
const UpdaterService = require('../service/updater');
const TrayService = require('../service/system/tray');
const SecurityService = require('../service/system/security');
const AwakenService = require('../service/system/awaken');
const ChromeExtensionService = require('../service/system/chrome-extension');
const SettingService = require('../service/setting');

const emptyCtx = {};

const services = {
  window: null,
  user: null,
  login: null,
  updater: null,
  tray: null,
  security: null,
  awaken: null,
  chromeExtension: null,
  setting: null,
};

function getWindowService() {
  if (!services.window) services.window = new WindowService(emptyCtx);
  return services.window;
}

function getUserService() {
  if (!services.user) services.user = new UserService(emptyCtx);
  return services.user;
}

function getLoginService() {
  if (!services.login) services.login = new LoginService(emptyCtx);
  return services.login;
}

function getUpdaterService() {
  if (!services.updater) services.updater = new UpdaterService(emptyCtx);
  return services.updater;
}

function getTrayService() {
  if (!services.tray) services.tray = new TrayService(emptyCtx);
  return services.tray;
}

function getSecurityService() {
  if (!services.security) services.security = new SecurityService(emptyCtx);
  return services.security;
}

function getAwakenService() {
  if (!services.awaken) services.awaken = new AwakenService(emptyCtx);
  return services.awaken;
}

function getChromeExtensionService() {
  if (!services.chromeExtension) services.chromeExtension = new ChromeExtensionService(emptyCtx);
  return services.chromeExtension;
}

function getSettingService() {
  if (!services.setting) services.setting = new SettingService(emptyCtx);
  return services.setting;
}

module.exports = {
  getWindowService,
  getUserService,
  getLoginService,
  getUpdaterService,
  getTrayService,
  getSecurityService,
  getAwakenService,
  getChromeExtensionService,
  getSettingService,
};
