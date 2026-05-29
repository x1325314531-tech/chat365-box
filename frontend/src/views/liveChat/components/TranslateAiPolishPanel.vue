<template>
  <div v-if="visible && options.length" class="chat365-ai-polish">
    <div class="panel-header">
      <span class="panel-title-wrap">
        <span class="panel-title">AI翻译润色</span>
        <span class="panel-hint">双击修改译文；双按Enter发送</span>
      </span>
      <div class="panel-actions">
        <button type="button" class="zh-toggle" @click="toggleShowZh">
          <span class="zh-label">显示中文</span>
          <span class="zh-track" :class="{ on: showZh }">
            <span class="zh-knob" />
          </span>
        </button>
        <button type="button" class="close-btn" @click="$emit('close')">×</button>
      </div>
    </div>
    <div class="options-list">
      <div
        v-for="(text, index) in options"
        :key="index"
        class="option-item"
        :class="{ active: index === selectedIndex }"
        @click="selectIndex(index)"
      >
        <div class="option-main">
          <div class="option-title">{{ index === options.length - 1 ? '默认' : `建议${index + 1}` }}</div>
          <div
            class="option-text"
            contenteditable="true"
            :title="'双击修改译文'"
            @click.stop
            @input="onOptionInput(index, $event)"
            @dblclick.stop
          >{{ text }}</div>
          <div v-if="showZh" class="zh-row">
            <template v-if="zhLines[index]?.status === 'loading'">
              <span class="zh-loading">翻译中…</span>
            </template>
            <template v-else-if="zhLines[index]?.status === 'ok'">
              <span class="zh-text">{{ zhLines[index].text }}</span>
            </template>
            <template v-else-if="zhLines[index]?.status === 'error'">
              <button type="button" class="zh-retry" @click.stop="$emit('retry-zh', index)">重试</button>
              <span class="zh-error">{{ zhLines[index].msg || '翻译失败' }}</span>
            </template>
          </div>
        </div>
        <button type="button" class="send-btn" :class="{ active: index === selectedIndex }" @click.stop="$emit('send', index)">
          发送
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
const props = defineProps({
  visible: { type: Boolean, default: false },
  options: { type: Array, default: () => [] },
  selectedIndex: { type: Number, default: 0 },
  showZh: { type: Boolean, default: false },
  zhLines: { type: Array, default: () => [] },
  themeColor: { type: String, default: '#409eff' },
});

const emit = defineEmits(['update:selectedIndex', 'update:options', 'update:showZh', 'send', 'close', 'retry-zh']);

const selectIndex = (index) => {
  emit('update:selectedIndex', index);
};

const toggleShowZh = () => {
  emit('update:showZh', !props.showZh);
};

const onOptionInput = (index, event) => {
  const next = [...props.options];
  next[index] = (event.target?.innerText || '').trim();
  emit('update:options', next);
};
</script>

<style scoped>
.chat365-ai-polish {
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
}

.panel-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 20px;
  flex-shrink: 0;
}

.zh-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  border: none;
  background: transparent;
  cursor: pointer;
  padding: 0;
}

.zh-label {
  font-size: 11px;
  color: #65676b;
  white-space: nowrap;
}

.zh-track {
  width: 36px;
  height: 20px;
  border-radius: 10px;
  background: #ccc;
  position: relative;
  transition: background 0.2s;
}

.zh-track.on {
  background: v-bind(themeColor);
}

.zh-knob {
  position: absolute;
  left: 2px;
  top: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.2s;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
}

.zh-track.on .zh-knob {
  transform: translateX(16px);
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

.options-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: min(58vh, 460px);
  overflow: auto;
}

.option-item {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 10px;
  border: 1px solid rgba(0, 0, 0, 0.08);
  background: #fff;
  color: #1c1e21;
  border-radius: 10px;
  padding: 8px 9px;
  line-height: 1.45;
  cursor: pointer;
  transition: all 0.14s ease;
}

.option-item.active {
  border-color: rgba(64, 158, 255, 0.45);
  background: rgba(64, 158, 255, 0.1);
}

.option-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.option-title {
  font-size: 11px;
  color: #65676b;
  font-weight: 600;
}

.option-item.active .option-title {
  color: v-bind(themeColor);
}

.option-text {
  font-size: 13px;
  word-break: break-word;
  min-height: 20px;
  color: #1c1e21;
  line-height: 1.45;
  font-weight: 500;
  outline: none;
}

.zh-row {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid rgba(0, 0, 0, 0.06);
  font-size: 12px;
  line-height: 1.45;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.zh-loading {
  color: #65676b;
}

.zh-text {
  color: #1c1e21;
}

.zh-error {
  font-size: 11px;
  color: #e41e3f;
}

.zh-retry {
  border: none;
  outline: none;
  cursor: pointer;
  border-radius: 8px;
  padding: 5px;
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: #25d366;
  color: #fff;
  font-size: 11px;
}

.send-btn {
  flex-shrink: 0;
  align-self: center;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  max-height: 45px;
  padding: 6px 14px;
  border: 1px solid rgba(64, 158, 255, 0.4);
  background: #fff;
  color: v-bind(themeColor);
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  white-space: nowrap;
  box-sizing: border-box;
}

.send-btn.active {
  background: v-bind(themeColor);
  color: #fff;
}
</style>
