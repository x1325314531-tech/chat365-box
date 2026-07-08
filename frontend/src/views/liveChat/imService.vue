<template>
  <div class="im-service-layout">
    <div class="im-service-main" :style="{ order: 0 }">
      <div class="im-service-container" :class="{ 'is-placed-top': effectivePluginListPlacedTop }">
        <PluginList 
          :plugins="plugins" 
          :activePluginId="activePluginId" 
          :loading="pluginPagination.loading" 
          :has-more="pluginPagination.hasMore"
          :force-placed-top="forcePluginListPlacedTop"
          @refresh="handleRefresh" 
          @load-more="handleLoadMorePlugins"
          @select-plugin="handleSelectPlugin"
          @layout-change="handlePluginLayoutChange"
        />
        <div class="im-service-body">
          <SessionList 
            :sessions="sessions" 
            :activeSession="activeSession" 
            :failed-session-ids="failedSessionIds"
            :loading="loading"
            @select-session="handleSelectSession" 
            @edit-remark="handleEditRemark" 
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
import { provide, reactive, ref, computed, onMounted, onUnmounted, nextTick, watch } from 'vue';
import PluginList from './components/PluginList.vue';
import SessionList from './components/SessionList.vue';
import ChatWindow from './components/ChatWindow.vue';
import RightSidebar from './components/rightSidebar.vue';
import HistoryDrawer from './components/HistoryDrawer.vue';
import drawerRightTranslateSetting from '@/views/drawerRight/drawerRightTranslateSetting/index.vue';
import { 
  getLatestSessionList, getMessageList, readSession, acceptSession, 
  getLanguageList, imTranslation, editRemark, allowUpload, 
  disallowUpload, canUpload, revokeMessage, getPluginList,
  getAccountProfilesByIds, aiAgentChatTranslate, getPluginPageList
} from '@/api/box/imService';
import { getToken } from '@/utils/auth';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Search, Refresh, Loading, Picture, FolderAdd, MoreFilled } from '@element-plus/icons-vue'
import defaultAvatar from '@/assets/svgs/defaultAvatar.svg';
import whatsappIcon from '@/assets/svgs/whatsapp.svg';
import { generateUUID } from '@/utils/utils';
import { ipc } from '@/utils/ipcRenderer';
import { formatChatTime} from '@/utils/formatTime.js'
import {
  Chat365FyType,
  normalizeFyType,
  fetchTranslateConfigNew,
  fetchFyTypeByPlatform,
  saveFyTypeByPlatform,
  invokeNormalTranslate,
  invokeAiTranslateSimple,
  invokeAiTranslatePolishAndSuggest,
  syncLegacyFormFromConfig,
  applyFyTypeToLegacyForm,
} from './utils/talknowTranslateConfig';
// 状态变量
const loading =ref(false)
const keyword = ref('');
const statusFilter = ref('all');
const sessions = ref([]);
const plugins = ref([]);
const activePluginId = ref(null);
const messages = ref([]);
const activeSession = ref(null);
const messageText = ref('');
const ws = ref(null);
const wsStatus = ref('disconnected');
const heartbeatTimer = ref(null);
let reconnectTimer = null;
const HEARTBEAT_INTERVAL_MS = 10000;
const HEARTBEAT_TIMEOUT_MS = 20000;
let lastPongAt = 0;
const fromType = ref('');
const fromId = ref('');
let isExpectedClose = false; // 标识是否为主动关闭，防止退出账号后 WS 死循环重连
const pendingSentContextIds = []; // 已发送消息的 contextId FIFO 队列，用于匹配服务端回包
const SEND_PENDING_TIMEOUT_MS = 15000; 
const sendPendingTimers = new Map();
const MAX_PENDING_CONFIRM_ATTEMPTS = 2;
const MAX_RENDERED_MESSAGES = 300;
const IDB_SESSION_MESSAGE_LIMIT = 300;
const sendPendingConfirmAttempts = new Map();
const processingIncomingMessageKeys = new Set();
const failedSessionIds = ref(new Set());
let sessionSelectSeq = 0; // 防止切插件/清空时旧会话消息异步回写
// 按插件记录已经见过的会话。首次加载只建立基线；后续新增会话自动开启文件上传权限。
const knownSessionIdsByPlugin = new Map();
const enablingUploadSessionIds = new Set();
// 窗口最大化状态追踪
const isMaximized = ref(false);
const RIGHT_SIDEBAR_WIDTH = 70;
const DRAWER_WIDTH = 330;
const HISTORY_DRAWER_WIDTH = 480;
// 获取用户信息 (兼容原有逻辑)
const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
const currentUserId = ref(userInfo.accountId || '114');

const uploadUrl = import.meta.env.VITE_BASE_API + '/app/upload';
const headers = { 'box-token': getToken() };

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
const uploadingImage = ref(false);
const typingPreview = reactive({
  sessionId: '',
  content: '',
  translatedContent: '',
  visible: false,
  translating: false
});
let typingHideTimer = null;
let typingTranslateTimer = null;
let typingTranslateVersion = 0;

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
// 插件端发送图片权限默认开启；只有接口明确返回关闭状态时才关闭。
const fileSwitch = ref(true);

const translationDrawerVisible = ref(false);
const historyDrawerVisible = ref(false);
const drawerTranslateSettingTarget = ref('send');
const translateDrawerNonce = ref(0);
const rightSidebarRef = ref(null);
const isPluginListPlacedTop = ref(false);
const translateConfigNew = ref(null);
const normalPreviewVisible = ref(false);
const normalPreviewText = ref('');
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
const getPluginConfig = (item) => {
  if (!item?.configInfo) return {};
  try {
    return typeof item.configInfo === 'string' ? JSON.parse(item.configInfo) : item.configInfo;
  } catch (e) {
    return {};
  }
};

const getPluginPhone = (item) => {
  const config = getPluginConfig(item);
  return item.phone || item.phoneNumber || item.mobile || item.account ||
    config.phone || config.phoneNumber || config.mobile || config.account || '--';
};

const getPluginPlatform = (item) => {
  const config = getPluginConfig(item);
  return item.platform || config.platform || 'TalkNow';
};

const isPluginOnline = (item) => {
  const config = getPluginConfig(item);
  const value = item.onlineStatus ?? item.online_status ?? item.online ??
    config.onlineStatus ?? config.online_status ?? config.online;
  return value === true || value === 1 || value === '1' || value === 'true' || value === 'online';
};

const getPluginAvatar = (item) => {
   const config = getPluginConfig(item);
   return  config.merchantLogo ||defaultAvatar
} 

const getPluginUnreadTotal = (sessionList = []) => {
  return sessionList.reduce((total, session) => total + Number(session?.user2Unread || 0), 0);
};

const movePluginToFront = (pluginId) => {
  const pluginIndex = plugins.value.findIndex(item => String(item.id) === String(pluginId));
  if (pluginIndex <= 0) return;
  const [selectedPlugin] = plugins.value.splice(pluginIndex, 1);
  plugins.value.unshift(selectedPlugin);
};

const syncPluginUnreadCount = (pluginId, unreadCount) => {
  const targetPlugin = plugins.value.find(item => String(item.id) === String(pluginId));
  if (!targetPlugin) return;
  targetPlugin.unreadCount = Number(unreadCount || 0);
};

const syncActivePluginUnreadCount = () => {
  if (!activePluginId.value) return;
  syncPluginUnreadCount(activePluginId.value, getPluginUnreadTotal(sessions.value));
};

const contextMenuVisible = ref(false);
const contextMenuPosition = reactive({ top: 0, left: 0 });
const contextMenuMsg = ref(null);

const handleContextMenu = (e, msg) => {
  if (!isSelf(msg)) return;
  e.preventDefault();
  contextMenuVisible.value = true;
  contextMenuPosition.left = e.clientX;
  contextMenuPosition.top = e.clientY;
  contextMenuMsg.value = msg;
};

const closeContextMenu = () => {
  contextMenuVisible.value = false;
};

const handleRevoke = async () => {
  if (!contextMenuMsg.value || !contextMenuMsg.value.contextId) {
    ElMessage.warning('消息暂不支持撤回');
    return;
  }
  
  ElMessageBox.confirm(
    '撤回后，该消息将从所有人设备上删除 (注意，发送超过24小时的消息不可撤回)',
    '是否确定撤回消息？',
    {
      confirmButtonText: '确定撤回',
      cancelButtonText: '取消',
      type: 'warning',
      customClass: 'revoke-confirm-dialog',
      confirmButtonClass: 'revoke-confirm-btn',
      cancelButtonClass: 'revoke-cancel-btn'
    }
  ).then(async () => {
    try {
      await revokeMessage(contextMenuMsg.value.contextId);
      ElMessage.success('撤回成功');
      // 乐观更新
      contextMenuMsg.value.messageStatus = 2;
      idbUpsertMessage(activeSession.value.id, contextMenuMsg.value);
      closeContextMenu();
    } catch(e) {
      ElMessage.error('撤回失败');
    }
  }).catch(() => {
    closeContextMenu();
  });
};

// IndexedDB 逻辑
const openMsgDb = () => {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const req = window.indexedDB.open('imServiceDb', 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('messages')) {
        const store = db.createObjectStore('messages', { keyPath: 'key' });
        store.createIndex('bySessionId', 'sessionId', { unique: false });
        store.createIndex('bySessionTime', ['sessionId', 'sortTime'], { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('open indexedDB failed'));
  });
};

const toSortTime = (t) => {
  if (!t) return 0;
  const n = Date.parse(t);
  return Number.isFinite(n) ? n : 0;
};

const normalizeSessionId = (sessionId) => sessionId == null ? '' : String(sessionId);

const getSessionDisplayName = (session) => {
  if (!session) return '';
  return session.remark || session.user1Id;
};

const normalizeMessageForCache = (sessionId, msg) => {
  const sid = normalizeSessionId(sessionId);
  const idPart = msg.id != null ? `id:${msg.id}` : `temp:${msg.tempId || Date.now()}`;
  const sortTime = toSortTime(msg.createTime) || Date.now();
  return {
    key: `${sid}:${idPart}`,
    sessionId: sid,
    sortTime,
    id: msg.id != null ? msg.id : null,
    tempId: msg.tempId || null,
    content: msg.content,
    translatedContent: msg.translatedContent || '',
    messageType: msg.messageType,
    sendId: msg.sendId,
    createTime: msg.createTime,
    contextId: msg.contextId || null,
    messageStatus: msg.messageStatus || 0,
    sendFailed: msg.sendFailed || false,
    sendPending: msg.sendPending || false
  };
};

const getMessageMergeKey = (msg) => {
  if (!msg) return '';
  if (msg.id != null) return `id:${msg.id}`;
  return `fallback:${msg.sendId || ''}:${msg.messageType || 0}:${msg.createTime || ''}:${msg.content || ''}`;
};

const getIncomingMessageKey = (msg, sessionId = '') => {
  if (!msg) return '';
  const sid = sessionId || msg.messageSessionId || msg.privateSessionId || msg.sessionId || '';
  if (msg.id != null) return `${sid}:id:${msg.id}`;
  if (msg.contextId) return `${sid}:context:${msg.contextId}`;
  if (msg.messageId) return `${sid}:message:${msg.messageId}`;
  return `${sid}:fallback:${msg.sendId || ''}:${msg.messageType || 0}:${msg.createTime || ''}:${msg.content || ''}`;
};

