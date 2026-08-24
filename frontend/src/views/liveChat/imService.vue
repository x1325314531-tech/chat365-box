<template>
  <div class="im-service-layout">
    <div class="im-service-main" :style="{ order: 0 }">
      <div class="im-service-container" :class="{ 'is-placed-top': effectivePluginListPlacedTop }">

        <PluginList 
          v-model:active-type="activeIndex"
          :type-list="typeList"
          :plugins="currentChatList"
          :activePluginId="activePluginId" 
          :loading="currentListLoading"
          :has-more="currentListHasMore"
          :empty-text="currentEmptyText"
          :force-placed-top="forcePluginListPlacedTop"
          @refresh="handleRefresh" 
          @load-more="handleLoadMorePlugins"
          @select-plugin="handleSelectPlugin"
          @layout-change="handlePluginLayoutChange"
          @select-type="handleSelectType"
        />
        <div class="im-service-body" >
          <SessionList 
            v-show="!isGroupChatActive"
            :sessions="sessions" 
            :activeSession="activeSession" 
            :failed-session-ids="failedSessionIds"
            :loading="loading"
            @select-session="handleSelectSession" 
            @edit-remark="handleEditRemark" 
          />
          <GroupManagement
            v-if="isGroupChatActive"
            :group-id="activeGroupId"
            :group="activeGroup"
            @back="handleGroupManagementBack"
          />

          <ChatWindow />
        </div>
      </div>
    </div>

    <!-- 全屏/最大化时 order:1 → 在 sidebar 左边 -->
    <!-- 非全屏/非最大化时 order:3 → 在 sidebar 右边 -->
    <div
      v-if="translationDrawerVisible"
      class="translation-drawer-container ai-polish-drawer-auto"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <drawerRightTranslateSetting
        :key="`${currentTranslateCardId}-${currentTranslateSessionKey}-${translateDrawerNonce}`"
        platform="talknow"
        :card-id="currentTranslateCardId"
        :session-key="currentTranslateSessionKey"
        :target="drawerTranslateSettingTarget"
        independent-session-key-error-description="请先选择一个会话"
        @close="translationDrawerVisible = false"
      />
    </div>

    <div
      v-if="historyDrawerVisible"
      class="history-drawer-container"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <HistoryDrawer
        :visible="historyDrawerVisible"
        :active-session="activeSession"
        @close="historyDrawerVisible = false"
        @locate="locateHistoryMessage"
      />
    </div>

    <div class="sidebar-div" :style="{ order: 2 }">
      <RightSidebar
        ref="rightSidebarRef"
        platform="talknow"
        :translation-visible="translationDrawerVisible"
        :history-visible="historyDrawerVisible"
        :conversation-id="currentTranslateSessionKey"
        :chat-id="currentTranslateCardId"
        @open-drawer="handleOpenDrawer"
      />
    </div>
  </div>
</template>

<script setup>
import { reactive, ref, computed, nextTick } from 'vue';
import PluginList from './components/plugin/PluginList.vue';
import SessionList from './components/session/SessionList.vue';
import GroupManagement from './components/group/GroupManagement.vue';
import ChatWindow from './components/chat/ChatWindow.vue';
import RightSidebar from './components/sidebar/rightSidebar.vue';
import HistoryDrawer from './components/history/HistoryDrawer.vue';
import drawerRightTranslateSetting from '@/views/drawerRight/drawerRightTranslateSetting/index.vue';
import { 
  getMessageList, acceptSession, 
  getLanguageList, imTranslation, editRemark, getPluginList,
  aiAgentChatTranslate
} from '@/api/box/imService';
import { ElMessage } from 'element-plus';
import { Search, Refresh, Loading, Picture, FolderAdd, MoreFilled } from '@element-plus/icons-vue'
import defaultAvatar from '@/assets/svgs/defaultAvatar.svg';
import whatsappIcon from '@/assets/svgs/whatsapp.svg';
import { formatChatTime} from '@/utils/formatTime.js'
import {
  Chat365FyType,
  normalizeFyType,
} from './utils/talknowTranslateConfig';
import {
  getIncomingMessageKey,
  isSameRenderedMessage,
} from './utils/messageHelpers';
import { useTypingPreview } from './composables/useTypingPreview';
import { useMessageCache } from './composables/useMessageCache';
import { useImageTranslation } from './composables/useImageTranslation';
import { useHistoryLocate } from './composables/useHistoryLocate';
import { usePluginList } from './composables/usePluginList';
import { useGroupChatList } from './composables/useGroupChatList';
import { useSessionList } from './composables/useSessionList';
import { useTalknowTranslation } from './composables/useTalknowTranslation';
import { useSessionSelection } from './composables/useSessionSelection';
import { useFileUpload } from './composables/useFileUpload';
import { useContextMenu } from './composables/useContextMenu';
import { useMessageDecorate } from './composables/useMessageDecorate';
import { useMessageSend } from './composables/useMessageSend';
import { useIncomingMessage } from './composables/useIncomingMessage';
import { useWebSocketConnection } from './composables/useWebSocketConnection';
import { useLiveChatLifecycle } from './composables/useLiveChatLifecycle';
import { useLiveChatProvide } from './composables/useLiveChatProvide';
// 状态变量
const loading = ref(false);
const keyword = ref('');
const statusFilter = ref('all');
const sessions = ref([]);
const plugins = ref([]);
const groupChatList = ref([]);
const groupChatLoading = ref(false);
const activePluginId = ref(null);
const messages = ref([]);
const activeSession = ref(null);
const messageText = ref('');
const visitorServiceStatus = ref('unknown');
const visitorServiceStatusByUserId = new Map();
const fromType = ref('');
const fromId = ref('');
const PLUGIN_UNAVAILABLE_TOAST_MESSAGE = '发送失败，相关插件';
const MAX_RENDERED_MESSAGES = 300;
const processingIncomingMessageKeys = new Set();
// 群聊会话 ID -> 群标识，用于将 WS 消息定位到具体群聊
const groupSessionKeyBySessionId = new Map();
const failedSessionIds = ref(new Set());
// 窗口最大化状态
const isMaximized = ref(false);
const RIGHT_SIDEBAR_WIDTH = 70;
const DRAWER_WIDTH = 330;
const HISTORY_DRAWER_WIDTH = 480;
// 获取用户信息，兼容原有逻辑
const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
const currentUserId = ref(userInfo.accountId || '114');
const {
  applyRenderedMessageLimit,
  getMessageMergeKey,
  idbGetSessionMessages,
  idbReplaceSessionMessages,
  idbUpsertMessage,
  normalizeSessionId,
  toSortTime,
  trimMessagesForRender,
} = useMessageCache({
  currentUserId,
  messages,
  maxRenderedMessages: MAX_RENDERED_MESSAGES,
});
const activeIndex = ref(1);
const typeList = ref([
   {
    name:'插件',
    id:1
   },
   {
    name:'群聊',
    id:2
   }
]);
const PLUGIN_TYPE = 1;
const GROUP_CHAT_TYPE = 2;
const isGroupChatActive = computed(() => Number(activeIndex.value) === GROUP_CHAT_TYPE);
const currentChatList = computed(() => isGroupChatActive.value ? groupChatList.value : plugins.value);
const currentListLoading = computed(() => isGroupChatActive.value ? groupChatLoading.value : pluginPagination.loading);
const currentListHasMore = computed(() => isGroupChatActive.value ? false : pluginPagination.hasMore);
const currentEmptyText = computed(() => isGroupChatActive.value ? '暂无群聊' : '暂无插件');
const activeGroup = computed(() => {
  if (!isGroupChatActive.value) return null;
  return groupChatList.value.find((item) => String(item.id) === String(activePluginId.value)) || null;
});
const activeGroupId = computed(() => activeGroup.value?.groupId || activeGroup.value?.id || '');

