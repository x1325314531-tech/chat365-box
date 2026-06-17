'use strict';

const { app, webContents } = require('electron');
const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { getConfigJsonStorage } = require('../lib/config-json-storage');
const {
  mergeConfigTranslate,
  getDefaultConfigTranslate,
  normalizePlatformId,
  getTranslateConfigStorageKey,
} = require('../config/default-config-translate');
const {
  getDefaultBrowserTranslateConfig,
  mergeBrowserTranslateConfig,
} = require('../config/default-config-browser-translate');
const {
  readSessionConfigJson,
  saveSessionConfigJson,
  deleteSessionConfigJson,
  resolveTranslateConfigNew,
  mergeIndependentTranslatePayload,
} = require('../lib/translate-config-resolver');
const ALLOWED_FY_TYPES = new Set([0, 1, 2, 5, 6, 7, 9]); 

function normalizeFyTypeValue(value) {
  const raw = Number(value);
  if (!Number.isFinite(raw) || !ALLOWED_FY_TYPES.has(raw)) {
    return getDefaultConfigTranslate().uiState.fyType;
  }
  return raw;
}

function pickFyTypePayload(config) {
  const cfg = config && typeof config === 'object' ? config : {};
  return {
    fyType: normalizeFyTypeValue(cfg?.uiState?.fyType),
    IsIndependentConfig: cfg.IsIndependentConfig === true,
  };
}
//-------------广播：通知前台注入的脚本有配件文件更新了-------------
function broadcastTranslateConfigUpdated(platform,type,sessionKey='') {
  try {
    webContents.getAllWebContents().forEach((wc) => {
      if (!wc.isDestroyed()) {
        wc.send('translate-config-updated', { platform, type, sessionKey });
      }
    });
  } catch (err) {
    Log.warn('[translateConfigCtr] broadcast config-updated failed:', err?.message || err);
  }
}

/**
 * 翻译配置读写（旧 translateConfig + 新 translateConfigNewV2 / 独立会话库）。
 * IPC：controller.translateConfigCtr.*
 */
class TranslateConfigCtrController extends Controller {
  constructor(ctx) {
    super(ctx);
  }

  /**
   * 保存翻译配置(新)内部实现。
   * mode=legacy：兼容旧 saveTranslateConfigNew（非独立时还会写平台全局文件）
   * mode=drawer：右侧抽屉专用（非独立时仅删 session，不写全局文件）
   */
  async _saveTranslateConfigNewInternal(args, { mode = 'drawer' } = {}) {
    const nextArg = args && typeof args === 'object' ? args : {};
    const platform = normalizePlatformId(nextArg.platform);
    if (!platform) {
      return { success: false, error: 'platform is required' };
    }
    const sessionKey = String(nextArg.sessionKey || '').trim();
    const payloadForArgs = { ...nextArg };
    delete payloadForArgs.sessionKey;
    delete payloadForArgs.platform;

    if (payloadForArgs.IsIndependentConfig && sessionKey) {
      const payloadForDb = await readSessionConfigJson(sessionKey);
      const payloadForMerger = mergeIndependentTranslatePayload(payloadForDb, payloadForArgs);
      const dbRet = await saveSessionConfigJson(sessionKey, payloadForMerger);
      if (!dbRet?.success) {
        return { success: false, error: dbRet?.msg || 'db save failed' };
      }
      const prevObj = (await this.getTranslateCfgByPlatform_onFile({ platform })) || {};
      const nextFile = {
        ...prevObj,
        IsIndependentConfig: false,
        schemaVersion: payloadForMerger.schemaVersion ?? prevObj.schemaVersion ?? 2,
        savedAt: payloadForMerger.savedAt || new Date().toISOString(),
        uiState: {
          ...(prevObj.uiState || {}),
          ...(payloadForArgs.uiState || {}),
          independentTranslateEnabled: true,
        },
      };
      await this.saveTranslateCfgByPlatform_onFile({ platform, sessionKey, skipBroadcast: true, ...nextFile });
      app.translateConfigNew = await resolveTranslateConfigNew({ sessionKey, platform });
      broadcastTranslateConfigUpdated(platform, 'translateConfigNew', sessionKey);
      return { success: true };
    }

    if (sessionKey) {
      const delRet = await deleteSessionConfigJson(sessionKey);
      if (!delRet?.success) {
        Log.warn('[translateConfigCtr._saveTranslateConfigNewInternal] clear session failed:', delRet?.msg || delRet);
      }
      if (mode === 'drawer') {
        app.translateConfigNew = await resolveTranslateConfigNew({ sessionKey, platform });
        broadcastTranslateConfigUpdated(platform, 'translateConfigNew', sessionKey);
        return { success: true };
      }
    } else if (mode === 'drawer') {
      return { success: false, error: 'sessionKey is required' };
    }

    if (mode === 'legacy') {
      const fileSave = await this.saveTranslateCfgByPlatform_onFile({ platform, sessionKey, ...payloadForArgs });
      if (fileSave?.success) {
        app.translateConfigNew = await this.getTranslateCfgByPlatform_onFile({ platform });
      }
    }
    return { success: true };
  }

