<template>
  <div class="group-chat-page">
    <div v-if="loading" class="group-chat-state">
      <el-icon class="is-loading"><Loading /></el-icon>
      <span>正在连接群聊服务...</span>
    </div>

    <div v-else-if="errorMessage" class="group-chat-state group-chat-state-error">
      <div class="state-title">群聊服务暂不可用</div>
      <div class="state-desc">{{ errorMessage }}</div>
      <el-button type="primary" @click="initTUIKit">重新连接</el-button>
    </div>

    <UIKitProvider v-else>
      <div class="chat-layout">
        <nav class="tui-nav">
          <button
            class="tui-nav-button"
            :class="{ active: activePanel === 'conversation' }"
            title="会话"
            @click="activePanel = 'conversation'"
          >
            <el-icon><ChatDotRound /></el-icon>
          </button>
          <button
            class="tui-nav-button"
            :class="{ active: activePanel === 'contact' }"
            title="联系人"
            @click="activePanel = 'contact'"
          >
            <el-icon><UserFilled /></el-icon>
          </button>
        </nav>

        <aside class="list-panel">
          <ConversationList
            v-show="activePanel === 'conversation'"
            enable-local-search
          />
          <ContactList
            v-show="activePanel === 'contact'"
            :active-contact-item="activeContactItem"
            enable-search
            @contact-item-click="handleContactItemClick"
          />
        </aside>

        <main class="content-panel">
          <Chat v-show="activePanel === 'conversation'" class="chat-panel">
            <ChatHeader enable-call>
              <template #ChatHeaderRight>
                <el-button
                  class="setting-button"
                  :icon="Setting"
                  circle
                  title="群聊设置"
                  @click="showSettingPanel = !showSettingPanel"
                />
              </template>
            </ChatHeader>
            <MessageList />
            <MessageInput />
          </Chat>

          <div v-show="activePanel === 'contact'" class="contact-info-panel">
            <ContactInfo
              :contact-item="activeContactItem"
              @close="activeContactItem = null"
              @send-message="handleContactSendMessage"
              @enter-group="handleContactEnterGroup"
            />
          </div>
        </main>

        <aside v-show="showSettingPanel" class="setting-panel">
          <ChatSetting @close="showSettingPanel = false" />
        </aside>
      </div>
    </UIKitProvider>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { ChatDotRound, Loading, Setting, UserFilled } from '@element-plus/icons-vue';
import {
  Chat,
  ChatHeader,
  ChatSetting,
  ContactInfo,
  ContactList,
  ConversationList,
  MessageInput,
  MessageList,
  UIKitProvider,
  useLoginState,
} from '@/TUIKit';
import { getImLoginInfo } from '@/api/im';

const loading = ref(false);
const errorMessage = ref('');
const isLoggedIn = ref(false);
const activePanel = ref('conversation');
const activeContactItem = ref(null);
const showSettingPanel = ref(true);
const { login, logout } = useLoginState();

function normalizeLoginInfo(payload = {}) {
  const data = payload.data || payload;
  const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
  const sdkAppId = Number(data.sdkAppId || data.SDKAppID || import.meta.env.VITE_TENCENT_IM_SDK_APP_ID);
  const userId = String(data.userId || data.userID || userInfo.accountId || userInfo.id || userInfo.userId || '').trim();
  const userSig = String(data.userSig || data.UserSig || '').trim();

  return {
    sdkAppId,
    userId,
    userSig,
    useUploadPlugin: data.useUploadPlugin !== undefined ? !!data.useUploadPlugin : true,
    proxyServer: data.proxyServer,
    fileUploadProxy: data.fileUploadProxy,
    fileDownloadProxy: data.fileDownloadProxy,
  };
}

