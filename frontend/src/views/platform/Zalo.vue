<template>
  <div class="container" :class="{ 'is-placed-top': isPlacedTop }">
    <div class="main-content" :class="{ 'is-placed-top': isPlacedTop }">
      <div class="left-div">
        <AsideCard
          ref="asideCardRef"
          title="Zalo"
          @open-settings="handleOpenSettings"
          @layout-change="handleLayoutChange"
          @active-card-change="handleActiveZaloCardChange"
        />
      </div>
      <div class="right-div">
        <div class="main-row">
          <div class="content-area">
            <SessionSettings
              v-if="showSettings"
              :is-edit="isEditSettings"
              :card="currentSettingCard"
              platform="Zalo"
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
        platform="zalo"
        :ai-visible="isVisibleForTranslateSetting"
        :persona-visible="personaDrawerVisible"
        :script-guide-visible="scriptGuideVisible"
        :session-chat-id="sessionChatIdFromUrl"
        :session-key="sessionKeyFromWebview"
        :script-guide-app-user-id="zaloUserIdFromWebview"
        :card-id="currentCardId"
        :script-guide-pending-keys="pendingScriptGuideReplyKeys"
        @open-drawer="handleOpenDrawer"
        @open-messenger-inbox="handleOpenMessagesInbox"
      />

      <div
        v-show="sidebarDebugVisible"
        class="sidebar-debug"
        aria-label="Zalo 调试按钮"
      >
        <el-button size="small" type="primary" @click="test_refreshSession">会话刷新</el-button>
        <el-button size="small" type="primary" @click="test_pageRefresh">页面刷新</el-button>

        <el-button size="small" @click="test_pageDoc">页面DOC</el-button>
        <el-button size="small" @click="test_chatDoc">聊天DOC</el-button>
        <el-button size="small" @click="test_inputDoc">输入DOC</el-button>
        <el-button size="small" @click="test_getAriaRoledescriptionElements">获取元素1</el-button>
        <el-button size="small" @click="test_getDataScopeElements">获取元素2</el-button>
        <el-button size="small" @click="test_getDirAutoDivInnerHtml">获取元素3</el-button>

        <el-button size="small" type="primary" @click="test_handleLocationMonitor">获取定位</el-button>
        <el-button size="small" @click="test_handleBehaviorMonitor">基本信息</el-button>
        <el-button size="small" type="primary" @click="test_openScriptDebug">执行脚本</el-button>

        <el-button size="small" @click="test_handleAutoHandle">重新翻译</el-button>

        <el-button size="small" @click="test_deleteScripts">删除脚本</el-button>
        <el-button size="small" @click="test_scriptRefresh">重置脚本</el-button>
        <el-button size="small">远程注入</el-button>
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
      <UserPersonaMessenger
        v-if="currentCardId"
        :chat-id="currentCardId"
        :conversation-id="sessionChatIdFromUrl"
        profile-platform="Zalo"
        :card-data="{ phone_number: sessionChatIdFromUrl }"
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
        :conversation-id="sessionChatIdFromUrl"
        :app-user-id="zaloUserIdFromWebview"
        :guide-tip-title="guideTipTitleByConversation"
        platform="Zalo"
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
        :key="`${currentCardId}-${String(sessionKeyFromWebview || '')}-${aiDrawerNavNonce}`"
        platform="zalo"
        :card-id="currentCardId"
        :session-key="sessionKeyFromWebview"
        :target="drawerTranslateSettingTarget"
        @update:sessionKey="onUpdateSessionKeyFromTranslateSetting"
        @close="isVisibleForTranslateSetting = false"
      />
    </div>
  </div>
</template>

