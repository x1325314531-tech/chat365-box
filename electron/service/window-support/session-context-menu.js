'use strict';

const path = require('path');
const fs = require('fs');
const { Menu, dialog, clipboard } = require('electron');
const { logger: Log } = require('ee-core/log');
const { resolveMainWindow } = require('../../lib/main-window');

/** 从图片 URL 推断默认保存文件名 */
function suggestImageFileName(srcURL) {
  const u = String(srcURL || '').trim();
  if (!u) return 'image.png';
  if (u.startsWith('data:image/')) {
    const m = u.match(/^data:image\/(\w+);/i);
    const ext = m ? (m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase()) : 'png';
    return `image.${ext}`;
  }
  try {
    const base = path.basename(new URL(u).pathname);
    if (/\.(png|jpe?g|gif|webp|bmp|svg|ico)$/i.test(base)) return base;
    return base && base !== '/' ? `${base}.png` : 'image.png';
  } catch {
    return 'image.png';
  }
}

async function writeDataUrlToFile(dataUrl, filePath) {
  const raw = String(dataUrl || '');
  const m = raw.match(/^data:([^;,]+)?(?:;base64)?,(.*)$/s);
  if (!m) throw new Error('Invalid image data');
  const isBase64 = raw.includes(';base64,');
  const payload = m[2];
  const buffer = isBase64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8');
  await fs.promises.writeFile(filePath, buffer);
}

async function saveImageFromHttp(wc, url, filePath) {
  await new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      wc.session.removeListener('will-download', onWillDownload);
      reject(new Error('Download timed out'));
    }, 60000);

    const onWillDownload = (_event, item) => {
      item.setSavePath(filePath);
      item.once('done', (_e, state) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        wc.session.removeListener('will-download', onWillDownload);
        if (state === 'completed') resolve();
        else reject(new Error(`Download failed: ${state}`));
      });
    };
    wc.session.once('will-download', onWillDownload);
    wc.downloadURL(url);
  });
}

async function saveImageFromBlob(wc, blobUrl, filePath) {
  const dataUrl = await wc.executeJavaScript(`
    (async () => {
      const res = await fetch(${JSON.stringify(blobUrl)});
      const blob = await res.blob();
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('read blob failed'));
        reader.readAsDataURL(blob);
      });
    })()
  `, true);
  await writeDataUrlToFile(dataUrl, filePath);
}

/** 右键「保存图片」：支持 data / blob / http(s) */
async function saveSessionContextMenuImage(wc, srcURL) {
  const url = String(srcURL || '').trim();
  if (!url || wc.isDestroyed()) return;

  const win = resolveMainWindow();
  const { canceled, filePath } = await dialog.showSaveDialog(win && !win.isDestroyed() ? win : undefined, {
    defaultPath: suggestImageFileName(url),
    filters: [
      { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (canceled || !filePath) return;

  if (url.startsWith('data:')) {
    await writeDataUrlToFile(url, filePath);
    return;
  }
  if (url.startsWith('blob:')) {
    await saveImageFromBlob(wc, url, filePath);
    return;
  }
  if (/^https?:\/\//i.test(url)) {
    await saveImageFromHttp(wc, url, filePath);
    return;
  }
  throw new Error('Unsupported image URL');
}

/** 会话 WebView 右键：复制/粘贴 + 保存图片 + 检查元素（WebContentsView 无默认浏览器菜单） */
function bindSessionContextMenu(view) {
  const wc = view?.webContents;
  if (!wc || wc.isDestroyed() || view.__chat365_contextMenuBound) return;
  view.__chat365_contextMenuBound = true;

  wc.on('context-menu', (_event, params) => {
    if (wc.isDestroyed()) return;
    const flags = params.editFlags || {};
    const template = [];
    const imageSrc = params.mediaType === 'image' ? String(params.srcURL || '').trim() : '';
    const linkURL = String(params.linkURL || '').trim();

    if (flags.canCut) template.push({ role: 'cut' });
    if (flags.canCopy || params.selectionText) {
      template.push({ role: 'copy', enabled: !!(flags.canCopy || params.selectionText) });
    }
    if (flags.canPaste) template.push({ role: 'paste', enabled: !!flags.canPaste });
    // if (flags.canSelectAll) template.push({ role: 'selectAll' });

    if (imageSrc) {
      if (template.length) template.push({ type: 'separator' });
      template.push({
        label: 'Save',
        click: () => {
          saveSessionContextMenuImage(wc, imageSrc).catch((err) => {
            Log.warn('Save image failed:', err?.message || err);
          });
        },
      });
    }

    if (linkURL) {
      if (template.length) template.push({ type: 'separator' });
      template.push({
        label: 'Copy Link',
        click: () => {
          clipboard.writeText(linkURL);
        },
      });
    }

    if (!template.length) return;
    // template.push({
    //   label: '检查元素',
    //   click: () => {
    //     if (!wc.isDestroyed()) wc.inspectElement(params.x, params.y);
    //   },
    // });

    const menu = Menu.buildFromTemplate(template);
    const win = resolveMainWindow();
    if (win && !win.isDestroyed()) {
      menu.popup({ window: win });
    } else {
      menu.popup();
    }
  });
}

module.exports = {
  bindSessionContextMenu,
};
