<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ipc } from "@/utils/ipcRenderer";
import Notification from "@/utils/notification";
import { post, get } from "@/utils/request";
import { useI18n } from 'vue-i18n';
import { ChatLineRound, CopyDocument, Promotion, Edit, InfoFilled } from '@element-plus/icons-vue';
import { VueTelInput } from 'vue-tel-input';
import 'vue-tel-input/vue-tel-input.css';
import MessageTip from '@/views/components/MessageTip.vue';
import { hydrateReferenceDataFromMainCache, loadTranslationLanguageList } from '@/utils/referenceDataRemote'
const messageTipRef = ref(null);
const { t } = useI18n();
const props = defineProps({
  chatId: {
    type: String,
    required: true
  },
  conversationId: {
    type: String,
    default: ''
  },
  platform: {
    type: String,
    default: ''
  },
  appUserId: {
    type: [String, Object],
    default: ''
  },
  guideTipTitle: {
    type: [String, Object],
    default: ''
  }
});
const emit = defineEmits(['close']);
const isLoading = ref(false);
const isGenerating = ref(false);
const personaList = ref([]);
const selectedPersonaId = ref('');
const targetLanguage = ref('en');
const whatsappAccount = ref('')
const whatsappAccountError = ref('');
const autoReply= ref(true)
const whatsappTelMeta = ref(null);
const whatsappCountryCode = ref('');
const whatsappTelInputKey = ref(0);
const lastValidWhatsappAccount = ref('');
const lastValidWhatsappCountryCode = ref('');
const SCRIPT_GUIDE_CACHE_PREFIX = 'scriptGuide:personaConfig';
const SCRIPT_GUIDE_CONFIG_TABLE = 'script_guide_persona_config';
const currentAccountCacheId = ref('');
const  isIndependent= ref(false)
let autoSaveTimer = null;
let saveQueue = Promise.resolve();
const guideTipText = computed(() => {
  const source = props.guideTipTitle;
  if (typeof source === 'string') return source.trim();
  if (!source || typeof source !== 'object') return '';

  const conversationId = String(props.conversationId || '').trim();
  const chatId = String(props.chatId || '').trim();
  return String(source[conversationId] || source[chatId] || '').trim();
});
// 生成的话术列表
const suggestions = ref([]);
// 语言选项
const  languageList= ref([])
const getLocalAccountCacheId = () => {
  try {
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    return String(userInfo.accountId || userInfo.id || userInfo.userId || '').trim() || 'default_account';
  } catch (_) {
    return 'default_account';
  }
};

const getCurrentAccountCacheId = () => currentAccountCacheId.value || getLocalAccountCacheId();

const resolvePropAppUserId = async () => {
  const raw = props.appUserId && typeof props.appUserId.then === 'function'
    ? await props.appUserId.catch(() => '')
    : props.appUserId;
  const value = String(raw || '').trim();
  return value && value !== '[object Promise]' ? value : '';
};

const refreshCurrentAccountCacheId = async () => {
  const fromProps = await resolvePropAppUserId();
  if (fromProps) {
    currentAccountCacheId.value = fromProps;
    return currentAccountCacheId.value;
  }

  const appUserId = await getAppUserId();
  currentAccountCacheId.value = String(appUserId || getLocalAccountCacheId()).trim() || 'default_account';
  return currentAccountCacheId.value;
};

const getCurrentConversationCacheId = () =>
  String(props.conversationId || props.chatId || '').trim() || 'default_session';

const getScriptGuideCacheKey = () => [
  SCRIPT_GUIDE_CACHE_PREFIX,
  String(props.platform || 'default_platform').trim() || 'default_platform',
  getCurrentAccountCacheId(),
  getCurrentConversationCacheId()
].join(':');

const buildScriptGuideDbConfigKey = (platform, accountId, sessionId, userId = '') => {
  const parts = [
    SCRIPT_GUIDE_CACHE_PREFIX,
    String(platform || 'default_platform').trim() || 'default_platform',
    String(accountId || 'default_account').trim() || 'default_account'
  ];
  const normalizedUserId = String(userId || '').trim();
  if (normalizedUserId) parts.push(normalizedUserId);
  parts.push(String(sessionId || 'default_session').trim() || 'default_session');
  return parts.join(':');
};

const getScriptGuideDbIdentity = () => {
  const platform = String(props.platform || 'default_platform').trim() || 'default_platform';
  const accountId = getLocalAccountCacheId();
  const sessionId = getCurrentConversationCacheId();
  const userId = getCurrentAccountCacheId();
  return {
    platform,
    accountId,
    sessionId,
    userId,
    configKey: buildScriptGuideDbConfigKey(platform, accountId, sessionId, userId),
    legacyConfigKey: buildScriptGuideDbConfigKey(platform, userId, sessionId)
  };
};

