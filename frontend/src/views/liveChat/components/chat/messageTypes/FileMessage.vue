<template>
  <div
    class="file-content"
    :class="{ 'is-self': isSelf }"
    role="button"
    tabindex="0"
    @click.stop="downloadChatFile(msg)"
    @keydown.enter.prevent.stop="downloadChatFile(msg)"
    @keydown.space.prevent.stop="downloadChatFile(msg)"
  >
    <div class="file-info">
      <span class="file-type-icon" aria-hidden="true">
        <el-icon><Paperclip /></el-icon>
      </span>
      <span class="file-name" :title="meta.fileFullName">
        <span class="file-name-main">{{ meta.fileName }}</span>
        <span class="file-name-ext">{{ meta.fileExtName }}</span>
      </span>
    </div>
    <el-button link class="file-download-btn" :title="downloadText" :aria-label="downloadText" @click.stop="downloadChatFile(msg)">
      <el-icon><Download /></el-icon>
    </el-button>
  </div>
</template>

<script setup>
import { Download, Paperclip } from '@element-plus/icons-vue';

defineProps({
  msg: { type: Object, required: true },
  meta: { type: Object, required: true },
  isSelf: { type: Boolean, default: false },
  downloadChatFile: { type: Function, required: true },
});

const downloadText = '\u4e0b\u8f7d\u6587\u4ef6';
</script>

<style scoped>
.file-content {
  display: flex;
  align-items: center;
  width: 260px;
  max-width: 100%;
  height: 34px;
  box-sizing: border-box;
  padding: 0 4px 0 0;
  cursor: pointer;
  user-select: none;
}

.file-info {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  height: 100%;
}

.file-type-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 26px;
  width: 26px;
  height: 26px;
  margin-right: 9px;
  border-radius: 6px;
  background: #5a8cff;
  color: #fff;
  font-size: 16px;
  box-shadow: inset 0 -1px 0 rgba(0, 0, 0, 0.08);
}

.file-name {
  display: inline-flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  max-width: 100%;
  color: #111827;
  font-size: 14px;
  line-height: 20px;
  white-space: nowrap;
}

.file-name-main {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-name-ext {
  flex: 0 0 auto;
  margin-left: 2px;
  white-space: nowrap;
}

.file-content.is-self .file-name {
  color: #fff;
}

.file-download-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 28px;
  width: 28px;
  height: 28px;
  margin-left: 8px;
  padding: 0;
  border: 0;
  color: #8a96a8;
  font-size: 21px;
}

.file-content.is-self .file-download-btn {
  color: #fff;
}

.file-content:hover .file-download-btn,
.file-content:focus-visible .file-download-btn {
  color: #409eff;
}

.file-content.is-self:hover .file-download-btn,
.file-content.is-self:focus-visible .file-download-btn {
  color: #fff;
}
</style>
