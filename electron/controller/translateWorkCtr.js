'use strict';
const LOG_PREFIX = '[translateWorkCtr.js]';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const { agentChat, agentChatTranslate } = require('../remote/ai');
const { logger: Log } = require('ee-core/log');
const { translateText, translateImage: translateImageMedia, translateVoice: translateVoiceMedia } = require('../remote/media');
const { getConfigJsonStorage } = require('../lib/config-json-storage');
const {
  getDefaultConfigTranslate,
  mergeConfigTranslate,
  getTranslateConfigStorageKey,
  normalizePlatformId,
} = require('../config/default-config-translate');

function normalizeEnglishDialect(v) {
  return v === 'british' ? 'british' : 'american';
}

const TRANSLATE_CACHE_RECEIVE_TABLE = 'translate_cache_receive';
const TRANSLATE_CONFIG_SESSION_TABLE = 'translate_config_session';
const SOURCE_TEXT_PREVIEW_MAX_LEN = 500;
const receiveTranslateInFlightMap = new Map();
const msg_tip_block_chinese = '对不起，翻译结果有中文！您在“发送设置”中开启了“禁止发送中文”。您可以重新翻译或者编辑再发送。如要解除中文限制，请到右侧翻译设置。';
const normalizeSourceTextForCache = (text) =>
  String(text || '')
    .replace(/\s+/g, ' ')
    .trim();

const buildReceiveCacheKey = (sourceNorm, toLang) => {
  const payload = `${sourceNorm}\n${toLang}`;
  return crypto.createHash('sha256').update(payload).digest('hex');
};

const buildSourceTextPreview = (sourceNorm) => {
  if (sourceNorm.length <= SOURCE_TEXT_PREVIEW_MAX_LEN) return sourceNorm;
  return `${sourceNorm.slice(0, SOURCE_TEXT_PREVIEW_MAX_LEN)}...`;
};
const containsChineseText = (text) => /[\u4e00-\u9fff]/.test(String(text || ''));

/**
 * 翻译工作流控制器（文本/语音/图片/AI）。
 * IPC：controller.translateWorkCtr.*
 */
class TranslateWorkCtrController {
  _defaultTranslateConfigNew() {
    return getDefaultConfigTranslate();
  }

  async getTranslateConfigNewResolved(opts = {}) {
    const platform = normalizePlatformId(opts.platform);
    if (!platform) {
      Log.error('[translateWorkCtr.getTranslateConfigNewResolved] platform is required');
      return {};
    }
    const base = this._resolveTranslateConfigNew(null, platform);
    const sessionKey = String(opts.sessionKey || '').trim();
    if (!sessionKey) return base;
    try {
      const row = await app.sdb.selectOne(TRANSLATE_CONFIG_SESSION_TABLE, { session_key: sessionKey });
      const raw = row?.config_json;
      if (!raw) return base;
      const rowObj = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (rowObj.IsIndependentConfig !== true) return base;
      return this._resolveTranslateConfigNew(
        {
          ...base,
          ...rowObj,
          sendSettings: { ...base.sendSettings, ...(rowObj.sendSettings || {}) },
          receiveSettings: { ...base.receiveSettings, ...(rowObj.receiveSettings || {}) },
          uiState: { ...base.uiState, ...(rowObj.uiState || {}) },
          IsIndependentConfig: true,
        },
        platform,
      );
    } catch (err) {
      Log.warn('[translateWorkCtr.getTranslateConfigNewResolved] merge session failed:', err?.message || err);
      return base;
    }
  }

  async saveIndependentTranslateConfigSession(args = {}) {
    const sessionKey = String(args.sessionKey || '').trim();
    const payload = args.payload;
    if (!sessionKey || !payload || typeof payload !== 'object') {
      return { success: false, msg: 'sessionKey or payload missing' };
    }
    try {
      await app.sdb.replace(TRANSLATE_CONFIG_SESSION_TABLE, {
        session_key: sessionKey,
        config_json: JSON.stringify(payload),
        updated_at: Date.now(),
      });
      return { success: true, config: payload };
    } catch (err) {
      Log.error('[translateWorkCtr.saveIndependentTranslateConfigSession]', err);
      return { success: false, msg: err?.message || String(err) };
    }
  }

