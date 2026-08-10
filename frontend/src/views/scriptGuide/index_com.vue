<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ipc } from '@/utils/ipcRenderer';
import Notification from '@/utils/notification';
import { post, get } from '@/utils/request';
import { ChatLineRound, CopyDocument, Promotion, Edit, InfoFilled } from '@element-plus/icons-vue';
import { VueTelInput } from 'vue-tel-input';
import 'vue-tel-input/vue-tel-input.css';
import MessageTip from '@/views/components/MessageTip.vue';
import { hydrateReferenceDataFromMainCache, loadTranslationLanguageList } from '@/utils/referenceDataRemote';
import {
  fetchConversationHistory,
  getTenantAccountId,
  isValidWhatsappPhone,
  loadScriptGuideConfig,
  normalizePlatform,
  normalizeWhatsappPhone,
  saveScriptGuideConfig,
  extractSuggestions,
  scriptGuideIpc,
} from '@/utils/scriptGuideCom';

const props = defineProps({
  chatId: { type: String, required: true },
  conversationId: { type: String, default: '' },
  platform: { type: String, default: 'X' },
  appUserId: { type: String, default: '' },
  guideTipTitle: { type: String, default: '' },
});

const emit = defineEmits(['close']);
const messageTipRef = ref(null);

const isLoading = ref(false);
const isGenerating = ref(false);
const personaList = ref([]);
const selectedPersonaId = ref('');
const targetLanguage = ref('en');
const whatsappAccount = ref('');
const whatsappAccountError = ref('');
const autoReply = ref(true);
const whatsappCountryCode = ref('');
const whatsappTelInputKey = ref(0);
const lastValidWhatsappAccount = ref('');
const lastValidWhatsappCountryCode = ref('');
const suggestions = ref([]);
const languageList = ref([]);

let autoSaveTimer = null;
let runtimeTicker = null;

const VALID_TERMINATION_CONDITIONS = ['customerMessage', 'agentManualMessage'];
const FOLLOW_UP_RUNTIME_EVENTS = ['x-follow-up-runtime-change', 'zalo-follow-up-runtime-change'];
const createDefaultFollowUpRules = () => ({
  enabled: true,
  stages: [
    { enabled: true, delay: 5, unit: 'minute' },
    { enabled: true, delay: 10, unit: 'minute' },
    { enabled: true, delay: 20, unit: 'minute' },
  ],
  offlineResend: true,
  resendPolicy: 'latestOnly',
  timingMode: 'afterPreviousStageSent',
  awayFollowUp: {
    enabled: false,
    delay: 30,
    unit: 'minute',
  },
  terminationConditions: VALID_TERMINATION_CONDITIONS,
});
const normalizeFollowUpRules = (value = {}) => {
  const defaults = createDefaultFollowUpRules();
  const sourceStages = Array.isArray(value?.stages) ? value.stages : [];
  const awayDelay = Number(value?.awayFollowUp?.delay);
  const terminationConditions = Array.isArray(value?.terminationConditions)
    ? value.terminationConditions.filter((item) => VALID_TERMINATION_CONDITIONS.includes(item))
    : defaults.terminationConditions;
  return {
    enabled: value?.enabled !== false,
    stages: defaults.stages.map((stage, index) => {
      const source = sourceStages[index] || {};
      const delay = Number(source.delay);
      return {
        enabled: source.enabled !== false,
        delay: Number.isFinite(delay) && delay > 0 ? delay : stage.delay,
        unit: source.unit === 'hour' ? 'hour' : 'minute',
      };
    }),
    offlineResend: value?.offlineResend !== false,
    resendPolicy: 'latestOnly',
    timingMode: 'afterPreviousStageSent',
    awayFollowUp: {
      enabled: value?.awayFollowUp?.enabled === true,
      delay: Number.isFinite(awayDelay) && awayDelay > 0 ? awayDelay : defaults.awayFollowUp.delay,
      unit: value?.awayFollowUp?.unit === 'hour' ? 'hour' : 'minute',
    },
    terminationConditions,
  };
};