  /** @deprecated 兼容旧 IPC，请优先使用 saveTranslateConfigForDrawerRight */
  async saveTranslateConfigNew(args) {
    try {
      return await this._saveTranslateConfigNewInternal(args, { mode: 'legacy' });
    } catch (err) {
      Log.error('[translateConfigCtr.saveTranslateConfigNew] failed:', err);
      return { success: false, error: err.message };
    }
  }

  async saveTranslateConfigForDrawerRight(args) {
    try {
      return await this._saveTranslateConfigNewInternal(args, { mode: 'drawer' });
    } catch (err) {
      Log.error('[translateConfigCtr.saveTranslateConfigForDrawerRight] failed:', err);
      return { success: false, error: err.message };
    }
  }
  async getTranslateConfigNew(opts = {}) {
    try {
      const o = opts && typeof opts === 'object' ? opts : {};
      const platform = normalizePlatformId(o.platform);
      if (!platform) {
        return { success: false, error: 'platform is required' };
      }
      const config = await resolveTranslateConfigNew({
        sessionKey: o.sessionKey,
        platform,
      });
      if (config) app.translateConfigNew = config;
      return config;
    } catch (err) {
      Log.error('读取翻译配置(新)失败:', err);
      return null;
    }
  }

  /**
   * 按平台保存全局翻译配置（仅 config.json，键 translateConfig_V3_{platform}）。
   * args: { platform, skipBroadcast?, ...configPayload }
   */
  async saveTranslateCfgByPlatform_onFile(args) {
    try {
      const raw = args && typeof args === 'object' ? args : {};
      const platform = normalizePlatformId(raw.platform);
      if (!platform) {
        return { success: false, error: 'platform is required' };
      }
      const sessionKey=String(raw.sessionKey || '').trim();
      const skipBroadcast = raw.skipBroadcast === true;
      const configStorage = getConfigJsonStorage();
      const storageKey = getTranslateConfigStorageKey(platform);
      const prev = configStorage.getItem(storageKey);
      const prevObj = prev && typeof prev === 'object' ? prev : {};
      const nextArg = { ...raw };
      delete nextArg.platform;
      delete nextArg.sessionKey;
      delete nextArg.skipBroadcast;

      Log.info(`保存平台全局翻译配置到 config.json（键 ${storageKey}）`);

      const merged = platform === 'browser'
        ? mergeBrowserTranslateConfig({
          ...prevObj,
          ...nextArg,
          inputSettings: { ...(prevObj.inputSettings || {}), ...(nextArg.inputSettings || {}) },
          displaySettings: { ...(prevObj.displaySettings || {}), ...(nextArg.displaySettings || {}) },
          featureToggles: { ...(prevObj.featureToggles || {}), ...(nextArg.featureToggles || {}) },
        })
        : mergeConfigTranslate({
          ...prevObj,
          ...nextArg,
          sendSettings: {
            ...(prevObj.sendSettings || {}),
            ...(nextArg.sendSettings || {}),
          },
          receiveSettings: {
            ...(prevObj.receiveSettings || {}),
            ...(nextArg.receiveSettings || {}),
          },
          uiState: {
            ...(prevObj.uiState || {}),
            ...(nextArg.uiState || {}),
          },
        });
      merged.IsIndependentConfig = false;

      configStorage.setItem(storageKey, merged);
      if (platform === 'browser') {
        app.browserTranslateConfigCache = null;
      }
      if (!skipBroadcast) {
        broadcastTranslateConfigUpdated(platform, 'translateConfigNew', sessionKey);
      }
      return { success: true, config: merged };
    } catch (err) {
      Log.error('保存平台全局翻译配置失败:', err);
      return { success: false, error: err.message };
    }
  }

  /**
   * 将指定平台翻译配置重置为系统默认（DEFAULT_CONFIG_TRANSLATE），不采用前端表单数据。
   * args: { platform }
   */
  async saveTranslateCfgByPlatformFromDefaultConfig_onFile(args) {
    try {
      const raw = args && typeof args === 'object' ? args : {};
      const platform = normalizePlatformId(raw.platform);
      if (!platform) {
        return { success: false, error: 'platform is required' };
      }
      const sessionKey=String(raw.sessionKey || '').trim();
      const configStorage = getConfigJsonStorage();
      const storageKey = getTranslateConfigStorageKey(platform);
      const sysConfig = platform === 'browser'
        ? {
          ...getDefaultBrowserTranslateConfig(),
          savedAt: new Date().toISOString(),
        }
        : {
          ...getDefaultConfigTranslate(),
          savedAt: new Date().toISOString(),
        };
      delete sysConfig.sessionKey;
      Log.info(`重置平台翻译配置为系统默认（键 ${storageKey}）`);
      configStorage.setItem(storageKey, sysConfig);
      if (platform === 'browser') {
        app.browserTranslateConfigCache = null;
      }
      broadcastTranslateConfigUpdated(platform,'translateConfigNew',sessionKey);
      return { success: true, data: sysConfig };
    } catch (err) {
      Log.error('重置平台翻译配置为系统默认失败:', err);
      return { success: false, error: err.message };
    }
  }

