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
const urlToolbarRef = ref(null);
/** 与 .url-toolbar 占位一致，测量前兜底 */
const URL_TOOLBAR_HEIGHT_FALLBACK = 52;
let urlToolbarResizeObserver = null;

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

const handleActiveCardChange = (card) => {
  const activeUrl = String(card?.platform_url || '').trim();
  urlInput.value = activeUrl && activeUrl !== 'about:blank' ? activeUrl : '';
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
});

onUnmounted(() => {
  if (urlToolbarResizeObserver) {
    urlToolbarResizeObserver.disconnect();
    urlToolbarResizeObserver = null;
  }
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

.content-area {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow-y: auto;
}
</style>
