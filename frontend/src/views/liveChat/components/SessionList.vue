<template>
  <div class="im-sidebar">
    <div class="sidebar-header">
      <el-input v-model="keyword" placeholder="搜索客户ID..." :prefix-icon="Search" size="large" clearable />
      <div class="filter-tabs">
        <el-radio-group v-model="statusFilter" size="mini">
          <el-radio-button label="all">全部</el-radio-button>
          <el-radio-button label="wait">待接入 ({{ waitCount }})</el-radio-button>
          <el-radio-button label="active">已接入</el-radio-button>
        </el-radio-group>
      </div>
    </div>

    <div class="im-session-list">
      <div
        v-for="item in filteredSessions"
        :key="item.id"
        class="session-item"
        :class="{ 'is-active': activeSession && activeSession.id === item.id }"
        @click="handleSelectSession(item)"
      >
        <el-badge :value="item.user2Unread" :hidden="!item.user2Unread || item.user2Unread <= 0" class="avatar-badge">
          <div class="avatar">{{ item.user1Id.substring(0, 1).toUpperCase() }}</div>
        </el-badge>
        <div class="session-info">
          <div class="info-top">
            <span class="pluginName" v-if="item.pluginName">{{ item.pluginName }}</span>
            <span class="nickname" :title="getSessionDisplayName(item)">{{ getSessionDisplayName(item) }}</span>
            <el-button type="text" class="remark-btn" @click.stop="handleEditRemark(item)">备注</el-button>
            <span class="time">{{ formatSessionTime(item) }}</span>
          </div>
          <div class="info-bottom">
            <span class="last-msg">
              <template v-if="item.lastMessageType == 1">[图片]</template>
              <template v-else-if="item.lastMessageType == 2">[文件]</template>
              <template v-else-if="item.lastMessageType == 3">[语音]</template>
              <template v-else-if="item.lastMessageType == 4">[视频]</template>
              <template v-else>{{ item.lastContent || '[新会话]' }}</template>
            </span>
            <div class="status-tag">
              <span v-if="!item.user2Id" class="dot-wait">待接入</span>
              <span v-else class="dot-active">服务中</span>
            </div>
          </div>
          <div class="address-info">
            <span class="label"> {{ getIpAddress(item, 'ipAddress') }} </span>
            <span class="label"> {{ getIpAddress(item, 'address') }} </span>
          </div>
        </div>
      </div>
      <div class="messages-empty" v-if="filteredSessions.length === 0">暂无会话记录</div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { Search } from '@element-plus/icons-vue';

const props = defineProps({
  sessions: {
    type: Array,
    default: () => []
  },
  activeSession: {
    type: Object,
    default: null
  }
});

const emit = defineEmits(['select-session', 'edit-remark']);

const keyword = ref('');
const statusFilter = ref('all');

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

const handleSelectSession = (item) => {
  emit('select-session', item);
};

const handleEditRemark = (item) => {
  emit('edit-remark', item);
};

const getSessionDisplayName = (session) => {
  if (!session) return '';
  return session.remark || session.user1Id;
};

const getIpAddress = (item, key) => {
  try {
    const pluginProfiles = JSON.parse(item.pluginProfiles);
    return pluginProfiles[key] || '';
  } catch (e) {
    return '';
  }
};

const formatSessionTime = (item) => {
  const t = item.lastTime || item.createTime || item.updateTime;
  if (!t) return '';
  const date = new Date(t.replace(/-/g, '/'));
  if (isNaN(date.getTime())) return t.substring(0, 5);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const timeStr = `${hours}:${minutes}`;
  if (date >= today) return timeStr;
  if (date >= yesterday) return `昨天 ${timeStr}`;
  return `${(date.getMonth() + 1).toString().padStart(2, '0')}/${date.getDate().toString().padStart(2, '0')}`;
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

.session-item .session-info {
  flex: 1;
  margin-left: 12px;
  min-width: 0;
}

.session-item .session-info .info-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
}

.session-item .session-info .info-top .nickname {
  font-weight: 600;
  color: #303133;
  font-size: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  text-align: left;
}

.session-item .session-info .info-top .remark-btn {
  padding: 0;
  font-size: 12px;
  line-height: 1;
}

.session-item .session-info .info-top .time {
  font-size: 11px;
  color: #c0c4cc;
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
  font-size: 12px;
  color: #909399;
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
</style>
