<template>
  <div class="container" :class="{ 'is-placed-top': isPlacedTop }">
    <div class="main-content" :class="{ 'is-placed-top': isPlacedTop }">
      <div class="left-div">
        <AsideCard
          ref="asideCardRef"
          title="FaceBook"
          @open-settings="handleOpenSettings"
          @layout-change="handleLayoutChange"
          @active-card-change="handleActiveFaceBookCardChange"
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
      <rightSidebar2
        class="sidebar-main"
        ref="rightSidebarRef"
        platform="facebook"
        :ai-visible="isVisibleForTranslateSetting"
        :persona-visible="personaDrawerVisible"
        :script-guide-visible="scriptGuideVisible"
        :session-chat-id="sessionChatIdFromUrl"
        :session-key="sessionKeyFromWebview"
        @open-drawer="handleOpenDrawer"
        @open-messenger-inbox="handleOpenMessengerInbox"
        @go-back="handleGoBack"
        @go-forward="handleGoForward"
      />




      <div
        v-show="sidebarDebugVisible"
        class="sidebar-debug"
        aria-label="FaceBook 调试按钮"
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
        <el-button size="small" @click="test_setUserNickname">设置用户昵称</el-button>
        
     
        <el-button size="small"   @click="test_handleAutoHandle">重新翻译</el-button>

        <el-button size="small" @click="test_deleteScripts">删除脚本</el-button>

        <el-button size="small" @click="test_scriptRefresh">重置脚本</el-button>
        <el-button size="small"  > 远程注入 </el-button>
      </div>
      <el-button
        size="small"
        class="sidebar-debug-unlock-trigger"
        aria-hidden="true"
        tabindex="-1"
        @click="onSidebarDebugUnlockClick"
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
      <UserPersonaFaceBook
        v-if="currentCardId"
        :chat-id="currentCardId"
        :conversation-id="sessionChatIdFromUrl"
        @close="personaDrawerVisible = false"
      />
    </div>

    <!-- Script Guide drawer -->
    <div
      v-if="scriptGuideVisible"
      class="script-guide-drawer-container"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <ScriptGuide
        v-if="currentCardId"
        :chat-id="currentCardId"
        :conversation-id="sessionChatIdFromUrl"
        :app-user-id="messengerUserIdFromWebview"
        :guide-tip-title="guideTipTitleByConversation"
        platform="FaceBook"
        @close="scriptGuideVisible = false"
      />
    </div>

    <div
      v-if="isVisibleForTranslateSetting"
      class="drawer-right-translate-setting-container"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <!-- drawerRightTranslateSetting 传参（变量定义见下方 script）：
           v-if="currentCardId" — 有左侧选中的 FaceBook 会话卡片才挂载
           :key — Vue 列表/条件渲染用 key 区分实例：字符串任一组成部分变化 → 销毁旧子组件并重新挂载（onMounted、拉配置等会重跑）。
                组成：currentCardId | sessionChatIdFromUrl | sessionKeyFromWebview | aiDrawerNavNonce。
                典型触发：换左侧卡片、Messenger 切线程、WebView 上报 sessionKey、再次 open-ai-polish-drawer（navNonce++）。
                注意：仅改 drawerTranslateSettingTarget（send/receive）不在 key 里，靠子组件 watch target 切换顶栏，不整页重建。
           platform — 平台标识，对应 translateConfigV3_facebook
           :card-id — 左侧会话卡片 ID（非 Messenger 线程 ID），子组件 IPC 定位 WebView
           :session-key — 独立翻译配置主键（如 fb_${userId}_${chatId}）；:key 含 sessionKeyFromWebview，变化时重建子组件
           @update:sessionKey — 子组件 props 为空时从 WebView 兜底解析成功后回写 sessionKeyFromWebview
           :target — 翻译设置顶栏 send/receive；`open-ai-polish-drawer` 载荷为 WebView 传入的 `target`
           @close — 子组件点「关闭」时 isVisibleForTranslateSetting=false -->
      <drawerRightTranslateSetting
        v-if="currentCardId"
        :key="`${currentCardId}-${String(sessionKeyFromWebview || '')}-${aiDrawerNavNonce}`"
        platform="facebook"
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
const LOG_PREFIX = '[FaceBook.vue]';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import AsideCard from "@/views/platform/AsideCard.vue";
import SessionSettings from "@/views/components/SessionSettings.vue";
import rightSidebar2 from "@/views/platform/rightSidebar2.vue";
import drawerRightTranslateSetting from "@/views/drawerRight/drawerRightTranslateSetting/index.vue";
import UserPersonaFaceBook from "@/views/drawerRight/UserPersona/UserPersonaFaceBook.vue";
import ScriptGuide from "@/views/scriptGuide/index.vue";
import { ipc } from '@/utils/ipcRenderer';
import { usePersonaAutoReply } from '@/composables/usePersonaAutoReply';
import { useFacebookFollowUpScheduler } from '@/composables/useFacebookFollowUpScheduler';
import { usePersonaHistoryImageUpload } from '@/composables/usePersonaHistoryImageUpload';
import { debugError, debugLog, debugWarn } from '@/utils/scriptGuideDebug';
import {
  openUrlByWebContent as runOpenUrlByWebContent,
  openUrlByJs as runOpenUrlByJs,
  openUrlByMerge as runOpenUrlByMerge,
} from '@/utils/openUrl';

