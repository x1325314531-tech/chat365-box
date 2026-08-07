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
import { debugError, debugLog, debugWarn } from '@/utils/scriptGuideDebug';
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
const isSaving = ref(false);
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
const SCRIPT_GUIDE_CACHE_INDEX_PREFIX = `${SCRIPT_GUIDE_CACHE_PREFIX}:index`;
const SCRIPT_GUIDE_CONFIG_TABLE = 'script_guide_persona_config';
const FOLLOW_UP_RULES_RESTART_EVENT = 'facebook-follow-up-rules-restart';
const PERSONA_FOLLOW_UP_PLATFORMS = ['facebook', 'tiktok', 'instagram', 'messenger', 'line'];
const FOLLOW_UP_RUNTIME_EVENTS = PERSONA_FOLLOW_UP_PLATFORMS.map((platform) => `${platform}-follow-up-runtime-change`);
const PERSONA_GUIDE_REQUEST_TIMEOUT_MS = 20 * 1000;
const SESSION_KEY_JS =
  `(function(){try{if(typeof window.chat365_getSessionKey==='function'){var sk=window.chat365_getSessionKey();if(sk==null||sk==='')return null;return sk;}return null;}catch(e){return null;}})()`;
const currentAccountCacheId = ref('');
const  isIndependent= ref(false)
let autoSaveTimer = null;
let saveQueue = Promise.resolve();
const createDefaultFollowUpRules = () => ({
  enabled: true,
  stages: [
    { enabled: true, delay: 5, unit: 'minute' },
    { enabled: true, delay: 10, unit: 'minute' },
    { enabled: true, delay: 20, unit: 'minute' }
  ],
  offlineResend: true,
  resendPolicy: 'latestOnly',
  timingMode: 'afterPreviousStageSent',
  awayFollowUp: {
    enabled: false,
    delay: 30,
    unit: 'minute'
  },
  terminationConditions: []
});
const normalizeFollowUpRules = (value = {}) => {
  const defaults = createDefaultFollowUpRules();
  const sourceStages = Array.isArray(value?.stages) ? value.stages : [];
  const awayDelay = Number(value?.awayFollowUp?.delay);
  return {
    enabled: value?.enabled !== false,
    stages: defaults.stages.map((stage, index) => {
      const source = sourceStages[index] || {};
      const delay = Number(source.delay);
      return {
        enabled: source.enabled !== false,
        delay: Number.isFinite(delay) && delay > 0 ? delay : stage.delay,
        unit: source.unit === 'hour' ? 'hour' : 'minute'
      };
    }),
    offlineResend: value?.offlineResend !== false,
    resendPolicy: 'latestOnly',
    timingMode: 'afterPreviousStageSent',
    awayFollowUp: {
      enabled: value?.awayFollowUp?.enabled === true,
      delay: Number.isFinite(awayDelay) && awayDelay > 0 ? awayDelay : defaults.awayFollowUp.delay,
      unit: value?.awayFollowUp?.unit === 'hour' ? 'hour' : 'minute'
    },
    terminationConditions: Array.isArray(value?.terminationConditions)
      ? value.terminationConditions.filter(item => ['customerMessage', 'agentManualMessage'].includes(item))
      : defaults.terminationConditions
  };
};
const followUpRules = ref(createDefaultFollowUpRules());
const followUpRuntime = ref(null);
const runtimeNow = ref(Date.now());
const savedFollowUpRulesSignature = ref('');
let runtimeTicker = null;
const normalizedFollowUpPlatform = computed(() => String(props.platform || '').trim().toLowerCase());
const isPersonaFollowUpPlatform = computed(() => PERSONA_FOLLOW_UP_PLATFORMS.includes(normalizedFollowUpPlatform.value));
const followUpRulesDisabled = computed(() => autoReply.value !== true || followUpRules.value.enabled !== true);
const controlsDisabled = computed(() => false);
const hasWaitingFollowUpRuntime = computed(() => {
  const stages = Array.isArray(followUpRuntime.value?.stages) ? followUpRuntime.value.stages : [];
  const hasWaitingStage = stages.some((stage) => stage?.status === 'waiting');
  return hasWaitingStage || followUpRuntime.value?.awayFollowUp?.status === 'waiting';
});
const stopRuntimeTicker = () => {
  if (!runtimeTicker || typeof window === 'undefined') return;
  window.clearInterval(runtimeTicker);
  runtimeTicker = null;
};
const syncRuntimeTicker = () => {
  if (typeof window === 'undefined') return;
  if (!hasWaitingFollowUpRuntime.value) {
    stopRuntimeTicker();
    return;
  }
  if (runtimeTicker) return;
  runtimeNow.value = Date.now();
  runtimeTicker = window.setInterval(() => {
    runtimeNow.value = Date.now();
  }, 1000);
};
const isFollowUpStageAvailable = (index) => {
  if (autoReply.value !== true || followUpRules.value.enabled !== true) return false;
  if (index <= 0) return true;
  return followUpRules.value.stages
    .slice(0, index)
    .every((stage) => stage?.enabled === true);
};
const guideTipText = computed(() => {
  const source = props.guideTipTitle;
  if (typeof source === 'string') return source.trim();
  if (!source || typeof source !== 'object') return '';

  const conversationId = String(props.conversationId || '').trim();
  const chatId = String(props.chatId || '').trim();
  return String(source[conversationId] || source[chatId] || '').trim();
});
const normalizeRuntimeText = (value) => String(value == null ? '' : value).trim();
const isRuntimeForCurrentSession = (runtime = {}) => {
  const runtimePlatform = normalizeRuntimeText(runtime.platform).toLowerCase();
  const currentPlatform = normalizedFollowUpPlatform.value;
  if (runtimePlatform && currentPlatform && runtimePlatform !== currentPlatform) return false;

  const runtimeConversationId = normalizeRuntimeText(runtime.conversationId);
  const currentConversationId = normalizeRuntimeText(props.conversationId || props.chatId);
  if (!runtimeConversationId || !currentConversationId || runtimeConversationId !== currentConversationId) return false;

  const runtimeCardId = normalizeRuntimeText(runtime.cardId);
  const currentCardId = normalizeRuntimeText(props.chatId);
  if (runtimeCardId && currentCardId && runtimeCardId !== currentCardId) return false;

  const runtimeUserId = normalizeRuntimeText(runtime.userId);
  const currentUserId = normalizeRuntimeText(props.appUserId);
  if (runtimeUserId && currentUserId && runtimeUserId !== currentUserId) return false;

  return true;
};
const findCurrentFollowUpRuntime = () => {
  if (typeof window === 'undefined') return null;
  const store = window.__chat365FacebookFollowUpRuntimes || {};
  return Object.values(store).find((runtime) => isRuntimeForCurrentSession(runtime)) || null;
};
const syncCurrentFollowUpRuntime = () => {
  followUpRuntime.value = findCurrentFollowUpRuntime();
  syncRuntimeTicker();
};
const handleFollowUpRuntimeChange = (event) => {
  const runtime = event?.detail || null;
  if (runtime && isRuntimeForCurrentSession(runtime)) {
    followUpRuntime.value = runtime;
    syncRuntimeTicker();
  }
};
const getFollowUpStageRuntime = (index) => {
  const stage = followUpRuntime.value?.stages?.[index];
  return stage && typeof stage === 'object' ? stage : null;
};
const getFollowUpStageStatus = (index) => {
  if (!followUpRuntime.value) return 'pending';
  return getFollowUpStageRuntime(index)?.status || 'pending';
};
const getAwayFollowUpRuntime = () => {
  const runtime = followUpRuntime.value?.awayFollowUp;
  return runtime && typeof runtime === 'object' ? runtime : null;
};
const getAwayFollowUpStatus = () => {
  if (!followUpRuntime.value) return 'pending';
  return getAwayFollowUpRuntime()?.status || 'pending';
};
const followUpStageStatusText = (status) => ({
  pending: '未开始',
  waiting: '等待中',
  sent: '已触发',
  skipped: '已跳过',
  stopped: '已终止',
  failed: '触发失败'
}[status] || '未开始');
const awayFollowUpStatusText = (status) => ({
  pending: '未开始',
  waiting: '等待中',
  sent: '已发送',
  skipped: '已跳过',
  stopped: '已终止',
  failed: '触发失败'
}[status] || '未开始');
const formatFollowUpTime = (value) => {
  const ts = Number(value) || 0;
  if (!ts) return '';
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const formatFollowUpRemaining = (value) => {
  const ts = Number(value) || 0;
  if (!ts) return '';
  const diff = Math.max(0, ts - runtimeNow.value);
  const totalSeconds = Math.ceil(diff / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};
const followUpStageRuntimeText = (index) => {
  const stage = getFollowUpStageRuntime(index);
  if (!stage) return '暂无触发记录';
  if (stage.status === 'sent') return `${formatFollowUpTime(stage.triggeredAt)} 自动发送`;
  if (stage.status === 'waiting') {
    if (stage.error === 'pending_auto_reply_waiting') return '自动回复发送中，稍后自动重试';
    if (stage.error === 'pending_retry') return '上一条发送状态同步中，稍后自动重试';
    if (stage.error === 'request_timeout') return '请求超时，稍后自动重试';
    const remaining = formatFollowUpRemaining(stage.scheduledAt);
    return remaining ? `预计 ${formatFollowUpTime(stage.scheduledAt)} 触发，剩余 ${remaining}` : '等待触发';
  }
  if (stage.status === 'skipped') return stage.error === 'offline_latest_only' ? '离线恢复时已跳过，补发最新阶段' : '该阶段未执行';
  if (stage.status === 'stopped') return '当前跟进序列已终止';
  if (stage.status === 'failed') return stage.error ? `失败：${stage.error}` : '触发失败';
  return '等待上一阶段完成';
};
const awayFollowUpRuntimeText = () => {
  const runtime = getAwayFollowUpRuntime();
  if (!runtime) return '暂无触发记录';
  if (runtime.status === 'sent') return `${formatFollowUpTime(runtime.triggeredAt)} 自动发送`;
  if (runtime.status === 'waiting') {
    const remaining = formatFollowUpRemaining(runtime.scheduledAt);
    if (runtime.error === 'pending_auto_reply_waiting') return '自动回复发送中，稍后自动重试';
    if (runtime.error === 'pending_retry') return '上一条发送状态同步中，稍后自动重试';
    if (runtime.error === 'request_timeout') return '请求超时，稍后自动重试';
    if (runtime.error === 'offline_waiting') {
      return remaining
        ? `离线等待中，预计 ${formatFollowUpTime(runtime.scheduledAt)} 触发，剩余 ${remaining}`
        : '离线等待中，联网后触发';
    }
    return remaining ? `预计 ${formatFollowUpTime(runtime.scheduledAt)} 触发，剩余 ${remaining}` : '等待触发';
  }
  if (runtime.status === 'skipped') return '该次未执行';
  if (runtime.status === 'stopped') return '当前中途离开跟进已终止';
  if (runtime.status === 'failed') return runtime.error ? `失败：${runtime.error}` : '触发失败';
  return '暂无触发记录';
};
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

const buildScriptGuideCacheIndexKey = (platform, sessionId) => [
  SCRIPT_GUIDE_CACHE_INDEX_PREFIX,
  String(platform || 'default_platform').trim() || 'default_platform',
  String(sessionId || 'default_session').trim() || 'default_session'
].join(':');

const updateScriptGuideCacheIndex = (identity) => {
  try {
    const indexKey = buildScriptGuideCacheIndexKey(identity.platform, identity.sessionId);
    const raw = localStorage.getItem(indexKey);
    const parsed = JSON.parse(raw || '[]');
    const current = Array.isArray(parsed) ? parsed : [];
    const next = [identity.configKey, identity.legacyConfigKey]
      .concat(current)
      .map((item) => String(item || '').trim())
      .filter((item, index, list) => item && list.indexOf(item) === index)
      .slice(0, 20);
    localStorage.setItem(indexKey, JSON.stringify(next));
  } catch (_) {}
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
  debugLog('payload', payload);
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
      autoReply: autoReply.value !== false,
      followUpRules: normalizeFollowUpRules(followUpRules.value)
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
  autoReply: autoReply.value !== false,
  followUpRules: normalizeFollowUpRules(followUpRules.value)
});
const getFollowUpRulesSignature = (rules = followUpRules.value) =>
  JSON.stringify(normalizeFollowUpRules(rules));
const hasWaitingFollowUp = () => (
  followUpRuntime.value?.stages?.some(stage => stage?.status === 'waiting')
  || followUpRuntime.value?.awayFollowUp?.status === 'waiting'
);
const hasFollowUpRulesChanged = () =>
  getFollowUpRulesSignature() !== savedFollowUpRulesSignature.value;
const confirmRestartWaitingFollowUp = async () => {
  if (!hasWaitingFollowUp() || !hasFollowUpRulesChanged()) return true;
  try {
    await Notification.alert({
      message: '当前有跟进任务正在等待触发，修改跟进配置后将按新配置从保存时间重新计时。',
      title: '确认重新计时',
      type: 'warning',
      confirmButtonText: '确认保存',
      closeOnClickModal: false,
      closeOnPressEscape: false,
      showClose: false
    });
    return true;
  } catch (_) {
    return false;
  }
};
const restartWaitingFollowUpAfterSave = (shouldRestart = false) => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(FOLLOW_UP_RULES_RESTART_EVENT, {
    detail: {
      restart: shouldRestart === true,
      sessionKey: followUpRuntime.value?.sessionKey || '',
      cardId: props.chatId,
      conversationId: props.conversationId || props.chatId,
      userId: getCurrentAccountCacheId()
    }
  }));
};

