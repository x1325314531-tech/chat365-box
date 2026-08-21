<template>
  <div v-if="!effectivePlacedTop" class="sidebar" :class="{ 'sidebar-shrink': openSidebar }">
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
    <el-tabs v-if="typeList.length > 0" v-model="activeIndex" class="type-tabs" stretch>
      <el-tab-pane
        v-for="item in typeList"
        :key="item.id"
        :label="item.name"
        :name="item.id"
      />
    </el-tabs>
    <div
      v-if="sortedPlugins.length > 0"
      class="conversation-list"
      ref="conversationListRef"
      @scroll.passive="handlePluginListScroll"
    >
      <div
        v-for="(item, index) in sortedPlugins"
        :key="item.id"
        class="conversation-card"
        :class="{
          'selected-card': activePluginId === item.id,
          'is-shrunk': openSidebar,
          'drag-over': dragOverIndex === index && dragFromIndex !== null && dragFromIndex !== index,
          'is-dragging': dragFromIndex === index,
          'is-displaced': avatarDrag.moved && dragFromIndex !== null && dragFromIndex !== index && getCardDragStyle(index),
        }"
        :style="getCardDragStyle(index)"
        @click="onPluginClick(index, item)"
      >
        <div
          class="card-avatar-area"
          @click.stop
          @pointerdown="onPluginPointerDown($event, index, item)"
          @pointermove="onPluginPointerMove($event, index)"
          @pointerup="onPluginPointerUp($event, index, item)"
          @pointercancel="onPluginPointerUp($event, index, item)"
          @dragstart.prevent.stop
        >
          <el-badge
            :value="getPluginMeta(item).unreadCount"
            :hidden="!openSidebar || getPluginMeta(item).unreadCount <= 0"
            :max="99"
            class="plugin-avatar-badge"
            type="danger"
          >
            <div class="avatar-wrapper">
              <el-avatar class="avatar" :size="42">
                <img class="avatar-img" :src="getPluginMeta(item).avatar" alt="" draggable="false" />
              </el-avatar>
              <span
                class="online-status"
                :class="{ 'online-status-online': getPluginMeta(item).online }"
              ></span>
            </div>
          </el-badge>
          <div v-if="openSidebar" class="shrunk-label">
            {{ getPluginMeta(item).displayName }}
          </div>
        </div>

        <div v-if="!openSidebar" class="card-content-area">
          <div class="card-title-row">
            <span class="title">{{ getPluginMeta(item).displayName }}</span>
          </div>
          <div class="subtitle-phone">{{ getPluginMeta(item).phone }}</div>
          <div class="subtitle-desc">{{ getPluginMeta(item).platform }}</div>
        </div>
        <el-badge
          v-if="!openSidebar && getPluginMeta(item).unreadCount > 0"
          :value="getPluginMeta(item).unreadCount"
          :max="99"
          class="card-unread-badge"
          type="danger"
        />
      </div>
      <div class="plugin-load-status">
        <span v-if="loading">加载中...</span>
        <span v-else-if="!hasMore">已加载全部</span>
      </div>
    </div>

    <div v-else class="plugin-empty">{{ emptyText }}</div>

    <div class="footer" :class="{ 'footer-shrink': openSidebar }">
      <div class="place-top-btn" :class="{ 'shrunk-btn': openSidebar }" @click="sessionPlacedTop">
        <i class="iconfont icon-top-bar" :class="{ 'shrunk-icon': openSidebar }"></i>
        <span v-if="!openSidebar">会话置于顶部</span>
      </div>
    </div>
  </div>

  <div v-else class="sidebar-top">
    <div class="top-main-actions">
      <el-tabs v-if="typeList.length > 0" v-model="activeIndex" class="type-tabs type-tabs--top" stretch>
        <el-tab-pane
          v-for="item in typeList"
          :key="item.id"
          :label="item.name"
          :name="item.id"
        />
      </el-tabs>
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

    <div
      v-if="sortedPlugins.length > 0"
      class="conversation-list-horizontal"
      ref="conversationListRef"
      @scroll.passive="handlePluginListScroll"
    >
      <div
        v-for="(item, index) in sortedPlugins"
        :key="item.id"
        class="horizontal-card"
        :class="{
          'selected-card': activePluginId === item.id,
          'drag-over': dragOverIndex === index && dragFromIndex !== null && dragFromIndex !== index,
          'is-dragging': dragFromIndex === index,
          'is-displaced': avatarDrag.moved && dragFromIndex !== null && dragFromIndex !== index && getCardDragStyle(index),
        }"
        :style="getCardDragStyle(index)"
        @click="onPluginClick(index, item)"
      >
        <el-badge
          v-if="getPluginMeta(item).unreadCount > 0"
          :value="getPluginMeta(item).unreadCount"
          :max="99"
          type="danger"
        >
          <div
            class="avatar-wrapper-horiz"
            @click.stop
            @pointerdown="onPluginPointerDown($event, index, item)"
            @pointermove="onPluginPointerMove($event, index)"
            @pointerup="onPluginPointerUp($event, index, item)"
            @pointercancel="onPluginPointerUp($event, index, item)"
            @dragstart.prevent.stop
          >
            <el-avatar class="avatar-row" :size="36">
              <img class="avatar-img" :src="getPluginMeta(item).avatar" alt="" draggable="false" />
            </el-avatar>
            <span
              class="online-status"
              :class="{ 'online-status-online': getPluginMeta(item).online }"
            ></span>
          </div>
        </el-badge>
        <template v-else>
          <div
            class="avatar-wrapper-horiz"
            @click.stop
            @pointerdown="onPluginPointerDown($event, index, item)"
            @pointermove="onPluginPointerMove($event, index)"
            @pointerup="onPluginPointerUp($event, index, item)"
            @pointercancel="onPluginPointerUp($event, index, item)"
            @dragstart.prevent.stop
          >
            <el-avatar class="avatar-row" :size="36">
              <img class="avatar-img" :src="getPluginMeta(item).avatar" alt="" draggable="false" />
            </el-avatar>
            <span
              class="online-status"
              :class="{ 'online-status-online': getPluginMeta(item).online }"
            ></span>
          </div>
        </template>
        <div class="shrunk-label">
          {{ getPluginMeta(item).displayName }}
        </div>
      </div>
      <div class="plugin-load-status plugin-load-status--horizontal">
        <span v-if="loading">加载中...</span>
        <span v-else-if="!hasMore">已加载全部</span>
      </div>
    </div>
    <div v-else class="plugin-empty plugin-empty--horizontal">{{ emptyText }}</div>

    <div v-if="!forcePlacedTop" class="top-stacked-actions">
      <div class="top-outline-btn" @click="placedLeft">
        <i class="iconfont icon-sidebar" style="margin-right: 2px; font-size: 14px;"></i>
        置于左侧
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, watch, computed } from 'vue';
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
  hasMore: {
    type: Boolean,
    default: true,
  },
  forcePlacedTop: {
    type: Boolean,
    default: false,
  },
  typeList: {
    type: Array,
    default: () => [],
  },
  activeType: {
    type: [String, Number],
    default: 1,
  },
  emptyText: {
    type: String,
    default: '暂无插件',
  },
});