const normalizeMessageContent = (content) => String(content || '').trim();

const isSameRenderedMessage = (incoming, rendered) => {
  if (!incoming || !rendered) return false;
  if (incoming.id != null && rendered.id === incoming.id) return true;
  if (incoming.messageId && (rendered.messageId === incoming.messageId || rendered.contextId === incoming.messageId)) return true;
  if (incoming.contextId && rendered.contextId === incoming.contextId) return true;
  const sameSendId = String(rendered.sendId || '') === String(incoming.sendId || '');
  const sameType = String(rendered.messageType ?? 0) === String(incoming.messageType ?? 0);
  const sameContent = normalizeMessageContent(rendered.content) === normalizeMessageContent(incoming.content);
  if (!sameSendId || !sameType || !sameContent) return false;
  const incomingTime = toSortTime(incoming.createTime) || 0;
  const renderedTime = toSortTime(rendered.createTime) || 0;
  return incomingTime && renderedTime && Math.abs(incomingTime - renderedTime) <= 60000;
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

const removePendingSentContext = (contextId) => {
  if (!contextId) return;
  let idx = pendingSentContextIds.indexOf(contextId);
  while (idx !== -1) {
    pendingSentContextIds.splice(idx, 1);
    idx = pendingSentContextIds.indexOf(contextId);
  }
};

const clearSendPendingTimer = (contextId) => {
  if (!contextId) return;
  const timer = sendPendingTimers.get(contextId);
  if (timer) clearTimeout(timer);
  sendPendingTimers.delete(contextId);
};

const clearSendPendingState = (contextId) => {
  clearSendPendingTimer(contextId);
  sendPendingConfirmAttempts.delete(contextId);
};

const markMessageSendFailedByContext = async (contextId, sessionId = activeSession.value?.id) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid || !contextId) return;
  const msg = messages.value.find((item) => item?.contextId === contextId);
  if (!msg) {
    const cached = await idbGetSessionMessages(sid);
    const cachedIndex = cached.findIndex((item) => item?.contextId === contextId);
    const cachedMsg = cachedIndex !== -1 ? cached[cachedIndex] : null;
    if (!cachedMsg || !cachedMsg.sendPending || cachedMsg.sendFailed) return;
    cachedMsg.sendPending = false;
    cachedMsg.sendFailed = true;
    cachedMsg.showRetryPopover = false;
    cached[cachedIndex] = cachedMsg;
    removePendingSentContext(contextId);
    clearSendPendingState(contextId);
    await idbReplaceSessionMessages(sid, cached);
    syncSessionFailedState(sid, cached);
    return;
  }
  if (!msg.sendPending || msg.sendFailed) return;
  msg.sendPending = false;
  msg.sendFailed = true;
  msg.showRetryPopover = false;
  removePendingSentContext(contextId);
  clearSendPendingState(contextId);
  await idbUpsertMessage(sid, msg);
  syncSessionFailedState(sid, messages.value);
};

const findServerMessageForPending = (pendingMsg, serverMessages = []) => {
  if (!pendingMsg) return null;
  const pendingContextId = String(pendingMsg.contextId || '');
  const pendingContent = String(pendingMsg.translatedContent || pendingMsg.content || '');
  const pendingType = String(pendingMsg.messageType ?? '0');
  const pendingSendId = String(pendingMsg.sendId || '');
  return (serverMessages || []).find((item) => {
    if (!item) return false;
    if (pendingContextId && String(item.contextId || '') === pendingContextId) return true;
    if (pendingContextId && String(item.messageId || '') === pendingContextId) return true;
    const sameSelf = String(item.sendId || '') === pendingSendId || isSelf(item);
    const sameType = String(item.messageType ?? '0') === pendingType;
    const sameContent = String(item.content || '') === pendingContent;
    return sameSelf && sameType && sameContent;
  }) || null;
};

const confirmPendingMessageFromServer = async (contextId, sessionId = activeSession.value?.id) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid || !contextId) return false;
  const pendingIndex = messages.value.findIndex((item) => item?.contextId === contextId);
  const pendingMsg = pendingIndex !== -1 ? messages.value[pendingIndex] : null;
  if (!pendingMsg || !pendingMsg.sendPending || pendingMsg.sendFailed) return false;
  try {
    const res = await getMessageList({
      sessionId: sid,
      pageNum: 1,
      pageSize: pagination.pageSize
    });
    const records = res.data?.records || res.data || [];
    const matched = findServerMessageForPending(pendingMsg, records);
    if (!matched) return false;
    const decoratedMsg = await decorateIncomingMessage(matched);
    const displayMsg = {
      ...decoratedMsg,
      contextId: decoratedMsg.contextId || contextId,
      sendFailed: false,
      sendPending: false,
      showRetryPopover: false
    };
    messages.value.splice(pendingIndex, 1, displayMsg);
    removePendingSentContext(contextId);
    clearSendPendingState(contextId);
    await idbUpsertMessage(sid, displayMsg);
    syncSessionFailedState(sid, messages.value);
    return true;
  } catch (error) {
    console.warn('confirm pending message failed:', error);
    return false;
  }
};

const confirmLocalMessageFromServerMessage = async (serverMsg, sessionId = activeSession.value?.id) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid || !serverMsg) return false;
  const localIndex = messages.value.findIndex((item) => {
    if (!item || (!item.sendPending && !item.sendFailed)) return false;
    return findServerMessageForPending(item, [serverMsg]) || isSameRenderedMessage(serverMsg, item);
  });
  if (localIndex === -1) return false;

  const localMsg = messages.value[localIndex];
  const localContextId = localMsg.contextId || serverMsg.contextId || serverMsg.messageId || '';
  const decoratedMsg = await decorateIncomingMessage(serverMsg);
  const displayMsg = {
    ...decoratedMsg,
    contextId: decoratedMsg.contextId || localContextId,
    sendFailed: false,
    sendPending: false,
    showRetryPopover: false
  };
  messages.value.splice(localIndex, 1, displayMsg);
  if (localContextId) {
    removePendingSentContext(localContextId);
    clearSendPendingState(localContextId);
  }
  await idbUpsertMessage(sid, displayMsg);
  syncSessionFailedState(sid, messages.value);
  return true;
};

const confirmCachedMessageFromServerMessage = async (serverMsg, sessionId) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid || !serverMsg) return false;
  const cached = await idbGetSessionMessages(sid);
  const localIndex = cached.findIndex((item) => {
    if (!item || (!item.sendPending && !item.sendFailed)) return false;
    return findServerMessageForPending(item, [serverMsg]) || isSameRenderedMessage(serverMsg, item);
  });
  if (localIndex === -1) return false;

  const localMsg = cached[localIndex];
  const localContextId = localMsg.contextId || serverMsg.contextId || serverMsg.messageId || '';
  const decoratedMsg = await decorateIncomingMessage(serverMsg);
  const displayMsg = {
    ...decoratedMsg,
    contextId: decoratedMsg.contextId || localContextId,
    sendFailed: false,
    sendPending: false,
    showRetryPopover: false
  };
  cached.splice(localIndex, 1, displayMsg);
  if (localContextId) {
    removePendingSentContext(localContextId);
    clearSendPendingState(localContextId);
  }
  await idbReplaceSessionMessages(sid, cached);
  syncSessionFailedState(sid, cached);
  return true;
};

const handleSendPendingTimeout = async (contextId, sessionId) => {
  const confirmed = await confirmPendingMessageFromServer(contextId, sessionId);
  if (confirmed) return;
  if (ws.value?.readyState !== WebSocket.OPEN) {
    await markMessageSendFailedByContext(contextId, sessionId);
    return;
  }
  const attempts = (sendPendingConfirmAttempts.get(contextId) || 0) + 1;
  sendPendingConfirmAttempts.set(contextId, attempts);
  if (attempts >= MAX_PENDING_CONFIRM_ATTEMPTS) {
    await markMessageSendFailedByContext(contextId, sessionId);
    return;
  }
  startSendPendingTimer(contextId, sessionId);
};

const startSendPendingTimer = (contextId, sessionId) => {
  if (!contextId) return;
  clearSendPendingTimer(contextId);
  sendPendingTimers.set(contextId, setTimeout(() => {
    void handleSendPendingTimeout(contextId, sessionId);
  }, SEND_PENDING_TIMEOUT_MS));
};

const markPendingMessagesFailed = async (sessionId = activeSession.value?.id) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid) return;
  const pendingContexts = [];
  let changed = false;
  messages.value.forEach((msg) => {
    if (!msg?.sendPending || msg.sendFailed) return;
    msg.sendPending = false;
    msg.sendFailed = true;
    msg.showRetryPopover = false;
    changed = true;
    if (msg.contextId) pendingContexts.push(msg.contextId);
  });
  if (!changed) return;
  pendingContexts.forEach((contextId) => {
    removePendingSentContext(contextId);
    clearSendPendingState(contextId);
  });
  await Promise.all(messages.value.filter((msg) => pendingContexts.includes(msg.contextId)).map((msg) => idbUpsertMessage(sid, msg)));
  syncSessionFailedState(sid, messages.value);
};

const isTextMessage = (msg) => msg.messageType == 0 || !msg.messageType;
const isSelf = (msg) => String(msg.sendId) === String(currentUserId.value);

const senderNameMap = ref({});

/** 会话接收方 ID：优先会话字段，否则取消息里的 recvId（与 WS 报文一致） */
const getSessionRecvId = (msg) => {
  const session = activeSession.value;
  if (!session) return msg?.recvId ?? '';
  return session.recvId ?? session.user1Id ?? msg?.recvId ?? '';
};

