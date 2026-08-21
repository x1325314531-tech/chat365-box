<template>
  <div class="history-drawer">
    <div class="drawer-header">
      <div class="header-info">
        <div class="drawer-title">客服系统历史消息</div>
        <div class="drawer-subtitle">
          <span class="subtitle-icon">●</span>
          {{ sessionLabel }}
        </div>
      </div>
      <el-button :icon="Close" circle text class="close-btn" @click="$emit('close')" />
    </div>
       <!-- 消息类型选择器 -->
      <div class="filter-row tabs-row">
        <div class="message-type-segmented">
          <button
            v-for="item in messageTypeOptions"
            :key="item.value"
            type="button"
            class="segment-item"
            :class="{ 'is-active': normalizeMessageTypeValue(filters.messageType) === normalizeMessageTypeValue(item.value) }"
            @click="handleSegmentChange(item.value)"
          >
            {{ item.label }}
          </button>
        </div>
      </div>
    <div class="drawer-filters">
      <!-- 搜索输入框 -->
      <div class="filter-row">
        <el-input
          v-model="filters.content"
          clearable
          placeholder="搜索消息内容..."
          :prefix-icon="Search"
          class="search-input"
          @keyup.enter="handleLocalSearch"
        />
      </div>
      <!--日期选择器 -->
         <div class="filter-row time-action-row date-shortcut-row">
            <div class="date-filter">
              <button type="button" class="date-shortcut-btn" @click="toggleDatePicker">
                <span>日期</span>
                <span class="date-shortcut-arrow"></span>
              </button>
              <div v-if="datePickerVisible" class="send-date-panel">
                <div class="send-date-arrow"></div>
                <div class="send-date-title">选择发送日期</div>
                <div class="send-date-range-status">{{ pendingRangeLabel }}</div>
                <div class="send-date-controls">
                  <el-select
                    v-model="datePickerYear"
                    class="send-date-select"
                    popper-class="history-date-select-popper"
                    :teleported="true"
                  >
                    <el-option v-for="year in yearOptions" :key="year" :label="`${year}年`" :value="year" />
                  </el-select>
                  <el-select
                    v-model="datePickerMonth"
                    class="send-date-select"
                    popper-class="history-date-select-popper"
                    :teleported="true"
                  >
                    <el-option
                      v-for="month in monthOptions"
                      :key="month"
                      :label="`${month}月`"
                      :value="month"
                      :disabled="isFutureMonth(month)"
                    />
                  </el-select>
                </div>
                <div class="send-date-weekdays">
                  <span v-for="day in weekdayLabels" :key="day">{{ day }}</span>
                </div>
                <div class="send-date-grid">
                  <button
                    v-for="day in calendarDays"
                    :key="day.key"
                    type="button"
                    class="send-date-day"
                    :class="{
                      'is-muted': !day.inMonth || day.isFuture,
                      'is-disabled': day.isFuture,
                      'is-selected': isSelectedCalendarDay(day),
                      'is-in-range': isCalendarDayInRange(day),
                      'is-range-start': isRangeStartDay(day),
                      'is-range-end': isRangeEndDay(day)
                    }"
                    :disabled="day.isFuture"
                    @click="selectCalendarDay(day)"
                  >
                    {{ day.label }}
                  </button>
                </div>
                <div class="send-date-actions">
                  <button type="button" class="send-date-cancel" @click="cancelDatePicker">取消</button>
                  <button type="button" class="send-date-confirm" @click="confirmDatePicker">确定</button>
                </div>
              </div>
            </div>
          </div>
    
       <div class="filter-row time-action-row"> 
                {{ selectedDateLabel }}
       </div>
      <!-- 会话/来源信息展示 (只读) -->
      <!-- <div class="filter-row source-row">
        <div class="source-label">筛选会话</div>
        <el-input :model-value="sourceFilterLabel" disabled class="source-input" placeholder="来源/会话类型" />
      </div> -->

      <!-- 时间选择器与查询按钮 -->
      <!-- <div class="filter-row time-action-row">
        <el-button :icon="Refresh" :loading="loading" type="primary" class="query-btn" @click="handleSearch">
          查询
        </el-button>
      </div> -->
    </div>

    <div class="history-list" v-loading="loading">
      <el-empty v-if="!loading && !displayRecords.length" description="暂无历史消息" />
      <div
        v-for="item in displayRecords"
        :key="getItemKey(item)"
        role="button"
        tabindex="0"
        class="history-item"
       
      
      >
        <div class="history-item-inner">
          <div class="avatar-col">
            <div class="user-avatar" :style="getAvatarStyle(item)">
              {{getMsgAvatarLabel(item)}}  
            </div>
          </div>
          <div class="content-col">
            <div class="history-item-top">
              <span class="sender">{{ getSenderName(item) }} <span class="is-revoke-text" v-if="isRevokedMessage(item)">已撤回</span> </span>
              <span class="time">{{ formatTime(item.createTime || item.sendTime || item.time) }}</span>
            </div>
            <div class="content" :class="{ 'is-revoked': isRevokedMessage(item) }" v-if="isTextMessage(item)">
              <template v-if="getContent(item)">
                <span
                  v-for="(part, index) in getHighlightedContentParts(item)"
                  :key="index"
                  :class="{ 'search-keyword-highlight': part.highlighted }"
                >{{ part.text }}</span>
              </template>
              <template v-else>[空消息]</template>
            </div>
            <div class="content media-content image-content" v-else-if="isImageMessage(item)" @click.stop>
              <el-image
                v-if="getMediaUrl(item)"
                :src="getMediaUrl(item)"
                :preview-src-list="[getMediaUrl(item)]"
                fit="cover"
                class="message-image-preview"
                preview-teleported
              />
              <span v-else class="media-empty">图片加载失败</span>
            </div>
            <div class="content media-content audio-content" v-else-if="isAudioMessage(item)">
              <button
                v-if="getMediaUrl(item)"
                type="button"
                class="audio-bubble"
                :class="{ 'is-playing': isAudioPlaying(item) }"
                @click.stop="toggleAudioMessage(item)"
              >
                <span class="wechat-voice-icon" aria-hidden="true">
                  <i></i>
                  <i></i>
                  <i></i>
                </span>
                 <span v-if="getMediaUrl(item)" class="audio-duration-text">{{ getAudioDurationText(item) }}</span>
              </button>
              
              <audio
                v-if="getMediaUrl(item)"
                :src="getMediaUrl(item)"
                preload="metadata"
                class="audio-duration-probe"
                @loadedmetadata="handleAudioMetadataLoaded(item, $event)"
                @click.stop
              ></audio>
              <span v-else class="media-empty">语音加载失败</span>
            </div>
            <div class="content media-content video-content" v-else-if="isVideoMessage(item)">
              <video
                v-if="getMediaUrl(item)"
                :src="getMediaUrl(item)"
                controls
                preload="metadata"
                class="video-message"
                @click.stop
              ></video>
              <span v-else class="media-empty">视频加载失败</span>
            </div>
            <div class="content media-content file-content" v-else-if="isFileMessage(item)" @click.stop>
              <div
                v-if="getMediaUrl(item)"
                class="file-card"
                :title="getFileName(item)"
                @contextmenu.prevent.stop="openFileContextMenu($event, item)"
              >
                <img class="file-svg-icon" :src="getFileIcon(item)" alt="" />
                <span class="file-name">{{ getFileName(item) }}</span>
            </div>
              <span v-else class="media-empty">文件加载失败</span>
            </div>
            <div class="content" :class="{ 'is-revoked': isRevokedMessage(item) }" v-else>
              <template v-if="getContent(item)">
                <span
                  v-for="(part, index) in getHighlightedContentParts(item)"
                  :key="index"
                  :class="{ 'search-keyword-highlight': part.highlighted }"
                >{{ part.text }}</span>
              </template>
              <template v-else>[空消息]</template>
            </div>
            <div class="meta">
              <span class="tag tag-type">{{ getMessageTypeLabel(item.messageType) }}</span>
              <span class="tag tag-source">{{ getSourceLabel(item) }}</span>
              <span
                class="locate-hint"
                role="button"
                tabindex="0"
                @click.stop="handleLocate(item)"
                @keydown.enter.space.prevent.stop="handleLocate(item)"
              >
                定位到聊天位置
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div
      v-if="fileContextMenu.visible"
      class="file-context-menu"
      :style="{ left: `${fileContextMenu.x}px`, top: `${fileContextMenu.y}px` }"
      @click.stop
    >
      <button type="button" class="file-context-menu-item" @click="downloadContextFile">
        下载
      </button>
    </div>
  </div>
