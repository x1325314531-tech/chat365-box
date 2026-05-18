'use strict';
const LOG_PREFIX = '[facebookCtr.js]';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const { agentChat, agentChatTranslate } = require('../remote/ai');
const { logger: Log } = require('ee-core/log');
const { translateText, translateImage: translateImageMedia, translateVoice: translateVoiceMedia } = require('../remote/media');
const { getConfigJsonStorage } = require('../lib/config-json-storage');
const request = require('../utils/request');

const TRANSLATE_CONFIG_NEW_V2_KEY = 'translateConfigNewV2';

function normalizeEnglishDialect(v) {
  return v === 'british' ? 'british' : 'american';
}

const FB_RECEIVE_TRANSLATE_CACHE_TABLE = 'fb_translate_cache_receive';
const TRANSLATE_CONFIG_SESSION_TABLE = 'translate_config_session';
const FB_USER_PERSONA_TABLE = 'fb_user_persona';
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
 * FaceBook 平台主进程侧能力（Ctr = controller 缩写，与 electron/scripts/FaceBook.js 注入脚本区分）。
 * IPC：controller.facebookCtr.*
 */
class FacebookCtrController {
  _defaultTranslateConfigNew() {
    return {
      schemaVersion: 2,
      sendSettings: {
        send_blockChinese: true,
        send_languageSource: 'auto',
        send_languageTarget: 'en',
        send_normal_LanguageChannel: 'Baidu',
        send_ai_LanguageChannel: 'Gemini',
        send_ai_historyCountToggle: false,
        send_ai_historyCount: 3,
        send_ai_emotionToggle: false,
        send_ai_tone: 'friendly',
        send_ai_theme: 'general',
        send_ai_role: 'assistant',
        send_englishDialect: 'american',
      },
      receiveSettings: {
        rec_LanguageChannel: 'Baidu',
        rec_LanguageSource: 'auto',
        rec_LanguageTarget: 'zh',
        rec_showTranslateConfigEntry: true,
        rec_auto_translate: true,
      },
      savedAt: '2026-04-30T09:05:47.468Z',
      uiState: {
        facebookFyType: 2,
        independentTranslateEnabled: false,
      },
      IsIndependentConfig: false,
    };
  }

  /**
   * 读取 config.json 中的 translateConfigNew（base）；若传入 sessionKey，则按 session_key 查 session.db。
   * 仅当该行 config_json 内 IsIndependentConfig === true 时，返回 base 与会话 JSON 的合并结果；否则返回 base。
   * opts.sessionKey：fb_${userId}_${getContent_ChatId_CurrentChat()}
   */
  async getTranslateConfigNewResolved(opts = {}) {
    const base = this._resolveTranslateConfigNew(null);
    const sessionKey = String(opts.sessionKey || '').trim();
    if (!sessionKey) return base;
    try {
      const row = await app.sdb.selectOne(TRANSLATE_CONFIG_SESSION_TABLE, { session_key: sessionKey });
      const raw = row?.config_json;
      if (!raw) return base;
      const rowObj = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (rowObj.IsIndependentConfig !== true) return base;
      return this._resolveTranslateConfigNew({
        ...base,
        ...rowObj,
        sendSettings: { ...base.sendSettings, ...(rowObj.sendSettings || {}) },
        receiveSettings: { ...base.receiveSettings, ...(rowObj.receiveSettings || {}) },
        uiState: { ...base.uiState, ...(rowObj.uiState || {}) },
        IsIndependentConfig: true,
      });
    } catch (err) {
      Log.warn('[facebookCtr.getTranslateConfigNewResolved] merge session failed:', err?.message || err);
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
      return { success: true };
    } catch (err) {
      Log.error('[facebookCtr.saveIndependentTranslateConfigSession]', err);
      return { success: false, msg: err?.message || String(err) };
    }
  }

