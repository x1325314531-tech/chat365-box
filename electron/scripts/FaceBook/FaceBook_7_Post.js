/**
 * Facebook 帖子/评论翻译：首页 / 用户主页 / 搜索页 / 评论弹窗（role=dialog）。
 * 帖子：[data-ad-rendering-role="story_message"]；评论：[aria-label^="Comment by"][role="article"]。
 */
(() => {
  const ctx = window.__chat365_fb_ctx;
  if (!ctx?.ipc) return;
  if (window._state_fb_?.postTranslateBound) return;
  (window._state_fb_ = window._state_fb_ || {}).postTranslateBound = true;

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
  const SHARED_POST_BLOCK_ATTR = 'data-chat365-fb-shared-post-trans-block'; // 转发帖子译文块属性
  const SHARED_POST_KEY_ATTR = 'data-chat365-fb-shared-post-trans-key'; // 转发帖子翻译键属性
  const COMMENT_BLOCK_ATTR = 'data-chat365-fb-comment-trans-block'; // 评论译文块属性
  const COMMENT_KEY_ATTR = 'data-chat365-fb-comment-trans-key'; // 评论译文键属性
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
  const TRANSLATION_CACHE_MAX = 400;
  let batchRunning = false;
  let commentBatchRunning = false;
  let sharedPostBatchRunning = false; // 转发帖子批量翻译运行状态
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

  const releaseStalePendingKeys = () => {
    translationPendingKeys.clear();
  };

  const acquireBatchLock = (kind) => {
    const now = Date.now();
    if (kind === 'comment') {
      if (commentBatchRunning && now - commentBatchRunningSince < BATCH_LOCK_MAX_MS) return false;
      if (commentBatchRunning) {
        console.warn('[FaceBook_7_Post] comment batch lock stuck, reset');
        releaseStalePendingKeys();
      }
      commentBatchRunning = true;
      commentBatchRunningSince = now;
      return true;
    }
    if (batchRunning && now - batchRunningSince < BATCH_LOCK_MAX_MS) return false;
    if (batchRunning) {
      console.warn('[FaceBook_7_Post] post batch lock stuck, reset');
      releaseStalePendingKeys();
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
    while (translationResultCache.size > TRANSLATION_CACHE_MAX) {
      const oldestKey = translationResultCache.keys().next().value;
      translationResultCache.delete(oldestKey);
      completedTranslationKeys.delete(oldestKey);
    }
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
      translateConfigNewCache = latest?.receiveSettings ? latest : null;
      translateConfigNewCacheSessionKey = translateConfigNewCache ? sessionKey : '';
      return latest?.receiveSettings ? latest : null;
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
        margin-bottom: 5px;
        padding: 8px 12px 0;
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
      [${COMMENT_BLOCK_ATTR}="1"] > .${TRANS_CLASS} {
        margin-bottom: 0;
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
    if (!style.parentNode || !document.contains(style)) {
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

  /** 给虚拟化帖子中的 story_message 评分，优先当前可见且有正文的节点。 */
  const scorePostStoryNode = (node) => {
    if (!node || !document.contains(node)) return -1000;
    if (node.closest('[aria-hidden="true"]')) return -500;

    let score = 0;
    const text = String(node.textContent || '').trim();
    if (text) score += Math.min(30, Math.ceil(text.length / 20));
    if (node.querySelector('h1, h2, h3, h4, h5, h6')) score += 20;
    if (node.querySelector('[data-ad-comet-preview="message"]')) score += 10;
    try {
      const style = window.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return -400;
      if (node.getClientRects().length) score += 100;
    } catch (_) {}
    return score;
  };

  /** 从帖子根容器内取正文文本节点，兼容普通帖子和标题/多段落文章帖子。 */
  const getPostTextNode = (article) => {
    if (!article?.querySelectorAll) return null;

    // Facebook 会复用虚拟列表容器，里面可能同时残留旧帖和当前文章。
    // 必须先选择当前可见的 story_message，不能全局取第一个 message。
    const storyNodes = Array.from(
      article.querySelectorAll('[data-ad-rendering-role="story_message"]'),
    );
    storyNodes.sort(
      (left, right) => scorePostStoryNode(right) - scorePostStoryNode(left),
    );
    const storyNode = storyNodes[0];
    if (storyNode) return storyNode;

    // 极少数旧版普通帖子没有 story_message，保留专用 message 容器回退。
    const msgDiv = article.querySelector('[data-ad-comet-preview="message"]');
    return msgDiv?.querySelector('span[dir="auto"]') || msgDiv || null;
  };

  /** 判断 Facebook 多语言“展开/收起”控件文本。 */
  const isPostExpandControlText = (text) =>
    /^(See\s+(more|less)|展开(全文|更多)?|收起|查看更多|顯示更多|顯示較少)$/i.test(
      String(text || '').trim(),
    );

  /** 将 DOM 中的标题、段落和换行转换成适合翻译的结构化纯文本。 */
  const getStructuredPostText = (textNode) => {
    if (!textNode) return '';
    const clone = textNode.cloneNode(true);

    // 只处理克隆节点，不影响原页面的“展开全文”等交互。
    clone
      .querySelectorAll(
        `[${TRANS_BLOCK_ATTR}="1"], [${SHARED_POST_BLOCK_ATTR}="1"], [aria-hidden="true"], svg`,
      )
      .forEach((node) => node.remove());
    clone.querySelectorAll('[role="button"], [role="link"], a').forEach((node) => {
      const text = String(node.textContent || '').trim();
      if (isPostExpandControlText(text)) node.remove();
    });
    clone.querySelectorAll('img[alt]').forEach((image) => {
      const alt = String(image.getAttribute('alt') || '').trim();
      image.replaceWith(alt ? document.createTextNode(alt) : '');
    });
    clone.querySelectorAll('br').forEach((node) => {
      node.replaceWith(document.createTextNode('\n'));
    });
    clone
      .querySelectorAll('h1, h2, h3, h4, h5, h6, p, li, blockquote, section, article, div')
      .forEach((node) => node.appendChild(document.createTextNode('\n')));

    return String(clone.textContent || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]*\n[ \t]*/g, '\n')
      .replace(/\n{2,}/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  };

  /** 提取帖子纯文本（排除 See more / See less，但保留原按钮功能）。 */
  const getPostSourceText = (article) => {
    return getStructuredPostText(getPostTextNode(article));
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

  const removeTranslationBlock = (article, blockAttr = TRANS_BLOCK_ATTR) => {
    article?.querySelectorAll?.(`[${blockAttr}="1"]`).forEach((node) => node.remove());
  };

  /** 节点被 Facebook 复用时：旧译文还在但原文已变，需要重翻 */
  const hasFreshTranslationBlock = (
    article,
    messageKey,
    blockAttr = TRANS_BLOCK_ATTR,
    keyAttr = TRANS_KEY_ATTR,
  ) => {
    const block = article?.querySelector?.(`[${blockAttr}="1"]`);
    if (!block) return false;
    const oldKey = String(
      article.getAttribute(TRANS_KEY_ATTR) || block.getAttribute(keyAttr) || '',
    ).trim();
    if (oldKey && oldKey === messageKey) return true;
    removeTranslationBlock(article, blockAttr);
    article.removeAttribute(TRANS_DONE_ATTR);
    return false;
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
    blockAttr = TRANS_BLOCK_ATTR,
    keyAttr = TRANS_KEY_ATTR,
  ) => {
    const wrapper = document.createElement('div');
    wrapper.setAttribute(blockAttr, '1');
    wrapper.setAttribute(keyAttr, messageKey);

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
    {
      getTextNode = getPostTextNode,
      onRetry = retryTranslatePostArticle,
      blockAttr = TRANS_BLOCK_ATTR,
      keyAttr = TRANS_KEY_ATTR,
    } = {},
  ) => {
    const wrapper = document.createElement('div');
    wrapper.setAttribute(blockAttr, '1');
    wrapper.setAttribute(keyAttr, messageKey);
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

      const sourceText = getPostSourceText(article);
      if (!sourceText) return;
      if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) return;

      const messageKey = buildPostTranslationKey(article, currentTargetLang);
      article.setAttribute(TRANS_KEY_ATTR, messageKey);

      if (!forceSet && !forceRetranslate && hasFreshTranslationBlock(article, messageKey)) return;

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
      blockAttr = TRANS_BLOCK_ATTR,
      keyAttr = TRANS_KEY_ATTR,
    } = {},
  ) => {
    const normalizedProvider = normalizeTranslateProvider(provider);
    jobs.forEach((job, index) => {
      const { article, messageKey } = job;
      if (myEpoch !== translateEpoch) return;
      if (!article || !document.contains(article)) return;
      if (article.querySelector(`[${blockAttr}="1"]`)) return;

      const translated = String(translatedList[index] || '').trim();
      const host = resolveHost(article);
      if (!translated) {
        insertRetryBlock(article, host, messageKey, '翻译失败', {
          getTextNode,
          onRetry,
          blockAttr,
          keyAttr,
        });
        return;
      }

      setCachedTranslation(messageKey, translated, normalizedProvider);
      completedTranslationKeys.add(messageKey);
      article.setAttribute(TRANS_DONE_ATTR, '1');
      insertTranslationBlock(
        article,
        host,
        translated,
        messageKey,
        getTextNode,
        normalizedProvider,
        blockAttr,
        keyAttr,
      );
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
      if (isPostFeedPage()) {
        const pending = collectPendingPostJobs();
        if (pending.length) renderPostTranslations().catch(() => {});
      }
    }
  };

  /* ---------- 转发帖子中的帖子翻译 ---------- */

  // 从转发正文行中提取纯文本，并保留 emoji 图片的 alt 文本。
  const getSharedPostLineText = (lineNode) => {
    if (!lineNode) return '';
    const clone = lineNode.cloneNode(true);
    clone
      .querySelectorAll(
        `[${SHARED_POST_BLOCK_ATTR}="1"], [aria-hidden="true"], svg`,
      )
      .forEach((node) => node.remove());
    clone.querySelectorAll('[role="button"], [role="link"], a').forEach((node) => {
      const text = String(node.textContent || '').trim();
      if (/^See\s+(more|less)$/i.test(text) || /Translation Preferences/i.test(text)) {
        node.remove();
      }
    });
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

  // 从单个 blockquote 构建转发正文目标。
  const buildSharedPostTarget = (blockquote, article, sharedIndex = 0) => {
    if (!blockquote || !document.contains(blockquote)) return null;
    if (blockquote.closest('[role="dialog"]')) return null;
    const lineNodes = Array.from(
      blockquote.querySelectorAll('div[dir="auto"][style*="text-align"]'),
    ).filter((node) => getSharedPostLineText(node).length >= 2);
    if (!lineNodes.length) return null;

    const sourceText = lineNodes
      .map((node) => getSharedPostLineText(node))
      .filter(Boolean)
      .join('\n');
    if (!sourceText) return null;

    let container = lineNodes[0].parentElement || blockquote;
    while (
      container &&
      container !== blockquote &&
      !lineNodes.every((node) => container.contains(node))
    ) {
      container = container.parentElement;
    }
    return {
      kind: 'blockquote',
      article: article || blockquote,
      blockquote,
      container: container || blockquote,
      textNode: lineNodes[lineNodes.length - 1],
      sharedIndex,
      sourceText,
    };
  };

  // 将转发卡片内独立的 story_message 构建为翻译目标。
  const buildNestedSharedStoryTarget = (
    storyNode,
    article,
    sharedIndex = 0,
  ) => {
    if (!storyNode || !document.contains(storyNode)) return null;
    if (storyNode.closest('[aria-hidden="true"], [role="dialog"]')) return null;
    const sourceText = getStructuredPostText(storyNode);
    if (!sourceText) return null;
    return {
      kind: 'nested_story',
      article: article || storyNode,
      // 沿用该字段作为异步任务的稳定 DOM 锚点。
      blockquote: storyNode,
      container: storyNode,
      textNode: storyNode,
      sharedIndex,
      sourceText,
    };
  };

  // 向上查找包含转发卡片的完整外层帖子根节点。
  const findSharedPostOwner = (blockquote, postArticles = getPostArticles()) => {
    const knownOwner = postArticles.find((article) => article.contains(blockquote));
    if (knownOwner) return knownOwner;

    let node = blockquote.parentElement;
    for (let depth = 0; depth < 25 && node; depth += 1) {
      const hasStory = node.querySelector('[data-ad-rendering-role="story_message"]');
      const hasActions = node.querySelector(
        '[aria-haspopup="menu"][aria-label*="Actions for this post"]',
      );
      if (hasStory && hasActions) return node;
      node = node.parentElement;
    }
    return blockquote.closest('[role="article"]') || blockquote;
  };

  // 获取指定帖子根内的全部 blockquote 转发卡片。
  const getSharedPostTargets = (article) => {
    if (!article || !document.contains(article)) return [];
    return Array.from(article.querySelectorAll('blockquote'))
      .map((blockquote, index) =>
        buildSharedPostTarget(blockquote, article, index),
      )
      .filter(Boolean);
  };

  // 从页面全局收集转发卡片，避免帖子根过小导致 blockquote 被遗漏。
  const getAllSharedPostTargets = () => {
    const postArticles = getPostArticles();
    const ownerIndexes = new Map();
    const targets = [];
    const seenAnchors = new WeakSet();
    document.querySelectorAll('blockquote').forEach((blockquote) => {
      const owner = findSharedPostOwner(blockquote, postArticles);
      const sharedIndex = ownerIndexes.get(owner) || 0;
      const target = buildSharedPostTarget(blockquote, owner, sharedIndex);
      if (!target) return;
      ownerIndexes.set(owner, sharedIndex + 1);
      targets.push(target);
      seenAnchors.add(blockquote);
    });

    // 新版 Facebook 转发卡片不一定使用 blockquote，而是嵌套独立的
    // story_message。外层正文由普通帖子流程翻译，其余可见正文作为转发帖翻译。
    postArticles.forEach((article) => {
      const primaryStory = getPostTextNode(article);
      const storyNodes = Array.from(
        article.querySelectorAll('[data-ad-rendering-role="story_message"]'),
      );
      storyNodes.forEach((storyNode) => {
        if (storyNode === primaryStory || seenAnchors.has(storyNode)) return;
        // 虚拟列表中会残留不可见旧帖，只处理当前有布局的嵌套卡片。
        if (scorePostStoryNode(storyNode) < 100) return;
        const sharedIndex = ownerIndexes.get(article) || 0;
        const target = buildNestedSharedStoryTarget(
          storyNode,
          article,
          sharedIndex,
        );
        if (!target) return;
        ownerIndexes.set(article, sharedIndex + 1);
        targets.push(target);
        seenAnchors.add(storyNode);
      });
    });
    return targets;
  };

  // 在异步翻译后重新解析同一个转发目标。
  const refreshSharedPostTarget = (target) => {
    if (target?.blockquote && document.contains(target.blockquote)) {
      if (target.kind === 'nested_story') {
        return buildNestedSharedStoryTarget(
          target.blockquote,
          target.article,
          target.sharedIndex,
        );
      }
      return buildSharedPostTarget(
        target.blockquote,
        target.article,
        target.sharedIndex,
      );
    }
    return getAllSharedPostTargets().find(
      (item) => item.sourceText === target?.sourceText,
    ) || null;
  };

  // 生成转发帖子正文的稳定翻译键。
  const buildSharedPostTranslationKey = (target, toLang) => {
    const storyId = getPostStoryId(target.article);
    const parentKey = storyId || `${getPostFeedPageKind()}|${target.sharedIndex}`;
    return `${getSessionKey()}|shared_post|${target.kind || 'blockquote'}|${parentKey}|${target.sharedIndex}|${toLang}|${target.sourceText}`;
  };

  // 删除单个转发卡片已有的译文块。
  const removeSharedPostTranslation = (target) => {
    target?.container
      ?.querySelectorAll?.(`[${SHARED_POST_BLOCK_ATTR}="1"]`)
      .forEach((node) => node.remove());
  };

  // 在转发卡片正文下方插入译文。
  const insertSharedPostTranslation = (
    target,
    translatedText,
    messageKey,
    provider = 'microsoft',
  ) => {
    if (!target?.container || !document.contains(target.container)) return;
    const wrapper = document.createElement('div');
    wrapper.setAttribute(SHARED_POST_BLOCK_ATTR, '1');
    wrapper.setAttribute(SHARED_POST_KEY_ATTR, messageKey);
    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${getTranslationProviderClass(provider)}`;
    const textEl = document.createElement('span');
    textEl.className = TRANS_TEXT_CLASS;
    textEl.textContent = translatedText;
    line.appendChild(textEl);
    wrapper.appendChild(line);
    target.container.appendChild(wrapper);
  };

  // 在转发卡片正文下方插入翻译重试按钮。
  const insertSharedPostRetry = (target, messageKey, reasonText = '') => {
    if (!target?.container || !document.contains(target.container)) return;
    const wrapper = document.createElement('div');
    wrapper.setAttribute(SHARED_POST_BLOCK_ATTR, '1');
    wrapper.setAttribute(SHARED_POST_KEY_ATTR, messageKey);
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
      retryTranslateSharedPost(target).catch(() => {});
    });
    line.appendChild(btn);
    wrapper.appendChild(line);
    target.container.appendChild(wrapper);
  };

  // 重新定位并手动重试单个转发帖子。
  const retryTranslateSharedPost = async (inputTarget) => {
    const target = refreshSharedPostTarget(inputTarget);
    if (!target?.sourceText) return;
    const messageKey = buildSharedPostTranslationKey(target, currentTargetLang);
    if (translationPendingKeys.has(messageKey)) return;

    removeSharedPostTranslation(target);
    translationPendingKeys.add(messageKey);
    const myEpoch = translateEpoch;
    try {
      const result = await fbProvider.retryTranslateOne(target.sourceText, {
        toLang: currentTargetLang,
      });
      if (myEpoch !== translateEpoch) return;

      const latestTarget = refreshSharedPostTarget(target);
      if (!latestTarget) return;
      const translated = String(result?.translated || '').trim();
      if (result?.success && translated) {
        setCachedTranslation(messageKey, translated, result.provider);
        completedTranslationKeys.add(messageKey);
        insertSharedPostTranslation(
          latestTarget,
          translated,
          messageKey,
          result.provider,
        );
        return;
      }
      insertSharedPostRetry(
        latestTarget,
        messageKey,
        result?.msg || '翻译失败',
      );
    } catch (error) {
      if (myEpoch !== translateEpoch) return;
      insertSharedPostRetry(
        refreshSharedPostTarget(target),
        messageKey,
        String(error?.message || '翻译异常'),
      );
    } finally {
      translationPendingKeys.delete(messageKey);
    }
  };

  // 收集页面中尚未翻译的所有转发帖子任务。
  const collectPendingSharedPostJobs = ({ forceRetranslate = false } = {}) => {
    const jobs = [];
    for (const target of getAllSharedPostTargets()) {
        if (
          typeof ctx.shouldSkipTranslateContent === 'function' &&
          ctx.shouldSkipTranslateContent(target.sourceText)
        ) {
          continue;
        }

        const messageKey = buildSharedPostTranslationKey(
          target,
          currentTargetLang,
        );
        const oldBlock = target.container.querySelector(
          `[${SHARED_POST_BLOCK_ATTR}="1"]`,
        );
        const oldKey = String(
          oldBlock?.getAttribute(SHARED_POST_KEY_ATTR) || '',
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
          insertSharedPostTranslation(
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

  // 批量翻译并渲染转发帖子中的正文。
  const renderSharedPostTranslations = async ({ forceRetranslate = false } = {}) => {
    if (!isPostFeedPage()) return;
    const jobs = collectPendingSharedPostJobs({ forceRetranslate });
    if (!jobs.length) return;

    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;
    if (sharedPostBatchRunning) return;

    sharedPostBatchRunning = true;
    const myEpoch = translateEpoch;
    try {
      for (let offset = 0; offset < jobs.length; offset += BATCH_SIZE) {
        if (myEpoch !== translateEpoch) break;
        const chunk = jobs.slice(offset, offset + BATCH_SIZE);
        chunk.forEach((job) => translationPendingKeys.add(job.messageKey));
        try {
          const result = await fbProvider.translateBatch(
            chunk.map((job) => job.sourceText),
            { toLang: currentTargetLang },
          );
          const translations = Array.isArray(result?.translations)
            ? result.translations
            : [];
          const provider = normalizeTranslateProvider(result?.provider);

          chunk.forEach((job, index) => {
            if (myEpoch !== translateEpoch || !document.contains(job.blockquote)) return;
            const currentTarget = refreshSharedPostTarget(job);
            if (!currentTarget) return;
            if (
              currentTarget.container.querySelector(
                `[${SHARED_POST_BLOCK_ATTR}="1"]`,
              )
            ) {
              return;
            }
            const translated = String(translations[index] || '').trim();
            if (!translated) {
              insertSharedPostRetry(currentTarget, job.messageKey, '译文为空');
              return;
            }
            setCachedTranslation(job.messageKey, translated, provider);
            completedTranslationKeys.add(job.messageKey);
            insertSharedPostTranslation(
              currentTarget,
              translated,
              job.messageKey,
              provider,
            );
          });
        } catch (error) {
          const reason = String(error?.message || '翻译异常');
          chunk.forEach((job) => {
            if (!document.contains(job.blockquote)) return;
            insertSharedPostRetry(
              refreshSharedPostTarget(job),
              job.messageKey,
              reason,
            );
          });
        } finally {
          chunk.forEach((job) => translationPendingKeys.delete(job.messageKey));
        }
      }
    } finally {
      sharedPostBatchRunning = false;
    }
  };

  const clearRenderedPostTranslations = () => {
    document.querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());
    document
      .querySelectorAll(`[${SHARED_POST_BLOCK_ATTR}="1"]`)
      .forEach((node) => node.remove());
    document
      .querySelectorAll(`[${COMMENT_BLOCK_ATTR}="1"]`)
      .forEach((node) => node.remove());
    document.querySelectorAll(`[${TRANS_DONE_ATTR}="1"]`).forEach((node) => node.removeAttribute(TRANS_DONE_ATTR));
  };

  /* ---------- 评论翻译（帖子内评论与评论弹窗通用）---------- */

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

  // 同时兼容英文 aria-label 与不依赖界面语言的 data-commentid 结构。
  const getCommentArticleNodes = (scope = document) => {
    const nodes = scope.querySelectorAll(
      '[data-commentid] [role="article"], [role="article"][aria-label^="Comment by"]',
    );
    return [...new Set(Array.from(nodes))];
  };

  // 信息流虚拟列表会保留旧评论 DOM，只翻译当前可见评论。
  const isVisibleFeedComment = (article) => {
    if (!article || article.closest('[aria-hidden="true"], [role="dialog"], [aria-modal="true"]')) {
      return false;
    }
    try {
      const style = window.getComputedStyle(article);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      return article.getClientRects().length > 0;
    } catch (_) {
      return true;
    }
  };

  const getCommentArticles = () => {
    const popupOpen = isCommentPopupOpen();
    const closeBtn = findPopupCloseButton();
    const popupRoot = findPopupRootFromClose() || findCommentPopupRoot();
    const articles = [];
    const seen = new WeakSet();

    const pushComment = (node) => {
      if (!node || !document.contains(node) || seen.has(node)) return;
      seen.add(node);
      articles.push(node);
    };

    if (popupOpen && closeBtn && popupRoot) {
      getCommentArticleNodes(document).forEach((node) => {
        const lca = findLowestCommonAncestor(closeBtn, node);
        if (lca === popupRoot) pushComment(node);
      });
      if (articles.length) return articles;
    }

    if (popupOpen) {
      getCommentArticleNodes(popupRoot || document).forEach(pushComment);
      return articles;
    }

    if (!isPostFeedPage()) return [];
    getCommentArticleNodes(document)
      .filter(isVisibleFeedComment)
      .forEach(pushComment);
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
      if (isPostExpandControlText(text)) node.remove();
    });
  };

  const normalizeCommentTextClone = (clone) => {
    clone
      .querySelectorAll(
        `[${TRANS_BLOCK_ATTR}="1"], [${COMMENT_BLOCK_ATTR}="1"], [aria-hidden="true"], svg`,
      )
      .forEach((node) => node.remove());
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

    removeTranslationBlock(article, COMMENT_BLOCK_ATTR);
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
        insertTranslationBlock(
          article,
          host,
          translated,
          messageKey,
          getCommentTextNode,
          result.provider,
          COMMENT_BLOCK_ATTR,
          COMMENT_KEY_ATTR,
        );
        return;
      }

      insertRetryBlock(article, host, messageKey, result?.msg || '翻译失败', {
        getTextNode: getCommentTextNode,
        onRetry: retryTranslateCommentArticle,
        blockAttr: COMMENT_BLOCK_ATTR,
        keyAttr: COMMENT_KEY_ATTR,
      });
    } catch (error) {
      if (myEpoch !== translateEpoch) return;
      if (!article || !document.contains(article)) return;
      insertRetryBlock(article, host, messageKey, String(error?.message || '翻译异常'), {
        getTextNode: getCommentTextNode,
        onRetry: retryTranslateCommentArticle,
        blockAttr: COMMENT_BLOCK_ATTR,
        keyAttr: COMMENT_KEY_ATTR,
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
        removeTranslationBlock(article, COMMENT_BLOCK_ATTR);
        article.removeAttribute(TRANS_DONE_ATTR);
      }

      const sourceText = getCommentSourceText(article);
      if (!sourceText) return;
      if (typeof ctx.shouldSkipTranslateContent === 'function' && ctx.shouldSkipTranslateContent(sourceText)) return;

      const messageKey = buildCommentTranslationKey(article, currentTargetLang);
      article.setAttribute(TRANS_KEY_ATTR, messageKey);

      if (
        !forceRetranslate &&
        hasFreshTranslationBlock(
          article,
          messageKey,
          COMMENT_BLOCK_ATTR,
          COMMENT_KEY_ATTR,
        )
      ) {
        return;
      }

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
            COMMENT_BLOCK_ATTR,
            COMMENT_KEY_ATTR,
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
    if (!isCommentPopupOpen() && !isPostFeedPage()) return;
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
            if (
              !document.contains(job.article) ||
              job.article.querySelector(`[${COMMENT_BLOCK_ATTR}="1"]`)
            ) {
              return;
            }
            insertRetryBlock(job.article, resolveCommentTranslationHost(job.article), job.messageKey, reason, {
              getTextNode: getCommentTextNode,
              onRetry: retryTranslateCommentArticle,
              blockAttr: COMMENT_BLOCK_ATTR,
              keyAttr: COMMENT_KEY_ATTR,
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
          blockAttr: COMMENT_BLOCK_ATTR,
          keyAttr: COMMENT_KEY_ATTR,
        });
        chunk.forEach((job) => translationPendingKeys.delete(job.messageKey));
      }
    } finally {
      if (!isForcedSingle) commentBatchRunning = false;
      if (isCommentPopupOpen() || isPostFeedPage()) {
        const pending = collectPendingCommentJobs();
        if (pending.length) renderCommentTranslations().catch(() => {});
      }
    }
  };

  /* ---------- 个人主页简介翻译 ---------- */

  /**
   * Facebook 个人主页简介的稳定结构：
   *
   * <div>                                      // 简介行
   *   <span dir="auto">简介正文</span>
   * </div>
   * <div>                                      // 详情行
   *   <span>
   *     <span dir="auto">
   *       <span role="list" aria-label="Highlighted details">...</span>
   *
   * aria-label 会随 Facebook 界面语言变化，因此不能依赖具体文案；
   * 这里只使用 role、列表项、小图标和相邻兄弟关系进行定位。
   */
  const findProfileBioTarget = () => {
    const detailLists = document.querySelectorAll('[role="list"]');
    const candidates = [];

    for (const detailList of detailLists) {
      if (
        detailList.closest(
          '[data-ad-rendering-role="story_message"], [role="article"][aria-label^="Comment by"], [role="dialog"]',
        )
      ) {
        continue;
      }
      const listItems = detailList.querySelectorAll('[role="listitem"]');
      if (!listItems.length) continue;

      let node = detailList;
      for (let depth = 0; depth < 8 && node; depth += 1) {
        const parent = node.parentElement;
        if (!parent) break;

        const bioRow = parent.previousElementSibling;
        if (bioRow) {
          const textNode = bioRow.matches?.('span[dir="auto"]')
            ? bioRow
            : bioRow.querySelector(':scope > span[dir="auto"]');
          const sourceText = String(textNode?.textContent || '')
            .replace(/\u200b/g, '')
            .replace(/\s+\n/g, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();

          if (
            textNode &&
            sourceText.length >= 4 &&
            !textNode.querySelector('[role="list"]') &&
            !textNode.querySelector('a, button, [role="button"], [role="link"]') &&
            !/^\d[\d,.万千亿]*[KMB]?\s*(followers?|following|粉丝|位粉丝|关注者|关注中)(?:\s|$|[·•])/i.test(
              sourceText,
            )
          ) {
            const ariaLabel = String(
              detailList.getAttribute('aria-label') || '',
            ).trim();
            const hasSmallIcon = Boolean(
              detailList.querySelector(
                'img[height="12"], img[width="12"], svg[height="12"], svg[width="12"]',
              ),
            );
            let score = 100 - depth * 5;
            if (ariaLabel) score += 20;
            if (listItems.length <= 6) score += 10;
            if (hasSmallIcon) score += 30;
            if (textNode.querySelector('br')) score += 15;
            if (sourceText.length >= 20) score += 10;
            candidates.push({
              container: bioRow,
              textNode,
              sourceText,
              score,
            });
            break;
          }
        }
        node = parent;
      }
    }
    candidates.sort((left, right) => right.score - left.score);
    return candidates[0] || null;
  };

  const buildProfileBioTranslationKey = (sourceText, toLang) => {
    const path = `${window.location.pathname || ''}${window.location.search || ''}`;
    return `${getSessionKey()}|profile_bio|${path}|${toLang}|${sourceText}`;
  };

  const insertProfileBioTranslation = (
    target,
    translatedText,
    messageKey,
    provider = 'microsoft',
  ) => {
    if (!target?.container || !document.contains(target.container)) return;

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
    target.container.appendChild(wrapper);
  };

  const insertProfileBioRetry = (target, messageKey, reasonText = '') => {
    if (!target?.container || !document.contains(target.container)) return;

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
      retryTranslateProfileBio().catch(() => {});
    });
    line.appendChild(btn);
    wrapper.appendChild(line);
    target.container.appendChild(wrapper);
  };

  const retryTranslateProfileBio = async () => {
    const target = findProfileBioTarget();
    if (!target?.container || !document.contains(target.container)) return;

    const messageKey = buildProfileBioTranslationKey(target.sourceText, currentTargetLang);
    if (translationPendingKeys.has(messageKey)) return;

    target.container
      .querySelectorAll(`[${TRANS_BLOCK_ATTR}="1"]`)
      .forEach((node) => node.remove());
    target.container.removeAttribute(TRANS_DONE_ATTR);
    translationPendingKeys.add(messageKey);
    const myEpoch = translateEpoch;

    try {
      const result = await fbProvider.retryTranslateOne(target.sourceText, {
        toLang: currentTargetLang,
      });
      if (myEpoch !== translateEpoch) return;

      const latestTarget = findProfileBioTarget();
      if (!latestTarget?.container || !document.contains(latestTarget.container)) return;

      const translated = String(result?.translated || '').trim();
      if (result?.success && translated) {
        setCachedTranslation(messageKey, translated, result.provider);
        completedTranslationKeys.add(messageKey);
        latestTarget.container.setAttribute(TRANS_KEY_ATTR, messageKey);
        latestTarget.container.setAttribute(TRANS_DONE_ATTR, '1');
        insertProfileBioTranslation(
          latestTarget,
          translated,
          messageKey,
          result.provider,
        );
        return;
      }
      insertProfileBioRetry(latestTarget, messageKey, result?.msg || '翻译失败');
    } catch (error) {
      if (myEpoch !== translateEpoch) return;
      const latestTarget = findProfileBioTarget();
      insertProfileBioRetry(
        latestTarget,
        messageKey,
        String(error?.message || '翻译异常'),
      );
    } finally {
      translationPendingKeys.delete(messageKey);
    }
  };

  const renderProfileBioTranslation = async ({ forceRetranslate = false } = {}) => {
    const target = findProfileBioTarget();
    if (!target?.container || !document.contains(target.container)) return;
    if (
      typeof ctx.shouldSkipTranslateContent === 'function' &&
      ctx.shouldSkipTranslateContent(target.sourceText)
    ) {
      return;
    }

    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;

    const latestTarget = findProfileBioTarget();
    if (!latestTarget?.container || !document.contains(latestTarget.container)) return;

    const messageKey = buildProfileBioTranslationKey(
      latestTarget.sourceText,
      currentTargetLang,
    );
    const oldBlock = latestTarget.container.querySelector(
      `[${TRANS_BLOCK_ATTR}="1"]`,
    );
    const oldKey = String(
      latestTarget.container.getAttribute(TRANS_KEY_ATTR) ||
        oldBlock?.getAttribute(TRANS_KEY_ATTR) ||
        '',
    ).trim();

    if (forceRetranslate || (oldBlock && oldKey !== messageKey)) {
      oldBlock?.remove();
      latestTarget.container.removeAttribute(TRANS_DONE_ATTR);
      completedTranslationKeys.delete(oldKey);
      translationResultCache.delete(oldKey);
      translationPendingKeys.delete(oldKey);
    } else if (oldBlock && oldKey === messageKey) {
      return;
    }

    latestTarget.container.setAttribute(TRANS_KEY_ATTR, messageKey);

    const cached = getCachedTranslation(messageKey);
    if (!forceRetranslate && completedTranslationKeys.has(messageKey) && cached?.text) {
      latestTarget.container.setAttribute(TRANS_DONE_ATTR, '1');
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
      const result = await fbProvider.translateBatch([latestTarget.sourceText], {
        toLang: currentTargetLang,
      });
      if (myEpoch !== translateEpoch) return;

      const currentTarget = findProfileBioTarget();
      if (!currentTarget?.container || !document.contains(currentTarget.container)) return;
      if (currentTarget.container.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;

      const translated = String(result.translations[0] || '').trim();
      if (!translated) {
        insertProfileBioRetry(currentTarget, messageKey, '译文为空');
        return;
      }

      setCachedTranslation(messageKey, translated, result.provider);
      completedTranslationKeys.add(messageKey);
      currentTarget.container.setAttribute(TRANS_KEY_ATTR, messageKey);
      currentTarget.container.setAttribute(TRANS_DONE_ATTR, '1');
      insertProfileBioTranslation(
        currentTarget,
        translated,
        messageKey,
        result.provider,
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
    renderSharedPostTranslations({ forceRetranslate: true }).catch(() => {});
    renderCommentTranslations().catch(() => {});
    renderProfileBioTranslation({ forceRetranslate: true }).catch(() => {});
  };

  /* ---------- UI 启动 ---------- */

  const setupShowMoreRetranslateListener = () => {
    if (window._state_fb_?.postShowMoreListenerBound) return;
    (window._state_fb_ = window._state_fb_ || {}).postShowMoreListenerBound = true;

    // Facebook 多语言“展开全文”控件点击后，重新提取完整正文并翻译。
    document.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : event.target?.parentElement;
      if (!target) return;

      const btn = target.closest('[role="button"]');
      if (!btn) return;
      const btnText = String(btn.textContent || '').trim();
      if (!isPostExpandControlText(btnText)) return;

      const roleArticle = btn.closest('[role="article"]');
      const commentArticle =
        roleArticle &&
        (roleArticle.closest('[data-commentid]') ||
          String(roleArticle.getAttribute('aria-label') || '').startsWith('Comment by'))
          ? roleArticle
          : null;
      if (commentArticle) {
        window.setTimeout(() => {
          retryTranslateCommentArticle(commentArticle).catch(() => {});
        }, 400);
        return;
      }

      if (!isPostFeedPage()) return;
      const msgNode = btn.closest('[data-ad-rendering-role="story_message"]');
      if (!msgNode) return;
      let root = msgNode.parentElement;
      for (let i = 0; i < 15 && root; i += 1) {
        if (root.querySelector('[aria-haspopup="menu"][aria-label]')) break;
        root = root.parentElement;
      }
      if (!root) return;

      window.setTimeout(() => {
        retranslatePostArticle(root).catch((err) => {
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
        if (isPostFeedPage()) renderSharedPostTranslations().catch(() => {});
        if (isPostFeedPage() || isCommentPopupOpen()) renderCommentTranslations().catch(() => {});
        renderProfileBioTranslation().catch(() => {});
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

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const targetEl = mutation.target instanceof Element ? mutation.target : mutation.target?.parentElement;
        if (targetEl?.closest?.(`[${TRANS_BLOCK_ATTR}="1"]`)) continue;
        scheduleRun();
        return;
      }
    });
    const observeRoot = () => {
      const root = document.documentElement;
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
      ensurePostTranslationStyle();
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
  ctx.renderFbSharedPostTranslations = renderSharedPostTranslations;
  ctx.renderFbCommentTranslations = renderCommentTranslations;
  ctx.renderFbProfileBioTranslation = renderProfileBioTranslation;
  ctx.retryTranslateFbPost = retryTranslatePostArticle;
  ctx.retryTranslateFbSharedPost = retryTranslateSharedPost;
  ctx.retryTranslateFbComment = retryTranslateCommentArticle;
  ctx.retryTranslateFbProfileBio = retryTranslateProfileBio;
  ctx.getFbPostSourceTexts = () =>
    getPostArticles().map((article) => getPostSourceText(article)).filter(Boolean);
  ctx.getFbProfileBioSourceText = () => findProfileBioTarget()?.sourceText || '';
  ctx.getFbSharedPostSourceTexts = () =>
    getAllSharedPostTargets().map((target) => target.sourceText);
  ctx.retranslateFbPost = retranslatePostArticle;
  ctx.isFbCommentPopupOpen = isCommentPopupOpen;
  ctx.getFbPostTranslateChannel = () => REMOTE_TRANSLATE_CHANNEL;

  try {
    setupPostTranslationUi();
  } catch (error) {
    console.error('[FaceBook_7_Post] setupPostTranslationUi failed:', error);
  }
})();
