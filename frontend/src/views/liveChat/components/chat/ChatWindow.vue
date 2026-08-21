<template>
  <div class="im-main">
    <template v-if="activeSession">
      <ChatHeader
        :active-session="activeSession"
        :file-switch="fileSwitch"
        :is-group-chat-active="isGroupChatActive"
        :visitor-service-status="visitorServiceStatus"
        @update:file-switch="fileSwitch = $event"
        @file-switch-change="handlenfileSwitch"
        @file-switch-refresh="handlenfileSwitchRefresh"
        @accept="handleAccept"
        @refresh-session="handleSelectSession"
      />
      <MessageList
        :pagination="pagination"
        :messages="messages"
        :receive-language-display="receiveLanguageDisplay"
        :send-language-display="sendLanguageDisplay"
        :message-list-ref="messageListRefHolder"
        @scroll="handleMessageListScroll"
      >
        <MessageItem
          v-for="msg in visibleMessages"
          :key="getMessageMeta(msg).key"
          :msg="msg"
          :get-message-meta="getMessageMeta"
          :is-group-chat-active="isGroupChatActive"
          :format-msg-time="formatMsgTime"
          :handle-context-menu="handleContextMenu"
          :handle-retry-message="handleRetryMessage"
          :toggle-retry-popover="toggleRetryPopover"
          :get-receipt-tab="getReceiptTab"
          :set-receipt-tab="setReceiptTab"
          :get-reader-avatar-label="getReaderAvatarLabel"
          :get-reader-display-name="getReaderDisplayName"
          :download-chat-file="downloadChatFile"
          :is-chat-audio-playing="isChatAudioPlaying"
          :toggle-chat-audio-message="toggleChatAudioMessage"
          :has-chat-audio-duration="hasChatAudioDuration"
          :get-chat-audio-duration-text="getChatAudioDurationText"
          :handle-chat-audio-metadata-loaded="handleChatAudioMetadataLoaded"
          :handle-translate-image-message="handleTranslateImageMessage"
          :get-image-translation-state="getImageTranslationState"
        />
        <MessageItem
          v-if="typingPreview.visible"
          :key="`typing-preview-${typingPreview.sessionId || activeSession?.id || 'active'}`"
          :msg="typingPreview"
          :is-typing-preview="true"
          :get-message-meta="getMessageMeta"
          :is-group-chat-active="isGroupChatActive"
          :format-msg-time="formatMsgTime"
          :handle-context-menu="handleContextMenu"
          :handle-retry-message="handleRetryMessage"
          :toggle-retry-popover="toggleRetryPopover"
          :get-receipt-tab="getReceiptTab"
          :set-receipt-tab="setReceiptTab"
          :get-reader-avatar-label="getReaderAvatarLabel"
          :get-reader-display-name="getReaderDisplayName"
          :download-chat-file="downloadChatFile"
          :is-chat-audio-playing="isChatAudioPlaying"
          :toggle-chat-audio-message="toggleChatAudioMessage"
          :has-chat-audio-duration="hasChatAudioDuration"
          :get-chat-audio-duration-text="getChatAudioDurationText"
          :handle-chat-audio-metadata-loaded="handleChatAudioMetadataLoaded"
          :handle-translate-image-message="handleTranslateImageMessage"
          :get-image-translation-state="getImageTranslationState"
        />
      </MessageList>

      <ChatFooter
        :active-session="activeSession"
        :translate-setting-form="translateSettingForm"
        :upload-url="uploadUrl"
        :headers="headers"
        :uploading-image="uploadingImage"
        :emoji-index="emojiIndex"
        v-model:emoji-picker-visible="emojiPickerVisible"
        :is-recording-voice="isRecordingVoice"
        :recording-duration-text="recordingDurationText"
        :uploading-voice="uploadingVoice"
        :uploading-video="uploadingVideo"
        :uploading-file="uploadingFile"
        :is-group-chat-active="isGroupChatActive"
        v-model:message-text="messageText"
        :translating-input="translatingInput"
        :service-connection-status="serviceConnectionStatus"
        :service-connection-tooltip="serviceConnectionTooltip"
        :service-connection-text="serviceConnectionText"
        :send-button-disabled="sendButtonDisabled"
        :send-button-title="sendButtonTitle"
        :normal-preview-visible="normalPreviewVisible"
        v-model:normal-preview-text="normalPreviewText"
        :ai-polish-visible="aiPolishVisible"
        v-model:ai-polish-options="aiPolishOptions"
        v-model:ai-polish-selected-index="aiPolishSelectedIndex"
        :ai-polish-show-zh="aiPolishShowZh"
        :ai-polish-zh-lines="aiPolishZhLines"
        :handle-upload-start="handleUploadStart"
        :handle-upload-success="handleUploadSuccess"
        :handle-upload-error="handleUploadError"
        :send-emoji-sticker="sendEmojiSticker"
        :toggle-voice-recording="toggleVoiceRecording"
        :handle-video-upload-start="handleVideoUploadStart"
        :handle-video-upload-success="handleVideoUploadSuccess"
        :handle-video-upload-error="handleVideoUploadError"
        :handle-file-upload-start="handleFileUploadStart"
        :handle-file-upload-success="handleFileUploadSuccess"
        :handle-file-upload-error="handleFileUploadError"
        :handle-accept="handleAccept"
        :handle-message-input-change="handleMessageInputChange"
        :send-text-message="sendTextMessage"
        :handle-fy-type-change="handleFyTypeChange"
        :handle-fy-type-gear-click="handleFyTypeGearClick"
        :send-from-normal-preview-panel="sendFromNormalPreviewPanel"
        :send-from-ai-polish-panel="sendFromAiPolishPanel"
        :close-normal-preview-panel="closeNormalPreviewPanel"
        :close-ai-polish-panel="closeAiPolishPanel"
        :retry-ai-polish-zh-line="retryAiPolishZhLine"
        :handle-ai-polish-show-zh-change="handleAiPolishShowZhChange"
        @update:fy-type="translateSettingForm.fyType = $event"
        @update:ai-polish-show-zh="aiPolishShowZh = $event"
      />
    </template>

    <div v-else class="chat-empty">
      <div class="empty-holder">
        <i class="el-icon-chat-line-round"></i>
        <p>请选择左侧会话接入服务</p>
      </div>
    </div>
  </div>
  <ContextMenu
    :visible="contextMenuVisible"
    :position="contextMenuPosition"
    @revoke="handleRevoke"
  />

  <TranslateSettingDialog
    v-model:visible="translateDialogVisible"
    :translate-setting-form="translateSettingForm"
    :language-options="languageOptions"
    :save-translate-config="saveTranslateConfig"
    :handle-confirm-translate-setting="handleConfirmTranslateSetting"
  />


  <RemarkDialog
    v-model:visible="remarkDialogVisible"
    :remark-form="remarkForm"
    :remark-saving="remarkSaving"
    @submit="submitRemark"
  />
