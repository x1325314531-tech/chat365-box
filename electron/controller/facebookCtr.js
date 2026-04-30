'use strict';

const crypto = require('crypto');
const { app, BrowserWindow } = require('electron');
const { agentChat, agentChatTranslate } = require('../remote/ai');
const { logger: Log } = require('ee-core/log');
const { translateText } = require('../remote/media');
const { getConfigJsonStorage } = require('../lib/config-json-storage');

const FB_RECEIVE_TRANSLATE_CACHE_TABLE = 'fb_translate_cache_receive';
const SOURCE_TEXT_PREVIEW_MAX_LEN = 500;
const receiveTranslateInFlightMap = new Map();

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
      "schemaVersion": 1,
      "sendSettings": {
        "send_normal_LanguageChannel": "Google",
        "send_normal_LanguageSource": "zh",
        "send_normal_LanguageTarget": "en",
        "send_normal_blockChineseTranslation": true,
        "send_normal_voiceLanguageChannel": "Google",
        "send_normal_voiceLanguageSource": "zh",
        "send_normal_voiceLanguageTarget": "en",
        "send_ai_LanguageChannel": "Gemini",
        "send_ai_LanguageSource": "",
        "send_ai_LanguageTarget": "en",
        "send_ai_blockChineseTranslation": true,
        "send_ai_historyCountToggle": false,
        "send_ai_historyCount": 3,
        "send_msg_LanguageChannel": "Google",
        "send_msg_LanguageSource": "zh",
        "send_msg_LanguageTarget": "en",
        "send_msg_blockChineseTranslation": true
      },
      "receiveSettings": {
        "rec_LanguageChannel": "Google",
        "rec_LanguageSource": "en",
        "rec_LanguageTarget": "zh",
        "rec_showTranslateConfigEntry": true,
        "rec_auto_translate": true
      },
      "savedAt": "2026-04-30T09:05:47.468Z",
      "uiState": {
        "facebookFyType": 2
      }
    };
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
    });

    if (passedConfig && typeof passedConfig === 'object') {
      return mergeWithDefaults(passedConfig);
    }
    try {
      const raw = getConfigJsonStorage().getItem('translateConfigNew');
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
      const existing = storage.getItem('translateConfigNew');
      const hasValidConfig = !!(existing && typeof existing === 'object');
      if (hasValidConfig) {
        return { success: true, initialized: false, source };
      }
      const defaults = this._defaultTranslateConfigNew();
      const nextConfig = {
        ...defaults,
        savedAt: new Date().toISOString(),
      };
      storage.setItem('translateConfigNew', nextConfig);
      return { success: true, initialized: true, source };
    } catch (error) {
      Log.error('[facebookCtr.ensureTranslateConfigNewInitialized] failed:', error);
      return { success: false, initialized: false, source, msg: error?.message || String(error) };
    }
  }

  _resolveSendPrefixByFyType(fyType) {
    const map = {
      1: 'send_normal_',
      2: 'send_normal_',
      5: 'send_ai_',
      6: 'send_ai_',
      9: 'send_msg_',
    };
    return map[Number(fyType)] || 'send_normal_';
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
   * Messenger 发送前翻译：读取本地 AI 翻译配置并调用 {@link ../remote/ai.js} `agentChatTranslate`
   * ipc.invoke('controller.facebookCtr.translateMessage', { content, history? })
   * @returns {Promise<{success:boolean,data?:{translatedContent:string},msg?:string}>}
   */
  async translateMessage(args = {}) {
    const { content, fyType, scene } = args;
    //Log.info('[facebookCtr.translateMessage] args:', content);//打印翻译！！
    if (typeof content !== 'string' || !content.trim()) {
      return { success: false, msg: 'content 为空' };
    }
    const config = this._resolveTranslateConfigNew();
    if (scene === 'receive') {//接收消息翻译
      const receive = config?.receiveSettings || {};
      const fromLang = this._normalizeLangCode(receive.rec_LanguageSource, 'auto');
      const toLang = this._normalizeLangCode(receive.rec_LanguageTarget, 'zh');
      // 中文注释：缓存主键使用 sha256(normalize(source_text) + '\n' + normalized_to_lang)
      // 中文注释：当前先按“逐条检索”实现，后续如有需要可扩展为批量查询。
      const sourceNorm = normalizeSourceTextForCache(content);
      if (!sourceNorm) return { success: false, msg: 'content 为空' };
      const cacheKey = buildReceiveCacheKey(sourceNorm, toLang);
      const now = Date.now();

      try {
        const cached = await app.sdb.selectOne(FB_RECEIVE_TRANSLATE_CACHE_TABLE, { cache_key: cacheKey });
        const cachedTranslated = String(cached?.translated_text || '').trim();
        if (cachedTranslated) {
          // 命中缓存时刷新 updated_at 并累计命中次数，方便后续做统计/LRU。
          const hitCount = Number(cached?.hit_count) || 0;
          await app.sdb.update(
            FB_RECEIVE_TRANSLATE_CACHE_TABLE,
            { updated_at: now, hit_count: hitCount + 1 },
            { cache_key: cacheKey }
          );
          return {
            success: true,
            data: {
              translatedContent: cachedTranslated,
            },
          };
        }
      } catch (error) {
        Log.warn('[facebookCtr.receive] cache read failed:', error?.message || error);
      }

      if (receiveTranslateInFlightMap.has(cacheKey)) {
        try {
          const inflightTranslated = await receiveTranslateInFlightMap.get(cacheKey);
          return {
            success: true,
            data: {
              translatedContent: String(inflightTranslated || '').trim(),
            },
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
            cache_key: cacheKey,
            to_lang: toLang,
            source_text: buildSourceTextPreview(sourceNorm),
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

      receiveTranslateInFlightMap.set(cacheKey, translatePromise);
      try {
        const translatedText = await translatePromise;
        return {
          success: true,
          data: {
            translatedContent: translatedText,
          },
        };
      } catch (error) {
        return { success: false, msg: error?.message || '翻译失败' };
      } finally {
        receiveTranslateInFlightMap.delete(cacheKey);
      }
    }

    const send = config?.sendSettings || {};
    const prefix = this._resolveSendPrefixByFyType(fyType);
    if (Number(fyType) === 9 && send.send_msg_blockChineseTranslation && containsChineseText(content)) {
      return { success: false, msg: '输入框含有中文，被禁止发送' };
    }
    const fromLang = this._normalizeLangCode(send[`${prefix}LanguageSource`], 'auto');
    const toLang = this._normalizeLangCode(send[`${prefix}LanguageTarget`], 'en');
    const result = await translateText(content.trim(), fromLang, toLang);
    if (!result?.success) return result;
    const rawTranslated = typeof result.data === 'string'
      ? result.data
      : (result.data?.translatedContent || result.data?.translation || result.data?.text || '');
    const translated = String(rawTranslated || '').trim();
    const shouldBlockChinese =
      (prefix === 'send_normal_' && !!send.send_normal_blockChineseTranslation) ||
      (prefix === 'send_ai_' && !!send.send_ai_blockChineseTranslation) ||
      (prefix === 'send_msg_' && !!send.send_msg_blockChineseTranslation);
    if (shouldBlockChinese && containsChineseText(translated)) {
      return { success: false, msg: '翻译结果有中文，被禁止发送' };
    }
    return {
      success: true,
      data: {
        translatedContent: translated,
      },
    };
  }//end of translateMessage

  /**
   * Messenger AI 翻译/推荐：调用 remote/ai.agentChat
   * ipc.invoke('controller.facebookCtr.aiTranslateMessage', { content, history?, suggestionCount? })
   * @returns {Promise<{success:boolean,data?:{content:string,suggestions:string[]},msg?:string}>}
   */
  async aiTranslateMessage(args = {}) {
    const { content, history, suggestionCount, translateConfigNew } = args;
    if (typeof content !== 'string' || !content.trim()) {
      return { success: false, msg: 'content 为空' };
    }
    const config = this._resolveTranslateConfigNew(translateConfigNew);
    const send = config?.sendSettings || {};
    const modelName = send.send_ai_LanguageChannel || 'Gemini';
    const targetLanguage = this._normalizeLangCode(send.send_ai_LanguageTarget, 'en');
    const safeSuggestionCount = Number.isFinite(Number(suggestionCount))
      ? Math.max(0, Number(suggestionCount))
      : 0;
    const params = {
      content: content.trim(),
      history: Array.isArray(history) ? history : [],
      tone: 'friendly',
      theme: 'general',
      role: 'assistant',
      targetLanguage,
      modelName,
      suggestionCount: safeSuggestionCount,
    };
    const result = await agentChat(params);
    if (!result?.success) {
      return result;
    }
    const data = result.data || {};
    const blockChinese = !!send.send_ai_blockChineseTranslation;
    const finalContent = typeof data.content === 'string' ? data.content : '';
    const finalSuggestions = Array.isArray(data.suggestions) ? data.suggestions.filter((s) => typeof s === 'string') : [];
    if (blockChinese) {
      if (containsChineseText(finalContent)) {
        return { success: false, msg: 'AI翻译结果有中文，被禁止发送' };
      }
      if (finalSuggestions.some((s) => containsChineseText(s))) {
        return { success: false, msg: 'AI推荐结果含中文，被禁止发送' };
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
