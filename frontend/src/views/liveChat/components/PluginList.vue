<template>
  <div v-if="!isPlacedTop" class="sidebar" :class="{ 'sidebar-shrink': openSidebar }">
    <div class="header">
      <div class="header-shrink">
        <span v-if="!openSidebar" class="header-title-text">TalkNow</span>
        <span v-else class="header-title-text header-title-text--short">Talk...</span>
        <span class="shrink" :class="{ 'is-active': openSidebar }" @click="handleShrink">
          <i class="iconfont icon-shrink"></i>
        </span>
      </div>

      <div class="header-actions" :class="{ 'is-shrunk': openSidebar }">
        <el-button
          :loading="loading"
          size="default"
          type="success"
          class="header-btn btn-new"
          :title="openSidebar ? '刷新' : ''"
          @click="handleRefresh"
        >
          <el-icon><Refresh /></el-icon>
          <span>刷新</span>
        </el-button>
      </div>
    </div>

    <div v-if="plugins.length > 0" class="conversation-list">
      <div
        v-for="item in plugins"
        :key="item.id"
        class="conversation-card"
        :class="{
          'selected-card': activePluginId === item.id,
          'is-shrunk': openSidebar,
        }"
        @click="handleSelectPlugin(item)"
      >
        <div class="card-avatar-area">
          <div class="avatar-wrapper">
            <el-avatar class="avatar" :size="42">
              <img class="avatar-img" :src="getPluginAvatar(item)" alt="" draggable="false" />
            </el-avatar>
            <span
              class="online-status"
              :class="{ 'online-status-online': isPluginOnline(item) }"
            ></span>
          </div>
          <div v-if="openSidebar" class="shrunk-label">
            {{ getPluginDisplayName(item) }}
          </div>
        </div>

        <div v-if="!openSidebar" class="card-content-area">
          <div class="card-title-row">
            <span class="title">{{ getPluginDisplayName(item) }}</span>
          </div>
          <div class="subtitle-phone">{{ getPluginPhone(item) }}</div>
          <div class="subtitle-desc">{{ getPluginPlatform(item) }}</div>
        </div>
      </div>
    </div>

    <div v-else class="plugin-empty">暂无插件</div>

    <div class="footer" :class="{ 'footer-shrink': openSidebar }">
      <div class="place-top-btn" :class="{ 'shrunk-btn': openSidebar }" @click="sessionPlacedTop">
        <i class="iconfont icon-top-bar" :class="{ 'shrunk-icon': openSidebar }"></i>
        <span v-if="!openSidebar">会话置于顶部</span>
      </div>
    </div>
  </div>

  <div v-else class="sidebar-top">
    <div class="top-main-actions">
      <el-button
        :loading="loading"
        size="default"
        type="success"
        class="top-main-btn btn-new"
        @click="handleRefresh"
      >
        <el-icon><Refresh /></el-icon>
        <span>刷新</span>
      </el-button>
    </div>

    <div v-if="plugins.length > 0" class="conversation-list-horizontal">
      <div
        v-for="item in plugins"
        :key="item.id"
        class="horizontal-card"
        :class="{ 'selected-card': activePluginId === item.id }"
        @click="handleSelectPlugin(item)"
      >
        <el-badge
          v-if="getPluginUnreadCount(item) > 0"
          :value="getPluginUnreadCount(item)"
          type="danger"
        >
          <div class="avatar-wrapper-horiz">
            <el-avatar class="avatar-row" :size="36">
              <img class="avatar-img" :src="getPluginAvatar(item)" alt="" draggable="false" />
            </el-avatar>
            <span
              class="online-status"
              :class="{ 'online-status-online': isPluginOnline(item) }"
            ></span>
          </div>
        </el-badge>
        <template v-else>
          <div class="avatar-wrapper-horiz">
            <el-avatar class="avatar-row" :size="36">
              <img class="avatar-img" :src="getPluginAvatar(item)" alt="" draggable="false" />
            </el-avatar>
            <span
              class="online-status"
              :class="{ 'online-status-online': isPluginOnline(item) }"
            ></span>
          </div>
        </template>
        <div class="shrunk-label">
          {{ getPluginDisplayName(item) }}
        </div>
      </div>
    </div>
    <div v-else class="plugin-empty plugin-empty--horizontal">暂无插件</div>

    <div class="top-stacked-actions">
      <div class="top-outline-btn" @click="placedLeft">
        <i class="iconfont icon-sidebar" style="margin-right: 2px; font-size: 14px;"></i>
        置于左侧
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { Refresh } from '@element-plus/icons-vue';
import defaultAvatar from '@/assets/svgs/defaultAvatar.svg';

