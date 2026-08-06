<template>
  <div class="container" :class="{ 'is-placed-top': isPlacedTop }">
    <div class="main-content" :class="{ 'is-placed-top': isPlacedTop }">
      <div class="left-div">
        <AsideCard
          ref="asideCardRef"
          title="Instagram"
          @open-settings="handleOpenSettings"
          @layout-change="handleLayoutChange"
          @active-card-change="handleActiveInstagramCardChange"
        />
      </div>
      <div class="right-div">
        <div class="main-row">
          <div class="content-area">
            <SessionSettings
              v-if="showSettings"
              :is-edit="isEditSettings"
              :card="currentSettingCard"
              platform="Instagram"
              @confirm="handleSettingsConfirm"
              @cancel="handleSettingsCancel"
            />
            <el-empty v-else description="暂无 Instagram 会话" />
          </div>
        </div>
      </div>
    </div>

    <div class="sidebar-div" :style="{ order: 2 }">
      <rightSidebar2
        class="sidebar-main"
        ref="rightSidebarRef"
        platform="Instagram"
        :ai-visible="isVisibleForTranslateSetting"
        :persona-visible="personaDrawerVisible"
        :script-guide-visible="scriptGuideVisible"
        :session-chat-id="sessionChatIdFromUrl"
        :session-key="sessionKeyFromWebview"
        @open-drawer="handleOpenDrawer"
        @open-messenger-inbox="handleOpenMessagesInbox"
      />

      <div
        v-show="sidebarDebugVisible"
        class="sidebar-debug"
        aria-label="Instagram debug buttons"
      >
        <el-button size="small" type="primary" @click="test_refreshSession">会话刷新</el-button>
        <el-button size="small" type="primary" @click="test_pageRefresh">页面刷新</el-button>

        <el-button size="small" @click="test_pageDoc">页面 DOC</el-button>
        <el-button size="small" @click="test_chatDoc">聊天 DOC</el-button>
        <el-button size="small" @click="test_inputDoc">输入 DOC</el-button>
        <el-button size="small" @click="test_getAriaRoledescriptionElements">获取元素1</el-button>
        <el-button size="small" @click="test_getDataScopeElements">获取元素2</el-button>
        <el-button size="small" @click="test_getDirAutoDivInnerHtml">获取元素3</el-button>

        <el-button size="small" type="primary" @click="test_handleLocationMonitor">获取定位</el-button>
        <el-button size="small" @click="test_handleBehaviorMonitor">基本信息</el-button>
        <el-button size="small" type="primary" @click="test_openScriptDebug">执行脚本</el-button>
        <el-button size="small" @click="test_setUserNickname">设置用户昵称</el-button>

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
        @close="personaDrawerVisible = false"
      />
    </div>

    <div
      v-if="scriptGuideVisible"
      class="script-guide-drawer-container"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <ScriptGuide
        v-if="currentCardId"
        :chat-id="currentCardId"
        :conversation-id="sessionChatIdFromUrl"
        :app-user-id="instagramUserIdFromWebview"
        :guide-tip-title="guideTipTitleByConversation"
        platform="Instagram"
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
        platform="Instagram"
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
const LOG_PREFIX = '[Instagram.vue]';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import AsideCard from '@/views/platform/AsideCard.vue';
import SessionSettings from '@/views/components/SessionSettings.vue';
import rightSidebar2 from '@/views/platform/rightSidebar2.vue';
import drawerRightTranslateSetting from '@/views/drawerRight/drawerRightTranslateSetting/index.vue';
import UserPersonaMessenger from "@/views/drawerRight/UserPersona/UserPersonaMessenger.vue";
import ScriptGuide from "@/views/scriptGuide/index.vue";
import { ipc } from '@/utils/ipcRenderer';
import { usePersonaAutoReply } from '@/composables/usePersonaAutoReply';
import { usePersonaFollowUpScheduler } from '@/composables/useFacebookFollowUpScheduler';
import { openUrlByMerge as runOpenUrlByMerge } from '@/utils/openUrl';

