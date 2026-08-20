<template>
  <div class="chat-header">
    <div class="header-user">
      <span v-if="isGroupChatActive" class="title">{{ displayName }}</span>
      <span v-else class="title">正在与 {{ displayName }} 对话</span>
      <span v-if="showOffline" class="sub-title offline">已离线</span>
      <span v-else-if="showConnected" class="sub-title">已接线</span>
      <span v-else-if="showWaiting" class="sub-title wait">等待接线...</span>
    </div>
    <div class="header-ops">
      <div v-if="!isGroupChatActive" class="header-file">
        <div class="file-label">是否允许插件端发图片</div>
        <div class="file-switch">
          <el-switch
            :model-value="fileSwitch"
            :active-value="true"
            :inactive-value="false"
            class="ml-2"
            style="--el-switch-on-color: #13ce66; --el-switch-off-color: #ff4949"
            @update:model-value="$emit('update:fileSwitch', $event)"
            @change="$emit('file-switch-change', $event)"
          />
        </div>
        <div class="file-refresh">
          <el-button
            :icon="Refresh"
            size="small"
            class="custom-refresh-btn"
            circle
            @click="$emit('file-switch-refresh', activeSession)"
          />
        </div>
      </div>
      <el-button
        v-if="!isGroupChatActive && !activeSession.user2Id"
        type="primary"
        size="small"
        round
        @click="$emit('accept')"
      >
        接入会话
      </el-button>
      <el-button :icon="Refresh" size="small" circle @click="$emit('refresh-session', activeSession)" />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { Refresh } from '@element-plus/icons-vue';

const props = defineProps({
  activeSession: {
    type: Object,
    required: true,
  },
  fileSwitch: {
    type: Boolean,
    default: true,
  },
  isGroupChatActive: {
    type: Boolean,
    default: false,
  },
  visitorServiceStatus: {
    type: String,
    default: '',
  },
});

defineEmits([
  'update:fileSwitch',
  'file-switch-change',
  'file-switch-refresh',
  'accept',
  'refresh-session',
]);

const displayName = computed(() => props.activeSession.remark || props.activeSession.user1Id);
const showOffline = computed(() =>
  !props.isGroupChatActive &&
  (props.visitorServiceStatus === 'disconnected' || !props.activeSession.online)
);
const showConnected = computed(() => !props.isGroupChatActive && props.activeSession.user2Id);
const showWaiting = computed(() => !props.isGroupChatActive);
</script>

<style scoped>
.chat-header {
  height: 60px;
  padding: 0 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid #ebeef5;
  background: #fff;
}

.header-user {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.header-user .title {
  font-size: 16px;
  font-weight: 600;
  color: #303133;
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-user .sub-title {
  font-size: 12px;
  color: #67c23a;
  margin-top: 4px;
}

.header-user .sub-title.wait {
  color: #e6a23c;
}

.header-user .sub-title.offline {
  color: #f56c6c;
}

.header-ops {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.header-file {
  display: flex;
  align-items: center;
  gap: 8px;
}

.header-file .file-label {
  font-size: 13px;
  color: #606266;
}

.header-file .file-switch,
.header-file .file-refresh {
  display: flex;
  align-items: center;
}
</style>
