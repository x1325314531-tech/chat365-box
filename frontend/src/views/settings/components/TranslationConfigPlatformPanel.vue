<template>
  <div class="fb-translate-global translate-config">
    <div class="config-header" style="display: none;">
      <h3>翻译设置(全局)</h3>
    </div>

    <div class="config-scroll-area">
      <div class="top-tabs">
        <button
          type="button"
          class="top-tab"
          :class="{ active: activeTopTab === 'send' }"
          @click="activeTopTab = 'send'"
        >
          发送设置
        </button>
        <button
          type="button"
          class="top-tab"
          :class="{ active: activeTopTab === 'receive' }"
          @click="activeTopTab = 'receive'"
        >
          接收设置
        </button>
      </div>

      <template v-if="activeTopTab === 'send'">
        <div class="section-content" v-show="expandedSections.sendBlock">
          <div class="form-item">
            <div class="form-item-left">
              <div class="form-label">禁止发送中文</div>
              <div class="form-desc">翻译结果或消息包含中文时，禁止发送</div>
            </div>
            <el-switch v-model="sendForm.send_blockChinese" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
          </div>
        </div>
        <div class="section-content" v-show="expandedSections.sendLang" style="margin-top: -15px;">
          <div class="form-row-lang">
            <div class="form-col">
              <div class="form-label">来源语言</div>
              <el-select v-model="sendForm.send_languageSource" placeholder="来源语言">
                <el-option label="自动识别" value="auto" />
                <el-option v-for="lang in languageList" :key="lang.code" :label="lang.displayName" :value="lang.code" />
              </el-select>
            </div>
            <div class="form-col">
              <div class="form-label">目标语言</div>
              <el-select v-model="sendForm.send_languageTarget" placeholder="目标语言">
                <el-option v-for="lang in languageList" :key="lang.code" :label="lang.displayName" :value="lang.code" />
              </el-select>
            </div>
          </div>
          <div class="form-col" v-if="sendForm.send_languageTarget === 'en'" style="margin-top: 10px;margin-bottom: 15px;">
            <div class="form-label">英文类型</div>
            <el-select v-model="sendForm.send_englishDialect" placeholder="请选择英文类型">
              <el-option v-for="lang in enLangOptions" :key="lang.value" :label="lang.label" :value="lang.value" />
            </el-select>
          </div>
        </div>

        <div class="config-section">
          <div class="section-header" @click="toggleSection('sendNormalCh')">
            <span class="section-title">普通翻译通道</span>
            <span class="section-tag">{{ expandedSections.sendNormalCh ? '收起' : '展开' }}</span>
          </div>
          <div class="section-content" v-show="expandedSections.sendNormalCh">
            <div class="form-col">
              <el-select v-model="sendForm.send_normal_LanguageChannel" placeholder="请选择" disabled>
                <el-option label="Google" value="Google" />
                <el-option label="Google" value="Baidu" />
              </el-select>
            </div>
          </div>
        </div>

        <div class="config-section">
          <div class="section-header" @click="toggleSection('sendAiCh')">
            <span class="section-title">AI翻译通道</span>
            <span class="section-tag">{{ expandedSections.sendAiCh ? '收起' : '展开' }}</span>
          </div>
          <div class="section-content" v-show="expandedSections.sendAiCh">
            <div class="form-col">
              <el-select v-model="sendForm.send_ai_LanguageChannel" placeholder="请选择模型">
                <el-option v-for="item in modelOptions" :key="item.value" :label="item.label" :value="item.value" />
              </el-select>
            </div>

            <div class="form-item" style="padding: 0px 0;padding-left: 2px;margin-top: 20px;">
              <div class="form-item-left">
                <div class="form-label">AI语义设置</div>
              </div>
              <el-switch v-model="sendForm.send_ai_historyCountToggle" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
            </div>
            <div class="form-col" v-if="sendForm.send_ai_historyCountToggle" style="margin-top: 8px;padding-left: 2px;">
              <el-select v-model="sendForm.send_ai_historyCount">
                <el-option v-for="item in historyOptions" :key="item.value" :label="item.label" :value="item.value" />
              </el-select>
            </div>

            <div class="form-item" style="padding: 0px 0;padding-left: 2px;margin-top: 20px;">
              <div class="form-item-left">
                <div class="form-label">AI情感设置</div>
              </div>
              <el-switch v-model="sendForm.send_ai_emotionToggle" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
            </div>
            <div v-if="sendForm.send_ai_emotionToggle" class="emotion-settings-sub">
              <div class="form-item form-item--emotion-row">
                <div class="form-label">回复语调</div>
                <el-select v-model="sendForm.send_ai_tone" placeholder="请选择">
                  <el-option v-for="item in toneOptions" :key="item.value" :label="item.label" :value="item.value" />
                </el-select>
              </div>
              <div class="form-item form-item--emotion-row">
                <div class="form-label">回复主题</div>
                <el-select v-model="sendForm.send_ai_theme" placeholder="请选择">
                  <el-option v-for="item in themeOptions" :key="item.value" :label="item.label" :value="item.value" />
                </el-select>
              </div>
              <div class="form-item form-item--emotion-row">
                <div class="form-label">回复角色</div>
                <el-select v-model="sendForm.send_ai_role" placeholder="请选择">
                  <el-option v-for="item in roleOptions" :key="item.value" :label="item.label" :value="item.value" />
                </el-select>
              </div>
            </div>
          </div>
        </div>
      </template>

      <template v-else>
        <div class="group-header common-group" style="display: none;">
          <p class="group-desc">以下为接收侧通用配置。</p>
        </div>

        <div class="config-section">
          <div class="section-header" @click="toggleSection('receive')" style="display: none;">
            <span class="section-title">消息接收设置</span>
            <span class="section-tag">{{ expandedSections.receive ? '收起' : '展开' }}</span>
          </div>

          <div class="section-content" v-show="expandedSections.receive">
            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">接收自动翻译</div>
                <div class="form-desc">收到消息后自动翻译为目标语言</div>
              </div>
              <el-switch v-model="receiveForm.receiveAutoTranslate" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
            </div>

            <LanguageTripleSelectRow
              v-model:channel="receiveForm.receiveChannel"
              v-model:source-lang="receiveForm.receiveSourceLang"
              v-model:target-lang="receiveForm.receiveTargetLang"
              :language-list="languageList"
            />
          </div>
        </div>

        <div class="config-section" style="display: none;">
          <div class="section-header" @click="toggleSection('chatList')">
            <span class="section-title">聊天列表翻译</span>
            <span class="section-tag">{{ expandedSections.chatList ? '收起' : '展开' }}</span>
          </div>

          <div class="section-content" v-show="expandedSections.chatList">
            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">显示翻译配置入口</div>
                <div class="form-desc">在聊天列表中显示快速翻译设置入口</div>
              </div>
              <el-switch v-model="receiveForm.showTranslateConfig" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
            </div>
          </div>
        </div>
      </template>
    </div>

    <div class="form-actions">
      <el-button class="reset-btn" @click="handleReset">重置</el-button>
      <el-button type="primary" @click="handleSave">应用</el-button>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';

