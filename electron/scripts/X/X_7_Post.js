/**
 * X 帖子及个人简介翻译：For You / Following / 搜索页（含各标签页）/ 话题页 / 用户主页 / 帖子详情。
 * 识别 article[data-testid="tweet"] 内 data-testid="tweetText"，批量翻译并插入译文。
 * 个人简介优先识别 data-testid="UserDescription"，并以 UserProfileSchema-test JSON-LD 兜底。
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
  const PROFILE_BIO_BLOCK_ATTR = 'data-chat365-x-profile-bio-trans-block'; // 个人主页简介译文块属性
  const PROFILE_BIO_KEY_ATTR = 'data-chat365-x-profile-bio-trans-key'; // 个人主页简介翻译键属性
  const USER_LIST_BIO_BLOCK_ATTR = 'data-chat365-x-user-list-bio-trans-block'; // People 简介译文块属性
  const USER_LIST_BIO_KEY_ATTR = 'data-chat365-x-user-list-bio-trans-key'; // People 简介翻译键属性
  const NESTED_TWEET_BLOCK_ATTR = 'data-chat365-x-nested-tweet-trans-block'; // 嵌套帖子译文块属性
  const NESTED_TWEET_KEY_ATTR = 'data-chat365-x-nested-tweet-trans-key'; // 嵌套帖子翻译键属性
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
  let userListBioBatchRunning = false; // People 简介批量翻译运行状态
  let nestedTweetBatchRunning = false; // 嵌套帖子批量翻译运行状态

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
    const first = String(segments[0] || '').toLowerCase();
    if (first === 'home') return 'timeline';
    // /search?q=...：Top / Latest / People / Media / Lists 等标签共用该路径；
    // 只有实际存在 article[data-testid="tweet"] 的标签会产生翻译任务。
    if (first === 'search') return 'search';
    // /hashtag/:tag 与搜索结果使用相同的 tweet / tweetText 语义结构。
    if (first === 'hashtag') return 'search';
    if (isStatusDetailPath(segments)) return 'detail';
    if (segments.length === 1 && !X_RESERVED_FIRST_SEGMENTS.has(first)) {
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

  /**
   * 回复弹窗等独立场景获取原帖译文：
   * 精确命中“帖子 + 原文 + 目标语言”缓存时直接返回，否则单独翻译。
   */
  const getOrTranslateTweetArticle = async (article) => {
    if (!article || !document.contains(article)) {
      return { success: false, msg: '帖子节点不存在' };
    }
    const sourceText = getTweetSourceText(article);
    if (!sourceText) return { success: false, msg: '帖子内容为空' };
    const messageKey = buildTweetTranslationKey(article, currentTargetLang);
    const cached = getCachedTranslation(messageKey);
    if (cached?.text) {
      return {
        success: true,
        translated: cached.text,
        provider: cached.provider,
        cached: true,
        messageKey,
      };
    }
    if (translationPendingKeys.has(messageKey)) {
      return { success: false, pending: true, msg: '帖子正在翻译' };
    }

    translationPendingKeys.add(messageKey);
    try {
      const result = await providerRegistry?.retryTranslateOne?.(sourceText, {
        toLang: currentTargetLang,
      });
      const translated = String(result?.translated || '').trim();
      if (!result?.success || !translated) {
        return {
          success: false,
          msg: result?.msg || '帖子翻译失败',
        };
      }
      setCachedTranslation(messageKey, translated, result.provider);
      completedTranslationKeys.add(messageKey);
      return {
        success: true,
        translated,
        provider: result.provider,
        cached: false,
        messageKey,
      };
    } catch (error) {
      return {
        success: false,
        msg: String(error?.message || '帖子翻译异常'),
      };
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

  /* ---------- 引用/转发中的嵌套帖子翻译 ---------- */

  // 从指定 tweetText 节点提取纯文本，并保留表情图片的 alt 文本。
  const getNestedTweetSourceText = (textNode) => {
    if (!textNode) return '';
    const clone = textNode.cloneNode(true);
    clone
      .querySelectorAll(
        `[${NESTED_TWEET_BLOCK_ATTR}="1"], [aria-hidden="true"], svg`,
      )
      .forEach((node) => node.remove());
    clone.querySelectorAll('img[alt]').forEach((image) => {
      const alt = String(image.getAttribute('alt') || '').trim();
      image.replaceWith(alt ? document.createTextNode(alt) : '');
    });
    return String(clone.textContent || '')
      .replace(/\u200b/g, '')
      .replace(/\s+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  };

  // 获取主帖内的引用 tweetText 和 Article 文章预览，作为递进的嵌套内容。
  const getNestedTweetTargets = (article) => {
    if (!article || !document.contains(article)) return [];
    const textNodes = Array.from(
      article.querySelectorAll('[data-testid="tweetText"]'),
    ).filter((node) => node.closest('article[data-testid="tweet"]') === article);

    const targets = textNodes.slice(1).map((textNode) => ({
      article,
      kind: 'quoted_tweet',
      textNode,
      container: textNode.parentElement || textNode,
      sourceText: getNestedTweetSourceText(textNode),
    }));

    const covers = Array.from(
      article.querySelectorAll('[data-testid="article-cover-image"]'),
    ).filter((node) => node.closest('article[data-testid="tweet"]') === article);
    covers.forEach((cover) => {
      const card = cover.closest('[role="link"]');
      if (!card || !article.contains(card)) return;

      const textNodesAfterCover = Array.from(
        card.querySelectorAll('div[dir="auto"]'),
      ).filter((node) => {
        if (!(cover.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) {
          return false;
        }
        if (node.hidden || node.getAttribute('aria-hidden') === 'true') return false;
        if (String(node.style?.display || '').toLowerCase() === 'none') return false;
        if (node.closest('[data-testid="User-Name"]')) return false;
        return normalizeProfileBioText(node.textContent).length >= 2;
      });
      if (!textNodesAfterCover.length) return;

      const sourceText = textNodesAfterCover
        .map((node) => normalizeProfileBioText(node.textContent))
        .filter(Boolean)
        .join('\n');
      if (!sourceText) return;

      const textNode = textNodesAfterCover[textNodesAfterCover.length - 1];
      targets.push({
        article,
        kind: 'article_preview',
        textNode,
        container: textNode.parentElement || textNode,
        sourceText,
      });
    });

    return targets.map((target, nestedIndex) => ({
      ...target,
      nestedIndex,
    }));
  };

  // 生成嵌套帖子的稳定翻译键。
  const buildNestedTweetTranslationKey = (target, toLang) => {
    const statusId = getTweetStatusId(target.article);
    const parentKey = statusId || `${getPostFeedPageKind()}|${target.nestedIndex}`;
    return `${getSessionKey()}|nested_tweet|${target.kind}|${parentKey}|${target.nestedIndex}|${toLang}|${target.sourceText}`;
  };

  // 删除单个嵌套帖子已有的译文块。
  const removeNestedTweetTranslation = (target) => {
    target?.container
      ?.querySelectorAll?.(`[${NESTED_TWEET_BLOCK_ATTR}="1"]`)
      .forEach((node) => node.remove());
  };

  // 在嵌套帖子正文下方插入译文。
  const insertNestedTweetTranslation = (
    target,
    translatedText,
    messageKey,
    provider = 'microsoft',
  ) => {
    if (!target?.textNode || !document.contains(target.textNode)) return;
    const wrapper = document.createElement('div');
    wrapper.setAttribute(NESTED_TWEET_BLOCK_ATTR, '1');
    wrapper.setAttribute(NESTED_TWEET_KEY_ATTR, messageKey);
    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${getTranslationProviderClass(provider)}`;
    const textEl = document.createElement('span');
    textEl.className = TRANS_TEXT_CLASS;
    textEl.textContent = translatedText;
    line.appendChild(textEl);
    wrapper.appendChild(line);
    target.textNode.insertAdjacentElement('afterend', wrapper);
  };

  // 在嵌套帖子正文下方插入翻译重试按钮。
  const insertNestedTweetRetry = (target, messageKey, reasonText = '') => {
    if (!target?.textNode || !document.contains(target.textNode)) return;
    const wrapper = document.createElement('div');
    wrapper.setAttribute(NESTED_TWEET_BLOCK_ATTR, '1');
    wrapper.setAttribute(NESTED_TWEET_KEY_ATTR, messageKey);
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
      retryTranslateNestedTweet(target.article, target.nestedIndex).catch(() => {});
    });
    line.appendChild(btn);
    wrapper.appendChild(line);
    target.textNode.insertAdjacentElement('afterend', wrapper);
  };

  // 按索引重新定位并手动重试单个嵌套帖子。
  const retryTranslateNestedTweet = async (article, nestedIndex) => {
    const target = getNestedTweetTargets(article)[nestedIndex];
    if (!target?.sourceText) return;
    const messageKey = buildNestedTweetTranslationKey(target, currentTargetLang);
    if (translationPendingKeys.has(messageKey)) return;

    removeNestedTweetTranslation(target);
    translationPendingKeys.add(messageKey);
    const myEpoch = translateEpoch;
    try {
      const result = await providerRegistry?.retryTranslateOne?.(
        target.sourceText,
        { toLang: currentTargetLang },
      );
      if (myEpoch !== translateEpoch) return;

      const latestTarget = getNestedTweetTargets(article)[nestedIndex];
      if (!latestTarget) return;
      const translated = String(result?.translated || '').trim();
      if (result?.success && translated) {
        setCachedTranslation(messageKey, translated, result.provider);
        completedTranslationKeys.add(messageKey);
        insertNestedTweetTranslation(
          latestTarget,
          translated,
          messageKey,
          result.provider,
        );
        return;
      }
      insertNestedTweetRetry(
        latestTarget,
        messageKey,
        result?.msg || '翻译失败',
      );
    } catch (error) {
      if (myEpoch !== translateEpoch) return;
      insertNestedTweetRetry(
        getNestedTweetTargets(article)[nestedIndex],
        messageKey,
        String(error?.message || '翻译异常'),
      );
    } finally {
      translationPendingKeys.delete(messageKey);
    }
  };

  // 收集页面中尚未翻译的所有嵌套帖子任务。
  const collectPendingNestedTweetJobs = ({ forceRetranslate = false } = {}) => {
    const jobs = [];
    for (const article of getTweetArticles()) {
      for (const target of getNestedTweetTargets(article)) {
        if (!target.sourceText) continue;
        if (
          typeof ctx.shouldSkipTranslateContent === 'function' &&
          ctx.shouldSkipTranslateContent(target.sourceText)
        ) {
          continue;
        }

        const messageKey = buildNestedTweetTranslationKey(
          target,
          currentTargetLang,
        );
        const oldBlock = target.container.querySelector(
          `[${NESTED_TWEET_BLOCK_ATTR}="1"]`,
        );
        const oldKey = String(
          oldBlock?.getAttribute(NESTED_TWEET_KEY_ATTR) || '',
        ).trim();

        if (forceRetranslate || (oldBlock && oldKey !== messageKey)) {
          oldBlock?.remove();
          completedTranslationKeys.delete(oldKey);
          translationResultCache.delete(oldKey);
          translationPendingKeys.delete(oldKey);
        } else if (oldBlock && oldKey === messageKey) {
          continue;
        }

        const cached = getCachedTranslation(messageKey);
        if (
          !forceRetranslate &&
          completedTranslationKeys.has(messageKey) &&
          cached?.text
        ) {
          insertNestedTweetTranslation(
            target,
            cached.text,
            messageKey,
            cached.provider,
          );
          continue;
        }
        if (translationPendingKeys.has(messageKey)) continue;
        jobs.push({ ...target, messageKey });
      }
    }
    return jobs;
  };

  // 批量翻译并渲染引用/转发中的嵌套帖子。
  const renderNestedTweetTranslations = async ({ forceRetranslate = false } = {}) => {
    if (!isPostFeedPage()) return;
    const jobs = collectPendingNestedTweetJobs({ forceRetranslate });
    if (!jobs.length) return;

    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;
    if (nestedTweetBatchRunning) return;

    nestedTweetBatchRunning = true;
    const myEpoch = translateEpoch;
    try {
      for (let offset = 0; offset < jobs.length; offset += BATCH_SIZE) {
        if (myEpoch !== translateEpoch) break;
        const chunk = jobs.slice(offset, offset + BATCH_SIZE);
        chunk.forEach((job) => translationPendingKeys.add(job.messageKey));
        try {
          const result = await (providerRegistry?.translateBatch?.(
            chunk.map((job) => job.sourceText),
            { toLang: currentTargetLang },
          ) || Promise.resolve({ translations: [], provider: inferProviderFromChannel() }));
          const translations = Array.isArray(result)
            ? result
            : Array.isArray(result?.translations)
              ? result.translations
              : [];
          const provider = normalizeTranslateProvider(
            result?.provider || inferProviderFromChannel(),
          );

          chunk.forEach((job, index) => {
            if (myEpoch !== translateEpoch || !document.contains(job.article)) return;
            const currentTarget = getNestedTweetTargets(job.article)[job.nestedIndex];
            if (!currentTarget) return;
            if (
              currentTarget.container.querySelector(
                `[${NESTED_TWEET_BLOCK_ATTR}="1"]`,
              )
            ) {
              return;
            }
            const translated = String(translations[index] || '').trim();
            if (!translated) {
              insertNestedTweetRetry(currentTarget, job.messageKey, '译文为空');
              return;
            }
            setCachedTranslation(job.messageKey, translated, provider);
            completedTranslationKeys.add(job.messageKey);
            insertNestedTweetTranslation(
              currentTarget,
              translated,
              job.messageKey,
              provider,
            );
          });
        } catch (error) {
          const reason = String(error?.message || '翻译异常');
          chunk.forEach((job) => {
            if (!document.contains(job.article)) return;
            insertNestedTweetRetry(
              getNestedTweetTargets(job.article)[job.nestedIndex],
              job.messageKey,
              reason,
            );
          });
        } finally {
          chunk.forEach((job) => translationPendingKeys.delete(job.messageKey));
        }
      }
    } finally {
      nestedTweetBatchRunning = false;
    }
  };

  /* ---------- X 个人主页简介翻译 ---------- */

  // 从个人主页 JSON-LD 中读取简介文本。
  const getProfileDescriptionFromSchema = () => {
    const scripts = document.querySelectorAll(
      'script[type="application/ld+json"][data-testid="UserProfileSchema-test"]',
    );
    for (const script of scripts) {
      try {
        const schema = JSON.parse(String(script.textContent || ''));
        const description = String(schema?.mainEntity?.description || '').trim();
        if (description) return description;
      } catch (_) {}
    }
    return '';
  };

  // 规范化简介文本中的空白和换行。
  const normalizeProfileBioText = (text) =>
    String(text || '')
      .replace(/\u200b/g, '')
      .replace(/\s+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

  // 从简介节点中提取不含译文块的原文。
  const getProfileBioSourceTextFromNode = (node) => {
    if (!node) return '';
    const clone = node.cloneNode(true);
    clone
      .querySelectorAll(
        `[${PROFILE_BIO_BLOCK_ATTR}="1"], [aria-hidden="true"], svg`,
      )
      .forEach((item) => item.remove());
    return normalizeProfileBioText(clone.textContent);
  };

  // 定位个人主页中可见的简介文本节点。
  const findProfileBioTextNode = () => {
    if (getPostFeedPageKind() !== 'profile') return null;

    const direct = document.querySelector('[data-testid="UserDescription"]');
    if (direct && getProfileBioSourceTextFromNode(direct)) return direct;

    // data-testid 变化时，以页面 JSON-LD 中的 description 精确匹配可见简介。
    const schemaDescription = getProfileDescriptionFromSchema();
    if (!schemaDescription) return null;
    const candidates = document.querySelectorAll(
      'main span[dir="auto"], main div[dir="auto"]',
    );
    for (const candidate of candidates) {
      if (candidate.closest('article[data-testid="tweet"]')) continue;
      if (normalizeProfileBioText(candidate.textContent) !== schemaDescription) continue;
      const exactChild = Array.from(candidate.children || []).some(
        (child) => normalizeProfileBioText(child.textContent) === schemaDescription,
      );
      if (!exactChild) return candidate;
    }
    return null;
  };

  // 组装个人主页简介的节点、容器和原文。
  const findProfileBioTarget = () => {
    const textNode = findProfileBioTextNode();
    if (!textNode || !document.contains(textNode)) return null;
    const sourceText = getProfileBioSourceTextFromNode(textNode);
    if (!sourceText) return null;
    return {
      textNode,
      container: textNode.parentElement || textNode,
      sourceText,
    };
  };

  // 生成个人主页简介的稳定翻译键。
  const buildProfileBioTranslationKey = (sourceText, toLang) => {
    const username = String(getPathSegments()[0] || 'profile').toLowerCase();
    return `${getSessionKey()}|profile_bio|${username}|${toLang}|${sourceText}`;
  };

  // 删除个人主页简介已有的译文块。
  const removeProfileBioTranslation = (target) => {
    target?.container
      ?.querySelectorAll?.(`[${PROFILE_BIO_BLOCK_ATTR}="1"]`)
      .forEach((node) => node.remove());
  };

  // 在个人主页简介下方插入译文。
  const insertProfileBioTranslation = (
    target,
    translatedText,
    messageKey,
    provider = 'microsoft',
  ) => {
    if (!target?.container || !document.contains(target.container)) return;

    const wrapper = document.createElement('div');
    wrapper.setAttribute(PROFILE_BIO_BLOCK_ATTR, '1');
    wrapper.setAttribute(PROFILE_BIO_KEY_ATTR, messageKey);
    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${getTranslationProviderClass(provider)}`;
    const textEl = document.createElement('span');
    textEl.className = TRANS_TEXT_CLASS;
    textEl.textContent = translatedText;
    line.appendChild(textEl);
    wrapper.appendChild(line);
    target.textNode.insertAdjacentElement('afterend', wrapper);
  };

  // 在个人主页简介下方插入翻译重试按钮。
  const insertProfileBioRetry = (target, messageKey, reasonText = '') => {
    if (!target?.container || !document.contains(target.container)) return;

    const wrapper = document.createElement('div');
    wrapper.setAttribute(PROFILE_BIO_BLOCK_ATTR, '1');
    wrapper.setAttribute(PROFILE_BIO_KEY_ATTR, messageKey);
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
      retryTranslateProfileBio().catch(() => {});
    });
    line.appendChild(btn);
    wrapper.appendChild(line);
    target.textNode.insertAdjacentElement('afterend', wrapper);
  };

  // 手动重试翻译个人主页简介。
  const retryTranslateProfileBio = async () => {
    const target = findProfileBioTarget();
    if (!target) return;
    const messageKey = buildProfileBioTranslationKey(
      target.sourceText,
      currentTargetLang,
    );
    if (translationPendingKeys.has(messageKey)) return;

    removeProfileBioTranslation(target);
    translationPendingKeys.add(messageKey);
    const myEpoch = translateEpoch;
    try {
      const result = await providerRegistry?.retryTranslateOne?.(
        target.sourceText,
        { toLang: currentTargetLang },
      );
      if (myEpoch !== translateEpoch) return;

      const latestTarget = findProfileBioTarget();
      if (!latestTarget) return;
      const translated = String(result?.translated || '').trim();
      if (result?.success && translated) {
        setCachedTranslation(messageKey, translated, result.provider);
        completedTranslationKeys.add(messageKey);
        insertProfileBioTranslation(
          latestTarget,
          translated,
          messageKey,
          result.provider,
        );
        return;
      }
      insertProfileBioRetry(
        latestTarget,
        messageKey,
        result?.msg || '翻译失败',
      );
    } catch (error) {
      if (myEpoch !== translateEpoch) return;
      insertProfileBioRetry(
        findProfileBioTarget(),
        messageKey,
        String(error?.message || '翻译异常'),
      );
    } finally {
      translationPendingKeys.delete(messageKey);
    }
  };

  // 自动渲染个人主页简介译文。
  const renderProfileBioTranslation = async ({ forceRetranslate = false } = {}) => {
    const target = findProfileBioTarget();
    if (!target) return;
    if (
      typeof ctx.shouldSkipTranslateContent === 'function' &&
      ctx.shouldSkipTranslateContent(target.sourceText)
    ) {
      return;
    }

    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;

    const latestTarget = findProfileBioTarget();
    if (!latestTarget) return;
    const messageKey = buildProfileBioTranslationKey(
      latestTarget.sourceText,
      currentTargetLang,
    );
    const oldBlock = latestTarget.container.querySelector(
      `[${PROFILE_BIO_BLOCK_ATTR}="1"]`,
    );
    const oldKey = String(
      oldBlock?.getAttribute(PROFILE_BIO_KEY_ATTR) || '',
    ).trim();

    if (forceRetranslate || (oldBlock && oldKey !== messageKey)) {
      oldBlock?.remove();
      completedTranslationKeys.delete(oldKey);
      translationResultCache.delete(oldKey);
      translationPendingKeys.delete(oldKey);
    } else if (oldBlock && oldKey === messageKey) {
      return;
    }

    const cached = getCachedTranslation(messageKey);
    if (
      !forceRetranslate &&
      completedTranslationKeys.has(messageKey) &&
      cached?.text
    ) {
      insertProfileBioTranslation(
        latestTarget,
        cached.text,
        messageKey,
        cached.provider,
      );
      return;
    }
    if (translationPendingKeys.has(messageKey)) return;

    translationPendingKeys.add(messageKey);
    const myEpoch = translateEpoch;
    try {
      const result = await (providerRegistry?.translateBatch?.(
        [latestTarget.sourceText],
        { toLang: currentTargetLang },
      ) || Promise.resolve({ translations: [], provider: inferProviderFromChannel() }));
      if (myEpoch !== translateEpoch) return;

      const currentTarget = findProfileBioTarget();
      if (!currentTarget) return;
      if (
        currentTarget.container.querySelector(
          `[${PROFILE_BIO_BLOCK_ATTR}="1"]`,
        )
      ) {
        return;
      }

      const translations = Array.isArray(result)
        ? result
        : Array.isArray(result?.translations)
          ? result.translations
          : [];
      const translated = String(translations[0] || '').trim();
      const provider = normalizeTranslateProvider(
        result?.provider || inferProviderFromChannel(),
      );
      if (!translated) {
        insertProfileBioRetry(currentTarget, messageKey, '译文为空');
        return;
      }

      setCachedTranslation(messageKey, translated, provider);
      completedTranslationKeys.add(messageKey);
      insertProfileBioTranslation(
        currentTarget,
        translated,
        messageKey,
        provider,
      );
    } catch (error) {
      if (myEpoch !== translateEpoch) return;
      insertProfileBioRetry(
        findProfileBioTarget(),
        messageKey,
        String(error?.message || '翻译异常'),
      );
    } finally {
      translationPendingKeys.delete(messageKey);
    }
  };

  /* ---------- 搜索 People 标签：用户列表简介翻译 ---------- */

  // 获取搜索页 People 标签中的全部用户卡片。
  const getSearchUserCells = () => {
    if (getPostFeedPageKind() !== 'search') return [];
    return Array.from(document.querySelectorAll('[data-testid="UserCell"]')).filter(
      (cell) => document.contains(cell),
    );
  };

  // 判断 dir=auto 节点是否为用户卡片的可见简介。
  const isUserListBioCandidate = (node, cell) => {
    if (!node || !cell) return false;
    if (node.closest('[data-testid="UserCell"]') !== cell) return false;
    if (node.hidden || node.getAttribute('aria-hidden') === 'true') return false;
    if (String(node.style?.display || '').toLowerCase() === 'none') return false;

    // UserCell 本身是 button；只排除 Follow 等卡片内部的嵌套按钮。
    const closestButton = node.closest('button');
    if (closestButton && closestButton !== cell) return false;

    const text = normalizeProfileBioText(node.textContent);
    if (text.length < 2) return false;
    if (/^@[\w_]+$/i.test(text)) return false;
    if (/^(Follow|Following|Follows you|Subscribe|Message)$/i.test(text)) return false;
    // 只保留最内层文本节点，避免父子节点重复收集同一段简介。
    return !Array.from(node.children || []).some(
      (child) =>
        child.matches?.('[dir="auto"]') &&
        normalizeProfileBioText(child.textContent) === text,
    );
  };

  // 定位单个用户卡片中的简介文本节点。
  const findUserListBioTextNode = (cell) => {
    if (!cell) return null;

    const direct = cell.querySelector('[data-testid="UserDescription"]');
    if (direct && getProfileBioSourceTextFromNode(direct)) return direct;

    // People 结果当前结构没有 UserName/UserDescription data-testid：
    // 姓名与账号使用 dir=ltr，简介是 UserCell 内唯一可见的 dir=auto；
    // aria-describedby 对应的 Follow 辅助说明也是 dir=auto，但 display:none。
    const candidates = Array.from(
      cell.querySelectorAll('span[dir="auto"], div[dir="auto"]'),
    ).filter((node) => isUserListBioCandidate(node, cell));
    return candidates[candidates.length - 1] || null;
  };

  // 从用户卡片链接中提取用户名。
  const getUserListUsername = (cell) => {
    const links = cell?.querySelectorAll?.('a[href]') || [];
    for (const link of links) {
      try {
        const url = new URL(String(link.getAttribute('href') || ''), window.location.origin);
        const segments = url.pathname.split('/').filter(Boolean);
        if (segments.length !== 1) continue;
        const username = String(segments[0] || '').trim();
        if (!username || X_RESERVED_FIRST_SEGMENTS.has(username.toLowerCase())) continue;
        return username.toLowerCase();
      } catch (_) {}
    }
    return '';
  };

  // 组装用户列表简介的节点、容器和原文。
  const findUserListBioTarget = (cell) => {
    const textNode = findUserListBioTextNode(cell);
    if (!textNode || !document.contains(textNode)) return null;
    const sourceText = getProfileBioSourceTextFromNode(textNode);
    if (!sourceText) return null;
    return {
      cell,
      textNode,
      container: textNode.parentElement || textNode,
      username: getUserListUsername(cell),
      sourceText,
    };
  };

  // 生成用户列表简介的稳定翻译键。
  const buildUserListBioTranslationKey = (target, toLang) => {
    const identity = target.username || target.sourceText.slice(0, 120);
    return `${getSessionKey()}|user_list_bio|${identity}|${toLang}|${target.sourceText}`;
  };

  // 删除单个用户卡片中已有的简介译文。
  const removeUserListBioTranslation = (target) => {
    target?.container
      ?.querySelectorAll?.(`[${USER_LIST_BIO_BLOCK_ATTR}="1"]`)
      .forEach((node) => node.remove());
  };

  // 在用户卡片简介下方插入译文。
  const insertUserListBioTranslation = (
    target,
    translatedText,
    messageKey,
    provider = 'microsoft',
  ) => {
    if (!target?.container || !document.contains(target.container)) return;

    const wrapper = document.createElement('div');
    wrapper.setAttribute(USER_LIST_BIO_BLOCK_ATTR, '1');
    wrapper.setAttribute(USER_LIST_BIO_KEY_ATTR, messageKey);
    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${getTranslationProviderClass(provider)}`;
    const textEl = document.createElement('span');
    textEl.className = TRANS_TEXT_CLASS;
    textEl.textContent = translatedText;
    line.appendChild(textEl);
    wrapper.appendChild(line);
    target.textNode.insertAdjacentElement('afterend', wrapper);
  };

  // 在用户卡片简介下方插入翻译重试按钮。
  const insertUserListBioRetry = (target, messageKey, reasonText = '') => {
    if (!target?.container || !document.contains(target.container)) return;

    const wrapper = document.createElement('div');
    wrapper.setAttribute(USER_LIST_BIO_BLOCK_ATTR, '1');
    wrapper.setAttribute(USER_LIST_BIO_KEY_ATTR, messageKey);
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
      retryTranslateUserListBio(target.cell).catch(() => {});
    });
    line.appendChild(btn);
    wrapper.appendChild(line);
    target.textNode.insertAdjacentElement('afterend', wrapper);
  };

  // 手动重试翻译单个用户卡片简介。
  const retryTranslateUserListBio = async (cell) => {
    const target = findUserListBioTarget(cell);
    if (!target) return;
    const messageKey = buildUserListBioTranslationKey(target, currentTargetLang);
    if (translationPendingKeys.has(messageKey)) return;

    removeUserListBioTranslation(target);
    translationPendingKeys.add(messageKey);
    const myEpoch = translateEpoch;
    try {
      const result = await providerRegistry?.retryTranslateOne?.(
        target.sourceText,
        { toLang: currentTargetLang },
      );
      if (myEpoch !== translateEpoch) return;

      const latestTarget = findUserListBioTarget(cell);
      if (!latestTarget) return;
      const translated = String(result?.translated || '').trim();
      if (result?.success && translated) {
        setCachedTranslation(messageKey, translated, result.provider);
        completedTranslationKeys.add(messageKey);
        insertUserListBioTranslation(
          latestTarget,
          translated,
          messageKey,
          result.provider,
        );
        return;
      }
      insertUserListBioRetry(
        latestTarget,
        messageKey,
        result?.msg || '翻译失败',
      );
    } catch (error) {
      if (myEpoch !== translateEpoch) return;
      insertUserListBioRetry(
        findUserListBioTarget(cell),
        messageKey,
        String(error?.message || '翻译异常'),
      );
    } finally {
      translationPendingKeys.delete(messageKey);
    }
  };

  // 收集当前尚未翻译的用户列表简介任务。
  const collectPendingUserListBioJobs = ({ forceRetranslate = false } = {}) => {
    const jobs = [];
    for (const cell of getSearchUserCells()) {
      const target = findUserListBioTarget(cell);
      if (!target) continue;
      if (
        typeof ctx.shouldSkipTranslateContent === 'function' &&
        ctx.shouldSkipTranslateContent(target.sourceText)
      ) {
        continue;
      }

      const messageKey = buildUserListBioTranslationKey(
        target,
        currentTargetLang,
      );
      const oldBlock = target.container.querySelector(
        `[${USER_LIST_BIO_BLOCK_ATTR}="1"]`,
      );
      const oldKey = String(
        oldBlock?.getAttribute(USER_LIST_BIO_KEY_ATTR) || '',
      ).trim();

      if (forceRetranslate || (oldBlock && oldKey !== messageKey)) {
        oldBlock?.remove();
        completedTranslationKeys.delete(oldKey);
        translationResultCache.delete(oldKey);
        translationPendingKeys.delete(oldKey);
      } else if (oldBlock && oldKey === messageKey) {
        continue;
      }

      const cached = getCachedTranslation(messageKey);
      if (
        !forceRetranslate &&
        completedTranslationKeys.has(messageKey) &&
        cached?.text
      ) {
        insertUserListBioTranslation(
          target,
          cached.text,
          messageKey,
          cached.provider,
        );
        continue;
      }
      if (translationPendingKeys.has(messageKey)) continue;
      jobs.push({ ...target, messageKey });
    }
    return jobs;
  };

  // 批量翻译并渲染 People 用户列表简介。
  const renderUserListBioTranslations = async ({ forceRetranslate = false } = {}) => {
    if (getPostFeedPageKind() !== 'search') return;
    const jobs = collectPendingUserListBioJobs({ forceRetranslate });
    if (!jobs.length) return;

    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;
    if (userListBioBatchRunning) return;

    userListBioBatchRunning = true;
    const myEpoch = translateEpoch;
    try {
      for (let offset = 0; offset < jobs.length; offset += BATCH_SIZE) {
        if (myEpoch !== translateEpoch) break;
        const chunk = jobs.slice(offset, offset + BATCH_SIZE);
        chunk.forEach((job) => translationPendingKeys.add(job.messageKey));

        try {
          const result = await (providerRegistry?.translateBatch?.(
            chunk.map((job) => job.sourceText),
            { toLang: currentTargetLang },
          ) || Promise.resolve({ translations: [], provider: inferProviderFromChannel() }));
          const translations = Array.isArray(result)
            ? result
            : Array.isArray(result?.translations)
              ? result.translations
              : [];
          const provider = normalizeTranslateProvider(
            result?.provider || inferProviderFromChannel(),
          );

          chunk.forEach((job, index) => {
            if (myEpoch !== translateEpoch || !document.contains(job.cell)) return;
            const currentTarget = findUserListBioTarget(job.cell);
            if (!currentTarget) return;
            if (
              currentTarget.container.querySelector(
                `[${USER_LIST_BIO_BLOCK_ATTR}="1"]`,
              )
            ) {
              return;
            }

            const translated = String(translations[index] || '').trim();
            if (!translated) {
              insertUserListBioRetry(currentTarget, job.messageKey, '译文为空');
              return;
            }
            setCachedTranslation(job.messageKey, translated, provider);
            completedTranslationKeys.add(job.messageKey);
            insertUserListBioTranslation(
              currentTarget,
              translated,
              job.messageKey,
              provider,
            );
          });
        } catch (error) {
          const reason = String(error?.message || '翻译异常');
          chunk.forEach((job) => {
            if (!document.contains(job.cell)) return;
            insertUserListBioRetry(
              findUserListBioTarget(job.cell),
              job.messageKey,
              reason,
            );
          });
        } finally {
          chunk.forEach((job) => translationPendingKeys.delete(job.messageKey));
        }
      }
    } finally {
      userListBioBatchRunning = false;
    }
  };

  const clearRenderedPostTranslations = () => {
    document.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());
    document
      .querySelectorAll(`[${NESTED_TWEET_BLOCK_ATTR}="1"]`)
      .forEach((node) => node.remove());
    document
      .querySelectorAll(`[${PROFILE_BIO_BLOCK_ATTR}="1"]`)
      .forEach((node) => node.remove());
    document
      .querySelectorAll(`[${USER_LIST_BIO_BLOCK_ATTR}="1"]`)
      .forEach((node) => node.remove());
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
    renderNestedTweetTranslations({ forceRetranslate: true }).catch(() => {});
    renderProfileBioTranslation({ forceRetranslate: true }).catch(() => {});
    renderUserListBioTranslations({ forceRetranslate: true }).catch(() => {});
  };

  const setupPostTranslationUi = () => {
    if (window._state_x_?.postTranslationUiStarted) return;
    (window._state_x_ = window._state_x_ || {}).postTranslationUiStarted = true;

    let scheduled = false;
    let lastHref = String(window.location.href || '');

    const run = () => {
      if (!isPostFeedPage()) return;
      ensurePostTranslationStyle();
      const renderAll = () => {
        renderPostTranslations().catch(() => {});
        renderNestedTweetTranslations().catch(() => {});
        renderProfileBioTranslation().catch(() => {});
        renderUserListBioTranslations().catch(() => {});
      };
      if (langHydratePromise) {
        langHydratePromise
          .then(renderAll)
          .catch(renderAll);
      } else {
        renderAll();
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
  ctx.renderXNestedTweetTranslations = renderNestedTweetTranslations;
  ctx.renderXProfileBioTranslation = renderProfileBioTranslation;
  ctx.renderXUserListBioTranslations = renderUserListBioTranslations;
  ctx.retryTranslateXPostTweet = retryTranslateTweetArticle;
  ctx.getOrTranslateXTweetArticle = getOrTranslateTweetArticle;
  ctx.retryTranslateXNestedTweet = retryTranslateNestedTweet;
  ctx.retryTranslateXProfileBio = retryTranslateProfileBio;
  ctx.retryTranslateXUserListBio = retryTranslateUserListBio;
  ctx.getXProfileBioSourceText = () => findProfileBioTarget()?.sourceText || '';
  ctx.getXNestedTweetSourceTexts = () =>
    getTweetArticles().flatMap((article) =>
      getNestedTweetTargets(article).map((target) => target.sourceText),
    );
  ctx.getXUserListBioSourceTexts = () =>
    getSearchUserCells()
      .map((cell) => findUserListBioTarget(cell)?.sourceText || '')
      .filter(Boolean);
  ctx.retranslateXPostTweet = retranslateTweetArticle;
  ctx.setXPostTranslateProvider = (name) => providerRegistry?.setProvider?.(name) || false;
  ctx.getXPostTranslateProvider = () => providerRegistry?.getProviderName?.() || 'microsoft';
})();
