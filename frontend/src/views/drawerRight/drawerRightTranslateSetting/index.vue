<template>
  <div class="translate-config">
    <div class="config-header">
      <h3>{{ IsIndependentConfig ? '翻译设置(独立)' : '翻译设置(全局)' }}</h3>

    </div>

    <div class="form-item form-item--independent">
      <div class="form-item-left">
        <div class="form-label">独立翻译配置</div>
        
      </div>
      <el-switch v-model="IsIndependentConfig" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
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
                  <el-switch v-model="sendForm.send_blockChinese" :disabled="controlsDisabled" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
                </div>
              </div>
              <div class="section-content" v-show="expandedSections.sendLang" style="margin-top: -15px;" >
                <div class="form-row-lang">
                  <div class="form-col">
                    <div class="form-label">来源语言</div>
                    <el-select v-model="sendForm.send_languageSource" placeholder="来源语言" :disabled="controlsDisabled">
                      <el-option label="自动识别" value="auto" />
                      <el-option v-for="lang in languageList" :key="lang.code" :label="lang.displayName" :value="lang.code" />
                    </el-select>
                  </div>
                  <div class="form-col">
                    <div class="form-label">目标语言</div>
                    <el-select v-model="sendForm.send_languageTarget" placeholder="目标语言" :disabled="controlsDisabled">
                      <el-option v-for="lang in languageList" :key="lang.code" :label="lang.displayName" :value="lang.code" />
                    </el-select>
                  </div>
                </div>
                <div class="form-col" v-if="sendForm.send_languageTarget === 'en'" style="margin-top: 10px;margin-bottom: 15px;">
                  <div class="form-label">英文类型</div>
                  <el-select v-model="sendForm.send_englishDialect" placeholder="请选择英文类型" :disabled="controlsDisabled">
                    <el-option v-for="lang in enLangOptions" :key="lang.value" :label="lang.label" :value="lang.value" />
                  </el-select>
                </div>
              </div>

        <div class="config-section">
          <div class="section-header" :class="{ 'section-header--disabled': controlsDisabled }" @click="toggleSection('sendNormalCh')">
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
          <div class="section-header" :class="{ 'section-header--disabled': controlsDisabled }" @click="toggleSection('sendAiCh')">
            <span class="section-title">AI翻译通道</span>
            <span class="section-tag">{{ expandedSections.sendAiCh ? '收起' : '展开' }}</span>
          </div>
          <div class="section-content" v-show="expandedSections.sendAiCh">
            <div class="form-col"> 
              <el-select v-model="sendForm.send_ai_LanguageChannel" placeholder="请选择模型" :disabled="controlsDisabled">
                <el-option v-for="item in modelOptions" :key="item.value" :label="item.label" :value="item.value" />
              </el-select>
            </div>

            <div class="form-item" style="padding: 0px 0;padding-left: 2px;margin-top: 20px;">
              <div class="form-item-left">
                <div class="form-label">AI语义设置</div>
              </div>
              <el-switch v-model="sendForm.send_ai_historyCountToggle" :disabled="controlsDisabled" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
            </div>
            <div class="form-col" v-if="sendForm.send_ai_historyCountToggle" style="margin-top: 8px;padding-left: 2px;">
              <el-select v-model="sendForm.send_ai_historyCount" :disabled="controlsDisabled" >
                <el-option v-for="item in historyOptions" :key="item.value" :label="item.label" :value="item.value" />
              </el-select>
            </div>

            <div class="form-item" style="padding: 0px 0;padding-left: 2px;margin-top: 20px;">
              <div class="form-item-left">
                <div class="form-label">AI情感设置</div>
              </div>
              <el-switch v-model="sendForm.send_ai_emotionToggle" :disabled="controlsDisabled" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
            </div>
            <div v-if="sendForm.send_ai_emotionToggle" class="emotion-settings-sub">
              <div class="form-item form-item--emotion-row">
                <div class="form-label">回复语调</div>
                <el-select v-model="sendForm.send_ai_tone" placeholder="请选择" :disabled="controlsDisabled">
                  <el-option v-for="item in toneOptions" :key="item.value" :label="item.label" :value="item.value" />
                </el-select>
              </div>
              <div class="form-item form-item--emotion-row">
                <div class="form-label">回复主题</div>
                <el-select v-model="sendForm.send_ai_theme" placeholder="请选择" :disabled="controlsDisabled">
                  <el-option v-for="item in themeOptions" :key="item.value" :label="item.label" :value="item.value" />
                </el-select>
              </div>
              <div class="form-item form-item--emotion-row">
                <div class="form-label">回复角色</div>
                <el-select v-model="sendForm.send_ai_role" placeholder="请选择" :disabled="controlsDisabled">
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
          <div class="section-header" :class="{ 'section-header--disabled': controlsDisabled }" @click="toggleSection('receive')" style="display: none;">
            <span class="section-title">消息接收设置</span>
            <span class="section-tag">{{ expandedSections.receive ? '收起' : '展开' }}</span>
          </div>

          <div class="section-content" v-show="expandedSections.receive">
            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">接收自动翻译</div>
                <div class="form-desc">收到消息后自动翻译为目标语言</div>
              </div>
              <el-switch v-model="receiveForm.receiveAutoTranslate" :disabled="controlsDisabled" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
            </div>

            <LanguageTripleSelectRow
              v-model:channel="receiveForm.receiveChannel"
              v-model:source-lang="receiveForm.receiveSourceLang"
              v-model:target-lang="receiveForm.receiveTargetLang"
              :language-list="languageList"
              :disabled="controlsDisabled"
            />
          </div>
        </div>

        <div class="config-section" style="display: none;" >
          <div class="section-header" :class="{ 'section-header--disabled': controlsDisabled }" @click="toggleSection('chatList')">
            <span class="section-title">聊天列表翻译</span>
            <span class="section-tag">{{ expandedSections.chatList ? '收起' : '展开' }}</span>
          </div>

          <div class="section-content" v-show="expandedSections.chatList">
            <div class="form-item">
              <div class="form-item-left">
                <div class="form-label">显示翻译配置入口</div>
                <div class="form-desc">在聊天列表中显示快速翻译设置入口</div>
              </div>
              <el-switch v-model="receiveForm.showTranslateConfig" :disabled="controlsDisabled" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
            </div>
          </div>
        </div>
      </template>
    </div>

    <div class="form-actions">
      <div v-show="platformHintText" class="form-hint-row"> 
        <span class="form-hint-text form-hint-text--error">{{ platformHintText }}</span>
      </div>
      <div class="form-actions-buttons">
        <el-button @click="handleCancel">关闭</el-button>
        <el-button type="primary" :disabled="!normalizedPlatform" @click="handleSave">保存</el-button>
      </div>
    </div>
  </div>
