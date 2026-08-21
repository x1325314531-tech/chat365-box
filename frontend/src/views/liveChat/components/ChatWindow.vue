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
import { computed, inject, toRefs, ref, onMounted, onBeforeUnmount, watch, h } from 'vue';
import { ElMessage, ElNotification } from 'element-plus';
import { EmojiIndex } from 'emoji-mart-vue-fast/src';
import data from 'emoji-mart-vue-fast/data/all.json';
import 'emoji-mart-vue-fast/css/emoji-mart.css';
import ChatHeader from './ChatHeader.vue';
import RemarkDialog from './RemarkDialog.vue';
import MessageList from './MessageList.vue';
import MessageItem from './MessageItem.vue';
import ChatFooter from './ChatFooter.vue';
import ContextMenu from './ContextMenu.vue';
import TranslateSettingDialog from './TranslateSettingDialog.vue';
import { ipc } from '@/utils/ipcRenderer';
import { useVoiceRecording } from '../composables/useVoiceRecording';
import { getChatFileName, getMaskedDownloadName, getMaskedFileNameParts } from '../utils/chatFileHelpers';
import { formatAudioDuration, getChatAudioKey, getRawAudioDuration } from '../utils/chatAudioHelpers';
import { getLanguageDisplayName } from '../utils/chatLanguageHelpers';
import { buildFallbackMessageMeta, buildMessageMeta } from '../utils/chatMessageMetaHelpers';
import {
  buildCombinedReadIds,
  buildReadNameMap,
  getReadNamesText,
  hasPeerReadId,
  normalizeReaderEntry,
  normalizeReadList,
} from '../utils/chatReadReceiptHelpers';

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
const isSystemReconnecting = computed(() => wsStatus.value !== 'connected');
const serviceConnectionStatus = computed(() => {
  if (isSystemReconnecting.value) return 'reconnecting';
  if (visitorServiceStatus.value === 'disconnected' || activeSession.value?.online === false) return 'visitor-offline';
  return 'visitor-online';
});
const serviceConnectionText = computed(() => {
  if (serviceConnectionStatus.value === 'reconnecting') return '系统重连中';
  if (serviceConnectionStatus.value === 'visitor-offline') return '访客已离线';
  return '访客在线';
});
const serviceConnectionTooltip = computed(() => {
  if (serviceConnectionStatus.value === 'reconnecting') return '当前网络连接异常，正在自动重连';
  if (serviceConnectionStatus.value === 'visitor-offline') return '插件端已断开连接，等待重新上线后可继续发送';
  return '访客当前在线';
});
const sendButtonDisabled = computed(() => translatingInput.value || !messageText.value.trim() || isSystemReconnecting.value);
const sendButtonTitle = computed(() => (
  isSystemReconnecting.value ? '当前网络连接异常，正在自动重连' : ''
));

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
const uploadingVideo = ref(false);
const uploadingFile = ref(false);
const pendingUploadFileName = ref('');
const playingAudioKey = ref('');
const audioDurationMap = ref({});
let chatAudioPlayer = null;
const emojiIndex = new EmojiIndex(data);
const MESSAGE_RENDER_LIMIT = 240;
const renderAllLoadedMessages = ref(false);

const visibleMessages = computed(() => {
  const list = Array.isArray(messages.value) ? messages.value : [];
  if (renderAllLoadedMessages.value || list.length <= MESSAGE_RENDER_LIMIT) return list;
  return list.slice(-MESSAGE_RENDER_LIMIT);
});
const handleMessageListScroll = (event) => {
  if (!renderAllLoadedMessages.value && (event?.target?.scrollTop || 0) <= 80) {
    renderAllLoadedMessages.value = true;
  }
  handleScroll(event);
};

