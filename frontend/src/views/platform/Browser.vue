<template>
  <div class="container" :class="{ 'is-placed-top': isPlacedTop }">
    <div class="left-div">
      <AsideCard
        ref="asideCardRef"
        title="Browser"
        @open-settings="handleOpenSettings"
        @layout-change="handleLayoutChange"
        @active-card-change="handleActiveCardChange"
      />
    </div>
    <div class="right-div">
      <div v-if="sessionSwitchLoading" class="session-switch-overlay">
        <div class="session-switch-overlay-text">加载中...</div>
      </div>
      <div ref="urlToolbarRef" class="url-toolbar"> 
        <el-input
          v-model="urlInput"
          placeholder="请输入网址，例如 https://example.com"
          clearable
          @keyup.enter="handleUrlConfirm"
        />
        <el-button type="primary" :loading="confirmLoading" @click="handleUrlConfirm">确认</el-button>
        <el-button :loading="refreshLoading" @click="handleUrlRefresh">刷新</el-button>
        <el-button  >调试</el-button>
      </div>

      <div class="main-row">
        <div class="content-area">
          <SessionSettings
            v-if="showSettings"
            :is-edit="isEditSettings"
            :card="currentSettingCard"
            platform="Browser"
            @confirm="handleSettingsConfirm"
            @cancel="handleSettingsCancel"
          />
          <el-empty v-else description="没有打开任何会话" />
        </div>
        <div class="ipc-test-rail" aria-label="IPC 调试">
          <el-button size="small" type="primary" @click="runTextEcho">主⇄前端<br/>文本</el-button>
          <el-button size="small" @click="runObjectEcho">主⇄前端<br/>对象</el-button>
          <el-button size="small" type="success" @click="loadSampleImage">主⇄前端<br/>图片</el-button>
          <el-button size="small" type="warning" @click="sendPushRequest">主→前端<br/>消息</el-button>
          <el-button size="small" @click="runBareEcho">裸IPCecho</el-button>
          <el-button size="small" @click="runBarePing">裸IPCping</el-button>

          <el-button size="small" @click="runBarePing">修改url</el-button>
          <el-button size="small" @click="runBarePing">注入alert</el-button>

          
        </div>
      </div>

    </div>
  </div>
</template>

<script setup>
import { onMounted, onUnmounted, ref, nextTick } from 'vue';
import { ElMessage } from 'element-plus';
import AsideCard from '@/views/platform/AsideCard.vue';
import SessionSettings from '@/views/components/SessionSettings.vue';
import { ipc } from '@/utils/ipcRenderer';

const asideCardRef = ref(null);
const showSettings = ref(false);
const isEditSettings = ref(false);
const currentSettingCard = ref(null);
const isPlacedTop = ref(false);
const urlInput = ref('');
const confirmLoading = ref(false);
const refreshLoading = ref(false);
const sessionSwitchLoading = ref(false);
const urlToolbarRef = ref(null);
/** 与 .url-toolbar 占位一致，测量前兜底 */
const URL_TOOLBAR_HEIGHT_FALLBACK = 52;
let urlToolbarResizeObserver = null;

const showSystemDialog = async (title, text) => {
  try {
    await ipc.invoke('controller.window.showCustomDialog', {
      title,
      message: text,
      showCancel: false,
      confirmText: '确定',
      width: 560,
      height: 0, // 高度自适应
    });
  } catch (_) {
    // 系统对话框异常时兜底到前端提示
    ElMessage.error('显示系统对话框失败');
  }
};

const formatSendRecv = (sent, received) =>
  `发送：\n${typeof sent === 'string' ? sent : JSON.stringify(sent, null, 2)}\n\n收到：\n${typeof received === 'string' ? received : JSON.stringify(received, null, 2)}`;

const runTextEcho = async () => {
  const payload = {
    type: 'text',
    text: 'hello from Browser.vue',
  };
  const res = await ipc.invoke('controller.demo.echo', payload);
  await showSystemDialog('文本测试', formatSendRecv(payload, res));
};

const runObjectEcho = async () => {
  const payload = {
    type: 'object',
    meta: { platform: 'Browser', from: 'frontend' },
    list: [1, 2, 3],
  };
  const res = await ipc.invoke('controller.demo.echo', payload);
  await showSystemDialog('对象测试', formatSendRecv(payload, res));
};

const loadSampleImage = async () => {
  const payload = {};
  const res = await ipc.invoke('controller.demo.getSampleImage', payload);
  const displayRecv = res?.data?.dataUrl
    ? { ...res, data: { ...res.data, dataUrl: '[base64 已省略]' } }
    : res;
  await showSystemDialog('图片测试', formatSendRecv(payload, displayRecv));
};

const sendPushRequest = async () => {
  const payload = {
    reason: 'manual-test',
    page: 'Browser.vue',
  };
  const res = await ipc.invoke('controller.demo.pushNotify', payload);
  await showSystemDialog('主进程推送', formatSendRecv(payload, res));
};

const onPushNotify = async (_event, payload) => {
  const message =
    '发送：\n（主进程主动推送，无前端请求体）\n\n收到：\n' +
    JSON.stringify(payload, null, 2);
  await showSystemDialog('主进程推送回调', message);
};

const runBareEcho = async () => {
  const payload = { msg: 'bare-ipc echo from Browser.vue' };
  const res = await ipc.invoke('bare-ipc.echo', payload);
  await showSystemDialog('裸 IPC echo', '【bare-ipc.echo】\n' + formatSendRecv(payload, res));
};

const lastBarePingPayload = ref(null);