const normalizeReadList = (readList) => {
  if (Array.isArray(readList)) {
    return readList.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof readList === 'string') {
    return readList.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return [];
};

const markMessageRead = (msg) => {
  if (!msg) return;
  const recvId = String(msg.recvId || getSessionRecvId(msg) || '').trim();
  if (!recvId) return;
  if (!msg.recvId) msg.recvId = recvId;

  const readList = normalizeReadList(msg.readList);
  if (!readList.includes(recvId)) {
    readList.push(recvId);
  }

  msg.readList = Array.isArray(msg.readList) ? readList : readList.join(',');
};

const needsSenderProfileLookup = (msg) => {
  if (!msg || isSelf(msg) || !activeSession.value || !msg.sendId) return false;
  const recvId = getSessionRecvId(msg);
  if (!recvId) return true;
  return String(msg.sendId) !== String(recvId);
};

const pickProfileName = (profile) =>
  profile?.name || profile?.nickname || profile?.accountName || profile?.userName || '';

const resolveSenderNames = async (list) => {
  if (!Array.isArray(list) || !list.length) return;
  const ids = [
    ...new Set(
      list
        .filter(needsSenderProfileLookup)
        .map((m) => String(m.sendId))
        .filter((id) => id && !senderNameMap.value[id])
    )
  ];
  const multipartServiceId = activeSession.value.multipartServiceId;
  const serviceIdArr = multipartServiceId?.includes(',') ? multipartServiceId.split(',').filter(Boolean):[multipartServiceId].filter(Boolean);
  // 2. 过滤出存在于 serviceIdArr 中的元素
  let matchedIds = ids.filter(id => serviceIdArr.includes(id));
  
  if (!matchedIds.length) return;
  try {
  
    const res = await getAccountProfilesByIds(matchedIds);
    const profiles = Array.isArray(res.data) ? res.data : (res.data?.records || []);
    if (!profiles.length) return;
    const next = { ...senderNameMap.value };
    profiles.forEach((p) => {
      const id = String(p.accountId ?? p.id ?? '');
      const name = pickProfileName(p);
      if (id && name) next[id] = name;
    });
    senderNameMap.value = next;
  } catch (e) {
    console.warn('查询发送者资料失败', e);
  }
};

const getMsgAvatarLabel = (msg) => {
  if (isSelf(msg)) return 'ME';
  const sendId = String(msg.sendId || '');
  const profileName = senderNameMap.value[sendId];
  if (profileName) {
    return profileName.length <= 2
      ? profileName
      : profileName.substring(0, 1).toUpperCase();
  }
  const recvId = getSessionRecvId(msg);
  if (recvId && String(recvId) === sendId) {
    // const label = activeSession.value.remark || activeSession.value.user1Id || 'U';
    // return String(label).substring(0, 1).toUpperCase();
  }
  return 'U';
};

const getMsgAvatarTitle = (msg) => {
  if (isSelf(msg)) return 'ME';
  const sendId = String(msg.sendId || '');
  const profileName = senderNameMap.value[sendId];
  if (profileName) {
    return profileName
  }
  const recvId = getSessionRecvId(msg);
  if (recvId && String(recvId) === sendId) {
    // const label = activeSession.value.remark || activeSession.value.user1Id || 'U';
    // return String(label).substring(0, 1).toUpperCase();
  }
  return 'U';
};

const getMsgAvatarTheme = (msg) => {
  if (isSelf(msg)) return 'ME';
  const sendId = String(msg.sendId || '');
  const profileName = senderNameMap.value[sendId];
  if (profileName) {
    return  'is-customer'  
  }
  return 'is-other';

};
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
    if (!isTextMessage(item)) return item;
    let cached = cachedMap.get(getMessageMergeKey(item));
    if (!cached && isSelf(item)) {
      const translatedKey = `${item.sendId || ''}:${item.content || ''}`;
      cached = cachedTranslatedMap.get(translatedKey);
    }
    if (!cached) return item;
    return {
      ...item,
      content: cached.content || item.content,
      translatedContent: cached.translatedContent || item.translatedContent || ''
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

const mapCachedMessageRow = (r) => ({
  id: r.id,
  tempId: r.tempId,
  content: r.content,
  translatedContent: r.translatedContent,
  messageType: r.messageType,
  sendId: r.sendId,
  createTime: r.createTime,
  contextId: r.contextId,
  messageStatus: r.messageStatus,
  sendFailed: r.sendFailed || false,
  sendPending: r.sendPending || false
});

const isPinnedLocalMessage = (msg) => msg?.sendPending === true || msg?.sendFailed === true;

const trimMessagesForRender = (list = []) => {
  if (!Array.isArray(list) || list.length <= MAX_RENDERED_MESSAGES) return list || [];
  const recentStart = Math.max(0, list.length - MAX_RENDERED_MESSAGES);
  const recent = list.slice(recentStart);
  const pinned = list.slice(0, recentStart).filter(isPinnedLocalMessage);
  return [...pinned, ...recent];
};

const applyRenderedMessageLimit = () => {
  messages.value = trimMessagesForRender(messages.value);
};

const idbGetSessionMessages = async (sessionId) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid) return [];
  try {
    const db = await openMsgDb();
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction(['messages'], 'readonly');
      const store = tx.objectStore('messages');
      const index = store.index('bySessionTime');
      const range = window.IDBKeyRange.bound([sid, 0], [sid, Number.MAX_SAFE_INTEGER]);
      const rows = [];
      const req = index.openCursor(range, 'prev');
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (!cursor || rows.length >= IDB_SESSION_MESSAGE_LIMIT) {
          resolve(rows.reverse().map(mapCachedMessageRow));
          return;
        }
        rows.push(cursor.value);
        cursor.continue();
      };
      req.onerror = () => reject(req.error || new Error('cursor failed'));
      tx.oncomplete = () => db.close();
    });
    return rows;
  } catch (e) {
    return [];
  }
};

const idbUpsertMessage = async (sessionId, msg) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid) return;
  try {
    const db = await openMsgDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['messages'], 'readwrite');
      const store = tx.objectStore('messages');
      const row = normalizeMessageForCache(sid, msg);
      store.put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('put failed'));
    });
    db.close();
  } catch (e) { /* ignore */ }
};

const idbReplaceSessionMessages = async (sessionId, msgs) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid) return;
  try {
    const limitedMessages = trimMessagesForRender(msgs || []);
    const db = await openMsgDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['messages'], 'readwrite');
      const store = tx.objectStore('messages');
      const index = store.index('bySessionId');
      const range = window.IDBKeyRange.only(sid);
      const delReq = index.openCursor(range);
      delReq.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        } else {
          limitedMessages.forEach(m => {
            store.put(normalizeMessageForCache(sid, m));
          });
        }
      };
      delReq.onerror = () => reject(delReq.error || new Error('cursor failed'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('tx failed'));
    });
    db.close();
  } catch (e) { /* ignore */ }
};

const deriveFyTypeFromLegacySettings = (settings = {}) => {
  if (settings.fyType != null) return normalizeFyType(settings.fyType);
  if (!settings.translateToggle || !settings.sendTranslate) return Chat365FyType.NONE_CHECK_CN;
  if (settings.translatePreview) return Chat365FyType.NORMAL_PREVIEW;
  return Chat365FyType.NORMAL_DIRECT;
};

const resetTranslatePanels = () => {
  normalPreviewVisible.value = false;
  normalPreviewText.value = '';
  previewTranslatedText.value = '';
  aiPolishVisible.value = false;
  aiPolishOptions.value = [];
  aiPolishSelectedIndex.value = 0;
  aiPolishShowZh.value = false;
  aiPolishZhLines.value = [];
};

const getSendBlockChinese = () => {
  const cfg = translateConfigNew.value;
  if (cfg?.sendSettings && cfg.sendSettings.send_blockChinese != null) {
    return cfg.sendSettings.send_blockChinese === true;
  }
  return !translateSettingForm.sendMessageWithChinese;
};

const validateTranslatedBeforeSend = (text) => {
  if (getSendBlockChinese() && hasChinese(text)) {
    ElMessage.warning('翻译结果有中文，禁止发送！请到翻译设置中取消「禁止发送中文」。');
    return false;
  }
  return true;
};

const buildTalknowHistory = (limit = 3) => {
  const uid = String(currentUserId.value || '');
  return messages.value
    .filter((m) => m.messageType == 0 || !m.messageType)
    .slice(-limit)
    .map((m) => ({
      type: String(m.sendId) === uid ? 'assistant' : 'user',
      content: String(m.content || '').trim(),
    }))
    .filter((item) => item.content);
};

const reloadTalknowTranslateConfig = async () => {
  const sessionKey = currentTranslateSessionKey.value;
  try {
    const fyRes = await fetchFyTypeByPlatform(sessionKey);
    if (fyRes?.success && fyRes.fyType != null) {
      applyFyTypeToLegacyForm(translateSettingForm, fyRes.fyType);
    }
    const cfg = await fetchTranslateConfigNew(sessionKey);
    if (cfg && typeof cfg === 'object') {
      translateConfigNew.value = cfg;
      syncLegacyFormFromConfig(translateSettingForm, cfg);
      applyFyTypeToLegacyForm(translateSettingForm, translateSettingForm.fyType);
    }
  } catch (error) {
    console.error('reloadTalknowTranslateConfig failed:', error);
  }
};

const openTranslationDrawer = (target = 'send') => {
  drawerTranslateSettingTarget.value = target === 'receive' ? 'receive' : 'send';
  translateDrawerNonce.value += 1;
  translationDrawerVisible.value = true;
};

const handleFyTypeChange = async (fyType) => {
  const nextType = normalizeFyType(fyType);
  applyFyTypeToLegacyForm(translateSettingForm, nextType);
  resetPendingTranslation();
  resetTranslatePanels();

  const sessionKey = currentTranslateSessionKey.value;
  if (sessionKey) {
    try {
      const saveRes = await saveFyTypeByPlatform(sessionKey, nextType);
      if (saveRes?.config) {
        translateConfigNew.value = saveRes.config;
        syncLegacyFormFromConfig(translateSettingForm, saveRes.config);
      } else {
        await reloadTalknowTranslateConfig();
      }
    } catch (error) {
      console.error('saveFyTypeByPlatform failed:', error);
    }
  }
  saveTranslateConfig();
  void refreshTranslatePanelsForInput();
};

const handleFyTypeGearClick = (mode) => {
  openTranslationDrawer(mode === Chat365FyType.NONE_CHECK_CN ? 'receive' : 'send');
};

const fetchAiPolishZhOne = async (index) => {
  const sessionKey = currentTranslateSessionKey.value;
  const text = String(aiPolishOptions.value[index] || '').trim();
  if (!text || !sessionKey) return;
  const lines = [...aiPolishZhLines.value];
  lines[index] = { status: 'loading' };
  aiPolishZhLines.value = lines;
  try {
    const zh = await invokeNormalTranslate({
      sessionKey,
      content: text,
      fyType: Chat365FyType.AI_POLISH,
      scene: 'receive',
    });
    const next = [...aiPolishZhLines.value];
    next[index] = zh ? { status: 'ok', text: zh } : { status: 'error', msg: '翻译失败' };
    aiPolishZhLines.value = next;
  } catch (error) {
    const next = [...aiPolishZhLines.value];
    next[index] = { status: 'error', msg: error?.message || '翻译失败' };
    aiPolishZhLines.value = next;
  }
};

const syncAiPolishZhLines = async () => {
  if (!aiPolishShowZh.value || !aiPolishOptions.value.length) return;
  aiPolishZhLines.value = aiPolishOptions.value.map(() => ({ status: 'loading' }));
  await Promise.all(aiPolishOptions.value.map((_, index) => fetchAiPolishZhOne(index)));
};

const refreshTranslatePanelsForInput = async () => {
  const content = (messageText.value || '').trim();
  const fyType = normalizeFyType(translateSettingForm.fyType);
  const sessionKey = currentTranslateSessionKey.value;

  if (!content || !sessionKey || fyType === Chat365FyType.NONE || fyType === Chat365FyType.NONE_CHECK_CN) {
    resetTranslatePanels();
    return;
  }

  if (isTranslateSkippableText(content)) {
    resetTranslatePanels();
    return;
  }

  if (fyType === Chat365FyType.NORMAL_PREVIEW) {
    aiPolishVisible.value = false;
    translatingInput.value = true;
    try {
      const translated = await invokeNormalTranslate({
        sessionKey,
        content,
        fyType,
      });
      normalPreviewText.value = translated;
      previewTranslatedText.value = translated;
      normalPreviewVisible.value = !!translated;
    } catch (error) {
      ElMessage.warning(error?.message || '翻译失败');
      normalPreviewVisible.value = false;
    } finally {
      translatingInput.value = false;
    }
    return;
  }

  if (fyType === Chat365FyType.AI_POLISH) {
    normalPreviewVisible.value = false;
    translatingInput.value = true;
    try {
      const options = await invokeAiTranslatePolishAndSuggest({
        sessionKey,
        content,
        history: buildTalknowHistory(3),
        suggestionCount: 3,
      });
      aiPolishOptions.value = options;
      aiPolishSelectedIndex.value = Math.max(0, options.length - 1);
      aiPolishVisible.value = options.length > 0;
      if (aiPolishShowZh.value) {
        void syncAiPolishZhLines();
      }
    } catch (error) {
      ElMessage.warning(error?.message || 'AI润色失败');
      aiPolishVisible.value = false;
    } finally {
      translatingInput.value = false;
    }
  }
};

