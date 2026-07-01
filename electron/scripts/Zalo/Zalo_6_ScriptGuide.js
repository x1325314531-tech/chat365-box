/**
 * Zalo 平台人设话术：history、未读检测、自动回复 adapter。
 */
(() => {
  const ctx = window.__chat365_zalo_ctx;
  if (!ctx?.ipc) return;
  if (window._state_zalo_?.scriptGuideBound) return;
  (window._state_zalo_ = window._state_zalo_ || {}).scriptGuideBound = true;

  const create = window.__chat365_createScriptGuideAutoReply;
  if (typeof create !== 'function') {
    console.warn('[Zalo_6_ScriptGuide] common_ScriptGuideAutoReply not loaded');
    return;
  }

  const getMsgItemText = (messageItem) => {
    const textEl = ctx.getMsgItemTextEl?.(messageItem);
    return String(textEl?.textContent || '').replace(/\u00a0/g, ' ').trim();
  };

  const getHistory = (limit = 10) => {
    const count = Math.max(1, Math.min(50, Number(limit) || 10));
    return (ctx.getZaloConversationMessageItems?.() || [])
      .map((item) => ({
        type: ctx.getMessageDirection?.(item) === 'outgoing' ? 'assistant' : 'user',
        content: getMsgItemText(item),
      }))
      .filter((item) => item.content)
      .slice(-count);
  };

  ctx.getLatestConversationMessageTexts = (n) => getHistory(n);

  const hasUnread_ByFriendListItem = (item) => {
    if (!item) return false;
    if (item.querySelector('.unread-red, .unread, [class*="unread"]')) return true;
    if (item.querySelector('.num-notify, .conv-unread, .badge-unread')) return true;
    const badges = item.querySelectorAll('.badge, .conv__badge, [class*="badge"]');
    for (const badge of badges) {
      const text = String(badge.textContent || '').trim();
      if (text && /^\d+$/.test(text)) return true;
    }
    const title = item.querySelector('.conv-item .truncate, .conv-item .title');
    if (title && /\bbold\b|font-weight:\s*[67]00/i.test(String(title.className || title.getAttribute?.('style') || ''))) {
      return true;
    }
    return false;
  };

  const getElements_UnreadFriendListItem = () =>
    (ctx.getElements_FriendListItem?.() || []).filter((item) => hasUnread_ByFriendListItem(item));

  ctx.hasUnread_ByFriendListItem = hasUnread_ByFriendListItem;
  ctx.getElements_UnreadFriendListItem = getElements_UnreadFriendListItem;

  if (ctx.scriptGuideAutoReply) return;

  ctx.scriptGuideAutoReply = create({
    platform: 'Zalo',
    getCurrentConversationId: () => ctx.getContent_ChatId_CurrentChat?.(),
    getHistory: () => getHistory(10),
    getUnreadItems: () => getElements_UnreadFriendListItem(),
    getConversationIdByItem: (item) => ctx.getContent_ChatId_ByFriendListItem?.(item),
    openConversation: (item) => {
      const clickTarget = item?.querySelector?.('.conv-item') || item;
      clickTarget?.scrollIntoView?.({ block: 'center' });
      clickTarget?.click?.();
    },
    getUserId: () => ctx.getContent_UserIdCached?.() || ctx.getContent_UserId?.(),
    getFriendId: () => ctx.getContent_ChatId_CurrentChat?.(),
    getFriendName: () => ctx.getContent_FriendName_CurrentChat?.(),
    emit: (payload) => ctx.ipc.send('script-guide-main-push', payload),
  });

  ctx.setupScriptGuideAutoReply = () => ctx.scriptGuideAutoReply?.start?.();
  ctx.stopScriptGuideAutoReply = () => ctx.scriptGuideAutoReply?.stop?.();
})();