const normalizeWhatsappAccount = (value) => {
  const text = String(value || '').trim();
  const digits = text.replace(/\D/g, '');
  return text.startsWith('+') && digits ? `+${digits}` : digits;
};

const getWhatsappCountryCodeFromPayload = (payload) =>
  String(payload?.country?.iso2 || payload?.countryCode || payload?.country || '').trim().toUpperCase();

// 保存必须以当前 v-model 为准；validate.formatted 可能比输入框少一个输入事件。
const isNormalizedWhatsappPhoneNumber = (phone) =>
  /^\+[1-9]\d{6,14}$/.test(String(phone || '').trim());

const getWhatsappAccountForCache = () => {
  const phone = normalizeWhatsappAccount(whatsappAccount.value);
  if (isNormalizedWhatsappPhoneNumber(phone)) {
    lastValidWhatsappAccount.value = phone;
    lastValidWhatsappCountryCode.value = String(whatsappCountryCode.value || '').trim().toUpperCase();
    return phone;
  }
  return lastValidWhatsappAccount.value;
};

const getWhatsappCountryCodeForCache = () => {
  const phone = normalizeWhatsappAccount(whatsappAccount.value);
  if (isNormalizedWhatsappPhoneNumber(phone)) {
    return String(whatsappCountryCode.value || '').trim().toUpperCase();
  }
  return lastValidWhatsappCountryCode.value;
};

const remountWhatsappTelInput = () => {
  whatsappTelInputKey.value += 1;
};

const isValidWhatsappPhoneNumber = (value) => {
  const phone = normalizeWhatsappAccount(value);
  return isNormalizedWhatsappPhoneNumber(phone);
};

const validateWhatsappAccount = (showTip = false) => {
  const value = String(whatsappAccount.value || '').trim();
  if (!value) {
    whatsappAccountError.value = 'whatsApp 账号必填';
  } else if (!isValidWhatsappPhoneNumber(value)) {
    whatsappAccountError.value = '请输入 +区号+号码 格式的 WhatsApp 手机号';
  } else {
    whatsappAccountError.value = '';
  }

  if (whatsappAccountError.value && showTip) {
    Notification.message({ message: whatsappAccountError.value, type: 'warning' });
  }
  return !whatsappAccountError.value;
};

const handleWhatsappInput = (value) => {
  if (typeof value === 'string') {
    whatsappAccount.value = value;
  }
  validateWhatsappAccount(false);
};

const handleWhatsappValidate = (payload) => {
  console.log('payload', payload);
  whatsappTelMeta.value = payload || null;
  const nextCountryCode = getWhatsappCountryCodeFromPayload(payload);
  if (nextCountryCode) {
    whatsappCountryCode.value = nextCountryCode;
  }
  validateWhatsappAccount(false);
};

const handleWhatsappCountryChanged = (country) => {
  const nextCountryCode = getWhatsappCountryCodeFromPayload({ country });
  if (nextCountryCode) {
    whatsappCountryCode.value = nextCountryCode;
  }
};

