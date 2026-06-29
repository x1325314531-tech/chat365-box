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

      <!-- 右侧内容�?-->
      <div class="settings-main">
        <!-- <el-tabs v-model="activeTab" v-if="activeMenu === 'translate'" class="translate-tabs" >
         <el-tab-pane :label="$t('settings.generalTranslation') " name="translate">
                <TranslateConfig  />
         </el-tab-pane>
         <el-tab-pane :label="$t('settings.aiTranslation')" name="aiTranslation">
         <AiTranslationParent />
         </el-tab-pane>
        </el-tabs> -->
        <!-- 翻译配置 -->
        <!-- <TranslateConfig v-if="activeMenu === 'translate'" /> -->
        
        <!-- AI润色设置 -->
        <!-- <AiReplyConfig v-if="activeMenu === 'aiReply'" /> -->
        <!--AI翻译设置-->
        <!-- <AiTraslateConfig v-if="activeMenu=== 'aiTranslation'" /> -->
   
         <translateSettingNew :platformId="$t('whatsapp.title')"  />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
// 导入组件
import TranslateConfig from './components/TranslateConfig.vue'
import AiReplyConfig from './components/AiReplyConfig.vue'
import AiTraslateConfig from './components/AiTraslateConfig.vue'
import AiTranslationParent from './components/AiTranslationParent.vue'
import translateSettingNew from './components/translateSettingNew.vue'
import { useRoute } from 'vue-router'
import { ipc } from '@/utils/ipcRenderer'
// 导入图标
import translateIcon from '@/assets/home/translate.png'
import aiReplyIcon from '@/assets/home/ai-reply.png'
import aiTranslationIcon from '@/assets/home/ai-translate.svg'

const { t } = useI18n()
const route = useRoute()
const activeTab = ref('translateNew')
// 左侧导航菜单
const sidebarMenus = ref([
  // { id: 'translate', title: t('settings.translateSettings'), icon: translateIcon },
 { id: 'translateNew', title: t('settings.translateSettings'), icon: translateIcon },
  // { id: 'aiReply', title: t('settings.aiReplySettings'), icon: aiReplyIcon },
  // {id:'aiTranslation', title:t('settings.aiTranslationSetting'), icon:aiTranslationIcon}
])
const handleClick=(tab)=> { 
  console.log('tab', tab);
  

}
const activeMenu = ref(route.query.activeMenu || 'translateNew')
// 兼容旧的 translate 菜单 ID，确保侧边栏选中和内容显示一致
if (activeMenu.value === 'translate') {
  activeMenu.value = 'translateNew'
}

onMounted(async () => {
  // 确保进入设置页面时，隐藏所有可能遮挡的活跃视图
  await ipc.invoke('controller.window.hideWindow', { ignoreUserIntent: true });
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
}

.settings-main {
  flex: 1;
  overflow-y: auto;
  padding: 0;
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
