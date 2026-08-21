<template>
  <div class="audio-content" :class="{ 'is-self': isSelf }">
    <button type="button" class="wechat-audio-bubble" :class="{ 'is-playing': isChatAudioPlaying(msg) }" @click.stop="toggleChatAudioMessage(msg)">
      <span class="wechat-voice-icon" aria-hidden="true">
        <i></i>
        <i></i>
        <i></i>
      </span>
      <span class="audio-duration-text">{{ getChatAudioDurationText(msg) }}</span>
    </button>
    <audio
      v-if="!hasChatAudioDuration(msg)"
      :src="msg.content"
      preload="metadata"
      class="audio-duration-probe"
      @loadedmetadata="handleChatAudioMetadataLoaded(msg, $event)"
      @click.stop
    ></audio>
  </div>
</template>

<script setup>
defineProps({
  msg: { type: Object, required: true },
  isSelf: { type: Boolean, default: false },
  isChatAudioPlaying: { type: Function, required: true },
  toggleChatAudioMessage: { type: Function, required: true },
  hasChatAudioDuration: { type: Function, required: true },
  getChatAudioDurationText: { type: Function, required: true },
  handleChatAudioMetadataLoaded: { type: Function, required: true },
});
</script>

<style scoped>
.audio-content {
  display: flex;
  align-items: center;
  width: 100%;
  height: 100%;
}

.wechat-audio-bubble {
  display: flex;
  align-items: center;
  width: 100%;
  height: 100%;
  padding: 0 14px;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.audio-content.is-self .wechat-audio-bubble {
  justify-content: flex-end;
}

.audio-content:not(.is-self) .wechat-audio-bubble {
  justify-content: flex-start;
}

.wechat-voice-icon {
  position: relative;
  display: block;
  width: 22px;
  height: 22px;
}

.audio-content.is-self .wechat-voice-icon {
  transform: rotate(180deg);
}

.audio-content:not(.is-self) .wechat-voice-icon {
  transform: none;
}

.wechat-voice-icon::before {
  display: none;
}

.wechat-voice-icon i {
  position: absolute;
  top: 50%;
  display: block;
  transform: translateY(-50%);
}

.wechat-voice-icon i:nth-child(1) {
  width: 4px;
  height: 4px;
  left: 4px;
  background: currentColor;
  border-radius: 50%;
}

.wechat-voice-icon i:nth-child(2) {
  width: 8px;
  height: 10px;
  left: 4px;
  border: 2px solid currentColor;
  border-left: 0;
  border-top-color: transparent;
  border-bottom-color: transparent;
  border-radius: 0 999px 999px 0;
}

.wechat-voice-icon i:nth-child(3) {
  width: 12px;
  height: 16px;
  left: 4px;
  border: 2px solid currentColor;
  border-left: 0;
  border-top-color: transparent;
  border-bottom-color: transparent;
  border-radius: 0 999px 999px 0;
}

.wechat-audio-bubble.is-playing .wechat-voice-icon i {
  animation: wechat-voice-blink 1.05s steps(1, end) infinite;
}

.wechat-audio-bubble.is-playing .wechat-voice-icon i:nth-child(2) {
  animation-delay: 0.18s;
}

.wechat-audio-bubble.is-playing .wechat-voice-icon i:nth-child(3) {
  animation-delay: 0.36s;
}

.audio-duration-text {
  position: absolute;
  top: 50%;
  color: #333333;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  transform: translateY(-50%);
}

.audio-content.is-self .audio-duration-text {
  right: 35%;
  margin-right: 8px;
  color: #fff;
}

.audio-content:not(.is-self) .audio-duration-text {
  left: 35%;
  margin-left: 8px;
}

.audio-duration-probe {
  display: none;
}

@keyframes wechat-voice-blink {
  0%, 100% {
    opacity: 1;
  }
  33% {
    opacity: 0.25;
  }
  66% {
    opacity: 0.65;
  }
}
</style>