<script setup>
const LOG_PREFIX = '[Zalo.vue]';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import AsideCard from '@/views/platform/AsideCard.vue';
import SessionSettings from '@/views/components/SessionSettings.vue';
import rightSidebar3 from '@/views/platform/rightSidebar3.vue';
import drawerRightTranslateSetting from '@/views/drawerRight/drawerRightTranslateSetting/index.vue';
import UserPersonaMessenger from "@/views/drawerRight/UserPersona/UserPersonaMessenger.vue";
import ScriptGuideCom from '@/views/scriptGuide/index_com.vue';
import { ipc } from '@/utils/ipcRenderer';
import { post } from '@/utils/request';
import { usePersonaFollowUpScheduler } from '@/composables/useFacebookFollowUpScheduler';
import {
  fetchConversationHistory,
  normalizePlatform,
  resolveScriptGuidePersonaConfigFromCache,
  runScriptGuideAutoReply,
} from '@/utils/scriptGuideCom';
import { openUrlByMerge as runOpenUrlByMerge } from '@/utils/openUrl';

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
const isMaximized = ref(false);
const drawerTranslateSettingTarget = ref('send');
const aiDrawerNavNonce = ref(0);
const sessionChatIdFromUrl = ref('');
const sessionKeyFromWebview = ref('');
/** 翻译设置抽屉兜底解析到 sessionKey 后回写（与 props 相同则忽略，避免 :key 无意义重建） */
const onUpdateSessionKeyFromTranslateSetting = (sk) => {
  const next = String(sk || '').trim();
  if (!next || next === sessionKeyFromWebview.value) return;
  console.log(LOG_PREFIX, 'update:sessionKey from translateSetting:', next);
  sessionKeyFromWebview.value = next;
};
const zaloUserIdFromWebview = ref('');
const guideTipTitleByConversation = ref('');
const pendingScriptGuideReplyKeys = new Set();

const getLatestZaloScriptGuideHistory = async (payload = {}, count = 10) => {
  const cardId = String(payload.cardId || currentCardId.value || '').trim();
  if (!cardId) return Array.isArray(payload.history) ? payload.history : [];
  const history = await fetchConversationHistory(ipc, {
    platform: 'Zalo',
    cardId,
    limit: count,
  }).catch(() => []);
  return Array.isArray(history) && history.length ? history : (Array.isArray(payload.history) ? payload.history : []);
};

const resolveZaloScriptGuidePersonaConfig = async (accountCandidates = [], conversationId = '') =>
  resolveScriptGuidePersonaConfigFromCache(ipc, {
    platform: 'Zalo',
    conversationId: conversationId || sessionChatIdFromUrl.value,
    appUserId: zaloUserIdFromWebview.value,
    accountCandidates,
  });

const handlePersonaAutoReplyPush = (payload = {}) => runScriptGuideAutoReply(ipc, post, {
  platform: 'Zalo',
  cardId: payload.cardId || currentCardId.value,
  conversationId: payload.conversationId || payload.chatId || sessionChatIdFromUrl.value,
  appUserId: payload.userId || zaloUserIdFromWebview.value,
  payload,
  pendingKeys: pendingScriptGuideReplyKeys,
  onGuideTip: (tip, sessionId) => {
    if (sessionId) guideTipTitleByConversation.value = tip;
  },
});

const zaloFollowUpScheduler = usePersonaFollowUpScheduler({
  platform: 'Zalo',
  handlePersonaAutoReplyPush,
  resolveScriptGuidePersonaConfig: resolveZaloScriptGuidePersonaConfig,
  getCurrentCardId: () => currentCardId.value,
  getCurrentAppUserId: () => zaloUserIdFromWebview.value,
  getLatestHistory: getLatestZaloScriptGuideHistory,
});

const handleScriptGuideMainPush = async (_event, payload) => {
  if (normalizePlatform(payload?.platform) !== 'Zalo') return;
  if (payload?.action !== 'persona-auto-reply-unread' && payload?.action !== 'persona-auto-reply-agent-message') return;
  const nextPayload = { ...(payload || {}) };
  const latestHistory = await getLatestZaloScriptGuideHistory(nextPayload, 10).catch(() => nextPayload.history);
  if (Array.isArray(latestHistory) && latestHistory.length) nextPayload.history = latestHistory;
  if (nextPayload.action === 'persona-auto-reply-agent-message') {
    zaloFollowUpScheduler.handleAgentMessage(nextPayload);
  } else {
    zaloFollowUpScheduler.handleCustomerMessage(nextPayload);
  }
};

const sidebarDebugVisible = ref(false);
const sidebarDebugUnlockCount = ref(0);

const ZALO_HOME_URL = 'https://chat.zalo.me/';

const onSidebarDebugUnlockClick = () => {
  if (sidebarDebugVisible.value) return;
  sidebarDebugUnlockCount.value += 1;
  if (sidebarDebugUnlockCount.value >= 6) {
    sidebarDebugVisible.value = true;
  }
};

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
  const res = await ipc.invoke('controller.window.getSessions', { platform: 'Zalo', accountId });
  if (!res?.status || !Array.isArray(res?.data)) {
    return null;
  }
  return res.data.find((card) => String(card.active_status) === 'true') || null;
};