const emit = defineEmits([
  'refresh',
  'load-more',
  'select-plugin',
  'layout-change',
  'reorder',
  'select-type',
  'update:activeType',
]);

const openSidebar = ref(false);
const isPlacedTop = ref(false);
const effectivePlacedTop = computed(() => props.forcePlacedTop || isPlacedTop.value);
const conversationListRef = ref(null);

// ========== 拖拽相关状态（参考 AsideCard.vue） ==========
const dragFromIndex = ref(null);
const dragOverIndex = ref(null);

const AVATAR_DRAG_THRESHOLD_PX = 8;
let suppressCardClickOnce = false;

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
const avatarDrag = ref(createAvatarDragState());

// 本地可排序的插件列表（props.plugins 不可直接 mutate）
const sortedPlugins = reactive([]);
const activeIndex = computed({
  get: () => props.activeType ?? props.typeList[0]?.id ?? 1,
  set: (val) => {
    emit('update:activeType', val);
    emit('select-type', val);
  },
});
// 会话最新消息签名：仅当签名变化（收到新消息）时才允许群聊置顶，
// 避免覆盖用户手动拖拽的顺序。
const getLatestMessageSignature = (item = {}) => {
  const nested = item.lastMessage && typeof item.lastMessage === 'object' ? item.lastMessage : {};
  const raw = item.lastContent ?? item.lastMessageContent ?? item.lastMsgContent ??
    item.last_message_content ?? item.latestContent ?? item.latestMessage ?? item.latestMsg ??
    item.lastMsg ?? item.lastMessage ?? item.last_message ?? item.lastChatMessage ??
    item.newMessage ?? item.messageContent ?? item.preview ?? item.summary ??
    item.content ?? item.message ?? item.msg ?? nested.content ?? '';
  const text = raw != null && typeof raw === 'object' ? JSON.stringify(raw) : String(raw ?? '').trim();
  const type = item.lastMessageType ?? item.messageType ?? item.msgType ?? item.last_msg_type ??
    item.latestMessageType ?? nested.messageType ?? nested.msgType ?? '';
  const time = item.lastTime ?? item.last_time ?? item.updateTime ?? '';
  return `${text}|${type}|${time}`;
};
const latestMessageSignatureMap = new Map();

