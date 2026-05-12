/**
 * 默认翻译配置 (TranslationConfig Default)
 * 适用于全局兜底或新会话初始化
 */
const defaultTranslationConfig = {
  send: {
    text: {
      isAuto: true, // 发送自动翻译默认关闭

      // 自动翻译（开）时的默认选项
      autoOptions: {
        channel: 'google',       // 默认通道: google (可选: google, deepl, baidu, ai)
        sourceLang: 'zh',
        targetLang: 'en',        // 默认目标语言: 英语
        showPreview: true,       // 默认开启翻译预览
        blockContainsZh: false   // 默认不拦截含中文的翻译结果
      },

      // 自动翻译（关）时的手动默认选项
      manualOptions: {
        showTranslationBelow: true, // 默认显示消息下方译文
        channel: 'google',          // 默认通道
        sourceLang: 'zh',         // 默认来源语言: 自动识别
        targetLang: 'en',           // 默认目标语言: 英语
        blockZhMessage: false       // 默认不拦截含中文的原始消息
      },

      // AI 通道专属配置 (当 channel === 'ai' 时生效)
      aiConfig: {
        model: 'Gemini',            // 默认翻译模型
        englishDialect: "british",       // 英语方言  英文方言: british, american (可选)
        // showAiPreview: true,        // 默认开启 AI 翻译预览
        // 翻译的上下文设置
        historyContext: {
          isEnabled: false,         // 默认不携带历史记录
          count: 0                  // 默认携带前 3 条
        },

        // 润色功能设置 (ReplyPolisher Agent)
        polish: {
          isEnabled: false,         // 默认关闭润色
          model: 'Gemini',     // 润色模型通常要求高响应速度

          // 润色的上下文设置
          historyContext: {
            isEnabled: false,
            count: 0
          },

          // 润色风格设置字典
          style: {
            tone: 'professional',   // 默认语调: 专业
            theme: 'general',       // 默认主题: 常规沟通
            role: 'customer_service'// 默认角色: 客服
          }
        }
      }
    },

    // 发送语音设置
    voice: {
      showTranslationBelow: true,
      channel: 'google',
      sourceLang: 'zh',             // 语音发送来源默认中文
      targetLang: 'en'              // 目标默认英文
    }
  },

  receive: {
    // 接收文本设置
    text: {
      isAuto: true,                // 接收自动翻译默认关闭
      autoOptions: {
        channel: 'google',
        sourceLang: 'en',          // 接收一般只用普通翻译通道即可
        targetLang: 'zh'            // 接收时默认翻译为中文
      }
    },

    // 接收语音设置
    voice: {
      showTranslationBelow: true,
      channel: 'google',
      sourceLang: 'en',           // 对方发来的语音，来源语言通常为 auto 或默认英文
      targetLang: 'zh'              // 翻译成中文
    }
  },

  chat: {
    manualTranslation: true,
    showConfigInChat: true,
    showSourcePlatform: false
  }
};

module.exports = {
  defaultTranslationConfig
};