  async deleteIndependentTranslateConfigSession(args = {}) {
    const sessionKey = String(args.sessionKey || '').trim();
    if (!sessionKey) return { success: false, msg: 'sessionKey missing' };
    try {
      await app.sdb.delete(TRANSLATE_CONFIG_SESSION_TABLE, { session_key: sessionKey });
      return { success: true };
    } catch (err) {
      Log.error('[translateWorkCtr.deleteIndependentTranslateConfigSession]', err);
      return { success: false, msg: err?.message || String(err) };
    }
  }

  _resolveTranslateConfigNew(passedConfig, platform = 'facebook') {
    const p = normalizePlatformId(platform || 'facebook');
    if (passedConfig && typeof passedConfig === 'object') {
      return mergeConfigTranslate(passedConfig);
    }
    try {
      const raw = getConfigJsonStorage().getItem(getTranslateConfigStorageKey(p));
      if (raw && typeof raw === 'object') {
        return mergeConfigTranslate(raw);
      }
    } catch (_) {
      /* ignore */
    }
    return mergeConfigTranslate(null);
  }

  async getDefaultTranslateConfigNew(args = {}) {
    return { success: true, data: this._defaultTranslateConfigNew() };
  }

  async ensureTranslateConfigNewInitialized(args = {}) {
    const source = String(args?.source || 'unknown');
    const platform = normalizePlatformId(args?.platform || 'facebook');
    try {
      const storage = getConfigJsonStorage();
      const storageKey = getTranslateConfigStorageKey(platform);
      const existing = storage.getItem(storageKey);
      const hasValidConfig = !!(existing && typeof existing === 'object');
      if (hasValidConfig) return { success: true, initialized: false, source };
      const defaults = this._defaultTranslateConfigNew();
      const nextConfig = { ...defaults, savedAt: new Date().toISOString() };
      storage.setItem(storageKey, nextConfig);
      return { success: true, initialized: true, source };
    } catch (error) {
      Log.error('[translateWorkCtr.ensureTranslateConfigNewInitialized] failed:', error);
      return { success: false, initialized: false, source, msg: error?.message || String(error) };
    }
  }

  async initCtrOnWebStartup(args = {}) {
    return this.ensureTranslateConfigNewInitialized(args);
  }

  _normalizeLangCode(code, fallback = 'zh') {
    if (!code) return fallback;
    const normalized = String(code).toLowerCase();
    const mapping = { 'zh-cn': 'zh', 'zh-tw': 'zh', 'zh-hk': 'zh', 'en-us': 'en', 'en-gb': 'en' };
    return mapping[normalized] || normalized.split('-')[0] || fallback;
  }

  normalTranslateResultSuccess(translateMsgCacheKey, toLang, sourceText, translatedContent) {
    return {
      translateMsgCacheKey: translateMsgCacheKey != null ? String(translateMsgCacheKey) : '',
      toLang: String(toLang || '').trim(),
      sourceText: String(sourceText ?? ''),
      translatedContent: String(translatedContent || '').trim(),
    };
  }

