<template>
  <div class="whatsapp-layout">
    <div class="main-content" :class="{ 'is-placed-top': isPlacedTop }">
      <div class="left-div">
        <AsideCard 
          ref="asideCardRef"
          :title="$t('whatsapp.title')" 
          @open-settings="handleOpenSettings"
          @layout-change="handleLayoutChange"
          @active-card-change="handleActiveWhatsAppCardChange"
        ></AsideCard>
      </div>
      <div class="right-div">
        <SessionSettings 
          v-if="showSettings"
          :is-edit="isEditSettings"
          :card="currentSettingCard"
          :platform="$t('whatsapp.title')"
          @confirm="handleSettingsConfirm"
          @cancel="handleSettingsCancel"
        />
        <div v-else class="empty-box" >
           <el-empty  :description="$t('whatsapp.noSessions')" />
        </div>
      </div>
    </div>

    <div class="sidebar-div" :style="{ order: 2 }">
      <rightSidebar
         ref="rightSidebarRef"
          :ai-visible="aiDrawerVisible"
          :chat-id="currentCardId"
         :conversation-id="currentConversationId"
        :persona-visible="personaDrawerVisible"
        :translation-visible="translationDrawerVisible"
        @open-drawer="handleOpenDrawer"
      />
    </div>

    <!-- User Persona drawer -->
    <!-- 全屏/最大化时 order:1 → 在 sidebar 左边 -->
    <!-- 非全屏/非最大化时 order:3 → 在 sidebar 右边 -->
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

    <!-- AI polish drawer -->
    <!-- 全屏/最大化时 order:1 → 在 sidebar 左边 -->
    <!-- 非全屏/非最大化时 order:3 → 在 sidebar 右边 -->
    
    <!-- <div
      v-if="aiDrawerVisible"
      :class="!isMaximized?'ai-polish-drawer-auto':''"
      class="ai-polish-drawer-container ai-polish-drawer-auto"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <aiPolishing
        v-if="currentCardId"
        :chat-id="currentCardId"
        :conversation-id="currentConversationId"
        :initial-text="polishText"
        @close="aiDrawerVisible = false"
        @polishingChangeEnabled="handlePolishingChangeEnabled"
      />
    </div> -->

    <!-- Translation drawer：仅当 WhatsApp 网页已登录（会话 online）时才展示翻译配置，否则提示先选会话/完成登录 -->
    <div
      v-if="translationDrawerVisible"
      class="translation-drawer-container ai-polish-drawer-auto"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <drawerRightTranslateSetting
        v-if="currentCardId"
        :key="`${currentCardId}-${String(currentConversationId || '')}-${aiDrawerNavNonce}`"
        platform="whatsapp"
        :debug="false"
        :card-id="currentCardId"
        :session-key="currentConversationId"
        :target="drawerTranslateSettingTarget"
        @update:sessionKey="onUpdateSessionKeyFromTranslateSetting"
        @close="translationDrawerVisible = false"
      />
    </div>
  </div>
</template>
<script setup>
import { ref, onMounted, onBeforeUnmount, watch,nextTick } from 'vue';
import { useI18n } from 'vue-i18n';
import AsideCard from "@/views/platform/AsideCard.vue";
import SessionSettings from "@/views/components/SessionSettings.vue";
import rightSidebar from "@/views/platform/rightSidebar.vue";
import aiPolishing from "@/views/drawerRight/aiPolishing/index.vue";
import UserPersona from "@/views/drawerRight/UserPersona/index.vue";
import drawerRightTranslateSetting from "@/views/drawerRight/drawerRightTranslateSetting/index.vue";
import { ipc } from '@/utils/ipcRenderer';

const { t } = useI18n();

