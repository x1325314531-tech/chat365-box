<template>
  <div class="container" :class="{ 'is-placed-top': isPlacedTop }">
    <div class="main-content" :class="{ 'is-placed-top': isPlacedTop }">
      <div class="left-div">
        <AsideCard
          ref="asideCardRef"
          title="Telegram"
          @open-settings="handleOpenSettings"
          @layout-change="handleLayoutChange"
          @active-card-change="handleActiveTelegramCardChange"
        />
      </div>
      <div class="right-div">
        <div class="main-row">
          <div class="content-area">
            <SessionSettings
              v-if="showSettings"
              :is-edit="isEditSettings"
              :card="currentSettingCard"
              platform="Telegram"
              @confirm="handleSettingsConfirm"
              @cancel="handleSettingsCancel"
            />
            <el-empty v-else description="没有打开任何会话" />
          </div>
        </div>
      </div>
    </div>

    <div class="sidebar-div" :style="{ order: 2 }">
      <rightSidebar2
        class="sidebar-main"
        ref="rightSidebarRef"
        platform="telegram"
        :ai-visible="isVisibleForTranslateSetting"
        :persona-visible="personaDrawerVisible"
        :session-chat-id="telegramChatIdFromUrl"
        :session-key="telegramSessionKeyFromWebview"
        @open-drawer="handleOpenDrawer"
      />
    </div>

    <div
      v-if="personaDrawerVisible"
      class="persona-drawer-container"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <UserPersonaTelegram
        v-if="currentCardId"
        :chat-id="currentCardId"
        :conversation-id="telegramChatIdFromUrl"
        @close="personaDrawerVisible = false"
      />
    </div>

    <div
      v-if="isVisibleForTranslateSetting"
      class="drawer-right-translate-setting-container"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <drawerRightTranslateSetting
        v-if="currentCardId"
        :key="`${currentCardId}-${String(telegramChatIdFromUrl || '')}-${String(telegramSessionKeyFromWebview || '')}-${aiDrawerNavNonce}`"
        platform="telegram"
        :card-id="currentCardId"
        :session-key="telegramSessionKeyFromWebview"
        :target="drawerTranslateSettingTarget"
        @update:sessionKey="onUpdateSessionKeyFromTranslateSetting"
        @close="isVisibleForTranslateSetting = false"
      />
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AsideCard from '@/views/platform/AsideCard.vue';
import SessionSettings from '@/views/components/SessionSettings.vue';
import rightSidebar2 from '@/views/platform/rightSidebar2.vue';
import drawerRightTranslateSetting from '@/views/drawerRight/drawerRightTranslateSetting/index.vue';
import UserPersonaTelegram from '@/views/drawerRight/UserPersona/UserPersonaTelegram.vue';
import { ipc } from '@/utils/ipcRenderer';

const asideCardRef = ref(null);
const showSettings = ref(false);
const isEditSettings = ref(false);
const currentSettingCard = ref(null);
const isPlacedTop = ref(false);
const isVisibleForTranslateSetting = ref(false);
const personaDrawerVisible = ref(false);
const currentCardId = ref('');
const isMaximized = ref(false);
const drawerTranslateSettingTarget = ref('send');
const aiDrawerNavNonce = ref(0);
const telegramChatIdFromUrl = ref('');
const telegramSessionKeyFromWebview = ref('');
/** 翻译设置抽屉兜底解析到 sessionKey 后回写（与 props 相同则忽略，避免 :key 无意义重建） */
const onUpdateSessionKeyFromTranslateSetting = (sk) => {
  const next = String(sk || '').trim();
  if (!next || next === telegramSessionKeyFromWebview.value) return;
  console.log('[Telegram.vue]', 'update:sessionKey from translateSetting:', next);
  telegramSessionKeyFromWebview.value = next;
};

const RIGHT_SIDEBAR_WIDTH = 70;
const DRAWER_WIDTH = 330;

const getActiveCard = async () => {
  const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
  const accountId = userInfo.accountId;
  const res = await ipc.invoke('controller.window.getSessions', { platform: 'Telegram', accountId });
  if (!res?.status || !Array.isArray(res?.data)) return null;
  return res.data.find((card) => String(card.active_status) === 'true') || null;
};

const jsOnActiveCard = async (code, emptyTip = '请先在左侧选择一个 Telegram 会话') => {
  const activeCard = await getActiveCard();
  if (!activeCard) return null;
  const cardId = activeCard.card_id || activeCard.cardId;
  return ipc.invoke('controller.window.sendToWebViewAndRunJS', {
    cardId: String(cardId),
    code,
  });
};

const handleTelegramUrlChanged = async (_event, payload) => {
  if (payload?.platform != null && payload.platform !== 'Telegram') return;
  const cid = String(payload?.chatId || '').trim();
  telegramChatIdFromUrl.value = cid;
  telegramSessionKeyFromWebview.value = String(payload?.sessionKey || '').trim();
};

const syncActiveChatId = async () => {
  try {
    const active = await getActiveCard();
    const activeId = active?.card_id || active?.cardId || '';
    currentCardId.value = activeId ? String(activeId) : '';
  } catch (_) {}
};

