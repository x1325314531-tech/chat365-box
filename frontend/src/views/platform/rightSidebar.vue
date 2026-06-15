<script setup>
import { ipc } from '@/utils/ipcRenderer';
import Notification from "@/utils/notification";
import { useI18n } from 'vue-i18n';
import { User, ChatDotSquare } from '@element-plus/icons-vue';
import { onMounted, computed, ref, watch, onBeforeUnmount } from 'vue'
import { debounce } from 'lodash';

const { t } = useI18n();

const props = defineProps({
  aiVisible: {
    type: Boolean,
    default: false
  },
  personaVisible: {
    type: Boolean,
    default: false
  },
  translationVisible: {
    type: Boolean,
    default: false
  },
  scriptGuideVisible: {
    type: Boolean,
    default: false
  },
  conversationId: {
    type: String,
    default: ''
  },
  chatId: { 
    type: String,
    default: ''
  }
});

const emits = defineEmits(['open-drawer']);

const translationConfig = ref(null);
const isLoading = ref(false);


const initConfig = async () => {
  if (isLoading.value) return;
  isLoading.value = true;
  try {
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    const accountId = userInfo.accountId || 'default';
    const sessionId = props.conversationId || '';
    const res = await ipc.invoke('controller.setting.getTranslationConfig', { 
      platformId: 'whatsapp',
      accountId: accountId,
      sessionId:sessionId
    });
    
    if (res && res.status && res.data) {
      const newDataStr = JSON.stringify(res.data);
      const oldDataStr = JSON.stringify(translationConfig.value);
      if (newDataStr !== oldDataStr) {
        translationConfig.value = res.data;
      }
    }
  } catch (error) {
    console.error('initConfig failed:', error);
  } finally {
    isLoading.value = false;
  }
};

const debouncedInitConfig = debounce(initConfig, 300);



const configLabel = computed(() => {
  const config = translationConfig.value;
  if (!config) return t('quickItems.aiTranslation');

  // AI 翻译开启条件：自动翻译开启且通道为 AI
  const isTranslationEnabled = config.send?.text?.isAuto && config.send?.text?.autoOptions?.channel === 'ai';
  // AI 润色开启条件：润色设置已启用
  const isReplyEnabled = isTranslationEnabled && config.send?.text?.aiConfig?.polish?.isEnabled
  
  if (isTranslationEnabled && isReplyEnabled) {
    return t('quickItems.aiTranslationAndAiPolish');
  }
  if (isTranslationEnabled) {
    return t('quickItems.aiTranslation');
  }
  if (isReplyEnabled) {
    return t('quickItems.aiPolish');
  }

  return t('quickItems.aiTranslation'); // 默认显示
});

const handleAiClick = async () => {
  await initConfig();
  const config = translationConfig.value;
  
  const isTranslationEnabled = config?.send?.text?.isAuto && config?.send?.text?.autoOptions?.channel === 'ai';
  const isReplyEnabled = isTranslationEnabled&&config?.send?.text?.aiConfig?.polish?.isEnabled;
  
  if (isTranslationEnabled || isReplyEnabled) {
    emits('open-drawer', 'ai');
  } else {
    Notification.message({
      message: !isTranslationEnabled ? t('settings.aiTranslationNotEnabled'): t('settings.aiPolishNotEnabled'),
      type: 'warning'
    });
  }
};

const handlePersonaClick = () => {
  emits('open-drawer', 'persona');
};

const handleScriptGuideClick = () => {
  emits('open-drawer', 'script-guide');
};

const handleTranslationClick = () => {
  emits('open-drawer', 'translation');
};

onMounted(async () => {
  await initConfig();
  
  // 监听全局配置更新通知，使用防抖避免保存时的频繁触发
  ipc.on('config-updated', debouncedInitConfig);
});

watch(() => props.conversationId, async (newVal, oldVal) => {
   
  console.log('wwwwww新值', newVal);
  console.log('wwwwww老值',oldVal);
  console.log(' chatId',  props.chatId);
  
  if (newVal !== oldVal) {
    await initConfig();
  }
});

onBeforeUnmount(() => {
  ipc.removeAllListeners('config-updated');
});

defineExpose({
  initConfig
})
</script>