</template>

<script setup>
import { computed, inject, toRefs, ref, onMounted, onBeforeUnmount } from 'vue';
import { ElMessage } from 'element-plus';
import { EmojiIndex } from 'emoji-mart-vue-fast/src';
import data from 'emoji-mart-vue-fast/data/all.json';
import 'emoji-mart-vue-fast/css/emoji-mart.css';
import ChatHeader from './ChatHeader.vue';
import RemarkDialog from '../session/RemarkDialog.vue';
import MessageList from './MessageList.vue';
import MessageItem from './MessageItem.vue';
import ChatFooter from './ChatFooter.vue';
import ContextMenu from './ContextMenu.vue';
import TranslateSettingDialog from '../translation/TranslateSettingDialog.vue';
import { useVoiceRecording } from '../../composables/useVoiceRecording';
import { useChatFileDownload } from '../../composables/useChatFileDownload';
import { useChatAudioPlayback } from '../../composables/useChatAudioPlayback';
import { useChatUploadState } from '../../composables/useChatUploadState';
import { useVisibleMessages } from '../../composables/useVisibleMessages';
import { useChatConnectionStatus } from '../../composables/useChatConnectionStatus';
import { useChatLanguageDisplay } from '../../composables/useChatLanguageDisplay';
import { useChatReadReceipts } from '../../composables/useChatReadReceipts';
import { getChatFileName, getMaskedFileNameParts } from '../../utils/chatFileHelpers';
import {
  getDisplayAvatar,
  getDisplayName,
} from '../../utils/chatMessageDisplayHelpers';
import { buildFallbackMessageMeta, buildMessageMeta } from '../../utils/chatMessageMetaHelpers';
import { getReadNamesText } from '../../utils/chatReadReceiptHelpers';