const readScriptGuideCache = () => {
  try {
    const raw = localStorage.getItem(getScriptGuideCacheKey());
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
};

const saveLegacyScriptGuideCache = () => {
  try {
    localStorage.setItem(getScriptGuideCacheKey(), JSON.stringify({
      selectedPersonaId: selectedPersonaId.value || '',
      // 号码和国家必须一起保存，否则组件重挂载时会按默认国家重新猜测区号。
      whatsappAccount: getWhatsappAccountForCache(),
      whatsappCountryCode: getWhatsappCountryCodeForCache(),
      targetLanguage: targetLanguage.value || 'en',
      autoReply: autoReply.value !== false
    }));
  } catch (_) {}
};

const parseScriptGuideCachePayload = (raw) => {
  if (!raw) return null;
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (_) {
    return null;
  }
};

const buildScriptGuideCachePayload = () => ({
  selectedPersonaId: selectedPersonaId.value || '',
  // 号码和国家码必须一起保存，避免 vue-tel-input 重新挂载后按默认国家重新猜测区号。
  whatsappAccount: getWhatsappAccountForCache(),
  whatsappCountryCode: getWhatsappCountryCodeForCache(),
  targetLanguage: targetLanguage.value || 'en',
  autoReply: autoReply.value !== false
});

const saveScriptGuideCache = async (cachePayload = buildScriptGuideCachePayload()) => {
  if (!isValidWhatsappPhoneNumber(cachePayload?.whatsappAccount)) {
    return false;
  }
  const identity = getScriptGuideDbIdentity();
  const payloadSnapshot = JSON.parse(JSON.stringify(cachePayload));
  saveQueue = saveQueue
    .catch(() => {})
    .then(() => ipc.invoke('db-put', {
      tableName: SCRIPT_GUIDE_CONFIG_TABLE,
      data: {
        config_key: identity.configKey,
        platform: identity.platform,
        account_id: identity.accountId,
        user_id: identity.userId,
        session_id: identity.sessionId,
        config_json: JSON.stringify(payloadSnapshot),
        updated_at: Date.now()
      }
    }))
    .catch((error) => {
      console.warn('[scriptGuide] 保存人设话术缓存到 session.db 失败:', error);
    });
  return saveQueue;
};

const scheduleScriptGuideCacheSave = () => {
  if (autoSaveTimer) window.clearTimeout(autoSaveTimer);
  autoSaveTimer = window.setTimeout(() => {
    autoSaveTimer = null;
    saveScriptGuideCache();
  }, 300);
};

const readScriptGuideCacheFromSessionDb = async () => {
  const identity = getScriptGuideDbIdentity();
  try {
    const configKeys = [identity.configKey, identity.legacyConfigKey]
      .filter((key, index, list) => key && list.indexOf(key) === index);
    for (const configKey of configKeys) {
      const row = await ipc.invoke('db-get', {
        tableName: SCRIPT_GUIDE_CONFIG_TABLE,
        conditions: { config_key: configKey }
      });
      const cache = parseScriptGuideCachePayload(row?.config_json);
      if (cache) return cache;
    }
  } catch (error) {
    console.warn('[scriptGuide] 读取 session.db 人设话术缓存失败:', error);
  }

  const legacyCache = readScriptGuideCache();
  if (legacyCache) {
    await saveScriptGuideCache(legacyCache);
  }
  return legacyCache;
};
const closePanel = () => {
  emit('close');
};

const showAutoReplyReadyDialog = () =>
  Notification.alert({
    message: `
      <div class="auto-reply-ready-content">
        <p class="auto-reply-ready-lead">人设话术自动回复已为您接管当前聊天窗口。</p>
        <p><strong>有效范围：</strong>仅限当前对话窗口。</p>
        <p><strong>退出机制：</strong>当您点击其他聊天列表或关闭当前页面时，自动回复将即刻停止。</p>
        <p class="auto-reply-ready-status"><strong>当前状态：</strong><span>监控中...</span></p>
      </div>
    `,
    title: '人设话术自动回复已就绪',
    type: 'success',
    confirmButtonText: '我知道了',
    dangerouslyUseHTMLString: true,
    customClass: 'auto-reply-ready-dialog',
    closeOnClickModal: false,
    closeOnPressEscape: false,
    showClose: false
  });

const returnToCurrentChatWindow = async () => {
  const cardId = String(props.chatId || '').trim();
  const platform = String(props.platform || '').trim();
  if (!cardId || !platform) return;

  try {
    await ipc.invoke('controller.window.setSessionViewDisplayAllowed', { allowed: true });
    const accountId = getLocalAccountCacheId();
    const result = await ipc.invoke('controller.window.selectSession', {
      cardId,
      platform,
      accountId
    });
    if (!result?.status) {
      console.warn('[scriptGuide] 返回当前会话失败:', result?.message || result);
    }
  } catch (error) {
    console.warn('[scriptGuide] 返回当前会话异常:', error);
  }
};

const saveScriptGuide = async () => {
  if (!validateWhatsappAccount(true)) return;
  if (autoSaveTimer) {
    window.clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
  const cachePayload = buildScriptGuideCachePayload();
  await saveScriptGuideCache(cachePayload);
  closePanel();
  if (cachePayload.autoReply === true) {
    await showAutoReplyReadyDialog();
    await returnToCurrentChatWindow();
  }
};
const restoreScriptGuideCache = async () => {
  lastValidWhatsappAccount.value = '';
  lastValidWhatsappCountryCode.value = '';
  const cache = await readScriptGuideCacheFromSessionDb();
  if (cache) {
    const restoredWhatsappAccount = normalizeWhatsappAccount(cache.whatsappAccount || '');
    selectedPersonaId.value = String(cache.selectedPersonaId || '');
    whatsappAccount.value = isValidWhatsappPhoneNumber(restoredWhatsappAccount) ? restoredWhatsappAccount : '';
    lastValidWhatsappAccount.value = whatsappAccount.value;
    whatsappCountryCode.value = String(cache.whatsappCountryCode || '').trim().toUpperCase();
    lastValidWhatsappCountryCode.value = whatsappAccount.value ? whatsappCountryCode.value : '';
    targetLanguage.value = String(cache.targetLanguage || 'en');
    autoReply.value = cache.autoReply !== false;
    whatsappAccountError.value = '';
    remountWhatsappTelInput();
    return;
  }

  selectedPersonaId.value = personaList.value[0]?.personaId || '';
  lastValidWhatsappAccount.value = '';
  lastValidWhatsappCountryCode.value = '';
  whatsappAccount.value = '';
  whatsappCountryCode.value = '';
  targetLanguage.value = 'en';
  autoReply.value = true;
  whatsappAccountError.value = '';
  remountWhatsappTelInput();
};

const formatPersonaHistory = (list) => {
  if (!Array.isArray(list)) return [];
  return list
    .map(item => ({
      type: item?.type === 'assistant' ? 'assistant' : 'user',
      content: String(item?.content || '').trim()
    }))
    .filter(item => item.content);
};

const getLatestConversationHistoryFromWebview = async (count = 10) => {
  const limit = Math.max(1, Math.min(50, Number(count) || 10));
  const jsCode = `
    (() => {
      const ctx = window.__chat365_fb_ctx;
      if (!ctx || typeof ctx.getLatestConversationMessageTexts !== 'function') return [];
      return ctx.getLatestConversationMessageTexts(${limit}, {
        filterPureEmoji: true,
        filterPureNumber: false
      });
    })();
  `;
  const res = await ipc.invoke('controller.window.sendToWebViewAndRunJS', {
    chatId: String(props.chatId || '').trim(),
    code: jsCode
  });
  return formatPersonaHistory(res?.status ? res.data : []);
};

const extractPersonaGuideSuggestions = (data) => {
  if (!data) return [];
  if (typeof data === 'string') return data.trim() ? [data.trim()] : [];
  if (Array.isArray(data)) {
    return data
      .map((item) => (typeof item === 'string' ? item : item?.content))
      .map((text) => String(text || '').trim())
      .filter(Boolean);
  }
  if (Array.isArray(data.replies) && data.replies.length > 0) {
    return data.replies
      .slice()
      .sort((a, b) => (Number(a?.seq) || 0) - (Number(b?.seq) || 0))
      .map((item) => String(item?.content || '').trim())
      .filter(Boolean);
  }
  if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
    return data.suggestions
      .map((item) => (typeof item === 'string' ? item : item?.content))
      .map((text) => String(text || '').trim())
      .filter(Boolean);
  }
  const content = String(data.content || '').trim();
  return content ? [content] : [];
};

// 获取人设列表（不分页）
const fetchPersonaList = async () => {
  isLoading.value = true;
  try {
    const res = await get('/app/persona/list', { showError: false });
    if (res && res.code === 200) {
      personaList.value = res.data || [];
      // 默认选中第一个人设
      if (personaList.value.length > 0) {
        const selectedExists = personaList.value.some(item => item.personaId === selectedPersonaId.value);
        if (!selectedPersonaId.value || !selectedExists) {
          selectedPersonaId.value = personaList.value[0].personaId;
        }
      }
    }
  } catch (err) {
    console.error('获取人设列表失败:', err);
    if (messageTipRef.value) {
      messageTipRef.value.show('获取人设列表失败', 'error');
    }
  } finally {
    isLoading.value = false;
  }
};
// 获取本端账号标识（appUserId）
const getAppUserId = async () => {
  const fromWebview = await resolvePropAppUserId();
  if (fromWebview) return fromWebview;

  try {
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    const accountId = userInfo.accountId;
    const res = await ipc.invoke('controller.window.getSessions', {
      platform: props.platform,
      accountId
    });
    if (res?.status && Array.isArray(res?.data)) {
      const activeCard = res.data.find(card => String(card.active_status) === 'true');
      return activeCard?.phone_number || activeCard?.cardId || '';
    }
  } catch (err) {
    console.error('获取 activeCard 账号失败:', err);
  }
  return '';
};
// 获取人设话术指引
const handleGetPersonaGuide = async () => {
  if (!selectedPersonaId.value) {
    Notification.message({ message: '请先选择一个人设', type: 'warning' });
    return;
  }
  
  if (!validateWhatsappAccount(true)) {
    return;
  }

  isGenerating.value = true;
  suggestions.value = [];
  
  try {
    // 1. 获取会话历史记录（最近 10 条）
    let formattedHistory = await getLatestConversationHistoryFromWebview(10);
    if (!formattedHistory.length) {
      const historyRes = await ipc.invoke('controller.window.getChatHistory', {
        chatId: String(props.chatId || '').trim(),
        count: 10
      });
      const rawHistory = Array.isArray(historyRes?.data)
        ? historyRes.data
        : (Array.isArray(historyRes) ? historyRes : []);
      formattedHistory = formatPersonaHistory(rawHistory);
    }

    // 2. 获取本端群控手机号账号 ID
    const appUserId =  await getAppUserId();
    // 3. 构造请求参数
    const whatsappNum =  normalizeWhatsappAccount(whatsappAccount.value);
    const params = {
      appId: props.platform || 'WhatsApp',
      appUserId: appUserId || 'default_user',
      appSessionId: props.conversationId || 'default_session',
      whatsappNum: whatsappNum,
      personaId: selectedPersonaId.value,
      targetLanguage: targetLanguage.value,
      history: formattedHistory
    };
    console.log('scriptGuide 参数', params);
    // 4. 发送话术生成请求
    const res = await post('/app/agentChat/personaGuide', params, { showError: false });
    if (res && res.code === 200) {
      if (res.data) {
        const nextSuggestions = extractPersonaGuideSuggestions(res.data);
        if (nextSuggestions.length > 0) {
          suggestions.value = nextSuggestions;
        } else {
          suggestions.value = [];
          if (messageTipRef.value) {
            messageTipRef.value.show('未返回有效的话术指引内容', 'warning');
          }
        }
      }
    } else {
      if (messageTipRef.value) {
        messageTipRef.value.show(res?.msg || '获取话术指引失败', 'error');
      }
    }
  } catch (err) {
    console.error('获取人设话术指引失败:', err);
    if (messageTipRef.value) {
      messageTipRef.value.show(`获取指引失败: ${err.message || String(err)}`, 'error');
    }
  } finally {
    isGenerating.value = false;
  }
};
// 一键复制
const handleCopy = (text) => {
  if (!text) return;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(() => {
      Notification.message({ message: '已复制到剪贴板', type: 'success' });
    }).catch(err => {
      console.error('Failed to copy text: ', err);
      Notification.message({ message: '复制失败，请手动选择复制', type: 'error' });
    });
  } else {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    document.body.appendChild(textArea);
    textArea.select();
    try {
      document.execCommand('copy');
      Notification.message({ message: '已复制到剪贴板', type: 'success' });
    } catch (_) {
      Notification.message({ message: '复制失败', type: 'error' });
    }
    document.body.removeChild(textArea);
  }
};
// 填入输入框
const handleApplyToDraft = async (text) => {
  if (!text) return;
  const result = await ipc.invoke('controller.window.sendToWv', {
    chatId: props.chatId,
    channel: 'apply-polish-to-draft',
    args: [text]
  });
  if (messageTipRef.value) {
    messageTipRef.value.show(
      result?.status ? '已成功填入输入框' : '填入失败，请确保聊天窗口正常载入',
      result?.status ? 'success' : 'error'
    );
  }
};
// 一键直接发送
const handleSendImmediate = async (text) => {
  if (!text) return;
  const result = await ipc.invoke('controller.window.sendToWv', {
    chatId: props.chatId,
    channel: 'send-polished-message',
    args: [text]
  });
  if (messageTipRef.value) {
    messageTipRef.value.show(
      result?.status ? '话术发送成功' : '发送失败，请检查连接或会话状态',
      result?.status ? 'success' : 'error'
    );
  }
};
onMounted(async () => {
  await refreshCurrentAccountCacheId();
  const cached = await hydrateReferenceDataFromMainCache();
  if (cached.langs?.length) languageList.value = cached.langs;
  else {
    try {
      const list = await loadTranslationLanguageList();
      if (list?.length) languageList.value = list;
    } catch (_) {}
  }
  await restoreScriptGuideCache();
  fetchPersonaList();
});
watch(() => [props.appUserId, props.conversationId, props.chatId, props.platform], async () => {
  await refreshCurrentAccountCacheId();
  await restoreScriptGuideCache();
  suggestions.value = [];
});
watch([selectedPersonaId, whatsappAccount, whatsappCountryCode, targetLanguage, autoReply], () => {
  scheduleScriptGuideCacheSave();
});
onBeforeUnmount(() => {
  if (autoSaveTimer) {
    window.clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
});
</script>
<template>
  <div class="script-guide-panel">
    <div class="panel-header">
      <div class="panel-title">
        <span class="star-sparkle">✦</span>
        <span>人设话术指引</span>
        <span class="platform-badge" v-if="platform">{{ platform }}</span>
      </div>
      <button class="panel-close" type="button" @click="emit('close')">&times;</button>
    </div>
    <!-- 局部提示 -->
    <MessageTip ref="messageTipRef" top="60px" />
    <template v-if="props.conversationId">
    <div class="panel-body">
      <div class="config-section" v-loading="isLoading" element-loading-text="加载人设列表中...">
        <!-- 人设选择 -->
        <div class="config-row">
          <div class="field-label">选择人设</div>
          <el-select
            v-model="selectedPersonaId"
            placeholder="请选择对应人设"
            class="custom-select"
            size="default"
          >
            <el-option
              v-for="item in personaList"
              :key="item.personaId"
              :label="item.personaName || item.name || item.displayName || item.personaId"
              :value="item.personaId"
            >
              <div class="persona-option-item">
                <el-icon class="option-icon"><ChatLineRound /></el-icon>
                <span>{{ item.personaName || item.name || item.displayName || item.personaId }}</span>
              </div>
            </el-option>
          </el-select>
        </div>
        <!-- whatsApp 账号 -->
        <div class="config-row">
          <div class="field-label required">whatsApp 账号</div>
          <VueTelInput
            :key="whatsappTelInputKey"
            v-model="whatsappAccount"
            class="custom-tel-input"
            :class="{ 'has-error': !!whatsappAccountError }"
            mode="international"
            :default-country="whatsappCountryCode || undefined"
            :auto-default-country="false"
            :auto-format="true"
            :valid-characters-only="true"
            :input-options="{
              placeholder: '请输入 +区号+号码',
              showDialCode: true
            }"
            :dropdown-options="{
              showDialCodeInList: true,
              showDialCodeInSelection: true,
              showFlags: true,
              showSearchBox: true,
              searchBoxPlaceholder: '搜索国家或区号'
            }"
            @input="handleWhatsappInput"
            @validate="handleWhatsappValidate"
            @country-changed="handleWhatsappCountryChanged"
            @blur="validateWhatsappAccount(false)"
          />
          <div v-if="whatsappAccountError" class="field-error">{{ whatsappAccountError }}</div>
        </div>
        <!-- 目标语言 -->
        <div class="config-row">
          <div class="field-label">输出语言</div>
          <el-select
            v-model="targetLanguage"
            placeholder="请选择目标语言"
            filterable
            class="custom-select"
            :disabled="controlsDisabled"
          >
            <el-option
              v-for="lang in languageList"
              :key="lang.code"
              :label="lang.displayName"
              :value="lang.code"
            />
          </el-select>
        </div>
        <!-- 自动回复设置 -->
        <div class="config-row">
          <div class="field-label required">自动回复设置</div>
          <el-switch
            v-model="autoReply"
            class="custom-switch"
            active-color="#13ce66"
            inactive-color="#ff4949"
            active-text="开启"
            inactive-text="关闭"
          />
        </div>
        <div v-if="guideTipText" class="guide-tip">
          <el-icon class="guide-tip-icon"><InfoFilled /></el-icon>
          <span>{{ guideTipText }}</span>
        </div>
        <template v-if="!autoReply&&isIndependent">
        <!-- 生成动作 -->
        <div class="action-btn-row">
          <el-button
            type="primary"
            class="generate-btn"
            :loading="isGenerating"
            @click="handleGetPersonaGuide"
          >
            {{ isGenerating ? '正在精准匹配话术...' : '分析上下文并获取指引' }}
          </el-button>
        </div>
        </template>
      </div>
       <template v-if="!autoReply&&isIndependent">
      <!-- 结果展示区域 -->
      <div class="result-section">
        <div class="section-title">
          <span>推荐回复话术</span>
          <span class="tip-subtext" v-if="suggestions.length > 0">已根据当前会话历史和人设定制</span>
        </div>
        <div v-if="isGenerating" class="generating-skeleton">
          <div class="skeleton-line pulse-1"></div>
          <div class="skeleton-line pulse-2"></div>
          <div class="skeleton-line pulse-3"></div>
        </div>
        <el-scrollbar v-else class="result-scrollbar">
          <div class="suggestions-list" v-if="suggestions.length > 0">
            <div
              v-for="(text, index) in suggestions"
              :key="index"
              class="suggestion-card"
            >
              <div class="suggestion-header">
                <span class="card-badge">方案 {{ index + 1 }}</span>
              </div>
              <div class="suggestion-text">{{ text }}</div>
              
              <div class="suggestion-actions">
                <el-tooltip content="复制到剪贴板" placement="top" :show-after="300">
                  <el-button
                    circle
                    size="small"
                    type="info"
                    :icon="CopyDocument"
                    @click="handleCopy(text)"
                  />
                </el-tooltip>
                <el-tooltip content="填入对话框" placement="top" :show-after="300">
                  <el-button
                    circle
                    size="small"
                    type="warning"
                    :icon="Edit"
                    @click="handleApplyToDraft(text)"
                  />
                </el-tooltip>
                <el-tooltip content="一键直接发送" placement="top" :show-after="300">
                  <el-button
                    circle
                    size="small"
                    type="success"
                    :icon="Promotion"
                    @click="handleSendImmediate(text)"
                  />
                </el-tooltip>
              </div>
            </div>
          </div>
          
          <div v-else class="empty-guide-state">
            <el-icon class="empty-icon"><InfoFilled /></el-icon>
            <p class="empty-text">选择人设并点击上方按钮获取专属话术指引</p>
          </div>
        </el-scrollbar>
      </div>
      </template>
    </div>
    <div class="panel-action">
      <el-button @click="closePanel">关闭</el-button>
      <el-button type="primary" @click="saveScriptGuide">保存</el-button>
    </div>
    </template>
        <template v-else>
      <div class="empty-state-wrapper">
        <el-empty description="请选择一个会话" />
      </div>
    </template>
  </div>
