<template>
  <div class="config-form-container">
    <div v-if="config.send" class="config-form-inner">
      <!-- 顶部提醒区域 (非滚动) -->
      <div v-if="isUsingSystemDefault" class="system-default-alert">
        <el-alert
          :title="!props.conversationId ? $t('settings.usingSystemDefault') : $t('settings.platformIndependentConfig')"
          type="info"
          show-icon
          :closable="false"
        />
      </div> 
      <!-- 中间滚动区域 -->
      <div class="scroll-area">
        <TranslationConfigPanel 
          :config="config" 
          :conversationId="conversationId"
          :options="computedOptions" 
          :disabled="!!conversationId && !isIndependent"
          :isIndependent="isIndependent"
          @update:isIndependent="handleIndependentChange"
        />
        <TranslationConfigFacebookPanel
        v-if="platformId === 'facebook'"
        :config="config"
        :conversationId="conversationId"
        :options="computedOptions"
        :disabled="false"
      />
      </div> 
      <!-- 底部固定操作按钮 -->
      <div class="form-actions">
        <div class="footer-body">
        <el-button type="success" @click="saveConfig" class="save-btn" :disabled="!!conversationId && !isIndependent">
          {{ $t('settings.apply') }}
        </el-button>
        </div>
      </div>
    </div>
    
    <!-- 加载中占位 -->
    <div v-else class="loading-placeholder" style="flex: 1; display: flex; justify-content: center; align-items: center;">
      <el-empty :description="$t('settings.loadingConfig')" />
    </div>
  </div>
</template>

<script>
// 模块级内存缓存：跨组件实例共享，App 生命周期内只请求一次
const _dictCache = {
  languageList: null,
  autoLanguageOptions:null,
  toneOptions: null,
  themeOptions: null,
  roleOptions: null
}
</script>

