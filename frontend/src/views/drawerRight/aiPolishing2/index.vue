<template>
  <div class="translate-config">
    <div class="config-header">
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
        <div class="group-header send-group">
          <p class="group-desc">以下配置只作用于发送消息，切换后独立配置。</p>
        </div>

        <div class="mode-switch">
          <el-radio-group v-model="activeMode" size="small">
            <el-radio-button label="sendNormal">普通翻译</el-radio-button>
            <el-radio-button label="sendAi">AI翻译</el-radio-button>
            <el-radio-button label="sendMsg">发送消息译文</el-radio-button>
          </el-radio-group>
        </div>

        <div class="config-section" v-if="activeMode === 'sendNormal'">
          <div class="section-header" @click="toggleSection('send')">
            <span class="section-title">文字翻译</span>
            <span class="section-tag">{{ expandedSections.send ? '收起' : '展开' }}</span>
          </div>
          <div class="section-content" v-show="expandedSections.send">
            <LanguageTripleSelectRow
              v-if="modeForm.sendAutoTranslate"
              v-model:channel="modeForm.channel"
              v-model:source-lang="modeForm.sendSourceLang"
              v-model:target-lang="modeForm.sendTargetLang"
              :language-list="languageList"
            />
            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">禁止发中文</div>
                <div class="form-desc">翻译结果中，如有中文将禁止发送</div>
              </div>
              <el-switch v-model="modeForm.blockChineseTranslation" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
            </div>
          </div>
        </div>

        <div class="config-section" v-if="activeMode === 'sendMsg'">
          <div class="section-header" @click="toggleSection('sendMessage')">
            <span class="section-title">译文设置</span>
            <span class="section-tag">{{ expandedSections.sendMessage ? '收起' : '展开' }}</span>
          </div>
          <div class="section-content" v-show="expandedSections.sendMessage">
            <div class="form-item form-none">
              <div class="form-item-left">
                <div class="form-desc" style="margin-top: -10px;">发送翻译关闭！消息泽文，可在接收设置中开启！</div>
              </div>
            </div>
            <LanguageTripleSelectRow
            style=" display: none;"
              v-if="modeForm.sendAutoTranslate"
              v-model:channel="modeForm.channel"
              v-model:source-lang="modeForm.sendSourceLang"
              v-model:target-lang="modeForm.sendTargetLang"
              :language-list="languageList"
            />
            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">禁止发中文</div>
                <div class="form-desc">输入框如有中文，将被禁止发送</div>
              </div>
              <el-switch v-model="modeForm.blockChineseTranslation" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
            </div>
          </div>
        </div>

        <div class="config-section" v-if="activeMode === 'sendAi'">
          <div class="section-header" @click="toggleSection('polishBasic')">
            <span class="section-title">AI设置</span>
            <span class="section-tag">{{ expandedSections.polishBasic ? '收起' : '展开' }}</span>
          </div>
          <div class="section-content" v-show="expandedSections.polishBasic">
            <div class="form-col">
              <div class="form-label">选择AI通道</div>
              <el-select v-model="modeForm.model" placeholder="请选择模型">
                <el-option v-for="item in modelOptions" :key="item.value" :label="item.label" :value="item.value" />
              </el-select> 
            </div>

            <div class="form-col" style="margin-top: 10px;">
              <div class="form-label">目标语言</div>
              <el-select v-model="modeForm.aiTranslationTargetLang" placeholder="请选择AI翻译目标语言">
                <el-option v-for="lang in languageList" :key="lang.code" :label="lang.displayName" :value="lang.code" />
              </el-select>
            </div>

            <div class="form-col" v-if="modeForm.aiTranslationTargetLang === 'en'" style="margin-top: 10px;">
              <div class="form-label">英文类型</div>
              <el-select v-model="modeForm.enTargetLang" placeholder="请选择英文类型">
                <el-option v-for="lang in enLangOptions" :key="lang.value" :label="lang.label" :value="lang.value" />
              </el-select>
            </div>

            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">基于前条对话记录</div>
              </div>
              <el-switch v-model="modeForm.historyCountToggle" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
            </div>
            <div class="form-col" v-if="modeForm.historyCountToggle">
              <el-select v-model="modeForm.historyCount">
                <el-option v-for="item in historyOptions" :key="item.value" :label="item.label" :value="item.value" />
              </el-select>
            </div>

            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">禁止发中文</div>
                <div class="form-desc">AI翻译结果中，如有中文将禁止发送</div>
              </div>
              <el-switch v-model="modeForm.blockChineseTranslation" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
            </div>
          </div>
        </div>

        <div class="config-section" v-if="activeMode === 'sendNormal'">
          <div class="section-header section-header-sub" @click="toggleSection('sendVoice')">
            <span class="section-title">语音翻译</span>
            <span class="section-tag">{{ expandedSections.sendVoice ? '收起' : '展开' }}</span>
          </div>
          <div class="section-content" v-show="expandedSections.sendVoice">
            <div class="form-item form-none">
              <div class="form-item-left"  > 
                <div class="form-desc" style="margin-top: -10px;">语音消息下面显示译文</div>
              </div>
            </div>
            <LanguageTripleSelectRow
              v-model:channel="modeForm.sendVoiceChannel"
              v-model:source-lang="modeForm.sendVoiceSourceLang"
              v-model:target-lang="modeForm.sendVoiceTargetLang"
              :language-list="languageList" 
            />
          </div>
        </div>
      </template>

      <template v-else>
        <div class="group-header common-group">
          <p class="group-desc">以下配置不区分发送模式，修改后所有模式通用。</p>
        </div>

        <div class="config-section">
          <div class="section-header" @click="toggleSection('receive')">
            <span class="section-title">消息接收设置</span>
            <span class="section-tag">{{ expandedSections.receive ? '收起' : '展开' }}</span>
          </div>

          <div class="section-content" v-show="expandedSections.receive">
            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">接收自动翻译</div>
                <div class="form-desc">收到消息后自动翻译为目标语言</div>
              </div>
              <el-switch v-model="modeForm.receiveAutoTranslate" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
            </div>

            <LanguageTripleSelectRow
              v-model:channel="modeForm.receiveChannel"
              v-model:source-lang="modeForm.receiveSourceLang"
              v-model:target-lang="modeForm.receiveTargetLang"
              :language-list="languageList"
            />
          </div>
        </div>

        <div class="config-section" style="display: none;" >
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
              <el-switch v-model="modeForm.showTranslateConfig" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
            </div>
          </div>
        </div>
      </template>
    </div>

    <div class="form-actions">
      <el-button @click="handleCancel">关闭</el-button>
      <el-button type="primary" @click="handleSave">保存</el-button>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { get } from '@/utils/request';