const props = defineProps({
  platformId: {
    type: String,
    required: true,
  },
});
import { ipc } from '@/utils/ipcRenderer';
import Notification from '@/utils/notification';
import {
  getCachedBoxAgentModelOptions,
  getCachedBoxAgentRoleOptions,
  getCachedBoxAgentThemeOptions,
  getCachedBoxAgentToneOptions,
  getCachedTranslationLanguageList,
  loadBoxAgentModelOptions,
  loadBoxAgentRoleOptions,
  loadBoxAgentThemeOptions,
  loadBoxAgentToneOptions,
  loadTranslationLanguageList,
} from '@/utils/translationLanguageListCache';
import LanguageTripleSelectRow from '@/views/drawerRight/drawerRightTranslateSetting/LanguageTripleSelectRow.vue';  

const DEFAULT_SCHEMA_VERSION = 2;
const schemaVersion = ref(DEFAULT_SCHEMA_VERSION);

const resolveSchemaVersion = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_SCHEMA_VERSION;
};

const activeTopTab = ref('send');
const expandedSections = reactive({
  sendBlock: true,
  sendLang: true,
  sendNormalCh: true,
  sendAiCh: true,
  receive: true,
  chatList: true,
});
const FALLBACK_LANGUAGE_LIST = [
  { code: 'zh', displayName: '中文' },
  { code: 'en', displayName: '英语' },
  { code: 'es', displayName: '西班牙语' },
  { code: 'fr', displayName: '法语' },
];
const _cachedLangs = getCachedTranslationLanguageList();
const languageList = ref(
  Array.isArray(_cachedLangs) && _cachedLangs.length ? [..._cachedLangs] : [...FALLBACK_LANGUAGE_LIST],
);
const _cachedModels = getCachedBoxAgentModelOptions();
const modelOptions = ref(
  Array.isArray(_cachedModels) && _cachedModels.length ? [..._cachedModels] : [],
);
const _cachedTone = getCachedBoxAgentToneOptions();
const toneOptions = ref(Array.isArray(_cachedTone) && _cachedTone.length ? [..._cachedTone] : []);
const _cachedTheme = getCachedBoxAgentThemeOptions();
const themeOptions = ref(Array.isArray(_cachedTheme) && _cachedTheme.length ? [..._cachedTheme] : []);
const _cachedRole = getCachedBoxAgentRoleOptions();
const roleOptions = ref(Array.isArray(_cachedRole) && _cachedRole.length ? [..._cachedRole] : []);
const historyOptions = computed(() => [
  { label: '根据前3条对话AI理解', value: 3 },
  { label: '根据前5条对话AI理解', value: 5 },
  { label: '根据前10条对话AI理解', value: 10 },
]);
const enLangOptions = computed(() => [
  { label: '美式英语', value: 'american' },
  { label: '英式英语', value: 'british' },
]);

