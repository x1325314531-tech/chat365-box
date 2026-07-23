<script setup>
import {onMounted, onUnmounted, reactive, ref, watch, nextTick} from 'vue';
import { useI18n } from 'vue-i18n';
import { debounce } from 'lodash';
import { useRoute, useRouter } from 'vue-router';
import { Refresh, Close,Delete,Setting ,Plus,User, Edit, SwitchButton,Select, VideoPlay, Moon} from '@element-plus/icons-vue';
import importSvg from '@/assets/svgs/import.svg';
import userportrait from '@/assets/svgs/userportrait.svg';
import whatsappDefaultIcon from '@/assets/svgs/whatsapp.svg';
import facebookDefaultIcon from '@/assets/svgs/facebook.svg'
import zaloDefaultIcon from '@/assets/svgs/zalo.svg'
import defaultAvatar from '@/assets/svgs/defaultAvatar.svg'
import refreshIcon from '@/assets/slide/refresh.png'
import settingIcon from '@/assets/slide/setting.png'
import deleteIcon from '@/assets/slide/delete.png'
import quitIcon from '@/assets/slide/sleep-black.png'
import remarkIcon from '@/assets/slide/remark-black.png'
import { nanoid } from 'nanoid'; // 用于生成唯一 ID
import { ipc } from '@/utils/ipcRenderer';
import ContactImporter from '../components/ContactImporter.vue';
import UserPortrait from '../components/UserPortrait.vue';
import {post,get, del} from "@/utils/request";
import Notification from "@/utils/notification";
import { patchSession, syncPlatformSessions } from '@/utils/platformUnread';
const addLoading = ref(false)
const { t } = useI18n()
const route = useRoute();
const router = useRouter();
const activeButtonLoading = ref(false)
const sessionsListLoading = ref(true)
const sessionsInitialLoaded = ref(false)
const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
const accountId = userInfo.accountId;
const jsCode = ref('')
const executeCode = (card)=>{
  const args = {cardId:card.cardId,code:jsCode.value};
  ipc.invoke(ipcApiRoute.executeJavaScript, args).then(res => {
    console.log(res)
  })
}
const emits = defineEmits(['open-settings', 'refresh', 'layout-change', 'active-card-change']);

/**
 * `active-card-change` 第二参 `phase`，便于父组件区分触发时机：
 * immediate — 已选中目标卡、即将调用 selectSession（点击即达）
 * settled — selectSession 成功且无过期竞争
 * sync — setActiveStatus 根据会话列表同步出的当前激活卡
 * reselect — 再次点击已是 active 的同一张卡，强制校验并纠正 Electron 显示
 */
const ACTIVE_CARD_CHANGE_PHASE = Object.freeze({
  IMMEDIATE: 'immediate',//刚点到新卡，UI 已切换。=》会调用selectSession
  SETTLED: 'settled',//后端切换完成且无竞态=》已完成selectSession
  SYNC: 'sync',//列表刷新后同步当前激活卡=》会调用selectSession
  RESELECT: 'reselect',//重复点同一张已选中卡=》会调用selectSession，未展示则纠正显示
});

const importPanel = ref(false)
const userPortraitPanel = ref(false)
const userPortraitPanelData = ref({})
const importPanelData = ref({})
const openSidebar = ref(false)
const conversationListRef = ref(null)
const isPlacedTop = ref(false)
const dragFromIndex = ref(null)
const dragOverIndex = ref(null)
const AVATAR_DRAG_THRESHOLD_PX = 8
const avatarDrag = ref(createAvatarDragState())
let suppressCardClickOnce = false//防止「拖完会话顺序后，误当成点卡片切换会话」；只拦下一次点击，用完即清，不影响后续正常点击。
const sessionGeoCache = ref({})

/** 地理信息「刷新色」展示窗口：最近 1 小时内更新为 true（依赖 geo_updated_at 毫秒时间戳） */
const GEO_FRESH_MS = 60 * 60 * 1000
const geoFreshClock = ref(0)
let geoFreshTimerId = null
let onAsideCardNotifyOnline = null
let onAsideCardNewMessageNotify = null
let debouncedSessionRefresh = null

const getCardUnreadBadgeValue = (card) => {
  const count = Number(card?.unread_count) || 0;
  if (count <= 0 || count === 999) return '';
  return count;
};

const isCardUnreadDot = (card) => {
  const count = Number(card?.unread_count) || 0;
  return count === 999 || (count <= 0 && card?.show_badge === 'true');
};

function isSessionGeoFresh(card) {
  geoFreshClock.value
  const t = Number(card?.geo_updated_at) || 0
  return Boolean(t) && Date.now() - t < GEO_FRESH_MS
}

