<script setup>
import { computed, onMounted, ref, toRaw, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ipc } from '@/utils/ipcRenderer';
import { get, post } from '@/utils/request';
import MessageTip from '@/views/components/MessageTip.vue';
import Notification from "@/utils/notification";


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
  initialText: {
    type: String,
    default: ''
  }
});
const emit = defineEmits(['close','polishingChangeEnabled']);
const activeTab = ref('polish');
const originalText = ref(props.initialText);
const polishedText = ref('');
const translatedText = ref('');
const aiTranslationText = ref('')
const isLoading = ref(false);
const isTranslationEnabled = ref(false);
const aiTranslationenToZhText = ref('')
const aiTranslationenToZhEnabled = ref(false)
const isEditingTranslation = ref(false) // 控制是否处于编辑模式
// AI 润色推荐列表状态
const suggestions = ref([]);
const selectedIndex = ref(-1);
const dictTone = ref([]);
const dictTheme = ref([]);
const dictRole = ref([]);
const languageList =ref([])
const aiPolishEnabled= ref(false)
const defaultLocalConfig = {
  enabled: false,
  tone: '',
  theme: '',
  role: '',
  toneName: t('aiPolish.default'),
  themeName: t('aiPolish.default'),
  roleName: t('aiPolish.default'),
  // historyCount: 3
};
const defaultLocalAitranslateConfig= {
  aiTranslationPreview: false,
  aiTranslationTargetLang: "en",
  aiTranslationToggle:false,
  enTargetLang:"american",
  historyCount: 3,
  historyCountToggle: true,
  model: "Gemini",
  validationLevel: "rules",
  enabled: false
}
const enLangOtions = computed(()=> [
  { label: `${t('settings.enUsTargetLang')}`, value: 'american' },
  { label: `${t('settings.enGbTargetLang')}`, value: 'british' },
])
const historyOptions = computed(() => [
  { label: t('aiPolish.historyCount', { n: 3 }), value: 3 },
  { label: t('aiPolish.historyCount', { n: 5 }), value: 5 },
  { label: t('aiPolish.historyCount', { n: 10 }), value: 10 }
]);
const aiPolishingDisabled= computed(() => { 
   return !globalConfig.value.aiReplyToggle
})
const aiTranslationDisabled =computed(()=>{ 
  return !globalAiTranslationConfig.value.aiTranslationToggle
})
const isAiTranslateAiPolishText = computed  (()=> {
  return polishedText.value ?  polishedText.value :aiTranslationText.value 
})
const config = ref({
  ...defaultLocalConfig
});
const aiTranslateConfig =  ref({ 
  ...defaultLocalAitranslateConfig
})
const sessionConfigKey = computed(() => {
  const cardId = String(props.chatId || '').trim();
  const cid = String(props.conversationId || '').trim();
  return cid ? `${cardId}::${cid}` : cardId;
});

const globalConfig = ref({
  tone: 'default',
  theme: 'default',
  role: 'default',
  model: 'Gemini',
  historyCount: 3,
  toneName: t('aiPolish.default'),
  themeName: t('aiPolish.default'),
  roleName: t('aiPolish.default')
});
const globalAiTranslationConfig = ref({ 
    aiTranslationToggle: false,
    aiTranslationPreview: false,
    model: 'Gemini',
    historyCountToggle: true,
    historyCount: 3,
    aiTranslationTargetLang: '',
    enTargetLang: '',
    validationLevel: 'rules'
})
const translateConfig = ref({
  sendTargetLang: 'zh'
});

const toneDisplayName = computed(() => {
  return config.value.enabled
    ? (config.value.toneName || t('aiPolish.default'))
    : (globalConfig.value.toneName || t('aiPolish.default'));
});

const themeDisplayName = computed(() => {
  return config.value.enabled
    ? (config.value.themeName || t('aiPolish.default'))
    : (globalConfig.value.themeName || t('aiPolish.default'));
});

const roleDisplayName = computed(() => {
  return config.value.enabled
    ? (config.value.roleName || t('aiPolish.default'))
    : (globalConfig.value.roleName || t('aiPolish.default'));
});


const hasActiveConversation = computed(() => {
  const cid = String(props.conversationId || '').trim();
  return !!cid && cid !== 'default' && cid !== 'null' && cid !== 'undefined';
});

const tabLabel = computed(() => {
  const isTranslationEnabled = globalAiTranslationConfig.value?.aiTranslationToggle === true;
  const isReplyEnabled = globalConfig.value?.aiReplyToggle === true;
  if (isTranslationEnabled && isReplyEnabled) {
    return t('quickItems.aiTranslationAndAiPolish');
  }
  if (isReplyEnabled) {
    return t('quickItems.aiPolish');
  }
  if (isTranslationEnabled) {
    return t('quickItems.aiTranslation');
  }
  return t('quickItems.aiTranslation'); // 默认显示
});
const titleName = computed(()=> {
    const isTranslationEnabled = globalAiTranslationConfig.value?.aiTranslationToggle === true;
  const isReplyEnabled = globalConfig.value?.aiReplyToggle === true;
  if (isTranslationEnabled && isReplyEnabled) {
    return t('quickItems.aiTranslationAndAiPolishTitle');
  }
  if (isReplyEnabled) {
    return t('quickItems.aiPolishTitle');
  }
  if (isTranslationEnabled) {
    return t('quickItems.aiTranslationTitle');
  }
  return t('quickItems.aiTranslationTitle'); // 默认显示
})
onMounted(async () => {
  await fetchDicts();
  await loadGlobalAiConfig();
  await loadTranslateConfig();
  await loadSessionConfig();
  await loadGlobalAiTranslationsConfig()
  await fetchLanguageList()
  if (hasActiveConversation.value && originalText.value) {
    handleAiTranslationAndPolishing();
  }
});

