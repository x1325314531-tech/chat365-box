import { ref } from 'vue';
import { EmojiIndex } from 'emoji-mart-vue-fast/src';
import data from 'emoji-mart-vue-fast/data/all.json';
import 'emoji-mart-vue-fast/css/emoji-mart.css';

export function useMessageInput({
  activeSession,
  domRefs,
  messageText,
  onWarning,
} = {}) {
  const previewInput = ref(null);
  const emojiPickerVisible = ref(false);
  const emojiIndex = new EmojiIndex(data);

  if (domRefs) {
    domRefs.previewInput = previewInput;
  }

  const sendEmojiSticker = (emoji) => {
    if (!activeSession.value?.user2Id) {
      onWarning?.('\u8bf7\u5148\u63a5\u5165\u4f1a\u8bdd');
      return;
    }
    const content = String(emoji?.native || emoji?.colons || emoji || '').trim();
    messageText.value += content;
    emojiPickerVisible.value = false;
  };

  return {
    emojiIndex,
    emojiPickerVisible,
    previewInput,
    sendEmojiSticker,
  };
}
