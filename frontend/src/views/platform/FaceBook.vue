<template>
  <div class="container" :class="{ 'is-placed-top': isPlacedTop }">
    <div class="main-content" :class="{ 'is-placed-top': isPlacedTop }">
      <div class="left-div">
        <AsideCard
          ref="asideCardRef"
          title="FaceBook"
          @open-settings="handleOpenSettings"
          @layout-change="handleLayoutChange" 
        ></AsideCard>
      </div>
      <div class="right-div">
        <div class="main-row">
          <div class="content-area">
            <SessionSettings
              v-if="showSettings"
              :is-edit="isEditSettings"
              :card="currentSettingCard"
              platform="FaceBook"
              @confirm="handleSettingsConfirm"
              @cancel="handleSettingsCancel"
            />
            <el-empty v-else description="没有打开任何会话" />
          </div>
        </div>
      </div>
    </div>

    <div class="sidebar-div" :style="{ order: 2 }">
      <rightSidebar
        ref="rightSidebarRef"
        :ai-visible="aiDrawerVisible"
        :persona-visible="personaDrawerVisible"
        @open-drawer="handleOpenDrawer"
      />
      <div class="sidebar-debug" aria-label="FaceBook 调试按钮">
        <el-button size="small" type="primary" @click="handleLocationMonitor">定位</el-button>
        <el-button size="small" @click="handleBehaviorMonitor">账号</el-button>
        <el-button size="small" type="success" @click="handleAutoHandle">发送</el-button>
      </div>
    </div>

    <div
      v-if="personaDrawerVisible"
      class="persona-drawer-container"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <UserPersona
        v-if="currentCardId"
        :chat-id="currentCardId"
        :conversation-id="currentConversationId"
        @close="personaDrawerVisible = false"
      />
    </div>

    <div
      v-if="aiDrawerVisible"
      :class="!isMaximized ? 'ai-polish-drawer-auto' : ''"
      class="ai-polish-drawer-container ai-polish-drawer-auto"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <aiPolishing
        v-if="currentCardId"
        :key="`${currentCardId}-${currentConversationId}-${aiDrawerNavNonce}`"
        :chat-id="currentCardId"
        :conversation-id="currentConversationId"
        :initial-text="polishText"
        :settings-target="aiDrawerSettingsTarget"
        @close="aiDrawerVisible = false"
        @polishingChangeEnabled="handlePolishingChangeEnabled"
      />
    </div>
  </div>
</template>
<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import AsideCard from "@/views/platform/AsideCard.vue";
import SessionSettings from "@/views/components/SessionSettings.vue";
import rightSidebar from "@/views/platform/rightSidebar2.vue";
import aiPolishing from "@/views/drawerRight/aiPolishing2/index.vue";
import UserPersona from "@/views/drawerRight/UserPersona/index.vue";
import { ipc } from '@/utils/ipcRenderer';

const asideCardRef = ref(null);
const showSettings = ref(false);
const isEditSettings = ref(false);
const currentSettingCard = ref(null);
const isPlacedTop = ref(false);
const rightSidebarRef = ref(null);
const aiDrawerVisible = ref(false);
const personaDrawerVisible = ref(false);
const currentCardId = ref('');
const currentConversationId = ref('');
const polishText = ref('');
const isMaximized = ref(false);
const aiDrawerSettingsTarget = ref({ topTab: '', mode: '' });
const aiDrawerNavNonce = ref(0);
const RIGHT_SIDEBAR_WIDTH = 70;
const DRAWER_WIDTH = 330;

const showSystemDialog = async (title, text) => {
  try {
    await ipc.invoke('controller.window.showCustomDialog', {
      title,
      message: text,
      showCancel: false,
      confirmText: '确定',
      width: 560,
      height: 0,
    });
  } catch (_) {
    ElMessage.error('显示系统对话框失败');
  }
};

const getActiveCard = async () => {
  const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
  const accountId = userInfo.accountId;
  const res = await ipc.invoke('controller.window.getSessions', { platform: 'FaceBook', accountId });
  if (!res?.status || !Array.isArray(res?.data)) {
    return null;
  }
  return res.data.find((card) => String(card.active_status) === 'true') || null;
};