</template>

<script setup>
import MiniSearch from 'minisearch';
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { Close, Refresh, Search } from '@element-plus/icons-vue';
import { getDictListData, searchHistory, getAccountProfilesByIds } from '@/api/box/imService';
import { formatDateTime } from '@/utils/formatTime.js';
import { getFileExt, getFileNameByUrl, getFileSvgDataUrl, getFileTypeByUrl } from '../../utils/fileSvg.js';
import {
  decryptEncryptedMessageFields,
  decryptJsonWithKey,
  getCryptoSubtle,
  importAesGcmKey,
  randomBase64Key,
} from '../../utils/messageCrypto.js';


const props = defineProps({
  visible: {
    type: Boolean,
    default: false,
  },
  activeSession: {
    type: Object,
    default: null,
  },
});
 
const emit = defineEmits(['close', 'locate']);

const loading = ref(false);
const records = ref([]);
const messageTypeOptions = ref([]);
const senderNameMap = ref({});
const senderNameLoadingIds = new Set();
const playingAudioKey = ref('');
const audioDurationMap = ref({});
const localSearchVersion = ref(0);
const fileContextMenu = reactive({
  visible: false,
  x: 0,
  y: 0,
  item: null,
});
let historyAudioPlayer = null;
let historySearchSeq = 0;
const TEXT_MESSAGE_TYPE = '0';
const IDB_SESSION_MESSAGE_LIMIT = 1000;
const normalizeMessageTypeValue = (value) => String(value ?? '').trim();
const hasSelectedMessageType = () => normalizeMessageTypeValue(filters.messageType) !== '';
let localCacheCryptoKeyPromise = null;
const now = new Date();
// 时间范围
const createDayTimeRange = (date = new Date()) => {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0).getTime();
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999).getTime();
  return [start, end];
};

const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
const filters = reactive({
  content: '',
  messageType: '',
  timeRange: createDayTimeRange(todayDate),
});
const datePickerVisible = ref(false);
const datePickerYear = ref(now.getFullYear());
const datePickerMonth = ref(now.getMonth() + 1);
const selectedStartDate = ref(new Date(todayDate));
const selectedEndDate = ref(new Date(todayDate));
const pendingStartDate = ref(new Date(todayDate));
const pendingEndDate = ref(new Date(todayDate));
const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日'];
const monthOptions = Array.from({ length: 12 }, (_, index) => index + 1);
const yearOptions = Array.from({ length: 12 }, (_, index) => now.getFullYear() - 11 + index);
// 获取用户信息 (兼容原有逻辑)
const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
const currentUserId = ref(userInfo.accountId || '114');
const isSelf = (msg) => String(msg?.sendId || '') === String(currentUserId.value);
const ENCRYPTED_CONTENT_FIELDS = ['content', 'translatedContent', 'originalContent', 'fileName'];
const decryptHistoryItem = (item) => decryptEncryptedMessageFields(item, ENCRYPTED_CONTENT_FIELDS);
const decryptHistoryList = async (list) => Promise.all((list || []).map(decryptHistoryItem));
const sessionId = computed(() => String(props.activeSession?.id || '').trim());
const sessionLabel = computed(() => {
  if (!props.activeSession) return '请选择会话';
  return props.activeSession.remark || props.activeSession.user1Id || `会话 ${sessionId.value}`;
});
const sourceFilterLabel = computed(() => `当前会话 / ${sessionLabel.value}`);
const normalizeList = (res) => {
  const data = res?.data;
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.records)) return data.records;
  if (Array.isArray(data?.list)) return data.list;
  if (Array.isArray(data?.rows)) return data.rows;
  return [];
};
 // 字典数据格式化
const normalizeDictOptions = (res) => normalizeList(res)
  .map((item) => ({
    label: String(item.dictLabel || item.label || item.name || item.text || item.dictValue || item.value || '').trim(),
    value: String(item.dictValue || item.value || item.code || item.id || '').trim(),
  }))
  .filter((item) => item.value);
 // 时间格式化
const getTimeValue = (item) => {
  const raw = item?.createTime || item?.sendTime || item?.time || item?.updatedAt;
  const value = Number(raw);
  if (Number.isFinite(value) && value > 0) return value;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
};
const getSearchRecordId = (item, index = 0) =>
  String(item?.id || item?.messageId || item?.contextId || `${item?.sessionId || sessionId.value}:${getTimeValue(item)}:${index}`);

const normalizeSearchText = (value) =>
  String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .trim();

const getPlainText = (value) => String(value ?? '').trim();

const getDisplayContent = (item) => {
  const originalContent = getPlainText(item?.originalContent);
  const content = getPlainText(item?.content);
  const message = getPlainText(item?.message);
  const text = getPlainText(item?.text);
  const translatedContent = getPlainText(item?.translatedContent);

  if (isSelf(item)) {
    return translatedContent || content || message || text || originalContent;
  }
  return content || message || text || translatedContent || originalContent;
};

const getSearchableText = (item) =>
  [
    getDisplayContent(item),
    item?.content,
    item?.message,
    item?.text,
    item?.translatedContent,
    item?.originalContent,
    item?.senderName,
    item?.sendName,
    item?.userName,
  ]
    .map(normalizeSearchText)
    .filter(Boolean)
    .join(' ');

const tokenizeSearchText = (value) => {
  const text = normalizeSearchText(value);
  const tokens = new Set();
  const latinWords = text.match(/[a-z0-9]+/g) || [];
  latinWords.forEach((word) => {
    tokens.add(word);
    if (word.length > 2) {
      for (let i = 0; i <= word.length - 2; i += 1) tokens.add(word.slice(i, i + 2));
      for (let i = 0; i <= word.length - 3; i += 1) tokens.add(word.slice(i, i + 3));
    }
  });

  const cjkRuns = text.match(/[\u3400-\u9fff]+/g) || [];
  cjkRuns.forEach((run) => {
    for (let i = 0; i < run.length; i += 1) {
      tokens.add(run[i]);
      if (i + 1 < run.length) tokens.add(run.slice(i, i + 2));
      if (i + 2 < run.length) tokens.add(run.slice(i, i + 3));
    }
  });

  return Array.from(tokens).filter(Boolean);
};

const createHistoryMiniSearch = () => new MiniSearch({
  fields: ['content'],
  storeFields: ['id'],
  tokenize: tokenizeSearchText,
  processTerm: normalizeSearchText,
  searchOptions: {
    combineWith: 'AND',
    prefix: true,
    fuzzy: (term) => term.length > 3 ? 0.2 : false,
  },
});

const historySearchIndex = ref({
  engine: createHistoryMiniSearch(),
  itemById: new Map(),
  textById: new Map(),
});

const isTextMessageTypeSelected = () => {
  return normalizeMessageTypeValue(filters.messageType) === TEXT_MESSAGE_TYPE;
};

const getLocalCacheCryptoKey = async () => {
  if (localCacheCryptoKeyPromise) return localCacheCryptoKeyPromise;
  localCacheCryptoKeyPromise = (async () => {
    if (!getCryptoSubtle() || !window.crypto?.getRandomValues) return null;
    const keyName = `chat365_im_cache_aes_key_${currentUserId.value || 'default'}`;
    let rawKey = localStorage.getItem(keyName);
    if (!rawKey) {
      rawKey = randomBase64Key();
      localStorage.setItem(keyName, rawKey);
    }
    return importAesGcmKey(rawKey);
  })().catch((error) => {
    console.warn('[HistoryDrawer] local IndexedDB encryption unavailable:', error);
    return null;
  });
  return localCacheCryptoKeyPromise;
};

const decryptMessageCacheRow = async (row) => {
  if (!row || Number(row.enc) !== 1 || row.alg !== 'AES-256-GCM' || !row.cacheIv || !row.cacheCiphertext) {
    return row;
  }
  const key = await getLocalCacheCryptoKey();
  if (!key) return row;
  try {
    const decrypted = await decryptJsonWithKey(key, {
      iv: row.cacheIv,
      ciphertext: row.cacheCiphertext,
    });
    return { ...row, ...(decrypted || {}) };
  } catch (error) {
    console.warn('[HistoryDrawer] decrypt IndexedDB row failed:', error);
    return row;
  }
};