const saveScriptGuideCache = async (cachePayload = buildScriptGuideCachePayload()) => {
  if (!isValidWhatsappPhoneNumber(cachePayload?.whatsappAccount)) {
    return false;
  }
  const identity = getScriptGuideDbIdentity();
  const payloadSnapshot = JSON.parse(JSON.stringify(cachePayload));
  updateScriptGuideCacheIndex(identity);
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
      debugWarn('[scriptGuide] 保存人设话术缓存到 session.db 失败:', error);
    });
  return saveQueue;
};

const scheduleScriptGuideCacheSave = () => {
  if (autoSaveTimer) window.clearTimeout(autoSaveTimer);
  autoSaveTimer = window.setTimeout(() => {
    autoSaveTimer = null;
    const cachePayload = buildScriptGuideCachePayload();
    if (hasFollowUpRulesChanged() && savedFollowUpRulesSignature.value) {
      cachePayload.followUpRules = JSON.parse(savedFollowUpRulesSignature.value);
    }
    saveScriptGuideCache(cachePayload);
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
    debugWarn('[scriptGuide] 读取 session.db 人设话术缓存失败:', error);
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
      debugWarn('[scriptGuide] 返回当前会话失败:', result?.message || result);
    }
  } catch (error) {
    debugWarn('[scriptGuide] 返回当前会话异常:', error);
  }
};

