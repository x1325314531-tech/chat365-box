import { computed, ref, watch } from 'vue';

const DEFAULT_MESSAGE_RENDER_LIMIT = 240;

export function useVisibleMessages({
  activeSession,
  handleScroll,
  messages,
  renderLimit = DEFAULT_MESSAGE_RENDER_LIMIT,
}) {
  const renderAllLoadedMessages = ref(false);

  const visibleMessages = computed(() => {
    const list = Array.isArray(messages.value) ? messages.value : [];
    if (renderAllLoadedMessages.value || list.length <= renderLimit) return list;
    return list.slice(-renderLimit);
  });

  const handleMessageListScroll = (event) => {
    if (!renderAllLoadedMessages.value && (event?.target?.scrollTop || 0) <= 80) {
      renderAllLoadedMessages.value = true;
    }
    handleScroll(event);
  };

  watch(
    () => activeSession.value?.id,
    () => {
      renderAllLoadedMessages.value = false;
    }
  );

  return {
    handleMessageListScroll,
    visibleMessages,
  };
}
