'use strict';

const { app, webContents } = require('electron');
const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { getConfigJsonStorage } = require('../lib/config-json-storage');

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

  async saveTranslateConfig(args) {
    try {
      Log.info('保存翻译配置到 config.json:', args);
      const configStorage = getConfigJsonStorage();
      configStorage.setItem('translateConfig', args);
      app.translateConfig = args;
      broadcastTranslateConfigUpdated('translateConfig');
      return { success: true };
    } catch (err) {
      Log.error('保存翻译配置失败:', err);
      return { success: false, error: err.message };
    }
  }

  async getTranslateConfig() {
    try {
      const configStorage = getConfigJsonStorage();
      const config = configStorage.getItem('translateConfig');
      if (config) app.translateConfig = config;
      return config;
    } catch (err) {
      Log.error('读取翻译配置失败:', err);
      return null;
    }
  }

  /**
   * 保存 translateConfigNewV2；独立配置时写 session.db 并合并 uiState。
   * IPC 仍用 translateConfigNew 形状；config.json 顶层键 translateConfigNewV2。
   */
  async saveTranslateConfigNew(args) {
    try {
      const configStorage = getConfigJsonStorage();
      const prev = configStorage.getItem('translateConfigNewV2');
      const prevObj = prev && typeof prev === 'object' ? prev : {};
      const nextArg = args && typeof args === 'object' ? args : {};
      const sessionKey = String(nextArg._sessionKey || '').trim();
      const payloadForDb = { ...nextArg };
      delete payloadForDb._sessionKey;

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
        configStorage.setItem('translateConfigNewV2', nextFile);
        app.translateConfigNew = await ctr.getTranslateConfigNewResolved({ sessionKey });
        broadcastTranslateConfigUpdated('translateConfigNew');
        return { success: true };
      }

      Log.info('保存翻译配置(新)到 config.json（键 translateConfigNewV2）:', args);
      const merged = {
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
      };
      delete merged._sessionKey;
      merged.IsIndependentConfig = false;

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

      configStorage.setItem('translateConfigNewV2', merged);
      app.translateConfigNew = merged;
      broadcastTranslateConfigUpdated('translateConfigNew');
      return { success: true };
    } catch (err) {
      Log.error('保存翻译配置(新)失败:', err);
      return { success: false, error: err.message };
    }
  }

  async getTranslateConfigNew(opts = {}) {
    try {
      const FacebookCtrController = require('./facebookCtr');
      const ctr = new FacebookCtrController();
      const config = await ctr.getTranslateConfigNewResolved(opts && typeof opts === 'object' ? opts : {});
      if (config) app.translateConfigNew = config;
      return config;
    } catch (err) {
      Log.error('读取翻译配置(新)失败:', err);
      return null;
    }
  }


  


}

TranslateConfigCtrController.toString = () => '[class TranslateConfigCtrController]';
module.exports = TranslateConfigCtrController;