const ctx = inject('imContext');
// Extract states as refs so they can be mutated/read in template just like local refs
const { 
  activeSession, fileSwitch, translateSettingForm, translateConfigNew, languageOptions,
  messages, pagination, userInfo, typingPreview, previewTranslatedText,
  isEditingPreview, uploadingImage, messageText, translatingInput,
  isGroupChatActive,
  normalPreviewVisible, normalPreviewText, aiPolishVisible, aiPolishOptions,
  aiPolishSelectedIndex, aiPolishShowZh, aiPolishZhLines,
  senderNameMap,
  wsStatus, visitorServiceStatus, contextMenuVisible, contextMenuPosition, translateDialogVisible,
  remarkDialogVisible, remarkForm, remarkSaving, uploadUrl, headers
} = toRefs(ctx.state);
const {
  serviceConnectionStatus,
  serviceConnectionText,
  serviceConnectionTooltip,
  sendButtonDisabled,
  sendButtonTitle,
} = useChatConnectionStatus({
  activeSession,
  messageText,
  translatingInput,
  visitorServiceStatus,
  wsStatus,
});
// Extract methods directly
const {
  handlenfileSwitch, handlenfileSwitchRefresh, handleTranslateToggle,
  saveTranslateConfig, handleAccept, handleSelectSession, handleScroll,
  handleContextMenu, isSelf, getMsgAvatarTheme, getMsgAvatarTitle,
  getMsgAvatarLabel, formatMsgTime, isAllGroupMembersRead, handlePreviewDblClick, sendFromPreview,
  handleUploadStart, handleUploadSuccess, handleUploadError,
  handleMessageInputChange, sendTextMessage, handleRevoke,
  handleConfirmTranslateSetting, submitRemark,
  handleFyTypeChange, handleFyTypeGearClick,
  sendFromNormalPreviewPanel, sendFromAiPolishPanel,
  closeNormalPreviewPanel, closeAiPolishPanel,
  retryAiPolishZhLine, handleAiPolishShowZhChange,
  sendMsg, handleRetryMessage, handleTranslateImageMessage, getImageTranslationState
} = ctx.methods;

const messageListRefHolder = { value: null };
const previewInput = ref(null);
const emojiPickerVisible = ref(false);
const emojiIndex = new EmojiIndex(data);
const {
  handleMessageListScroll,
  visibleMessages,
} = useVisibleMessages({
  activeSession,
  handleScroll,
  messages,
});

const {
  isRecordingVoice,
  uploadingVoice,
  recordingDurationText,
  stopVoiceRecording,
  toggleVoiceRecording,
} = useVoiceRecording({
  activeSession,
  headers,
  uploadUrl,
  handleUploadSuccess,
  onError: (message) => ElMessage.error(message),
  onWarning: (message) => ElMessage.warning(message),
});
const { downloadChatFile } = useChatFileDownload();
const {
  getChatAudioDurationText,
  handleChatAudioMetadataLoaded,
  hasChatAudioDuration,
  isChatAudioPlaying,
  stopChatAudioMessage,
  toggleChatAudioMessage,
} = useChatAudioPlayback();

const {
  handleFileUploadError,
  handleFileUploadStart,
  handleFileUploadSuccess,
  handleVideoUploadError,
  handleVideoUploadStart,
  handleVideoUploadSuccess,
  uploadingFile,
  uploadingVideo,
} = useChatUploadState({
  handleUploadError,
  handleUploadStart,
  handleUploadSuccess,
});

