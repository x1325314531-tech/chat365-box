/**
 * X 帖子翻译：For You / Following / 用户主页 / 帖子详情。
 * 识别 article[data-testid="tweet"] 内 data-testid="tweetText"，批量翻译并插入译文。
 */
(() => {
  const ctx = window.__chat365_x_ctx;
  if (!ctx?.ipc) return;
  if (window._state_x_?.postTranslateBound) return;
  (window._state_x_ = window._state_x_ || {}).postTranslateBound = true;

  const providerRegistry = window.__chat365_x_post_translate_provider__;
  if (providerRegistry && !providerRegistry.ctx) {
    providerRegistry.bindContext(ctx);
  }

  const STYLE_ID = '__chat365_x_post_translate_style__';
  const TRANS_BLOCK_ATTR = 'data-chat365-x-post-trans-block';
  const TRANS_KEY_ATTR = 'data-chat365-x-post-trans-key';
  const TRANS_DONE_ATTR = 'data-chat365-x-post-trans-done';
  const TRANS_CLASS = '__chat365_x_post_translate__';
  const TRANS_TEXT_CLASS = '__chat365_x_post_translate_text__';
  const TRANS_PROVIDER_MICROSOFT_CLASS = '__chat365_x_post_translate_ms__';
  const TRANS_PROVIDER_GOOGLE_CLASS = '__chat365_x_post_translate_gg__';
  const RETRY_CLASS = '__chat365_x_post_translate_retry__';
  const RETRY_BTN_CLASS = '__chat365_x_post_translate_retry_btn__';
  const BATCH_SIZE = 20;

  const X_RESERVED_FIRST_SEGMENTS = new Set([
    'home',
    'explore',
    'notifications',
    'messages',
    'i',
    'search',
    'settings',
    'compose',
    'login',
    'signup',
    'hashtag',
    'lists',
    'bookmarks',
    'communities',
    'premium',
    'grok',
    'jobs',
    'live',
    'spaces',
    'topics',
    'who_to_follow',
    'intent',
    'account',
    'privacy',
    'tos',
    'rules',
  ]);

  const translationResultCache = new Map();
  const completedTranslationKeys = new Set();
  const translationPendingKeys = new Set();
  let translateConfigNewCache = null;
  let translateConfigNewCacheSessionKey = '';
  let currentTargetLang = 'zh';
  let lastToLang = currentTargetLang;
  let translateEpoch = 0;
  let langHydratePromise = null;
  let batchRunning = false;

  const inferProviderFromChannel = () => {
    if (typeof providerRegistry?.inferUiProvider === 'function') {
      return providerRegistry.inferUiProvider();
    }
    const name = String(providerRegistry?.getProviderName?.() || '').trim().toLowerCase();
    if (name === 'system' || name === 'google') return 'google';
    return 'microsoft';
  };

  const normalizeTranslateProvider = (value) => {
    const v = String(value || '').trim().toLowerCase();
    if (v === 'google' || v === 'google_chrome' || v === 'system') return 'google';
    if (v === 'microsoft' || v === 'microsoft_edge') return 'microsoft';
    return inferProviderFromChannel();
  };

  const getCachedTranslation = (messageKey) => {
    const entry = translationResultCache.get(messageKey);
    if (!entry) return null;
    if (typeof entry === 'string') {
      return { text: entry.trim(), provider: inferProviderFromChannel() };
    }
    return {
      text: String(entry.text || '').trim(),
      provider: normalizeTranslateProvider(entry.provider),
    };
  };

  const setCachedTranslation = (messageKey, text, provider) => {
    translationResultCache.set(messageKey, {
      text: String(text || '').trim(),
      provider: normalizeTranslateProvider(provider),
    });
  };

  const getTranslationProviderClass = (provider) =>
    normalizeTranslateProvider(provider) === 'google'
      ? TRANS_PROVIDER_GOOGLE_CLASS
      : TRANS_PROVIDER_MICROSOFT_CLASS;

  const normalizeLangCode = (code, fallback = 'zh') => {
    if (!code) return fallback;
    return String(code).trim();
  };

  const getSessionKey = () => {
    const uid = String(ctx.getContent_UserIdCached?.() || ctx.getContent_UserId?.() || 'x').trim() || 'x';
    return `x_post_${uid}`;
  };

  const fetchTranslateConfigNew = async ({ force = false } = {}) => {
    const sessionKey = getSessionKey();
    if (!force && translateConfigNewCache && sessionKey === translateConfigNewCacheSessionKey) {
      return translateConfigNewCache;
    }
    try {
      const opts = { platform: ctx.getPlatform(), sessionKey };
      const latest =
        typeof window.electronAPI?.getTranslateConfigNew === 'function'
          ? await window.electronAPI.getTranslateConfigNew(opts)
          : await ctx.invokeWithPlatform('controller.translateConfigCtr.getTranslateConfigNew', opts);
      translateConfigNewCache = latest && typeof latest === 'object' ? latest : null;
      translateConfigNewCacheSessionKey = sessionKey;
      return translateConfigNewCache;
    } catch (_) {
      translateConfigNewCache = null;
      translateConfigNewCacheSessionKey = '';
      return null;
    }
  };

  const hydrateTargetLangFromConfig = async () => {
    const cfg = await fetchTranslateConfigNew({ force: true });
    const receive = cfg?.receiveSettings || {};
    const toLang = normalizeLangCode(receive.rec_LanguageTarget, 'zh');
    currentTargetLang = toLang;
    return toLang;
  };

  const isReceiveAutoTranslateEnabled = (cfg) => {
    const raw = cfg?.receiveSettings?.rec_auto_translate;
    if (raw === true) return true;
    if (typeof raw === 'string') return raw.toLowerCase() === 'true';
    return false;
  };

  const getPathSegments = () => {
    try {
      return (new URL(window.location.href).pathname || '')
        .split('/')
        .map((part) => part.trim())
        .filter(Boolean);
    } catch (_) {
      return [];
    }
  };

  const isDirectMessagePage = () => {
    const segments = getPathSegments();
    if (!segments.length) return false;
    if (segments[0] === 'messages') return true;
    if (segments[0] === 'i' && segments[1] === 'chat') return true;
    return false;
  };

  const isStatusDetailPath = (segments = getPathSegments()) => {
    const list = Array.isArray(segments) ? segments : getPathSegments();
    const statusIdx = list.indexOf('status');
    return statusIdx >= 0 && /^\d+$/.test(String(list[statusIdx + 1] || '').trim());
  };

  const getStatusIdFromPath = () => {
    const segments = getPathSegments();
    const statusIdx = segments.indexOf('status');
    if (statusIdx < 0) return '';
    return /^\d+$/.test(String(segments[statusIdx + 1] || '').trim()) ? String(segments[statusIdx + 1]).trim() : '';
  };

  const getPostFeedPageKind = () => {
    if (isDirectMessagePage()) return '';
    const segments = getPathSegments();
    if (!segments.length) return 'timeline';
    if (segments[0] === 'home') return 'timeline';
    if (isStatusDetailPath(segments)) return 'detail';
    if (segments.length === 1 && !X_RESERVED_FIRST_SEGMENTS.has(segments[0].toLowerCase())) {
      return 'profile';
    }
    return '';
  };

  const isPostFeedPage = () => !!getPostFeedPageKind();

  const ensurePostTranslationStyle = () => {
    const style = document.getElementById(STYLE_ID) || document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${TRANS_CLASS} {
        display: block;
        width: 100%;
        margin-top: 8px;
        padding-top: 8px;
        font-size: 15px;
        line-height: 1.45;
        font-weight: 500;
        word-break: break-word;
        white-space: pre-wrap;
        box-sizing: border-box;
      }
      .${TRANS_PROVIDER_MICROSOFT_CLASS} {
        color: #16a34a;
        border-top: 1px dashed rgba(22, 163, 74, 0.45);
      }
      .${TRANS_PROVIDER_GOOGLE_CLASS} {
        color: #2563eb;
        border-top: 1px dashed rgba(37, 99, 235, 0.45);
      }
      .${TRANS_TEXT_CLASS} {
        display: block;
        width: 100%;
        overflow-wrap: anywhere;
        word-break: break-word;
        color: inherit;
      }
      .${TRANS_CLASS}.${RETRY_CLASS} {
        pointer-events: auto;
      }
      .${RETRY_BTN_CLASS} {
        border: 0;
        cursor: pointer;
        border-radius: 999px;
        padding: 5px 10px;
        font-size: 12px;
        background: rgb(15, 20, 25);
        color: #fff;
      }
    `;
    if (!style.parentNode) {
      (document.head || document.documentElement).appendChild(style);
    }
  };

  const getTweetArticles = () =>
    Array.from(document.querySelectorAll('article[data-testid="tweet"]')).filter((node) => document.contains(node));

  const getTweetTextNode = (article) => article?.querySelector?.('[data-testid="tweetText"]') || null;

  const getTweetStatusId = (article) => {
    const links = Array.from(article?.querySelectorAll?.('a[href*="/status/"]') || []);
    for (const link of links) {
      const href = String(link.getAttribute('href') || '');
      const matched = href.match(/\/status\/(\d+)/i);
      if (matched?.[1]) return matched[1];
    }
    if (getPostFeedPageKind() === 'detail') {
      const pathStatusId = getStatusIdFromPath();
      const tweetArticles = document.querySelectorAll('article[data-testid="tweet"]');
      if (pathStatusId && tweetArticles.length === 1 && tweetArticles[0] === article) {
        return pathStatusId;
      }
    }
    return '';
  };

  const getTweetSourceText = (article) => {
    const textNode = getTweetTextNode(article);
    if (!textNode) return '';
    const clone = textNode.cloneNode(true);
    clone.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"], [aria-hidden="true"], svg`).forEach((node) => node.remove());
    const dirAuto = clone.querySelector('span[dir="auto"], div[dir="auto"]');
    const text = dirAuto ? dirAuto.textContent : clone.textContent;
    return String(text || '')
      .replace(/\u200b/g, '')
      .replace(/\s+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  };

  const buildTweetTranslationKey = (article, toLang) => {
    const statusId = getTweetStatusId(article);
    const source = getTweetSourceText(article);
    const pageKind = getPostFeedPageKind() || 'other';
    const pageKey = statusId || `${pageKind}|${source.slice(0, 120)}`;
    return `${getSessionKey()}|${pageKey}|${toLang}|${source}`;
  };

  const resolveTweetTranslationHost = (article) => {
    const textNode = getTweetTextNode(article);
    return textNode?.parentElement || textNode || article;
  };

  const removeTranslationBlock = (article) => {
    article?.querySelectorAll?.(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());
  };

  const clearTweetTranslationCache = (article) => {
    if (!article) return;
    const statusId = getTweetStatusId(article);
    const prefix = statusId ? `${getSessionKey()}|${statusId}|` : '';
    if (prefix) {
      for (const key of [...completedTranslationKeys]) {
        if (key.startsWith(prefix)) {
          completedTranslationKeys.delete(key);
          translationResultCache.delete(key);
          translationPendingKeys.delete(key);
        }
      }
    }
    const oldKey = String(article.getAttribute(TRANS_KEY_ATTR) || '').trim();
    if (oldKey) {
      completedTranslationKeys.delete(oldKey);
      translationResultCache.delete(oldKey);
      translationPendingKeys.delete(oldKey);
    }
  };

  const retranslateTweetArticle = async (article) => {
    if (!article || !document.contains(article)) return;
    if (!isPostFeedPage()) return;
    clearTweetTranslationCache(article);
    removeTranslationBlock(article);
    article.removeAttribute(TRANS_DONE_ATTR);
    await renderPostTranslations({ articles: [article], forceRetranslate: true });
  };

  const insertTranslationBlock = (article, host, translatedText, messageKey, provider = 'microsoft') => {
    const wrapper = document.createElement('div');
    wrapper.setAttribute(TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(TRANS_KEY_ATTR, messageKey);

    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${getTranslationProviderClass(provider)}`;
    const textEl = document.createElement('span');
    textEl.className = TRANS_TEXT_CLASS;
    textEl.textContent = translatedText;
    line.appendChild(textEl);
    wrapper.appendChild(line);

    const textNode = getTweetTextNode(article);
    if (textNode?.parentElement && article.contains(textNode.parentElement)) {
      textNode.parentElement.insertAdjacentElement('afterend', wrapper);
      return;
    }
    host.appendChild(wrapper);
  };

  const insertRetryBlock = (article, host, messageKey, reasonText = '') => {
    const wrapper = document.createElement('div');
    wrapper.setAttribute(TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(TRANS_KEY_ATTR, messageKey);
    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${RETRY_CLASS}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = RETRY_BTN_CLASS;
    btn.textContent = '翻译';
    btn.title = reasonText ? `${reasonText}，点击重试` : '点击重试';
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (translationPendingKeys.has(messageKey)) return;
      completedTranslationKeys.delete(messageKey);
      translationResultCache.delete(messageKey);
      retryTranslateTweetArticle(article).catch(() => {});
    });
    line.appendChild(btn);
    wrapper.appendChild(line);

    const textNode = getTweetTextNode(article);
    if (textNode?.parentElement && article.contains(textNode.parentElement)) {
      textNode.parentElement.insertAdjacentElement('afterend', wrapper);
      return;
    }
    host.appendChild(wrapper);
  };

  const retryTranslateTweetArticle = async (article) => {
    if (!article || !document.contains(article)) return;
    if (!isPostFeedPage()) return;

    // 手动点击「翻译」按钮时不检查自动翻译开关，直接执行
    const sourceText = getTweetSourceText(article);
    if (!sourceText) return;
    if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) {
      return;
    }

    const messageKey = buildTweetTranslationKey(article, currentTargetLang);
    if (translationPendingKeys.has(messageKey)) return;

    removeTranslationBlock(article);
    article.removeAttribute(TRANS_DONE_ATTR);
    translationPendingKeys.add(messageKey);

    const host = resolveTweetTranslationHost(article);
    const myEpoch = translateEpoch;

    try {
      const result = await providerRegistry?.retryTranslateOne?.(sourceText, {
        toLang: currentTargetLang,
      });
      if (myEpoch !== translateEpoch) return;
      if (!article || !document.contains(article)) return;

      const translated = String(result?.translated || '').trim();
      if (result?.success && translated) {
        setCachedTranslation(messageKey, translated, result.provider);
        completedTranslationKeys.add(messageKey);
        article.setAttribute(TRANS_KEY_ATTR, messageKey);
        article.setAttribute(TRANS_DONE_ATTR, '1');
        insertTranslationBlock(article, host, translated, messageKey, result.provider);
        return;
      }

      insertRetryBlock(article, host, messageKey, result?.msg || '翻译失败');
    } catch (error) {
      if (myEpoch !== translateEpoch) return;
      if (!article || !document.contains(article)) return;
      insertRetryBlock(article, host, messageKey, String(error?.message || '翻译异常'));
    } finally {
      translationPendingKeys.delete(messageKey);
    }
  };

  const collectPendingTweetJobs = ({ forceKeys = null, articles = null, forceRetranslate = false } = {}) => {
    const forceSet =
      forceKeys instanceof Set ? forceKeys : Array.isArray(forceKeys) ? new Set(forceKeys) : null;
    const tweetArticles = articles
      ? (Array.isArray(articles) ? articles : [articles]).filter(Boolean)
      : getTweetArticles();
    const jobs = [];
    tweetArticles.forEach((article) => {
      if (!article || !document.contains(article)) return;
      if (forceRetranslate) {
        clearTweetTranslationCache(article);
        removeTranslationBlock(article);
        article.removeAttribute(TRANS_DONE_ATTR);
      }
      if (article.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`) && !forceSet && !forceRetranslate) return;

      const sourceText = getTweetSourceText(article);
      if (!sourceText) return;
      if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) {
        return;
      }

      const messageKey = buildTweetTranslationKey(article, currentTargetLang);
      article.setAttribute(TRANS_KEY_ATTR, messageKey);

      if (forceSet && !forceSet.has(messageKey)) return;
      if (!forceSet && completedTranslationKeys.has(messageKey) && translationResultCache.has(messageKey)) {
        const cached = getCachedTranslation(messageKey);
        if (cached?.text) {
          article.setAttribute(TRANS_DONE_ATTR, '1');
          insertTranslationBlock(
            article,
            resolveTweetTranslationHost(article),
            cached.text,
            messageKey,
            cached.provider,
          );
        }
        return;
      }
      if (translationPendingKeys.has(messageKey)) return;
      jobs.push({ article, sourceText, messageKey });
    });
    return jobs;
  };

  const applyTranslationResults = (jobs, translatedList, myEpoch, provider = 'microsoft') => {
    const normalizedProvider = normalizeTranslateProvider(provider);
    jobs.forEach((job, index) => {
      const { article, messageKey } = job;
      if (myEpoch !== translateEpoch) return;
      if (!article || !document.contains(article)) return;
      if (article.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;

      const translated = String(translatedList[index] || '').trim();
      const host = resolveTweetTranslationHost(article);
      if (!translated) {
        insertRetryBlock(article, host, messageKey, '翻译失败');
        return;
      }

      setCachedTranslation(messageKey, translated, normalizedProvider);
      completedTranslationKeys.add(messageKey);
      article.setAttribute(TRANS_DONE_ATTR, '1');
      insertTranslationBlock(article, host, translated, messageKey, normalizedProvider);
    });
  };

  const renderPostTranslations = async ({ forceKeys = null, articles = null, forceRetranslate = false } = {}) => {
    if (!isPostFeedPage()) return;
    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;

    const jobs = collectPendingTweetJobs({ forceKeys, articles, forceRetranslate });
    if (!jobs.length) return;
    const isForcedSingle = !!(articles && forceRetranslate);
    if (batchRunning && !isForcedSingle) return;

    batchRunning = true;
    const myEpoch = translateEpoch;
    try {
      for (let offset = 0; offset < jobs.length; offset += BATCH_SIZE) {
        if (myEpoch !== translateEpoch) break;
        const chunk = jobs.slice(offset, offset + BATCH_SIZE);
        chunk.forEach((job) => translationPendingKeys.add(job.messageKey));

        let translatedList = [];
        let batchProvider = inferProviderFromChannel();
        try {
          const batchResult = await (providerRegistry?.translateBatch?.(chunk.map((job) => job.sourceText), {
            toLang: currentTargetLang,
          }) || Promise.resolve({ translations: [], provider: batchProvider }));
          translatedList = Array.isArray(batchResult)
            ? batchResult
            : Array.isArray(batchResult?.translations)
              ? batchResult.translations
              : [];
          batchProvider = normalizeTranslateProvider(batchResult?.provider || batchProvider);
        } catch (error) {
          const reason = String(error?.message || '翻译异常').trim();
          console.error('[X_7_Post] batch translate failed:', error);
          chunk.forEach((job) => {
            if (!document.contains(job.article) || job.article.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) {
              return;
            }
            insertRetryBlock(job.article, resolveTweetTranslationHost(job.article), job.messageKey, reason);
          });
          chunk.forEach((job) => translationPendingKeys.delete(job.messageKey));
          continue;
        }

        applyTranslationResults(chunk, translatedList, myEpoch, batchProvider);
        chunk.forEach((job) => translationPendingKeys.delete(job.messageKey));
      }
    } finally {
      batchRunning = false;
    }
  };

  const clearRenderedPostTranslations = () => {
    document.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());
    document.querySelectorAll(`[${TRANS_DONE_ATTR}="1"]`).forEach((node) => node.removeAttribute(TRANS_DONE_ATTR));
  };

  const onTranslateConfigNewUpdated = async () => {
    const toLang = await hydrateTargetLangFromConfig().catch(() => currentTargetLang);
    if (toLang === lastToLang) return;
    lastToLang = toLang;
    translateEpoch += 1;
    completedTranslationKeys.clear();
    translationResultCache.clear();
    translationPendingKeys.clear();
    clearRenderedPostTranslations();
    renderPostTranslations().catch(() => {});
  };

  const setupPostTranslationUi = () => {
    if (window._state_x_?.postTranslationUiStarted) return;
    (window._state_x_ = window._state_x_ || {}).postTranslationUiStarted = true;

    let scheduled = false;
    let lastHref = String(window.location.href || '');

    const run = () => {
      if (!isPostFeedPage()) return;
      ensurePostTranslationStyle();
      if (langHydratePromise) {
        langHydratePromise
          .then(() => renderPostTranslations())
          .catch(() => renderPostTranslations());
      } else {
        renderPostTranslations().catch(() => {});
      }
    };

    const scheduleRun = () => {
      if (scheduled) return;
      scheduled = true;
      window.setTimeout(() => {
        scheduled = false;
        run();
      }, 500);
    };

    run();
    const observer = new MutationObserver((mutations) => {
      if (!isPostFeedPage()) return;
      let shouldRun = false;
      for (const mutation of mutations) {
        const targetEl = mutation.target instanceof Element ? mutation.target : mutation.target?.parentElement;
        if (targetEl?.closest?.(`[${TRANS_BLOCK_ATTR}="1"]`)) continue;
        if (targetEl?.closest?.('article[data-testid="tweet"]') || mutation.addedNodes?.length) {
          shouldRun = true;
          break;
        }
      }
      if (shouldRun) scheduleRun();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['data-testid', 'class'],
    });

    ctx.addEventListenerOnRouteChange?.(() => {
      const nextHref = String(window.location.href || '');
      if (nextHref === lastHref) return;
      lastHref = nextHref;
      scheduleRun();
    });

    setupShowMoreRetranslateListener();
  };

  const setupShowMoreRetranslateListener = () => {
    if (window._state_x_?.postShowMoreListenerBound) return;
    (window._state_x_ = window._state_x_ || {}).postShowMoreListenerBound = true;

    document.addEventListener(
      'click',
      (event) => {
        if (!isPostFeedPage()) return;
        const target = event.target instanceof Element ? event.target : event.target?.parentElement;
        if (!target) return;

        const showMoreBtn = target.closest('[data-testid="tweet-text-show-more-link"]');
        if (!showMoreBtn) return;

        const article = showMoreBtn.closest('article[data-testid="tweet"]');
        if (!article) return;

        window.setTimeout(() => {
          retranslateTweetArticle(article).catch((error) => {
            console.error('[X_7_Post] retranslate after show more failed:', error);
          });
        }, 400);
      },
      true,
    );
  };

  try {
    ctx.ipc.on('translate-config-updated', (_event, payload) => {
      if (String(payload?.platform || '').trim().toLowerCase() !== ctx.getPlatform()) return;
      if (payload?.type !== 'translateConfigNew') return;
      translateConfigNewCache = null;
      translateConfigNewCacheSessionKey = '';
      onTranslateConfigNewUpdated().catch(() => {});
    });
  } catch (_) {}

  langHydratePromise = hydrateTargetLangFromConfig().catch(() => currentTargetLang);

  ctx.isXPostFeedPage = isPostFeedPage;
  ctx.getXPostFeedPageKind = getPostFeedPageKind;
  ctx.setupPostTranslationUi = setupPostTranslationUi;
  ctx.renderXPostTranslations = renderPostTranslations;
  ctx.retryTranslateXPostTweet = retryTranslateTweetArticle;
  ctx.retranslateXPostTweet = retranslateTweetArticle;
  ctx.setXPostTranslateProvider = (name) => providerRegistry?.setProvider?.(name) || false;
  ctx.getXPostTranslateProvider = () => providerRegistry?.getProviderName?.() || 'microsoft';
})();
