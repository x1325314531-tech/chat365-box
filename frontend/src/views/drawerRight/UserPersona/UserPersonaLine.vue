<script setup>
import { computed } from 'vue';
import UserPersona from './index.vue';

const props = defineProps({
  chatId: {
    type: String,
    required: true,
  },
  conversationId: {
    type: String,
    default: '',
  },
  cardData: {
    type: Object,
    default: () => ({}),
  },
});

const emit = defineEmits(['close']);

// Line 会话 ID 直接作为画像 appId，不能套用 WhatsApp 的手机号或 Messenger 的纯数字转换规则。
const lineConversationId = computed(() => String(props.conversationId || '').trim());
const personaKey = computed(() => `${props.chatId}::${lineConversationId.value}`);
</script>

<template>
  <UserPersona
    :key="personaKey"
    :chat-id="chatId"
    :conversation-id="lineConversationId"
    profile-platform="Line"
    :card-data="cardData"
    @close="emit('close')"
  />
</template>