  async normalTranslate(args = {}) {
    const { content, fyType, scene } = args;
    if (typeof content !== 'string' || !content.trim()) return { success: false, msg: 'content 为空' };
    const sk = String(args.sessionKey || '').trim();
    const platform = normalizePlatformId(args.platform || 'facebook');
    let config;
    if (sk) config = await this.getTranslateConfigNewResolved({ sessionKey: sk, platform });
    else if (args.translateConfigNew && typeof args.translateConfigNew === 'object') config = this._resolveTranslateConfigNew(args.translateConfigNew, platform);
    else config = this._resolveTranslateConfigNew(null, platform);

    const sourceNorm = normalizeSourceTextForCache(content);
    const sourcePreview = buildSourceTextPreview(sourceNorm);
    if (scene === 'receive') {
      const receive = config?.receiveSettings || {};
      const fromLang = this._normalizeLangCode(receive.rec_LanguageSource, 'auto');
      const toLang = this._normalizeLangCode(receive.rec_LanguageTarget, 'zh');
      if (!sourceNorm) return { success: false, msg: 'content 为空' };
      const translateMsgCacheKey = buildReceiveCacheKey(sourceNorm, toLang);
      const now = Date.now();
      try {
        const cached = await app.sdb.selectOne(TRANSLATE_CACHE_RECEIVE_TABLE, { cache_key: translateMsgCacheKey });
        const cachedTranslated = String(cached?.translated_text || '').trim();
        if (cachedTranslated) {
          const hitCount = Number(cached?.hit_count) || 0;
          await app.sdb.update(TRANSLATE_CACHE_RECEIVE_TABLE, { updated_at: now, hit_count: hitCount + 1 }, { cache_key: translateMsgCacheKey });
          return { success: true, data: this.normalTranslateResultSuccess(translateMsgCacheKey, toLang, sourcePreview, cachedTranslated) };
        }
      } catch (error) {
        Log.warn('[translateWorkCtr.receive] cache read failed:', error?.message || error);
      }

      if (receiveTranslateInFlightMap.has(translateMsgCacheKey)) {
        try {
          const inflightTranslated = await receiveTranslateInFlightMap.get(translateMsgCacheKey);
          return { success: true, data: this.normalTranslateResultSuccess(translateMsgCacheKey, toLang, sourcePreview, String(inflightTranslated || '').trim()) };
        } catch (error) {
          Log.warn('[translateWorkCtr.receive] inflight wait failed:', error?.message || error);
        }
      }

      const translatePromise = (async () => {
        const result = await translateText(content.trim(), fromLang, toLang);
        if (!result?.success) throw new Error(result?.msg || 'translate failed');
        const rawTranslated = typeof result.data === 'string' ? result.data : (result.data?.translatedContent || result.data?.translation || result.data?.text || '');
        const translatedText = String(rawTranslated || '').trim();
        if (!translatedText) throw new Error('translatedContent empty');
        try {
          await app.sdb.replace(TRANSLATE_CACHE_RECEIVE_TABLE, {
            cache_key: translateMsgCacheKey,
            to_lang: toLang,
            source_text: sourcePreview,
            translated_text: translatedText,
            hit_count: 1,
            created_at: now,
            updated_at: now,
          });
        } catch (error) {
          Log.warn('[translateWorkCtr.receive] cache write failed:', error?.message || error);
        }
        return translatedText;
      })();

      receiveTranslateInFlightMap.set(translateMsgCacheKey, translatePromise);
      try {
        const translatedText = await translatePromise;
        return { success: true, data: this.normalTranslateResultSuccess(translateMsgCacheKey, toLang, sourcePreview, translatedText) };
      } catch (error) {
        return { success: false, msg: error?.message || '翻译失败' };
      } finally {
        receiveTranslateInFlightMap.delete(translateMsgCacheKey);
      }
    }

    const send = config?.sendSettings || {};
    if (Number(fyType) === 9 && send.send_blockChinese && containsChineseText(content)) {
      return { success: false, msg: '输入框含有中文，被禁止发送' };
    }
    const overrideFrom = args.fromLang;
    const overrideTo = args.toLang;
    const fromLang = overrideFrom != null && String(overrideFrom).trim() !== '' ? this._normalizeLangCode(overrideFrom, 'auto') : this._normalizeLangCode(send.send_languageSource, 'auto');
    const toLang = overrideTo != null && String(overrideTo).trim() !== '' ? this._normalizeLangCode(overrideTo, 'en') : this._normalizeLangCode(send.send_languageTarget, 'en');
    const result = await translateText(content.trim(), fromLang, toLang);
    if (!result?.success) return result;
    const rawTranslated = typeof result.data === 'string' ? result.data : (result.data?.translatedContent || result.data?.translation || result.data?.text || '');
    const translated = String(rawTranslated || '').trim();
    const shouldBlockChinese = !!send.send_blockChinese && args.skipChineseBlock !== true;
    if (shouldBlockChinese && containsChineseText(translated)) return { success: false, msg: msg_tip_block_chinese };
    const sendCacheKey = buildReceiveCacheKey(sourceNorm, toLang);
    return { success: true, data: this.normalTranslateResultSuccess(sendCacheKey, toLang, sourcePreview, translated) };
  }

