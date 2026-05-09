<script setup>
import { ipc } from '@/utils/ipcRenderer';
import Notification from "@/utils/notification";
import { useI18n } from 'vue-i18n';
import { User } from '@element-plus/icons-vue';
import { onMounted, computed, ref, watch } from 'vue'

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
  /** FaceBook：Messenger URL 解析出的线程 ChatId，随 webview-url-changed 更新 */
  messengerChatId: {
    type: String,
    default: ''
  },
  /** FaceBook：`fb_${userId}_${chatId}`，随 Bootstrap 与 chatId 一并更新 */
  messengerSessionKey: {
    type: String,
    default: ''
  }
});

const emits = defineEmits(['open-drawer']);

const aiConfig = ref(null);
const aiTranslateConfig = ref(null);

const readLocalJson = (key) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.error(`parse ${key} failed:`, error);
    return null;
  }
};

const initConfig = async () => {
  try {
    const [latestAiConfig, latestAiTranslateConfig] = await Promise.all([
      ipc.invoke('get-ai-config'),
      ipc.invoke('get-ai-translate-config')
    ]);

    aiConfig.value = latestAiConfig || readLocalJson('aiConfig');
    aiTranslateConfig.value = latestAiTranslateConfig || readLocalJson('aiTranslateConfig');
  } catch (error) {
    console.error('initConfig failed:', error);
    aiConfig.value = readLocalJson('aiConfig');
    aiTranslateConfig.value = readLocalJson('aiTranslateConfig');
  }
};



const configLabel = computed(() => {
  const isTranslationEnabled = aiTranslateConfig.value?.whatsapp?.aiTranslationToggle === true;
  const isReplyEnabled = aiConfig.value?.whatsapp?.aiReplyToggle === true;
  console.log('init', isTranslationEnabled, isReplyEnabled);
  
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
  emits('open-drawer', 'ai');
};

const handlePersonaClick = () => {
  emits('open-drawer', 'persona');
};

onMounted(async () => {
  await initConfig();
});

watch(
  () => [props.messengerChatId, props.messengerSessionKey],
  async ([nextC, nextSk], [prevC, prevSk]) => {
    if (nextC === prevC && nextSk === prevSk) return;
    await initConfig();
  }
);

defineExpose({
  initConfig
})
</script>

<template>
  <div class="right-sidebar">
    <div class="menu-container">
      <!-- AI 润色按钮 -->
      <div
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
        <span class="label">翻译</span>
      </div>

      <!-- 用户画像按钮 -->
      <div
        class="menu-item persona-item"
        :class="{ active: props.personaVisible }"
        @click="handlePersonaClick"
        style="display: none;"
      >
        <div class="icon-wrapper persona-icon-bg">
          <el-icon :size="18"><User /></el-icon>
        </div>
        <span class="label">画像</span>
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
</style>
