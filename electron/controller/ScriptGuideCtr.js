'use strict';

const { app } = require('electron');
const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { getWindowService } = require('../lib/runtime');

const CONFIG_TABLE = 'script_guide_persona_config';
const CACHE_PREFIX = 'scriptGuide:v1';

/** 平台 WebView 上下文全局变量名 */
const PLATFORM_CTX = {
  X: '__chat365_x_ctx',
  x: '__chat365_x_ctx',
  Zalo: '__chat365_zalo_ctx',
  zalo: '__chat365_zalo_ctx',
};

const SCRIPT_GUIDE_CHANNELS = {
  applyDraft: 'script-guide-apply-draft',
  sendMessage: 'script-guide-send-message',
  autoReplyLoading: 'script-guide-auto-reply-loading',
};

const SCRIPT_GUIDE_LOADING_THINKING_TEXT = 'AI人设  正在思考中...';
const SCRIPT_GUIDE_LOADING_TYPING_TEXT = 'AI人设  正在打字...';

function normalizePlatform(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const lower = raw.toLowerCase();
  if (lower === 'x') return 'X';
  if (lower === 'zalo') return 'Zalo';
  return raw;
}

function buildConfigKey({ platform, tenantAccountId, appUserId, sessionId }) {
  const parts = [
    CACHE_PREFIX,
    normalizePlatform(platform) || 'unknown',
    String(tenantAccountId || 'default_account').trim() || 'default_account',
    String(appUserId || 'default_user').trim() || 'default_user',
    String(sessionId || 'default_session').trim() || 'default_session',
  ];
  return parts.join(':');
}

function parseConfigJson(raw) {
  if (!raw) return null;
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (_) {
    return null;
  }
}

function getCtxVar(platform) {
  const key = normalizePlatform(platform);
  return PLATFORM_CTX[key] || PLATFORM_CTX[String(platform || '').toLowerCase()] || '';
}

function buildHistoryCode(platform, limit = 10) {
  const ctxVar = getCtxVar(platform);
  const n = Math.max(1, Math.min(50, Number(limit) || 10));
  if (!ctxVar) return '[]';
  return `(() => {
    const ctx = window['${ctxVar}'];
    if (!ctx) return [];
    const fn = ctx.scriptGuide?.getHistory || ctx.getLatestConversationMessageTexts;
    if (typeof fn !== 'function') return [];
    let list = [];
    try {
      if (fn === ctx.scriptGuide?.getHistory) {
        list = fn.call(ctx.scriptGuide, ${n});
      } else {
        list = fn.call(ctx, ${n});
      }
    } catch (_) {
      list = [];
    }
    if (!Array.isArray(list)) return [];
    return list
      .map((item) => ({
        type: item?.type === 'assistant' ? 'assistant' : 'user',
        content: String(item?.content || '').trim(),
      }))
      .filter((item) => item.content);
  })()`;
}

function buildScriptGuideSendCode(platform, content, options = {}) {
  const ctxVar = getCtxVar(platform);
  const payload = JSON.stringify({
    content: String(content || ''),
    text: String(content || ''),
    type: String(options?.type || '').trim().toLowerCase() === 'image' ? 'image' : 'text',
    typingMs: Math.max(0, Number(options?.typingMs) || 0),
    immediate: options?.immediate === true,
  });
  if (!ctxVar) return '({ ok: false, message: "unsupported platform" })';
  return `(() => {
    const payload = ${payload};
    const ctx = window['${ctxVar}'];
    if (!ctx) return { ok: false, message: 'ctx missing' };
    const send = payload.type === 'image'
      ? (ctx.scriptGuide?.sendImage || ctx.sendScriptGuideImage || ctx.sendChat365PersonaImage)
      : (ctx.scriptGuide?.sendMessage || ctx.sendScriptGuidePlainText);
    if (typeof send !== 'function') return { ok: false, message: 'send missing' };
    return Promise.resolve(send(payload.content, { typingMs: payload.typingMs, immediate: payload.immediate, type: payload.type }))
      .then((ok) => ({ ok: !!ok }))
      .catch((error) => ({ ok: false, message: error?.message || String(error) }));
  })()`;
}

/**
 * 通用人设话术 IPC。
 * 路由：controller.scriptGuideCtr.*
 */
class ScriptGuideCtrController extends Controller {
  constructor(ctx) {
    super(ctx);
  }

  async getConfig(args = {}) {
    const platform = normalizePlatform(args.platform);
    const tenantAccountId = String(args.tenantAccountId || args.accountId || 'default_account').trim();
    const appUserId = String(args.appUserId || 'default_user').trim();
    const sessionId = String(args.sessionId || args.conversationId || '').trim();
    if (!platform || !sessionId) {
      return { success: false, config: null, message: 'platform and sessionId are required' };
    }
    const configKey = buildConfigKey({ platform, tenantAccountId, appUserId, sessionId });
    try {
      const row = await app.sdb.selectOne(CONFIG_TABLE, { config_key: configKey });
      const config = parseConfigJson(row?.config_json);
      return {
        success: true,
        config,
        configKey,
        platform,
        tenantAccountId,
        appUserId,
        sessionId,
      };
    } catch (error) {
      Log.error('[ScriptGuideCtr.getConfig]', error);
      return { success: false, config: null, message: error?.message || String(error) };
    }
  }

