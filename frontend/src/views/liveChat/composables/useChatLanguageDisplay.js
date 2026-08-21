import { computed } from 'vue';
import { getLanguageDisplayName } from '../utils/chatLanguageHelpers';

export function useChatLanguageDisplay({
  languageOptions,
  translateConfigNew,
}) {
  const receiveLanguageDisplay = computed(() =>
    getLanguageDisplayName(translateConfigNew.value?.receiveSettings?.rec_LanguageTarget || 'zh', languageOptions.value)
  );

  const sendLanguageDisplay = computed(() =>
    getLanguageDisplayName(translateConfigNew.value?.sendSettings?.send_languageTarget || 'en', languageOptions.value)
  );

  return {
    receiveLanguageDisplay,
    sendLanguageDisplay,
  };
}
