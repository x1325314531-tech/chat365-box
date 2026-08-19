<template>
  <div class="container" :class="{ 'is-placed-top': isPlacedTop }">
    <div class="main-content" :class="{ 'is-placed-top': isPlacedTop }">
      <div class="left-div">
        <AsideCard
          ref="asideCardRef"
          title="X"
          @open-settings="handleOpenSettings"
          @layout-change="handleLayoutChange"
          @active-card-change="handleActiveXCardChange"
        />
      </div>
      <div class="right-div">
        <div class="main-row">
          <div class="content-area">
            <SessionSettings
              v-if="showSettings"
              :is-edit="isEditSettings"
              :card="currentSettingCard"
              platform="X"
              @confirm="handleSettingsConfirm"
              @cancel="handleSettingsCancel"
            />
            <el-empty v-else description="没有打开任何会话" />
          </div>
        </div>
      </div>
    </div>

    <div class="sidebar-div" :style="{ order: 2 }">
      <rightSidebar3
        class="sidebar-main"
        ref="rightSidebarRef"
        platform="x"
        :ai-visible="isVisibleForTranslateSetting"
        :persona-visible="personaDrawerVisible"
        :script-guide-visible="scriptGuideVisible"
        :session-chat-id="xChatIdFromUrl"
        :session-key="xSessionKeyFromWebview"
        :script-guide-app-user-id="xUserIdFromWebview"
        :card-id="currentCardId"
        :script-guide-pending-keys="pendingScriptGuideReplyKeys"
        @open-drawer="handleOpenDrawer"
        @open-messenger-inbox="handleOpenXMessages"
        @go-back="handleGoBack"
        @go-forward="handleGoForward"
      />

      <div
        v-show="sidebarDebugVisible"
        class="sidebar-debug"
        aria-label="X 调试按钮"
      >
        <el-button size="small" type="primary" @click="test_refreshSession">会话刷新</el-button>
        <el-button size="small" type="primary" @click="test_pageRefresh">页面刷新</el-button>
        <el-button size="small" @click="test_pageDoc">页面DOC</el-button>
        <el-button size="small" type="primary" @click="test_handleLocationMonitor">获取定位</el-button>
        <el-button size="small" type="primary" @click="test_openScriptDebug">执行脚本</el-button>
        <el-button size="small" @click="test_deleteScripts">删除脚本</el-button>
        <el-button size="small" @click="test_scriptRefresh">重置脚本</el-button>
      </div>
      <el-button
        size="small"
        class="sidebar-debug-unlock-trigger"
        aria-hidden="true"
        tabindex="-1"
        @click="onSidebarDebugUnlockClick"
      />
    </div>

    <div
      v-if="personaDrawerVisible"
      class="persona-drawer-container"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <UserPersonaX
        v-if="currentCardId"
        :chat-id="currentCardId"
        :conversation-id="currentConversationId"
        @close="personaDrawerVisible = false"
      />
    </div>

    <div
      v-if="scriptGuideVisible"
      class="script-guide-drawer-container"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <ScriptGuideCom
        v-if="currentCardId"
        :chat-id="currentCardId"
        :conversation-id="currentConversationId"
        :app-user-id="xUserIdFromWebview"
        :guide-tip-title="guideTipTitleByConversation"
        platform="X"
        @close="scriptGuideVisible = false"
      />
    </div>

    <div
      v-if="isVisibleForTranslateSetting"
      class="drawer-right-translate-setting-container"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <drawerRightTranslateSetting
        v-if="currentCardId"
        :key="`${currentCardId}-${currentConversationId}-${String(xChatIdFromUrl || '')}-${String(xSessionKeyFromWebview || '')}-${aiDrawerNavNonce}`"
        platform="x"
        :card-id="currentCardId"
        :session-key="xSessionKeyFromWebview"
        :target="drawerTranslateSettingTarget"
        @update:sessionKey="onUpdateSessionKeyFromTranslateSetting"
        @close="isVisibleForTranslateSetting = false"
      />
    </div>
  </div>
</template>