const runBarePing = () => {
  const payload = { tick: Date.now(), from: 'Browser.vue' };
  lastBarePingPayload.value = payload;
  ipc.send('bare-ipc.ping', payload);
  showSystemDialog(
    '裸 IPC ping',
    '【bare-ipc.ping → bare-ipc.pong】\n发送：\n' +
      JSON.stringify(payload, null, 2) +
      '\n\n收到：（等待主进程推送…）'
  );
};

const onBarePong = async (_event, data) => {
  const sent = lastBarePingPayload.value;
  await showSystemDialog('裸 IPC pong', '【bare-ipc.ping → bare-ipc.pong】\n' + formatSendRecv(sent, data));
};

function syncTopOverlayFromToolbar() {
  const el = urlToolbarRef.value;
  const h = el ? Math.ceil(el.getBoundingClientRect().height) : URL_TOOLBAR_HEIGHT_FALLBACK;
  ipc.invoke('controller.window.setTopOverlayHeight', { height: h }).catch(() => {});
}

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

const normalizeUrl = (rawUrl) => {
  const value = String(rawUrl || '').trim();
  if (!value) return '';
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
};

const getActiveCard = async () => {
  const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
  const accountId = userInfo.accountId;
  const res = await ipc.invoke('controller.window.getSessions', { platform: 'Browser', accountId });
  if (!res?.status || !Array.isArray(res?.data)) {
    return null;
  }
  return res.data.find((card) => String(card.active_status) === 'true') || null;
};

const handleActiveCardChange = (card, _phase) => {
  const activeUrl = String(card?.platform_url || '').trim();
  urlInput.value = activeUrl && activeUrl !== 'about:blank' ? activeUrl : '';
  sessionSwitchLoading.value = false;
};

const openWithUrl = async (targetUrl) => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ElMessage.warning('请先在左侧选择一个浏览器会话');
    return false;
  }
  const normalizedUrl = normalizeUrl(targetUrl);
  if (!normalizedUrl) {
    ElMessage.warning('请输入有效 URL');
    return false;
  }

  const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
  const accountId = userInfo.accountId;
  const cardId = activeCard.card_id || activeCard.cardId;
  const result = await ipc.invoke('controller.window.openSessionWithUrl', {
    platform: 'Browser',
    cardId,
    accountId,
    url: normalizedUrl,
  });
  if (!result?.status) {
    ElMessage.error(result?.message || '打开浏览器失败');
    return false;
  }
  urlInput.value = normalizedUrl;
  ElMessage.success('浏览器会话已绑定并打开');
  return true;
};

const handleUrlConfirm = async () => {
  confirmLoading.value = true;
  try {
    await openWithUrl(urlInput.value);
  } finally {
    confirmLoading.value = false;
  }
};

const handleUrlRefresh = async () => {
  refreshLoading.value = true;
  sessionSwitchLoading.value = true;
  try {
    const activeCard = await getActiveCard();
    if (!activeCard) {
      ElMessage.warning('请先在左侧选择一个浏览器会话');
      return;
    }

    const cardId = activeCard.card_id || activeCard.cardId;
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    const accountId = userInfo.accountId;

    const refreshRes = await ipc.invoke('controller.window.refreshSession', {
      platform: 'Browser',
      cardId,
      accountId,
    });
    if (!refreshRes?.status) {
      ElMessage.error(refreshRes?.message || '刷新失败');
      return;
    }

    if (String(urlInput.value || '').trim()) {
      await openWithUrl(urlInput.value);
    } else {
      ElMessage.success('刷新成功');
    }
  } finally {
    refreshLoading.value = false;
    sessionSwitchLoading.value = false;
  }
};

onMounted(() => {
  nextTick(() => {
    syncTopOverlayFromToolbar();
    if (urlToolbarRef.value && typeof ResizeObserver !== 'undefined') {
      urlToolbarResizeObserver = new ResizeObserver(() => syncTopOverlayFromToolbar());
      urlToolbarResizeObserver.observe(urlToolbarRef.value);
    }
  });
  getActiveCard()
    .then((card) => {
      handleActiveCardChange(card);
    })
    .catch(() => {});
  ipc.on('test-push-notify', onPushNotify);
  ipc.on('bare-ipc.pong', onBarePong);
});

onUnmounted(() => {
  if (urlToolbarResizeObserver) {
    urlToolbarResizeObserver.disconnect();
    urlToolbarResizeObserver = null;
  }
  ipc.removeAllListeners('test-push-notify');
  ipc.removeAllListeners('bare-ipc.pong');
  ipc.invoke('controller.window.setTopOverlayHeight', { height: 0 }).catch(() => {});
});
</script>

<style scoped>
.container {
  display: flex;
  height: 100%;
}

.container.is-placed-top {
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
  align-items: stretch;
  justify-content: flex-start;
  overflow: hidden;
  position: relative;
}

.session-switch-overlay {
  position: absolute;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(245, 247, 250, 0.88);
  backdrop-filter: blur(1px);
  pointer-events: auto;
}

.session-switch-overlay-text {
  padding: 10px 16px;
  border-radius: 8px;
  
 
  color: #334155;
  font-size: 14px;
  font-weight: 500;
}

.right-div::-webkit-scrollbar {
  width: 0;
}

.url-toolbar {
  width: 100%;
  display: flex;
  gap: 4px;
  padding: 8px 12px;
  box-sizing: border-box;
  border-bottom: 1px solid #e5e7eb;
  background: #fff;
  z-index: 20;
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

.ipc-test-rail {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 10px 12px;
  border-left: 1px solid #e5e7eb;
  background: #fff;
  box-sizing: border-box;
  width: 75px;
  font-size: 8px;
}

.ipc-test-rail .el-button {
  width: 100%;
  margin: 0;
  font-size: 11px;
}
</style>