import { ipc } from '@/utils/ipcRenderer';
import Notification from '@/utils/notification';
import LanguageTripleSelectRow from './LanguageTripleSelectRow.vue';

const props = defineProps({
  settingsTarget: {
    type: Object,
    default: () => ({ topTab: '', mode: '' }),
  },
});

const emit = defineEmits(['close', 'polishingChangeEnabled']);

const activeTopTab = ref('send');
const activeMode = ref('sendNormal');
const expandedSections = reactive({
  send: true,
  sendMessage: true,
  sendVoice: true,
  polishBasic: true,
  receive: true,
  chatList: true,
});
const languageList = ref([
  { code: 'zh', displayName: '中文' },
  { code: 'en', displayName: '英语' },
  { code: 'es', displayName: '西班牙语' },
  { code: 'fr', displayName: '法语' },
]);
const modelOptions = ref([]);
const historyOptions = computed(() => [
  { label: '3 条对话记录', value: 3 },
  { label: '5 条对话记录', value: 5 },
  { label: '10 条对话记录', value: 10 },
]);
const enLangOptions = computed(() => [
  { label: '美式英语', value: 'american' },
  { label: '英式英语', value: 'british' },
]);

const modeStates = ref({
  sendNormal: {
    sendAutoTranslate: true,
    sendSourceLang: 'zh',
    channel: 'Google',
    sendTargetLang: 'en',
    blockChineseTranslation: true,
    sendVoiceSourceLang: 'zh',
    sendVoiceTargetLang: 'en',
    sendVoiceChannel: 'Google',
    receiveAutoTranslate: true,
    receiveChannel: 'Google',
    receiveSourceLang: 'zh',
    receiveTargetLang: 'zh',
    showTranslateConfig: true,
  },
  sendAi: {
    sendAutoTranslate: true,
    sendSourceLang: 'zh',
    channel: 'Google',
    sendTargetLang: 'en',
    blockChineseTranslation: true,
    sendVoiceSourceLang: 'zh',
    sendVoiceTargetLang: 'en',
    sendVoiceChannel: 'Google',
    receiveAutoTranslate: true,
    receiveChannel: 'Google',
    receiveSourceLang: 'zh',
    receiveTargetLang: 'zh',
    showTranslateConfig: true,
    model: 'Gemini',
    historyCountToggle: true,
    historyCount: 3,
    aiTranslationTargetLang: '',
    enTargetLang: 'american',
  },
  sendMsg: {
    sendAutoTranslate: true,
    sendSourceLang: 'zh',
    channel: 'Google',
    sendTargetLang: 'en',
    blockChineseTranslation: true,
    sendVoiceSourceLang: 'zh',
    sendVoiceTargetLang: 'en',
    sendVoiceChannel: 'Google',
    receiveAutoTranslate: true,
    receiveChannel: 'Google',
    receiveSourceLang: 'zh',
    receiveTargetLang: 'zh',
    showTranslateConfig: true,
  },
});

