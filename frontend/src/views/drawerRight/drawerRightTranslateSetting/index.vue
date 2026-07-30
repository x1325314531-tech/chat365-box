<!--
（1）被注入的脚本，必须有定义：window.chat365_getSessionKey函数，用于获取sessionKey；返回结果是：
{  sessionKey, platform }
(2)webview-url-changed
其他组件，通过监听webview-url-changed变化，通知到本插件。
(3)参数的参数有：platform、card-id、session-key、target（可以空）、debug、@close
    隐藏：在「翻译设置」标题区域连续点击 5 次及以上，等同开启 debug（与 props.debug 二选一即可显示）。
-->
<template>
  <div
    class="translate-config"
    v-loading="isLoading"
    element-loading-text="加载中..."   
  >
      <template v-if="showSessionKeyEmpty">
                <div class="empty-state-wrapper empty-state-wrapper--page">
                  <el-empty>
                    <template #description>
                      <div class="empty-state-desc">
                        <p class="empty-state-desc__primary">{{ sessionKeyEmptyDescription }}</p>
                        <p v-if="sessionKeyEmptyDetail" class="empty-state-desc__secondary">{{ sessionKeyEmptyDetail }}</p>
                      </div>
                    </template>
                  </el-empty>
                </div>
      </template>
      <template v-else>
                  <div class="config-header" @click="onConfigHeaderDebugTap">
                      <h3>{{ IsIndependentConfig ? '翻译设置(独立)' : '翻译设置(全局)' }}</h3>
                      <div v-if="debug" style="color:red; text-align:left;">
                        {{ platform }}<br/>
                        {{ effectiveSessionKey }}<br/>
                      </div>
                  </div>

                  <div class="form-item form-item--independent"   >
                    <div class="form-item-left">
                      <div class="form-label">独立翻译配置</div>
                    </div>
                    <el-switch v-model="IsIndependentConfig" style="--el-switch-on-color:#2ed36a;--el-switch-off-color:#bfbfbf" />
                  </div>

                  <div class="config-scroll-area">
                    <div class="config-scroll-inner">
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
      </template>
  </div>
</template>

<script setup>
const LOG_PREFIX = '[TranslateSetting/index.vue]';
const PAGE_LOADING_MAX_MS = 10000;

const isLoading = ref(false);
let pageLoadingTimeoutId = null;

const startPageLoading = () => {
  if (pageLoadingTimeoutId) {
    clearTimeout(pageLoadingTimeoutId);
    pageLoadingTimeoutId = null;
  }
  isLoading.value = true;
  pageLoadingTimeoutId = setTimeout(() => {
    pageLoadingTimeoutId = null;
    isLoading.value = false;
  }, PAGE_LOADING_MAX_MS);
};

