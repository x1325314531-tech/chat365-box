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

const TRANSLATE_CONFIG_SESSION_TABLE = 'translate_config_session';
const ALLOWED_FY_TYPES = new Set([0, 1, 2, 5, 6, 9]);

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
   * 保存翻译配置(新)：全局写入 translateConfigV3_{platform}；独立配置写 session.db。
   * args 须含 platform；全局分支委托 saveTranslateCfgByPlatform_onFile。
   */
  async saveTranslateConfigNew(args) {// 旧方法，等待，不调用时，可以删除！！！！！！！！
    Log.info('   -------------------saveTranslateConfigNew-----------------   ');
    Log.info('【saveTranslateConfigNew】args=', args);
    try {
      const nextArg = args && typeof args === 'object' ? args : {};
      const platform = normalizePlatformId(nextArg.platform);
      if (!platform) {
        Log.info('   -------------------saveTranslateConfigNew出错了----------------- platform is required  ');
        return { success: false, error: 'platform is required' };
      }
      const sessionKey = String(nextArg.sessionKey || '').trim();
      const payloadForArgs = { ...nextArg };
      delete payloadForArgs.sessionKey;
      delete payloadForArgs.platform;
      
      if (payloadForArgs.IsIndependentConfig && sessionKey) {//1.是独立配置
        Log.info('【saveTranslateConfigNew】保存独立翻译配置到 session.db，sessionKey=', sessionKey);
        //先从数据库获取，兜底。避免fyType丢失
        let payloadForDb = null;
        try {
          const row = await app.sdb.selectOne(TRANSLATE_CONFIG_SESSION_TABLE, { session_key: sessionKey });
          const raw = row?.config_json;
          if (raw) {
            payloadForDb = typeof raw === 'string' ? JSON.parse(raw) : raw;
          }
        } catch (err) {
          Log.warn('[translateConfigCtr.saveTranslateConfigNew] db read failed:', err?.message || err);
        }
        //准备存储，合并参数
        const TranslateWorkCtrController = require('./translateWorkCtr');
        const ctr = new TranslateWorkCtrController();
        const payloadForMerger = {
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
        };
        const dbRet = await ctr.saveIndependentTranslateConfigSession({
          sessionKey,
          payload: payloadForMerger,
        });
        if (!dbRet?.success) {
          return { success: false, error: dbRet?.msg || 'db save failed' };
        }
        const prevObj = (await this.getTranslateCfgByPlatform_onFile({ platform: platform })) || {};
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
        await this.saveTranslateCfgByPlatform_onFile({ platform: platform, sessionKey:sessionKey, ...nextFile });
        app.translateConfigNew = await ctr.getTranslateConfigNewResolved({ sessionKey:sessionKey, platform: platform });
        broadcastTranslateConfigUpdated(platform,'translateConfigNew',sessionKey);
        return { success: true };//====>返回成功
      } else if (sessionKey){//2.非独立，则删除配置
        Log.info('【saveTranslateConfigNew】删除独立翻译配置，sessionKey=', sessionKey);
        const TranslateWorkCtrController = require('./translateWorkCtr');
        const ctr = new TranslateWorkCtrController();
        const delRet = await ctr.deleteIndependentTranslateConfigSession({ sessionKey });
        if (!delRet?.success) {
          Log.warn('[translateConfigCtr.saveTranslateConfigNew] clear independent session row failed:', delRet?.msg || delRet);
        } else {
          Log.info('[translateConfigCtr.saveTranslateConfigNew] removed independent translate row for sessionKey=', sessionKey);
        }
      }
      // 这里不对全局配置文件进行操作。
      Log.info(`保存翻译配置(新)到平台配置文件 platform=${platform}`);
      const fileSave = await this.saveTranslateCfgByPlatform_onFile({ platform: platform, sessionKey, ...payloadForArgs });
      if (fileSave?.success) {
        app.translateConfigNew = await this.getTranslateCfgByPlatform_onFile({ platform: platform });
        broadcastTranslateConfigUpdated(platform,'translateConfigNew',sessionKey);
      }
      return { success: true };
    } catch (err) {
      Log.error('保存翻译配置(新)失败:', err);
      return { success: false, error: err.message };
    }
  }
  async saveTranslateConfigForDrawerRight(args) {  // 后续用这个，不用saveTranslateConfigNew。
    Log.info('   -------------------saveTranslateConfigNew-----------------   ');
    Log.info('【saveTranslateConfigNew】args=', args);
    try {
      const nextArg = args && typeof args === 'object' ? args : {};
      const platform = normalizePlatformId(nextArg.platform);
      if (!platform) {
        Log.info('   -------------------saveTranslateConfigNew出错了----------------- platform is required  ');
        return { success: false, error: 'platform is required' };
      }
      const sessionKey = String(nextArg.sessionKey || '').trim();
      const payloadForArgs = { ...nextArg };
      delete payloadForArgs.sessionKey;
      delete payloadForArgs.platform;
      
      if (payloadForArgs.IsIndependentConfig && sessionKey) {//1.是独立配置
        Log.info('【saveTranslateConfigNew】保存独立翻译配置到 session.db，sessionKey=', sessionKey);
        //先从数据库获取，兜底。避免fyType丢失
        let payloadForDb = null;
        try {
          const row = await app.sdb.selectOne(TRANSLATE_CONFIG_SESSION_TABLE, { session_key: sessionKey });
          const raw = row?.config_json;
          if (raw) {
            payloadForDb = typeof raw === 'string' ? JSON.parse(raw) : raw;
          }
        } catch (err) {
          Log.warn('[translateConfigCtr.saveTranslateConfigNew] db read failed:', err?.message || err);
        }
        //准备存储，合并参数
        const TranslateWorkCtrController = require('./translateWorkCtr');
        const ctr = new TranslateWorkCtrController();
        const payloadForMerger = {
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
        };
        const dbRet = await ctr.saveIndependentTranslateConfigSession({
          sessionKey,
          payload: payloadForMerger,
        });
        if (!dbRet?.success) {
          return { success: false, error: dbRet?.msg || 'db save failed' };
        }
        const prevObj = (await this.getTranslateCfgByPlatform_onFile({ platform: platform })) || {};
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
        await this.saveTranslateCfgByPlatform_onFile({ platform: platform, sessionKey:sessionKey, ...nextFile });
        app.translateConfigNew = await ctr.getTranslateConfigNewResolved({ sessionKey:sessionKey, platform: platform });
        broadcastTranslateConfigUpdated(platform,'translateConfigNew',sessionKey);
        return { success: true };//====>返回成功
      } else if (sessionKey){//2.非独立，则删除配置
        Log.info('【saveTranslateConfigNew】删除独立翻译配置，sessionKey=', sessionKey);
        const TranslateWorkCtrController = require('./translateWorkCtr');
        const ctr = new TranslateWorkCtrController();
        const delRet = await ctr.deleteIndependentTranslateConfigSession({ sessionKey });
        if (!delRet?.success) {
          Log.warn('[translateConfigCtr.saveTranslateConfigNew] clear independent session row failed:', delRet?.msg || delRet);
        } else {
          Log.info('[translateConfigCtr.saveTranslateConfigNew] removed independent translate row for sessionKey=', sessionKey);
        }
        return { success: true };
      }else{
        Log.error('【saveTranslateConfigNew】保存翻译配置(新)失败:sessionKey为空');
        return { success: false };
      }
    } catch (err) {
      Log.error('【saveTranslateConfigNew】保存翻译配置(新)失败:', err);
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
      const TranslateWorkCtrController = require('./translateWorkCtr');
      const ctr = new TranslateWorkCtrController();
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
      const sessionKey=String(raw.sessionKey || '').trim();
      const configStorage = getConfigJsonStorage();
      const storageKey = getTranslateConfigStorageKey(platform);
      const prev = configStorage.getItem(storageKey);
      const prevObj = prev && typeof prev === 'object' ? prev : {};
      const nextArg = { ...raw };
      delete nextArg.platform;
      delete nextArg.sessionKey;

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
      broadcastTranslateConfigUpdated(platform,'translateConfigNew',sessionKey);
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
      const sysConfig = {
        ...getDefaultConfigTranslate(),
        savedAt: new Date().toISOString(),
      };
      delete sysConfig.sessionKey;
      Log.info(`重置平台翻译配置为系统默认（键 ${storageKey}）`);
      configStorage.setItem(storageKey, sysConfig);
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
        try {
          const row = await app.sdb.selectOne(TRANSLATE_CONFIG_SESSION_TABLE, { session_key: sk });
          const raw = row?.config_json;
          if (raw) {
            const rowObj = typeof raw === 'string' ? JSON.parse(raw) : raw;
            if (rowObj.IsIndependentConfig === true) {
              return { success: true, sessionKey: sk, ...pickFyTypePayload(rowObj) };
            }
          } else {
            Log.info('执行getFyTypeByPlatform，不存在独立配置！！！！');
          }
        } catch (err) {
          Log.warn('[translateConfigCtr.getFyTypeByPlatform] db read failed:', err?.message || err);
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
   * 独立配置写 session.db；否则写 config.json（saveTranslateCfgByPlatform_onFile）。
   * 输入：{ platform: string, sessionKey: string, fyType: number }
   * 返回：{ success: boolean, sessionKey: string, fyType: number, IsIndependentConfig: boolean }
   */
  async saveFyTypeByPlatform(opts = {}) {//，platform, sessionKey, fyType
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
      let rowObj = null;
      try {
        const row = await app.sdb.selectOne(TRANSLATE_CONFIG_SESSION_TABLE, { session_key: sessionKey });
        const raw = row?.config_json;
        if (raw) {
          rowObj = typeof raw === 'string' ? JSON.parse(raw) : raw;
        }
      } catch (err) {
        Log.warn('[translateConfigCtr.saveFyTypeByPlatform] db read failed:', err?.message || err);
      }

      if (rowObj?.IsIndependentConfig === true) {
        const TranslateWorkCtrController = require('./translateWorkCtr');
        const ctr = new TranslateWorkCtrController();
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
        const dbRet = await ctr.saveIndependentTranslateConfigSession({
          sessionKey: sessionKey,
          payload: dbPayload,
        });
        if (!dbRet?.success) {
          return { success: false, error: dbRet?.msg || 'db save failed' };
        }
        return { success: true, config: dbRet.config };//主要：dbPayload没再从DB提取！！！
      }

      const prevObj = (await this.getTranslateCfgByPlatform_onFile({ platform: platform })) || {};
      const fileSave = await this.saveTranslateCfgByPlatform_onFile({
        platform: platform,
        sessionKey: sessionKey,
        uiState: {
          ...(prevObj.uiState || {}),
          fyType: nextFyType,
        },
        savedAt: new Date().toISOString(),
      });
      if (!fileSave?.success) {
        return { success: false, error: fileSave?.error || 'file save failed' };
      }
      return {
        success: true,
        config: fileSave.config,
      };
    } catch (err) {
      Log.error('[translateConfigCtr.saveFyTypeByPlatform] failed:', err);
      return { success: false, error: err.message };
    }
  }


}

TranslateConfigCtrController.toString = () => '[class TranslateConfigCtrController]';
module.exports = TranslateConfigCtrController;