const props = defineProps({
  plugins: {
    type: Array,
    default: () => [],
  },
  activePluginId: {
    type: [String, Number],
    default: null,
  },
  loading: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits(['refresh', 'select-plugin', 'layout-change']);

const openSidebar = ref(false);
const isPlacedTop = ref(false);

const handleShrink = () => {
  openSidebar.value = !openSidebar.value;
};

const handleRefresh = () => {
  emit('refresh');
};

const handleSelectPlugin = (item) => {
  emit('select-plugin', item);
};

const sessionPlacedTop = () => {
  isPlacedTop.value = true;
  emit('layout-change', true);
};

const placedLeft = () => {
  isPlacedTop.value = false;
  emit('layout-change', false);
};

const getPluginConfig = (item) => {
  if (!item?.configInfo) return {};
  try {
    return typeof item.configInfo === 'string' ? JSON.parse(item.configInfo) : item.configInfo;
  } catch (e) {
    return {};
  }
};

const getPluginDisplayName = (item) => item.configName || item.name || '插件';

const getPluginPhone = (item) => {
  const config = getPluginConfig(item);
  return item.phone || item.phoneNumber || item.mobile || item.account ||
    config.phone || config.phoneNumber || config.mobile || config.account || '--';
};

const getPluginPlatform = (item) => {
  const config = getPluginConfig(item);
  return item.platform || config.platform || 'TalkNow';
};

const getPluginAvatar = (item) => {
  const config = getPluginConfig(item);
  return config.merchantLogo || defaultAvatar;
};

const getPluginUnreadCount = (item) => Number(item?.unreadCount || 0);

const isPluginOnline = (item) => {
  const config = getPluginConfig(item);
  const value = item.onlineStatus ?? item.online_status ?? item.online ??
    config.onlineStatus ?? config.online_status ?? config.online;
  return value === true || value === 1 || value === '1' || value === 'true' || value === 'online';
};
</script>

<style scoped>
.sidebar {
  width: 265px;
  flex: 0 0 265px;
  padding: 15px 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: width 0.3s ease;
  position: relative;
  height: 100%;
  background-color: #ebf3f9;
  box-sizing: border-box;
  border-right: 1px solid #d5e2eb;
}

.sidebar-shrink {
  width: 100px;
  flex: 0 0 100px;
  padding: 15px 10px;
}

.header {
  margin-bottom: 12px;
  display: flex;
  flex-direction: column;
}

.header-shrink {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
  padding: 0 4px;
}

.header-title-text {
  font-size: 16px;
  color: #00b66f;
  font-weight: 500;
}

.header-title-text--short {
  font-size: 14px;
  margin-left: 5px;
}

.shrink {
  cursor: pointer;
  display: flex;
  align-items: center;
  color: #6a7178;
}

.shrink .iconfont {
  transition: transform 0.3s ease;
  font-size: 18px;
}

.shrink.is-active .iconfont {
  transform: rotate(180deg);
}

.header-actions {
  display: flex;
  gap: 10px;
  justify-content: space-between;
  margin-bottom: 10px;
}

.header-actions.is-shrunk {
  flex-direction: column !important;
  align-items: center !important;
  gap: 12px;
}

.header-btn {
  flex: 1;
  border-radius: 6px;
  font-size: 14px;
  height: 38px;
  border: none;
}

.btn-new {
  background-color: #25d366 !important;
  color: white;
  padding: 12px !important;
}

.btn-new:hover {
  background-color: #20b858 !important;
}

.header-actions.is-shrunk .header-btn {
  width: 100% !important;
  margin-left: 0 !important;
  margin-top: 0 !important;
  padding: 0;
  display: flex;
  justify-content: center;
}

.conversation-list {
  flex-grow: 1;
  overflow-y: auto;
  max-height: calc(100vh - 220px);
  padding: 4px;
  border-radius: 6px;
}

.conversation-list::-webkit-scrollbar {
  width: 4px;
}

.conversation-list::-webkit-scrollbar-thumb {
  background-color: #d1d9e2;
  border-radius: 4px;
}

.conversation-card {
  margin-bottom: 8px;
  border: 1px solid transparent;
  position: relative;
  cursor: pointer;
  user-select: none;
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  padding: 12px;
  transition: all 0.2s ease;
  background-color: transparent;
  border-bottom: 1px solid #d3d9df;
}

.conversation-card:hover {
  background-color: rgba(255, 255, 255, 0.4);
  border-radius: 12px;
}

.conversation-card.selected-card {
  background-color: #ffffff;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
  border: 1px solid transparent;
  border-radius: 12px;
}

.conversation-card.is-shrunk {
  flex-direction: column;
  align-items: center;
  padding: 12px 6px;
}

.card-avatar-area {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex-shrink: 0;
  border-radius: 8px;
}

.card-content-area {
  margin-left: 12px;
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-width: 0;
  align-items: baseline;
}

.avatar {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  position: relative;
  background-color: transparent;
}

.avatar-img {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
  user-select: none;
}

.avatar-wrapper {
  position: relative;
  display: inline-block;
  line-height: normal;
}

.online-status {
  position: absolute;
  bottom: 0;
  right: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background-color: #c0c4cc;
  border: 2px solid #fff;
  transition: background-color 0.3s ease;
}

.online-status-online {
  background-color: #25d366;
}

.shrunk-label {
  margin-top: 8px;
  font-size: 12px;
  color: #1a1b1d;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  width: 100%;
}

.selected-card .shrunk-label {
  color: #337bf6;
}

.card-title-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  width: 100%;
  margin-bottom: 2px;
}

.title {
  font-size: 15px;
  font-weight: 500;
  color: #26a3ff;
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.subtitle-phone {
  font-size: 13px;
  color: #afb1b4;
  margin-bottom: 2px;
}

.subtitle-desc {
  font-size: 12px;
  color: #6a7178;
}

.footer {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 100%;
  padding: 15px 0;
  display: flex;
  justify-content: center;
  align-items: center;
  background: transparent;
}

.place-top-btn {
  display: flex !important;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 1px solid #16c063;
  border-radius: 6px;
  cursor: pointer;
  padding: 8px 16px;
  font-size: 14px;
  color: #16c063;
  width: 80%;
  background-color: transparent;
  transition: all 0.2s;
}

.place-top-btn:hover {
  background-color: rgba(22, 192, 99, 0.05);
}

.place-top-btn.shrunk-btn {
  width: 46px;
  padding: 8px 0;
  justify-content: center;
  gap: 0;
}

.plugin-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #909399;
  font-size: 14px;
  padding-bottom: 60px;
}

.plugin-empty--horizontal {
  flex: 1;
  padding-bottom: 0;
}

/* 顶部横排形态 */
.sidebar-top {
  width: 100%;
  height: 85px;
  flex: 0 0 85px;
  background-color: #ebf3f9;
  border-bottom: 1px solid #eee;
  display: flex;
  align-items: center;
  padding: 0 16px;
  box-sizing: border-box;
  position: relative;
  z-index: 100;
}

.top-stacked-actions {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-right: 0;
}

.top-outline-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px 6px;
  border: 1px solid #e1e4e8;
  border-radius: 4px;
  font-size: 14px;
  color: #666;
  cursor: pointer;
  background: #fff;
  width: 76px;
}

.top-outline-btn:hover {
  background: #f9f9f9;
}

.top-main-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-right: 20px;
  flex-direction: column;
}

.top-main-btn {
  border-radius: 6px;
  height: 38px;
  min-width: 90px;
}

.conversation-list-horizontal {
  flex: 1;
  display: flex;
  gap: 12px;
  overflow-x: auto;
  align-items: center;
  height: 100%;
}

.conversation-list-horizontal::-webkit-scrollbar {
  height: 4px;
}

.conversation-list-horizontal::-webkit-scrollbar-thumb {
  background-color: #eaeaea;
}

.horizontal-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  cursor: pointer;
  padding: 2px;
  border-radius: 12px;
  border: 2px solid transparent;
  transition: all 0.2s;
  width: 85px;
  flex-shrink: 0;
}

.horizontal-card.selected-card {
  background-color: #ffffff;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
  border: 1px solid transparent;
  border-radius: 12px;
}

.avatar-wrapper-horiz {
  position: relative;
}

.avatar-row {
  background-color: transparent !important;
  user-select: none;
}

:deep(.horizontal-card .el-badge__content) {
  top: 5px;
  right: auto;
  left: 5px;
  transform: translateY(-50%) translateX(-50%);
  border: none;
}
</style>
