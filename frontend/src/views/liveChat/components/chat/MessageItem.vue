<template>
  <div
    class="message-wrapper"
    :class="isTypingPreview ? 'is-other typing-preview' : meta.wrapperClass"
    :data-message-id="isTypingPreview ? '' : meta.messageId"
    :data-context-id="isTypingPreview ? '' : meta.contextId"
    :data-create-time="isTypingPreview ? '' : meta.createTime"
    @contextmenu.prevent="!isTypingPreview && meta.canContextMenu && handleContextMenu($event, msg)"
  >
    <template v-if="isTypingPreview">
      <div class="msg-avatar">U</div>
      <div class="msg-content-box">
        <div class="msg-bubble">
          <div class="text-content">
            <div class="origin-text">{{ msg.content }}</div>
            <div v-if="msg.translatedContent" class="translated-text">
              <div class="translate-line">
                <svg class="translate-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/>
                </svg>
                <span class="translate-value">{{ msg.translatedContent }}</span>
              </div>
            </div>
          </div>
        </div>
        <div class="typing-status">
          <span>{{ typingText }} </span>
          <span class="typing-dots"><i></i><i></i><i></i></span>
          <span v-if="msg.translating"> {{ translatingText }}</span>
        </div>
      </div>
    </template>

    <div v-else-if="msg.messageType == 21" class="msg-system-text">
      <span>{{ msg.content }}</span>
    </div>

    <div v-else-if="isGroupChatActive && msg.messageStatus == 2" class="msg-system-text">
      <span>{{ formatMsgTime(msg.createTime) }} ({{ meta.revokeName }} {{ revokedText }})</span>
    </div>

    <template v-else>
      <div class="msg-avatar" :class="meta.avatarTheme" :title="meta.avatarTitle">{{ meta.avatarLabel }}</div>
      <div class="msg-content-box">
        <div v-if="meta.showAccountName" class="msg-account-name"> {{ meta.accountName }}</div>
        <div class="msg-bubble-wrapper-row">
          <div v-if="meta.isSelf && msg.sendFailed" class="msg-send-failed-container">
            <div v-if="msg.showRetryPopover" class="retry-popover" @click="handleRetryMessage(msg)">
              {{ retryText }}
            </div>
            <div class="fail-icon-circle" @click.stop="toggleRetryPopover(msg)">
              <svg class="fail-svg" viewBox="0 0 16 16" width="16" height="16">
                <circle cx="8" cy="8" r="8" fill="#ff4d4f" />
                <rect x="7.2" y="3.5" width="1.6" height="5.5" rx="0.8" fill="#ffffff" />
                <circle cx="8" cy="11.5" r="0.9" fill="#ffffff" />
              </svg>
            </div>
          </div>
          <div v-else-if="meta.isSelf && msg.sendPending" class="msg-send-pending-container" :title="sendingText">
            <span class="send-loading-spinner" aria-hidden="true"></span>
          </div>
          <MessageReadReceiptPopover
            v-if="meta.showReadReceipt"
            :meta="meta"
            :get-receipt-tab="getReceiptTab"
            :set-receipt-tab="setReceiptTab"
            :get-reader-avatar-label="getReaderAvatarLabel"
            :get-reader-display-name="getReaderDisplayName"
          />
          <div class="msg-bubble" :class="{ 'wechat-audio-bubble-wrapper': msg.messageType == '2' }">
            <TextMessage
              v-if="msg.messageType == 0 || !msg.messageType"
              :msg="msg"
              :meta="meta"
            />
            <ImageMessage
              v-else-if="msg.messageType == '1'"
              :msg="msg"
              :meta="meta"
              :is-self="meta.isSelf"
              :handle-translate-image-message="handleTranslateImageMessage"
              :get-image-translation-state="getImageTranslationState"
            />
            <FileMessage
              v-else-if="msg.messageType == '6'"
              :msg="msg"
              :meta="meta"
              :is-self="meta.isSelf"
              :download-chat-file="downloadChatFile"
            />
            <AudioMessage
              v-else-if="msg.messageType == '2'"
              :msg="msg"
              :is-self="meta.isSelf"
              :is-chat-audio-playing="isChatAudioPlaying"
              :toggle-chat-audio-message="toggleChatAudioMessage"
              :has-chat-audio-duration="hasChatAudioDuration"
              :get-chat-audio-duration-text="getChatAudioDurationText"
              :handle-chat-audio-metadata-loaded="handleChatAudioMetadataLoaded"
            />
            <VideoMessage
              v-else-if="msg.messageType == '4'"
              :msg="msg"
            />
          </div>
        </div>
        <div class="msg-meta">
          {{ formatMsgTime(msg.createTime) }}
          <span v-if="msg.messageStatus == 2" class="revoke-text">({{ meta.revokeName }} {{ revokedText }})</span>
          <span v-else-if="meta.showAllReadStatus" class="msg-status is-read group-all-read-status" :title="allReadText">
            <svg class="status-icon" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
              <path d="M6.5 11.2 2.8 7.5l.9-.9 2.8 2.8 7.6-7.6.9.9z" fill="currentColor"></path>
            </svg>
          </span>
          <span v-else-if="meta.showStatus" class="msg-status" :class="meta.statusClass">
            {{ meta.statusText }}
            <svg class="status-icon" viewBox="0 0 1024 1024" width="12" height="12">
              <path d="M512 0C229.23 0 0 229.23 0 512s229.23 512 512 512 512-229.23 512-512S794.77 0 512 0z m0 960C264.95 960 64 759.05 64 512S264.95 64 512 64s448 200.95 448 448-200.95 448-448 448z" fill="currentColor"></path>
              <path d="M725.33 346.67L448 624 298.67 474.67 253.33 520l194.67 194.67 322.67-322.67z" fill="currentColor"></path>
            </svg>
          </span>
        </div>
      </div>
    </template>
  </div>
