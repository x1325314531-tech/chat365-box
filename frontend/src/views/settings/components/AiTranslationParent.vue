<template>
<div class="ai-traslate-parent">
  <div class="config-container" :class="isMaximized ? 'flex-between' : 'flex-column'">
    <AiTraslateConfig  ref="aiTraslateRef" @polishing-change="handlePolishingChange" />
    <AiReplyConfig :isMaximized="isMaximized" :showConfig="aiPolishingStatus" ref="aiReplyRef"/>
  </div>
  <div class="form-actions-btn">
    <el-button type="primary" class="apply-btn" @click="saveApplication">{{ $t('settings.apply') }}</el-button>
  </div>
</div>
</template>
<script  setup>
import { ref, onMounted} from 'vue'
import AiReplyConfig from './AiReplyConfig.vue'
import AiTraslateConfig from './AiTraslateConfig.vue'
import { ipc } from '@/utils/ipcRenderer';
const aiTraslateRef = ref(null)
const aiReplyRef = ref(null)
const isMaximized = ref(false)
const aiPolishingStatus = ref(false)

const handlePolishingChange = (val) => {
  console.log('kf', val);
  
  aiPolishingStatus.value = val
}

const saveApplication =() => { 
    aiTraslateRef.value?.applyConfig()
    aiReplyRef.value?.applyConfig()
}
onMounted(async () => {
  // 初始查询窗口最大化状态
  try {
    const status = await ipc.invoke('controller.window.getWindowStatus');
    isMaximized.value = !!status?.isMaximized;
  } catch (e) {
    console.warn('failed to get initial window status:', e);
  }

  // 监听窗口最大化/还原事件
  ipc.on('window-maximize-change', (event, data) => {
    isMaximized.value = !!data?.isMaximized;
  });
})
</script>
<style scoped>
.ai-traslate-parent { 
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.config-container {
  flex: 1;
  overflow-y: auto;
  padding-bottom: 20px;
  display: flex;
  flex-direction: column;
  gap: 0;
}

.form-actions-btn {
  margin-top: 20px;
  padding: 10px 0;
  background: #fff;
  text-align: right;
  border-top: 1px solid #f5f5f5;
  z-index: 10;
  margin-left: -20px;
  margin-right: -20px;
  padding-right: 20px;
  position: fixed;
  bottom: 0;
  right: 0;
  width: calc(100% - 255px);
  display: flex;
  justify-content: center;
}
.apply-btn {
  width: 120px;
  background: #2ed36a;
  border-color: #2ed36a;
  height: 40px;
  font-size: 14px;
  font-weight: 500;
}
.flex-between { 
  display: flex;
  justify-content: space-between;
}
.flex-column { 
  display: flex; 
  flex-direction: column;
}
</style>