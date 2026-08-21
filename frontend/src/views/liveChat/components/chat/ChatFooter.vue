<template>
  <div class="chat-footer">
    <div class="footer-preview">
      <TranslateNormalPreviewPanel
        :visible="normalPreviewVisible"
        v-model:text="normalPreviewTextModel"
        theme-color="#409eff"
        @send="sendFromNormalPreviewPanel"
        @close="closeNormalPreviewPanel"
      />
      <TranslateAiPolishPanel
        :visible="aiPolishVisible"
        v-model:options="aiPolishOptionsModel"
        v-model:selected-index="aiPolishSelectedIndexModel"
        :show-zh="aiPolishShowZh"
        :zh-lines="aiPolishZhLines"
        theme-color="#409eff"
        @send="sendFromAiPolishPanel"
        @close="closeAiPolishPanel"
        @retry-zh="retryAiPolishZhLine"
        @update:show-zh="handleAiPolishShowZhUpdate"
      />
    </div>
    <div class="footer-fy-type">
      <FyTypeSelector
        v-model="fyTypeModel"
        theme-color="#409eff"
        @change="handleFyTypeChange"
        @gear-click="handleFyTypeGearClick"
      />
    </div>
    <div class="footer-body">
      <div class="footer-tools">
        <el-upload
          :action="uploadUrl"
          :headers="headers"
          :show-file-list="false"
          :before-upload="() => handleUploadStart('1')"
          :on-success="(res) => handleUploadSuccess(res, '1')"
          :on-error="() => handleUploadError('1')"
          :disabled="uploadingImage"
          name="file"
          accept="image/png, image/jpeg, image/gif, image/jpg"
        >
          <el-icon :class="{ 'is-loading': uploadingImage }" :title="uploadingImage ? '图片上传中...' : '图片'" :size="20">
            <component :is="uploadingImage ? Loading : Picture" />
          </el-icon>
        </el-upload>
        <el-popover
          v-model:visible="emojiPickerVisibleModel"
          placement="top-start"
          trigger="click"
          popper-class="emoji-popover"
        >
          <Picker
            v-if="emojiPickerVisible"
            :data="emojiIndex"
            set="apple"
            :native="true"
            :show-preview="false"
            :show-skin-tones="false"
            :emoji-size="20"
            :per-line="8"
            :picker-styles="{ height: '300px' }"
            title=""
            @select="sendEmojiSticker"
          />
          <template #reference>
            <button type="button" title="表情包" class="tool-icon emoji-tool">
              <svg class="emoji-svg-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8" />
                <circle cx="9" cy="10" r="1.15" fill="currentColor" />
                <circle cx="15" cy="10" r="1.15" fill="currentColor" />
                <path d="M8.2 14.1c.9 1.45 2.15 2.15 3.8 2.15s2.9-.7 3.8-2.15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
              </svg>
            </button>
          </template>
        </el-popover>
        <el-icon
          :title="isRecordingVoice ? `停止录音 ${recordingDurationText}` : '录制语音'"
          :size="20"
          class="tool-icon voice-tool"
          :class="{ 'is-recording': isRecordingVoice, 'is-loading': uploadingVoice }"
          @click="toggleVoiceRecording"
        >
          <component :is="uploadingVoice ? Loading : Microphone" />
        </el-icon>
        <el-upload
          :action="uploadUrl"
          :headers="headers"
          :show-file-list="false"
          :before-upload="handleVideoUploadStart"
          :on-success="handleVideoUploadSuccess"
          :on-error="handleVideoUploadError"
          :disabled="uploadingVideo"
          name="file"
          accept="video/*"
        >
          <el-icon
            :title="uploadingVideo ? '视频上传中...' : '视频'"
            :size="20"
            class="tool-icon"
            :class="{ 'is-loading': uploadingVideo }"
          >
            <component :is="uploadingVideo ? Loading : VideoCamera" />
          </el-icon>
        </el-upload>
        <el-upload
          :action="uploadUrl"
          :headers="headers"
          :show-file-list="false"
          :before-upload="handleFileUploadStart"
          :on-success="handleFileUploadSuccess"
          :on-error="handleFileUploadError"
          :disabled="uploadingFile"
          name="file"
        >
          <el-icon
            :title="uploadingFile ? '文件上传中...' : '文件'"
            :size="20"
            class="folder-icon"
            :class="{ 'is-loading': uploadingFile }"
          >
            <component :is="uploadingFile ? Loading : FolderAdd" />
          </el-icon>
        </el-upload>
      </div>
      <div class="footer-input">
        <div v-if="!isGroupChatActive && !activeSession?.user2Id" class="input-lock-mask">
          <el-button type="success" round size="large" @click="handleAccept">立即接线以发送消息</el-button>
        </div>
        <textarea
          :value="messageText"
          placeholder="请输入消息内容..."
          @input="handleTextInput"
          @keydown.enter.prevent="sendTextMessage"
        ></textarea>

        <div v-if="translatingInput" class="translating-tip">
          <el-icon class="translating-tip-icon is-loading" :size="20">
            <Loading />
          </el-icon>
          <span>{{ translateSettingForm?.fyType === 6 ? '润色中' : '翻译中' }}...</span>
        </div>
      </div>
      <div class="footer-bottom" :class="{ 'is-group-chat': isGroupChatActive }">
        <span v-if="!isGroupChatActive" class="status-indicator" :class="serviceConnectionStatus" :title="serviceConnectionTooltip">{{
          serviceConnectionText
        }}</span>
        <el-button type="primary" size="large" :disabled="sendButtonDisabled" :title="sendButtonTitle" @click="sendTextMessage">
          发送(Enter)
        </el-button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { Loading, Picture, FolderAdd, Microphone, VideoCamera } from '@element-plus/icons-vue';
