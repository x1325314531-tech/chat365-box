import { computed, onMounted } from 'vue';
import type { ComputedRef } from 'vue';
import {
  ContactOnlineStatus,
  ConversationType,
  DEFAULT_USER_AVATAR,
  DEFAULT_GROUP_AVATAR_COMMON,
  useChatContext,
  ContactStore,
} from 'tuikit-atomicx-vue3/chat';
import type { ConversationInfo } from 'tuikit-atomicx-vue3/chat';

interface UseChatHeaderReturn {
  /** im avatar can't be undefined */
  avatar: ComputedRef<string>;
  /** whether is group conversation */
  isGroup: ComputedRef<boolean>;
  /** whether is system conversation */
  isSystem: ComputedRef<boolean | undefined>;
  /** im title */
  title: ComputedRef<string | undefined>;
  /** whether the C2C peer is a friend */
  isC2CFriend: ComputedRef<boolean>;
  /** whether the C2C friend is online */
  isOnline: ComputedRef<boolean>;
}

function getC2CUserID(conversation: ConversationInfo | undefined) {
  if (!conversation || conversation.type !== ConversationType.C2C) {
    return undefined;
  }
  return conversation.conversationID.replace(/^C2C/, '');
}

function useChatHeader(channel = 'default'): UseChatHeaderReturn {
  // Use the chat context as the reactive source so SDK-pushed conversation
  // updates are reflected without requiring setActiveConversation again.
  const { activeConversation } = useChatContext(channel);
  const { friendList, loadFriends } = ContactStore();

  onMounted(() => {
    if (friendList.value.length === 0) {
      loadFriends();
    }
  });

  const friendOnlineStatus = computed(() => {
    const userID = getC2CUserID(activeConversation.value);
    const friend = userID ? friendList.value.find(item => item.userID === userID) : undefined;
    const isFriend = Boolean(friend?.isFriend);

    return {
      isC2CFriend: isFriend,
      isOnline: isFriend && friend?.onlineStatus === ContactOnlineStatus.Online,
    };
  });

  const isC2CFriend = computed(() => friendOnlineStatus.value.isC2CFriend);
  const isOnline = computed(() => friendOnlineStatus.value.isOnline);

  const isSystemConversation = computed(() => {
    if (!activeConversation.value) {
      return undefined;
    }
    return activeConversation.value.type === ConversationType.Unknown;
  });

  const title = computed(() => {
    if (!activeConversation.value) {
      return undefined;
    }
    if (isSystemConversation.value) {
      return 'System Notice';
    }
    return activeConversation.value.title || activeConversation.value.conversationID ||'';
  });

  const avatar = computed(() => {
    if (!activeConversation.value) {
      return '';
    }
    if (isSystemConversation.value) {
      return '';
    }
    const { type, avatarURL } = activeConversation.value;
    if (type === ConversationType.C2C) {
      return avatarURL || DEFAULT_USER_AVATAR;
    }
    if (type === ConversationType.Group) {
      return avatarURL || DEFAULT_GROUP_AVATAR_COMMON;
    }
    return '';
  });

  const isGroup = computed(() =>
    activeConversation.value?.type === ConversationType.Group,
  );

  return {
    title,
    avatar,
    isGroup,
    isSystem: isSystemConversation,
    isC2CFriend,
    isOnline,
  };
}

export {
  useChatHeader,
};

export type {
  UseChatHeaderReturn,
};