</template>

<script setup>
const LOG_PREFIX = '[TranslateSetting/index.vue]';
import { computed, getCurrentInstance, onMounted, reactive, ref, watch } from 'vue';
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
import LanguageTripleSelectRow from './LanguageTripleSelectRow.vue';

const props = defineProps({
  /** 平台 ID，与 config.json 键 translateConfigV3_{platform} 对应 */
  platform: {
    type: String,
    required: true,
  },
  settingsTarget: {
    type: Object,
    default: () => ({ topTab: '', mode: '' }),
  },
  /** FaceBook 会话卡片 ID，用于向 WebView 取 fb_${userId}_${chatId} 独立配置主键 */
  chatId: {
    type: String,
    default: '',
  },
  /** Messenger URL 解析出的线程 ChatId（与地址栏一致，如 …/t/1223135639674726） */
  messengerChatId: {
    type: String,
    default: '',
  },
  /**
   * WebView Bootstrap 随 webview-url-changed 下发的独立配置主键（`fb_${userId}_${chatId}`），
   * 有值时优先使用，避免再 invoke 页内 JS 解析。
   */
  messengerSessionKey: {
    type: String,
    default: '',
  },
});

/** 仅从页面取 USER_ID（ChatId 优先用 props.messengerChatId，与 URL 监听一致） */
const FB_USER_ID_JS = `(function(){try{var c=window.__chat365_fb_ctx;if(!c||!c.getContent_UserId)return '';var u=c.getContent_UserId();return u!=null?String(u):'';}catch(e){return '';}})()`;

/** 回退：页内 getContent_UserId + getContent_ChatId_CurrentChat */
const FB_SESSION_KEY_JS = `(function(){try{var c=window.__chat365_fb_ctx;if(!c||!c.getContent_UserId||!c.getContent_ChatId_CurrentChat)return JSON.stringify({ok:false});var u=c.getContent_UserId();var id=c.getContent_ChatId_CurrentChat()||'';return JSON.stringify({ok:true,userId:u!=null?String(u):'',chatId:String(id||'')});}catch(e){return JSON.stringify({ok:false});}})()`;