  async translateVoice(args = {}) {
    const messageId = String(args.messageId || '').trim();
    const format = String(args.format || 'pcm').trim() || 'pcm';
    const rate = Number(args.rate || args.sampleRate || 16000);
    const rawAudioData = String(args.pcmBase64 || args.audioData || '').trim();
    if (!rawAudioData) return { success: false, msg: 'audioData 为空' };

    const scene = args.scene === 'send' ? 'send' : 'receive';
    const sk = String(args.sessionKey || '').trim();
    const platform = normalizePlatformId(args.platform || 'facebook');
    const config = sk ? await this.getTranslateConfigNewResolved({ sessionKey: sk, platform }) : this._resolveTranslateConfigNew(args.translateConfigNew, platform);
    const voiceConfig = scene === 'receive' ? (config?.receiveSettings || {}) : (config?.sendSettings || {});
    const fromLang = this._normalizeLangCode(args.fromLang || (scene === 'receive' ? voiceConfig.rec_LanguageSource : voiceConfig.send_languageSource), 'auto');
    const toLang = this._normalizeLangCode(args.toLang || (scene === 'receive' ? voiceConfig.rec_LanguageTarget : voiceConfig.send_languageTarget), scene === 'receive' ? 'zh' : 'en');

    try {
      let base64Data = rawAudioData;
      if (base64Data.includes('base64,')) base64Data = base64Data.split('base64,')[1] || '';
      else if (base64Data.includes(';base64,')) base64Data = base64Data.split(';base64,')[1] || '';
      if (!base64Data || base64Data.length <= 32) return { success: false, msg: 'audioData 太短或格式错误' };
      const buffer = Buffer.from(base64Data, 'base64');
      const tempDir = path.join(app.getPath('temp'), 'chat365_temp');
      if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
      const safeMessageId = messageId.replace(/[^\w.-]+/g, '_') || 'unknown';
      const tempPath = path.join(tempDir, `fb_voice_${safeMessageId}_${Date.now()}.${format}`);
      fs.writeFileSync(tempPath, buffer);

      Log.info(LOG_PREFIX, '[translateVoice] start:', { messageId, tempPath, bytes: buffer.length, fromLang, toLang, format, rate });
      const result = await translateVoiceMedia(tempPath, fromLang, toLang, format, rate);
      if (!result?.success) return result || { success: false, msg: '语音翻译失败' };

      let rawData = result.data;
      if (typeof rawData === 'string') {
        const text = rawData.trim();
        if (text.startsWith('{') || text.startsWith('[')) {
          try { rawData = JSON.parse(text); } catch (_) {}
        }
      }
      const translatedContent = String(
        typeof rawData === 'string'
          ? rawData
          : (rawData?.translatedContent || rawData?.data?.source || rawData?.source || rawData?.translation || rawData?.text || rawData?.result || rawData?.targetText || '')
      ).trim();
      return { success: true, data: { messageId, fromLang, toLang, format, rate, translatedContent, raw: rawData } };
    } catch (error) {
      Log.error(LOG_PREFIX, '[translateVoice] failed:', error);
      return { success: false, msg: error?.message || '语音翻译异常' };
    }
  }

