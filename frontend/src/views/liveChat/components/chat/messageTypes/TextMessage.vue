<template>
  <div class="text-content" :class="{ 'is-revoked': msg.messageStatus == 2 }">
    <template v-if="msg.translatedContent">
      <div class="origin-text">{{ meta.originText }}</div>
      <div class="translated-text">
        <template v-if="meta.isSelf">
          <div class="translate-line">
            <svg class="translate-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22Z"/><path d="M9 15L11 9L13 15"/><path d="M9.5 13H12.5"/></svg>
            <span class="translate-value">{{ msg.content }}</span>
          </div>
        </template>
        <template v-else>
          <div class="translate-line">
            <svg class="translate-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/></svg>
            <span class="translate-value">{{ msg.translatedContent }}</span>
          </div>
        </template>
      </div>
    </template>
    <template v-else>
      {{ msg.content }}
    </template>
  </div>
</template>

<script setup>
defineProps({
  msg: { type: Object, required: true },
  meta: { type: Object, required: true },
});
</script>

<style scoped>
.text-content {
  font-size: 14px;
  line-height: 1.6;
  word-break: break-all;
}

.text-content .translate-line {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.text-content .translate-icon {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  opacity: 0.85;
}

.text-content .translate-value {
  word-break: break-all;
}

.text-content.is-revoked {
  text-decoration: line-through;
  opacity: 0.8;
}

.origin-text {
  margin-bottom: 4px;
}

.translated-text {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed rgba(0, 0, 0, 0.05);
  font-size: 13px;
  opacity: 0.85;
}
</style>