const mapCachedMessageRow = (row) => ({
  id: row.id,
  tempId: row.tempId,
  content: row.content,
  translatedContent: row.translatedContent,
  originalContent: row.originalContent,
  messageType: row.messageType,
  sendId: row.sendId,
  createTime: row.createTime,
  contextId: row.contextId,
  messageStatus: row.messageStatus,
  sendFailed: row.sendFailed || false,
  sendPending: row.sendPending || false,
  sessionId: row.sessionId,
  fileName: row.fileName || row.name || '',
});

const getLocalTextMessageDedupeKey = (item) => {
  const displayContent = normalizeSearchText(getDisplayContent(item));
  const minuteTime = Math.floor((getTimeValue(item) || 0) / 60000);
  if (displayContent) {
    return [
      'text',
      getPlainText(item?.sessionId || sessionId.value),
      getPlainText(item?.sendId),
      normalizeMessageTypeValue(item?.messageType || TEXT_MESSAGE_TYPE),
      minuteTime,
      displayContent,
    ].join(':');
  }
  const id = getPlainText(item?.id || item?.messageId);
  if (id) return `id:${id}`;
  const contextId = getPlainText(item?.contextId);
  if (contextId) return `context:${contextId}`;
  return [
    'fallback',
    getPlainText(item?.sendId),
    minuteTime,
    getPlainText(item?.tempId),
  ].join(':');
};

const getMessageCompletenessScore = (item) => {
  let score = 0;
  if (getPlainText(item?.id)) score += 8;
  if (getPlainText(item?.contextId)) score += 4;
  if (getPlainText(item?.translatedContent)) score += 4;
  if (getPlainText(item?.originalContent)) score += 3;
  if (getPlainText(item?.content)) score += 2;
  if (getPlainText(item?.createTime)) score += 1;
  if (item?.sendPending === false) score += 1;
  if (item?.sendFailed === false) score += 1;
  return score;
};

const dedupeLocalTextMessages = (list = []) => {
  const map = new Map();
  list.forEach((item) => {
    const key = getLocalTextMessageDedupeKey(item);
    const existing = map.get(key);
    if (!existing || getMessageCompletenessScore(item) >= getMessageCompletenessScore(existing)) {
      map.set(key, item);
    }
  });
  return Array.from(map.values());
};

const openLocalMessageDb = () => new Promise((resolve, reject) => {
  if (!('indexedDB' in window)) {
    reject(new Error('IndexedDB not supported'));
    return;
  }
  const req = window.indexedDB.open('imServiceDb', 1);
  req.onupgradeneeded = (event) => {
    const db = event.target.result;
    if (!db.objectStoreNames.contains('messages')) {
      const store = db.createObjectStore('messages', { keyPath: 'key' });
      store.createIndex('bySessionId', 'sessionId', { unique: false });
      store.createIndex('bySessionTime', ['sessionId', 'sortTime'], { unique: false });
    }
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error || new Error('open IndexedDB failed'));
});

const getLocalSessionTextMessages = async (currentSessionId) => {
  const sid = String(currentSessionId || '').trim();
  if (!sid) return [];
  try {
    const db = await openLocalMessageDb();
    const rawRows = await new Promise((resolve, reject) => {
      const tx = db.transaction(['messages'], 'readonly');
      const store = tx.objectStore('messages');
      const index = store.index('bySessionTime');
      const range = window.IDBKeyRange.bound([sid, 0], [sid, Number.MAX_SAFE_INTEGER]);
      const rows = [];
      const req = index.openCursor(range, 'prev');
      req.onsuccess = (event) => {
        const cursor = event.target.result;
        if (!cursor || rows.length >= IDB_SESSION_MESSAGE_LIMIT) {
          resolve(rows.reverse());
          return;
        }
        rows.push(cursor.value);
        cursor.continue();
      };
      req.onerror = () => reject(req.error || new Error('cursor failed'));
      tx.oncomplete = () => db.close();
    });
    const decryptedRows = await Promise.all(rawRows.map(decryptMessageCacheRow));
    const textMessages = decryptedRows
      .map(mapCachedMessageRow)
      .filter((item) => normalizeMessageTypeValue(item.messageType || TEXT_MESSAGE_TYPE) === TEXT_MESSAGE_TYPE);
    return dedupeLocalTextMessages(textMessages);
  } catch (error) {
    console.warn('[HistoryDrawer] load local text history failed:', error);
    return [];
  }
};

const getLocalFileNameMap = async (currentSessionId) => {
  const sid = String(currentSessionId || '').trim();
  const nameMap = new Map();
  if (!sid) return nameMap;
  try {
    const db = await openLocalMessageDb();
    const rawRows = await new Promise((resolve, reject) => {
      const tx = db.transaction(['messages'], 'readonly');
      const store = tx.objectStore('messages');
      const index = store.index('bySessionTime');
      const range = window.IDBKeyRange.bound([sid, 0], [sid, Number.MAX_SAFE_INTEGER]);
      const rows = [];
      const req = index.openCursor(range, 'prev');
      req.onsuccess = (event) => {
        const cursor = event.target.result;
        if (!cursor || rows.length >= IDB_SESSION_MESSAGE_LIMIT) {
          resolve(rows);
          return;
        }
        rows.push(cursor.value);
        cursor.continue();
      };
      req.onerror = () => reject(req.error || new Error('cursor failed'));
      tx.oncomplete = () => db.close();
    });
    const decryptedRows = await Promise.all(rawRows.map(decryptMessageCacheRow));
    decryptedRows.forEach((row) => {
      const fileName = String(row?.fileName || row?.name || '').trim();
      if (!fileName) return;
      [row?.id, row?.messageId, row?.contextId].forEach((key) => {
        const id = String(key ?? '').trim();
        if (id) nameMap.set(id, fileName);
      });
    });
  } catch (error) {
    console.warn('[HistoryDrawer] load local file names failed:', error);
  }
  return nameMap;
};

const mergeLocalFileNames = async (list, currentSessionId) => {
  if (!Array.isArray(list) || !list.length) return list || [];
  const nameMap = await getLocalFileNameMap(currentSessionId);
  if (!nameMap.size) return list;
  return list.map((item) => {
    if (String(item?.fileName || item?.name || '').trim()) return item;
    const matchedName = [item?.id, item?.messageId, item?.contextId]
      .map((key) => nameMap.get(String(key ?? '').trim()))
      .find(Boolean);
    return matchedName ? { ...item, fileName: matchedName } : item;
  });
};

const rebuildHistorySearchIndex = (list = []) => {
  const engine = createHistoryMiniSearch();
  const itemById = new Map();
  const textById = new Map();
  const documents = [];

  list.forEach((item, index) => {
    if (!isTextMessage(item)) return;
    const id = getSearchRecordId(item, index);
    const text = getSearchableText(item);
    itemById.set(id, item);
    textById.set(id, text);
    if (text) documents.push({ id, content: text });
  });

  if (documents.length) {
    engine.addAll(documents);
  }
  historySearchIndex.value = { engine, itemById, textById };
};

const searchLoadedHistory = (keyword, version = 0) => {
  void version;
  const normalizedKeyword = normalizeSearchText(keyword);
  if (!normalizedKeyword) return records.value;
  if (!isTextMessageTypeSelected()) return records.value;

  const tokens = tokenizeSearchText(normalizedKeyword);
  if (!tokens.length) return [];

  const { engine, itemById, textById } = historySearchIndex.value;
  const miniSearchResults = engine.search(normalizedKeyword);
  const ids = miniSearchResults.map((item) => String(item.id));

  return ids
    .filter((id) => {
      const text = textById.get(id) || '';
      return text.includes(normalizedKeyword) || tokens.every((token) => text.includes(token));
    })
    .map((id) => itemById.get(id))
    .filter(Boolean);
};
 //   消息列表