const asideCardRef = ref(null);
const showSettings = ref(false);
const isEditSettings = ref(false);
const currentSettingCard = ref(null);
const isPlacedTop = ref(false);
const rightSidebarRef= ref(null)
// AI drawer state
const aiDrawerVisible = ref(false);
const personaDrawerVisible = ref(false);
const translationDrawerVisible = ref(false);
const currentCardId = ref('');
/** 当前会话 sessionKey，与 WebView 内 window.chat365_getSessionKey().sessionKey 一致 */
const currentConversationId = ref('');
/** 翻译设置抽屉兜底解析到 sessionKey 后回写（与 props 相同则忽略，避免 :key 无意义重建） */
const onUpdateSessionKeyFromTranslateSetting = (sk) => {
  const next = String(sk || '').trim();
  if (!next || next === currentConversationId.value) return;
  console.log('[WhatsApp.vue]', 'update:sessionKey from translateSetting:', next);
  currentConversationId.value = next;
};
/** 当前 card 对应 WhatsApp 网页是否已登录（与 AsideCard 中 online_status 一致） */
const activeCardOnline = ref(false);
const polishText = ref('');
const drawerTranslateSettingTarget = ref('send');
const aiDrawerNavNonce = ref(0);
const RIGHT_SIDEBAR_WIDTH = 70;
const DRAWER_WIDTH = 330;

// 窗口最大化状态追踪
const isMaximized = ref(false);

const isSessionRowOnline = (item) => {
  if (!item) return false;
  const s = String(item.online_status ?? item.onlineStatus ?? 'false');
  return s === 'true' || s === '1' || item.onlineStatus === true;
};

/** 根据当前 currentCardId 刷新网页登录态（用于翻译侧栏等） */
const refreshActiveCardOnlineStatus = async () => {
  const cid = currentCardId.value;
  if (!cid) {
    activeCardOnline.value = false;
    return;
  }
  try {
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    const accountId = userInfo.accountId;
    const res = await ipc.invoke('controller.window.getSessions', { platform: t('whatsapp.title'), accountId });
    const list = Array.isArray(res?.data) ? res.data : [];
    const card = list.find((item) => String(item.card_id || item.cardId) === String(cid));
    activeCardOnline.value = card ? isSessionRowOnline(card) : false;
  } catch (error) {
    console.error('refresh active card online status failed:', error);
    activeCardOnline.value = false;
  }
};

/** 具名监听：避免 removeAllListeners 误删首页等其他模块对 online-notify 的监听 */
const onWhatsappOnlineNotify = (_event, args) => {
  const platform = args?.platform || '';
  const cardId = args?.cardId;
  if (platform !== t('whatsapp.title') && platform !== 'WhatsApp') return;
  if (String(cardId || '') !== String(currentCardId.value || '')) return;
  refreshActiveCardOnlineStatus();
};

const syncActiveChatId = async () => {
  try {
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    const accountId = userInfo.accountId;
    const res = await ipc.invoke('controller.window.getSessions', { platform: t('whatsapp.title') , accountId: accountId });
    const list = Array.isArray(res?.data) ? res.data : [];
    const active = list.find(item =>
      item.active_status === 'true' ||
      item.active_status === true ||
      item.activeStatus === 1 ||
      item.activeStatus === 'true'
    );
    const activeId = active?.card_id || active?.cardId || '';
    currentCardId.value = activeId ? String(activeId) : '';
    activeCardOnline.value = active ? isSessionRowOnline(active) : false;
    
  } catch (error) {
    console.error('sync active chat id failed:', error);
    activeCardOnline.value = false;
  }
};

const initWhatsAppSessionUiForActiveCard = async (targetCard) => {
  personaDrawerVisible.value = false;
  translationDrawerVisible.value = false;
  aiDrawerVisible.value = false;
  aiDrawerNavNonce.value += 1;
  drawerTranslateSettingTarget.value = 'send';
  currentConversationId.value = '';

  const fromEmit = targetCard ? String(targetCard.card_id || targetCard.cardId || '').trim() : '';
  if (fromEmit) {
    currentCardId.value = fromEmit;
    await refreshActiveCardOnlineStatus();
    return;
  }

  await syncActiveChatId();
};