const sendForm = reactive({
  send_blockChinese: true,
  send_languageSource: 'zh',
  send_languageTarget: 'en',
  send_normal_LanguageChannel: 'Google',
  send_ai_LanguageChannel: 'Gemini',
  send_ai_historyCountToggle: false,
  send_ai_historyCount: 3,
  send_ai_emotionToggle: false,
  send_ai_tone: 'friendly',
  send_ai_theme: 'general',
  send_ai_role: 'assistant',
  send_englishDialect: 'american',
});

const receiveForm = reactive({
  receiveAutoTranslate: true,
  receiveChannel: 'Google',
  receiveSourceLang: 'en',
  receiveTargetLang: 'zh',
  showTranslateConfig: true,
});

const toggleSection = (key) => {
  expandedSections[key] = !expandedSections[key];
};

const normalizeLanguageCodeForTranslation = (code) => {
  if (!code) return 'zh';
  const languageCodeMapping = {
    'zh-cn': 'zh',
    'zh-tw': 'zh',
    'zh-hk': 'zh',
    'en-us': 'en',
    'en-gb': 'en',
  };
  const normalizedCode = String(code).toLowerCase();
  return languageCodeMapping[normalizedCode] || normalizedCode.split('-')[0] || 'zh';
};

const normalizeSourceLangAutoForSave = (code) => {
  const raw = String(code ?? '').trim().toLowerCase();
  if (!raw || raw === 'auto') return 'auto';
  return normalizeLanguageCodeForTranslation(code);
};

