/**
 * X 平台人设话术：history、未读检测、自动回复 adapter。
 */
(() => {
  const ctx = window.__chat365_x_ctx;
  if (!ctx?.ipc) return;
  if (window._state_x_?.scriptGuideBound) return;
  (window._state_x_ = window._state_x_ || {}).scriptGuideBound = true;

  const create = window.__chat365_createScriptGuideAutoReply;
  if (typeof create !== 'function') {
    console.warn('[X_6_ScriptGuide] common_ScriptGuideAutoReply not loaded');
    return;
  }

  const readConversationHistory = typeof ctx.getLatestConversationMessageTexts === 'function'
    ? ctx.getLatestConversationMessageTexts.bind(ctx)
    : () => [];

  const getHistory = (limit = 10) => {
    const count = Math.max(1, Math.min(50, Number(limit) || 10));
    const list = readConversationHistory(count);
    return Array.isArray(list) ? list : [];
  };

  ctx.getLatestConversationMessageTexts = (n) => getHistory(n);

  const hasUnread_ByFriendListItem = (item) => {
    if (!item) return false;

    const ariaDescription = String(item.getAttribute?.('aria-description') || '');
    if (/(?:,\s*)?Unread\b/i.test(ariaDescription) || /未读/.test(ariaDescription)) {
      return true;
    }

    if (item.querySelector('svg[data-icon="icon-circle-fill"]')) return true;
    if (item.querySelector('[data-testid="DMConversationAvatarBadge"]')) return true;
    if (item.querySelector('[aria-label*="nread" i], [aria-label*="未读" i]')) return true;

    const preview = item.querySelector('[data-testid="dm-conversation-item-preview"]');
    if (preview && /\bfont-bold\b/.test(String(preview.className || ''))) return true;

    return false;
  };

  const getElements_UnreadFriendListItem = () =>
    (ctx.getElements_FriendListItem?.() || []).filter((item) => hasUnread_ByFriendListItem(item));

  ctx.hasUnread_ByFriendListItem = hasUnread_ByFriendListItem;
  ctx.getElements_UnreadFriendListItem = getElements_UnreadFriendListItem;

  if (ctx.scriptGuideAutoReply) return;

  ctx.scriptGuideAutoReply = create({
    platform: 'X',
    getCurrentConversationId: () => ctx.getContent_ChatId_CurrentChat?.(),
    getHistory: () => getHistory(10),
    getUnreadItems: () => getElements_UnreadFriendListItem(),
    getConversationIdByItem: (item) => ctx.getContent_ChatId_ByFriendListItem?.(item),
    openConversation: (item) => {
      const conversationId = String(ctx.getContent_ChatId_ByFriendListItem?.(item) || '').trim();
      const currentId = String(ctx.getContent_ChatId_CurrentChat?.() || '').trim();
      if (conversationId && currentId && conversationId === currentId) return;
      const link = item?.querySelector?.('a[href*="/i/chat/"], a[href*="/messages/"]') || item;
      link?.scrollIntoView?.({ block: 'center' });
      link?.click?.();
    },
    getUserId: () => ctx.getContent_UserIdCached?.() || ctx.getContent_UserId?.(),
    getFriendId: () => ctx.getContent_ChatId_CurrentChat?.(),
    getFriendName: () => ctx.getContent_FriendName_CurrentChat?.(),
    emit: (payload) => ctx.ipc.send('script-guide-main-push', payload),
  });

  ctx.setupScriptGuideAutoReply = () => ctx.scriptGuideAutoReply?.start?.();
  ctx.stopScriptGuideAutoReply = () => ctx.scriptGuideAutoReply?.stop?.();
})();