const handleSelectType = async (val) => {
  activeIndex.value = val;
  if (Number(activeIndex.value) === GROUP_CHAT_TYPE) {
    await loadGroupChatList({ selectFirst: true });
    return;
  }
  const initialPlugin = await loadPlugins();
  const selectedPlugin = plugins.value.find((item) => String(item.id) === String(activePluginId.value)) || initialPlugin;
  if (selectedPlugin) {
    await handleSelectPlugin(selectedPlugin);
  }
};
const {
  closeWebSocket,
  decryptMessageForRender,
  handleNetworkOffline,
  handleNetworkOnline,
  hasRenderableMessageText,
  initWebSocket,
  isPluginUnavailablePayload,
  removePendingContextIv,
  sendWsPayload,
  ws,
  wsStatus,
} = useWebSocketConnection({
  activePluginId,
  markPendingMessagesFailed: (...args) => markPendingMessagesFailed(...args),
  onMessage: (...args) => onWSMessage(...args),
});

const translateDialogVisible = ref(false);
const languageLoading = ref(false);
const languageOptions = ref([]);
const pluginPagination = reactive({
  pageNum: 1,
  pageSize: 8,
  total: 0,
  hasMore: true,
  loading: false
});
const translateSettingForm = reactive({
  sourceLanguage: 'zh',
  targetLanguage: 'en',
  translateToggle: true,
  sendTranslate: true,
  receiveTranslate: true,
  translatePreview: false,
  sendMessageWithChinese: true,
  fyType: 1,
});

const isEditingPreview = ref(false);
const previewTranslatedText = ref('');
const translatingInput = ref(false);
const pendingOriginalText = ref('');
const pendingTranslatedText = ref('');
const imageTranslationMap = ref({});
const domRefs = {};

const pagination = reactive({
  pageNum: 1,
  pageSize: 20,
  hasMore: true,
  loading: false
});

const remarkDialogVisible = ref(false);
const remarkSaving = ref(false);
const remarkForm = reactive({
  sessionId: null,
  remark: ''
});
// 插件端发送图片权限默认开启；只有接口明确返回关闭状态时才关闭
const fileSwitch = ref(true);
const {
  enableUploadForNewSessions,
  handlenfileSwitch,
  handlenfileSwitchRefresh,
  handleUploadError,
  handleUploadStart,
  handleUploadSuccess,
  headers,
  uploadingImage,
  uploadUrl,
} = useFileUpload({
  activeSession,
  fileSwitch,
  sendMessage: (...args) => sendMsg(...args),
});

const translationDrawerVisible = ref(false);
const historyDrawerVisible = ref(false);
const drawerTranslateSettingTarget = ref('send');
const translateDrawerNonce = ref(0);
const rightSidebarRef = ref(null);
const isPluginListPlacedTop = ref(false);
const translateConfigNew = ref(null);
const normalPreviewVisible = ref(false);
const normalPreviewText = ref('');
const normalPreviewSourceText = ref('');
const aiPolishVisible = ref(false);
const aiPolishOptions = ref([]);
const aiPolishSelectedIndex = ref(0);
const aiPolishShowZh = ref(false);
const aiPolishZhLines = ref([]);
const currentTranslateCardId = computed(() => String(activePluginId.value || ''));
const currentTranslateSessionKey = computed(() => {
  if (!activeSession.value?.id || !activePluginId.value) return '';
  return `talknow_${activePluginId.value}_${activeSession.value.id}`;
});
const forcePluginListPlacedTop = computed(() => false);
const effectivePluginListPlacedTop = computed(() => isPluginListPlacedTop.value);