const resolveIndependentSessionKey = async () => {
  const fromShell = String(props.messengerSessionKey || '').trim();
  if (fromShell) {
    console.log(LOG_PREFIX, 'SessionKey从props中获取:',fromShell);
    return fromShell;
  }
  if (!props.chatId) return '';
  const urlChat = String(props.messengerChatId || '').trim();
  if (urlChat) {
    try {
      const res = await ipc.invoke('controller.window.sendToWebViewAndRunJS', {
        cardId: props.chatId,
        code: FB_USER_ID_JS,
      });
      const uid = res?.status ? String(res.data ?? '').trim() : '';
      if (uid && urlChat) {
        console.log(LOG_PREFIX, 'SessionKey从网页中获取1（待测）:',`fb_${uid}_${urlChat}`);
        return `fb_${uid}_${urlChat}`;
      }
    } catch (_) {}
  }
  try {
    const res = await ipc.invoke('controller.window.sendToWebViewAndRunJS', {
      cardId: props.chatId,
      code: FB_SESSION_KEY_JS,
    });
    if (!res?.status) return '';
    let data = res.data;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch (_) {
        return '';
      }
    }
    if (!data?.ok) return '';
    const uid = String(data.userId || '').trim();
    const cid = String(data.chatId || '').trim();
    if (!uid || !cid) return '';
    console.log(LOG_PREFIX, 'SessionKey从网页中获取2（待测）:',`fb_${uid}_${cid}`);
    return `fb_${uid}_${cid}`;
  } catch (_) {
    return '';
  }
};

const emit = defineEmits(['close', 'polishingChangeEnabled']);

const normalizedPlatform = computed(() => String(props.platform || '').trim().toLowerCase());

const platformHintText = computed(() => {
  if (!normalizedPlatform.value) {
    return 'platform is required!';
  }
  return '';
});

const translateCfgInvokeOpts = (extra = {}) => {
  const platform = normalizedPlatform.value;
  if (!platform) return null;
  return { platform, ...extra };
};

const activeTopTab = ref('send');
/** 独立翻译配置开关：与发送/接收表单并列，持久化在 translateConfig 根级 */
const IsIndependentConfig = ref(false);
/** 全局模式：除「关闭」「独立翻译配置」外全部禁用 */
const controlsDisabled = computed(() => !IsIndependentConfig.value);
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

const applySettingsTarget = (target) => {
  const topTab = target?.topTab;
  if (topTab === 'send' || topTab === 'receive') {
    activeTopTab.value = topTab;
  }
};

const handleCancel = () => {
  emit('close');
};

const toggleSection = (key) => {
  if (!IsIndependentConfig.value) return;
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

/** 发送/接收「来源语言」：空或 auto 均落库为 auto，其它走统一编码规范化 */
const normalizeSourceLangAutoForSave = (code) => {
  const raw = String(code ?? '').trim().toLowerCase();
  if (!raw || raw === 'auto') return 'auto';
  return normalizeLanguageCodeForTranslation(code);
};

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
    rec_LanguageChannel: receiveForm.receiveChannel,
    rec_LanguageSource: normalizeSourceLangAutoForSave(receiveForm.receiveSourceLang),
    rec_LanguageTarget: normalizeLanguageCodeForTranslation(receiveForm.receiveTargetLang),
    rec_showTranslateConfigEntry: !!receiveForm.showTranslateConfig,
    rec_auto_translate: !!receiveForm.receiveAutoTranslate,
  };

  return {
    schemaVersion: 2,
    IsIndependentConfig: !!IsIndependentConfig.value,
    uiState: {
      independentTranslateEnabled: !!IsIndependentConfig.value,
    },
    sendSettings,
    receiveSettings,
    savedAt: new Date().toISOString(),
  };
};

