/**
 * Facebook 帖子/评论翻译：首页 / 用户主页 / 搜索页 / 评论弹窗（role=dialog）。
 * 帖子：[data-ad-rendering-role="story_message"]；评论：[aria-label^="Comment by"][role="article"]。
 */
(() => {
  const ctx = window.__chat365_fb_ctx;
  if (!ctx?.ipc) return;
  if (window._state_fb_?.postTranslateBound) return;
  (window._state_fb_ = window._state_fb_ || {}).postTranslateBound = true;

  console.log("start translate facebook post");

  /* ---------- 内联 Provider（独立于 X 的 Provider，FB 页面不注入 X 脚本）---------- */
  const REMOTE_TRANSLATE_BY_MICROSOFT_EDGE = 1;
  const REMOTE_TRANSLATE_BY_GOOGLE_CHROME = 2;
  const REMOTE_TRANSLATE_BY_MICROSOFT_OR_GOOGLE = 3;
  // 修改此行切换翻译通道：1=微软 2=Google 3=微软优先失败再Google
  const REMOTE_TRANSLATE_CHANNEL = REMOTE_TRANSLATE_BY_MICROSOFT_OR_GOOGLE;

  const REMOTE_TRANSLATE_METHODS = {
    [REMOTE_TRANSLATE_BY_MICROSOFT_EDGE]: 'controller.translateWorkCtr.translateBatchByMicrosoftEdge',
    [REMOTE_TRANSLATE_BY_GOOGLE_CHROME]: 'controller.translateWorkCtr.translateBatchByGoogleChrome',
    [REMOTE_TRANSLATE_BY_MICROSOFT_OR_GOOGLE]: 'controller.translateWorkCtr.translateBatchByMicrosoftOrGoogle',
  };

  const getRemoteTranslateMethod = () =>
    REMOTE_TRANSLATE_METHODS[REMOTE_TRANSLATE_CHANNEL] ||
    REMOTE_TRANSLATE_METHODS[REMOTE_TRANSLATE_BY_MICROSOFT_OR_GOOGLE];

  /** 批量调用主进程翻译接口，返回译文及来源通道 */
  const inferProviderFromChannel = () => {
    if (REMOTE_TRANSLATE_CHANNEL === REMOTE_TRANSLATE_BY_GOOGLE_CHROME) return 'google';
    return 'microsoft';
  };

  const normalizeTranslateProvider = (value) => {
    const v = String(value || '').trim().toLowerCase();
    if (v === 'google' || v === 'google_chrome') return 'google';
    if (v === 'microsoft' || v === 'microsoft_edge') return 'microsoft';
    return inferProviderFromChannel();
  };

  const invokeRemoteTranslateBatch = async (texts, { toLang } = {}) => {
    const list = (Array.isArray(texts) ? texts : [])
      .map((t) => String(t || ''))
      .filter((t) => t.trim());
    if (!list.length) return { translations: [], provider: inferProviderFromChannel() };
    const res = await withTimeout(
      ctx.invokeWithPlatform(getRemoteTranslateMethod(), { texts: list, toLang }),
      TRANSLATE_IPC_TIMEOUT_MS,
      'FB translate IPC',
    );
    if (!res?.success) throw new Error(res?.msg || 'FB 帖子翻译失败');
    const translations = res?.data?.translations;
    if (!Array.isArray(translations)) throw new Error('FB 帖子翻译响应格式异常');
    return {
      translations: translations.map((item) => String(item || '').trim()),
      provider: normalizeTranslateProvider(res?.data?.provider),
    };
  };

  /** 单条重试：直接走主进程接口 */
  const retryTranslateOneFb = async (text, { toLang } = {}) => {
    const content = String(text || '').trim();
    if (!content) return { success: false, translated: '', provider: inferProviderFromChannel(), msg: '空文本' };
    try {
      const { translations, provider } = await invokeRemoteTranslateBatch([content], { toLang });
      const translated = String(translations[0] || '').trim();
      if (translated) return { success: true, translated, provider };
      return { success: false, translated: '', provider, msg: '译文为空' };
    } catch (error) {
      return {
        success: false,
        translated: '',
        provider: inferProviderFromChannel(),
        msg: error?.message || 'FB 帖子翻译失败',
      };
    }
  };

  const fbProvider = {
    translateBatch: (texts, options) => invokeRemoteTranslateBatch(texts, options),
    retryTranslateOne: retryTranslateOneFb,
  };

  const STYLE_ID = '__chat365_fb_post_translate_style__';
  const TRANS_BLOCK_ATTR = 'data-chat365-fb-post-trans-block';
  const TRANS_KEY_ATTR = 'data-chat365-fb-post-trans-key';
  const TRANS_DONE_ATTR = 'data-chat365-fb-post-trans-done';
  const TRANS_CLASS = '__chat365_fb_post_translate__';
  const TRANS_TEXT_CLASS = '__chat365_fb_post_translate_text__';
  const TRANS_PROVIDER_MICROSOFT_CLASS = '__chat365_fb_post_translate_ms__';
  const TRANS_PROVIDER_GOOGLE_CLASS = '__chat365_fb_post_translate_gg__';
  const RETRY_CLASS = '__chat365_fb_post_translate_retry__';
  const RETRY_BTN_CLASS = '__chat365_fb_post_translate_retry_btn__';
  const BATCH_SIZE = 20;

  const translationResultCache = new Map();
  const completedTranslationKeys = new Set();
  const translationPendingKeys = new Set();
  let translateConfigNewCache = null;
  let translateConfigNewCacheSessionKey = '';
  let currentTargetLang = 'zh';
  let lastToLang = currentTargetLang;
  let translateEpoch = 0;
  let langHydratePromise = null;
  const TRANSLATE_IPC_TIMEOUT_MS = 25000;
  const BATCH_LOCK_MAX_MS = 40000;
  let batchRunning = false;
  let commentBatchRunning = false;
  let batchRunningSince = 0;
  let commentBatchRunningSince = 0;

  const withTimeout = (promise, ms, label) => {
    let timer = 0;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = window.setTimeout(() => reject(new Error(`${label} timeout ${ms}ms`)), ms);
      }),
    ]).finally(() => window.clearTimeout(timer));
  };

  const acquireBatchLock = (kind) => {
    const now = Date.now();
    if (kind === 'comment') {
      if (commentBatchRunning && now - commentBatchRunningSince < BATCH_LOCK_MAX_MS) return false;
      if (commentBatchRunning) {
        console.warn('[FaceBook_7_Post] comment batch lock stuck, reset');
      }
      commentBatchRunning = true;
      commentBatchRunningSince = now;
      return true;
    }
    if (batchRunning && now - batchRunningSince < BATCH_LOCK_MAX_MS) return false;
    if (batchRunning) {
      console.warn('[FaceBook_7_Post] post batch lock stuck, reset');
    }
    batchRunning = true;
    batchRunningSince = now;
    return true;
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
    const uid = String(ctx.getContent_UserIdCached?.() || ctx.getContent_UserId?.() || 'fb').trim() || 'fb';
    return `fb_post_${uid}`;
  };

  const unwrapTranslateConfig = (latest) => {
    if (!latest || typeof latest !== 'object') return null;
    if (latest.receiveSettings) return latest;
    if (latest.data && typeof latest.data === 'object' && latest.data.receiveSettings) return latest.data;
    return latest;
  };

  const fetchTranslateConfigNew = async ({ force = false } = {}) => {
    const sessionKey = getSessionKey();
    if (!force && translateConfigNewCache && sessionKey === translateConfigNewCacheSessionKey) {
      return translateConfigNewCache;
    }
    try {
      const opts = { platform: ctx.getPlatform(), sessionKey };
      const latest = unwrapTranslateConfig(
        await withTimeout(
          typeof window.electronAPI?.getTranslateConfigNew === 'function'
            ? window.electronAPI.getTranslateConfigNew(opts)
            : ctx.invokeWithPlatform('controller.translateConfigCtr.getTranslateConfigNew', opts),
          5000,
          'FB getTranslateConfigNew',
        ),
      );
      translateConfigNewCache = latest;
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
    if (!cfg || typeof cfg !== 'object') return true;
    const raw = cfg?.receiveSettings?.rec_auto_translate;
    if (raw == null) return true;
    if (raw === true || raw === 1) return true;
    if (typeof raw === 'string') {
      const v = raw.trim().toLowerCase();
      return v === 'true' || v === '1' || v === 'yes' || v === 'on';
    }
    return false;
  };

  /* ---------- 页面类型判断 ---------- */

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

  const FB_RESERVED_PATHS = new Set([
    'messages', 'marketplace', 'groups', 'events', 'watch', 'gaming',
    'fundraisers', 'pages', 'ads', 'settings', 'login', 'signup',
    'help', 'notifications', 'friends', 'find_friends', 'bookmarks',
    'memories', 'saved', 'reels', 'stories', 'explore',
  ]);

  const getPostFeedPageKind = () => {
    const segments = getPathSegments();
    // 首页
    if (!segments.length || (segments.length === 1 && segments[0] === '')) return 'timeline';
    const first = segments[0].toLowerCase();
    // 聊天 / Messenger 页跳过
    if (first === 'messages') return '';
    // 搜索页 /search/top /search/posts 等
    if (first === 'search') return 'search';
    if (first === 'watch') return 'watch';
    if (first === 'reel' || first === 'reels') return 'reel';
    if (first === 'photo.php' || first === 'photo') return 'photo';
    if (first === 'story.php' || first === 'stories') return 'story';
    if (first === 'home.php' || first === 'home' || first === 'feed') return 'timeline';
    // 帖子详情 /:username/posts/:id 或 /permalink.php
    if (segments[1] === 'posts' || segments[1] === 'videos') return 'detail';
    if (first === 'permalink.php') return 'detail';
    // 用户主页
    if (segments.length === 1 && !FB_RESERVED_PATHS.has(first)) return 'profile';
    // 首页（根路径）
    if (first === '' || !segments.length) return 'timeline';
    return '';
  };

  const isPostFeedPage = () => {
    if (getPostFeedPageKind()) return true;
    const first = (getPathSegments()[0] || '').toLowerCase();
    if (first === 'messages' || first === 'login' || first === 'signup') return false;
    return !!document.querySelector('[data-ad-rendering-role="story_message"]');
  };

  /* ---------- 样式 ---------- */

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

  /* ---------- DOM 选择 ---------- */

  /**
   * 找到所有 story_message 节点，然后向上找帖子根容器：
   * 同时包含 story_message 和 Actions-for-post 按钮的最近公共祖先。
   */
  const getPostArticles = () => {
    const msgNodes = Array.from(document.querySelectorAll('[data-ad-rendering-role="story_message"]'));
    const roots = [];
    const seen = new WeakSet();
    msgNodes.forEach((node) => {
      if (!document.contains(node)) return;
      // 向上找包含 [aria-haspopup="menu"] 的祖先（帖子操作按钮同层）
      let el = node.parentElement;
      let root = null;
      for (let i = 0; i < 15 && el; i += 1) {
        if (el.querySelector('[aria-haspopup="menu"][aria-label]')) {
          root = el;
          break;
        }
        el = el.parentElement;
      }
      if (!root) root = node.parentElement;
      if (!root || seen.has(root)) return;
      seen.add(root);
      roots.push(root);
    });
    return roots;
  };

  /** 从帖子根容器内取正文文本节点 */
  const getPostTextNode = (article) => {
    // data-ad-comet-preview="message" 内的 span[dir="auto"]
    const msgDiv = article?.querySelector?.('[data-ad-comet-preview="message"]');
    if (!msgDiv) return null;
    return msgDiv.querySelector('span[dir="auto"]') || msgDiv;
  };

  /** 提取帖子纯文本（排除 See more / See less 可点击按钮）*/
  const getPostSourceText = (article) => {
    const textNode = getPostTextNode(article);
    if (!textNode) return '';
    const clone = textNode.cloneNode(true);
    // 移除译文块、隐藏元素、图标
    clone.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"], [aria-hidden="true"], svg`).forEach((n) => n.remove());
    // 移除 "See more" / "See less" 可点击节点（role="button" 或 role="link"，文本以 See 开头）
    clone.querySelectorAll('[role="button"], [role="link"], a').forEach((n) => {
      const t = String(n.textContent || '').trim();
      if (/^See\s+(more|less)$/i.test(t)) n.remove();
    });
    return String(clone.textContent || '')
      .replace(/\u200b/g, '')
      .replace(/\s+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  };

  /** 找帖子 story_fbid（用于稳定 key） */
  const getPostStoryId = (article) => {
    const links = Array.from(article?.querySelectorAll?.('a[href]') || []);
    for (const link of links) {
      const href = String(link.getAttribute('href') || '');
      const m1 = href.match(/[?&]story_fbid=([^&]+)/i);
      if (m1?.[1]) return m1[1].slice(0, 40);
      const m2 = href.match(/\/posts\/([^/?&]+)/i);
      if (m2?.[1]) return m2[1].slice(0, 40);
    }
    return '';
  };

  const buildPostTranslationKey = (article, toLang) => {
    const storyId = getPostStoryId(article);
    const source = getPostSourceText(article);
    const pageKind = getPostFeedPageKind() || 'other';
    const pageKey = storyId || `${pageKind}|${source.slice(0, 120)}`;
    return `${getSessionKey()}|${pageKey}|${toLang}|${source}`;
  };

  const resolvePostTranslationHost = (article) => {
    const textNode = getPostTextNode(article);
    return textNode?.parentElement || textNode || article;
  };

  const removeTranslationBlock = (article) => {
    article?.querySelectorAll?.(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());
  };

  const clearPostTranslationCache = (article) => {
    if (!article) return;
    const storyId = getPostStoryId(article);
    const prefix = storyId ? `${getSessionKey()}|${storyId}|` : '';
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

  /* ---------- DOM 插入 ---------- */

  const insertTranslationBlock = (
    article,
    host,
    translatedText,
    messageKey,
    getTextNode = getPostTextNode,
    provider = 'microsoft',
  ) => {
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

    const textNode = getTextNode(article);
    if (textNode?.parentElement && article.contains(textNode.parentElement)) {
      textNode.parentElement.insertAdjacentElement('afterend', wrapper);
      return;
    }
    host.appendChild(wrapper);
  };

  const insertRetryBlock = (
    article,
    host,
    messageKey,
    reasonText = '',
    { getTextNode = getPostTextNode, onRetry = retryTranslatePostArticle } = {},
  ) => {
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
      onRetry(article).catch(() => {});
    });
    line.appendChild(btn);
    wrapper.appendChild(line);

    const textNode = getTextNode(article);
    if (textNode?.parentElement && article.contains(textNode.parentElement)) {
      textNode.parentElement.insertAdjacentElement('afterend', wrapper);
      return;
    }
    host.appendChild(wrapper);
  };

  /* ---------- 单条重试翻译 ---------- */

  const retryTranslatePostArticle = async (article) => {
    if (!article || !document.contains(article)) return;
    if (!isPostFeedPage()) return;

    // 手动点击「翻译」按钮时不检查自动翻译开关，直接执行
    const sourceText = getPostSourceText(article);
    if (!sourceText) return;
    if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) return;

    const messageKey = buildPostTranslationKey(article, currentTargetLang);
    if (translationPendingKeys.has(messageKey)) return;

    removeTranslationBlock(article);
    article.removeAttribute(TRANS_DONE_ATTR);
    translationPendingKeys.add(messageKey);

    const host = resolvePostTranslationHost(article);
    const myEpoch = translateEpoch;

    try {
      const result = await fbProvider.retryTranslateOne(sourceText, {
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
        insertTranslationBlock(article, host, translated, messageKey, getPostTextNode, result.provider);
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

  const retranslatePostArticle = async (article) => {
    if (!article || !document.contains(article)) return;
    if (!isPostFeedPage()) return;
    clearPostTranslationCache(article);
    removeTranslationBlock(article);
    article.removeAttribute(TRANS_DONE_ATTR);
    await renderPostTranslations({ articles: [article], forceRetranslate: true });
  };

  /* ---------- 批量翻译 ---------- */

  const collectPendingPostJobs = ({ forceKeys = null, articles = null, forceRetranslate = false } = {}) => {
    const forceSet =
      forceKeys instanceof Set ? forceKeys : Array.isArray(forceKeys) ? new Set(forceKeys) : null;
    const postArticles = articles
      ? (Array.isArray(articles) ? articles : [articles]).filter(Boolean)
      : getPostArticles();
    const jobs = [];
    postArticles.forEach((article) => {
      if (!article || !document.contains(article)) return;
      if (forceRetranslate) {
        clearPostTranslationCache(article);
        removeTranslationBlock(article);
        article.removeAttribute(TRANS_DONE_ATTR);
      }
      if (article.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`) && !forceSet && !forceRetranslate) return;

      const sourceText = getPostSourceText(article);
      if (!sourceText) return;
      if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) return;

      const messageKey = buildPostTranslationKey(article, currentTargetLang);
      article.setAttribute(TRANS_KEY_ATTR, messageKey);

      if (forceSet && !forceSet.has(messageKey)) return;
      if (!forceSet && completedTranslationKeys.has(messageKey) && translationResultCache.has(messageKey)) {
        const cached = getCachedTranslation(messageKey);
        if (cached?.text) {
          article.setAttribute(TRANS_DONE_ATTR, '1');
          insertTranslationBlock(
            article,
            resolvePostTranslationHost(article),
            cached.text,
            messageKey,
            getPostTextNode,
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

  const applyTranslationResults = (
    jobs,
    translatedList,
    myEpoch,
    {
      provider = inferProviderFromChannel(),
      resolveHost = resolvePostTranslationHost,
      getTextNode = getPostTextNode,
      onRetry = retryTranslatePostArticle,
    } = {},
  ) => {
    const normalizedProvider = normalizeTranslateProvider(provider);
    jobs.forEach((job, index) => {
      const { article, messageKey } = job;
      if (myEpoch !== translateEpoch) return;
      if (!article || !document.contains(article)) return;
      if (article.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;

      const translated = String(translatedList[index] || '').trim();
      const host = resolveHost(article);
      if (!translated) {
        insertRetryBlock(article, host, messageKey, '翻译失败', { getTextNode, onRetry });
        return;
      }

      setCachedTranslation(messageKey, translated, normalizedProvider);
      completedTranslationKeys.add(messageKey);
      article.setAttribute(TRANS_DONE_ATTR, '1');
      insertTranslationBlock(article, host, translated, messageKey, getTextNode, normalizedProvider);
    });
  };

  const renderPostTranslations = async ({ forceKeys = null, articles = null, forceRetranslate = false } = {}) => {
    if (!isPostFeedPage()) return;
    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;

    const jobs = collectPendingPostJobs({ forceKeys, articles, forceRetranslate });
    if (!jobs.length) return;
    const isForcedSingle = !!(articles && forceRetranslate);
    const holdLock = isForcedSingle || acquireBatchLock('post');
    if (!holdLock) return;
    const myEpoch = translateEpoch;
    try {
      for (let offset = 0; offset < jobs.length; offset += BATCH_SIZE) {
        if (myEpoch !== translateEpoch) break;
        const chunk = jobs.slice(offset, offset + BATCH_SIZE);
        chunk.forEach((job) => translationPendingKeys.add(job.messageKey));

        let translatedList = [];
        let batchProvider = inferProviderFromChannel();
        try {
          const batchResult = await fbProvider.translateBatch(chunk.map((job) => job.sourceText), {
            toLang: currentTargetLang,
          });
          translatedList = batchResult.translations;
          batchProvider = batchResult.provider;
        } catch (error) {
          const reason = String(error?.message || '翻译异常').trim();
          console.error('[FaceBook_7_Post] batch translate failed:', error);
          chunk.forEach((job) => {
            if (!document.contains(job.article) || job.article.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;
            insertRetryBlock(job.article, resolvePostTranslationHost(job.article), job.messageKey, reason);
          });
          chunk.forEach((job) => translationPendingKeys.delete(job.messageKey));
          continue;
        }

        applyTranslationResults(chunk, translatedList, myEpoch, { provider: batchProvider });
        chunk.forEach((job) => translationPendingKeys.delete(job.messageKey));
      }
    } finally {
      if (!isForcedSingle) batchRunning = false;
    }
  };

  const clearRenderedPostTranslations = () => {
    document.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());
    document.querySelectorAll(`[${TRANS_DONE_ATTR}="1"]`).forEach((node) => node.removeAttribute(TRANS_DONE_ATTR));
  };

  /* ---------- 评论翻译（评论弹窗，三页通用）---------- */

  const findCommentPopupTitleNode = () => {
    const candidates = document.querySelectorAll(
      'h2 [dir="auto"], h2 span[dir="auto"], [role="heading"] [dir="auto"]',
    );
    const matches = [];
    for (const el of candidates) {
      const text = String(el.textContent || '').trim();
      if (/^[^'"]+(?:'|\u2019s)\s*Post$/i.test(text)) matches.push(el);
    }
    for (const el of matches) {
      let node = el.parentElement;
      for (let i = 0; i < 12 && node; i += 1) {
        if (node.querySelector('[aria-label="Close"]')) return el;
        node = node.parentElement;
      }
    }
    return matches[matches.length - 1] || null;
  };

  const findPopupCloseButton = () => {
    const titleNode = findCommentPopupTitleNode();
    if (titleNode) {
      let node = titleNode.parentElement;
      for (let i = 0; i < 20 && node; i += 1) {
        const closeInNode = Array.from(node.querySelectorAll('[aria-label="Close"]'))
          .find((el) => node.contains(el));
        if (closeInNode) return closeInNode;
        node = node.parentElement;
      }
    }
    const closeButtons = Array.from(document.querySelectorAll('[aria-label="Close"]'));
    return closeButtons[closeButtons.length - 1] || null;
  };

  const findWriteCommentNode = () =>
    document.querySelector(
      '[aria-label*="Write a comment" i], [placeholder*="Write a comment" i], [aria-label*="写评论" i]',
    );

  const findLowestCommonAncestor = (nodeA, nodeB) => {
    if (!nodeA || !nodeB) return null;
    const ancestors = new Set();
    let node = nodeA;
    while (node) {
      ancestors.add(node);
      node = node.parentElement;
    }
    node = nodeB;
    while (node) {
      if (ancestors.has(node)) return node;
      node = node.parentElement;
    }
    return null;
  };

  /** 取 Close 与首条评论的公共祖先作为弹窗内容区；禁止读 innerHTML（信息流变大后会卡死页面） */
  const findPopupRootFromClose = () => {
    const closeBtn = findPopupCloseButton();
    const firstComment = document.querySelector('[role="article"][aria-label^="Comment by"]');
    if (!closeBtn || !firstComment) return null;
    const lca = findLowestCommonAncestor(closeBtn, firstComment);
    if (!lca || lca === document.documentElement || lca === document.body) return null;
    return lca;
  };

  /** 评论弹窗根节点：兼容 role=dialog 包裹 / 评论不在 dialog 内等情况 */
  const findCommentPopupRoot = () => {
    for (const el of document.querySelectorAll('[role="dialog"], [aria-modal="true"]')) {
      if (el.querySelector('[role="article"][aria-label^="Comment by"]')) return el;
    }

    const rootFromClose = findPopupRootFromClose();
    if (rootFromClose?.querySelector?.('[role="article"][aria-label^="Comment by"]')) return rootFromClose;

    const writeComment = findWriteCommentNode();
    const closeBtn = findPopupCloseButton();
    if (closeBtn && writeComment) {
      const lca = findLowestCommonAncestor(closeBtn, writeComment);
      if (lca?.querySelector?.('[role="article"][aria-label^="Comment by"]')) return lca;
    }

    return null;
  };

  const isCommentPopupOpen = () => {
    if (document.querySelector(
      '[role="dialog"] [role="article"][aria-label^="Comment by"], [aria-modal="true"] [role="article"][aria-label^="Comment by"]',
    )) return true;
    const hasComments = document.querySelector('[role="article"][aria-label^="Comment by"]');
    if (!hasComments) return false;
    const hasClose = document.querySelector('[aria-label="Close"]');
    if (!hasClose) return false;
    return !!(findWriteCommentNode() || findCommentPopupTitleNode());
  };

  const getCommentArticles = () => {
    if (!isCommentPopupOpen()) return [];

    const closeBtn = findPopupCloseButton();
    const popupRoot = findPopupRootFromClose() || findCommentPopupRoot();
    const articles = [];
    const seen = new WeakSet();

    const pushComment = (node) => {
      if (!node || !document.contains(node) || seen.has(node)) return;
      seen.add(node);
      articles.push(node);
    };

    if (closeBtn && popupRoot) {
      document.querySelectorAll('[role="article"][aria-label^="Comment by"]').forEach((node) => {
        const lca = findLowestCommonAncestor(closeBtn, node);
        if (lca === popupRoot) pushComment(node);
      });
      if (articles.length) return articles;
    }

    const scope = popupRoot || document;
    scope.querySelectorAll('[role="article"][aria-label^="Comment by"]').forEach(pushComment);
    return articles;
  };

  /**
   * 评论正文节点：只用语义属性，不依赖 Facebook 会变的哈希 CSS 类（如 .xjkvuk6）。
   * 优先 span/div[dir=auto][lang]（作者名没有 lang），再退回带 text-align 的正文 div。
   */
  const getCommentTextNode = (article) => {
    if (!article) return null;

    const langNode = article.querySelector('span[dir="auto"][lang], div[dir="auto"][lang]');
    if (langNode) {
      const styledInLang = langNode.querySelector('div[dir="auto"][style*="text-align"]');
      if (styledInLang) return styledInLang;
      return langNode.querySelector('div[dir="auto"]') || langNode;
    }

    const styled = article.querySelector('div[dir="auto"][style*="text-align"]');
    if (styled) return styled;

    const dirAutos = Array.from(article.querySelectorAll('div[dir="auto"]')).filter((el) => {
      const text = String(el.textContent || '').trim();
      return !!text && !/^See\s+(more|less)$/i.test(text);
    });
    return dirAutos[0] || null;
  };

  const isMeaninglessCommentAlt = (alt) => {
    const text = String(alt || '').trim();
    if (!text) return true;
    return /^no photo description available\.?$/i.test(text);
  };

  const stripSeeMoreLessNodes = (root) => {
    root.querySelectorAll('[role="button"], [role="link"], a').forEach((node) => {
      const text = String(node.textContent || '').trim();
      if (/^See\s+(more|less)$/i.test(text)) node.remove();
    });
  };

  const normalizeCommentTextClone = (clone) => {
    clone.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"], [aria-hidden="true"], svg`).forEach((n) => n.remove());
    stripSeeMoreLessNodes(clone);
    clone.querySelectorAll('img[alt]').forEach((img) => {
      const alt = String(img.getAttribute('alt') || '').trim();
      if (alt && !isMeaninglessCommentAlt(alt)) {
        img.replaceWith(document.createTextNode(alt));
      } else {
        img.remove();
      }
    });
    clone.querySelectorAll('img').forEach((n) => n.remove());
  };

  const getCommentSourceText = (article) => {
    const textNode = getCommentTextNode(article);
    if (!textNode) return '';
    const clone = textNode.cloneNode(true);
    normalizeCommentTextClone(clone);
    return String(clone.textContent || '')
      .replace(/\u200b/g, '')
      .replace(/\s+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  };

  const getCommentId = (article) => {
    const links = Array.from(article?.querySelectorAll?.('a[href*="comment_id="]') || []);
    for (const link of links) {
      const href = String(link.getAttribute('href') || '');
      const matched = href.match(/comment_id=([^&]+)/i);
      if (matched?.[1]) return decodeURIComponent(matched[1]).slice(0, 80);
    }
    const label = String(article?.getAttribute?.('aria-label') || '').trim();
    return label ? label.slice(0, 120) : '';
  };

  const buildCommentTranslationKey = (article, toLang) => {
    const commentId = getCommentId(article);
    const source = getCommentSourceText(article);
    const pageKey = commentId || source.slice(0, 120);
    return `${getSessionKey()}|comment|${pageKey}|${toLang}|${source}`;
  };

  const resolveCommentTranslationHost = (article) => {
    const textNode = getCommentTextNode(article);
    return textNode?.parentElement || textNode || article;
  };

  const clearCommentTranslationCache = (article) => {
    if (!article) return;
    const commentId = getCommentId(article);
    const prefix = commentId ? `${getSessionKey()}|comment|${commentId}|` : '';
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

  const retryTranslateCommentArticle = async (article) => {
    if (!article || !document.contains(article)) return;

    const sourceText = getCommentSourceText(article);
    if (!sourceText) return;
    if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) return;

    const messageKey = buildCommentTranslationKey(article, currentTargetLang);
    if (translationPendingKeys.has(messageKey)) return;

    removeTranslationBlock(article);
    article.removeAttribute(TRANS_DONE_ATTR);
    translationPendingKeys.add(messageKey);

    const host = resolveCommentTranslationHost(article);
    const myEpoch = translateEpoch;

    try {
      const result = await fbProvider.retryTranslateOne(sourceText, { toLang: currentTargetLang });
      if (myEpoch !== translateEpoch) return;
      if (!article || !document.contains(article)) return;

      const translated = String(result?.translated || '').trim();
      if (result?.success && translated) {
        setCachedTranslation(messageKey, translated, result.provider);
        completedTranslationKeys.add(messageKey);
        article.setAttribute(TRANS_KEY_ATTR, messageKey);
        article.setAttribute(TRANS_DONE_ATTR, '1');
        insertTranslationBlock(article, host, translated, messageKey, getCommentTextNode, result.provider);
        return;
      }

      insertRetryBlock(article, host, messageKey, result?.msg || '翻译失败', {
        getTextNode: getCommentTextNode,
        onRetry: retryTranslateCommentArticle,
      });
    } catch (error) {
      if (myEpoch !== translateEpoch) return;
      if (!article || !document.contains(article)) return;
      insertRetryBlock(article, host, messageKey, String(error?.message || '翻译异常'), {
        getTextNode: getCommentTextNode,
        onRetry: retryTranslateCommentArticle,
      });
    } finally {
      translationPendingKeys.delete(messageKey);
    }
  };

  const collectPendingCommentJobs = ({ articles = null, forceRetranslate = false } = {}) => {
    const commentArticles = articles
      ? (Array.isArray(articles) ? articles : [articles]).filter(Boolean)
      : getCommentArticles();
    const jobs = [];
    commentArticles.forEach((article) => {
      if (!article || !document.contains(article)) return;
      if (forceRetranslate) {
        clearCommentTranslationCache(article);
        removeTranslationBlock(article);
        article.removeAttribute(TRANS_DONE_ATTR);
      }
      if (article.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`) && !forceRetranslate) return;

      const sourceText = getCommentSourceText(article);
      if (!sourceText) return;
      if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) return;

      const messageKey = buildCommentTranslationKey(article, currentTargetLang);
      article.setAttribute(TRANS_KEY_ATTR, messageKey);

      if (!forceRetranslate && completedTranslationKeys.has(messageKey) && translationResultCache.has(messageKey)) {
        const cached = getCachedTranslation(messageKey);
        if (cached?.text) {
          article.setAttribute(TRANS_DONE_ATTR, '1');
          insertTranslationBlock(
            article,
            resolveCommentTranslationHost(article),
            cached.text,
            messageKey,
            getCommentTextNode,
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

  const renderCommentTranslations = async ({ articles = null, forceRetranslate = false } = {}) => {
    if (!isCommentPopupOpen()) return;
    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;

    const jobs = collectPendingCommentJobs({ articles, forceRetranslate });
    if (!jobs.length) return;
    const isForcedSingle = !!(articles && forceRetranslate);
    const holdLock = isForcedSingle || acquireBatchLock('comment');
    if (!holdLock) return;
    const myEpoch = translateEpoch;
    try {
      for (let offset = 0; offset < jobs.length; offset += BATCH_SIZE) {
        if (myEpoch !== translateEpoch) break;
        const chunk = jobs.slice(offset, offset + BATCH_SIZE);
        chunk.forEach((job) => translationPendingKeys.add(job.messageKey));

        let translatedList = [];
        let batchProvider = inferProviderFromChannel();
        try {
          const batchResult = await fbProvider.translateBatch(chunk.map((job) => job.sourceText), {
            toLang: currentTargetLang,
          });
          translatedList = batchResult.translations;
          batchProvider = batchResult.provider;
        } catch (error) {
          const reason = String(error?.message || '翻译异常').trim();
          console.error('[FaceBook_7_Post] comment batch translate failed:', error);
          chunk.forEach((job) => {
            if (!document.contains(job.article) || job.article.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;
            insertRetryBlock(job.article, resolveCommentTranslationHost(job.article), job.messageKey, reason, {
              getTextNode: getCommentTextNode,
              onRetry: retryTranslateCommentArticle,
            });
          });
          chunk.forEach((job) => translationPendingKeys.delete(job.messageKey));
          continue;
        }

        applyTranslationResults(chunk, translatedList, myEpoch, {
          provider: batchProvider,
          resolveHost: resolveCommentTranslationHost,
          getTextNode: getCommentTextNode,
          onRetry: retryTranslateCommentArticle,
        });
        chunk.forEach((job) => translationPendingKeys.delete(job.messageKey));
      }
    } finally {
      if (!isForcedSingle) commentBatchRunning = false;
      if (isCommentPopupOpen()) {
        const pending = collectPendingCommentJobs();
        if (pending.length) renderCommentTranslations().catch(() => {});
      }
    }
  };

  /* ---------- 配置更新 / 语言切换 ---------- */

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
    renderCommentTranslations().catch(() => {});
  };

  /* ---------- UI 启动 ---------- */

  const setupShowMoreRetranslateListener = () => {
    if (window._state_fb_?.postShowMoreListenerBound) return;
    (window._state_fb_ = window._state_fb_ || {}).postShowMoreListenerBound = true;

    // Facebook "See more" 是 role="button" 内含文本 "See more"
    document.addEventListener('click', (event) => {
      if (!isPostFeedPage()) return;
      const target = event.target instanceof Element ? event.target : event.target?.parentElement;
      if (!target) return;

      const btn = target.closest('[role="button"]');
      if (!btn) return;
      const btnText = String(btn.textContent || '').trim();
      if (!btnText.startsWith('See more') && !btnText.startsWith('See mor')) return;

      // 找到所属帖子根节点
      const msgNode = btn.closest('[data-ad-rendering-role="story_message"]');
      if (!msgNode) return;
      let root = msgNode.parentElement;
      for (let i = 0; i < 15 && root; i += 1) {
        if (root.querySelector('[aria-haspopup="menu"][aria-label]')) break;
        root = root.parentElement;
      }
      if (!root) return;

      const article = root;
      window.setTimeout(() => {
        retranslatePostArticle(article).catch((err) => {
          console.error('[FaceBook_7_Post] retranslate after see-more failed:', err);
        });
      }, 400);
    }, true);
  };

  const setupPostTranslationUi = () => {
    const kick = window._state_fb_?.kickPostTranslate;
    if (window._state_fb_?.postTranslationUiStarted) {
      kick?.();
      return;
    }
    (window._state_fb_ = window._state_fb_ || {}).postTranslationUiStarted = true;

    let scheduled = false;
    let lastHref = String(window.location.href || '');
    let lastBody = document.body;

    const run = () => {
      ensurePostTranslationStyle();
      const doRender = () => {
        if (isPostFeedPage() || isCommentPopupOpen()) renderPostTranslations().catch(() => {});
        if (isCommentPopupOpen()) renderCommentTranslations().catch(() => {});
      };
      const hydrate = langHydratePromise;
      if (!hydrate) {
        doRender();
        return;
      }
      let settled = false;
      const go = () => {
        if (settled) return;
        settled = true;
        doRender();
      };
      hydrate.then(go).catch(go);
      window.setTimeout(go, 2000);
    };

    const scheduleRun = () => {
      if (scheduled) return;
      scheduled = true;
      window.setTimeout(() => {
        scheduled = false;
        run();
      }, 400);
    };

    const observer = new MutationObserver(() => scheduleRun());
    const observeRoot = () => {
      const root = document.documentElement || document.body;
      if (!root) return;
      try {
        observer.disconnect();
      } catch (_) {}
      observer.observe(root, { childList: true, subtree: true });
      lastBody = document.body;
    };
    observeRoot();

    const kickoff = () => {
      if (document.body && document.body !== lastBody) observeRoot();
      scheduleRun();
    };
    window._state_fb_.kickPostTranslate = kickoff;

    run();
    [600, 1500, 3000, 6000, 10000].forEach((ms) => window.setTimeout(kickoff, ms));

    ctx.addEventListenerOnRouteChange?.(() => {
      const nextHref = String(window.location.href || '');
      if (nextHref === lastHref) return;
      lastHref = nextHref;
      observeRoot();
      scheduleRun();
    });

    window.addEventListener('pageshow', kickoff);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) kickoff();
    });

    setupShowMoreRetranslateListener();
    setupCommentPopupOpenListener();

    if (!window._state_fb_?.postTranslateBackupTimer) {
      window._state_fb_.postTranslateBackupTimer = window.setInterval(() => {
        if (document.hidden) return;
        kickoff();
      }, 2500);
    }
  };

  const setupCommentPopupOpenListener = () => {
    if (window._state_fb_?.commentPopupListenerBound) return;
    (window._state_fb_ = window._state_fb_ || {}).commentPopupListenerBound = true;

    document.addEventListener(
      'click',
      (event) => {
        const target = event.target instanceof Element ? event.target : event.target?.parentElement;
        if (!target) return;
        const isCommentEntry = target.closest(
          '[data-ad-rendering-role="comment_button"], [aria-label*="comment" i][role="button"], [aria-label*="Comment" i][role="link"]',
        );
        const isViewMoreComments = /view more comments/i.test(String(target.textContent || '').trim());
        if (!isCommentEntry && !isViewMoreComments) return;
        const renderPopup = () => {
          ensurePostTranslationStyle();
          renderPostTranslations().catch(() => {});
          renderCommentTranslations().catch(() => {});
        };
        [800, 1600, 3200].forEach((delay) => window.setTimeout(renderPopup, delay));
      },
      true,
    );
  };

  /* ---------- IPC 监听 ---------- */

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

  /* ---------- ctx 导出 ---------- */

  ctx.isFbPostFeedPage = isPostFeedPage;
  ctx.getFbPostFeedPageKind = getPostFeedPageKind;
  ctx.setupPostTranslationUi = setupPostTranslationUi;
  ctx.renderFbPostTranslations = renderPostTranslations;
  ctx.renderFbCommentTranslations = renderCommentTranslations;
  ctx.retryTranslateFbPost = retryTranslatePostArticle;
  ctx.retryTranslateFbComment = retryTranslateCommentArticle;
  ctx.retranslateFbPost = retranslatePostArticle;
  ctx.isFbCommentPopupOpen = isCommentPopupOpen;
  ctx.getFbPostTranslateChannel = () => REMOTE_TRANSLATE_CHANNEL;

  try {
    setupPostTranslationUi();
  } catch (error) {
    console.error('[FaceBook_7_Post] setupPostTranslationUi failed:', error);
  }
})();