const stopPageLoading = () => {
  if (pageLoadingTimeoutId) {
    clearTimeout(pageLoadingTimeoutId);
    pageLoadingTimeoutId = null;
  }
  isLoading.value = false;
};
import { computed, getCurrentInstance, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { ipc } from '@/utils/ipcRenderer';
import Notification from '@/utils/notification';
import {
  hydrateReferenceDataFromMainCache,
  loadBoxAgentModelOptions,
  loadBoxAgentRoleOptions,
  loadBoxAgentThemeOptions,
  loadBoxAgentToneOptions,
  loadTranslationLanguageList,
} from '@/utils/referenceDataRemote';
import LanguageTripleSelectRow from './LanguageTripleSelectRow.vue';
const SESSION_KEY_JS =
  `(function(){try{if(typeof window.chat365_getSessionKey==='function'){var sk=window.chat365_getSessionKey();if(sk==null||sk==='')return null;return sk;}return null;}catch(e){return null;}})()`;

const props = defineProps({
  /** 平台 ID，与 config.json 键 translateConfigV3_{platform} 对应 */
  platform: {
    type: String,
    required: true,
  },
  /** 打开抽屉时默认顶栏：send=发送设置，receive=接收设置 */
  target: {
    type: String,
    default: 'send',
    validator: (v) => v === 'send' || v === 'receive',
  },
  /** 左侧会话卡片 ID（WebView cardId），用于 IPC 定位页面并解析独立配置主键 */
  cardId: {
    type: String,
    default: '',
  },
  /**
   * WebView Bootstrap 随 webview-url-changed 下发的独立配置主键（如facebook:`fb_${userId}_${chatId}`），
   * 有值时优先使用，避免再 invoke 页内 JS 解析。
   * sessionKey是外部传进来的，父组件的 sessionKeyFromWebview → 传到子组件 → 就是这里的 props.sessionKey。没传时默认是 ''。
   * 不能直接改 props.sessionKey，prop 是只读的，子组件改不了父组件传进来的值。
   */
  sessionKey: {
    type: String,
    default: '',
  },
  /** 为 true 时在标题下显示 platform / sessionKey 调试信息 */
  debug: {
    type: Boolean,
    default: false,
  },
  /**
   * 当前 WebView 无法解析出可用 SessionKey 时，`el-empty` 的说明文案（覆盖默认/错误提示）。
   * 留空则使用主文案 `sessionKeyHintError`；二级说明见 `sessionKeyHintErrorDetail`。
   */
  independentSessionKeyErrorDescription: {
    type: String,
    default: '',
  },
});

/** 标题区连点 ≥5 次解锁的本地 debug（隐藏功能），直接复用 debug 变量 */
const debugTapCount = ref(0);
const debug = computed(() => Boolean(props.debug) || debugTapCount.value >= 5);

const onConfigHeaderDebugTap = () => {
  if (debug.value) return;
  debugTapCount.value += 1;
};

watch(
  () => [props.cardId, props.sessionKey],
  () => {
    debugTapCount.value = 0;
  },
);

const normalizedPlatform = computed(() => String(props.platform || '').trim().toLowerCase());

/** 空态主文案（用户可读） */
const sessionKeyHintError = ref('');
/** 空态二级说明（技术/原因补充，可为空） */
const sessionKeyHintErrorDetail = ref('');
/** 最近一次成功解析到的会话主键（props 或页内 JS）；为空表示当前无可用 SessionKey */
const lastResolvedSessionKey = ref('');
const effectiveSessionKey = computed(() => {
  return String(props.sessionKey || lastResolvedSessionKey.value || '').trim();
});

const getIndependentSessionKey = async () => {
  sessionKeyHintError.value = '';
  sessionKeyHintErrorDetail.value = '';
  const skFromProps = String(props.sessionKey || '').trim();
  if (skFromProps) {//从前端props中获取
    lastResolvedSessionKey.value = skFromProps;
    console.log(LOG_PREFIX, 'SessionKey从props中获取:', skFromProps);
    return skFromProps;
  }
  if (!props.cardId) {//cardId为空，是异常的
    lastResolvedSessionKey.value = '';
    sessionKeyHintError.value = '请选择一个会话';
    sessionKeyHintErrorDetail.value = 'cardId is null';
    return '';
  }
  try {//什么时候会出现呢？？？？平台切换到其他平台的时候
    const res = await ipc.invoke('controller.window.sendToWebViewAndRunJS', {
      cardId: props.cardId,
      code: SESSION_KEY_JS,
    });
    if (!res?.status) {
      lastResolvedSessionKey.value = '';
      sessionKeyHintError.value = '请选择一个会话';
      sessionKeyHintErrorDetail.value = 'sendToWebViewAndRunJS failed';
      return '';
    } 
    let webSessionKey = '';
    let webPlatform = '';
    if (res.data != null && res.data !== '' && typeof res.data === 'object') {  //res.data固定格式：{"sessionKey": "","platform": "facebook"}
      webSessionKey = String(res.data.sessionKey ?? '').trim();
      webPlatform = String(res.data.platform ?? '').trim().toLowerCase();
      // 抽屉所属平台（props.platform），与 WebView 返回的 webPlatform 比对
      const drawerPlatform = normalizedPlatform.value;
      console.log(LOG_PREFIX, '收到sendToWebViewAndRunJS消息（sk, webPlatform, drawerPlatform）：', webSessionKey, webPlatform, drawerPlatform);
      //判断平台是否一致
      if (webPlatform && drawerPlatform && webPlatform !== drawerPlatform) {
        lastResolvedSessionKey.value = '';
        sessionKeyHintError.value = '请重新选择一个会话';
        sessionKeyHintErrorDetail.value = `「${webPlatform}」-「${drawerPlatform}」 is not consistent`;
        return '';
      }
       //判断cardId是否一致(待完成)
      if (webSessionKey) {
        lastResolvedSessionKey.value = webSessionKey;
        sessionKeyHintError.value = '';
        sessionKeyHintErrorDetail.value = '';
        emit('update:sessionKey', webSessionKey);
        return webSessionKey;
      }
    }
  } catch (_) {}
  lastResolvedSessionKey.value = '';
  sessionKeyHintError.value = '请选择一个会话';
  sessionKeyHintErrorDetail.value = '';
  return '';
};

const emit = defineEmits(['close', 'update:sessionKey']);

const translateCfgInvokeOpts = (extra = {}) => {
  const platform = normalizedPlatform.value;
  if (!platform) return null;
  return { platform, ...extra };
};

const activeTopTab = ref('send');
/** 独立翻译配置开关：与发送/接收表单并列，持久化在 translateConfig 根级 */
const IsIndependentConfig = ref(false);
/** 底部：平台缺失；Session 异常由中间 el-empty 展示时不再重复底部红字 */
const platformHintText = computed(() => {
  if (!normalizedPlatform.value) return 'platform is required!';
  if (showSessionKeyEmpty.value) return '';
  return sessionKeyHintError.value;
});

/** 有平台时，只要当前无可用 SessionKey（props 与页内解析均无），统一展示空态（独立/全局一致） */
const showSessionKeyEmpty = computed(
  () => !!normalizedPlatform.value && !String(lastResolvedSessionKey.value || '').trim(),
);

const sessionKeyEmptyDescription = computed(() => {
  const override = String(props.independentSessionKeyErrorDescription || '').trim();
  if (override) return override;
  return sessionKeyHintError.value || '请选择一个会话';
});

const sessionKeyEmptyDetail = computed(() => {
  if (String(props.independentSessionKeyErrorDescription || '').trim()) return '';
  return String(sessionKeyHintErrorDetail.value || '').trim();
});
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
const languageList = ref([...FALLBACK_LANGUAGE_LIST]);
const modelOptions = ref([]);
const toneOptions = ref([]);
const themeOptions = ref([]);
const roleOptions = ref([]);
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

const applyTarget = (tab) => {
  activeTopTab.value = tab === 'receive' ? 'receive' : 'send';
};

const handleCancel = () => {
  emit('close');
};

const toggleSection = (key) => {
  if (!IsIndependentConfig.value) return;
  expandedSections[key] = !expandedSections[key];
};

const normalizeLanguageCodeForTranslation = (code) => {
  // if (!code) return 'zh';
  // const normalizedCode = String(code).trim().toLowerCase();
  // const languageCodeMapping = {
  //   'zh-cn': 'zh',
  //   'zh-tw': 'zh-tw',
  //   'zh-hk': 'zh-tw',
  //   'en-us': 'en',
  //   'en-gb': 'en',
  // };
  // const mapped = languageCodeMapping[normalizedCode];
  // if (mapped) {
  //   const hit = languageList.value.find((l) => String(l.code).toLowerCase() === mapped.toLowerCase());
  //   return hit ? hit.code : mapped;
  // }
  // return normalizedCode  || 'zh';
  return String(code).trim();//不修改大小写和替换，完全跟接口一致！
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
    const sessionKey = await getIndependentSessionKey();
    if (!sessionKey) {
      Notification.message({
        type: 'warning',
        message: '无法获取当前会话，请先打开具体聊天再保存独立配置',
      });
      return;
    }
    let saveResult = await ipc.invoke('controller.translateConfigCtr.saveTranslateConfigForDrawerRight', {
      ...invokeBase,
      ...payload,
      sessionKey: sessionKey,
    });
  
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
    console.error(LOG_PREFIX,'  save config failed:', error);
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
    const sessionKey = await getIndependentSessionKey();
    console.log(LOG_PREFIX, 'reloadTranslateSettingsUi', 'sessionKey(prop):', props.sessionKey);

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
  startPageLoading();
  try {
    const cached = await hydrateReferenceDataFromMainCache();
    if (cached.langs?.length) languageList.value = cached.langs;
    if (cached.models?.length) modelOptions.value = cached.models;
    if (cached.tone?.length) toneOptions.value = cached.tone;
    if (cached.theme?.length) themeOptions.value = cached.theme;
    if (cached.role?.length) roleOptions.value = cached.role;
    /** 父模板上的 :key 挂在组件 VNode 上，不会进 props */
    const parentKey = getCurrentInstance()?.vnode?.key;
    console.log(LOG_PREFIX, 'onMounted', 'key =', parentKey);
    await Promise.all([fetchLanguageList(), getModelOptions(), loadEmotionDictOptions()]);
    await reloadTranslateSettingsUi();
    applyTarget(props.target);
  } finally {
    stopPageLoading();
  }
});

