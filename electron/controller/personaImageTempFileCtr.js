'use strict';

const fs = require('fs');
const path = require('path');
const { app, ipcMain } = require('electron');
const { Controller } = require('../lib/framework');

function ensureTempDir(baseDir) {
  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true });
  }
  return baseDir;
}

function getSafeImageExt(url, contentType) {
  const mimeExt = String(contentType || '').split('/')[1] || 'png';
  const fallbackExt = `.${mimeExt.replace(/[^a-z0-9]+/gi, '') || 'png'}`;
  try {
    const pathname = new URL(String(url || '')).pathname || '';
    return (path.extname(pathname).replace(/[^\w.]/g, '') || fallbackExt).slice(0, 8);
  } catch (_) {
    return fallbackExt.slice(0, 8);
  }
}

class PersonaImageTempFileCtrController extends Controller {
  constructor(ctx) {
    super(ctx);
  }

  static registerIpc() {
    if (!ipcMain || !app) return;
    if (ipcMain.__chat365PersonaImageTempFileRegistered) return;
    ipcMain.__chat365PersonaImageTempFileRegistered = true;

    ipcMain.handle('persona-image-url-to-temp-file', async (event, args = {}) => {
      try {
        const url = String(args.url || '').trim();
        if (!url) return { success: false, msg: 'url empty' };
        if (!/^https?:\/\//i.test(url)) return { success: false, msg: 'unsupported image url' };

        const sessionRef = event.sender?.session;
        if (!sessionRef || typeof sessionRef.fetch !== 'function') {
          return { success: false, msg: 'session.fetch unavailable' };
        }

        const response = await sessionRef.fetch(url, {
          method: 'GET',
          headers: {
            Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
          },
        });
        if (!response.ok) return { success: false, msg: `image download failed: ${response.status}` };

        const arrayBuffer = await response.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        if (!buffer.length) return { success: false, msg: 'image data empty' };

        const contentType = String(response.headers.get('content-type') || '').split(';')[0].trim() || 'image/png';
        if (!/^image\//i.test(contentType)) return { success: false, msg: `not an image: ${contentType}` };

        const tempDir = ensureTempDir(path.join(app.getPath('temp'), 'chat365_temp'));
        const ext = getSafeImageExt(url, contentType);
        const filePath = path.join(tempDir, `persona_img_${Date.now()}_${Math.random().toString(16).slice(2)}${ext}`);
        fs.writeFileSync(filePath, buffer);

        return {
          success: true,
          filePath,
          contentType,
          dataUrl: `data:${contentType};base64,${buffer.toString('base64')}`,
        };
      } catch (error) {
        console.warn('[persona-image-url-to-temp-file] failed:', error?.message || error);
        return { success: false, msg: error?.message || String(error) };
      }
    });

    console.info('[personaImageTempFileCtr] persona-image-url-to-temp-file IPC registered');
  }
}

PersonaImageTempFileCtrController.registerIpc();
PersonaImageTempFileCtrController.toString = () => '[class PersonaImageTempFileCtrController]';
module.exports = PersonaImageTempFileCtrController;