watch(
  () => props.initialText,
  (newVal) => {
    // 允许空值赋值以支持重置，但在有值时强制更新
    originalText.value = newVal || '';
    if (newVal && hasActiveConversation.value) {
      handleAiTranslationAndPolishing();
    }
  },
  { immediate: true }
);

watch(
  () => hasActiveConversation.value,
  (available) => {
    // 如果没有活跃会话，且原本就没内容，则才执行清空，防止在同步期间误伤
    if (!available && !props.initialText) {
      originalText.value = '';
      polishedText.value = '';
      translatedText.value = '';
      isLoading.value = false;
    }
  },
  { immediate: true }
);
 watch(
  ()=> globalConfig.value.aiReplyToggle,
  (newVal)=>{
    if(!newVal) {
      config.value.enabled = false
      // 如果润色和翻译都关闭了，自动关闭面板
      if (!globalAiTranslationConfig.value.aiTranslationToggle) {
        emit('close');
      }
    }
  }, { immediate: true }
 )
  watch(
  ()=> globalAiTranslationConfig.value.aiTranslationToggle,
  (newVal)=>{
    if(!newVal) {
      aiTranslateConfig.value.enabled = false
      // 如果润色和翻译都关闭了，自动关闭面板
      if (!globalConfig.value.aiReplyToggle) {
        emit('close');
      }
    }
  }, { immediate: true }
 )
watch(
  () => sessionConfigKey.value,
  async () => {
    await loadSessionConfig();
  }
);

async function fetchDicts() {
  const toneRes = await ipc.invoke('controller.window.getDictData', 'box_agent_tone');
  if (toneRes && toneRes.code === 200) dictTone.value = toneRes.data;

  const themeRes = await ipc.invoke('controller.window.getDictData', 'box_agent_theme');
  if (themeRes && themeRes.code === 200) dictTheme.value = themeRes.data;

  const roleRes = await ipc.invoke('controller.window.getDictData', 'box_agent_role');
  if (roleRes && roleRes.code === 200) dictRole.value = roleRes.data;
}

async function loadSessionConfig() {
  const cached = await ipc.invoke('controller.window.getSessionConfig', sessionConfigKey.value);
  if (cached) {
    if (cached.polish) {
      config.value = { ...defaultLocalConfig, ...cached.polish };
    } else {
      // 兼容旧格式
      config.value = { ...defaultLocalConfig, ...cached };
    }

    if (cached.translate) {
      aiTranslateConfig.value = { ...defaultLocalAitranslateConfig, ...cached.translate };
    }
    // 强制检查全局开关状态，防止从缓存加载了开启状态但全局已关闭
    if (!globalConfig.value.aiReplyToggle) {
      config.value.enabled = false;
    }
  } else {
    config.value = { ...defaultLocalConfig };
    aiTranslateConfig.value = { ...defaultLocalAitranslateConfig };
  }
}

async function loadGlobalAiConfig() {
  try {
    const res = await ipc.invoke('get-ai-config');
    console.log('AICONFIG', res)
    const whatsappConfig = res?.whatsapp || res;
    if (whatsappConfig && typeof whatsappConfig === 'object') {
      globalConfig.value = {
        ...globalConfig.value,
        ...whatsappConfig,
        toneName: whatsappConfig.toneName || t('aiPolish.default'),
        themeName: whatsappConfig.themeName || t('aiPolish.default'),
        roleName: whatsappConfig.roleName || t('aiPolish.default'),
        historyCount: Number(whatsappConfig.historyCount) || 3,
        model: whatsappConfig.model || 'Gemini'
      };
      // 初始化局部润色开关状态
      aiPolishEnabled.value = globalConfig.value.aiReplyToggle;
    }
  } catch (e) {
    console.error('loadGlobalAiConfig failed', e);
  }
}
//AI翻译
 async function loadGlobalAiTranslationsConfig() {
     try {
    const res = await ipc.invoke('get-ai-translate-config');
    console.log('AICONFIG', res)
    const whatsappConfig = res?.whatsapp || res;
    if (whatsappConfig && typeof whatsappConfig === 'object') {
      globalAiTranslationConfig.value = {
        ...globalAiTranslationConfig.value,
        ...whatsappConfig,
        historyCount: Number(whatsappConfig.historyCount) || 3,
        model: whatsappConfig.model || 'Gemini'
      };
      aiPolishEnabled.value = whatsappConfig.aiPolishingSwitch
    }

  } catch (e) {
    console.error('loadGlobalAiConfig failed', e);
  }
 }
async function loadTranslateConfig() {
  try {
    const res = await ipc.invoke('get-translate-config');
    if (res && typeof res === 'object') {
      translateConfig.value = {
        ...translateConfig.value,
        ...res
      };
    }
  } catch (e) {
    console.error('loadTranslateConfig failed', e);
  }
}
// 保存AI润色配置
// 保存AI配置到主进程及Webview
async function syncSessionConfigToMain() {
  const polishPayload = JSON.parse(JSON.stringify(toRaw(config.value)));
  const translatePayload = JSON.parse(JSON.stringify(toRaw(aiTranslateConfig.value)));

  const sessionData = {
    polish: polishPayload,
    translate: translatePayload
  };

  await ipc.invoke('controller.window.saveSessionConfig', {
    chatId: sessionConfigKey.value,
    config: sessionData
  });

  // 同步给 WebView 的仍保持原有格式（若 WV 只需要润色配置）
  await ipc.invoke('controller.window.sendToWv', {
    chatId: props.chatId,
    channel: 'sync-ai-config',
    args: [polishPayload]
  });
}