const sendToActiveCard = async (channel, payload = {}, emptyTip = '请先在左侧选择一个 FaceBook 会话') => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ElMessage.warning(emptyTip);
    return null;
  }
  const cardId = activeCard.card_id || activeCard.cardId;
  return ipc.invoke('controller.window.sendToWv', {
    chatId: String(cardId),
    channel,
    args: [payload],
  });
};

const handleLocationMonitor = async () => {
  const injectResult = await sendToActiveCard('facebook-location-monitor', {
    from: 'FaceBook.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('定位监听失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const handleBehaviorMonitor = async () => {
  const injectResult = await sendToActiveCard('facebook-behavior-monitor', {
    from: 'FaceBook.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('行为监听失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const handleAutoHandle = async () => {
  const injectResult = await sendToActiveCard('facebook-auto-handle', {
    from: 'FaceBook.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('自动处理失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const syncActiveChatId = async () => {
  try {
    const active = await getActiveCard();
    const activeId = active?.card_id || active?.cardId || '';
    currentCardId.value = activeId ? String(activeId) : '';
  } catch (error) {
    console.error('sync active chat id failed:', error);
  }
};

const handleOpenDrawer = async (id) => {
  if (id === 'ai') {
    const nextVisible = !aiDrawerVisible.value;
    if (nextVisible) {
      await syncActiveChatId();
      polishText.value = '';
      personaDrawerVisible.value = false;
    }
    aiDrawerVisible.value = nextVisible;
  } else if (id === 'persona') {
    const nextVisible = !personaDrawerVisible.value;
    if (nextVisible) {
      await syncActiveChatId();
      aiDrawerVisible.value = false;
    }
    personaDrawerVisible.value = nextVisible;
  }
};

const handleLayoutChange = (val) => {
  isPlacedTop.value = val;
};

const handleOpenSettings = (data) => {
  if (data) {
    isEditSettings.value = data.isEdit;
    currentSettingCard.value = data.card || null;
    showSettings.value = true;
    if (asideCardRef.value) {
      asideCardRef.value.hideWindow();
    }
  } else {
    showSettings.value = false;
    if (asideCardRef.value) {
      asideCardRef.value.setActiveStatus();
    }
  }
};

const handleSettingsConfirm = async (payload) => {
  showSettings.value = false;
  if (asideCardRef.value) {
    await asideCardRef.value.getAllSessions();
    if (payload && payload.isNew && payload.cardId) {
      asideCardRef.value.selectAndRefreshCard(payload.cardId);
    }
  }
};

const handleSettingsCancel = () => {
  showSettings.value = false;
  if (asideCardRef.value) {
    asideCardRef.value.setActiveStatus();
  }
};

// # 定义通信频道，即路由
const ipcApiRoute = {
  addSession: 'controller.window.addSession',
}
const receiveCardId = (card)=> {
  const args = {cardId:card.cardId,title:card.title,online:card.online,platform:'FaceBook',activeStatus:true}
  //初始化机器码
  ipc.invoke(ipcApiRoute.addSession, args).then(res => {
    // console.log('收到数据�?,res)
  })
}

const runFacebookControllerExample = async () => {
  try {
    const res = await ipc.invoke('controller.facebookCtr.echo', {
      source: 'frontend/src/views/platform/FaceBook.vue',
      triggeredAt: Date.now(),
    });
    console.log('[FaceBook.vue] controller.facebookCtr.echo:', res);
  } catch (error) {
    console.error('[FaceBook.vue] controller.facebookCtr.echo failed:', error);
  }
};

onMounted(() => {
  ipc.invoke('controller.window.getWindowStatus')
    .then((status) => {
      isMaximized.value = !!status?.isMaximized;
    })
    .catch((e) => {
      console.warn('failed to get initial window status:', e);
    });

  ipc.on('window-maximize-change', (event, data) => {
    isMaximized.value = !!data?.isMaximized;
  });

  ipc.on('open-ai-polish-drawer', (event, data) => {
    const nextCardId = data?.cardId || currentCardId.value;
    const nextConversationId = data?.conversationId || currentConversationId.value;
    currentCardId.value = String(nextCardId || '');
    currentConversationId.value = String(nextConversationId || '');
    polishText.value = data?.text || data?.originalText || '';
    const target = data?.settingsTarget || {};
    aiDrawerSettingsTarget.value = {
      topTab: typeof target.topTab === 'string' ? target.topTab : '',
      mode: typeof target.mode === 'string' ? target.mode : '',
    };
    aiDrawerNavNonce.value += 1;
    aiDrawerVisible.value = true;
  });

  ipc.on('chat-id-change', (event, data) => {
    const nextCardId = data?.cardId || currentCardId.value;
    const nextConversationId = data?.conversationId || '';
    const hasConversationChanged =
      String(nextCardId || '') !== String(currentCardId.value || '') ||
      String(nextConversationId || '') !== String(currentConversationId.value || '');

    currentCardId.value = String(nextCardId || '');
    currentConversationId.value = String(nextConversationId || '');
    if (hasConversationChanged) {
      polishText.value = '';
    }
  });

  ipc.removeAllListeners('facebook-main-push');
  ipc.on('facebook-main-push', (_event, payload) => {
    console.log('[FaceBook.vue] facebook-main-push:', payload);
  });
  runFacebookControllerExample();
});

watch([aiDrawerVisible, personaDrawerVisible], ([aiVis, personaVis]) => {
    const isAnyDrawerOpen = aiVis || personaVis;
    const reservedWidth = isAnyDrawerOpen
      ? DRAWER_WIDTH + RIGHT_SIDEBAR_WIDTH
      : RIGHT_SIDEBAR_WIDTH;
    ipc.invoke('controller.window.setRightOverlayWidth', {
      width: reservedWidth
    }).catch((error) => {
      console.error('sync right overlay width failed:', error);
    });
}, { immediate: true });

onBeforeUnmount(() => {
  ipc.invoke('controller.window.setRightOverlayWidth', { width: 0 }).catch(() => {});
  // ipc.removeAllListeners('facebook-main-push');
  ipc.removeAllListeners('open-ai-polish-drawer');
  ipc.removeAllListeners('chat-id-change');
  ipc.removeAllListeners('window-maximize-change');

}); 


const handlePolishingChangeEnabled = async () => {
  await nextTick();
  rightSidebarRef.value?.initConfig();
};

</script>
<style scoped>
.container {
  display: flex;
  height: 100%;
  width: 100%;
}

.container.is-placed-top {
  /* 关键：保持和 WhatsApp 一样的横向布局，让右侧按钮区域不被堆叠到底部 */
  flex-direction: row;
}

.main-content {
  flex: 1;
  display: flex;
  height: 100%;
  overflow: hidden;
  order: 0;
}

.main-content.is-placed-top {
  flex-direction: column;
}

.left-div {
  border-right: 1px solid #e0e0e0;
}

.is-placed-top .left-div {
  width: 100% !important;
  border-right: none;
  border-bottom: 1px solid #e0e0e0;
}

.right-div {
  height: 100%;
  flex-grow: 1;
  background-color: #f5f7fa;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.main-row {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: row;
  align-items: stretch;
}

.content-area {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow-y: auto;
}

.content-area::-webkit-scrollbar {
  width: 0;
}

.sidebar-debug {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 6px 10px;
  border-top: 1px solid #e5e7eb;
}

.sidebar-debug .el-button {
  width: 100%;
  margin: 0;
  font-size: 10px;
}

.sidebar-div {
  width: 70px;
  height: 100%;
  background-color: #f8f9fa;
  border-left: 1px solid #e0e0e0;
  flex-shrink: 0;
  transition: width 0.2s ease;
  position: relative;
  z-index: 3;
}

.persona-drawer-container,
.ai-polish-drawer-container {
  width: 330px;
  height: 100%;
  flex-shrink: 0;
  background: #fff;
  border-left: 1px solid #eee;
  overflow: hidden;
  position: relative;
  z-index: 2;
}

.ai-polish-drawer-auto {
  overflow-y: auto;
}

.ai-polish-drawer-auto::-webkit-scrollbar {
  width: 6px;
}

.ai-polish-drawer-auto::-webkit-scrollbar-thumb {
  background: #c1cdd1;
  border-radius: 10px;
  transition: background 0.3s;
}

.ai-polish-drawer-auto::-webkit-scrollbar-thumb:hover {
  background: #aab6ba;
}

.ai-polish-drawer-auto::-webkit-scrollbar-track {
  background: rgba(0, 0, 0, 0.03);
  border-radius: 10px;
}

</style>