const handleWebUrlChanged = async (_event, payload) => {
  console.log(LOG_PREFIX, 'webview-url-changed:', payload?.sessionKey);
  if (payload?.platform != null && String(payload.platform).toLowerCase() !== 'zalo') return;
  const cid = String(payload?.chatId || '').trim();
  sessionChatIdFromUrl.value = cid;
  sessionKeyFromWebview.value = String(payload?.sessionKey || '').trim();
  zaloUserIdFromWebview.value = String(payload?.userId ?? '').trim();
};

const sendToActiveCard = async (channel, payload = {}, emptyTip = '请先在左侧选择一个 Zalo 会话') => {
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

const jsOnActiveCard = async (code, emptyTip = '请先在左侧选择一个 Zalo 会话') => { 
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

const handleOpenMessagesInbox = async () => {
  await openUrlByMerge(ZALO_HOME_URL);
};

const openUrlByMerge = async (url) => {
  return runOpenUrlByMerge({
    getActiveCard,
    ipc,
    platform: 'Zalo',
    url,
    emptyTip: '请先在左侧选择一个 Zalo 会话',
    failTip: '打开 Zalo 失败',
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
    ElMessage.warning('请先在左侧选择一个 Zalo 会话');
    return;
  }
  const cardId = active.card_id || active.cardId;
  try {
    const res = await ipc.invoke('controller.window.refreshSession', {
      cardId,
      platform: 'Zalo',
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
      delete window._state_zalo_;
      delete window.__chat365_zalo_ctx;
    } catch (_) {}
    return { status: true };
  })()`);
  if (!resetRes) return;
  if (!resetRes?.status) {
    await showSystemDialog('脚本刷新失败', `清理注入状态失败：${resetRes?.message || '未知错误'}`);
    return;
  }

  const injectResult = await sendToActiveCard('zalo-debug-reinject-scripts', {
    from: 'Zalo.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('脚本刷新失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
    return;
  }
  showSystemDialog('提示', '已请求重新注入脚本');
};

const test_deleteScripts = async () => {
  const clearRes = await jsOnActiveCard(`(() => {
    try {
      delete window._state_zalo_;
      delete window.__chat365_zalo_ctx;
    } catch (_) {}
    try {
      document.querySelectorAll('[data-chat365-zalo-msg-trans-block="1"]').forEach((n) => n.remove());
      document.querySelectorAll('[data-chat365-translated]').forEach((n) => n.removeAttribute('data-chat365-translated'));
    } catch (_) {}
    try {
      const ids = ['__chat365_fy_setting__', '__chat365_zalo_normal_translate__', '__chat365_zalo_ai_polish_translate__'];
      ids.forEach((id) => document.getElementById(id)?.remove?.());
    } catch (_) {}
    return { status: true };
  })()`);
  if (!clearRes) return;
  if (!clearRes?.status) {
    await showSystemDialog('删除脚本失败', `执行失败：${clearRes?.message || '未知错误'}`);
    return;
  }
  await showSystemDialog('删除脚本完成', '已清理 Zalo 注入状态与已挂载 UI；已绑定的页面事件需刷新页面后才能完全释放。');
};

const ZALO_PAGE_HTML_CODE = 'document.documentElement.outerHTML';

const ZALO_CHAT_HTML_CODE = `(() => {
  const root = document.querySelector('#messageViewScroll') || document.querySelector('#messageView') || document.body;
  return { ok: !!root, html: root ? root.outerHTML : '', reason: root ? '' : 'no_message_view' };
})()`;

const ZALO_INPUT_HTML_CODE = `(() => {
  const ctx = window.__chat365_zalo_ctx || {};
  const el = typeof ctx.getElement_ChatInput === 'function' ? ctx.getElement_ChatInput() : document.querySelector('#chat-input-content-id [contenteditable="true"]');
  return { ok: !!el, html: el ? el.outerHTML : '', reason: el ? '' : 'no_input' };
})()`;

const dumpActiveCardElementsBySelector = async (selector, dialogTitleBase) => {
  const code = `(() => {
    try {
      var __sel = ${JSON.stringify(selector)};
      const nodes = document.querySelectorAll(__sel);
      const lines = [];
      nodes.forEach((el, i) => {
        lines.push('--- #' + (i + 1) + ' <' + el.tagName.toLowerCase() + '> ---');
        const attrs = el.attributes;
        for (let j = 0; j < attrs.length; j++) {
          const a = attrs[j];
          lines.push(a.name + '=' + JSON.stringify(a.value));
        }
        lines.push('');
      });
      return { ok: true, text: lines.join('\\n'), count: nodes.length };
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) };
    }
  })()`;

  const res = await jsOnActiveCard(code);
  if (!res) return;
  if (!res?.status) {
    await showSystemDialog(dialogTitleBase, `执行失败：${res?.message || '未知错误'}`);
    return;
  }
  const d = res.data;
  if (d && typeof d === 'object' && d.ok === false) {
    await showSystemDialog(dialogTitleBase, d.message || '未知错误');
    return;
  }
  const text = typeof d === 'object' && d && typeof d.text === 'string' ? d.text : String(d ?? '');
  const count = typeof d === 'object' && d && typeof d.count === 'number' ? d.count : 0;
  const title = `${dialogTitleBase}（共 ${count} 个）`;
  await showSystemDialog(title, formatDocForDialog(text, ''));
};

const dumpActiveCardElementsInnerHtmlBySelector = async (selector, dialogTitleBase) => {
  const code = `(() => {
    try {
      var __sel = ${JSON.stringify(selector)};
      const nodes = document.querySelectorAll(__sel);
      const lines = [];
      nodes.forEach((el, i) => {
        lines.push('#' + (i + 1) + ' ' + JSON.stringify(el.innerHTML));
      });
      return { ok: true, text: lines.join('\\n'), count: nodes.length };
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) };
    }
  })()`;

  const res = await jsOnActiveCard(code);
  if (!res) return;
  if (!res?.status) {
    await showSystemDialog(dialogTitleBase, `执行失败：${res?.message || '未知错误'}`);
    return;
  }
  const d = res.data;
  if (d && typeof d === 'object' && d.ok === false) {
    await showSystemDialog(dialogTitleBase, d.message || '未知错误');
    return;
  }
  const text = typeof d === 'object' && d && typeof d.text === 'string' ? d.text : String(d ?? '');
  const count = typeof d === 'object' && d && typeof d.count === 'number' ? d.count : 0;
  const title = `${dialogTitleBase}（共 ${count} 个）`;
  await showSystemDialog(title, formatDocForDialog(text, ''));
};

const test_getAriaRoledescriptionElements = async () => {
  await dumpActiveCardElementsBySelector('[aria-roledescription]', '带 aria-roledescription 的元素');
};

const test_getDataScopeElements = async () => {
  await dumpActiveCardElementsBySelector('[data-scope]', '带 data-scope 的元素');
};

const test_getDirAutoDivInnerHtml = async () => {
  await dumpActiveCardElementsInnerHtmlBySelector('div[dir="auto"]', 'div[dir=auto] 内部 HTML');
};

const test_pageDoc = async () => {
  const res = await jsOnActiveCard(ZALO_PAGE_HTML_CODE);
  if (!res) return;
  if (!res?.status) {
    await showSystemDialog('页面DOC', `执行失败：${res?.message || '未知错误'}`);
    return;
  }
  await showSystemDialog('页面DOC（HTML）', formatDocForDialog(res.data));
};

const test_chatDoc = async () => {
  const res = await jsOnActiveCard(ZALO_CHAT_HTML_CODE);
  if (!res) return;
  if (!res?.status) {
    await showSystemDialog('聊天DOC', `执行失败：${res?.message || '未知错误'}`);
    return;
  }
  const d = res.data;
  if (d && typeof d === 'object' && d.ok === false) {
    await showSystemDialog('聊天DOC', `未定位到聊天记录区域：${d.reason || ''}`);
    return;
  }
  const html = typeof d === 'object' && d && 'html' in d ? d.html : d;
  await showSystemDialog('聊天DOC（HTML）', formatDocForDialog(html));
};

const test_inputDoc = async () => {
  const res = await jsOnActiveCard(ZALO_INPUT_HTML_CODE);
  if (!res) return;
  if (!res?.status) {
    await showSystemDialog('输入DOC', `执行失败：${res?.message || '未知错误'}`);
    return;
  }
  const d = res.data;
  if (d && typeof d === 'object' && d.ok === false) {
    await showSystemDialog('输入DOC', `未定位到输入框：${d.reason || ''}`);
    return;
  }
  const html = typeof d === 'object' && d && 'html' in d ? d.html : d;
  await showSystemDialog('输入DOC（HTML）', formatDocForDialog(html));
};

const test_handleLocationMonitor = async () => {
  const injectResult = await sendToActiveCard('zalo-location-monitor', {
    from: 'Zalo.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('定位监听失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const test_handleBehaviorMonitor = async () => {
  const injectResult = await sendToActiveCard('zalo-behavior-monitor', {
    from: 'Zalo.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('行为监听失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const test_handleAutoHandle = async () => {
  const injectResult = await sendToActiveCard('zalo-auto-handle', {
    from: 'Zalo.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('自动处理失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const test_openScriptDebug = async () => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ElMessage.warning('请先在左侧选择一个 Zalo 会话');
    return;
  }
  const cardId = String(activeCard.card_id || activeCard.cardId || '').trim();
  try {
    const res = await ipc.invoke('controller.sysDialogCtr.showDialogDebug', {
      title: '脚本调试 · Zalo',
      cardId,
      platform: 'Zalo',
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

const syncConversationFromActiveWebviewForPersona = async () => {
  const jsRes = await jsOnActiveCard(`(() => {
    try {
      const ctx = window.__chat365_zalo_ctx || {};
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
  if (chatId) sessionChatIdFromUrl.value = chatId;
};

const initZaloSessionUiForActiveCard = async (targetCard) => {
  personaDrawerVisible.value = false;
  scriptGuideVisible.value = false;
  isVisibleForTranslateSetting.value = false;
  aiDrawerNavNonce.value += 1;
  drawerTranslateSettingTarget.value = 'send';
  sessionChatIdFromUrl.value = '';
  sessionKeyFromWebview.value = '';
  zaloUserIdFromWebview.value = '';
  guideTipTitleByConversation.value = '';
  const fromEmit = targetCard ? String(targetCard.card_id || targetCard.cardId || '').trim() : '';
  if (fromEmit) {
    currentCardId.value = fromEmit;
  } else {
    await syncActiveChatId();
  }
};

const handleActiveZaloCardChange = async (card, _phase) => {
  const nextId = card ? String(card.card_id || card.cardId || '').trim() : '';
  const prevId = String(currentCardId.value || '').trim();
  if (nextId && prevId && nextId === prevId) {
    return;
  }
  await initZaloSessionUiForActiveCard(card);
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
      await syncConversationFromActiveWebviewForPersona();
      isVisibleForTranslateSetting.value = false;
      scriptGuideVisible.value = false;
    }
    personaDrawerVisible.value = nextVisible;
  } else if (id === 'script-guide') {
    const nextVisible = !scriptGuideVisible.value;
    if (nextVisible) {
      await syncActiveChatId();
      await syncConversationFromActiveWebviewForPersona();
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

const ipcApiRoute = {
  addSession: 'controller.window.addSession',
};

const receiveCardId = (card) => {
  const args = {
    cardId: card.cardId,
    title: card.title,
    online: card.online,
    platform: 'Zalo',
    activeStatus: true,
  };
  ipc.invoke(ipcApiRoute.addSession, args).then(() => {});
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
    const p = String(data?.platform || '').trim();
    if (p && p !== 'Zalo') return;
    const nextCardId = data?.cardId || currentCardId.value;
    const nextSessionChatId = data?.conversationId || sessionChatIdFromUrl.value;
    currentCardId.value = String(nextCardId || '');
    sessionChatIdFromUrl.value = String(nextSessionChatId || '');

    if (data?.text || data?.originalText) {
      personaDrawerVisible.value = false;
      scriptGuideVisible.value = false;
    }

    drawerTranslateSettingTarget.value = data?.target === 'receive' ? 'receive' : 'send';
    aiDrawerNavNonce.value += 1;
    isVisibleForTranslateSetting.value = true;
  });

  ipc.on('chat-id-change', (_event, data) => {
    if (String(data?.platform || '').trim().toLowerCase() !== 'zalo') return;
    const raw = String(data?.conversationId || data?.chatId || '').trim();
    if (!raw || !/^\d{5,}$/.test(raw)) return;
    const nextCardId = data?.cardId || currentCardId.value;
    currentCardId.value = String(nextCardId || '');
    sessionChatIdFromUrl.value = raw;
  });

  ipc.on('script-guide-main-push', handleScriptGuideMainPush);
  ipc.on('webview-url-changed', handleWebUrlChanged);
});

watch([isVisibleForTranslateSetting, personaDrawerVisible, scriptGuideVisible], ([aiVis, personaVis, scriptVis]) => {
  const reservedWidth = aiVis || personaVis || scriptVis ? DRAWER_WIDTH + RIGHT_SIDEBAR_WIDTH : RIGHT_SIDEBAR_WIDTH;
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
  ipc.removeListener('webview-url-changed', handleWebUrlChanged);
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
.drawer-right-translate-setting-container,
.script-guide-drawer-container {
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