const getActiveVisitorUserId = () => String(activeSession.value?.user1Id || '').trim();
const getCachedVisitorServiceStatus = (user1Id) => {
  const key = String(user1Id || '').trim();
  return key ? visitorServiceStatusByUserId.get(key) || 'unknown' : 'unknown';
};
const applyCachedVisitorOnlineStatus = (session) => {
  const cachedStatus = getCachedVisitorServiceStatus(session?.user1Id);
  if (cachedStatus === 'connected') return { ...session, online: true };
  if (cachedStatus === 'disconnected') return { ...session, online: false };
  return session;
};
const patchSessionOnlineByUserId = (user1Id, online) => {
  const key = String(user1Id || '').trim();
  if (!key) return false;
  let changed = false;
  sessions.value = sessions.value.map((session) => {
    if (String(session?.user1Id || '').trim() !== key) return session;
    changed = true;
    return { ...session, online };
  });
  if (String(activeSession.value?.user1Id || '').trim() === key) {
    activeSession.value = { ...activeSession.value, online };
  }
  return changed;
};
const getVisitorEventUserId = (msgData) => {
  if (msgData?.action === 'VISITOR_ONLINE') {
    const data = msgData.data && typeof msgData.data === 'object' ? msgData.data : {};
    return String(data.user1Id || '').trim();
  }
  if (msgData?.action === 'VISITOR_OFFLINE') {
    return String(msgData.data || '').trim();
  }
  return '';
};
const updateActiveVisitorServiceStatus = (msgData) => {
  const activeVisitorUserId = getActiveVisitorUserId();
  const eventVisitorUserId = getVisitorEventUserId(msgData);
  if (!eventVisitorUserId) return false;
  const nextStatus = msgData.action === 'VISITOR_ONLINE' ? 'connected' : 'disconnected';
  visitorServiceStatusByUserId.set(eventVisitorUserId, nextStatus);
  patchSessionOnlineByUserId(eventVisitorUserId, nextStatus === 'connected');
  if (!activeVisitorUserId || eventVisitorUserId !== activeVisitorUserId) return false;
  visitorServiceStatus.value = nextStatus;
  return true;
};

const handleOpenDrawer = (id) => {
  if (id === 'translation') {
    const nextVisible = !translationDrawerVisible.value;
    if (nextVisible) {
      historyDrawerVisible.value = false;
      translateDrawerNonce.value += 1;
      drawerTranslateSettingTarget.value = 'send';
    }
    translationDrawerVisible.value = nextVisible;
    return;
  }

  if (id === 'history') {
    const nextVisible = !historyDrawerVisible.value;
    if (nextVisible) {
      translationDrawerVisible.value = false;
    }
    historyDrawerVisible.value = nextVisible;
  }
};

// Template Refs


// 计算属性
const filteredSessions = computed(() => {
  return sessions.value.filter(s => {
    const matchKey = String(s.user1Id).toLowerCase().includes(keyword.value.toLowerCase());
    if (statusFilter.value === 'wait') return matchKey && !s.user2Id;
    if (statusFilter.value === 'active') return matchKey && s.user2Id;
    return matchKey;
  });
});

const waitCount = computed(() => {
  return sessions.value.filter(s => !s.user2Id).length;
});
const getIpAddress=(item,key) => { 
  try {
    const pluginProfiles = JSON.parse(item.pluginProfiles)
    return  pluginProfiles[key]  || ''

  } catch (e) {
    return  '';
  }
 };

const syncActivePluginUnreadCount = () => {
  if (!activePluginId.value) return;
  syncPluginUnreadCount(activePluginId.value, getPluginUnreadTotal(sessions.value));
};

const getMessagePluginId = (payload) => {
  const data = payload?.data && typeof payload.data === 'object' ? payload.data : null;
  return String(
    payload?.pluginId ??
    payload?.plugin_id ??
    data?.pluginId ??
    data?.plugin_id ??
    ''
  ).trim();
};

const isCurrentPluginMessage = (pluginId) => {
  return !pluginId || String(pluginId) === String(activePluginId.value || '');
};

const {
  closeContextMenu,
  contextMenuPosition,
  contextMenuVisible,
  handleContextMenu,
  handleRevoke,
} = useContextMenu({
  activeSession,
  idbUpsertMessage,
  isSelf: (...args) => isSelf(...args),
});

const getSessionDisplayName = (session) => {
  if (!session) return '';
  return session.remark || session.user1Id;
};

const hasRenderedMessage = (msg, sessionId = '') => {
  if (!msg) return false;
  const incomingKey = getIncomingMessageKey(msg, sessionId);
  return messages.value.some((item) => {
    if (isSameRenderedMessage(msg, item)) return true;
    return getIncomingMessageKey(item, sessionId) === incomingKey;
  });
};

const hasLatestSendFailedMessage = (list = []) => {
  if (!Array.isArray(list) || !list.length) return false;
  let latest = null;
  list.forEach((item, index) => {
    if (!item) return;
    const time = toSortTime(item.createTime) || 0;
    if (!latest || time > latest.time || (time === latest.time && index > latest.index)) {
      latest = { item, time, index };
    }
  });
  return latest?.item?.sendFailed === true;
};

const setSessionFailedState = (sessionId, failed) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid) return;
  const next = new Set(failedSessionIds.value);
  if (failed) {
    next.add(sid);
  } else {
    next.delete(sid);
  }
  failedSessionIds.value = next;
};

const syncSessionFailedState = (sessionId, list = []) => {
  setSessionFailedState(sessionId, hasLatestSendFailedMessage(list));
};

const syncCachedSessionFailedState = async (sessionId) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid) return;
  const cached = await idbGetSessionMessages(sid);
  syncSessionFailedState(sid, cached);
};

const isTextMessage = (msg) => msg.messageType == 0 || !msg.messageType;
const isSelf = (msg) => String(msg.sendId) === String(currentUserId.value);

const {
  appendMessageReader,
  decorateIncomingMessage,
  decorateMessagesForDisplay,
  getMsgAvatarLabel,
  getMsgAvatarTheme,
  getMsgAvatarTitle,
  hydrateReadAccountNames,
  isAllGroupMembersRead,
  isExcludedReadAccount,
  markMessageRead,
  mergeReadReceiptFromCache,
  normalizeReadList,
  resolveSenderNames,
  senderNameMap,
} = useMessageDecorate({
  activeSession,
  currentUserId,
  decryptMessageForRender,
  idbUpsertMessage,
  isGroupChatActive,
  isSelf,
  isTextMessage,
  translateConfigNew,
  translateSettingForm,
  translateText: (...args) => translateText(...args),
  userInfo,
});

