/**
 * X 帖子回复弹窗：AI 生成评论，仅填入草稿，不自动发送。
 */
(() => {
  const ctx = window.__chat365_x_ctx;
  if (!ctx?.ipc) return;
  if (window._state_x_?.postAiReplyBound) return;
  (window._state_x_ = window._state_x_ || {}).postAiReplyBound = true;

  const STYLE_ID = '__chat365_x_post_ai_reply_style__';
  const BUTTON_ATTR = 'data-chat365-x-ai-reply-button';
  const BUTTON_HOST_ATTR = 'data-chat365-x-ai-reply-button-host';
  const DRAFT_FILLED_ATTR = 'data-chat365-x-ai-draft-filled';
  const RESULT_ATTR = 'data-chat365-x-ai-reply-translation';
  const SOURCE_TRANS_ATTR = 'data-chat365-x-reply-source-translation';
  const resultByPostKey = new Map();
  const sourceTranslationPending = new WeakSet();
  let pendingReplySnapshot = null;
  let lastDetailPageUrl = '';
  let renderTimer = 0;
  let observedDialog = null;
  let observedDetailRoot = null;
  let uiWatchTimer = 0;

  const ensureStyle = () => {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      [${BUTTON_ATTR}="1"] {
        appearance: none;
        border: 0;
        border-radius: 9999px;
        min-height: 36px;
        padding: 0 16px;
        margin-right: 8px;
        background: blue;
        color: #fff;
        cursor: pointer;
        font-size: 14px;
        font-weight: 700;
        line-height: 20px;
        white-space: nowrap;
      }
      [${BUTTON_HOST_ATTR}="1"] {
        display: flex !important;
        flex-direction: row !important;
        align-items: center !important;
        justify-content: flex-end !important;
        position: relative;
        z-index: 20;
      }
      [${BUTTON_ATTR}="1"] {
        position: relative;
        z-index: 20;
        pointer-events: auto;
      }
      [${BUTTON_ATTR}="1"]:hover {
        background: rgb(41, 8, 189);
      }
      [${BUTTON_ATTR}="1"]:disabled {
        cursor: default;
        opacity: 0.55;
      }
      [${RESULT_ATTR}="1"] {
        margin: 6px 12px 2px;
        color: rgb(83, 100, 113);
        font-size: 13px;
        line-height: 18px;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      [${RESULT_ATTR}="1"][data-error="1"] {
        color: rgb(244, 33, 46);
      }
      [${DRAFT_FILLED_ATTR}="1"] [id^="placeholder-"] {
        display: none !important;
      }
      [${SOURCE_TRANS_ATTR}="1"] {
        display: block;
        margin-top: 8px;
        padding-top: 8px;
        border-top: 1px dashed rgba(22, 163, 74, 0.45);
        color: #16a34a;
        font-size: 15px;
        font-weight: 500;
        line-height: 1.45;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      [${SOURCE_TRANS_ATTR}="1"][data-provider="google"] {
        border-top-color: rgba(37, 99, 235, 0.45);
        color: #2563eb;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  };

  const getReplyDialog = () =>
    Array.from(
      document.querySelectorAll('[aria-modal="true"][role="dialog"]'),
    ).find(
      (dialog) =>
        dialog.querySelector('[data-testid="tweetTextarea_0"]') &&
        dialog.querySelector('[data-testid="tweetButton"]'),
    ) || null;

  const sourceArticleByContext = new WeakMap();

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

  const getDetailSourceArticle = () => {
    const statusId = String(window.location.pathname || '').match(
      /\/status\/(\d+)/i,
    )?.[1];
    if (!statusId) return null;
    const articles = Array.from(
      document.querySelectorAll('article[data-testid="tweet"]'),
    ).filter(
      (article) =>
        !article.closest('[aria-modal="true"][role="dialog"]') &&
        document.contains(article),
    );
    return (
      articles.find((article) =>
        Array.from(article.querySelectorAll('a[href*="/status/"]')).some(
          (link) =>
            String(link.getAttribute('href') || '').includes(
              `/status/${statusId}`,
            ),
        ),
      ) ||
      articles[0] ||
      null
    );
  };

  const getDetailReplyContext = () => {
    if (ctx.getXPostFeedPageKind?.() !== 'detail') return null;
    const editor = Array.from(
      document.querySelectorAll(
        '[data-testid="tweetTextarea_0"][contenteditable="true"]',
      ),
    ).find(
      (node) => !node.closest('[aria-modal="true"][role="dialog"]'),
    );
    const replyButton = Array.from(
      document.querySelectorAll('[data-testid="tweetButtonInline"]'),
    ).find(
      (node) => !node.closest('[aria-modal="true"][role="dialog"]'),
    );
    if (!editor || !replyButton) return null;
    const context = findLowestCommonAncestor(editor, replyButton);
    if (!context) return null;
    const article = getDetailSourceArticle();
    if (!article) return null;
    sourceArticleByContext.set(context, article);
    return context;
  };

  const getSourceArticle = (context) =>
    sourceArticleByContext.get(context) ||
    context?.querySelector?.('article[data-testid="tweet"]') ||
    null;

  const getSubmitButton = (context) =>
    context?.querySelector?.(
      '[data-testid="tweetButton"], [data-testid="tweetButtonInline"]',
    ) || null;

  const getSourceText = (article) => {
    const textNode = article?.querySelector?.('[data-testid="tweetText"]');
    if (!textNode) return '';
    const clone = textNode.cloneNode(true);
    clone
      .querySelectorAll(
        '[data-chat365-x-post-trans-block="1"], [aria-hidden="true"], svg',
      )
      .forEach((node) => node.remove());
    clone.querySelectorAll('img[alt]').forEach((image) => {
      const alt = String(image.getAttribute('alt') || '').trim();
      image.replaceWith(alt ? document.createTextNode(alt) : '');
    });
    return String(clone.textContent || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  };

  const getSourceAuthor = (article) => {
    const userName = article?.querySelector?.('[data-testid="User-Name"]');
    const profileLink = Array.from(
      (userName || article)?.querySelectorAll?.(
        'a[role="link"][href^="/"]',
      ) || [],
    ).find((link) => /^\/[^/?#]+\/?$/.test(link.getAttribute('href') || ''));
    const usernameFromLink = String(profileLink?.getAttribute('href') || '')
      .replace(/^\/|\/$/g, '')
      .trim();
    const usernameFromText = String(userName?.textContent || '').match(
      /@([A-Za-z0-9_]{1,15})/,
    )?.[1];
    const username = usernameFromLink || usernameFromText || '';
    const name = String(profileLink?.textContent || '')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      ...(name ? { name } : {}),
      ...(username ? { username: `@${username}` } : {}),
    };
  };

  const getSourceLanguage = (article) => {
    const textNode = article?.querySelector?.('[data-testid="tweetText"]');
    const raw = String(
      textNode?.getAttribute('lang') ||
        textNode?.querySelector?.('[lang]')?.getAttribute('lang') ||
        'en',
    )
      .trim()
      .toLowerCase();
    const matched = raw.match(/^[a-z]{2}/);
    return matched?.[0] || 'en';
  };

  const getPostKey = (article) => {
    const statusHref = article
      ?.querySelector?.('a[href*="/status/"]')
      ?.getAttribute('href');
    const statusId = String(statusHref || '').match(/\/status\/(\d+)/)?.[1];
    return statusId || getSourceText(article).slice(0, 160);
  };

  const normalizeUsername = (value) =>
    String(value || '')
      .trim()
      .replace(/^@/, '')
      .toLowerCase();

  const getTweetStatusId = (article) => {
    const href = Array.from(
      article?.querySelectorAll?.('a[href*="/status/"]') || [],
    )
      .map((link) => String(link.getAttribute('href') || ''))
      .find((value) => /\/status\/\d+/i.test(value));
    return href?.match(/\/status\/(\d+)/i)?.[1] || '';
  };

  const toArticleRecord = (article, fallbackUsername = '') => {
    if (!article) return null;
    const text = getSourceText(article);
    const author = getSourceAuthor(article);
    const username =
      normalizeUsername(author.username) || normalizeUsername(fallbackUsername);
    if (username && !author.username) {
      author.username = `@${username}`;
    }
    if (!text) return null;
    return {
      article,
      statusId: getTweetStatusId(article),
      text,
      author,
      username,
    };
  };

  const hasFreshReplySnapshot = () =>
    Date.now() - Number(pendingReplySnapshot?.capturedAt || 0) <
      5 * 60 * 1000 &&
    (pendingReplySnapshot?.url === window.location.href ||
      Boolean(getReplyDialog()));

  const getUrlStatusId = () => {
    const currentStatusId =
      String(window.location.pathname || '').match(/\/status\/(\d+)/i)?.[1] ||
      '';
    if (currentStatusId) return currentStatusId;
    const backgroundUrl = hasFreshReplySnapshot()
      ? pendingReplySnapshot?.url
      : lastDetailPageUrl;
    return String(backgroundUrl || '').match(/\/status\/(\d+)/i)?.[1] || '';
  };

  const getConversationScope = () =>
    document.querySelector('[data-testid="primaryColumn"]') || document;

  // 详情页嵌入评论框：原帖是评论框上方、视觉最靠前的那条帖子。
  const getDetailOriginalRecord = (context) => {
    const editor =
      getEditor(context) ||
      context?.querySelector?.(
        '[data-testid="tweetTextarea_0"][contenteditable="true"]',
      ) ||
      context;
    const composerTop = editor?.getBoundingClientRect?.().top;
    const articles = Array.from(
      document.querySelectorAll('article[data-testid="tweet"]'),
    )
      .filter((article) => {
        if (
          article.closest('[aria-modal="true"][role="dialog"]') ||
          !document.contains(article)
        ) {
          return false;
        }
        if (editor && article.contains(editor)) return false;
        if (!Number.isFinite(composerTop)) return true;
        return article.getBoundingClientRect().top < composerTop + 8;
      })
      .sort(
        (left, right) =>
          left.getBoundingClientRect().top - right.getBoundingClientRect().top,
      );
    const records = articles
      .map((article) => toArticleRecord(article))
      .filter((record) => record?.text);
    const urlStatusId = getUrlStatusId();
    return (
      records.find(
        (record) => record.statusId && record.statusId !== urlStatusId,
      ) ||
      records[0] ||
      null
    );
  };

  const collectLiveConversationRecords = () => {
    const articles = Array.from(
      getConversationScope().querySelectorAll(
        'article[data-testid="tweet"]',
      ),
    ).filter(
      (article) =>
        !article.closest('[aria-modal="true"][role="dialog"]') &&
        document.contains(article),
    );
    const urlStatusId = getUrlStatusId();
    const urlIndex = urlStatusId
      ? articles.findIndex(
          (article) => getTweetStatusId(article) === urlStatusId,
        )
      : -1;
    return articles
      .filter((article, index) => {
        if (!article.querySelector('[data-testid="placementTracking"]')) {
          return true;
        }
        // 最上方原帖即使带推广标记也要保留；回复列表里的广告仍排除。
        return urlIndex < 0 || index <= urlIndex;
      })
      .map(toArticleRecord)
      .filter(Boolean);
  };

  const collectConversationRecords = () => {
    const liveRecords = collectLiveConversationRecords();
    if (
      !hasFreshReplySnapshot() ||
      !Array.isArray(pendingReplySnapshot?.records)
    ) {
      return liveRecords;
    }
    const liveByStatusId = new Map(
      liveRecords
        .filter((record) => record.statusId)
        .map((record) => [record.statusId, record]),
    );
    return pendingReplySnapshot.records.map(
      (record) => liveByStatusId.get(record.statusId) || record,
    );
  };

  const captureConversationSnapshot = (
    targetArticle,
    originalArticle = null,
  ) => {
    const records = collectLiveConversationRecords();
    const original = toArticleRecord(originalArticle);
    if (
      original?.text &&
      !records.some(
        (record) =>
          (original.statusId && record.statusId === original.statusId) ||
          record.text === original.text,
      )
    ) {
      records.unshift(original);
    }
    pendingReplySnapshot = {
      capturedAt: Date.now(),
      url: window.location.href,
      original,
      target: toArticleRecord(targetArticle),
      records,
    };
  };

  const getReplyTargetRecord = (records, fallbackArticle) => {
    const captured = hasFreshReplySnapshot()
      ? pendingReplySnapshot?.target
      : null;
    const fallback = toArticleRecord(fallbackArticle);
    const target = captured || fallback;
    if (!target) return null;
    return (
      records.find(
        (record) =>
          target.statusId && record.statusId === target.statusId,
      ) ||
      records.find(
        (record) => target.text && record.text === target.text,
      ) ||
      target
    );
  };

  // 从原帖切到目标帖（含中间楼层）。详情页原帖在列表顶部、目标在下方时必须用 targetIndex 作终点。
  const buildStatusConversationChain = (records, target, original = null) => {
    if (!records.length) return [];
    const urlStatusId = getUrlStatusId();
    const originalIndex = original
      ? records.findIndex(
          (record) =>
            (original.statusId && record.statusId === original.statusId) ||
            (original.text && record.text === original.text) ||
            record === original,
        )
      : urlStatusId
        ? records.findIndex((record) => record.statusId === urlStatusId)
        : 0;
    if (originalIndex < 0) return [];

    const targetIndex = target?.statusId
      ? records.findIndex((record) => record.statusId === target.statusId)
      : target?.text
        ? records.findIndex((record) => record.text === target.text)
        : -1;
    const urlIndex = urlStatusId
      ? records.findIndex((record) => record.statusId === urlStatusId)
      : -1;

    let endIndex = originalIndex;
    if (targetIndex >= originalIndex) {
      endIndex = targetIndex;
    } else if (urlIndex >= originalIndex) {
      endIndex = urlIndex;
    }

    const chain = records.slice(originalIndex, endIndex + 1);
    if (
      target &&
      !chain.some(
        (record) =>
          (target.statusId && record.statusId === target.statusId) ||
          (target.text && record.text === target.text),
      )
    ) {
      chain.push(target);
    }
    return chain;
  };

  const isModalComposer = (context) =>
    Boolean(
      context?.matches?.('[aria-modal="true"][role="dialog"]') ||
        context?.closest?.('[aria-modal="true"][role="dialog"]'),
    );

  // 从编辑器之前最靠近的“@账号链”按钮中读取关系，不依赖本地化提示文字。
  const getReplyChainHandles = (context) => {
    const editor = getEditor(context);
    if (!editor) return [];
    const scope = isModalComposer(context)
      ? context
      : getConversationScope();
    const candidates = Array.from(scope.querySelectorAll('button'))
      .filter((button) => {
        const relation = button.compareDocumentPosition(editor);
        return Boolean(relation & Node.DOCUMENT_POSITION_FOLLOWING);
      })
      .map((button) => {
        const handles = Array.from(
          String(button.textContent || '').matchAll(
            /@([A-Za-z0-9_]{1,15})/g,
          ),
          (match) => match[1],
        );
        return { button, handles };
      })
      .filter((item) => item.handles.length);
    const selected = candidates[candidates.length - 1];
    if (!selected) return [];
    const seen = new Set();
    return selected.handles.filter((handle) => {
      const normalized = normalizeUsername(handle);
      if (!normalized || seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    });
  };

  const findRecordByUsername = (records, username, preferredArticle = null) => {
    const normalized = normalizeUsername(username);
    if (!normalized) return null;
    if (preferredArticle) {
      const preferred = toArticleRecord(preferredArticle);
      if (preferred?.username === normalized) return preferred;
    }
    const matches = records.filter((record) => record.username === normalized);
    return (
      matches.find((record) => record.statusId && record.article) ||
      matches.find((record) => record.statusId) ||
      matches[0] ||
      null
    );
  };

  const findBackgroundRecordByUsername = (records, username) => {
    const matched = findRecordByUsername(records, username);
    if (matched) return matched;
    const normalized = normalizeUsername(username);
    if (!normalized) return null;
    const article = Array.from(
      getConversationScope().querySelectorAll('a[href^="/"]'),
    )
      .filter(
        (link) =>
          !link.closest('[aria-modal="true"][role="dialog"]') &&
          normalizeUsername(
            String(link.getAttribute('href') || '').split('/')[1],
          ) === normalized,
      )
      .map((link) => link.closest('article[data-testid="tweet"]'))
      .find(
        (item) =>
          item &&
          !item.closest('[aria-modal="true"][role="dialog"]') &&
          item.querySelector('[data-testid="tweetText"]'),
      );
    return toArticleRecord(article, username);
  };

  const getCurrentUsername = () => {
    const account = document.querySelector(
      '[data-testid="SideNav_AccountSwitcher_Button"]',
    );
    const handles = String(account?.textContent || '').match(
      /@([A-Za-z0-9_]{1,15})/g,
    );
    return normalizeUsername(handles?.[handles.length - 1]);
  };

  const toThreadEntries = (records, original) =>
    records.map((record, index) => ({
      id: String(index + 1),
      text: record.text,
      isOp: record.username === original.username,
      depth: index,
      replyTo: index === 0 ? '' : String(index),
    }));

  const buildInlineDetailReplyContext = (
    fallbackArticle,
    pinnedOriginal = null,
  ) => {
    const records = collectConversationRecords();
    const original =
      pinnedOriginal ||
      pendingReplySnapshot?.original ||
      resolvePreferredOriginalRecord(records) ||
      getDetailOriginalRecord(getDetailReplyContext()) ||
      records[0];
    if (!original?.text) throw new Error('未获取到原帖内容');
    const target =
      getReplyTargetRecord(records, fallbackArticle) ||
      (fallbackArticle && toArticleRecord(fallbackArticle)) ||
      records.find((record) => record.statusId === getUrlStatusId()) ||
      original;
    let chain = buildStatusConversationChain(records, target, original);
    if (!chain.length) {
      chain = [original];
      if (
        target &&
        !(
          (target.statusId && target.statusId === original.statusId) ||
          target.text === original.text
        )
      ) {
        // 兜底：按列表顺序补上原帖与目标之间的中间楼层
        const originalIndex = records.findIndex(
          (record) =>
            (original.statusId && record.statusId === original.statusId) ||
            record.text === original.text,
        );
        const targetIndex = records.findIndex(
          (record) =>
            (target.statusId && record.statusId === target.statusId) ||
            record.text === target.text,
        );
        if (originalIndex >= 0 && targetIndex > originalIndex) {
          chain = records.slice(originalIndex, targetIndex + 1);
        } else {
          chain.push(target);
        }
      }
    }
    const thread = toThreadEntries(chain.slice(1), original);
    return {
      replyType: thread.length ? 'comment' : 'content',
      myRole:
        getCurrentUsername() === original.username ? 'op' : 'commenter',
      content: {
        text: original.text,
        author: original.author,
      },
      thread,
      ...(thread.length
        ? { targetCommentId: thread[thread.length - 1].id }
        : {}),
    };
  };

  /**
   * 弹窗 / 详情页统一解析原帖：
   * - 详情页（含弹窗）：与嵌入模块一致，content 永远用页面原帖（URL status / 快照）
   * - 避免 “Replying to @A @B and n others” 只露出部分 @，误把中间帖当原帖
   */
  const resolvePreferredOriginalRecord = (records) => {
    if (hasFreshReplySnapshot() && pendingReplySnapshot?.original?.text) {
      return pendingReplySnapshot.original;
    }
    const urlStatusId = getUrlStatusId();
    if (urlStatusId) {
      const fromRecords = records.find(
        (record) => record.statusId === urlStatusId,
      );
      if (fromRecords?.text) return fromRecords;
      const liveArticle = Array.from(
        getConversationScope().querySelectorAll(
          'article[data-testid="tweet"]',
        ),
      ).find(
        (article) =>
          !article.closest('[aria-modal="true"][role="dialog"]') &&
          getTweetStatusId(article) === urlStatusId,
      );
      const fromLive = toArticleRecord(liveArticle);
      if (fromLive?.text) return fromLive;
    }
    if (
      ctx.getXPostFeedPageKind?.() === 'detail' ||
      /\/status\/\d+/i.test(window.location.pathname || '')
    ) {
      return (
        getDetailOriginalRecord(getDetailReplyContext()) ||
        records[0] ||
        null
      );
    }
    return null;
  };

  const isReplyChainTruncated = (context) => {
    const editor = getEditor(context);
    if (!editor) return false;
    const scope = isModalComposer(context) ? context : getConversationScope();
    const candidates = Array.from(scope.querySelectorAll('button')).filter(
      (button) => {
        const relation = button.compareDocumentPosition(editor);
        if (!(relation & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
        return /@([A-Za-z0-9_]{1,15})/.test(
          String(button.textContent || ''),
        );
      },
    );
    const selected = candidates[candidates.length - 1];
    if (!selected) return false;
    const text = String(selected.textContent || '');
    // “and 2 others / 及其他 n 人”等截断提示：可见 @ 不是完整回复链
    return (
      /\band\s+\d+\s+/i.test(text) ||
      /\d+\s+others?\b/i.test(text) ||
      /及其他\s*\d+/.test(text) ||
      /等\s*\d+\s*人/.test(text)
    );
  };

  /**
   * 弹窗：优先 URL/快照原帖；完整 @ 链时才用“最后一个 @ = 原帖作者”兜底。
   * 详情页嵌入评论框：原帖永远是页面最前面那条帖子。
   */
  const buildAgentReplyContext = (context, fallbackArticle) => {
    const isDetailPage =
      ctx.getXPostFeedPageKind?.() === 'detail' ||
      /\/status\/\d+/i.test(
        window.location.pathname || lastDetailPageUrl || '',
      );
    // 详情页弹窗与嵌入模块走同一套原帖解析，避免 and n others 抓错 content
    if (isDetailPage) {
      return buildInlineDetailReplyContext(
        fallbackArticle,
        resolvePreferredOriginalRecord(collectConversationRecords()),
      );
    }

    const handles = getReplyChainHandles(context);
    const records = collectConversationRecords();
    const fallbackRecord =
      getReplyTargetRecord(records, fallbackArticle) ||
      toArticleRecord(fallbackArticle, handles[0]);
    if (!fallbackRecord) throw new Error('未获取到回复目标内容');

    const preferredOriginal = resolvePreferredOriginalRecord(records);
    const chainTruncated = isReplyChainTruncated(context);

    if (handles.length <= 1 && !preferredOriginal) {
      return {
        replyType: 'content',
        myRole:
          getCurrentUsername() === fallbackRecord.username
            ? 'op'
            : 'commenter',
        content: {
          text: fallbackRecord.text,
          author: fallbackRecord.author,
        },
        thread: [],
      };
    }

    let original = preferredOriginal;
    // 仅当 @ 链完整展示时，才用最后一个 handle 推断原帖作者
    if (!original && handles.length > 1 && !chainTruncated) {
      original = findBackgroundRecordByUsername(
        records,
        handles[handles.length - 1],
      );
    }
    if (!original?.text) {
      if (preferredOriginal?.text) {
        original = preferredOriginal;
      } else if (handles.length <= 1) {
        return {
          replyType: 'content',
          myRole:
            getCurrentUsername() === fallbackRecord.username
              ? 'op'
              : 'commenter',
          content: {
            text: fallbackRecord.text,
            author: fallbackRecord.author,
          },
          thread: [],
        };
      } else {
        throw new Error(
          chainTruncated
            ? '回复链已折叠（and n others），未能定位原帖内容'
            : `未从背景页面获取原帖内容 @${handles[handles.length - 1]}`,
        );
      }
    }
    if (!original.username && handles.length > 1 && !chainTruncated) {
      const originalHandle = handles[handles.length - 1];
      if (
        normalizeUsername(original.author?.username) ===
          normalizeUsername(originalHandle) ||
        !preferredOriginal
      ) {
        original.username = normalizeUsername(originalHandle);
        original.author = {
          ...original.author,
          username: `@${originalHandle}`,
        };
      }
    }

    let chain = buildStatusConversationChain(
      records,
      fallbackRecord,
      original,
    );
    if (!chain.length) {
      chain = [original];
      handles
        .slice(0, chainTruncated ? handles.length : -1)
        .reverse()
        .forEach((handle) => {
          const record = findRecordByUsername(
            records,
            handle,
            handle === handles[0] ? fallbackArticle : null,
          );
          if (
            record &&
            !chain.some(
              (item) =>
                (record.statusId && item.statusId === record.statusId) ||
                item.text === record.text,
            )
          ) {
            chain.push(record);
          }
        });
      if (
        !chain.some(
          (item) =>
            (fallbackRecord.statusId &&
              item.statusId === fallbackRecord.statusId) ||
            item.text === fallbackRecord.text,
        )
      ) {
        chain.push(fallbackRecord);
      }
    }
    const thread = toThreadEntries(chain.slice(1), original);

    return {
      replyType: thread.length ? 'comment' : 'content',
      myRole:
        getCurrentUsername() === original.username ? 'op' : 'commenter',
      content: {
        text: original.text,
        author: original.author,
      },
      thread,
      ...(thread.length
        ? { targetCommentId: thread[thread.length - 1].id }
        : {}),
    };
  };

  const waitForExpandedText = () =>
    new Promise((resolve) => window.setTimeout(resolve, 500));

  const expandSourceTweet = async (dialog) => {
    const article = dialog?.matches?.('article[data-testid="tweet"]')
      ? dialog
      : getSourceArticle(dialog);
    const showMore = article?.querySelector?.(
      '[data-testid="tweet-text-show-more-link"]',
    );
    if (!showMore || showMore.disabled) return;
    showMore.click();
    await waitForExpandedText();
  };

  const getEditor = (dialog) =>
    dialog?.querySelector?.(
      '[data-testid="tweetTextarea_0"][contenteditable="true"]',
    ) || null;

  const expandReplyChainTweets = async (context) => {
    const records = collectConversationRecords();
    const target = getReplyTargetRecord(records, getSourceArticle(context));
    const statusChain = buildStatusConversationChain(records, target);
    const handles = getReplyChainHandles(context);
    const articles = statusChain.length
      ? statusChain.map((record) => record.article)
      : handles.map(
          (handle) => findRecordByUsername(records, handle)?.article,
        );
    const buttons = articles
      .filter((article) => article?.isConnected)
      .map((article) =>
        article.querySelector('[data-testid="tweet-text-show-more-link"]'),
      )
      .filter((button) => button && !button.disabled);
    if (!buttons.length) return;
    buttons.forEach((button) => button.click());
    await waitForExpandedText();
  };

  const setCaretToEnd = (editor) => {
    const selection = window.getSelection?.();
    if (!selection || !editor) return;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  };

  const wait = (ms) =>
    new Promise((resolve) => window.setTimeout(resolve, ms));

  const getComposerInput = (context) =>
    context?.querySelector?.('[data-testid="tweetTextarea_0"]') ||
    document.querySelector(
      '[data-testid="primaryColumn"] [data-testid="tweetTextarea_0"]',
    ) ||
    null;

  const activateDetailReplyComposer = async (context) => {
    if (!context || isModalComposer(context)) {
      return context;
    }
    const clickComposerInput = () => {
      const scope = getDetailReplyContext() || context;
      const input = getEditor(scope) || getComposerInput(scope);
      if (!input) return;
      input.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          view: window,
        }),
      );
      input.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          view: window,
        }),
      );
      input.click();
      input.focus();
    };
    clickComposerInput();
    let latestContext = getDetailReplyContext() || context;
    for (let attempt = 0; attempt < 25; attempt += 1) {
      await wait(80);
      latestContext = getDetailReplyContext() || latestContext;
      const editor = getEditor(latestContext);
      if (editor && latestContext) {
        return latestContext;
      }
      if (attempt === 4 || attempt === 12) clickComposerInput();
    }
    return getDetailReplyContext() || latestContext;
  };

  const dispatchDraftInputEvents = (editor, content) => {
    try {
      editor.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          cancelable: false,
          inputType: 'insertText',
          data: content,
        }),
      );
    } catch (_) {
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
    editor.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const selectAllEditorContent = (editor) => {
    const selection = window.getSelection?.();
    if (!selection || !editor) return;
    const range = document.createRange();
    range.selectNodeContents(editor);
    selection.removeAllRanges();
    selection.addRange(range);
  };

  const dispatchDraftPaste = (editor, content) => {
    try {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', content);
      const event = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData,
      });
      if (!event.clipboardData) {
        Object.defineProperty(event, 'clipboardData', {
          configurable: true,
          value: clipboardData,
        });
      }
      editor.dispatchEvent(event);
      return true;
    } catch (_) {
      return false;
    }
  };

  const replaceDraftText = async (dialog, text) => {
    const editor = getEditor(dialog);
    const content = String(text || '').trim();
    if (!editor || !content) return false;

    editor.focus();
    await wait(80);
    selectAllEditorContent(editor);
    try {
      document.execCommand('delete', false, null);
    } catch (_) {}
    await wait(60);

    editor.focus();
    const pasted = dispatchDraftPaste(editor, content);
    await wait(180);

    let currentText = String(editor.innerText || editor.textContent || '')
      .replace(/\u200b/g, '')
      .trim();
    if (!pasted || currentText !== content) {
      // ClipboardEvent 不可用时再退回浏览器原生编辑命令，仍不直接改 DOM。
      editor.focus();
      selectAllEditorContent(editor);
      try {
        document.execCommand('delete', false, null);
        await wait(40);
        document.execCommand('insertText', false, content);
      } catch (_) {}
      dispatchDraftInputEvents(editor, content);
      await wait(150);
    }

    setCaretToEnd(editor);
    editor.focus();
    await wait(80);
    currentText = String(editor.innerText || editor.textContent || '')
      .replace(/\u200b/g, '')
      .trim();
    if (currentText === content) {
      dialog.setAttribute(DRAFT_FILLED_ATTR, '1');
    }
    const replyButton = getSubmitButton(dialog);
    const replyEnabled =
      replyButton &&
      !replyButton.disabled &&
      replyButton.getAttribute('aria-disabled') !== 'true';
    return currentText === content && replyEnabled;
  };

  const renderResult = (dialog, text, { error = false } = {}) => {
    if (!dialog) return;
    const toolbar = dialog.querySelector('[data-testid="toolBar"]');
    const submitButton = getSubmitButton(dialog);
    const editorLabel = getEditor(dialog)?.closest(
      '[data-testid="tweetTextarea_0_label"]',
    );
    const anchor = toolbar || editorLabel || submitButton?.parentElement;
    if (!anchor) return;
    let result = dialog.querySelector(`[${RESULT_ATTR}="1"]`);
    if (!result) {
      result = document.createElement('div');
      result.setAttribute(RESULT_ATTR, '1');
      anchor.insertAdjacentElement(
        toolbar ? 'beforebegin' : 'afterend',
        result,
      );
    }
    result.toggleAttribute('data-error', error);
    if (error) result.setAttribute('data-error', '1');
    else result.removeAttribute('data-error');
    result.textContent = text;
  };

  const requestAiReply = (payload) =>
    ctx.invokeWithPlatform('controller.aiPostReplyCtr.generate', payload);

  const getSourceTextKey = (article) => {
    const source = getSourceText(article);
    let hash = 2166136261;
    for (let index = 0; index < source.length; index += 1) {
      hash ^= source.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return `${source.length}:${hash >>> 0}`;
  };

  // 从 X_7_Post.js 的精确缓存读取；未命中时由其翻译后返回结果。
  const renderSourcePostTranslation = async (dialog) => {
    const article = getSourceArticle(dialog);
    if (
      !article ||
      sourceTranslationPending.has(article) ||
      typeof ctx.getOrTranslateXTweetArticle !== 'function'
    ) {
      return;
    }
    const sourceKey = getSourceTextKey(article);
    if (article.querySelector('[data-chat365-x-post-trans-block="1"]')) return;
    const existing = article.querySelector(`[${SOURCE_TRANS_ATTR}="1"]`);
    if (existing?.getAttribute('data-source-key') === sourceKey) return;
    existing?.remove();

    sourceTranslationPending.add(article);
    try {
      const result = await ctx.getOrTranslateXTweetArticle(article);
      if (result?.pending) {
        window.setTimeout(() => renderSourcePostTranslation(dialog), 250);
        return;
      }
      const translated = String(result?.translated || '').trim();
      if (!result?.success || !translated || !document.contains(article)) {
        return;
      }
      // 等待翻译期间普通帖子流程可能已经插入译文，避免并发产生两份。
      if (article.querySelector('[data-chat365-x-post-trans-block="1"]')) {
        return;
      }
      const textNode = article.querySelector('[data-testid="tweetText"]');
      if (!textNode?.parentElement) return;
      const block = document.createElement('div');
      block.setAttribute(SOURCE_TRANS_ATTR, '1');
      block.setAttribute('data-source-key', sourceKey);
      block.setAttribute(
        'data-provider',
        String(result.provider || '').toLowerCase().includes('google')
          ? 'google'
          : 'microsoft',
      );
      block.textContent = translated;
      textNode.parentElement.insertAdjacentElement('afterend', block);
    } catch (error) {
      console.error(
        '[X_7_PostReply] render source post translation failed:',
        error,
      );
    } finally {
      sourceTranslationPending.delete(article);
    }
  };

  const setAiButtonsBusy = (busy) => {
    window._state_x_.postAiReplyRunning = busy;
    document.querySelectorAll(`[${BUTTON_ATTR}="1"]`).forEach((btn) => {
      btn.disabled = busy;
      btn.textContent = busy ? 'AI..' : 'AI';
    });
  };

  const generateReply = async (dialog, button) => {
    if (window._state_x_?.postAiReplyRunning) return;
    setAiButtonsBusy(true);
    try {
      const startedModal = Boolean(getReplyDialog());
      let currentDialog = getReplyDialog() || getDetailReplyContext();
      const liveRecords = collectLiveConversationRecords();

      // 弹窗与嵌入模块共用同一套原帖：快照 / URL status / 详情页首帖
      let pinnedOriginal =
        (hasFreshReplySnapshot() && pendingReplySnapshot?.original?.text
          ? pendingReplySnapshot.original
          : null) ||
        getDetailOriginalRecord(getDetailReplyContext()) ||
        resolvePreferredOriginalRecord(liveRecords) ||
        liveRecords[0] ||
        null;

      // 回复目标：优先点击 Reply 时缓存的评论，其次弹窗内展示的帖子
      let targetArticle =
        (hasFreshReplySnapshot() &&
          pendingReplySnapshot?.target?.article &&
          document.contains(pendingReplySnapshot.target.article)
          ? pendingReplySnapshot.target.article
          : null) ||
        getSourceArticle(currentDialog);

      if (currentDialog) {
        captureConversationSnapshot(
          targetArticle,
          pinnedOriginal?.article || null,
        );
        if (pendingReplySnapshot?.original?.text) {
          pinnedOriginal = pendingReplySnapshot.original;
        }
        if (pendingReplySnapshot?.target?.article) {
          targetArticle = pendingReplySnapshot.target.article;
        }
      }

      currentDialog = await activateDetailReplyComposer(currentDialog);
      await expandReplyChainTweets(currentDialog);
      await expandSourceTweet(pinnedOriginal?.article || currentDialog);
      if (targetArticle?.isConnected) {
        await expandSourceTweet(targetArticle);
      }
      if (pinnedOriginal?.article?.isConnected) {
        const refreshed = toArticleRecord(
          pinnedOriginal.article,
          pinnedOriginal.username,
        );
        if (refreshed?.text) pinnedOriginal = refreshed;
      }
      currentDialog = startedModal
        ? getReplyDialog() || currentDialog
        : getDetailReplyContext() || currentDialog;
      if (!currentDialog) {
        throw new Error('未获取到帖子内容');
      }

      targetArticle =
        (hasFreshReplySnapshot() &&
          pendingReplySnapshot?.target?.article &&
          document.contains(pendingReplySnapshot.target.article)
          ? pendingReplySnapshot.target.article
          : null) ||
        getSourceArticle(currentDialog) ||
        targetArticle;

      // 弹窗 / 嵌入统一走详情页组装逻辑，保证 content=原帖、thread=原帖→目标完整链
      const replyContext = pinnedOriginal
        ? buildInlineDetailReplyContext(targetArticle, pinnedOriginal)
        : buildAgentReplyContext(currentDialog, targetArticle);
      if (!String(replyContext?.content?.text || '').trim()) {
        throw new Error('未获取到原帖内容');
      }

      const response = await requestAiReply({
        appId: 'x',
        link: hasFreshReplySnapshot()
          ? pendingReplySnapshot.url
          : lastDetailPageUrl || window.location.href,
        replyType: replyContext.replyType,
        myRole: replyContext.myRole,
        content: replyContext.content,
        thread: replyContext.thread,
        targetCommentId: replyContext.targetCommentId,
        output: {
          n: 1,
          language: 'en',//getSourceLanguage(article),
          allowEmoji: 'auto',
          withTranslation: true,
        },
      });
      if (!response?.success) {
        throw new Error(response?.msg || 'AI 评论生成失败');
      }
      if (response.data?.shouldComment === false) {
        throw new Error('当前内容不建议评论');
      }
      const candidate = Array.isArray(response.data?.candidates)
        ? response.data.candidates[0]
        : null;
      const replyText = String(candidate?.text || '').trim();
      const translatedText = String(candidate?.textZh || '').trim();
      if (!replyText) throw new Error('AI 未返回评论内容');

      const applied = await replaceDraftText(currentDialog, replyText);
      if (!applied) throw new Error('评论内容写入失败，请重试');

      const postKey = getPostKey(targetArticle || getSourceArticle(currentDialog));
      if (postKey) resultByPostKey.set(postKey, translatedText);
      renderResult(
        currentDialog,
        translatedText ? `译文：${translatedText}` : '译文：',
      );
    } catch (error) {
      renderResult(dialog, `AI 生成失败：${error?.message || '未知错误'}`, {
        error: true,
      });
    } finally {
      setAiButtonsBusy(false);
    }
  };

  const renderReplyContextUi = (dialog) => {
    if (!dialog) return;
    // 详情页主帖由 X_7_Post.js 正常翻译；专用译文只用于回复模态弹窗。
    if (dialog.matches?.('[aria-modal="true"][role="dialog"]')) {
      renderSourcePostTranslation(dialog).catch(() => {});
    }
    const replyButton = getSubmitButton(dialog);
    if (!replyButton) return;

    let button = dialog.querySelector(`[${BUTTON_ATTR}="1"]`);
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.setAttribute(BUTTON_ATTR, '1');
      button.textContent = window._state_x_?.postAiReplyRunning ? 'AI..' : 'AI';
      button.disabled = Boolean(window._state_x_?.postAiReplyRunning);
      const startReply = (event) => {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        const liveDialog =
          getReplyDialog() || getDetailReplyContext() || dialog;
        generateReply(liveDialog, button).catch(() => {});
      };
      button.addEventListener('pointerdown', startReply, true);
      button.addEventListener('mousedown', startReply, true);
      button.addEventListener('click', startReply, true);
      const buttonHost = replyButton.parentElement;
      buttonHost?.setAttribute(BUTTON_HOST_ATTR, '1');
      replyButton.insertAdjacentElement('beforebegin', button);
    } else {
      replyButton.parentElement?.setAttribute(BUTTON_HOST_ATTR, '1');
    }

    const article = getSourceArticle(dialog);
    const savedTranslation = resultByPostKey.get(getPostKey(article));
    if (
      savedTranslation &&
      !dialog.querySelector(`[${RESULT_ATTR}="1"]`)
    ) {
      renderResult(dialog, `译文：${savedTranslation}`);
    }
  };

  const isDetailStatusPage = () =>
    /\/status\/\d+/i.test(window.location.pathname || '');

  const getDetailObserveRoot = () =>
    document.querySelector('[data-testid="primaryColumn"]') || null;

  const disconnectUiObserver = () => {
    const observer = window._state_x_?.postAiReplyObserver;
    if (observer) {
      try {
        observer.disconnect();
      } catch (_) {}
    }
    observedDialog = null;
    observedDetailRoot = null;
  };

  // 只观察回复弹窗 / 详情主列，避免时间线滚动触发整页重绘。
  const bindUiObservers = (dialog, detailContext) => {
    if (!window._state_x_) return;
    let observer = window._state_x_.postAiReplyObserver;
    if (!observer) {
      observer = new MutationObserver(scheduleRender);
      window._state_x_.postAiReplyObserver = observer;
    }

    const nextDialog =
      dialog && document.contains(dialog) ? dialog : null;
    const nextDetailRoot = (() => {
      if (detailContext && document.contains(detailContext)) {
        return (
          detailContext.closest?.('[data-testid="primaryColumn"]') ||
          detailContext
        );
      }
      if (isDetailStatusPage()) {
        const root = getDetailObserveRoot();
        return root && document.contains(root) ? root : null;
      }
      return null;
    })();

    if (
      observedDialog === nextDialog &&
      observedDetailRoot === nextDetailRoot
    ) {
      return;
    }

    try {
      observer.disconnect();
    } catch (_) {}
    observedDialog = null;
    observedDetailRoot = null;

    if (nextDialog) {
      observer.observe(nextDialog, { childList: true, subtree: true });
      observedDialog = nextDialog;
    }
    if (nextDetailRoot && nextDetailRoot !== nextDialog) {
      observer.observe(nextDetailRoot, { childList: true, subtree: true });
      observedDetailRoot = nextDetailRoot;
    }
  };

  const renderPostReplyUi = () => {
    if (isDetailStatusPage()) {
      lastDetailPageUrl = window.location.href;
    }
    ensureStyle();
    const dialog = getReplyDialog();
    if (dialog) renderReplyContextUi(dialog);
    const detailContext = getDetailReplyContext();
    if (detailContext && detailContext !== dialog) {
      renderReplyContextUi(detailContext);
    }
    bindUiObservers(dialog, detailContext);
  };

  const scheduleRender = () => {
    window.clearTimeout(renderTimer);
    renderTimer = window.setTimeout(renderPostReplyUi, 160);
  };

  // 无弹窗且非详情页时断开 observer；有目标后再挂载。
  const ensureUiWatcher = () => {
    if (uiWatchTimer) return;
    uiWatchTimer = window.setInterval(() => {
      const dialog = getReplyDialog();
      const onDetail = isDetailStatusPage();
      if (dialog || onDetail) {
        const detailRoot = onDetail ? getDetailObserveRoot() : null;
        if (
          observedDialog !== dialog ||
          (onDetail && observedDetailRoot !== detailRoot) ||
          (dialog && !dialog.querySelector(`[${BUTTON_ATTR}="1"]`))
        ) {
          scheduleRender();
        }
        return;
      }
      if (observedDialog || observedDetailRoot) {
        disconnectUiObserver();
      }
    }, 800);
  };

  const captureReplyTarget = (event) => {
    const replyButton = event.target?.closest?.('[data-testid="reply"]');
    const article = replyButton?.closest?.('article[data-testid="tweet"]');
    if (!article || article.closest('[aria-modal="true"][role="dialog"]')) {
      return;
    }
    // 详情页一并记下原帖，弹窗出现 and n others 时仍能还原 content
    const originalArticle =
      getDetailSourceArticle() ||
      (() => {
        const urlStatusId = getUrlStatusId();
        if (!urlStatusId) return null;
        return (
          Array.from(
            getConversationScope().querySelectorAll(
              'article[data-testid="tweet"]',
            ),
          ).find(
            (item) =>
              !item.closest('[aria-modal="true"][role="dialog"]') &&
              getTweetStatusId(item) === urlStatusId,
          ) || null
        );
      })();
    captureConversationSnapshot(article, originalArticle);
    // 点击 Reply 后弹窗即将出现：短延迟挂载，替代整页 observer。
    scheduleRender();
    window.setTimeout(scheduleRender, 120);
    window.setTimeout(scheduleRender, 400);
  };

  const setupPostReplyUi = () => {
    renderPostReplyUi();
    if (!window._state_x_?.postAiReplyTargetCapture) {
      document.addEventListener('click', captureReplyTarget, true);
      window._state_x_.postAiReplyTargetCapture = true;
    }
    ensureUiWatcher();
  };

  ctx.setupPostReplyUi = setupPostReplyUi;
  ctx.renderXPostReplyUi = renderPostReplyUi;
  ctx.generateXPostAiReply = () => {
    const dialog = getReplyDialog() || getDetailReplyContext();
    const button = dialog?.querySelector?.(`[${BUTTON_ATTR}="1"]`);
    return generateReply(dialog, button);
  };
})();
