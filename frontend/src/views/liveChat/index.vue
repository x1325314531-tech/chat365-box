<template>
  <div class="live-chat-container">
    <div class="chat-header">
      <div class="header-info">
        <el-icon class="header-icon"><img src="@/assets/svgs/liveChat.svg" /></el-icon>
        <span class="header-title">即时客服 (Live Chat)</span>
      </div>
      <div class="header-status">
        <span class="status-dot"></span>
        在线
      </div>
    </div>
    
    <div class="chat-content">
      <div class="welcome-message">
        <div class="welcome-icon">💬</div>
        <h2>欢迎使用即时客服系统</h2>
        <p>我们的客服团队将竭诚为您服务。如有任何问题，请随时联系我们。</p>
        <el-button type="primary" round class="start-chat-btn">开始会话</el-button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { onMounted } from 'vue';

onMounted(() => {
  console.log('Live Chat page mounted');
});
</script>

<style scoped>
.live-chat-container {
  height: 100%;
  display: flex;
  flex-direction: column;
  background-color: #f5f7fa;
}

.chat-header {
  height: 60px;
  background: white;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 24px;
  box-shadow: 0 2px 12px 0 rgba(0,0,0,0.05);
  z-index: 10;
}

.header-info {
  display: flex;
  align-items: center;
  gap: 12px;
}

.header-icon img {
  width: 24px;
  height: 24px;
}

.header-title {
  font-size: 18px;
  font-weight: 600;
  color: #303133;
}

.header-status {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  color: #67c23a;
}

.status-dot {
  width: 8px;
  height: 8px;
  background-color: #67c23a;
  border-radius: 50%;
  box-shadow: 0 0 0 2px rgba(103, 194, 58, 0.2);
}

.chat-content {
  flex: 1;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 20px;
}

.welcome-message {
  text-align: center;
  max-width: 400px;
  background: white;
  padding: 40px;
  border-radius: 16px;
  box-shadow: 0 4px 20px rgba(0,0,0,0.08);
}

.welcome-icon {
  font-size: 64px;
  margin-bottom: 24px;
}

.welcome-message h2 {
  margin-bottom: 16px;
  color: #303133;
}

.welcome-message p {
  color: #909399;
  line-height: 1.6;
  margin-bottom: 32px;
}

.start-chat-btn {
  padding: 12px 40px;
  font-size: 16px;
  background-image: linear-gradient(to right, #4facfe 0%, #00f2fe 100%);
  border: none;
  transition: transform 0.3s;
}

.start-chat-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(79, 172, 254, 0.4);
}
</style>