import { Picker } from 'emoji-mart-vue-fast/src';
import FyTypeSelector from '../translation/FyTypeSelector.vue';
import TranslateNormalPreviewPanel from '../translation/TranslateNormalPreviewPanel.vue';
import TranslateAiPolishPanel from '../translation/TranslateAiPolishPanel.vue';

const props = defineProps({
  activeSession: { type: Object, default: null },
  translateSettingForm: { type: Object, required: true },
  uploadUrl: { type: String, default: '' },
  headers: { type: Object, default: () => ({}) },
  uploadingImage: { type: Boolean, default: false },
  emojiIndex: { type: Object, required: true },
  emojiPickerVisible: { type: Boolean, default: false },
  isRecordingVoice: { type: Boolean, default: false },
  recordingDurationText: { type: String, default: '00:00' },
  uploadingVoice: { type: Boolean, default: false },
  uploadingVideo: { type: Boolean, default: false },
  uploadingFile: { type: Boolean, default: false },
  isGroupChatActive: { type: Boolean, default: false },
  messageText: { type: String, default: '' },
  translatingInput: { type: Boolean, default: false },
  serviceConnectionStatus: { type: String, default: '' },
  serviceConnectionTooltip: { type: String, default: '' },
  serviceConnectionText: { type: String, default: '' },
  sendButtonDisabled: { type: Boolean, default: false },
  sendButtonTitle: { type: String, default: '' },
  normalPreviewVisible: { type: Boolean, default: false },
  normalPreviewText: { type: String, default: '' },
  aiPolishVisible: { type: Boolean, default: false },
  aiPolishOptions: { type: Array, default: () => [] },
  aiPolishSelectedIndex: { type: Number, default: 0 },
  aiPolishShowZh: { type: Boolean, default: false },
  aiPolishZhLines: { type: Array, default: () => [] },
  handleUploadStart: { type: Function, required: true },
  handleUploadSuccess: { type: Function, required: true },
  handleUploadError: { type: Function, required: true },
  sendEmojiSticker: { type: Function, required: true },
  toggleVoiceRecording: { type: Function, required: true },
  handleVideoUploadStart: { type: Function, required: true },
  handleVideoUploadSuccess: { type: Function, required: true },
  handleVideoUploadError: { type: Function, required: true },
  handleFileUploadStart: { type: Function, required: true },
  handleFileUploadSuccess: { type: Function, required: true },
  handleFileUploadError: { type: Function, required: true },
  handleAccept: { type: Function, required: true },
  handleMessageInputChange: { type: Function, required: true },
  sendTextMessage: { type: Function, required: true },
  handleFyTypeChange: { type: Function, required: true },
  handleFyTypeGearClick: { type: Function, required: true },
  sendFromNormalPreviewPanel: { type: Function, required: true },
  sendFromAiPolishPanel: { type: Function, required: true },
  closeNormalPreviewPanel: { type: Function, required: true },
  closeAiPolishPanel: { type: Function, required: true },
  retryAiPolishZhLine: { type: Function, required: true },
  handleAiPolishShowZhChange: { type: Function, required: true },
});

const emit = defineEmits([
  'update:messageText',
  'update:emojiPickerVisible',
  'update:normalPreviewText',
  'update:aiPolishOptions',
  'update:aiPolishSelectedIndex',
  'update:aiPolishShowZh',
  'update:fyType',
]);

const messageTextModel = computed({
  get: () => props.messageText,
  set: (value) => emit('update:messageText', value),
});

const emojiPickerVisibleModel = computed({
  get: () => props.emojiPickerVisible,
  set: (value) => emit('update:emojiPickerVisible', value),
});

const normalPreviewTextModel = computed({
  get: () => props.normalPreviewText,
  set: (value) => emit('update:normalPreviewText', value),
});

const aiPolishOptionsModel = computed({
  get: () => props.aiPolishOptions,
  set: (value) => emit('update:aiPolishOptions', value),
});

const aiPolishSelectedIndexModel = computed({
  get: () => props.aiPolishSelectedIndex,
  set: (value) => emit('update:aiPolishSelectedIndex', value),
});