const modeForm = computed(() => modeStates.value[activeMode.value]);

const applySettingsTarget = (target) => {
  const topTab = target?.topTab;
  const mode = target?.mode;
  if (topTab === 'send' || topTab === 'receive') {
    activeTopTab.value = topTab;
  }
  if (mode && ['sendNormal', 'sendAi', 'sendMsg'].includes(mode)) {
    activeMode.value = mode;
  }
};

const handleCancel = () => {
  emit('close');
};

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

const buildTranslateConfigPayload = () => {
  const normalState = modeStates.value.sendNormal;
  const aiState = modeStates.value.sendAi;
  const messageState = modeStates.value.sendMsg;
  const activeReceiveState = modeStates.value[activeMode.value];

  const sendSettings = {
    send_normal_LanguageChannel: normalState.channel || 'Google',
    send_normal_LanguageSource: normalizeLanguageCodeForTranslation(normalState.sendSourceLang),
    send_normal_LanguageTarget: normalizeLanguageCodeForTranslation(normalState.sendTargetLang),
    send_normal_blockChineseTranslation: !!normalState.blockChineseTranslation,
    send_normal_voiceLanguageChannel: normalState.sendVoiceChannel,
    send_normal_voiceLanguageSource: normalizeLanguageCodeForTranslation(normalState.sendVoiceSourceLang),
    send_normal_voiceLanguageTarget: normalizeLanguageCodeForTranslation(normalState.sendVoiceTargetLang),

    send_ai_LanguageChannel: aiState.model,
    send_ai_LanguageSource: '',
    send_ai_LanguageTarget: normalizeLanguageCodeForTranslation(aiState.aiTranslationTargetLang),
    send_ai_blockChineseTranslation: !!aiState.blockChineseTranslation,
    send_ai_historyCountToggle: !!aiState.historyCountToggle,
    send_ai_historyCount: aiState.historyCount,

    send_msg_LanguageChannel: messageState.channel,
    send_msg_LanguageSource: normalizeLanguageCodeForTranslation(messageState.sendSourceLang),
    send_msg_LanguageTarget: normalizeLanguageCodeForTranslation(messageState.sendTargetLang),
    send_msg_blockChineseTranslation: !!messageState.blockChineseTranslation,
  };

  const receiveSettings = {
    rec_LanguageChannel: activeReceiveState.receiveChannel,
    rec_LanguageSource: normalizeLanguageCodeForTranslation(activeReceiveState.receiveSourceLang),
    rec_LanguageTarget: normalizeLanguageCodeForTranslation(activeReceiveState.receiveTargetLang),
    rec_showTranslateConfigEntry: !!activeReceiveState.showTranslateConfig,
    rec_auto_translate: !!activeReceiveState.receiveAutoTranslate,
  };

  const payload = {
    schemaVersion: 1,
    sendSettings,
    receiveSettings,
    savedAt: new Date().toISOString(),
  };

  return payload;
};

