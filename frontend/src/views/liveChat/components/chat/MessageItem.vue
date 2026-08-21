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
          <span>正在输入 </span>
          <span class="typing-dots"><i></i><i></i><i></i></span>
          <span v-if="msg.translating"> 翻译中...</span>
        </div>
      </div>
    </template>

    <div v-else-if="msg.messageType == 21" class="msg-system-text">
      <span>{{ msg.content }}</span>
    </div>

    <div v-else-if="isGroupChatActive && msg.messageStatus == 2" class="msg-system-text">
      <span>{{ formatMsgTime(msg.createTime) }} ({{ meta.revokeName }} 已撤回)</span>
    </div>

    <template v-else>
      <div class="msg-avatar" :class="meta.avatarTheme" :title="meta.avatarTitle">{{ meta.avatarLabel }}</div>
      <div class="msg-content-box">
        <div v-if="meta.showAccountName" class="msg-account-name"> {{ meta.accountName }}</div>
        <div class="msg-bubble-wrapper-row">
          <div v-if="meta.isSelf && msg.sendFailed" class="msg-send-failed-container">
            <div v-if="msg.showRetryPopover" class="retry-popover" @click="handleRetryMessage(msg)">
              点击重试
            </div>
            <div class="fail-icon-circle" @click.stop="toggleRetryPopover(msg)">
              <svg class="fail-svg" viewBox="0 0 16 16" width="16" height="16">
                <circle cx="8" cy="8" r="8" fill="#ff4d4f" />
                <rect x="7.2" y="3.5" width="1.6" height="5.5" rx="0.8" fill="#ffffff" />
                <circle cx="8" cy="11.5" r="0.9" fill="#ffffff" />
              </svg>
            </div>
          </div>
          <div v-else-if="meta.isSelf && msg.sendPending" class="msg-send-pending-container" title="发送中">
            <span class="send-loading-spinner" aria-hidden="true"></span>
          </div>
          <el-popover
            v-if="meta.showReadReceipt"
            placement="left"
            trigger="click"
            :width="280"
            popper-class="msg-read-receipt-popover"
          >
            <template #reference>
              <div class="msg-read-receipt" :title="`${meta.readCount}人已读`">
                <span class="read-count-circle" aria-hidden="true">{{ meta.readCount }}</span>
              </div>
            </template>
            <div class="read-receipt-panel">
              <div class="read-receipt-tabs">
                <div
                  class="receipt-tab-item"
                  :class="{ 'is-active': getReceiptTab(meta.key) === 'read' }"
                  @click="setReceiptTab(meta.key, 'read')"
                >
                  <span class="tab-count">{{ meta.readCount }}</span>
                  <span class="tab-label">已读</span>
                </div>
                <div
                  class="receipt-tab-item"
                  :class="{ 'is-active': getReceiptTab(meta.key) === 'unread' }"
                  @click="setReceiptTab(meta.key, 'unread')"
                >
                  <span class="tab-count">{{ meta.unreadCount }}</span>
                  <span class="tab-label">未读</span>
                </div>
              </div>
              <div class="read-receipt-list">
                <template v-if="getReceiptTab(meta.key) === 'read'">
                  <div v-for="reader in meta.readAccounts" :key="reader.accountId" class="read-receipt-item">
                    <span class="reader-avatar is-customer">{{ getReaderAvatarLabel(reader) }}</span>
                    <span class="reader-name" :title="getReaderDisplayName(reader)">{{ getReaderDisplayName(reader) }}</span>
                  </div>
                  <div v-if="!meta.readAccounts.length" class="empty-receipt-hint">暂无已读人员</div>
                </template>
                <template v-else>
                  <div v-for="reader in meta.unreadAccounts" :key="reader.accountId" class="read-receipt-item">
                    <span class="reader-avatar is-customer">{{ getReaderAvatarLabel(reader) }}</span>
                    <span class="reader-name" :title="getReaderDisplayName(reader)">{{ getReaderDisplayName(reader) }}</span>
                  </div>
                  <div v-if="!meta.unreadAccounts.length" class="empty-receipt-hint">所有人已读</div>
                </template>
              </div>
            </div>
          </el-popover>
          <div class="msg-bubble" :class="{ 'wechat-audio-bubble-wrapper': msg.messageType == '2' }">
            <div v-if="msg.messageType == 0 || !msg.messageType" class="text-content" :class="{ 'is-revoked': msg.messageStatus == 2 }">
              <template v-if="msg.translatedContent">
                <div class="origin-text"> {{ meta.originText }}</div>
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

            <div v-else-if="msg.messageType == '1'" class="image-message-content">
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
                  :class="{ 'is-loading': getImageTranslationState(msg).status === 'loading' }"
                  :disabled="getImageTranslationState(msg).status === 'loading'"
                  title="图片翻译"
                  @click.stop="handleTranslateImageMessage(msg)"
                >
                  <svg class="image-translate-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/>
                  </svg>
                  <span>{{ getImageTranslationState(msg).status === 'loading' ? '翻译中...' : '图片翻译' }}</span>
                </button>
                <div v-if="getImageTranslationState(msg).status === 'success'" class="image-translate-result">
                  {{ getImageTranslationState(msg).text }}
                </div>
                <div v-else-if="getImageTranslationState(msg).status === 'error'" class="image-translate-error">
                  {{ getImageTranslationState(msg).msg || '图片翻译失败' }}
                </div>
              </div>
            </div>

            <div
              v-else-if="msg.messageType == '6'"
              class="file-content"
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
              <el-button link class="file-download-btn" title="下载文件" aria-label="下载文件" @click.stop="downloadChatFile(msg)">
                <el-icon><Download /></el-icon>
              </el-button>
            </div>

            <div v-else-if="msg.messageType == '2'" class="audio-content">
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

            <div v-else-if="msg.messageType == '4'" class="video-content">
              <video :src="msg.content" controls style="max-width: 300px; border-radius: 4px;"/>
            </div>
          </div>
        </div>
        <div class="msg-meta">
          {{ formatMsgTime(msg.createTime) }}
          <span v-if="msg.messageStatus == 2" class="revoke-text">({{ meta.revokeName }} 已撤回)</span>
          <span v-else-if="meta.showAllReadStatus" class="msg-status is-read group-all-read-status" title="所有人已读">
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
import { Download, Loading, Paperclip } from '@element-plus/icons-vue';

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

