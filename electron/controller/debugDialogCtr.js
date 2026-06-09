'use strict';

const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { BrowserWindow, screen } = require('electron');
const { showDialogDebug: runShowDialogDebug } = require('./window-support/dialog-debug-ui');

 
class DebugDialogController   {
  /** ipc.invoke('controller.sysDialogCtr.showDialogDebug', { ... }) */
  async showDebugDialog(args = {}) {
    return runShowDialogDebug(args, { BrowserWindow, Log, screen });
  }
}

DebugDialogController.toString = () => '[class DebugDialogController]';
module.exports = DebugDialogController;