const rebuildSortedPlugins = (list = []) => {
  latestMessageSignatureMap.clear();
  sortedPlugins.splice(0, sortedPlugins.length, ...(list || []).map((plugin) => {
    const copy = { ...plugin };
    latestMessageSignatureMap.set(String(plugin.id), getLatestMessageSignature(plugin));
    return copy;
  }));
};

watch(
  () => props.activeType,
  (type, previousType) => {
    if (previousType == null || String(type) === String(previousType)) return;
    // 插件/群聊 Tab 切换时列表完全不同，禁止按 id 合并，否则会把群聊 fromType=2 写进插件卡片
    rebuildSortedPlugins(props.plugins);
  }
);

watch(
  () => props.plugins,
  (newVal) => {
    // 保留本地拖拽顺序，同时同步未读数、在线状态等实时字段；
    // 群聊收到新消息（最新消息签名变化）时自动置顶。
    if (sortedPlugins.length === 0) {
      rebuildSortedPlugins(newVal);
      return;
    }

    const pluginMap = new Map(newVal.map((plugin) => [String(plugin.id), plugin]));

    // 第一遍：删除已不存在的项
    for (let index = sortedPlugins.length - 1; index >= 0; index -= 1) {
      const current = sortedPlugins[index];
      if (!pluginMap.has(String(current.id))) {
        sortedPlugins.splice(index, 1);
        latestMessageSignatureMap.delete(String(current.id));
      }
    }

    // 第二遍：同步字段，并收集收到新消息的群聊
    const bumpedItems = [];
    sortedPlugins.forEach((current) => {
      const latest = pluginMap.get(String(current.id));
      if (!latest) return;
      const signature = getLatestMessageSignature(latest);
      const previous = latestMessageSignatureMap.get(String(latest.id));
      const isGroupChat = Number(latest?.fromType ?? latest?.from_type) === 2 ||
        latest?.groupId != null || latest?.group_id != null || latest?.chatGroupId != null ||
        latest?.platform === 'Group Chat';
      const hasNewMessage = previous != null && previous !== signature;
      Object.assign(current, latest);
      latestMessageSignatureMap.set(String(latest.id), signature);
      if (hasNewMessage && isGroupChat && sortedPlugins.indexOf(current) > 0) {
        bumpedItems.push(current);
      }
    });

    // 第三遍：将收到新消息的群聊置顶（保持相对顺序）
    bumpedItems.forEach((item) => {
      const index = sortedPlugins.indexOf(item);
      if (index > 0) {
        sortedPlugins.splice(index, 1);
        sortedPlugins.unshift(item);
      }
    });

    // 追加新出现的项
    newVal.forEach((plugin) => {
      const key = String(plugin.id);
      if (pluginMap.has(key) && !sortedPlugins.some((item) => String(item.id) === key)) {
        const copy = { ...plugin };
        sortedPlugins.push(copy);
        latestMessageSignatureMap.set(key, getLatestMessageSignature(plugin));
      }
    });
  },
  { immediate: true, deep: true }
);
// ========== 拖拽轴与尺寸计算 ==========
function getDragAxis() {
  return effectivePlacedTop.value ? 'x' : 'y';
}

