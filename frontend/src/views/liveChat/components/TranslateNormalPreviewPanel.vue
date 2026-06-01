<template>
  <div v-if="visible && text" class="chat365-normal-preview">
    <div class="panel-header">
      <span class="panel-title-wrap">
        <span class="panel-title">翻译预览</span>
        <span class="panel-hint">双击修改；双按Enter发送</span>
      </span>
      <div class="panel-actions">
        <button type="button" class="action-btn" @click="startEdit">编辑</button>
        <button type="button" class="action-btn send-btn" @click="$emit('send')">发送</button>
        <button type="button" class="close-btn" @click="$emit('close')">×</button>
      </div>
    </div>
    <div class="panel-body">
      <div
        ref="textEl"
        class="preview-text"
        :contenteditable="editing"
        title="双击进行修改"
        @dblclick="startEdit"
        @blur="finishEdit"
        @keydown.enter.prevent="onEnter"
      >{{ displayText }}</div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch, nextTick } from 'vue';

const props = defineProps({
  visible: { type: Boolean, default: false },
  text: { type: String, default: '' },
  themeColor: { type: String, default: '#409eff' },
});

const emit = defineEmits(['update:text', 'send', 'close']);

const editing = ref(false);
const textEl = ref(null);
const localText = ref('');

watch(
  () => props.text,
  (val) => {
    localText.value = String(val || '');
  },
  { immediate: true }
);

const displayText = computed(() => localText.value);

const startEdit = async () => {
  editing.value = true;
  await nextTick();
  if (!textEl.value) return;
  textEl.value.focus();
  const range = document.createRange();
  range.selectNodeContents(textEl.value);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
};

const finishEdit = () => {
  if (!textEl.value) return;
  editing.value = false;
  const next = (textEl.value.innerText || '').trim();
  localText.value = next;
  emit('update:text', next);
};

let enterOnce = false;
const onEnter = () => {
  if (!enterOnce) {
    enterOnce = true;
    finishEdit();
    return;
  }
  enterOnce = false;
  finishEdit();
  emit('send');
};

watch(
  () => props.visible,
  (val) => {
    if (!val) {
      editing.value = false;
      enterOnce = false;
    }
  }
);
</script>

<style scoped>
.chat365-normal-preview {
  width: 100%;
  font-family: Helvetica, Arial, sans-serif;
  user-select: none;
  margin-bottom: 8px;
}

.panel-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  padding: 10px 0;
}

.panel-title-wrap {
  flex-shrink: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.panel-title {
  font-size: 12px;
  font-weight: 700;
  color: v-bind(themeColor);
}

.panel-hint {
  font-size: 10px;
  color: #65676b;
  font-weight: 400;
  line-height: 1.2;
  margin-left: 5px;
}

.panel-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.action-btn {
  border: none;
  background: transparent;
  color: v-bind(themeColor);
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  padding: 0;
}

.close-btn {
  border: none;
  background: transparent;
  color: #65676b;
  cursor: pointer;
  font-size: 16px;
  line-height: 16px;
  padding: 0 2px;
}

.panel-body {
  border: 1px solid rgba(64, 158, 255, 0.45);
  background: rgba(64, 158, 255, 0.1);
  border-radius: 10px;
  padding: 9px 10px;
}

.preview-text {
  color: #1c1e21;
  line-height: 1.45;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  min-height: 20px;
  word-break: break-word;
  outline: none;
}

.preview-text[contenteditable='true'] {
  background: #f5f7fa;
  padding: 4px 6px;
  border-radius: 4px;
}
</style>