const followUpRules = ref(createDefaultFollowUpRules());
const followUpRuntime = ref(null);
const runtimeNow = ref(Date.now());

const guideTipText = computed(() => String(props.guideTipTitle || '').trim());
const sessionId = computed(() => String(props.conversationId || '').trim());
const normalizedPlatform = computed(() => normalizePlatform(props.platform));
const tenantAccountId = computed(() => getTenantAccountId());
const resolvedAppUserId = computed(() => String(props.appUserId || 'default_user').trim() || 'default_user');
const showManualPanel = computed(() => autoReply.value !== true);
const followUpRulesDisabled = computed(() => autoReply.value !== true || followUpRules.value.enabled !== true);
const hasWaitingFollowUpRuntime = computed(() => {
  const stages = Array.isArray(followUpRuntime.value?.stages) ? followUpRuntime.value.stages : [];
  return stages.some((stage) => stage?.status === 'waiting') || followUpRuntime.value?.awayFollowUp?.status === 'waiting';
});

const normalizeRuntimeText = (value) => String(value == null ? '' : value).trim();
const isRuntimeForCurrentSession = (runtime = {}) => {
  const runtimePlatform = normalizeRuntimeText(runtime.platform).toLowerCase();
  if (runtimePlatform && runtimePlatform !== normalizedPlatform.value.toLowerCase()) return false;
  const runtimeConversationId = normalizeRuntimeText(runtime.conversationId);
  const currentConversationId = normalizeRuntimeText(props.conversationId || props.chatId);
  if (!runtimeConversationId || !currentConversationId || runtimeConversationId !== currentConversationId) return false;
  const runtimeCardId = normalizeRuntimeText(runtime.cardId);
  if (runtimeCardId && props.chatId && runtimeCardId !== normalizeRuntimeText(props.chatId)) return false;
  const runtimeUserId = normalizeRuntimeText(runtime.userId);
  if (runtimeUserId && props.appUserId && runtimeUserId !== normalizeRuntimeText(props.appUserId)) return false;
  return true;
};
const findCurrentFollowUpRuntime = () => {
  if (typeof window === 'undefined') return null;
  const store = window.__chat365FacebookFollowUpRuntimes || {};
  return Object.values(store).find((runtime) => isRuntimeForCurrentSession(runtime)) || null;
};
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
const isFollowUpStageAvailable = (index) => {
  if (autoReply.value !== true || followUpRules.value.enabled !== true) return false;
  if (index <= 0) return true;
  return followUpRules.value.stages.slice(0, index).every((stage) => stage?.enabled === true);
};
const followUpStatusText = (status) => ({
  pending: '未开始',
  waiting: '等待中',
  sent: '已发送',
  failed: '失败',
  stopped: '已停止',
  skipped: '已跳过',
})[status] || '未开始';
const formatFollowUpTime = (value) => {
  const ts = Number(value) || 0;
  if (!ts) return '';
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const formatFollowUpRemaining = (value) => {
  const diff = Math.max(0, Number(value) - runtimeNow.value);
  if (!diff) return '';
  const minutes = Math.floor(diff / 60000);
  const seconds = Math.ceil((diff % 60000) / 1000);
  return minutes > 0 ? `${minutes}分${seconds}秒` : `${seconds}秒`;
};
const getFollowUpStageRuntime = (index) => followUpRuntime.value?.stages?.[index] || null;
const getFollowUpStageStatus = (index) => getFollowUpStageRuntime(index)?.status || 'pending';
const getFollowUpStageRuntimeText = (index) => {
  const stage = getFollowUpStageRuntime(index);
  if (!stage) return '暂无触发记录';
  if (stage.status === 'sent') return `${formatFollowUpTime(stage.triggeredAt)} 自动发送`;
  if (stage.status === 'waiting') {
    const remaining = formatFollowUpRemaining(stage.scheduledAt);
    return remaining ? `预计 ${formatFollowUpTime(stage.scheduledAt)} 触发，剩余 ${remaining}` : '等待触发';
  }
  if (stage.status === 'failed') return stage.error || '发送失败';
  if (stage.status === 'stopped') return '当前跟进序列已终止';
  return '暂无触发记录';
};
const getAwayFollowUpStatus = () => followUpRuntime.value?.awayFollowUp?.status || 'pending';
const getAwayFollowUpRuntimeText = () => {
  const runtime = followUpRuntime.value?.awayFollowUp;
  if (!runtime) return '暂无触发记录';
  if (runtime.status === 'sent') return `${formatFollowUpTime(runtime.triggeredAt)} 自动发送`;
  if (runtime.status === 'waiting') {
    const remaining = formatFollowUpRemaining(runtime.scheduledAt);
    return remaining ? `预计 ${formatFollowUpTime(runtime.scheduledAt)} 触发，剩余 ${remaining}` : '等待触发';
  }
  if (runtime.status === 'failed') return runtime.error || '发送失败';
  if (runtime.status === 'stopped') return '当前中途离开跟进已终止';
  return '暂无触发记录';
};

const getWhatsappAccountForCache = () => {
  const phone = normalizeWhatsappPhone(whatsappAccount.value);
  if (isValidWhatsappPhone(phone)) {
    lastValidWhatsappAccount.value = phone;
    lastValidWhatsappCountryCode.value = String(whatsappCountryCode.value || '').trim().toUpperCase();
    return phone;
  }
  return lastValidWhatsappAccount.value;
};

const getWhatsappCountryCodeForCache = () => {
  const phone = normalizeWhatsappPhone(whatsappAccount.value);
  if (isValidWhatsappPhone(phone)) {
    return String(whatsappCountryCode.value || '').trim().toUpperCase();
  }
  return lastValidWhatsappCountryCode.value;
};

const buildCachePayload = () => ({
  selectedPersonaId: selectedPersonaId.value || '',
  whatsappAccount: getWhatsappAccountForCache(),
  whatsappCountryCode: getWhatsappCountryCodeForCache(),
  targetLanguage: targetLanguage.value || 'en',
  autoReply: autoReply.value === true,
  followUpRules: normalizeFollowUpRules(followUpRules.value),
});

const validateWhatsappAccount = (showTip = false) => {
  const value = String(whatsappAccount.value || '').trim();
  if (!value) {
    whatsappAccountError.value = 'whatsApp 账号必填';
  } else if (!isValidWhatsappPhone(value)) {
    whatsappAccountError.value = '请输入 +区号+号码 格式的 WhatsApp 手机号';
  } else {
    whatsappAccountError.value = '';
  }
  if (whatsappAccountError.value && showTip) {
    Notification.message({ message: whatsappAccountError.value, type: 'warning' });
  }
  return !whatsappAccountError.value;
};

const scheduleAutoSave = () => {
  if (autoSaveTimer) window.clearTimeout(autoSaveTimer);
  autoSaveTimer = window.setTimeout(async () => {
    autoSaveTimer = null;
    if (!validateWhatsappAccount(false)) return;
    await saveScriptGuideConfig(ipc, {
      platform: normalizedPlatform.value,
      tenantAccountId: tenantAccountId.value,
      appUserId: resolvedAppUserId.value,
      sessionId: sessionId.value,
      config: buildCachePayload(),
    });
  }, 300);
};

const restoreCache = async () => {
  lastValidWhatsappAccount.value = '';
  lastValidWhatsappCountryCode.value = '';
  if (!sessionId.value) return;

  const res = await loadScriptGuideConfig(ipc, {
    platform: normalizedPlatform.value,
    tenantAccountId: tenantAccountId.value,
    appUserId: resolvedAppUserId.value,
    sessionId: sessionId.value,
  });
  const cache = res?.config;
  if (cache) {
    const restored = normalizeWhatsappPhone(cache.whatsappAccount || '');
    selectedPersonaId.value = String(cache.selectedPersonaId || '');
    whatsappAccount.value = isValidWhatsappPhone(restored) ? restored : '';
    lastValidWhatsappAccount.value = whatsappAccount.value;
    whatsappCountryCode.value = String(cache.whatsappCountryCode || '').trim().toUpperCase();
    lastValidWhatsappCountryCode.value = whatsappAccount.value ? whatsappCountryCode.value : '';
    targetLanguage.value = String(cache.targetLanguage || 'en');
    autoReply.value = cache.autoReply === true;
    followUpRules.value = normalizeFollowUpRules(cache.followUpRules);
    whatsappAccountError.value = '';
    whatsappTelInputKey.value += 1;
    return;
  }

  selectedPersonaId.value = personaList.value[0]?.personaId || '';
  whatsappAccount.value = '';
  whatsappCountryCode.value = '';
  targetLanguage.value = 'en';
  autoReply.value = true;
  followUpRules.value = createDefaultFollowUpRules();
  whatsappAccountError.value = '';
  whatsappTelInputKey.value += 1;
};

const fetchPersonaList = async () => {
  isLoading.value = true;
  try {
    const res = await get('/app/persona/list', { showError: false });
    if (res?.code === 200) {
      personaList.value = res.data || [];
      if (!selectedPersonaId.value && personaList.value.length > 0) {
        selectedPersonaId.value = personaList.value[0].personaId;
      }
    }
  } catch (err) {
    console.error('[index_com] fetch persona list failed:', err);
    messageTipRef.value?.show('获取人设列表失败', 'error');
  } finally {
    isLoading.value = false;
  }
};

const handleSave = async () => {
  if (!sessionId.value) {
    Notification.message({ message: '请先选择一个会话', type: 'warning' });
    return;
  }
  if (!validateWhatsappAccount(true)) return;
  if (autoSaveTimer) {
    window.clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
  const res = await saveScriptGuideConfig(ipc, {
    platform: normalizedPlatform.value,
    tenantAccountId: tenantAccountId.value,
    appUserId: resolvedAppUserId.value,
    sessionId: sessionId.value,
    config: buildCachePayload(),
  });
  if (!res?.success) {
    messageTipRef.value?.show(res?.message || '保存失败', 'error');
    return;
  }
  Notification.message({ type: 'success', message: '已保存' });
};

const handleGetPersonaGuide = async () => {
  if (!selectedPersonaId.value) {
    Notification.message({ message: '请先选择一个人设', type: 'warning' });
    return;
  }
  if (!validateWhatsappAccount(true)) return;
  if (!sessionId.value) return;

  isGenerating.value = true;
  suggestions.value = [];
  try {
    const history = await fetchConversationHistory(ipc, {
      platform: normalizedPlatform.value,
      cardId: props.chatId,
      limit: 10,
    });
    const params = {
      appId: normalizedPlatform.value,
      appUserId: resolvedAppUserId.value,
      appSessionId: sessionId.value,
      whatsappNum: normalizeWhatsappPhone(whatsappAccount.value),
      personaId: selectedPersonaId.value,
      targetLanguage: targetLanguage.value,
      history,
    };
    const res = await post('/app/agentChat/personaGuide', params, { showError: false });
    if (res?.code === 200) {
      const next = extractSuggestions(res.data);
      suggestions.value = next;
      if (!next.length) messageTipRef.value?.show('未返回有效的话术指引', 'warning');
    } else {
      messageTipRef.value?.show(res?.msg || '获取话术指引失败', 'error');
    }
  } catch (err) {
    messageTipRef.value?.show(`获取指引失败: ${err.message || String(err)}`, 'error');
  } finally {
    isGenerating.value = false;
  }
};

const handleCopy = (text) => {
  if (!text) return;
  navigator.clipboard?.writeText(text).then(() => {
    Notification.message({ message: '已复制到剪贴板', type: 'success' });
  }).catch(() => {
    Notification.message({ message: '复制失败', type: 'error' });
  });
};

const handleApplyToDraft = async (text) => {
  const res = await ipc.invoke(scriptGuideIpc.applyDraft, { cardId: props.chatId, text });
  messageTipRef.value?.show(
    res?.success ? '已成功填入输入框' : '填入失败，请确保聊天窗口正常载入',
    res?.success ? 'success' : 'error',
  );
};

const handleSendImmediate = (text) => {
  ipc.invoke(scriptGuideIpc.sendMessage, {
    cardId: props.chatId,
    platform: normalizedPlatform.value,
    text,
    immediate: true,
  }).catch((error) => {
    console.warn('[index_com] send immediate failed:', error);
  });
};

onMounted(async () => {
  FOLLOW_UP_RUNTIME_EVENTS.forEach((eventName) => window.addEventListener(eventName, handleFollowUpRuntimeChange));
  const cached = await hydrateReferenceDataFromMainCache();
  if (cached.langs?.length) languageList.value = cached.langs;
  else {
    try {
      const list = await loadTranslationLanguageList();
      if (list?.length) languageList.value = list;
    } catch (_) {}
  }
  await fetchPersonaList();
  await restoreCache();
  syncCurrentFollowUpRuntime();
});

watch(
  () => [props.conversationId, props.appUserId, props.platform],
  async () => {
    if (autoSaveTimer) {
      window.clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
    }
    suggestions.value = [];
    await restoreCache();
    syncCurrentFollowUpRuntime();
  },
);

watch([selectedPersonaId, whatsappAccount, whatsappCountryCode, targetLanguage, autoReply, followUpRules], () => {
  if (sessionId.value) scheduleAutoSave();
}, { deep: true });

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
        <span class="platform-badge" v-if="platform">{{ normalizedPlatform }}</span>
      </div>
      <button class="panel-close" type="button" @click="emit('close')">&times;</button>
    </div>
    <MessageTip ref="messageTipRef" top="60px" />
    <template v-if="sessionId">
      <div class="panel-body">
        <div class="config-section" v-loading="isLoading" element-loading-text="加载人设列表中...">
          <div class="config-row">
            <div class="field-label">选择人设</div>
            <el-select v-model="selectedPersonaId" placeholder="请选择对应人设" class="custom-select">
              <el-option
                v-for="item in personaList"
                :key="item.personaId"
                :label="item.personaName || item.name || item.personaId"
                :value="item.personaId"
              >
                <div class="persona-option-item">
                  <el-icon class="option-icon"><ChatLineRound /></el-icon>
                  <span>{{ item.personaName || item.name || item.personaId }}</span>
                </div>
              </el-option>
            </el-select>
          </div>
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
              :input-options="{ placeholder: '请输入 +区号+号码', showDialCode: true }"
              :dropdown-options="{ showDialCodeInList: true, showDialCodeInSelection: true, showFlags: true, showSearchBox: true }"
              @blur="validateWhatsappAccount(false)"
            />
            <div v-if="whatsappAccountError" class="field-error">{{ whatsappAccountError }}</div>
          </div>
          <div class="config-row">
            <div class="field-label">输出语言</div>
            <el-select v-model="targetLanguage" filterable class="custom-select">
              <el-option v-for="lang in languageList" :key="lang.code" :label="lang.displayName" :value="lang.code" />
            </el-select>
          </div>
          <div class="config-row">
            <div class="field-label required">自动回复设置</div>
            <el-switch v-model="autoReply" active-text="开启" inactive-text="关闭" />
          </div>
          <div v-if="guideTipText" class="guide-tip">
            <el-icon class="guide-tip-icon"><InfoFilled /></el-icon>
            <span>{{ guideTipText }}</span>
          </div>
          <div class="follow-up-panel" :class="{ 'is-disabled': autoReply !== true }">
            <div class="follow-up-header">
              <div class="follow-up-title">跟进规则设置</div>
              <el-switch
                v-model="followUpRules.enabled"
                active-color="#13ce66"
                inactive-color="#cbd5e1"
                :disabled="autoReply !== true"
              />
            </div>
            <div class="follow-up-desc">客户在指定时间内未回复时，按阶段自动触发预设跟进消息。</div>
            <div class="follow-up-stages">
              <div
                v-for="(stage, index) in followUpRules.stages"
                :key="index"
                class="follow-up-stage"
                :class="{ 'is-disabled': followUpRulesDisabled || !isFollowUpStageAvailable(index) || !stage.enabled }"
              >
                <div class="stage-top">
                  <div>
                    <div class="stage-title">阶段 {{ index + 1 }}</div>
                    <div class="stage-desc">上一阶段触发后，客户仍未回复</div>
                  </div>
                  <el-switch
                    v-model="stage.enabled"
                    :disabled="!isFollowUpStageAvailable(index)"
                    active-color="#13ce66"
                    inactive-color="#cbd5e1"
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
                <div class="runtime-pill" :class="`is-${getFollowUpStageStatus(index)}`">
                  <span>{{ followUpStatusText(getFollowUpStageStatus(index)) }}</span>
                  <em>{{ getFollowUpStageRuntimeText(index) }}</em>
                </div>
              </div>
            </div>
            <div class="away-follow-up" :class="{ 'is-disabled': followUpRulesDisabled || !followUpRules.awayFollowUp.enabled }">
              <div class="stage-top">
                <div>
                  <div class="stage-title">中途离开跟进</div>
                  <div class="stage-desc">座席主动发送消息后，客户长时间未回复时自动发送。</div>
                </div>
                <el-switch
                  v-model="followUpRules.awayFollowUp.enabled"
                  active-color="#13ce66"
                  inactive-color="#cbd5e1"
                  :disabled="followUpRulesDisabled"
                />
              </div>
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
              <div class="runtime-pill" :class="`is-${getAwayFollowUpStatus()}`">
                <span>{{ followUpStatusText(getAwayFollowUpStatus()) }}</span>
                <em>{{ getAwayFollowUpRuntimeText() }}</em>
              </div>
            </div>
            <div class="advanced-follow-up">
              <el-checkbox v-model="followUpRules.offlineResend" :disabled="followUpRulesDisabled">
                断网/离线补发
              </el-checkbox>
              <div class="termination-box" :class="{ 'is-disabled': followUpRulesDisabled }">
                <div class="advanced-label">终止跟进条件</div>
                <el-checkbox-group v-model="followUpRules.terminationConditions" :disabled="followUpRulesDisabled">
                  <el-checkbox label="customerMessage">收到客户任意新消息</el-checkbox>
                  <el-checkbox label="agentManualMessage">座席人工手动发送消息</el-checkbox>
                </el-checkbox-group>
              </div>
            </div>
          </div>
          <div v-if="showManualPanel" class="action-btn-row">
            <el-button type="primary" class="generate-btn" :loading="isGenerating" @click="handleGetPersonaGuide">
              {{ isGenerating ? '正在精准匹配话术...' : '分析上下文并获取指引' }}
            </el-button>
          </div>
        </div>
        <div v-if="showManualPanel" class="result-section">
          <div class="section-title">
            <span>推荐回复话术</span>
          </div>
          <el-scrollbar class="result-scrollbar">
            <div v-if="suggestions.length" class="suggestions-list">
              <div v-for="(text, index) in suggestions" :key="index" class="suggestion-card">
                <div class="suggestion-text">{{ text }}</div>
                <div class="suggestion-actions">
                  <el-button circle size="small" :icon="CopyDocument" @click="handleCopy(text)" />
                  <el-button circle size="small" type="warning" :icon="Edit" @click="handleApplyToDraft(text)" />
                  <el-button circle size="small" type="success" :icon="Promotion" @click="handleSendImmediate(text)" />
                  
                </div>
              </div>
            </div>
            <div v-else class="empty-guide-state">
              <p class="empty-text">选择人设并点击上方按钮获取专属话术指引</p>
            </div>
          </el-scrollbar>
        </div>
      </div>
      <div class="panel-action">
        <el-button @click="emit('close')">关闭</el-button>
        <el-button type="primary" @click="handleSave">保存</el-button>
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
.script-guide-panel { display: flex; flex-direction: column; height: 100%; width: 100%; background: #fff; }
.panel-header { padding: 14px 18px; display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #f1f2f6; }
.panel-title { display: flex; align-items: center; gap: 8px; font-size: 16px; font-weight: 600; }
.star-sparkle { color: #f97316; }
.platform-badge { font-size: 12px; background: #ffedd5; color: #ea580c; padding: 4px 10px; border-radius: 4px; }
.panel-close { border: none; background: transparent; font-size: 22px; color: #a0aec0; cursor: pointer; }
.panel-body { flex: 1; display: flex; flex-direction: column; min-height: 0; overflow: auto; }
.panel-action { display: flex; justify-content: flex-end; gap: 10px; padding: 12px 18px; border-top: 1px solid #e2e8f0; }
.config-section { padding: 16px 18px; display: flex; flex-direction: column; gap: 14px; }
.config-row { display: flex; flex-direction: column; gap: 6px; }
.field-label { font-size: 12px; font-weight: 600; color: #666; }
.field-label.required::after { content: '*'; color: #f56c6c; margin-left: 4px; }
.field-error { font-size: 12px; color: #f56c6c; }
.guide-tip { display: flex; gap: 6px; padding: 8px 10px; border-radius: 4px; background: #fff7ed; color: #c2410c; font-size: 12px; }
.follow-up-panel { border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px; display: flex; flex-direction: column; gap: 10px; background: #fff; }
.follow-up-panel.is-disabled { opacity: 0.78; }
.follow-up-header, .stage-top, .stage-time-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.follow-up-title, .stage-title, .advanced-label { font-size: 13px; font-weight: 600; color: #334155; }
.follow-up-desc, .stage-desc { font-size: 12px; color: #64748b; line-height: 1.45; }
.follow-up-stages { display: flex; flex-direction: column; gap: 8px; }
.follow-up-stage, .away-follow-up, .termination-box { border: 1px solid #edf2f7; border-radius: 6px; padding: 10px; background: #f8fafc; display: flex; flex-direction: column; gap: 8px; }
.follow-up-stage.is-disabled, .away-follow-up.is-disabled, .termination-box.is-disabled { background: #f8fafc; color: #94a3b8; }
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
  height: var(--time-control-height) !important;
  line-height: var(--time-control-height) !important;
  margin-left: -1px;
  box-sizing: border-box;
}
.stage-unit-select :deep(.el-input),
.stage-unit-select :deep(.el-select__wrapper) {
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
.runtime-pill { display: flex; flex-direction: column; gap: 3px; border-radius: 4px; padding: 6px 8px; background: #f1f5f9; color: #64748b; font-size: 12px; }
.runtime-pill span { font-weight: 600; }
.runtime-pill em { font-style: normal; }
.runtime-pill.is-waiting { background: #fff7ed; color: #ea580c; }
.runtime-pill.is-sent { background: #ecfdf5; color: #16a34a; }
.runtime-pill.is-failed { background: #fef2f2; color: #dc2626; }
.runtime-pill.is-stopped { background: #f1f5f9; color: #475569; }
.advanced-follow-up { display: flex; flex-direction: column; gap: 8px; }
.custom-select, .custom-tel-input { width: 100%; }
.persona-option-item { display: flex; align-items: center; gap: 8px; }
.option-icon { color: #f97316; }
.generate-btn { width: 100%; }
.result-section { flex: 1; padding: 16px 18px; min-height: 0; display: flex; flex-direction: column; }
.result-scrollbar { flex: 1; min-height: 0; }
.suggestions-list { display: flex; flex-direction: column; gap: 12px; }
.suggestion-card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; }
.suggestion-text { font-size: 13px; line-height: 1.5; margin-bottom: 10px; white-space: pre-wrap; }
.suggestion-actions { display: flex; justify-content: flex-end; gap: 8px; }
.empty-guide-state, .empty-state-wrapper { flex: 1; display: flex; align-items: center; justify-content: center; padding: 24px; }
.empty-text { font-size: 12px; color: #a0aec0; text-align: center; }
</style>