const mergeServerMessagesWithCache = (serverMessages, cachedMessages) => {
  const cachedMap = new Map();
  const cachedTranslatedMap = new Map();
  (cachedMessages || []).forEach(item => {
    cachedMap.set(getMessageMergeKey(item), item);
    if (isTextMessage(item) && item.translatedContent) {
      const translatedKey = `${item.sendId || ''}:${item.translatedContent}`;
      cachedTranslatedMap.set(translatedKey, item);
    }
  });
  const merged = (serverMessages || []).map(item => {
    let cached = cachedMap.get(getMessageMergeKey(item));
    if (!cached && isSelf(item)) {
      const translatedKey = `${item.sendId || ''}:${item.content || ''}`;
      cached = cachedTranslatedMap.get(translatedKey);
    }
    if (!cached) return item;
    const readReceipt = mergeReadReceiptFromCache(cached, item);
    const cachedFileName = String(cached.fileName || cached.name || '').trim();
    const itemFileName = String(item.fileName || item.name || '').trim();
    const base = isTextMessage(item)
      ? {
        ...item,
        content: cached.content || item.content,
        translatedContent: cached.translatedContent || item.translatedContent || '',
      }
      : { ...item };
    return {
      ...base,
      ...readReceipt,
      fileName: cachedFileName || itemFileName,
    };
  });
  const isRepresentedByServer = (cached) =>
    merged.some((item) => {
      if (cached.id != null && item.id === cached.id) return true;
      if (cached.contextId && item.contextId === cached.contextId) return true;
      if (findServerMessageForPending(cached, [item])) return true;
      if (isSameRenderedMessage(item, cached)) return true;
      return getMessageMergeKey(item) === getMessageMergeKey(cached);
    });
  const failedCachedMessages = (cachedMessages || [])
    .filter((item) => item?.sendFailed === true && !isRepresentedByServer(item));
  const pendingCachedMessages = (cachedMessages || [])
    .filter((item) => item?.sendPending === true && !item?.sendFailed && !isRepresentedByServer(item));
  return [...merged, ...failedCachedMessages, ...pendingCachedMessages]
    .sort((a, b) => (toSortTime(a.createTime) || 0) - (toSortTime(b.createTime) || 0));
};

// 业务方法
const decryptSessionLastContent = async (session) => {
  if (!session?.lastContent) return session;
  if (['1', '2', '4', '6'].includes(String(session?.lastMessageType))) return session;
  try {
    const decrypted = await decryptMessageForRender({
      ...session,
      content: session.lastContent,
      messageType: session.lastMessageType,
    });
    const lastContent = String(
      decrypted?.content ||
      decrypted?.translatedContent ||
      decrypted?.originalContent ||
      ''
    ).trim();
    return lastContent ? { ...session, lastContent } : session;
  } catch (error) {
    console.warn('[imService] decrypt latest session content failed:', error);
    return session;
  }
};

const normalizeLatestSession = async (session) => {
  const withOnline = applyCachedVisitorOnlineStatus(session);
  return decryptSessionLastContent(withOnline);
};

const handleGroupManagementBack = () => {
  void handleSelectType(PLUGIN_TYPE);
};

const handleEditRemark = (session) => {
  remarkForm.sessionId = session.id;
  remarkForm.remark = session.remark || '';
  remarkDialogVisible.value = true;
};

const submitRemark = async () => {
  if (!remarkForm.sessionId) return;
  remarkSaving.value = true;
  try {
    await editRemark({
      sessionId: remarkForm.sessionId,
      remark: remarkForm.remark || ''
    });
    const target = sessions.value.find(s => String(s.id) === String(remarkForm.sessionId));
    if (target) target.remark = remarkForm.remark || '';
    if (activeSession.value && String(activeSession.value.id) === String(remarkForm.sessionId)) {
      activeSession.value.remark = remarkForm.remark || '';
    }
    ElMessage.success('备注修改成功');
    remarkDialogVisible.value = false;
  } catch (e) {
    ElMessage.error('备注修改失败');
  } finally {
    remarkSaving.value = false;
  }
};

const scrollToBottom = () => {
  const el = domRefs.messageList?.value;
  if (!el) return;
  el.scrollTop = el.scrollHeight;
  requestAnimationFrame(() => {
    el.scrollTop = el.scrollHeight;
  });
};

const {
  adjustPluginUnreadCount,
  getPluginAvatar,
  getPluginConfig,
  getPluginPhone,
  getPluginPlatform,
  getPluginUnreadTotal,
  isPluginOnline,
  loadPlugins,
  movePluginToFront,
  syncPluginUnreadCount,
} = usePluginList({
  activePluginId,
  clearActiveConversation: (...args) => clearActiveConversation(...args),
  defaultAvatar,
  fromId,
  fromType,
  isMaximized,
  pluginPagination,
  plugins,
  resolveSessionListParams: (...args) => resolveSessionListParams(...args),
});

const {
  clearReadSessionTimer,
  clearReadSessionTimers,
  loadSessions,
  moveSessionToFrontWithPatch,
  scheduleReadSession,
} = useSessionList({
  activePluginId,
  adjustPluginUnreadCount,
  enableUploadForNewSessions,
  fromId,
  groupChatType: GROUP_CHAT_TYPE,
  groupSessionKeyBySessionId,
  loading,
  normalizeLatestSession,
  sessions,
  syncActivePluginUnreadCount,
});

const {
  findGroupChatItem,
  formatGroupLatestMessage,
  getMessageGroupKey,
  handleActiveGroupMessageRead,
  loadGroupChatList,
  loadGroupMemberProfiles,
  patchGroupByNewMessage,
} = useGroupChatList({
  activePluginId,
  clearActiveConversation: (...args) => clearActiveConversation(...args),
  fromId,
  fromType,
  groupChatList,
  groupChatLoading,
  groupChatType: GROUP_CHAT_TYPE,
  onSelectPlugin: (item) => handleSelectPlugin(item),
  senderNameMap,
  sessions,
});