  /** 取消独立翻译时移除 session.db 中该会话的快照 */
  async deleteIndependentTranslateConfigSession(args = {}) {
    const sessionKey = String(args.sessionKey || '').trim();
    if (!sessionKey) return { success: false, msg: 'sessionKey missing' };
    try {
      await app.sdb.delete(TRANSLATE_CONFIG_SESSION_TABLE, { session_key: sessionKey });
      return { success: true };
    } catch (err) {
      Log.error('[facebookCtr.deleteIndependentTranslateConfigSession]', err);
      return { success: false, msg: err?.message || String(err) };
    }
  }

  _resolveTranslateConfigNew(passedConfig) {
    const defaults = this._defaultTranslateConfigNew();
    const mergeWithDefaults = (cfg) => ({
      ...defaults,
      ...(cfg || {}),
      sendSettings: {
        ...defaults.sendSettings,
        ...((cfg && cfg.sendSettings) || {}),
      },
      receiveSettings: {
        ...defaults.receiveSettings,
        ...((cfg && cfg.receiveSettings) || {}),
      },
      uiState: {
        ...defaults.uiState,
        ...((cfg && cfg.uiState) || {}),
      },
    });

    if (passedConfig && typeof passedConfig === 'object') {
      return mergeWithDefaults(passedConfig);
    }
    try {
      const raw = getConfigJsonStorage().getItem(TRANSLATE_CONFIG_NEW_V2_KEY);
      if (raw && typeof raw === 'object') {
        return mergeWithDefaults(raw);
      }
    } catch (_) {
      /* ignore */
    }
    return mergeWithDefaults(null);
  }

  async getDefaultTranslateConfigNew(args = {}) {
    return {
      success: true,
      data: this._defaultTranslateConfigNew(),
    };
  }

  async ensureTranslateConfigNewInitialized(args = {}) {
    const source = String(args?.source || 'unknown');
    try {
      const storage = getConfigJsonStorage();
      const existing = storage.getItem(TRANSLATE_CONFIG_NEW_V2_KEY);
      const hasValidConfig = !!(existing && typeof existing === 'object');
      if (hasValidConfig) {
        return { success: true, initialized: false, source };
      }
      const defaults = this._defaultTranslateConfigNew();
      const nextConfig = {
        ...defaults,
        savedAt: new Date().toISOString(),
      };
      storage.setItem(TRANSLATE_CONFIG_NEW_V2_KEY, nextConfig);
      return { success: true, initialized: true, source };
    } catch (error) {
      Log.error('[facebookCtr.ensureTranslateConfigNewInitialized] failed:', error);
      return { success: false, initialized: false, source, msg: error?.message || String(error) };
    }
  }
  async initCtrOnWebStartup(args = {}) {
     return await this.ensureTranslateConfigNewInitialized(args);
  }

  /**
   * 按线程 ChatId（appId）批量读取本地画像摘要，供 Messenger 列表首屏渲染。
   * ipc.invoke('controller.facebookCtr.getFbUserPersonaSummariesByAppIds', { appIds: string[] })
   */
  async getFbUserPersonaSummariesByAppIds(args = {}) {
    const appIds = Array.isArray(args.appIds)
      ? args.appIds.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    if (!appIds.length) {
      return { success: true, data: [] };
    }
    const data = [];
    try {
      for (const appId of appIds) {
        const row = await app.sdb.selectOne(FB_USER_PERSONA_TABLE, { app_id: appId });
        const nick = String(row?.nick_name || '').trim();
        if (nick) {
          data.push({ appId, nickName: nick });
        }
      }
      return { success: true, data };
    } catch (err) {
      Log.error('[facebookCtr.getFbUserPersonaSummariesByAppIds]', err);
      return { success: false, data: [], msg: err?.message || String(err) };
    }
  }