const sendTranslatedText = (translatedText, originalText = '') => {
  const text = String(translatedText || '').trim();
  if (!text || !validateTranslatedBeforeSend(text)) return;
  const origin = String(originalText || messageText.value || '').trim();
  sendMsg(text, '0', {
    originalContent: origin || text,
    translatedContent: text,
  });
  messageText.value = '';
  resetPendingTranslation();
  resetTranslatePanels();
};

const sendFromNormalPreviewPanel = () => {
  sendTranslatedText(normalPreviewText.value, messageText.value);
};

const sendFromAiPolishPanel = (index) => {
  const idx = Number.isFinite(Number(index)) ? Number(index) : aiPolishSelectedIndex.value;
  const text = String(aiPolishOptions.value[idx] || '').trim();
  sendTranslatedText(text, messageText.value);
};

const handleAiPolishShowZhChange = async (next) => {
  aiPolishShowZh.value = !!next;
  if (aiPolishShowZh.value) {
    await syncAiPolishZhLines();
  } else {
    aiPolishZhLines.value = [];
  }
};

const closeNormalPreviewPanel = () => {
  normalPreviewVisible.value = false;
  normalPreviewText.value = '';
};

const closeAiPolishPanel = () => {
  aiPolishVisible.value = false;
  aiPolishOptions.value = [];
};

const retryAiPolishZhLine = (index) => {
  void fetchAiPolishZhOne(Number(index));
};

const onTranslateConfigUpdated = () => {
  void reloadTalknowTranslateConfig();
};

// 翻译设置逻辑
const getTranslateSettingCacheKey = (sessionId) => `imService:translateSetting:${String(sessionId || '')}`;

const loadTranslateSettingCache = (sessionId) => {
  if (!sessionId) return;
  try {
    const raw = localStorage.getItem(getTranslateSettingCacheKey(sessionId));
    if (!raw) {
      applyFyTypeToLegacyForm(translateSettingForm, Chat365FyType.NORMAL_DIRECT);
      return;
    }
    const parsed = JSON.parse(raw) || {};
    Object.assign(translateSettingForm, parsed);
    applyFyTypeToLegacyForm(translateSettingForm, deriveFyTypeFromLegacySettings(parsed));
  } catch (e) {
    console.error('加载翻译配置失败:', e);
  }
};

const persistTranslateSettingCache = (sessionId) => {
  if (!sessionId) return;
  try {
    localStorage.setItem(getTranslateSettingCacheKey(sessionId), JSON.stringify(translateSettingForm));
  } catch (e) {
    console.error('保存翻译配置失败:', e);
  }
};

const enableUploadForNewSessions = async (pluginKey, sessionList = []) => {
  const key = String(pluginKey || 'default');
  const nextIds = new Set(
    (Array.isArray(sessionList) ? sessionList : [])
      .map((session) => String(session?.id || '').trim())
      .filter(Boolean)
  );
  const knownIds = knownSessionIdsByPlugin.get(key);

  // 进入插件时只记录现有会话，避免把用户以前明确关闭的会话重新打开。
  if (!knownIds) {
    knownSessionIdsByPlugin.set(key, nextIds);
    return;
  }

  const newIds = [...nextIds].filter(
    (sessionId) => !knownIds.has(sessionId) && !enablingUploadSessionIds.has(sessionId)
  );
  knownSessionIdsByPlugin.set(key, nextIds);

  await Promise.all(newIds.map(async (sessionId) => {
    enablingUploadSessionIds.add(sessionId);
    try {
      await allowUpload(sessionId);
      if (String(activeSession.value?.id || '') === sessionId) {
        fileSwitch.value = true;
      }
    } catch (error) {
      console.error('新会话默认开启上传权限失败:', sessionId, error);
      // 下次刷新列表时允许再次尝试。
      knownSessionIdsByPlugin.get(key)?.delete(sessionId);
    } finally {
      enablingUploadSessionIds.delete(sessionId);
    }
  }));
};

// 业务方法
const loadSessions = async (params = {}) => {
  if (!getToken()) return; // 账号已退出，不发起请求
  loading.value = true;
  try {
    const res = await getLatestSessionList(params);
    const nextSessions = res.data || [];
    const pluginKey = params.fromId || activePluginId.value || fromId.value || 'default';
    await enableUploadForNewSessions(pluginKey, nextSessions);
    sessions.value = nextSessions;
    syncActivePluginUnreadCount();
    return sessions.value;
  } finally {
    loading.value = false;
  }
};

const mergePluginList = (currentList = [], nextList = []) => {
  const map = new Map();
  [...currentList, ...nextList].forEach((item) => {
    if (item?.id == null) return;
    map.set(String(item.id), item);
  });
  return Array.from(map.values());
};

const loadPlugins = async ({ reset = false } = {}) => {

  if (!getToken()) return;
  if (pluginPagination.loading) return reset ? null : plugins.value;
  if (!reset && !pluginPagination.hasMore) return plugins.value;
  try {
    if (reset) {
      pluginPagination.pageNum = 1;
      pluginPagination.total = 0;
      pluginPagination.hasMore = true;
    }
    pluginPagination.loading = true;
    const params = {
      pageNum:  pluginPagination.pageNum,
      pageSize: isMaximized.value ? 10 :pluginPagination.pageSize
    };
    const res = await getPluginPageList(params);
    const data = res.data || {};
    const total = Number(res.total ?? data?.total ?? data?.totalCount ?? data?.count ?? 0);
    const pluginList = Array.isArray(data?.records) ? data.records : (Array.isArray(data) ? data : []);
    const nextPlugins = reset ? pluginList : mergePluginList(plugins.value, pluginList);
    plugins.value = nextPlugins;
    pluginPagination.total = Number.isFinite(total) ? total : 0;
    pluginPagination.hasMore = pluginPagination.total > 0
      ? nextPlugins.length < pluginPagination.total
      : pluginList.length >= pluginPagination.pageSize;
    if (pluginPagination.hasMore) {
      pluginPagination.pageNum += 1;
    }
    if (!nextPlugins.length) {
      activePluginId.value = null;
      fromType.value = '';
      fromId.value = '';
      clearActiveConversation();
      return null;
    }
    const initialPlugin = reset || !activePluginId.value
      ? nextPlugins[0]
      : nextPlugins.find((item) => String(item.id) === String(activePluginId.value)) || nextPlugins[0];
    if (reset || !activePluginId.value) {
      activePluginId.value = initialPlugin.id;
      fromType.value = initialPlugin.fromType;
      fromId.value = initialPlugin.id;
      movePluginToFront(initialPlugin.id);
    }
    return initialPlugin;
  } catch (e) {
    console.error('获取插件列表失败:', e);
    return null;
  } finally {
    pluginPagination.loading = false;
  }
};

const handleSelectPlugin = async (item) => {
  activePluginId.value = item.id;
  fromType.value = item.fromType;
  fromId.value = item.id;
  // movePluginToFront(item.id);
  const nextSessions = await loadSessions({ fromType: item.fromType || '1', fromId: item.id || 15 });
  if (nextSessions && nextSessions.length > 0) {
    await handleSelectSession(nextSessions[0]);
    return;
  }
  sessions.value = [];
  clearActiveConversation();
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
  if (el) el.scrollTop = el.scrollHeight;
};

const clearActiveConversation = () => {
  sessionSelectSeq += 1;
  clearTypingPreview();
  activeSession.value = null;
  messages.value = [];
  senderNameMap.value = {};
  messageText.value = '';
  fileSwitch.value = true;
  pagination.pageNum = 1;
  pagination.hasMore = true;
  pagination.loading = false;
  contextMenuVisible.value = false;
  resetPendingTranslation();
  resetTranslatePanels();
};

const handleSelectSession = async (session) => {
  if (!session) {
    clearActiveConversation();
    return;
  }
  const selectSeq = ++sessionSelectSeq;
  clearTypingPreview();
  activeSession.value = session;
  messages.value = [];
  senderNameMap.value = {};
  pagination.pageNum = 1;
  pagination.hasMore = true;
  pagination.loading = false;
  resetTranslatePanels();
  await reloadTalknowTranslateConfig();
  if (selectSeq !== sessionSelectSeq) return;
  nextTick(() => {
    rightSidebarRef.value?.initConfig?.();
  });
  resetPendingTranslation();
  loadTranslateSettingCache(session && session.id);
  handlenfileSwitchRefresh(session);

  const cached = await idbGetSessionMessages(session && session.id);
  if (selectSeq !== sessionSelectSeq) return;
  if (cached && cached.length) {
    messages.value = trimMessagesForRender(cached);
    syncSessionFailedState(session.id, cached);
    resolveSenderNames(cached);
    nextTick(scrollToBottom);
  }

  const res = await getMessageList({ 
    sessionId: session.id, 
    pageNum: pagination.pageNum, 
    pageSize: pagination.pageSize 
  });
  if (selectSeq !== sessionSelectSeq) return;
  const records = res.data.records || res.data || [];
  if (records.length < pagination.pageSize) {
    pagination.hasMore = false;
  }

  const orderedMessages = [...records].reverse();
  const mergedMessages = mergeServerMessagesWithCache(orderedMessages, cached);
  messages.value = trimMessagesForRender(await decorateMessagesForDisplay(mergedMessages));
  syncSessionFailedState(session.id, messages.value);
  await idbReplaceSessionMessages(session && session.id, messages.value);
  nextTick(scrollToBottom);
  console.log('handleSelectSession', session);
  
  if (session.user2Unread > 0) {
    await readSession(session.id).catch(() => {});
    session.user2Unread = 0;
    syncActivePluginUnreadCount();
  }
};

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

const handlenfileSwitch = async (val) => {
  if (!activeSession.value) return;
  try {
    if (val) {
      await allowUpload(activeSession.value.id);
      ElMessage.success('已允许客户端上传文件');
    } else {
      await disallowUpload(activeSession.value.id);
      ElMessage.success('已禁用客户端上传文件');
    }
  } catch (e) {
    ElMessage.error('操作失败');
    fileSwitch.value = !val;
  }
};

