'use strict';

const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { BrowserWindow, screen } = require('electron');
const { showDialogDebug: runShowDialogDebug } = require('./window-support/dialog-debug-ui');

/**
 * 系统级对话框（脚本调试等）
 * ee-core 按文件名注册 IPC：sysDialogCtr.js → controller.sysDialogCtr.*
 * （caseStyle: lower；勿用 SysDialogCtr.js + controller.SysDialogCtr）
 */
class SysDialogCtrController extends Controller {
  constructor(ctx) {
    super(ctx);
  }

  /** ipc.invoke('controller.sysDialogCtr.showDialogDebug', { ... }) */
  async showDialogDebug(args = {}) {
    return runShowDialogDebug(args, { BrowserWindow, Log, screen });
  }
}

SysDialogCtrController.toString = () => '[class SysDialogCtrController]';
module.exports = SysDialogCtrController;