const applyTranslateConfigNew = (savedConfig) => {
  if (!savedConfig || typeof savedConfig !== 'object') return;
  const { uiState = {}, sendSettings = {}, receiveSettings = {} } = savedConfig;

  if (uiState.activeTopTab === 'send' || uiState.activeTopTab === 'receive') {
    activeTopTab.value = uiState.activeTopTab;
  }

  const s = sendSettings || {};
  /** 开关只跟数据来源一致：合并 DB 后为库里的 IsIndependentConfig；仅 config.json 时为 translateConfigNewV2.IsIndependentConfig */
  IsIndependentConfig.value = !!savedConfig.IsIndependentConfig;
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

  receiveForm.receiveChannel = receiveSettings.rec_LanguageChannel;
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
  const invokeBase = translateCfgInvokeOpts();
  if (!invokeBase) return;

  try {
    const payload = buildTranslateConfigPayload();
    let saveResult;
    if (IsIndependentConfig.value) {
      const sessionKey = await resolveIndependentSessionKey();
      if (!sessionKey) {
        Notification.message({
          type: 'warning',
          message: '无法获取当前 Messenger 会话，请先打开具体聊天再保存独立配置',
        });
        return;
      }
      saveResult = await ipc.invoke('controller.translateConfigCtr.saveTranslateConfigNew', {
        ...invokeBase,
        ...payload,
        _sessionKey: sessionKey,
      });
    } else {
      const sessionKeyForClear = await resolveIndependentSessionKey();
      saveResult = await ipc.invoke('controller.translateConfigCtr.saveTranslateConfigNew', {
        ...invokeBase,
        ...payload,
        ...(sessionKeyForClear ? { _sessionKey: sessionKeyForClear } : {}),
      });
    }
    if (saveResult?.success) {
      Notification.message({ type: 'success', message: '已保存' });
    } else {
      Notification.message({ type: 'error', message: saveResult?.error || '保存失败' });
      return;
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

/** 能解析当前会话键时优先读合并结果（含 DB）；否则读 translateConfigV3_{platform} 平台全局配置 */
const reloadTranslateSettingsUi = async () => {
  const invokeBase = translateCfgInvokeOpts();
  if (!invokeBase) return;

  try {
    const sessionKey = await resolveIndependentSessionKey();
    console.log(LOG_PREFIX, 'reloadTranslateSettingsUi', 'messengerSessionKey(prop):', props.messengerSessionKey);

    if (sessionKey) {
      const merged = await ipc.invoke('controller.translateConfigCtr.getTranslateConfigNew', {
        ...invokeBase,
        sessionKey,
      });
      console.log(LOG_PREFIX, 'reloadTranslateSettingsUi', 'merged:', merged);
      applyTranslateConfigNew(merged);
      return;
    }
    const savedConfig = await ipc.invoke(
      'controller.translateConfigCtr.getTranslateConfigNew',
      invokeBase,
    );
    applyTranslateConfigNew(savedConfig);
  } catch (_) {}
};

/** 独立翻译：启用 → 禁用 时，表单立即按 translateConfigNewV2 全局配置回填（不合并会话库） */
watch(IsIndependentConfig, async (enabled, wasEnabled) => {
  console.log(LOG_PREFIX,'44444444');
  if (wasEnabled !== true || enabled !== false) return;
  const invokeBase = translateCfgInvokeOpts();
  if (!invokeBase) return;
  try {
    const globalCfg = await ipc.invoke(
      'controller.translateConfigCtr.getTranslateConfigNew',
      invokeBase,
    );
    applyTranslateConfigNew(globalCfg);
  } catch (_) {}
});

onMounted(async () => {
  /** 父模板上的 :key 挂在组件 VNode 上，不会进 props */
  const parentKey = getCurrentInstance()?.vnode?.key;
  console.log(LOG_PREFIX, 'onMounted','0000000', 'key =', parentKey);
  await Promise.all([fetchLanguageList(), getModelOptions(), loadEmotionDictOptions()]);
  await reloadTranslateSettingsUi();
  applySettingsTarget(props.settingsTarget);
});

watch(
  () => [props.messengerChatId, props.messengerSessionKey],
  async ([nextC, nextSk], [prevC, prevSk]) => {
    console.log(LOG_PREFIX,'11111','nextC===》', nextC, nextSk, prevC, prevSk,props.messengerSessionKey);
    if (nextC === prevC && nextSk === prevSk) return;
    if (!props.chatId && !String(props.messengerSessionKey || '').trim()) return;
    await reloadTranslateSettingsUi();
  },
);

watch(
  () => props.settingsTarget,
  (next) =>{
    applySettingsTarget(next);
    console.log(LOG_PREFIX,'222222222');
  },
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

.top-tab:disabled {
  cursor: not-allowed;
  opacity: 0.55;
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

.section-header--disabled {
  cursor: not-allowed;
  opacity: 0.72;
  pointer-events: none;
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
  padding: 8px 0;
  border-bottom: 1px solid #f5f5f5;
  gap: 0px;
}

.form-item--independent {
  align-items: center;
  padding: 10px 6px;
}

.form-item--independent .form-label {
  font-weight: 600;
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
  flex-direction: row;
  align-items: center;
  gap: 12px;
}

.form-hint-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  font-size: 13px;
  line-height: 1.5;
}

.form-hint-label {
  flex-shrink: 0;
  color: #8c8c8c;
}

.form-hint-text {
  flex: 1;
  color: #595959;
  word-break: break-word;
}

.form-hint-text--error {
  color: #f56c6c;
}

.form-actions-buttons {
  display: flex;
  flex-shrink: 0;
  justify-content: flex-end;
  gap: 8px;
  margin-left: auto;
}
</style>
