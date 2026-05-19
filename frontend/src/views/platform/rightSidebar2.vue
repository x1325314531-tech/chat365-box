<script setup>
import { ipc } from '@/utils/ipcRenderer';
import Notification from "@/utils/notification";
import { useI18n } from 'vue-i18n';
import { User } from '@element-plus/icons-vue';
import { onBeforeUnmount, onMounted, computed, ref, watch } from 'vue'

const { t } = useI18n();

const props = defineProps({
  /** 平台：`facebook` | `x`，控制快捷入口图标与文案（必填，由父页面传入） */
  platform: {
    type: String,
    default: '',
  },
  aiVisible: {
    type: Boolean,
    default: false
  },
  personaVisible: {
    type: Boolean,
    default: false
  },
  /** 会话 URL 解析出的线程 ChatId，随 webview-url-changed 更新 */
  messengerChatId: {
    type: String,
    default: ''
  },
  /** 独立翻译 sessionKey（如 `fb_${userId}_${chatId}`），随 Bootstrap 更新 */
  messengerSessionKey: {
    type: String,
    default: ''
  }
});

const normalizedPlatform = computed(() => String(props.platform || '').trim().toLowerCase());

const platformHintText = computed(() => {
  if (!normalizedPlatform.value) {
    return 'platform is required!';
  }
  return '';
});

const isFacebook = computed(() => normalizedPlatform.value === 'facebook');
const isX = computed(() => normalizedPlatform.value === 'x');

const emits = defineEmits(['open-drawer', 'open-messenger-inbox']);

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
  // try {
  //   const [latestAiConfig, latestAiTranslateConfig] = await Promise.all([
  //     ipc.invoke('get-ai-config'),
  //     ipc.invoke('get-ai-translate-config')
  //   ]);

  //   aiConfig.value = latestAiConfig || readLocalJson('aiConfig');
  //   aiTranslateConfig.value = latestAiTranslateConfig || readLocalJson('aiTranslateConfig');
  // } catch (error) {
  //   console.error('initConfig failed:', error);
  //   aiConfig.value = readLocalJson('aiConfig');
  //   aiTranslateConfig.value = readLocalJson('aiTranslateConfig');
  // }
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

const messengerRipplePlaying = ref(false);
let messengerRippleTimer = null;

const runMessengerRipple = () => {
  if (messengerRippleTimer) {
    clearTimeout(messengerRippleTimer);
    messengerRippleTimer = null;
  }
  messengerRipplePlaying.value = false;
  requestAnimationFrame(() => {
    messengerRipplePlaying.value = true;
    messengerRippleTimer = setTimeout(() => {
      messengerRipplePlaying.value = false;
      messengerRippleTimer = null;
    }, 900);
  });
};

const handleMessengerShortcutClick = () => {
  runMessengerRipple();
  emits('open-messenger-inbox');
};

onBeforeUnmount(() => {
  if (messengerRippleTimer) {
    clearTimeout(messengerRippleTimer);
    messengerRippleTimer = null;
  }
});

