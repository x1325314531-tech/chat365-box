'use strict';

const { app } = require('electron');
const { logger: Log } = require('ee-core/log');
const { getConfigJsonStorage } = require('./config-json-storage');
const {
  mergeConfigTranslate,
  getTranslateConfigStorageKey,
  normalizePlatformId,
} = require('../config/default-config-translate');
const { mergeBrowserTranslateConfig } = require('../config/default-config-browser-translate');

const TRANSLATE_CONFIG_SESSION_TABLE = 'translate_config_session';

const parseSessionConfigJson = (raw) => {
  if (!raw) return null;
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
};

/** 读取 session.db 中某会话的独立翻译配置 JSON */
const readSessionConfigJson = async (sessionKey) => {
  const sk = String(sessionKey || '').trim();
  if (!sk) return null;
  try {
    const row = await app.sdb.selectOne(TRANSLATE_CONFIG_SESSION_TABLE, { session_key: sk });
    return parseSessionConfigJson(row?.config_json);
  } catch (err) {
    Log.warn('[translate-config-resolver.readSessionConfigJson] failed:', err?.message || err);
    return null;
  }
};

/** 写入/覆盖 session.db 中某会话的独立翻译配置 */
const saveSessionConfigJson = async (sessionKey, payload) => {
  const sk = String(sessionKey || '').trim();
  if (!sk || !payload || typeof payload !== 'object') {
    return { success: false, msg: 'sessionKey or payload missing' };
  }
  try {
    await app.sdb.replace(TRANSLATE_CONFIG_SESSION_TABLE, {
      session_key: sk,
      config_json: JSON.stringify(payload),
      updated_at: Date.now(),
    });
    return { success: true, config: payload };
  } catch (err) {
    Log.error('[translate-config-resolver.saveSessionConfigJson]', err);
    return { success: false, msg: err?.message || String(err) };
  }
};

/** 删除 session.db 中某会话的独立翻译配置 */
const deleteSessionConfigJson = async (sessionKey) => {
  const sk = String(sessionKey || '').trim();
  if (!sk) return { success: false, msg: 'sessionKey missing' };
  try {
    await app.sdb.delete(TRANSLATE_CONFIG_SESSION_TABLE, { session_key: sk });
    return { success: true };
  } catch (err) {
    Log.error('[translate-config-resolver.deleteSessionConfigJson]', err);
    return { success: false, msg: err?.message || String(err) };
  }
};

/** 读取平台全局配置（config.json），可选传入临时对象覆盖 */
const resolvePlatformConfig = (passedConfig, platform = 'facebook') => {
  const p = normalizePlatformId(platform || 'facebook');
  if (p === 'browser') {
    if (passedConfig && typeof passedConfig === 'object') {
      if (passedConfig.sendSettings || passedConfig.receiveSettings) {
        return mergeConfigTranslate(passedConfig);
      }
      return mergeBrowserTranslateConfig(passedConfig);
    }
    try {
      const raw = getConfigJsonStorage().getItem(getTranslateConfigStorageKey(p));
      return mergeBrowserTranslateConfig(raw && typeof raw === 'object' ? raw : null);
    } catch (_) {
      return mergeBrowserTranslateConfig(null);
    }
  }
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
};

/**
 * 合并平台全局配置 + 会话独立配置（仅 IsIndependentConfig === true 时生效）。
 */
const resolveTranslateConfigNew = async (opts = {}) => {
  const platform = normalizePlatformId(opts.platform);
  if (!platform) {
    Log.error('[translate-config-resolver.resolveTranslateConfigNew] platform is required');
    return {};
  }
  const base = resolvePlatformConfig(null, platform);
  const sessionKey = String(opts.sessionKey || '').trim();
  if (!sessionKey) return base;
  try {
    const rowObj = await readSessionConfigJson(sessionKey);
    if (!rowObj) return base;
    if (rowObj.IsIndependentConfig === true) {
      return resolvePlatformConfig(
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
    }
    // 非独立配置：仅合并会话级 fyType，不影响 send/receive 全局设置
    if (rowObj.uiState?.fyType != null) {
      return resolvePlatformConfig(
        {
          ...base,
          uiState: { ...base.uiState, fyType: rowObj.uiState.fyType },
        },
        platform,
      );
    }
    return base;
  } catch (err) {
    Log.warn('[translate-config-resolver.resolveTranslateConfigNew] merge session failed:', err?.message || err);
    return base;
  }
};

/** 合并已有会话配置与本次保存参数（独立配置写入前） */
const mergeIndependentTranslatePayload = (payloadForDb, payloadForArgs) => ({
  ...(payloadForDb && typeof payloadForDb === 'object' ? payloadForDb : {}),
  ...payloadForArgs,
  IsIndependentConfig: true,
  sendSettings: {
    ...(payloadForDb?.sendSettings || {}),
    ...(payloadForArgs.sendSettings || {}),
  },
  receiveSettings: {
    ...(payloadForDb?.receiveSettings || {}),
    ...(payloadForArgs.receiveSettings || {}),
  },
  uiState: {
    ...(payloadForDb?.uiState || {}),
    ...(payloadForArgs.uiState || {}),
    independentTranslateEnabled: true,
  },
});

module.exports = {
  TRANSLATE_CONFIG_SESSION_TABLE, // session.db 中「会话独立翻译配置」表名
  readSessionConfigJson, // 按 sessionKey 读取会话独立配置 JSON
  saveSessionConfigJson, // 按 sessionKey 写入/覆盖会话独立配置
  deleteSessionConfigJson, // 按 sessionKey 删除会话独立配置
  resolvePlatformConfig, // 读取平台全局翻译配置（config.json）
  resolveTranslateConfigNew, // 合并全局 + 会话独立配置，得到最终生效配置
  mergeIndependentTranslatePayload, // 保存独立配置前，合并库中旧值与本次提交参数
};