/** 平台全局配置 payload（写入 translateConfigV2_{platform}，IsIndependentConfig 固定为 false） */
const buildTranslateConfigPayload = () => {
  const sendSettings = {
    send_blockChinese: !!sendForm.send_blockChinese,
    send_languageSource: normalizeSourceLangAutoForSave(sendForm.send_languageSource),
    send_languageTarget: normalizeLanguageCodeForTranslation(sendForm.send_languageTarget),
    send_normal_LanguageChannel: sendForm.send_normal_LanguageChannel || 'Google',
    send_ai_LanguageChannel: sendForm.send_ai_LanguageChannel || 'Gemini',
    send_ai_historyCountToggle: !!sendForm.send_ai_historyCountToggle,
    send_ai_historyCount: Number(sendForm.send_ai_historyCount) || 3,
    send_ai_emotionToggle: !!sendForm.send_ai_emotionToggle,
    send_ai_tone: sendForm.send_ai_tone || 'friendly',
    send_ai_theme: sendForm.send_ai_theme || 'general',
    send_ai_role: sendForm.send_ai_role || 'assistant',
    send_englishDialect: sendForm.send_englishDialect === 'british' ? 'british' : 'american',
  };

  const receiveSettings = {
    rec_LanguageChannel: receiveForm.receiveChannel || 'Google',
    rec_LanguageSource: normalizeSourceLangAutoForSave(receiveForm.receiveSourceLang),
    rec_LanguageTarget: normalizeLanguageCodeForTranslation(receiveForm.receiveTargetLang),
    rec_showTranslateConfigEntry: !!receiveForm.showTranslateConfig,
    rec_auto_translate: !!receiveForm.receiveAutoTranslate,
  };

  return {
    schemaVersion: schemaVersion.value,
    IsIndependentConfig: false,
    uiState: {
      independentTranslateEnabled: false,
    },
    sendSettings,
    receiveSettings,
    savedAt: new Date().toISOString(),
  };
};

const applyTranslateConfigNew = (savedConfig) => {
  if (!savedConfig || typeof savedConfig !== 'object') return;
  schemaVersion.value = resolveSchemaVersion(savedConfig.schemaVersion);
  const { uiState = {}, sendSettings = {}, receiveSettings = {} } = savedConfig;

  if (uiState.activeTopTab === 'send' || uiState.activeTopTab === 'receive') {
    activeTopTab.value = uiState.activeTopTab;
  }

  const s = sendSettings || {};
  sendForm.send_blockChinese = s.send_blockChinese === undefined ? true : !!s.send_blockChinese;

  const ss = s.send_languageSource;
  if (ss === undefined || ss === null) {
    sendForm.send_languageSource = 'zh';
  } else if (!String(ss).trim() || String(ss).toLowerCase() === 'auto') {
    sendForm.send_languageSource = 'auto';
  } else {
    sendForm.send_languageSource = normalizeLanguageCodeForTranslation(ss);
  }
  sendForm.send_languageTarget = normalizeLanguageCodeForTranslation(s.send_languageTarget || 'en');

  sendForm.send_normal_LanguageChannel = s.send_normal_LanguageChannel || 'Google';
  sendForm.send_ai_LanguageChannel = s.send_ai_LanguageChannel || 'Gemini';
  sendForm.send_ai_historyCountToggle =
    s.send_ai_historyCountToggle === undefined ? false : !!s.send_ai_historyCountToggle;
  sendForm.send_ai_historyCount = [3, 5, 10].includes(Number(s.send_ai_historyCount))
    ? Number(s.send_ai_historyCount)
    : 3;
  sendForm.send_ai_emotionToggle =
    s.send_ai_emotionToggle === undefined ? false : !!s.send_ai_emotionToggle;
  sendForm.send_ai_tone = s.send_ai_tone || 'friendly';
  sendForm.send_ai_theme = s.send_ai_theme || 'general';
  sendForm.send_ai_role = s.send_ai_role || 'assistant';
  ensureEmotionSelectValues();
  sendForm.send_englishDialect = s.send_englishDialect === 'british' ? 'british' : 'american';

  receiveForm.receiveChannel = receiveSettings.rec_LanguageChannel || 'Google';
  const rs = receiveSettings.rec_LanguageSource;
  receiveForm.receiveSourceLang =
    rs === undefined || rs === null
      ? 'en'
      : !String(rs).trim() || String(rs).toLowerCase() === 'auto'
        ? 'auto'
        : rs;
  receiveForm.receiveTargetLang = receiveSettings.rec_LanguageTarget;
  receiveForm.showTranslateConfig = !!receiveSettings.rec_showTranslateConfigEntry;
  if (Object.prototype.hasOwnProperty.call(receiveSettings, 'rec_auto_translate')) {
    receiveForm.receiveAutoTranslate = !!receiveSettings.rec_auto_translate;
  }
};

