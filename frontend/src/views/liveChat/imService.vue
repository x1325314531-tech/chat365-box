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
import { provide, reactive, ref, computed, onMounted, onUnmounted, nextTick, watch } from 'vue';
import PluginList from './components/PluginList.vue';
import SessionList from './components/SessionList.vue';
import GroupManagement from './components/GroupManagement.vue';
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
import { getGroupChatList, getGroupChatDetail } from '@/api/box/groupChat';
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
  fetchTalknowAccountInfoForFeature,
  translateTalknowImageMessage,
  syncLegacyFormFromConfig,
  applyFyTypeToLegacyForm,
} from './utils/talknowTranslateConfig';
import {
  WS_STATIC_AES_KEY_ID,
  getCryptoSubtle,
  randomBase64Key,
  importAesGcmKey,
  getWsCryptoKey,
  encryptJsonWithKey,
  decryptJsonWithKey,
  decryptWsContentWithKey,
  packWsEncryptedContent,
  unpackWsEncryptedContent,
  decryptWsPackedContent,
  decryptEncryptedMessageFields,
  base64ToBytes,
} from './utils/messageCrypto';
// 状态变量
const loading =ref(false)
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
const ws = ref(null);
const wsStatus = ref('disconnected');
const visitorServiceStatus = ref('unknown');
const visitorServiceStatusByUserId = new Map();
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
const PLUGIN_UNAVAILABLE_TOAST_MESSAGE = '发送失败，相关插件';
const sendPendingTimers = new Map();
const MAX_PENDING_CONFIRM_ATTEMPTS = 2;
const MAX_RENDERED_MESSAGES = 300;
const IDB_SESSION_MESSAGE_LIMIT = 300;
const sendPendingConfirmAttempts = new Map();
const processingIncomingMessageKeys = new Set();
const readSessionTimers = new Map();
const READ_SESSION_DEBOUNCE_MS = 800;
// 群聊会话 ID -> 群标识（groupId），用于将 WS 消息定位到具体群聊
const groupSessionKeyBySessionId = new Map();
const failedSessionIds = ref(new Set());
let sessionSelectSeq = 0; // 防止切插件/清空时旧会话消息异步回写
let sessionListLoadSeq = 0; // 防止刷新/切插件时旧的 latest 会话列表覆盖当前插件
// 按插件记录已经见过的会话。首次加载只建立基线；后续新增会话自动开启文件上传权限。
const knownSessionIdsByPlugin = new Map();
const enablingUploadSessionIds = new Set();
const typingSessionSnapshotById = new Map();
// 窗口最大化状态追踪
const isMaximized = ref(false);
const RIGHT_SIDEBAR_WIDTH = 70;
const DRAWER_WIDTH = 330;
const HISTORY_DRAWER_WIDTH = 480;
// 获取用户信息 (兼容原有逻辑)
const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
const currentUserId = ref(userInfo.accountId || '114');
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

/** 插件 Tab 禁止用 fromType=2 拉会话（否则会把群聊「群A01」填进插件会话列表） */
const resolveSessionListParams = (item = null) => {
  if (isGroupChatActive.value) {
    const group = item || activeGroup.value;
    return {
      fromType: GROUP_CHAT_TYPE,
      fromId: group?.groupId || group?.id || fromId.value,
    };
  }
  const plugin = item
    || plugins.value.find((entry) => String(entry.id) === String(activePluginId.value))
    || null;
  const rawType = plugin?.fromType ?? plugin?.from_type ?? fromType.value ?? PLUGIN_TYPE;
  return {
    fromType: Number(rawType) === GROUP_CHAT_TYPE ? PLUGIN_TYPE : (rawType || PLUGIN_TYPE),
    fromId: plugin?.id ?? activePluginId.value,
  };
};
const IDB_CACHE_ENCRYPT_FIELDS = ['content', 'translatedContent', 'originalContent', 'url', 'fileUrl', 'mediaUrl', 'fileName'];
let wsEncryptState = {
  keyId: '',
  key: null,
  loading: null,
};
const wsContentIvByContextId = new Map();
let localCacheCryptoKeyPromise = null;
const getLocalCacheCryptoKey = async () => {
  if (localCacheCryptoKeyPromise) return localCacheCryptoKeyPromise;
  localCacheCryptoKeyPromise = (async () => {
    if (!getCryptoSubtle() || !window.crypto?.getRandomValues) return null;
    const keyName = `chat365_im_cache_aes_key_${currentUserId.value || 'default'}`;
    let rawKey = localStorage.getItem(keyName);
    if (!rawKey) {
      rawKey = randomBase64Key();
      localStorage.setItem(keyName, rawKey);
    }
    return importAesGcmKey(rawKey);
  })().catch((error) => {
    console.warn('[imService] local IndexedDB encryption unavailable:', error);
    return null;
  });
  return localCacheCryptoKeyPromise;
};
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
const getWsEncryptState = async ({ force = false } = {}) => {
  if (!force && wsEncryptState.key) return wsEncryptState;
  if (!force && wsEncryptState.loading) return wsEncryptState.loading;
  wsEncryptState.loading = (async () => {
    try {
      const key = await getWsCryptoKey();
      if (!key) throw new Error('invalid AES key');
      wsEncryptState = {
        keyId: WS_STATIC_AES_KEY_ID,
        key,
        loading: null,
      };
      return wsEncryptState;
    } catch (error) {
      console.warn('[imService] WebSocket static encryption key unavailable, fallback to plaintext:', error);
      wsEncryptState = { keyId: '', key: null, loading: null };
      return wsEncryptState;
    }
  })();
  return wsEncryptState.loading;
};

const resetWsEncryptState = () => {
  wsEncryptState = { keyId: '', key: null, loading: null };
  wsContentIvByContextId.clear();
};

const isEncryptedWsEnvelope = (payload) => Number(payload?.enc) === 1 && payload?.alg === 'AES-256-GCM';
const getWsPayloadContextId = (payload) => String(payload?.contextId || payload?.messageId || '').trim();
const decryptWsMessageFields = (msg) => decryptEncryptedMessageFields(msg);
const isLikelyAesGcmCiphertext = (value) => {
  try {
    const text = String(value || '').trim();
    if (!text || /\s/.test(text) || !/^[A-Za-z0-9+/=_-]+$/.test(text)) return false;
    return base64ToBytes(text).byteLength >= 16;
  } catch (_) {
    return false;
  }
};
const encryptWsPayload = async (payload) => {
  if (!payload || payload.messageType === '-1') return payload;
  const state = await getWsEncryptState();
  if (!state?.key) return payload;
  const {
    content,
    originalContent,
    translatedContent,
    fileName,
    ...publicPayload
  } = payload;
  const encryptedData = {
    content,
    originalContent,
    translatedContent,
  };
  // 文件类消息将文件名一起纳入加密，确保接收方解密后可还原 msg.fileName
  if (fileName) encryptedData.fileName = fileName;
  const encrypted = await encryptJsonWithKey(state.key, encryptedData);
  if (!encrypted) return payload;
  const contextId = getWsPayloadContextId(payload);
  if (contextId) {
    wsContentIvByContextId.set(contextId, encrypted.iv);
  }
  return {
    ...publicPayload,
    content: packWsEncryptedContent(encrypted),
  };
};

const decryptWsPayload = async (payload) => {
  if (!payload || typeof payload !== 'object') return payload;
  let currentPayload = payload;
  if (payload.data && typeof payload.data === 'object') {
    const decryptedData = await decryptWsPayload(payload.data);
    if (decryptedData !== payload.data) {
      currentPayload = { ...payload, data: decryptedData };
    }
  }
  const isEnvelope = isEncryptedWsEnvelope(currentPayload);
  const contextId = getWsPayloadContextId(currentPayload);
  const packedContent = unpackWsEncryptedContent(currentPayload?.content);
  const localIv = contextId ? wsContentIvByContextId.get(contextId) : '';
  const canDecryptWithLocalIv = !!localIv && isLikelyAesGcmCiphertext(currentPayload?.ciphertext || currentPayload?.content);
  if (!isEnvelope && !packedContent && !canDecryptWithLocalIv) return currentPayload;
  const state = await getWsEncryptState();
  if (!state?.key) return currentPayload;
  try {
    const decrypted = packedContent
      ? await decryptWsPackedContent(currentPayload.content)
      : await decryptWsContentWithKey(state.key, {
        iv: currentPayload.iv || localIv,
        ciphertext: currentPayload.ciphertext || currentPayload.content,
      });
    const { enc, alg, keyId, iv, ciphertext, content, ...publicPayload } = currentPayload;
    return decryptWsMessageFields({ ...publicPayload, ...(decrypted || {}) });
  } catch (error) {
    console.warn('[imService] decrypt websocket payload failed:', error);
    return decryptWsMessageFields({ ...currentPayload, content: '' });
  }
};