const displayRecords = computed(() => {
  const range = Array.isArray(filters.timeRange) ? filters.timeRange.map(Number) : null;
  return searchLoadedHistory(filters.content, localSearchVersion.value)
    .filter((item) => {
      if (!range || range.length !== 2) return true;
      const time = getTimeValue(item);
      return time >= range[0] && time <= range[1];
    })
    .slice()
    .sort((a, b) => getTimeValue(b) - getTimeValue(a));
});
// 格式化日期标签
const formatDateLabel = (date) => {
  if (!date) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
 // 已选择日期标签
const selectedDateLabel = computed(() => {
  if (!selectedStartDate.value || !selectedEndDate.value) return '日期';
  const startLabel = formatDateLabel(selectedStartDate.value);
  const endLabel = formatDateLabel(selectedEndDate.value);
  return startLabel === endLabel ? startLabel : `${startLabel} 至 ${endLabel}`;
});

 // 待处理日期范围标签
const pendingRangeLabel = computed(() => {
  if (!pendingStartDate.value) return '请选择开始日期';
  if (!pendingEndDate.value) return `开始：${formatDateLabel(pendingStartDate.value)}，请选择结束日期`;
  return `${formatDateLabel(pendingStartDate.value)} 至 ${formatDateLabel(pendingEndDate.value)}`;
});
// 日历天数
const calendarDays = computed(() => {
  const year = datePickerYear.value;
  const monthIndex = datePickerMonth.value - 1;
  const firstDate = new Date(year, monthIndex, 1);
  const startOffset = (firstDate.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const previousMonthDays = new Date(year, monthIndex, 0).getDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  return Array.from({ length: totalCells }, (_, index) => {
    const dayNumber = index - startOffset + 1;
    let date;
    let inMonth = true;
    if (dayNumber <= 0) {
      date = new Date(year, monthIndex - 1, previousMonthDays + dayNumber);
      inMonth = false;
    } else if (dayNumber > daysInMonth) {
      date = new Date(year, monthIndex + 1, dayNumber - daysInMonth);
      inMonth = false;
    } else {
      date = new Date(year, monthIndex, dayNumber);
    }

    return {
      key: `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`,
      label: date.getDate(),
      date,
      inMonth,
      isFuture: getDateOnlyTime(date) > todayTime,
    };
  });
});
  // 
const isSameDate = (left, right) =>
  !!left && !!right &&
  left.getFullYear() === right.getFullYear() &&
  left.getMonth() === right.getMonth() &&
  left.getDate() === right.getDate();
// 格式化日期
const getDateOnlyTime = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const todayTime = getDateOnlyTime(todayDate);

// 判断是否是未来的月份
const isFutureMonth = (month) =>
  datePickerYear.value === now.getFullYear() && Number(month) > now.getMonth() + 1;

// 判断是否是选中的日期
const isSelectedCalendarDay = (day) =>
  isSameDate(day.date, pendingStartDate.value) || isSameDate(day.date, pendingEndDate.value);

// 判断是否是范围开始日期
const isRangeStartDay = (day) => isSameDate(day.date, pendingStartDate.value);

// 判断是否是范围结束日期
const isRangeEndDay = (day) => isSameDate(day.date, pendingEndDate.value);

// 判断是否是范围内的日期
const isCalendarDayInRange = (day) => {
  if (!pendingStartDate.value || !pendingEndDate.value) return false;
  const time = getDateOnlyTime(day.date);
  return time > getDateOnlyTime(pendingStartDate.value) && time < getDateOnlyTime(pendingEndDate.value);
};

// 同步日期
const syncPickerDate = (date) => {
  if (!date) return;
  datePickerYear.value = date.getFullYear();
  datePickerMonth.value = date.getMonth() + 1;
  pendingStartDate.value = selectedStartDate.value
    ? new Date(selectedStartDate.value.getFullYear(), selectedStartDate.value.getMonth(), selectedStartDate.value.getDate())
    : new Date(date.getFullYear(), date.getMonth(), date.getDate());
  pendingEndDate.value = selectedEndDate.value
    ? new Date(selectedEndDate.value.getFullYear(), selectedEndDate.value.getMonth(), selectedEndDate.value.getDate())
    : null;
};

// 切换日期选择器
const toggleDatePicker = () => {
  if (!datePickerVisible.value) {
    syncPickerDate(selectedStartDate.value || new Date());
  }
  datePickerVisible.value = !datePickerVisible.value;
};

// 选择日历日期
const selectCalendarDay = (day) => {
  if (day.isFuture) return;
  const selected = new Date(day.date.getFullYear(), day.date.getMonth(), day.date.getDate());
  if (!pendingStartDate.value || (pendingStartDate.value && pendingEndDate.value)) {
    pendingStartDate.value = selected;
    pendingEndDate.value = null;
  } else if (getDateOnlyTime(selected) < getDateOnlyTime(pendingStartDate.value)) {
    pendingEndDate.value = pendingStartDate.value;
    pendingStartDate.value = selected;
  } else {
    pendingEndDate.value = selected;
  }
  datePickerYear.value = day.date.getFullYear();
  datePickerMonth.value = day.date.getMonth() + 1;
};

// 取消日期选择器
const cancelDatePicker = () => {
  datePickerVisible.value = false;
};

// 确认日期选择器
const confirmDatePicker = () => {
  if (!pendingStartDate.value) return;
  const startDate = pendingStartDate.value;
  const endDate = pendingEndDate.value || pendingStartDate.value;
  const start = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(), 0, 0, 0, 0).getTime();
  const end = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate(), 23, 59, 59, 999).getTime();
  selectedStartDate.value = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  selectedEndDate.value = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  filters.timeRange = [start, end];
  datePickerVisible.value = false;
  handleSearch();
};

// 获取消息内容
const getContent = (item) =>
  getDisplayContent(item);

const getHighlightedContentParts = (item) => {
  const text = getContent(item);
  const keyword = String(filters.content || '').trim();
  if (!text || !keyword) return [{ text, highlighted: false }];

  const lowerText = text.toLowerCase();
  const lowerKeyword = keyword.toLowerCase();
  const parts = [];
  let startIndex = 0;
  let matchIndex = lowerText.indexOf(lowerKeyword, startIndex);

  while (matchIndex !== -1) {
    if (matchIndex > startIndex) {
      parts.push({
        text: text.slice(startIndex, matchIndex),
        highlighted: false,
      });
    }
    const endIndex = matchIndex + keyword.length;
    parts.push({
      text: text.slice(matchIndex, endIndex),
      highlighted: true,
    });
    startIndex = endIndex;
    matchIndex = lowerText.indexOf(lowerKeyword, startIndex);
  }

  if (startIndex < text.length) {
    parts.push({
      text: text.slice(startIndex),
      highlighted: false,
    });
  }

  return parts;
};

// 获取消息类型
const getMessageType = (item) => String(item?.messageType ?? '').trim();

// 获取媒体URL
const getMediaUrl = (item) =>
  String(
    item?.content ||
    item?.fileUrl ||
    item?.url ||
    item?.mediaUrl ||
    item?.resourceUrl ||
    item?.attachmentUrl ||
    ''
  ).trim();

// 判断是否是文本消息
const isTextMessage = (item) => {
  const type = getMessageType(item);
  return type === '0' || !type;
};

// 判断是否是撤回消息
const isRevokedMessage = (item) => Number(item?.messageStatus) === 2;

// 判断是否是图片消息
const isImageMessage = (item) => getMessageType(item) === '1';

// 判断是否是音频消息
const isAudioMessage = (item) => getMessageType(item) === '2';

// 判断是否是视频消息
const isVideoMessage = (item) => getMessageType(item) === '4';

// 判断是否是文件消息
const isFileMessage = (item) => getMessageType(item) === '6';

// 获取原始文件名：优先消息字段，避免 URL 上的哈希文件名
const getOriginalFileName = (item) => {
  const rawName = String(
    item?.fileName ||
    item?.originalFileName ||
    item?.originFileName ||
    item?.name ||
    item?.file_name ||
    ''
  ).trim();
  return rawName;
};

// 获取文件名
const getFileName = (item) => {
  const originalName = getOriginalFileName(item);
  if (originalName) return originalName;
  const raw = getMediaUrl(item) || getContent(item);
  return getFileNameByUrl(raw);
};

// 获取文件图标
const getFileIcon = (item) => {
  const raw = getOriginalFileName(item) || getMediaUrl(item) || getContent(item);
  return getFileSvgDataUrl(raw, {
    ext: getFileExt(raw),
    type: getFileTypeByUrl(raw),
  });
};

// 关闭文件右键菜单
const closeFileContextMenu = () => {
  fileContextMenu.visible = false;
  fileContextMenu.item = null;
};

// 打开文件右键菜单
const openFileContextMenu = (event, item) => {
  fileContextMenu.visible = true;
  fileContextMenu.x = event.clientX;
  fileContextMenu.y = event.clientY;
  fileContextMenu.item = item;
};

