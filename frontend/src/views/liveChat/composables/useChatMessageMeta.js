import { computed } from 'vue';
import { getChatFileName, getMaskedFileNameParts } from '../utils/chatFileHelpers';
import { buildFallbackMessageMeta, buildMessageMeta } from '../utils/chatMessageMetaHelpers';
import { getReadNamesText } from '../utils/chatReadReceiptHelpers';

const splitAccountIds = (value) => {
  if (Array.isArray(value)) {
    return value.map((id) => String(id || '').trim()).filter(Boolean);
  }
  const raw = String(value ?? '').trim();
  if (!raw) return [];
  return raw.split(/[,\uFF0C\s]+/).map((id) => id.trim()).filter(Boolean);
};

export const useChatMessageMeta = ({
  activeSession,
  getMessageReadAccounts,
  getMessageUnreadAccounts,
  getMsgAvatarLabel,
  getMsgAvatarTheme,
  getMsgAvatarTitle,
  getReaderDisplayName,
  isAllGroupMembersRead,
  isGroupChatActive,
  isMessageRead,
  isSelf,
  senderNameMap,
  userInfo,
  visibleMessages,
}) => {
  const isMultipartServiceMessage = (msg) => {
    const senderId = String(msg?.sendId || '').trim();
    const multipartServiceId = activeSession.value?.multipartServiceId;
    if (!senderId || multipartServiceId === null || multipartServiceId === undefined) return false;

    if (Array.isArray(multipartServiceId)) {
      return multipartServiceId.some((id) => String(id || '').trim() === senderId);
    }

    const raw = String(multipartServiceId).trim();
    if (!raw) return false;
    return splitAccountIds(raw).some((id) => id === senderId) || raw.includes(senderId);
  };

  const messageMetaMap = computed(() => {
    const map = new Map();
    const metaOptions = {
      activeSession: activeSession.value,
      getChatFileName,
      getMaskedFileNameParts,
      getMessageReadAccounts,
      getMessageUnreadAccounts,
      getMsgAvatarLabel,
      getMsgAvatarTheme,
      getMsgAvatarTitle,
      getReadNamesText,
      getReaderDisplayName,
      isAllGroupMembersRead,
      isGroupChatActive: isGroupChatActive.value,
      isMessageRead,
      isMultipartServiceMessage,
      isSelf,
      senderNameMap: senderNameMap.value,
      userInfo: userInfo.value,
    };
    visibleMessages.value.forEach((msg) => {
      map.set(msg, buildMessageMeta(msg, metaOptions));
    });
    return map;
  });

  const getMessageMeta = (msg) => messageMetaMap.value.get(msg) || buildFallbackMessageMeta(msg, {
    getChatFileName,
    getMaskedFileNameParts,
    getMsgAvatarLabel,
    getMsgAvatarTheme,
    getMsgAvatarTitle,
    isSelf,
  });

  return {
    getMessageMeta,
    isMultipartServiceMessage,
  };
};
