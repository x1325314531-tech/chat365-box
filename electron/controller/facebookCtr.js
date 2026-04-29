'use strict';

const { BrowserWindow } = require('electron');
const { agentChat, agentChatTranslate } = require('../remote/ai');
const { logger: Log } = require('ee-core/log');
const { translateText } = require('../remote/media');
const { getConfigJsonStorage } = require('../lib/config-json-storage');

/**
 * FaceBook 平台主进程侧能力（Ctr = controller 缩写，与 electron/scripts/FaceBook.js 注入脚本区分）。
 * IPC：controller.facebookCtr.*
 */
class FacebookCtrController {
  _resolveTranslateConfigNew(passedConfig) {
    if (passedConfig && typeof passedConfig === 'object') {
      return passedConfig;
    }
    try {
      const raw = getConfigJsonStorage().getItem('translateConfigNew');
      if (raw && typeof raw === 'object') {
        return raw;
      }
    } catch (_) {
      /* ignore */
    }
    return null;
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
    const { content, fyType, scene, translateConfigNew } = args;
    if (typeof content !== 'string' || !content.trim()) {
      return { success: false, msg: 'content 为空' };
    }
    const config = this._resolveTranslateConfigNew(translateConfigNew);
    if (scene === 'receive') {//接收消息翻译
      const receive = config?.receiveSettings || {};
      const fromLang = this._normalizeLangCode(receive.rec_LanguageSource, 'auto');
      const toLang = this._normalizeLangCode(receive.rec_LanguageTarget, 'zh');
      // Log.info('接收消息翻译:',   {fromLang, toLang,content:content.trim() } );
      const result = await translateText(content.trim(), fromLang, toLang);
      if (!result?.success) return result;
      const rawTranslated = typeof result.data === 'string'
        ? result.data
        : (result.data?.translatedContent || result.data?.translation || result.data?.text || '');
      return {
        success: true,
        data: {
          translatedContent: String(rawTranslated || '').trim(),
        },
      };
    }

    const send = config?.sendSettings || {};
    const prefix = this._resolveSendPrefixByFyType(fyType);
    const fromLang = this._normalizeLangCode(send[`${prefix}LanguageSource`], 'auto');
    const toLang = this._normalizeLangCode(send[`${prefix}LanguageTarget`], 'en');
    const result = await translateText(content.trim(), fromLang, toLang);
    if (!result?.success) return result;
    const rawTranslated = typeof result.data === 'string'
      ? result.data
      : (result.data?.translatedContent || result.data?.translation || result.data?.text || '');
    return {
      success: true,
      data: {
        translatedContent: String(rawTranslated || '').trim(),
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
    return {
      success: true,
      data: {
        content: typeof data.content === 'string' ? data.content : '',
        suggestions: Array.isArray(data.suggestions) ? data.suggestions.filter((s) => typeof s === 'string') : [],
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