// 下载文件
const downloadFile = (item) => {
  const url = getMediaUrl(item);
  if (!url) return;
  const link = document.createElement('a');
  link.href = url;
  link.download = getFileName(item);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

// 下载上下文文件
const downloadContextFile = () => {
  if (fileContextMenu.item) {
    downloadFile(fileContextMenu.item);
  }
  closeFileContextMenu();
};

// 格式化音频时长
const formatAudioDuration = (value) => {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string' && /^\d{1,2}:\d{2}$/.test(value.trim())) return value.trim();
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue) || numberValue <= 0) return '';
  const totalSeconds = Math.max(1, Math.round(numberValue > 1000 ? numberValue / 1000 : numberValue));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes == 0) {
    return `${seconds}"`
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
};

// 获取原始音频时长
const getRawAudioDuration = (item) =>
  item?.duration ??
  item?.audioDuration ??
  item?.voiceDuration ??
  item?.mediaDuration ??
  item?.fileDuration ??
  item?.seconds ??
  item?.audioSeconds ??
  '';

// 获取音频时长文本
const getAudioDurationText = (item) => {
  const rawText = formatAudioDuration(getRawAudioDuration(item));
  if (rawText) return rawText;
  return audioDurationMap.value[getItemKey(item)] || '--:--';
};

// 设置音频时长
const setAudioDuration = (item, duration) => {
  const text = formatAudioDuration(duration);
  if (!text) return;
  const key = getItemKey(item);
  if (audioDurationMap.value[key] === text) return;
  audioDurationMap.value = {
    ...audioDurationMap.value,
    [key]: text,
  };
};

// 处理音频元数据加载
const handleAudioMetadataLoaded = (item, event) => {
  setAudioDuration(item, event?.target?.duration);
};

// 停止音频播放
const stopAudioMessage = () => {
  if (historyAudioPlayer) {
    historyAudioPlayer.pause();
    historyAudioPlayer.removeAttribute('src');
    historyAudioPlayer.load();
    historyAudioPlayer = null;
  }
  playingAudioKey.value = '';
};

// 判断音频是否正在播放
const isAudioPlaying = (item) => playingAudioKey.value === getItemKey(item);

// 切换音频播放
const toggleAudioMessage = async (item) => {
  const url = getMediaUrl(item);
  if (!url) return;
  const key = getItemKey(item);
  if (playingAudioKey.value === key && historyAudioPlayer) {
    stopAudioMessage();
    return;
  }
  // 停止其他音频
  stopAudioMessage();
  const audio = new Audio(url);
  historyAudioPlayer = audio;
  playingAudioKey.value = key;

  audio.addEventListener('loadedmetadata', () => setAudioDuration(item, audio.duration), { once: true });
  audio.addEventListener('ended', stopAudioMessage, { once: true });
  audio.addEventListener('error', stopAudioMessage, { once: true });

  try {
    await audio.play();
  } catch (error) {
    console.error('[HistoryDrawer] play audio failed:', error);
    stopAudioMessage();
  }
};

// 获取发送人名称
const getSenderName = (item) => {
  const sendId = String(item?.sendId || '');
  if (!sendId) return '未知发送人';
  if (props.activeSession && String(props.activeSession.user1Id) === sendId) {
    return String(props.activeSession.remark || props.activeSession.user1Id).trim();
  }
  if (senderNameMap.value[sendId]) {
    return senderNameMap.value[sendId];
  }
  void fetchSenderName(sendId);
  return String(item?.senderName || item?.sendName || item?.userName || sendId || '未知发送人').trim();
};
  // 获取消息头像标签
 const getMsgAvatarLabel = (msg) => {
  if (isSelf(msg)) return 'ME';
  const sendId = String(msg.sendId || '');
  const profileName = senderNameMap.value[sendId];
  if (profileName) {
    return profileName.length <= 2
      ? profileName
      : profileName.substring(0, 1).toUpperCase();
  }
  const recvId = getSessionRecvId(msg);
  if (recvId && String(recvId) === sendId) {
  }
  return 'U';
}; 
// 获取会话接收ID
const getSessionRecvId = (msg) => {
  const session = props.activeSession;
  if (!session) return msg?.recvId ?? '';
  return session.recvId ?? session.user1Id ?? msg?.recvId ?? '';
};
  // 获取来源标签
const getSourceLabel = (item) =>
  String(item?.sessionName || item?.sourceName || item?.sessionId || sessionLabel.value || '').trim();
  // 获取消息类型标签
const getMessageTypeLabel = (value) => {
  const matched = messageTypeOptions.value.find((item) => String(item.value) === String(value));
  return matched?.label || `类型 ${value ?? ''}`;
};
  // 获取消息key
const getItemKey = (item) =>
  String(item?.id || item?.messageId || item?.contextId || `${item?.sessionId || sessionId.value}:${getTimeValue(item)}:${getContent(item)}`);
  // 格式化时间