/** 仅在 1 小时内有更新时返回简短文案，供副标题展示 */
function formatGeoUpdatedHint(card) {
  geoFreshClock.value
  const t = Number(card?.geo_updated_at) || 0
  if (!t || Date.now() - t >= GEO_FRESH_MS) return ''
  const sec = Math.floor((Date.now() - t) / 1000)
  if (sec < 60) return '刚刚更新'
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min}分钟前更新`
  const h = Math.floor(min / 60)
  return `${h}小时前更新`
}

// 顶部横排卡片右键菜单
function onCardContextMenu(e, card) {
  e.preventDefault()
  e.stopPropagation()
   if (card.active_status === 'false') {
     //return;  //==>如果直接return ,表示要选先选中，才能弹出菜单。
   }
  const menuItems = [
    { 
      label: '刷新', 
      action: 'refresh', 
      icon: !isPlacedTop.value ? refreshIcon : refreshIcon,
      iconSize: 18,
    },
    {
      label: '备注',
      action: 'remarkSession',
      icon: remarkIcon,
      iconSize: 18,
    },
    {
      label: '休眠',
      action: 'sleepSession',
      icon: quitIcon,
      iconSize: 15,
    },

    { 
      label: '设置', 
      action: 'setting', 
      icon: !isPlacedTop.value ? settingIcon: settingIcon,
      iconSize: 18,
    },


    // {
    //   label: '会话备份',   
    //   action: 'exportSession',
    //    icon: settingIcon,
    // },
    // {
    //   label: '会话恢复',
    //   action: 'importSession',
    //   icon: settingIcon,
    //   iconSize: 18,
    // },
    { type: 'separator' },
    { 
      label: '删除', 
      action: 'delete', 
      icon: !isPlacedTop.value ? deleteIcon :deleteIcon,
      iconSize: 18,
    },
  ];

  ipc.invoke(ipcApiRoute.showContextMenu, { items: menuItems }).then(res => {
    if (res && res.status && res.action) {
      switch (res.action) {
        case 'refresh':
          handleRefresh(card);
          break;
        case 'setting':
          handleSetting(card);
          break;
        case 'sleepSession':
          handleSleepSession(card);
          break;
        case 'remarkSession':
          handleRemarkSession(card);
          break;
        case 'exportSession':
          handleExportSession(card);
          break;
        case 'importSession':
          handleImportSession(card);
          break;
        case 'delete':
          handleClose(card);
          break;
      }
    }
  });
}
// 点击其他位置关闭右键菜单
function onDocumentClick() {
  // 原有的 hideWindow 逻辑已移除，原生菜单会自动处理点击外部关闭
}

// 接收父组件传入的标题
const props = defineProps({
  title: {
    type: String,
    required: true,
  },
});
const geoCacheKey = `session-geo-cache-${props.title}-${accountId || 'unknown'}`

// 存储会话列表和当前选中的卡片索引
const conversations = reactive([]);
const selectedCardIndex = ref(null);
// 以下配合保证「最后一次点击优先（last click wins）」
let selectRequestSeq = 0; // 识别过期 selectSession 返回，避免旧请求覆盖新状态
let latestSelectedCardId = null; // 与主进程 __chat365_userSessionIntent 同步的用户意图
let correctingSelection = false; // 纠偏锁：防止并发触发多次补偿 selectSession
let hideWhenNoSelectionTimer = null;
let restorePinnedTimer = null;
/** 侧栏会话卡片转圈（与顶部波浪线无关） */
const CARD_PAGE_LOADING_MAX_MS = 3678;//一旦开始转圈，最多显示 3 秒。到了还没结束（加载很慢、网络慢），会强制关掉转圈
const CARD_PAGE_LOADING_COOLDOWN_MS = 5000;//— 转圈结束后多久不能再因 IPC 转
const cardPageLoadingMaxTimers = new Map();
const cardPageLoadingCooldownUntil = new Map();
// 定义通信频道，即路由
const ipcApiRoute = {
  getSessions: 'controller.window.getSessions',
  addSession: 'controller.window.addSession',
  deleteSession: 'controller.window.deleteSession',
  refreshSession: 'controller.window.refreshSession',
  selectSession: 'controller.window.selectSession',
  initSession: 'controller.window.initSession',
  addConfigInfo: 'controller.window.addConfigInfo',
  getConfigInfo: 'controller.window.getConfigInfo',
  executeJavaScript: 'controller.window.executeJavaScript',
  hideWindow: 'controller.window.hideWindow',
  setUserSessionIntent: 'controller.window.setUserSessionIntent',
  clearUserSessionIntent: 'controller.window.clearUserSessionIntent',
  showContextMenu: 'controller.window.showContextMenu',
  changeSidebarWidth: 'controller.window.changeSidebarWidth',
  changeSidebarLayout: 'controller.window.changeSidebarLayout',
  getSidebarState: 'controller.window.getSidebarState',
  saveSessionOrder: 'controller.window.saveSessionOrder',
  dumpViewsMapInfo: 'controller.debugWebContentsViewCtr.dumpViewsMapInfo',
  getActiveSessionInfo: 'controller.debugWebContentsViewCtr.getActiveSessionInfo',
  showConfirmDialog: 'controller.sysDialogCtr.showConfirmDialog',
  showInputDialog: 'controller.sysDialogCtr.showInputDialog',
  sleepSession: 'controller.cardCtr.sleepSession',
  remarkSessionName: 'controller.cardCtr.remarkSessionName',
  exportSessionBackup: 'controller.sessionBackupCtr.exportSessionBackup',
  importSessionBackup: 'controller.sessionBackupCtr.importSessionBackup',
  restartApplication: 'controller.sessionBackupCtr.restartApplication',
};

/** 会话加载/刷新等网络类提醒的统一样式 */
const sessionNetworkNotifOpts = {
  type: 'error',
  dedupeKey: 'session-load',//相同消息 dedupe 的 key
  duration: 2500,//提示框显示时间
  dedupeMs: 1000*10,//相同消息 dedupe 间隔时间
};

// 会话加载/刷新网络异常统一提示入口；当前错误页已提供重连操作，故暂时隐藏重复浮窗。by 20260714
function showSessionNetworkNotification(message) {
  if (!message) return;
  // Notification.message({ message, ...sessionNetworkNotifOpts });
}

function sortSessionList(list) {
  return [...list].sort((a, b) => {
    const ao = Number(a.sort_order) || 0;
    const bo = Number(b.sort_order) || 0;
    if (ao && bo) return ao - bo;
    if (ao) return -1;
    if (bo) return 1;
    return 0;
  });
}

function reorderConversations(fromIndex, toIndex) {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= conversations.length) return;
  const [item] = conversations.splice(fromIndex, 1);
  conversations.splice(toIndex, 0, item);
  const sel = selectedCardIndex.value;
  if (sel === fromIndex) {
    selectedCardIndex.value = toIndex;
  } else if (sel !== null && sel !== -1) {
    if (fromIndex < sel && toIndex >= sel) selectedCardIndex.value = sel - 1;
    else if (fromIndex > sel && toIndex <= sel) selectedCardIndex.value = sel + 1;
  }
}

async function persistConversationOrder() {
  const cardIds = conversations.map((c) => c.card_id || c.cardId).filter(Boolean);
  if (!cardIds.length) return;
  try {
    await ipc.invoke(ipcApiRoute.saveSessionOrder, {
      platform: props.title,
      accountId,
      cardIds,
    });
  } catch (error) {
    console.error('保存会话排序失败:', error);
  }
}

function createAvatarDragState(patch = {}) {
  return {
    active: false,
    fromIndex: null,
    startX: 0,
    currentX: 0,
    startY: 0,
    currentY: 0,
    startCardCenterX: 0,
    startCardCenterY: 0,
    cardWidth: 0,
    cardHeight: 0,
    moved: false,
    ...patch,
  };
}

function getDragAxis() {
  return isPlacedTop.value ? 'x' : 'y';
}

function getDragCardSelector() {
  return isPlacedTop.value ? '.horizontal-card' : '.conversation-card';
}

function getListGapSize() {
  const listEl = conversationListRef.value;
  if (!listEl) return 0;
  const style = window.getComputedStyle(listEl);
  const gap = getDragAxis() === 'x' ? style.columnGap : style.rowGap;
  return parseFloat(gap) || 0;
}

function getCardFullSize(cardEl) {
  if (!cardEl) return 0;
  const style = window.getComputedStyle(cardEl);
  if (getDragAxis() === 'x') {
    return cardEl.offsetWidth + (parseFloat(style.marginRight) || 0) + getListGapSize();
  }
  return cardEl.offsetHeight + (parseFloat(style.marginBottom) || 0) + getListGapSize();
}

function getBaseCardCenter(cardEl) {
  const listEl = conversationListRef.value;
  if (!listEl || !cardEl) return 0;
  const listRect = listEl.getBoundingClientRect();
  if (getDragAxis() === 'x') {
    return listRect.left + cardEl.offsetLeft - listEl.scrollLeft + cardEl.offsetWidth / 2;
  }
  return listRect.top + cardEl.offsetTop - listEl.scrollTop + cardEl.offsetHeight / 2;
}

function resolveDropIndexByDragCenter() {
  const listEl = conversationListRef.value;
  if (!listEl) return null;
  const cards = listEl.querySelectorAll(getDragCardSelector());
  if (!cards.length) return null;
  const fromIndex = dragFromIndex.value;
  const drag = avatarDrag.value;
  if (fromIndex === null || !drag.moved) return null;
  const axis = getDragAxis();
  const startCenter = axis === 'x' ? drag.startCardCenterX : drag.startCardCenterY;
  const currentCenter = startCenter + (axis === 'x' ? drag.currentX - drag.startX : drag.currentY - drag.startY);

  if (currentCenter > startCenter) {
    let targetIndex = null;
    for (let i = fromIndex + 1; i < cards.length; i++) {
      if (currentCenter > getBaseCardCenter(cards[i])) targetIndex = i;
      else break;
    }
    return targetIndex;
  }

  if (currentCenter < startCenter) {
    for (let i = 0; i < fromIndex; i++) {
      if (currentCenter < getBaseCardCenter(cards[i])) return i;
    }
  }

  return null;
}

function resetAvatarDragState() {
  avatarDrag.value = createAvatarDragState();
  dragFromIndex.value = null;
  dragOverIndex.value = null;
}

function getDraggedCardSize() {
  const listEl = conversationListRef.value;
  const fromIndex = dragFromIndex.value;
  if (!listEl || fromIndex === null) return 0;
  const cardEl = listEl.querySelectorAll(getDragCardSelector())[fromIndex];
  return getDragAxis() === 'x'
    ? avatarDrag.value.cardWidth || getCardFullSize(cardEl)
    : avatarDrag.value.cardHeight || getCardFullSize(cardEl);
}

function getCardDragStyle(index) {
  const drag = avatarDrag.value;
  if (!drag.moved || drag.fromIndex === null) return null;
  const axis = getDragAxis();
  if (drag.fromIndex === index) {
    const translate = axis === 'x' ? drag.currentX - drag.startX : drag.currentY - drag.startY;
    return {
      transform: axis === 'x' ? `translateX(${translate}px)` : `translateY(${translate}px)`,
    };
  }
  const targetIndex = dragOverIndex.value;
  if (targetIndex === null || targetIndex === drag.fromIndex) return null;
  const cardSize = getDraggedCardSize();
  if (!cardSize) return null;
  let translate = 0;
  if (drag.fromIndex < targetIndex && index > drag.fromIndex && index <= targetIndex) {
    translate = -cardSize;
  } else if (drag.fromIndex > targetIndex && index >= targetIndex && index < drag.fromIndex) {
    translate = cardSize;
  }
  if (!translate) return null;
  return {
    transform: axis === 'x' ? `translateX(${translate}px)` : `translateY(${translate}px)`,
  };
}

function onAvatarPointerDown(e, index, card) {
  e.preventDefault();
  const cardEl = e.currentTarget.closest('.conversation-card, .horizontal-card');
  avatarDrag.value = createAvatarDragState({
    active: true,
    fromIndex: index,
    startX: e.clientX,
    currentX: e.clientX,
    startY: e.clientY,
    currentY: e.clientY,
    startCardCenterX: getBaseCardCenter(cardEl),
    startCardCenterY: getBaseCardCenter(cardEl),
    cardWidth: getCardFullSize(cardEl),
    cardHeight: getCardFullSize(cardEl),
  });
  dragFromIndex.value = null;
  dragOverIndex.value = null;
  e.currentTarget.setPointerCapture(e.pointerId);
}

function onAvatarPointerMove(e, index) {
  if (!avatarDrag.value.active || avatarDrag.value.fromIndex !== index) return;
  e.preventDefault();
  avatarDrag.value.currentX = e.clientX;
  avatarDrag.value.currentY = e.clientY;
  if (!avatarDrag.value.moved) {
    const delta = getDragAxis() === 'x'
      ? Math.abs(e.clientX - avatarDrag.value.startX)
      : Math.abs(e.clientY - avatarDrag.value.startY);
    if (delta < AVATAR_DRAG_THRESHOLD_PX) return;
    avatarDrag.value.moved = true;
    dragFromIndex.value = index;
  }
  const dropIndex = resolveDropIndexByDragCenter();
  if (dropIndex !== null && dropIndex !== avatarDrag.value.fromIndex) {
    dragOverIndex.value = dropIndex;
  } else {
    dragOverIndex.value = null;
  }
}

function onAvatarPointerUp(e, index, card) {
  if (!avatarDrag.value.active || avatarDrag.value.fromIndex !== index) return;
  const fromIndex = avatarDrag.value.fromIndex;
  const moved = avatarDrag.value.moved;
  const toIndex = dragOverIndex.value;
  resetAvatarDragState();
  try {
    e.currentTarget.releasePointerCapture(e.pointerId);
  } catch (_) {}

  if (moved && toIndex !== null && toIndex !== fromIndex) {
    reorderConversations(fromIndex, toIndex);
    persistConversationOrder();
    suppressCardClickOnce = true;
    return;
  }
  if (!moved) {
    selectCard(index, card);
  }
}

function onCardClick(index, card) {
  if (suppressCardClickOnce) {
    suppressCardClickOnce = false;
    return;
  }
  selectCard(index, card);
}


onMounted(async () => {
  try {
    sessionGeoCache.value = JSON.parse(localStorage.getItem(geoCacheKey) || '{}');
  } catch (_) {
    sessionGeoCache.value = {};
  }
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('contextmenu', onDocumentClick)
  // 获取侧边栏初始状态
  ipc.invoke(ipcApiRoute.getSidebarState).then(res => {
    if (res) {
      openSidebar.value = res.isShrunk;
      isPlacedTop.value = res.isPlacedTop;
      // 初始加载时也要通知父组件同步布局状态
      emits('layout-change', res.isPlacedTop);
    }
  });

  // 监听侧边栏状态全局变更通知
  ipc.on('sidebar-state-change', (event, state) => {
    console.log('AsideCard 收到侧边栏状态变更:', state);
    if (state) {
      isPlacedTop.value = state.isPlacedTop;
      openSidebar.value = state.isShrunk;
    }
  });
  // 页面加载时获取所有会话
  await getAllSessions();
  // 加载一次后端数据同步（非阻塞，不影响本地展示）
  setTimeout(syncSessionIdsFromBackend, 500);

  // 移除可能存在的旧监听器，避免重复添加（具名监听，不干扰 Index 全局未读）
  if (onAsideCardNotifyOnline) {
    ipc.removeListener('notify-online', onAsideCardNotifyOnline);
  }
  if (onAsideCardNewMessageNotify) {
    ipc.removeListener('new-message-notify', onAsideCardNewMessageNotify);
  }
  ipc.removeAllListeners('session-geo-update');
  ipc.removeAllListeners('chat365-session-loading');
  
  // 使用防抖处理高频事件，避免接口风暴
  debouncedSessionRefresh = debounce(() => {
    console.log('🔄 [AsideCard] 执行防抖后的会话刷新');
    getAllSessions();
  }, 500);

  onAsideCardNotifyOnline = (event, args) => {
    console.log('登录通知：', args);
    debouncedSessionRefresh();
  };
  onAsideCardNewMessageNotify = () => {
    debouncedSessionRefresh();
  };

  ipc.on('notify-online', onAsideCardNotifyOnline);
  ipc.on('new-message-notify', onAsideCardNewMessageNotify);

  const handleSessionGeoUpdate = (_event, payload) => {
    const payloadPlatform = String(payload?.platform || '');
    if (payloadPlatform && payloadPlatform !== props.title) return;
    const cardId = String(payload?.cardId || '');
    if (!cardId) return;
    const now = Date.now()
    const geoData = {
      ip: payload?.ip || '',
      country: payload?.country || '',
      city: payload?.city || '',
      updatedAt: now,
    }
    sessionGeoCache.value = {
      ...sessionGeoCache.value,
      [cardId]: geoData,
    };
    localStorage.setItem(geoCacheKey, JSON.stringify(sessionGeoCache.value));
    const target = conversations.find((c) => String(c.card_id || c.cardId) === cardId);
    if (target) {
      target.geo_ip = geoData.ip
      target.geo_country = geoData.country
      target.geo_city = geoData.city
      target.geo_updated_at = now
    }
  };
  ipc.on('session-geo-update', handleSessionGeoUpdate);

  const handleSessionPageLoading = (_event, payload) => {
    const cardId = String(payload?.cardId || '');
    if (!cardId) return;
    const card = conversations.find((c) => String(c.card_id || c.cardId) === cardId);
    if (!card) return;
    if (payload?.isLoading) {
      setCardPageLoading(card, true, { source: 'ipc' });
    } else {
      setCardPageLoading(card, false);
    }
  };
  ipc.on('chat365-session-loading', handleSessionPageLoading);

  geoFreshTimerId = setInterval(() => {
    geoFreshClock.value += 1
  }, 30_000)
  
  // 处理翻译设置返回后的刷新逻辑
  if (route.query.refresh === 'true') {
    // 等待会话数据加载完毕再执行
    nextTick(() => {
      const activeCard = conversations.find(card => card.active_status === 'true');
      if (activeCard) {
        handleRefresh(activeCard);
      }
      // 刷新后清除 query 参数，避免反复触发
      router.replace({ path: route.path, query: { ...route.query, refresh: undefined } });
    });
  }
});

// 在组件卸载时，移除 'notify-online' 监听器，防止内存泄漏
onUnmounted(() => {
  if (testOneTimerId != null) {
    clearInterval(testOneTimerId);
    testOneTimerId = null;
  }
  if (geoFreshTimerId != null) {
    clearInterval(geoFreshTimerId)
    geoFreshTimerId = null
  }
  if (hideWhenNoSelectionTimer != null) {
    clearTimeout(hideWhenNoSelectionTimer)
    hideWhenNoSelectionTimer = null
  }
  if (restorePinnedTimer != null) {
    clearTimeout(restorePinnedTimer)
    restorePinnedTimer = null
  }
  cardPageLoadingMaxTimers.forEach((timer) => clearTimeout(timer));
  cardPageLoadingMaxTimers.clear();
  cardPageLoadingCooldownUntil.clear();
  if (onAsideCardNotifyOnline) {
    ipc.removeListener('notify-online', onAsideCardNotifyOnline);
  }
  if (onAsideCardNewMessageNotify) {
    ipc.removeListener('new-message-notify', onAsideCardNewMessageNotify);
  }
  ipc.removeAllListeners('sidebar-state-change');
  ipc.removeAllListeners('session-geo-update');
  ipc.removeAllListeners('chat365-session-loading');
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('contextmenu', onDocumentClick)
});
// 监听 conversations：无选中时优先按用户意图恢复；无意图才 hide（主进程 intent 为最终兜底）
watch(conversations, () => {
  if (conversations.length === 0) return;

  const selectedCard = conversations.find((card) => card.active_status === 'true');
  if (selectedCard) {
    if (hideWhenNoSelectionTimer) {
      clearTimeout(hideWhenNoSelectionTimer);
      hideWhenNoSelectionTimer = null;
    }
    return;
  }

  const pinnedId = latestSelectedCardId;
  if (pinnedId) {
    if (hideWhenNoSelectionTimer) {
      clearTimeout(hideWhenNoSelectionTimer);
      hideWhenNoSelectionTimer = null;
    }
    const pinnedCard = conversations.find((card) => String(card.card_id || card.cardId) === String(pinnedId));
    if (pinnedCard) {
      scheduleRestorePinnedSelection(pinnedId);
    }
    return;
  }

  if (hideWhenNoSelectionTimer) clearTimeout(hideWhenNoSelectionTimer);
  hideWhenNoSelectionTimer = setTimeout(() => {
    hideWhenNoSelectionTimer = null;
    if (conversations.length === 0) return;
    if (conversations.some((card) => card.active_status === 'true')) return;
    if (latestSelectedCardId) return;
    console.log('没有选中卡片，设置窗体全部隐藏');
    requestHideWindow();
  }, 120);
}, { deep: true });

// 监听内部面板状态变化，管理窗口显示/隐藏
watch([importPanel, userPortraitPanel], ([newImport, newUserPortrait]) => {
  if (newImport || newUserPortrait) {
    requestHideWindow({ ignoreUserIntent: true });
  } else {
    // 关闭面板时，恢复当前选中会话的显示
    setActiveStatus();
  }
});

function requestHideWindow(options = {}) {
  return ipc.invoke(ipcApiRoute.hideWindow, options);
}

function syncUserSessionIntent(card) {
  const cardId = card?.card_id || card?.cardId;
  if (!cardId) return;
  latestSelectedCardId = cardId;
  ipc.invoke(ipcApiRoute.setUserSessionIntent, {
    platform: props.title,
    cardId,
  }).catch(() => {});
}

function restorePinnedSelection(pinnedId) {
  if (!pinnedId) return;
  conversations.forEach((c) => {
    c.active_status = String(c.card_id || c.cardId) === String(pinnedId) ? 'true' : 'false';
  });
  ipc.invoke(ipcApiRoute.selectSession, {
    cardId: pinnedId,
    platform: props.title,
    accountId,
  });
}

function scheduleRestorePinnedSelection(pinnedId) {
  if (!pinnedId) return;
  if (restorePinnedTimer) clearTimeout(restorePinnedTimer);
  restorePinnedTimer = setTimeout(() => {
    restorePinnedTimer = null;
    if (conversations.some((c) => c.active_status === 'true')) return;
    restorePinnedSelection(pinnedId);
  }, 80);
}
function resolveCardKey(card) {
  return String(card?.card_id || card?.cardId || '').trim();
}

function clearCardPageLoadingMaxTimer(cardKey) {
  if (!cardKey) return;
  const timer = cardPageLoadingMaxTimers.get(cardKey);
  if (timer) {
    clearTimeout(timer);
    cardPageLoadingMaxTimers.delete(cardKey);
  }
}

function finishCardPageLoading(card, cardKey) {
  clearCardPageLoadingMaxTimer(cardKey);
  card.loading = false;
  cardPageLoadingCooldownUntil.set(cardKey, Date.now() + CARD_PAGE_LOADING_COOLDOWN_MS);
}

/**
 * 侧栏/顶部会话卡片转圈（最多 5 秒）；不影响主进程顶部波浪线。
 * @param {{ source?: 'user' | 'ipc' }} options user=点击/刷新等主动操作；ipc=网页加载事件（带冷却防抖）
 */
function setCardPageLoading(card, isLoading, options = {}) {
  if (!card) return;
  const cardKey = resolveCardKey(card);
  if (!cardKey) return;
  const { source = 'user' } = options;

  if (!isLoading) {
    finishCardPageLoading(card, cardKey);
    return;
  }

  // 已在转圈：不重复触发，避免同一会话频繁闪动
  if (card.loading) return;

  if (source === 'ipc') {
    const cooldownUntil = cardPageLoadingCooldownUntil.get(cardKey) || 0;
    if (Date.now() < cooldownUntil) return;
  }

  card.loading = true;
  clearCardPageLoadingMaxTimer(cardKey);
  cardPageLoadingMaxTimers.set(cardKey, setTimeout(() => {
    cardPageLoadingMaxTimers.delete(cardKey);
    if (card.loading) finishCardPageLoading(card, cardKey);
  }, CARD_PAGE_LOADING_MAX_MS));
}

function clearOtherCardsPageLoading(activeCard) {
  conversations.forEach((c) => {
    if (c !== activeCard && c.loading) setCardPageLoading(c, false);
  });
}

/** 列表刷新时以用户意图纠正 active_status，避免 DB 短暂滞后 */
function applyUserIntentToSessionList(sessionList) {
  const pendingId = latestSelectedCardId;
  if (!pendingId) return sessionList;
  const hasPinned = sessionList.some((item) => String(item.card_id || item.cardId) === String(pendingId));
  if (!hasPinned) return sessionList;
  return sessionList.map((item) => {
    const card_id = item.card_id || item.cardId;
    const isActive = String(card_id) === String(pendingId);
    return {
      ...item,
      cardId: card_id,
      card_id,
      active_status: isActive ? 'true' : 'false',
    };
  });
}

// 获取所有会话数据 (本地库同步)
async function getAllSessions(options = {}) {
  const { skipSetActiveStatus = false } = options;
  const isInitial = !sessionsInitialLoaded.value;
  if (isInitial) sessionsListLoading.value = true;
  try {
    // 1. 记录当前已有的 sessionId，防止刷新时丢失后端同步的数据
    const sessionIdMap = new Map();
    conversations.forEach(c => {
      if (c.card_id && c.sessionId) {
        sessionIdMap.set(c.card_id, c.sessionId);
      }
    });

    const res = await ipc.invoke(ipcApiRoute.getSessions, { platform: props.title, accountId: accountId });
    if (res && res.data) {
      console.log('获取本地会话列表成功:', res, res.data.length);
      const sessionList = res.data.map(item => {
        let activeStatus = 'false';
        if (item.activeStatus === 1 || item.active_status === 'true' || item.active_status === true) {
          activeStatus = 'true';
        }
        
        const card_id = item.card_id || item.cardId;
        const cachedGeo = sessionGeoCache.value[String(card_id)] || {};
         console.log('获取本地会话列表成功0000:', String(item.online_status || item.onlineStatus || 'false') === 'true' || String(item.online_status || item.onlineStatus) === '1' ? 'true' : 'false');
        return {
          ...item,
          cardId: card_id,
          card_id: card_id,
          // 2. 优先从内存 Map 中恢复已同步的 sessionId，其次使用本地库中的值
          sessionId: sessionIdMap.get(card_id) || item.session_id || item.sessionId,
          active_status: activeStatus,
          online_status: String(item.online_status || item.onlineStatus || 'false') === 'true' || String(item.online_status || item.onlineStatus) === '1' ? 'true' : 'false',
          show_badge: String(item.show_badge || 'false'),
          unread_count: item.unread_count || 0,
          geo_ip: cachedGeo.ip || '',
          geo_country: cachedGeo.country || '',
          geo_city: cachedGeo.city || '',
          geo_updated_at: Number(cachedGeo.updatedAt) || 0,
        };
      });
     
      const mergedList = applyUserIntentToSessionList(sortSessionList(sessionList));
      conversations.splice(0, conversations.length, ...mergedList);
      syncPlatformSessions(props.title, mergedList);
      if (!skipSetActiveStatus && !latestSelectedCardId) {
        setActiveStatus();
      }
    }
  } catch (error) {
    console.error('获取所有会话出错:', error);
  } finally {
    if (isInitial) {
      sessionsListLoading.value = false;
      sessionsInitialLoaded.value = true;
    }
  }
}

// 异步从后端同步 sessionId 等扩展字段 (低频调用)
async function syncSessionIdsFromBackend() {
  console.log('🚀 [AsideCard] 开始从后端同步会话完整数据...');
  return get('/app/session/list', {
    params: {
      pageSize: 1000,
      page: 1,
      platform: props.title,
      accountId: accountId
    }
  }).then(res => {
    // 兼容后端不同响应结构 (res.data 直接是数组，或 res.data.list 是数组)
    const backendSessions = Array.isArray(res.data) ? res.data : (res.data && Array.isArray(res.data.list) ? res.data.list : []);
    
    if (backendSessions.length > 0) {
      console.log('✅ 从后端同步会话成功，数量:', backendSessions.length);
      backendSessions.forEach(backendCard => {
        // 尝试通过 cardId 或 card_id 匹配
        const bCardId = backendCard.cardId || backendCard.card_id;
        const localCard = conversations.find(c => String(c.card_id) === String(bCardId));
        if (localCard) {
          localCard.sessionId = backendCard.id || backendCard.sessionId;
          console.log(`🔗 [AsideCard] 已成功为本地卡片 ${bCardId} 关联后端 sessionId: ${localCard.sessionId}`);
        } else {
          console.warn(`⚠️ [AsideCard] 未在本地列表中找到匹配的后端卡片 ID: ${bCardId}`);
        }
      });
    } else {
      console.warn('⚠️ [AsideCard] 后端返回会话列表为空');
    }
    return backendSessions;
  }).catch(err => {
    console.error('❌ 从后端获取会话列表失败:', err);
    throw err;
  });
}
//根据平台获取默认头像
const getplatformDefaultIcon =( platform) => { 
  const map = {  
    'WhatsApp': whatsappDefaultIcon,
    'FaceBook': facebookDefaultIcon,
    'Zalo': zaloDefaultIcon,
  }
  return map[platform] || defaultAvatar //return map[platform] || defaultAvatar
}
// 设置选中的卡片索引
function setActiveStatus() {
  console.log('--------setActiveStatus-conversations--------', conversations);
  const activeCardIndex = conversations.findIndex((card) => card.active_status==='true');
  selectedCardIndex.value = activeCardIndex !== -1 ? activeCardIndex : null;
  const activeCard = conversations.find((card) => card.active_status==='true');
  console.log('setActiveStatus-activeCard', activeCard,activeCardIndex);
  emits('active-card-change', activeCard || null, ACTIVE_CARD_CHANGE_PHASE.SYNC);
  
  if (activeCard) {
    setCardPageLoading(activeCard, true, { source: 'user' });
    ipc.invoke(ipcApiRoute.selectSession, {cardId:activeCard.card_id, platform:props.title, accountId: accountId}).then(res => {
      if (!res?.status && res?.message) {
        showSessionNetworkNotification(res.message);
      }
    }).catch((error) => {
      showSessionNetworkNotification(error?.message || '恢复会话显示失败，请重试');
    }).finally(() => {
      setCardPageLoading(activeCard, false);
    });
  }
}
const cancelClick = ()=>{
  emits('open-settings', null);
}
// 添加新会话
function addConversation() {
  emits('open-settings', { isEdit: false });
}
// 控制并发数的辅助函数
const asyncPool = async (poolLimit, array, iteratorFn) => {
  const ret = []; // 存储所有任务的结果
  const executing = []; // 当前正在执行的任务

  for (const item of array) {
    const p = Promise.resolve().then(() => iteratorFn(item)); // 创建一个新的任务
    ret.push(p); // 保存这个任务的结果

    // 如果任务数达到了并发上限，则等待一个任务完成
    if (poolLimit <= array.length) {
      const e = p.then(() => executing.splice(executing.indexOf(e), 1));
      executing.push(e);
      if (executing.length >= poolLimit) {
        await Promise.race(executing); // 等待最先完成的任务
      }
    }
  }

  return Promise.all(ret); // 等待所有任务完成
};

// 打开所有会话（限制每次并发 5 个）
const openAll = async () => {
  activeButtonLoading.value = true;

  // 定义每个会话初始化的操作
  const initSessionForCard = async (card) => {
    setCardPageLoading(card, true, { source: 'user' });
   console.log('wwww', card);
   
    try {
      const res = await ipc.invoke(ipcApiRoute.initSession, { platform: props.title, cardId: card.card_id, accountId: accountId });

      if (res.status) {
        console.log(`会话 ${card.card_id} 初始化成功:`, res.message);
      } else {
        console.warn(`会话 ${card.card_id} 初始化失败:`, res.message);
      }
    } catch (error) {
      console.error(`会话 ${card.card_id} 初始化过程中出错:`, error.message);
    } finally {
      setCardPageLoading(card, false);
    }
  };

  // 使用 asyncPool 函数限制并发数为 5
  await asyncPool(5, conversations, initSessionForCard);

  // 所有会话初始化完毕，关闭按钮的加载状态
  activeButtonLoading.value = false; 
};

// 选择卡片
function selectCard(index, card) {
  card.show_badge = 'false';
  patchSession({
    cardId: card.card_id || card.cardId,
    platform: props.title,
    showBadge: false,
  });
  syncUserSessionIntent(card);
  const requestId = ++selectRequestSeq;
  return new Promise((resolve) => {
    if (card.active_status === 'true') {
      emits('active-card-change', card, ACTIVE_CARD_CHANGE_PHASE.RESELECT);
      ipc.invoke(ipcApiRoute.selectSession, {
        cardId: card.card_id,
        platform: props.title,
        accountId: accountId,
      }).then((res) => {
        if (!res?.status && res?.message) {
          showSessionNetworkNotification(res.message);
        }
      }).catch((error) => {
        showSessionNetworkNotification(error?.message || '恢复会话显示失败，请重试');
      });
      resolve();
      return;
    }
    clearOtherCardsPageLoading(card);
    setCardPageLoading(card, true, { source: 'user' });

    const targetId = String(card.card_id || card.cardId);
    conversations.forEach((c) => {
      c.active_status = String(c.card_id || c.cardId) === targetId ? 'true' : 'false';
    });

    // 更新选中的卡片索引
    selectedCardIndex.value = index;

    // 点击即通知父组件（不必等 selectSession 完成），便于 FaceBook 等立刻关抽屉、清状态
    emits('active-card-change', card, ACTIVE_CARD_CHANGE_PHASE.IMMEDIATE);

    ipc.invoke(ipcApiRoute.selectSession, { cardId: card.card_id, platform: props.title, accountId: accountId })
        .then((res) => {
          setCardPageLoading(card, false);
          if (!res?.status && res?.message) {
            showSessionNetworkNotification(res.message);
          }
          const isStale = requestId !== selectRequestSeq || latestSelectedCardId !== card.card_id;
          if (isStale) {
            if (!correctingSelection && latestSelectedCardId) {
              correctingSelection = true;
              ipc.invoke(ipcApiRoute.selectSession, {
                cardId: latestSelectedCardId,
                platform: props.title,
                accountId: accountId,
              }).finally(() => {
                correctingSelection = false;
              });
            }
            resolve();
            return;
          }
          emits('active-card-change', card, ACTIVE_CARD_CHANGE_PHASE.SETTLED);
          resolve();
        })
        .catch((error) => {
          console.error('选择卡片时出错:', error);
          setCardPageLoading(card, false);
          showSessionNetworkNotification(error?.message || '切换会话失败，请检查网络或代理后重试');
          resolve();
        });
  });
}

const selectAndRefreshCard = async (cardId) => {
  syncUserSessionIntent({ card_id: cardId });
  await getAllSessions({ skipSetActiveStatus: true });
  const index = conversations.findIndex(c => c.card_id === cardId || c.cardId === cardId);
  if (index === -1) return;
  await selectCard(index, conversations[index]);
};

defineExpose({
  getAllSessions,
  setActiveStatus,
  hideWindow: (options = {}) => requestHideWindow({ ignoreUserIntent: true, ...options }),
  selectAndRefreshCard
});
// 处理设置按钮点击
async function handleSetting(card) {
    console.log('处理设置按钮点击', card);
    
    // 如果 sessionId 为空，尝试紧急同步一次
    if (!card.sessionId) {
      console.warn('⚠️ [AsideCard] handleSetting sessionId 为空，尝试紧急同步...');
      try {
        await syncSessionIdsFromBackend();
      } catch (e) {
        console.error('紧急同步失败:', e);
      }
    }
    
  emits('open-settings', { isEdit: true, card: card });
}

// 导入联系人被点击
function importContacts(card) {
  importPanel.value = true
  const platform = card.platform;
  const cardId = card.card_id;
  importPanelData.value = {platform, cardId};
}
// 用户画像按钮被点击
function userPortrait(card) {
  userPortraitPanel.value = true
  const platform = card.platform;
  const cardId = card.card_id;
  userPortraitPanelData.value = {platform, cardId};
}
// 处理刷新按钮点击
async function handleRefresh(card) {
  setCardPageLoading(card, true, { source: 'user' });
  const args = { cardId: card.card_id || card.cardId, platform: props.title, accountId: accountId };
  ipc
    .invoke(ipcApiRoute.refreshSession, args)
    .then((res) => {
      if (res.status) {
        console.log('刷新成功：', res);
      } else {
        console.log('刷新失败：', res);
        showSessionNetworkNotification(res?.message || '刷新失败，请重试');
      }
    })
    .catch((error) => {
      console.error('刷新会话时出错:', error);
      showSessionNetworkNotification(error?.message || '刷新会话失败，请检查网络或代理后重试');
    })
    .finally(() => {
      setCardPageLoading(card, false);
    });
}

async function reopenSessionAfterBackup(card) {
  const args = {
    cardId: card.card_id || card.cardId,
    platform: props.title,
    accountId,
  };
  try {
    await ipc.invoke(ipcApiRoute.refreshSession, args);
  } catch (error) {
    console.error('导出/导入后重新打开会话失败:', error);
  }
}

function resetSleepingCardVisualState(targetCard) {
  if (!targetCard) return;
  // 休眠保留 avatar_url，由 CSS avatar--offline 置灰展示
  targetCard.unread_count = 0;
  targetCard.show_badge = 'false';
  targetCard.online_status = 'false';
  patchSession({
    cardId: targetCard.card_id || targetCard.cardId,
    platform: props.title,
    count: 0,
    showBadge: false,
  });
}

async function handleSleepSession(card) {
  try {
    const confirmRes = await ipc.invoke(ipcApiRoute.showConfirmDialog, {
      title: '休眠会话',
      message: '休眠会关闭会话，是否继续？',
      confirmText: '继续休眠',
      cancelText: '取消',
      width: 430,
      height: 0,
    });
    if (!confirmRes?.status || !confirmRes?.data) {
      return;
    }

    setCardPageLoading(card, true, { source: 'user' });
    try {
      const res = await ipc.invoke(ipcApiRoute.sleepSession, { 
        cardId: card.card_id || card.cardId,
      });
      if (!res?.status) {
        Notification.message({ message: res?.message || '休眠会话失败', type: 'error' });
        return;
      }
      Notification.message({ message: res?.message || '会话已休眠', type: 'success' });
      await getAllSessions({ skipSetActiveStatus: true });
      const cardId = String(card.card_id || card.cardId || '');
      const refreshedCard = conversations.find((item) => String(item.card_id || item.cardId || '') === cardId);
      resetSleepingCardVisualState(refreshedCard || card);
    } catch (error) {
      Notification.message({ message: error?.message || '休眠会话失败', type: 'error' });
    } finally {
      setCardPageLoading(card, false);
    }
  } catch (error) {
    Notification.message({ message: error?.message || '打开确认框失败', type: 'error' });
  }
  
}

async function handleRemarkSession(card) {
  const currentName = String(card?.card_name || card?.cardName || '').trim();
  try {
    const inputRes = await ipc.invoke(ipcApiRoute.showInputDialog, {
      title: '备注会话',
      message: '',
      inputValue: currentName,
      inputPlaceholder: '请输入会话名称',
      confirmText: '保存备注',
      cancelText: '取消',
      requiredMessage: '会话名称不能为空',
      width: 460,
      height: 252,
    });
    if (!inputRes?.status || inputRes?.action !== 'confirm') {
      return;
    }

    const nextName = String(inputRes?.data || '').trim();
    if (!nextName) {
      Notification.message({ message: '会话名称不能为空', type: 'error' });
      return;
    }

    setCardPageLoading(card, true, { source: 'user' });
    try {
      const res = await ipc.invoke(ipcApiRoute.remarkSessionName, {
        cardId: card.card_id || card.cardId,
        name: nextName,
      });
      if (!res?.status) {
        Notification.message({ message: res?.message || '会话备注失败', type: 'error' });
        return;
      }
      Notification.message({ message: res?.message || '会话备注已更新', type: 'success' });
      await getAllSessions({ skipSetActiveStatus: true });
    } catch (error) {
      Notification.message({ message: error?.message || '会话备注失败', type: 'error' });
    } finally {
      setCardPageLoading(card, false);
    }
  } catch (error) {
    Notification.message({ message: error?.message || '打开备注对话框失败', type: 'error' });
  }
}

async function handleExportSession(card) {
  try {
    const confirmRes = await ipc.invoke(ipcApiRoute.showConfirmDialog, {
      title: '会话登录备份',
      message: '注意：仅作为备份使用，不要用于多会话同时打开，避免登录失效。导出过程，会暂停当前会话，以便备份数据，是否继续？',
      confirmText: '继续备份',
      cancelText: '取消',
      width: 460,
      height: 0,
    });
    if (!confirmRes?.status || !confirmRes?.data) {
      return;
    }

    setCardPageLoading(card, true, { source: 'user' });
    try {
      const res = await ipc.invoke(ipcApiRoute.exportSessionBackup, {
        cardId: card.card_id || card.cardId,
        platform: props.title,
      });
      if (!res?.status) {
        Notification.message({ message: res?.message || '导出会话信息失败', type: 'error' });
        return;
      }
      Notification.message({ message: res?.message || '会话信息导出成功', type: 'success' });
      await reopenSessionAfterBackup(card);
    } catch (error) {
      Notification.message({ message: error?.message || '导出会话信息失败', type: 'error' });
    } finally {
      setCardPageLoading(card, false);
    }
  } catch (error) {
    Notification.message({ message: error?.message || '打开确认框失败', type: 'error' });
  }
}

async function handleImportSession(card) {
  try {
    const confirmRes = await ipc.invoke(ipcApiRoute.showConfirmDialog, {
      title: '会话登录恢复',
      message: '注意：请核对平台，必须在未登录会话恢复；不要在多个会话同时恢复，避免登录失效。恢复后，会覆盖当前登录态，并重开会话，是否继续？',
      confirmText: '继续恢复',
      cancelText: '取消',
      width: 480,
      height: 0,
    });
    if (!confirmRes?.status || !confirmRes?.data) {
      return;
    }

    setCardPageLoading(card, true, { source: 'user' });
    try {
      const res = await ipc.invoke(ipcApiRoute.importSessionBackup, {
        cardId: card.card_id || card.cardId,
        platform: props.title,
      });
      if (!res?.status) {
        Notification.message({ message: res?.message || '导入会话信息失败', type: 'error' });
        return;
      }
      Notification.message({ message: res?.message || '会话信息导入成功', type: 'success' });
      if (res?.data?.requiresRelaunch) {
        const restartConfirmRes = await ipc.invoke(ipcApiRoute.showConfirmDialog, {
          title: '需要重启软件',
          message: `${props.title} 导入后需要重启软件，新的登录态和本地存储才能完整生效，是否现在重启？`,
          confirmText: '立即重启',
          cancelText: '稍后重启',
          width: 460,
          height: 0,
        });
        if (restartConfirmRes?.status && restartConfirmRes?.data) {
          const restartRes = await ipc.invoke(ipcApiRoute.restartApplication, {});
          if (!restartRes?.status) {
            Notification.message({ message: restartRes?.message || '重启软件失败，请手动重启', type: 'error' });
          }
        } else {
          Notification.message({ message: `${props.title} 已导入，请重启软件后再检查登录状态`, type: 'warning' });
        }
        return;
      }
      await reopenSessionAfterBackup(card);
    } catch (error) {
      Notification.message({ message: error?.message || '导入会话信息失败', type: 'error' });
    } finally {
      setCardPageLoading(card, false);
    }
  } catch (error) {
    Notification.message({ message: error?.message || '打开确认框失败', type: 'error' });
  }
}
// 处理打开/关闭侧边栏
const handleShrink=() => {
  openSidebar.value= !openSidebar.value
  ipc.invoke(ipcApiRoute.changeSidebarWidth, { isShrunk: openSidebar.value });
}
// 处理关闭按钮点击
async function handleClose(card) {
  console.log('删除', card)
  try {
    const confirmRes = await ipc.invoke(ipcApiRoute.showConfirmDialog, {
      title: t('aside.deleteSession'),
      message: t('aside.deleteConfirm'),
      confirmText: '确认删除',
      cancelText: '取消',
      width: 420,
      height: 0,
    });
    if (!confirmRes?.status || !confirmRes?.data) {
      return;
    }

    setCardPageLoading(card, true, { source: 'user' });
    
    // 如果 sessionId 为空，尝试紧急同步一次
    if (!card.sessionId) {
      console.warn('⚠️ [AsideCard] sessionId 为空，尝试删除前同步...');
      try {
        await syncSessionIdsFromBackend();
      } catch (e) {
        console.error('紧急同步失败:', e);
      }
    }

    ipc.invoke(ipcApiRoute.deleteSession, { platform: props.title, cardId: card.cardId, accountId: accountId }).then(async (res) => {
      if (!res?.status) {
        setCardPageLoading(card, false);
        Notification.message({ message: res?.message || '删除会话失败', type: 'error' });
        return;
      }

      if (String(latestSelectedCardId) === String(card.cardId || card.card_id)) {
        latestSelectedCardId = null;
      }

      const finishLocalRefresh = async () => {
        Notification.message({ message: t('aside.deleteSuccess'), type: 'success' });
        // 本地库已删除，先刷新列表再恢复选中态；勿在此处 setActiveStatus，否则会选中仍留在内存中的已删会话
        await getAllSessions();
      };

      if (!card.sessionId) {
        console.warn('⚠️ [AsideCard] sessionId 为空，跳过后端删除，仅刷新本地列表');
        await finishLocalRefresh();
        setCardPageLoading(card, false);
        return;
      }

      try {
        const delRes = await del(`/app/session/${card.sessionId}`);
        if (delRes.code === 200) {
          await finishLocalRefresh();
        } else {
          Notification.message({ message: delRes?.msg || '后端删除会话失败', type: 'error' });
        }
      } catch (error) {
        Notification.message({ message: error?.message || '后端删除会话失败', type: 'error' });
      } finally {
        setCardPageLoading(card, false);
      }
    });
  } catch (error) {
    Notification.message({ message: error?.message || '打开确认框失败', type: 'error' });
  }
}
// 会话栏置于顶部（仅切换侧边栏横排布局，不改变会话排序）
function sessionPlacedTop() {
  isPlacedTop.value = true;
  ipc.invoke(ipcApiRoute.changeSidebarLayout, { isPlacedTop: true });
  emits('layout-change', true);
}

// 置于左侧
function placedLeft() {
  isPlacedTop.value = false;
  ipc.invoke(ipcApiRoute.changeSidebarLayout, { isPlacedTop: false });
  emits('layout-change', false);
}

let testOneTimerId = null;
const testOneRunning = ref(false);

const onTestOneClick = () => {
  if (testOneTimerId != null) {
    clearInterval(testOneTimerId);
    testOneTimerId = null;
    testOneRunning.value = false;
    return;
  }
  testOneRunning.value = true;
  void getAllSessions();
  testOneTimerId = window.setInterval(() => {
    void getAllSessions();
  }, 5000);
};

const onTestTwoClick = async () => {
  try {
    console.log('[AsideCard] conversations', JSON.parse(JSON.stringify(conversations)));
    console.log('--------------------------------------------');
    const activeRes = await ipc.invoke(ipcApiRoute.getActiveSessionInfo, {
      platform: props.title,
      accountId,
    });
    if (activeRes?.lines?.length) {
      activeRes.lines.forEach((line) => console.log('[activeSession]', line));
    } else {
      console.log('[activeSession]', activeRes);
    }
    console.log('--------------------------------------------');
    const res = await ipc.invoke(ipcApiRoute.dumpViewsMapInfo);
    if (res?.lines?.length) {
      res.lines.forEach((line) => console.log('[viewsMap]', line));
    } else {
      console.log('[viewsMap]', res);
    }
  } catch (error) {
    console.error('[AsideCard] debug session info failed', error);
  }
};
</script>
<template>
  <div v-if="!isPlacedTop" class="sidebar" :class="{'sidebar-shrink': openSidebar}">
    <!-- 顶部标题和按钮 -->
    <div class="header">
      <div class="header-shrink">
         <span v-if="!openSidebar" class="header-title-text">{{ title }}</span>
         <span v-else class="header-title-text" style="font-size: 14px; color: #00b66f; margin-left: 5px;">Wha...</span>
        <span class="shrink" @click="handleShrink" :class="{'is-active': openSidebar}">
            <i class="iconfont icon-shrink"></i>
        </span>
      </div>
      
      <div class="header-actions" :class="{'is-shrunk': openSidebar}">
          <el-button :loading="addLoading" size="default" @click="addConversation" type="success" class="header-btn btn-new" :title="openSidebar ? t('aside.newSession') : ''">
            <el-icon><Plus /></el-icon>
            <span v-if="!openSidebar">{{ t('aside.newSession') || '新建' }}</span>
            <span v-else>新建</span>
          </el-button>
          
          <el-button :loading="activeButtonLoading" size="default" @click="openAll" type="primary" class="header-btn btn-start" :title="openSidebar ? t('aside.startAll') : ''">
            <el-icon><SwitchButton/></el-icon>
            <span v-if="!openSidebar">{{ t('aside.startAll') || '启动' }}</span>
            <span v-else>启动</span>
          </el-button>
      </div>
    </div>
    
    <!-- 会话列表 -->
    <div
        class="conversation-list"
        ref="conversationListRef"
        v-loading="sessionsListLoading"
        :element-loading-text="t('aside.loadingSessions')"
    >
      <div
          v-for="(card, index) in conversations"
          :key="card.card_id"
          :data-chat365-card-id="card.card_id"
          :data-chat365-card-selected="card.active_status === 'true' ? 'true' : 'false'"
          :class="{
            'selected-card': card.active_status === 'true',
            'is-shrunk': openSidebar,
            'drag-over': dragOverIndex === index && dragFromIndex !== null && dragFromIndex !== index,
            'is-dragging': dragFromIndex === index,
            'is-displaced': avatarDrag.moved && dragFromIndex !== null && dragFromIndex !== index && getCardDragStyle(index),
          }"
          :style="getCardDragStyle(index)"
          class="conversation-card"
          v-loading="card.loading ?? false"
          element-loading-custom-class="session-card-loading-mask"
          @click="onCardClick(index, card)"
          @contextmenu="onCardContextMenu($event, card)"
      >
        <div
          class="card-avatar-area"
          @click.stop
          @pointerdown="onAvatarPointerDown($event, index, card)"
          @pointermove="onAvatarPointerMove($event, index)"
          @pointerup="onAvatarPointerUp($event, index, card)"
          @pointercancel="onAvatarPointerUp($event, index, card)"
          @dragstart.prevent.stop
        >
          <el-badge
              v-if="card.unread_count > 0 || card.show_badge === 'true'"
              :value="getCardUnreadBadgeValue(card)"
              :is-dot="isCardUnreadDot(card)"
              type="danger"
          >
            <div class="avatar-wrapper" @dragstart.prevent.stop>
              <el-avatar
                v-if="card.avatar_url"
                :src="card.avatar_url"
                class="avatar"
                :class="{ 'avatar--offline': card.online_status !== 'true' }"
                draggable="false"
              />
              <el-avatar v-else class="avatar">
                 <img class="avatar-img" draggable="false" :src="card.online_status === 'true' ? getplatformDefaultIcon(props.title) : defaultAvatar" />
              </el-avatar>
              <span class="online-status" :class="{'online-status-online': card.online_status==='true'}"></span>
            </div>
          </el-badge>
          <!-- 当没有未读提醒时 -->
          <template v-else>
            <div class="avatar-wrapper" @dragstart.prevent.stop>
              <el-avatar
                v-if="card.avatar_url"
                :src="card.avatar_url"
                class="avatar"
                :class="{ 'avatar--offline': card.online_status !== 'true' }"
                draggable="false"
              />
              <el-avatar v-else class="avatar">
                <img class="avatar-img" draggable="false" :src="card.online_status === 'true' ? getplatformDefaultIcon(props.title) : defaultAvatar" />
              </el-avatar>
              <span class="online-status" :class="{'online-status-online': card.online_status==='true'}"></span>
            </div>
          </template>
          <!-- 折叠下的名字 -->
          <div v-if="openSidebar" class="shrunk-label">
            {{ card.card_name || 'Master' }}
          </div>
        </div>
        
        <div class="card-content-area" v-if="!openSidebar">
           <div class="card-title-row">
             <span class="title">{{ card.card_name || card.card_name === '' ? card.card_name : props.title }}</span>
             <div @mousedown.stop.prevent="onCardContextMenu($event, card)" class="more-options">
               <span class="more-dots">
                 <span class="dot"></span>
                 <span class="dot"></span>
                 <span class="dot"></span>
               </span>
               <!---->
              </div>
           </div>
           
           <div class="subtitle-phone" v-if="card.my_phone">{{ card.my_phone}}</div>
           <div
             class="subtitle-ip"
             :class="{ 'subtitle-ip--fresh': isSessionGeoFresh(card) }"
             v-if="card.geo_ip"
             :title="card.geo_ip"
           >{{ card.geo_ip }}</div>
           <div
             class="subtitle-geo"
             :class="{ 'subtitle-geo--fresh': isSessionGeoFresh(card) }"
             v-if="card.geo_ip"
           >{{ card.geo_country || '-' }} {{ card.geo_city || '' }}</div>
           <div
             v-if="card.geo_ip && isSessionGeoFresh(card)"
             class="subtitle-geo-age"
           >{{ formatGeoUpdatedHint(card) }}</div>
           <div class="subtitle-desc" v-if="card.my_phone">{{ props.title }}</div>
           
        </div>
      </div>
    </div>

    <!-- 导入联系人面板 -->
    <ContactImporter
        v-model:visible="importPanel"
        :card-data="importPanelData"
    />

    <!-- 用户画像面板 -->
    <UserPortrait
        v-model:visible="userPortraitPanel"
        :card-data="userPortraitPanelData"
    />
    
    <div class="footer" :class="{'footer-shrink': openSidebar }" >
      <div class="aside-test-debug-bar" style="display: none;">
        <el-button size="small" :type="testOneRunning ? 'danger' : 'warning'" @click="onTestOneClick">
          {{ testOneRunning ? '停止测试一' : '测试一' }}
        </el-button>
        <el-button size="small" type="info" @click="onTestTwoClick">测试二</el-button>
      </div>
      <div @click="sessionPlacedTop" class="place-top-btn" :class="{'shrunk-btn': openSidebar}">
         <i class="iconfont icon-top-bar" :class="{'shrunk-icon': openSidebar}"></i>
         <span v-if="!openSidebar">会话置于顶部</span>
      </div>
    </div>
  </div>

  <div v-else class="sidebar-top">
    <!-- Main large actions -->
    <div class="top-main-actions">
      <el-button :loading="addLoading" size="default" @click="addConversation" type="success" class="top-main-btn btn-new">
        <el-icon><Plus /></el-icon> <span>新建会话</span>
      </el-button>
      <el-button :loading="activeButtonLoading" size="default" @click="openAll" type="primary" class="top-main-btn btn-start">
        <el-icon><SwitchButton/></el-icon> <span>一键启动</span>
      </el-button>
    </div>

    <div
        class="conversation-list-horizontal"
        ref="conversationListRef"
        v-loading="sessionsListLoading"
        :element-loading-text="t('aside.loadingSessions')"
    >
      <div 
        v-for="(card, index) in conversations" 
        :key="card.card_id"
        class="horizontal-card"
        :data-chat365-card-id="card.card_id"
        :data-chat365-card-selected="card.active_status === 'true' ? 'true' : 'false'"
        :class="{
          'selected-card': card.active_status === 'true',
          'drag-over': dragOverIndex === index && dragFromIndex !== null && dragFromIndex !== index,
          'is-dragging': dragFromIndex === index,
          'is-displaced': avatarDrag.moved && dragFromIndex !== null && dragFromIndex !== index && getCardDragStyle(index),
        }"
        :style="getCardDragStyle(index)"
        v-loading="card.loading ?? false"
        element-loading-custom-class="session-card-loading-mask"
        @click="onCardClick(index, card)"
        @contextmenu="onCardContextMenu($event, card)"
      >
        <el-badge
          v-if="card.unread_count > 0 || card.show_badge === 'true'"
          :value="getCardUnreadBadgeValue(card)"
          :is-dot="isCardUnreadDot(card)"
          type="danger"
        >
          <div
            class="avatar-wrapper-horiz"
            @click.stop
            @pointerdown="onAvatarPointerDown($event, index, card)"
            @pointermove="onAvatarPointerMove($event, index)"
            @pointerup="onAvatarPointerUp($event, index, card)"
            @pointercancel="onAvatarPointerUp($event, index, card)"
            @dragstart.prevent.stop
          >
            <el-avatar
              v-if="card.avatar_url"
              :size="36"
              class="avatar-row"
              :class="{ 'avatar--offline': card.online_status !== 'true' }"
              :src="card.avatar_url"
              draggable="false"
            />
            <el-avatar v-else  class="avatar-row" :size="36">
               <img class="avatar-img" draggable="false" :src="card.online_status === 'true' ? getplatformDefaultIcon(props.title) : defaultAvatar" />
            </el-avatar>
            <span class="online-status" :class="{'online-status-online': card.online_status==='true'}"></span>
          </div>
        </el-badge>
        <!-- 当没有未读提醒时 -->
        <template v-else>
          <div
            class="avatar-wrapper-horiz"
            @click.stop
            @pointerdown="onAvatarPointerDown($event, index, card)"
            @pointermove="onAvatarPointerMove($event, index)"
            @pointerup="onAvatarPointerUp($event, index, card)"
            @pointercancel="onAvatarPointerUp($event, index, card)"
            @dragstart.prevent.stop
          >
            <el-avatar
              v-if="card.avatar_url"
              class="avatar-row"
              :class="{ 'avatar--offline': card.online_status !== 'true' }"
              :size="36"
              :src="card.avatar_url"
              draggable="false"
            />
            <el-avatar v-else class="avatar-row" :size="36">
              <img class="avatar-img " draggable="false" :src="card.online_status === 'true' ? getplatformDefaultIcon(props.title) : defaultAvatar" />
            </el-avatar>
            <span class="online-status" :class="{'online-status-online': card.online_status === 'true'}"></span>
          </div>
        </template>
             <!-- 折叠下的名字 -->
          <div class="shrunk-label">
            {{ card.card_name || 'Master' }}
          </div>
      </div>
    </div>


      <!-- rightactions stacked -->
    <div class="top-stacked-actions">
      <div class="top-outline-btn" @click="placedLeft">
         <i class="iconfont icon-sidebar" style="margin-right:2px; font-size: 14px;"></i> 置于左侧
      </div>
      <div class="top-outline-btn" @click="openAll">
         <i class="iconfont icon-expand" style="margin-right:2px; font-size: 14px;"></i> 展开全部
      </div>
    </div>

  </div>
</template>

<style scoped>
/* 侧边栏全局与基础结构 */
.sidebar {
  width: 265px;
  padding: 0px 0px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: width 0.3s ease;
  position: relative;
  height: 100%;
  background-color: #ebf3f9; /* 淡蓝色背景 */
  box-sizing: border-box;
}
.sidebar-shrink { 
  width: 100px;
  padding: 15px 10px;
}

/* 顶部 Header */
.header {
  margin-bottom: 0px;
  display: flex;
  flex-direction: column;
  padding: 15px 12px 0px 12px;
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

/* 按钮组区块 */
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
.btn-start {
  background-color: #2b91ff !important;
  color: white;
  padding: 12px !important;
  margin-left: 0 !important;
}
.btn-start:hover {
  background-color: #227be0 !important;
}
.header-actions.is-shrunk .header-btn {
  width: 100% !important;
  margin-left: 0 !important;
  margin-top: 0 !important;
  padding: 0;
  display: flex;
  justify-content: center;
}

/* 消息列表容器 */
.conversation-list {
  flex-grow: 1;
  overflow-y: auto;
  max-height: calc(100vh - 210px);
  padding: 12px;
  border-radius: 6px;
}
.conversation-list::-webkit-scrollbar {
  width: 4px;
}
.conversation-list::-webkit-scrollbar-thumb {
  background-color: #d1d9e2;
  border-radius: 4px;
}

/* 卡片样式 */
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
  transition: background-color 0.2s ease, box-shadow 0.2s ease;
  background-color: transparent;
  min-width: 0;
  overflow: hidden;

  border-bottom: 1px solid #D3D9DF;
}
.conversation-card.drag-over {
  border-top: 2px solid #2b91ff;
}
.conversation-card.is-displaced,
.horizontal-card.is-displaced {
  transition: transform 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease;
}
.conversation-card.is-dragging,
.horizontal-card.is-dragging {
  opacity: 0.92;
  z-index: 10;
  box-shadow: 0 10px 24px rgba(43, 145, 255, 0.18);
  transition: none;
  pointer-events: none;
  will-change: transform;
}
.conversation-card:hover {
  background-color: rgba(255, 255, 255, 0.4);   
  border-radius: 12px;
}
.conversation-card.selected-card {
  background-color: #ffffff;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
  border: 1px solid transparent;
  border-bottom: 1px solid transparent;
  border-radius: 12px;
}
.conversation-card.is-shrunk {
  flex-direction: column;
  align-items: center;
  padding: 12px 6px;
}

/* 卡片转圈遮罩不挡点击；顶部波浪线由主进程独立控制 */
:deep(.session-card-loading-mask) {
  pointer-events: none;
}

/* 卡片内部结构 */
.card-avatar-area {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex-shrink: 0;
  border-radius: 8px;
  cursor: move;
  touch-action: none;
}
.conversation-card.is-dragging .card-avatar-area,
.card-avatar-area:active {
  cursor: move;
}
.card-content-area {
  margin-left: 12px;
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-width: 0;
  overflow: hidden;
  align-items: flex-start;
}
.avatar {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  position: relative;
 background-color: transparent;
  -webkit-user-drag: none;
}
/* 有头像 URL 且离线：保留原图，仅置灰 */
.avatar--offline {
  filter: grayscale(100%);
  opacity: 0.72;
}
.avatar-img { 
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
  -webkit-user-drag: none;
  user-select: none;
}
.avatar-wrapper {
  position: relative;
  display: inline-block;
  line-height: normal;
}
.online-status {
  position: absolute;
  bottom: 0px;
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

/* 右侧文本区域 */
.card-title-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  width: 100%;
  align-self: stretch;
  margin-bottom: 2px;
}
.title {
  font-size: 15px;
  font-weight: 500;
  color: #26A3FF;
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  /* flex: 1; */
}

/* ...更多操作按钮 */
.more-options {
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  transition: all 0.2s ease;
  flex-shrink: 0;
  margin-left: 4px;
}

.more-options:hover {
  background-color: rgba(0, 0, 0, 0.06);
}

.more-options:active {
  background-color: rgba(0, 0, 0, 0.1);
  transform: scale(0.92);
}

.more-dots {
  display: flex;
  gap: 2px;
  align-items: center;
  justify-content: center;
  color: #b0c0ce;
  pointer-events: none;
}
.dot {
  width: 4px;
  height: 4px;
  background-color: #b0c0ce;
  border-radius: 50%;
  transition: background-color 0.3s ease;
}
.more-options:hover .dot {
  background-color: #6a7178;
}

.subtitle-phone {
  font-size: 13px;
  color: #afb1b4;
  margin-bottom: 2px;
  align-self: flex-start;
  width: 100%;
  text-align: left;
}
.subtitle-desc {
  font-size: 12px;
  color: #6a7178;
  align-self: flex-start;
  width: 100%;
  text-align: left;
}
.subtitle-ip {
  font-size: 12px;
  color: #4b5563;
  line-height: 1.35;
  display: block;
  align-self: stretch;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}
.subtitle-geo {
  font-size: 12px;
  color: #7a8088;
  line-height: 1.35;
  align-self: flex-start;
  width: 100%;
  text-align: left;
}
/* session-geo-update 推送的新数据（非列表加载时的本地缓存展示） */
.subtitle-ip--fresh {
  color: #0d9f54;
  font-weight: 500;
}
.subtitle-geo--fresh {
  color: #12b35f;
  font-weight: 500;
}
.subtitle-geo-age {
  font-size: 11px;
  color: #12b35f;
  line-height: 1.3;
  margin-top: 2px;
  opacity: 0.92;
  align-self: flex-start;
  width: 100%;
  text-align: left;
}

/* 底部功能区 */
.footer { 
  position: absolute;
  bottom: 0px;
  left: 0;
  width: 100%;
  padding: 15px 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 8px;
  background: transparent;
}
.aside-test-debug-bar {
  display: flex;
  gap: 8px;
  width: 80%;
  justify-content: center;
}
.aside-test-debug-bar .el-button {
  flex: 1;
  margin: 0;
}
.aside-test-debug-bar--top {
  width: 100%;
  padding: 8px 12px 12px;
  box-sizing: border-box;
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

/* --- 顶部横排形态 (isPlacedTop) --- */
.sidebar-top {
  width: 100%;
  height: 86px;
  flex: 0 0 86px;
  background-color: #ebf3f9;
  border-bottom: 1px solid #eee;
  display: flex;
  align-items: center;
  padding: 0 10px;
  box-sizing: border-box;
  position: relative;
  z-index: 100;
  overflow: hidden;
}

/* 左侧两个叠加方块按钮 */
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

/* 横排的大按钮 */
.top-main-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-right: 10px;
  flex-direction: column;
}
.top-main-btn {
  border-radius: 6px;
  height: 35px;
  min-width: 88px;
}

/* 横排头像列表 */
.conversation-list-horizontal {
  flex: 1;
  display: flex;
  gap: 1px;
  overflow-x: auto;
  overflow-y: hidden;
  align-items: center;
  height: 100%;
  min-width: 0;
  scrollbar-width: thin;
  scrollbar-color: #dbdbdb rgba(219, 219, 219, 0.1);
}
.conversation-list-horizontal::-webkit-scrollbar {
  height: 3px;
}
.horizontal-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 4px 0;
  border-radius: 12px;
  border: 2px solid transparent;
  box-sizing: border-box;
  transition: background-color 0.2s ease, box-shadow 0.2s ease;
  width: 96px;
  min-width: 96px;
  flex: 0 0 96px;
}
.horizontal-card.drag-over {
  border-left-color: #2b91ff;
}
.horizontal-card.selected-card {
  background-color: #ffffff;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
  border: 2px solid transparent;
  border-radius: 12px;
}
.avatar-wrapper-horiz {
  position: relative;
  cursor: move;
  touch-action: none;
  padding: 0 6px;
  box-sizing: border-box;
}
.horizontal-card .shrunk-label {
  width: 100%;
  padding-left: 0;
  padding-right: 0;
  box-sizing: border-box;
}
.horizontal-card.is-dragging .avatar-wrapper-horiz,
.avatar-wrapper-horiz:active {
  cursor: move;
}
.avatar-row { 
  background-color: transparent !important;
  -webkit-user-drag: none;
}
:deep(.card-avatar-area .el-badge__content),
:deep(.horizontal-card .el-badge__content) {
  top: 5px;
  right: auto;
  left: 5px;
  transform: translateY(-50%) translateX(-50%);
  border: none;
}

</style>