// 保存AI润色配置
async function saveConfig() {
  if(globalConfig.value?.aiReplyToggle) {
      const tone = dictTone.value.find((i) => i.dictValue === config.value.tone);
  if (tone) config.value.toneName = tone.dictLabel;

  const theme = dictTheme.value.find((i) => i.dictValue === config.value.theme);
  if (theme) config.value.themeName = theme.dictLabel;

  const role = dictRole.value.find((i) => i.dictValue === config.value.role);
  if (role) config.value.roleName = role.dictLabel;

  await syncSessionConfigToMain();
  }else { 
     config.value.enabled = false
    
  }

}

async function saveAiTranslateConfig() { 
  if(globalAiTranslationConfig.value.aiTranslationToggle){
     await syncSessionConfigToMain();
  }else {
    aiTranslateConfig.value.enabled =false
  }
 
}
// AI翻译和AI润色
async function  handleAiTranslationAndPolishing() {
  if(globalAiTranslationConfig.value.aiTranslationToggle) { 
     await  handleAiTranslation()
     

    
  }else {
    handlePolish()
  }


}
 // AI翻译接口
async function handleAiTranslation() { 
   if (!hasActiveConversation.value) return;
  if (!originalText.value) return;

  isLoading.value = true;
  polishedText.value = '';
  translatedText.value = '';

  try {
     const useLocal = aiTranslateConfig.value.enabled;
      const resolvedHistoryCount =useLocal? aiTranslateConfig.value.historyCount:  globalAiTranslationConfig.value.historyCountToggle&&globalAiTranslationConfig.value.historyCount>0? Number(globalAiTranslationConfig.value.historyCount):0;
    const historyRes = await ipc.invoke('controller.window.getChatHistory', {
      chatId: String(props.chatId || '').trim(),
      count: resolvedHistoryCount
    });
    console.log('historyRes', historyRes)
    const history = Array.isArray(historyRes?.data)
      ? historyRes.data
      : (Array.isArray(historyRes) ? historyRes : []);
   
    const config = useLocal ? aiTranslateConfig.value : globalAiTranslationConfig.value;
    
    const params = {
      content: originalText.value,
      targetLanguage: config.aiTranslationTargetLang || 'en',
      validationLevel: config.validationLevel || 'full',
      englishDialect: config.enTargetLang || 'british',
      modelName: globalAiTranslationConfig.value.model || 'Gemini',
      history: history
    };
    console.log('params', params)
    const res = await post('/app/agentChat/translate', params, { showError: false });
    if (res && res.code === 200) {
     
        aiTranslationText.value = res.data.translatedContent;
          isEditingTranslation.value = false;
          selectedIndex.value = -2
       if(aiPolishEnabled.value && originalText.value) {
           handlePolish()
       }
      if (aiTranslationenToZhEnabled.value&&aiTranslationText.value) {
        handleTranslate(aiTranslationText.value);
      }
       console.log('aiTranslationText', aiTranslationText.value);
    }
  } catch (e) {
    
    if (!e.isHandled) {
      if (messageTipRef.value) {
        messageTipRef.value.show(`${t('aiPolish.polishFailed')}: ${e.message}`, 'error');
      }
    }
  } finally {
    isLoading.value = false;
  }
}
async function handlePolish() {
  if (!hasActiveConversation.value) return;
  if (!originalText.value) return;

  isLoading.value = true;
  polishedText.value = '';
  translatedText.value = '';

  try {
    const resolvedTone = config.value.enabled
      ? (config.value.tone || globalConfig.value.tone)
      : globalConfig.value.tone;
    const resolvedTheme = config.value.enabled
      ? (config.value.theme || globalConfig.value.theme)
      : globalConfig.value.theme;
    const resolvedRole = config.value.enabled
      ? (config.value.role || globalConfig.value.role)
      : globalConfig.value.role;

    const resolvedHistoryCount = config.value.enabled && globalConfig.value.aiReplyToggle? (Number(config.value.historyCount)):globalConfig.value.historyCount
      ? globalConfig.value.aiReplyToggle?  globalConfig.value.historyCount: (Number(config.value.historyCount) || 3) 
      : (Number(globalConfig.value.historyCount) || 3);
      console.log('配置文件', config.value, globalConfig.value)
     console.log(' props.chatId',resolvedHistoryCount,  props.chatId)
    const historyRes = await ipc.invoke('controller.window.getChatHistory', {
      chatId: String(props.chatId || '').trim(),
      count: resolvedHistoryCount
    });
    console.log('historyRes', historyRes)
    const history = Array.isArray(historyRes?.data)
      ? historyRes.data
      : (Array.isArray(historyRes) ? historyRes : []);

    const params = {
      content: originalText.value,
      history,
      tone: resolvedTone,
      theme: resolvedTheme,
      role: resolvedRole,
      targetLanguage: 'en',
      modelName: globalConfig.value.model || 'Gemini',
      suggestionCount:resolvedHistoryCount
    };
console.log('params', params)
    const res = await post('/app/agentChat', params, { showError: false });
    if (res && res.code === 200) {
      if (Array.isArray(res.data.suggestions) && res.data.suggestions.length > 0) {
        suggestions.value = res.data.suggestions;
        // selectedIndex.value = 0;
        // polishedText.value = suggestions.value[0] || '';
      } else {
        suggestions.value = [];
        selectedIndex.value = -1;
        polishedText.value = res.data.content || '';
      }

      if (isTranslationEnabled.value && polishedText.value) {
        handleTranslate(polishedText.value);
      }
    }
  } catch (e) {
    
    if (!e.isHandled) {
      if (messageTipRef.value) {
        messageTipRef.value.show(`${t('aiPolish.polishFailed')}: ${e.message}`, 'error');
      }
    }
  } finally {
    isLoading.value = false;
  }
}

 async function selectSuggestion(index) {
  if (index === selectedIndex.value)  {
      selectedIndex.value = ''
      polishedText.value= ''
      return
  };
  selectedIndex.value = index;
  polishedText.value = suggestions.value[index] || '';
  
  if (isTranslationEnabled.value && polishedText.value) {
     const res=  await handleTranslate(polishedText.value);
     translatedText.value = res
  }
}