  async translateImage(args = {}) {
    const messageId = String(args.messageId || '').trim();
    const imagePath = String(args.imagePath || '').trim();
    const rawImageData = String(args.imageData || args.base64 || '').trim();
    if (!imagePath && !rawImageData) return { success: false, msg: 'imageData 为空' };

    const sk = String(args.sessionKey || '').trim();
    const platform = normalizePlatformId(args.platform || 'facebook');
    const config = sk ? await this.getTranslateConfigNewResolved({ sessionKey: sk, platform }) : this._resolveTranslateConfigNew(args.translateConfigNew, platform);
    const receive = config?.receiveSettings || {};
    const fromLang = this._normalizeLangCode(args.fromLang || receive.rec_LanguageSource, 'auto');
    const toLang = this._normalizeLangCode(args.toLang || args.targetLang || receive.rec_LanguageTarget, 'zh');

    try {
      let finalPath = imagePath;
      if (!finalPath) {
        let base64Data = rawImageData;
        let ext = 'png';
        const dataUrlMatch = base64Data.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.*)$/);
        if (dataUrlMatch) {
          ext = String(dataUrlMatch[1] || 'png').replace(/[^\w.-]+/g, '') || 'png';
          base64Data = dataUrlMatch[2] || '';
        } else if (base64Data.includes('base64,')) {
          base64Data = base64Data.split('base64,')[1] || '';
        }
        if (!base64Data || base64Data.length <= 64) return { success: false, msg: 'imageData 太短或格式错误' };
        const buffer = Buffer.from(base64Data, 'base64');
        const tempDir = path.join(app.getPath('temp'), 'chat365_temp');
        if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
        const safeMessageId = messageId.replace(/[^\w.-]+/g, '_') || 'unknown';
        const tempPath = path.join(tempDir, `fb_image_${safeMessageId}_${Date.now()}.${ext}`);
        fs.writeFileSync(tempPath, buffer);
        finalPath = tempPath;
      }