const saveScriptGuide = async () => {
  if (isSaving.value) return;
  if (!validateWhatsappAccount(true)) return;
  const shouldRestartWaitingFollowUp = hasWaitingFollowUp() && hasFollowUpRulesChanged();
  const confirmed = await confirmRestartWaitingFollowUp();
  if (!confirmed) return;
  isSaving.value = true;
  if (autoSaveTimer) {
    window.clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
  try {
    const cachePayload = buildScriptGuideCachePayload();
    await saveScriptGuideCache(cachePayload);
    savedFollowUpRulesSignature.value = getFollowUpRulesSignature(cachePayload.followUpRules);
    restartWaitingFollowUpAfterSave(shouldRestartWaitingFollowUp);
    closePanel();
    if (cachePayload.autoReply === true) {
      await showAutoReplyReadyDialog();
      await returnToCurrentChatWindow();
    }
  } finally {
    isSaving.value = false;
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
    followUpRules.value = normalizeFollowUpRules(cache.followUpRules);
    savedFollowUpRulesSignature.value = getFollowUpRulesSignature(followUpRules.value);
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
  followUpRules.value = createDefaultFollowUpRules();
  savedFollowUpRulesSignature.value = getFollowUpRulesSignature(followUpRules.value);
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
    debugError('获取人设列表失败:', err);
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
    debugError('获取 activeCard 账号失败:', err);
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
    debugLog('scriptGuide 参数', params);
    // 4. 发送话术生成请求
    const res = await post('/app/agentChat/personaGuide', params, {
      showError: false,
      timeout: PERSONA_GUIDE_REQUEST_TIMEOUT_MS
    });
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
    debugError('获取人设话术指引失败:', err);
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
      debugError('Failed to copy text: ', err);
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
  FOLLOW_UP_RUNTIME_EVENTS.forEach((eventName) => window.addEventListener(eventName, handleFollowUpRuntimeChange));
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
  syncCurrentFollowUpRuntime();
  fetchPersonaList();
});
watch(() => [props.appUserId, props.conversationId, props.chatId, props.platform], async () => {
  await refreshCurrentAccountCacheId();
  await restoreScriptGuideCache();
  syncCurrentFollowUpRuntime();
  suggestions.value = [];
});
watch([selectedPersonaId, whatsappAccount, whatsappCountryCode, targetLanguage, autoReply], () => {
  scheduleScriptGuideCacheSave();
});
watch(followUpRules, () => {
  followUpRules.value.stages.forEach((stage, index) => {
    if (index > 0 && !isFollowUpStageAvailable(index) && stage.enabled) {
      stage.enabled = false;
    }
  });
}, { deep: true });
watch(hasWaitingFollowUpRuntime, () => {
  syncRuntimeTicker();
});
onBeforeUnmount(() => {
  if (autoSaveTimer) {
    window.clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
  stopRuntimeTicker();
  FOLLOW_UP_RUNTIME_EVENTS.forEach((eventName) => window.removeEventListener(eventName, handleFollowUpRuntimeChange));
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
        <div v-if="isPersonaFollowUpPlatform" class="follow-up-panel" :class="{ 'is-disabled': autoReply !== true }">
          <div class="follow-up-header">
            <div class="follow-up-row">
              <div class="follow-up-title">跟进规则设置</div>
              <el-switch
              v-model="followUpRules.enabled"
              class="custom-switch"
              active-color="#13ce66"
              inactive-color="#cbd5e1"
              :disabled="autoReply !== true"
            />
            </div>
             <div class="follow-up-desc">客户在指定时间内未回复时，按阶段自动触发预设跟进消息。</div>
          </div>

          <div class="follow-up-stages">
            <div
              v-for="(stage, index) in followUpRules.stages"
              :key="index"
              class="follow-up-stage"
              :class="{ 'is-disabled': followUpRulesDisabled || !isFollowUpStageAvailable(index) || !stage.enabled }"
            >
              <div class="stage-line" aria-hidden="true"></div>
              <div class="stage-main">
                <div class="stage-top">
                  <div>
                    <div class="stage-title">阶段 {{ index + 1 }}</div>
                    <div class="stage-desc" v-if="index === 0">客户未回复后触发</div>
                    <div class="stage-desc" v-else>阶段 {{ index }} 触发后，客户仍未回复</div>
                  </div>
                  <el-switch
                    v-model="stage.enabled"
                    active-color="#13ce66"
                    inactive-color="#cbd5e1"
                    :disabled="!isFollowUpStageAvailable(index)"
                  />
                </div>
                <div class="stage-time-row">
                  <span>触发时间</span>
                  <div class="time-control-group">
                    <el-input-number
                      v-model="stage.delay"
                      :min="1"
                      :max="999"
                      :step="1"
                      size="small"
                      controls-position="right"
                      :disabled="followUpRulesDisabled || !isFollowUpStageAvailable(index) || !stage.enabled"
                    />
                    <el-select
                      v-model="stage.unit"
                      size="small"
                      class="stage-unit-select"
                      :disabled="followUpRulesDisabled || !isFollowUpStageAvailable(index) || !stage.enabled"
                    >
                      <el-option label="分钟" value="minute" />
                      <el-option label="小时" value="hour" />
                    </el-select>
                  </div>
                </div>
                <div
                  class="stage-runtime"
                  :class="`is-${getFollowUpStageStatus(index)}`"
                >
                  <span class="stage-runtime-dot" aria-hidden="true"></span>
                  <div class="stage-runtime-copy">
                    <div class="stage-runtime-title">
                      {{ followUpStageStatusText(getFollowUpStageStatus(index)) }}
                    </div>
                    <div class="stage-runtime-desc">
                      {{ followUpStageRuntimeText(index) }}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="away-follow-up" :class="{ 'is-disabled': followUpRulesDisabled || !followUpRules.awayFollowUp.enabled }">
            <div class="away-follow-up-top">
              <div>
                <div class="stage-title">中途离开跟进</div>
               
              </div>
              <el-switch
                v-model="followUpRules.awayFollowUp.enabled"
                active-color="#13ce66"
                inactive-color="#cbd5e1"
                :disabled="followUpRulesDisabled"
              />
            </div>
             <div class="stage-desc">座席主动发送消息后，客户长时间未回复时自动发送一条预设消息。</div>
            <div class="stage-time-row">
              <span>离开时间</span>
              <div class="time-control-group">
                <el-input-number
                  v-model="followUpRules.awayFollowUp.delay"
                  :min="1"
                  :max="999"
                  :step="1"
                  size="small"
                  controls-position="right"
                  :disabled="followUpRulesDisabled || !followUpRules.awayFollowUp.enabled"
                />
                <el-select
                  v-model="followUpRules.awayFollowUp.unit"
                  size="small"
                  class="stage-unit-select"
                  :disabled="followUpRulesDisabled || !followUpRules.awayFollowUp.enabled"
                >
                  <el-option label="分钟" value="minute" />
                  <el-option label="小时" value="hour" />
                </el-select>
              </div>
            </div>
            <div
              class="stage-runtime"
              :class="`is-${getAwayFollowUpStatus()}`"
            >
              <span class="stage-runtime-dot" aria-hidden="true"></span>
              <div class="stage-runtime-copy">
                <div class="stage-runtime-title">
                  {{ awayFollowUpStatusText(getAwayFollowUpStatus()) }}
                </div>
                <div class="stage-runtime-desc">
                  {{ awayFollowUpRuntimeText() }}
                </div>
              </div>
            </div>
          </div>

          <div class="advanced-follow-up">
            <div class="advanced-title">高级策略配置</div>
            <div class="advanced-column">
              <div class="advanced-row">
                <div class="advanced-label">断网/离线补发</div>
                <el-switch
                  v-model="followUpRules.offlineResend"
                  active-color="#13ce66"
                  inactive-color="#cbd5e1"
                  :disabled="followUpRulesDisabled"
                />
              </div>
            </div>
              <div class="advanced-desc">重新联网后补发离线期间错过的跟进消息。</div>
            <div class="termination-box" :class="{ 'is-disabled': followUpRulesDisabled }">
              <div class="advanced-label">终止跟进条件</div>
              <el-checkbox-group
                v-model="followUpRules.terminationConditions"
                :disabled="followUpRulesDisabled"
                class="termination-options"
              >
                <el-checkbox label="customerMessage">收到客户任意新消息</el-checkbox>
                <el-checkbox label="agentManualMessage">座席人工手动发送消息</el-checkbox>
              </el-checkbox-group>
            </div>
            <div class="follow-up-tip">
              <el-icon class="guide-tip-icon"><InfoFilled /></el-icon>
              <span>每次收到客户新消息，当前跟进序列将停止，避免继续打扰已开始互动的客户。</span>
            </div>
          </div>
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
      <el-button type="primary" :loading="isSaving" :disabled="isSaving" @click="saveScriptGuide">保存</el-button>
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
.follow-up-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  background: #ffffff;
  transition: opacity 0.2s ease, background 0.2s ease;
}
.follow-up-panel.is-disabled {
  background: #f8fafc;
  opacity: 0.72;
}
.follow-up-header {
  position: relative;
}
.stage-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.advanced-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.follow-up-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.follow-up-title,
.advanced-title {
  font-size: 13px;
  font-weight: 600;
  color: #1f2937;
  text-align: left;
}
.follow-up-desc,
.stage-desc,
.advanced-desc {
  margin-top: 3px;
  font-size: 12px;
  line-height: 17px;
  color: #64748b;
  text-align: left;
}
.follow-up-stages {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.follow-up-stage {
  position: relative;
  display: flex;
  gap: 10px;
  padding: 10px;
  border: 1px solid #eef2f7;
  border-radius: 6px;
  background: #fbfdff;
}
.follow-up-stage.is-disabled {
  color: #94a3b8;
  background: #f8fafc;
}
.follow-up-stage.is-disabled .stage-title,
.follow-up-stage.is-disabled .stage-desc,
.follow-up-stage.is-disabled .stage-time-row {
  color: #94a3b8;
}
.away-follow-up {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px;
  border: 1px solid #eef2f7;
  border-radius: 6px;
  background: #fbfdff;
}
.away-follow-up.is-disabled {
  color: #94a3b8;
  background: #f8fafc;
}
.away-follow-up.is-disabled .stage-title,
.away-follow-up.is-disabled .stage-desc,
.away-follow-up.is-disabled .stage-time-row {
  color: #94a3b8;
}
.away-follow-up-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.stage-line {
  width: 2px;
  border-radius: 999px;
  background: #fed7aa;

}
.stage-main {
  flex: 1;
  min-width: 0;
}
.stage-title {
  font-size: 12px;
  font-weight: 600;
  color: #334155;
  text-align: left;
}
.stage-time-row {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  font-size: 12px;
  color: #475569;
}
.stage-time-row > span {
  line-height: 16px;
  text-align: left;
}
.time-control-group {
  --time-control-height: 28px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 76px;
  align-items: stretch;
  width: 100%;
  height: var(--time-control-height);
  min-width: 0;
}
.time-control-group :deep(.el-input-number--small) {
  align-self: stretch;
  width: 100%;
  min-width: 0;
  height: var(--time-control-height) !important;
  line-height: var(--time-control-height) !important;
  box-sizing: border-box;
}
.time-control-group :deep(.el-input-number .el-input) {
  height: var(--time-control-height) !important;
  line-height: var(--time-control-height) !important;
}
.time-control-group :deep(.el-input-number .el-input__wrapper) {
  min-height: var(--time-control-height) !important;
  height: var(--time-control-height) !important;
  line-height: var(--time-control-height) !important;
  padding-top: 0;
  padding-bottom: 0;
  border-radius: 4px 0 0 4px;
  box-sizing: border-box;
  box-shadow: 0 0 0 1px #dcdfe6 inset;
}
.time-control-group :deep(.el-input-number .el-input__inner) {
  height: calc(var(--time-control-height) - 2px) !important;
  line-height: calc(var(--time-control-height) - 2px) !important;
}
.time-control-group :deep(.el-input-number__increase),
.time-control-group :deep(.el-input-number__decrease) {
  height: calc((var(--time-control-height) - 2px) / 2) !important;
  line-height: calc((var(--time-control-height) - 2px) / 2) !important;
  box-sizing: border-box;
}
.time-control-group :deep(.el-input-number .el-input__wrapper:hover),
.time-control-group :deep(.el-input-number .el-input__wrapper.is-focus) {
  position: relative;
  z-index: 1;
  box-shadow: 0 0 0 1px #409eff inset;
}
.stage-unit-select {
  align-self: stretch;
  width: 100%;
  margin-left: -1px;
  height: var(--time-control-height) !important;
  line-height: var(--time-control-height) !important;
  box-sizing: border-box;
}
.stage-unit-select :deep(.el-input) {
  height: var(--time-control-height) !important;
  line-height: var(--time-control-height) !important;
}
.stage-unit-select :deep(.el-input__wrapper),
.stage-unit-select :deep(.el-select__wrapper) {
  min-height: var(--time-control-height) !important;
  height: var(--time-control-height) !important;
  line-height: var(--time-control-height) !important;
  padding-top: 0;
  padding-bottom: 0;
  border-radius: 0 4px 4px 0;
  box-sizing: border-box;
  box-shadow: 0 0 0 1px #dcdfe6 inset;
}
.stage-unit-select :deep(.el-input__inner) {
  height: calc(var(--time-control-height) - 2px) !important;
  line-height: calc(var(--time-control-height) - 2px) !important;
}
.stage-unit-select :deep(.el-input__wrapper:hover),
.stage-unit-select :deep(.el-input__wrapper.is-focus),
.stage-unit-select :deep(.el-select__wrapper:hover),
.stage-unit-select :deep(.el-select__wrapper.is-focused) {
  position: relative;
  z-index: 1;
  box-shadow: 0 0 0 1px #409eff inset;
}
.stage-runtime {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: 6px;
  background: #f8fafc;
  color: #64748b;
}
.stage-runtime-dot {
  width: 8px;
  height: 8px;
  margin-top: 4px;
  border-radius: 50%;
  background: #cbd5e1;
  box-shadow: 0 0 0 3px rgba(203, 213, 225, 0.2);
}
.stage-runtime-copy {
  flex: 1;
  min-width: 0;
}
.stage-runtime-title {
  font-size: 12px;
  font-weight: 600;
  line-height: 16px;
  text-align: left;
}
.stage-runtime-desc {
  margin-top: 2px;
  font-size: 12px;
  line-height: 16px;
  text-align: left;
  word-break: break-word;
}
.stage-runtime.is-waiting {
  background: #eff6ff;
  color: #1d4ed8;
}
.stage-runtime.is-waiting .stage-runtime-dot {
  background: #3b82f6;
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.18);
}
.stage-runtime.is-sent {
  background: #ecfdf5;
  color: #047857;
}
.stage-runtime.is-sent .stage-runtime-dot {
  background: #10b981;
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.18);
}
.stage-runtime.is-skipped,
.stage-runtime.is-stopped {
  background: #fff7ed;
  color: #c2410c;
}
.stage-runtime.is-skipped .stage-runtime-dot,
.stage-runtime.is-stopped .stage-runtime-dot {
  background: #f97316;
  box-shadow: 0 0 0 3px rgba(249, 115, 22, 0.18);
}
.stage-runtime.is-failed {
  background: #fef2f2;
  color: #b91c1c;
}
.stage-runtime.is-failed .stage-runtime-dot {
  background: #ef4444;
  box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.18);
}
.advanced-follow-up {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 2px;
}
.advanced-label {
  font-size: 12px;
  font-weight: 600;
  color: #334155;
  text-align: left;
}
.termination-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border-radius: 6px;
  background: #f8fafc;
}
.termination-box.is-disabled .advanced-label {
  color: #94a3b8;
}
.termination-options {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.termination-options :deep(.el-checkbox) {
  height: auto;
  margin-right: 0;
  color: #475569;
  white-space: normal;
}
.follow-up-tip {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 4px;
  background: #eff6ff;
  color: #1d4ed8;
  font-size: 12px;
  line-height: 18px;
}
.follow-up-tip span {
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
