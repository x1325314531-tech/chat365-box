<template>
  <div class="container" :class="{ 'is-placed-top': isPlacedTop }">
    <div class="main-content" :class="{ 'is-placed-top': isPlacedTop }">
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
        </div>
      </div>
    </div>

    <div class="browser-sidebar" :style="{ order: 2 }">
      <button class="tool-item" type="button" title="Home" @click="handleHome">
        <span class="tool-icon">⌂</span>
        <span class="tool-label">Home</span>
      </button>

      <div class="nav-group" title="后退 / 前进">
        <div class="nav-combo">
          <button type="button" class="nav-btn" @click="handleGoBack">‹</button>
          <button type="button" class="nav-btn" @click="handleGoForward">›</button>
        </div>
        <span class="combo-label">导航</span>
      </div>

      <button class="tool-item" type="button" title="刷新" @click="handleReload">
        <span class="tool-icon">↻</span>
        <span class="tool-label">刷新</span>
      </button>

      <button class="tool-item translate" type="button" title="页面翻译" @click="handlePageTranslate"  style="display: none;">
        <span class="tool-icon">文</span>
        <span class="tool-label">页面翻译</span>
      </button>

      <button
        class="tool-item translate-settings"
        :class="{ active: translateSettingsVisible }"
        type="button"
        title="翻译设置"
        @click="toggleTranslateSettings"
      >
        <span class="tool-icon translate-settings-icon">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 2l2.4 7.2L22 12l-7.6 2.4L12 22l-2.4-7.2L2 12l7.6-2.4L12 2z" />
          </svg>
        </span>
        <span class="tool-label translate-settings-label">翻译</span>
      </button>

      <button
        class="tool-item records"
        :class="{ active: recordsDrawerVisible }"
        type="button"
        title="翻译记录"
        @click="toggleRecordsDrawer"
      >
        <span class="tool-icon">≡</span>
        <span class="tool-label">记录</span>
      </button>
    </div>

    <div
      v-if="translateSettingsVisible"
      class="translate-settings-drawer"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <div class="records-header">
        <div>
          <div class="records-title">翻译设置</div>
          <div class="records-subtitle">Browser 全局</div>
        </div>
        <button class="close-btn" type="button" @click="translateSettingsVisible = false">×</button>
      </div>
      <div class="translate-settings-drawer-body">
        <TranslationConfigBrowserPanel />
      </div>
    </div>

    <div
      v-if="recordsDrawerVisible"
      class="records-drawer"
      :style="{ order: isMaximized ? 1 : 3 }"
    >
      <div class="records-header">
        <div>
          <div class="records-title">翻译记录</div>
          <div class="records-subtitle">{{ currentCardId || 'Browser' }}</div>
        </div>
        <button class="close-btn" type="button" @click="recordsDrawerVisible = false">×</button>
      </div>

      <div class="records-actions">
        <el-button size="small" :loading="recordsLoading" @click="loadRecords">刷新</el-button>
        <el-button size="small" type="danger" plain @click="clearRecords">清空</el-button>
      </div>

      <div v-if="recordsLoading" class="records-empty">加载中...</div>
      <div v-else-if="!records.length" class="records-empty">暂无翻译记录</div>
      <div v-else class="records-list">
        <div v-for="item in records" :key="item.id" class="record-item">
          <div class="record-meta">
            <span>{{ formatRecordType(item.source_type) }}</span>
            <span>{{ formatTime(item.created_at) }}</span>
          </div>
          <div class="record-source">{{ item.source_text }}</div>
          <div class="record-translated">{{ item.translated_text }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import AsideCard from '@/views/platform/AsideCard.vue';
import SessionSettings from '@/views/components/SessionSettings.vue';
import TranslationConfigBrowserPanel from '@/views/settings/components/TranslationConfigBrowserPanel.vue';
import { ipc } from '@/utils/ipcRenderer';

const asideCardRef = ref(null);
const showSettings = ref(false);
const isEditSettings = ref(false);
const currentSettingCard = ref(null);
const isPlacedTop = ref(false);
const isMaximized = ref(false);
const sessionSwitchLoading = ref(false);
const recordsDrawerVisible = ref(false);
const translateSettingsVisible = ref(false);
const recordsLoading = ref(false);
const records = ref([]);
const currentCardId = ref('');
const RIGHT_SIDEBAR_WIDTH = 70;
const DRAWER_WIDTH = 330;

const navState = reactive({
  canGoBack: false,
  canGoForward: false,
  url: '',
});

const accountId = computed(() => {
  try {
    return JSON.parse(localStorage.getItem('userInfo') || '{}')?.accountId || '';
  } catch (_) {
    return '';
  }
});

function syncRightOverlayWidth() {
  const drawerOpen = recordsDrawerVisible.value || translateSettingsVisible.value;
  const width = drawerOpen ? RIGHT_SIDEBAR_WIDTH + DRAWER_WIDTH : RIGHT_SIDEBAR_WIDTH;
  ipc.invoke('controller.window.setRightOverlayWidth', { width }).catch(() => {});
}

const normalizeUrl = (rawUrl) => {
  const value = String(rawUrl || '').trim();
  if (!value) return '';
  if (/^(https?:\/\/|file:\/\/|about:blank)/i.test(value)) return value;
  return `https://${value}`;
};

const getActiveCard = async () => {
  const res = await ipc.invoke('controller.window.getSessions', {
    platform: 'Browser',
    accountId: accountId.value,
  });
  if (!res?.status || !Array.isArray(res?.data)) return null;
  return res.data.find((card) => String(card.active_status) === 'true') || null;
};

const updateNavigationState = async () => {
  if (!currentCardId.value) return;
  const res = await ipc.invoke('controller.browserCtr.navigationState', {
    cardId: currentCardId.value,
  });
  if (!res?.success) return;
  navState.canGoBack = !!res.data?.canGoBack;
  navState.canGoForward = !!res.data?.canGoForward;
  navState.url = String(res.data?.url || '');
};

const handleLayoutChange = (val) => {
  isPlacedTop.value = val;
};

const handleOpenSettings = (data) => {
  if (data) {
    isEditSettings.value = data.isEdit;
    currentSettingCard.value = data.card || null;
    showSettings.value = true;
    asideCardRef.value?.hideWindow?.();
  } else {
    showSettings.value = false;
    asideCardRef.value?.setActiveStatus?.();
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
  asideCardRef.value?.setActiveStatus?.();
};

const handleActiveCardChange = (card) => {
  const cardId = String(card?.card_id || card?.cardId || '').trim();
  currentCardId.value = cardId;
  navState.canGoBack = false;
  navState.canGoForward = false;
  sessionSwitchLoading.value = false;
  if (recordsDrawerVisible.value) loadRecords();
  setTimeout(updateNavigationState, 450);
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
  const cardId = activeCard.card_id || activeCard.cardId;
  const result = await ipc.invoke('controller.window.openSessionWithUrl', {
    platform: 'Browser',
    cardId,
    accountId: accountId.value,
    url: normalizedUrl,
  });
  if (!result?.status) {
    ElMessage.error(result?.message || '打开浏览器失败');
    return false;
  }
  currentCardId.value = String(cardId);
  ElMessage.success('已打开默认首页');
  setTimeout(updateNavigationState, 600);
  return true;
};

const jsOnActiveCard = async (code, options = {}) => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    if (!options.silent) ElMessage.warning(options.emptyTip || '请先在左侧选择一个浏览器会话');
    return null;
  }
  const cardId = activeCard.card_id || activeCard.cardId;
  currentCardId.value = String(cardId);
  try {
    const ret = await ipc.invoke('controller.window.sendToWebViewAndRunJS', {
      cardId: String(cardId),
      code,
    });
    if (!ret?.status) return ret;
    if (ret.data && typeof ret.data === 'object' && Object.prototype.hasOwnProperty.call(ret.data, 'status')) {
      return ret.data;
    }
    return { status: true, data: ret.data };
  } catch (error) {
    return { status: false, message: error?.message || String(error) };
  }
};

