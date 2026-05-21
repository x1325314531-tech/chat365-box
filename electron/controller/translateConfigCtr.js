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

function broadcastTranslateConfigUpdated(type) {
  try {
    webContents.getAllWebContents().forEach((wc) => {
      if (!wc.isDestroyed()) {
        wc.send('translate-config-updated', { type });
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
   * 保存翻译配置(新)：全局写入 translateConfigV3_{platform}；独立配置写 session.db。
   * args 须含 platform；全局分支委托 saveTranslateCfgByPlatform_onFile。
   */
  async saveTranslateConfigNew(args) {
    Log.info('   -------------------saveTranslateConfigNew-----------------   ');
    try {
      const nextArg = args && typeof args === 'object' ? args : {};
      const platform = normalizePlatformId(nextArg.platform);
      if (!platform) {
        Log.info('   -------------------saveTranslateConfigNew出错了----------------- platform is required  ');
        return { success: false, error: 'platform is required' };
      }
      const sessionKey = String(nextArg._sessionKey || '').trim();
      const payloadForDb = { ...nextArg };
      delete payloadForDb._sessionKey;
      delete payloadForDb.platform;

      if (payloadForDb.IsIndependentConfig && sessionKey) {
        Log.info('保存独立翻译配置到 session.db，sessionKey=', sessionKey);
        const FacebookCtrController = require('./facebookCtr');
        const ctr = new FacebookCtrController();
        const dbPayload = {
          ...payloadForDb,
          IsIndependentConfig: true,
          uiState: {
            ...(payloadForDb.uiState || {}),
            independentTranslateEnabled: true,
          },
        };
        const dbRet = await ctr.saveIndependentTranslateConfigSession({
          sessionKey,
          payload: dbPayload,
        });
        if (!dbRet?.success) {
          return { success: false, error: dbRet?.msg || 'db save failed' };
        }
        const prevObj = (await this.getTranslateCfgByPlatform_onFile({ platform })) || {};
        const nextFile = {
          ...prevObj,
          IsIndependentConfig: false,
          schemaVersion: dbPayload.schemaVersion ?? prevObj.schemaVersion ?? 2,
          savedAt: dbPayload.savedAt || new Date().toISOString(),
          uiState: {
            ...(prevObj.uiState || {}),
            ...(payloadForDb.uiState || {}),
            independentTranslateEnabled: true,
          },
        };
        await this.saveTranslateCfgByPlatform_onFile({ platform, ...nextFile });
        app.translateConfigNew = await ctr.getTranslateConfigNewResolved({ sessionKey, platform });
        broadcastTranslateConfigUpdated('translateConfigNew');
        return { success: true };//====>返回成功
      }

      const clearIndependentRow =
        sessionKey &&
        nextArg.uiState &&
        Object.prototype.hasOwnProperty.call(nextArg.uiState, 'independentTranslateEnabled') &&
        nextArg.uiState.independentTranslateEnabled === false;
      if (clearIndependentRow) {
        const FacebookCtrController = require('./facebookCtr');
        const ctr = new FacebookCtrController();
        const delRet = await ctr.deleteIndependentTranslateConfigSession({ sessionKey });
        if (!delRet?.success) {
          Log.warn('[translateConfigCtr.saveTranslateConfigNew] clear independent session row failed:', delRet?.msg || delRet);
        } else {
          Log.info('[translateConfigCtr.saveTranslateConfigNew] removed independent translate row for sessionKey=', sessionKey);
        }
      }

      Log.info(`保存翻译配置(新)到平台配置文件 platform=${platform}`);
      const fileSave = await this.saveTranslateCfgByPlatform_onFile({ platform, ...payloadForDb });
      if (fileSave?.success) {
        app.translateConfigNew = await this.getTranslateCfgByPlatform_onFile({ platform });
        broadcastTranslateConfigUpdated('translateConfigNew');
      }
      return fileSave;
    } catch (err) {
      Log.error('保存翻译配置(新)失败:', err);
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
      const FacebookCtrController = require('./facebookCtr');
      const ctr = new FacebookCtrController();
      const config = await ctr.getTranslateConfigNewResolved({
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
   * 按平台保存全局翻译配置（仅 config.json，键 translateConfigV2_{platform}）。
   * args: { platform, ...configPayload }
   */
  async saveTranslateCfgByPlatform_onFile(args) {
    try {
      const raw = args && typeof args === 'object' ? args : {};
      const platform = normalizePlatformId(raw.platform);
      if (!platform) {
        return { success: false, error: 'platform is required' };
      }

      const configStorage = getConfigJsonStorage();
      const storageKey = getTranslateConfigStorageKey(platform);
      const prev = configStorage.getItem(storageKey);
      const prevObj = prev && typeof prev === 'object' ? prev : {};
      const nextArg = { ...raw };
      delete nextArg.platform;
      delete nextArg._sessionKey;

      Log.info(`保存平台全局翻译配置到 config.json（键 ${storageKey}）`);

      const merged = mergeConfigTranslate({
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
      broadcastTranslateConfigUpdated(storageKey);
      return { success: true };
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

      const configStorage = getConfigJsonStorage();
      const storageKey = getTranslateConfigStorageKey(platform);
      const sysConfig = {
        ...getDefaultConfigTranslate(),
        savedAt: new Date().toISOString(),
      };

      Log.info(`重置平台翻译配置为系统默认（键 ${storageKey}）`);
      configStorage.setItem(storageKey, sysConfig);
      broadcastTranslateConfigUpdated(storageKey);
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
      const mergedConfig = mergeConfigTranslate(hasStoredConfig ? raw : null);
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



}

TranslateConfigCtrController.toString = () => '[class TranslateConfigCtrController]';
module.exports = TranslateConfigCtrController;