const saveTranslateConfig = () => {
  if (activeSession.value && activeSession.value.id) {
    persistTranslateSettingCache(activeSession.value.id);
  }
};

const handleTranslateToggle = () => {
  translateSettingForm.translateToggle = !translateSettingForm.translateToggle;
  saveTranslateConfig();
};

const loadLanguageOptions = async () => {
  languageLoading.value = true;
  try {
    const res = await getLanguageList({ pageNum: 1, pageSize: 1000 });
    languageOptions.value = res.data || [];
  } catch (e) {
    ElMessage.error('获取语言列表失败');
  } finally {
    languageLoading.value = false;
  }
};

const handleConfirmTranslateSetting = () => {
  translateDialogVisible.value = false;
  persistTranslateSettingCache(activeSession.value && activeSession.value.id);
  ElMessage.success('翻译设置已更新');
};

const hasChinese = (text) => /[\u4e00-\u9fa5]/.test(text);

const isTranslateSkippableText = (text) => {
  const cleanText = String(text || '').trim();
  if (!cleanText) return false;
  const remainingText = cleanText
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[\u200d\ufe0e\ufe0f\s]/g, '');
  if (!remainingText) return true;
  return /[0-9０-９]/.test(remainingText) && /^[0-9０-９.,，。+\-:%％/\\]+$/.test(remainingText);
};

const extractTranslatedText = (res) => {
  const data = res && res.data;
  if (!data) return '';
  if (typeof data === 'string') return data;
  return data.translatedText || data.translation ||data.translatedContent || data.result || data.text || '';
};

const translateText = async ({ text, targetLang, fromLang, useAi = false }) => {
  if (!text) return '';
  if (targetLang === fromLang) return text;
  if (isTranslateSkippableText(text)) return '';
  try {
    const res = useAi
      ? await aiAgentChatTranslate({
          content: text,
          targetLanguage: targetLang || 'en',
          validationLevel: 'rules',
          englishDialect: 'british',
          modelName: 'Gemini',
          history: [],
        })
      : await imTranslation({ text, targetLang, fromLang });
    const translated = extractTranslatedText(res);
    if (!translated) {
      ElMessage.warning('翻译结果为空，请重试');
      return '';
    }
    return translated;
  } catch (e) {
    ElMessage.error('翻译失败，请重试');
    return '';
  }
};

const {
  getImageTranslationState,
  handleTranslateImageMessage,
} = useImageTranslation({
  currentTranslateSessionKey,
  imageTranslationMap,
  translateConfigNew,
});

const handleRefresh = async () => { 
  if (isGroupChatActive.value) {
    await loadGroupChatList({ selectFirst: false });
    return;
  }
  const initialPlugin = await loadPlugins({ reset: true });
  if (!initialPlugin) return;
  // 以刷新结束时当前选中插件为准，避免刷新过程中切换插件后仍拉旧插件会话
  const targetPlugin = plugins.value.find((item) => String(item.id) === String(activePluginId.value)) || initialPlugin;
  const initialSessions = await loadSessions(resolveSessionListParams(targetPlugin));
  if (initialSessions && initialSessions.length > 0) {
    const keepCurrent = activeSession.value
      && initialSessions.some((session) => String(session.id) === String(activeSession.value.id));
    if (!keepCurrent) {
      await handleSelectSession(initialSessions[0]);
    }
  } else if (String(activePluginId.value) === String(targetPlugin.id)) {
    clearActiveConversation();
  }
};

const handleLoadMorePlugins = () => {
  if (isGroupChatActive.value) return;
  void loadPlugins();
};

const handlePluginLayoutChange = (placedTop) => {
  isPluginListPlacedTop.value = !!placedTop;
};

const translateTypingContent = async (content, version) => {
  if (!translateSettingForm.translateToggle || !translateSettingForm.receiveTranslate) return '';
  const receiveSettings= translateConfigNew.value.receiveSettings
  const fromLang = receiveSettings.rec_LanguageSource;
  const targetLang = receiveSettings.rec_LanguageTarget;
  if (!fromLang || !targetLang || fromLang === targetLang || isTranslateSkippableText(content)) return '';

  try {
    const history=[];
    // if(messages.value.length){ 
    //   history = messages.value.map(item=>{
    //     return {
    //       role:item.type==='user'?'user':'assistant',
    //       content:item.content
    //     }
    //   })
    // }

const data= {
      content: content,
      targetLanguage: targetLang || 'en',
      validationLevel: 'rules',
      englishDialect: 'british',
      modelName: 'Gemini',
      history: []
    };
  
    const res = await aiAgentChatTranslate(data);
    if (version !== undefined && typingPreview.content !== content) return '';
    return extractTranslatedText(res);
  } catch (e) {
    console.error('Inputting translation failed:', e);
    return '';
  }
};

const {
  typingPreview,
  clearTypingPreview,
  discardTypingSessionSnapshot,
  handleInputtingMessage,
} = useTypingPreview({
  sessions,
  activeSession,
  translateTypingContent,
  scrollToBottom,
});

const {
  handleScroll,
  locateHistoryMessage,
} = useHistoryLocate({
  activeSession,
  decorateMessagesForDisplay,
  domRefs,
  messages,
  pagination,
});

let previewTimer = null;
const clearPreviewTranslateTimer = () => {
  if (previewTimer) {
    clearTimeout(previewTimer);
    previewTimer = null;
  }
};

const handleMessageInputChange = () => {
  const current = (messageText.value || '').trim();
  if (pendingTranslatedText.value && current !== pendingTranslatedText.value.trim()) {
    resetPendingTranslation();
  }

  const fyType = normalizeFyType(translateSettingForm.fyType);
  if (!current) {
    resetTranslatePanels();
    return;
  }

  if (fyType === Chat365FyType.NORMAL_PREVIEW || fyType === Chat365FyType.AI_PREVIEW) {
    if (normalPreviewSourceText.value && current !== normalPreviewSourceText.value.trim()) {
      resetTranslatePanels();
    }
    clearPreviewTranslateTimer();
    previewTimer = setTimeout(() => {
      void refreshTranslatePanelsForInput();
    }, 800);
    return;
  }

  if (fyType === Chat365FyType.AI_POLISH) {
    clearPreviewTranslateTimer();
    closeNormalPreviewPanel();
    closeAiPolishPanel();
    return;
  }

  resetTranslatePanels();
};