</template>
<script setup>
import { computed } from 'vue';
import AudioMessage from './messageTypes/AudioMessage.vue';
import FileMessage from './messageTypes/FileMessage.vue';
import ImageMessage from './messageTypes/ImageMessage.vue';
import MessageReadReceiptPopover from './MessageReadReceiptPopover.vue';
import TextMessage from './messageTypes/TextMessage.vue';
import VideoMessage from './messageTypes/VideoMessage.vue';

const typingText = '\u6b63\u5728\u8f93\u5165'; // 正在输入
const translatingText = '\u7ffb\u8bd1\u4e2d...'; // 翻译中...
const revokedText = '\u5df2\u64a4\u56de'; // 已撤回
const retryText = '\u70b9\u51fb\u91cd\u8bd5'; // 点击重试
const sendingText = '\u53d1\u9001\u4e2d'; // 发送中
const allReadText = '\u6240\u6709\u4eba\u5df2\u8bfb'; // 所有人已读

const props = defineProps({
  msg: { type: Object, required: true },
  isTypingPreview: { type: Boolean, default: false },
  getMessageMeta: { type: Function, required: true },
  isGroupChatActive: { type: Boolean, default: false },
  formatMsgTime: { type: Function, required: true },
  handleContextMenu: { type: Function, required: true },
  handleRetryMessage: { type: Function, required: true },
  toggleRetryPopover: { type: Function, required: true },
  getReceiptTab: { type: Function, required: true },
  setReceiptTab: { type: Function, required: true },
  getReaderAvatarLabel: { type: Function, required: true },
  getReaderDisplayName: { type: Function, required: true },
  downloadChatFile: { type: Function, required: true },
  isChatAudioPlaying: { type: Function, required: true },
  toggleChatAudioMessage: { type: Function, required: true },
  hasChatAudioDuration: { type: Function, required: true },
  getChatAudioDurationText: { type: Function, required: true },
  handleChatAudioMetadataLoaded: { type: Function, required: true },
  handleTranslateImageMessage: { type: Function, required: true },
  getImageTranslationState: { type: Function, required: true },
});

const meta = computed(() => (
  props.isTypingPreview ? {} : props.getMessageMeta(props.msg)
));
</script>
<style scoped>
.message-wrapper {
  display: flex;
  min-width: 0;
  max-width: 100%;
  margin-bottom: 20px;
}

.message-wrapper.is-self {
  flex-direction: row-reverse;
}

.message-wrapper.is-self .msg-content-box {
  margin-right: 12px;
  align-items: flex-end;
}

.message-wrapper.is-other .msg-content-box {
  margin-left: 12px;
  align-items: flex-start;
}

.message-wrapper.is-self .msg-bubble {
  background: #409eff;
  color: #fff;
  border-radius: 12px 12px 2px 12px;
}

.message-wrapper.is-other .msg-bubble {
  background: #fff;
  color: #303133;
  border-radius: 12px 12px 12px 2px;
}

.message-wrapper.is-self .msg-avatar {
  background: #409eff;
}

.message-wrapper.is-other .msg-avatar {
  background: #909399;
}

.is-customer {
  background: #67c23a !important;
}

.message-wrapper.is-system .msg-system-text span {
  background: rgba(0, 0, 0, 0.1);
  color: #999;
  font-size: 13px;
  padding: 2px 12px;
  border-radius: 20px;
}

.msg-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  flex-shrink: 0;
}

.msg-content-box {
  display: flex;
  flex-direction: column;
  max-width: 70%;
  min-width: 0;
}

.msg-account-name {
  font-size: 12px;
  color: #c0c4cc;
}

.msg-bubble-wrapper-row {
  display: flex;
  align-items: center;
  width: 100%;
}

