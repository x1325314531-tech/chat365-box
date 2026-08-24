import { nextTick } from 'vue';
import { getMessageList, readSession } from '@/api/box/imService';

export function useSessionSelection({
  activeGroup,
  activeGroupId,
  activePluginId,
  activeSession,
  adjustPluginUnreadCount,
  clearTypingPreview,
  contextMenuVisible,
  decorateMessagesForDisplay,
  fileSwitch,
  findGroupChatItem,
  fromId,
  fromType,
  getCachedVisitorServiceStatus,
  groupChatList,
  groupChatType,
  hydrateReadAccountNames,
  idbGetSessionMessages,
  idbReplaceSessionMessages,
  isGroupChatActive,
  loadGroupMemberProfiles,
  loadSessions,
  loadTranslateSettingCache,
  mergeServerMessagesWithCache,
  messageText,
  messages,
  pagination,
  pluginType,
  plugins,
  resetPendingTranslation,
  resetTranslatePanels,
  reloadTalknowTranslateConfig,
  resolveSenderNames,
  rightSidebarRef,
  scrollToBottom,
  senderNameMap,
  sessions,
  syncSessionFailedState,
  trimMessagesForRender,
  visitorServiceStatus,
  refreshFileSwitch,
} = {}) {
  let sessionSelectSeq = 0; // 防止切插件/清空时旧会话消息异步回写
   /** 插件 Tab 禁止用 fromType=2 拉会话（否则会把群聊「群A01」填进插件会话列表） */
  const resolveSessionListParams = (item = null) => {
    if (isGroupChatActive.value) {
      const group = item || activeGroup.value;
      return {
        fromType: groupChatType,
        fromId: group?.groupId || group?.id || fromId.value,
      };
    }
    const plugin = item
      || plugins.value.find((entry) => String(entry.id) === String(activePluginId.value))
      || null;
    const rawType = plugin?.fromType ?? plugin?.from_type ?? fromType.value ?? pluginType;
    return {
      fromType: Number(rawType) === groupChatType ? pluginType : (rawType || pluginType),
      fromId: plugin?.id ?? activePluginId.value,
    };
  };

  const clearActiveConversation = () => {
    sessionSelectSeq += 1;
    clearTypingPreview();
    activeSession.value = null;
    visitorServiceStatus.value = 'unknown';
    messages.value = [];
    senderNameMap.value = {};
    messageText.value = '';
    fileSwitch.value = true;
    pagination.pageNum = 1;
    pagination.hasMore = true;
    pagination.loading = false;
    contextMenuVisible.value = false;
    resetPendingTranslation();
    resetTranslatePanels();
  };

  const handleSelectSession = async (session) => {
    if (!session) {
      clearActiveConversation();
      return;
    }
    const selectSeq = ++sessionSelectSeq;
    clearTypingPreview();
    activeSession.value = session;
    visitorServiceStatus.value = getCachedVisitorServiceStatus(session.user1Id);
    messages.value = [];
    senderNameMap.value = {};
    if (isGroupChatActive.value) {
      const groupId = activeGroupId.value || activePluginId.value || session?.groupId || session?.fromId;
      if (groupId) void loadGroupMemberProfiles(groupId);
    }
    pagination.pageNum = 1;
    pagination.hasMore = true;
    pagination.loading = false;
    resetTranslatePanels();
    await reloadTalknowTranslateConfig();
    if (selectSeq !== sessionSelectSeq) return;
    nextTick(() => {
      rightSidebarRef.value?.initConfig?.();
    });
    resetPendingTranslation();
    loadTranslateSettingCache(session && session.id);
    refreshFileSwitch(session);

    const cached = await idbGetSessionMessages(session && session.id);
    if (selectSeq !== sessionSelectSeq) return;
    if (cached && cached.length) {
      messages.value = trimMessagesForRender(cached);
      syncSessionFailedState(session.id, cached);
      resolveSenderNames(cached);
      await hydrateReadAccountNames(messages.value);
      nextTick(scrollToBottom);
    }

    const res = await getMessageList({
      sessionId: session.id,
      pageNum: pagination.pageNum,
      pageSize: pagination.pageSize,
    });
    if (selectSeq !== sessionSelectSeq) return;
    const records = res.data.records || res.data || [];
    if (records.length < pagination.pageSize) {
      pagination.hasMore = false;
    }

    const orderedMessages = [...records].reverse();
    const mergedMessages = mergeServerMessagesWithCache(orderedMessages, cached);
    messages.value = trimMessagesForRender(await decorateMessagesForDisplay(mergedMessages));
    await hydrateReadAccountNames(messages.value);
    syncSessionFailedState(session.id, messages.value);
    await idbReplaceSessionMessages(session && session.id, messages.value);
    nextTick(scrollToBottom);
    if (session.user2Unread > 0) {
      const readCount = Number(session.user2Unread || 0);
      await readSession(session.id).catch(() => {});
      session.user2Unread = 0;
      adjustPluginUnreadCount(activePluginId.value, -readCount);
    }
  };

  const handleSelectPlugin = async (item) => {
    const sourceList = isGroupChatActive.value ? groupChatList.value : plugins.value;
    const canonical = (sourceList || []).find((entry) => String(entry.id) === String(item?.id)) || item;
    if (!canonical) return;
    activePluginId.value = canonical.id;
    const query = resolveSessionListParams(canonical);
    fromType.value = query.fromType;
    fromId.value = query.fromId;
    if (isGroupChatActive.value) {
      void loadGroupMemberProfiles(canonical.groupId || canonical.id);
    }
    const nextSessions = await loadSessions(query);
    if (nextSessions && nextSessions.length > 0) {
      await handleSelectSession(nextSessions[0]);
      if (isGroupChatActive.value) {
        const groupKey = String(canonical.groupId || canonical.id || '');
        const target = findGroupChatItem(groupKey);
        if (target && Number(target.unreadCount ?? target.unread ?? 0) > 0) {
          const session = nextSessions[0];
          if (Number(session?.user2Unread || 0) <= 0 && session?.id != null) {
            try {
              await readSession(session.id);
            } catch (error) {
              console.warn('[imService] 点击群聊后调用已读接口失败:', error);
            }
          }
          target.unreadCount = 0;
          target.unread = 0;
        }
      }
      return;
    }
    sessions.value = [];
    clearActiveConversation();
  };

  return {
    clearActiveConversation,
    handleSelectPlugin,
    handleSelectSession,
    resolveSessionListParams,
  };
}