const fyTypeModel = computed({
  get: () => props.translateSettingForm?.fyType,
  set: (value) => emit('update:fyType', value),
});

const handleTextInput = (event) => {
  messageTextModel.value = event?.target?.value || '';
  props.handleMessageInputChange(event);
};

const handleAiPolishShowZhUpdate = (value) => {
  emit('update:aiPolishShowZh', value);
  props.handleAiPolishShowZhChange(value);
};
</script>

<style scoped>
.chat-footer {
  background: #fff;
  border-top: 1px solid #ebeef5;
}

.footer-preview {
  display: flex;
  align-items: center;
  padding: 0 16px;
}

.footer-fy-type {
  padding: 8px 16px 0;
}

.footer-preview .translate-preview-box {
  background: #f8f9fa;
  padding: 8px 12px;
  border-radius: 6px;
  font-size: 13px;
  border: 1px dashed #dcdfe6;
  z-index: 5;
  width: 100%;
  display: flex;
  align-items: center;
}

.footer-preview .translate-preview-box .preview-label {
  color: #909399;
  font-weight: 500;
}

.footer-preview .translate-preview-box .preview-text {
  color: #4663ed;
}

.footer-preview .translate-preview-box .preview-input {
  flex: 1;
}

.footer-body {
  padding: 12px 16px;
}

.footer-tools {
  display: flex;
  align-items: center;
  gap: 18px;
  margin-bottom: 8px;
}

.footer-tools .tool-icon,
.footer-tools :deep(.el-upload) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  color: #606266;
  cursor: pointer;
}

.footer-tools i {
  font-size: 20px;
  color: #606266;
  cursor: pointer;
  transition: transform 0.2s;
}

.footer-tools i:hover {
  color: #409eff;
  transform: scale(1.1);
}

.footer-tools .emoji-tool {
  padding: 0;
  border: 0;
  background: transparent;
}

.footer-tools .emoji-svg-icon {
  width: 20px;
  height: 20px;
  transition: color 0.2s, transform 0.2s;
}

.footer-tools .emoji-tool:hover .emoji-svg-icon {
  color: #409eff;
  transform: scale(1.1);
}

.footer-tools .voice-tool.is-recording {
  color: #f56c6c;
  animation: record-pulse 1s ease-in-out infinite;
}

.footer-tools .voice-tool.is-loading {
  color: #409eff;
  animation: image-loading-spin 0.9s linear infinite;
}

.footer-tools .tool-icon.is-loading,
.footer-tools .folder-icon.is-loading {
  color: #409eff;
  animation: image-loading-spin 0.9s linear infinite;
}

@keyframes record-pulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.12); opacity: 0.75; }
}

@keyframes image-loading-spin {
  to { transform: rotate(360deg); }
}

.footer-input {
  position: relative;
}

.footer-input textarea {
  width: 100%;
  height: 80px;
  border: none;
  outline: none;
  font-family: inherit;
  font-size: 14px;
  resize: none;
  color: #303133;
}

.footer-input textarea::placeholder {
  color: #c0c4cc;
}

.footer-input .translating-tip {
  position: absolute;
  inset: 0;
  z-index: 9;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 14px;
  color: #409eff;
  background: rgba(255, 255, 255, 0.92);
  border-radius: 8px;
  pointer-events: none;
  backdrop-filter: blur(2px);
}

.footer-input .translating-tip .translating-tip-icon {
  color: #409eff;
}

.footer-input .input-lock-mask {
  position: absolute;
  inset: 0;
  background: rgba(255, 255, 255, 0.9);
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
}

.footer-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.footer-bottom.is-group-chat {
  justify-content: flex-end;
}

.footer-bottom .status-indicator {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 22px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  color: #606266;
  background: #f4f6f8;
  border: 1px solid #e8ebef;
}

.footer-bottom .status-indicator.visitor-online::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #22c55e;
  box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.14);
}

.footer-bottom .status-indicator.visitor-offline::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #f56c6c;
  box-shadow: 0 0 0 3px rgba(245, 108, 108, 0.14);
}

.footer-bottom .status-indicator.reconnecting::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #e6a23c;
  box-shadow: 0 0 0 3px rgba(230, 162, 60, 0.16);
}

.footer-bottom .status-indicator.visitor-online {
  color: #248a4f;
  background: #f0f9eb;
  border-color: #d8f0ce;
}

.footer-bottom .status-indicator.visitor-offline {
  color: #c45656;
  background: #fef0f0;
  border-color: #f8d8d8;
}

.footer-bottom .status-indicator.reconnecting {
  color: #9a6700;
  background: #fff7e8;
  border-color: #f3dfb8;
}
</style>

<style>
.emoji-popover {
  width: auto !important;
  padding: 0 !important;
  border: none !important;
  border-radius: 8px !important;
  overflow: hidden;
}

.emoji-popover .emoji-mart {
  border: 0;
}

.emoji-popover .emoji-mart-scroll {
  height: 238px;
}
</style>
