'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const TranslateWorkCtrController = require('./translateWorkCtr');
const { getConfigJsonStorage } = require('../lib/config-json-storage');
const { getTranslateConfigStorageKey } = require('../config/default-config-translate');
const {
  mergeBrowserTranslateConfig,
  buildTranslateConfigNewFromBrowser,
} = require('../config/default-config-browser-translate');

const LOG_PREFIX = '[browserCtr]';
const RECORD_TABLE = 'browser_translate_record';
const MAX_BATCH_ITEMS = 180;
const MAX_TEXT_LENGTH = 5000;

const translateWorkCtr = new TranslateWorkCtrController();

const cleanText = (value) =>
  String(value || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const buildRecordId = (payload) => {
  const seed = [
    payload.card_id || '',
    payload.source_type || '',
    payload.source_text || '',
    payload.image_src || '',
    Date.now(),
    Math.random(),
  ].join('\n');
  return crypto.createHash('sha256').update(seed).digest('hex');
};

const normalizeBrowserPlatform = (value) => String(value || 'Browser').trim() || 'Browser';

const isInputScene = (args = {}) => {
  const scene = String(args.scene || '').trim().toLowerCase();
  const sourceType = String(args.sourceType || args.source_type || '').trim().toLowerCase();
  return scene === 'send' || scene === 'input' || sourceType === 'input';
};

function getIpcEventFromCtx(ctx) {
  if (!ctx || typeof ctx !== 'object') return null;
  return ctx.event || ctx.ipcEvent || ctx.request?.event || null;
}

async function loadBrowserTranslateConfig(force = false) {
  if (!force && app.browserTranslateConfigCache) {
    return app.browserTranslateConfigCache;
  }
  try {
    const configStorage = getConfigJsonStorage();
    const storageKey = getTranslateConfigStorageKey('browser');
    const raw = configStorage.getItem(storageKey);
    const merged = mergeBrowserTranslateConfig(raw && typeof raw === 'object' ? raw : null);
    app.browserTranslateConfigCache = merged;
    return merged;
  } catch (error) {
    Log.warn(LOG_PREFIX, 'load browser translate config failed:', error?.message || error);
    const fallback = mergeBrowserTranslateConfig(null);
    app.browserTranslateConfigCache = fallback;
    return fallback;
  }
}

/**
 * Browser 平台翻译、记录与导航。
 * IPC：controller.browserCtr.*
 */
class BrowserCtrController extends Controller {
  constructor(ctx) {
    super(ctx);
  }

  getIpcEvent() {
    return getIpcEventFromCtx(this.ctx);
  }

  resolveSessionFromArgs(args = {}) {
    const cardId = String(args.cardId || args.card_id || '').trim();
    if (cardId) {
      const view = app.viewsMap?.get(cardId);
      if (view?.webContents && !view.webContents.isDestroyed()) {
        return view.webContents.session;
      }
    }
    const event = this.getIpcEvent();
    return event?.sender?.session || null;
  }

  async getTranslateSettings(args = {}) {
    const config = await loadBrowserTranslateConfig(!!args.force);
    return { success: true, data: config };
  }

  async ensureRecordTable() {
    if (!app.sdb?.db) return false;
    app.sdb.db.prepare(`
      CREATE TABLE IF NOT EXISTS ${RECORD_TABLE} (
        id TEXT PRIMARY KEY,
        card_id TEXT,
        platform TEXT,
        page_url TEXT,
        page_title TEXT,
        source_type TEXT,
        source_text TEXT,
        translated_text TEXT,
        image_src TEXT,
        created_at INTEGER
      )
    `).run();
    return true;
  }

  async resolveCard(args = {}) {
    const cardId = String(args.cardId || args.card_id || '').trim();
    if (cardId) {
      const card = await app.sdb.selectOne('cards', { card_id: cardId });
      if (card) return card;
      return { card_id: cardId, platform: 'Browser' };
    }
    const event = this.getIpcEvent();
    const senderId = Number(event?.sender?.id);
    if (Number.isFinite(senderId) && app.viewsMap?.size) {
      for (const [id, view] of app.viewsMap) {
        if (view?.webContents && !view.webContents.isDestroyed() && view.webContents.id === senderId) {
          const card = await app.sdb.selectOne('cards', { card_id: id });
          if (card) return card;
          return { card_id: id, platform: 'Browser' };
        }
      }
    }
    const accountId = String(args.accountId || args.account_id || '').trim();
    const conditions = accountId
      ? { active_status: 'true', platform: 'Browser', account_id: accountId }
      : { active_status: 'true', platform: 'Browser' };
    return app.sdb.selectOne('cards', conditions);
  }

  async resolveView(args = {}) {
    const card = await this.resolveCard(args);
    const cardId = String(card?.card_id || args.cardId || args.card_id || '').trim();
    const view = cardId ? app.viewsMap?.get(cardId) : null;
    if (!view?.webContents || view.webContents.isDestroyed()) {
      return { card, cardId, view: null };
    }
    return { card, cardId, view };
  }

  async saveRecord(payload = {}) {
    await this.ensureRecordTable();
    if (!app.sdb?.replace) return { success: false, msg: 'database unavailable' };
    const sourceText = cleanText(payload.source_text || payload.sourceText);
    const translatedText = cleanText(payload.translated_text || payload.translatedText);
    if (!translatedText) return { success: false, msg: 'translated_text 为空' };
    const row = {
      id: String(payload.id || buildRecordId(payload)),
      card_id: String(payload.card_id || payload.cardId || ''),
      platform: normalizeBrowserPlatform(payload.platform),
      page_url: String(payload.page_url || payload.pageUrl || ''),
      page_title: String(payload.page_title || payload.pageTitle || ''),
      source_type: String(payload.source_type || payload.sourceType || 'text'),
      source_text: sourceText,
      translated_text: translatedText,
      image_src: String(payload.image_src || payload.imageSrc || ''),
      created_at: Number(payload.created_at || Date.now()),
    };
    app.sdb.replace(RECORD_TABLE, row);
    return { success: true, data: row };
  }

  async listRecords(args = {}) {
    await this.ensureRecordTable();
    const limit = Math.min(Math.max(Number(args.limit) || 100, 1), 500);
    const cardId = String(args.cardId || args.card_id || '').trim();
    const rows = cardId
      ? app.sdb.db.prepare(`SELECT * FROM ${RECORD_TABLE} WHERE card_id = ? ORDER BY created_at DESC LIMIT ?`).all(cardId, limit)
      : app.sdb.db.prepare(`SELECT * FROM ${RECORD_TABLE} ORDER BY created_at DESC LIMIT ?`).all(limit);
    return { success: true, data: rows };
  }

  async clearRecords(args = {}) {
    await this.ensureRecordTable();
    const cardId = String(args.cardId || args.card_id || '').trim();
    if (cardId) {
      const info = app.sdb.db.prepare(`DELETE FROM ${RECORD_TABLE} WHERE card_id = ?`).run(cardId);
      return { success: true, deleted: info.changes || 0 };
    }
    const info = app.sdb.db.prepare(`DELETE FROM ${RECORD_TABLE}`).run();
    return { success: true, deleted: info.changes || 0 };
  }

  async translateText(args = {}) {
    const content = cleanText(args.content || args.text || args.sourceText);
    if (!content) return { success: false, msg: 'content 为空' };
    const safeContent = content.slice(0, MAX_TEXT_LENGTH);
    const card = await this.resolveCard(args).catch(() => null);
    const config = await loadBrowserTranslateConfig();
    const inputMode = isInputScene(args);
    const toggles = config.featureToggles || {};

    if (inputMode && toggles.enableInputTranslate === false) {
      return { success: false };
    }
    if (!inputMode && toggles.enableTextTranslate === false) {
      return { success: false, msg: '文本翻译已关闭' };
    }

    const translateConfigNew = buildTranslateConfigNewFromBrowser(config, inputMode ? 'input' : 'display');
    const result = await translateWorkCtr.normalTranslate({
      ...args,
      content: safeContent,
      scene: inputMode ? 'send' : 'receive',
      platform: 'browser',
      translateConfigNew,
    });
    if (!result?.success) return result;
    const translatedText = String(result.data?.translatedContent || '').trim();
    await this.saveRecord({
      card_id: card?.card_id || args.cardId,
      platform: 'Browser',
      page_url: args.pageUrl,
      page_title: args.pageTitle,
      source_type: args.sourceType || args.source_type || (inputMode ? 'input' : 'text'),
      source_text: safeContent,
      translated_text: translatedText,
    }).catch((error) => Log.warn(LOG_PREFIX, 'save text record failed:', error?.message || error));
    return { success: true, data: { ...result.data, translatedText, translatedContent: translatedText } };
  }

  async translateBatch(args = {}) {
    const config = await loadBrowserTranslateConfig();
    if (config?.featureToggles?.enableTextTranslate === false) {
      return { success: false, msg: '文本翻译已关闭', data: [] };
    }
    const rawItems = Array.isArray(args.items) ? args.items : [];
    const items = rawItems.slice(0, MAX_BATCH_ITEMS);
    const data = [];
    for (const item of items) {
      const id = item?.id;
      const content = cleanText(item?.content || item?.text);
      if (!content) {
        data.push({ id, success: false, msg: 'content 为空' });
        continue;
      }
      try {
        const res = await this.translateText({
          ...args,
          ...item,
          content,
          sourceType: item?.sourceType || args.sourceType || 'page',
          scene: 'receive',
        });
        data.push({
          id,
          success: !!res?.success,
          translatedText: String(res?.data?.translatedText || res?.data?.translatedContent || '').trim(),
          msg: res?.msg,
        });
      } catch (error) {
        data.push({ id, success: false, msg: error?.message || String(error) });
      }
    }
    return { success: true, data };
  }

  async imageUrlToTempPath(imageUrl, args = {}) {
    const url = String(imageUrl || '').trim();
    if (!/^https?:\/\//i.test(url)) return '';
    const session = this.resolveSessionFromArgs(args);
    if (!session?.fetch) throw new Error('当前会话不支持图片下载');
    const response = await session.fetch(url);
    if (!response.ok) throw new Error(`图片下载失败: ${response.status}`);
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (!buffer.length) throw new Error('图片内容为空');
    const tempDir = path.join(app.getPath('temp'), 'chat365_temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
    const pathname = new URL(url).pathname || '';
    const ext = (path.extname(pathname).replace(/[^\w.]/g, '') || '.png').slice(0, 8);
    const filePath = path.join(tempDir, `browser_img_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`);
    fs.writeFileSync(filePath, buffer);
    return filePath;
  }

  async translateImage(args = {}) {
    const config = await loadBrowserTranslateConfig();
    if (config?.featureToggles?.enableImageTranslate === false) {
      return { success: false, msg: '图片翻译已关闭' };
    }
    const card = await this.resolveCard(args).catch(() => null);
    const displaySettings = config.displaySettings || {};
    const imageUrl = String(args.imageUrl || args.image_src || '').trim();
    let imagePath = String(args.imagePath || '').trim();
    if (!imagePath && !args.imageData && !args.base64 && imageUrl) {
      imagePath = await this.imageUrlToTempPath(imageUrl, args);
    }
    const result = await translateWorkCtr.translateImage({
      ...args,
      imagePath,
      platform: 'browser',
      targetLang: args.targetLang || args.toLang || displaySettings.languageTarget || 'zh',
      translateConfigNew: buildTranslateConfigNewFromBrowser(config, 'display'),
      messageId: args.messageId || `browser_${Date.now()}`,
    });
    if (!result?.success) return result;
    const translatedText = String(result.data?.translatedContent || '').trim();
    await this.saveRecord({
      card_id: card?.card_id || args.cardId,
      platform: 'Browser',
      page_url: args.pageUrl,
      page_title: args.pageTitle,
      source_type: 'image',
      source_text: imageUrl || args.alt || '[image]',
      translated_text: translatedText,
      image_src: imageUrl,
    }).catch((error) => Log.warn(LOG_PREFIX, 'save image record failed:', error?.message || error));
    return { success: true, data: { ...result.data, translatedText, translatedContent: translatedText } };
  }

  async navigationState(args = {}) {
    const { card, cardId, view } = await this.resolveView(args);
    if (!view) return { success: false, msg: '未找到浏览器会话' };
    const wc = view.webContents;
    return {
      success: true,
      data: {
        cardId,
        url: wc.getURL(),
        title: wc.getTitle(),
        homeUrl: String(card?.platform_url || ''),
        canGoBack: wc.canGoBack(),
        canGoForward: wc.canGoForward(),
      },
    };
  }

  async goBack(args = {}) {
    const { view } = await this.resolveView(args);
    if (!view) return { success: false, msg: '未找到浏览器会话' };
    if (!view.webContents.canGoBack()) return { success: false, msg: '没有可后退的页面' };
    view.webContents.goBack();
    return { success: true };
  }

  async goForward(args = {}) {
    const { view } = await this.resolveView(args);
    if (!view) return { success: false, msg: '未找到浏览器会话' };
    if (!view.webContents.canGoForward()) return { success: false, msg: '没有可前进的页面' };
    view.webContents.goForward();
    return { success: true };
  }

  async reload(args = {}) {
    const { view } = await this.resolveView(args);
    if (!view) return { success: false, msg: '未找到浏览器会话' };
    view.webContents.reload();
    return { success: true };
  }

  async home(args = {}) {
    const { card, view } = await this.resolveView(args);
    if (!view) return { success: false, msg: '未找到浏览器会话' };
    const url = String(args.url || card?.platform_url || '').trim();
    if (!url || url === 'about:blank') return { success: false, msg: '当前会话没有设置 platform_url' };
    await view.webContents.loadURL(url);
    return { success: true, data: { url } };
  }

  async isBrowserCard(args = {}) {
    const cardId = String(args?.cardId || args?.card_id || '').trim();
    if (!cardId) return { success: false, isBrowser: false };
    try {
      const card = await app.sdb.selectOne('cards', { card_id: cardId });
      return { success: true, isBrowser: String(card?.platform || '').trim() === 'Browser' };
    } catch (error) {
      Log.warn(LOG_PREFIX, 'isBrowserCard failed:', error?.message || error);
      return { success: false, isBrowser: false };
    }
  }
}

BrowserCtrController.toString = () => '[class BrowserCtrController]';
module.exports = BrowserCtrController;
