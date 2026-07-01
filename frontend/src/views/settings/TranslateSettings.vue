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

        <div v-else-if="activeMenu === 'platform'" class="platform-settings-panel">
          <div class="platform-settings-header">
            <div class="platform-settings-header-info">
              <h2 class="platform-settings-title">{{ t('quickItems.platform') }}</h2>
              <p class="platform-settings-desc">自定义左侧栏显示的平台，可拖拽更换平台顺序</p>
            </div>
            <el-button
              size="small"
              plain
              :disabled="isDefaultPlatformSettings"
              @click="resetPlatformSettings"
            >
              恢复默认排序
            </el-button>
          </div>

          <transition-group
            name="platform-sort"
            tag="div"
            class="platform-settings-grid"
          >
            <div
              v-for="item in renderedPlatformSettings"
              :key="item.id"
              :data-platform-id="item.id"
              class="platform-card"
              :class="{
                'drag-placeholder': draggingPlatformId === item.id,
                'drag-target': previewTargetId === item.id && draggingPlatformId !== item.id
              }"
              @mousedown.left="handlePlatformPointerDown($event, item.id)"
            >
              <div class="platform-card-left">
                <img :src="item.icon" class="platform-card-icon" />
                <span class="platform-card-name">{{ item.name }}</span>
              </div>
              <el-switch v-model="item.visible" @change="handlePlatformVisibleChange" />
            </div>
          </transition-group>

          <div
            v-if="draggingPreviewItem"
            class="platform-card platform-card-ghost"
            :style="dragGhostStyle"
          >
            <div class="platform-card-left">
              <img :src="draggingPreviewItem.icon" class="platform-card-icon" />
              <span class="platform-card-name">{{ draggingPreviewItem.name }}</span>
            </div>
            <el-switch :model-value="draggingPreviewItem.visible" disabled />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import translateSettingNew from './components/translateSettingNew.vue'
import { useRoute } from 'vue-router'
import { ipc } from '@/utils/ipcRenderer'
import translateIcon from '@/assets/home/translate.png'
import setIcon from '@/assets/svgs/set.svg'
import browserIcon from '@/assets/svgs/platform.svg'
import talkNowIcon from '@/assets/svgs/talknow.svg'
import whatsappIcon from '@/assets/svgs/whatsapp.svg'
import telegramIcon from '@/assets/svgs/telegram.svg'
import facebookIcon from '@/assets/svgs/facebook.svg'
import xIcon from '@/assets/svgs/x.svg'
import tiktokIcon from '@/assets/svgs/tiktok.svg'
import messengerIcon from '@/assets/svgs/messenger.svg'
import instagramIcon from '@/assets/svgs/instagram.svg'
import zaloIcon from '@/assets/svgs/zalo.svg'
import lineIcon from '@/assets/svgs/line.svg'
import {
  defaultPlatformMenuSettings,
  loadPlatformMenuSettings,
  savePlatformMenuSettings,
  subscribePlatformMenuSettingsChange,
} from '@/utils/platformMenuSettings'

const { t } = useI18n()
const route = useRoute()
const platformIconMap = {
  liveChat: talkNowIcon,
  whatsApp: whatsappIcon,
  telegram: telegramIcon,
  faceBook: facebookIcon,
  x: xIcon,
  tikTok: tiktokIcon,
  messenger: messengerIcon,
  instagram: instagramIcon,
  zalo: zaloIcon,
  line: lineIcon,
  browser: browserIcon,
}

