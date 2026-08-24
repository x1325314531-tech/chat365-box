import { onMounted } from 'vue';
import { useVisibleMessages } from './useVisibleMessages';

export function useChatScroll({
  activeSession,
  domRefs,
  handleScroll,
  messages,
} = {}) {
  const messageListRefHolder = { value: null };

  const {
    handleMessageListScroll,
    visibleMessages,
  } = useVisibleMessages({
    activeSession,
    handleScroll,
    messages,
  });

  onMounted(() => {
    if (domRefs) {
      domRefs.messageList = messageListRefHolder;
    }
  });

  return {
    handleMessageListScroll,
    messageListRefHolder,
    visibleMessages,
  };
}
