import { ref } from 'vue';
import { formatAudioDuration, getChatAudioKey, getRawAudioDuration } from '../utils/chatAudioHelpers';

export function useChatAudioPlayback() {
  const playingAudioKey = ref('');
  const audioDurationMap = ref({});
  let chatAudioPlayer = null;

  const getChatAudioDurationText = (msg) => {
    const rawText = formatAudioDuration(getRawAudioDuration(msg));
    if (rawText) return rawText;
    return audioDurationMap.value[getChatAudioKey(msg)] || '--:--';
  };

  const hasChatAudioDuration = (msg) => getChatAudioDurationText(msg) !== '--:--';

  const setChatAudioDuration = (msg, duration) => {
    const text = formatAudioDuration(duration);
    if (!text) return;
    const key = getChatAudioKey(msg);
    if (audioDurationMap.value[key] === text) return;
    audioDurationMap.value[key] = text;
  };

  const handleChatAudioMetadataLoaded = (msg, event) => {
    setChatAudioDuration(msg, event?.target?.duration);
  };

  const stopChatAudioMessage = () => {
    if (chatAudioPlayer) {
      chatAudioPlayer.pause();
      chatAudioPlayer.removeAttribute('src');
      chatAudioPlayer.load();
      chatAudioPlayer = null;
    }
    playingAudioKey.value = '';
  };

  const isChatAudioPlaying = (msg) => playingAudioKey.value === getChatAudioKey(msg);

  const toggleChatAudioMessage = async (msg) => {
    const url = String(msg?.content || '').trim();
    if (!url) return;
    const key = getChatAudioKey(msg);
    if (playingAudioKey.value === key && chatAudioPlayer) {
      stopChatAudioMessage();
      return;
    }

    stopChatAudioMessage();
    const audio = new Audio(url);
    chatAudioPlayer = audio;
    playingAudioKey.value = key;

    audio.addEventListener('loadedmetadata', () => setChatAudioDuration(msg, audio.duration), { once: true });
    audio.addEventListener('ended', stopChatAudioMessage, { once: true });
    audio.addEventListener('error', stopChatAudioMessage, { once: true });

    try {
      await audio.play();
    } catch (error) {
      console.error('[ChatWindow] play audio failed:', error);
      stopChatAudioMessage();
    }
  };

  return {
    getChatAudioDurationText,
    handleChatAudioMetadataLoaded,
    hasChatAudioDuration,
    isChatAudioPlaying,
    stopChatAudioMessage,
    toggleChatAudioMessage,
  };
}