const { t } = useI18n();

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
const instagramUserIdFromWebview = ref('');

const sidebarDebugVisible = ref(false);
const sidebarDebugUnlockCount = ref(0);

const INSTAGRAM_HOME_URL = 'https://www.instagram.com/direct/inbox/';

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
const setInstagramScriptGuideContactLock = async (locked, cardId = currentCardId.value, lockKey = 'default') => {
  const targetCardId = String(cardId || '').trim();
  if (!targetCardId) return false;
  const methodName = locked ? 'beginScriptGuideFriendListLock' : 'endScriptGuideFriendListLock';
  const normalizedLockKey = String(lockKey || 'default');
  const code = `
    (() => {
      const ctx = window.__chat365_instagram_ctx;
      if (!ctx || typeof ctx[${JSON.stringify(methodName)}] !== 'function') return { ok: false };
      return { ok: !!ctx[${JSON.stringify(methodName)}](${JSON.stringify(normalizedLockKey)}) };
    })();
  `;
  const result = await ipc.invoke('controller.window.sendToWebViewAndRunJS', {
    chatId: targetCardId,
    code
  }).catch((error) => {
    console.warn(`${LOG_PREFIX} script guide contact lock failed:`, error);
    return null;
  });
  const ok = !!(result?.status && result?.data?.ok !== false);
  if (!ok) {
    console.warn(`${LOG_PREFIX} script guide contact lock not applied:`, { locked, targetCardId, result });
  }
  return ok;
};
const { handlePersonaAutoReplyPush, resolveScriptGuidePersonaConfig: resolvePersonaAutoReplyConfig } = usePersonaAutoReply({
  platform: 'Instagram',
  ctxName: '__chat365_instagram_ctx',
  guideTipTitleByConversation,
  getCurrentCardId: () => currentCardId.value,
  getCurrentConversationId: () => sessionChatIdFromUrl.value,
  getCurrentAppUserId: () => instagramUserIdFromWebview.value,
  onAutoReplyStart: ({ cardId, pendingKey }) => setInstagramScriptGuideContactLock(true, cardId, pendingKey),
  onAutoReplyEnd: ({ cardId, pendingKey }) => setInstagramScriptGuideContactLock(false, cardId, pendingKey)
});

const getLatestInstagramScriptGuideHistory = async (payload = {}, count = 10) => {
  const cardId = String(payload.cardId || currentCardId.value || '').trim();
  if (!cardId) return Array.isArray(payload.history) ? payload.history : [];
  const limit = Math.max(1, Math.min(20, Number(count) || 10));
  const code = `
    (() => {
      const ctx = window.__chat365_instagram_ctx;
      if (!ctx || typeof ctx.getLatestConversationMessageTexts !== 'function') return [];
      return ctx.getLatestConversationMessageTexts(${limit}, {
        filterPureEmoji: true,
        filterPureNumber: false
      });
    })();
  `;
  const result = await ipc.invoke('controller.window.sendToWebViewAndRunJS', { chatId: cardId, code });
  return Array.isArray(result?.data) && result.data.length ? result.data : (Array.isArray(payload.history) ? payload.history : []);
};

const instagramFollowUpScheduler = usePersonaFollowUpScheduler({
  platform: 'Instagram',
  handlePersonaAutoReplyPush,
  resolveScriptGuidePersonaConfig: resolvePersonaAutoReplyConfig,
  getCurrentCardId: () => currentCardId.value,
  getCurrentAppUserId: () => instagramUserIdFromWebview.value,
  getLatestHistory: getLatestInstagramScriptGuideHistory
});