<script setup>
import { ref, reactive, watch, onMounted, computed, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { ipc } from '@/utils/ipcRenderer'
import TranslationConfigPanel from './TranslationConfigPanel.vue'
import TranslationConfigFacebookPanel from './TranslationConfigFacebookPanel.vue'
import { get } from "@/utils/request"
import Notification from "@/utils/notification";
import { defaultTranslationConfig } from '../default-translation.config'
const { t } = useI18n()
// import { getSharedLanguageOptions } from '@/utils/languageCache'

// 深度合并辅助函数，避免覆盖响应式结构
const deepMerge = (target, source) => {
  for (const key in source) {
    if (source[key] instanceof Object && key in target && target[key] instanceof Object) {
      deepMerge(target[key], source[key])
    } else {
      target[key] = source[key]
    }
  }
  return target
}

// 接收外部传入的平台ID，实现个性化配置
const props = defineProps({
  platformId: {
    type: String,
    required: true
  },
  chatId: {
    type: String,
    default: ''
  },
  conversationId: {
    type: String,
    default: ''
  }
})

const isLoading = ref(false)
const isUsingSystemDefault = ref(false)
const isIndependent = ref(false)

// 表单配置对象 (初始使用默认配置填充，确保结构完整)
const config = reactive(JSON.parse(JSON.stringify(defaultTranslationConfig)))

// 选项配置
const aiModelOptions = [
  { label: 'Gemini', value: 'Gemini' },
  { label: 'OpenAI', value: 'OpenAI' },
]

const historyCountOptions = computed(() => [
  { label: t('settings.historyCountOff'), value: 0 },
  { label: t('settings.historyCountValue', { n: 3 }), value: 3 },
  { label: t('settings.historyCountValue', { n: 5 }), value: 5 },
  { label: t('settings.historyCountValue', { n: 10 }), value: 10 }
])

const commonChannelOptions = computed(() => [
  { label: t('settings.google'), value: 'google' },
])

const sendAutoChannelOptions = computed(() => [
  { label: t('settings.google'), value: 'google' },
  { label: t('settings.aiChannel'), value: 'ai' }
])

const enLangOptions = computed(() => [
  { label: t('settings.enUsTargetLang'), value: 'american' },
  { label: t('settings.enGbTargetLang'), value: 'british' },
])
const toneOptions = ref([])
const themeOptions = ref([])
const roleOptions = ref([])
const languageOptions = ref([])
const autoLanguageOptions =ref([])
const sourceLanguageOptions = computed(() => {
  return [
    ...languageOptions.value
  ]
})

// 计算出统一的选项对象，传给子组件
const computedOptions = computed(() => ({
  aiModelOptions,
  historyCountOptions: historyCountOptions.value,
  commonChannelOptions: commonChannelOptions.value,
  sendAutoChannelOptions: sendAutoChannelOptions.value,
  enLangOptions: enLangOptions.value,
  languageOptions: languageOptions.value,
  sourceLanguageOptions: sourceLanguageOptions.value,
  toneOptions: toneOptions.value,
  themeOptions:  themeOptions.value,
   roleOptions: roleOptions.value,
   autoLanguageOptions:autoLanguageOptions.value
}))

const loadLanguages = async () => {
  // languageOptions.value = await getSharedLanguageOptions()
  languageOptions.value =[]
}

 
const fetchLanguageList = () => {
  if (_dictCache.languageList) {
    languageOptions.value = _dictCache.languageList
    autoLanguageOptions.value =_dictCache.autoLanguageOptions
    return
  }
  get('/app/languageList/languageList').then(res => {
    if (res.code === 200) {
      const data = res.data || []
      
      // 1. 缓存原始语言列表
      _dictCache.languageList = data
      languageOptions.value = data

      // 2. 创建带“自动检测”的新数组，并缓存
      const autoList = [{ code: 'auto', displayName: '自动检测' }, ...data]
      _dictCache.autoLanguageOptions = autoList
      autoLanguageOptions.value = autoList
    
    }
  }).catch(error => {
    console.error(t('settings.fetchLanguageFailed'), error)
  })
}
//获取回复语调
const getagentToneDict = async () => {
  if (_dictCache.toneOptions) {
    toneOptions.value = _dictCache.toneOptions
    return
  }
  try {
    const res = await get('/app/dict/listData?dictType=box_agent_tone')
    if (res && res.code === 200) {
      const data = res.data.map(item => ({ label: item.dictLabel, value: item.dictValue }))
      _dictCache.toneOptions = data
      toneOptions.value = data
    }
  } catch (err) {
    console.error(t('settings.fetchToneFailed'), err)
  }
}
//获取回复主题
const getAgentThemeDict = async () => {
  if (_dictCache.themeOptions) {
    themeOptions.value = _dictCache.themeOptions
    return
  }
  try {
    const res = await get('/app/dict/listData?dictType=box_agent_theme')
    if (res && res.code === 200) {
      const data = res.data.map(item => ({ label: item.dictLabel, value: item.dictValue }))
      _dictCache.themeOptions = data
      themeOptions.value = data
    }
  } catch (err) {
    console.error(t('settings.fetchThemeFailed'), err)
  }
}
//获取回复角色
const getAgentRoleDict = async () => {
  if (_dictCache.roleOptions) {
    roleOptions.value = _dictCache.roleOptions
    return
  }
  try {
    const res = await get('/app/dict/listData?dictType=box_agent_role')
    if (res && res.code === 200) {
      const data = res.data.map(item => ({ label: item.dictLabel, value: item.dictValue }))
      _dictCache.roleOptions = data
      roleOptions.value = data
    }
  } catch (err) {
    console.error(t('settings.fetchRoleFailed'), err)
  }
}
// 加载当前平台的配置
const loadConfig = async () => {
  if (!props.platformId) return
  isLoading.value = true
  try {
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    const accountId = userInfo.accountId || 'default';
    const sessionId = props.conversationId || '';
    const res = await ipc.invoke('controller.setting.getTranslationConfig', { 
      platformId: props.platformId,
      accountId: accountId,
      sessionId: sessionId
    })
    if (res && res.status && res.data) {
      // 安全的深度合并，不丢失前端特有的字段
      deepMerge(config, res.data)
      isIndependent.value = res.data._isIndependent || false
      // 如果后端没有返回 chat，初始化一个以避免报错
      if (!config.chat) {
        config.chat = {
          manualTranslation: true,
          showConfigInChat: true,
          showSourcePlatform: false
        }
      }
      if (res.data._isSystemDefault) {
        isUsingSystemDefault.value = true
      } else {
        isUsingSystemDefault.value = false
      }
    }
  } catch (error) {
    console.error(t('settings.fetchConfigFailed'), error)
  } finally {
    isLoading.value = false
  }
}

// 处理独立配置切换
const handleIndependentChange = async (val) => {
  if (!val) {
    // 关闭独立配置：删除数据库中的对应记录
    try {
      const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
      const accountId = userInfo.accountId || 'default';
      const sessionId = props.conversationId;
      
      if (sessionId && sessionId !== '') {
        const res = await ipc.invoke('controller.setting.deleteTranslationConfig', {
          platformId: props.platformId,
          accountId: accountId,
          sessionId: sessionId
        });
        if (res.status) {
          Notification.message({ message: t('settings.independentConfigDisabled'), type: 'success' })
          // 重新加载配置（会自动回退到全局配置）
          await loadConfig();
        }
      }
    } catch (error) {
      console.error('Failed to delete independent config:', error)
      isIndependent.value = true; // 恢复状态
    }
  } else {
    // 开启独立配置：当前 UI 已有的配置即为编辑基础
    isIndependent.value = true;
  }
}

// 提交保存该平台的配置
const saveConfig = async () => {
  try {
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    const accountId = userInfo.accountId || 'default';
      const sessionId = props.conversationId || '';

    // 构建要保存的真实数据
    const configData = JSON.parse(JSON.stringify(config))
    console.log('提交保存该平台的配置', configData);
    console.log('props.chatId', props.chatId);
     console.log('props.conversationId', props.conversationId);
    const res = await ipc.invoke('controller.setting.saveTranslationConfig', { 
      platformId: props.platformId,
      accountId: accountId,
      sessionId: sessionId,
      configData 
    })
    
    if (res && res.status) {
      Notification.message({ message: t('settings.configAppliedSuccess', { platform: props.platformId }), type: 'success' })
    } else {
      Notification.message({ message: res?.message || t('settings.saveConfigFailed'), type: 'error' })
    }
  } catch (error) {
    console.error(t('settings.saveConfigException'), error)
    Notification.message({ message: t('settings.saveConfigExceptionDesc'), type: 'error' })
  }
}

// 监听 platformId 或 conversationId 变化重新加载
watch([() => props.platformId, () => props.conversationId], ([newPlatform, newConv]) => {
  if (newPlatform) {
    loadConfig()
  }
})

// 监听 IPC 配置更新通知以实现数据实时同步
const handleConfigUpdated = (event, payload) => {
  console.log('🔄 [ConfigForm] 收到配置更新广播, 正在同步更新配置...', payload);
  if (
    payload &&
    payload.platformId &&
    payload.platformId.toLowerCase() === props.platformId.toLowerCase()
  ) {
    loadConfig();
  }
}

// 初始加载
onMounted(() => {
  // loadConfig 与字典接口相互独立，全部并行发起
  Promise.all([
    loadConfig(),
    fetchLanguageList(),
    getagentToneDict(),
    getAgentThemeDict(),
    getAgentRoleDict()
  ])
  
  ipc.on('config-updated', handleConfigUpdated)
})

onBeforeUnmount(() => {
  ipc.removeAllListeners('config-updated')
})
</script>

<style scoped>
.config-form-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 0; /* 移除容器外层 padding，改为内部处理 */
  overflow: hidden;
}