  /**
   * 按会话线程 app_id 写入/更新本地 `fb_user_persona.nick_name`（存在则 update，不存在则 insert 最小行）。
   * ipc.invoke('controller.facebookCtr.upsertFbUserPersonaNickName', { appId, nickName })
   */
  async upsertFbUserPersonaNickName(args = {}) {
    const appId = String(args.appId || args.app_id || '').trim();
    const nickName = String(args.nickName || args.nickname || args.nick_name || '').trim();
    if (!appId) {
      return { success: false, msg: 'appId missing' };
    }
    if (!nickName) {
      return { success: false, msg: 'nickName missing' };
    }
    const now = Date.now();
    const userId = args.userId != null && String(args.userId).trim() !== '' ? String(args.userId).trim() : '';
    try {
      const row = await app.sdb.selectOne(FB_USER_PERSONA_TABLE, { app_id: appId });
      if (row) {
        await app.sdb.update(
          FB_USER_PERSONA_TABLE,
          { nick_name: nickName, opt_time: now, sync_time: now },
          { app_id: appId },
        );
        return { success: true, mode: 'update' };
      }
      await app.sdb.insert(FB_USER_PERSONA_TABLE, {
        app_id: appId,
        nick_name: nickName,
        profile_data: '{}',
        user_id: userId,
        chat_id: appId,
        opt_time: now,
        sync_time: now,
      });
      return { success: true, mode: 'insert' };
    } catch (err) {
      Log.error('[facebookCtr.upsertFbUserPersonaNickName]', err);
      return { success: false, msg: err?.message || String(err) };
    }
  }

  /**
   * 拉取远端画像列表并写入 fb_user_persona；走主进程 request（box-token 与前端一致）。
   * ipc.invoke('controller.facebookCtr.listFbProfilesAndSyncDb', { appIds, userId? })
   */
  async listFbProfilesAndSyncDb(args = {}) {
    const appIds = Array.isArray(args.appIds)
      ? args.appIds.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    if (!appIds.length) {
      return { success: true, data: [] };
    }
    let apiData = [];
    try {
      const res = await request.post('/app/profiles/listProfiles', {
        appIds,
        platform: 'FaceBook',
      });
      if (res && res.code === 200 && Array.isArray(res.data)) {
        apiData = res.data;
      } else {
        return {
          success: false,
          data: [],
          msg: res?.msg || res?.message || 'listProfiles 未返回成功',
        };
      }
    } catch (err) {
      Log.error('[facebookCtr.listFbProfilesAndSyncDb] request', err);
      return { success: false, data: [], msg: err?.message || String(err) };
    }

    const now = Date.now();
    const userId = args.userId != null && String(args.userId).trim() !== '' ? String(args.userId).trim() : '';
    const bulkRows = [];
    for (const p of apiData) {
      const appId = String(p.appId || '').trim();
      if (!appId) continue;
      const nickName = String(p.nickName || '').trim();
      bulkRows.push({
        app_id: appId,
        nick_name: nickName,
        profile_data: JSON.stringify(p),
        user_id: userId,
        chat_id: appId,
        opt_time: now,
        sync_time: now,
      });
    }
    if (bulkRows.length) {
      try {
        await app.sdb.bulkReplace(FB_USER_PERSONA_TABLE, bulkRows);
      } catch (err) {
        Log.error('[facebookCtr.listFbProfilesAndSyncDb] bulkReplace', err);
        return { success: false, data: apiData, msg: err?.message || String(err) };
      }
    }
    return { success: true, data: apiData };
  }

  _normalizeLangCode(code, fallback = 'zh') {
    if (!code) return fallback;
    const normalized = String(code).toLowerCase(); 
    const mapping = {
      'zh-cn': 'zh',
      'zh-tw': 'zh',
      'zh-hk': 'zh',
      'en-us': 'en',
      'en-gb': 'en',
    };
    return mapping[normalized] || normalized.split('-')[0] || fallback;
  }

  /**
   * normalTranslate 成功时统一封装 `data` 中与缓存维度一致的字段（便于日志/埋点/扩展）。
   * @param {string} translateMsgCacheKey sha256(normalize(source)+'\\n'+toLang)
   * @param {string} toLang 目标语言编码
   * @param {string} sourceText 与落库/展示一致的原文预览（规范化或截断）
   * @param {string} translatedContent 译文
   * @returns {{ translateMsgCacheKey: string, toLang: string, sourceText: string, translatedContent: string }}
   */
  normalTranslateResultSuccess(translateMsgCacheKey, toLang, sourceText, translatedContent) {
    return {
      translateMsgCacheKey: translateMsgCacheKey != null ? String(translateMsgCacheKey) : '',
      toLang: String(toLang || '').trim(),
      sourceText: String(sourceText ?? ''),
      translatedContent: String(translatedContent || '').trim(),
    };
  }