const handlenfileSwitchRefresh = async (session) => {
  if (!session || !session.id) return;
  const sessionId = String(session.id);
  try {
    const res = await canUpload(session.id);
    if (String(activeSession.value?.id || '') !== sessionId) return;
    const value = res?.data;
    fileSwitch.value = !(
      value === false ||
      value === 0 ||
      String(value).trim().toLowerCase() === 'false' ||
      String(value).trim() === '0'
    );
  } catch (e) {
    console.error('获取上传权限失败:', e);
    // 查询失败时保留默认开启状态，避免接口异常把开关误显示为关闭。
    if (String(activeSession.value?.id || '') === sessionId) {
      fileSwitch.value = true;
    }
  }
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

const handleRefresh = async () => { 
  const initialPlugin = await loadPlugins({ reset: true });
  if (initialPlugin) {
    const initialSessions = await loadSessions({ fromType: initialPlugin.fromType, fromId: initialPlugin.id });
    if (initialSessions && initialSessions.length > 0) {
      await handleSelectSession(initialSessions[0]);
    } else {
      clearActiveConversation();
    }
  }
};

const handleLoadMorePlugins = () => {
  void loadPlugins();
};

const handlePluginLayoutChange = (placedTop) => {
  isPluginListPlacedTop.value = !!placedTop;
};
const clearTypingPreview = (sessionId = '') => {
  if (sessionId && typingPreview.sessionId && String(sessionId) !== String(typingPreview.sessionId)) return;
  if (typingHideTimer) clearTimeout(typingHideTimer);
  if (typingTranslateTimer) clearTimeout(typingTranslateTimer);
  typingTranslateVersion += 1;
  typingPreview.sessionId = '';
  typingPreview.content = '';
  typingPreview.translatedContent = '';
  typingPreview.visible = false;
  typingPreview.translating = false;
};

const getActionSessionId = (msgData) => {
  const actionData = msgData && typeof msgData.data === 'object' ? msgData.data : {};
  return String(
    msgData?.messageSessionId ||
    msgData?.privateSessionId ||
    msgData?.sessionId ||
    actionData.messageSessionId ||
    actionData.privateSessionId ||
    actionData.sessionId ||
    ''
  );
};

const getInputtingContent = (msgData) => {
  const actionData = msgData && msgData.data;
  if (typeof actionData === 'string') return actionData;
  if (actionData && typeof actionData === 'object') {
    return actionData.content || actionData.text || actionData.message || actionData.inputtingContent ||
      (typeof actionData.data === 'string' ? actionData.data : '');
  }
  return msgData?.content || msgData?.text || msgData?.message || msgData?.inputtingContent || '';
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
    if (version !== typingTranslateVersion) return '';
    return extractTranslatedText(res);
  } catch (e) {
    console.error('Inputting translation failed:', e);
    return '';
  }
};

const handleInputtingMessage = (msgData) => {
  const activeSid = activeSession.value ? String(activeSession.value.id) : '';
  if (!activeSid) return;

  const actionSid = getActionSessionId(msgData);
  if (actionSid && actionSid !== activeSid) return;

  const content = String(getInputtingContent(msgData) || '').trim();
  if (!content) {
    clearTypingPreview(actionSid || activeSid);
    return;
  }

  typingPreview.sessionId = actionSid || activeSid;
  typingPreview.content = content;
  typingPreview.translatedContent = '';
  typingPreview.visible = true;
  typingPreview.translating = false;

  if (typingHideTimer) clearTimeout(typingHideTimer);
  typingHideTimer = setTimeout(() => clearTypingPreview(typingPreview.sessionId), 5000);
  nextTick(scrollToBottom);

  if (typingTranslateTimer) clearTimeout(typingTranslateTimer);
  const version = ++typingTranslateVersion;
  typingTranslateTimer = setTimeout(async () => {
    typingPreview.translating = true;
    const translatedContent = await translateTypingContent(content, version);
    if (version !== typingTranslateVersion || typingPreview.content !== content) return;
    typingPreview.translatedContent = translatedContent;
    typingPreview.translating = false;
    nextTick(scrollToBottom);
  }, 300);
};

const decorateIncomingMessage = async (msg) => {
  if (!isTextMessage(msg)) return msg;
  const sourceLang = translateSettingForm.sourceLanguage;
  const targetLang = translateSettingForm.targetLanguage;
   const receiveSettings = translateConfigNew.value.receiveSettings;
   const sendSettings = translateConfigNew.value.sendSettings;

   
  if (!translateSettingForm.translateToggle || !translateSettingForm.receiveTranslate) return msg;
  if (!sourceLang || !targetLang || sourceLang === targetLang || msg.translatedContent) return msg;

  if (isSelf(msg)) {
    const originalContent = await translateText({
      text: msg.content,
      targetLang: receiveSettings.rec_LanguageTarget,
      fromLang: receiveSettings.rec_LanguageSource ||'auto'

    });
    if (!originalContent) return msg;
    return { ...msg, content: originalContent, translatedContent: msg.content };
  }

  const translatedContent = await translateText({
    text: msg.content,
    targetLang: receiveSettings.rec_LanguageTarget,
    fromLang: receiveSettings.rec_LanguageSource ||'auto'
  });
  if (!translatedContent) return msg;
  return { ...msg, translatedContent };
};

const decorateMessagesForDisplay = async (list) => {
  const decorated = await Promise.all(list.map(item => decorateIncomingMessage(item)));
  await resolveSenderNames(decorated);
  return decorated;
};

let previewTimer = null;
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

  if (fyType === Chat365FyType.NORMAL_PREVIEW) {
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      void refreshTranslatePanelsForInput();
    }, 800);
    return;
  }

  if (fyType === Chat365FyType.AI_POLISH) {
    if (previewTimer) {
      clearTimeout(previewTimer);
      previewTimer = null;
    }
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

const handlePreviewDblClick = () => {
  isEditingPreview.value = true;
  nextTick(() => {
    if (domRefs.previewInput?.value) {
      domRefs.previewInput?.value.focus();
    }
  });
};

const updateSidebarLastMsg = (content, type) => {
  const current = sessions.value.find(s => String(s.id) === String(activeSession.value.id));
  if (current) {
    current.lastContent = content;
    current.lastMessageType = type;
    current.lastTime = new Date().toISOString();
  }
};

const sendMsg = (content, type = '0', options = {}) => {
  if (!content || !activeSession.value) return;

  if (type === '0' && getSendBlockChinese() && hasChinese(content)) {
    ElMessage.warning('禁止发送中文，请到翻译设置调整');
    return;
  }
  const uuid = generateUUID();
  let contextId = `${activeSession.value.id}-${uuid}`;
  
  let sendFailed = false;
  let sendPending = false;
  if (ws.value && ws.value.readyState === WebSocket.OPEN) {
    const payload = {
      content: content,
      messageType: String(type),
      privateSessionId: activeSession.value.id,
      contextId: contextId
    };
    try {
      ws.value.send(JSON.stringify(payload));
      pendingSentContextIds.push(contextId);
      sendPending = true;
    } catch (e) {
      console.error('发送消息异常:', e);
      sendFailed = true;
    }
  } else {
    sendFailed = true;
  }

  const temp = {
    tempId: Date.now(),
    content: options.originalContent || content,
    translatedContent: options.translatedContent || '',
    messageType: type,
    sendId: currentUserId.value,
    createTime: new Date().toLocaleString().replace(/\//g, '-'),
    contextId: contextId,
    sendFailed: sendFailed,
    sendPending: sendPending
  };
  messages.value.push(temp);
  applyRenderedMessageLimit();
  idbUpsertMessage(activeSession.value.id, temp);
  if (sendPending) {
    startSendPendingTimer(contextId, activeSession.value.id);
  }
  syncSessionFailedState(activeSession.value.id, messages.value);
  updateSidebarLastMsg(content, type);
  messageText.value = '';
  resetPendingTranslation();
  nextTick(scrollToBottom);
};

const handleRetryMessage = async (msg) => {
  if (!msg || !activeSession.value) return;
  
  const idx = messages.value.findIndex(m => m.contextId === msg.contextId || (m.tempId && m.tempId === msg.tempId));
  if (idx === -1) return;
  
  const retryMsg = {
    ...messages.value[idx],
    createTime: new Date().toLocaleString().replace(/\//g, '-'),
    showRetryPopover: false,
    sendFailed: false,
    sendPending: true,
  };
  messages.value.splice(idx, 1);
  messages.value.push(retryMsg);
  applyRenderedMessageLimit();
  await idbUpsertMessage(activeSession.value.id, retryMsg);
  syncSessionFailedState(activeSession.value.id, messages.value);
  nextTick(scrollToBottom);
  
  const payload = {
    content: retryMsg.content,
    messageType: String(retryMsg.messageType),
    privateSessionId: activeSession.value.id,
    contextId: retryMsg.contextId
  };
  
  let sendFailed = false;
  if (ws.value && ws.value.readyState === WebSocket.OPEN) {
    try {
      ws.value.send(JSON.stringify(payload));
      if (!pendingSentContextIds.includes(retryMsg.contextId)) {
        pendingSentContextIds.push(retryMsg.contextId);
      }
      startSendPendingTimer(retryMsg.contextId, activeSession.value.id);
    } catch (e) {
      console.error('重试发送消息异常:', e);
      sendFailed = true;
    }
  } else {
    sendFailed = true;
  }
  
  if (sendFailed) {
    const failIdx = messages.value.findIndex(m => m.contextId === retryMsg.contextId || (retryMsg.tempId && m.tempId === retryMsg.tempId));
    const failedMsg = failIdx !== -1 ? messages.value[failIdx] : retryMsg;
    failedMsg.sendFailed = true;
    failedMsg.sendPending = false;
    await idbUpsertMessage(activeSession.value.id, failedMsg);
    syncSessionFailedState(activeSession.value.id, messages.value);
    ElMessage.error('重试发送失败，网络未连接');
  }
};

const sendFromPreview = () => {
  isEditingPreview.value = false;
  const translatedText = (previewTranslatedText.value || '').trim();
  const originalText = (messageText.value || '').trim();
  if (!translatedText) return;
  
  sendMsg(translatedText, '0', {
    originalContent: originalText || translatedText,
    translatedContent: translatedText
  });
  previewTranslatedText.value = '';
};

const handleUploadStart = (type) => {
  if (type === '1') uploadingImage.value = true;
};

const handleUploadSuccess = (res, type) => {
  if (type === '1') uploadingImage.value = false;
  if (res.code === 200) {
    const url = res.data?.cdnUrl || res.data;
    sendMsg(url, type);
  } else {
    ElMessage.error('上传失败: ' + (res.msg || '未知错误'));
  }
};

const handleUploadError = (type) => {
  if (type === '1') uploadingImage.value = false;
  ElMessage.error('上传出错，请检查网络');
};

const handleAccept = async () => {
  const res = await acceptSession(activeSession.value.id);
  if (res.code === 200) {
    ElMessage.success('接线成功');
    activeSession.value.user2Id = currentUserId.value;
  }
};

const markWebSocketDisconnected = () => {
  wsStatus.value = 'disconnected';
  stopHeartbeat();
  void markPendingMessagesFailed();
};

const closeStaleWebSocket = () => {
  if (!ws.value || ws.value.readyState === WebSocket.CLOSED) return;
  console.warn('WS heartbeat timeout, closing stale connection');
  markWebSocketDisconnected();
  try {
    ws.value.close();
  } catch (error) {
    console.warn('close stale websocket failed:', error);
  }
  scheduleWebSocketReconnect();
};

const sendHeartbeat = () => {
  if (ws.value?.readyState !== WebSocket.OPEN) {
    if (wsStatus.value === 'connected') {
      markWebSocketDisconnected();
    }
    return;
  }
  if (Date.now() - lastPongAt >= HEARTBEAT_TIMEOUT_MS) {
    closeStaleWebSocket();
    return;
  }
  try {
    ws.value.send(JSON.stringify({ messageType: '-1', content: 'ping' }));
  } catch (error) {
    console.warn('send heartbeat failed:', error);
    closeStaleWebSocket();
  }
};

const startHeartbeat = () => {
  stopHeartbeat();
  lastPongAt = Date.now();
  sendHeartbeat();
  heartbeatTimer.value = setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);
};

const stopHeartbeat = () => {
  if (heartbeatTimer.value) clearInterval(heartbeatTimer.value);
  heartbeatTimer.value = null;
};

const markHeartbeatAlive = () => {
  lastPongAt = Date.now();
};

const isHeartbeatMessage = (data) => {
  if (data === 'pong') return true;
  if (!data || typeof data !== 'object') return false;
  return data.messageType == '-1' || data.data === 'pong' || data.content === 'pong';
};

const clearReconnectTimer = () => {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
};

const isBrowserOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;

const scheduleWebSocketReconnect = () => {
  if (isExpectedClose || !getToken() || reconnectTimer || !isBrowserOnline()) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    initWebSocket();
  }, 5000);
};