const resetPendingTranslation = () => {
  pendingOriginalText.value = '';
  pendingTranslatedText.value = '';
  translatingInput.value = false;
};

const {
  buildTalknowHistory,
  closeAiPolishPanel,
  closeNormalPreviewPanel,
  getSendBlockChinese,
  handleAiPolishShowZhChange,
  handleFyTypeChange,
  handleFyTypeGearClick,
  loadTranslateSettingCache,
  onTranslateConfigUpdated,
  openTranslationDrawer,
  persistTranslateSettingCache,
  refreshTranslatePanelsForInput,
  reloadTalknowTranslateConfig,
  resetTranslatePanels,
  retryAiPolishZhLine,
  sendFromAiPolishPanel,
  sendFromNormalPreviewPanel,
  validateTranslatedBeforeSend,
} = useTalknowTranslation({
  activeSession,
  aiPolishOptions,
  aiPolishSelectedIndex,
  aiPolishShowZh,
  aiPolishVisible,
  aiPolishZhLines,
  buildHistory: (limit = 3) => {
    const uid = String(currentUserId.value || '');
    return messages.value
      .filter((m) => m.messageType == 0 || !m.messageType)
      .slice(-limit)
      .map((m) => ({
        type: String(m.sendId) === uid ? 'assistant' : 'user',
        content: String(m.content || '').trim(),
      }))
      .filter((item) => item.content);
  },
  currentTranslateSessionKey,
  drawerTranslateSettingTarget,
  hasChinese,
  isTranslateSkippableText,
  messageText,
  normalPreviewSourceText,
  normalPreviewText,
  normalPreviewVisible,
  previewTranslatedText,
  resetPendingTranslation,
  sendText: (...args) => sendMsg(...args),
  translateConfigNew,
  translateDrawerNonce,
  translateSettingForm,
  translatingInput,
  translationDrawerVisible,
});

const {
  clearActiveConversation,
  handleSelectPlugin,
  handleSelectSession,
  resolveSessionListParams,
} = useSessionSelection({
  activeGroup,
  activeGroupId,
  activePluginId,
  activeSession,
  adjustPluginUnreadCount,
  clearTypingPreview,
  contextMenuVisible,
  decorateMessagesForDisplay,
  fileSwitch,
  findGroupChatItem,
  fromId,
  fromType,
  getCachedVisitorServiceStatus,
  groupChatList,
  groupChatType: GROUP_CHAT_TYPE,
  hydrateReadAccountNames,
  idbGetSessionMessages,
  idbReplaceSessionMessages,
  isGroupChatActive,
  loadGroupMemberProfiles,
  loadSessions,
  loadTranslateSettingCache,
  mergeServerMessagesWithCache,
  messageText,
  messages,
  pagination,
  pluginType: PLUGIN_TYPE,
  plugins,
  resetPendingTranslation,
  resetTranslatePanels,
  reloadTalknowTranslateConfig,
  resolveSenderNames,
  rightSidebarRef,
  scrollToBottom,
  senderNameMap,
  sessions,
  syncSessionFailedState,
  trimMessagesForRender,
  visitorServiceStatus,
  refreshFileSwitch: handlenfileSwitchRefresh,
});

const handlePreviewDblClick = () => {
  isEditingPreview.value = true;
  nextTick(() => {
    if (domRefs.previewInput?.value) {
      domRefs.previewInput?.value.focus();
    }
  });
};

const updateSidebarLastMsg = (content, type) => {
  const latestMessage = formatGroupLatestMessage(content, type);
  const current = sessions.value.find(s => String(s.id) === String(activeSession.value.id));
  if (current) {
    discardTypingSessionSnapshot(current.id);
    current.lastContent = content;
    current.lastMessageType = type;
    current.lastTime = new Date().toISOString();
  }
  if (!isGroupChatActive.value) return;
  const currentGroupKey = String(activeGroupId.value || activePluginId.value || '');
  if (!currentGroupKey) return;
  const currentGroup = groupChatList.value.find((item) =>
    String(item.id) === currentGroupKey || String(item.groupId) === currentGroupKey
  );
  if (!currentGroup) return;
  currentGroup.latestMessage = latestMessage;
  currentGroup.lastContent = latestMessage;
  currentGroup.lastMessageContent = latestMessage;
  currentGroup.lastMessageType = type;
  currentGroup.lastTime = new Date().toISOString();
};

const {
  clearSendPendingState,
  confirmCachedMessageFromServerMessage,
  confirmLocalMessageFromServerMessage,
  findServerMessageForPending,
  handleRetryMessage,
  markPendingMessagesFailed,
  pendingSentContextIds,
  removePendingSentContext,
  removePluginUnavailableSentMessages,
  sendFromPreview,
  sendMsg,
  sendTextMessage,
} = useMessageSend({
  activeSession,
  aiPolishOptions,
  aiPolishSelectedIndex,
  aiPolishVisible,
  applyRenderedMessageLimit,
  buildTalknowHistory,
  clearPreviewTranslateTimer,
  currentTranslateSessionKey,
  currentUserId,
  decorateIncomingMessage,
  decryptMessageForRender,
  getMessageMergeKey,
  getSendBlockChinese,
  hasChinese,
  hasRenderableMessageText,
  idbGetSessionMessages,
  idbReplaceSessionMessages,
  idbUpsertMessage,
  isEditingPreview,
  isSameRenderedMessage,
  isSelf,
  isTextMessage,
  isTranslateSkippableText,
  messageText,
  messages,
  normalPreviewSourceText,
  normalPreviewText,
  normalPreviewVisible,
  onRemovePendingContext: removePendingContextIv,
  pagination,
  previewTranslatedText,
  refreshTranslatePanelsForInput,
  resetPendingTranslation,
  resetTranslatePanels,
  scrollToBottom,
  sendFromAiPolishPanel,
  sendFromNormalPreviewPanel,
  sendWsPayload,
  syncSessionFailedState,
  translateSettingForm,
  translatingInput,
  updateSidebarLastMsg,
  validateTranslatedBeforeSend,
  ws,
  wsStatus,
  nextTick,
});

