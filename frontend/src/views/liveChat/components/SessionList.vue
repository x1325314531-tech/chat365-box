<template>
  <div class="im-sidebar">
    <div class="sidebar-header">
      <el-input v-model="keyword" placeholder="搜索客户ID..." :prefix-icon="Search" size="large" clearable />
      <div class="filter-tabs">
        <el-radio-group v-model="statusFilter" size="large">
          <el-radio-button label="all">全部</el-radio-button>
          <el-radio-button label="wait">待接入 ({{ waitCount }})</el-radio-button>
          <el-radio-button label="active">已接入</el-radio-button>
        </el-radio-group>
      </div>
    </div>

    <div
      ref="sessionListRef"
      class="im-session-list"
      v-loading="loading"
      element-loading-text="加载中..."
      @scroll="handleListScroll"
    >
      <div
        v-if="filteredSessions.length > 0"
        class="session-virtual-spacer"
        :style="{ height: totalListHeight + 'px' }"
      >
        <div
          class="session-virtual-list"
          :style="{ transform: `translateY(${virtualOffsetY}px)` }"
        >
          <div
            v-for="item in visibleSessions"
            :key="item.id"
            class="session-item"
            :class="{ 'is-active': getSessionMeta(item).active }"
            @click="handleSelectSession(item)"
          >
            <el-badge
              :value="getSessionMeta(item).unreadCount"
              :hidden="getSessionMeta(item).unreadCount <= 0"
              :max="99"
              class="avatar-badge"
              type="danger"
            >
              <div class="avatar">{{ getSessionMeta(item).avatarLabel }}</div>
            </el-badge>
          
            <div class="session-info">
              <div class="info-top">
                <div class="session-title">
                  <span class="pluginName" v-if="item.pluginName" :title="item.pluginName">{{ item.pluginName }}</span>
                  <span class="nickname" :title="getSessionMeta(item).displayName">{{ getSessionMeta(item).displayName }}</span>
                </div>
                <div class="session-actions">
                  <el-button
                    link
                    class="remark-btn"
                    :icon="EditPen"
                    title="编辑备注"
                    aria-label="编辑备注"
                    @click.stop="handleEditRemark(item)"
                  />
                  <span class="time">{{ getSessionMeta(item).timeText }}</span>
                </div>
              </div>
              <div class="info-bottom">
                <span v-if="getSessionMeta(item).failed" class="session-failed-indicator" title="消息发送失败">!</span>
                <span class="last-msg">
                  <template v-if="item.lastMessageType == 1">[图片]</template>
                  <template v-else-if="item.lastMessageType == 2">[语音]</template>
                  <template v-else-if="item.lastMessageType == 4">[视频]</template>
                  <template v-else-if="item.lastMessageType == 6">[文件</template>
                  <template v-else>{{ item.lastContent || '[新会话]' }}</template>
                </span>
                <div class="status-tag">
                  <span v-if="!item.user2Id" class="dot-wait">待接入</span>
                  <span v-else-if="item.online === false" class="dot-offline">已离线</span>
                  <span v-else class="dot-active">服务中</span>
                </div>
              </div>
              <div class="address-info">
                <span class="label"> {{ getSessionMeta(item).ipAddress }} </span>
                <span class="label"> {{ getSessionMeta(item).address }} </span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="messages-empty" v-if="filteredSessions.length === 0">暂无会话记录</div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, nextTick, onBeforeUnmount, onMounted, watch } from 'vue';
import { EditPen, Search } from '@element-plus/icons-vue';
import { formatChatTime } from '@/utils/formatTime.js';
const props = defineProps({
  sessions: {
    type: Array,
    default: () => []
  },
  activeSession: {
    type: Object,
    default: null
  },
  loading: {
    type: Boolean,
    default: false
  },
  failedSessionIds: {
    type: [Array, Object],
    default: () => []
  }
});

const emit = defineEmits(['select-session', 'edit-remark']);

const keyword = ref('');
const statusFilter = ref('all');
const sessionListRef = ref(null);
const scrollTop = ref(0);
const viewportHeight = ref(0);
const SESSION_ITEM_HEIGHT = 96;
const VIRTUAL_OVERSCAN = 6;
let resizeObserver = null;