async function selectTranslation() {
  if (!aiTranslationText.value) return;
  if (selectedIndex.value === -2) {
    selectedIndex.value = -1;
    return;
  }
  selectedIndex.value = -2;
  polishedText.value = '';
}

async function handleTranslate(text) {
  if (!text) return;
  try {
    const res = await post('/app/translate', {
      text: text,
     targetLang: "zh",
      fromLang: "en"

    }, { showError: false });
    if (res && res.code === 200) {
      return res.data||''
    }
  } catch (e) {
    console.error('handleTranslate failed', e);
  }
}
//AI润色开关
async function handlePolishToggle(enabled) { 
  // if(!globalAiTranslationConfig.value.aiReplyToggle&&!aiTranslateConfig.enabled) {
  //     aiPolishEnabled.value = !enabled
  //    Notification.message({ message: t('settings.aiPolishNotEnabled'), type: 'info' })
  //   return 
  // }
  console.log('互斥逻辑： 润色开关',enabled)
  aiPolishEnabled.value = enabled 
  // 先完成配置持久化，再通知父组件刷新右侧文案，避免读取到旧值
  const [aiConfigRes, aiTranslateRes] = await Promise.all([
    ipc.invoke('get-ai-config'),
    ipc.invoke('get-ai-translate-config')
  ]);

  if (aiConfigRes?.whatsapp) {
    aiConfigRes.whatsapp.aiReplyToggle = aiPolishEnabled.value;
    globalConfig.value.aiReplyToggle = aiPolishEnabled.value;
    console.log('互斥逻辑：已同步 AI 润色开关 aiConfigRes', aiConfigRes);
    await ipc.invoke('save-ai-config', JSON.parse(JSON.stringify(aiConfigRes)));
    localStorage.setItem('aiConfig', JSON.stringify(aiConfigRes));
  }

  if (aiTranslateRes?.whatsapp) {
    aiTranslateRes.whatsapp.aiPolishingSwitch = aiPolishEnabled.value;
    console.log('互斥逻辑：已同步 AI 润色开关 aiTranslateRes', aiTranslateRes);
    await ipc.invoke('save-ai-translate-config', JSON.parse(JSON.stringify(aiTranslateRes)));
    localStorage.setItem('aiTranslateConfig', JSON.stringify(aiTranslateRes));
  }

  emit('polishingChangeEnabled')


    
  }
//AI翻译开关英文翻译中文
async function  handleAiTranslationToggle(enabled) { 
  aiTranslationenToZhEnabled.value = enabled
  if(!aiTranslationenToZhEnabled.value) { 
     aiTranslationenToZhText.value= ''
      return;
  }
  if(!aiTranslationText.value) return
  const res=  await handleTranslate(aiTranslationText.value)
   aiTranslationenToZhText.value = res;
}
//润色翻译开关
async function handleTranslationToggle(enabled) {
  if (!enabled) {
    translatedText.value = '';
    return;
  }
  if (!polishedText.value) return;
  const res= await handleTranslate(polishedText.value);
  translatedText.value = res;

}

async function applyToDraft() {
  if (!polishedText.value) return;

  const result = await ipc.invoke('controller.window.sendToWv', {
    chatId: props.chatId,
    channel: 'apply-polish-to-draft',
    args: [polishedText.value]
  });

  if (messageTipRef.value) {
    messageTipRef.value.show(
      result?.status ? t('aiPolish.applySuccess') : t('aiPolish.applyFailed'),
      result?.status ? 'success' : 'error'
    );
  }
}
 //AI翻译预览 双击编辑
 
 async function finishTranslationEdit() { 
  finishTranslationEdit.value =false
 }
async function sendImmediate() {
   polishedText.value =  polishedText.value ? polishedText.value : aiTranslationText.value
  if (!polishedText.value) return;

  const result = await ipc.invoke('controller.window.sendToWv', {
    chatId: props.chatId,
    channel: 'send-polished-message',
    args: [polishedText.value]
  });

  if (messageTipRef.value) {
    messageTipRef.value.show(
      result?.status ? t('aiPolish.sendSuccess') : t('aiPolish.sendFailed'),
      result?.status ? 'success' : 'error'
    );
  }
  originalText.value = '';
  polishedText.value = '';
  aiTranslationText.value = '';
  suggestions.value = [];
  selectedIndex.value = -1;
}
const fetchLanguageList = async () => {
  try {
    const res = await get('/app/languageList/languageList');
    if (res && res.code === 200) {
      languageList.value = res.data;
    }
  } catch (error) {
    console.error('获取语言列表失败:', error);
  }
};
const languageChange = (val) => { 
//    aiConfig[activeAiPlatform.value]. = languageList.value.find((item)=> item.value===val)?.label
}
</script>

