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
  profilePlatform: {
    type: String,
    default: 'Messenger',
  },
});

const emit = defineEmits(['close']);

/**
 * Messenger 线程 ID（appId）：纯数字，不做 WhatsApp 的「末段 + 号」规则。
 * 若误收到 whatsapp:... 格式，只取末段数字，避免污染 FB 画像查询。
 */
const parseFbConversationId = (cid) => {
  const raw = String(cid || '').trim();
  if (!raw) return '';

  if (raw.includes(':')) {
    const tail = String(raw.split(':').pop() || '').trim();
    const digits = tail.replace(/\D/g, '');
    return digits.length >= 8 ? digits : tail;
  }

  const head = raw.split('@')[0].trim();
  const digits = head.replace(/\D/g, '');
  if (digits.length >= 8) return digits;
  return head;
};

const fbConversationId = computed(() => parseFbConversationId(props.conversationId));

const personaKey = computed(
  () => `${props.chatId}::${fbConversationId.value}`,
);
</script>

<template>
  <UserPersona
    :key="personaKey"
    :chat-id="chatId"
    :conversation-id="fbConversationId"
    :profile-platform="profilePlatform"
    :card-data="cardData"
    @close="emit('close')"
  />
</template>
