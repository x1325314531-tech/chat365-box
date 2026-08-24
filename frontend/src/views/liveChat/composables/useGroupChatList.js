import { readSession } from '@/api/box/imService';
import { getGroupChatList, getGroupChatDetail } from '@/api/box/groupChat';
import { getToken } from '@/utils/auth';

const getResponseList = (res) => {
  const data = res?.data ?? res;
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.records)) return data.records;
  if (Array.isArray(data?.list)) return data.list;
  if (Array.isArray(data?.rows)) return data.rows;
  return [];
};

export function useGroupChatList({
  activePluginId,
  clearActiveConversation,
  fromId,
  fromType,
  groupChatList,
  groupChatLoading,
  groupChatType,
  onSelectPlugin,
  senderNameMap,
  sessions,
} = {}) {
  const normalizeGroupLatestMessage = (item = {}) => {
    const candidates = [
      item.lastContent,
      item.lastMessageContent,
      item.lastMsgContent,
      item.last_message_content,
      item.latestContent,
      item.latestMessage,
      item.latestMsg,
      item.lastMsg,
      item.lastMessage,
      item.last_message,
      item.lastChatMessage,
      item.newMessage,
      item.messageContent,
      item.preview,
      item.summary,
      item.content,
      item.message,
      item.msg,
    ];
    for (const candidate of candidates) {
      if (candidate == null) continue;
      if (typeof candidate === 'object') {
        const text = String(
          candidate.content ??
          candidate.text ??
          candidate.message ??
          candidate.body ??
          candidate.msg ??
          candidate.messageContent ??
          ''
        ).trim();
        if (text) return text;
        continue;
      }
      const text = String(candidate).trim();
      if (text.startsWith('{') && text.endsWith('}')) {
        try {
          const parsed = JSON.parse(text);
          const parsedText = normalizeGroupLatestMessage(parsed);
          if (parsedText) return parsedText;
        } catch (_) {}
      }
      if (text) return text;
    }
    return '';
  };

  const getGroupLatestMessageType = (item = {}) => {
    const nested = item.lastMessage && typeof item.lastMessage === 'object' ? item.lastMessage : {};
    return item.lastMessageType ??
      item.messageType ??
      item.msgType ??
      item.last_msg_type ??
      item.latestMessageType ??
      nested.messageType ??
      nested.msgType;
  };

  const formatGroupLatestMessage = (content, type) => {
    const messageType = String(type ?? '');
    if (messageType === '1') return '[图片]';
    if (messageType === '2') return '[语音]';
    if (messageType === '4') return '[视频]';
    if (messageType === '6') return '[文件]';
    return String(content || '').trim();
  };

  const getGroupChatItemKey = (item = {}) => String(
    item.groupId ?? item.group_id ?? item.chatGroupId ?? item.id ?? ''
  ).trim();

  const mergeGroupChatItemWithLocalLatest = (item, oldMap) => {
    const key = getGroupChatItemKey(item);
    const oldItem = oldMap.get(key);
    const oldLatest = normalizeGroupLatestMessage(oldItem);
    const oldType = getGroupLatestMessageType(oldItem);
    if (normalizeGroupLatestMessage(item) || !oldLatest) return item;
    return {
      ...item,
      latestMessage: formatGroupLatestMessage(oldLatest, oldType),
      lastContent: formatGroupLatestMessage(oldLatest, oldType),
      lastMessageContent: formatGroupLatestMessage(oldLatest, oldType),
      lastMessageType: item.lastMessageType ?? item.messageType ?? item.msgType ?? oldType,
    };
  };

  const normalizeGroupChatItem = (item = {}) => {
    const id = item.id ?? item.groupId ?? item.group_id ?? item.chatGroupId;
    const groupId = item.groupId ?? item.group_id ?? item.chatGroupId ?? item.id;
    const configInfo = item.configInfo || {
      merchantLogo: item.avatar || item.avatarUrl || item.logo || item.headImg || item.groupAvatar,
    };
    const latestMessageType = getGroupLatestMessageType(item);
    const latestMessage = formatGroupLatestMessage(normalizeGroupLatestMessage(item), latestMessageType);
    return {
      ...item,
      id,
      groupId,
      fromType: item.fromType ?? item.from_type ?? groupChatType,
      unreadCount: Number(item.unread ?? item.unreadCount ?? item.unread_count ?? 0),
      latestMessage,
      lastContent: latestMessage,
      lastMessageContent: latestMessage,
      lastMessageType: latestMessageType,
      configName: item.configName || item.groupName || item.name || item.title,
      name: item.groupName || item.name || item.title || item.configName,
      platform: item.platform || item.typeName || item.source || 'Group Chat',
      configInfo,
    };
  };

  const loadGroupChatList = async ({ selectFirst = false } = {}) => {
    if (!getToken()) return [];
    groupChatLoading.value = true;
    try {
      const res = await getGroupChatList();
      const oldMap = new Map(groupChatList.value.map((item) => [getGroupChatItemKey(item), item]));
      const list = getResponseList(res)
        .map(normalizeGroupChatItem)
        .map((item) => mergeGroupChatItemWithLocalLatest(item, oldMap))
        .filter((item) => item.id != null);
      groupChatList.value = list;
      if (!list.length) {
        activePluginId.value = null;
        fromType.value = '';
        fromId.value = '';
        sessions.value = [];
        clearActiveConversation();
        return list;
      }
      if (selectFirst) {
        const selected = list.find((item) => String(item.id) === String(activePluginId.value)) || list[0];
        await onSelectPlugin(selected);
      }
      return list;
    } catch (e) {
      console.error('获取群聊列表失败:', e);
      return [];
    } finally {
      groupChatLoading.value = false;
    }
  };

  const getMessageGroupKey = (msgData) => {
    const data = msgData?.data && typeof msgData.data === 'object' ? msgData.data : {};
    return String(
      msgData?.groupId ??
      msgData?.group_id ??
      msgData?.chatGroupId ??
      data?.groupId ??
      data?.group_id ??
      data?.chatGroupId ??
      ''
    ).trim();
  };

  const findGroupChatItem = (groupKey) =>
    groupChatList.value.find((item) =>
      String(item.id) === groupKey || String(item.groupId) === groupKey
    ) || null;

  const patchGroupByNewMessage = (groupKey, realMsg, selfMessage) => {
    const target = findGroupChatItem(groupKey);
    if (!target) return false;
    const latestMessage = formatGroupLatestMessage(normalizeGroupLatestMessage(realMsg), realMsg.messageType);
    const next = {
      ...target,
      latestMessage,
      lastContent: latestMessage,
      lastMessageContent: latestMessage,
      lastMessageType: realMsg.messageType,
      lastTime: realMsg.createTime,
    };
    if (!selfMessage) {
      const nextUnread = Number(target.unreadCount ?? target.unread ?? 0) + 1;
      next.unreadCount = nextUnread;
      next.unread = nextUnread;
    }
    groupChatList.value = [
      next,
      ...groupChatList.value.filter((item) => item !== target),
    ];
    return true;
  };

  const handleActiveGroupMessageRead = async (sessionId, selfMessage, groupKey) => {
    const sid = String(sessionId || '');
    try {
      if (sid && !selfMessage) {
        await readSession(sid);
      }
    } catch (error) {
      console.warn('[imService] 群聊已读接口调用失败:', error);
    }
    await loadGroupChatList();
    const target = findGroupChatItem(groupKey);
    if (target) {
      target.unreadCount = 0;
      target.unread = 0;
    }
  };

  const loadGroupMemberProfiles = async (groupId) => {
    if (!groupId) return;
    try {
      const res = await getGroupChatDetail(groupId);
      const detail = res?.data || res || {};
      const members = detail.members || detail.memberList || detail.groupMembers || detail.groupMemberList ||
        detail.users || detail.userList || detail.groupUserList || [];
      if (Array.isArray(members) && members.length) {
        const nextMap = { ...senderNameMap.value };
        members.forEach((m) => {
          const id = String(m.id ?? m.userId ?? m.memberId ?? m.accountId ?? '').trim();
          const name = String(m.nickName || m.nickname || m.userName || m.accountName || m.name || m.account || m.phone || '').trim();
          if (id && name) {
            nextMap[id] = name;
          }
        });
        senderNameMap.value = nextMap;
      }
    } catch (error) {
      console.warn('[imService] 获取群成员详情补齐姓名失败:', error);
    }
  };

  return {
    findGroupChatItem,
    formatGroupLatestMessage,
    getMessageGroupKey,
    handleActiveGroupMessageRead,
    loadGroupChatList,
    loadGroupMemberProfiles,
    patchGroupByNewMessage,
  };
}