  async saveConfig(args = {}) {
    const platform = normalizePlatform(args.platform);
    const tenantAccountId = String(args.tenantAccountId || args.accountId || 'default_account').trim();
    const appUserId = String(args.appUserId || 'default_user').trim();
    const sessionId = String(args.sessionId || args.conversationId || '').trim();
    const config = args.config && typeof args.config === 'object' ? args.config : null;
    if (!platform || !sessionId || !config) {
      return { success: false, message: 'platform, sessionId and config are required' };
    }
    const configKey = buildConfigKey({ platform, tenantAccountId, appUserId, sessionId });
    const now = Date.now();
    try {
      const row = await app.sdb.selectOne(CONFIG_TABLE, { config_key: configKey });
      const payload = {
        config_key: configKey,
        platform,
        account_id: tenantAccountId,
        user_id: appUserId,
        session_id: sessionId,
        config_json: JSON.stringify(config),
        updated_at: now,
      };
      if (row) {
        await app.sdb.update(CONFIG_TABLE, payload, { config_key: configKey });
      } else {
        await app.sdb.insert(CONFIG_TABLE, payload);
      }
      return { success: true, configKey };
    } catch (error) {
      Log.error('[ScriptGuideCtr.saveConfig]', error);
      return { success: false, message: error?.message || String(error) };
    }
  }

  async getConversationHistory(args = {}) {
    const cardId = String(args.cardId || args.chatId || '').trim();
    const platform = normalizePlatform(args.platform);
    const limit = Number(args.limit) || 10;
    if (!cardId || !platform) {
      return { success: false, data: [], message: 'cardId and platform are required' };
    }
    try {
      const result = await getWindowService().sendToWebViewAndRunJS({
        cardId,
        code: buildHistoryCode(platform, limit),
      });
      const data = Array.isArray(result?.data) ? result.data : [];
      return { success: !!result?.status, data };
    } catch (error) {
      Log.error('[ScriptGuideCtr.getConversationHistory]', error);
      return { success: false, data: [], message: error?.message || String(error) };
    }
  }

  async applyDraft(args = {}) {
    const cardId = String(args.cardId || args.chatId || '').trim();
    const text = String(args.text || '').trim();
    if (!cardId || !text) {
      return { success: false, message: 'cardId and text are required' };
    }
    try {
      const result = await getWindowService().sendToWv({
        chatId: cardId,
        channel: SCRIPT_GUIDE_CHANNELS.applyDraft,
        args: [text],
      });
      return { success: !!result?.status, message: result?.message || '' };
    } catch (error) {
      Log.error('[ScriptGuideCtr.applyDraft]', error);
      return { success: false, message: error?.message || String(error) };
    }
  }

  async setAutoReplyLoading(args = {}) {
    const cardId = String(args.cardId || args.chatId || '').trim();
    if (!cardId) {
      return { success: false, message: 'cardId is required' };
    }
    const payload = {
      visible: !!args.visible,
      phase: String(args.phase || '').trim() === 'typing' ? 'typing' : 'thinking',
      text: String(args.text || '').trim()
        || (String(args.phase || '').trim() === 'typing'
          ? SCRIPT_GUIDE_LOADING_TYPING_TEXT
          : SCRIPT_GUIDE_LOADING_THINKING_TEXT),
    };
    try {
      const result = await getWindowService().sendToWv({
        chatId: cardId,
        channel: SCRIPT_GUIDE_CHANNELS.autoReplyLoading,
        args: [payload],
      });
      return { success: !!result?.status, message: result?.message || '' };
    } catch (error) {
      Log.error('[ScriptGuideCtr.setAutoReplyLoading]', error);
      return { success: false, message: error?.message || String(error) };
    }
  }

  async sendMessage(args = {}) {
    const cardId = String(args.cardId || args.chatId || '').trim();
    const platform = normalizePlatform(args.platform);
    const type = String(args.type || '').trim().toLowerCase() === 'image' ? 'image' : 'text';
    const text = String(args.content || args.text || '').trim();
    const typingMs = Math.max(0, Number(args.typingMs) || 0);
    const immediate = args.immediate === true;
    if (!cardId || !text) {
      return { success: false, message: 'cardId and text are required' };
    }
    if (!platform) {
      return { success: false, message: 'platform is required' };
    }
    try {
      const result = await getWindowService().sendToWebViewAndRunJS({
        cardId,
        code: buildScriptGuideSendCode(platform, text, { typingMs, immediate, type }),
      });
      const ok = !!(result?.status && result?.data?.ok !== false);
      return {
        success: ok,
        message: result?.data?.message || result?.message || (ok ? '' : 'send failed'),
      };
    } catch (error) {
      Log.error('[ScriptGuideCtr.sendMessage]', error);
      return { success: false, message: error?.message || String(error) };
    }
  }
}

ScriptGuideCtrController.toString = () => '[class ScriptGuideCtrController]';
module.exports = ScriptGuideCtrController;
