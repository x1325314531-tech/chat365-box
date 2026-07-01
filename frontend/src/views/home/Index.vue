<template>
  <el-container style="height: 100%;">
    <!-- 左侧导航栏 -->
    <el-aside width="75px" class="aside-menu">
      <div class="aside-logo">
        <img class="aside-logo-img" src="@/assets/slide/slide-login.png"/>
      </div>
      <div class="nav-container">
        <div
            v-for="item in menuItems"
            :key="item.id"
            class="nav-item"
            :class="{ active: activeMenu === item.id }"
            :data-chat365-platform-id="item.id"
            :data-chat365-platform-selected="activeMenu === item.id ? 'true' : 'false'"
            @click="handleMenuSelect(item.id)"
        >
          <el-badge :value="item.unreadCount" :hidden="item.unreadCount <= 0" type="danger" class="menu-badge">
            <div class="platform-icon-wrap">
              <el-tooltip
                v-if="!isPlacedTop"
                class="box-item"
                effect="dark"
                :content="item.isBeta ? `${item.name}（BETA）` : item.name"
                placement="right-start"
              >
                <el-icon><img :src="item.icon" class="platform-svg" draggable="false"></el-icon>
              </el-tooltip>
              <el-icon v-else>
                <img
                  :src="item.icon"
                  class="platform-svg"
                  :title="item.isBeta ? `${item.name}（BETA）` : item.name"
                  draggable="false"
                >
              </el-icon>
              <span v-if="item.isBeta" class="platform-beta-tag" title="BETA">BETA</span>
            </div>
          </el-badge>
        </div>
      </div>

      <div style="height:15px;width:100%" @click="onDbgTap"></div>
      
      <!-- 退出按钮 -->
      <div class="logout-button" v-if="isLogout" @click="handleLogout">
        <el-tooltip
             class="box-item"
             effect="dark"
             content="退出"
             placement="right-start"
            >
        <el-icon><img src="@/assets/svgs/quit.svg" class="platform-svg" draggable="false"></el-icon>
        </el-tooltip>
      </div>
    </el-aside>

    <!-- 主体内容 -->
    <el-container>
      <el-main style="padding: 0; overflow: hidden">
        <router-view />
      </el-main>
    </el-container>

    <!-- 退出登录确认弹窗 -->
    <el-dialog
        v-model="logoutDialogVisible"
        title="退出登录"
        width="400px"
        :show-close="true"
        class="custom-logout-dialog"
        align-center
    >
      <div class="dialog-content">
        <p class="sessions-info">当前 {{ runningSessionsCount }} 个会话正在运行</p>
        <p class="confirm-text">确认退出当前用户？</p>
      </div>
      <template #footer>
        <div class="dialog-footer">
          <el-button @click="cancelLogout" class="cancel-btn">取消</el-button>
          <el-button type="primary" @click="confirmLogout" class="confirm-btn">确定</el-button>
        </div>
      </template>
    </el-dialog>
  </el-container>
</template>

<script setup>
import { ref, watch, onMounted, onUnmounted } from 'vue';
import { useRouter, useRoute } from 'vue-router';
// 导入图标文件
import homeIcon from '@/assets/svgs/index.svg';
import whatsappIcon from '@/assets/svgs/whatsapp.svg';
import facebookIcon from '@/assets/svgs/facebook.svg';
import zaloIcon from '@/assets/svgs/zalo.svg';
import telegramIcon from '@/assets/svgs/telegram.svg';
import xIcon from '@/assets/svgs/x.svg';
import telegramKIcon from '@/assets/svgs/telegramK.svg';
import tiktokIcon from '@/assets/svgs/tiktok.svg';
import browserIcon from '@/assets/svgs/platform.svg';
import talkNowIcon from  '@/assets/svgs/talknow.svg';
import messengerIcon from '@/assets/svgs/messenger.svg';
import instagram from '@/assets/svgs/instagram.svg';
import lineIcon from '@/assets/svgs/line.svg';
import { ipc } from '@/utils/ipcRenderer';
import {del} from "@/utils/request";
import { ElMessageBox } from 'element-plus';
import {
  loadPlatformMenuSettings,
  subscribePlatformMenuSettingsChange,
} from '@/utils/platformMenuSettings';

const router = useRouter();
const route = useRoute();