const handleNetworkOffline = () => {
  clearReconnectTimer();
  markWebSocketDisconnected();
  if (ws.value && ws.value.readyState !== WebSocket.CLOSED) {
    try {
      ws.value.close();
    } catch (error) {
      console.warn('close websocket on offline failed:', error);
    }
  }
};

const handleNetworkOnline = () => {
  clearReconnectTimer();
  if (!getToken()) return;
  initWebSocket();
};

const onWSMessage = async (msgData) => {
  // 1. 过滤空值与心跳等非对象类型（如格式 1 'pong'），严防误入普通消息渲染分支
  if (!msgData || typeof msgData !== 'object' || msgData.messageType == '-1') return;

  const activeSid = activeSession.value ? String(activeSession.value.id) : null;
  const action = msgData.action;

  // 2. 兼容提取：不论是在最外层还是嵌套在 data 内层中，提取最精准的 incomingSid
  const incomingSid = String(
    msgData.messageSessionId || 
    msgData.privateSessionId || 
    (msgData.data && typeof msgData.data === 'object' ? (msgData.data.messageSessionId || msgData.data.privateSessionId) : '') ||
    ''
  );
  
  // 对于已读事件，readId 是一个数字或字符串形式的会话 ID
  const readId = String(msgData.data && typeof msgData.data !== 'object' ? msgData.data : '');

  switch (action) {
    case 'INPUTTING':
      // 正在输入（处理方法内部已实现对 data 的自动读取）
      handleInputtingMessage(msgData);
      break;

    case 'READ_CLEAR':
      // 客服已读
      if (activeSid && readId === activeSid) {

        messages.value.forEach(m => {
          if (isSelf(m)) {
            markMessageRead(m);
          }
        });
      }
      break;

    case 'REVOKE': {
      const sid = incomingSid || activeSid;
      // 兼容最外层与内层 data 对象的 contextId, id, messageId 提取进行精准撤回
      const targetMsg = messages.value.find(m => {
        const msgId = msgData.id || msgData.messageId || (msgData.data && typeof msgData.data === 'object' ? (msgData.data.id || msgData.data.messageId) : null);
        const msgContextId = msgData.contextId || (msgData.data && typeof msgData.data === 'object' ? msgData.data.contextId : null) || (typeof msgData.data === 'string' ? msgData.data : null);
        
        return (msgContextId && m.contextId === msgContextId) || 
               (msgId && m.id === msgId) ||
               (msgData.messageId && m.contextId === msgData.messageId);
      });
      if (targetMsg) {
        targetMsg.messageStatus = 2;
        idbUpsertMessage(sid, targetMsg);
      }
      break;
    }

    case 'VISITOR_ONLINE':
    case 'SESSION_TAKEN':
      // 进线 与 客服接线（重新加载会话列表）
      await loadSessions({ fromType: fromType.value || '1', fromId: activePluginId.value || 15 });
      break;
    
    case 'SESSION_SYNC': {  //同步消息会话
      const realMsg = (msgData.data && typeof msgData.data === 'object') ? msgData.data : msgData;
      const selfMessage = isSelf(realMsg);
      const sIndex = sessions.value.findIndex(s => String(s.id) === incomingSid);
      if (sIndex !== -1) {
        const target = sessions.value[sIndex];
        target.lastContent = realMsg.content ?? target.lastContent;
        target.lastTime = realMsg.createTime ?? target.lastTime;
        target.lastMessageType = realMsg.messageType ?? target.lastMessageType;
        const row = sessions.value.splice(sIndex, 1)[0];
        sessions.value.unshift(row);
        syncActivePluginUnreadCount();
      } else {
        await loadSessions({ fromType: fromType.value || '1', fromId: activePluginId.value || 15 });
      }
      if (activeSid && incomingSid === activeSid) {
        await confirmLocalMessageFromServerMessage(realMsg, incomingSid);
      } else if (selfMessage && incomingSid) {
        await confirmCachedMessageFromServerMessage(realMsg, incomingSid);
      }
      break;
    }

    case 'CHAT_MSG':
    default: {
      // 3. 核心解包：针对普通新消息，若是含有内层 data 对象，自动解包获取真实的消息主体
      const realMsg = (msgData.data && typeof msgData.data === 'object') ? msgData.data : msgData;
      const selfMessage = isSelf(realMsg);
      
      const sIndex = sessions.value.findIndex(s => String(s.id) === incomingSid);
      
      if (sIndex !== -1) {
        const target = sessions.value[sIndex];
        target.lastContent = realMsg.content;
        target.lastTime = realMsg.createTime;
        target.lastMessageType = realMsg.messageType;
        if (!selfMessage && incomingSid !== activeSid) {
          target.user2Unread = (target.user2Unread || 0) + 1;
        }
        const row = sessions.value.splice(sIndex, 1)[0];
        sessions.value.unshift(row);
        syncActivePluginUnreadCount();
      } else {
        await loadSessions({ fromType: fromType.value || '1', fromId: activePluginId.value || 15 });
      }

      if (activeSid && incomingSid === activeSid) {
        clearTypingPreview(activeSid);

        const incomingMessageKey = getIncomingMessageKey(realMsg, incomingSid || activeSid);
        if (incomingMessageKey && processingIncomingMessageKeys.has(incomingMessageKey)) break;
        if (incomingMessageKey) processingIncomingMessageKeys.add(incomingMessageKey);

        try {

        // ── 情形一：自己发的消息（服务端回包），从 FIFO 队列出队匹配 temp 消息 ──
        if (selfMessage && realMsg.contextId) {
          const pendingCtx = realMsg.contextId;
          const reIdx = messages.value.findIndex(m => m.contextId === pendingCtx && m.sendPending && !m.sendFailed);
          if (reIdx !== -1) {
            removePendingSentContext(pendingCtx);
            clearSendPendingState(pendingCtx);
            const decoratedMsg = await decorateIncomingMessage(realMsg);
            const displayMsg = {
              ...decoratedMsg,
              contextId: decoratedMsg.contextId || pendingCtx,
              sendFailed: false,
              sendPending: false,
              showRetryPopover: false
            };
            messages.value.splice(reIdx, 1, displayMsg);
            syncSessionFailedState(incomingSid, messages.value);
            await idbUpsertMessage(incomingSid, displayMsg);
            break;
          }
        }
        if (selfMessage && pendingSentContextIds.length > 0) {
          const pendingCtx = pendingSentContextIds.shift(); // FIFO 出队
          clearSendPendingState(pendingCtx);
          const displayMsg = await decorateIncomingMessage(realMsg);
          displayMsg.contextId = displayMsg.contextId || pendingCtx;
          displayMsg.sendFailed = false;
          displayMsg.sendPending = false;
          displayMsg.showRetryPopover = false;
          // displayMsg.readList = true;
          // await 后再次查找，防止 splice 位置偏移
          const reIdx = messages.value.findIndex(m => m.contextId === pendingCtx);
          if (reIdx !== -1) {
            messages.value.splice(reIdx, 1, displayMsg); // 原地替换 temp
            syncSessionFailedState(incomingSid, messages.value);
          } else if (!hasRenderedMessage(realMsg, incomingSid)) {
            // temp 已被别处清理，但消息未存在则补 push
            messages.value.push(displayMsg);
            applyRenderedMessageLimit();
            syncSessionFailedState(incomingSid, messages.value);
            nextTick(scrollToBottom);
          }
          await idbUpsertMessage(incomingSid, displayMsg);
          break; // 跳出 switch，不再走接收消息逻辑
        }

        // ── 情形二：对方发来的真实新消息 ──
        // 先检查（await 前），再 await，再二次检查（防止并发竞态双 push）
        if (!hasRenderedMessage(realMsg, incomingSid)) {
          const displayMsg = await decorateIncomingMessage(realMsg);
          markMessageRead(displayMsg);
          // await 后二次确认，防止两次 onmessage 同时通过第一次检查
          if (!hasRenderedMessage(realMsg, incomingSid)) {
            messages.value.push(displayMsg);
            applyRenderedMessageLimit();
            syncSessionFailedState(incomingSid, messages.value);
            await resolveSenderNames([displayMsg]);
            await idbUpsertMessage(incomingSid, displayMsg);
            nextTick(scrollToBottom);
            readSession(incomingSid).catch(() => {});
          }
        }
        } finally {
          if (incomingMessageKey) processingIncomingMessageKeys.delete(incomingMessageKey);
        }
      } else if (selfMessage && incomingSid) {
        await confirmCachedMessageFromServerMessage(realMsg, incomingSid);
      }
      break;
    }
  }
};

const initWebSocket = () => {
  const token = getToken();
  if (!token) return; // 账号已退出，不建立连接
  if (ws.value && (ws.value.readyState === WebSocket.CONNECTING || ws.value.readyState === WebSocket.OPEN)) { // 已经在连接中，直接返回
    return;
  }
  if (!isBrowserOnline()) {
    wsStatus.value = 'disconnected';
    return;
  }
  clearReconnectTimer();
  isExpectedClose = false;
  const url = `${import.meta.env.VITE_BASE_API.replace('http', 'ws')}/ws/boxIm/${token}`;
  const socket = new WebSocket(url);
  ws.value = socket;
  ws.value.onopen = () => {
    if (ws.value !== socket) return;
    clearReconnectTimer();
    wsStatus.value = 'connected';
    startHeartbeat();
  };
  ws.value.onerror=(error, data)=>{
   if (ws.value !== socket) return;
   markWebSocketDisconnected();
   
  }
  ws.value.onmessage = (e) => {
    if (ws.value !== socket) return;
    const fullRes = JSON.parse(e.data);
    if (isHeartbeatMessage(fullRes) || isHeartbeatMessage(fullRes.data)) {
      markHeartbeatAlive();
      return;
    }
    markHeartbeatAlive();
    onWSMessage(fullRes.data || fullRes);
  };
  ws.value.onclose = (event) => {
    if (ws.value !== socket) return;
    markWebSocketDisconnected();
    // 仅在非主动关闭且 Token 仍有效时才尝试重连
    scheduleWebSocketReconnect();
  };
};

const closeWebSocket = () => {
  isExpectedClose = true; // 标记为主动关闭，阻止 onclose 触发重连
  clearReconnectTimer();
  stopHeartbeat();
  if (ws.value) ws.value.close();
};

