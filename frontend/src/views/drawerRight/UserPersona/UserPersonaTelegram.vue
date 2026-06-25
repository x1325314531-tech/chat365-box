<script setup>
import { computed } from 'vue';
import UserPersona from './index.vue';

const props = defineProps({
  chatId: { type: String, required: true },
  conversationId: { type: String, default: '' },
  cardData: { type: Object, default: () => ({}) },
});

const emit = defineEmits(['close']);

const telegramConversationId = computed(() => String(props.conversationId || '').trim());
const personaKey = computed(() => `${props.chatId}::${telegramConversationId.value}`);
</script>

<template>
  <UserPersona
    :key="personaKey"
    :chat-id="chatId"
    :conversation-id="telegramConversationId"
    profile-platform="Telegram"
    :card-data="{ phone_number: telegramConversationId, ...cardData }"
    @close="emit('close')"
  />
</template>