      Log.info(LOG_PREFIX, '[translateImage] start:', { messageId, imagePath: finalPath, fromLang, toLang });
      const result = await translateImageMedia(finalPath, fromLang, toLang);
      if (!result?.success) return result || { success: false, msg: '图片翻译失败' };
      let rawData = result.data;
      if (typeof rawData === 'string') {
        const text = rawData.trim();
        if (text.startsWith('{') || text.startsWith('[')) {
          try { rawData = JSON.parse(text); } catch (_) {}
        }
      }
      const translatedContent = String(
        typeof rawData === 'string'
          ? rawData
          : (rawData?.sumDst || rawData?.translatedContent || rawData?.translation || rawData?.text || rawData?.result || rawData?.targetText || rawData?.data?.sumDst || rawData?.data?.translatedContent || '')
      ).trim();
      return { success: true, data: { messageId, fromLang, toLang, translatedContent, raw: rawData } };
    } catch (error) {
      Log.error(LOG_PREFIX, '[translateImage] failed:', error);
      return { success: false, msg: error?.message || '图片翻译异常' };
    }
  }

  async aiTranslatePolishAndSuggest(args = {}) {
    Log.info(LOG_PREFIX, 'ai翻译润色版[translateWorkCtr.aiTranslatePolishAndSuggest] args:', args);
    const { content, history, suggestionCount, translateConfigNew } = args;
    if (typeof content !== 'string' || !content.trim()) return { success: false, msg: 'content 为空' };
    const sk = String(args.sessionKey || '').trim();
    const platform = normalizePlatformId(args.platform || 'facebook');
    const config = sk ? await this.getTranslateConfigNewResolved({ sessionKey: sk, platform }) : this._resolveTranslateConfigNew(translateConfigNew, platform);
    const send = config?.sendSettings || {};
    const modelName = send.send_ai_LanguageChannel || 'Gemini';
    const targetLanguage = this._normalizeLangCode(send.send_languageTarget, 'en');
    const safeSuggestionCount = Number.isFinite(Number(suggestionCount)) ? Math.max(0, Number(suggestionCount)) : 0;
    const useEmotion = !!send.send_ai_emotionToggle;
    const params = {
      content: content.trim(),
      history: Array.isArray(history) ? history : [],
      tone: useEmotion ? (send.send_ai_tone || 'friendly') : 'friendly',
      theme: useEmotion ? (send.send_ai_theme || 'general') : 'general',
      role: useEmotion ? (send.send_ai_role || 'assistant') : 'assistant',
      targetLanguage,
      modelName,
      suggestionCount: safeSuggestionCount,
    };
    if (targetLanguage === 'en') params.englishDialect = normalizeEnglishDialect(send.send_englishDialect);
    const result = await agentChat(params);
    if (!result?.success) return result;
    const data = result.data || {};
    const blockChinese = !!send.send_blockChinese;
    const finalContent = typeof data.content === 'string' ? data.content : '';
    const finalSuggestions = Array.isArray(data.suggestions) ? data.suggestions.filter((s) => typeof s === 'string') : [];
    if (blockChinese) {
      if (containsChineseText(finalContent)) return { success: false, msg: msg_tip_block_chinese };
      if (finalSuggestions.some((s) => containsChineseText(s))) return { success: false, msg: msg_tip_block_chinese };
    }
    return { success: true, data: { content: finalContent, suggestions: finalSuggestions } };
  }

  async aiTranslateSimple(args = {}) {
    Log.info(LOG_PREFIX, 'ai翻译简单版[translateWorkCtr.aiTranslateSimple] args:', args);
    const { content, history, translateConfigNew } = args;
    if (typeof content !== 'string' || !content.trim()) return { success: false, msg: 'content 为空' };
    const sk = String(args.sessionKey || '').trim();
    const platform = normalizePlatformId(args.platform || 'facebook');
    const config = sk ? await this.getTranslateConfigNewResolved({ sessionKey: sk, platform }) : this._resolveTranslateConfigNew(translateConfigNew, platform);
    const send = config?.sendSettings || {};
    const modelName = args.modelName != null && String(args.modelName).trim() !== '' ? String(args.modelName).trim() : send.send_ai_LanguageChannel || 'Gemini';
    const targetLanguage = args.targetLanguage != null && String(args.targetLanguage).trim() !== '' ? this._normalizeLangCode(args.targetLanguage, 'en') : this._normalizeLangCode(send.send_languageTarget, 'en');
    const validationLevel = args.validationLevel != null && String(args.validationLevel).trim() !== '' ? String(args.validationLevel).trim() : 'rules';
    const params = { content: content.trim(), targetLanguage, validationLevel, modelName, history: Array.isArray(history) ? history : [] };
    if (targetLanguage === 'en') {
      params.englishDialect = args.englishDialect != null && String(args.englishDialect).trim() !== '' ? normalizeEnglishDialect(args.englishDialect) : normalizeEnglishDialect(send.send_englishDialect);
    }
    const result = await agentChatTranslate(params);
    if (!result?.success) return result;
    const data = result.data || {};
    const finalContent = typeof data.translatedContent === 'string' ? data.translatedContent.trim() : '';
    if (!finalContent) return { success: false, msg: 'translatedContent 为空' };
    const blockChinese = !!send.send_blockChinese;
    if (blockChinese && containsChineseText(finalContent)) return { success: false, msg: msg_tip_block_chinese };
    return { success: true, data: { content: finalContent, suggestions: [] } };
  }

  async echo(args = {}) {
    return {
      status: true,
      message: 'controller.translateWorkCtr.echo ok',
      data: { serverTime: new Date().toISOString(), payload: args },
    };
  }

  async pushToFrontend(args = {}) {
    const payload = {
      from: 'controller.translateWorkCtr.pushToFrontend',
      time: new Date().toISOString(),
      data: args,
    };
    const focused = BrowserWindow.getFocusedWindow();
    const targetWin = focused || BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
    if (!targetWin || !targetWin.webContents) return { status: false, message: 'no active window to push' };
    targetWin.webContents.send('translate-work-main-push', payload);
    return { status: true, message: 'push sent', data: payload };
  }
}

TranslateWorkCtrController.toString = () => '[class TranslateWorkCtrController]';
module.exports = TranslateWorkCtrController;
