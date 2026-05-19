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

const parseXConversationId = (cid) => {
  const raw = String(cid || '').trim();
  if (!raw) return '';
  if (raw.includes('/')) {
    const parts = raw.split('/').filter(Boolean);
    return String(parts[parts.length - 1] || '').trim();
  }
  return raw;
};

const xConversationId = computed(() => parseXConversationId(props.conversationId));

const personaKey = computed(() => `${props.chatId}::${xConversationId.value}`);
</script>

<template>
  <UserPersona
    :key="personaKey"
    :chat-id="chatId"
    :conversation-id="xConversationId"
    profile-platform="X"
    :card-data="cardData"
    @close="emit('close')"
  />
</template>
