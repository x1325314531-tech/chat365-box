'use strict';

const { getLanguages, getCachedLanguages, clearLanguageListCache } = require('../remote/language');
const {
  getDictData,
  getCachedDictData,
  clearDictDataCache,
  getBoxAgentTone,
  getBoxAgentTheme,
  getBoxAgentRole,
  getBoxAgentModels,
  getBoxAgentToneCached,
  getBoxAgentThemeCached,
  getBoxAgentRoleCached,
  getBoxAgentModelsCached,
} = require('../remote/dict');

/**
 * 参考数据（语言列表、AI 字典）统一走主进程 remote 缓存。
 * IPC：controller.referenceDataCtr.*
 */
class ReferenceDataCtrController {
  async getLanguageList(args = {}) {
    return getLanguages(!!args.force);
  }

  async getCachedLanguageList() {
    return getCachedLanguages();
  }

  async clearLanguageListCache() {
    clearLanguageListCache();
    return { success: true };
  }

  async getDictList(args = {}) {
    const dictType = String(args.dictType || '').trim();
    if (!dictType) return { code: 400, msg: 'dictType is required', data: [] };
    return getDictData(dictType, !!args.force);
  }

  async getCachedDictList(args = {}) {
    const dictType = String(args.dictType || '').trim();
    if (!dictType) return null;
    return getCachedDictData(dictType);
  }

  async clearDictListCache(args = {}) {
    clearDictDataCache(args?.dictType);
    return { success: true };
  }

  async getBoxAgentTone(args = {}) {
    return getBoxAgentTone(!!args.force);
  }

  async getBoxAgentTheme(args = {}) {
    return getBoxAgentTheme(!!args.force);
  }

  async getBoxAgentRole(args = {}) {
    return getBoxAgentRole(!!args.force);
  }

  async getBoxAgentModels(args = {}) {
    return getBoxAgentModels(!!args.force);
  }

  async getBoxAgentToneCached() {
    return getBoxAgentToneCached();
  }

  async getBoxAgentThemeCached() {
    return getBoxAgentThemeCached();
  }

  async getBoxAgentRoleCached() {
    return getBoxAgentRoleCached();
  }

  async getBoxAgentModelsCached() {
    return getBoxAgentModelsCached();
  }
}

ReferenceDataCtrController.toString = () => '[class ReferenceDataCtrController]';
module.exports = ReferenceDataCtrController;