const handleSave = async () => {
  try {
    const payload = buildTranslateConfigPayload();
    const saveResult = await ipc.invoke(
      'controller.translateConfigCtr.saveTranslateCfgByPlatform_onFile',
      { platform: props.platformId, ...payload },
    );
    if (saveResult?.success) {
      Notification.message({ type: 'success', message: '已保存' });
    } else {
      Notification.message({ type: 'error', message: saveResult?.error || '保存失败' });
    }
  } catch (error) {
    Notification.message({ type: 'error', message: '保存失败，请稍后重试' });
    console.error('[TranslationConfigPlatformPanel] save config failed:', error);
  }
};

const handleReset = async () => {
  if (!props.platformId) return;
  try {
    const saveResult = await ipc.invoke(
      'controller.translateConfigCtr.saveTranslateCfgByPlatformFromDefaultConfig_onFile',
      { platform: props.platformId },
    );
    if (saveResult?.success) {
      Notification.message({ type: 'success', message: '已重置' });
      await reloadTranslateSettingsUi();
    } else {
      Notification.message({ type: 'error', message: saveResult?.error || '重置失败' });
    }
  } catch (error) {
    Notification.message({ type: 'error', message: '重置失败，请稍后重试' });
    console.error('[TranslationConfigPlatformPanel] reset config failed:', error);
  }
};

const fetchLanguageList = async () => {
  try {
    const list = await loadTranslationLanguageList();
    if (list?.length) {
      languageList.value = list;
    }
  } catch (_) {}
};

const getModelOptions = async () => {
  try {
    const list = await loadBoxAgentModelOptions();
    if (list?.length) {
      modelOptions.value = list;
      if (!sendForm.send_ai_LanguageChannel && modelOptions.value[0]) {
        sendForm.send_ai_LanguageChannel = modelOptions.value[0].value;
      }
    }
  } catch (_) {}
};

const EMOTION_FALLBACK = { tone: 'friendly', theme: 'general', role: 'assistant' };

const ensureEmotionSelectValues = () => {
  const pick = (current, options, fallback) => {
    const opts = options.value || [];
    if (!opts.length) return current || fallback;
    if (opts.some((o) => o.value === current)) return current;
    return opts[0].value;
  };
  sendForm.send_ai_tone = pick(sendForm.send_ai_tone, toneOptions, EMOTION_FALLBACK.tone);
  sendForm.send_ai_theme = pick(sendForm.send_ai_theme, themeOptions, EMOTION_FALLBACK.theme);
  sendForm.send_ai_role = pick(sendForm.send_ai_role, roleOptions, EMOTION_FALLBACK.role);
};

const loadEmotionDictOptions = async () => {
  try {
    const [tone, theme, role] = await Promise.all([
      loadBoxAgentToneOptions(),
      loadBoxAgentThemeOptions(),
      loadBoxAgentRoleOptions(),
    ]);
    if (tone?.length) toneOptions.value = tone;
    if (theme?.length) themeOptions.value = theme;
    if (role?.length) roleOptions.value = role;
    ensureEmotionSelectValues();
  } catch (_) {}
};

/** 读取当前平台全局配置（config.json 键 translateConfigV2_{platform}） */
const reloadTranslateSettingsUi = async () => {
  if (!props.platformId) return;
  try {
    const savedConfig = await ipc.invoke(
      'controller.translateConfigCtr.getTranslateCfgByPlatform_onFile',
      { platform: props.platformId },
    );
    applyTranslateConfigNew(savedConfig);
  } catch (_) {}
};