onMounted(async () => {
  if (platformHintText.value) {
    console.warn('[rightSidebar2]', platformHintText.value);
  }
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
      <div
        v-if="isFacebook"
        class="menu-item messenger-item"
        :class="{ 'messenger-ripple-playing': messengerRipplePlaying }"
        role="button"
        tabindex="0"
        aria-label="打开 Messenger 列表"
        @click="handleMessengerShortcutClick"
        @keydown.enter.prevent="handleMessengerShortcutClick"
      >
        <div class="messenger-icon-outer">
          <span class="messenger-ripple-ring messenger-ripple-ring--d0" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d1" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d2" aria-hidden="true" />
          <div
            class="icon-wrapper messenger-icon-bg"
          >
            <svg
              class="messenger-logo-svg"
              viewBox="0 0 24 24"
              width="22"
              height="22"
              aria-hidden="true"
            >
              <path
                fill="#ffffff"
                d="M12 0C5.24 0 0 4.952 0 11.64c0 3.499 1.434 6.521 3.769 8.61a.96.96 0 0 1 .323.683l.065 2.135a.96.96 0 0 0 1.347.85l2.381-1.053a.96.96 0 0 1 .641-.046A13 13 0 0 0 12 23.28c6.76 0 12-4.952 12-11.64S18.76 0 12 0m6.806 7.44c.522-.03.971.567.63 1.094l-4.178 6.457a.707.707 0 0 1-.977.208l-3.87-2.504a.44.44 0 0 0-.49.007l-4.363 3.01c-.637.438-1.415-.317-.995-.966l4.179-6.457a.706.706 0 0 1 .977-.21l3.87 2.505c.15.097.344.094.491-.007l4.362-3.008a.7.7 0 0 1 .364-.13"
              />
            </svg>
          </div>
        </div>
        <span class="label">Messenger</span>
      </div>

      <div
        v-else-if="isX"
        class="menu-item messenger-item x-inbox-item"
        :class="{ 'messenger-ripple-playing': messengerRipplePlaying }"
        role="button"
        tabindex="0"
        aria-label="打开 X 私信"
        @click="handleMessengerShortcutClick"
        @keydown.enter.prevent="handleMessengerShortcutClick"
      >
        <div class="messenger-icon-outer">
          <span class="messenger-ripple-ring messenger-ripple-ring--d0" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d1" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d2" aria-hidden="true" />
          <div class="icon-wrapper messenger-icon-bg x-icon-bg">
            <svg class="messenger-logo-svg x-logo-svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                fill="#ffffff"
                d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"
              />
            </svg>
          </div>
        </div>
        <span class="label">Chat</span>
      </div>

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
      >
        <div class="icon-wrapper persona-icon-bg">
          <el-icon :size="18"><User /></el-icon>
        </div>
        <span class="label">画像</span>
      </div>

      <p v-if="platformHintText" class="platform-hint" role="alert">{{ platformHintText }}</p>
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

.messenger-icon-outer {
  position: relative;
  width: 40px;
  height: 40px;
  margin-bottom: 4px;
  flex-shrink: 0;
}

.messenger-icon-outer .icon-wrapper {
  margin-bottom: 0;
  position: relative;
  z-index: 1;
}

.messenger-ripple-ring {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 40px;
  height: 40px;
  margin: -20px 0 0 -20px;
  box-sizing: border-box;
  border-radius: 50%;
  border: 2px solid rgba(0, 132, 255, 0.5);
  opacity: 0;
  transform: scale(1);
  pointer-events: none;
  z-index: 0;
}

.messenger-item.messenger-ripple-playing .messenger-ripple-ring--d0 {
  animation: messengerRippleExpand 0.72s ease-out forwards;
}

.messenger-item.messenger-ripple-playing .messenger-ripple-ring--d1 {
  animation: messengerRippleExpand 0.72s ease-out 0.1s forwards;
}

.messenger-item.messenger-ripple-playing .messenger-ripple-ring--d2 {
  animation: messengerRippleExpand 0.72s ease-out 0.2s forwards;
}

@keyframes messengerRippleExpand {
  0% {
    transform: scale(1);
    opacity: 0.62;
  }
  100% {
    transform: scale(2.2);
    opacity: 0;
  }
}

.messenger-icon-bg {
  background: #0084ff !important;
  color: white !important;
  box-shadow: 0 4px 10px rgba(0, 132, 255, 0.2);
}

.messenger-item:hover .icon-wrapper {
  transform: translateY(-1px);
  box-shadow: 0 6px 15px rgba(0, 132, 255, 0.3);
}

.messenger-item .label {
  color: #0084ff;
  font-weight: 500;
}

.messenger-logo-svg {
  display: block;
  pointer-events: none;
}

.x-icon-bg {
  background: #000 !important;
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.25) !important;
}

.x-inbox-item:hover .icon-wrapper {
  box-shadow: 0 6px 15px rgba(0, 0, 0, 0.35) !important;
}

.x-inbox-item .label {
  color: #000;
}

.x-inbox-item .messenger-ripple-ring {
  border-color: rgba(0, 0, 0, 0.35);
}

.platform-hint {
  margin: 8px 4px 0;
  padding: 4px;
  font-size: 10px;
  line-height: 1.3;
  color: #f56c6c;
  text-align: center;
  word-break: break-word;
}
</style>