.message-wrapper.is-self .msg-bubble-wrapper-row {
  justify-content: flex-end;
}

.msg-bubble {
  max-width: 100%;
  padding: 10px 14px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.02);
  box-sizing: border-box;
}

.msg-bubble.wechat-audio-bubble-wrapper {
  position: relative;
  width: 104px;
  height: 38px;
  min-width: 72px;
  padding: 0;
  border-radius: 4px;
  box-shadow: none;
}

.msg-bubble.wechat-audio-bubble-wrapper::after {
  content: '';
  position: absolute;
  top: 13px;
  width: 10px;
  height: 10px;
  border-radius: 1px;
  transform: rotate(45deg);
}

.message-wrapper.is-self .msg-bubble.wechat-audio-bubble-wrapper {
  background: #409eff;
  color: #1f1f1f;
  border-radius: 4px;
}

.message-wrapper.is-self .msg-bubble.wechat-audio-bubble-wrapper::after {
  right: -5px;
  background: #409eff;
}

.message-wrapper.is-other .msg-bubble.wechat-audio-bubble-wrapper {
  background: #ffffff;
  color: #1f1f1f;
  border-radius: 4px;
}

.message-wrapper.is-other .msg-bubble.wechat-audio-bubble-wrapper::after {
  left: -5px;
  background: #ffffff;
}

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

.revoke-text {
  color: #999;
  font-size: 12px;
  margin-left: 6px;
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

.msg-bubble:has(:deep(.image-message-content)) {
  padding: 0;
  background: transparent;
  box-shadow: none;
  overflow: visible;
}

.msg-meta {
  font-size: 11px;
  color: #c0c4cc;
  margin-top: 4px;
  display: flex;
  align-items: center;
}

.msg-status {
  margin-left: 6px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.msg-status.is-read {
  color: #67c23a;
}

.msg-status.is-unread {
  color: #c0c4cc;
}

.msg-status .status-icon {
  margin-left: 2px;
}

.message-wrapper.typing-preview .msg-bubble {
  display: block;
  max-width: 100%;
  padding: 10px 14px;
  background: #ffffff;
  color: #303133;
  border: 1px dashed #d9e7f7;
  border-radius: 12px 12px 12px 2px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.02);
  box-sizing: border-box;
}

.message-wrapper.typing-preview .msg-content-box {
  min-width: 132px;
  overflow: visible;
}

.message-wrapper.typing-preview .msg-avatar {
  width: 36px;
  height: 36px;
  flex: 0 0 36px;
  border-radius: 50%;
  background: #909399;
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
}

.message-wrapper.typing-preview .typing-status {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 16px;
  margin-top: 5px;
  font-size: 11px;
  line-height: 16px;
  color: #909399;
  white-space: nowrap;
  opacity: 1;
}

.message-wrapper.typing-preview .typing-dots {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 16px;
}

.message-wrapper.typing-preview .typing-dots i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
  animation: typing-pulse 1s infinite ease-in-out;
}

.message-wrapper.typing-preview .typing-dots i:nth-child(2) {
  animation-delay: 0.15s;
}

.message-wrapper.typing-preview .typing-dots i:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes typing-pulse {
  0%, 80%, 100% { opacity: 0.3; transform: translateY(0); }
  40% { opacity: 1; transform: translateY(-2px); }
}

.group-all-read-status {
  margin-left: 6px;
}

.msg-send-failed-container {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-right: 12px;
}

.msg-send-pending-container {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin-right: 12px;
  flex-shrink: 0;
}

.send-loading-spinner {
  width: 16px;
  height: 16px;
  box-sizing: border-box;
  border: 2px solid rgba(64, 158, 255, 0.22);
  border-top-color: #409eff;
  border-radius: 50%;
  animation: send-loading-spin 0.8s linear infinite;
}

@keyframes send-loading-spin {
  to { transform: rotate(360deg); }
}

.retry-popover {
  position: relative;
  background: #ffffff;
  border: 1px solid #e4e7ed;
  border-radius: 6px;
  padding: 5px 12px;
  color: #4663ed;
  font-size: 12px;
  cursor: pointer;
  user-select: none;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
  white-space: nowrap;
  line-height: 1.4;
}

.retry-popover::after {
  content: '';
  position: absolute;
  right: -5px;
  top: 50%;
  transform: translateY(-50%) rotate(45deg);
  width: 8px;
  height: 8px;
  background: #ffffff;
  border-top: 1px solid #e4e7ed;
  border-right: 1px solid #e4e7ed;
}

.fail-icon-circle {
  width: 16px;
  height: 16px;
  background-color: #ff4d4f;
  border-radius: 50%;
  color: #ffffff;
  font-size: 11px;
  font-weight: bold;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  cursor: pointer;
  user-select: none;
  flex-shrink: 0;
}
</style>


