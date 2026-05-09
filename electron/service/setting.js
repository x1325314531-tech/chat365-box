'use strict';

const { Service } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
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
    const { platformId } = args;
    const configStorage = getConfigJsonStorage();
    const allConfigs = configStorage.getItem('platformTranslationConfigs') || {};
    
    let config = allConfigs[platformId];
    let isSystemDefault = false;

    if (!config) {
      config = DEFAULT_PLATFORM_TRANSLATION_CONFIG;
      isSystemDefault = true;
    }

    return {
      status: true,
      data: {
        ...config,
        _isSystemDefault: isSystemDefault
      }
    };
  }

  /**
   * 保存指定平台的翻译配置
   */
  async saveTranslationConfig(args) {
    const { platformId, configData } = args;
    const configStorage = getConfigJsonStorage();
    const allConfigs = configStorage.getItem('platformTranslationConfigs') || {};
    
    allConfigs[platformId] = configData;
    configStorage.setItem('platformTranslationConfigs', allConfigs);

    return {
      status: true,
      message: '保存成功'
    };
  }
}

SettingService.toString = () => '[class SettingService]';

module.exports = SettingService;