<template>
  <div class="ai-polish-panel">
    <div v-if="hasActiveConversation">
      <div class="panel-header">
        <div class="panel-title"><span class="star">✦</span>{{ $t('aiPolish.title') }} {{  titleName }}</div>
        <button class="panel-close" type="button" @click="emit('close')">&times;</button>
      </div>

      <!-- 局部提示语 -->
      <MessageTip ref="messageTipRef" top="84px" />

    <el-tabs v-model="activeTab" class="ai-tabs">
      <el-tab-pane :label="tabLabel" name="polish">
        <div class="tab-scroll-wrap">
          <div class="content-row">
            <div class="left-col">
              <div class="block-label"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg> {{ $t('aiPolish.original') }}</div>
              <el-input
                v-model="originalText"
                class="original-input"
                type="textarea"
                :rows="9"
                resize="none"
                :placeholder="$t('aiPolish.originalPlaceholder')"
                @blur="handleAiTranslationAndPolishing"
              />
            </div>
                  <div class="right-col" v-if="globalAiTranslationConfig.aiTranslationToggle">
              <div class="block-label suggest-label">
                <div class="suggest-label-left">
                  <span class="star">✦</span>
                  <span>{{ $t('aiTranslation.suggestions') }}</span>
                </div>
                <div class="suggest-tools" v-if="false"> 
                  <span class="translate-text">{{ $t('aiPolish.translateToZh') }}</span>
                  <el-switch
                    v-model="aiTranslationenToZhEnabled"
                    class="translate-switch"
                    style="--el-switch-on-color: #22C55E; --el-switch-off-color: #bfbfbf"
                    @change="handleAiTranslationToggle"
                  />
                </div>
                      <div class="suggest-tools"> 
                  <span class="translate-text">{{ $t('aiPolish.aiPolishEnabledTexe') }}</span>
                  <el-switch
                    v-model="aiPolishEnabled"
                    class="translate-switch"
                    style="--el-switch-on-color: #22C55E; --el-switch-off-color: #bfbfbf"
                    @change="handlePolishToggle"
                  />
                </div>
              </div>
              
              <div class="suggestion-box ai-translation-box" :class="{ 'is-empty': !isLoading && ! aiTranslationText, 'active': selectedIndex === -2 }" v-loading="isLoading" @click="selectTranslation">
                <template v-if="aiTranslationText">
                      <template v-if="globalAiTranslationConfig.aiTranslationPreview || aiTranslateConfig.aiTranslationPreview">
                        <el-input
                     v-if="isEditingTranslation"
                       v-model="aiTranslationText"
                      type="textarea"
                       autosize
                       class="edit-translation-input"
                      @blur="finishTranslationEdit"
                     @keyup.enter.ctrl="finishTranslationEdit"
                     />
               <div v-else class="suggestion-text preview-mode"  @dblclick="isEditingTranslation = true" title="双击进行编辑">
                  {{ aiTranslationText }}
                     </div>
                      </template>
                      <template v-else>
                        <div class="suggestion-text">{{ aiTranslationText }}</div>
                       </template>
              
                  <div v-if="aiTranslationenToZhText" class="translation-text">{{ aiTranslationenToZhText }}</div>
                </template>
                <div v-else class="suggestion-empty">
                  <div class="empty-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path d="M12 3L13.9 8.1L19 10L13.9 11.9L12 17L10.1 11.9L5 10L10.1 8.1L12 3Z" fill="currentColor" />
                    </svg>
                  </div>
                  <div class="empty-title">{{ $t('aiTranslation.noSuggestions') }}</div>
                  <div class="empty-tip">{{ $t('aiTranslation.noSuggestionsDesc') }}</div>
                </div>
              </div>
            </div>
            <div class="right-col" v-if="(globalConfig.aiReplyToggle&&aiPolishEnabled) || aiTranslateConfig.enabled &&aiPolishEnabled">
              <div class="block-label suggest-label">
                <div class="suggest-label-left">
                  <span class="star">✦</span>
                  <span>{{ $t('aiPolish.suggestions') }}</span>
                </div>
                <div class="suggest-tools">
                  <span class="translate-text">{{ $t('aiPolish.translateToZh') }}</span>
                  <el-switch
                    v-model="isTranslationEnabled"
                    class="translate-switch"
                    style="--el-switch-on-color: #22C55E; --el-switch-off-color: #bfbfbf"
                    @change="handleTranslationToggle"
                  />
                </div>
              </div>
              
              <div class="suggestion-box" :class="{ 'is-empty': !isLoading && !polishedText }" v-loading="isLoading">
                <template v-if="polishedText">
                  <div class="suggestion-text">{{ polishedText }}</div>
                  <div v-if="translatedText" class="translation-text">{{ translatedText }}</div>
                </template>
                <div v-else class="suggestion-empty">
                  <div class="empty-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path d="M12 3L13.9 8.1L19 10L13.9 11.9L12 17L10.1 11.9L5 10L10.1 8.1L12 3Z" fill="currentColor" />
                    </svg>
                  </div>
                  <div class="empty-title">{{ $t('aiPolish.noSuggestions') }}</div>
                  <div class="empty-tip">{{ $t('aiPolish.noSuggestionsDesc') }}</div>
                </div>
              </div>
            </div>
          </div>

          <div class="ai-polish-recommend-body" v-if="globalConfig.aiReplyToggle&&aiPolishEnabled || aiTranslateConfig.enabled &&aiPolishEnabled ">
            <div class="ai-polist-recommend--title"> {{ $t('aiPolish.airetouchingRecommendation') }}</div>
            <div class="ai-polish-list" v-loading="isLoading" element-loading-background="rgba(238, 240, 239, 0.8)">
              <template v-if="suggestions.length > 0">
                <div 
                  v-for="(s, index) in suggestions" 
                  :key="index"
                  class="ai-polish-item"
                  :class="{ active: selectedIndex === index }"
                  @click="selectSuggestion(index)"
                >
                  <div class="item-head">
                    <span class="star">✦</span>
                    <span class="item-index">{{ $t('aiPolish.suggestionNum', { n: index + 1 }) }}</span>
                  </div>
                  <div class="item-preview">{{ s }}</div>
                </div>
              </template>
              <div v-else-if="!isLoading" class="no-suggestions-text">
               {{ $t('aiPolish.noAiRetouchingeavailable') }}
              </div>
            </div>
          </div>
        
          <div class="style-panel" v-if="globalConfig.aiReplyToggle&&aiPolishEnabled || aiTranslateConfig.enabled &&aiPolishEnabled">
            <div class="style-title">{{ $t('aiPolish.replyStyle') }}</div>

            <div class="style-inline-row">
              <div class="style-item">
                <span class="style-name">{{ $t('aiPolish.tone') }}</span>
                <el-tag class="style-tag" round>{{ toneDisplayName }}</el-tag>
              </div>
              <div class="style-item">
                <span class="style-name">{{ $t('aiPolish.theme') }}</span>
                <el-tag class="style-tag" round>{{ themeDisplayName }}</el-tag>
              </div>
              <div class="style-item">
                <span class="style-name">{{ $t('aiPolish.role') }}</span>
                <el-tag class="style-tag" round>{{ roleDisplayName }}</el-tag>
              </div>
            </div>
          </div>
        </div>

        <div class="bottom-actions">
          <el-button class="action-btn  action-primary" :disabled="!isAiTranslateAiPolishText" @click="sendImmediate">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
            {{ $t('aiPolish.sendChat') }}
          </el-button>
        </div>
      </el-tab-pane>

      <el-tab-pane :label="$t('aiPolish.tabSettings')" name="settings">
        <div class="tab-scroll-wrap">
          <div class="settings-wrap">
            <div class="setting-row">
              <div class="setting-label">
                <div class="main-label">{{ $t('aiPolish.enableSessionConfig') }}</div>
                <div class="sub-label">{{ $t('aiPolish.enableSessionConfigDesc') }}</div>
              </div>
              <el-switch v-model="config.enabled" :disabled="aiPolishingDisabled" style="--el-switch-on-color: #2ed36a; --el-switch-off-color: #bfbfbf" @change="saveConfig" />
            </div>

            <template v-if="config.enabled">
              <div class="setting-field">
                <div class="field-label">{{ $t('aiPolish.toneLabel') }}</div>
                <el-select v-model="config.tone" :placeholder="$t('aiPolish.tonePlaceholder')" style="width: 100%" @change="saveConfig">
                  <el-option
                    v-for="item in dictTone"
                    :key="item.dictValue"
                    :label="item.dictLabel"
                    :value="item.dictValue"
                  />
                </el-select>
              </div>

              <div class="setting-field">
                <div class="field-label">{{ $t('aiPolish.themeLabel') }}</div>
                <el-select v-model="config.theme" :placeholder="$t('aiPolish.themePlaceholder')" style="width: 100%" @change="saveConfig">
                  <el-option
                    v-for="item in dictTheme"
                    :key="item.dictValue"
                    :label="item.dictLabel"
                    :value="item.dictValue"
                  />
                </el-select>
              </div>

              <div class="setting-field">
                <div class="field-label">{{ $t('aiPolish.roleLabel') }}</div>
                <el-select v-model="config.role" :placeholder="$t('aiPolish.rolePlaceholder')" style="width: 100%" @change="saveConfig">
                  <el-option
                    v-for="item in dictRole"
                    :key="item.dictValue"
                    :label="item.dictLabel"
                    :value="item.dictValue"
                  />
                </el-select>
              </div>

              <div class="setting-field"  style="margin-top: 14px;">
                <div class="field-label">对话上下文</div>
                <el-select v-model="config.historyCount" placeholder="选择历史条数" style="width: 100%" @change="saveConfig">
                  <el-option
                    v-for="item in historyOptions"
                    :key="item.value"
                    :label="item.label"
                    :value="item.value"
                  />
                </el-select>
              </div> 
            </template>
          </div>
        </div>
           <div class="tab-scroll-wrap">
               <div class="settings-wrap">
                   <div class="setting-row">
              <div class="setting-label">
                <div class="main-label">{{ $t('aiTranslation.enableSessionAiTranslateConfig') }}</div>
                <div class="sub-label">{{ $t('aiTranslation.enableSessionAiTranslateConfigDesc') }}</div>
              </div>
              <el-switch v-model="aiTranslateConfig.enabled" :disabled=aiTranslationDisabled style="--el-switch-on-color: #2ed36a; --el-switch-off-color: #bfbfbf" @change="saveAiTranslateConfig" />
            </div>
             <template v-if="aiTranslateConfig.enabled ">
                <div class="setting-field flex-between">
                <div class="field-label">{{ $t('settings.aiTranslationPreview') }}</div>
                  <el-switch v-model="aiTranslateConfig.aiTranslationPreview"  style="--el-switch-on-color: #2ed36a; --el-switch-off-color: #bfbfbf"  @change="saveAiTranslateConfig" ></el-switch>
              </div>
             <div class="setting-field">
                <div class="field-label">{{ $t('settings.aiTranslationTargetLanguage') }}</div>
                <el-select v-model="aiTranslateConfig.aiTranslationTargetLang" :placeholder="$t('settings.aiTranslationTargetPlaceholder')" @change="saveAiTranslateConfig">
                <el-option
                  v-for="lang in languageList"
                  :key="lang.id" 
                  :label="lang.displayName" 
                  :value="lang.code"
                />
              </el-select>
              </div>
                <div class="setting-field " v-if="aiTranslateConfig.aiTranslationTargetLang==='en'">
                <div class="field-label">{{ $t('settings.englishType') }}</div>
                 <el-select v-model="aiTranslateConfig.enTargetLang"  :placeholder="$t('settings.enTargetPlaceholder')" @change="saveAiTranslateConfig">
                <el-option
                  v-for="lang in enLangOtions"
                  :key="lang.value" 
                  :label="lang.label"
                  ></el-option>
                   </el-select>
              </div>
               <div class="setting-field"  style="margin-top: 14px;">
                <div class="field-label">对话上下文</div>
                <el-select v-model="aiTranslateConfig.historyCount" placeholder="选择历史条数" style="width: 100%" @change="saveAiTranslateConfig">
                  <el-option
                    v-for="item in historyOptions"
                    :key="item.value"
                    :label="item.label"
                    :value="item.value"
                  />
                </el-select>
              </div>
              </template>
               </div>     
        </div>
      </el-tab-pane>
    </el-tabs>
    </div>
    <div class="polishing-box-empty" v-else>
      <el-empty :image-size="48" :description="$t('aiPolish.noSession')" />
    </div>
  </div>