const formatTime = (value) => {
  const time = getTimeValue({ createTime: value });
  if (!time) return '--';
  const date = new Date(time);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
// 异步拉取单个发送人名字
const fetchSenderName = async (sendId) => {
  if (!sendId) return;
  if (senderNameMap.value[sendId] || senderNameLoadingIds.has(sendId)) return;
  senderNameLoadingIds.add(sendId);
  try {
    const res = await getAccountProfilesByIds([sendId]);
    const profiles = Array.isArray(res?.data) ? res.data : (res?.data?.records || []);
    if (profiles.length > 0) {
      const p = profiles[0];
      const name = p.name || p.nickname || p.accountName || p.userName || '';
      if (name) {
        senderNameMap.value = {
          ...senderNameMap.value,
          [sendId]: name,
        };
      }
    }
  } catch (error) {
    console.error('[HistoryDrawer] fetch sender name failed for id:', sendId, error);
  } finally {
    senderNameLoadingIds.delete(sendId);
  }
};

// 批量解析列表中所有未缓存的发送人名字
const resolveSenderNames = async (list) => {
  if (!Array.isArray(list) || !list.length) return;
  const idsToFetch = [
    ...new Set(
      list
        .map((m) => String(m.sendId || ''))
        .filter((id) => {
          if (!id) return false;
          if (props.activeSession && String(props.activeSession.user1Id) === id) return false;
          return !senderNameMap.value[id] && !senderNameLoadingIds.has(id);
        })
    )
  ];
  if (!idsToFetch.length) return;
  idsToFetch.forEach((id) => senderNameLoadingIds.add(id));
  try {
    const res = await getAccountProfilesByIds(idsToFetch);
    const profiles = Array.isArray(res?.data) ? res.data : (res?.data?.records || []);
    const nextMap = { ...senderNameMap.value };
    profiles.forEach((p) => {
      const id = String(p.accountId ?? p.id ?? '');
      const name = p.name || p.nickname || p.accountName || p.userName || '';
      if (id && name) nextMap[id] = name;
    });
    senderNameMap.value = nextMap;
  } catch (error) {
    console.error('[HistoryDrawer] resolveSenderNames failed:', error);
  } finally {
    idsToFetch.forEach((id) => senderNameLoadingIds.delete(id));
  }
};
// 加载消息类型字典
const loadMessageTypes = async () => {
  try {
    const res = await getDictListData('box_im_message_type');
    messageTypeOptions.value = normalizeDictOptions(res);
    if (!hasSelectedMessageType() && messageTypeOptions.value.length) {
      filters.messageType = normalizeMessageTypeValue(messageTypeOptions.value[0].value);
    }
  } catch (error) {
    console.error('[HistoryDrawer] load message type failed:', error);
  }
};
  // 处理时间段改变
const handleSegmentChange = (val) => {
  filters.messageType = normalizeMessageTypeValue(val);
  handleSearch();
};
const handleLocalSearch = () => {
  if (!isTextMessageTypeSelected()) return;
  localSearchVersion.value += 1;
};

const loadLocalTextHistory = async () => {
  if (!sessionId.value) {
    records.value = [];
    rebuildHistorySearchIndex([]);
    return;
  }
  const requestSeq = ++historySearchSeq;
  const requestSessionId = sessionId.value;
  loading.value = true;
  try {
    const list = await getLocalSessionTextMessages(requestSessionId);
    if (requestSeq !== historySearchSeq || requestSessionId !== sessionId.value) return;
    records.value = list;
    rebuildHistorySearchIndex(list);
    void resolveSenderNames(list);
    handleLocalSearch();
  } finally {
    if (requestSeq === historySearchSeq && requestSessionId === sessionId.value) {
      loading.value = false;
    }
  }
};
  // 处理搜索
const handleSearch = async () => {
  if (!sessionId.value) {
    ElMessage.warning('请先选择会话');
    return;
  }
  if (!hasSelectedMessageType()) {
    ElMessage.warning('请选择消息类型');
    return;
  }
  if (isTextMessageTypeSelected()) {
    await loadLocalTextHistory();
    return;
  }
  const [startTimestamp, endTimestamp] = Array.isArray(filters.timeRange) && filters.timeRange.length === 2
    ? filters.timeRange
    : createDayTimeRange(todayDate);
  filters.timeRange = [startTimestamp, endTimestamp];
  const startTime = formatDateTime(startTimestamp);
  const endTime = formatDateTime(endTimestamp);
  const requestSeq = ++historySearchSeq;
  const requestSessionId = sessionId.value;

  loading.value = true;
  try {
    const res = await searchHistory({
      sessionId:  Number(requestSessionId),
      content: '',
      messageType: Number(filters.messageType),
      startTime,
      endTime,
    });
    if (requestSeq !== historySearchSeq || requestSessionId !== sessionId.value) return;
    const list = normalizeList(res);
    const decryptedList = await decryptHistoryList(list);
    if (requestSeq !== historySearchSeq || requestSessionId !== sessionId.value) return;
    const mergedList = await mergeLocalFileNames(decryptedList, requestSessionId);
    if (requestSeq !== historySearchSeq || requestSessionId !== sessionId.value) return;
    records.value = mergedList;
    rebuildHistorySearchIndex(mergedList);
    void resolveSenderNames(mergedList);
  } catch (error) {
    if (requestSeq !== historySearchSeq || requestSessionId !== sessionId.value) return;
    console.error('[HistoryDrawer] search history failed:', error);
    records.value = [];
    rebuildHistorySearchIndex([]);
  } finally {
    if (requestSeq === historySearchSeq && requestSessionId === sessionId.value) {
      loading.value = false;
    }
  }
};
//定位消息
const handleLocate = (item) => {
  emit('locate', item);
};

  // 监听visible
watch(
  () => props.visible,
  async (visible) => {
    if (!visible) return;
    await loadMessageTypes();
    await handleSearch();
  }
);
  // 监听sessionId
watch(sessionId, async (nextSessionId, prevSessionId) => {
  historySearchSeq += 1;
  records.value = [];
  rebuildHistorySearchIndex([]);
  senderNameMap.value = {};
  closeFileContextMenu();
  stopAudioMessage();
  if (!nextSessionId || nextSessionId === prevSessionId || !props.visible) return;
  if (!messageTypeOptions.value.length) {
    await loadMessageTypes();
  }
  await handleSearch();
});
  // 监听datePickerYear
watch(datePickerYear, () => {
  if (isFutureMonth(datePickerMonth.value)) {
    datePickerMonth.value = now.getMonth() + 1;
  }
});
  // 挂载
  // 挂载
onMounted(async () => {
  window.addEventListener('click', closeFileContextMenu);
  await loadMessageTypes();
  await handleSearch();
});
  // 卸载
onUnmounted(() => {
  window.removeEventListener('click', closeFileContextMenu);
  closeFileContextMenu();
  stopAudioMessage();
});

// 随机颜色
const avatarGradients = [
  'linear-gradient(135deg, #409eff 0%, #409eff 100%)',
  'linear-gradient(135deg, #67c23a 0%, #67c23a 100%)',
  'linear-gradient(135deg, #909399 0%, #909399 100%)',
];
  // 归一化ID
const normalizeId = (value) => String(value ?? '').trim();
  // 分割ID
const splitIds = (value) =>
  normalizeId(value)
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  // 获取当前账号ID
const getCurrentAccountIds = () => [
  normalizeId(currentUserId.value),
  normalizeId(userInfo.accountId),
  normalizeId(userInfo.id),
].filter(Boolean);
  // 获取其他账号ID
const getOtherAccountIds = (msg) => {
  const session = props.activeSession || {};
  const currentIds = new Set(getCurrentAccountIds());
  return [
    ...splitIds(session.multipartServiceId),
  ].filter((id) => id && !currentIds.has(id));
};
  // 获取插件ID
const getPluginIds = (msg) => {
  const session = props.activeSession || {};
  return [
    normalizeId(sessionLabel.value),
  ].filter(Boolean);
};
    // 获取头像渐变
const getAvatarGradient = (msg) => {
  const sendId = normalizeId(msg?.sendId);
  if (!sendId) return avatarGradients[2];
  if (getCurrentAccountIds().includes(sendId)) return avatarGradients[0];
  if (getOtherAccountIds(msg).includes(sendId)) return avatarGradients[1];
  if (getPluginIds(msg).includes(sendId)) return avatarGradients[2];
  return avatarGradients[2];
};
  // 获取头像样式
const getAvatarStyle = (msg) => ({
  background: getAvatarGradient(msg),
  color: '#ffffff',
  textShadow: '0 1px 1px rgba(0, 0, 0, 0.1)',
});
</script>

<style scoped>
/* 核心设计系统变量 */
.history-drawer {
  --primary-color: #409eff;
  --primary-hover: #409eff;
  --primary-light: rgba(99, 102, 241, 0.08);
  --bg-drawer: #f8fafc;
  --bg-card: #ffffff;
  --border-color: #e2e8f0;
  --text-main: #1e293b;
  --text-muted: #64748b;
  --text-light: #94a3b8;
  --radius-sm: 6px;
  --radius-md: 10px;
  --shadow-sm: 0 1px 3px rgba(0, 0, 0, 0.05);
  --shadow-md: 0 4px 6px -1px rgba(0, 0, 0, 0.05), 0 2px 4px -1px rgba(0, 0, 0, 0.03);
  --shadow-hover: 0 12px 20px -8px rgba(99, 102, 241, 0.15), 0 4px 12px -2px rgba(99, 102, 241, 0.1);
  --transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);

  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg-drawer);
  color: var(--text-main);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}

/* 抽屉头部美化 */
.drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 24px;
  background: var(--bg-card);
  border-bottom: 1px solid var(--border-color);
  box-shadow: var(--shadow-sm);
  z-index: 10;
}

.header-info {
  display: flex;
  flex-direction: column;
}

.drawer-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-main);
  letter-spacing: -0.01em;
  text-align: left;
}

.drawer-subtitle {
  margin-top: 5px;
  font-size: 12px;
  color: var(--text-muted);
  background: #f1f5f9;
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.subtitle-icon {
  font-size: 8px;
  color: var(--primary-color);
  animation: pulse 2s infinite;
}

@keyframes pulse {
  0% { opacity: 0.4; }
  50% { opacity: 1; }
  100% { opacity: 0.4; }
}

.close-btn {
  font-size: 18px;
  color: var(--text-muted);
  transition: var(--transition);
}

.close-btn:hover {
  background-color: #f1f5f9 !important;
  color: var(--text-main) !important;
  transform: rotate(90deg);
}

/* 过滤栏卡片化美化 */
.drawer-filters {
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding: 18px 10px 16px;
  background: var(--bg-card);
  border-bottom: 1px solid var(--border-color);
  box-shadow: var(--shadow-sm);
  z-index: 5;
}

.filter-row {
  position: relative;
}

/* 消息搜索输入框 */
.search-input :deep(.el-input__wrapper) {
  height: 38px;
  padding: 0 12px;
  background: #f8fafc;
  border-radius: 9px;
  box-shadow: 0 0 0 1px #dfe6ee inset;
  transition: background-color 0.16s ease, box-shadow 0.16s ease;
}

.search-input :deep(.el-input__wrapper:hover) {
  background: #ffffff;
  box-shadow: 0 0 0 1px #b8c7d7 inset;
}

.search-input :deep(.el-input__wrapper.is-focus) {
  background: #ffffff;
  box-shadow: 0 0 0 1px #3b82f6 inset, 0 0 0 3px rgba(59, 130, 246, 0.12) !important;
}

.search-input :deep(.el-input__inner) {
  font-size: 13px;
  color: var(--text-main);
}

.search-input :deep(.el-input__inner::placeholder) {
  color: #9aa7b6;
}

.search-input :deep(.el-input__icon) {
  color: #8fa0b2;
  font-size: 15px;
}

/* 消息类型分段选择器美化 */
.tabs-row {
  margin: 8px 0 0;
  padding: 0 10px;
}

.message-type-segmented {
  display: flex;
  width: 100%;
  border-bottom: 2px solid var(--border-color);
  background-color: transparent;
  padding: 0;
  box-shadow: none;
}

.segment-item {
  flex: 1;
  border: none;
  background: transparent;
  outline: none;
  font-size: 14px;
  font-weight: 500;
  color: var(--text-muted);
  padding: 10px 0;
  cursor: pointer;
  position: relative;
  transition: all 0.25s ease;
  display: inline-flex;
  justify-content: center;
  align-items: center;
  white-space: nowrap;
  border-bottom: 2px solid transparent;
  margin-bottom: -2px;
}

.segment-item:hover:not(.is-active) {
  color: var(--primary-color);
  background-color: transparent;
}

.segment-item:active:not(.is-active) {
  opacity: 0.8;
}

.segment-item.is-active {
  color: var(--primary-color);
  font-weight: 600;
  border-bottom: 2px solid var(--primary-color);
}

/* 只读的筛选会话框 */
.source-row {
  display: flex;
  align-items: center;
  gap: 12px;
  background: #f8fafc;
  padding: 6px 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-color);
}