const handleScriptGuideMainPush = async (_event, payload) => {
  if (String(payload?.platform || '').toLowerCase() !== 'instagram') return;
  console.log(LOG_PREFIX, 'script-guide-main-push:', payload);
  const nextPayload = { ...(payload || {}) };
  if (nextPayload?.action === 'persona-auto-reply-unread' || nextPayload?.action === 'persona-auto-reply-agent-message') {
    const latestHistory = await getLatestInstagramScriptGuideHistory(nextPayload, 10).catch((error) => {
      console.warn(`${LOG_PREFIX} refresh script guide history failed:`, error);
      return nextPayload.history;
    });
    if (Array.isArray(latestHistory) && latestHistory.length) nextPayload.history = latestHistory;
  }
  if (nextPayload?.action === 'persona-auto-reply-unread') {
    instagramFollowUpScheduler.handleCustomerMessage(nextPayload);
  } else if (nextPayload?.action === 'persona-auto-reply-agent-message') {
    instagramFollowUpScheduler.handleAgentMessage(nextPayload);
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
  const res = await ipc.invoke('controller.window.getSessions', { platform: 'Instagram', accountId });
  if (!res?.status || !Array.isArray(res?.data)) {
    return null;
  }
  return res.data.find((card) => String(card.active_status) === 'true') || null;
};

const handleWebUrlChanged = async (_event, payload) => {
  console.log(LOG_PREFIX, 'webview-url-changed:', payload?.sessionKey);
  if (payload?.platform != null && String(payload.platform).toLowerCase() !== 'instagram') return;
  const sessionKeyInfo = parseInstagramSessionKey(payload?.sessionKey);
  const cid = String(payload?.chatId || sessionKeyInfo.chatId || '').trim();
  sessionChatIdFromUrl.value = cid;
  sessionKeyFromWebview.value = String(payload?.sessionKey || '').trim();
  instagramUserIdFromWebview.value = String(payload?.userId || sessionKeyInfo.userId || '').trim();
};

const sendToActiveCard = async (channel, payload = {}, emptyTip = '请先在左侧选择一个 Instagram 会话') => {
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

const jsOnActiveCard = async (code, emptyTip = '请先在左侧选择一个 Instagram 会话') => {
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

const parseInstagramThreadIdFromUrl = (href) => {
  const s = String(href || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    const p = u.pathname || '';
    const m = p.match(/\/(?:messages\/(?:e2ee\/)?t\/|t\/)?(\d{8,})(?:\/|$)/i);
    if (m && m[1]) return String(m[1]).trim();
    const q = u.searchParams.get('conversation_id') || u.searchParams.get('cid') || u.searchParams.get('thread_id');
    if (q) return String(q).trim();
  } catch (_) {
    const m = s.match(/\/(?:messages\/(?:e2ee\/)?t\/|t\/)?(\d{8,})(?:\/|$)/i);
    if (m) return String(m[1]).trim();
  }
  return '';
};

const parseInstagramSessionKey = (sessionKey) => {
  const m = String(sessionKey || '').trim().match(/^instagram_([^_]+)_(\d{8,})$/i);
  return {
    userId: m?.[1] || '',
    chatId: m?.[2] || ''
  };
};

const syncThreadFromActiveWebviewForPersona = async () => {
  const jsRes = await jsOnActiveCard(`(() => {
    try {
      const ctx = window.__chat365_instagram_ctx || {};
      return {
        ok: true,
        href: String(window.location && window.location.href || ''),
        chatId: String(ctx.getContent_ChatId_CurrentChat?.() || ''),
        userId: String(ctx.getContent_UserId?.() || ''),
        sessionKey: String(ctx.buildInstagramTranslateSessionKey?.() || '')
      };
    } catch (e) {
      return { ok: false, href: '' };
    }
  })()`);
  if (!jsRes?.status) return;
  const d = jsRes.data;
  const href = d && typeof d === 'object' && d.href != null ? String(d.href) : '';
  const sessionKeyInfo = parseInstagramSessionKey(d?.sessionKey);
  const tid = String(d?.chatId || sessionKeyInfo.chatId || parseInstagramThreadIdFromUrl(href)).trim();
  const userId = String(d?.userId || sessionKeyInfo.userId || '').trim();
  if (tid) sessionChatIdFromUrl.value = tid;
  if (userId) instagramUserIdFromWebview.value = userId;
};

const handleOpenMessagesInbox = async () => {
  await openUrlByMerge(INSTAGRAM_HOME_URL);
};

const openUrlByMerge = async (url) => {
  return runOpenUrlByMerge({
    getActiveCard,
    ipc,
    platform: 'Instagram',
    url,
    emptyTip: '请先在左侧选择一个 Instagram 会话',
    failTip: '打开 Instagram 失败',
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
    ElMessage.warning('请先在左侧选择一个 Instagram 会话');
    return;
  }
  const cardId = active.card_id || active.cardId;
  try {
    const res = await ipc.invoke('controller.window.refreshSession', {
      cardId,
      platform: 'Instagram',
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
      delete window._state_instagram_;
      delete window.__chat365_instagram_ctx;
    } catch (_) {}
    return { status: true };
  })()`);
  if (!resetRes) return;
  if (!resetRes?.status) {
    await showSystemDialog('脚本刷新失败', `清理注入状态失败：${resetRes?.message || '未知错误'}`);
    return;
  }

  const injectResult = await sendToActiveCard('instagram-debug-reinject-scripts', {
    from: 'Instagram.vue',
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
      delete window._state_instagram_;
      delete window.__chat365_instagram_ctx;
    } catch (_) {}
    try {
      document.querySelectorAll('[data-chat365-trans-block="1"]').forEach((n) => n.remove());
      document.querySelectorAll('[data-chat365-translated]').forEach((n) => n.removeAttribute('data-chat365-translated'));
    } catch (_) {}
    try {
      const ids = ['__chat365_fy_setting__', '__chat365_instagram_normal_translate__', '__chat365_instagram_ai_polish_translate__'];
      ids.forEach((id) => document.getElementById(id)?.remove?.());
    } catch (_) {}
    return { status: true };
  })()`);
  if (!clearRes) return;
  if (!clearRes?.status) {
    await showSystemDialog('删除脚本失败', `执行失败：${clearRes?.message || '未知错误'}`);
    return;
  }
  await showSystemDialog('删除脚本完成', '已清理 Instagram 注入状态与已挂载 UI；已绑定的页面事件需刷新页面后才能完全释放。');
};

const INSTAGRAM_PAGE_HTML_CODE = 'document.documentElement.outerHTML';

const INSTAGRAM_CHAT_HTML_CODE = `(() => {
  const ctx = window.__chat365_instagram_ctx || window.__chat365_messenger_ctx || {};
  const main =
    (typeof ctx.getChatRoot === 'function' && ctx.getChatRoot()) ||
    document.querySelector('main') ||
    document.querySelector('[role="main"]') ||
    document.body;
  return { ok: !!main, html: main ? main.outerHTML : '', reason: main ? '' : 'no_main' };
})()`;

const INSTAGRAM_INPUT_HTML_CODE = `(() => {
  const ctx = window.__chat365_instagram_ctx || window.__chat365_messenger_ctx || {};
  const el =
    (typeof ctx.getComposerInput === 'function' && ctx.getComposerInput()) ||
    document.querySelector('[role="textbox"][contenteditable="true"]') ||
    document.querySelector('textarea') ||
    document.querySelector('input[type="text"]');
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
  await showSystemDialog(`${dialogTitleBase}（共 ${count} 个）`, formatDocForDialog(text, ''));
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
  await showSystemDialog(`${dialogTitleBase}（共 ${count} 个）`, formatDocForDialog(text, ''));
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
  const res = await jsOnActiveCard(INSTAGRAM_PAGE_HTML_CODE);
  if (!res) return;
  if (!res?.status) {
    await showSystemDialog('页面DOC', `执行失败：${res?.message || '未知错误'}`);
    return;
  }
  await showSystemDialog('页面DOC(HTML)', formatDocForDialog(res.data));
};

const test_chatDoc = async () => {
  const res = await jsOnActiveCard(INSTAGRAM_CHAT_HTML_CODE);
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
  await showSystemDialog('聊天DOC(HTML)', formatDocForDialog(html));
};

const test_inputDoc = async () => {
  const res = await jsOnActiveCard(INSTAGRAM_INPUT_HTML_CODE);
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
  await showSystemDialog('输入DOC(HTML)', formatDocForDialog(html));
};

const test_handleLocationMonitor = async () => {
  const injectResult = await sendToActiveCard('instagram-location-monitor', {
    from: 'Instagram.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('定位监听失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const test_handleBehaviorMonitor = async () => {
  const injectResult = await sendToActiveCard('instagram-behavior-monitor', {
    from: 'Instagram.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('行为监听失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const test_handleAutoHandle = async () => {
  const injectResult = await sendToActiveCard('instagram-auto-handle', {
    from: 'Instagram.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('自动处理失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const test_setUserNickname = async () => {
  const injectResult = await sendToActiveCard('instagram-set-user-nickname', {
    from: 'Instagram.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('设置用户昵称', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const test_openScriptDebug = async () => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ElMessage.warning('请先在左侧选择一个 Instagram 会话');
    return;
  }
  const cardId = String(activeCard.card_id || activeCard.cardId || '').trim();
  try {
    const res = await ipc.invoke('controller.sysDialogCtr.showDialogDebug', {
      title: '脚本调试 · Instagram',
      cardId,
      platform: 'Instagram',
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

const initInstagramSessionUiForActiveCard = async (targetCard) => {
  personaDrawerVisible.value = false;
  scriptGuideVisible.value = false;
  isVisibleForTranslateSetting.value = false;
  aiDrawerNavNonce.value += 1;
  drawerTranslateSettingTarget.value = 'send';
  sessionChatIdFromUrl.value = '';
  sessionKeyFromWebview.value = '';
  instagramUserIdFromWebview.value = '';
  const fromEmit = targetCard ? String(targetCard.card_id || targetCard.cardId || '').trim() : '';
  if (fromEmit) {
    currentCardId.value = fromEmit;
  } else {
    await syncActiveChatId();
  }
};

const handleActiveInstagramCardChange = async (card, _phase) => {
  const nextId = card ? String(card.card_id || card.cardId || '').trim() : '';
  const prevId = String(currentCardId.value || '').trim();
  if (nextId && prevId && nextId === prevId) {
    return;
  }
  await initInstagramSessionUiForActiveCard(card);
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
      await syncThreadFromActiveWebviewForPersona();
      isVisibleForTranslateSetting.value = false;
      scriptGuideVisible.value = false;
    }
    personaDrawerVisible.value = nextVisible;
  } else if (id === 'script-guide') {
    const nextVisible = !scriptGuideVisible.value;
    if (nextVisible) {
      await syncActiveChatId();
      await syncThreadFromActiveWebviewForPersona();
      personaDrawerVisible.value = false;
      isVisibleForTranslateSetting.value = false;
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
    platform: 'Instagram',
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
    if (p && p !== 'Instagram') return;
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
    const raw = String(data?.conversationId || data?.chatId || '').trim();
    // 主进程 chat-id-change 可能优先带 sessionKey；这里只接收纯数字会话 ID。
    if (!raw || !/^\d{8,}$/.test(raw)) return;
    const nextCardId = data?.cardId || currentCardId.value;
    currentCardId.value = String(nextCardId || '');
    sessionChatIdFromUrl.value = raw;
  });

  ipc.on('webview-url-changed', handleWebUrlChanged);
  ipc.on('script-guide-main-push', handleScriptGuideMainPush);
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
  ipc.removeListener('webview-url-changed', handleWebUrlChanged);
  ipc.removeListener('script-guide-main-push', handleScriptGuideMainPush);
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