<script setup>
const LOG_PREFIX = '[X.vue]';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import AsideCard from '@/views/platform/AsideCard.vue';
import SessionSettings from '@/views/components/SessionSettings.vue';
import rightSidebar3 from '@/views/platform/rightSidebar3.vue';
import drawerRightTranslateSetting from '@/views/drawerRight/drawerRightTranslateSetting/index.vue';
import UserPersonaX from '@/views/drawerRight/UserPersona/UserPersonaX.vue';
import ScriptGuideCom from '@/views/scriptGuide/index_com.vue';
import { ipc } from '@/utils/ipcRenderer';
import { post } from '@/utils/request';
import { usePersonaFollowUpScheduler } from '@/composables/useFacebookFollowUpScheduler';
import {
  fetchConversationHistory,
  getTenantAccountId,
  loadScriptGuideConfig,
  normalizePlatform,
  runScriptGuideAutoReply,
} from '@/utils/scriptGuideCom';
import {
  openUrlByWebContent as runOpenUrlByWebContent,
  openUrlByJs as runOpenUrlByJs,
} from '@/utils/openUrl';

const asideCardRef = ref(null);
const showSettings = ref(false);
const isEditSettings = ref(false);
const currentSettingCard = ref(null);
const isPlacedTop = ref(false);
const rightSidebarRef = ref(null);
const isVisibleForTranslateSetting = ref(false);
const personaDrawerVisible = ref(false);
const scriptGuideVisible = ref(false);
const currentCardId = ref('');
const currentConversationId = ref('');
const isMaximized = ref(false);
const drawerTranslateSettingTarget = ref('send');
const aiDrawerNavNonce = ref(0);
const xChatIdFromUrl = ref('');
const xSessionKeyFromWebview = ref('');
/** 翻译设置抽屉兜底解析到 sessionKey 后回写（与 props 相同则忽略，避免 :key 无意义重建） */
const onUpdateSessionKeyFromTranslateSetting = (sk) => {
  const next = String(sk || '').trim();
  if (!next || next === xSessionKeyFromWebview.value) return;
  console.log(LOG_PREFIX, 'update:sessionKey from translateSetting:', next);
  xSessionKeyFromWebview.value = next;
};
const xUserIdFromWebview = ref('');
const guideTipTitleByConversation = ref('');
const pendingScriptGuideReplyKeys = new Set();

const getLatestXScriptGuideHistory = async (payload = {}, count = 10) => {
  const cardId = String(payload.cardId || currentCardId.value || '').trim();
  if (!cardId) return Array.isArray(payload.history) ? payload.history : [];
  const history = await fetchConversationHistory(ipc, {
    platform: 'X',
    cardId,
    limit: count,
  }).catch(() => []);
  return Array.isArray(history) && history.length ? history : (Array.isArray(payload.history) ? payload.history : []);
};

const resolveXScriptGuidePersonaConfig = async (accountCandidates = [], conversationId = '') => {
  const sessionId = String(conversationId || currentConversationId.value || xChatIdFromUrl.value || '').trim();
  if (!sessionId) return { cache: null, accountId: '' };
  const candidates = [
    ...accountCandidates,
    xUserIdFromWebview.value,
    getTenantAccountId(),
    'default_user',
  ].map((item) => String(item || '').trim()).filter(Boolean);
  for (const appUserId of candidates) {
    const res = await loadScriptGuideConfig(ipc, {
      platform: 'X',
      tenantAccountId: getTenantAccountId(),
      appUserId,
      sessionId,
    }).catch(() => null);
    if (res?.config) return { cache: res.config, accountId: appUserId, cacheKey: res.configKey };
  }
  return { cache: null, accountId: candidates[0] || '' };
};

const handlePersonaAutoReplyPush = (payload = {}) => runScriptGuideAutoReply(ipc, post, {
  platform: 'X',
  cardId: payload.cardId || currentCardId.value,
  conversationId: payload.conversationId || payload.chatId || currentConversationId.value || xChatIdFromUrl.value,
  appUserId: payload.userId || xUserIdFromWebview.value,
  payload,
  pendingKeys: pendingScriptGuideReplyKeys,
  onGuideTip: (tip, sessionId) => {
    if (sessionId) guideTipTitleByConversation.value = tip;
  },
});