onBeforeUnmount(() => {
  stopPageLoading();
});

watch(
  () => [props.cardId, props.sessionKey],
  async ([nextCardId, nextSk], [prevCardId, prevSk]) => {
    if (nextCardId === prevCardId && nextSk === prevSk) return;
    if (!props.cardId && !String(props.sessionKey || '').trim()) return;
    await reloadTranslateSettingsUi();
  },
);

watch(
  () => props.target,
  (next) => {
    applyTarget(next);
    console.log(LOG_PREFIX,'222222222');
  },
);
</script>

<style scoped>
.translate-config { 
  background: #fff;
  border-radius: 8px;
  /* 上/左/下 14px；右侧 0，滚动条贴面板右缘 */
  padding-top: 14px;
  padding-bottom: 14px;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  box-sizing: border-box;
}

.config-header,
.form-item--independent,
.config-scroll-inner,
.form-actions,
.empty-state-wrapper--page {
  padding-right: 20px;
  padding-left: 20px;
  box-sizing: border-box;
}

.config-header {
  flex-shrink: 0;
  padding-top: 14px;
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
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  -webkit-overflow-scrolling: touch;
}

.empty-state-wrapper {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 200px;
}

/** SessionKey 缺失时占满整块翻译设置面板（含原顶栏、独立开关、底部按钮区域） */
.empty-state-wrapper--page {
  flex: 1;
  min-height: 0;
  width: 100%;
  align-self: stretch;
}

.empty-state-desc {
  text-align: center;
  max-width: 280px;
  margin: 0 auto;
}

.empty-state-desc__primary {
  margin: 0;
  font-size: 14px;
  color: #606266;
  line-height: 1.5;
}

.empty-state-desc__secondary {
  margin: 8px 0 0;
  font-size: 12px;
  color: #909399;
  line-height: 1.45;
  word-break: break-word;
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
  padding: 14px 0 6px;
}

.form-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding-top: 8px ;
  padding-bottom: 8px;
  border-bottom: 1px solid #f5f5f5;
  gap: 0px;
}

.form-item--independent {
  align-items: center;
  padding-top: 10px;
  padding-bottom: 10px;
  flex-shrink: 0;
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
  flex-shrink: 0;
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