const sendWsPayload = async (payload) => {
  const nextPayload = await encryptWsPayload(payload);
  ws.value.send(JSON.stringify(nextPayload));
};

const decryptMessageForRender = async (msg) => {
  if (!msg || typeof msg !== 'object') return msg;
  const contextId = getWsPayloadContextId(msg);
  const packedContent = unpackWsEncryptedContent(msg.content);
  const localIv = contextId ? wsContentIvByContextId.get(contextId) : '';
  const hasEncryptedField = ['content', 'translatedContent', 'originalContent']
    .some((field) => unpackWsEncryptedContent(msg[field]));
  if (!hasEncryptedField && !localIv && !isEncryptedWsEnvelope(msg)) return msg;
  const decrypted = await decryptWsPayload(msg);
  return decrypted || decryptWsMessageFields(msg);
};

const hasRenderableMessageText = (msg) =>
  String(msg?.content || msg?.translatedContent || msg?.originalContent || '').trim() !== '';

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
const imageTranslationMap = ref({});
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
const normalPreviewSourceText = ref('');
const aiPolishVisible = ref(false);
const aiPolishOptions = ref([]);
const aiPolishSelectedIndex = ref(0);
const aiPolishShowZh = ref(false);
const aiPolishZhLines = ref([]);
 //状态变量区域定义一个全局锁
const isSendingLock = ref(false); 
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
  const nextPlugins = plugins.value.slice();
  const [selectedPlugin] = nextPlugins.splice(pluginIndex, 1);
  plugins.value = [selectedPlugin, ...nextPlugins];
};

const syncPluginUnreadCount = (pluginId, unreadCount) => {
  const targetPlugin = plugins.value.find(item => String(item.id) === String(pluginId));
  if (!targetPlugin) return;
  targetPlugin.unreadCount = Number(unreadCount || 0);
};

const adjustPluginUnreadCount = (pluginId, delta) => {
  const countDelta = Number(delta || 0);
  if (!pluginId || !countDelta) return;
  const targetPlugin = plugins.value.find(item => String(item.id) === String(pluginId));
  if (!targetPlugin) return;
  targetPlugin.unreadCount = Math.max(0, Number(targetPlugin.unreadCount || 0) + countDelta);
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

const getMessageAction = (msgData) => {
  const actionData = msgData?.data && typeof msgData.data === 'object' ? msgData.data : {};
  return String(msgData?.action || actionData?.action || '').trim();
};

const moveSessionToFrontWithPatch = (sessionId, patch = {}, pluginId = activePluginId.value) => {
  const sessionIndex = sessions.value.findIndex(s => String(s.id) === String(sessionId));
  if (sessionIndex === -1) return false;
  const cleanPatch = Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined)
  );
  const oldUnread = Number(sessions.value[sessionIndex]?.user2Unread || 0);
  const target = {
    ...sessions.value[sessionIndex],
    ...cleanPatch
  };
  const newUnread = Number(target?.user2Unread || 0);
  const nextSessions = sessions.value.slice();
  nextSessions.splice(sessionIndex, 1);
  sessions.value = [target, ...nextSessions];
  adjustPluginUnreadCount(pluginId, newUnread - oldUnread);
  return true;
};

const scheduleReadSession = (sessionId) => {
  const sid = String(sessionId || '');
  if (!sid) return;
  const oldTimer = readSessionTimers.get(sid);
  if (oldTimer) clearTimeout(oldTimer);
  readSessionTimers.set(sid, setTimeout(() => {
    readSessionTimers.delete(sid);
    readSession(sid).catch(() => {});
  }, READ_SESSION_DEBOUNCE_MS));
};

const clearReadSessionTimers = () => {
  readSessionTimers.forEach((timer) => clearTimeout(timer));
  readSessionTimers.clear();
};

const clearReadSessionTimer = (sessionId) => {
  const sid = String(sessionId || '');
  const timer = readSessionTimers.get(sid);
  if (timer) clearTimeout(timer);
  readSessionTimers.delete(sid);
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
      // ElMessage.error('撤回失败');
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

// IndexedDB 不能直接保存 Vue reactive/proxy 对象，这里统一转成可结构化克隆的纯 JSON。
const toIdbSafeJson = (value, fallback = null) => {
  if (value == null) return fallback;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (error) {
    return fallback;
  }
};

const normalizeMessageForCache = (sessionId, msg) => {
  const sid = normalizeSessionId(sessionId);
  const idPart = msg.id != null ? `id:${msg.id}` : `temp:${msg.tempId || Date.now()}`;
  const sortTime = toSortTime(msg.createTime) || Date.now();
  const safeReadList = toIdbSafeJson(msg.readList, null);
  const safeReadAccounts = toIdbSafeJson(msg.readAccounts, null);
  const safeReadCount = Number(
    msg.readCount ?? (Array.isArray(safeReadAccounts) ? safeReadAccounts.length : 0)
  ) || 0;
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
    sendPending: msg.sendPending || false,
    fileName: String(msg.fileName || msg.name || '').trim() || '',
    // 已读回执状态（READ_MSG 累计的已读人明细与数量，重启后可从缓存恢复）
    readList: safeReadList,
    readAccounts: safeReadAccounts,
    readCount: safeReadCount
  };
};

const encryptMessageCacheRow = async (row) => {
  const key = await getLocalCacheCryptoKey();
  if (!key || !row) return row;
  const sensitive = {};
  IDB_CACHE_ENCRYPT_FIELDS.forEach((field) => {
    if (row[field] != null && row[field] !== '') sensitive[field] = row[field];
  });
  if (!Object.keys(sensitive).length) return row;
  try {
    const encrypted = await encryptJsonWithKey(key, sensitive);
    if (!encrypted) return row;
    const next = { ...row };
    IDB_CACHE_ENCRYPT_FIELDS.forEach((field) => {
      if (field in next) next[field] = '';
    });
    next.enc = 1;
    next.alg = 'AES-256-GCM';
    next.encryptedFields = Object.keys(sensitive);
    next.cacheIv = encrypted.iv;
    next.cacheCiphertext = encrypted.ciphertext;
    return next;
  } catch (error) {
    console.warn('[imService] encrypt IndexedDB row failed:', error);
    return row;
  }
};

const decryptMessageCacheRow = async (row) => {
  if (!row || Number(row.enc) !== 1 || row.alg !== 'AES-256-GCM' || !row.cacheIv || !row.cacheCiphertext) {
    return row;
  }
  const key = await getLocalCacheCryptoKey();
  if (!key) return row;
  try {
    const decrypted = await decryptJsonWithKey(key, {
      iv: row.cacheIv,
      ciphertext: row.cacheCiphertext,
    });
    return { ...row, ...(decrypted || {}) };
  } catch (error) {
    console.warn('[imService] decrypt IndexedDB row failed:', error);
    return row;
  }
};

const normalizeMessageForCacheEncrypted = async (sessionId, msg) =>
  encryptMessageCacheRow(normalizeMessageForCache(sessionId, msg));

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
  wsContentIvByContextId.delete(String(contextId));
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

const isPluginUnavailablePayload = (payload) => {
  if (!payload || typeof payload !== 'object') return false;
  const msg = String(payload.msg || payload.message || '').trim();
  if (Number(payload.code) !== 500) return false;
  const isMissingPluginConfig = msg === '不存在的插件配置' || (msg.includes('插件配置') && msg.includes('不存在'));
  if (isMissingPluginConfig) return true;
  const isUnavailableMsg = msg === '会话对应插件不可用' || msg.includes('插件不可用');
  if (!isUnavailableMsg) return false;
  if (payload.data == null || payload.data === '') return true;
  return String(activePluginId.value || '') === String(payload.data);
};

