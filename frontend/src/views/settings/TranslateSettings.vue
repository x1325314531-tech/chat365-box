<template>
  <div class="settings-page">
    <!-- 顶部标题 -->
    <div class="settings-header">
      <span class="header-title">{{ $t('settings.title') }}</span>
    </div>

    <div class="settings-content">
      <!-- 左侧导航菜单 -->
      <div class="settings-sidebar">
        <div
          v-for="item in sidebarMenus" 
          :key="item.id"
          class="sidebar-item"
          :class="{ active: activeMenu === item.id }"
          @click="activeMenu = item.id"
        >
          <img :src="item.icon" class="sidebar-icon" />
          <span>{{ item.title }}</span>
        </div>
      </div>

      <!-- 右侧内容 -->
      <div class="settings-main">
        <translateSettingNew
          v-if="activeMenu === 'translateNew'"
          :platformId="$t('whatsapp.title')"
        />
        <PlatformSettings v-else-if="activeMenu === 'platform'" />
        <PerformanceMonitor v-else-if="activeMenu === 'performance'" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import translateSettingNew from './components/translateSettingNew.vue'
import PlatformSettings from './components/PlatformSettings.vue'
import PerformanceMonitor from './components/PerformanceMonitor.vue'
import { useRoute } from 'vue-router'
import { ipc } from '@/utils/ipcRenderer'
import translateIcon from '@/assets/home/translate.png'
import setIcon from '@/assets/svgs/set.svg'
import toolIcon from '@/assets/svgs/tool.svg'

const { t } = useI18n()
const route = useRoute()

// 左侧导航菜单
const sidebarMenus = ref([
  { id: 'translateNew', title: t('settings.translateSettings'), icon: translateIcon },
  { id: 'platform', title: t('quickItems.platform'), icon: setIcon },
  { id: 'performance', title: t('quickItems.performance'), icon: toolIcon },
])
const activeMenu = ref(route.query.activeMenu || 'translateNew')

// 兼容旧的 translate 菜单 ID，确保侧边栏选中和内容显示一致
if (activeMenu.value === 'translate') {
  activeMenu.value = 'translateNew'
}

onMounted(async () => {
  // 确保进入设置页面时，隐藏所有可能遮挡的活跃视图
  await ipc.invoke('controller.window.hideWindow', { ignoreUserIntent: true })
})
</script>

<style scoped>
.settings-page {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #f5f7fa;
}

.settings-header {
  padding: 6px 24px;
  background: #fff;
  border-bottom: 1px solid #e8e8e8;
  text-align: left;
}

.header-title {
  font-size: 18px;
  font-weight: 600;
  color: #262626;
}

.settings-content {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.settings-sidebar {
  width: 160px;
  background: #fff;
  border-right: 1px solid #e8e8e8;
  padding: 16px 0;
}

.sidebar-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 20px;
  cursor: pointer;
  color: #595959;
  font-size: 14px;
  transition: all 0.2s;
}

.sidebar-item:hover {
  background: #f5f5f5;
}

.sidebar-item.active {
  background: #e6f7e6;
  color: #52c41a;
  border-left: 3px solid #52c41a;
}

.sidebar-icon {
  width: 20px;
  height: 20px;
  flex-shrink: 0;
}

.settings-main {
  flex: 1;
  overflow-y: auto;
  padding: 0;
}
</style>