  /**
   * 按平台读取全局翻译配置（config.json 键 translateConfigV2_{platform}）。
   * opts: { platform } 或 platform 字符串
   */
  async getTranslateCfgByPlatform_onFile(opts) {
    try {
      const wantsMeta = !!(opts && typeof opts === 'object' && opts.withMeta === true);
      const platform =
        typeof opts === 'string'
          ? normalizePlatformId(opts)
          : normalizePlatformId(opts && typeof opts === 'object' ? opts.platform : '');
      if (!platform) {
        return null;
      }
      const configStorage = getConfigJsonStorage();
      const storageKey = getTranslateConfigStorageKey(platform);
      const raw = configStorage.getItem(storageKey);
      const hasStoredConfig = !!(raw && typeof raw === 'object' && Object.keys(raw).length > 0);
      const mergedConfig = platform === 'browser'
        ? mergeBrowserTranslateConfig(hasStoredConfig ? raw : null)
        : mergeConfigTranslate(hasStoredConfig ? raw : null);
      if (!wantsMeta) {
        return mergedConfig;
      }
      return {
        ...mergedConfig,
        _hasStoredConfig: hasStoredConfig,
      };
    } catch (err) {
      Log.error('读取平台全局翻译配置失败:', err);
      return null;
    }
  }
  /**
   * 按平台/会话读取翻译模式 fyType。
   * 输入：{ platform: string, sessionKey: string }
   * 返回：{ success: boolean, sessionKey: string, fyType: number, IsIndependentConfig: boolean }
   */
  async getFyTypeByPlatform(opts = {}) {
    const p = normalizePlatformId(opts.platform);
    const sk = String(opts.sessionKey || '').trim();
    try {
      if (!p) {
        return { success: false, error: 'platform is required' };
      }
      if (sk) {
        const rowObj = await readSessionConfigJson(sk);
        if (rowObj?.uiState?.fyType != null) {
          return { success: true, sessionKey: sk, ...pickFyTypePayload(rowObj) };
        }
      }

      const fileCfg = await this.getTranslateCfgByPlatform_onFile({ platform: p });
      return { success: true, sessionKey: sk, ...pickFyTypePayload(fileCfg) };
    } catch (err) {
      Log.error('[translateConfigCtr.getFyTypeByPlatform] failed:', err);
      return { success: false, sessionKey: sk, error: err.message };
    }
  }

  /**
   * 按平台/会话保存翻译模式 fyType。
   * 独立配置写 session.db 全量；非独立仅写 session.db 中的 fyType，不改平台全局 config.json。
   * 输入：{ platform: string, sessionKey: string, fyType: number }
   * 返回：{ success: boolean, sessionKey: string, fyType: number, IsIndependentConfig: boolean }
   */
  async saveFyTypeByPlatform(opts = {}) {
    try {
      const platform = normalizePlatformId(opts.platform);
      const sessionKey = String(opts.sessionKey || '').trim();
      const nextFyType = normalizeFyTypeValue(opts.fyType);
      if (!platform) {
        return { success: false, error: 'platform is required' };
      }
      if (!sessionKey) {
        return { success: false, error: 'sessionKey is required' };
      }
      const rawFy = Number(opts.fyType);
      if (!Number.isFinite(rawFy) || !ALLOWED_FY_TYPES.has(rawFy)) {
        return { success: false, error: 'fyType is invalid' };
      }
      const rowObj = await readSessionConfigJson(sessionKey);

      if (rowObj?.IsIndependentConfig === true) {
        const dbPayload = {
          ...rowObj,
          IsIndependentConfig: true,
          uiState: {
            ...(rowObj.uiState || {}),
            fyType: nextFyType,
            independentTranslateEnabled: true,
          },
          savedAt: new Date().toISOString(),
        };
        const dbRet = await saveSessionConfigJson(sessionKey, dbPayload);
        if (!dbRet?.success) {
          return { success: false, error: dbRet?.msg || 'db save failed' };
        }
        broadcastTranslateConfigUpdated(platform, 'translateConfigNew', sessionKey);
        return { success: true, config: dbRet.config };
      }

      const dbPayload = {
        ...(rowObj && typeof rowObj === 'object' ? rowObj : {}),
        IsIndependentConfig: false,
        uiState: {
          ...(rowObj?.uiState || {}),
          fyType: nextFyType,
        },
        savedAt: new Date().toISOString(),
      };
      delete dbPayload.uiState.independentTranslateEnabled;
      const dbRet = await saveSessionConfigJson(sessionKey, dbPayload);
      if (!dbRet?.success) {
        return { success: false, error: dbRet?.msg || 'db save failed' };
      }
      broadcastTranslateConfigUpdated(platform, 'translateConfigNew', sessionKey);
      return { success: true, config: dbRet.config };
    } catch (err) {
      Log.error('[translateConfigCtr.saveFyTypeByPlatform] failed:', err);
      return { success: false, error: err.message };
    }
  }


}

TranslateConfigCtrController.toString = () => '[class TranslateConfigCtrController]';
module.exports = TranslateConfigCtrController;