const getPluginUnavailablePayload = (payload) => {
  if (isPluginUnavailablePayload(payload)) return payload;
  if (payload?.data && typeof payload.data === 'object' && isPluginUnavailablePayload(payload.data)) {
    return payload.data;
  }
  return null;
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
    const decryptedMsg = await decryptMessageForRender(matched);
    const renderMsg = hasRenderableMessageText(decryptedMsg) ? decryptedMsg : {
      ...matched,
      content: pendingMsg.content,
      translatedContent: pendingMsg.translatedContent || '',
    };
    const decoratedMsg = await decorateIncomingMessage(renderMsg);
    const displayMsg = {
      ...decoratedMsg,
      contextId: decoratedMsg.contextId || contextId,
      fileName: decoratedMsg.fileName || pendingMsg.fileName || '',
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
  const decryptedMsg = await decryptMessageForRender({ ...serverMsg, contextId: serverMsg.contextId || localContextId });
  const renderMsg = hasRenderableMessageText(decryptedMsg) ? decryptedMsg : {
    ...serverMsg,
    content: localMsg.content,
    translatedContent: localMsg.translatedContent || '',
  };
  const decoratedMsg = await decorateIncomingMessage(renderMsg);
  const displayMsg = {
    ...decoratedMsg,
    contextId: decoratedMsg.contextId || localContextId,
    fileName: decoratedMsg.fileName || localMsg.fileName || '',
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
  const decryptedMsg = await decryptMessageForRender({ ...serverMsg, contextId: serverMsg.contextId || localContextId });
  const renderMsg = hasRenderableMessageText(decryptedMsg) ? decryptedMsg : {
    ...serverMsg,
    content: localMsg.content,
    translatedContent: localMsg.translatedContent || '',
  };
  const decoratedMsg = await decorateIncomingMessage(renderMsg);
  const displayMsg = {
    ...decoratedMsg,
    contextId: decoratedMsg.contextId || localContextId,
    fileName: decoratedMsg.fileName || localMsg.fileName || '',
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

const getRestorableMessageText = (msg) => String(msg?.content || msg?.originalContent || msg?.translatedContent || '').trim();

const removePluginUnavailableSentMessages = async (sessionId) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid) return '';

  let restoredText = '';
  const removedContexts = [];
  const pendingMessages = messages.value.filter((msg) => msg?.sendPending && !msg.sendFailed && isSelf(msg));

  if (pendingMessages.length) {
    const pendingMsg = pendingMessages[pendingMessages.length - 1];
    restoredText = getRestorableMessageText(pendingMsg);
    pendingMessages.forEach((msg) => {
      if (msg?.contextId) removedContexts.push(msg.contextId);
    });
    messages.value = messages.value.filter((msg) => !(msg?.sendPending && !msg.sendFailed && isSelf(msg)));
  } else {
    const latestSelfIndex = [...messages.value]
      .map((msg, index) => ({ msg, index }))
      .reverse()
      .find(({ msg }) => isSelf(msg) && isTextMessage(msg) && !msg.sendFailed)?.index;

    if (latestSelfIndex != null && latestSelfIndex !== -1) {
      const latestSelfMsg = messages.value[latestSelfIndex];
      restoredText = getRestorableMessageText(latestSelfMsg);
      if (latestSelfMsg?.contextId) removedContexts.push(latestSelfMsg.contextId);
      messages.value.splice(latestSelfIndex, 1);
    }
  }

  removedContexts.forEach((contextId) => {
    removePendingSentContext(contextId);
    clearSendPendingState(contextId);
  });

  await idbReplaceSessionMessages(sid, messages.value);
  syncSessionFailedState(sid, messages.value);
  return restoredText;
};

const senderNameMap = ref({});

/** 会话接收方 ID：优先会话字段，否则取消息里的 recvId（与 WS 报文一致） */
const getSessionRecvId = (msg) => {
  const session = activeSession.value;
  if (!session) return msg?.recvId ?? '';
  return session.recvId ?? session.user1Id ?? msg?.recvId ?? '';
};

const normalizeReadList = (readList) => {
  if (Array.isArray(readList)) {
    return readList
      .map((item) => {
        // 兼容对象条目（{accountId, accountName} 等），否则按字符串/数字处理
        if (item && typeof item === 'object') {
          return String(item.accountId ?? item.id ?? item.userId ?? item.readAccountId ?? '').trim();
        }
        return String(item).trim();
      })
      .filter(Boolean);
  }
  if (typeof readList === 'string') {
    return readList.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return [];
};

const markMessageRead = (msg) => {
  if (!msg) return;
  // 群聊已读明细由 READ_MSG 维护，不使用 recvId 写入 readList（避免展示群虚拟账号如「用户测试三」）
  if (isGroupChatActive.value) return;
  const recvId = String(msg.recvId || getSessionRecvId(msg) || '').trim();
  if (!recvId) return;
  if (!msg.recvId) msg.recvId = recvId;

  const readList = normalizeReadList(msg.readList);
  if (!readList.includes(recvId)) {
    readList.push(recvId);
  }

  msg.readList = Array.isArray(msg.readList) ? readList : readList.join(',');
};

/** 规范化单个已读人条目为 { accountId, accountName }，兼容对象/纯 id 两种形态 */
const normalizeReaderEntry = (item) => {
  if (item && typeof item === 'object') {
    const id = String(
      item.accountId ?? item.id ?? item.userId ?? item.readAccountId ?? ''
    ).trim();
    const name = String(
      item.accountName ?? item.name ?? item.nickname ?? item.userName ?? item.readAccountName ?? ''
    ).trim();
    return { accountId: id, accountName: name };
  }
  return { accountId: String(item ?? '').trim(), accountName: '' };
};

/**
 * 记录“对方已读”（READ_MSG）：维护 msg.readAccounts 明细（去重）与 readCount，
 * 并同步 readList 保证原有已读判断逻辑（isMessageRead 等）一致生效，同时落库 IndexedDB。
 */
/** 群聊已读列表需排除：当前客服账号；单聊模式排除对方虚拟 recvId/user1Id */
const isExcludedReadAccount = (accountId) => {
  const aid = String(accountId ?? '').trim();
  if (!aid) return true;
  if (aid === String(currentUserId.value ?? '')) return true;
  const currentAccountId = String(userInfo.value?.accountId || userInfo.value?.id || '').trim();
  if (currentAccountId && aid === currentAccountId) return true;
  if (isGroupChatActive.value) {
    return false;
  }
  const session = activeSession.value;
  if (!session) return false;
  const recvId = String(session.recvId ?? session.user1Id ?? '').trim();
  return Boolean(recvId && aid === recvId);
};

const splitServiceIds = (raw) => {
  if (raw == null || raw === '') return [];
  if (Array.isArray(raw)) return raw.map((id) => String(id).trim()).filter(Boolean);
  return String(raw).split(/[,，\s]+/).map((id) => id.trim()).filter(Boolean);
};

/** 群聊中应回执已读的成员（multipartServiceId 去掉当前账号与群虚拟账号） */
const getGroupExpectedReaderIds = () => {
  if (!isGroupChatActive.value) return [];
  const currentIds = new Set([
    String(currentUserId.value ?? ''),
    String(userInfo.accountId ?? ''),
    String(userInfo.id ?? ''),
  ].filter(Boolean));
  return splitServiceIds(activeSession.value?.multipartServiceId)
    .filter((id) => !currentIds.has(id) && !isExcludedReadAccount(id));
};

/** 是否群聊全员已读（已读人覆盖全部应读成员） */
const isAllGroupMembersRead = (readAccounts = []) => {
  const expectedIds = getGroupExpectedReaderIds();
  if (!expectedIds.length) return false;
  const readIdSet = new Set(
    (readAccounts || []).map((r) => String(r?.accountId ?? '')).filter(Boolean)
  );
  return expectedIds.every((id) => readIdSet.has(String(id)));
};

const appendMessageReader = (msg, accountId, accountName) => {
  if (!msg) return;
  const aid = String(accountId ?? '').trim();
  if (!aid || isExcludedReadAccount(aid)) return;
  const name = String(accountName ?? '').trim();

  // 优先从 readList / readAccounts / readUserIds 补齐历史已读 id，保证 readAccounts 覆盖全部已读人
  if (!Array.isArray(msg.readAccounts) || !msg.readAccounts.length) {
    const rawList = msg.readList || msg.readUserIds || msg.reads || [];
    const listIds = normalizeReadList(rawList);
    const objectEntries = (Array.isArray(rawList) ? rawList : []).filter(
      (item) => item && typeof item === 'object'
    );
    const knownNames = new Map(
      objectEntries.map((item) => {
        const entry = normalizeReaderEntry(item);
        return [entry.accountId, entry.accountName];
      }).filter(([id]) => id)
    );
    msg.readAccounts = listIds
      .filter((id) => id && !isExcludedReadAccount(id))
      .map((id) => ({ accountId: id, accountName: knownNames.get(id) || senderNameMap.value?.[id] || '' }));
  }

  const existing = msg.readAccounts.find((r) => String(r?.accountId ?? '') === aid);
  if (existing) {
    if (name) existing.accountName = name;
  } else {
    msg.readAccounts.push({ accountId: aid, accountName: name });
  }
  msg.readAccounts = msg.readAccounts
    .filter((r) => !isExcludedReadAccount(r?.accountId))
    .map((r) => ({
      ...r,
      accountName: r.accountName || senderNameMap.value?.[r.accountId] || '',
    }));
  msg.readCount = msg.readAccounts.length;

  // 同步 readList，保留 readAccountName 便于缓存恢复与展示兜底
  msg.readList = msg.readAccounts.map((r) => ({
    readAccountId: r.accountId,
    readAccountName: r.accountName || '',
  }));

  // 触发响应式重算
  msg.readAccounts = [...msg.readAccounts];

  const sid = activeSession.value?.id != null ? String(activeSession.value.id) : '';
  if (sid) idbUpsertMessage(sid, msg);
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
  console.log('ids',ids);
  console.log('sserviceIdArr', serviceIdArr);
  
  console.log('matchedIds',matchedIds);
  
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

const mergeReadReceiptFromCache = (cached, server) => {
  const toAccounts = (list) =>
    (Array.isArray(list) ? list : [])
      .map(normalizeReaderEntry)
      .filter((r) => r.accountId && !isExcludedReadAccount(r.accountId));

  const cachedAccounts = toAccounts(cached?.readAccounts);
  const serverAccounts = toAccounts(server?.readAccounts);
  const cachedHasNames = cachedAccounts.some((r) => r.accountName);
  const serverHasNames = serverAccounts.some((r) => r.accountName);

  let accounts = [];
  if (cachedAccounts.length && cachedHasNames) accounts = cachedAccounts;
  else if (serverAccounts.length && serverHasNames) accounts = serverAccounts;
  else if (cachedAccounts.length) accounts = cachedAccounts;
  else if (serverAccounts.length) accounts = serverAccounts;
  else {
    const listIds = [
      ...new Set([
        ...normalizeReadList(cached?.readList),
        ...normalizeReadList(server?.readList),
      ]),
    ].filter((id) => id && !isExcludedReadAccount(id));
    const nameMap = buildReadNameMapFromList(cached?.readList, server?.readList);
    accounts = listIds.map((id) => ({
      accountId: id,
      accountName: nameMap.get(id) || '',
    }));
  }

  if (!accounts.length) {
    return {
      readList: cached?.readList ?? server?.readList ?? null,
      readAccounts: null,
      readCount: 0,
    };
  }

  return {
    readAccounts: accounts,
    readCount: accounts.length,
    readList: accounts.map((r) => ({
      readAccountId: r.accountId,
      readAccountName: r.accountName || '',
    })),
  };
};

const buildReadNameMapFromList = (...readLists) => {
  const nameMap = new Map();
  readLists.forEach((readList) => {
    if (!Array.isArray(readList)) return;
    readList.forEach((item) => {
      if (!item || typeof item !== 'object') return;
      const entry = normalizeReaderEntry(item);
      if (entry.accountId && entry.accountName) nameMap.set(entry.accountId, entry.accountName);
    });
  });
  return nameMap;
};

const hydrateReadAccountNames = async (list) => {
  if (!isGroupChatActive.value || !Array.isArray(list) || !list.length) return;

  const missingIds = new Set();
  list.forEach((msg) => {
    if (!isSelf(msg)) return;
    const accounts = Array.isArray(msg.readAccounts) ? msg.readAccounts : [];
    if (accounts.length) {
      accounts.forEach((r) => {
        const id = String(r?.accountId ?? '').trim();
        if (id && !String(r?.accountName ?? '').trim() && !senderNameMap.value[id]) {
          missingIds.add(id);
        }
      });
      return;
    }
    normalizeReadList(msg.readList).forEach((id) => {
      if (id && !isExcludedReadAccount(id) && !senderNameMap.value[id]) {
        missingIds.add(id);
      }
    });
  });
  if (!missingIds.size) return;

  try {
    const res = await getAccountProfilesByIds([...missingIds]);
    const profiles = Array.isArray(res.data) ? res.data : (res.data?.records || []);
    const nextMap = { ...senderNameMap.value };
    profiles.forEach((p) => {
      const id = String(p.accountId ?? p.id ?? '');
      const name = pickProfileName(p);
      if (id && name) nextMap[id] = name;
    });
    senderNameMap.value = nextMap;

    list.forEach((msg) => {
      if (!isSelf(msg)) return;
      let updated = false;
      if (Array.isArray(msg.readAccounts) && msg.readAccounts.length) {
        msg.readAccounts.forEach((r) => {
          const id = String(r?.accountId ?? '');
          if (id && !String(r?.accountName ?? '').trim() && nextMap[id]) {
            r.accountName = nextMap[id];
            updated = true;
          }
        });
      } else {
        const ids = normalizeReadList(msg.readList).filter((id) => !isExcludedReadAccount(id));
        if (ids.length) {
          msg.readAccounts = ids.map((id) => ({
            accountId: id,
            accountName: nextMap[id] || '',
          }));
          msg.readCount = msg.readAccounts.length;
          updated = true;
        }
      }
      if (updated && Array.isArray(msg.readAccounts) && msg.readAccounts.length) {
        msg.readList = msg.readAccounts.map((r) => ({
          readAccountId: r.accountId,
          readAccountName: r.accountName || '',
        }));
      }
    });
  } catch (e) {
    console.warn('查询已读人资料失败', e);
  }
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
  sendPending: r.sendPending || false,
  fileName: r.fileName || r.name || '',
  // 已读回执状态（与 normalizeMessageForCache 对应）
  readList: r.readList ?? null,
  readAccounts: r.readAccounts || null,
  readCount: r.readCount ?? 0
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
    const rawRows = await new Promise((resolve, reject) => {
      const tx = db.transaction(['messages'], 'readonly');
      const store = tx.objectStore('messages');
      const index = store.index('bySessionTime');
      const range = window.IDBKeyRange.bound([sid, 0], [sid, Number.MAX_SAFE_INTEGER]);
      const rows = [];
      const req = index.openCursor(range, 'prev');
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (!cursor || rows.length >= IDB_SESSION_MESSAGE_LIMIT) {
          resolve(rows.reverse());
          return;
        }
        rows.push(cursor.value);
        cursor.continue();
      };
      req.onerror = () => reject(req.error || new Error('cursor failed'));
      tx.oncomplete = () => db.close();
    });
    const rows = await Promise.all(rawRows.map(decryptMessageCacheRow));
    return rows.map(mapCachedMessageRow);
  } catch (e) {
    return [];
  }
};

const idbUpsertMessage = async (sessionId, msg) => {
  const sid = normalizeSessionId(sessionId);
  if (!sid) return;
  try {
    const row = await normalizeMessageForCacheEncrypted(sid, msg);
    const db = await openMsgDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['messages'], 'readwrite');
      const store = tx.objectStore('messages');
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
    const rows = await Promise.all(limitedMessages.map(m => normalizeMessageForCacheEncrypted(sid, m)));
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
          rows.forEach(row => store.put(row));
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
  normalPreviewSourceText.value = '';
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

  if (fyType === Chat365FyType.NORMAL_PREVIEW || fyType === Chat365FyType.AI_PREVIEW) {
    aiPolishVisible.value = false;
    translatingInput.value = true;
    try {
      const translated = fyType === Chat365FyType.AI_PREVIEW
        ? await invokeAiTranslateSimple({
          sessionKey,
          content,
          history: buildTalknowHistory(3),
        })
        : await invokeNormalTranslate({
          sessionKey,
          content,
          fyType,
        });
      normalPreviewText.value = translated;
      normalPreviewSourceText.value = content;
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
  normalPreviewSourceText.value = '';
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

const loadSessions = async (params = {}) => {
  if (!getToken()) return; // 账号已退出，不发起请求
  const loadSeq = ++sessionListLoadSeq;
  loading.value = true;
  try {
    const res = await getLatestSessionList(params);
    if (loadSeq !== sessionListLoadSeq) return;
    const nextSessions = await Promise.all((res.data || []).map(normalizeLatestSession));
    if (loadSeq !== sessionListLoadSeq) return;
    // 群聊会话：记录 会话ID -> 群标识，用于将 WS 消息定位到具体群聊
    if (Number(params.fromType) === GROUP_CHAT_TYPE && params.fromId != null) {
      const groupKey = String(params.fromId);
      nextSessions.forEach((session) => {
        if (session?.id != null) groupSessionKeyBySessionId.set(String(session.id), groupKey);
      });
    }
    const pluginKey = params.fromId || activePluginId.value || fromId.value || 'default';
    await enableUploadForNewSessions(pluginKey, nextSessions);
    if (loadSeq !== sessionListLoadSeq) return;
    sessions.value = nextSessions;
    syncActivePluginUnreadCount();
    return sessions.value;
  } finally {
    if (loadSeq === sessionListLoadSeq) {
      loading.value = false;
    }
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
    const currentPlugin = nextPlugins.find((item) => String(item.id) === String(activePluginId.value));
    // 刷新插件列表时保留当前选中项，避免被重置成列表第一项（其 fromType 可能是群聊）
    const initialPlugin = currentPlugin || nextPlugins[0];
    if (!activePluginId.value || !currentPlugin) {
      activePluginId.value = initialPlugin.id;
      const query = resolveSessionListParams(initialPlugin);
      fromType.value = query.fromType;
      fromId.value = query.fromId;
      if (reset) movePluginToFront(initialPlugin.id);
    } else {
      const query = resolveSessionListParams(initialPlugin);
      fromType.value = query.fromType;
      fromId.value = query.fromId;
    }
    return initialPlugin;
  } catch (e) {
    console.error('获取插件列表失败:', e);
    return null;
  } finally {
    pluginPagination.loading = false;
  }
};
const normalizeGroupLatestMessage = (item = {}) => {
  const candidates = [
    item.lastContent,
    item.lastMessageContent,
    item.lastMsgContent,
    item.last_message_content,
    item.latestContent,
    item.latestMessage,
    item.latestMsg,
    item.lastMsg,
    item.lastMessage,
    item.last_message,
    item.lastChatMessage,
    item.newMessage,
    item.messageContent,
    item.preview,
    item.summary,
    item.content,
    item.message,
    item.msg,
  ];
  for (const candidate of candidates) {
    if (candidate == null) continue;
    if (typeof candidate === 'object') {
      const text = String(
        candidate.content ??
        candidate.text ??
        candidate.message ??
        candidate.body ??
        candidate.msg ??
        candidate.messageContent ??
        ''
      ).trim();
      if (text) return text;
      continue;
    }
    const text = String(candidate).trim();
    if (text.startsWith('{') && text.endsWith('}')) {
      try {
        const parsed = JSON.parse(text);
        const parsedText = normalizeGroupLatestMessage(parsed);
        if (parsedText) return parsedText;
      } catch (_) {}
    }
    if (text) return text;
  }
  return '';
};

const getGroupLatestMessageType = (item = {}) => {
  const nested = item.lastMessage && typeof item.lastMessage === 'object' ? item.lastMessage : {};
  return item.lastMessageType ??
    item.messageType ??
    item.msgType ??
    item.last_msg_type ??
    item.latestMessageType ??
    nested.messageType ??
    nested.msgType;
};

const formatGroupLatestMessage = (content, type) => {
  const messageType = String(type ?? '');
  if (messageType === '1') return '[图片]';
  if (messageType === '2') return '[语音]';
  if (messageType === '4') return '[视频]';
  if (messageType === '6') return '[文件]';
  return String(content || '').trim();
};

const getGroupChatItemKey = (item = {}) => String(
  item.groupId ?? item.group_id ?? item.chatGroupId ?? item.id ?? ''
).trim();

const mergeGroupChatItemWithLocalLatest = (item, oldMap) => {
  const key = getGroupChatItemKey(item);
  const oldItem = oldMap.get(key);
  const oldLatest = normalizeGroupLatestMessage(oldItem);
  const oldType = getGroupLatestMessageType(oldItem);
  if (normalizeGroupLatestMessage(item) || !oldLatest) return item;
  return {
    ...item,
    latestMessage: formatGroupLatestMessage(oldLatest, oldType),
    lastContent: formatGroupLatestMessage(oldLatest, oldType),
    lastMessageContent: formatGroupLatestMessage(oldLatest, oldType),
    lastMessageType: item.lastMessageType ?? item.messageType ?? item.msgType ?? oldType,
  };
};

const normalizeGroupChatItem = (item = {}) => {
  const id = item.id ?? item.groupId ?? item.group_id ?? item.chatGroupId;
  const groupId = item.groupId ?? item.group_id ?? item.chatGroupId ?? item.id;
  const configInfo = item.configInfo || {
    merchantLogo: item.avatar || item.avatarUrl || item.logo || item.headImg || item.groupAvatar,
  };
  const latestMessageType = getGroupLatestMessageType(item);
  const latestMessage = formatGroupLatestMessage(normalizeGroupLatestMessage(item), latestMessageType);
  return {
    ...item,
    id,
    groupId,
    fromType: item.fromType ?? item.from_type ?? GROUP_CHAT_TYPE,
    unreadCount: Number(item.unread ?? item.unreadCount ?? item.unread_count ?? 0),
    latestMessage,
    lastContent: latestMessage,
    lastMessageContent: latestMessage,
    lastMessageType: latestMessageType,
    configName: item.configName || item.groupName || item.name || item.title,
    name: item.groupName || item.name || item.title || item.configName,
    platform: item.platform || item.typeName || item.source || 'Group Chat',
    configInfo,
  };
};

const getResponseList = (res) => {
  const data = res?.data ?? res;
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.records)) return data.records;
  if (Array.isArray(data?.list)) return data.list;
  if (Array.isArray(data?.rows)) return data.rows;
  return [];
};

const loadGroupChatList = async ({ selectFirst = false } = {}) => {
  if (!getToken()) return [];
  groupChatLoading.value = true;
  try {
    const res = await getGroupChatList();
    const oldMap = new Map(groupChatList.value.map((item) => [getGroupChatItemKey(item), item]));
    const list = getResponseList(res)
      .map(normalizeGroupChatItem)
      .map((item) => mergeGroupChatItemWithLocalLatest(item, oldMap))
      .filter((item) => item.id != null);
    groupChatList.value = list;
    if (!list.length) {
      activePluginId.value = null;
      fromType.value = '';
      fromId.value = '';
      sessions.value = [];
      clearActiveConversation();
      return list;
    }
    if (selectFirst) {
      const selected = list.find((item) => String(item.id) === String(activePluginId.value)) || list[0];
      await handleSelectPlugin(selected);
    }
    return list;
  } catch (e) {
    console.error('获取群聊列表失败:', e);
    return [];
  } finally {
    groupChatLoading.value = false;
  }
};

// ========== 群聊消息已读/未读与列表更新 ==========
/** 从 WS 报文中提取群标识（兼容最外层与内层 data 对象） */
const getMessageGroupKey = (msgData) => {
  const data = msgData?.data && typeof msgData.data === 'object' ? msgData.data : {};
  return String(
    msgData?.groupId ??
    msgData?.group_id ??
    msgData?.chatGroupId ??
    data?.groupId ??
    data?.group_id ??
    data?.chatGroupId ??
    ''
  ).trim();
};

const findGroupChatItem = (groupKey) =>
  groupChatList.value.find((item) =>
    String(item.id) === groupKey || String(item.groupId) === groupKey
  ) || null;

/** 未选中群聊收到新消息：本地立即更新最后一条消息并置顶，未读红点 +1（自己发的消息不计未读） */
const patchGroupByNewMessage = (groupKey, realMsg, selfMessage) => {
  const target = findGroupChatItem(groupKey);
  if (!target) return false;
  const latestMessage = formatGroupLatestMessage(normalizeGroupLatestMessage(realMsg), realMsg.messageType);
  const next = {
    ...target,
    latestMessage,
    lastContent: latestMessage,
    lastMessageContent: latestMessage,
    lastMessageType: realMsg.messageType,
    lastTime: realMsg.createTime,
  };
  if (!selfMessage) {
    const nextUnread = Number(target.unreadCount ?? target.unread ?? 0) + 1;
    next.unreadCount = nextUnread;
    next.unread = nextUnread;
  }
  groupChatList.value = [
    next,
    ...groupChatList.value.filter((item) => item !== target),
  ];
  return true;
};

/**
 * 选中群聊收到新消息：立即调用已读接口 /app/im/chat/read/${sessionId}
 * → 刷新 /app/chat/group/myList 同步权威未读数 → 兜底清空该群未读红点。
 */
const handleActiveGroupMessageRead = async (sessionId, selfMessage, groupKey) => {
  const sid = String(sessionId || '');
  try {
    if (sid && !selfMessage) {
      await readSession(sid);
    }
  } catch (error) {
    console.warn('[imService] 群聊已读接口调用失败:', error);
  }
  await loadGroupChatList();
  const target = findGroupChatItem(groupKey);
  if (target) {
    target.unreadCount = 0;
    target.unread = 0;
  }
};
/**
 * 根据群聊 groupId 请求 /app/chat/group/${groupId} 获取群成员详情，
 * 将成员的 id -> 成员真实姓名注入 senderNameMap 字典
 */
const loadGroupMemberProfiles = async (groupId) => {
  if (!groupId) return;
  try {
    const res = await getGroupChatDetail(groupId);
    const detail = res?.data || res || {};
    const members = detail.members || detail.memberList || detail.groupMembers || detail.groupMemberList ||
      detail.users || detail.userList || detail.groupUserList || [];
    if (Array.isArray(members) && members.length) {
      const nextMap = { ...senderNameMap.value };
      members.forEach((m) => {
        const id = String(m.id ?? m.userId ?? m.memberId ?? m.accountId ?? '').trim();
        const name = String(m.nickName || m.nickname || m.userName || m.accountName || m.name || m.account || m.phone || '').trim();
        if (id && name) {
          nextMap[id] = name;
        }
      });
      senderNameMap.value = nextMap;
    }
  } catch (error) {
    console.warn('[imService] 获取群成员详情补齐姓名失败:', error);
  }
};

const handleSelectPlugin = async (item) => {
  const sourceList = isGroupChatActive.value ? groupChatList.value : plugins.value;
  const canonical = (sourceList || []).find((entry) => String(entry.id) === String(item?.id)) || item;
  if (!canonical) return;
  activePluginId.value = canonical.id;
  const query = resolveSessionListParams(canonical);
  fromType.value = query.fromType;
  fromId.value = query.fromId;
  if (isGroupChatActive.value) {
    void loadGroupMemberProfiles(canonical.groupId || canonical.id);
  }
  const nextSessions = await loadSessions(query);
  if (nextSessions && nextSessions.length > 0) {
    await handleSelectSession(nextSessions[0]);
    // 群聊：点击后调用已读接口消灭红点。
    // 无需强制刷新 myList —— 已读接口成功后服务器未读数已归零，本地乐观 +1 的未读数直接清零即可，
    // 下次刷新（切 Tab / 手动刷新）时与服务器保持一致。
    if (isGroupChatActive.value) {
      const groupKey = String(canonical.groupId || canonical.id || '');
      const target = findGroupChatItem(groupKey);
      if (target && Number(target.unreadCount ?? target.unread ?? 0) > 0) {
        const session = nextSessions[0];
        // handleSelectSession 中 session.user2Unread > 0 时已触发过已读接口，避免重复调用
        if (Number(session?.user2Unread || 0) <= 0 && session?.id != null) {
          try {
            await readSession(session.id);
          } catch (error) {
            console.warn('[imService] 点击群聊后调用已读接口失败:', error);
          }
        }
        target.unreadCount = 0;
        target.unread = 0;
      }
    }
    return;
  }
  sessions.value = [];
  clearActiveConversation();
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
  if (el) el.scrollTop = el.scrollHeight;
};

const clearActiveConversation = () => {
  sessionSelectSeq += 1;
  clearTypingPreview();
  activeSession.value = null;
  visitorServiceStatus.value = 'unknown';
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
  visitorServiceStatus.value = getCachedVisitorServiceStatus(session.user1Id);
  messages.value = [];
  senderNameMap.value = {};
  if (isGroupChatActive.value) {
    const groupId = activeGroupId.value || activePluginId.value || session?.groupId || session?.fromId;
    if (groupId) void loadGroupMemberProfiles(groupId);
  }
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
    await hydrateReadAccountNames(messages.value);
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
  await hydrateReadAccountNames(messages.value);
  syncSessionFailedState(session.id, messages.value);
  await idbReplaceSessionMessages(session && session.id, messages.value);
  nextTick(scrollToBottom);
  if (session.user2Unread > 0) {
    const readCount = Number(session.user2Unread || 0);
    await readSession(session.id).catch(() => {});
    session.user2Unread = 0;
    adjustPluginUnreadCount(activePluginId.value, -readCount);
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

const getImageTranslateKey = (msg) => String(
  msg?.id ||
  msg?.messageId ||
  msg?.contextId ||
  msg?.tempId ||
  `${msg?.createTime || ''}:${msg?.content || ''}`
);

const getImageTranslationState = (msg) => {
  const key = getImageTranslateKey(msg);
  return imageTranslationMap.value[key] || { status: 'idle', text: '', msg: '' };
};

const setImageTranslationState = (msg, state) => {
  const key = getImageTranslateKey(msg);
  imageTranslationMap.value = {
    ...imageTranslationMap.value,
    [key]: {
      ...getImageTranslationState(msg),
      ...state,
    },
  };
};

const getImageTranslateConfigSnapshot = () => {
  const config = translateConfigNew.value || {};
  return {
    receiveSettings: { ...(config.receiveSettings || {}) },
    sendSettings: { ...(config.sendSettings || {}) },
    uiState: { ...(config.uiState || {}) },
  };
};

const handleTranslateImageMessage = async (msg) => {
  if (!msg || String(msg.messageType) !== '1') return;
  const imageUrl = String(msg.content || '').trim();
  if (!imageUrl) {
    ElMessage.warning('图片地址为空');
    return;
  }
  const currentState = getImageTranslationState(msg);
  if (currentState.status === 'loading') return;

  try {
    const account = await fetchTalknowAccountInfoForFeature();
    if (account && Number(account.imageTranslated) === 0) {
      ElMessage.warning('无图片翻译权限，请联系管理员开启');
      return;
    }
  } catch (error) {
    console.warn('[imService] check image translate permission failed:', error);
  }

  setImageTranslationState(msg, { status: 'loading', text: '', msg: '' });
  try {
    const translatedText = await translateTalknowImageMessage({
      imageUrl,
      messageId: getImageTranslateKey(msg),
      sessionKey: currentTranslateSessionKey.value,
      translateConfigNew: getImageTranslateConfigSnapshot(),
    });
    if (!translatedText) throw new Error('图片翻译无返回');
    setImageTranslationState(msg, { status: 'success', text: translatedText, msg: '' });
  } catch (error) {
    const message = error?.message || '图片翻译失败';
    console.error('[imService] image translate failed:', error);
    setImageTranslationState(msg, { status: 'error', text: '', msg: message });
    ElMessage.error(message);
  }
};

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

const getTypingSessionId = (sessionId = '') => String(sessionId || typingPreview.sessionId || '').trim();

const restoreTypingSessionSnapshot = (sessionId = '') => {
  const sid = getTypingSessionId(sessionId);
  if (!sid) return;
  const snapshot = typingSessionSnapshotById.get(sid);
  if (!snapshot) return;
  const target = sessions.value.find(s => String(s.id) === sid);
  if (target && String(target.lastContent || '') === String(snapshot.previewContent || '')) {
    target.lastContent = snapshot.lastContent;
    target.lastMessageType = snapshot.lastMessageType;
    target.lastTime = snapshot.lastTime;
  }
  typingSessionSnapshotById.delete(sid);
};

const applyTypingSessionPreview = (sessionId, content) => {
  const sid = getTypingSessionId(sessionId);
  if (!sid) return;
  const target = sessions.value.find(s => String(s.id) === sid);
  if (!target) return;
  if (!typingSessionSnapshotById.has(sid)) {
    typingSessionSnapshotById.set(sid, {
      lastContent: target.lastContent,
      lastMessageType: target.lastMessageType,
      lastTime: target.lastTime,
      previewContent: content,
    });
  } else {
    typingSessionSnapshotById.get(sid).previewContent = content;
  }
  target.lastContent = content;
  target.lastMessageType = 0;
  target.lastTime = new Date().toISOString();
};

const discardTypingSessionSnapshot = (sessionId = '') => {
  const sid = getTypingSessionId(sessionId);
  if (!sid) return;
  typingSessionSnapshotById.delete(sid);
};

const clearTypingPreview = (sessionId = '') => {
  if (sessionId && typingPreview.sessionId && String(sessionId) !== String(typingPreview.sessionId)) return;
  const sid = getTypingSessionId(sessionId);
  restoreTypingSessionSnapshot(sid);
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
  applyTypingSessionPreview(typingPreview.sessionId, content);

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
  const decrypted = await Promise.all(list.map(async (item) => (await decryptMessageForRender(item)) || item));
  const decorated = await Promise.all(decrypted.map(item => decorateIncomingMessage(item)));
  await resolveSenderNames(decorated);
  return decorated;
};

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

const sendMsg = async (content, type = '0', options = {}) => {
  if (!content || !activeSession.value) return;

  if (type === '0' && getSendBlockChinese() && hasChinese(content)) {
    ElMessage.warning('禁止发送中文，请到翻译设置调整');
    return;
  }
  const uuid = generateUUID();
  const contextId = `${activeSession.value.id}-${uuid}`;
  const canSendByWs = ws.value && ws.value.readyState === WebSocket.OPEN;

  const temp = {
    tempId: Date.now(),
    content: options.originalContent || content,
    translatedContent: options.translatedContent || '',
    messageType: type,
    sendId: currentUserId.value,
    createTime: new Date().toLocaleString().replace(/\//g, '-'),
    contextId,
    fileName: options.fileName || '',
    sendFailed: !canSendByWs,
    sendPending: !!canSendByWs
  };

  messages.value.push(temp);
  applyRenderedMessageLimit();
  idbUpsertMessage(activeSession.value.id, temp);
  syncSessionFailedState(activeSession.value.id, messages.value);
  updateSidebarLastMsg(content, type);
  messageText.value = '';
  resetPendingTranslation();
  nextTick(scrollToBottom);

  if (!canSendByWs) return;

  const payload = {
    content,
    messageType: String(type),
    privateSessionId: activeSession.value.id,
    contextId,
    ...(options.fileName ? { fileName: options.fileName } : {}),
  };

  try {
    pendingSentContextIds.push(contextId);
    await sendWsPayload(payload);
    startSendPendingTimer(contextId, activeSession.value.id);
  } catch (e) {
    console.error('send message failed', e);
    removePendingSentContext(contextId);
    clearSendPendingState(contextId);
    temp.sendFailed = true;
    temp.sendPending = false;
    await idbUpsertMessage(activeSession.value.id, temp);
    syncSessionFailedState(activeSession.value.id, messages.value);
  }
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
      await sendWsPayload(payload);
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

const handleUploadSuccess = (res, type, options = {}) => {
  if (type === '1') uploadingImage.value = false;
  if (res.code === 200) {
    const url = res.data?.cdnUrl || res.data;
    sendMsg(url, type, options);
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
// 拦截服务端错误响应（如插件不可用），禁止进入聊天流，改为 Toast 提示
  if (isPluginUnavailablePayload(msgData)) {
    const activeSidForError = activeSession.value ? String(activeSession.value.id) : null;
    if (activeSidForError) {
      const restoredText = await removePluginUnavailableSentMessages(activeSidForError);
      if (restoredText) {
        messageText.value = restoredText;
      }
    }
    ElMessageBox.alert(`${PLUGIN_UNAVAILABLE_TOAST_MESSAGE} ${msgData.msg},会话暂无法显示` , '提示', {
      type: 'warning',
      confirmButtonText: '我知道了',
      showClose: false,
      closeOnClickModal: false,
      closeOnPressEscape: false
    }).then(() => {
      handleRefresh();
    }).catch(() => {});
    return;
    /*
    
    if (activeSidForError) {
      let restoredText = '';
      
      // 1. 找出当前处于 pending 发送状态的消息原文并准备恢复
      const pendingMessages = messages.value.filter(m => m.sendPending && !m.sendFailed);
      const pendingMsg = pendingMessages[pendingMessages.length - 1];
      if (pendingMsg) {
        restoredText = String(pendingMsg.content || pendingMsg.originalContent || '');
      }

      // 2. 彻底从渲染的聊天流中将该发送中的临时消息过滤掉（彻底不进入/不留在聊天流）
      messages.value = messages.value.filter(m => !m.sendPending);

      // 3. 恢复输入框内的文字，保留用户刚才发送的内容
      if (restoredText) {
        messageText.value = restoredText;
      }
      
      // 4. 同步更新本地缓存 IndexedDB，把发送中的废弃消息清除
      await idbReplaceSessionMessages(activeSidForError, messages.value);
      syncSessionFailedState(activeSidForError, messages.value);
      
      // 5. 清理对应的超时定时器与 FIFO 队列，防止后续匹配错乱
      pendingMessages.forEach((msg) => {
        if (!msg?.contextId) return;
        removePendingSentContext(msg.contextId);
        clearSendPendingState(msg.contextId);
      });
    }
    
    // 6. 瞬间弹出带有警告图标的轻提示（Toast），不进入聊天流
    ElMessage({
      message: PLUGIN_UNAVAILABLE_TOAST_MESSAGE,
      type: 'warning',
      duration: 2000 // 提示持续时间
    });
    return;
    */
  }

  const activeSid = activeSession.value ? String(activeSession.value.id) : null;
  const action = getMessageAction(msgData);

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

    case 'READ_CLEAR': {
      // 客服已读 / 对方已读会话
      const readData = (msgData.data && typeof msgData.data === 'object') ? msgData.data : {};
      const targetSid = incomingSid || readId || String(readData?.sessionId || readData?.messageSessionId || '');
      if (activeSid && (!targetSid || targetSid === activeSid)) {
        const readAccountId = String(
          readData?.readAccountId ?? readData?.accountId ?? readData?.userId ?? readData?.sendId ?? readData?.fromId ??
          msgData?.readAccountId ?? msgData?.accountId ?? msgData?.userId ?? ''
        ).trim();
        const readAccountName = String(
          readData?.readAccountName ?? readData?.accountName ?? readData?.nickname ?? readData?.name ??
          msgData?.readAccountName ?? msgData?.accountName ?? ''
        ).trim();

        messages.value.forEach(m => {
          if (isSelf(m)) {
            if (isGroupChatActive.value) {
              if (readAccountId) {
                appendMessageReader(m, readAccountId, readAccountName);
              }
            } else {
              markMessageRead(m);
            }
          }
        });
      }
      break;
    }

    case 'READ_MSG': {
      // 对方已读回执：{ sessionId, readAccountId, readAccountName, readMsgId }
      // readMsgId 对应已发送消息的 id/messageId/contextId；逐条事件累计出“谁已读”明细
      const readData = (msgData.data && typeof msgData.data === 'object') ? msgData.data : msgData;
      const readMsgId = String(readData?.readMsgId ?? readData?.msgId ?? readData?.id ?? readData?.messageId ?? msgData?.readMsgId ?? '').trim();
      const readAccountId = String(
        readData?.readAccountId ?? readData?.accountId ?? readData?.userId ?? readData?.sendId ?? readData?.fromId ??
        msgData?.readAccountId ?? msgData?.accountId ?? msgData?.userId ?? ''
      ).trim();
      const readAccountName = String(
        readData?.readAccountName ?? readData?.accountName ?? readData?.nickname ?? readData?.name ??
        msgData?.readAccountName ?? msgData?.accountName ?? ''
      ).trim();
      if (!readAccountId) break;

      if (readAccountName) {
        senderNameMap.value = { ...senderNameMap.value, [readAccountId]: readAccountName };
      }
      if (readMsgId) {
        const targetMsg = messages.value.find((m) => {
          const candidates = [m?.id, m?.messageId, m?.contextId]
            .map((v) => (v === null || v === undefined ? '' : String(v)));
          return candidates.includes(readMsgId);
        });
        if (targetMsg && isSelf(targetMsg)) {
          appendMessageReader(targetMsg, readAccountId, readAccountName);
        }
      } else {
        // 若缺少特定消息 ID，但有已读人员，代表对当前会话中自己发送的消息全量标记已读
        messages.value.forEach((m) => {
          if (isSelf(m)) {
            appendMessageReader(m, readAccountId, readAccountName);
          }
        });
      }
      break;
    }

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
      updateActiveVisitorServiceStatus(msgData);
      await loadSessions(resolveSessionListParams());
      break;

    case 'VISITOR_OFFLINE':
      updateActiveVisitorServiceStatus(msgData);
      break;

    case 'SESSION_TAKEN':
      // 进线 与 客服接线（重新加载会话列表）
      await loadSessions(resolveSessionListParams());
      break;
    
    case 'SESSION_SYNC': {  //同步消息会话
      const realMsg = (msgData.data && typeof msgData.data === 'object') ? msgData.data : msgData;
      const selfMessage = isSelf(realMsg);
      const sessionUpdated = moveSessionToFrontWithPatch(incomingSid, {
        lastContent: realMsg.content,
        lastTime: realMsg.createTime,
        lastMessageType: realMsg.messageType
      });
      if (!sessionUpdated) {
        await loadSessions(resolveSessionListParams());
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

      const incomingPluginId = getMessagePluginId(msgData);
      const currentPluginMessage = isCurrentPluginMessage(incomingPluginId);

      // ── 群聊消息处理：定位所属群聊（报文 groupId 优先，其次按已加载的群会话 ID 映射） ──
      const groupKey = getMessageGroupKey(msgData) ||
        (incomingSid ? (groupSessionKeyBySessionId.get(incomingSid) || '') : '');
      const isActiveGroupSessionMessage = isGroupChatActive.value &&
        !!activeSid && incomingSid === activeSid;
      if (groupKey && !isActiveGroupSessionMessage) {
        // 未选中群聊收到新消息：本地立即更新最后一条消息并置顶，未读红点 +1
        if (!patchGroupByNewMessage(groupKey, realMsg, selfMessage)) {
          // 本地列表没有该群（例如列表尚未加载）：刷新群聊列表兜底
          await loadGroupChatList();
        }
        break;
      }
      if (isActiveGroupSessionMessage) {
        // 选中当前群聊会话收到消息：立即触发已读接口 → 刷新 myList → 清空该群未读红点
        clearReadSessionTimer(incomingSid);
        void handleActiveGroupMessageRead(
          incomingSid,
          selfMessage,
          groupKey || activeGroupId.value || activePluginId.value
        );
      }

      const sessionPatch = {
        lastContent: realMsg.content,
        lastTime: realMsg.createTime,
        lastMessageType: realMsg.messageType
      };
      const shouldAddUnread = !selfMessage && incomingSid !== activeSid;
      if (shouldAddUnread && currentPluginMessage) {
        const currentSession = sessions.value.find(s => String(s.id) === incomingSid);
        sessionPatch.user2Unread = Number(currentSession?.user2Unread || 0) + 1;
      }
      const sessionUpdated = currentPluginMessage
        ? moveSessionToFrontWithPatch(incomingSid, sessionPatch, incomingPluginId || activePluginId.value)
        : false;
      if (!currentPluginMessage && shouldAddUnread) {
        adjustPluginUnreadCount(incomingPluginId, 1);
      }
      if (currentPluginMessage && !sessionUpdated) {
        await loadSessions(resolveSessionListParams());
      }

      if (currentPluginMessage && activeSid && incomingSid === activeSid) {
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
            const localPendingMsg = messages.value[reIdx];
            const decryptedMsg = await decryptMessageForRender({ ...realMsg, contextId: realMsg.contextId || pendingCtx });
            const renderMsg = hasRenderableMessageText(decryptedMsg) ? decryptedMsg : {
              ...realMsg,
              content: localPendingMsg.content,
              translatedContent: localPendingMsg.translatedContent || '',
            };
            const decoratedMsg = await decorateIncomingMessage(renderMsg);
            const displayMsg = {
              ...decoratedMsg,
              contextId: decoratedMsg.contextId || pendingCtx,
              fileName: decoratedMsg.fileName || localPendingMsg.fileName || '',
              sendFailed: false,
              sendPending: false,
              showRetryPopover: false
            };
            updateSidebarLastMsg(
              displayMsg.content || displayMsg.translatedContent || realMsg.content,
              displayMsg.messageType ?? realMsg.messageType
            );
            messages.value.splice(reIdx, 1, displayMsg);
            removePendingSentContext(pendingCtx);
            clearSendPendingState(pendingCtx);
            syncSessionFailedState(incomingSid, messages.value);
            await idbUpsertMessage(incomingSid, displayMsg);
            break;
          }
        }
        if (selfMessage && pendingSentContextIds.length > 0) {
          const pendingCtx = pendingSentContextIds.shift(); // FIFO 出队
          const reIdx = messages.value.findIndex(m => m.contextId === pendingCtx);
          const localPendingMsg = reIdx !== -1 ? messages.value[reIdx] : null;
          const decryptedMsg = await decryptMessageForRender({ ...realMsg, contextId: realMsg.contextId || pendingCtx });
          const renderMsg = hasRenderableMessageText(decryptedMsg) ? decryptedMsg : {
            ...realMsg,
            content: localPendingMsg?.content || realMsg.content,
            translatedContent: localPendingMsg?.translatedContent || realMsg.translatedContent || '',
          };
          const displayMsg = await decorateIncomingMessage(renderMsg);
          displayMsg.contextId = displayMsg.contextId || pendingCtx;
          displayMsg.fileName = displayMsg.fileName || localPendingMsg?.fileName || '';
          displayMsg.sendFailed = false;
          displayMsg.sendPending = false;
          displayMsg.showRetryPopover = false;
          updateSidebarLastMsg(
            displayMsg.content || displayMsg.translatedContent || realMsg.content,
            displayMsg.messageType ?? realMsg.messageType
          );
          // displayMsg.readList = true;
          // await 后再次查找，防止 splice 位置偏移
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
          removePendingSentContext(pendingCtx);
          clearSendPendingState(pendingCtx);
          await idbUpsertMessage(incomingSid, displayMsg);
          break; // 跳出 switch，不再走接收消息逻辑
        }

        // ── 情形二：对方发来的真实新消息 ──
        // 先检查（await 前），再 await，再二次检查（防止并发竞态双 push）
        if (!hasRenderedMessage(realMsg, incomingSid)) {
          const decryptedMsg = await decryptMessageForRender(realMsg);
          if (!hasRenderableMessageText(decryptedMsg)) break;
          const displayMsg = await decorateIncomingMessage(decryptedMsg);
          updateSidebarLastMsg(
            displayMsg.content || displayMsg.translatedContent || realMsg.content,
            displayMsg.messageType ?? realMsg.messageType
          );
          markMessageRead(displayMsg);
          // await 后二次确认，防止两次 onmessage 同时通过第一次检查
          if (!hasRenderedMessage(realMsg, incomingSid)) {
            messages.value.push(displayMsg);
            applyRenderedMessageLimit();
            syncSessionFailedState(incomingSid, messages.value);
            await resolveSenderNames([displayMsg]);
            await idbUpsertMessage(incomingSid, displayMsg);
            nextTick(scrollToBottom);
            // 群聊模式已读在分支顶部立即触发（handleActiveGroupMessageRead），此处仅插件会话走防抖
            if (!isGroupChatActive.value) {
              scheduleReadSession(incomingSid);
            }
          }
        }
        } finally {
          if (incomingMessageKey) processingIncomingMessageKeys.delete(incomingMessageKey);
        }
      } else if (currentPluginMessage && selfMessage && incomingSid) {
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
    void getWsEncryptState({ force: true });
  };
  ws.value.onerror=(error, data)=>{
   if (ws.value !== socket) return;
   markWebSocketDisconnected();
   
  }
  ws.value.onmessage = async (e) => {
    if (ws.value !== socket) return;
    let fullRes;
    try {
      fullRes = JSON.parse(e.data);
    } catch (error) {
      console.warn('parse websocket message failed:', error);
      return;
    }
    if (isHeartbeatMessage(fullRes) || isHeartbeatMessage(fullRes.data)) {
      markHeartbeatAlive();
      return;
    }
    const rawPayload = fullRes.data || fullRes;
    const payload = await decryptWsPayload(rawPayload);
    if (!payload) {
      markHeartbeatAlive();
      return;
    }
    const pluginUnavailablePayload = getPluginUnavailablePayload(payload);
    if (pluginUnavailablePayload) {
      markHeartbeatAlive();
      void onWSMessage(pluginUnavailablePayload);
      return;
    }
    markHeartbeatAlive();
    onWSMessage(payload);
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
  resetWsEncryptState();
  if (ws.value) ws.value.close();
};

const sendTextMessage = async () => {
  if (translatingInput.value || isSendingLock.value) return; // 如果正在翻译或正在发送锁定时，直接拦截
  if (!messageText.value.trim()) return;
  if (wsStatus.value !== 'connected') {
    ElMessage.warning('当前网络连接异常，正在自动重连');
    return;
  }

  const fyType = normalizeFyType(translateSettingForm.fyType);
  const content = messageText.value.trim();
  const sessionKey = currentTranslateSessionKey.value;

  // 开启发送锁，防止多次回车并发进入
  isSendingLock.value = true;

  try {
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

    if (fyType === Chat365FyType.NORMAL_PREVIEW || fyType === Chat365FyType.AI_PREVIEW) {
      clearPreviewTranslateTimer();
      const previewSource = normalPreviewSourceText.value.trim();
      if (
        normalPreviewVisible.value &&
        normalPreviewText.value.trim() &&
        previewSource &&
        content === previewSource
      ) {
        sendFromNormalPreviewPanel();
        return;
      }
      await refreshTranslatePanelsForInput();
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
      if (fyType === Chat365FyType.AI_DIRECT || fyType === Chat365FyType.AI_PREVIEW) {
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
  } finally {
    // 解锁延迟一点点（比如200毫秒），彻底过滤掉震荡回车
    setTimeout(() => {
      isSendingLock.value = false;
    }, 200);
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
const getHistoryContent = (msg) => String(msg?.content || msg?.message || msg?.text || msg?.translatedContent || msg?.originalContent || '').trim();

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
    const initialSessions = await loadSessions(resolveSessionListParams(initialPlugin));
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
  clearReadSessionTimers();
  closeWebSocket();
});

const domRefs = {};
const imContext = {
  state: reactive({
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
  }),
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

</style>

<style>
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
