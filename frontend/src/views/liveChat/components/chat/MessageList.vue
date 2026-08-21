<template>
  <div ref="listEl" class="message-container" @scroll="$emit('scroll', $event)">
    <div class="translate-type-tip" aria-label="translate languages">
      <span class="hint-label">接收语言</span>
      <span class="hint-left">{{ receiveLanguageDisplay }}</span>
      <span class="hint-sep" aria-hidden="true">-</span>
      <span class="hint-label">发送语言</span>
      <span class="hint-right">{{ sendLanguageDisplay }}</span>
    </div>
    <div v-if="pagination.loading" class="history-loading-status">
      <i class="el-icon-loading"></i> 正在加载历史记录...
    </div>
    <div v-if="!pagination.hasMore && messages.length > 0" class="history-none-status">
      已显示全部历史记录
    </div>
    <slot />
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, onUpdated, ref } from 'vue';

const props = defineProps({
  pagination: {
    type: Object,
    required: true,
  },
  messages: {
    type: Array,
    default: () => [],
  },
  receiveLanguageDisplay: {
    type: String,
    default: '',
  },
  sendLanguageDisplay: {
    type: String,
    default: '',
  },
  messageListRef: {
    type: Object,
    default: null,
  },
});

defineEmits(['scroll']);

const listEl = ref(null);

const syncExternalRef = () => {
  if (props.messageListRef) {
    props.messageListRef.value = listEl.value;
  }
};

onMounted(syncExternalRef);
onUpdated(syncExternalRef);
onBeforeUnmount(() => {
  if (props.messageListRef?.value === listEl.value) {
    props.messageListRef.value = null;
  }
});
</script>

<style scoped>
.message-container {
  flex: 1;
  min-width: 0;
  padding: 20px;
  overflow-y: auto;
}

.translate-type-tip {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: fit-content;
  min-width: 160px;
  max-width: 100%;
  margin: 0 auto 16px;
  padding: 6px 14px;
  border: 1px solid rgba(0, 0, 0, 0.08);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.1);
  backdrop-filter: blur(12px);
  color: #65676b;
  font-size: 12px;
  line-height: 1.2;
  white-space: nowrap;
  user-select: none;
}

.translate-type-tip .hint-left,
.translate-type-tip .hint-right {
  color: #65676b;
  text-decoration: underline;
}

.translate-type-tip .hint-label {
  color: #8a8f98;
  font-size: 11px;
}

.translate-type-tip .hint-sep {
  color: #a6abb3;
}

.history-loading-status,
.history-none-status {
  text-align: center;
  font-size: 12px;
  color: #909399;
  padding-bottom: 15px;
}
</style>