function getDragCardSelector() {
  return effectivePlacedTop.value ? '.horizontal-card' : '.conversation-card';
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
  const from = dragFromIndex.value;
  const drag = avatarDrag.value;
  if (from === null || !drag.moved) return null;
  const axis = getDragAxis();
  const startCenter = axis === 'x' ? drag.startCardCenterX : drag.startCardCenterY;
  const curCenter = startCenter + (axis === 'x' ? drag.currentX - drag.startX : drag.currentY - drag.startY);

  if (curCenter > startCenter) {
    let target = null;
    for (let i = from + 1; i < cards.length; i++) {
      if (curCenter > getBaseCardCenter(cards[i])) target = i;
      else break;
    }
    return target;
  }
  if (curCenter < startCenter) {
    for (let i = 0; i < from; i++) {
      if (curCenter < getBaseCardCenter(cards[i])) return i;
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
  const fromIdx = dragFromIndex.value;
  if (!listEl || fromIdx === null) return 0;
  const cardEl = listEl.querySelectorAll(getDragCardSelector())[fromIdx];
  return getDragAxis() === 'x'
    ? avatarDrag.value.cardWidth || getCardFullSize(cardEl)
    : avatarDrag.value.cardHeight || getCardFullSize(cardEl);
}

// ========== 卡片拖拽样式 ==========
function getCardDragStyle(index) {
  const drag = avatarDrag.value;
  if (!drag.moved || drag.fromIndex === null) return null;
  const axis = getDragAxis();
  if (drag.fromIndex === index) {
    const translate = axis === 'x' ? drag.currentX - drag.startX : drag.currentY - drag.startY;
    return { transform: axis === 'x' ? `translateX(${translate}px)` : `translateY(${translate}px)` };
  }
  const target = dragOverIndex.value;
  if (target === null || target === drag.fromIndex) return null;
  const cardSize = getDraggedCardSize();
  if (!cardSize) return null;
  let translate = 0;
  if (drag.fromIndex < target && index > drag.fromIndex && index <= target) {
    translate = -cardSize;
  } else if (drag.fromIndex > target && index >= target && index < drag.fromIndex) {
    translate = cardSize;
  }
  if (!translate) return null;
  return { transform: axis === 'x' ? `translateX(${translate}px)` : `translateY(${translate}px)` };
}

// ========== Pointer 事件处理（拖拽核心） ==========
function onPluginPointerDown(e, index, item) {
  if (props.loading) return;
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

function onPluginPointerMove(e, index) {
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
  const dropIdx = resolveDropIndexByDragCenter();
  if (dropIdx !== null && dropIdx !== avatarDrag.value.fromIndex) {
    dragOverIndex.value = dropIdx;
  } else {
    dragOverIndex.value = null;
  }
}

function onPluginPointerUp(e, index, item) {
  if (!avatarDrag.value.active || avatarDrag.value.fromIndex !== index) return;
  const from = avatarDrag.value.fromIndex;
  const moved = avatarDrag.value.moved;
  const to = dragOverIndex.value;
  resetAvatarDragState();
  try { e.currentTarget.releasePointerCapture(e.pointerId); } catch (_) {}

  if (moved && to !== null && to !== from) {
    // 本地重排
    const [movedItem] = sortedPlugins.splice(from, 1);
    sortedPlugins.splice(to, 0, movedItem);
    // 通知父组件保存新顺序
    emit('reorder', sortedPlugins.map((p) => p.id));
    suppressCardClickOnce = true;
    return;
  }
  if (!moved) {
    handleSelectPlugin(item);
  }
}

function onPluginClick(index, item) {
  if (suppressCardClickOnce) {
    suppressCardClickOnce = false;
    return;
  }
  handleSelectPlugin(item);
}

// ========== 原有逻辑 ==========
const handleShrink = () => {
  openSidebar.value = !openSidebar.value;
};

const handleRefresh = () => {
  emit('refresh');
};

const handlePluginListScroll = (event) => {
  if (props.loading || !props.hasMore) return;
  const el = event.target;
  const threshold = 40;
  const remaining = effectivePlacedTop.value
    ? el.scrollWidth - el.scrollLeft - el.clientWidth
    : el.scrollHeight - el.scrollTop - el.clientHeight;
  if (remaining <= threshold) {
    emit('load-more');
  }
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

const GROUP_CHAT_FROM_TYPE = 2;

const isGroupChatItem = (item) => Number(item?.fromType ?? item?.from_type) === GROUP_CHAT_FROM_TYPE ||
  item?.groupId != null || item?.group_id != null || item?.chatGroupId != null ||
  item?.platform === 'Group Chat';

const normalizeLatestMessageText = (value) => {
  if (value == null) return '';
  if (typeof value === 'object') {
    return String(
      value.content ??
      value.text ??
      value.message ??
      value.body ??
      value.msg ??
      value.messageContent ??
      ''
    ).trim();
  }
  const text = String(value).trim();
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      return normalizeLatestMessageText(JSON.parse(text));
    } catch (_) {}
  }
  return text;
};

const getLatestMessageText = (item, config = {}) => {
  const candidates = [
    item?.lastContent,
    item?.lastMessageContent,
    item?.lastMsgContent,
    item?.last_message_content,
    item?.latestContent,
    item?.latestMessage,
    item?.latestMsg,
    item?.lastMsg,
    item?.lastMessage,
    item?.last_message,
    item?.lastChatMessage,
    item?.newMessage,
    item?.messageContent,
    item?.preview,
    item?.summary,
    item?.content,
    item?.message,
    item?.msg,
    config.lastContent,
    config.lastMessageContent,
    config.lastMsgContent,
    config.last_message_content,
    config.latestContent,
    config.latestMessage,
    config.latestMsg,
    config.lastMsg,
    config.lastMessage,
    config.last_message,
    config.lastChatMessage,
    config.newMessage,
    config.messageContent,
    config.preview,
    config.summary,
  ];
  for (const candidate of candidates) {
    const text = normalizeLatestMessageText(candidate);
    if (text) return text;
  }
  return '';
};

const getLatestMessageType = (item, config = {}) => {
  const nested = item?.lastMessage && typeof item.lastMessage === 'object' ? item.lastMessage : {};
  return item?.lastMessageType ??
    item?.messageType ??
    item?.msgType ??
    item?.last_msg_type ??
    item?.latestMessageType ??
    nested.messageType ??
    nested.msgType ??
    config.lastMessageType ??
    config.messageType ??
    config.msgType ??
    config.last_msg_type ??
    config.latestMessageType;
};

const formatLatestMessage = (content, type) => {
  const messageType = String(type ?? '');
  if (messageType === '1') return '[图片]';
  if (messageType === '2') return '[语音]';
  if (messageType === '4') return '[视频]';
  if (messageType === '6') return '[文件]';
  return String(content || '').trim();
};

const pluginMetaMap = computed(() => {
  const map = new Map();
  sortedPlugins.forEach((item) => {
    const config = getPluginConfig(item);
    const onlineValue = item.onlineStatus ?? item.online_status ?? item.online ??
      config.onlineStatus ?? config.online_status ?? config.online;
    const unreadCount = Number(item?.unread ?? item?.unreadCount ?? item?.unread_count ?? 0);
    const latestMessage = formatLatestMessage(getLatestMessageText(item, config), getLatestMessageType(item, config));
    const phone = item.phone || item.phoneNumber || item.mobile || item.account ||
      config.phone || config.phoneNumber || config.mobile || config.account || '--';
    map.set(item, {
      displayName: item.configName || item.name || '插件',
      phone: isGroupChatItem(item) ? (latestMessage || '--') : phone,
      latestMessage,
      platform: item.platform || config.platform || 'TalkNow',
      avatar: config.merchantLogo || defaultAvatar,
      unreadCount,
      online: onlineValue === true || onlineValue === 1 || onlineValue === '1' ||
        onlineValue === 'true' || onlineValue === 'online'
    });
  });
  return map;
});

const fallbackLatestMessage = (item) => {
  const config = getPluginConfig(item);
  return formatLatestMessage(getLatestMessageText(item, config), getLatestMessageType(item, config));
};

const getPluginMeta = (item) => pluginMetaMap.value.get(item) || {
  displayName: item?.configName || item?.name || '插件',
  phone: isGroupChatItem(item) ? (fallbackLatestMessage(item) || '--') : '--',
  latestMessage: fallbackLatestMessage(item),
  platform: 'TalkNow',
  avatar: defaultAvatar,
  unreadCount: Number(item?.unread ?? item?.unreadCount ?? item?.unread_count ?? 0),
  online: false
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

const getPluginUnreadCount = (item) => Number(item?.unread ?? item?.unreadCount ?? item?.unread_count ?? 0);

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

.type-tabs {
  flex-shrink: 0;
  margin-bottom: 8px;
  background: rgba(255, 255, 255, 0.45);
  border-radius: 12px;
  padding: 4px;
  border: 1px solid rgba(255, 255, 255, 0.7);
  box-shadow: 
    inset 0 1px 1px rgba(255, 255, 255, 0.8),
    0 4px 12px rgba(148, 163, 184, 0.06);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}

.type-tabs--top {
  width: 92px;
  margin-bottom: 0;
}

:deep(.type-tabs .el-tabs__header) {
  margin: 0;
  border: none;
}

:deep(.type-tabs .el-tabs__nav-wrap) {
  padding: 0;
}

:deep(.type-tabs .el-tabs__nav-wrap::after) {
  display: none;
}

:deep(.type-tabs .el-tabs__active-bar) {
  display: none;
}

:deep(.type-tabs .el-tabs__nav) {
  display: flex;
  gap: 4px;
  border: none !important;
  width: 100%;
}

:deep(.type-tabs .el-tabs__item) {
  flex: 1;
  height: 30px;
  line-height: 28px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 500;
  color: #64748b;
  text-align: center;
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
  border: 1px solid transparent;
  padding: 0 8px;
  user-select: none;
}

:deep(.type-tabs .el-tabs__item.is-active) {
  background: #ffffff;
  color: #00b66f;
  font-weight: 600;
  box-shadow: 
    0 2px 8px rgba(0, 0, 0, 0.05),
    0 1px 2px rgba(0, 0, 0, 0.02),
    inset 0 0 0 1px rgba(255, 255, 255, 0.9);
  transform: scale(1.02);
}

:deep(.type-tabs .el-tabs__item:not(.is-active):hover) {
  background: rgba(255, 255, 255, 0.6);
  color: #1e293b;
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

.plugin-load-status {
  min-height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #8a98a8;
  font-size: 12px;
}

.plugin-load-status--horizontal {
  flex: 0 0 auto;
  width: 78px;
  min-height: 36px;
  text-align: center;
  white-space: nowrap;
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
  padding: 12px 44px 12px 12px;
  transition: all 0.2s ease;
  background-color: transparent;
  border-bottom: 1px solid #d3d9df;
}

.card-unread-badge {
  position: absolute;
  top: 50%;
  right: 10px;
  transform: translateY(-50%);
  z-index: 2;
}

:deep(.card-unread-badge .el-badge__content) {
  position: static;
  transform: none;
  border: 2px solid #fff;
  box-shadow: 0 2px 6px rgba(245, 108, 108, 0.2);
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
  cursor: move;
  touch-action: none;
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

:deep(.plugin-avatar-badge .el-badge__content) {
  top: 0;
  right: 0;
  border: 2px solid #fff;
  transform: translate(45%, -35%);
  z-index: 2;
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
  display: block;
  width: 100%;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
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

/* ========== 拖拽样式 ========== */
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
.horizontal-card.drag-over {
  border-left-color: #2b91ff;
}

/* 头像区域拖拽光标 */
.conversation-card.is-dragging .card-avatar-area,
.card-avatar-area:active {
  cursor: move;
}
.avatar-wrapper-horiz {
  cursor: move;
  touch-action: none;
}
.horizontal-card.is-dragging .avatar-wrapper-horiz,
.avatar-wrapper-horiz:active {
  cursor: move;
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
