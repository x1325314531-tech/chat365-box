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

const guideTipText = computed(() => String(props.guideTipTitle || '').trim());
const sessionId = computed(() => String(props.conversationId || '').trim());
const normalizedPlatform = computed(() => normalizePlatform(props.platform));
const tenantAccountId = computed(() => getTenantAccountId());
const resolvedAppUserId = computed(() => String(props.appUserId || 'default_user').trim() || 'default_user');
const showManualPanel = computed(() => autoReply.value !== true);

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
    whatsappAccountError.value = '';
    whatsappTelInputKey.value += 1;
    return;
  }

  selectedPersonaId.value = personaList.value[0]?.personaId || '';
  whatsappAccount.value = '';
  whatsappCountryCode.value = '';
  targetLanguage.value = 'en';
  autoReply.value = true;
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
  },
);

watch([selectedPersonaId, whatsappAccount, whatsappCountryCode, targetLanguage, autoReply], () => {
  if (sessionId.value) scheduleAutoSave();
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