const xFollowUpScheduler = usePersonaFollowUpScheduler({
  platform: 'X',
  handlePersonaAutoReplyPush,
  resolveScriptGuidePersonaConfig: resolveXScriptGuidePersonaConfig,
  getCurrentCardId: () => currentCardId.value,
  getCurrentAppUserId: () => xUserIdFromWebview.value,
  getLatestHistory: getLatestXScriptGuideHistory,
});

const handleScriptGuideMainPush = async (_event, payload) => {
  if (normalizePlatform(payload?.platform) !== 'X') return;
  if (payload?.action !== 'persona-auto-reply-unread' && payload?.action !== 'persona-auto-reply-agent-message') return;
  const nextPayload = { ...(payload || {}) };
  const latestHistory = await getLatestXScriptGuideHistory(nextPayload, 10).catch(() => nextPayload.history);
  if (Array.isArray(latestHistory) && latestHistory.length) nextPayload.history = latestHistory;
  if (nextPayload.action === 'persona-auto-reply-agent-message') {
    xFollowUpScheduler.handleAgentMessage(nextPayload);
  } else {
    xFollowUpScheduler.handleCustomerMessage(nextPayload);
  }
};

const sidebarDebugVisible = ref(false);
const sidebarDebugUnlockCount = ref(0);

const onSidebarDebugUnlockClick = () => {
  if (sidebarDebugVisible.value) return;
  sidebarDebugUnlockCount.value += 1;
  if (sidebarDebugUnlockCount.value >= 6) {
    sidebarDebugVisible.value = true;
  }
};

const RIGHT_SIDEBAR_WIDTH = 70;
const DRAWER_WIDTH = 330;
const X_MESSAGES_URL = 'https://x.com/i/chat';  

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
  const res = await ipc.invoke('controller.window.getSessions', { platform: 'X', accountId });
  if (!res?.status || !Array.isArray(res?.data)) {
    return null;
  }
  return res.data.find((card) => String(card.active_status) === 'true') || null;
};

const handleXUrlChanged = async (_event, payload) => {
  console.log(LOG_PREFIX, 'webview-url-changed:', payload?.sessionKey);
  if (payload?.platform != null && payload.platform !== 'X') return;
  const cid = String(payload?.chatId || '').trim();
  xChatIdFromUrl.value = cid;
  xSessionKeyFromWebview.value = String(payload?.sessionKey || '').trim();
  xUserIdFromWebview.value = String(payload?.userId ?? '').trim();
  currentConversationId.value = cid || '';
};

const sendToActiveCard = async (channel, payload = {}, emptyTip = '请先在左侧选择一个 X 会话') => {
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

const jsOnActiveCard = async (code, emptyTip = '请先在左侧选择一个 X 会话') => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ElMessage.warning(emptyTip);
    return null;
  }
  const cardId = activeCard.card_id || activeCard.cardId;
  return ipc.invoke('controller.window.sendToWebViewAndRunJS', {
    cardId: String(cardId),
    code,
  });
};