const sendTextMessage = async () => {
  if (translatingInput.value) return;
  if (!messageText.value.trim()) return;

  const fyType = normalizeFyType(translateSettingForm.fyType);
  const content = messageText.value.trim();
  const sessionKey = currentTranslateSessionKey.value;

  if (isTranslateSkippableText(content)) {
    sendMsg(content, '0');
    messageText.value = '';
    resetPendingTranslation();
    resetTranslatePanels();
    return;
  }

  if (fyType === Chat365FyType.NONE || fyType === Chat365FyType.NONE_CHECK_CN) {
    if (fyType === Chat365FyType.NONE_CHECK_CN && getSendBlockChinese() && hasChinese(content)) {
      ElMessage.warning('禁止发送中文，请到翻译设置调整');
      return;
    }
    sendMsg(content, '0');
    messageText.value = '';
    resetTranslatePanels();
    return;
  }

  if (fyType === Chat365FyType.NORMAL_PREVIEW) {
    if (normalPreviewText.value.trim()) {
      sendFromNormalPreviewPanel();
      return;
    }
    await refreshTranslatePanelsForInput();
    if (normalPreviewText.value.trim()) {
      sendFromNormalPreviewPanel();
    }
    return;
  }

  if (fyType === Chat365FyType.AI_POLISH) {
    if (aiPolishVisible.value && aiPolishOptions.value.length) {
      sendFromAiPolishPanel(aiPolishSelectedIndex.value);
      return;
    }
    await refreshTranslatePanelsForInput();
    return;
  }

  if (!sessionKey) {
    ElMessage.warning('请先选择会话');
    return;
  }

  translatingInput.value = true;
  try {
    const originalText = content;
    let translatedText = '';
    if (fyType === Chat365FyType.AI_DIRECT) {
      translatedText = await invokeAiTranslateSimple({
        sessionKey,
        content: originalText,
        history: buildTalknowHistory(3),
      });
    } else {
      translatedText = await invokeNormalTranslate({
        sessionKey,
        content: originalText,
        fyType,
      });
    }
    if (!translatedText) return;
    if (!validateTranslatedBeforeSend(translatedText)) return;
    sendMsg(translatedText, '0', {
      originalContent: originalText,
      translatedContent: translatedText,
    });
    messageText.value = '';
    resetPendingTranslation();
    resetTranslatePanels();
  } catch (error) {
    ElMessage.warning(error?.message || '翻译失败');
  } finally {
    translatingInput.value = false;
  }
};

const loadHistoryMessages = async () => {
  if (pagination.loading || !pagination.hasMore) return;
  
  pagination.loading = true;
  const nextPage = pagination.pageNum + 1;
  const el = domRefs.messageList?.value;
  const oldScrollHeight = el.scrollHeight;

  try {
    const res = await getMessageList({
      sessionId: activeSession.value.id,
      pageNum: nextPage,
      pageSize: pagination.pageSize
    });
    const records = res.data.records || res.data || [];
    if (records.length < pagination.pageSize) {
      pagination.hasMore = false;
    }
    if (records.length > 0) {
      const ordered = [...records].reverse();
      const decorated = await decorateMessagesForDisplay(ordered);
      messages.value = [...decorated, ...messages.value];
      pagination.pageNum = nextPage;
      nextTick(() => {
        el.scrollTop = el.scrollHeight - oldScrollHeight;
      });
    }
  } catch (e) {
    console.error('加载历史记录失败:', e);
  } finally {
    pagination.loading = false;
  }
};

const handleScroll = async (e) => {
  const el = e.target;
  if (el.scrollTop <= 0 && pagination.hasMore && !pagination.loading && activeSession.value) {
    await loadHistoryMessages();
  }
};

const getHistoryMessageId = (msg) => String(msg?.id || msg?.messageId || '').trim();
const getHistoryContextId = (msg) => String(msg?.contextId || '').trim();
const getHistoryCreateTime = (msg) => String(msg?.createTime || msg?.sendTime || msg?.time || '').trim();
const getHistoryContent = (msg) => String(msg?.content || msg?.message || msg?.text || '').trim();

const isSameHistoryMessage = (msg, target) => {
  const targetId = getHistoryMessageId(target);
  if (targetId && targetId === getHistoryMessageId(msg)) return true;

  const targetContextId = getHistoryContextId(target);
  if (targetContextId && targetContextId === getHistoryContextId(msg)) return true;

  const targetTime = getHistoryCreateTime(target);
  const targetContent = getHistoryContent(target);
  return !!targetTime && targetTime === getHistoryCreateTime(msg) && targetContent === getHistoryContent(msg);
};

const findHistoryMessageElement = (target) => {
  const container = domRefs.messageList?.value;
  if (!container) return null;
  const targetId = getHistoryMessageId(target);
  const targetContextId = getHistoryContextId(target);
  const targetTime = getHistoryCreateTime(target);
  const nodes = container.querySelectorAll('.message-wrapper');
  return Array.from(nodes).find((node) => (
    (targetId && String(node.dataset.messageId || '') === targetId)
    || (targetContextId && String(node.dataset.contextId || '') === targetContextId)
    || (targetTime && String(node.dataset.createTime || '') === targetTime)
  )) || null;
};
// 定位消息元素
const scrollToHistoryMessageElement = async (target) => {
  await nextTick();
  const node = findHistoryMessageElement(target);
  if (!node) return false;
  node.scrollIntoView({ block: 'center', behavior: 'smooth' });
  node.classList.add('history-locate-highlight');
  window.setTimeout(() => node.classList.remove('history-locate-highlight'), 1600);
  return true;
};

const locateHistoryMessage = async (target) => {
  if (!activeSession.value || !target) return;
  if (String(target.sessionId || activeSession.value.id) !== String(activeSession.value.id)) {
    ElMessage.warning('该历史消息不属于当前会话');
    return;
  }

  let matched = messages.value.find((msg) => isSameHistoryMessage(msg, target));
  let attempts = 0;
  while (!matched && pagination.hasMore && attempts < 20) {
    attempts += 1;
    await loadHistoryMessages();
    matched = messages.value.find((msg) => isSameHistoryMessage(msg, target));
  }

  const ok = await scrollToHistoryMessageElement(matched || target);
  if (!ok) {
    ElMessage.warning('未能定位到该历史消息，可能已不在当前会话记录中');
  }
};


const formatMsgTime = (t, isChatRoom = true, baseTime = Date.now()) => {
  return formatChatTime(t, isChatRoom, baseTime);
};


// 生命周期
onMounted(async () => {
    // 初始查询窗口最大化状态
    try {
    const status = await ipc.invoke('controller.window.getWindowStatus');
    isMaximized.value = !!status?.isMaximized;
  } catch (e) {
    console.warn('failed to get initial window status:', e);
  }

  // 监听窗口最大化/还原事件
  ipc.on('window-maximize-change', (event, data) => {
    isMaximized.value = !!data?.isMaximized;
  });
  const initialPlugin = await loadPlugins({ reset: true });
  if (initialPlugin) {
    const initialSessions = await loadSessions({ fromType: initialPlugin.fromType, fromId: initialPlugin.id });
    if (initialSessions && initialSessions.length > 0) {
      await handleSelectSession(initialSessions[0]);
    } else {
      clearActiveConversation();
    }
  } else {
    sessions.value = [];
    clearActiveConversation();
  }
  initWebSocket();
  loadLanguageOptions();
  window.addEventListener('click', closeContextMenu);
  window.addEventListener('offline', handleNetworkOffline);
  window.addEventListener('online', handleNetworkOnline);
  ipc.on('translate-config-updated', onTranslateConfigUpdated);
  ipc.on('config-updated', onTranslateConfigUpdated);
});

watch([translationDrawerVisible, historyDrawerVisible, isMaximized], ([translationVisible, historyVisible, maximized]) => {
  const drawerWidth = historyVisible
    ? HISTORY_DRAWER_WIDTH
    : (translationVisible ? DRAWER_WIDTH : 0);
  const reservedWidth = drawerWidth
    ? drawerWidth + RIGHT_SIDEBAR_WIDTH
    : RIGHT_SIDEBAR_WIDTH;

  ipc.invoke('controller.window.setRightOverlayWidth', {
    width: reservedWidth,
  }).catch((error) => {
    console.error('sync right overlay width failed:', error);
  });
}, { immediate: true });

onUnmounted(() => {
  ipc.invoke('controller.window.setRightOverlayWidth', { width: RIGHT_SIDEBAR_WIDTH }).catch(() => {});
  ipc.removeAllListeners('window-maximize-change');
  window.removeEventListener('click', closeContextMenu);
  window.removeEventListener('offline', handleNetworkOffline);
  window.removeEventListener('online', handleNetworkOnline);
  ipc.removeListener('translate-config-updated', onTranslateConfigUpdated);
  ipc.removeListener('config-updated', onTranslateConfigUpdated);
  clearTypingPreview();
  closeWebSocket();
});

const domRefs = {};
const imContext = {
  state: reactive({
    activeSession, fileSwitch, translateSettingForm, translateConfigNew, languageOptions,
    messages, pagination, userInfo, typingPreview, previewTranslatedText,
    isEditingPreview, uploadingImage, messageText, translatingInput,
    failedSessionIds,
    wsStatus, contextMenuVisible, contextMenuPosition, translateDialogVisible,
    remarkDialogVisible, remarkForm, remarkSaving, uploadUrl, headers,
    normalPreviewVisible, normalPreviewText, aiPolishVisible, aiPolishOptions,
    aiPolishSelectedIndex, aiPolishShowZh, aiPolishZhLines
  }),
  methods: {
    handlenfileSwitch, handlenfileSwitchRefresh, handleTranslateToggle,
    saveTranslateConfig, handleAccept, handleSelectSession, handleScroll,
    handleContextMenu, isSelf, getMsgAvatarTheme, getMsgAvatarTitle,
    getMsgAvatarLabel, formatMsgTime, handlePreviewDblClick, sendFromPreview,
    handleUploadStart, handleUploadSuccess, handleUploadError,
    handleMessageInputChange, sendTextMessage, handleRevoke,
    handleConfirmTranslateSetting, submitRemark,
    handleFyTypeChange, handleFyTypeGearClick, openTranslationDrawer,
    sendFromNormalPreviewPanel, sendFromAiPolishPanel,
    closeNormalPreviewPanel, closeAiPolishPanel,
    retryAiPolishZhLine, handleAiPolishShowZhChange, reloadTalknowTranslateConfig,
    sendMsg, handleRetryMessage
  },
  domRefs
};
provide('imContext', imContext);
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

/* 左侧边栏 */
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

/* 主聊天区 */
.im-service-container .im-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--chat-bg);
  overflow: hidden;
}

.im-service-container .im-main .chat-header {
  height: 60px;
  padding: 0 20px;
  background: #fff;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--border-color);
}
.im-service-container .im-main .chat-header .header-user{ 
    display: flex;
    align-items: baseline;
    flex-direction: column;
}

.im-service-container .im-main .chat-header .header-user .title {
  font-weight: 600;
  font-size: 15px;
  color: var(--text-main);
  display: block;
}

.im-service-container .im-main .chat-header .header-user .sub-title {
  font-size: 12px;
  color: #67c23a;
}

.im-service-container .im-main .chat-header .header-user .sub-title.wait {
  color: #e6a23c;
}

