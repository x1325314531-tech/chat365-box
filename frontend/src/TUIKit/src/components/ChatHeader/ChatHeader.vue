<script setup lang="ts">
import { computed, inject } from 'vue';
import { ChatHeaderUI } from './ChatHeaderUI';
import { useChatHeader } from './hooks/useChatHeader';

defineOptions({
  name: 'ChatHeader',
});

interface ChatHeaderProps {
  /** Custom title, if not provided, will use conversation info */
  title?: string;
  /** Custom avatar image URL */
  avatarUrl?: string;
  /** Whether to show user status */
  enableUserStatus?: boolean;
  /** Whether to show call features */
  enableCall?: boolean;
}

const props = withDefaults(defineProps<ChatHeaderProps>(), {
  title: undefined,
  avatarUrl: undefined,
  enableUserStatus: false,
  enableCall: false,
});

const channel = inject('channel', 'default') as string;

const {
  isSystem,
  isGroup,
  isC2CFriend,
  isOnline,
  title: expectedTitle,
  avatar: expectedAvatar,
} = useChatHeader(channel);

const finalTitle = computed(() => props.title || expectedTitle.value || '');
const finalAvatar = computed(() => props.avatarUrl || expectedAvatar.value);
</script>

<template>
  <ChatHeaderUI
    :isGroup="isGroup"
    :title="finalTitle"
    :avatar="finalAvatar"
    :isSystem="isSystem"
    :isC2CFriend="isC2CFriend"
    :isOnline="isOnline"
    :enableUserStatus="enableUserStatus"
    :enableCall="enableCall"
  >
    <template #ChatHeaderLeft>
      <slot name="ChatHeaderLeft" />
    </template>
    <template #ChatHeaderRight>
      <slot name="ChatHeaderRight" />
    </template>
  </ChatHeaderUI>
</template>