</template>

<style scoped>
.ai-polish-panel {
  position: relative;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #eef0ef;
  color: #2f3832;
  box-sizing: border-box;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
   background: linear-gradient(135deg, #F8FFFE 0%, #F0FAF5 100%);
    padding: 20px 22px;
}

.panel-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 20px;
  font-weight: 700;
  color: #22C55E;

}

.star {
  color: #21b35b;
  font-size: 14px;
}

.panel-close {
  border: 0;
  background: transparent;
  color: #747d77;
  width: 24px;
  height: 24px;
  border-radius: 12px;
  cursor: pointer;
  font-size: 18px;
  line-height: 1;
}

.panel-close:hover {
  background: rgba(0, 0, 0, 0.06);
}

.ai-tabs {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 0; /* 移除全局 padding，改为内部精确控制 */
  min-height: 0;
}

.ai-tabs :deep(.el-tabs__header) {
  margin: 0 0 10px;
  padding: 0 22px; /* 单独为 header 设置内边距 */
}

.ai-tabs :deep(.el-tabs__item.is-active) {
  color: #22C55E;
}

.ai-tabs :deep(.el-tabs__item:hover) {
  color: #22C55E;
}

.ai-tabs :deep(.el-tabs__active-bar) {
  background-color: #22C55E;
}