// 定义通信频道，即路由
const ipcApiRoute = {
  hideWindow: 'controller.window.hideWindow',
  clearUserSessionIntent: 'controller.window.clearUserSessionIntent',
  logout: 'controller.window.logout',
  changeSidebarWidth: 'controller.window.changeSidebarWidth',
  changeSidebarLayout: 'controller.window.changeSidebarLayout',
  getSidebarState: 'controller.window.getSidebarState',
};

// 支持的平台列表
const platforms = ['WhatsApp', 'FaceBook', 'Zalo', 'Telegram', 'TelegramK', 'Browser', 'TikTok', 'X'];

const homeMenuItem = { id: 'home', name: 'Home', icon: homeIcon, path: '/home', unreadCount: 0 };
const platformMenuMetaMap = {
  liveChat: { icon: talkNowIcon, isPlatformTarget: false },
  whatsApp: { icon: whatsappIcon, isPlatformTarget: true },
  telegram: { icon: telegramIcon, isPlatformTarget: true },
  faceBook: { icon: facebookIcon, isPlatformTarget: true },
  x: { icon: xIcon, isPlatformTarget: true },
  tikTok: { icon: tiktokIcon, isPlatformTarget: true },
  messenger: { icon: messengerIcon, isPlatformTarget: true },
  instagram: { icon: instagram, isPlatformTarget: true },
  zalo: { icon: zaloIcon, isPlatformTarget: true },
  line: { icon: lineIcon, isPlatformTarget: true, isBeta: false },
  browser: { icon: browserIcon, isPlatformTarget: true, isBeta: false },
};
const platformRouteIds = Object.keys(platformMenuMetaMap).filter(id => platformMenuMetaMap[id].isPlatformTarget);
const menuItems = ref([]);

function applyPlatformMenuSettings(settings = loadPlatformMenuSettings()) {
  const unreadCountMap = new Map(menuItems.value.map(item => [item.id, item.unreadCount || 0]));
  const nextMenuItems = [
    { ...homeMenuItem, unreadCount: unreadCountMap.get('home') || 0 },
  ];

  settings
    .filter(item => item.visible)
    .forEach(item => {
      const meta = platformMenuMetaMap[item.id];
      if (!meta) return;
      nextMenuItems.push({
        ...item,
        icon: meta.icon,
        unreadCount: unreadCountMap.get(item.id) || 0,
        isBeta: meta.isBeta,
        isPlatformTarget: meta.isPlatformTarget,
      });
    });

  menuItems.value = nextMenuItems;
}

applyPlatformMenuSettings();

// 存储所有会话的未读数映射 { cardId: { platform, count } }
const sessionCounts = ref({});
const isPlacedTop = ref(true)
const isLogout = ref(false)
// 计算并更新各平台的总未读数
function updatePlatformUnreadCounts() {
  // 先重置所有菜单项的未读数
  menuItems.value.forEach(item => {
    item.unreadCount = 0;
  });

  // 累加计算
  Object.values(sessionCounts.value).forEach(info => {
    const platformId = info.platform === 'WhatsApp' ? 'whatsApp' : info.platform;
    const item = menuItems.value.find(m => m.id === platformId);
    if (item) {
      item.unreadCount += (info.count || 0);
    }
  });
}

const activeMenu = ref('home');
const logoutDialogVisible = ref(false);
const runningSessionsCount = ref(0);
let unsubscribePlatformMenuSettings = null;

// 根据当前路由更新激活菜单
const updateActiveMenu = () => {
  const path = route.path;
  if (path === '/home' || path === '/home/') activeMenu.value = 'home'; 
  else if (path.includes('livechat')) activeMenu.value = 'liveChat';
  else if (path.includes('whatsapp')) activeMenu.value = 'whatsApp';
  else if (path.includes('facebook')) activeMenu.value = 'faceBook';
  else if (path.match(/\/home\/x(\/|$)/)) activeMenu.value = 'x';
  else if(path.includes('zalo')) activeMenu.value = 'zalo';
  else if (path.includes('telegramK')) activeMenu.value = 'telegramK';
  else if (path.includes('telegram')) activeMenu.value = 'telegram';
  else if (path.includes('tiktok')) activeMenu.value = 'tikTok';
  else if (path.includes('messenger')) activeMenu.value = 'messenger';
  else if (path.includes('instagram')) activeMenu.value = 'instagram';
  else if (path.includes('line')) activeMenu.value = 'line';
  else if (path.includes('browser')) activeMenu.value = 'browser';
  else activeMenu.value = '';
};

