'use strict';

/**
 * Chat365 主进程「自定义通道」的幂等注册（非 ee-core 自动生成的 controller.xxx）。
 * 业务注册见 registerElectronApp.js、registerWindowReady.js。
 *
 * · ipcMain.handle / ipcMain.on 都是在「听」某个 channel；差别在渲染进程怎么发、主进程回不回复：
 *   - handle + invoke：像 RPC——处理完 return/throw，对端 await 拿结果或 catch。
 *   - on + send：像事件——触发回调，没有官方的返回值（要数据就另开 invoke 或再 send）。
 *   口语说：handle 偏「办事并答复」，on 偏「听到就算、单向通知」。
 *
 * · registerIpcHandle → ipcMain.handle；重复注册会崩，故先 removeHandler。
 * · registerIpcListener → ipcMain.on；多次 on 会叠回调，故先 removeAllListeners（channel 须为本应用独占）。
 *
 * ee-core 4.x：electron/controller/* 的 controller.xxx 由框架注册 handle，不必经过本文件。
 */

const { ipcMain } = require('electron');

/** 对应 invoke：先 removeHandler 再 handle，防重复注册崩溃 */
function registerIpcHandle(channel, handler) {
  try {
    ipcMain.removeHandler(channel);
  } catch (_) {}
  ipcMain.handle(channel, handler);
}

/** 对应 send：先清空 channel 再 on，防同类监听叠加（勿与其它库共用同名 channel） */
function registerIpcListener(channel, listener) {
  try {
    ipcMain.removeAllListeners(channel);
  } catch (_) {}
  ipcMain.on(channel, listener);
}

module.exports = {
  registerIpcHandle,
  registerIpcListener,
};