const handleActiveWhatsAppCardChange = async (card, _phase) => {
  const nextId = card ? String(card.card_id || card.cardId || '').trim() : '';
  const prevId = String(currentCardId.value || '').trim();
  if (nextId && prevId && nextId === prevId) {
    return;
  }
  await initWhatsAppSessionUiForActiveCard(card);
};

const handleOpenDrawer = async (id) => {
  if (id === 'ai') {
    const nextVisible = !aiDrawerVisible.value;
    if (nextVisible) {
      await syncActiveChatId();
      polishText.value = ''; 
      personaDrawerVisible.value = false;
      translationDrawerVisible.value = false;
    }
    aiDrawerVisible.value = nextVisible;
  } else if (id === 'persona') {
    const nextVisible = !personaDrawerVisible.value;
    if (nextVisible) {
      await syncActiveChatId();
      aiDrawerVisible.value = false;
      translationDrawerVisible.value = false;
    }
    personaDrawerVisible.value = nextVisible;
  } else if (id === 'translation') {
    const nextVisible = !translationDrawerVisible.value;
    if (nextVisible) {
      await syncActiveChatId();
      aiDrawerNavNonce.value += 1;
      drawerTranslateSettingTarget.value = 'send';
      aiDrawerVisible.value = false;
      personaDrawerVisible.value = false;
    }
    translationDrawerVisible.value = nextVisible;
  }
};

onMounted(async () => {
  // 初始查询窗口最大化状态
  try {
    const status = await ipc.invoke('controller.window.getWindowStatus');
    isMaximized.value = !!status?.isMaximized;
  } catch (e) {
    console.warn('failed to get initial window status:', e);
  }

  // 监听窗口最大化/还原事件
  ipc.on('window-maximize-change', (event, data) => {
    isMaximized.value = !!data?.isMaximized;
  });

  // Listen for open requests from WhatsApp.js
  ipc.on('open-ai-polish-drawer', (event, data) => {
    if (String(data?.platform || '').trim() && data.platform !== 'WhatsApp') return;
    console.log('📥 [IPC] 收到打开 AI 润色面板请求:', data);
    // 立即同步会话 ID，防止后续 chat-id-change 触发清空
    const nextCardId = data?.cardId || currentCardId.value;
    const nextSessionKey = String(data?.sessionKey || data?.conversationId || currentConversationId.value || '').trim();
    
    currentCardId.value = String(nextCardId || '');
    if (nextSessionKey) currentConversationId.value = nextSessionKey;
    
    polishText.value = data?.text || data?.originalText || '';
    
    // 互斥逻辑：仅当确定是来自用户操作（有实际内容触发）时，才强制关闭其他抽屉
    // 避免在配置同步等可能产生的空事件中误关当前正在使用的翻译抽屉
    if (data?.text || data?.originalText) {
      personaDrawerVisible.value = false;
    }

    drawerTranslateSettingTarget.value = data?.target === 'receive' ? 'receive' : 'send';
    aiDrawerNavNonce.value += 1;
    aiDrawerVisible.value = false;
    translationDrawerVisible.value = true;
  });

  const applyWhatsAppSessionKey = (payload = {}) => {
    const platform = String(payload?.platform || '').trim();
    if (platform && platform !== 'WhatsApp') return;
    const nextSessionKey = String(payload?.sessionKey || payload?.conversationId || '').trim();
    if (!nextSessionKey) return;
    const hasConversationChanged =
      String(nextSessionKey) !== String(currentConversationId.value || '');
    currentConversationId.value = nextSessionKey;
    return hasConversationChanged;
  };

  ipc.on('webview-url-changed', (_event, payload) => {
    //applyWhatsAppSessionKey(payload);
  });

  // 会话切换：sessionKey 来自 WebView chat365_getSessionKey / resolveShellSessionKey
  ipc.on('chat-id-change', (event, data) => {
    const platform = String(data?.platform || '').trim();
    if (platform && platform !== 'WhatsApp') return;
    const prevCardId = String(currentCardId.value || '');
    const prevSessionKey = String(currentConversationId.value || '');
    const nextCardId = data?.cardId || currentCardId.value;
    applyWhatsAppSessionKey(data);
    currentCardId.value = String(nextCardId || '');
    const hasConversationChanged =
      String(currentCardId.value) !== prevCardId ||
      String(currentConversationId.value) !== prevSessionKey;

    // Reset polish content when conversation changes to avoid stale text.
    if (hasConversationChanged) {
      polishText.value = '';
    }
    refreshActiveCardOnlineStatus();
  }); 
  ipc.on('notify-online', onWhatsappOnlineNotify);

  syncActiveChatId();

  // 页面加载或切回时，主动触发一次内容脚本上报当前会话 ID，实现状态秒恢复
  setTimeout(() => {
    ipc.invoke('controller.window.sendToWebViewAndRunJS', {
      platform: t('whatsapp.title'),
      jsCode: `
        (function () {
          if (!window.electronAPI || !window.electronAPI.ipcRenderer) return;
          const raw = typeof window.chat365_getSessionKey === 'function' ? window.chat365_getSessionKey() : null;
          const sessionKey = raw && raw.sessionKey ? String(raw.sessionKey).trim() : '';
          if (!sessionKey) return;
          window.electronAPI.ipcRenderer.send('chat-id-change', {
            platform: 'WhatsApp',
            sessionKey,
            conversationId: sessionKey,
          });
        })();
      `
    }).catch(() => {});
  }, 1000);
});