const {
  getMessageReadAccounts,
  getMessageUnreadAccounts,
  getReceiptTab,
  isMessageRead,
  setReceiptTab,
} = useChatReadReceipts({
  activeSession,
  isGroupChatActive,
  messages,
  senderNameMap,
  userInfo,
});
const getReaderDisplayName = (reader) => {
  return getDisplayName(reader, senderNameMap.value);
};

// 已读人头像：与群聊消息头像一致（绿色圆形 + 首字母）
const getReaderAvatarLabel = (reader) => {
  return getDisplayAvatar(reader, senderNameMap.value);
};
const sendEmojiSticker = (emoji) => {
  if (!activeSession.value?.user2Id) {
    ElMessage.warning('请先接入会话');
    return;
  }
  const content = String(emoji?.native || emoji?.colons || emoji || '').trim();
  messageText.value += content;
  // if (!content) return;
  // sendMsg(content, '0');
  emojiPickerVisible.value = false;
};

const {
  receiveLanguageDisplay,
  sendLanguageDisplay,
} = useChatLanguageDisplay({
  languageOptions,
  translateConfigNew,
});

const isMultipartServiceMessage = (msg) => {
  const senderId = String(msg?.sendId || '').trim();
  const multipartServiceId = activeSession.value?.multipartServiceId;
  if (!senderId || multipartServiceId === null || multipartServiceId === undefined) return false;
  if (Array.isArray(multipartServiceId)) {
    return multipartServiceId.some((id) => String(id || '').trim() === senderId);
  }
  const raw = String(multipartServiceId).trim();
  if (!raw) return false;
  return raw.split(/[,\uFF0C\s]+/).some((id) => id.trim() === senderId) || raw.includes(senderId);
};

const messageMetaMap = computed(() => {
  const map = new Map();
  const metaOptions = {
    activeSession: activeSession.value,
    getChatFileName,
    getMaskedFileNameParts,
    getMessageReadAccounts,
    getMessageUnreadAccounts,
    getMsgAvatarLabel,
    getMsgAvatarTheme,
    getMsgAvatarTitle,
    getReadNamesText,
    getReaderDisplayName,
    isAllGroupMembersRead,
    isGroupChatActive: isGroupChatActive.value,
    isMessageRead,
    isMultipartServiceMessage,
    isSelf,
    senderNameMap: senderNameMap.value,
    userInfo: userInfo.value,
  };
  visibleMessages.value.forEach((msg) => {
    map.set(msg, buildMessageMeta(msg, metaOptions));
  });
  return map;
});

const getMessageMeta = (msg) => messageMetaMap.value.get(msg) || buildFallbackMessageMeta(msg, {
  getChatFileName,
  getMaskedFileNameParts,
  getMsgAvatarLabel,
  getMsgAvatarTheme,
  getMsgAvatarTitle,
  isSelf,
});

onMounted(() => {
  if (ctx.domRefs) {
    ctx.domRefs.messageList = messageListRefHolder;
    ctx.domRefs.previewInput = previewInput;
  }
});

onBeforeUnmount(() => {
  stopChatAudioMessage();
  stopVoiceRecording();
});
</script>

<style scoped>
/* 主聊天区 */
.im-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: #f5f7fa;
  overflow: hidden;
}

:global(.download-complete-notification) {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

:global(.download-complete-desc) {
  color: #606266;
  font-size: 13px;
  line-height: 18px;
}

:global(.download-complete-open-btn) {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: transparent;
  color: #409eff;
  font-size: 13px;
  line-height: 18px;
  cursor: pointer;
}

:global(.download-complete-open-btn:hover) {
  color: #66b1ff;
}

.im-main .chat-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.im-main .chat-empty .empty-holder {
  text-align: center;
  color: #c0c4cc;
}

.im-main .chat-empty .empty-holder i {
  font-size: 60px;
  margin-bottom: 10px;
}

</style>