const filteredSessions = computed(() => {
  return props.sessions.filter(s => {
    const matchKey = String(s.user1Id || '').toLowerCase().includes(keyword.value.toLowerCase());
    if (statusFilter.value === 'wait') return matchKey && !s.user2Id;
    if (statusFilter.value === 'active') return matchKey && s.user2Id;
    return matchKey;
  });
});

const waitCount = computed(() => {
  return props.sessions.filter(s => !s.user2Id).length;
});

const totalListHeight = computed(() => filteredSessions.value.length * SESSION_ITEM_HEIGHT);

const visibleRange = computed(() => {
  const total = filteredSessions.value.length;
  if (!total) return { start: 0, end: 0 };
  const start = Math.max(0, Math.floor(scrollTop.value / SESSION_ITEM_HEIGHT) - VIRTUAL_OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight.value / SESSION_ITEM_HEIGHT) + VIRTUAL_OVERSCAN * 2;
  const end = Math.min(total, start + visibleCount);
  return { start, end };
});

const visibleSessions = computed(() => {
  const { start, end } = visibleRange.value;
  return filteredSessions.value.slice(start, end);
});

const virtualOffsetY = computed(() => visibleRange.value.start * SESSION_ITEM_HEIGHT);

const parsePluginProfiles = (value) => {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch (e) {
    return {};
  }
};

const sessionMetaMap = computed(() => {
  const activeId = normalizeSessionId(props.activeSession);
  const map = new Map();
  visibleSessions.value.forEach((session) => {
    const profiles = parsePluginProfiles(session?.pluginProfiles);
    const displayName = session?.remark || session?.user1Id || '';
    map.set(session, {
      active: activeId && normalizeSessionId(session) === activeId,
      unreadCount: Number(session?.user2Unread || 0),
      avatarLabel: String(session?.user1Id || '').substring(0, 1).toUpperCase(),
      displayName,
      timeText: formatSessionTime(session),
      failed: hasSessionFailed(session),
      ipAddress: profiles.ipAddress || '',
      address: profiles.address || ''
    });
  });
  return map;
});

const getSessionMeta = (session) => sessionMetaMap.value.get(session) || {
  active: false,
  unreadCount: 0,
  avatarLabel: '',
  displayName: '',
  timeText: '',
  failed: false,
  ipAddress: '',
  address: ''
};

const updateViewportHeight = () => {
  viewportHeight.value = sessionListRef.value?.clientHeight || 0;
};

const handleListScroll = (event) => {
  scrollTop.value = event.target?.scrollTop || 0;
};

const resetVirtualScroll = () => {
  nextTick(() => {
    if (sessionListRef.value) sessionListRef.value.scrollTop = 0;
    scrollTop.value = 0;
    updateViewportHeight();
  });
};

watch([keyword, statusFilter], resetVirtualScroll);

watch(() => filteredSessions.value.length, () => {
  nextTick(() => {
    updateViewportHeight();
    const maxScrollTop = Math.max(0, totalListHeight.value - viewportHeight.value);
    if (scrollTop.value > maxScrollTop) {
      scrollTop.value = maxScrollTop;
      if (sessionListRef.value) sessionListRef.value.scrollTop = maxScrollTop;
    }
  });
});

onMounted(() => {
  updateViewportHeight();
  if (typeof ResizeObserver !== 'undefined' && sessionListRef.value) {
    resizeObserver = new ResizeObserver(updateViewportHeight);
    resizeObserver.observe(sessionListRef.value);
  }
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
});

const handleSelectSession = (item) => {
  emit('select-session', item);
};

const handleEditRemark = (item) => {
  emit('edit-remark', item);
};

const normalizeSessionId = (session) => session?.id == null ? '' : String(session.id);

const hasSessionFailed = (session) => {
  const sessionId = normalizeSessionId(session);
  if (!sessionId) return false;
  const failedIds = props.failedSessionIds;
  if (failedIds && typeof failedIds.has === 'function') return failedIds.has(sessionId);
  if (Array.isArray(failedIds)) return failedIds.map(String).includes(sessionId);
  return false;
};

const formatSessionTime = (item) => {
  const t = item.lastTime || item.createTime || item.updateTime;
  return formatChatTime(t, false);
};
</script>

<style scoped>
.im-sidebar {
  width: 300px;
  background: #ffffff;
  border-right: 1px solid #ebeef5;
  display: flex;
  flex-direction: column;
}

