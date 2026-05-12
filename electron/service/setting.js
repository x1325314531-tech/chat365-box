'use strict';

const { Service } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { app } = require('electron');
const { getConfigJsonStorage } = require('../lib/config-json-storage');
const { DEFAULT_PLATFORM_TRANSLATION_CONFIG } = require('../bootstrap/defaults');

class SettingService extends Service {
  constructor(ctx) {
    super(ctx);
  }

  /**
   * 获取指定平台的翻译配置
   */
  async getTranslationConfig(args) {
    const platformId = String(args.platformId || '').toLowerCase();
    const accountId = String(args.accountId || 'default');
    const sessionId = String(args.sessionId || 'default');
    
    try {
      let record = app.sdb.selectOne('translation_configs', {
        platform_id: platformId,
        account_id: accountId,
        session_id: sessionId
      });

      let config;
      let isSystemDefault = false;

      if (record && record.config_data) {
        config = JSON.parse(record.config_data);
      } else {
        if (sessionId !== 'default') {
          record = app.sdb.selectOne('translation_configs', {
            platform_id: platformId,
            account_id: accountId,
            session_id: 'default'
          });
        }

        if (record && record.config_data) {
          config = JSON.parse(record.config_data);
        } else {
          config = DEFAULT_PLATFORM_TRANSLATION_CONFIG;
          isSystemDefault = true;
        }
      }

      return {
        status: true,
        data: {
          ...config,
          _isSystemDefault: isSystemDefault
        }
      };
    } catch (err) {
      Log.error('[SettingService] getTranslationConfig error:', err);
      return {
        status: true,
        data: {
          ...DEFAULT_PLATFORM_TRANSLATION_CONFIG,
          _isSystemDefault: true
        }
      };
    }
  }

  /**
   * 保存指定平台的翻译配置
   */
  async saveTranslationConfig(args) {
    const platformId = String(args.platformId || '').toLowerCase();
    const accountId = String(args.accountId || 'default');
    const sessionId = String(args.sessionId || 'default');
    const configData = args.configData;
    
    try {
      Log.info(`[SettingService] saveTranslationConfig for platform: ${platformId}, account: ${accountId}`);
      const record = app.sdb.selectOne('translation_configs', {
        account_id: accountId,
        platform_id: platformId,
        session_id: sessionId
      });
      
      const configStr = JSON.stringify(configData);
      
      if (record) {
        app.sdb.update('translation_configs', {
          config_data: configStr,
          updated_at: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().replace('T', ' ').substring(0, 19)
        }, {
          id: record.id
        });
      } else {
        app.sdb.insert('translation_configs', {
          account_id: accountId,
          platform_id: platformId,
          session_id: sessionId,
          config_data: configStr,
          updated_at: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().replace('T', ' ').substring(0, 19)
        });
      }

      // 实时通知所有窗口配置已更新
      const { BrowserWindow } = require('electron');
      const allWindows = BrowserWindow.getAllWindows();
      allWindows.forEach(win => {
        win.webContents.send('config-updated', {
          platformId,
          accountId,
          sessionId
        });
      });

      return {
        status: true,
        message: '保存成功'
      };
    } catch (err) {
      Log.error('[SettingService] saveTranslationConfig error:', err);
      return {
        status: false,
        message: '保存失败: ' + err.message
      };
    }
  }
}

SettingService.toString = () => '[class SettingService]';

module.exports = SettingService;
