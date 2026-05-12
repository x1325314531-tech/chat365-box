<template>
  <div class="config-form-container">
    <div v-if="config.send" class="config-scroll-wrapper" style="display: flex; flex-direction: column; height: 100%; overflow: hidden;">
      
      <!-- 系统默认提示 -->
      <div v-if="isUsingSystemDefault" class="system-default-alert" style="margin-bottom: 15px;">
        <el-alert
          title="当前平台尚未独立配置，正使用后台系统全局默认值"
          type="info"
          show-icon
          :closable="false"
        />
      </div>

      <TranslationConfigPanel 
        :config="config" 
        :options="computedOptions" 
        :disabled="false" 
      />

      <!-- 底部操作按钮 -->
      <div class="form-actions">
        <el-button type="success" @click="saveConfig" class="save-btn">
          应用
        </el-button>
      </div>
    </div>
    
    <!-- 加载中占位 -->
    <div v-else class="loading-placeholder" style="flex: 1; display: flex; justify-content: center; align-items: center;">
      <el-empty description="正在加载配置..." />
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, watch, onMounted, computed } from 'vue'
import { ElMessage } from 'element-plus'
import { ipc } from '@/utils/ipcRenderer'
import TranslationConfigPanel from './TranslationConfigPanel.vue'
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
  }
})

const isLoading = ref(false)
const isUsingSystemDefault = ref(false)

// 表单配置对象 (初始为空，由 loadConfig 异步填充，配合 v-if 保护渲染)
const config = reactive({})

// 选项配置
const aiModelOptions = [
  { label: 'Gemini', value: 'Gemini' },
  { label: 'OpenAI', value: 'OpenAI' },
]

const historyCountOptions = [
  { label: '关闭', value: 0 },
  { label: '3条', value: 3 },
  { label: '5条', value: 5 },
  { label: '10条', value: 10 }
]

const commonChannelOptions = [
  { label: '谷歌', value: 'google' },
]

const sendAutoChannelOptions = [
  { label: '谷歌', value: 'google' },
  { label: 'AI翻译', value: 'ai' }
]

const enLangOptions = [
  { label: '美式英语', value: 'en-US' },
  { label: '英式英语', value: 'en-GB' },
]

const languageOptions = ref([])

const sourceLanguageOptions = computed(() => {
  return [
    ...languageOptions.value
  ]
})

// 计算出统一的选项对象，传给子组件
const computedOptions = computed(() => ({
  aiModelOptions,
  historyCountOptions,
  commonChannelOptions,
  sendAutoChannelOptions,
  enLangOptions,
  languageOptions: languageOptions.value,
  sourceLanguageOptions: sourceLanguageOptions.value
}))

const loadLanguages = async () => {
  // languageOptions.value = await getSharedLanguageOptions()
  languageOptions.value =[]
}

// 加载当前平台的配置
const loadConfig = async () => {
  if (!props.platformId) return
  isLoading.value = true
  try {
    const res = await ipc.invoke('controller.setting.getTranslationConfig', { platformId: props.platformId })
    if (res && res.status && res.data) {
      // 安全的深度合并，不丢失前端特有的字段
      deepMerge(config, res.data)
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
    console.error('获取翻译配置失败:', error)
  } finally {
    isLoading.value = false
  }
}

// 提交保存该平台的配置
const saveConfig = async () => {
  try {
    // 构建要保存的真实数据
    const configData = JSON.parse(JSON.stringify(config))
    const res = await ipc.invoke('controller.setting.saveTranslationConfig', { 
      platformId: props.platformId,
      configData 
    })
    
    if (res && res.status) {
      ElMessage.success(`设置已成功应用 (${props.platformId})`)
    } else {
      ElMessage.error(res?.message || '保存设置失败')
    }
  } catch (error) {
    console.error('保存翻译配置异常:', error)
    ElMessage.error('保存设置发生异常')
  }
}

// 监听 platformId 变化重新加载
watch(() => props.platformId, (newVal) => {
  if (newVal) {
    loadConfig()
  }
})

// 初始加载
onMounted(() => {
  loadLanguages()
  loadConfig()
})
</script>

<style scoped>
.config-form-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 15px 30px;
  overflow: hidden;
}

.config-scroll-wrapper {
  /* 使得包裹层自适应 */
}

.form-actions {
  margin-top: 15px;
  display: flex;
  justify-content: flex-end;
  padding-top: 10px;
  border-top: 1px solid #ebeef5;
}

.save-btn {
  width: 100px;
  background-color: #10a37f;
  border-color: #10a37f;
}

.save-btn:hover {
  background-color: #0e8c6d;
  border-color: #0e8c6d;
}
</style>