const handleHome = async () => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ElMessage.warning('请先选择一个浏览器会话');
    return;
  }
  const homeUrl = String(activeCard.platform_url || '').trim();
  if (!homeUrl || homeUrl === 'about:blank') {
    ElMessage.warning('请先在会话设置中配置默认网址');
    return;
  }
  await openWithUrl(homeUrl);
};

const handleGoBack = async () => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ipc.invoke('controller.window.showDialogTip', { text: '请先在左侧选择一个浏览器会话', time: 2000 }).catch(() => {});
    return;
  }
  const cardId = String(activeCard.card_id || activeCard.cardId || '').trim();
  const res = await ipc.invoke('controller.browserCtr.goBack', { cardId });
  if (!res?.success) {
    ipc.invoke('controller.window.showDialogTip', { text: res?.msg || '无法后退', time: 2000 }).catch(() => {});
  }
  setTimeout(updateNavigationState, 450);
};

const handleGoForward = async () => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ipc.invoke('controller.window.showDialogTip', { text: '请先在左侧选择一个浏览器会话', time: 2000 }).catch(() => {});
    return;
  }
  const cardId = String(activeCard.card_id || activeCard.cardId || '').trim();
  const res = await ipc.invoke('controller.browserCtr.goForward', { cardId });
  if (!res?.success) {
    ipc.invoke('controller.window.showDialogTip', { text: res?.msg || '无法前进', time: 2000 }).catch(() => {});
  }
  setTimeout(updateNavigationState, 450);
};