.sidebar-header {
  padding: 16px;
  border-bottom: 1px solid #f0f2f5;
}

.sidebar-header .filter-tabs {
  margin-top: 12px;
}

.sidebar-header .filter-tabs :deep(.el-radio-group) {
  display: flex;
  width: 100%;
}

.sidebar-header .filter-tabs :deep(.el-radio-group) .el-radio-button {
  flex: 1;
}

.sidebar-header .filter-tabs :deep(.el-radio-group) .el-radio-button .el-radio-button__inner {
  width: 100%;
}

.im-session-list {
  flex: 1;
  overflow-y: auto;
  position: relative;
}

.session-virtual-spacer {
  position: relative;
  width: 100%;
}

.session-virtual-list {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  will-change: transform;
}

.messages-empty { 
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  color: #909399;
  font-size: 14px;
}

.session-item {
  display: flex;
  height: 96px;
  box-sizing: border-box;
  padding: 14px;
  cursor: pointer;
  transition: background 0.2s;
  border-bottom: 1px solid #fafafa;
}

.session-item:hover {
  background: #f9fbff;
}

.session-item.is-active {
  background: #edf5ff;
}

.session-item .avatar {
  width: 44px;
  height: 44px;
  border-radius: 8px;
  background: linear-gradient(135deg, #409eff, #66b1ff);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: bold;
  font-size: 18px;
}

.session-failed-indicator {
  align-self: center;
  flex-shrink: 0;
  width: 14px;
  height: 14px;
  margin-left: -2px;
  margin-right: 4px;
  border-radius: 50%;
  background: #ff4d4f;
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  line-height: 14px;
  text-align: center;
  box-shadow: 0 0 0 2px #fff;
}

:deep(.avatar-badge .el-badge__content) {
  top: 0;
  right: 0;
  border: 2px solid #fff;
  transform: translate(45%, -35%);
}

.session-item .session-info {
  flex: 1;
  margin-left: 12px;
  min-width: 0;
}

.session-item .session-info .info-top {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.session-item .session-info .info-top .session-title {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
}

.session-item .session-info .pluginName { 
  flex: 0 1 auto;
  max-width: 72px;
  min-width: 0;
  box-sizing: border-box;
  padding: 1px 5px;
  border-radius: 4px;
  background: #eef5ff;
  font-weight: 600;
  color: #337ecc;
  font-size: 11px;
  line-height: 16px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.session-item .session-info .info-top .nickname {
  flex: 1 1 56px;
  min-width: 56px;
  font-weight: 600;
  color: #303133;
  font-size: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}

.session-item .session-info .info-top .session-actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
}

.session-item .session-info .info-top .remark-btn {
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
  min-width: 22px;
  padding: 0;
  color: #909399;
  opacity: 0;
  transition: opacity 0.16s ease, color 0.16s ease, background-color 0.16s ease;
}

.session-item:hover .session-info .info-top .remark-btn,
.session-item.is-active .session-info .info-top .remark-btn,
.session-item .session-info .info-top .remark-btn:focus-visible {
  opacity: 1;
}

.session-item .session-info .info-top .remark-btn:hover {
  color: #409eff;
  background: #ecf5ff;
}

.session-item .session-info .info-top .time {
  flex: 0 0 auto;
  font-size: 11px;
  color: #c0c4cc;
  white-space: nowrap;
}

.session-item .session-info .info-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 4px;
}

.address-info { 
  display: flex;
  flex-direction: column;
  align-items: baseline;
}

.address-info .label { 
  font-size: 11px;
  color: #909399;
  text-align: left;
}

.session-item .session-info .info-bottom .last-msg {
  font-size: 12px;
  color: #909399;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  margin-right: 8px;
  text-align: left;
}

.session-item .session-info .info-bottom .status-tag {
  font-size: 10px;
}

.session-item .session-info .info-bottom .status-tag .dot-wait {
  color: #f56c6c;
  background: #fef0f0;
  padding: 1px 4px;
  border-radius: 4px;
}

.session-item .session-info .info-bottom .status-tag .dot-active {
  color: #67c23a;
  background: #f0f9eb;
  padding: 1px 4px;
  border-radius: 4px;
}

.session-item .session-info .info-bottom .status-tag .dot-offline {
  color: #f56c6c;
  background: #fef0f0;
  padding: 1px 4px;
  border-radius: 4px;
}
</style>