const applyTranslateConfigNew = (savedConfig) => {
  if (!savedConfig || typeof savedConfig !== 'object') return;
  const { uiState = {}, sendSettings = {}, receiveSettings = {} } = savedConfig;

  if (uiState.activeTopTab === 'send' || uiState.activeTopTab === 'receive') {
    activeTopTab.value = uiState.activeTopTab;
  }
  if (['sendNormal', 'sendAi', 'sendMsg'].includes(uiState.activeMode)) {
    activeMode.value = uiState.activeMode;
  }

  const sendNormal = modeStates.value.sendNormal;
  sendNormal.channel = sendSettings.send_normal_LanguageChannel;
  sendNormal.sendSourceLang = sendSettings.send_normal_LanguageSource;
  sendNormal.sendTargetLang = sendSettings.send_normal_LanguageTarget;
  sendNormal.blockChineseTranslation = !!sendSettings.send_normal_blockChineseTranslation;
  sendNormal.sendVoiceChannel = sendSettings.send_normal_voiceLanguageChannel;
  sendNormal.sendVoiceSourceLang = sendSettings.send_normal_voiceLanguageSource;
  sendNormal.sendVoiceTargetLang = sendSettings.send_normal_voiceLanguageTarget;

  const sendAi = modeStates.value.sendAi;
  sendAi.model = sendSettings.send_ai_LanguageChannel;
  sendAi.aiTranslationTargetLang = sendSettings.send_ai_LanguageTarget;
  sendAi.blockChineseTranslation = !!sendSettings.send_ai_blockChineseTranslation;
  sendAi.historyCountToggle = !!sendSettings.send_ai_historyCountToggle;
  sendAi.historyCount = Number(sendSettings.send_ai_historyCount);

  const sendMsg = modeStates.value.sendMsg;
  sendMsg.channel = sendSettings.send_msg_LanguageChannel;
  sendMsg.sendSourceLang = sendSettings.send_msg_LanguageSource;
  sendMsg.sendTargetLang = sendSettings.send_msg_LanguageTarget;
  sendMsg.blockChineseTranslation = !!sendSettings.send_msg_blockChineseTranslation;

  const receiveChannel = receiveSettings.rec_LanguageChannel;
  const receiveSource = receiveSettings.rec_LanguageSource;
  const receiveTarget = receiveSettings.rec_LanguageTarget;
  const showTranslateConfigEntry = !!receiveSettings.rec_showTranslateConfigEntry;
  const receiveAutoTranslate = Object.prototype.hasOwnProperty.call(
    receiveSettings,
    'rec_auto_translate',
  )
    ? !!receiveSettings.rec_auto_translate
    : undefined;
  ['sendNormal', 'sendAi', 'sendMsg'].forEach((modeKey) => {
    const mode = modeStates.value[modeKey];
    mode.receiveChannel = receiveChannel;
    mode.receiveSourceLang = receiveSource;
    mode.receiveTargetLang = receiveTarget;
    mode.showTranslateConfig = showTranslateConfigEntry;
    if (receiveAutoTranslate !== undefined) {
      mode.receiveAutoTranslate = receiveAutoTranslate;
    }
  });
};

