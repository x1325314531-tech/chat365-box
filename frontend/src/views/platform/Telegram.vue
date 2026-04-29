<template>
  <div class="container" :class="{ 'is-placed-top': isPlacedTop }">
    <div class="left-div">
      <AsideCard 
        ref="asideCardRef"
        title="Telegram"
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
            platform="Telegram"
            @confirm="handleSettingsConfirm"
            @cancel="handleSettingsCancel"
          />
          <el-empty v-else description="没有打开任何会话" />
        </div>
        <div class="ipc-test-rail" aria-label="Telegram 功能面板"  style="display: none;">
          <el-button size="small" type="primary" @click="handleLocationMonitor">定位监听</el-button>
          <el-button size="small" @click="handleBehaviorMonitor">账号信息</el-button>
          <el-button size="small" type="success" @click="handleAutoHandle">发送消息</el-button>
        </div>
      </div>
    </div>
  </div>
</template>
<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { ElMessage } from 'element-plus';
import AsideCard from "@/views/platform/AsideCard.vue";
import SessionSettings from "@/views/components/SessionSettings.vue";
import { ipc } from '@/utils/ipcRenderer';

const asideCardRef = ref(null);
const showSettings = ref(false);
const isEditSettings = ref(false);
const currentSettingCard = ref(null);
const isPlacedTop = ref(false);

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

const formatGeoMessage = (geo) => {
  const data = geo?.data || {};
  return [
    `状态：${geo?.status ? '成功' : '失败'}`,
    `IP：${data.ip || '-'}`,
    `国家/地区：${data.country || '-'}`,
    `城市：${data.city || '-'}`,
    `经纬度：${data.latitude || '-'}, ${data.longitude || '-'}`,
    `时区：${data.timezone || '-'}`,
    `语言：${data.languages || '-'}`,
    `来源：${data.url || '-'}`,
  ].join('\n');
};

const getActiveCard = async () => {
  const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
  const accountId = userInfo.accountId;
  const res = await ipc.invoke('controller.window.getSessions', { platform: 'Telegram', accountId });
  if (!res?.status || !Array.isArray(res?.data)) {
    return null;
  }
  return res.data.find((card) => String(card.active_status) === 'true') || null;
};

const sendToActiveCard = async (channel, payload = {}, emptyTip = '请先在左侧选择一个 Telegram 会话') => {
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
  const injectResult = await sendToActiveCard('telegram-location-monitor', {
    from: 'Telegram.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('定位监听失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const handleBehaviorMonitor = async () => {
  const injectResult = await sendToActiveCard('telegram-behavior-monitor', {
    from: 'Telegram.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('行为监听失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
  }
};

const handleAutoHandle = async () => {
  const injectResult = await sendToActiveCard('telegram-auto-handle', {
    from: 'Telegram.vue',
    triggeredAt: Date.now(),
  });
  if (!injectResult) return;
  if (!injectResult?.status) {
    await showSystemDialog('自动处理失败', `事件发送失败：${injectResult?.message || '未知错误'}`);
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
  const args = {cardId:card.cardId,title:card.title,online:card.online,platform:'Telegram',activeStatus:true}
  //初始化机器码
  ipc.invoke(ipcApiRoute.addSession, args).then(res => {
    // console.log('收到数据�?,res)
  })
}

onMounted(() => {
  ipc.invoke('controller.window.setRightOverlayWidth', { width: 70 }).catch(() => {});
});

onBeforeUnmount(() => {
  ipc.invoke('controller.window.setRightOverlayWidth', { width: 70 }).catch(() => {});
});

</script>
<style scoped>
.container {
  display: flex; /* 使用 flex 布局 */
  height: 100%; /* 高度占满视口 */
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
  flex-grow: 1; /* 占据剩余空间 */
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
