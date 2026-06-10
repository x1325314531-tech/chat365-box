'use strict';

const { logger: Log } = require('ee-core/log');

/**
 * Instagram platform controller.
 * IPC: controller.PlatformInstagramCtr.* / controller.platformInstagramCtr.*
 */
class PlatformInstagramCtrController {
  async sessionImageToDataUrl(event, args = {}) {
    try {
      const url = String(args.url || '').trim();
      if (!url) return { success: false, msg: 'url 为空' };
      if (url.startsWith('data:image/')) return { success: true, dataUrl: url };
      if (!/^(https?:|blob:)/i.test(url)) return { success: false, msg: '不支持的图片地址' };

      const sessionRef = event.sender?.session;
      if (!sessionRef || typeof sessionRef.fetch !== 'function') {
        return { success: false, msg: '当前会话不支持 session.fetch' };
      }

      const response = await sessionRef.fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        },
      });
      if (!response.ok) return { success: false, msg: `图片下载失败: ${response.status}` };

      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (!buffer.length) return { success: false, msg: '图片数据为空' };
      const contentType = String(response.headers.get('content-type') || '').split(';')[0].trim() || 'image/png';
      if (!/^image\//i.test(contentType)) return { success: false, msg: `非图片响应: ${contentType}` };
      return {
        success: true,
        dataUrl: `data:${contentType};base64,${buffer.toString('base64')}`,
      };
    } catch (error) {
      Log.warn('[session-image-to-data-url] failed:', error?.message || error);
      return { success: false, msg: error?.message || String(error) };
    }
  }

  async sessionMediaToDataUrl(event, args = {}) {
    try {
      const url = String(args.url || '').trim();
      if (!url) return { success: false, msg: 'url empty' };
      if (/^data:(image|audio|video)\//i.test(url)) return { success: true, dataUrl: url };
      if (!/^(https?:|blob:)/i.test(url)) return { success: false, msg: 'unsupported media url' };

      const sessionRef = event.sender?.session;
      if (!sessionRef || typeof sessionRef.fetch !== 'function') {
        return { success: false, msg: 'session.fetch unavailable' };
      }

      const response = await sessionRef.fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'audio/*,video/*,image/*,*/*;q=0.8',
        },
      });
      if (!response.ok) return { success: false, msg: `media download failed: ${response.status}` };

      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (!buffer.length) return { success: false, msg: 'media data empty' };
      const contentType = String(response.headers.get('content-type') || '').split(';')[0].trim() || 'application/octet-stream';
      return {
        success: true,
        contentType,
        dataUrl: `data:${contentType};base64,${buffer.toString('base64')}`,
      };
    } catch (error) {
      Log.warn('[session-media-to-data-url] failed:', error?.message || error);
      return { success: false, msg: error?.message || String(error) };
    }
  }
}

PlatformInstagramCtrController.toString = () => '[class PlatformInstagramCtrController]';
module.exports = PlatformInstagramCtrController;