.source-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-muted);
  white-space: nowrap;
  background: #e2e8f0;
  padding: 2px 6px;
  border-radius: 4px;
}

.source-input :deep(.el-input__wrapper) {
  background: transparent !important;
  box-shadow: none !important;
  padding: 0;
}

.source-input :deep(.el-input__inner) {
  font-size: 12px;
  color: var(--text-main);
  font-weight: 500;
}

/* 时间选择与按钮组合行 */
.time-action-row {
  display: flex;
  gap: 10px;
  align-items: center;
}

.date-shortcut-row {
  margin-top: 10px;
  position: relative;
  z-index: 20;
}

.date-filter {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.date-shortcut-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 11px 0 12px;
  border: 1px solid #dfe6ee;
  border-radius: 5px;
  background: #f8fafc;
  color: #1f2937;
  font-size: 13px;
  line-height: 30px;
  cursor: pointer;
  transition: background-color 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
}

.date-shortcut-btn:hover {
  background: #ffffff;
  border-color: #b8c7d7;
}

.date-shortcut-btn:focus-visible {
  outline: none;
  border-color: #3b82f6;
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.12);
}

.date-shortcut-arrow {
  width: 0;
  height: 0;
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
  border-top: 5px solid #6b7280;
}

.send-date-panel {
  position: absolute;
  top: 38px;
  left: -7px;
  z-index: 60;
  width: 280px;
  min-height: 360px;
  padding: 27px 23px 28px;
  box-sizing: border-box;
  background: #ffffff;
  border: 1px solid #d8d8d8;
  border-radius: 6px;
  box-shadow: 0 2px 7px rgba(0, 0, 0, 0.16);
  color: #1f2329;
}

.send-date-arrow {
  position: absolute;
  top: -9px;
  left: 18px;
  width: 16px;
  height: 16px;
  background: #ffffff;
  border-left: 1px solid #d8d8d8;
  border-top: 1px solid #d8d8d8;
  transform: rotate(45deg);
}

.send-date-title {
  position: relative;
  z-index: 1;
  margin-bottom: 6px;
  font-size: 13px;
  line-height: 18px;
  color: #1f2329;
}

.send-date-range-status {
  min-height: 16px;
  margin-bottom: 12px;
  font-size: 12px;
  line-height: 16px;
  color: #8a8f98;
}

.send-date-controls {
  display: flex;
  gap: 12px;
  margin-bottom: 17px;
}

.send-date-select {
  flex: 1;
  min-width: 0;
}

.send-date-select :deep(.el-select__wrapper) {
  min-height: 30px;
  height: 30px;
  padding: 0 8px 0 10px;
  border-radius: 6px;
  background: #fbfcfd;
  box-shadow: 0 0 0 1px #dfe5ec inset;
  color: #1f2329;
  font-size: 12px;
  font-weight: 500;
  transition: border-color 0.16s ease, box-shadow 0.16s ease, background-color 0.16s ease;
}

.send-date-select :deep(.el-select__wrapper:hover) {
  background: #ffffff;
  box-shadow: 0 0 0 1px #b9c6d3 inset;
}

.send-date-select :deep(.el-select__wrapper.is-focused) {
  background: #ffffff;
  box-shadow: 0 0 0 1px #00c783 inset, 0 0 0 2px rgba(0, 199, 131, 0.12);
}

.send-date-select :deep(.el-select__selected-item) {
  color: #1f2329;
  font-size: 12px;
  font-weight: 600;
}

.send-date-select :deep(.el-select__caret) {
  color: #ffffff;
}

.send-date-select :deep(.el-select__suffix) {
  width: 20px;
  height: 20px;
  margin-right: -3px;
  border-radius: 3px;
  background: #00c783;
  justify-content: center;
}

:global(.history-date-select-popper) {
  border: 1px solid #dfe6ee !important;
  border-radius: 7px !important;
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.14) !important;
}

:global(.history-date-select-popper .el-select-dropdown__wrap) {
  max-height: 224px;
}

:global(.history-date-select-popper .el-select-dropdown__list) {
  padding: 5px;
}

:global(.history-date-select-popper .el-select-dropdown__item) {
  height: 28px;
  padding: 0 10px;
  border-radius: 5px;
  color: #1f2937;
  font-size: 13px;
  line-height: 28px;
}

:global(.history-date-select-popper .el-select-dropdown__item.hover),
:global(.history-date-select-popper .el-select-dropdown__item:hover) {
  background: #f1f7ff;
  color: #1677ff;
}

:global(.history-date-select-popper .el-select-dropdown__item.selected) {
  background: #1677ff;
  color: #ffffff;
  font-weight: 600;
}

:global(.history-date-select-popper .el-select-dropdown__item.is-disabled) {
  background: transparent;
  color: #c1c7cf;
}

.send-date-weekdays,
.send-date-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  column-gap: 0;
}

.send-date-weekdays {
  margin-bottom: 8px;
}

.send-date-weekdays span {
  height: 18px;
  text-align: center;
  color: #8a8f98;
  font-size: 13px;
  line-height: 18px;
}

.send-date-day {
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: #1f2329;
  font-size: 14px;
  line-height: 32px;
  text-align: center;
  cursor: pointer;
}

.send-date-day:hover {
  background: #f1f5f9;
}

.send-date-day.is-muted {
  color: #9aa0a6;
}

.send-date-day.is-disabled,
.send-date-day:disabled {
  color: #c1c7cf;
  cursor: not-allowed;
  opacity: 0.62;
}

.send-date-day.is-disabled:hover,
.send-date-day:disabled:hover {
  background: transparent;
}

.send-date-day.is-in-range {
  border-radius: 0;
  background: rgba(0, 199, 131, 0.12);
  color: #00a66d;
}

.send-date-day.is-selected {
  background: #00c783;
  color: #ffffff;
}

.send-date-day.is-range-start {
  border-radius: 50% 0 0 50%;
}

.send-date-day.is-range-end {
  border-radius: 0 50% 50% 0;
}

.send-date-day.is-range-start.is-range-end,
.send-date-day.is-selected:not(.is-range-start):not(.is-range-end) {
  border-radius: 50%;
}

.send-date-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}

.send-date-cancel,
.send-date-confirm {
  min-width: 52px;
  height: 30px;
  border: 0;
  border-radius: 7px;
  font-size: 14px;
  cursor: pointer;
}

.send-date-cancel {
  background: #f4f4f5;
  color: #1f2329;
}

.send-date-confirm {
  background: #00c783;
  color: #ffffff;
}

.time-picker {
  flex: 1;
}

.time-picker :deep(.el-input__wrapper) {
  background-color: #f8fafc;
  border-radius: var(--radius-md);
  box-shadow: 0 0 0 1px var(--border-color) inset;
  transition: var(--transition);
  padding: 4px 12px;
}

.time-picker :deep(.el-input__wrapper:hover) {
  box-shadow: 0 0 0 1px var(--text-light) inset;
}

.time-picker :deep(.el-input__wrapper.is-focus) {
  background-color: var(--bg-card);
  box-shadow: 0 0 0 1px var(--primary-color) inset, 0 0 0 3px rgba(99, 102, 241, 0.15) !important;
}

.time-picker :deep(.el-range-input) {
  font-size: 12px;
  color: var(--text-main);
}

.time-picker :deep(.el-range-separator) {
  font-size: 12px;
  color: var(--text-muted);
}

