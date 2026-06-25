<template>
  <div class="translation-layout">
    <!-- 顶部的通用 Header (跨越右边两栏) -->
    <div class="translation-header-full">
      <span>{{ $t('settings.translateConfig') }}</span>
      <p>{{ $t('settings.configDescription', { type: !props.conversationId ? $t('settings.global') : $t('settings.independent') }) }}</p>
    </div>
    
    <div class="translation-body">
      <!-- 平台列表 -->
      <div v-if="!isDrawer" class="platform-list">
        <div class="platform-scroll">
          <div 
            v-for="p in platforms" 
            :key="p.id"
            class="platform-item"
            :class="{ active: currentPlatform === p.id }"
            @click="currentPlatform = p.id"
          >
            <img class="platform-icon" :src="getIcon(p.id)" :alt="p.name" />
            <span class="platform-name">{{ p.name }}</span>
          </div>
        </div>
      </div>

      <!-- 右侧表单内容区，剥离成了独立的组件 -->
      <div class="config-form-area">
        <!-- 使用 v-show 保证每个平台都有独立的 DOM 和状态，互相完全不干扰，切走也不会丢失未保存的内容 -->
        <template v-for="p in platforms" :key="p.id">
          <TranslationConfigBrowserPanel
            v-if="usesBrowserPanel(p.id)"
            v-show="currentPlatform === p.id"
            class="translation-platform-embed"
          />
          <TranslationConfigPlatformPanel
            v-else-if="usesPlatformV2Panel(p.id)"
            v-show="currentPlatform === p.id"
            :platform-id="p.id"
            class="translation-platform-embed"
          />
          <TranslationConfigForm
            v-else
            v-show="currentPlatform === p.id"
            :platform-id="p.id"
            :chat-id="chatId"
            :conversationId="conversationId"
          />
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { ipc } from '@/utils/ipcRenderer'
import TranslationConfigForm from './TranslationConfigForm.vue'
import TranslationConfigPlatformPanel from './TranslationConfigPlatformPanel.vue'
import TranslationConfigBrowserPanel from './TranslationConfigBrowserPanel.vue'
// 当前选中的平台，默认选中第一个平台
const currentPlatform = ref('whatsapp')
// 支持的平台列表，去除了“全局配置”选项，从后端动态获取
const platforms = ref([
  { id: 'whatsapp', name: 'WhatsaApp' },
  { id: 'facebook', name: 'Facebook' },
  { id: 'x', name: 'X' },
  { id: 'tiktok', name: 'TikTok' },
  { id: 'messenger', name: 'Messenger' },
  {id:'instagram',name:'Instagram'},
  { id: 'line', name: 'LINE' },
  { id: 'zalo', name: 'Zalo' },
  { id: 'telegram', name: 'Telegram' },
  { id: 'talknow', name: 'TalkNow' },
  { id: 'browser', name: 'Browser' },
])
/** 使用 translateConfigV3_{platform} 面板的平台（TranslationConfigPlatformPanel） */
const PLATFORM_V2_PANEL_IDS = ['whatsapp', 'facebook', 'x', 'talknow', 'tiktok', 'messenger', 'instagram', 'line', 'zalo', 'telegram']
const usesPlatformV2Panel = (platformId) => PLATFORM_V2_PANEL_IDS.includes(platformId)
const usesBrowserPanel = (platformId) => platformId === 'browser'


const props = defineProps({
  chatId: {
    type: String,
    default: ''
  },
  conversationId: {
    type: String,
    default: ''
  },
  isDrawer: {
    type: Boolean,
    default: false
  }
})

// 自动化资源扫描 (参考 AppSidebar.vue)
const assets = import.meta.glob('@/assets/svgs/*.svg', { eager: true, import: 'default' });
const getIcon = (name) => {
  const iconName = name === 'browser' ? 'platform' : name;
  const path = `/src/assets/svgs/${iconName}.svg`;
  return assets[path] || assets['/src/assets/svgs/whatsapp.svg'];
};

onMounted(async () => {
  // try {
  //   const res = await ipc.invoke('controller/browser/getPlatformList')
  //   if (res.status && res.data && res.data.length > 0) {
  //     platforms.value = res.data
  //     currentPlatform.value = res.data[0].id
  //   }
  // } catch (error) {
  //   console.error('获取平台列表失败:', error)
  // }
})
</script>

<style scoped>
.translation-layout {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  background-color: #fff;
}

/* 贯穿右侧两栏的顶部 Header */
.translation-header-full {
  padding: 6px 12px;
  border-bottom: 1px solid #ebeef5;
  background-color: #fff;
  z-index: 10;
  display: flex;
  align-items: baseline;
}
.translation-header-full h2 {
  margin: 0 0 8px 0;
  font-size: 20px;
  color: #333;
}
.translation-header-full p {
  margin: 0;
  font-size: 13px;
  color: #909399;
  margin-left: 8px;
}

.translation-body {
  display: flex;
  flex: 1;
  overflow: hidden;
}

/* 平台列表 */
.platform-list {
  width: 180px;
  border-right: 1px solid #ebeef5;
  display: flex;
  flex-direction: column;
  background-color: #ffffff;
}

.platform-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 10px 0;
}
  
.platform-item {
  padding: 12px 20px;
  display: flex;
  align-items: center;
  cursor: pointer;
  font-size: 14px;
  color: #606266;
  border-left: 3px solid transparent;
  transition: all 0.2s;
}

.platform-item:hover {
  background-color: #f0f2f5;
}

.platform-item.active {
  color: #10a37f;
      background-color: #e6f7e6;
    color: #52c41a;
    border-left: 3px solid #52c41a;
  font-weight: 500;
}

.platform-icon {
  width: 24px;
  height: 24px;
  margin-right: 10px;
  object-fit: contain;
}

/* 右侧配置表单区域 */
.config-form-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  background-color: #fff;
  overflow: hidden;
}

.translation-platform-embed {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 15px 30px;
  box-sizing: border-box;
}
</style>
