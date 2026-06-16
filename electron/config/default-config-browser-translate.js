'use strict';

const BROWSER_TRANSLATE_CONFIG_KIND = 'browser';

const DEFAULT_BROWSER_TRANSLATE_CONFIG = {
  schemaVersion: 1,
  configKind: BROWSER_TRANSLATE_CONFIG_KIND,
  IsIndependentConfig: false,
  inputSettings: {
    languageSource: 'auto',
    languageTarget: 'en',
  },
  displaySettings: {
    languageSource: 'auto',
    languageTarget: 'zh',
  },
  featureToggles: {
    enableInputTranslate: true,
    enableTextTranslate: true,
    enableImageTranslate: true,
  },
};

function getDefaultBrowserTranslateConfig() {
  return JSON.parse(JSON.stringify(DEFAULT_BROWSER_TRANSLATE_CONFIG));
}

function mergeBrowserTranslateConfig(cfg) {
  const defaults = getDefaultBrowserTranslateConfig();
  if (!cfg || typeof cfg !== 'object') return defaults;
  return {
    ...defaults,
    ...cfg,
    inputSettings: {
      ...defaults.inputSettings,
      ...(cfg.inputSettings || {}),
    },
    displaySettings: {
      ...defaults.displaySettings,
      ...(cfg.displaySettings || {}),
    },
    featureToggles: {
      ...defaults.featureToggles,
      ...(cfg.featureToggles || {}),
    },
  };
}

function buildTranslateConfigNewFromBrowser(config, mode = 'display') {
  const merged = mergeBrowserTranslateConfig(config);
  if (mode === 'input') {
    return {
      sendSettings: {
        send_languageSource: merged.inputSettings.languageSource || 'auto',
        send_languageTarget: merged.inputSettings.languageTarget || 'en',
        send_blockChinese: false,
      },
    };
  }
  return {
    receiveSettings: {
      rec_LanguageSource: merged.displaySettings.languageSource || 'auto',
      rec_LanguageTarget: merged.displaySettings.languageTarget || 'zh',
    },
  };
}

module.exports = {
  BROWSER_TRANSLATE_CONFIG_KIND,
  getDefaultBrowserTranslateConfig,
  mergeBrowserTranslateConfig,
  buildTranslateConfigNewFromBrowser,
};
