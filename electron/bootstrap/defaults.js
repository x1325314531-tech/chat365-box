'use strict';

const DEFAULT_TRANSLATE_CONFIG = {
  sendAutoTranslate: true,
  sendChannel: 'Baidu',
  sendTargetLang: 'en',
  translatePreview: false,
  blockChineseMessage: false,
  blockChineseTranslation: true,
  receiveAutoTranslate: true,
  receiveChannel: 'Baidu',
  receiveTargetLang: 'zh',
  sendAutoNotTranslate: false,
  sendAutoNotSourceLang: 'en',
  sendAutoNotTargetLang: 'zh',
  sendColoseChannel: 'Baidu',
  sendVoiceSourceLang: 'zh',
  sendVoiceTargetLang: 'en',
  sendVoiceChannel: 'Baidu',
  receiveVoiceSourceLang: 'en',
  receiveVoiceTargetLang: 'zh',
  receiveVoiceChannel: 'Baidu',
  showTranslateConfig: true
};

const DEFAULT_AI_CONFIG = {
  whatsapp: {
    aiReplyToggle: false,
    model: 'Gemini',
    historyCount: 3,
    tone: 'default',
    theme: 'default',
    role: 'default',
    toneName: '默认',
    themeName: '默认',
    roleName: '默认',
  },
  telegram: {
    model: 'Gemini',
    historyCount: 3,
    tone: '默认',
    theme: '默认',
    role: '朋友'
  },
  tiktok: {
    aiReplyToggle: false,
    model: 'Gemini',
    historyCount: 3,
    tone: 'default',
    theme: 'default',
    role: 'default',
    toneName: '默认',
    themeName: '默认',
    roleName: '默认',
  },
  facebook: {
    aiReplyToggle: false,
    model: 'Gemini',
    historyCount: 3,
    tone: 'default',
    theme: 'default',
    role: 'default',
    toneName: '默认',
    themeName: '默认',
    roleName: '默认',
  }
};

const DEFAULT_AI_TRANSLATE_CONFIG = {
  whatsapp: {
    aiTranslationToggle: false, 
    aiTranslationPreview: false,
    model: 'Gemini',
    historyCountToggle: true,
    historyCount: 3,
    aiTranslationTargetLang: '',
    enTargetLang: '',
    validationLevel: 'rules',
    aiPolishingSwitch: false,
    imageScreenshotToggle: false
  },
  telegram: {
    aiTranslationToggle: false,
    aiTranslationPreview: false,
    model: 'Gemini',
    historyCountToggle: true,
    historyCount: 3,
    aiTranslationTargetLang: '',
    enTargetLang: '',
    validationLevel: 'rules'
  },
  tiktok: {
    aiTranslationToggle: false, 
    aiTranslationPreview: false,
    model: 'Gemini',
    historyCountToggle: true,
    historyCount: 3,
    aiTranslationTargetLang: '',
    enTargetLang: '',
    validationLevel: 'rules',
    aiPolishingSwitch: false,
    imageScreenshotToggle: false
  },
  facebook: {
    aiTranslationToggle: false, 
    aiTranslationPreview: false,
    model: 'Gemini',
    historyCountToggle: true,
    historyCount: 3,
    aiTranslationTargetLang: '',
    enTargetLang: '',
    validationLevel: 'rules',
    aiPolishingSwitch: false,
    imageScreenshotToggle: false
  }
};

const DEFAULT_PLATFORMS = [
  { platform: 'Telegram', url: 'https://web.telegram.org/a/' },
  { platform: 'TelegramK', url: 'https://web.telegram.org/k/' },
  { platform: 'FaceBook', url: 'https://www.facebook.com/messages/' },
  { platform: 'WhatsApp', url: 'https://web.whatsapp.com/' },
  { platform: 'Zalo', url: 'https://chat.zalo.me/' },
  { platform: 'TikTok', url: 'https://www.tiktok.com/' },
  { platform: 'FaceBook', url: 'https://www.facebook.com/' },
  { platform: 'Browser', url: 'about:blank' },
  { platform: 'X', url: 'https://x.com/' },
  { platform: 'Messenger', url: 'https://www.messenger.com/' },
  { platform: 'Instagram', url: 'https://www.instagram.com/' },
  { platform: 'Line', url: 'chrome-extension://ophjlpahpchlmihnnnihgmmeilfjmjjc/index.html' },
];


const DEFAULT_PLATFORM_TRANSLATION_CONFIG = {
  send: {
    text: {
      isAuto: true,
      autoOptions: {
        channel: 'google',
        sourceLang: 'zh',
        targetLang: 'en',
        showPreview: false,
        blockContainsZh: true
      },
      manualOptions: {
        showTranslationBelow: true,
        channel: 'google',
        sourceLang: 'en',
        targetLang: 'zh',
        blockZhMessage: true
      },
      aiConfig: {
        model: 'Gemini',
        englishDialect: "british",
        historyContext: {
          isEnabled: false,
          count: 0
        },
        polish: {
          isEnabled: false,
          model: 'Gemini',
          historyContext: {
            isEnabled: false,
            count: 0
          },
          style: {
            tone: 'default',
            theme: 'default',
            role: 'default'
          }
        }
      }
    },
    voice: {
      showTranslationBelow: true,
      channel: 'google',
      sourceLang: 'zh',
      targetLang: 'en'
    }
  },
  receive: {
    text: {
      isAuto: true,
      autoOptions: {
        channel: 'google',
        sourceLang: 'en',
        targetLang: 'zh'
      }
    },
    voice: {
      showTranslationBelow: true,
      channel: 'google',
      sourceLang: 'en',
      targetLang: 'zh'
    }
  },
  chat: {
    manualTranslation: true,
    showConfigInChat: true,
    showSourcePlatform: false
  }
};

module.exports = {
  DEFAULT_TRANSLATE_CONFIG,
  DEFAULT_AI_CONFIG,
  DEFAULT_AI_TRANSLATE_CONFIG,
  DEFAULT_PLATFORMS,
  DEFAULT_PLATFORM_TRANSLATION_CONFIG,
};