const buildSavePreviewText = ({ payload, saveResult }) => {
  return [
    '=== 保存返回结果 ===',
    JSON.stringify(saveResult ?? {}, null, 2),
    '',
    '=== 单条配置JSON ===',
    JSON.stringify(payload, null, 2),
  ].join('\n');
};

const handleSave = async () => {
  try {
    const payload = buildTranslateConfigPayload();
    const saveResult = await ipc.invoke('save-translate-configNew', payload);
    if (saveResult?.success) {
      Notification.message({ type: 'success', message: '已保存' });
    }

    // 测试弹窗先注释保留：如需恢复，取消以下注释即可。
    // await Notification.alert({
    //   title: '保存结果(测试)',
    //   type: 'success',
    //   message: buildSavePreviewText({ payload, saveResult }),
    // });
  } catch (error) {
    Notification.message({ type: 'error', message: '保存失败，请稍后重试' });
    console.error('[aiPolishing2] save config failed:', error);
  }
};

const fetchLanguageList = async () => {
  try {
    const res = await get('/app/languageList/languageList');
    // alert(JSON.stringify(res, null, 2)); 
    if (res?.code === 200 && Array.isArray(res.data) && res.data.length) {
      languageList.value = res.data;
    }
  } catch (_) {}
};

const getModelOptions = async () => {
  try {
    const res = await get('/app/dict/listData?dictType=box_agent_models');
    if (res?.code === 200 && Array.isArray(res.data)) {
      modelOptions.value = res.data.map((item) => ({
        label: item.dictLabel,
        value: item.dictValue,
      }));
      if (!modeStates.value.sendAi.model && modelOptions.value[0]) {
        modeStates.value.sendAi.model = modelOptions.value[0].value;
      }
    }
  } catch (_) {}
};

onMounted(async () => {
  await Promise.all([fetchLanguageList(), getModelOptions()]);
  try {
    const savedConfig = await ipc.invoke('get-translate-configNew');
    applyTranslateConfigNew(savedConfig);
  } catch (_) {}
  applySettingsTarget(props.settingsTarget);
});

watch(
  () => props.settingsTarget,
  (next) => applySettingsTarget(next),
  { deep: true },
);
</script>

<style scoped>
.translate-config {
  background: #fff;
  border-radius: 8px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  height: 100%;
  box-sizing: border-box;
}

.config-header h3 {
  margin: 0 0 6px;
  font-size: 16px;
  color: #262626;
  text-align: left;
}

.config-desc {
  font-size: 12px;
  color: #8c8c8c;
  margin: 0;
  text-align: left;
}

.mode-switch {
  margin-top: 10px;
  margin-bottom: 12px;
  width: 100%;
  padding: 0 1px;
  box-sizing: border-box;
}

.mode-switch :deep(.el-radio-group) {
  display: flex;
  width: 100%;
}

.mode-switch :deep(.el-radio-button) {
  flex: 1;
}

.mode-switch :deep(.el-radio-button__inner) {
  width: 100%;
  font-size: 13px;
  text-align: center;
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

.send-group {
  background: #f8fafc;
  border-color: #dce4ee;
  margin-top: 16px;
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

.form-row {
  display: flex;
  gap: 10px;
  padding: 8px 0;
}

.compact-row {
  gap: 1px;
}

.compact-label {
  font-size: 14px;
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

.compact-row .el-select :deep(.el-input__wrapper) {
  padding: 0 8px;
}

.compact-row .el-select :deep(.el-input__inner) {
  font-size: 12px;
}

.compact-row .el-select :deep(.el-select__selected-item),
.compact-row .el-select :deep(.el-select__placeholder) {
  font-size: 12px;
}

.form-actions {
  border-top: 1px solid #f0f0f0;
  padding-top: 10px;
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