watch(
  () => activeSession.value?.id,
  () => {
    renderAllLoadedMessages.value = false;
  }
);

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
const downloadChatFileByLink = (msg, url) => {
  const link = document.createElement('a');
  link.href = url;
  link.download = getMaskedDownloadName(getChatFileName(msg));
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

const openDownloadedFileFolder = async (filePath) => {
  if (!filePath || !ipc?.invoke) return;
  try {
    await ipc.invoke('open-downloaded-file-folder', { filePath });
  } catch (error) {
    console.warn('[ChatWindow] open downloaded file folder failed:', error);
  }
};

const showDownloadCompleteNotification = (filePath) => {
  let notification = null;
  notification = ElNotification({
    title: '文件下载完成',
    type: 'success',
    duration: 6000,
    message: h('div', { class: 'download-complete-notification' }, [
      h('div', { class: 'download-complete-desc' }, '已保存到“下载”文件夹'),
      filePath
        ? h(
          'button',
          {
            type: 'button',
            class: 'download-complete-open-btn',
            onClick: () => {
              openDownloadedFileFolder(filePath);
              notification?.close?.();
            },
          },
          '打开文件夹'
        )
        : null,
    ]),
  });
};

const downloadChatFile = async (msg) => {
  const url = String(msg?.content || msg?.url || '').trim();
  if (!url) {
    ElMessage.warning('文件地址为空');
    return;
  }
  const fileName = getChatFileName(msg);
  if (ipc?.invoke && /^https?:\/\//i.test(url)) {
    try {
      const res = await ipc.invoke('download-chat-file', { url, fileName });
      if (res?.success) {
        showDownloadCompleteNotification(res?.filePath);
        return;
      }
      console.warn('[ChatWindow] download-chat-file failed:', res?.error || res);
    } catch (error) {
      console.warn('[ChatWindow] download-chat-file error:', error);
    }
  }
  downloadChatFileByLink(msg, url);
  ElMessage.success('已开始下载');
};

const handleVideoUploadStart = () => {
  uploadingVideo.value = true;
  return handleUploadStart('4');
};

const handleVideoUploadSuccess = (res) => {
  uploadingVideo.value = false;
  handleUploadSuccess(res, '4');
};

const handleVideoUploadError = () => {
  uploadingVideo.value = false;
  handleUploadError('4');
};

const handleFileUploadStart = (file) => {
  uploadingFile.value = true;
  pendingUploadFileName.value = file?.name || '';
  return handleUploadStart('6');
};

const handleFileUploadSuccess = (res) => {
  uploadingFile.value = false;
  handleUploadSuccess(res, '6', { fileName: pendingUploadFileName.value });
  pendingUploadFileName.value = '';
};

const handleFileUploadError = () => {
  uploadingFile.value = false;
  pendingUploadFileName.value = '';
  handleUploadError('6');
};

// 获取最后一条已读消息
const messageReadListMap = computed(() => {
  const list = Array.isArray(messages.value) ? messages.value : [];
  const readMap = new Map();
  let latestPeerReadList = [];
  const currentAccountId = String(userInfo.value?.accountId || '').trim();

  for (let index = list.length - 1; index >= 0; index -= 1) {
    const msg = list[index];
    const readList = normalizeReadList(msg?.readList);
    if (readList.length) {
      readMap.set(msg, readList);
      if (hasPeerReadId(readList, currentAccountId)) latestPeerReadList = readList;
      continue;
    }
    readMap.set(
      msg,
      msg?.readList === null && index !== list.length - 1 && latestPeerReadList.length
        ? latestPeerReadList
        : []
    );
  }
  return readMap;
});

// 获取消息已读列表
const getMessageReadList = (msg) => {
  return messageReadListMap.value.get(msg) || [];
};
// 判断消息是否已读
const isMessageRead = (msg) => {
  const readList = getMessageReadList(msg);
  if (!readList.length) return false;
  return hasPeerReadId(readList, userInfo.value?.accountId);
};
// 获取消息状态文本
const getMessageStatusText = (msg) => {
  if (msg.sendFailed) return '';
  if (msg.sendPending) return '';
  if (isSelf(msg) && isMessageRead(msg)) return '已读';
  if (isSelf(msg)) return '发送';
  return '';
};

const toggleRetryPopover = (msg) => {
  (messages.value || []).forEach((m) => {
    if (m !== msg) {
      m.showRetryPopover = false;
    }
  });
  msg.showRetryPopover = !msg.showRetryPopover;
};

const shouldShowMessageStatus = (msg) => Boolean(getMessageStatusText(msg));

// ========== 群聊“对方已读”回执（企业微信风格） ==========
const getSessionRecvId = () => {
  const session = activeSession.value;
  if (!session) return '';
  return String(session.recvId ?? session.user1Id ?? '').trim();
};

/** 群聊已读列表需要排除当前客服账号；单聊模式排除对方虚拟 recvId/user1Id */
const shouldExcludeReadAccount = (reader) => {
  const accountId = String(reader?.accountId ?? '').trim();
  if (!accountId) return true;
  const currentAccountId = String(userInfo.value?.accountId || userInfo.value?.id || '').trim();
  if (accountId === currentAccountId) return true;
  if (isGroupChatActive.value) {
    return false;
  }
  const recvId = getSessionRecvId();
  return Boolean(recvId && accountId === recvId);
};

// 获取消息的已读人明细：优先使用 READ_MSG 累计的 readAccounts，兜底从 readList/readUserIds 推导 id 并补齐 readAccountName
const getMessageReadAccounts = (msg) => {
  const rawList = msg?.readList || msg?.readUserIds || msg?.reads || [];
  const nameMap = buildReadNameMap(rawList);
  let accounts = [];
  if (Array.isArray(msg?.readAccounts) && msg.readAccounts.length) {
    accounts = msg.readAccounts.map(normalizeReaderEntry).filter((r) => r.accountId);
  } else {
    const listFromMap = getMessageReadList(msg);
    const combinedIds = buildCombinedReadIds(rawList, listFromMap);
    accounts = combinedIds.map((id) => ({ accountId: String(id), accountName: nameMap.get(String(id)) || '' }));
  }
  return accounts
    .map((reader) => ({
      ...reader,
      accountName: reader.accountName || nameMap.get(reader.accountId) || senderNameMap.value?.[reader.accountId] || '',
    }))
    .filter((reader) => !shouldExcludeReadAccount(reader));
};
const activeReceiptTabMap = ref({});
const getReceiptTab = (msgKey) => activeReceiptTabMap.value[msgKey] || 'read';
const setReceiptTab = (msgKey, tab) => {
  activeReceiptTabMap.value = { ...activeReceiptTabMap.value, [msgKey]: tab };
};

// 获取群聊消息未读人明细（预期应读全员排除已读人）
const getMessageUnreadAccounts = (msg, readAccounts = []) => {
  if (!isGroupChatActive.value) return [];
  const currentIds = new Set([
    String(userInfo.value?.accountId || ''),
    String(userInfo.value?.id || ''),
  ].filter(Boolean));
  const rawService = activeSession.value?.multipartServiceId;
  let allIds = [];
  if (Array.isArray(rawService)) {
    allIds = rawService.map((id) => String(id).trim()).filter(Boolean);
  } else if (rawService != null && rawService !== '') {
    allIds = String(rawService).split(/[,，\s]+/).map((id) => id.trim()).filter(Boolean);
  }
  const readIdSet = new Set((readAccounts || []).map((r) => String(r?.accountId ?? '')).filter(Boolean));
  const unreadIds = allIds.filter((id) => !currentIds.has(id) && !readIdSet.has(id) && !shouldExcludeReadAccount({ accountId: id }));
  return unreadIds.map((id) => ({
    accountId: id,
    accountName: senderNameMap.value?.[id] || '',
  }));
};

const getReaderDisplayName = (reader) => {
  const name = String(
    reader?.accountName || senderNameMap.value?.[reader?.accountId] || ''
  ).trim();
  if (name) return name;
  const accountId = String(reader?.accountId ?? '').trim();
  return accountId ? `用户${accountId}` : '';
};

// 已读人头像：与群聊消息头像一致（绿色圆形 + 首字母）
const getReaderAvatarLabel = (reader) => {
  const name = getReaderDisplayName(reader);
  if (!name || name.startsWith('用户')) {
    const accountId = String(reader?.accountId || '').trim();
    return accountId ? accountId.slice(0, 1).toUpperCase() : 'U';
  }
  return name.length <= 2 ? name : name.substring(0, 1).toUpperCase();
};

const getChatAudioDurationText = (msg) => {
  const rawText = formatAudioDuration(getRawAudioDuration(msg));
  if (rawText) return rawText;
  return audioDurationMap.value[getChatAudioKey(msg)] || '--:--';
};

const hasChatAudioDuration = (msg) => getChatAudioDurationText(msg) !== '--:--';

const setChatAudioDuration = (msg, duration) => {
  const text = formatAudioDuration(duration);
  if (!text) return;
  const key = getChatAudioKey(msg);
  if (audioDurationMap.value[key] === text) return;
  audioDurationMap.value[key] = text;
};

const handleChatAudioMetadataLoaded = (msg, event) => {
  setChatAudioDuration(msg, event?.target?.duration);
};

const stopChatAudioMessage = () => {
  if (chatAudioPlayer) {
    chatAudioPlayer.pause();
    chatAudioPlayer.removeAttribute('src');
    chatAudioPlayer.load();
    chatAudioPlayer = null;
  }
  playingAudioKey.value = '';
};

const isChatAudioPlaying = (msg) => playingAudioKey.value === getChatAudioKey(msg);

const toggleChatAudioMessage = async (msg) => {
  const url = String(msg?.content || '').trim();
  if (!url) return;
  const key = getChatAudioKey(msg);
  if (playingAudioKey.value === key && chatAudioPlayer) {
    stopChatAudioMessage();
    return;
  }

  stopChatAudioMessage();
  const audio = new Audio(url);
  chatAudioPlayer = audio;
  playingAudioKey.value = key;

  audio.addEventListener('loadedmetadata', () => setChatAudioDuration(msg, audio.duration), { once: true });
  audio.addEventListener('ended', stopChatAudioMessage, { once: true });
  audio.addEventListener('error', stopChatAudioMessage, { once: true });

  try {
    await audio.play();
  } catch (error) {
    console.error('[ChatWindow] play audio failed:', error);
    stopChatAudioMessage();
  }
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

const receiveLanguageDisplay = computed(() =>
  getLanguageDisplayName(translateConfigNew.value?.receiveSettings?.rec_LanguageTarget || 'zh', languageOptions.value)
);

const sendLanguageDisplay = computed(() =>
  getLanguageDisplayName(translateConfigNew.value?.sendSettings?.send_languageTarget || 'en', languageOptions.value)
);

const isMultipartServiceMessage = (msg) => {
  const senderId = String(msg?.sendId || '').trim();
  const multipartServiceId = activeSession.value?.multipartServiceId;
  if (!senderId || multipartServiceId === null || multipartServiceId === undefined) return false;
  if (Array.isArray(multipartServiceId)) {
    return multipartServiceId.some((id) => String(id || '').trim() === senderId);
  }
  const raw = String(multipartServiceId).trim();
  if (!raw) return false;
  return raw.split(/[,，\s]+/).some((id) => id.trim() === senderId) || raw.includes(senderId);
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


