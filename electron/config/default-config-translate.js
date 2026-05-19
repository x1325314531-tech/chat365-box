'use strict';

/**
 * 翻译配置集中定义：默认结构、config.json 存储键规则、合并逻辑。
 * 升级存储版本时只需改 TRANSLATE_CONFIG_STORAGE_KEY_PREFIX（及 schemaVersion）。
 */
/** config.json 按平台存储键前缀，完整键为 `${PREFIX}${platformId}` */
const TRANSLATE_CONFIG_STORAGE_KEY_PREFIX = 'translateConfig_V3_';
const DEFAULT_CONFIG_TRANSLATE = {
  schemaVersion: 3,
  sendSettings: {
    send_blockChinese: true,
    send_languageSource: 'auto',
    send_languageTarget: 'en',
    send_normal_LanguageChannel: 'Baidu',
    send_ai_LanguageChannel: 'Gemini',
    send_ai_historyCountToggle: false,
    send_ai_historyCount: 3,
    send_ai_emotionToggle: false,
    send_ai_tone: 'friendly',
    send_ai_theme: 'general',
    send_ai_role: 'assistant',
    send_englishDialect: 'american',
  },
  receiveSettings: {
    rec_LanguageChannel: 'Baidu',
    rec_LanguageSource: 'auto',
    rec_LanguageTarget: 'zh',
    rec_showTranslateConfigEntry: true,
    rec_auto_translate: true,
  },
  uiState: {
    fyType: 2,
    independentTranslateEnabled: false,
  },
  IsIndependentConfig: false,
};
//==================================== 以下是配套方法 ==================================================/
function normalizePlatformId(platform) {
  return String(platform || '').trim().toLowerCase();
}

/** 生成平台在 config.json 中的存储键，如 translateConfigV3_facebook */
function getTranslateConfigStorageKey(platform) {
  const p = normalizePlatformId(platform);
  if (!p) {
    throw new Error('platform is required');
  }
  return `${TRANSLATE_CONFIG_STORAGE_KEY_PREFIX}${p}`;
}

function getTranslateConfigBySysDefault() {
  return JSON.parse(JSON.stringify(DEFAULT_CONFIG_TRANSLATE));
}

/** 将已存配置与默认结构深度合并；cfg 为空时返回完整默认对象；说明：在对象字面量里，后面的展开会覆盖前面同名的键。*/
function mergeConfigTranslate(cfg) {
  const defaults = getTranslateConfigBySysDefault();
  if (!cfg || typeof cfg !== 'object') {
    return defaults;
  }
  return {
    ...defaults,
    ...cfg,
    sendSettings: {
      ...defaults.sendSettings,
      ...(cfg.sendSettings || {}),
    },
    receiveSettings: {
      ...defaults.receiveSettings,
      ...(cfg.receiveSettings || {}),
    },
    uiState: {
      ...defaults.uiState,
      ...(cfg.uiState || {}),
    },
  };
}

module.exports = {  
  normalizePlatformId,
  getTranslateConfigStorageKey,
  getDefaultConfigTranslate: getTranslateConfigBySysDefault,
  mergeConfigTranslate,
};