/** 从 X 私信 URL 解析会话 ID（/messages、/i/chat/…） */
const parseXThreadIdFromUrl = (href) => {
  const s = String(href || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    const p = u.pathname || '';
    let m = p.match(/\/i\/chat\/([^/?#]+)/i);
    if (m) return String(m[1]).trim();
    m = p.match(/\/messages\/([^/?#]+)/i);
    if (m && m[1] && m[1] !== 'compose') return String(m[1]).trim();
  } catch (_) {
    const m = s.match(/\/i\/chat\/([^/?#]+)/i) || s.match(/\/messages\/([^/?#]+)/i);
    if (m) return String(m[1]).trim();
  }
  return '';
};

const syncXThreadFromActiveWebviewForPersona = async () => {
  const jsRes = await jsOnActiveCard(`(() => {
    try {
      return { ok: true, href: String(window.location && window.location.href || '') };
    } catch (e) {
      return { ok: false, href: '' };
    }
  })()`);
  if (!jsRes?.status) return;
  const d = jsRes.data;
  const href = d && typeof d === 'object' && d.href != null ? String(d.href) : '';
  const tid = parseXThreadIdFromUrl(href);
  if (!tid) return;
  currentConversationId.value = tid;
  xChatIdFromUrl.value = tid;
};

/** 当前激活 X 会话：webContents 原生后退 */
const handleGoBack = async () => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ipc.invoke('controller.window.showDialogTip', { text: '请先在左侧选择一个 X 会话', time: 2000 }).catch(() => {});
    return;
  }
  const cardId = String(activeCard.card_id || activeCard.cardId || '').trim();
  const res = await ipc.invoke('controller.browserCtr.goBack', { cardId });
  if (!res?.success) {
    ipc.invoke('controller.window.showDialogTip', { text: res?.msg || '无法后退', time: 2000 }).catch(() => {});
  }
};

/** 当前激活 X 会话：webContents 原生前进 */
const handleGoForward = async () => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ipc.invoke('controller.window.showDialogTip', { text: '请先在左侧选择一个 X 会话', time: 2000 }).catch(() => {});
    return;
  }
  const cardId = String(activeCard.card_id || activeCard.cardId || '').trim();
  const res = await ipc.invoke('controller.browserCtr.goForward', { cardId });
  if (!res?.success) {
    ipc.invoke('controller.window.showDialogTip', { text: res?.msg || '无法前进', time: 2000 }).catch(() => {});
  }
};

const handleOpenXMessages = async () => {
  const jsResult = await runOpenUrlByJs({
    getActiveCard,
    ipc,
    url: X_MESSAGES_URL,
    emptyTip: '请先在左侧选择一个 X 会话',
    onWarning: (msg) => ElMessage.warning(msg),
  });
  if (jsResult?.success) return;

  await runOpenUrlByWebContent({
    getActiveCard,
    ipc,
    platform: 'X',
    url: X_MESSAGES_URL,
    emptyTip: '请先在左侧选择一个 X 会话',
    failTip: '打开 X 私信失败',
    onWarning: (msg) => ElMessage.warning(msg),
    onError: (msg) => ElMessage.error(msg),
  });
};

const DOC_PREVIEW_MAX = 48000;

const formatDocForDialog = (raw, hint = '') => {
  const s = typeof raw === 'string' ? raw : JSON.stringify(raw, null, 2);
  const tail = s.length > DOC_PREVIEW_MAX ? `\n\n---\n（已截断，原长约 ${s.length} 字符）${hint}` : hint;
  return (s.length > DOC_PREVIEW_MAX ? s.slice(0, DOC_PREVIEW_MAX) : s) + tail;
};

const test_refreshSession = async () => {
  const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
  const accountId = userInfo.accountId;
  const active = await getActiveCard();
  if (!active) {
    ElMessage.warning('请先在左侧选择一个 X 会话');
    return;
  }
  const cardId = active.card_id || active.cardId;
  try {
    const res = await ipc.invoke('controller.window.refreshSession', {
      cardId,
      platform: 'X',
      accountId,
    });
    if (res?.status) {
      ipc.invoke('controller.window.showDialogTip', { text: '刷新成功', time: 2000 }).catch(() => {});
    } else {
      await showSystemDialog('会话刷新失败', res?.message || '未知错误');
    }
  } catch (e) {
    await showSystemDialog('会话刷新失败', e?.message || String(e));
  }
};

const test_pageRefresh = async () => {
  const refreshRes = await jsOnActiveCard(`(() => {
    try {
      window.location.reload();
      return { status: true };
    } catch (e) {
      return { status: false, message: e?.message || String(e) };
    }
  })()`);
  if (!refreshRes) return;
  if (!refreshRes?.status) {
    await showSystemDialog('页面刷新失败', `执行失败：${refreshRes?.message || '未知错误'}`);
    return;
  }
  ipc.invoke('controller.window.showDialogTip', { text: '已触发页面刷新', time: 2000 }).catch(() => {});
};

const test_scriptRefresh = async () => {
  const resetRes = await jsOnActiveCard(`(() => {
    try {
      delete window._state_x_;
      delete window.__chat365_x_ctx;
    } catch (_) {}
    return { status: true };
  })()`);
  if (!resetRes) return;
  if (!resetRes?.status) {
    await showSystemDialog('脚本刷新失败', `清理注入状态失败：${resetRes?.message || '未知错误'}`);
    return;
  }
  await showSystemDialog('提示', '已清理 X 注入状态；若需重新加载脚本请刷新页面。');
};

const test_deleteScripts = async () => {
  const clearRes = await jsOnActiveCard(`(() => {
    try {
      delete window._state_x_;
      delete window.__chat365_x_ctx;
    } catch (_) {}
    return { status: true };
  })()`);
  if (!clearRes) return;
  if (!clearRes?.status) {
    await showSystemDialog('删除脚本失败', `执行失败：${clearRes?.message || '未知错误'}`);
    return;
  }
  await showSystemDialog('删除脚本完成', '已清理 X 注入状态；已绑定事件需刷新页面后完全释放。');
};

const test_pageDoc = async () => {
  const res = await jsOnActiveCard('document.documentElement.outerHTML');
  if (!res) return;
  if (!res?.status) {
    await showSystemDialog('页面DOC', `执行失败：${res?.message || '未知错误'}`);
    return;
  }
  await showSystemDialog('页面DOC（HTML）', formatDocForDialog(res.data));
};

const test_handleLocationMonitor = async () => {
  const injectResult = await sendToActiveCard('x-location-monitor', {
    from: 'X.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('定位监听失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const test_openScriptDebug = async () => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ElMessage.warning('请先在左侧选择一个 X 会话');
    return;
  }
  const cardId = String(activeCard.card_id || activeCard.cardId || '').trim();
  try {
    const res = await ipc.invoke('controller.sysDialogCtr.showDialogDebug', {
      title: '脚本调试 · X',
      cardId,
      platform: 'X',
      widthPercent: 60,
      heightPercent: 70,
      initialScript: `(() => {
  return {
    ok: true,
    href: String(window.location && window.location.href || ''),
    title: String(document.title || ''),
  };
})()`,
    });
    if (!res?.status) {
      ElMessage.error(res?.message || '打开调试窗口失败');
    }
  } catch (e) {
    ElMessage.error(e?.message || '打开调试窗口失败');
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

const initXSessionUiForActiveCard = async (targetCard) => {
  personaDrawerVisible.value = false;
  scriptGuideVisible.value = false;
  isVisibleForTranslateSetting.value = false;
  aiDrawerNavNonce.value += 1;
  drawerTranslateSettingTarget.value = 'send';
  currentConversationId.value = '';
  xChatIdFromUrl.value = '';
  xSessionKeyFromWebview.value = '';
  xUserIdFromWebview.value = '';
  guideTipTitleByConversation.value = '';
  const fromEmit = targetCard ? String(targetCard.card_id || targetCard.cardId || '').trim() : '';
  if (fromEmit) {
    currentCardId.value = fromEmit;
  } else {
    await syncActiveChatId();
  }
};

const handleActiveXCardChange = async (card, _phase) => {
  const nextId = card ? String(card.card_id || card.cardId || '').trim() : '';
  const prevId = String(currentCardId.value || '').trim();
  if (nextId && prevId && nextId === prevId) {
    return;
  }
  await initXSessionUiForActiveCard(card);
};

const handleOpenDrawer = async (id) => {
  if (id === 'ai') {
    const nextVisible = !isVisibleForTranslateSetting.value;
    if (nextVisible) {
      await syncActiveChatId();
      personaDrawerVisible.value = false;
      scriptGuideVisible.value = false;
    }
    isVisibleForTranslateSetting.value = nextVisible;
  } else if (id === 'persona') {
    const nextVisible = !personaDrawerVisible.value;
    if (nextVisible) {
      await syncActiveChatId();
      await syncXThreadFromActiveWebviewForPersona();
      isVisibleForTranslateSetting.value = false;
      scriptGuideVisible.value = false;
    }
    personaDrawerVisible.value = nextVisible;
  } else if (id === 'script-guide') {
    const nextVisible = !scriptGuideVisible.value;
    if (nextVisible) {
      await syncActiveChatId();
      await syncXThreadFromActiveWebviewForPersona();
      isVisibleForTranslateSetting.value = false;
      personaDrawerVisible.value = false;
      guideTipTitleByConversation.value = '';
    }
    scriptGuideVisible.value = nextVisible;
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
  ipc
    .invoke('controller.window.getWindowStatus')
    .then((status) => {
      isMaximized.value = !!status?.isMaximized;
    })
    .catch((e) => {
      console.warn('failed to get initial window status:', e);
    });

  ipc.on('window-maximize-change', (_event, data) => {
    isMaximized.value = !!data?.isMaximized;
  });

  ipc.on('open-ai-polish-drawer', (_event, data) => {
    if (String(data?.platform || '').trim() && data.platform !== 'X') return;
    const nextCardId = data?.cardId || currentCardId.value;
    const nextConversationId = data?.conversationId || currentConversationId.value;
    currentCardId.value = String(nextCardId || '');
    currentConversationId.value = String(nextConversationId || '');
    if (data?.text || data?.originalText) {
      personaDrawerVisible.value = false;
      scriptGuideVisible.value = false;
    }
    drawerTranslateSettingTarget.value = data?.target === 'receive' ? 'receive' : 'send';
    aiDrawerNavNonce.value += 1;
    isVisibleForTranslateSetting.value = true;
  });

  ipc.on('chat-id-change', (_event, data) => {
    if (String(data?.platform || '').trim() !== 'X') return;
    const nextCardId = data?.cardId || currentCardId.value;
    const nextConversationId = data?.conversationId || '';
    currentCardId.value = String(nextCardId || '');
    currentConversationId.value = String(nextConversationId || '');
  });

  ipc.on('script-guide-main-push', handleScriptGuideMainPush);
  ipc.on('webview-url-changed', handleXUrlChanged);
});

watch([isVisibleForTranslateSetting, personaDrawerVisible, scriptGuideVisible], ([aiVis, personaVis, scriptVis]) => {
  const isAnyDrawerOpen = aiVis || personaVis || scriptVis;
  const reservedWidth = isAnyDrawerOpen ? DRAWER_WIDTH + RIGHT_SIDEBAR_WIDTH : RIGHT_SIDEBAR_WIDTH;
  ipc
    .invoke('controller.window.setRightOverlayWidth', { width: reservedWidth })
    .catch((error) => {
      console.error('sync right overlay width failed:', error);
    });
}, { immediate: true });

onBeforeUnmount(() => {
  ipc.invoke('controller.window.setRightOverlayWidth', { width: 0 }).catch(() => {});
  ipc.removeAllListeners('open-ai-polish-drawer');
  ipc.removeAllListeners('chat-id-change');
  ipc.removeAllListeners('window-maximize-change');
  ipc.removeListener('script-guide-main-push', handleScriptGuideMainPush);
  ipc.removeListener('webview-url-changed', handleXUrlChanged);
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

.content-area::-webkit-scrollbar {
  width: 0;
}

.sidebar-debug {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 2px;
  border-top: 1px solid #e5e7eb;
  margin: 10px 0;
}

.sidebar-debug .el-button {
  width: 100%;
  margin: 0;
  font-size: 12px;
}

.sidebar-debug-unlock-trigger {
  flex-shrink: 0;
  opacity: 0;
  border: none !important;
  background: transparent !important;
  box-shadow: none !important;
  min-height: 32px;
  width: 100%;
  padding: 0 !important;
  margin: 0 !important;
  pointer-events: auto;
}

.sidebar-debug-unlock-trigger:hover,
.sidebar-debug-unlock-trigger:focus,
.sidebar-debug-unlock-trigger:focus-visible {
  opacity: 0;
  border: none !important;
  background: transparent !important;
  box-shadow: none !important;
  outline: none !important;
}

.sidebar-div {
  width: 70px;
  height: 100%;
  background-color: #f8f9fa;
  border-left: 1px solid #e0e0e0;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  transition: width 0.2s ease;
  position: relative;
  z-index: 3;
}

.sidebar-main {
  flex: 1;
  min-height: 0;
}

.persona-drawer-container,
.script-guide-drawer-container,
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