  /**
   * Messenger 发送前翻译：读取本地 AI 翻译配置并调用 {@link ../remote/ai.js} `agentChatTranslate`
   * ipc.invoke('controller.facebookCtr.normalTranslate', { content, sessionKey?, scene?, ... })
   * - 有 sessionKey：始终以 getTranslateConfigNewResolved 为准（仅当 DB 中该会话 config_json.IsIndependentConfig === true 时合并会话配置，否则等同全局 translateConfigNewV2），忽略前端传入的 translateConfigNew，避免与持久化不一致。
   * - 无 sessionKey：可用 translateConfigNew 临时覆盖；否则读全局配置文件。
   * scene === 'receive' 时用 receiveSettings；否则用 sendSettings。
   * @returns {Promise<{success:boolean,data?:{translatedContent:string,translateMsgCacheKey?:string,toLang?:string,sourceText?:string},msg?:string}>}
   */
  async normalTranslate(args = {}) {
    const { content, fyType, scene } = args;
    //Log.info('[facebookCtr.normalTranslate] args:', content);//打印翻译！！
    if (typeof content !== 'string' || !content.trim()) {
      return { success: false, msg: 'content 为空' };
    }
    const sk = String(args.sessionKey || '').trim();
    let config;
    if (sk) {
      config = await this.getTranslateConfigNewResolved({ sessionKey: sk });
    } else if (args.translateConfigNew && typeof args.translateConfigNew === 'object') {
      config = this._resolveTranslateConfigNew(args.translateConfigNew);
    } else {
      config = this._resolveTranslateConfigNew();
    }
    /** 原文规范化与预览：收发共用；`translateMsgCacheKey` 仍须在各自分支用对应 `toLang` 生成。 */
    const sourceNorm = normalizeSourceTextForCache(content);
    const sourcePreview = buildSourceTextPreview(sourceNorm);
    if (scene === 'receive') {//接收消息翻译
      const receive = config?.receiveSettings || {};
      const fromLang = this._normalizeLangCode(receive.rec_LanguageSource, 'auto');
      const toLang = this._normalizeLangCode(receive.rec_LanguageTarget, 'zh');
      // 中文注释：缓存主键使用 sha256(normalize(source_text) + '\n' + normalized_to_lang)
      // 中文注释：当前先按“逐条检索”实现，后续如有需要可扩展为批量查询。
      if (!sourceNorm) return { success: false, msg: 'content 为空' };
      const translateMsgCacheKey = buildReceiveCacheKey(sourceNorm, toLang);
      const now = Date.now();

      try {
        const cached = await app.sdb.selectOne(FB_RECEIVE_TRANSLATE_CACHE_TABLE, { cache_key: translateMsgCacheKey });
        const cachedTranslated = String(cached?.translated_text || '').trim();
        if (cachedTranslated) {
          // 命中缓存时刷新 updated_at 并累计命中次数，方便后续做统计/LRU。
          const hitCount = Number(cached?.hit_count) || 0;
          await app.sdb.update(
            FB_RECEIVE_TRANSLATE_CACHE_TABLE,
            { updated_at: now, hit_count: hitCount + 1 },
            { cache_key: translateMsgCacheKey }
          );
          return {
            success: true,
            data: this.normalTranslateResultSuccess(translateMsgCacheKey, toLang, sourcePreview, cachedTranslated),
          };
        }
      } catch (error) {
        Log.warn('[facebookCtr.receive] cache read failed:', error?.message || error);
      }

      if (receiveTranslateInFlightMap.has(translateMsgCacheKey)) {
        try {
          const inflightTranslated = await receiveTranslateInFlightMap.get(translateMsgCacheKey);
          return {
            success: true,
            data: this.normalTranslateResultSuccess(
              translateMsgCacheKey,
              toLang,
              sourcePreview,
              String(inflightTranslated || '').trim(),
            ),
          };
        } catch (error) {
          Log.warn('[facebookCtr.receive] inflight wait failed:', error?.message || error);
        }
      }

      const translatePromise = (async () => {
        const result = await translateText(content.trim(), fromLang, toLang);
        if (!result?.success) {
          throw new Error(result?.msg || 'translate failed');
        }
        const rawTranslated = typeof result.data === 'string'
          ? result.data
          : (result.data?.translatedContent || result.data?.translation || result.data?.text || '');
        const translatedText = String(rawTranslated || '').trim();
        if (!translatedText) {
          throw new Error('translatedContent empty');
        }

        try {
          await app.sdb.replace(FB_RECEIVE_TRANSLATE_CACHE_TABLE, {
            cache_key: translateMsgCacheKey,
            to_lang: toLang,
            source_text: sourcePreview,
            translated_text: translatedText,
            hit_count: 1,
            created_at: now,
            updated_at: now,
          });
        } catch (error) {
          Log.warn('[facebookCtr.receive] cache write failed:', error?.message || error);
        }

        return translatedText;
      })();

      receiveTranslateInFlightMap.set(translateMsgCacheKey, translatePromise);
      try {
        const translatedText = await translatePromise;
        return {
          success: true,
          data: this.normalTranslateResultSuccess(translateMsgCacheKey, toLang, sourcePreview, translatedText),
        };
      } catch (error) {
        return { success: false, msg: error?.message || '翻译失败' };
      } finally {
        receiveTranslateInFlightMap.delete(translateMsgCacheKey);
      }
    }//end of receive

    const send = config?.sendSettings || {};
    if (Number(fyType) === 9 && send.send_blockChinese && containsChineseText(content)) {
      return { success: false, msg: '输入框含有中文，被禁止发送' };
    }
    const overrideFrom = args.fromLang;
    const overrideTo = args.toLang;
    const fromLang =
      overrideFrom != null && String(overrideFrom).trim() !== ''
        ? this._normalizeLangCode(overrideFrom, 'auto')
        : this._normalizeLangCode(send.send_languageSource, 'auto');
    const toLang =
      overrideTo != null && String(overrideTo).trim() !== ''
        ? this._normalizeLangCode(overrideTo, 'en')
        : this._normalizeLangCode(send.send_languageTarget, 'en');
    const result = await translateText(content.trim(), fromLang, toLang);
    if (!result?.success) return result;
    const rawTranslated = typeof result.data === 'string'
      ? result.data
      : (result.data?.translatedContent || result.data?.translation || result.data?.text || '');
    const translated = String(rawTranslated || '').trim();
    const shouldBlockChinese = !!send.send_blockChinese && args.skipChineseBlock !== true;
    if (shouldBlockChinese && containsChineseText(translated)) {
      return { success: false, msg: msg_tip_block_chinese };
    }
    const sendCacheKey = buildReceiveCacheKey(sourceNorm, toLang);
    return {
      success: true,
      data: this.normalTranslateResultSuccess(sendCacheKey, toLang, sourcePreview, translated),
    };
  }//end of normalTranslate