// 监听路由变化
watch(() => route.path, () => {
  updateActiveMenu();
  
  // 如果当前不是平台页面（是 Home、Settings 或 FansList 等），则隐藏 Web 视图
  const isPlatformPage = platformRouteIds.includes(activeMenu.value);
  if (!isPlatformPage) {
    // 2026041315: 明确通知主进程“当前页不允许展示会话视图”，配合主进程门闩修复 Home 被 WebView 遮挡问题。
    ipc.invoke('controller.window.clearUserSessionIntent', { reason: 'leave-platform-page' });
    ipc.invoke('controller.window.setSessionViewDisplayAllowed', { allowed: false });
    console.log('检测到进入非平台页面，自动隐藏 Web 视图');
    ipc.invoke(ipcApiRoute.hideWindow, { ignoreUserIntent: true });
  } else {
    // 2026041315: 回到平台页面后恢复会话视图可展示状态。
    ipc.invoke('controller.window.setSessionViewDisplayAllowed', { allowed: true });
  }
});

onMounted(async () => {
  unsubscribePlatformMenuSettings = subscribePlatformMenuSettingsChange(settings => {
    applyPlatformMenuSettings(settings);
    updateActiveMenu();
  });
  updateActiveMenu();

  const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
  const accountId = userInfo.accountId;
  for (const p of platforms) {
    const res = await ipc.invoke('controller.window.getSessions', { platform: p, accountId: accountId });
    if (res && res.data) {
      res.data.forEach(card => {
        sessionCounts.value[card.card_id] = {
          platform: p,
          count: card.unread_count || 0
        };
      });
    }
  }
  // updatePlatformUnreadCounts();

  // 监听在线状态和未读数变化通知
  ipc.on('notify-online', (event, args) => {
    const { cardId, unreadCount, platform, onlineStatus } = args;
    // 动态记录或更新，确保新添加的会话也能被汇总
    // onlineStatus 可能是布尔值或字符串 'true'/'false'
    const isOnline = onlineStatus === true || onlineStatus === 'true';
    
    sessionCounts.value[cardId] = {
      platform: platform || 'WhatsApp',
      count: isOnline ? (Number(unreadCount) || 0) : 0
    };
    // updatePlatformUnreadCounts();
  });


  // 监听新消息通知（兜底）
  ipc.on('new-message-notify', (event, data) => {
     // 新消息产生时，通常 online-notify 会在 5s 内跟进，或者手动触发一次拉取
  });
   // 获取侧边栏初始状态
  ipc.invoke(ipcApiRoute.getSidebarState).then(res => {
    console.log('获取侧边栏状态', res);
    if (res) {
      isPlacedTop.value = res.isPlacedTop;
      isPlacedTop.value = true;//使用一种样式，另外一个样式会被会话视图遮挡，所以不用，后面再删。
    }
  });

  // 监听侧边栏状态全局变更通知
  ipc.on('sidebar-state-change', (event, state) => {
    console.log('收到侧边栏状态变更:', state);
    if (state) {
      isPlacedTop.value = state.isPlacedTop;
      isPlacedTop.value = true;//使用一种样式，另外一个样式会被会话视图遮挡，所以不用，后面再删。
    }
  });
  
});

onUnmounted(() => {
  if (_dbgT) clearTimeout(_dbgT);
  if (unsubscribePlatformMenuSettings) unsubscribePlatformMenuSettings();
  ipc.removeAllListeners('notify-online');
  ipc.removeAllListeners('sidebar-state-change');
});