const handleReload = async () => {
  const res = await jsOnActiveCard(`(() => {
    try {
      window.location.reload();
      return { status: true };
    } catch (e) {
      return { status: false, message: e?.message || String(e) };
    }
  })()`);
  if (!res?.status) {
    ElMessage.warning(res?.message || '刷新失败');
  } else {
    ElMessage.success('已触发页面刷新');
  }
};

const handlePageTranslate = async () => {
  const activeCard = await getActiveCard();
  if (!activeCard) {
    ElMessage.warning('请先在左侧选择一个浏览器会话');
    return;
  }
  const cardId = activeCard.card_id || activeCard.cardId;
  const res = await ipc.invoke('controller.window.sendToWv', {
    chatId: String(cardId),
    channel: 'browser-page-translate',
    args: [{}],
  });
  if (!res?.status) {
    ElMessage.error(res?.message || '页面翻译脚本未就绪');
  } else {
    ElMessage.success('已开始页面翻译');
  }
};

const loadRecords = async () => {
  recordsLoading.value = true;
  try {
    const res = await ipc.invoke('controller.browserCtr.listRecords', {
      cardId: currentCardId.value,
      limit: 100,
    });
    records.value = Array.isArray(res?.data) ? res.data : [];
  } finally {
    recordsLoading.value = false;
  }
};

const toggleRecordsDrawer = async () => {
  const nextVisible = !recordsDrawerVisible.value;
  if (nextVisible) translateSettingsVisible.value = false;
  recordsDrawerVisible.value = nextVisible;
  if (recordsDrawerVisible.value) await loadRecords();
};

const toggleTranslateSettings = () => {
  const nextVisible = !translateSettingsVisible.value;
  if (nextVisible) recordsDrawerVisible.value = false;
  translateSettingsVisible.value = nextVisible;
};

const clearRecords = async () => {
  if (!currentCardId.value) return;
  try {
    await ElMessageBox.confirm('确定清空当前会话的翻译记录吗？', '提示', {
      type: 'warning',
    });
  } catch (_) {
    return;
  }
  const res = await ipc.invoke('controller.browserCtr.clearRecords', {
    cardId: currentCardId.value,
  });
  if (res?.success) {
    ElMessage.success('已清空');
    await loadRecords();
  }
};

const formatRecordType = (type) => {
  const map = {
    page: '页面',
    image: '图片',
    selection: '选中',
    hover: '悬停',
    input: '输入',
    text: '文本',
  };
  return map[type] || '翻译';
};

const formatTime = (value) => {
  const time = Number(value || 0);
  if (!time) return '';
  return new Date(time).toLocaleString();
};

const handleWebUrlChanged = (_event, payload = {}) => {
  if (payload?.platform && String(payload.platform).toLowerCase() !== 'browser') return;
  if (payload?.url) navState.url = String(payload.url);
  updateNavigationState();
};

const handleWindowMaximizeChange = (_event, payload) => {
  isMaximized.value = !!(payload?.isMaximized ?? payload);
};

watch([recordsDrawerVisible, translateSettingsVisible], syncRightOverlayWidth);

onMounted(() => {
  nextTick(syncRightOverlayWidth);
  getActiveCard().then(handleActiveCardChange).catch(() => {});
  ipc.on('webview-url-changed', handleWebUrlChanged);
  ipc.on('window-maximize-change', handleWindowMaximizeChange);
});

onBeforeUnmount(() => {
  ipc.removeAllListeners('webview-url-changed');
  ipc.removeAllListeners('window-maximize-change');
  ipc.invoke('controller.window.setRightOverlayWidth', { width: 0 }).catch(() => {});
});
</script>

<style scoped>
.container {
  display: flex;
  height: 100%;
  width: 100%;
  min-width: 0;
  background: #f5f7fa;
}

.container.is-placed-top {
  /* 保持横向布局，仅 main-content 内部改为上下结构，避免右侧工具栏错位 */
  flex-direction: row;
}

.main-content {
  display: flex;
  min-width: 0;
  flex: 1;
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
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  height: 100%;
  flex-direction: column;
  overflow: hidden;
  background: #f5f7fa;
}

.main-row,
.content-area {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
}

.content-area {
  align-items: center;
  justify-content: center;
  overflow: auto;
}

.session-switch-overlay {
  position: absolute;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(245, 247, 250, 0.88);
  pointer-events: auto;
}

.session-switch-overlay-text {
  padding: 10px 16px;
  border-radius: 8px;
  color: #334155;
  font-size: 14px;
  font-weight: 500;
}