const asideCardRef = ref(null);
const showSettings = ref(false);
const isEditSettings = ref(false);
const currentSettingCard = ref(null);
const isPlacedTop = ref(false);
const rightSidebarRef = ref(null);
/** 右侧翻译设置抽屉是否显示（外层 v-if；与画像抽屉互斥） */
const isVisibleForTranslateSetting = ref(false);
const personaDrawerVisible = ref(false);
const scriptGuideVisible = ref(false);
/** 当前激活的左侧 FaceBook 会话卡片 ID → 传给子组件 card-id */
const currentCardId = ref('');
const isMaximized = ref(false);
/** 打开翻译抽屉时顶栏 tab：send | receive，默认 send */
const drawerTranslateSettingTarget = ref('send');
/** 递增后参与 :key，使 WebView 再次 open-ai-polish-drawer 时子组件重建 */
const aiDrawerNavNonce = ref(0);
/** 当前 Messenger 线程 ChatId（URL / webview-url-changed / IPC），画像、翻译抽屉、:key 唯一来源 */
const sessionChatIdFromUrl = ref('');
/** WebView Bootstrap 下发的 `fb_${userId}_${chatId}`，与 DB / 配置一致 */
const sessionKeyFromWebview = ref('');
/** 翻译设置抽屉兜底解析到 sessionKey 后回写（与 props 相同则忽略，避免 :key 无意义重建） */
const onUpdateSessionKeyFromTranslateSetting = (sk) => {
  const next = String(sk || '').trim();
  if (!next || next === sessionKeyFromWebview.value) return;
  debugLog(LOG_PREFIX, 'update:sessionKey from translateSetting:', next);
  sessionKeyFromWebview.value = next;
};
/** WebView 解析的 FaceBook USER_ID（字符串），随 webview-url-changed 可选携带 */
const messengerUserIdFromWebview = ref('');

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
const guideTipTitleByConversation = ref({});
const latestHistoryCache = new Map();
const LATEST_HISTORY_CACHE_TTL_MS = 3000;
const setFacebookScriptGuideContactLock = async (locked, cardId = currentCardId.value, lockKey = 'default') => {
  const targetCardId = String(cardId || '').trim();
  if (!targetCardId) return false;
  const methodName = locked ? 'beginScriptGuideFriendListLock' : 'endScriptGuideFriendListLock';
  const normalizedLockKey = String(lockKey || 'default');
  const code = `
    (() => {
      const ctx = window.__chat365_fb_ctx;
      if (!ctx || typeof ctx[${JSON.stringify(methodName)}] !== 'function') return { ok: false };
      return { ok: !!ctx[${JSON.stringify(methodName)}](${JSON.stringify(normalizedLockKey)}) };
    })();
  `;
  const result = await ipc.invoke('controller.window.sendToWebViewAndRunJS', {
    chatId: targetCardId,
    code
  }).catch((error) => {
    debugWarn(`${LOG_PREFIX} script guide contact lock failed:`, error);
    return null;
  });
  const ok = !!(result?.status && result?.data?.ok !== false);
  if (!ok) {
    debugWarn(`${LOG_PREFIX} script guide contact lock not applied:`, { locked, targetCardId, result });
  }
  return ok;
};
const getLatestFacebookScriptGuideHistory = async (payload = {}, count = 10) => {
  const cardId = String(payload.cardId || currentCardId.value || '').trim();
  if (!cardId) return Array.isArray(payload.history) ? payload.history : [];
  const limit = Math.max(1, Math.min(20, Number(count) || 10));
  const conversationId = String(payload.conversationId || payload.chatId || sessionChatIdFromUrl.value || '').trim();
  const allowImageUpload = await facebookPersonaHistoryImages.shouldUploadImages(payload, conversationId);
  const cacheKey = [cardId, conversationId, limit, allowImageUpload ? 'image_on' : 'image_off'].join(':');
  const now = Date.now();
  for (const [key, item] of latestHistoryCache) {
    if (now - Number(item?.cachedAt || 0) > LATEST_HISTORY_CACHE_TTL_MS) {
      latestHistoryCache.delete(key);
    }
  }
  const cached = latestHistoryCache.get(cacheKey);
  if (cached && now - Number(cached.cachedAt || 0) <= LATEST_HISTORY_CACHE_TTL_MS) {
    return Array.isArray(cached.history) ? cached.history.map((item) => ({ ...item })) : [];
  }
  const code = `
    (() => Promise.resolve().then(async () => {
      const ctx = window.__chat365_fb_ctx;
      if (ctx && typeof ctx.getLatestConversationMessageHistory === 'function') {
        return await ctx.getLatestConversationMessageHistory(${limit}, {
          filterPureEmoji: true,
          filterPureNumber: false,
          includeImages: true
        });
      }
      if (!ctx || typeof ctx.getLatestConversationMessageTexts !== 'function') return [];
      return ctx.getLatestConversationMessageTexts(${limit}, {
        filterPureEmoji: true,
        filterPureNumber: false
      });
    }))();
  `;
  const result = await ipc.invoke('controller.window.sendToWebViewAndRunJS', { chatId: cardId, code });
  const rawHistory = Array.isArray(result?.data) ? result.data : (Array.isArray(payload.history) ? payload.history : []);
  const history = await facebookPersonaHistoryImages.normalizeHistory(rawHistory, conversationId, { allowImageUpload });
  latestHistoryCache.set(cacheKey, {
    cachedAt: Date.now(),
    history: history.map((item) => ({ ...item }))
  });
  while (latestHistoryCache.size > 20) {
    const oldestKey = latestHistoryCache.keys().next().value;
    if (!oldestKey) break;
    latestHistoryCache.delete(oldestKey);
  }
  return history;
};
const {
  handlePersonaAutoReplyPush,
  resolveScriptGuidePersonaConfig: resolvePersonaAutoReplyConfig,
  stop: stopPersonaAutoReply
} = usePersonaAutoReply({
  platform: 'FaceBook',
  ctxName: '__chat365_fb_ctx',
  guideTipTitleByConversation,
  getCurrentCardId: () => currentCardId.value,
  getCurrentConversationId: () => sessionChatIdFromUrl.value,
  getCurrentAppUserId: () => messengerUserIdFromWebview.value,
  onAutoReplyStart: ({ cardId, pendingKey }) => setFacebookScriptGuideContactLock(true, cardId, pendingKey),
  onAutoReplyEnd: ({ cardId, pendingKey }) => setFacebookScriptGuideContactLock(false, cardId, pendingKey),
  fallbackSenders: ['sendFacebookPlainTextMessage', 'sendFacebookNativeComposerText']
});
const facebookPersonaHistoryImages = usePersonaHistoryImageUpload({
  platform: 'FaceBook',
  resolveAutoReplyConfig: resolvePersonaAutoReplyConfig,
  getCurrentAppUserId: () => messengerUserIdFromWebview.value,
  logPrefix: LOG_PREFIX
});
const facebookFollowUpScheduler = useFacebookFollowUpScheduler({
  handlePersonaAutoReplyPush,
  resolveScriptGuidePersonaConfig: resolvePersonaAutoReplyConfig,
  getCurrentCardId: () => currentCardId.value,
  getCurrentAppUserId: () => messengerUserIdFromWebview.value,
  getLatestHistory: getLatestFacebookScriptGuideHistory
});
const handleScriptGuideMainPush = async (_event, payload) => {
  if (String(payload?.platform || '').toLowerCase() !== 'facebook') return;
  debugLog('[FaceBook.vue] script-guide-main-push:', payload);
  const nextPayload = { ...(payload || {}) };
  if (nextPayload?.action === 'persona-auto-reply-unread' || nextPayload?.action === 'persona-auto-reply-agent-message') {
    const latestHistory = await getLatestFacebookScriptGuideHistory(nextPayload, 10).catch((error) => {
      debugWarn(`${LOG_PREFIX} refresh script guide history failed:`, error);
      return nextPayload.history;
    });
    if (Array.isArray(latestHistory) && latestHistory.length) {
      nextPayload.history = latestHistory;
    }
  }
  if (nextPayload?.action === 'persona-auto-reply-unread') {
    facebookFollowUpScheduler.handleCustomerMessage(nextPayload);
  } else if (nextPayload?.action === 'persona-auto-reply-agent-message') {
    facebookFollowUpScheduler.handleAgentMessage(nextPayload);
  }
};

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