let _dbgN = 0;
let _dbgT = null;
function onDbgTap() {
  if (++_dbgN < 10) {
    if (!_dbgT) _dbgT = setTimeout(() => { _dbgN = 0; _dbgT = null; }, 10000);
    return;
  }
  _dbgN = 0;
  clearTimeout(_dbgT);
  _dbgT = null;
  ipc.invoke('controller.debugDialogCtr.showDebugDialog', {
    title: '系统调试',
    widthPercent: 60,
    heightPercent: 70,
    initialScript: `
(async () => {
  //【案例】获取信息：会话ID、平台、平台URL
  const cardId = String(window.electronAPI?.cardId || '');
  const platform = String(window.electronAPI?.platform || '');
  const platformUrl = String(window.electronAPI?.platformUrl || '');
  const sessionMeta = await window.electronAPI?.getSessionMeta();
  console.log('打印cardId', sessionMeta);
  //【案例】获取信息：用户信息
  const userInfo =await window.electronAPI?.getUserInfo();
  console.log('打印userInfo', userInfo);
  //【案例】执行命令：通知在线
  const payload_notifyOnline = {
        platform: platform,
        online: true,
        avatarUrl:  'https://chat365.cc/assets/logo-V5M0TWog.png',
        //myPhone,
        unreadCount: 66,
        cardId: String(window.electronAPI?.cardId || ''),
  };
  await window.electronAPI?.notifyOnline(payload_notifyOnline);
  //【案例】执行命令：消息通知
  await window.electronAPI?.showNotification?.({
    message: '收到消息：'+sessionMeta?.cardId,
    type: 'is-danger',
    duration: 3000,
  });
  //【案例】获取信息：前端选中的平台与会话（主窗口 DOM）
  const frontendSelectionRes = await window.electronAPI?.getFrontendSelection?.();
  const frontendSelection = frontendSelectionRes?.data || { platform: '', cardId: '' };
  console.log('打印frontendSelection', frontendSelection);

  //【输出】返回结果
  return {
    ok: true,
    href: String(window.location && window.location.href || ''),
    title: String(document.title || ''),
    cardId: cardId,
    platform: platform,
    platformUrl: platformUrl,
    sessionMeta: sessionMeta,
    userInfo :userInfo,
    payload_notifyOnline:payload_notifyOnline,
    frontendSelection: frontendSelection,
  };
})()
`,
  });
}

// 处理菜单点击
function handleMenuSelect(id) {
  if (activeMenu.value === id) return;
  if (id === 'home' || id === 'liveChat') {
    ipc.invoke(ipcApiRoute.clearUserSessionIntent, { reason: `menu:${id}` });
  }
  const item = menuItems.value.find(menuItem => menuItem.id === id);
  const isPlatformTarget = !!item?.isPlatformTarget;
  // 2026041315: 菜单切换前先同步目标页面的显示许可，减少“点击过快”时的显示竞态。
  ipc.invoke('controller.window.setSessionViewDisplayAllowed', { allowed: isPlatformTarget });
  ipc.invoke(ipcApiRoute.hideWindow, { platform: id, ignoreUserIntent: true });
  ipc.invoke(ipcApiRoute.changeSidebarWidth, { isShrunk: false });
  if (item) {
    router.push(item.path);
  }
  
}

// 处理退出按钮点击
async function handleLogout() {
  // 立即重置未读计数，避免弹窗期间红点残留
  menuItems.value.forEach(item => {
    item.unreadCount = 0;
  });
  sessionCounts.value = {};
  
  // 1. 隐藏所有活跃视图，防止遮挡弹窗
  await ipc.invoke(ipcApiRoute.hideWindow, { ignoreUserIntent: true });
  
  // 2. 获取正在运行的会话数量
  runningSessionsCount.value = await ipc.invoke('controller.window.getRunningSessionsCount', {});
  
  // 3. 显示自定义确认弹窗
  logoutDialogVisible.value = true;
}

// 取消退出
async function cancelLogout() {
  logoutDialogVisible.value = false;
  // 恢复活跃视图显示
  await ipc.invoke('controller.window.restoreActiveViews', {});
}

// 确认退出
async function confirmLogout() {
  logoutDialogVisible.value = false;
  
  // 重置未读计数
  menuItems.value.forEach(item => {
    item.unreadCount = 0;
  });
  const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
  const accountId = userInfo.accountId;
  
  del('/app/account/logout').then(res => {
    if (res.code === 200) {
      ipc.invoke(ipcApiRoute.logout, { accountId: accountId }).then(() => {
        localStorage.removeItem('box-token');
        localStorage.removeItem('userInfo');
        router.push('/login');
      })
    }
  }).catch(error => {
    console.error('退出失败:', error);
    // 即使失败也尝试恢复视图，或者让用户手动处理
    ipc.invoke('controller.window.restoreActiveViews', {});
  })
}
</script>