.img-content {
  max-width: 240px;
  border-radius: 4px;
  display: block;
  overflow: hidden;
  background: #f3f5f7;
}

.msg-bubble:has(.image-message-content) {
  padding: 0;
  background: transparent;
  box-shadow: none;
  overflow: visible;
}

.image-message-content {
  max-width: 240px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.message-wrapper.is-self .image-message-content {
  align-items: flex-end;
}

.message-wrapper.is-self .image-message-content .img-content {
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

.message-wrapper.is-self .image-translate-panel {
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

.message-wrapper.is-self .file-name {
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

.message-wrapper.is-self .file-download-btn {
  color: #fff;
}

.file-content:hover .file-download-btn,
.file-content:focus-visible .file-download-btn {
  color: #409eff;
}

.message-wrapper.is-self .file-content:hover .file-download-btn,
.message-wrapper.is-self .file-content:focus-visible .file-download-btn {
  color: #fff;
}

.video-content video {
  max-width: 300px;
  border-radius: 4px;
}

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

.message-wrapper.is-self .wechat-audio-bubble {
  justify-content: flex-end;
}

.message-wrapper.is-other .wechat-audio-bubble {
  justify-content: flex-start;
}

.wechat-voice-icon {
  position: relative;
  display: block;
  width: 22px;
  height: 22px;
}

.message-wrapper.is-self .wechat-voice-icon {
  transform: rotate(180deg);
}

.message-wrapper.is-other .wechat-voice-icon {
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

.message-wrapper.is-self .audio-duration-text {
  right: 35%;
  margin-right: 8px;
  color: #fff;
}

.message-wrapper.is-other .audio-duration-text {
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

.msg-read-receipt {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-right: 10px;
  cursor: pointer;
  user-select: none;
  flex-shrink: 0;
}

.read-count-circle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  box-sizing: border-box;
  border-radius: 8px;
  background: #c8cdd6;
  color: #ffffff;
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
  transition: background-color 0.15s ease;
}

.msg-read-receipt:hover .read-count-circle {
  background: #a9b0bd;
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

<style>
.msg-read-receipt-popover.el-popover {
  padding: 12px 0 8px;
  border-radius: 8px;
}

.msg-read-receipt-popover .read-receipt-tabs {
  display: flex;
  align-items: center;
  border-bottom: 1px solid #f0f0f0;
  padding: 0 12px 10px;
  margin-bottom: 6px;
}

.msg-read-receipt-popover .receipt-tab-item {
  flex: 1;
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 4px;
  cursor: pointer;
  user-select: none;
  padding: 4px 0;
  position: relative;
  transition: color 0.2s ease;
}

.msg-read-receipt-popover .receipt-tab-item .tab-count {
  font-size: 18px;
  font-weight: 700;
  color: #8c8c8c;
  line-height: 1;
  transition: color 0.2s ease;
}

.msg-read-receipt-popover .receipt-tab-item .tab-label {
  font-size: 14px;
  font-weight: 500;
  color: #8c8c8c;
  line-height: 1;
  transition: color 0.2s ease;
}

.msg-read-receipt-popover .receipt-tab-item.is-active .tab-count,
.msg-read-receipt-popover .receipt-tab-item.is-active .tab-label {
  color: #1890ff;
}

.msg-read-receipt-popover .receipt-tab-item.is-active::after {
  content: '';
  position: absolute;
  bottom: -10px;
  left: 20%;
  width: 60%;
  height: 2px;
  background-color: #1890ff;
  border-radius: 1px;
}

.msg-read-receipt-popover .read-receipt-list {
  max-height: 260px;
  overflow-y: auto;
  padding: 0 4px;
}

.msg-read-receipt-popover .read-receipt-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-radius: 4px;
  transition: background-color 0.15s ease;
}

.msg-read-receipt-popover .read-receipt-item:hover {
  background-color: #f7f8fa;
}

.msg-read-receipt-popover .reader-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  flex-shrink: 0;
}

.msg-read-receipt-popover .reader-avatar.is-customer {
  background: #67c23a !important;
}

.msg-read-receipt-popover .reader-name {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  color: #1f2329;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.msg-read-receipt-popover .empty-receipt-hint {
  padding: 24px 0;
  text-align: center;
  font-size: 13px;
  color: #8c8c8c;
}
</style>