<template>
  <div class="right-sidebar">
    <div class="menu-container">
      <!-- AI 润色按钮 -->
      <!-- <div
        class="menu-item ai-item"
        :class="{ active: props.aiVisible }"
        @click="handleAiClick"
      >
        <div class="icon-wrapper ai-icon-bg">
          <div class="ai-logo">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2l2.4 7.2L22 12l-7.6 2.4L12 22l-2.4-7.2L2 12l7.6-2.4L12 2z"/>
            </svg>
          </div>
        </div>
        <span class="label">{{ configLabel }}</span>
      </div> -->
          <!-- 文本翻译按钮 -->
      <div
        class="menu-item ai-item"
        :class="{ active: props.translationVisible }"
        @click="handleTranslationClick"
      >
        <div class="icon-wrapper ai-icon-bg">
               <div class="ai-logo">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2l2.4 7.2L22 12l-7.6 2.4L12 22l-2.4-7.2L2 12l7.6-2.4L12 2z"/>
            </svg>
          </div>
        </div>
        <span class="label">{{ $t('aside.tabs.translate') }}</span>
      </div>
      <!-- 用户画像按钮 -->
      <div
        class="menu-item persona-item"
        :class="{ active: props.personaVisible }"
        @click="handlePersonaClick"
      >
        <div class="icon-wrapper persona-icon-bg">
          <el-icon :size="18"><User /></el-icon>
        </div>
        <span class="label">{{ $t('aside.tabs.persona') }}</span>
      </div>

      <!-- 人设话术指引 -->
      <div
        class="menu-item script-guide-item"
        :class="{ active: props.scriptGuideVisible }"
        @click="handleScriptGuideClick"
      >
        <div class="icon-wrapper script-guide-icon-bg">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <!-- 对话气泡 -->
            <path
              d="M4 4h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9l-4 3v-3H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"
              fill="white"
              opacity="0.92"
            />
            <!-- 气泡内文字线条 -->
            <line x1="5.5" y1="8.5" x2="13.5" y2="8.5" stroke="#f97316" stroke-width="1.4" stroke-linecap="round"/>
            <line x1="5.5" y1="11" x2="10.5" y2="11" stroke="#f97316" stroke-width="1.4" stroke-linecap="round"/>
            <!-- 灯泡（右下角） -->
            <circle cx="19" cy="18" r="3.2" fill="#fbbf24"/>
            <path d="M19 16.2v1.6M18 19.2h2" stroke="#f97316" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
        </div>
        <span class="label">话术</span>
      </div>

   
    </div>
  </div>
</template>


<style scoped>
.right-sidebar {
  width: 100%;
  height: 100%;
  background: #f8f9fa;
  border-left: 1px solid #eee;
  display: flex;
  flex-direction: column;
  padding: 16px 0;
  user-select: none;
}

.menu-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
}

.menu-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  cursor: pointer;
  transition: all 0.2s ease;
  width: 100%;
}

.icon-wrapper {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: #f0f2f5;
  display: flex;
  justify-content: center;
  align-items: center;
  color: #606266;
  margin-bottom: 4px;
  transition: all 0.2s ease;
}

.menu-item:hover .icon-wrapper {
  background: #e4e7ed;
  color: #303133;
}

.label {
  font-size: 12px;
  color: #606266;
  text-align: center;
}

.ai-icon-bg {
  background: #28c05d !important;
  color: white !important;
  box-shadow: 0 4px 10px rgba(40, 192, 93, 0.2);
}

.ai-item:hover .icon-wrapper {
  transform: translateY(-1px);
  box-shadow: 0 6px 15px rgba(40, 192, 93, 0.3);
}

.ai-item .label {
  color: #28c05d;
  font-weight: 500;
}

.persona-icon-bg {
  background: #409eff !important;
  color: white !important;
  box-shadow: 0 4px 10px rgba(64, 158, 255, 0.2);
}

.persona-item:hover .icon-wrapper {
  transform: translateY(-1px);
  box-shadow: 0 6px 15px rgba(64, 158, 255, 0.3);
}

.persona-item .label {
  color: #409eff;
  font-weight: 500;
}

.translate-icon-bg {
  background: #f39c12 !important;
  color: white !important;
  box-shadow: 0 4px 10px rgba(243, 156, 18, 0.2);
}

.translate-item:hover .icon-wrapper {
  transform: translateY(-1px);
  box-shadow: 0 6px 15px rgba(243, 156, 18, 0.3);
}

.translate-item .label {
  color: #f39c12;
  font-weight: 500;
}

.ai-logo {
  display: flex;
  justify-content: center;
  align-items: center;
}

.menu-item.active .icon-wrapper {
  outline: 2px solid #28c05d;
  outline-offset: 2px;
}

.persona-item.active .icon-wrapper {
  outline: 2px solid #409eff;
  outline-offset: 2px;
}

.translate-item.active .icon-wrapper {
  outline: 2px solid #f39c12;
  outline-offset: 2px;
}

.script-guide-icon-bg {
  background: linear-gradient(135deg, #f97316 0%, #fbbf24 100%) !important;
  color: white !important;
  box-shadow: 0 4px 10px rgba(249, 115, 22, 0.25);
}

.script-guide-item:hover .icon-wrapper {
  transform: translateY(-1px);
  box-shadow: 0 6px 15px rgba(249, 115, 22, 0.35);
}

.script-guide-item .label {
  color: #f97316;
  font-weight: 500;
}

.script-guide-item.active .icon-wrapper {
  outline: 2px solid #f97316;
  outline-offset: 2px;
}
<<<<<<< Updated upstream
<<<<<<< Updated upstream
=======
>>>>>>> Stashed changes
</style>
=======
</style>
>>>>>>> Stashed changes