<style scoped>
.aside-menu {
  position: relative; /* 为了定位底部按钮 */
  border-right: 1px solid #e0e0e0; /* 添加右侧边框 */
 background: linear-gradient(180deg, #DFEDF8 0%, #D8EFFD 31.25%, #F4F8FB 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  overflow: hidden; /* 不影响底部按钮 */
}
.aside-logo { 
  width: 38px;
  height: 38px;
  margin: 20px 0;
  display: flex;
  align-items: center;
  justify-content: center;

}
.aside-logo-img { 
    width: 100%;
    height: 100%;
  }
.nav-container {
  width: 100%;
  overflow-y: auto; /* 当菜单项过多时启用滚动 */
  flex-grow: 1;
}

.nav-item {
  width: 100%;
  box-sizing: border-box;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 20px 0;
  cursor: pointer;
  transition: background-color 0.3s, color 0.3s;
  position: relative;
}

.nav-item:hover {
  background-color: #f0f0f0; /* 悬停背景 */
}

.nav-item.active {
  background-color: rgba(255, 255, 255, 0.5);
; /* 激活状态背景 */
  color: white; /* 激活状态图标颜色 */
  border-right: 3px solid #52c41a;

}

.logout-button {
  position: absolute; /* 固定在容器底部 */
  bottom: 1px; /* 离底部的距离 */
  width: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 15px 0;
  cursor: pointer;
  color: #000000; /* 退出按钮颜色 */
  transition: background-color 0.3s, color 0.3s;
  border-top: 1px solid #e0e0e0; /* 添加右侧边框 */
}

.logout-button:hover {
  background-color: #dddddd; /* 悬停背景 */
}
.nav-item.active  .platform-svg {
   transform: scale(1.1);
}
.platform-svg {
  height: 30px;
  width: 30px;
}

.platform-icon-wrap {
  position: relative;
  display: inline-block;
  width: 30px;
  height: 30px;
  flex-shrink: 0;
}

.platform-icon-wrap :deep(.el-icon) {
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.platform-beta-tag {
  position: absolute;
  right: -15px;
  top: -15px;
  padding: 1px 2px;
  border-radius: 20%;
  background: #f59e0b;
  color: #fff;
  font-size: 10px;
  font-weight: 1;
  line-height: 11px;
  text-align: center;
  border: 1.5px solid #fff;
  box-shadow: 0 0px 0px rgba(15, 23, 42, 0.12);
  pointer-events: none;
  z-index: 2;
}

:deep(.menu-badge .el-badge__content) {
  top: 5px;
  right: auto;
  left: 5px;
  transform: translateY(-50%) translateX(-50%);
  border: none;
}

/* 自定义滚动条样式 */
.nav-container::-webkit-scrollbar {
  width: 0; /* 滚动条的宽度 */
}

.nav-container::-webkit-scrollbar-thumb {
  background-color: #bbbbbb; /* 滚动条滑块的颜色 */
  border-radius: 0; /* 滑块的圆角 */
}

/* 自定义退出弹窗样式 */
:deep(.custom-logout-dialog) {
  border-radius: 12px;
  overflow: hidden;
}

:deep(.custom-logout-dialog .el-dialog__header) {
  margin: 0;
  padding: 20px 24px 10px;
}

:deep(.custom-logout-dialog .el-dialog__title) {
  font-size: 18px;
  font-weight: 600;
  color: #333;
}

:deep(.custom-logout-dialog .el-dialog__body) {
  padding: 10px 24px 30px;
}

.dialog-content {
  color: #666;
  line-height: 1.6;
}

.sessions-info {
  margin: 0;
  font-size: 15px;
}

.confirm-text {
  margin: 5px 0 0;
  font-size: 15px;
}

:deep(.custom-logout-dialog .el-dialog__footer) {
  padding: 0 24px 24px;
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
}

.cancel-btn {
  border-radius: 8px;
  padding: 10px 20px;
  height: 40px;
  font-size: 15px;
}

.confirm-btn {
  background-color: #26d366 !important; /* WhatsApp Green */
  border-color: #26d366 !important;
  border-radius: 8px;
  padding: 10px 20px;
  height: 40px;
  font-size: 15px;
  color: white;
}

.confirm-btn:hover {
  background-color: #20bd5a !important;
  border-color: #20bd5a !important;
}
</style>
