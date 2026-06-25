<script setup>
import { ipc } from '@/utils/ipcRenderer';
import { onMounted, computed, ref, watch, onBeforeUnmount } from 'vue';
import { debounce } from 'lodash';

const props = defineProps({
  platform: {
    type: String,
    default: 'talknow',
  },
  translationVisible: {
    type: Boolean,
    default: false,
  },
  historyVisible: {
    type: Boolean,
    default: false,
  },
  conversationId: {
    type: String,
    default: '',
  },
  chatId: {
    type: String,
    default: '',
  },
});

const emits = defineEmits(['open-drawer']);

const translationConfig = ref(null);
const isLoading = ref(false);

const normalizedPlatform = computed(() => String(props.platform || 'talknow').trim().toLowerCase());

const initConfig = async () => {
  if (isLoading.value) return;
  isLoading.value = true;
  try {
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    const accountId = userInfo.accountId || 'default';
    const sessionId = props.conversationId || '';
    const sessionKey = props.conversationId || '';
    const [cfgRes, fyRes] = await Promise.all([
      ipc.invoke('controller.translateConfigCtr.getTranslateConfigNew', {
        platform: normalizedPlatform.value,
        sessionKey,
      }),
      sessionKey
        ? ipc.invoke('controller.translateConfigCtr.getFyTypeByPlatform', {
            platform: normalizedPlatform.value,
            sessionKey,
          })
        : Promise.resolve(null),
    ]);

    if (cfgRes && typeof cfgRes === 'object') {
      translationConfig.value = cfgRes;
    }
    if (fyRes?.success && fyRes.fyType != null) {
      translationConfig.value = {
        ...(translationConfig.value || {}),
        uiState: {
          ...((translationConfig.value && translationConfig.value.uiState) || {}),
          fyType: fyRes.fyType,
        },
      };
    }
  } catch (error) {
    console.error('initConfig failed:', error);
  } finally {
    isLoading.value = false;
  }
};

const debouncedInitConfig = debounce(initConfig, 300);

const handleTranslationClick = () => {
  emits('open-drawer', 'translation');
};

const handleHistoryClick = () => {
  emits('open-drawer', 'history');
};

onMounted(async () => {
  await initConfig();
  ipc.on('config-updated', debouncedInitConfig);
});

watch(
  () => [props.conversationId, props.chatId],
  async ([nextConversationId, nextChatId], [prevConversationId, prevChatId]) => {
    if (nextConversationId === prevConversationId && nextChatId === prevChatId) return;
    await initConfig();
  }
);

onBeforeUnmount(() => {
  ipc.removeAllListeners('config-updated');
});

defineExpose({
  initConfig,
});
</script>

<template>
  <div class="right-sidebar">
    <div class="menu-container">
      <div
        class="menu-item translate-item"
        :class="{ active: props.translationVisible }"
        @click="handleTranslationClick"
      >
        <div class="icon-wrapper ai-icon-bg">
          <div class="translate-logo">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2l2.4 7.2L22 12l-7.6 2.4L12 22l-2.4-7.2L2 12l7.6-2.4L12 2z"/>
            </svg>
          </div>
        </div>
        <span class="label">{{ $t('aside.tabs.translate') }}</span>
      </div>

      <div
        class="menu-item history-item"
        :class="{ active: props.historyVisible }"
        @click="handleHistoryClick"
      >
        <div class="icon-wrapper history-icon-bg">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 5h18"/>
            <path d="M3 12h18"/>
            <path d="M3 19h12"/>
            <path d="M17 16l3 3 3-3"/>
          </svg>
        </div>
        <span class="label">历史消息</span>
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

.translate-item:hover .icon-wrapper {
  transform: translateY(-1px);
  box-shadow: 0 6px 15px rgba(40, 192, 93, 0.3);
}

.translate-item .label {
  color: #28c05d;
  font-weight: 500;
}

.history-icon-bg {
  background: #409eff !important;
  color: white !important;
  box-shadow: 0 4px 10px rgba(64, 158, 255, 0.2);
}

.history-item:hover .icon-wrapper {
  transform: translateY(-1px);
  box-shadow: 0 6px 15px rgba(64, 158, 255, 0.3);
}

.history-item .label {
  color: #409eff;
  font-weight: 500;
}

.translate-logo {
  display: flex;
  justify-content: center;
  align-items: center;
}


.menu-item.active .icon-wrapper {
  outline: 2px solid #28c05d;
  outline-offset: 2px;
}

.history-item.active .icon-wrapper {
  outline-color: #409eff;
}
</style>