const syncConversationFromActiveWebviewForPersona = async () => {
  const jsRes = await jsOnActiveCard(`(() => {
    try {
      const ctx = window.__chat365_telegram_ctx || {};
      const chatId =
        typeof ctx.getContent_ChatId_CurrentChat === 'function'
          ? String(ctx.getContent_ChatId_CurrentChat() || '').trim()
          : '';
      return { ok: true, chatId };
    } catch (e) {
      return { ok: false, chatId: '', message: e?.message || String(e) };
    }
  })()`);
  if (!jsRes?.status) return;
  const d = jsRes.data;
  const chatId = d && typeof d === 'object' ? String(d.chatId || '').trim() : '';
  if (chatId) telegramChatIdFromUrl.value = chatId;
};

const initTelegramSessionUiForActiveCard = async (targetCard) => {
  personaDrawerVisible.value = false;
  isVisibleForTranslateSetting.value = false;
  aiDrawerNavNonce.value += 1;
  drawerTranslateSettingTarget.value = 'send';
  telegramChatIdFromUrl.value = '';
  telegramSessionKeyFromWebview.value = '';
  const fromEmit = targetCard ? String(targetCard.card_id || targetCard.cardId || '').trim() : '';
  if (fromEmit) currentCardId.value = fromEmit;
  else await syncActiveChatId();
};

const handleActiveTelegramCardChange = async (card) => {
  const nextId = card ? String(card.card_id || card.cardId || '').trim() : '';
  const prevId = String(currentCardId.value || '').trim();
  if (nextId && prevId && nextId === prevId) return;
  await initTelegramSessionUiForActiveCard(card);
};

const handleOpenDrawer = async (id) => {
  if (id === 'ai') {
    const nextVisible = !isVisibleForTranslateSetting.value;
    if (nextVisible) {
      await syncActiveChatId();
      personaDrawerVisible.value = false;
    }
    isVisibleForTranslateSetting.value = nextVisible;
  } else if (id === 'persona') {
    const nextVisible = !personaDrawerVisible.value;
    if (nextVisible) {
      await syncActiveChatId();
      await syncConversationFromActiveWebviewForPersona();
      isVisibleForTranslateSetting.value = false;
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
    asideCardRef.value?.hideWindow();
  } else {
    showSettings.value = false;
    asideCardRef.value?.setActiveStatus();
  }
};

const handleSettingsConfirm = async (payload) => {
  showSettings.value = false;
  if (asideCardRef.value) {
    if (payload?.isNew && payload.cardId) {
      await asideCardRef.value.selectAndRefreshCard(payload.cardId);
    } else {
      await asideCardRef.value.getAllSessions();
    }
  }
};

const handleSettingsCancel = () => {
  showSettings.value = false;
  asideCardRef.value?.setActiveStatus();
};

onMounted(() => {
  ipc.invoke('controller.window.getWindowStatus').then((status) => {
    isMaximized.value = !!status?.isMaximized;
  }).catch(() => {});

  ipc.on('window-maximize-change', (_event, data) => {
    isMaximized.value = !!data?.isMaximized;
  });

  ipc.on('open-ai-polish-drawer', (_event, data) => {
    if (String(data?.platform || '').trim() && data.platform !== 'Telegram') return;
    currentCardId.value = String(data?.cardId || currentCardId.value || '');
    drawerTranslateSettingTarget.value = data?.target === 'receive' ? 'receive' : 'send';
    aiDrawerNavNonce.value += 1;
    isVisibleForTranslateSetting.value = true;
    personaDrawerVisible.value = false;
  });

  ipc.on('chat-id-change', (_event, data) => {
    if (String(data?.platform || '').trim() && data.platform !== 'Telegram') return;
    const nextCardId = data?.cardId || currentCardId.value;
    currentCardId.value = String(nextCardId || '');
    const cid = String(data?.conversationId || data?.chatId || '').trim();
    if (cid) telegramChatIdFromUrl.value = cid;
  });

  ipc.on('webview-url-changed', handleTelegramUrlChanged);
});

watch([isVisibleForTranslateSetting, personaDrawerVisible], ([aiVis, personaVis]) => {
  const reservedWidth = aiVis || personaVis ? DRAWER_WIDTH + RIGHT_SIDEBAR_WIDTH : RIGHT_SIDEBAR_WIDTH;
  ipc.invoke('controller.window.setRightOverlayWidth', { width: reservedWidth }).catch(() => {});
}, { immediate: true });

onBeforeUnmount(() => {
  ipc.invoke('controller.window.setRightOverlayWidth', { width: 0 }).catch(() => {});
  ipc.removeAllListeners('open-ai-polish-drawer');
  ipc.removeAllListeners('chat-id-change');
  ipc.removeAllListeners('window-maximize-change');
  ipc.removeListener('webview-url-changed', handleTelegramUrlChanged);
});
</script>

<style scoped>
.container {
  display: flex;
  height: 100%;
  width: 100%;
}

.container.is-placed-top {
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

.sidebar-div {
  width: 70px;
  height: 100%;
  background-color: #f8f9fa;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  position: relative;
  z-index: 3;
}

.sidebar-main {
  flex: 1;
  min-height: 0;
  width: 100%;
}

.persona-drawer-container,
.drawer-right-translate-setting-container {
  width: 330px;
  height: 100%;
  min-height: 0;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: #fff;
  border-left: 1px solid #eee;
  overflow: hidden;
  position: relative;
  z-index: 2;
}
</style>
