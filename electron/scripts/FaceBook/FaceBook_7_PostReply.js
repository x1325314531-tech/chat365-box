/**
 * Facebook 帖子评论弹窗：AI 生成评论，仅填入草稿，不自动发送。
 * - 底部原帖评论框：content=原帖，无 thread / targetCommentId
 * - 评论 Reply 输入框：content=原帖，带 thread / targetCommentId
 */
(() => {
  const ctx = window.__chat365_fb_ctx; 
  if (!ctx?.ipc) return;
  if (window._state_fb_?.postAiReplyBound) return;
  (window._state_fb_ = window._state_fb_ || {}).postAiReplyBound = true;

  const STYLE_ID = '__chat365_fb_post_ai_reply_style__';
  const BUTTON_ATTR = 'data-chat365-fb-ai-reply-button';
  const BUTTON_HOST_ATTR = 'data-chat365-fb-ai-reply-button-host';
  const RESULT_ATTR = 'data-chat365-fb-ai-reply-translation';
  const RESULT_KEY_ATTR = 'data-chat365-fb-ai-reply-key';
  const COMPOSER_MARK_ATTR = 'data-chat365-fb-ai-composer';
  const COMPOSER_ROW_ATTR = 'data-chat365-fb-ai-composer-row';
  const COMPOSER_OUTER_ATTR = 'data-chat365-fb-ai-composer-outer';
  const resultByComposerKey = new Map();
  let pendingReplyTarget = null;
  let renderTimer = 0;
  let styleReady = false;
  let observedDialog = null;
  let dialogWatchTimer = 0;
  let dialogDisconnectTimer = 0;
  let composerKeySeq = 0;
  const COMPOSER_EDITOR_SELECTORS = [
    '[role="textbox"][contenteditable="true"][data-lexical-editor="true"]',
    '[contenteditable="true"][data-lexical-editor="true"]',
    '[role="textbox"][contenteditable="true"]',
  ];

  const wait = (ms) =>
    new Promise((resolve) => window.setTimeout(resolve, ms));

  const ensureStyle = () => {
    if (styleReady && document.getElementById(STYLE_ID)) return;
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = `
      [${BUTTON_ATTR}="1"] {
        appearance: none;
        border: 0;
        border-radius: 9999px;
        min-height: 28px;
        height: 28px;
        min-width: 40px;
        width: 40px !important;
        max-width: 40px !important;
        padding: 0 !important;
        margin: 0 !important;
        background: #1877f2;
        color: #fff;
        cursor: pointer;
        font-size: 12px;
        font-weight: 700;
        line-height: 28px;
        text-align: center;
        white-space: nowrap;
        position: relative;
        z-index: 30;
        pointer-events: auto;
        flex: 0 0 40px !important;
        box-sizing: border-box;
      }
      [${BUTTON_ATTR}="1"]:hover {
        background: #166fe5;
      }
      [${BUTTON_ATTR}="1"]:disabled {
        cursor: default;
        opacity: 0.55;
      }
      [${BUTTON_HOST_ATTR}="1"] {
        display: inline-flex !important;
        position: absolute !important;
        right: 8px !important;
        top: 50% !important;
        transform: translateY(-50%);
        z-index: 40;
        width: 40px !important;
        min-width: 40px !important;
        max-width: 40px !important;
        height: 28px !important;
        margin: 0 !important;
        align-items: center !important;
        justify-content: center !important;
        box-sizing: border-box;
        overflow: hidden;
        pointer-events: auto;
      }
      [${COMPOSER_ROW_ATTR}="1"] {
        position: relative !important;
        display: flex !important;
        flex-direction: row !important;
        flex-wrap: nowrap !important;
        align-items: center !important;
        align-self: flex-start !important;
        width: 100%;
        min-width: 0;
        height: auto !important;
        max-height: none;
        padding-right: 52px !important;
        box-sizing: border-box;
      }
      [${COMPOSER_ROW_ATTR}="1"] > form,
      [${COMPOSER_ROW_ATTR}="1"] > [data-chat365-fb-ai-input-box="1"] {
        flex: 1 1 auto !important;
        min-width: 0 !important;
        width: 100% !important;
        max-width: 100% !important;
      }
      [${COMPOSER_OUTER_ATTR}="1"] {
        align-items: flex-start !important;
      }
      /* 误插在头像旁时先藏起，等 JS 挪到整块下方 */
      [${COMPOSER_OUTER_ATTR}="1"] > [${RESULT_ATTR}="1"] {
        display: none !important;
      }
      [${RESULT_ATTR}="1"] {
        display: block !important;
        position: relative !important;
        clear: both !important;
        float: none !important;
        flex: 0 0 auto !important;
        align-self: stretch !important;
        width: 100% !important;
        max-width: 100% !important;
        min-width: 0 !important;
        min-height: 0 !important;
        height: auto !important;
        max-height: 72px !important;
        box-sizing: border-box;
        margin: 4px 0 6px !important;
        padding: 4px 12px 4px 48px !important;
        color: #65676b;
        font-size: 12px;
        line-height: 16px;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        word-break: break-word;
        overflow-x: hidden;
        overflow-y: auto !important;
      }
      [${RESULT_ATTR}="1"][data-error="1"] {
        color: #e41e3f;
      }
    `;
    styleReady = true;
  };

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

  const isVisibleNode = (node) => {
    if (!node || !document.contains(node)) return false;
    try {
      const style = window.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      return node.getClientRects().length > 0;
    } catch (_) {
      return true;
    }
  };

  const isCommentPopupDialog = (dialog) => {
    if (!dialog) return false;
    if (dialog.querySelector('[role="article"] a[href*="comment_id="]')) {
      return true;
    }
    const hasComposer = Boolean(
      dialog.querySelector(
        '[role="textbox"][contenteditable="true"], [contenteditable="true"][data-lexical-editor="true"]',
      ) ||
        dialog.querySelector(
          '#focused-state-composer-submit, #unfocused-state-actions-list, [id*="state-actions-list"]',
        ),
    );
    if (!hasComposer) return false;
    if (
      dialog.querySelector(
        '[data-ad-rendering-role="story_message"], [data-ad-comet-preview="message"], [data-ad-rendering-role="description"]',
      )
    ) {
      return true;
    }
    const heading = dialog.querySelector(
      'h2 [dir="auto"], h2 span[dir="auto"], [role="heading"] [dir="auto"]',
    );
    const headingText = String(heading?.textContent || '').trim();
    const isPostHeading = /[''\u2019]s Post$|的帖子|的貼文|貼文$/i.test(headingText);
    const hasClose = Boolean(
      dialog.querySelector(
        '[aria-label="Close"], [aria-label="关闭"], [aria-label="關閉"]',
      ),
    );
    const hasProfile = Boolean(
      dialog.querySelector('[data-ad-rendering-role="profile_name"]'),
    );
    if (hasClose && (hasProfile || isPostHeading)) return true;
    if (hasProfile && isPostHeading) return true;
    return false;
  };

  // 与 FaceBook_7_Post.findCommentPopupRoot 一致：弹窗出现即可挂 observer，不必等 Lexical。
  const getCommentPopupRoot = () => {
    const shared = ctx.findCommentPopupRoot?.();
    if (shared && document.contains(shared)) return shared;
    const dialogs = Array.from(
      document.querySelectorAll(
        '[aria-modal="true"][role="dialog"], [role="dialog"][aria-modal="true"], [role="dialog"]',
      ),
    );
    const candidates = dialogs.filter(isCommentPopupDialog);
    if (!candidates.length) return null;
    const visible = candidates.filter(isVisibleNode);
    let pool = visible.length ? visible : candidates;
    const modalPool = pool.filter((d) => d.getAttribute('aria-modal') === 'true');
    if (modalPool.length) pool = modalPool;
    return (
      pool.sort((a, b) => {
        const za = Number.parseInt(window.getComputedStyle(a).zIndex, 10) || 0;
        const zb = Number.parseInt(window.getComputedStyle(b).zIndex, 10) || 0;
        return zb - za;
      })[0] || null
    );
  };

  const getCommentDialog = () => getCommentPopupRoot();

  const queryComposerEditors = (root) => {
    if (!root) return [];
    const seen = new Set();
    const editors = [];
    COMPOSER_EDITOR_SELECTORS.forEach((selector) => {
      root.querySelectorAll(selector).forEach((editor) => {
        if (!document.contains(editor) || seen.has(editor)) return;
        seen.add(editor);
        editors.push(editor);
      });
    });
    return editors;
  };

  const getComposerEditors = (dialog) => {
    const scoped = queryComposerEditors(dialog);
    if (scoped.length) return scoped;
    // 弹窗刚打开时 Lexical 可能挂在 dialog 外一层，再向父级找一次
    let node = dialog?.parentElement;
    for (let i = 0; i < 4 && node; i += 1) {
      const outer = queryComposerEditors(node);
      if (outer.length) return outer;
      node = node.parentElement;
    }
    return [];
  };

  const getLexicalEditors = (dialog) => getComposerEditors(dialog);

  const getComposerRoot = (editor) => {
    if (!editor) return null;
    const form = editor.closest('form');
    if (form) return form;
    let node = editor.parentElement;
    for (let i = 0; i < 10 && node; i += 1) {
      if (
        node.querySelector?.(
          '#focused-state-composer-submit, #focused-state-actions-list, #unfocused-state-actions-list, [id*="state-actions-list"]',
        )
      ) {
        return node;
      }
      node = node.parentElement;
    }
    return editor.parentElement;
  };

  // 灰色圆角输入框本体（头像右侧、AI 左侧），发送按钮仍在其内部。
  const getComposerInputBox = (editor) => getComposerRoot(editor);

  // 头像 + 输入框所在横排（AI 挂这里；可能是输入列本身，不一定含头像）。
  const getComposerRow = (editor) => {
    const inputBox = getComposerInputBox(editor);
    if (!inputBox) return null;
    let node = inputBox.parentElement;
    for (let i = 0; i < 6 && node; i += 1) {
      const children = Array.from(node.children || []);
      if (children.includes(inputBox) && children.length >= 2) {
        return node;
      }
      node = node.parentElement;
    }
    return inputBox.parentElement;
  };

  const childHasAvatarMedia = (child) => {
    if (!child?.querySelector) return false;
    return Boolean(
      child.querySelector(
        'img, image, svg[role="img"], [role="img"], a[href] img, a[href] image',
      ),
    );
  };

  // FB 回复结构常为 Outer[头像 | Mid(输入框)]。译文必须插在 Outer 后方，
  // 若插在 Mid 后方会变成 Outer 的第三列，和头像并排并把行撑高。
  const getComposerOuterRow = (editor) => {
    const inputBox = getComposerInputBox(editor);
    if (!inputBox) return getComposerRow(editor);
    let node = inputBox.parentElement;
    for (let i = 0; i < 12 && node; i += 1) {
      const children = Array.from(node.children || []);
      if (children.length >= 2 && node.contains(inputBox)) {
        const composerChild = children.find(
          (child) => child === inputBox || child.contains(inputBox),
        );
        const avatarChild = children.find(
          (child) => child !== composerChild && childHasAvatarMedia(child),
        );
        if (composerChild && avatarChild) {
          node.setAttribute?.(COMPOSER_OUTER_ATTR, '1');
          return node;
        }
      }
      node = node.parentElement;
    }
    const fallback = getComposerRow(editor);
    fallback?.setAttribute?.(COMPOSER_OUTER_ATTR, '1');
    return fallback;
  };

  const getComposerText = (editor) =>
    normalizePlainText(
      editor?.innerText ||
        editor?.textContent ||
        ctx.getFacebookComposerText?.(editor) ||
        '',
    );

  const isComposerEmpty = (editor) => !getComposerText(editor);

  const findComposerSubmitNear = (editor) => {
    const root = getComposerRoot(editor);
    const scoped =
      root?.querySelector?.('#focused-state-composer-submit [role="button"]') ||
      root?.querySelector?.('#focused-state-composer-submit');
    if (scoped) return scoped;
    const dialog = editor?.closest?.('[role="dialog"], [aria-modal="true"]');
    const submits = Array.from(
      dialog?.querySelectorAll?.('#focused-state-composer-submit') || [],
    );
    return (
      submits.find((node) => {
        const relation = editor.compareDocumentPosition(node);
        return Boolean(relation & Node.DOCUMENT_POSITION_FOLLOWING);
      }) || null
    );
  };

  const stripHiddenAndTrans = (clone) => {
    clone
      .querySelectorAll(
        '[data-chat365-fb-post-trans-block="1"], [data-chat365-fb-comment-trans-block="1"], [aria-hidden="true"], svg',
      )
      .forEach((node) => node.remove());
    clone.querySelectorAll('img[alt]').forEach((image) => {
      const alt = String(image.getAttribute('alt') || '').trim();
      image.replaceWith(alt ? document.createTextNode(alt) : '');
    });
  };

  const normalizePlainText = (value) =>
    String(value || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

  const getDialogPostTextNode = (dialog) => {
    const selectorList = [
      '[data-ad-rendering-role="story_message"]',
      '[data-ad-comet-preview="message"]',
      '[data-ad-rendering-role="description"]',
    ];
    for (const selector of selectorList) {
      const nodes = Array.from(
        dialog?.querySelectorAll?.(selector) || [],
      ).filter((node) => {
        try {
          const style = window.getComputedStyle(node);
          if (style.display === 'none' || style.visibility === 'hidden') return false;
          return node.getClientRects().length > 0;
        } catch (_) {
          return true;
        }
      });
      if (nodes[0]) return nodes[0];
    }
    return null;
  };

  const getOriginalPostText = (dialog) => {
    const node = getDialogPostTextNode(dialog);
    if (!node) return '';
    const clone = node.cloneNode(true);
    stripHiddenAndTrans(clone);
    clone.querySelectorAll('[role="button"], [role="link"], a').forEach((el) => {
      const text = String(el.textContent || '').trim();
      if (/^(See\s+(more|less)|展开|收起|查看更多)/i.test(text)) el.remove();
    });
    return normalizePlainText(clone.textContent);
  };

  const getOriginalPostAuthor = (dialog) => {
    const profile = dialog?.querySelector?.(
      '[data-ad-rendering-role="profile_name"] a[href*="facebook.com/"], [data-ad-rendering-role="profile_name"] a[href^="/"]',
    );
    const href = String(profile?.getAttribute('href') || '');
    const name = normalizePlainText(profile?.textContent || '');
    let username = '';
    try {
      const url = new URL(href, window.location.origin);
      const parts = url.pathname.split('/').filter(Boolean);
      username = parts[0] && !['profile.php', 'people'].includes(parts[0])
        ? parts[0]
        : url.searchParams.get('id') || '';
    } catch (_) {
      username = href.replace(/^https?:\/\/[^/]+/, '').split('/').filter(Boolean)[0] || '';
    }
    return {
      ...(name ? { name } : {}),
      ...(username ? { username: `@${username}` } : {}),
    };
  };

  const getCommentId = (article) => {
    const links = Array.from(article?.querySelectorAll?.('a[href*="comment_id="]') || []);
    for (const link of links) {
      const href = String(link.getAttribute('href') || '');
      const matched = href.match(/comment_id=([^&]+)/i);
      if (matched?.[1]) return decodeURIComponent(matched[1]);
    }
    return String(article?.getAttribute?.('data-commentid') || '').trim();
  };

  const getCommentText = (article) => {
    if (!article) return '';
    const langNode = article.querySelector(
      'span[dir="auto"][lang], div[dir="auto"][lang]',
    );
    const textNode =
      langNode?.querySelector?.('div[dir="auto"][style*="text-align"]') ||
      langNode?.querySelector?.('div[dir="auto"]') ||
      langNode ||
      article.querySelector('div[dir="auto"][style*="text-align"]') ||
      article.querySelector('div[dir="auto"]');
    if (!textNode) return '';
    const clone = textNode.cloneNode(true);
    stripHiddenAndTrans(clone);
    return normalizePlainText(clone.textContent);
  };

  // FB：顶层 "Comment by X …"；嵌套 "Reply by X to Y's comment …"
  const parseCommentAria = (article) => {
    const label = String(article?.getAttribute?.('aria-label') || '').trim();
    if (!label) return null;
    const reply = label.match(
      /^Reply by (.+?) to (.+?)(?:'s|’s) comment\b/i,
    );
    if (reply) {
      return {
        kind: 'reply',
        authorName: normalizePlainText(reply[1]),
        parentAuthorName: normalizePlainText(reply[2]),
      };
    }
    const comment = label.match(
      /^Comment by (.+?)(?:\s+(?:\d+|about|yesterday|just|a|an)\b|\s*$)/i,
    );
    if (comment) {
      return {
        kind: 'comment',
        authorName: normalizePlainText(comment[1]),
      };
    }
    return null;
  };

  const namesEqual = (a, b) => {
    const left = normalizePlainText(a).toLowerCase();
    const right = normalizePlainText(b).toLowerCase();
    return Boolean(left && right && left === right);
  };

  const getCommentAuthor = (article) => {
    const meta = parseCommentAria(article);
    const link = Array.from(
      article?.querySelectorAll?.('a[href*="comment_id="], a[role="link"][href^="/"]') || [],
    ).find((node) => {
      const href = String(node.getAttribute('href') || '');
      return (
        href.includes('comment_id=') ||
        (/^\/[^/?#]+\/?$/.test(href) && normalizePlainText(node.textContent))
      );
    });
    const name = normalizePlainText(
      meta?.authorName || link?.textContent || '',
    );
    const href = String(link?.getAttribute('href') || '');
    let username = '';
    try {
      const url = new URL(href, window.location.origin);
      username = url.pathname.split('/').filter(Boolean)[0] || '';
    } catch (_) {}
    return {
      ...(name ? { name } : {}),
      ...(username && username !== 'profile.php' ? { username: `@${username}` } : {}),
    };
  };

  const getDialogCommentArticles = (dialog) =>
    Array.from(dialog?.querySelectorAll?.('[role="article"]') || []).filter(
      (article) => {
        const label = String(article.getAttribute?.('aria-label') || '');
        if (/^(Comment by|Reply by)\b/i.test(label)) return true;
        return Boolean(getCommentId(article) || getCommentText(article));
      },
    );

  const isBottomComposer = (editor, dialog) => {
    const editors = getLexicalEditors(dialog);
    if (!editors.length) return true;
    return editors[editors.length - 1] === editor;
  };

  const findCommentArticleByAuthor = (articles, authorName, beforeArticle) => {
    const targetName = normalizePlainText(authorName);
    if (!targetName || !articles?.length) return null;
    const endIndex = beforeArticle
      ? articles.indexOf(beforeArticle)
      : articles.length;
    const list =
      endIndex >= 0 ? articles.slice(0, endIndex) : articles.slice();
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const article = list[i];
      const meta = parseCommentAria(article);
      const name =
        meta?.authorName || getCommentAuthor(article).name || '';
      if (namesEqual(name, targetName)) return article;
    }
    return null;
  };

  // 只找直接父评论：DOM 嵌套，或 aria “Reply by X to Y's comment”。
  // 禁止用「最近前置顶层」——会把 Sonia / Dewscape 等平级误入 thread。
  const findParentCommentArticle = (article, articles) => {
    if (!article || !articles?.length) return null;
    const containers = articles.filter(
      (item) => item !== article && item.contains(article),
    );
    if (containers.length) {
      return containers.reduce((best, cur) =>
        best.contains(cur) ? cur : best,
      );
    }
    const meta = parseCommentAria(article);
    if (meta?.kind === 'reply' && meta.parentAuthorName) {
      return findCommentArticleByAuthor(
        articles,
        meta.parentAuthorName,
        article,
      );
    }
    return null;
  };

  const parseReplyToNameFromEditor = (editor) => {
    const label = String(
      editor?.getAttribute?.('aria-label') ||
        editor?.getAttribute?.('aria-placeholder') ||
        '',
    ).trim();
    const matched = label.match(/^Reply to (.+?)(?:…|\.\.\.)?\s*$/i);
    return matched ? normalizePlainText(matched[1]) : '';
  };

  const findTargetCommentArticle = (editor, dialog) => {
    const articles = getDialogCommentArticles(dialog);
    const replyToName = parseReplyToNameFromEditor(editor);

    if (
      pendingReplyTarget?.article &&
      document.contains(pendingReplyTarget.article) &&
      Date.now() - Number(pendingReplyTarget.capturedAt || 0) < 5 * 60 * 1000
    ) {
      if (
        !replyToName ||
        namesEqual(
          parseCommentAria(pendingReplyTarget.article)?.authorName ||
            getCommentAuthor(pendingReplyTarget.article).name,
          replyToName,
        )
      ) {
        return pendingReplyTarget.article;
      }
    }

    if (replyToName) {
      const preceding = articles.filter((article) => {
        const relation = article.compareDocumentPosition(editor);
        return Boolean(relation & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      const byName =
        findCommentArticleByAuthor(preceding, replyToName) ||
        findCommentArticleByAuthor(articles, replyToName);
      if (byName) return byName;
    }

    let node = editor?.parentElement;
    while (node && node !== dialog) {
      if (
        node.getAttribute?.('role') === 'article' &&
        (parseCommentAria(node) ||
          getCommentId(node) ||
          getCommentText(node))
      ) {
        return node;
      }
      node = node.parentElement;
    }
    const preceding = articles.filter((article) => {
      const relation = article.compareDocumentPosition(editor);
      return Boolean(relation & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    return preceding[preceding.length - 1] || null;
  };

  const buildCommentThread = (dialog, targetArticle, originalAuthor) => {
    if (!targetArticle) return { thread: [], targetCommentId: undefined };
    const articles = getDialogCommentArticles(dialog);
    // 只沿祖先链向上，不把同级评论塞进 thread。
    const chain = [];
    const seen = new Set();
    let current = targetArticle;
    while (current && !seen.has(current)) {
      seen.add(current);
      chain.unshift(current);
      current = findParentCommentArticle(current, articles);
    }

    const opName = normalizePlainText(originalAuthor?.name || '').toLowerCase();
    const opUser = String(originalAuthor?.username || '')
      .replace(/^@/, '')
      .toLowerCase();
    const thread = chain
      .map((article) => {
        const text = getCommentText(article);
        if (!text) return null;
        const author = getCommentAuthor(article);
        const authorName = normalizePlainText(author.name || '').toLowerCase();
        const authorUser = String(author.username || '')
          .replace(/^@/, '')
          .toLowerCase();
        return {
          text,
          isOp: Boolean(
            (opName && authorName && opName === authorName) ||
              (opUser && authorUser && opUser === authorUser),
          ),
        };
      })
      .filter(Boolean)
      .map((item, index) => ({
        id: String(index + 1),
        text: item.text,
        isOp: item.isOp,
        depth: index,
        replyTo: index === 0 ? '' : String(index),
      }));

    return {
      thread,
      targetCommentId: thread.length
        ? thread[thread.length - 1].id
        : undefined,
    };
  };

  const buildAgentReplyContext = (dialog, editor) => {
    const contentText = getOriginalPostText(dialog);
    if (!contentText) throw new Error('未获取到原帖内容');
    const author = getOriginalPostAuthor(dialog);
    const bottom = isBottomComposer(editor, dialog);
    if (bottom) {
      return {
        replyType: 'content',
        myRole: 'commenter',
        content: { text: contentText, author },
        thread: [],
      };
    }
    const target = findTargetCommentArticle(editor, dialog);
    if (!target) throw new Error('未识别回复目标评论');
    const { thread, targetCommentId } = buildCommentThread(
      dialog,
      target,
      author,
    );
    if (!thread.length) throw new Error('未获取到评论链内容');
    return {
      replyType: 'comment',
      myRole: 'commenter',
      content: { text: contentText, author },
      thread,
      targetCommentId,
    };
  };

  const COMPOSER_KEY_ATTR = 'data-chat365-fb-ai-composer-key';

  const getComposerKey = (editor, dialog) => {
    if (!editor) return '';
    const cached = String(editor.getAttribute?.(COMPOSER_KEY_ATTR) || '');
    if (cached) return cached;
    let key = '';
    if (isBottomComposer(editor, dialog)) {
      key = 'bottom';
    } else {
      const target = findTargetCommentArticle(editor, dialog);
      const commentId = getCommentId(target);
      const label = getEditorLabel(editor);
      key = commentId
        ? `reply:${commentId}`
        : label
          ? `reply-label:${label}`
          : `reply-seq:${++composerKeySeq}`;
    }
    editor.setAttribute?.(COMPOSER_KEY_ATTR, key);
    return key;
  };

  const requestAiReply = (payload) =>
    ctx.invokeWithPlatform('controller.aiPostReplyCtr.generate', payload);

  const getEditorLabel = (editor) =>
    String(
      editor?.getAttribute?.('aria-label') ||
        editor?.getAttribute?.('aria-placeholder') ||
        '',
    ).trim();

  const findEditorNearButton = (button) => {
    if (!button) return null;
    const row =
      button.closest?.(`[${COMPOSER_ROW_ATTR}="1"]`) ||
      button.closest?.('[data-visualcompletion="ignore-dynamic"]') ||
      button.parentElement;
    for (const selector of COMPOSER_EDITOR_SELECTORS) {
      const editor = row?.querySelector?.(selector);
      if (editor) return editor;
    }
    return null;
  };

  // API 等待期间 FB 常会重挂 Lexical，必须用当前仍在文档里的编辑器。
  const resolveLiveEditor = (dialog, preferred) => {
    const editors = getLexicalEditors(dialog);
    if (
      preferred &&
      document.contains(preferred) &&
      editors.includes(preferred)
    ) {
      return preferred;
    }
    const label = getEditorLabel(preferred);
    if (label) {
      const byLabel = editors.find((item) => getEditorLabel(item) === label);
      if (byLabel) return byLabel;
    }
    const preferredWasBottom =
      preferred &&
      (/write a comment/i.test(getEditorLabel(preferred)) ||
        isBottomComposer(preferred, dialog));
    if (!preferredWasBottom) {
      const replies = editors.filter((item) => !isBottomComposer(item, dialog));
      if (replies.length === 1) return replies[0];
      const replyLike = replies.find((item) =>
        /reply/i.test(getEditorLabel(item)),
      );
      if (replyLike) return replyLike;
      if (replies.length) return replies[replies.length - 1];
    }
    return (
      editors[editors.length - 1] ||
      (preferred && document.contains(preferred) ? preferred : null)
    );
  };

  const composerContainsText = (editor, text) => {
    const needle = normalizePlainText(text);
    if (!needle) return false;
    return getComposerText(editor).includes(needle);
  };

  const dispatchComposerPaste = (editor, text) => {
    try {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      const event = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData,
      });
      if (!event.clipboardData) {
        Object.defineProperty(event, 'clipboardData', {
          value: clipboardData,
        });
      }
      return editor.dispatchEvent(event);
    } catch (_) {
      return false;
    }
  };

  // 评论 Reply 框通常已有 @提及：在末尾追加，避免清 DOM 后 Lexical 回滚。
  const appendComposerText = async (editor, text) => {
    if (!editor || !text) return false;
    try {
      editor.focus();
      await wait(40);
      ctx.focusFacebookComposerCaretEnd?.(editor);
      const existing = getComposerText(editor);
      const needsSpace =
        Boolean(existing) && !/\s$/.test(existing) && !/^\s/.test(text);
      const payload = `${needsSpace ? ' ' : ''}${text}`;
      let inserted = false;
      try {
        inserted = document.execCommand('insertText', false, payload);
      } catch (_) {
        inserted = false;
      }
      if (!inserted) {
        dispatchComposerPaste(editor, payload);
        try {
          editor.dispatchEvent(
            new InputEvent('input', {
              bubbles: true,
              data: payload,
              inputType: 'insertText',
            }),
          );
        } catch (_) {}
      }
      await wait(140);
      return composerContainsText(editor, text);
    } catch (_) {
      return false;
    }
  };

  const replaceComposerTextVerified = async (editor, text) => {
    if (!editor || !text) return false;
    const replace =
      ctx.replaceFacebookComposerText ||
      ctx.replaceFacebookComposerTextLight;
    if (typeof replace === 'function') {
      try {
        await replace(editor, text);
      } catch (_) {}
      await wait(160);
      if (composerContainsText(editor, text)) return true;
    }
    try {
      editor.focus();
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(editor);
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.execCommand('selectAll', false, null);
      document.execCommand('delete', false, null);
      await wait(40);
      if (!document.execCommand('insertText', false, text)) {
        dispatchComposerPaste(editor, text);
      }
      ctx.focusFacebookComposerCaretEnd?.(editor);
      await wait(140);
      return composerContainsText(editor, text);
    } catch (_) {
      return false;
    }
  };

  const fillComposer = async (editor, text, { dialog } = {}) => {
    const content = String(text || '').trim();
    let live = resolveLiveEditor(dialog, editor);
    if (!live || !content) return false;

    const isReply = !isBottomComposer(live, dialog);
    if (isReply) {
      if (await appendComposerText(live, content)) return true;
      live = resolveLiveEditor(dialog, live) || live;
      if (await appendComposerText(live, content)) return true;
    }

    live = resolveLiveEditor(dialog, live) || live;
    if (await replaceComposerTextVerified(live, content)) return true;

    // 最后再解析一次，防止中途重挂。
    live = resolveLiveEditor(dialog, live) || live;
    if (isReply && (await appendComposerText(live, content))) return true;
    return replaceComposerTextVerified(live, content);
  };

  // 译文锚点：含头像的整块回复栏（Outer），不是仅输入列 Mid。
  const getResultAnchor = (editor) => {
    if (!editor) return null;
    return (
      getComposerOuterRow(editor) ||
      getComposerRow(editor) ||
      getComposerInputBox(editor)
    );
  };

  const placeResultBelowOuter = (editor, result) => {
    const outer = getResultAnchor(editor);
    if (!outer || !result) return;
    // 清掉误挂在 Outer 内部（头像旁）或 Mid 内的节点，统一放到 Outer 下方。
    if (result.parentElement === outer || outer.contains(result)) {
      outer.insertAdjacentElement('afterend', result);
      return;
    }
    if (outer.nextElementSibling !== result) {
      outer.insertAdjacentElement('afterend', result);
    }
  };

  const findComposerResultNode = (editor, key = '') => {
    const anchor = getResultAnchor(editor);
    if (!anchor) return null;
    const matchKey = (node) => {
      if (!node || node.getAttribute?.(RESULT_ATTR) !== '1') return false;
      if (!key) return true;
      const nodeKey = String(node.getAttribute?.(RESULT_KEY_ATTR) || '');
      return !nodeKey || nodeKey === key;
    };
    if (matchKey(anchor.nextElementSibling)) return anchor.nextElementSibling;
    const inside = Array.from(anchor.children || []).find((node) =>
      matchKey(node),
    );
    if (inside) {
      placeResultBelowOuter(editor, inside);
      return inside;
    }
    const row = getComposerRow(editor);
    const inRow = Array.from(row?.children || []).find((node) => matchKey(node));
    if (inRow) {
      placeResultBelowOuter(editor, inRow);
      return inRow;
    }
    const parent = anchor.parentElement;
    if (!parent) return null;
    return (
      Array.from(parent.children || []).find(
        (node) => matchKey(node) && node.previousElementSibling === anchor,
      ) || null
    );
  };

  const isComposerErrorResult = (editor, key = '') => {
    const result = findComposerResultNode(editor, key);
    return result?.getAttribute?.('data-error') === '1';
  };

  const clearComposerResult = (editor, dialog, { includeError = false } = {}) => {
    const key = dialog ? getComposerKey(editor, dialog) : '';
    if (!includeError && isComposerErrorResult(editor, key)) return;
    const result = findComposerResultNode(editor, key);
    result?.remove();
    const anchor = getResultAnchor(editor);
    if (
      anchor?.nextElementSibling?.getAttribute?.(RESULT_ATTR) === '1' &&
      anchor.nextElementSibling !== result
    ) {
      const nextKey = String(
        anchor.nextElementSibling.getAttribute?.(RESULT_KEY_ATTR) || '',
      );
      if (!key || !nextKey || nextKey === key) {
        anchor.nextElementSibling.remove();
      }
    }
    Array.from(anchor?.children || []).forEach((node) => {
      if (node.getAttribute?.(RESULT_ATTR) !== '1') return;
      const nodeKey = String(node.getAttribute?.(RESULT_KEY_ATTR) || '');
      if (!key || !nodeKey || nodeKey === key) node.remove();
    });
    const row = getComposerRow(editor);
    Array.from(row?.children || []).forEach((node) => {
      if (node.getAttribute?.(RESULT_ATTR) !== '1') return;
      const nodeKey = String(node.getAttribute?.(RESULT_KEY_ATTR) || '');
      if (!key || !nodeKey || nodeKey === key) node.remove();
    });
    if (key) resultByComposerKey.delete(key);
  };

  // 译文放在「头像+输入框」整块正下方。
  const renderResult = (editor, text, { error = false } = {}) => {
    const dialog = getCommentDialog();
    const key = dialog ? getComposerKey(editor, dialog) : '';
    const anchor = getResultAnchor(editor);
    if (!anchor) return;

    let result = findComposerResultNode(editor, key);
    if (!result) {
      result = document.createElement('div');
      result.setAttribute(RESULT_ATTR, '1');
      if (key) result.setAttribute(RESULT_KEY_ATTR, key);
    } else if (key) {
      result.setAttribute(RESULT_KEY_ATTR, key);
    }
    placeResultBelowOuter(editor, result);
    if (error) result.setAttribute('data-error', '1');
    else result.removeAttribute('data-error');
    result.textContent = text;
    result.style.display = text ? 'block' : 'none';
    result.style.height = 'auto';
    result.style.maxHeight = '72px';
    result.style.overflowY = 'auto';
    result.style.width = '100%';
    result.style.flex = '0 0 auto';
  };

  const syncEmptyComposerResults = (dialog) => {
    getLexicalEditors(dialog).forEach((editor) => {
      if (!isComposerEmpty(editor)) return;
      clearComposerResult(editor, dialog);
    });
  };

  const setAiButtonsBusy = (busy) => {
    window._state_fb_.postAiReplyRunning = busy;
    document.querySelectorAll(`[${BUTTON_ATTR}="1"]`).forEach((btn) => {
      btn.disabled = busy;
      btn.textContent = busy ? 'AI..' : 'AI';
    });
  };

  const generateReply = async (editor, button) => {
    if (window._state_fb_?.postAiReplyRunning) return;
    const dialog = getCommentDialog();
    let liveEditor =
      resolveLiveEditor(dialog, findEditorNearButton(button) || editor) ||
      editor;
    if (!dialog || !liveEditor) return;
    const editorLabel = getEditorLabel(liveEditor);
    setAiButtonsBusy(true);
    try {
      // 展开 See more（若有）
      dialog
        .querySelectorAll('[role="button"], [role="link"]')
        .forEach((node) => {
          const text = String(node.textContent || '').trim();
          if (/^See\s+more$/i.test(text) || text === '展开' || text === '查看更多') {
            try {
              node.click();
            } catch (_) {}
          }
        });
      await wait(250);

      liveEditor =
        resolveLiveEditor(dialog, findEditorNearButton(button) || liveEditor) ||
        liveEditor;
      const replyContext = buildAgentReplyContext(dialog, liveEditor);
      const response = await requestAiReply({
        appId: 'facebook',
        link: window.location.href,
        replyType: replyContext.replyType,
        myRole: replyContext.myRole,
        content: replyContext.content,
        thread: replyContext.thread,
        targetCommentId: replyContext.targetCommentId,
        output: {
          n: 1,
          language: 'en',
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

      // 请求期间输入框常被 FB 重挂，按按钮旁 / aria-label 重新定位后再写入。
      liveEditor =
        resolveLiveEditor(
          dialog,
          findEditorNearButton(button) ||
            (editorLabel
              ? getLexicalEditors(dialog).find(
                  (item) => getEditorLabel(item) === editorLabel,
                )
              : null) ||
            liveEditor,
        ) || liveEditor;

      const applied = await fillComposer(liveEditor, replyText, { dialog });
      if (!applied) throw new Error('评论内容写入失败，请重试');

      liveEditor = resolveLiveEditor(dialog, liveEditor) || liveEditor;
      const key = getComposerKey(liveEditor, dialog);
      if (key) resultByComposerKey.set(key, translatedText);
      renderResult(
        liveEditor,
        translatedText ? `译文：${translatedText}` : '译文：',
      );
    } catch (error) {
      const failEditor =
        resolveLiveEditor(dialog, findEditorNearButton(button) || liveEditor) ||
        liveEditor;
      renderResult(failEditor, `AI 生成失败：${error?.message || '未知错误'}`, {
        error: true,
      });
    } finally {
      setAiButtonsBusy(false);
    }
  };

  const resolveComposerRow = (editor) => {
    const inputBox = getComposerInputBox(editor);
    if (!inputBox) return null;
    return (
      getComposerRow(editor) ||
      getComposerOuterRow(editor) ||
      inputBox.closest('[data-visualcompletion="ignore-dynamic"]') ||
      inputBox.parentElement
    );
  };

  const ensureAiButton = (editor, dialog) => {
    if (!editor || !dialog) return;
    const inputBox = getComposerInputBox(editor);
    const row =
      resolveComposerRow(editor) ||
      inputBox?.parentElement ||
      editor.parentElement;
    if (!inputBox || !row) return;
    editor.setAttribute(COMPOSER_MARK_ATTR, '1');
    row.setAttribute(COMPOSER_ROW_ATTR, '1');
    inputBox.setAttribute('data-chat365-fb-ai-input-box', '1');

    let host = Array.from(row.children || []).find(
      (node) => node.getAttribute?.(BUTTON_HOST_ATTR) === '1',
    );
    let button = host?.querySelector?.(`[${BUTTON_ATTR}="1"]`);
    const alreadyWired = Boolean(
      host &&
        button &&
        host.parentElement === row &&
        document.contains(button),
    );

    if (!alreadyWired) {
      inputBox.style.setProperty('flex', '1 1 auto', 'important');
      inputBox.style.setProperty('min-width', '0', 'important');
      inputBox.style.setProperty('width', '100%', 'important');
      inputBox.style.removeProperty('max-width');
      row.style.setProperty('position', 'relative', 'important');
      row.style.setProperty('padding-right', '52px', 'important');
      row.style.setProperty('box-sizing', 'border-box', 'important');
    }

    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.setAttribute(BUTTON_ATTR, '1');
      button.textContent = window._state_fb_?.postAiReplyRunning ? 'AI..' : 'AI';
      button.disabled = Boolean(window._state_fb_?.postAiReplyRunning);
      const startReply = (event) => {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation?.();
        const live =
          findEditorNearButton(button) ||
          resolveLiveEditor(getCommentDialog(), editor) ||
          editor;
        generateReply(live, button).catch(() => {});
      };
      button.addEventListener('pointerdown', startReply, true);
      button.addEventListener('mousedown', startReply, true);
      button.addEventListener('click', startReply, true);
    }

    if (!host) {
      host = document.createElement('div');
      host.setAttribute(BUTTON_HOST_ATTR, '1');
    }
    if (!alreadyWired) {
      host.style.cssText =
        'display:inline-flex!important;position:absolute!important;right:8px!important;top:50%!important;transform:translateY(-50%);z-index:40;width:40px!important;min-width:40px!important;max-width:40px!important;height:28px!important;margin:0!important;align-items:center;justify-content:center;overflow:hidden;';
      button.style.cssText =
        'flex:0 0 40px!important;width:40px!important;min-width:40px!important;max-width:40px!important;height:28px!important;padding:0!important;margin:0!important;white-space:nowrap;text-align:center;';
    }
    if (!host.contains(button)) host.appendChild(button);

    // 绝对定位挂在评论行右侧，不参与输入框宽度分配。
    if (host.parentElement !== row) {
      row.appendChild(host);
    }

    // 仅首次挂载时做旧节点清理，避免每次 Mutation 反复 querySelectorAll。
    if (!alreadyWired) {
      inputBox.querySelectorAll(`[${BUTTON_ATTR}="1"]`).forEach((node) => {
        if (node !== button) node.remove();
      });
      inputBox.querySelectorAll(`[${BUTTON_HOST_ATTR}="1"]`).forEach((node) => {
        if (node !== host) node.remove();
      });
      if (inputBox.nextElementSibling?.getAttribute?.(BUTTON_HOST_ATTR) === '1') {
        const stale = inputBox.nextElementSibling;
        if (stale !== host) stale.remove();
      }
      Array.from(row.children || []).forEach((node) => {
        if (
          node !== host &&
          node.getAttribute?.(BUTTON_HOST_ATTR) === '1'
        ) {
          node.remove();
        }
      });
    }

    // 若译文误插在头像旁 / 输入列内，挪到 Outer 整块下方。
    const misplaced =
      Array.from(row.children || []).find(
        (node) => node.getAttribute?.(RESULT_ATTR) === '1',
      ) ||
      Array.from(getComposerOuterRow(editor)?.children || []).find(
        (node) => node.getAttribute?.(RESULT_ATTR) === '1',
      );
    if (misplaced) placeResultBelowOuter(editor, misplaced);

    // 发送成功后输入框会被清空，此时自动隐藏译文（错误提示保留，直到用户再次操作）。
    if (isComposerEmpty(editor)) {
      clearComposerResult(editor, dialog);
      return;
    }

    const key = getComposerKey(editor, dialog);
    const hasResult = Boolean(findComposerResultNode(editor, key));
    if (isComposerErrorResult(editor, key)) return;
    if (resultByComposerKey.has(key) && !hasResult) {
      const saved = resultByComposerKey.get(key);
      renderResult(editor, saved ? `译文：${saved}` : '译文：');
    }
  };

  const editorNeedsAiButton = (editor, dialog) => {
    const row =
      resolveComposerRow(editor) ||
      getComposerInputBox(editor)?.parentElement ||
      editor.parentElement;
    const button = row?.querySelector?.(`[${BUTTON_ATTR}="1"]`);
    return !button || !document.contains(button);
  };

  const renderPostReplyUi = () => {
    ensureStyle();
    const dialog = getCommentPopupRoot();
    if (dialog) {
      window.clearTimeout(dialogDisconnectTimer);
      bindDialogObserver(dialog);
      ensureRootObserverWhilePopup();
    } else {
      scheduleDialogObserverDisconnect();
    }
    if (!dialog) return;
    const editors = getComposerEditors(dialog);
    if (!editors.length) {
      bindComposerShellWatch(dialog);
      return;
    }
    syncEmptyComposerResults(dialog);
    editors.forEach((editor) => ensureAiButton(editor, dialog));
  };

  const scheduleRender = () => {
    window.clearTimeout(renderTimer);
    renderTimer = window.setTimeout(renderPostReplyUi, 80);
  };

  const scheduleRenderBurst = () => {
    scheduleRender();
    [200, 400, 800, 1200, 2000, 3200, 5000, 8000, 12000].forEach((delay) => {
      window.setTimeout(renderPostReplyUi, delay);
    });
  };

  const scheduleDialogObserverDisconnect = () => {
    window.clearTimeout(dialogDisconnectTimer);
    dialogDisconnectTimer = window.setTimeout(() => {
      if (getCommentPopupRoot()) return;
      disconnectDialogObserver();
    }, 800);
  };

  const disconnectDialogObserver = () => {
    const observer = window._state_fb_?.postAiReplyObserver;
    if (observer) {
      try {
        observer.disconnect();
      } catch (_) {}
    }
    observedDialog = null;
  };

  // 只观察评论弹窗子树；关闭 characterData，避免打字触发全量重绘。
  const bindDialogObserver = (dialog) => {
    if (!window._state_fb_) return;
    let observer = window._state_fb_.postAiReplyObserver;
    if (!observer) {
      observer = new MutationObserver(scheduleRender);
      window._state_fb_.postAiReplyObserver = observer;
    }
    if (!dialog || !document.contains(dialog)) {
      scheduleDialogObserverDisconnect();
      return;
    }
    if (observedDialog === dialog) return;
    try {
      observer.disconnect();
    } catch (_) {}
    observer.observe(dialog, {
      childList: true,
      subtree: true,
    });
    observedDialog = dialog;
  };

  // 弹窗打开期间监听 document 子树，Lexical 晚挂载时补注入；关闭后自动断开。
  const ensureRootObserverWhilePopup = () => {
    if (!getCommentPopupRoot()) return;
    if (window._state_fb_?.postAiReplyRootObserver) return;
    const observer = new MutationObserver(() => {
      if (!getCommentPopupRoot()) {
        try {
          observer.disconnect();
        } catch (_) {}
        if (window._state_fb_?.postAiReplyRootObserver === observer) {
          window._state_fb_.postAiReplyRootObserver = null;
        }
        return;
      }
      scheduleRender();
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
    window._state_fb_.postAiReplyRootObserver = observer;
  };

  // 未聚焦评论框时 Lexical 可能尚未挂载，监听 composer 区域点击/聚焦后补注入。
  const bindComposerShellWatch = (dialog) => {
    if (!dialog || window._state_fb_?.postAiReplyShellWatchDialog === dialog) {
      return;
    }
    window._state_fb_.postAiReplyShellWatchDialog = dialog;
    const kick = () => scheduleRenderBurst();
    dialog.addEventListener('focusin', kick, true);
    dialog.addEventListener('pointerdown', kick, true);
    dialog.addEventListener(
      'click',
      (event) => {
        const target =
          event.target instanceof Element
            ? event.target
            : event.target?.parentElement;
        if (
          target?.closest?.(
            '[contenteditable="true"], [role="textbox"], [data-visualcompletion="ignore-dynamic"], form',
          )
        ) {
          kick();
        }
      },
      true,
    );
  };

  // 无弹窗时轻量轮询；弹窗已开但缺 AI 按钮时补注入。
  const ensureDialogWatcher = () => {
    if (dialogWatchTimer) return;
    dialogWatchTimer = window.setInterval(() => {
      if (document.hidden) return;
      const dialog = getCommentPopupRoot();
      if (dialog) {
        if (observedDialog !== dialog) {
          bindDialogObserver(dialog);
          ensureRootObserverWhilePopup();
          scheduleRenderBurst();
          return;
        }
        const editors = getComposerEditors(dialog);
        if (!editors.length) {
          bindComposerShellWatch(dialog);
          return;
        }
        const missing = editors.some((editor) => editorNeedsAiButton(editor, dialog));
        if (missing) scheduleRender();
        return;
      }
      scheduleDialogObserverDisconnect();
    }, 350);
  };

  const isCommentPopupEntryClick = (target) => {
    if (!target) return false;
    if (
      target.closest(
        '[data-ad-rendering-role="comment_button"], a[href*="comment_id="], [href*="/comments/"]',
      )
    ) {
      return true;
    }
    const entryBtn = target.closest('[role="button"], [role="link"], a');
    const entryAria = String(entryBtn?.getAttribute?.('aria-label') || '');
    const entryText = String(entryBtn?.textContent || target.textContent || '').trim();
    return (
      /comment|评论|留言|回應|coment/i.test(entryAria) ||
      /^(View more comments|查看更多评论|查看更多留言|檢視更多留言)/i.test(entryText)
    );
  };

  const setupCommentPopupOpenListener = () => {
    if (window._state_fb_?.postAiReplyPopupListenerBound) return;
    window._state_fb_.postAiReplyPopupListenerBound = true;
    document.addEventListener(
      'click',
      (event) => {
        const target =
          event.target instanceof Element
            ? event.target
            : event.target?.parentElement;
        if (!target || !isCommentPopupEntryClick(target)) return;
        scheduleRenderBurst();
      },
      true,
    );
  };

  // 监听 body 下新增 dialog，避免弹窗挂载时漏掉首次注入。
  const setupPopupBridgeObserver = () => {
    if (window._state_fb_?.postAiReplyBridgeObserver) return;
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type !== 'childList') continue;
        for (const node of mutation.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (
            node.matches?.('[role="dialog"], [aria-modal="true"]') ||
            node.querySelector?.('[role="dialog"], [aria-modal="true"]')
          ) {
            scheduleRenderBurst();
            return;
          }
        }
      }
    });
    const attach = () => {
      if (!document.body) return;
      observer.observe(document.body, { childList: true, subtree: true });
    };
    if (document.body) attach();
    else document.addEventListener('DOMContentLoaded', attach, { once: true });
    window._state_fb_.postAiReplyBridgeObserver = observer;
  };

  const captureReplyTarget = (event) => {
    const clicked = event.target?.closest?.(
      '[role="button"], [role="link"], a, span, div',
    );
    if (!clicked) return;
    // 不依赖本地化“Reply”文案：点击评论文章内部操作区时缓存该评论。
    const article = clicked.closest?.('[role="article"]');
    if (!article || !getCommentId(article)) return;
    // 排除点到输入框本身
    if (clicked.closest?.('[contenteditable="true"]')) return;
    const dialog = getCommentDialog();
    if (!dialog || !dialog.contains(article)) return;
    pendingReplyTarget = {
      capturedAt: Date.now(),
      article,
      commentId: getCommentId(article),
    };
    scheduleRenderBurst();
  };

  const captureComposerSubmit = (event) => {
    const submit = event.target?.closest?.(
      '#focused-state-composer-submit, #focused-state-composer-submit [role="button"]',
    );
    if (!submit) return;
    const dialog = getCommentDialog();
    if (!dialog || !dialog.contains(submit)) return;
    const editors = getLexicalEditors(dialog);
    const editor =
      editors.find((item) => getComposerInputBox(item)?.contains(submit)) ||
      editors[editors.length - 1];
    if (!editor) return;
    const clearIfEmpty = () => {
      if (isComposerEmpty(editor)) {
        clearComposerResult(editor, dialog, { includeError: true });
      }
    };
    window.setTimeout(clearIfEmpty, 200);
    window.setTimeout(clearIfEmpty, 800);
    window.setTimeout(clearIfEmpty, 1600);
  };

  const setupPostReplyUi = () => {
    scheduleRenderBurst();
    if (!window._state_fb_?.postAiReplyTargetCapture) {
      document.addEventListener('click', captureReplyTarget, true);
      document.addEventListener('click', captureComposerSubmit, true);
      window._state_fb_.postAiReplyTargetCapture = true;
    }
    setupCommentPopupOpenListener();
    setupPopupBridgeObserver();
    ensureDialogWatcher();

    if (!window._state_fb_?.postAiReplyBackupTimer) {
      window._state_fb_.postAiReplyBackupTimer = window.setInterval(() => {
        if (document.hidden) return;
        if (ctx.isFbCommentPopupOpen?.() || getCommentPopupRoot()) {
          renderPostReplyUi();
        }
      }, 2500);
    }

    ctx.addEventListenerOnRouteChange?.(() => {
      scheduleRenderBurst();
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) scheduleRenderBurst();
    });
  };

  ctx.setupPostReplyUi = setupPostReplyUi;
  ctx.renderFbPostReplyUi = renderPostReplyUi;
  ctx.generateFbPostAiReply = () => {
    const dialog = getCommentDialog();
    const editors = getLexicalEditors(dialog);
    const editor = editors[editors.length - 1];
    const button = dialog?.querySelector?.(`[${BUTTON_ATTR}="1"]`);
    return generateReply(editor, button);
  };
})();
