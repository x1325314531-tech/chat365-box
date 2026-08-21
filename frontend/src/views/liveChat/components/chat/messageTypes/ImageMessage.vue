<template>
  <div class="image-message-content" :class="{ 'is-self': isSelf }">
    <el-image :src="msg.content" :preview-src-list="meta.previewSrcList" class="img-content" fit="cover">
      <template #placeholder>
        <div class="image-slot is-loading">
          <Loading class="image-loading-icon" />
        </div>
      </template>
      <template #error>
        <div class="image-slot"><i class="el-icon-picture"></i></div>
      </template>
    </el-image>
    <div class="image-translate-panel">
      <button
        type="button"
        class="image-translate-btn"
        :class="{ 'is-loading': translationState.status === 'loading' }"
        :disabled="translationState.status === 'loading'"
        :title="imageTranslateText"
        @click.stop="handleTranslateImageMessage(msg)"
      >
        <svg class="image-translate-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/>
        </svg>
        <span>{{ translationState.status === 'loading' ? translatingText : imageTranslateText }}</span>
      </button>
      <div v-if="translationState.status === 'success'" class="image-translate-result">
        {{ translationState.text }}
      </div>
      <div v-else-if="translationState.status === 'error'" class="image-translate-error">
        {{ translationState.msg || imageTranslateFailedText }}
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { Loading } from '@element-plus/icons-vue';

const props = defineProps({
  msg: { type: Object, required: true },
  meta: { type: Object, required: true },
  isSelf: { type: Boolean, default: false },
  handleTranslateImageMessage: { type: Function, required: true },
  getImageTranslationState: { type: Function, required: true },
});

const imageTranslateText = '\u56fe\u7247\u7ffb\u8bd1';
const translatingText = '\u7ffb\u8bd1\u4e2d...';
const imageTranslateFailedText = '\u56fe\u7247\u7ffb\u8bd1\u5931\u8d25';

const translationState = computed(() => props.getImageTranslationState(props.msg));
</script>

<style scoped>
.image-message-content {
  max-width: 240px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.image-message-content.is-self {
  align-items: flex-end;
}

.img-content {
  max-width: 240px;
  border-radius: 4px;
  display: block;
  overflow: hidden;
  background: #f3f5f7;
}

.image-message-content.is-self .img-content {
  border: 10px solid #409eff;
  border-radius: 8px;
  background: #409eff;
  box-sizing: content-box;
}

.image-translate-panel {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  max-width: 240px;
}

.image-message-content.is-self .image-translate-panel {
  align-items: flex-end;
}

.image-translate-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  max-width: 100%;
  padding: 0 8px;
  border: 0;
  border-radius: 12px;
  background: rgba(64, 158, 255, 0.12);
  color: #1677ff;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}

.image-translate-btn:hover {
  background: rgba(64, 158, 255, 0.2);
}

.image-translate-btn:disabled {
  cursor: default;
  opacity: 0.75;
}

.image-translate-btn.is-loading .image-translate-icon {
  animation: image-loading-spin 0.9s linear infinite;
}

.image-translate-icon {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
}

.image-translate-result,
.image-translate-error {
  width: 100%;
  box-sizing: border-box;
  padding: 7px 9px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.45;
  word-break: break-word;
  white-space: pre-wrap;
}

.image-translate-result {
  background: #f5f8ff;
  color: #303133;
}

.image-translate-error {
  background: #fff1f0;
  color: #f56c6c;
}

.image-slot {
  width: 240px;
  height: 160px;
  max-width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  background: linear-gradient(135deg, #f6f8fa 0%, #eef1f5 100%);
  color: #a8abb2;
}

.image-slot.is-loading {
  position: relative;
}

.image-slot.is-loading::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.65), transparent);
  transform: translateX(-100%);
  animation: image-loading-sweep 1.2s ease-in-out infinite;
}

.image-loading-icon {
  width: 22px;
  height: 22px;
  z-index: 1;
  animation: image-loading-spin 0.9s linear infinite;
}

@keyframes image-loading-spin {
  to { transform: rotate(360deg); }
}

@keyframes image-loading-sweep {
  to { transform: translateX(100%); }
}
</style>
