/**
 * X 帖子翻译 Provider：microsoft（主进程 IPC）/ system（本系统接口）。
 * 手动重试：先微软，失败再系统 Google 译中文。
 */
(() => {
  if (window.__chat365_x_post_translate_provider__) return;

  const PROVIDER_MICROSOFT = 'microsoft';
  const PROVIDER_SYSTEM = 'system';
  const FALLBACK_TARGET_LANG = 'zh';
  const FALLBACK_TRANSLATE_PLATFORM = 'Google';
  const REMOTE_TRANSLATE_BY_MICROSOFT_EDGE = 1;
  const REMOTE_TRANSLATE_BY_GOOGLE_CHROME = 2;
  const REMOTE_TRANSLATE_BY_MICROSOFT_OR_GOOGLE = 3;
  const REMOTE_TRANSLATE_CHANNEL = REMOTE_TRANSLATE_BY_MICROSOFT_OR_GOOGLE;

  const REMOTE_TRANSLATE_METHODS = {
    [REMOTE_TRANSLATE_BY_MICROSOFT_EDGE]: 'controller.translateWorkCtr.translateBatchByMicrosoftEdge',
    [REMOTE_TRANSLATE_BY_GOOGLE_CHROME]: 'controller.translateWorkCtr.translateBatchByGoogleChrome',
    [REMOTE_TRANSLATE_BY_MICROSOFT_OR_GOOGLE]: 'controller.translateWorkCtr.translateBatchByMicrosoftOrGoogle',
  };
  const REMOTE_TRANSLATE_NAMES = {
    [REMOTE_TRANSLATE_BY_MICROSOFT_EDGE]: 'Microsoft Edge',
    [REMOTE_TRANSLATE_BY_GOOGLE_CHROME]: 'Google Chrome',
    [REMOTE_TRANSLATE_BY_MICROSOFT_OR_GOOGLE]: 'Microsoft or Google',
  };

  const getRemoteTranslateMethod = () => (
    REMOTE_TRANSLATE_METHODS[REMOTE_TRANSLATE_CHANNEL]
    || REMOTE_TRANSLATE_METHODS[REMOTE_TRANSLATE_BY_MICROSOFT_EDGE]
  );

  const getRemoteTranslateProviderName = () => (
    REMOTE_TRANSLATE_NAMES[REMOTE_TRANSLATE_CHANNEL]
    || REMOTE_TRANSLATE_NAMES[REMOTE_TRANSLATE_BY_MICROSOFT_EDGE]
  );

  const inferProviderFromChannel = () => {
    if (REMOTE_TRANSLATE_CHANNEL === REMOTE_TRANSLATE_BY_GOOGLE_CHROME) return 'google';
    return PROVIDER_MICROSOFT;
  };

  const normalizeTranslateProvider = (value) => {
    const v = String(value || '').trim().toLowerCase();
    if (v === 'google' || v === 'google_chrome' || v === PROVIDER_SYSTEM) return 'google';
    if (v === 'microsoft' || v === 'microsoft_edge') return PROVIDER_MICROSOFT;
    return inferProviderFromChannel();
  };

  const invokeRemoteTranslateBatch = async (ctx, texts, { toLang } = {}) => {
    const list = (Array.isArray(texts) ? texts : [])
      .map((text) => String(text || ''))
      .filter((text) => text.trim());
    if (!list.length) return { translations: [], provider: inferProviderFromChannel() };

    const res = await ctx.invokeWithPlatform(getRemoteTranslateMethod(), {
      texts: list,
      toLang,
    });
    if (!res?.success) {
      throw new Error(res?.msg || `${getRemoteTranslateProviderName()} 翻译失败`);
    }

    const translations = res?.data?.translations;
    if (!Array.isArray(translations)) {
      throw new Error(`${getRemoteTranslateProviderName()} 翻译响应格式异常`);
    }
    return {
      translations: translations.map((item) => String(item || '').trim()),
      provider: normalizeTranslateProvider(res?.data?.provider),
    };
  };

  const translateOneByMicrosoft = async (ctx, content, toLang) => {
    const text = String(content || '').trim();
    if (!text) return { translated: '', provider: inferProviderFromChannel() };
    const { translations, provider } = await invokeRemoteTranslateBatch(ctx, [text], { toLang });
    return { translated: String(translations[0] || '').trim(), provider };
  };

  const translateOneBySystemGoogleZh = async (ctx, content) => {
    const text = String(content || '').trim();
    if (!text) return '';
    try {
      const res = await ctx.invokeWithPlatform('controller.translateWorkCtr.normalTranslate', {
        content: text,
        scene: 'receive',
        toLang: FALLBACK_TARGET_LANG,
        translatePlatform: FALLBACK_TRANSLATE_PLATFORM,
      });
      if (!res?.success) return '';
      return String(res?.data?.translatedContent || '').trim();
    } catch (_) {
      return '';
    }
  };

  const createSystemProvider = (ctx) => ({
    name: PROVIDER_SYSTEM,
    translateBatch: async (texts) => {
      const list = Array.isArray(texts) ? texts : [];
      const translations = [];
      for (const text of list) {
        translations.push(await translateOneBySystemGoogleZh(ctx, text));
      }
      return { translations, provider: 'google' };
    },
  });

  const createMicrosoftProvider = (ctx) => ({
    name: PROVIDER_MICROSOFT,
    translateBatch: async (texts, { toLang } = {}) => {
      return invokeRemoteTranslateBatch(ctx, texts, { toLang });
    },
  });

  const registry = (window.__chat365_x_post_translate_provider__ = {
    PROVIDER_MICROSOFT,
    PROVIDER_SYSTEM,
    FALLBACK_TARGET_LANG,
    FALLBACK_TRANSLATE_PLATFORM,
    currentProvider: PROVIDER_MICROSOFT,
    providers: {},
    ctx: null,
    bindContext(ctx) {
      this.ctx = ctx;
      this.providers[PROVIDER_MICROSOFT] = createMicrosoftProvider(ctx);
      this.providers[PROVIDER_SYSTEM] = createSystemProvider(ctx);
    },
    setProvider(name) {
      const next = String(name || '').trim().toLowerCase();
      if (!this.providers[next]) return false;
      this.currentProvider = next;
      return true;
    },
    getProviderName() {
      return this.currentProvider || PROVIDER_MICROSOFT;
    },
    inferUiProvider() {
      return inferProviderFromChannel();
    },
    async translateBatch(texts, options = {}) {
      const provider = this.providers[this.getProviderName()] || this.providers[PROVIDER_MICROSOFT];
      if (!provider?.translateBatch) {
        throw new Error('帖子翻译 Provider 未就绪');
      }
      return provider.translateBatch(texts, options);
    },
    /** 手动重试：先微软，失败再系统 Google 统一译中文 */
    async retryTranslateOne(content, { toLang } = {}) {
      const ctx = this.ctx;
      if (!ctx) throw new Error('帖子翻译 Provider 未就绪');

      let lastError = '';
      try {
        const { translated, provider } = await translateOneByMicrosoft(ctx, content, toLang);
        if (translated) {
          return { success: true, translated, provider };
        }
        lastError = 'Microsoft 翻译结果为空';
      } catch (error) {
        lastError = String(error?.message || 'Microsoft 翻译失败').trim();
      }

      const fallbackTranslated = await translateOneBySystemGoogleZh(ctx, content);
      if (fallbackTranslated) {
        return { success: true, translated: fallbackTranslated, provider: 'google' };
      }

      return {
        success: false,
        translated: '',
        msg: lastError ? `${lastError}；系统 Google 翻译也失败` : '微软与系统 Google 翻译均失败',
      };
    },
  });

  const ctx = window.__chat365_x_ctx;
  if (ctx) registry.bindContext(ctx);
})();