watch([aiDrawerVisible, personaDrawerVisible, translationDrawerVisible], ([aiVis, personaVis, transVis]) => {
  const isAnyDrawerOpen = aiVis || personaVis || transVis;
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
  // 关键：避免旧页面在切换后“晚到”的 IPC 把新页面 reservedRightWidth 再次设为 0
  // 切到另一个平台页时需要保持右侧按钮区域预留（默认 70）
  ipc.invoke('controller.window.setRightOverlayWidth', { width: RIGHT_SIDEBAR_WIDTH }).catch(() => {});
  ipc.removeAllListeners('open-ai-polish-drawer');
  ipc.removeAllListeners('chat-id-change');
  ipc.removeAllListeners('webview-url-changed');
  ipc.removeAllListeners('window-maximize-change'); 
  ipc.removeListener('notify-online', onWhatsappOnlineNotify);
});

const handleLayoutChange = (val) => {
  isPlacedTop.value = val;
};


const handleOpenSettings = (data) => {
  console.log('设置', data);
  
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
    if (payload && payload.isNew && payload.cardId) {
      await asideCardRef.value.selectAndRefreshCard(payload.cardId);
    } else {
      await asideCardRef.value.getAllSessions();
    }
  }
};
const handleSettingsCancel = () => {
  showSettings.value = false;
  if (asideCardRef.value) {
    asideCardRef.value.setActiveStatus();
  }
};
const handlePolishingChangeEnabled=async()=> { 
  await nextTick()
   rightSidebarRef.value?.initConfig()
}
// # Define IPC route
const ipcApiRoute = {
  addSession: 'controller.window.addSession',
}
const receiveCardId = (card)=> {
  const args = {cardId:card.cardId,title:card.title,online:card.online,platform:t('whatsapp.title'),activeStatus:true}
  // Initialize session
  ipc.invoke(ipcApiRoute.addSession, args).then(res => {
    // console.log('received data:', res)
  })
}

</script>
<style scoped>
.whatsapp-layout {
  display: flex;
  height: 100%;
  width: 100%;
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
  flex-grow: 1;
  background-color: #f5f7fa;
  display: flex;
  overflow: hidden;
}

.empty-box {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  width: 100%;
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
.ai-polish-drawer-container,
.translation-drawer-container {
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
 
/* 美化滚动条 */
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
.ai-polish-drawer-container {
  background: #eef0ef;
  border-left: 1px solid #dfe3df;
}

.translation-drawer-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  width: 100%;
  min-height: 200px;
  background: #fff;
}
</style>
