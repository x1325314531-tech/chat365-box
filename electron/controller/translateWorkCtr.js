'use strict';
const LOG_PREFIX = '[translateWorkCtr.js]';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const { agentChat, agentChatTranslate } = require('../remote/ai');
const { logger: Log } = require('ee-core/log');
const { translateText, translateImage: translateImageMedia, translateVoice: translateVoiceMedia } = require('../remote/media');
const translateByMicrosoftEdge = require('../remote/translateByMicrosoftEdge');
const translateByGoogleChrome = require('../remote/translateByGoogleChrome');
const { getConfigJsonStorage } = require('../lib/config-json-storage');
const {
  getDefaultConfigTranslate,
  getTranslateConfigStorageKey,
  normalizePlatformId,
} = require('../config/default-config-translate');
const { getDefaultBrowserTranslateConfig } = require('../config/default-config-browser-translate');
const {
  resolvePlatformConfig,
  resolveTranslateConfigNew,
} = require('../lib/translate-config-resolver');

function normalizeEnglishDialect(v) {
  return v === 'british' ? 'british' : 'american';
}

const TRANSLATE_CACHE_RECEIVE_TABLE = 'translate_cache_receive';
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
    return resolveTranslateConfigNew(opts);
  }

  _resolveTranslateConfigNew(passedConfig, platform = 'facebook') {
    return resolvePlatformConfig(passedConfig, platform);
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
      const defaults = platform === 'browser'
        ? getDefaultBrowserTranslateConfig()
        : this._defaultTranslateConfigNew();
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
    // if (!code) return fallback;
    // const normalized = String(code).toLowerCase();
    // const mapping = { 'zh-cn': 'zh', 'zh-tw': 'zh-tw', 'zh-hk': 'zh-tw', 'en-us': 'en', 'en-gb': 'en' };
    // return mapping[normalized] || normalized.split('-')[0] || fallback;
    if (!code) return fallback;
    return String(code).trim();//不修改大小写和替换，完全跟接口一致！``
  }

  normalTranslateResultSuccess(translateMsgCacheKey, toLang, sourceText, translatedContent) {
    return {
      translateMsgCacheKey: translateMsgCacheKey != null ? String(translateMsgCacheKey) : '',
      toLang: String(toLang || '').trim(),
      sourceText: String(sourceText ?? ''),
      translatedContent: String(translatedContent || '').trim(),
    };
  }

  /** 只读取接收翻译缓存，不触发新的翻译请求。 */
  async getReceiveTranslateCache(args = {}) {
    const content = String(args.content || '').trim();
    if (!content) return { success: false, found: false, msg: 'content 为空' };
    if (!app.sdb) return { success: false, found: false, msg: 'database unavailable' };

    const sk = String(args.sessionKey || '').trim();
    const platform = normalizePlatformId(args.platform || 'facebook');
    let config;
    if (sk) config = await this.getTranslateConfigNewResolved({ sessionKey: sk, platform });
    else if (args.translateConfigNew && typeof args.translateConfigNew === 'object') {
      config = this._resolveTranslateConfigNew(args.translateConfigNew, platform);
    } else config = this._resolveTranslateConfigNew(null, platform);

    const sourceNorm = normalizeSourceTextForCache(content);
    const sourcePreview = buildSourceTextPreview(sourceNorm);
    const receive = config?.receiveSettings || {};
    const toLang =
      args.toLang != null && String(args.toLang).trim() !== ''
        ? this._normalizeLangCode(args.toLang, 'zh')
        : this._normalizeLangCode(receive.rec_LanguageTarget, 'zh');
    const translateMsgCacheKey = buildReceiveCacheKey(sourceNorm, toLang);

    try {
      const cached = await app.sdb.selectOne(TRANSLATE_CACHE_RECEIVE_TABLE, {
        cache_key: translateMsgCacheKey,
      });
      const translatedContent = String(cached?.translated_text || '').trim();
      if (!translatedContent) {
        return { success: true, found: false, data: null };
      }
      return {
        success: true,
        found: true,
        data: this.normalTranslateResultSuccess(
          translateMsgCacheKey,
          toLang,
          sourcePreview,
          translatedContent,
        ),
      };
    } catch (error) {
      Log.warn('[translateWorkCtr.getReceiveTranslateCache] failed:', error?.message || error);
      return { success: false, found: false, msg: error?.message || String(error) };
    }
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
      const fromLang =
        args.fromLang != null && String(args.fromLang).trim() !== ''
          ? this._normalizeLangCode(args.fromLang, 'auto')
          : this._normalizeLangCode(receive.rec_LanguageSource, 'auto');
      const toLang =
        args.toLang != null && String(args.toLang).trim() !== ''
          ? this._normalizeLangCode(args.toLang, 'zh')
          : this._normalizeLangCode(receive.rec_LanguageTarget, 'zh');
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

      let translatePromise = receiveTranslateInFlightMap.get(translateMsgCacheKey);
      if (!translatePromise) {
        translatePromise = (async () => {
          const result = await translateText(content.trim(), fromLang, toLang, args.translatePlatform);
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
        translatePromise.finally(() => {
          receiveTranslateInFlightMap.delete(translateMsgCacheKey);
        });
      }

      try {
        const translatedText = await translatePromise;
        return { success: true, data: this.normalTranslateResultSuccess(translateMsgCacheKey, toLang, sourcePreview, translatedText) };
      } catch (error) {
        return { success: false, msg: error?.message || '翻译失败' };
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
    const result = await translateText(content.trim(), fromLang, toLang, args.translatePlatform);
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
      Log.info(LOG_PREFIX, '[translateVoice] rawData', rawData);

      if (typeof rawData === 'string') {
        const text = rawData.trim();
        if (text.startsWith('{') || text.startsWith('[')) {
          try { rawData = JSON.parse(text); } catch (_) { }
        }
      }
      const translatedContent = String(
        typeof rawData === 'string'
          ? rawData
          : (rawData?.translatedContent || rawData?.data?.target || rawData?.target || rawData?.translation || rawData?.text || rawData?.result || rawData?.targetText || '')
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

  /**
   * 写入 translate_cache_receive（与 normalTranslate scene=receive 相同 key 规则）。
   * content：气泡原文；translatedContent：接收侧展示译文；toLang 可省略（取接收设置 rec_LanguageTarget）。
   */
  async saveReceiveTranslateCache(args = {}) {
    const content = String(args.content || '').trim();
    const translatedText = String(args.translatedContent || '').trim();
    if (!content || !translatedText) return { success: false, msg: 'content 或 translatedContent 为空' };
    if (!app.sdb) return { success: false, msg: 'database unavailable' };

    const sk = String(args.sessionKey || '').trim();
    const platform = normalizePlatformId(args.platform || 'facebook');
    let config;
    if (sk) config = await this.getTranslateConfigNewResolved({ sessionKey: sk, platform });
    else if (args.translateConfigNew && typeof args.translateConfigNew === 'object') {
      config = this._resolveTranslateConfigNew(args.translateConfigNew, platform);
    } else config = this._resolveTranslateConfigNew(null, platform);

    const sourceNorm = normalizeSourceTextForCache(content);
    if (!sourceNorm) return { success: false, msg: 'content 为空' };
    const receive = config?.receiveSettings || {};
    const toLang =
      args.toLang != null && String(args.toLang).trim() !== ''
        ? this._normalizeLangCode(args.toLang, 'zh')
        : this._normalizeLangCode(receive.rec_LanguageTarget, 'zh');
    const translateMsgCacheKey = buildReceiveCacheKey(sourceNorm, toLang);
    const sourcePreview = buildSourceTextPreview(sourceNorm);
    const now = Date.now();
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
      return {
        success: true,
        data: this.normalTranslateResultSuccess(translateMsgCacheKey, toLang, sourcePreview, translatedText),
      };
    } catch (error) {
      Log.warn('[translateWorkCtr.saveReceiveTranslateCache] failed:', error?.message || error);
      return { success: false, msg: error?.message || String(error) };
    }
  }

  /**
   * X 帖子批量翻译：走 Microsoft Edge 翻译接口（主进程请求，规避页面 CORS）。
   * @param {{ texts?: string[], toLang?: string }} args
   */
  async translateBatchByMicrosoftEdge(args = {}) {
    const texts = Array.isArray(args.texts) ? args.texts : [];
    const toLang = args.toLang != null ? String(args.toLang).trim() : 'zh';
    if (!texts.length) {
      return { success: true, data: { translations: [] } };
    }
    const result = await translateByMicrosoftEdge.translateBatch(texts, { toLang });
    if (!result?.success) {
      return { success: false, msg: result?.msg || 'Microsoft 翻译失败' };
    }
    return {
      success: true,
      data: {
        translations: Array.isArray(result.data) ? result.data : [],
        provider: 'microsoft',
        toLang: translateByMicrosoftEdge.mapToMicrosoftLang(toLang),
      },
    };
  }

  /**
   * 批量翻译：走 Google Chrome translateHtml 接口（主进程请求，规避页面 CORS）。
   * @param {{ texts?: string[], fromLang?: string, toLang?: string }} args
   */
  async translateBatchByGoogleChrome(args = {}) {
    const texts = Array.isArray(args.texts) ? args.texts : [];
    const fromLang = args.fromLang != null ? String(args.fromLang).trim() : '';
    const toLang = args.toLang != null ? String(args.toLang).trim() : 'zh';
    if (!texts.length) {
      return { success: true, data: { translations: [] } };
    }
    const result = await translateByGoogleChrome.translateBatch(texts, { fromLang, toLang });
    if (!result?.success) {
      return { success: false, msg: result?.msg || 'Google 翻译失败' };
    }
    return {
      success: true,
      data: {
        translations: Array.isArray(result.data) ? result.data : [],
        provider: 'google',
        toLang: translateByGoogleChrome.mapToGoogleLang(toLang),
      },
    };
  }

  /**
   * 批量翻译：先 Microsoft Edge，失败再 Google Chrome。
   * @param {{ texts?: string[], fromLang?: string, toLang?: string }} args
   */
  async translateBatchByMicrosoftOrGoogle(args = {}) {
    try {
      const microsoftResult = await this.translateBatchByMicrosoftEdge(args);
      if (microsoftResult?.success) return microsoftResult;
    } catch (_) {
      // Microsoft 异常时改走 Google
    }
    return this.translateBatchByGoogleChrome(args);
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