async function initTUIKit() {
  loading.value = true;
  errorMessage.value = '';

  try {
    // const loginInfo = normalizeLoginInfo(await getImLoginInfo());
    const loginInfo = normalizeLoginInfo({
      sdkAppId: 70001313,
      userId: 'chat365',
      userSig: 'eJyrVgrxCdYrSy1SslIy0jNQ0gHzM1NS80oy0zLBwskZiSXGZqZQqeKU7MSCgswUJStzAwMDQ2NDY4h4akVBZlGqkpWhqampEVAGIlqSmQsSM7cwM7U0MrWAqi3OTAeaW5VRlG1U6W7knmUeXGZRmlcRXFVo6VHhmhRhZFgS7pxpkhweERAQlWWsnW*rVAsAG-Qxig__'
    });

    if (!loginInfo.sdkAppId || !loginInfo.userId || !loginInfo.userSig) {
      throw new Error('缺少 sdkAppId、userId 或 userSig，请确认后端 /app/im/userSig 已返回腾讯 IM 登录凭证。');
    }

    await login(loginInfo);
    isLoggedIn.value = true;
  } catch (error) {
    console.error('[GroupChat] TUIKit login failed:', error);
    errorMessage.value = error?.message || '连接腾讯 IM 失败，请稍后重试。';
  } finally {
    loading.value = false;
  }
}

function handleContactItemClick(item) {
  activeContactItem.value = item;
}

function handleContactSendMessage() {
  activePanel.value = 'conversation';
}

function handleContactEnterGroup() {
  activePanel.value = 'conversation';
  showSettingPanel.value = true;
}

onMounted(() => {
  initTUIKit();
});

onBeforeUnmount(() => {
  if (!isLoggedIn.value) return;
  logout().catch((error) => {
    console.warn('[GroupChat] TUIKit logout failed:', error);
  });
});
</script>

<style scoped>
.group-chat-page {
  width: 100%;
  height: 100%;
  min-height: 0;
  background: #f5f7fa;
  overflow: hidden;
}

.chat-layout {
  display: flex;
  width: 100%;
  height: 100%;
  min-height: 0;
  text-align: left;
}

.tui-nav {
  width: 56px;
  height: 100%;
  flex: 0 0 56px;
  border-right: 1px solid #e5e7eb;
  background: #f8fafc;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 18px 0;
  box-sizing: border-box;
}

.tui-nav-button {
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #6b7280;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.2s, color 0.2s;
}

.tui-nav-button:hover,
.tui-nav-button.active {
  background: #e8f3ff;
  color: #1677ff;
}

.tui-nav-button .el-icon {
  font-size: 20px;
}

.list-panel {
  width: 320px;
  min-width: 280px;
  height: 100%;
  min-height: 0;
  border-right: 1px solid #e5e7eb;
  background: #ffffff;
  overflow: hidden;
}

.content-panel {
  flex: 1;
  min-width: 0;
  height: 100%;
  min-height: 0;
  background: #ffffff;
  overflow: hidden;
}

.chat-panel {
  height: 100%;
  min-height: 0;
  background: #ffffff;
}

.contact-info-panel {
  height: 100%;
  min-height: 0;
  background: #ffffff;
  overflow: hidden;
}

.setting-panel {
  width: 320px;
  min-width: 300px;
  height: 100%;
  min-height: 0;
  border-left: 1px solid #e5e7eb;
  background: #ffffff;
  overflow: hidden;
}

.setting-button {
  margin-right: 12px;
}

.group-chat-state {
  display: flex;
  height: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  color: #606266;
  font-size: 15px;
}

.group-chat-state .el-icon {
  font-size: 28px;
  color: #17a948;
}

.group-chat-state-error {
  padding: 24px;
  text-align: center;
}

.state-title {
  color: #1f2937;
  font-size: 18px;
  font-weight: 600;
}

.state-desc {
  max-width: 560px;
  color: #6b7280;
  line-height: 1.7;
}

@media screen and (max-width: 900px) {
  .list-panel {
    width: 280px;
    min-width: 240px;
  }

  .setting-panel {
    width: 300px;
    min-width: 280px;
  }
}
</style>
