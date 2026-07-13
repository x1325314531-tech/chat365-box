'use strict';

const fs = require('fs');
const path = require('path');
const { app, ipcMain, shell } = require('electron');
const { logger: Log } = require('ee-core/log');
const { Controller } = require('../lib/framework');

function sanitizeDownloadFileName(fileName) {
  const name = String(fileName || '').trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
  return name && name !== '.' && name !== '..' ? name : 'download';
}

function resolveUniqueDownloadPath(downloadDir, fileName) {
  const parsed = path.parse(sanitizeDownloadFileName(fileName));
  const base = parsed.name || 'download';
  const ext = parsed.ext || '';
  let target = path.join(downloadDir, `${base}${ext}`);
  let index = 1;
  while (fs.existsSync(target)) {
    target = path.join(downloadDir, `${base} (${index})${ext}`);
    index += 1;
  }
  return target;
}

class TolkNowDownFileCtrController extends Controller {
  constructor(ctx) {
    super(ctx);
  }

  static registerIpc() {
    if (!ipcMain || !app) return;
    if (ipcMain.__chat365DownloadChatFileRegistered) return;
    ipcMain.__chat365DownloadChatFileRegistered = true;

    ipcMain.handle('download-chat-file', async (event, payload = {}) => {
      const url = String(payload?.url || '').trim();
      if (!/^https?:\/\//i.test(url)) {
        return { success: false, error: 'Invalid download URL' };
      }
      const wc = event.sender;
      if (!wc || wc.isDestroyed()) {
        return { success: false, error: 'Download window is unavailable' };
      }
      const downloadDir = app.getPath('downloads');
      const savePath = resolveUniqueDownloadPath(downloadDir, payload?.fileName);
      return await new Promise((resolve) => {
        let settled = false;
        const cleanup = () => {
          wc.session.removeListener('will-download', onWillDownload);
        };
        const finish = (result) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(result);
        };
        const timer = setTimeout(() => finish({ success: false, error: 'Download timed out' }), 60000);
        const onWillDownload = (_downloadEvent, item) => {
          item.setSavePath(savePath);
          item.once('done', (_doneEvent, state) => {
            clearTimeout(timer);
            if (state === 'completed') {
              finish({ success: true, filePath: savePath });
            } else {
              finish({ success: false, error: `Download ${state}` });
            }
          });
        };
        wc.session.once('will-download', onWillDownload);
        try {
          wc.downloadURL(url);
        } catch (err) {
          clearTimeout(timer);
          finish({ success: false, error: err?.message || String(err) });
        }
      });
    });

    ipcMain.handle('open-downloaded-file-folder', async (_event, payload = {}) => {
      const filePath = String(payload?.filePath || '').trim();
      if (!filePath) return { success: false, error: 'File path is empty' };
      try {
        shell.showItemInFolder(filePath);
        return { success: true };
      } catch (err) {
        return { success: false, error: err?.message || String(err) };
      }
    });

    Log?.info?.('[tolkNowDownFileCtr] download-chat-file IPC registered');
  }
}

TolkNowDownFileCtrController.registerIpc();
TolkNowDownFileCtrController.toString = () => '[class TolkNowDownFileCtrController]';
module.exports = TolkNowDownFileCtrController;
