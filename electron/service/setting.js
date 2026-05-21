'use strict';

const { Service } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { app } = require('electron');
const { DEFAULT_PLATFORM_TRANSLATION_CONFIG } = require('../bootstrap/defaults');

class SettingService extends Service {
  constructor(ctx) {
    super(ctx);
  }

  notifyTranslationConfigUpdated(payload = {}) {
    try {
      const { webContents } = require('electron');
      const allWebContents = webContents.getAllWebContents();
      allWebContents.forEach((wc) => {
        try {
          wc.send('config-updated', payload);
        } catch (_) {
          // ignore
        }
      });
    } catch (_) {
      // ignore
    }
  }

  /**
   * 获取指定平台的翻译配置
   */
  async getTranslationConfig(args) {
    const platformId = String(args.platformId || '').toLowerCase();
    const accountId = String(args.accountId || 'default');
    const sessionId = String(args.sessionId || '');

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
        if (sessionId !== '') {
          record = app.sdb.selectOne('translation_configs', {
            platform_id: platformId,
            account_id: accountId,
            session_id: ''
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
          _isSystemDefault: isSystemDefault,
          _isIndependent: !!(record && record.session_id !== '')
        }
      };
    } catch (err) {
      Log.error('[SettingService] getTranslationConfig error:', err);
      return {
        status: true,
        data: {
          ...DEFAULT_PLATFORM_TRANSLATION_CONFIG,
          _isSystemDefault: true,
          _isIndependent: false
        }
      };
    }
  }

  /**
   * 删除指定平台的翻译配置
   */
  async deleteTranslationConfig(args) {
    const platformId = String(args.platformId || '').toLowerCase();
    const accountId = String(args.accountId || 'default');
    const sessionId = String(args.sessionId || '');

    try {
      Log.info(`[SettingService] deleteTranslationConfig for platform: ${platformId}, account: ${accountId}, session: ${sessionId}`);
      app.sdb.delete('translation_configs', {
        account_id: accountId,
        platform_id: platformId,
        session_id: sessionId
      });

      this.notifyTranslationConfigUpdated({
        platformId,
        accountId,
        sessionId
      });

      return {
        status: true,
        message: '删除成功'
      };
    } catch (err) {
      Log.error('[SettingService] deleteTranslationConfig error:', err);
      return {
        status: false,
        message: '删除失败: ' + err.message
      };
    }
  }

  /**
   * 保存指定平台的翻译配置
   */
  async saveTranslationConfig(args) {
    const platformId = String(args.platformId || '').toLowerCase();
    const accountId = String(args.accountId || 'default');
    const sessionId = String(args.sessionId || '');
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

      this.notifyTranslationConfigUpdated({
        platformId,
        accountId,
        sessionId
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

  /**
   * 清空 session.db 中的 translation_configs 表
   */
  async clearTranslationConfigs() {
    try {
      Log.info('[SettingService] clearTranslationConfigs');
      const info = app.sdb.db.prepare('DELETE FROM translation_configs').run();

      this.notifyTranslationConfigUpdated({
        table: 'translation_configs',
        cleared: true
      });

      return {
        status: true,
        message: '清空成功',
        changes: info.changes || 0
      };
    } catch (err) {
      Log.error('[SettingService] clearTranslationConfigs error:', err);
      return {
        status: false,
        message: '清空失败: ' + err.message
      };
    }
  }
}

SettingService.toString = () => '[class SettingService]';

module.exports = SettingService;