// 左侧导航菜单
const sidebarMenus = ref([
  { id: 'translateNew', title: t('settings.translateSettings'), icon: translateIcon },
  { id: 'platform', title: t('quickItems.platform'), icon: setIcon },
])
const activeMenu = ref(route.query.activeMenu || 'translateNew')
const platformSettings = ref([])
const draggingPlatformId = ref('')
const dragSourceIndex = ref(-1)
const previewTargetId = ref('')
const dragPointerOffset = ref({ x: 0, y: 0 })
const dragGhostRect = ref({ x: 0, y: 0, width: 0, height: 0 })
let latestPointerPosition = null
let dragMoveRafId = 0
let unsubscribePlatformMenuSettings = null
const isDefaultPlatformSettings = computed(() => {
  const currentSettings = platformSettings.value.map(({ icon, ...item }) => item)
  return JSON.stringify(currentSettings) === JSON.stringify(defaultPlatformMenuSettings)
})
const draggingPreviewItem = computed(() => {
  return platformSettings.value.find(item => item.id === draggingPlatformId.value) || null
})
const dragGhostStyle = computed(() => ({
  width: `${dragGhostRect.value.width}px`,
  height: `${dragGhostRect.value.height}px`,
  transform: `translate3d(${dragGhostRect.value.x}px, ${dragGhostRect.value.y}px, 0) scale(1.05)`,
}))
const renderedPlatformSettings = computed(() => {
  if (!draggingPlatformId.value || !previewTargetId.value || dragSourceIndex.value === -1) {
    return platformSettings.value
  }

  const draggedItem = platformSettings.value.find(item => item.id === draggingPlatformId.value)
  const targetIndex = platformSettings.value.findIndex(item => item.id === previewTargetId.value)
  if (!draggedItem || targetIndex === -1) {
    return platformSettings.value
  }

  const nextSettings = [...platformSettings.value]
  nextSettings.splice(dragSourceIndex.value, 1)
  const insertIndex = targetIndex
  nextSettings.splice(insertIndex, 0, draggedItem)
  return nextSettings
})

// 兼容旧的 translate 菜单 ID，确保侧边栏选中和内容显示一致
if (activeMenu.value === 'translate') {
  activeMenu.value = 'translateNew'
}

const buildPlatformSettings = (settings = loadPlatformMenuSettings()) => {
  return settings.map(item => ({
    ...item,
    icon: platformIconMap[item.id] || browserIcon,
  }))
}

const refreshPlatformSettings = (settings = loadPlatformMenuSettings()) => {
  platformSettings.value = buildPlatformSettings(settings)
}

const persistPlatformSettings = () => {
  const settings = platformSettings.value.map(({ icon, ...item }) => item)
  const savedSettings = savePlatformMenuSettings(settings)
  refreshPlatformSettings(savedSettings)
}

const resetPlatformSettings = () => {
  const savedSettings = savePlatformMenuSettings(defaultPlatformMenuSettings)
  refreshPlatformSettings(savedSettings)
}

const handlePlatformVisibleChange = () => {
  persistPlatformSettings()
}

const syncPreviewTargetByPointer = (clientX, clientY) => {
  if (!draggingPlatformId.value) {
    return
  }

  const targetElement = document.elementFromPoint(clientX, clientY)?.closest?.('[data-platform-id]')
  const targetId = targetElement?.dataset?.platformId
  if (!targetId || targetId === draggingPlatformId.value || previewTargetId.value === targetId) {
    return
  }

  previewTargetId.value = targetId
}

const flushPlatformPointerMove = () => {
  dragMoveRafId = 0
  if (!draggingPlatformId.value || !latestPointerPosition) {
    return
  }

  const { clientX, clientY } = latestPointerPosition
  dragGhostRect.value = {
    ...dragGhostRect.value,
    x: clientX - dragPointerOffset.value.x,
    y: clientY - dragPointerOffset.value.y,
  }
  syncPreviewTargetByPointer(clientX, clientY)
}

const handlePlatformPointerMove = event => {
  if (!draggingPlatformId.value) {
    return
  }

  latestPointerPosition = {
    clientX: event.clientX,
    clientY: event.clientY,
  }
  if (dragMoveRafId) {
    return
  }
  dragMoveRafId = window.requestAnimationFrame(flushPlatformPointerMove)
}

const stopPlatformDragging = (shouldPersist = true) => {
  if (draggingPlatformId.value && previewTargetId.value) {
    platformSettings.value = renderedPlatformSettings.value
    if (shouldPersist) {
      persistPlatformSettings()
    }
  }

  draggingPlatformId.value = ''
  dragSourceIndex.value = -1
  previewTargetId.value = ''
  dragPointerOffset.value = { x: 0, y: 0 }
  dragGhostRect.value = { x: 0, y: 0, width: 0, height: 0 }
  latestPointerPosition = null
  if (dragMoveRafId) {
    window.cancelAnimationFrame(dragMoveRafId)
    dragMoveRafId = 0
  }
  document.body.style.userSelect = ''
  window.removeEventListener('mousemove', handlePlatformPointerMove)
  window.removeEventListener('mouseup', handlePlatformPointerUp)
}