/**
 * 仅当事件来自「当前激活」FaceBook 会话的 WebContents 时更新 UI（与主进程转发的 webContentsId 一致）。
 * 无 webContentsId（旧载荷）或库中尚无 window_id 时不做强校验，避免误拦。
 */
const handleWebUrlChanged = async (_event, payload) => {
  debugLog(LOG_PREFIX, '监听 sessionKey 变化:', payload?.sessionKey);
  //ipc.invoke('controller.window.showDialogTip', { text: 'webview-url-changed:'+payload?.sessionKey , time: 2000 }).catch(() => {});
  if (payload?.platform != null && payload.platform.toLowerCase() !== 'facebook') return;
  const cid = String(payload?.chatId || '').trim();
  sessionChatIdFromUrl.value = cid;
  sessionKeyFromWebview.value = String(payload?.sessionKey || '').trim();
  messengerUserIdFromWebview.value = String(payload?.userId ?? '').trim();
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
const jsOnActiveCard = async (code, emptyTip = '请先在左侧选择一个 FaceBook 会话') => {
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

/** 从 Messenger 聊天 URL 解析线程 ID（appId），如 …/messages/t/123、…/messages/e2ee/t/123 */
const parseFbMessengerThreadIdFromUrl = (href) => {
  const s = String(href || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    const m = (u.pathname || '').match(/\/messages\/(?:e2ee\/)?t\/(\d{8,})(?:\/|$|\?|#)/i);
    return m ? String(m[1]).trim() : '';
  } catch (_) {
    const m = s.match(/\/messages\/(?:e2ee\/)?t\/(\d{8,})(?:\/|$|\?|#)/i);
    return m ? String(m[1]).trim() : '';
  }
};

/**
 * 从当前激活 FaceBook WebView 的地址栏同步线程 ID（从其他平台切回时可能没有 webview-url-changed，画像缺 appId）。
 * 仅 FaceBook.vue 内使用，不改动 UserPersona。
 */
const syncMessengerThreadFromActiveWebviewForPersona = async () => {
  const jsRes = await jsOnActiveCard(`(() => {
    try {
      const ctx = window.__chat365_fb_ctx || {};
      const skInfo = typeof window.chat365_getSessionKey === 'function'
        ? window.chat365_getSessionKey()
        : null;
      const sessionKey = skInfo && typeof skInfo === 'object'
        ? String(skInfo.sessionKey || '')
        : String(skInfo || '');
      const userId = typeof ctx.getContent_UserId === 'function'
        ? String(ctx.getContent_UserId() || '')
        : '';
      return {
        ok: true,
        href: String(window.location && window.location.href || ''),
        userId,
        sessionKey,
      };
    } catch (e) {
      return { ok: false, href: '', userId: '', sessionKey: '' };
    }
  })()`);
  if (!jsRes?.status) return;
  const d = jsRes.data;
  const href = d && typeof d === 'object' && d.href != null ? String(d.href) : '';
  const sessionKey = d && typeof d === 'object' ? String(d.sessionKey || '').trim() : '';
  const tid = parseFbMessengerThreadIdFromUrl(href);
  const userIdFromSessionKey = sessionKey.startsWith('fb_') && tid && sessionKey.endsWith(`_${tid}`)
    ? sessionKey.slice(3, -(tid.length + 1))
    : '';
  const userId = d && typeof d === 'object'
    ? String(d.userId || userIdFromSessionKey || '').trim()
    : '';
  if (tid) {
    sessionChatIdFromUrl.value = tid;
  }
  if (userId) {
    messengerUserIdFromWebview.value = userId;
  }
}; 
/** 当前激活会话 WebView 跳转到 Messenger 线程列表（先站内 location，失败再 loadURL+写库） */
const handleOpenMessengerInbox = async () => {
  //await openUrlByWebContent('https://www.facebook.com/messages/t/');
  //await openUrlByJs('https://www.facebook.com/messages/t/');
  await openUrlByMerge('https://www.facebook.com/messages/t/');
};

/** 当前激活 FaceBook 会话：webContents 原生后退 */
const handleGoBack = async () => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ipc.invoke('controller.window.showDialogTip', { text: '请先在左侧选择一个 FaceBook 会话', time: 2000 }).catch(() => {});
    return;
  }
  const cardId = String(activeCard.card_id || activeCard.cardId || '').trim();
  const res = await ipc.invoke('controller.browserCtr.goBack', { cardId });
  if (!res?.success) {
    ipc.invoke('controller.window.showDialogTip', { text: res?.msg || '无法后退', time: 2000 }).catch(() => {});
  }
};

/** 当前激活 FaceBook 会话：webContents 原生前进 */
const handleGoForward = async () => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ipc.invoke('controller.window.showDialogTip', { text: '请先在左侧选择一个 FaceBook 会话', time: 2000 }).catch(() => {});
    return;
  }
  const cardId = String(activeCard.card_id || activeCard.cardId || '').trim();
  const res = await ipc.invoke('controller.browserCtr.goForward', { cardId });
  if (!res?.success) {
    ipc.invoke('controller.window.showDialogTip', { text: res?.msg || '无法前进', time: 2000 }).catch(() => {});
  }
};
const openUrlByWebContent = async (url) => {
  await runOpenUrlByWebContent({
    getActiveCard,
    ipc,
    platform: 'FaceBook',
    url,
    emptyTip: '请先在左侧选择一个 FaceBook 会话',
    failTip: '打开 Messenger 失败',
    onWarning: (msg) => ElMessage.warning(msg),
    onError: (msg) => ElMessage.error(msg),
  });
};
const openUrlByJs = async (url) => {
  return runOpenUrlByJs({
    getActiveCard,
    ipc,
    url,
    emptyTip: '请先在左侧选择一个 FaceBook 会话',
    onWarning: (msg) => ElMessage.warning(msg),
  });
};
const openUrlByMerge = async (url) => {
  return runOpenUrlByMerge({
    getActiveCard,
    ipc,
    platform: 'FaceBook',
    url,
    emptyTip: '请先在左侧选择一个 FaceBook 会话',
    failTip: '打开 Messenger 失败',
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


const test_refreshSession2 = async () => {
  const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
  const accountId = userInfo.accountId;
  const active = await getActiveCard();
  if (!active) {
    ElMessage.warning('请先在左侧选择一个 FaceBook 会话');
    return;
  }
  const cardId = active.card_id || active.cardId;
  try {
    const res = await ipc.invoke('controller.window.refreshSession', {
      cardId,
      platform: 'FaceBook',
      accountId,
    });
    if (res?.status) {
      // ElMessage.success(res.message || '刷新成功');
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
        delete window._state_fb_;
        delete window.__chat365_fb_ctx;
        return true;
      })()`);
      if (!resetRes) return;
      if (!resetRes?.status) {
        await showSystemDialog('脚本刷新失败', `清理注入状态失败：${resetRes?.message || '未知错误'}`);
        return;
      }

      const injectResult = await sendToActiveCard('facebook-debug-reinject-scripts', {
        from: 'FaceBook.vue',
        triggeredAt: Date.now(),
      });
      if (!injectResult) return;
      if (!injectResult?.status) {
        await showSystemDialog('脚本刷新失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
        return;
      }
      showSystemDialog('提示', `已请求重新注入脚本`); 
};

const test_deleteScripts = async () => {
  const clearRes = await jsOnActiveCard(`(() => {
    try {
      delete window._state_fb_;
      delete window.__chat365_fb_ctx;
    } catch (_) {}
    try {
      document.querySelectorAll('[data-chat365-trans-block="1"]').forEach((n) => n.remove());
      document.querySelectorAll('[data-chat365-translated]').forEach((n) => n.removeAttribute('data-chat365-translated'));
    } catch (_) {}
    try {
      const ids = ['__chat365_fy_setting__', '__chat365_fb_preview__', '__chat365_fb_ai_recommend__', '__chat365_fb_msg_translation_style__'];
      ids.forEach((id) => document.getElementById(id)?.remove?.());
    } catch (_) {}
    try {
      const root = document.body || document.documentElement;
      if (root) {
        root.removeAttribute('data-facebook-auto-test');
        root.style.backgroundColor = '';
        root.style.color = '';
      }
    } catch (_) {}
    return { status: true };
  })()`);
  if (!clearRes) return;
  if (!clearRes?.status) {
    await showSystemDialog('删除脚本失败', `执行失败：${clearRes?.message || '未知错误'}`);
    return;
  }
  await showSystemDialog('删除脚本完成', '已清理 FaceBook 注入状态与已挂载 UI；已绑定的页面事件需刷新页面后才能完全释放。');
};

const FB_PAGE_HTML_CODE = 'document.documentElement.outerHTML';

const FB_CHAT_HTML_CODE = `(() => {
  const ctx = window.__chat365_fb_ctx || {};
  const getThreadComposer =
    typeof ctx.getThreadComposer === 'function'
      ? ctx.getThreadComposer
      : () =>
          document.querySelector('div[aria-label="Thread composer"]') ||
          document.querySelector('[aria-label="Thread composer"]') ||
          document.querySelector('div[aria-label="Message composer"]') ||
          document.querySelector('[aria-label="Message composer"]');
  const composer = getThreadComposer();
  if (!composer) return { ok: false, reason: 'no_thread_composer', html: '' };
  const root =
    composer.closest('div[role="main"]') ||
    composer.closest('main') ||
    composer.closest('[aria-label*="conversation" i]') ||
    composer.closest('[aria-label*="聊天"]') ||
    document.querySelector('div[role="main"]') ||
    document.body;
  return { ok: true, reason: '', html: root ? root.outerHTML : '' };
})()`;

const FB_INPUT_HTML_CODE = `(() => {
  const ctx = window.__chat365_fb_ctx || {};
  const el =
    typeof ctx.getMessengerThreadTextbox === 'function'
      ? ctx.getMessengerThreadTextbox()
      : null;
  if (el) return { ok: true, html: el.outerHTML };
  const thread =
    typeof ctx.getThreadComposer === 'function'
      ? ctx.getThreadComposer()
      : document.querySelector('[aria-label="Thread composer"]') ||
        document.querySelector('div[aria-label="Thread composer"]');
  const tb = thread && thread.querySelector('[role="textbox"][contenteditable="true"]');
  return { ok: !!tb, html: tb ? tb.outerHTML : '', reason: tb ? '' : 'no_input' };
})()`;

/**
 * 在活跃 FaceBook 会话 WebView 内按 CSS 选择器匹配节点，对话框展示每个匹配元素的全部属性（一行一个）。
 * @param {string} selector - 传给 document.querySelectorAll 的选择器
 * @param {string} dialogTitleBase - 对话框标题描述（会追加「（共 n 个）」）
 */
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
  const text =
    typeof d === 'object' && d && typeof d.text === 'string'
      ? d.text
      : String(d ?? '');
  const count = typeof d === 'object' && d && typeof d.count === 'number' ? d.count : 0;
  const title = `${dialogTitleBase}（共 ${count} 个）`;
  await showSystemDialog(title, formatDocForDialog(text, ''));
};

/**
 * 匹配节点的 innerHTML，每个节点一行（innerHTML 经 JSON.stringify，避免内容换行打乱「一行一个」）。
 */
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
  const text =
    typeof d === 'object' && d && typeof d.text === 'string'
      ? d.text
      : String(d ?? '');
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
  const res = await jsOnActiveCard(FB_PAGE_HTML_CODE);
  if (!res) return;
  if (!res?.status) {
    await showSystemDialog('页面DOC', `执行失败：${res?.message || '未知错误'}`);
    return;
  }
  await showSystemDialog('页面DOC（HTML）', formatDocForDialog(res.data));
};

const test_chatDoc = async () => {
  const res = await jsOnActiveCard(FB_CHAT_HTML_CODE);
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
  const res = await jsOnActiveCard(FB_INPUT_HTML_CODE);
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
  const injectResult = await sendToActiveCard('facebook-location-monitor', {
    from: 'FaceBook.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('定位监听失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const test_handleBehaviorMonitor = async () => {
  const injectResult = await sendToActiveCard('facebook-behavior-monitor', {
    from: 'FaceBook.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('行为监听失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const test_handleAutoHandle = async () => {
  const injectResult = await sendToActiveCard('facebook-auto-handle', {
    from: 'FaceBook.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('自动处理失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const test_setUserNickname = async () => {
  const injectResult = await sendToActiveCard('facebook-set-user-nickname', {
    from: 'FaceBook.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('设置用户昵称', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};


/** 打开主进程脚本调试窗（ee-core：sysDialogCtr.js → controller.sysDialogCtr.showDialogDebug） */
const test_openScriptDebug = async () => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ElMessage.warning('请先在左侧选择一个 FaceBook 会话');
    return;
  }
  const cardId = String(activeCard.card_id || activeCard.cardId || '').trim();
  try {
    const res = await ipc.invoke('controller.sysDialogCtr.showDialogDebug', {
      title: '脚本调试 · FaceBook',
      cardId,
      platform: 'FaceBook',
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
    debugError('sync active chat id failed:', error);
  }
};

/**
 * 切换左侧 FaceBook 会话卡片后的 UI 初始化：关闭画像 / 翻译抽屉，清空线程级状态，避免沿用上一会话数据。
 * @param {object|null|undefined} targetCard - AsideCard 点击时传入；用于在 selectSession 完成前即对齐 currentCardId（避免 getActiveCard 仍返回旧会话）。
 */
const initFaceBookSessionUiForActiveCard = async (targetCard) => {
  personaDrawerVisible.value = false;
  isVisibleForTranslateSetting.value = false;
  scriptGuideVisible.value = false;
  aiDrawerNavNonce.value += 1;
  drawerTranslateSettingTarget.value = 'send';
  sessionChatIdFromUrl.value = '';
  sessionKeyFromWebview.value = '';
  messengerUserIdFromWebview.value = '';
  const fromEmit = targetCard ? String(targetCard.card_id || targetCard.cardId || '').trim() : '';
  if (fromEmit) {
    currentCardId.value = fromEmit;
  } else {
    await syncActiveChatId();
  }
};

/** AsideCard `active-card-change` 第二参 phase：immediate / settled / sync / reselect，见 AsideCard.vue 常量说明 */
const handleActiveFaceBookCardChange = async (card, _phase) => {
  const nextId = card ? String(card.card_id || card.cardId || '').trim() : '';
  const prevId = String(currentCardId.value || '').trim();
  if (nextId && prevId && nextId === prevId) {
    return;
  }
  await initFaceBookSessionUiForActiveCard(card);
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
      await syncMessengerThreadFromActiveWebviewForPersona();
      isVisibleForTranslateSetting.value = false;
      scriptGuideVisible.value = false;
    }
    personaDrawerVisible.value = nextVisible;
  } else if (id === 'script-guide') {
    const nextVisible = !scriptGuideVisible.value;
    if (nextVisible) {
      await syncActiveChatId();
      await syncMessengerThreadFromActiveWebviewForPersona();
      isVisibleForTranslateSetting.value = false;
      personaDrawerVisible.value = false;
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

// # 定义通信频道，即路由
const ipcApiRoute = {
  addSession: 'controller.window.addSession',
}
const receiveCardId = (card)=> {
  const args = {cardId:card.cardId,title:card.title,online:card.online,platform:'FaceBook',activeStatus:true}
  // 初始化机器码。
  ipc.invoke(ipcApiRoute.addSession, args).then(res => {
  })
}

const runFacebookControllerExample = async () => {
 
};

const handleWindowMaximizeChange = (event, data) => {
  isMaximized.value = !!data?.isMaximized;
};

const handleOpenAiPolishDrawer = (event, data) => {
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
};

const handleChatIdChange = (event, data) => {
  if (String(data?.platform || '').trim() !== 'FaceBook') return;
  const nextCardId = data?.cardId || currentCardId.value;
  const nextSessionChatId = data?.conversationId || '';
  currentCardId.value = String(nextCardId || '');
  sessionChatIdFromUrl.value = String(nextSessionChatId || '');
};

onMounted(() => {
  ipc.invoke('controller.window.getWindowStatus')
    .then((status) => {
      isMaximized.value = !!status?.isMaximized;
    })
    .catch((e) => {
      debugWarn('failed to get initial window status:', e);
    });

  ipc.on('window-maximize-change', handleWindowMaximizeChange);

  ipc.on('open-ai-polish-drawer', handleOpenAiPolishDrawer);

  ipc.on('chat-id-change', handleChatIdChange);

  ipc.on('script-guide-main-push', handleScriptGuideMainPush);

  ipc.on('webview-url-changed', handleWebUrlChanged);

  runFacebookControllerExample();
});

watch([isVisibleForTranslateSetting, personaDrawerVisible, scriptGuideVisible], ([aiVis, personaVis, scriptVis]) => {
    const isAnyDrawerOpen = aiVis || personaVis || scriptVis;
    const reservedWidth = isAnyDrawerOpen
      ? DRAWER_WIDTH + RIGHT_SIDEBAR_WIDTH
      : RIGHT_SIDEBAR_WIDTH;
    ipc.invoke('controller.window.setRightOverlayWidth', {
      width: reservedWidth
    }).catch((error) => {
      debugError('sync right overlay width failed:', error);
    });
}, { immediate: true });

onBeforeUnmount(() => {
  latestHistoryCache.clear();
  stopPersonaAutoReply?.();
  facebookFollowUpScheduler.stop();
  ipc.invoke('controller.window.setRightOverlayWidth', { width: 0 }).catch(() => {});
  ipc.removeListener('open-ai-polish-drawer', handleOpenAiPolishDrawer);
  ipc.removeListener('chat-id-change', handleChatIdChange);
  ipc.removeListener('window-maximize-change', handleWindowMaximizeChange);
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
  gap: 10px;
  padding: 2px;
  border-top: 1px solid #e5e7eb;
  margin : 10px  0px ;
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