  /**
   * Messenger 语音翻译：页面侧传 PCM base64，主进程落临时文件后调用 remote/media.translateVoice。
   * ipc.invoke('controller.facebookCtr.translateVoice', { audioData|pcmBase64, format?, rate?, scene?, sessionKey? })
   */
  async translateVoice(args = {}) {
    const messageId = String(args.messageId || '').trim();
    const format = String(args.format || 'pcm').trim() || 'pcm';
    const rate = Number(args.rate || args.sampleRate || 16000);
    const rawAudioData = String(args.pcmBase64 || args.audioData || '').trim();
    if (!rawAudioData) {
      return { success: false, msg: 'audioData 为空' };
    }

    const scene = args.scene === 'send' ? 'send' : 'receive';
    const sk = String(args.sessionKey || '').trim();
    const config = sk
      ? await this.getTranslateConfigNewResolved({ sessionKey: sk })
      : this._resolveTranslateConfigNew(args.translateConfigNew);
    const voiceConfig = scene === 'receive'
      ? (config?.receiveSettings || {})
      : (config?.sendSettings || {});
    const fromLang = this._normalizeLangCode(
      args.fromLang || (scene === 'receive' ? voiceConfig.rec_LanguageSource : voiceConfig.send_languageSource),
      'auto'
    );
    const toLang = this._normalizeLangCode(
      args.toLang || (scene === 'receive' ? voiceConfig.rec_LanguageTarget : voiceConfig.send_languageTarget),
      scene === 'receive' ? 'zh' : 'en'
    );

    let tempPath = '';
    try {
      let base64Data = rawAudioData;
      if (base64Data.includes('base64,')) {
        base64Data = base64Data.split('base64,')[1] || '';
      } else if (base64Data.includes(';base64,')) {
        base64Data = base64Data.split(';base64,')[1] || '';
      }
      if (!base64Data || base64Data.length <= 32) {
        return { success: false, msg: 'audioData 太短或格式错误' };
      }

      const buffer = Buffer.from(base64Data, 'base64');
      const tempDir = path.join(app.getPath('temp'), 'chat365_temp');
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
      }
      const safeMessageId = messageId.replace(/[^\w.-]+/g, '_') || 'unknown';
      tempPath = path.join(tempDir, `fb_voice_${safeMessageId}_${Date.now()}.${format}`);
      fs.writeFileSync(tempPath, buffer);

      Log.info(LOG_PREFIX, '[translateVoice] start:', {
        messageId,
        tempPath,
        bytes: buffer.length,
        fromLang,
        toLang,
        format,
        rate,
      });

      const result = await translateVoiceMedia(tempPath, fromLang, toLang, format, rate);
      if (!result?.success) {
        return result || { success: false, msg: '语音翻译失败' };
      }

      let rawData = result.data;
      if (typeof rawData === 'string') {
        const text = rawData.trim();
        if (text.startsWith('{') || text.startsWith('[')) {
          try {
            rawData = JSON.parse(text);
          } catch (_) {}
        }
      }
      const translatedContent = String(
        typeof rawData === 'string'
          ? rawData
          : (
              rawData?.translatedContent ||
              rawData?.data?.source ||
              rawData?.source ||
              rawData?.translation ||
              rawData?.text ||
              rawData?.result ||
              rawData?.targetText ||
              ''
            )
      ).trim();

      return {
        success: true,
        data: {
          messageId,
          fromLang,
          toLang,
          format,
          rate,
          translatedContent,
          raw: rawData,
        },
      };
    } catch (error) {
      Log.error(LOG_PREFIX, '[translateVoice] failed:', error);
      return { success: false, msg: error?.message || '语音翻译异常' };
    }
  }

  /**
   * Messenger 图片翻译：页面侧传 imageData(dataURL/base64) 或 imagePath，主进程落临时文件后调用 remote/media.translateImage。
   * ipc.invoke('controller.facebookCtr.translateImage', { imageData|imagePath, messageId?, sessionKey? })
   */
  async translateImage(args = {}) {
    const messageId = String(args.messageId || '').trim();
    const imagePath = String(args.imagePath || '').trim();
    const rawImageData = String(args.imageData || args.base64 || '').trim();
    if (!imagePath && !rawImageData) {
      return { success: false, msg: 'imageData 为空' };
    }

    const sk = String(args.sessionKey || '').trim();
    const config = sk
      ? await this.getTranslateConfigNewResolved({ sessionKey: sk })
      : this._resolveTranslateConfigNew(args.translateConfigNew);
    const receive = config?.receiveSettings || {};
    const fromLang = this._normalizeLangCode(args.fromLang || receive.rec_LanguageSource, 'auto');
    const toLang = this._normalizeLangCode(args.toLang || args.targetLang || receive.rec_LanguageTarget, 'zh');

    let tempPath = '';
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
        if (!base64Data || base64Data.length <= 64) {
          return { success: false, msg: 'imageData 太短或格式错误' };
        }

        const buffer = Buffer.from(base64Data, 'base64');
        const tempDir = path.join(app.getPath('temp'), 'chat365_temp');
        if (!fs.existsSync(tempDir)) {
          fs.mkdirSync(tempDir, { recursive: true });
        }
        const safeMessageId = messageId.replace(/[^\w.-]+/g, '_') || 'unknown';
        tempPath = path.join(tempDir, `fb_image_${safeMessageId}_${Date.now()}.${ext}`);
        fs.writeFileSync(tempPath, buffer);
        finalPath = tempPath;
      }

      Log.info(LOG_PREFIX, '[translateImage] start:', {
        messageId,
        imagePath: finalPath,
        fromLang,
        toLang,
      });

      const result = await translateImageMedia(finalPath, fromLang, toLang);
      if (!result?.success) {
        return result || { success: false, msg: '图片翻译失败' };
      }

      let rawData = result.data;
      if (typeof rawData === 'string') {
        const text = rawData.trim();
        if (text.startsWith('{') || text.startsWith('[')) {
          try {
            rawData = JSON.parse(text);
          } catch (_) {}
        }
      }
      const translatedContent = String(
        typeof rawData === 'string'
          ? rawData
          : (
              rawData?.sumDst ||
              rawData?.translatedContent ||
              rawData?.translation ||
              rawData?.text ||
              rawData?.result ||
              rawData?.targetText ||
              rawData?.data?.sumDst ||
              rawData?.data?.translatedContent ||
              ''
            )
      ).trim();

      return {
        success: true,
        data: {
          messageId,
          fromLang,
          toLang,
          translatedContent,
          raw: rawData,
        },
      };
    } catch (error) {
      Log.error(LOG_PREFIX, '[translateImage] failed:', error);
      return { success: false, msg: error?.message || '图片翻译异常' };
    }
  }






  /**
   * Messenger AI 翻译/推荐：调用 remote/ai.agentChat
   * ipc.invoke('controller.facebookCtr.aiTranslatePolishAndSuggest', { content, history?, suggestionCount? })
   * @returns {Promise<{success:boolean,data?:{content:string,suggestions:string[]},msg?:string}>}
   */
  async aiTranslatePolishAndSuggest(args = {}) {
    Log.info(LOG_PREFIX,'ai翻译润色版[facebookCtr.aiTranslatePolishAndSuggest] args:', args);
    const { content, history, suggestionCount, translateConfigNew } = args;
    if (typeof content !== 'string' || !content.trim()) {
      return { success: false, msg: 'content 为空' };
    }
    const sk = String(args.sessionKey || '').trim();
    const config = sk
      ? await this.getTranslateConfigNewResolved({ sessionKey: sk })
      : this._resolveTranslateConfigNew(translateConfigNew);
    const send = config?.sendSettings || {};
    const modelName = send.send_ai_LanguageChannel || 'Gemini';
    const targetLanguage = this._normalizeLangCode(send.send_languageTarget, 'en');
    const safeSuggestionCount = Number.isFinite(Number(suggestionCount))
      ? Math.max(0, Number(suggestionCount))
      : 0;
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
    if (targetLanguage === 'en') {
      params.englishDialect = normalizeEnglishDialect(send.send_englishDialect);
    }
    const result = await agentChat(params);
    if (!result?.success) {
      return result;
    }
    const data = result.data || {};
    const blockChinese = !!send.send_blockChinese;
    const finalContent = typeof data.content === 'string' ? data.content : '';
    const finalSuggestions = Array.isArray(data.suggestions) ? data.suggestions.filter((s) => typeof s === 'string') : [];
    if (blockChinese) {
      if (containsChineseText(finalContent)) {
        return { success: false, msg: msg_tip_block_chinese };
      }
      if (finalSuggestions.some((s) => containsChineseText(s))) {
        return { success: false, msg: msg_tip_block_chinese};
      }
    }
    return {
      success: true,
      data: {
        content: finalContent,
        suggestions: finalSuggestions,
      },
    };
  }

  /**
   * AI 单条翻译（走 `/app/agentChat/translate`）：remote/ai.agentChatTranslate。
   * ipc.invoke('controller.facebookCtr.aiTranslateSimple', { content, history?, sessionKey?, translateConfigNew?, validationLevel?, targetLanguage?, modelName?, englishDialect? })
   * 返回值形状与 {@link #aiTranslatePolishAndSuggest} 一致：`{ success, data: { content, suggestions } }`（无推荐句时 suggestions 为空数组）。
   */
  async aiTranslateSimple(args = {}) {
    Log.info(LOG_PREFIX,'ai翻译简单版[facebookCtr.aiTranslateSimple] args:', args);
    const { content, history, translateConfigNew } = args;
    if (typeof content !== 'string' || !content.trim()) {
      return { success: false, msg: 'content 为空' };
    }
    const sk = String(args.sessionKey || '').trim();
    const config = sk
      ? await this.getTranslateConfigNewResolved({ sessionKey: sk })
      : this._resolveTranslateConfigNew(translateConfigNew);
    const send = config?.sendSettings || {};
    const modelName =
      args.modelName != null && String(args.modelName).trim() !== ''
        ? String(args.modelName).trim()
        : send.send_ai_LanguageChannel || 'Gemini';
    const targetLanguage =
      args.targetLanguage != null && String(args.targetLanguage).trim() !== ''
        ? this._normalizeLangCode(args.targetLanguage, 'en')
        : this._normalizeLangCode(send.send_languageTarget, 'en');
    const validationLevel =
      args.validationLevel != null && String(args.validationLevel).trim() !== ''
        ? String(args.validationLevel).trim()
        : 'rules';

    const params = {
      content: content.trim(),
      targetLanguage,
      validationLevel,
      modelName,
      history: Array.isArray(history) ? history : [],
    };
    if (targetLanguage === 'en') {
      params.englishDialect =
        args.englishDialect != null && String(args.englishDialect).trim() !== ''
          ? normalizeEnglishDialect(args.englishDialect)
          : normalizeEnglishDialect(send.send_englishDialect);
    }

    const result = await agentChatTranslate(params);
    if (!result?.success) {
      return result;
    }
    const data = result.data || {};
    const finalContent =
      typeof data.translatedContent === 'string' ? data.translatedContent.trim() : '';
    if (!finalContent) {
      return { success: false, msg: 'translatedContent 为空' };
    }
    const blockChinese = !!send.send_blockChinese;
    if (blockChinese && containsChineseText(finalContent)) {
      return { success: false, msg: msg_tip_block_chinese };
    }
    return {
      success: true,
      data: {
        content: finalContent,
        suggestions: [],
      },
    };
  }

  /**
   * 请求-响应示例：
   * ipc.invoke('controller.facebookCtr.echo', args)
   */
  async echo(args = {}) {
    return {
      status: true,
      message: 'controller.facebookCtr.echo ok',
      data: {
        serverTime: new Date().toISOString(),
        payload: args,
      },
    };
  }

  /**
   * 主进程主动推送示例：
   * invoke 本方法后，由主进程向当前主窗口发送事件，前端 ipc.on 监听。
   */
  async pushToFrontend(args = {}) {
    const payload = {
      from: 'controller.facebookCtr.pushToFrontend',
      time: new Date().toISOString(),
      data: args,
    };

    const focused = BrowserWindow.getFocusedWindow();
    const targetWin = focused || BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
    if (!targetWin || !targetWin.webContents) {
      return { status: false, message: 'no active window to push' };
    }

    targetWin.webContents.send('facebook-main-push', payload);
    return { status: true, message: 'push sent', data: payload };
  }
}

FacebookCtrController.toString = () => '[class FacebookCtrController]';
module.exports = FacebookCtrController;