</template>
<style scoped>
:global(.auto-reply-ready-dialog) {
  width: min(440px, calc(100vw - 32px));
  border-radius: 12px;
}

:global(.auto-reply-ready-dialog .el-message-box__title) {
  font-size: 18px;
  font-weight: 600;
  color: #1f2937;
}

:global(.auto-reply-ready-dialog .el-message-box__message) {
  padding-top: 4px;
}

:global(.auto-reply-ready-content) {
  color: #4b5563;
  font-size: 14px;
  line-height: 1.7;
}

:global(.auto-reply-ready-content p) {
  margin: 8px 0;
}

:global(.auto-reply-ready-content strong) {
  color: #1f2937;
}

:global(.auto-reply-ready-lead) {
  margin-top: 0 !important;
  color: #374151;
}

:global(.auto-reply-ready-status span) {
  color: #16a34a;
  font-weight: 600;
}

:global(.auto-reply-ready-dialog .el-message-box__btns .el-button--primary) {
  min-width: 96px;
  background: #22c55e;
  border-color: #22c55e;
}

.script-guide-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  background: #ffffff;
  color: #2c3e50;
  box-sizing: border-box;
}
/* Header */
.panel-header {
  padding: 14px 18px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid #f1f2f6;
  background: #ffffff;
}
.panel-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  font-weight: 600;
  color: #1a202c;
}
.star-sparkle {
  color: #f97316;
  font-size: 16px;
  animation: sparkle-anim 2s infinite ease-in-out;
}
@keyframes sparkle-anim {
  0%, 100% { opacity: 0.6; transform: scale(1); }
  50% { opacity: 1; transform: scale(1.2); }
}
.platform-badge {
  font-size: 12px;
  background: #ffedd5;
  color: #ea580c;
  padding: 6px 12px;
  border-radius: 4px;
  font-weight: 500;
}
.panel-close {
  border: none;
  background: transparent;
  font-size: 22px;
  color: #a0aec0;
  cursor: pointer;
  padding: 0 4px;
  line-height: 1;
  transition: all 0.2s ease;
}
.panel-close:hover {
  color: #4a5568;
  transform: rotate(90deg);
}
/* Body */
.panel-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
  background: #ffffff;
}
.panel-action {
  flex: 0 0 auto;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 12px 18px;
  border-top: 1px solid #e2e8f0;
  background: #ffffff;
  box-shadow: 0 -4px 12px rgba(15, 23, 42, 0.04);
}
/* Config Section */
.config-section {
  background: #ffffff;
  padding: 16px 18px;
  border-bottom: 1px solid transparent;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.config-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.field-label {
  font-size: 12px;
  font-weight: 600;
  color: #666;
  text-align: left;
}
.field-label.required::after {
  content: '*';
  color: #f56c6c;
  margin-left: 4px;
}
.field-error {
  font-size: 12px;
  line-height: 16px;
  color: #f56c6c;
}
.guide-tip {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 4px;
  background: #fff7ed;
  color: #c2410c;
  font-size: 12px;
  line-height: 18px;
}
.guide-tip-icon {
  flex: 0 0 auto;
  margin-top: 1px;
}
.guide-tip span {
  flex: 1;
  min-width: 0;
  word-break: break-word;
}
.custom-tel-input {
  position: relative;
  width: 100%;
  min-height: 32px;
  border-color: #dcdfe6;
  border-radius: 4px;
  box-shadow: none;
}
.custom-tel-input:focus-within {
  border-color: #ea580c;
  box-shadow: 0 0 0 1px rgba(234, 88, 12, 0.12);
}
.field-error + .custom-tel-input,
.custom-tel-input.has-error {
  border-color: #f56c6c;
}
.custom-tel-input :deep(input) {
  font-size: 13px;
}
.custom-tel-input :deep(.vti__dropdown) {
  position: static;
}
.custom-tel-input :deep(.vti__dropdown-list) {
  left: 0;
  width: 100%;
  max-height: 206px;
  overflow-y: auto;
  box-sizing: border-box;
  border: 1px solid #dcdfe6;
  border-radius: 4px;
  box-shadow: 0 8px 18px rgba(15, 23, 42, 0.12);
}
.custom-tel-input :deep(.vti__dropdown-list.below) {
  top: calc(100% + 2px);
}
.custom-tel-input :deep(.vti__dropdown-list.above) {
  bottom: calc(100% + 2px);
}
.custom-tel-input :deep(.vti__search_box_container) {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 6px;
  background: #ffffff;
  border-bottom: 1px solid #eef0f3;
}
.custom-tel-input :deep(.vti__search_box) {
  width: 100%;
  height: 30px;
  margin: 0;
  padding: 0 9px;
  box-sizing: border-box;
  border: 1px solid #dcdfe6;
  border-radius: 3px;
  color: #1f2937;
  font-size: 13px;
  line-height: 30px;
}
.custom-tel-input :deep(.vti__search_box::placeholder) {
  color: #9ca3af;
}
.custom-tel-input :deep(.vti__dropdown-item) {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 4px 10px;
  color: #1f2937;
  font-size: 13px;
  line-height: 20px;
  white-space: nowrap;
}
.custom-tel-input :deep(.vti__dropdown-item strong) {
  font-weight: 600;
}
.custom-tel-input :deep(.vti__dropdown-item.highlighted) {
  background: #f5f7fa;
}
.custom-tel-input :deep(.vti__dropdown-item .vti__flag) {
  flex: 0 0 auto;
  margin-left: 0;
  margin-right: 0;
}
.custom-select {
  width: 100%;
}
.persona-option-item {
  display: flex;
  align-items: center;
  gap: 8px;
}
.option-icon {
  color: #f97316;
}
.custom-radio-group {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.custom-radio-group :deep(.el-radio-button__inner) {
  padding: 5px 10px;
  font-size: 11px;
  border-radius: 4px !important;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: #4a5568;
  margin-right: 4px;
  margin-bottom: 4px;
  box-shadow: none !important;
}
.custom-radio-group :deep(.el-radio-button__orig-radio:checked + .el-radio-button__inner) {
  background: #ea580c;
  border-color: #ea580c;
  color: #ffffff;
}
.action-btn-row {
  margin-top: 4px;
}
.generate-btn {
  width: 100%;
  height: 38px;
  background: linear-gradient(135deg, #f97316 0%, #fbbf24 100%) !important;
  border: none !important;
  color: #ffffff !important;
  font-weight: 600;
  border-radius: 6px;
  box-shadow: 0 4px 12px rgba(249, 115, 22, 0.2);
  transition: all 0.3s ease;
}
.generate-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 16px rgba(249, 115, 22, 0.35);
}
.generate-btn:active {
  transform: translateY(0);
}
/* Result Section */
.result-section {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 16px 18px;
}
.result-section .section-title {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-bottom: 12px;
  font-size: 14px;
  font-weight: 600;
  color: #2d3748;
}
.tip-subtext {
  font-size: 11px;
  color: #718096;
  font-weight: 400;
}
.result-scrollbar {
  flex: 1;
  min-height: 0;
}
/* Loading Skeleton */
.generating-skeleton {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 0;
}
.skeleton-line {
  height: 16px;
  background: #e2e8f0;
  border-radius: 4px;
}
.pulse-1 { width: 90%; animation: pulse-anim 1.5s infinite ease-in-out; }
.pulse-2 { width: 75%; animation: pulse-anim 1.5s infinite ease-in-out 0.2s; }
.pulse-3 { width: 85%; animation: pulse-anim 1.5s infinite ease-in-out 0.4s; }
@keyframes pulse-anim {
  0%, 100% { opacity: 0.6; }
  50% { opacity: 1; }
}
/* Suggestions List */
.suggestions-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-bottom: 16px;
}
.suggestion-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 12px 14px;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.02);
  transition: all 0.2s ease;
  position: relative;
}
.suggestion-card:hover {
  transform: translateY(-1px);
  border-color: #fed7aa;
  box-shadow: 0 4px 12px rgba(249, 115, 22, 0.08);
}
.suggestion-header {
  display: flex;
  margin-bottom: 8px;
}
.card-badge {
  font-size: 9px;
  background: #ffedd5;
  color: #ea580c;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 600;
}
.suggestion-text {
  font-size: 13px;
  line-height: 1.5;
  color: #2d3748;
  white-space: pre-wrap;
  word-break: break-word;
  margin-bottom: 12px;
}
.suggestion-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  border-top: 1px solid #f1f2f6;
  padding-top: 8px;
}
/* Empty State */
.empty-guide-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 0;
  color: #a0aec0;
  text-align: center;
}
.empty-icon {
  font-size: 28px;
  margin-bottom: 8px;
  color: #cbd5e0;
}
.empty-text {
  font-size: 12px;
  max-width: 200px;
  line-height: 1.4;
}
.empty-state-wrapper {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
}
</style>