onMounted(async () => {
  await Promise.all([fetchLanguageList(), getModelOptions(), loadEmotionDictOptions()]);
  await reloadTranslateSettingsUi();
});

watch(
  () => props.platformId,
  () => {
    reloadTranslateSettingsUi();
  },
);
</script>

<style scoped>
.fb-translate-global {
  max-width: 600px;
  width: 100%;
  margin: 0;
  box-sizing: border-box;
}

.translate-config {
  background: #fff;
  border-radius: 8px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  text-align: left;
  height: 100%;
  box-sizing: border-box;
}

.config-header h3 {
  margin: 0 0 6px;
  font-size: 16px;
  color: #262626;
  text-align: left;
}

.form-row-lang {
  display: flex;
  gap: 10px;
  padding: 8px 0;
  width: 100%;
  box-sizing: border-box;
}

.form-row-lang .form-col {
  flex: 1;
  min-width: 0;
}

.top-tabs {
  display: flex;
  gap: 8px;
  margin-top: 8px;
  margin-bottom: 2px;
}

.top-tab {
  flex: 1;
  border: 1px solid #d1d5db;
  background: #fff;
  color: #374151;
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.top-tab.active {
  border-color: #3b82f6;
  background: #eff6ff;
  color: #1d4ed8;
}

.group-header {
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  padding: 10px 10px;
  margin-bottom: 10px;
  display: flex;
  align-items: center;
  min-height: 30px;
}

.group-desc {
  margin: 0;
  font-size: 12px;
  color: #6b7280;
  text-align: left;
  line-height: 1.5;
}

.common-group {
  background: #f8fafc;
  border-color: #dce4ee;
  margin-top: 16px;
}

.config-scroll-area {
  flex: 1;
  overflow-y: auto;
  padding-right: 4px;
}

.config-scroll-area::-webkit-scrollbar {
  width: 6px;
}

.config-scroll-area::-webkit-scrollbar-thumb {
  background: #e1e1e1;
  border-radius: 3px;
}

.config-section {
  margin-bottom: 12px;
  overflow: hidden;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  background: #f0fff3;
  position: relative;
}

.section-header::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  width: 4px;
  height: 100%;
  background-color: #2ed36a;
}

.section-title {
  font-size: 14px;
  font-weight: 500;
  color: #262626;
}

.section-tag {
  font-size: 12px;
  color: #1890ff;
}

.section-content {
  padding: 14px 6px 6px;
}

.form-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 10px 0;
  border-bottom: 1px solid #f5f5f5;
  gap: 12px;
}

.form-item-left {
  display: flex;
  flex-direction: column;
}

.form-label {
  display: flex;
  align-items: center;
  font-size: 14px;
  color: #262626;
  text-align: left;
}

.form-desc {
  font-size: 12px;
  color: #8c8c8c;
  margin-top: 4px;
  text-align: left;
}

.form-col {
  flex: 1;
  min-width: 0;
}

.form-col .form-label {
  margin-bottom: 8px;
}

.form-col .el-select {
  width: 100%;
}

.emotion-settings-sub {
  margin: 4px 0 2px 8px;
  padding-left: 0px;
  border-left: 0px solid #e8e8e8;
}

.emotion-settings-sub .form-item--emotion-row:first-child {
  margin-top: 2px;
}

.form-item--emotion-row {
  align-items: center;
  padding: 6px 0;
  margin-top: 4px;
  border-bottom: none;
  gap: 10px;
}

.form-item--emotion-row .form-label {
  flex-shrink: 0;
  width: 64px;
  margin-bottom: 0;
  font-size: 13px;
}

.form-item--emotion-row .el-select {
  flex: 1;
  min-width: 0;
}

.form-actions {
  border-top: 1px solid #f0f0f0;
  padding-top: 10px;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 16px;
}

.form-actions .reset-btn {
  margin-right: 4px;
}
</style>