const handleAccept = async () => {
  const res = await acceptSession(activeSession.value.id);
  if (res.code === 200) {
    ElMessage.success('接线成功');
    activeSession.value.user2Id = currentUserId.value;
  }
};

const { onWSMessage } = useIncomingMessage({
  activeGroupId,
  activePluginId,
  activeSession,
  adjustPluginUnreadCount,
  appendMessageReader,
  applyRenderedMessageLimit,
  clearReadSessionTimer,
  clearSendPendingState,
  clearTypingPreview,
  confirmCachedMessageFromServerMessage,
  confirmLocalMessageFromServerMessage,
  decorateIncomingMessage,
  decryptMessageForRender,
  failedPluginMessage: PLUGIN_UNAVAILABLE_TOAST_MESSAGE,
  findGroupChatItem,
  getMessageGroupKey,
  getMessagePluginId,
  groupSessionKeyBySessionId,
  handleActiveGroupMessageRead,
  handleInputtingMessage,
  handleRefresh,
  hasRenderableMessageText,
  hasRenderedMessage,
  idbUpsertMessage,
  isCurrentPluginMessage,
  isGroupChatActive,
  isPluginUnavailablePayload,
  isSelf,
  loadGroupChatList,
  loadSessions,
  markMessageRead,
  messageText,
  messages,
  moveSessionToFrontWithPatch,
  patchGroupByNewMessage,
  pendingSentContextIds,
  processingIncomingMessageKeys,
  removePendingSentContext,
  removePluginUnavailableSentMessages,
  resolveSenderNames,
  resolveSessionListParams,
  scheduleReadSession,
  senderNameMap,
  sessions,
  syncSessionFailedState,
  updateActiveVisitorServiceStatus,
  updateSidebarLastMsg,
});

const formatMsgTime = (t, isChatRoom = true, baseTime = Date.now()) => {
  return formatChatTime(t, isChatRoom, baseTime);
};


// 生命周期
useLiveChatLifecycle({
  clearActiveConversation,
  clearContextMenu: closeContextMenu,
  clearReadSessionTimers,
  clearTypingPreview,
  closeWebSocket,
  handleNetworkOffline,
  handleNetworkOnline,
  handleSelectSession,
  initWebSocket,
  isMaximized,
  loadLanguageOptions,
  loadPlugins,
  loadSessions,
  onTranslateConfigUpdated,
  resolveSessionListParams,
  sessions,
  translationDrawerVisible,
  historyDrawerVisible,
  rightSidebarWidth: RIGHT_SIDEBAR_WIDTH,
  drawerWidth: DRAWER_WIDTH,
  historyDrawerWidth: HISTORY_DRAWER_WIDTH,
});


useLiveChatProvide({
  state: {
    activeSession, fileSwitch, translateSettingForm, translateConfigNew, languageOptions,
    messages, pagination, userInfo, typingPreview, previewTranslatedText,
    isEditingPreview, uploadingImage, messageText, translatingInput,
    isGroupChatActive,
    imageTranslationMap,
    senderNameMap,
    failedSessionIds,
    wsStatus, visitorServiceStatus, contextMenuVisible, contextMenuPosition, translateDialogVisible,
    remarkDialogVisible, remarkForm, remarkSaving, uploadUrl, headers,
    normalPreviewVisible, normalPreviewText, aiPolishVisible, aiPolishOptions,
    aiPolishSelectedIndex, aiPolishShowZh, aiPolishZhLines
  },
  methods: {
    handlenfileSwitch, handlenfileSwitchRefresh, handleTranslateToggle,
    saveTranslateConfig, handleAccept, handleSelectSession, handleScroll,
    handleContextMenu, isSelf, getMsgAvatarTheme, getMsgAvatarTitle,
    getMsgAvatarLabel, formatMsgTime, isAllGroupMembersRead, handlePreviewDblClick, sendFromPreview,
    handleUploadStart, handleUploadSuccess, handleUploadError,
    handleMessageInputChange, sendTextMessage, handleRevoke,
    handleConfirmTranslateSetting, submitRemark,
    handleFyTypeChange, handleFyTypeGearClick, openTranslationDrawer,
    sendFromNormalPreviewPanel, sendFromAiPolishPanel,
    closeNormalPreviewPanel, closeAiPolishPanel,
    retryAiPolishZhLine, handleAiPolishShowZhChange, reloadTalknowTranslateConfig,
    sendMsg, handleRetryMessage, handleTranslateImageMessage, getImageTranslationState
  },
  domRefs
});
</script>
<style scoped>
.im-service-layout {
  display: flex;
  height: 100%;
  width: 100%;
  overflow: hidden;
}

.im-service-main {
  flex: 1;
  min-width: 0;
  height: 100%;
  overflow: hidden;
}

.sidebar-div {
  width: 70px;
  height: 100%;
  background-color: #f8f9fa;
  border-left: 1px solid #e0e0e0;
  flex-shrink: 0;
  position: relative;
  z-index: 3;
}

.translation-drawer-container {
  width: 330px;
  height: 100%;
  flex-shrink: 0;
  background: #fff;
  border-left: 1px solid #eee;
  overflow: hidden;
  position: relative;
  z-index: 2;
}

.history-drawer-container {
  width: clamp(360px, 34vw, 480px);
  height: 100%;
  flex-shrink: 0;
  background: #fff;
  border-left: 1px solid #eee;
  overflow: hidden;
  position: relative;
  z-index: 2;
}

