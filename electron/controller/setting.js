'use strict';

const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { getSettingService } = require('../lib/runtime');

class SettingController extends Controller {
  constructor(ctx) {
    super(ctx);
  }

  /**
   * 获取指定平台的翻译配置
   */
  async getTranslationConfig(args) {
    const { platformId } = args;
    if (!platformId) {
      return { status: false, message: 'platformId is required' };
    }

    try {
      Log.info('[SettingController] getTranslationConfig called with:', args);
      return await getSettingService().getTranslationConfig(args);
    } catch (error) {
      Log.error('[SettingController] getTranslationConfig error:', error);
      return { status: false, message: error.message };
    }
  }

  /**
   * 保存指定平台的翻译配置
   */
  async saveTranslationConfig(args) {
    const { platformId, configData } = args;
    if (!platformId || !configData) {
      return { status: false, message: 'platformId and configData are required' };
    }

    try {
      return await getSettingService().saveTranslationConfig(args);
    } catch (error) {
      Log.error('[SettingController] saveTranslationConfig error:', error);
      return { status: false, message: error.message };
    }
  }

  /**
   * 删除指定平台的翻译配置
   */
  async deleteTranslationConfig(args) {
    try {
      return await getSettingService().deleteTranslationConfig(args);
    } catch (error) {
      Log.error('[SettingController] deleteTranslationConfig error:', error);
      return { status: false, message: error.message };
    }
  }

  /**
   * 清空 translation_configs 表
   */
  async clearTranslationConfigs() {
    try {
      return await getSettingService().clearTranslationConfigs();
    } catch (error) {
      Log.error('[SettingController] clearTranslationConfigs error:', error);
      return { status: false, message: error.message };
    }
  }
}

SettingController.toString = () => '[class SettingController]';

module.exports = SettingController;