.ai-tabs :deep(.el-tabs__content) {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden; /* 改为 hidden，内部自滚动 */
  min-height: 0; /* 关键，允许内部容器溢出并滚动 */
  padding-bottom: 0;
}

.ai-tabs :deep(.el-tab-pane) {
  flex: 1;
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.tab-scroll-wrap {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 0 22px 12px; /* 内边距控制在此，确保滚动条贴合内容 */
  margin-bottom: 0;
  min-height: 0;
}

/* 全局可滚动区域滚动条美化 */
.tab-scroll-wrap::-webkit-scrollbar {
  width: 10px; /* 进一步增加宽度 */
}

.tab-scroll-wrap::-webkit-scrollbar-thumb {
  background: #198745; /* 颜色更深，更显目 */
  border-radius: 10px;
  border: 2px solid #eef0ef; /* 与背景色相同作为边框 */
}

.tab-scroll-wrap::-webkit-scrollbar-thumb:hover {
  background: #15733b;
}

.tab-scroll-wrap::-webkit-scrollbar-track {
  background: rgba(0, 0, 0, 0.05);
  border-radius: 10px;
}

.content-row {
  display: flex;
  flex-direction: column;
}

.block-label {
  font-size: 12px;
  color: #5a635d;
  font-weight: 700;
  margin-bottom: 6px;
  text-align: left;
}

.suggest-label {
  color: #20ab59;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.suggest-label-left {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.suggest-tools {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #6a756e;
}

.translate-text {
  font-size: 12px;
  font-weight: 500;
}

.translate-switch {
  transform: scale(0.9);
  transform-origin: right center;
}

.original-input :deep(.el-textarea__inner) {
  height: 168px;
  min-height: 168px;
  border: 1px solid #d4d9d6;
  border-radius: 10px;
  background: #e4e4e4;
  box-shadow: none;
  color: #3a423d;
  font-size: 14px;
}
.preview-mode {
  cursor: text;
  padding: 4px;
  border-radius: 4px;
  transition: background 0.2s;
}

.preview-mode:hover {
  background: rgba(34, 197, 94, 0.05); /* 淡淡的绿色提示可操作 */
}

/* 编辑输入框样式定制 */
.edit-translation-input :deep(.el-textarea__inner) {
  background: #ffffff;
  border: 1px solid #22C55E;
  font-size: 13px;
  line-height: 1.45;
  color: #3f4a43;
  padding: 4px;
  box-shadow: 0 2px 8px rgba(34, 197, 94, 0.1);
}
.suggestion-box {
  height: 168px;
  border: 1px solid #71c88f;
  border-radius: 12px;
  background: linear-gradient(180deg, #edf9f1 0%, #e3efe7 100%);
  padding: 12px;
  box-sizing: border-box;
  overflow: auto;
  position: relative;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.7);
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
  cursor: pointer;
}
.ai-translation-box { 
  height: 120px;
}
.suggestion-box.active {
  border-color: #22C55E;
  background: #f0fdf4;
  box-shadow: 0 0 0 2px rgba(34, 197, 94, 0.15), inset 0 1px 0 rgba(255, 255, 255, 0.7);
}

.suggestion-box.active::after {
  content: "L";
  position: absolute;
  top: 4px;
  right: 12px;
  color: #22C55E;
  font-weight: bold;
  transform: rotate(45deg) scaleX(-1);
  opacity: 0.8;
  z-index: 10;
}

.suggestion-box.is-empty {
  display: flex;
  align-items: center;
  justify-content: center;
}

.suggestion-box::-webkit-scrollbar {
  width: 6px;
}

.suggestion-box::-webkit-scrollbar-thumb {
  border-radius: 6px;
  background: rgba(58, 130, 89, 0.28);
}

.suggestion-box::-webkit-scrollbar-track {
  background: transparent;
}

.suggestion-empty {
  width: 100%;
  min-height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  color: #738178;
  text-align: center;
}

.empty-icon {
  width: 42px;
  height: 42px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  color: #6cb686;
  background: radial-gradient(circle at 30% 30%, #ffffff 0%, #d9efdf 100%);
  border: 1px solid rgba(105, 177, 132, 0.35);
  box-shadow: 0 6px 14px rgba(83, 156, 112, 0.16);
  margin-bottom: 8px;
}

.empty-title {
  color: #5f6e65;
  font-size: 13px;
  font-weight: 600;
}

.empty-tip {
  margin-top: 4px;
  color: #7d8b83;
  font-size: 12px;
  line-height: 1.45;
  max-width: 200px;
}

.suggestion-text {
  color: #3f4a43;
  font-size: 13px;
  line-height: 1.45;
  word-break: break-word;
}

.translation-text {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed #b9c7bc;
  color: #617068;
  font-size: 12px;
}

.style-panel {
  margin-top: 12px;
}

.style-title {
  font-size: 15px;
  color: #2b302d;
  font-weight: 600;
  margin-bottom: 8px;
  text-align: left;
}

.style-inline-row {
  display: flex;
  align-items: center;
  gap: 2px;
  padding-bottom: 2px;
}

.style-item {
  display: flex;
  align-items: center;
  background: rgba(255, 255, 255, 0.62);
  border: 1px solid #d7e4db;
  border-radius: 999px;
  padding: 4px 6px;
}

.style-name {
  color: #68726b;
  font-size: 10px;
  line-height: 1;
  display: flex;
  align-items: center;

}

.style-tag {
  --el-tag-bg-color: #e4f8e8;
  --el-tag-border-color: #2ec66d;
  --el-tag-text-color: #24a65a;
  height: 24px;
  padding: 0 10px;
  font-size: 12px;
}

.bottom-actions {
  flex-shrink: 0; /* 强制不收缩，确保按钮完整 */
  margin-top: auto; 
  padding: 12px 22px 30px; /* 增加底部 padding 防止截断 */
  background: #eef0ef; 
  z-index: 10;
  display: grid;
  gap: 10px;
  border-top: 1px solid rgba(0, 0, 0, 0.1); 
}

.action-btn {
  height: 42px;
  border-radius: 8px;
  font-size: 16px;
}

.action-primary {
  background: #22C55E;
  border-color: #22C55E;
  color: #fff;
}

.action-primary:hover,
.action-primary:focus {
  background: #1fb152;
  border-color: #1fb152;
  color: #fff;
}

.action-secondary {
  background: #f5f6f5;
  border-color: #d8ddd9;
  color: #303933;
}

.settings-wrap {
  background: rgba(255, 255, 255, 0.65);
  border: 1px solid #dde2de;
  border-radius: 10px;
  padding: 14px;
}

.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 14px;
}

.main-label {
  color: #2f3832;
  font-size: 14px;
  font-weight: 600;
}

.sub-label {
  color: #76817a;
  font-size: 12px;
  margin-top: 4px;
  text-align: left;
}

.flex-between {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.setting-field {
  margin-bottom: 12px;
}

.setting-field:last-child {
  margin-bottom: 0;
}

.field-label {
  font-size: 13px;
  color: #59635d;
  margin-bottom: 6px;
  text-align: left;
}
.polishing-box-empty { 
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
}

/* AI 润色推荐列表样式 */
.ai-polist-recommend--title { 
    font-size: 15px;
  color: #2b302d;
  font-weight: 600;
  margin-top: 8px;
  text-align: left;
}
.ai-polish-list {
  display: flex;
  flex-wrap: nowrap;
  /* 移除内部溢出滚动，让外层统一处理 */
  /* overflow-y: auto; */ 
  gap: 12px;
  margin: 12px 0 16px;
  padding: 4px 6px 4px;
  flex-direction: column;
  /* 移除 max-height 限制 */
  position: relative;
}

/* 美化滚动条 */
.ai-polish-list::-webkit-scrollbar {
  width: 6px;
}
.ai-polish-list::-webkit-scrollbar-thumb {
  background: #c1cdd1;
  border-radius: 10px;
  transition: background 0.3s;
}
.ai-polish-list::-webkit-scrollbar-thumb:hover {
  background: #aab6ba;
}
.ai-polish-list::-webkit-scrollbar-track {
  background: rgba(0, 0, 0, 0.03);
  border-radius: 10px;
}

/* 消除加载框可能的蓝色边框/阴影 */
.ai-polish-list :deep(.el-loading-mask) {
  border-radius: 12px;
  border: none !important;
  box-shadow: none !important;
  outline: none !important;
}

.ai-polish-item {
  flex: 0 0 0px;
  background: #ffffff;
  border: 1.5px solid #e5e7eb;
  border-radius: 12px;
  padding: 10px;
  cursor: pointer;
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
}

.ai-polish-item:hover {
  border-color: #22C55E;
  background: #f0fdf4;
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(34, 197, 94, 0.12);
}

.ai-polish-item.active {
  border-color: #22C55E;
  background: #f0fdf4;
  box-shadow: 0 0 0 2px rgba(34, 197, 94, 0.15), 0 4px 15px rgba(34, 197, 94, 0.1);
}

.ai-polish-item.active::after {
  content: "L";
  position: absolute;
  top: 8px;
  right: 10px;
  color: #22C55E;
  font-weight: bold;
  transform: rotate(45deg) scaleX(-1); /* 简单的勾选标记 */
  opacity: 0.8;
}

.ai-polish-item .item-head {
  display: flex;
  align-items: center;
  gap: 4px;
  color: #22C55E;
  font-weight: 700;
  font-size: 13px;
}

.ai-polish-item .item-preview {
  font-size: 12px;
  color: #64748b;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
}

.ai-polish-item.active .item-preview {
  color: #166534;
}

.no-suggestions-text {
  padding: 20px;
  text-align: center;
  color: #909399;
  font-size: 13px;
  background: rgba(255, 255, 255, 0.4);
  border-radius: 8px;
  border: 1px dashed #dcdfe6;
}
</style>