.config-form-inner {
  display: flex;
  flex-direction: column;
  height: 100%;
  position: relative;
}

.system-default-alert {
  padding: 15px 30px 0;
  margin-bottom: 5px;
}

.scroll-area {
  flex: 1;
  overflow: hidden; /* 由内部 TranslationConfigPanel 处理滚动 */
  padding: 10px 10px  60px 30px; /* 增加底部 padding，为绝对定位按钮留出空间 */
  display: flex;
  flex-direction: column;
}

.form-actions {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  padding: 12px 30px;
 
  background-color: rgba(255, 255, 255, 0.95);
  backdrop-filter: blur(4px);
  border-top: 1px solid #ebeef5;
  box-shadow: 0 -4px 12px rgba(0, 0, 0, 0.05);
  z-index: 100;
}
.footer-body{
   max-width: 600px;
    display: flex;
  justify-content: flex-end;
}
.save-btn {
  width: 100px;
  background-color: #2ed36a;
  border-color: #2ed36a;
}

.save-btn:not(.is-disabled):hover {
  background-color:#2ed36a;
  border-color:#2ed36a;
  opacity: 0.85;
}

.save-btn.is-disabled,
.save-btn.is-disabled:hover {
  background-color: #a8abb2 !important;
  border-color: #a8abb2 !important;
  color: #ffffff !important;
}
</style>