.query-btn {
  margin-left: auto;
  border-radius: var(--radius-md);
  padding: 8px 16px;
  font-size: 13px;
  font-weight: 500;
  background: var(--primary-color);
  border-color: var(--primary-color);
  box-shadow: 0 2px 4px rgba(99, 102, 241, 0.2);
  transition: var(--transition);
}

.query-btn:hover {
  background: var(--primary-hover);
  border-color: var(--primary-hover);
  transform: translateY(-1px);
  box-shadow: 0 4px 8px rgba(99, 102, 241, 0.35);
}

.query-btn:active {
  transform: translateY(0);
}

/* 历史列表容器 */
.history-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 20px 24px;
}

/* 历史列表滚动条美化 */
.history-list::-webkit-scrollbar {
  width: 6px;
}

.history-list::-webkit-scrollbar-track {
  background: transparent;
}

.history-list::-webkit-scrollbar-thumb {
  background: transparent;
  border-radius: 3px;
  transition: var(--transition);
}

.history-list:hover::-webkit-scrollbar-thumb {
  background: #cbd5e1;
}

.history-list::-webkit-scrollbar-thumb:hover {
  background: #94a3b8;
}

/* 历史列表单项卡片化重构 */
.history-item {
  display: block;
  width: 100%;
  padding: 0;
  margin-bottom: 12px;
  text-align: left;
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  cursor: pointer;
  box-shadow: var(--shadow-sm);
  transition: var(--transition);
  outline: none;
}

.history-item-inner {
  display: flex;
  padding: 14px 16px;
  gap: 12px;
}

.avatar-col {
  flex-shrink: 0;
}

.user-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: flex;
  justify-content: center;
  align-items: center;
  font-size: 15px;
  font-weight: 700;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.08);
  user-select: none;
}

.content-col {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.history-item-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.sender {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-main);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.is-revoke-text{
  color: #999;
  font-size: 12px;
  font-size: 500;
}
.time {
  font-size: 11px;
  color: var(--text-light);
  white-space: nowrap;
}

.content {
  font-size: 13px;
  line-height: 1.55;
  color: #334155;
  word-break: break-all;
  margin: 0 0 10px 0;
}

.content.is-revoked {
  color: #8a95a6;
  text-decoration: line-through;
  text-decoration-thickness: 1px;
  opacity: 0.86;
}

.search-keyword-highlight {
  color: #16a34a;
  font-weight: 600;
}

.media-content {
  display: flex;
  max-width: 100%;
  word-break: normal;
}

.image-content {
  align-items: flex-start;
}

.message-image-preview {
  width: 160px;
  max-width: 100%;
  max-height: 180px;
  border-radius: 6px;
  overflow: hidden;
  background: #f3f5f7;
  cursor: zoom-in;
  display: block;
}

.message-image-preview :deep(img) {
  max-height: 180px;
  object-fit: cover;
}

.audio-content {
  align-items: center;
  gap: 7px;
}

.audio-bubble {
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  position: relative;
  width: 96px;
  min-width: 72px;
  height: 38px;
  padding: 0 14px;
  border: 0;
  border-radius: 4px;
  /* background: #95ec69; */
  background: #409eff;
  color: #1f1f1f;
  cursor: pointer;
  box-shadow: none;
  transition: background-color 0.15s ease;
}

.audio-bubble::after {
  content: '';
  position: absolute;
  top: 13px;
  right: -5px;
  width: 10px;
  height: 10px;
  background: #409eff;
  transform: rotate(45deg);
  border-radius: 1px;
  display: none;
}

.audio-bubble:hover {
  background: #409eff;
}

.audio-bubble:hover::after {
  background: #409eff;
}

.audio-bubble.is-playing,
.audio-bubble.is-playing::after {
  background: #409eff;
}

.wechat-voice-icon {
  position: relative;
  display: block;
  width: 22px;
  height: 22px;
  transform: rotate(360deg);
}

.wechat-voice-icon::before {
  content: '';
  position: absolute;
  left: 3px;
  top: 8px;
  width: 5px;
  height: 6px;
  background: #1f1f1f;
  border-radius: 1px 0 0 1px;
}

.wechat-voice-icon i {
  position: absolute;
  top: 50%;
  left: 5px;
  display: block;
  border: 2px solid #1f1f1f;
  border-left: 0;
  border-top-color: transparent;
  border-bottom-color: transparent;
  border-radius: 0 999px 999px 0;
  transform: translateY(-50%);
}

.wechat-voice-icon i:nth-child(1) {
  width: 7px;
  height: 8px;
  left: 6px;
}

.wechat-voice-icon i:nth-child(2) {
  width: 12px;
  height: 14px;
  left: 6px;
}

.wechat-voice-icon i:nth-child(3) {
  width: 17px;
  height: 20px;
  left: 6px;
}

.audio-bubble.is-playing .wechat-voice-icon i {
  animation: wechat-voice-blink 1.05s steps(1, end) infinite;
}

.audio-bubble.is-playing .wechat-voice-icon i:nth-child(2) {
  animation-delay: 0.18s;
}

.audio-bubble.is-playing .wechat-voice-icon i:nth-child(3) {
  animation-delay: 0.36s;
}

.audio-duration-text {
  flex: 0 0 auto;
  color: #333;
  font-size: 12px;
  line-height: 38px;
  white-space: nowrap;
  margin-left: 12px;
}

.audio-duration-probe {
  display: none;
}

@keyframes wechat-voice-blink {
  0%, 100% {
    opacity: 1;
  }
  33% {
    opacity: 0.25;
  }
  66% {
    opacity: 0.65;
  }
}

.video-content {
  align-items: flex-start;
}

.video-message {
  width: 260px;
  max-width: 100%;
  max-height: 180px;
  border-radius: 6px;
  background: #0f172a;
  display: block;
}

.file-content {
  align-items: center;
}

.file-card {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 10px 12px;
  background: #ffffff;
  color: #1f2937;
  text-decoration: none;
  transition: border-color 0.16s ease, box-shadow 0.16s ease, transform 0.16s ease;
}

.file-card:hover {
  transform: translateY(-1px);
}

.file-svg-icon {
  flex: 0 0 34px;
  width: 34px;
  height: 40px;
  display: block;
  object-fit: contain;
}

.file-name {
  min-width: 0;
  color: #1f2937;
  font-size: 13px;
  font-weight: 500;
  line-height: 18px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-context-menu {
  position: fixed;
  z-index: 3000;
  min-width: 88px;
  padding: 5px;
  border: 1px solid #e5eaf2;
  border-radius: 6px;
  background: #ffffff;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.16);
}

.file-context-menu-item {
  display: flex;
  align-items: center;
  width: 100%;
  height: 30px;
  padding: 0 12px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: #1f2937;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.file-context-menu-item:hover {
  background: #f1f7ff;
  color: #1677ff;
}

.media-empty {
  color: var(--text-light);
  font-size: 12px;
}

.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

/* 胶囊微型标签 */
.tag {
  display: inline-flex;
  align-items: center;
  font-size: 10px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 12px;
  letter-spacing: 0.02em;
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag-type {
  background-color: var(--primary-light);
  color: var(--primary-color);
}

.tag-source {
  background-color: rgba(100, 116, 139, 0.06);
  color: var(--text-muted);
}

.locate-hint {
  display: inline-flex;
  align-items: center;
  min-height: 18px;
  padding: 2px 8px;
  border-radius: 12px;
  background: rgba(59, 130, 246, 0.1);
  color: #1677ff;
  font-size: 10px;
  font-weight: 600;
  line-height: 14px;
  opacity: 0;
  transform: translateY(2px);
  cursor: pointer;
  pointer-events: auto;
  transition: opacity 0.16s ease, transform 0.16s ease;
}

.locate-hint:hover {
  background: rgba(59, 130, 246, 0.16);
  color: #0b63d1;
}

.locate-hint:focus-visible {
  outline: none;
  opacity: 1;
  transform: translateY(0);
  box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.24);
}

/* 历史单项悬浮与点击效果 */
.history-item:hover {
  border-color: #c7d2fe;
  transform: translateY(-2px);
  box-shadow: var(--shadow-hover);
}

.history-item:hover .locate-hint,
.history-item:focus-visible .locate-hint {
  opacity: 1;
  transform: translateY(0);
}

.history-item:active {
  transform: translateY(-1px) scale(0.985);
  box-shadow: var(--shadow-md);
}

.history-item:focus-visible {
  box-shadow: 0 0 0 2px var(--primary-color);
}
</style>