.im-service-container .im-main .chat-header .header-ops {
  display: flex;
  align-items: center;
  gap: 10px;
}

.im-service-container .im-main .chat-header .header-file {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-radius: 8px;
  overflow: hidden;
  height: 32px;
  border: 1px solid rgba(70, 99, 237, 0.1);
  padding: 0 16px;
}

.im-service-container .im-main .chat-header .header-file .file-refresh {
  margin-left: 20px;
}

.im-service-container .im-main .chat-header .tools-translate {
  display: flex;
  align-items: center;
  border-radius: 8px;
  overflow: hidden;
  height: 32px;
  border: 1px solid rgba(70, 99, 237, 0.1);
}

.im-service-container .im-main .chat-header .tools-translate .translate-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  background-color: #e8ecfc;
  color: #4663ed;
  padding: 0 12px;
  height: 100%;
  text-decoration: none;
  transition: background-color 0.2s;
}

.im-service-container .im-main .chat-header .tools-translate .translate-toggle:hover {
  background-color: #dbe3ff;
}

.im-service-container .im-main .chat-header .tools-translate .translate-toggle .iconfont {
  font-size: 16px;
}

.im-service-container .im-main .chat-header .tools-translate .translate-toggle span {
  font-size: 13px;
  font-weight: 500;
}

.im-service-container .im-main .chat-header .tools-translate .translate-open {
  color: #515a6e;
  font-weight: 400;
  background-color: #f2f3f5;
}

.im-service-container .im-main .chat-header .tools-translate .translate-setting {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #666;
  width: 38px;
  height: 100%;
  cursor: pointer;
  position: relative;
  border-left: 1px solid rgba(0, 0, 0, 0.05);
  transition: background-color 0.2s;
}

.im-service-container .im-main .chat-header .tools-translate .translate-setting:hover {
  background-color: #ededed;
}

.im-service-container .im-main .chat-header .tools-translate .translate-setting .iconfont {
  font-size: 16px;
}

.im-service-container .im-main .chat-header .tools-translate .translate-setting::after {
  content: '';
  position: absolute;
  top: 5px;
  right: 5px;
  width: 7px;
  height: 7px;
  background-color: #ff4d4f;
  border-radius: 50%;
  border: 1.5px solid #f5f5f5;
}

.im-service-container .im-main .message-container {
  flex: 1;
  min-width: 0;
  padding: 20px;
  overflow-y: auto;
}

.im-service-container .im-main .message-container .history-loading-status,
.im-service-container .im-main .message-container .history-none-status {
  text-align: center;
  font-size: 12px;
  color: #909399;
  padding-bottom: 15px;
}

.im-service-container .im-main .message-container .message-wrapper {
  display: flex;
  min-width: 0;
  max-width: 100%;
  margin-bottom: 20px;
}

.im-service-container .im-main .message-container .message-wrapper.is-self {
  flex-direction: row-reverse;
}

.im-service-container .im-main .message-container .message-wrapper.is-self .msg-content-box {
  margin-right: 12px;
  align-items: flex-end;
}

.im-service-container .im-main .message-container .message-wrapper.is-self .msg-bubble {
  background: var(--primary);
  color: #fff;
  border-radius: 12px 12px 2px 12px;
}

.im-service-container .im-main .message-container .message-wrapper.is-self .msg-avatar {
  background: #409eff;
}

.im-service-container .im-main .message-container .message-wrapper.is-other .msg-content-box {
  margin-left: 12px;
  align-items: flex-start;
}

.im-service-container .im-main .message-container .message-wrapper.is-other .msg-bubble {
  background: #fff;
  color: var(--text-main);
  border-radius: 12px 12px 12px 2px;
}

.im-service-container .im-main .message-container .message-wrapper.is-other .msg-avatar {
  background: #909399;
}
 .is-customer  {
  background: #67c23a !important;
}

.im-service-container .im-main .message-container .message-wrapper.is-system {

}

.im-service-container .im-main .message-container .message-wrapper.is-system .msg-system-text span {
  background: rgba(0, 0, 0, 0.1);
  color: #fff;
  font-size: 11px;
  padding: 2px 12px;
  border-radius: 20px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box {
  display: flex;
  flex-direction: column;
  max-width: 70%;
  min-width: 0;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble {
  max-width: 100%;
  padding: 10px 14px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.02);
  box-sizing: border-box;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content {
  font-size: 14px;
  line-height: 1.6;
  word-break: break-all;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .translate-line {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .translate-icon {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  opacity: 0.85;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .translate-value {
  word-break: break-all;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content.is-revoked {
  text-decoration: line-through;
  opacity: 0.8;
}

.revoke-text {
  color: #999;
  font-size: 12px;
  margin-left: 6px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .origin-text {
  margin-bottom: 4px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .text-content .translated-text {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed rgba(0, 0, 0, 0.05);
  font-size: 13px;
  opacity: 0.85;
}

.im-service-container .im-main .message-container .typing-preview .msg-bubble {
  border: 1px dashed #d9e7f7;
}

.im-service-container .im-main .message-container .typing-preview .typing-status {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 5px;
  font-size: 11px;
  color: var(--text-sub);
}

.im-service-container .im-main .message-container .typing-preview .typing-dots {
  display: inline-flex;
  gap: 3px;
}

.im-service-container .im-main .message-container .typing-preview .typing-dots i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
  animation: typing-pulse 1s infinite ease-in-out;
}

.im-service-container .im-main .message-container .typing-preview .typing-dots i:nth-child(2) {
  animation-delay: 0.15s;
}

.im-service-container .im-main .message-container .typing-preview .typing-dots i:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes typing-pulse {
  0%, 80%, 100% { opacity: 0.3; transform: translateY(0); }
  40% { opacity: 1; transform: translateY(-2px); }
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .img-content {
  max-width: 240px;
  border-radius: 4px;
  display: block;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content {
  min-width: 180px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content .file-info {
  display: flex;
  align-items: center;
  margin-bottom: 8px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content .file-info i {
  font-size: 24px;
  margin-right: 8px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .file-content .file-info .file-name {
  font-size: 13px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .video-content video {
  max-width: 300px;
  border-radius: 4px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-bubble .audio-content audio {
  height: 32px;
  width: 220px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-meta {
  font-size: 11px;
  color: #c0c4cc;
  margin-top: 4px;
  display: flex;
  align-items: center;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-meta .msg-status {
  margin-left: 6px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-meta .msg-status.is-read {
  color: #67c23a;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-meta .msg-status.is-unread {
  color: #c0c4cc;
}

.im-service-container .im-main .message-container .message-wrapper .msg-content-box .msg-meta .msg-status .status-icon {
  margin-left: 2px;
}

.im-service-container .im-main .chat-footer {
  background: #fff;
  border-top: 1px solid var(--border-color);
}

.im-service-container .im-main .chat-footer .footer-preview {
  display: flex;
  align-items: center;
}

.im-service-container .im-main .chat-footer .footer-preview .translate-preview-box {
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

.im-service-container .im-main .chat-footer .footer-preview .translate-preview-box .preview-label {
  color: #909399;
  font-weight: 500;
}

.im-service-container .im-main .chat-footer .footer-preview .translate-preview-box .preview-text {
  color: #4663ed;
}

.im-service-container .im-main .chat-footer .footer-preview .translate-preview-box .preview-input {
  flex: 1;
}

.im-service-container .im-main .chat-footer .footer-body {
  padding: 12px 16px;
}

.im-service-container .im-main .chat-footer .footer-tools {
  display: flex;
  gap: 18px;
  margin-bottom: 8px;
}

.im-service-container .im-main .chat-footer .footer-tools i {
  font-size: 20px;
  color: #606266;
  cursor: pointer;
  transition: transform 0.2s;
}

.im-service-container .im-main .chat-footer .footer-tools i:hover {
  color: var(--primary);
  transform: scale(1.1);
}

.im-service-container .im-main .chat-footer .footer-input {
  position: relative;
}

.im-service-container .im-main .chat-footer .footer-input textarea {
  width: 100%;
  height: 80px;
  border: none;
  outline: none;
  font-family: inherit;
  font-size: 14px;
  resize: none;
  color: var(--text-main);
}

.im-service-container .im-main .chat-footer .footer-input textarea::placeholder {
  color: #c0c4cc;
}

.im-service-container .im-main .chat-footer .footer-input .translating-tip {
  position: absolute;
  inset: 0;
  z-index: 9;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 14px;
  color: var(--primary);
  background: rgba(255, 255, 255, 0.92);
  border-radius: 8px;
  pointer-events: none;
  backdrop-filter: blur(2px);
}

.im-service-container .im-main .chat-footer .footer-input .translating-tip .translating-tip-icon {
  color: var(--primary);
}

.im-service-container .im-main .chat-footer .footer-input .input-lock-mask {
  position: absolute;
  inset: 0;
  background: rgba(255, 255, 255, 0.9);
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
}

.im-service-container .im-main .chat-footer .footer-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.im-service-container .im-main .chat-footer .footer-bottom .status-indicator {
  font-size: 11px;
  color: #909399;
}

.im-service-container .im-main .chat-footer .footer-bottom .status-indicator.connected::before {
  content: '● ';
  color: #67c23a;
}

.im-service-container .im-main .chat-footer .footer-bottom .status-indicator.disconnected::before {
  content: '○ ';
  color: #f56c6c;
}

.im-service-container .im-main .chat-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.im-service-container .im-main .chat-empty .empty-holder {
  text-align: center;
  color: #c0c4cc;
}

.im-service-container .im-main .chat-empty .empty-holder i {
  font-size: 60px;
  margin-bottom: 10px;
}
</style>

<style>
.translate-popover {
  padding: 16px !important;
  border-radius: 12px !important;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.1) !important;
  border: none !important;
}

.translate-popover .popover-content .el-form-item {
  margin-bottom: 12px;
}

.translate-popover .popover-content .el-form-item .el-form-item__label {
  color: #333;
  font-weight: 500;
  font-size: 14px;
}

.translate-popover .popover-content .divider {
  height: 1px;
  background: #f0f0f0;
  margin: 16px 0;
}

.translate-popover .popover-content .setting-item {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 16px;
}

.translate-popover .popover-content .setting-item .item-info .label {
  font-size: 14px;
  color: #333;
  font-weight: 500;
  margin-bottom: 4px;
}

.translate-popover .popover-content .setting-item .item-info .sub-label {
  font-size: 12px;
  color: #999;
  line-height: 1.4;
}

.translate-popover .popover-content .preview-checkbox {
  margin: -8px 0 16px 0;
}

.translate-popover .popover-content .preview-checkbox .el-checkbox__label {
  font-size: 13px;
  color: #666;
}

.translate-popover .popover-content .popover-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-top: 4px;
}

.translate-popover .popover-content .popover-footer .label {
  font-size: 14px;
  color: #333;
  font-weight: 500;
}

.translate-popover .popover-content .popover-footer .value {
  font-size: 13px;
  color: #999;
}
.custom-refresh-btn {
  font-size: 18px; /* 直接控制图标大小 */
  padding: 8px;    /* 通过内边距控制按钮整体大小 */
}
.footer-tools.is-loading {
  animation: rotating 2s linear infinite;
}
.plugin-refresh {
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  width: 32px;  /* 根据你的布局调整宽高 */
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