const handlePlatformPointerUp = () => {
  stopPlatformDragging(true)
}

const handlePlatformPointerDown = (event, id) => {
  if (event.target.closest('.el-switch')) {
    return
  }

  const cardElement = event.currentTarget
  const rect = cardElement.getBoundingClientRect()
  event.preventDefault()

  draggingPlatformId.value = id
  dragSourceIndex.value = platformSettings.value.findIndex(item => item.id === id)
  previewTargetId.value = id
  dragPointerOffset.value = {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  }
  dragGhostRect.value = {
    x: rect.left,
    y: rect.top,
    width: rect.width,
    height: rect.height,
  }

  document.body.style.userSelect = 'none'
  latestPointerPosition = {
    clientX: event.clientX,
    clientY: event.clientY,
  }
  window.addEventListener('mousemove', handlePlatformPointerMove, { passive: true })
  window.addEventListener('mouseup', handlePlatformPointerUp)
}

onMounted(async () => {
  refreshPlatformSettings()
  unsubscribePlatformMenuSettings = subscribePlatformMenuSettingsChange(settings => {
    refreshPlatformSettings(settings)
  })
  // 确保进入设置页面时，隐藏所有可能遮挡的活跃视图
  await ipc.invoke('controller.window.hideWindow', { ignoreUserIntent: true })
})

onUnmounted(() => {
  stopPlatformDragging(false)
  if (unsubscribePlatformMenuSettings) unsubscribePlatformMenuSettings()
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

.platform-settings-panel {
  min-height: 100%;
  padding: 24px;
  background: #f5f7fa;
}

.platform-settings-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}

.platform-settings-header-info {
  flex: 1;
  text-align: left;
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
}

.platform-settings-title {
  margin: 0;
  font-size: 20px;
  color: #333;
}

.platform-settings-desc {
  margin: 0 0 0 8px;
  font-size: 13px;
  color: #909399;
}

.platform-settings-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 12px;
}

.platform-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px;
  background: #fff;
  border: 1px solid #e8e8e8;
  border-radius: 10px;
  cursor: move;
  transition: all 0.2s ease;
}

.platform-card:hover {
  border-color: #b7eb8f;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.05);
}

.platform-card.drag-placeholder {
  visibility: hidden;
}

.platform-card.drag-target {
  border-color: #95de64;
  background: #fcfff5;
}

.platform-card-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.platform-card-icon {
  width: 28px;
  height: 28px;
  flex-shrink: 0;
}

.platform-card-name {
  color: #595959;
  font-size: 15px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.platform-sort-move {
  transition: transform 0.16s ease-out;
}

.platform-card-ghost {
  position: fixed;
  left: 0;
  top: 0;
  z-index: 1000;
  opacity: 0.96;
  border-color: #7ad85c;
  box-shadow: 0 4px 10px rgba(34, 197, 94, 0.08);
  pointer-events: none;
  cursor: grabbing;
  will-change: transform;
  transform-origin: top left;
}

.translate-tabs {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 0; /* 移除全局 padding，改为内部精确控制 */
  min-height: 0;
  background-color: #fff;
  border-radius: 8px;
}

.translate-tabs :deep(.el-tabs__header) {
  margin: 0 0 10px;
  padding: 0 22px; /* 单独为 header 设置内边距 */
}

.translate-tabs :deep(.el-tabs__item.is-active) {
  color: #22C55E;
}

.translate-tabs :deep(.el-tabs__item:hover) {
  color: #22C55E;
}

.translate-tabs :deep(.el-tabs__active-bar) {
  background-color: #22C55E;
}

.translate-tabs :deep(.el-tabs__content) {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden; /* 改为 hidden，内部自滚动 */
  min-height: 0; /* 关键，允许内部容器溢出并滚动 */
  padding-bottom: 0;
}

.translate-tabs :deep(.el-tab-pane) {
  flex: 1;
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

</style>