.browser-sidebar {
  width: 70px;
  flex: 0 0 70px;
  height: 100%;
  padding: 14px 0;
  box-sizing: border-box;
  border-left: 1px solid #eee;
  background: #f8f9fa;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  user-select: none;
}

.tool-item {
  width: 100%;
  border: 0;
  background: transparent;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  color: #606266;
  cursor: pointer;
}

.tool-icon {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: #f0f2f5;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #303133;
  font-size: 20px;
  font-weight: 700;
  transition: all 0.2s ease;
}

.tool-label,
.combo-label {
  color: #606266;
  font-size: 12px;
  line-height: 1;
  text-align: center;
}

.tool-item:hover .tool-icon,
.tool-item.active .tool-icon {
  transform: translateY(-1px);
  background: #5b6ef5;
  color: #fff;
  box-shadow: 0 6px 15px rgba(91, 110, 245, 0.28);
}

.tool-item:active .tool-icon {
  transform: translateY(0) scale(0.96);
  box-shadow: 0 3px 10px rgba(91, 110, 245, 0.22);
}

.translate .tool-icon {
  background: #28c05d;
  color: #fff;
}

.translate-settings .tool-icon {
  background: #28c05d;
  color: #fff;
  box-shadow: 0 4px 10px rgba(40, 192, 93, 0.2);
}

.translate-settings:hover .tool-icon,
.translate-settings.active .tool-icon {
  transform: translateY(-1px);
  box-shadow: 0 6px 15px rgba(40, 192, 93, 0.3);
}

.translate-settings-label,
.translate-settings.active .tool-label {
  color: #28c05d;
  font-weight: 500;
}

.translate-settings-icon {
  display: flex;
  align-items: center;
  justify-content: center;
}

.records .tool-icon {
  background: #409eff;
  color: #fff;
}

.nav-group {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.nav-combo {
  width: 48px;
  height: 40px;
  display: flex;
  overflow: hidden;
  border-radius: 20px;
  border: 0;
  background: #f0f2f5;
  transition: all 0.2s ease;
}

.nav-group:hover .nav-combo {
  transform: translateY(-1px);
  box-shadow: 0 6px 15px rgba(91, 110, 245, 0.28);
}

.nav-combo .nav-btn {
  flex: 1;
  border: 0;
  background: transparent;
  color: #303133;
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
  transition: all 0.2s ease;
}

.nav-combo .nav-btn:first-child {
  border-right: 1px solid rgba(0, 0, 0, 0.06);
}

.nav-combo .nav-btn:hover {
  background: #5b6ef5;
  color: #fff;
}

.nav-combo .nav-btn:active {
  background: #4a5dd4;
  transform: scale(0.96);
}

.nav-group:hover .nav-combo .nav-btn:first-child {
  border-right-color: rgba(255, 255, 255, 0.2);
}

.nav-group:active .nav-combo {
  transform: translateY(0) scale(0.96);
  box-shadow: 0 3px 10px rgba(91, 110, 245, 0.22);
}

.records-drawer,
.translate-settings-drawer {
  width: 330px;
  flex: 0 0 330px;
  height: 100%;
  overflow: hidden;
  border-left: 1px solid #e5e7eb;
  background: #fff;
  display: flex;
  flex-direction: column;
}

.translate-settings-drawer-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.translate-settings-drawer-body :deep(.browser-translate-global) {
  max-width: none;
  height: 100%;
  padding: 12px 14px;
}

.records-header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 16px;
  border-bottom: 1px solid #eef0f3;
}

.records-title {
  font-size: 16px;
  font-weight: 700;
  color: #1f2937;
}

.records-subtitle {
  margin-top: 4px;
  color: #8a9099;
  font-size: 12px;
}

.close-btn {
  border: 0;
  background: transparent;
  color: #909399;
  font-size: 24px;
  cursor: pointer;
}

.records-actions {
  display: flex;
  gap: 8px;
  padding: 10px 16px;
  border-bottom: 1px solid #f0f2f5;
}

.records-list {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 12px;
}

.record-item {
  padding: 10px;
  margin-bottom: 10px;
  border: 1px solid #eef0f3;
  border-radius: 10px;
  background: #fafafa;
}

.record-meta {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
  color: #909399;
  font-size: 12px;
}

.record-source {
  color: #606266;
  font-size: 12px;
  line-height: 1.45;
  word-break: break-word;
}

.record-translated {
  margin-top: 8px;
  color: #1f2937;
  font-size: 13px;
  line-height: 1.5;
  font-weight: 600;
  word-break: break-word;
}

.records-empty {
  padding: 24px 16px;
  color: #909399;
  text-align: center;
  font-size: 13px;
}
</style>