@media (max-width: 1280px) {
  .history-drawer-container {
    width: clamp(360px, 38vw, 420px);
  }

  .translation-drawer-container {
    width: 300px;
    max-width: 34vw;
  }
}

:deep(.history-locate-highlight) {
  animation: history-locate-pulse 1.6s ease;
}

@keyframes history-locate-pulse {
  0%, 100% {
    filter: none;
    box-shadow: none;
  }
  20%, 80% {
    filter: drop-shadow(0 0 10px rgba(175, 176, 177, 0.45));
    box-shadow: inset 0 0 0 999px rgba(242, 242, 242, 0.92);
  }
}

.ai-polish-drawer-auto {
  overflow-y: auto;
}

.ai-polish-drawer-auto::-webkit-scrollbar {
  width: 6px;
}

.ai-polish-drawer-auto::-webkit-scrollbar-thumb {
  background: #c1cdd1;
  border-radius: 10px;
}

.ai-polish-drawer-auto::-webkit-scrollbar-track {
  background: rgba(0, 0, 0, 0.03);
  border-radius: 10px;
}

.im-service-container {
  --sidebar-bg: #ffffff;
  --chat-bg: #f5f7fa;
  --primary: #409eff;
  --text-main: #303133;
  --text-sub: #909399;
  --border-color: #ebeef5;
  
  display: flex;
  height:100%;
  min-width: 0;
  background: #fff;
  border: 1px solid var(--border-color);
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
}

.im-service-container.is-placed-top {
  flex-direction: column;
}

.im-service-body {
  display: contents;
}

.im-service-container.is-placed-top .im-service-body {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.custom-context-menu {
  position: fixed;
  z-index: 9999;
  background: #fff;
  border-radius: 4px;
  box-shadow: 0 2px 12px 0 rgba(0, 0, 0, 0.1);
  padding: 5px 0;
  margin: 0;
  list-style: none;
}
.custom-context-menu li {
  padding: 8px 20px;
  cursor: pointer;
  font-size: 14px;
  color: #606266;
}
.custom-context-menu li:hover {
  background: #ecf5ff;
  color: #409eff;
}

/* 宸︿晶杈规爮 */
.im-service-container .im-sidebar {
  width: 300px;
  background: var(--sidebar-bg);
  border-right: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
}

.im-service-container .im-sidebar .sidebar-header {
  padding: 16px;
  border-bottom: 1px solid #f0f2f5;
}

.im-service-container .im-sidebar .sidebar-header .filter-tabs {
  margin-top: 12px;
}

.im-service-container .im-sidebar .sidebar-header .filter-tabs :deep(.el-radio-group) {
  display: flex;
  width: 100%;
}

.im-service-container .im-sidebar .sidebar-header .filter-tabs :deep(.el-radio-group) .el-radio-button {
  flex: 1;
}

.im-service-container .im-sidebar .sidebar-header .filter-tabs :deep(.el-radio-group) .el-radio-button .el-radio-button__inner {
  width: 100%;
}

.im-service-container .im-sidebar .im-session-list {
  flex: 1;
  overflow-y: auto;
}
.messages-empty { 
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  color: var(--text-sub);
  font-size: 14px;
}
.im-service-container .im-sidebar .im-session-list .session-item {
  display: flex;
  padding: 14px;
  cursor: pointer;
  transition: background 0.2s;
  border-bottom: 1px solid #fafafa;
}

.im-service-container .im-sidebar .im-session-list .session-item:hover {
  background: #f9fbff;
}

.im-service-container .im-sidebar .im-session-list .session-item.is-active {
  background: #edf5ff;
}

.im-service-container .im-sidebar .im-session-list .session-item .avatar {
  width: 44px;
  height: 44px;
  border-radius: 8px;
  background: linear-gradient(135deg, var(--primary), #66b1ff);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: bold;
  font-size: 18px;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info {
  flex: 1;
  margin-left: 12px;
  min-width: 0;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-top .nickname {
  font-weight: 600;
  color: var(--text-main);
  font-size: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  text-align: left;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-top .remark-btn {
  padding: 0;
  font-size: 12px;
  line-height: 1;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-top .time {
  font-size: 11px;
  color: #c0c4cc;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 4px;
}
.address-info { 
  display: flex;
  flex-direction: column;
  align-items: baseline;
}
.address-info .label { 
font-size: 12px;
color:#909399;
}
.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-bottom .last-msg {
  font-size: 12px;
  color: var(--text-sub);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  margin-right: 8px;
  text-align: left;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-bottom .status-tag {
  font-size: 10px;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-bottom .status-tag .dot-wait {
  color: #f56c6c;
  background: #fef0f0;
  padding: 1px 4px;
  border-radius: 4px;
}

.im-service-container .im-sidebar .im-session-list .session-item .session-info .info-bottom .status-tag .dot-active {
  color: #67c23a;
  background: #f0f9eb;
  padding: 1px 4px;
  border-radius: 4px;
}

</style>

<style>
.custom-refresh-btn {
  font-size: 18px; /* 鐩存帴鎺у埗鍥炬爣澶у皬 */
  padding: 8px;    /* 閫氳繃鍐呰竟璺濇帶鍒舵寜閽暣浣撳ぇ灏?*/
}
.footer-tools.is-loading {
  animation: rotating 2s linear infinite;
}
.plugin-refresh {
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  width: 32px;  /* 根据布局调整宽高 */
  height: 32px;
  border-radius: 4px;
  transition: background-color 0.2s ease;
}

/* 鼠标悬停变色 */
.plugin-refresh:hover {
  background-color: rgba(0, 0, 0, 0.05); 
}

/* 图标大小与颜色控制 */
.refresh-icon {
  width: 16px;
  height: 16px;
  color: #666; /* 图标颜色，默认跟随文本或自定义 */
  transition: transform 0.3s ease;
}

/* 鼠标悬停时图标微动感 */
.plugin-refresh:hover .refresh-icon {
  transform: rotate(30deg);
}
@keyframes rotating {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
</style>
