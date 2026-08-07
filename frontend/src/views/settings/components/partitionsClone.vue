<template>
  <div class="partitions-clone-page">
    <div class="page-header">
      <div class="header-left">
        <el-button text class="back-btn" @click="goBack">
          <el-icon><HomeFilled /></el-icon>
        </el-button>
        <div class="page-title-wrap" @click="onTitleClick">
          <h2 class="page-title">会话克隆</h2>
        </div>
      </div>
      <div class="header-actions">
        <el-select v-model="platform" class="platform-select" @change="refreshList">
          <el-option v-for="item in visiblePlatformOptions" :key="item" :label="item === 'all' ? '所有会话' : item" :value="item" />
        </el-select>
        <el-button plain :loading="refreshing" @click="refreshList">刷新列表</el-button>
        <el-button type="primary" :loading="batchCloning" :disabled="batchCloning" @click="onBatchCloneClick">一键克隆</el-button>
      </div>
    </div>

    <div class="summary-card">
      <!-- <div class="summary-title">克隆信息</div> -->
      <div class="summary-grid">
        <div class="summary-item">
          <div class="summary-label">会话总数</div>
          <div class="summary-value">{{ summary.totalSessions }}</div>
        </div>
        <div class="summary-item">
          <div class="summary-label">已备份的会话</div>
          <div class="summary-value success">{{ summary.completed }}</div>
        </div>
        <div class="summary-item">
          <div class="summary-label">备份中的会话   </div>
          <div class="summary-value warning">{{ summary.uploading }}</div>
        </div>
        <div class="summary-item">
          <div class="summary-label">还原中的会话</div>
          <div class="summary-value warning">{{ summary.restoring }}</div>
        </div>
      </div>
      <div class="summary-tip" style="display: none">
        共 {{ summary.totalSessions }} 个会话，已完成 {{ summary.completed }} 个备份；当前 {{ summary.uploading }} 个上传中、{{ summary.restoring }} 个还原中，预计约 {{ summary.estimateMinutes }} 分钟。
      </div>
    </div>

    <div class="table-card">
      <div ref="tableWrapRef" class="table-wrap">
        <el-table
          :data="displayRows"
          stripe
          v-loading="loading"
          :height="tableHeight"
          class="clone-table"
          :row-class-name="tableRowClassName"
        >
        <el-table-column prop="platform" width="100" align="center" header-align="center">
          <template #header>
            <div class="th-sort" @click="cycleSort('platform')">
              <span>平台</span>
              <el-icon class="th-sort-icon" :class="sortIconClass('platform')"><component :is="sortIconComp('platform')" /></el-icon>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="cardName" min-width="150" align="center" header-align="center" show-overflow-tooltip>
          <template #header>
            <div class="th-sort" @click="cycleSort('cardName')">
              <span>会话名称</span>
              <el-icon class="th-sort-icon" :class="sortIconClass('cardName')"><component :is="sortIconComp('cardName')" /></el-icon>
            </div>
          </template>
        </el-table-column>
        <el-table-column v-if="testing" prop="cardId" min-width="160" align="center" header-align="center" show-overflow-tooltip>
          <template #header>
            <div class="th-sort" @click="cycleSort('cardId')">
              <span>cardId</span>
              <el-icon class="th-sort-icon" :class="sortIconClass('cardId')"><component :is="sortIconComp('cardId')" /></el-icon>
            </div>
          </template>
        </el-table-column>
        <!-- 暂时隐藏「近期使用」，保留代码便于后续恢复 -->
        <el-table-column v-if="false" prop="lastUsedAt" width="150" align="center" header-align="center">
          <template #header>
            <div class="th-sort" @click="cycleSort('lastUsedAt')">
              <span>近期使用</span>
              <el-icon class="th-sort-icon" :class="sortIconClass('lastUsedAt')"><component :is="sortIconComp('lastUsedAt')" /></el-icon>
            </div>
          </template>
          <template #default="{ row }">{{ row.lastUsedAt || '-' }}</template>
        </el-table-column>
        <el-table-column prop="totalSize" width="100" align="center" header-align="center">
          <template #header>
            <div class="th-sort" @click="cycleSort('totalSize')">
              <span>目录大小</span>
              <el-icon class="th-sort-icon" :class="sortIconClass('totalSize')"><component :is="sortIconComp('totalSize')" /></el-icon>
            </div>
          </template>
          <template #default="{ row }">{{ formatSizeMb(row.totalSize) }}</template>
        </el-table-column>
        <el-table-column prop="todayUpdatedSize" width="100" align="center" header-align="center">
          <template #header>
            <div class="th-sort" @click="cycleSort('todayUpdatedSize')">
              <span>今天更新</span>
              <el-icon class="th-sort-icon" :class="sortIconClass('todayUpdatedSize')"><component :is="sortIconComp('todayUpdatedSize')" /></el-icon>
            </div>
          </template>
          <template #default="{ row }">{{ formatSizeMb(row.todayUpdatedSize) }}</template>
        </el-table-column>
        <el-table-column prop="cloudVersion" :min-width="testing ? 220 : 120" align="center" header-align="center">
          <template #header>
            <div class="th-sort" @click="cycleSort('cloudVersion')">
              <span>云版本</span>
              <el-icon class="th-sort-icon" :class="sortIconClass('cloudVersion')"><component :is="sortIconComp('cloudVersion')" /></el-icon>
            </div>
          </template>
          <template #default="{ row }">
            <div>{{ formatCloudVersion(row.cloudVersion) }}</div>
            <div v-if="row.cloudVersion || row.cloudRecordId" class="status-time-text">
              {{ formatCloudFileSizeMb(row.cloudFileSize) }}
            </div>
            <div
              v-if="testing && (row.cloudVersion || row.cloudRecordId)"
              class="cloud-download-url"
              :title="row.cloudDownloadUrl || '-'"
            >
              {{ row.cloudDownloadUrl || '-' }}
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="cloneStatus" width="200" align="center" header-align="center">
          <template #header>
            <div class="th-sort" @click="cycleSort('cloneStatus')">
              <span>状态</span>
              <el-icon class="th-sort-icon" :class="sortIconClass('cloneStatus')"><component :is="sortIconComp('cloneStatus')" /></el-icon>
            </div>
          </template>
          <template #default="{ row }">
            <div :class="cloneStatusClass(row)">{{ row.cloneStatus }}</div>
            <template v-if="row.cloneStatus === '克隆完成'">
              <div class="status-time-text">克隆时间：{{ formatDateTime(row.cloneStartedAt) }}</div>
              <div class="status-time-text">上传时间：{{ formatDateTime(row.uploadCompletedAt) }}</div>
            </template>
            <template v-else-if="row.cloneStatus === '本次已暂停'">
              <template v-if="hasPreviousClone(row)">
                <div class="status-time-text">之前克隆</div>
                <div class="status-time-text">克隆时间：{{ formatDateTime(row.lastCompletedCloneStartedAt) }}</div>
                <div class="status-time-text">上传时间：{{ formatDateTime(row.lastCompletedUploadAt) }}</div>
              </template>
            </template>
            <div v-else-if="row.uploadStatus === 'uploading'" class="upload-progress-text">
              {{ formatProgressText(row.uploadedBytes, row.uploadTotalBytes) }}
            </div>
            <div v-else-if="row.uploadStatus === 'backing_up'" class="upload-progress-text">
              {{ row.backupMessage || '备份中…' }}
            </div>
            <div v-else-if="row.uploadStatus === 'restoring'" class="upload-progress-text">
              <template v-if="row.restorePhase === 'restoring_validate'">
                校验还原包…
              </template>
              <template v-else-if="row.restorePhase === 'restoring_extract' || row.restorePhase === 'restoring_sleep'">
                {{ row.restoreMessage || (row.restorePhase === 'restoring_sleep' ? '休眠会话…' : '解压覆盖中…') }}
              </template>
              <template v-else>
                {{ formatProgressText(row.downloadedBytes, row.downloadTotalBytes) }}
              </template>
            </div>
            <template v-if="hasRestoreRecord(row) && row.uploadStatus !== 'restoring'">
              <div class="status-time-text" :title="restoreSkippedTitle(row)">{{ restoreResultText(row) }}</div>
              <div class="status-time-text">还原版本：{{ formatDateTime(row.restoreVersion) }}</div>
              <div class="status-time-text">还原时间：{{ formatDateTime(row.restoredAt) }}</div>
            </template>
            <div
              v-if="row.uploadError && row.uploadError !== row.cloneStatus"
              class="upload-error-text"
              :title="row.uploadError"
            >
              {{ displayTransferError(row.uploadError) }}
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="cloneSuggestion" width="80" align="center" header-align="center">
          <template #header>
            <div class="th-sort" @click="cycleSort('cloneSuggestion')">
              <span>建议</span>
              <el-icon class="th-sort-icon" :class="sortIconClass('cloneSuggestion')"><component :is="sortIconComp('cloneSuggestion')" /></el-icon>
            </div>
          </template>
          <template #default="{ row }">{{ row.cloneSuggestion || '-' }}</template>
        </el-table-column>
        <el-table-column label="操作" width="280" fixed="right" align="center" header-align="center">
          <template #header>
            <div class="th-sort" @click="cycleSort('actionPriority')" title="默认：上传/下载中靠前；再点取消该排序">
              <span>操作</span>
              <el-icon class="th-sort-icon" :class="sortIconClass('actionPriority')"><component :is="sortIconComp('actionPriority')" /></el-icon>
            </div>
          </template>
          <template #default="{ row }">
            <el-button
              v-if="showCloneAction(row)"
              type="primary"
              link
              :loading="operatingCardId === row.cardId && operatingAction === 'start'"
              :disabled="!canClone(row)"
              @click="startCloneRow(row)"
            >
              {{
                row.uploadStatus === 'backing_up'
                  ? '克隆中'
                  : row.uploadStatus === 'uploading'
                    ? '上传中'
                    : '克隆'
              }}
            </el-button>
            <el-button
              v-if="row.uploadStatus === 'uploading'"
              link
              type="warning"
              :loading="operatingCardId === row.cardId && operatingAction === 'pause'"
              @click="pauseCloneRow(row)"
            >
              暂停
            </el-button>
            <el-button
              v-else-if="row.uploadTaskId && ['paused', 'error', 'aborted'].includes(row.uploadStatus)"
              link
              type="success"
              :loading="operatingCardId === row.cardId && operatingAction === 'resume'"
              @click="resumeCloneRow(row)"
            >
              继续
            </el-button>
            <el-button
              v-if="row.uploadTaskId && ['uploading', 'paused', 'error', 'aborted'].includes(row.uploadStatus)"
              link
              type="danger"
              :loading="operatingCardId === row.cardId && operatingAction === 'cancel'"
              @click="cancelCloneRow(row)"
            >
              取消克隆
            </el-button>
            <el-button
              link
              type="warning"
              :loading="operatingCardId === row.cardId && operatingAction === 'restore'"
              :disabled="!canRestore(row)"
              @click="startRestoreRow(row)"
            >
              {{ row.uploadStatus === 'restoring' ? '还原中' : '还原' }}
            </el-button>
            <el-button
              v-if="testing"
              link
              :loading="operatingCardId === row.cardId && operatingAction === 'open'"
              @click="openPartitionRow(row)"
            >
              打开
            </el-button>
          </template>
        </el-table-column>
        </el-table>
      </div>
      <div class="list-notes">
        <div class="list-notes-title">说明</div>
        <ol class="list-notes-ol">
          <li>克隆还原为后台服务，不影响软件使用。</li>
          <li>云版本为压缩文件，小于目录大小。</li>
        </ol>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, h, nextTick, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { HomeFilled, Sort, SortUp, SortDown } from '@element-plus/icons-vue'
import { ElButton, ElMessage, ElMessageBox } from 'element-plus'
import { ipc } from '@/utils/ipcRenderer'

const router = useRouter()
const platformOptions = ['WhatsApp', 'FaceBook', 'Telegram', 'Instagram', 'Line', 'TikTok', 'Messenger', 'X', 'Browser', 'all']
/** 暂时隐藏 all / Line，保留 platformOptions 原数组便于以后恢复 */
const HIDDEN_PLATFORM_OPTIONS = new Set(['all', 'Line'])
const visiblePlatformOptions = computed(() =>
  platformOptions.filter((item) => !HIDDEN_PLATFORM_OPTIONS.has(item))
)
const platform = ref('WhatsApp')
const loading = ref(false)
const refreshing = ref(false)
const batchCloning = ref(false)
const operatingCardId = ref('')
const operatingAction = ref('')
const rows = ref([])
/** 表格自适应高度（随视口剩余空间变化，底部说明不挤占） */
const tableWrapRef = ref(null)
const tableHeight = ref(520)
const TABLE_HEIGHT_MIN = 280
let tableResizeObserver = null
/** 稳定行序（cardId）：进入/刷新/切换「操作」排序时更新；操作过程中不因状态变化重排 */
const orderSnapshotIds = ref([])
/** 最近一次接口返回的原始顺序（用于「不排序」） */
const fetchedOrderIds = ref([])
/** 页面调试开关：标题 3 秒内连点 5 次开启 */
const testing = ref(false)
const titleClickTimes = []
/** 默认：进行中（上传/下载）靠前；点「操作」可取消该排序 */
const sortState = reactive({
  prop: 'actionPriority',
  order: 'asc', // '' | 'asc' | 'desc'
})
const summary = reactive({
  totalSessions: 0,
  completed: 0,
  uploading: 0,
  restoring: 0,
  progressPercent: 0,
  estimateMinutes: 0,
})

const NUMERIC_SORT_PROPS = new Set(['totalSize', 'todayUpdatedSize'])

/** 上传中 / 还原下载中 / 备份中 → 靠前 */
function actionPriorityRank(row) {
  const status = String(row?.uploadStatus || '')
  if (status === 'uploading' || status === 'pending') return 0
  if (status === 'restoring') return 1
  if (status === 'backing_up') return 2
  if (status === 'paused' || status === 'error') return 3
  return 10
}

function splitLocalCloud(list) {
  const local = []
  const cloudOnly = []
  for (const row of list) {
    if (row?.cloudOnly) cloudOnly.push(row)
    else local.push(row)
  }
  return { local, cloudOnly }
}

function captureOrderSnapshot(list, { byPriority = false } = {}) {
  const source = Array.isArray(list) ? list : []
  const { local, cloudOnly } = splitLocalCloud(source)
  let orderedLocal = local.slice()
  if (byPriority) {
    orderedLocal.sort((a, b) => {
      const rank = actionPriorityRank(a) - actionPriorityRank(b)
      if (rank !== 0) return rank
      return String(a?.cardName || '').localeCompare(String(b?.cardName || ''), 'zh-CN', {
        numeric: true,
        sensitivity: 'base',
      })
    })
  }
  orderSnapshotIds.value = orderedLocal
    .concat(cloudOnly)
    .map((row) => String(row?.cardId || ''))
    .filter(Boolean)
}

function orderBySnapshot(list, snapshotIds) {
  const map = new Map()
  for (const row of list) {
    map.set(String(row?.cardId || ''), row)
  }
  const ordered = []
  const used = new Set()
  for (const id of snapshotIds || []) {
    const row = map.get(String(id))
    if (!row || used.has(String(id))) continue
    ordered.push(row)
    used.add(String(id))
  }
  for (const row of list) {
    const id = String(row?.cardId || '')
    if (!id || used.has(id)) continue
    ordered.push(row)
    used.add(id)
  }
  return ordered
}

function cycleSort(prop) {
  // 操作列：进行中优先 ↔ 不排序（两态）
  if (prop === 'actionPriority') {
    if (sortState.prop === 'actionPriority' && sortState.order) {
      sortState.prop = ''
      sortState.order = ''
      // 恢复接口原始顺序，且之后状态变化不再重排
      orderSnapshotIds.value = fetchedOrderIds.value.slice()
      return
    }
    sortState.prop = 'actionPriority'
    sortState.order = 'asc'
    captureOrderSnapshot(rows.value, { byPriority: true })
    return
  }

  if (sortState.prop !== prop) {
    sortState.prop = prop
    sortState.order = 'asc'
    return
  }
  if (sortState.order === 'asc') {
    sortState.order = 'desc'
    return
  }
  if (sortState.order === 'desc') {
    // 取消列排序 → 回到默认「进行中优先」
    sortState.prop = 'actionPriority'
    sortState.order = 'asc'
    captureOrderSnapshot(rows.value, { byPriority: true })
    return
  }
  sortState.order = 'asc'
}

function sortIconComp(prop) {
  if (sortState.prop !== prop || !sortState.order) return Sort
  if (prop === 'actionPriority') return SortUp
  return sortState.order === 'asc' ? SortUp : SortDown
}

function sortIconClass(prop) {
  return {
    active: sortState.prop === prop && !!sortState.order,
  }
}

function compareValues(a, b, prop) {
  const av = a?.[prop]
  const bv = b?.[prop]
  if (NUMERIC_SORT_PROPS.has(prop)) {
    return (Number(av) || 0) - (Number(bv) || 0)
  }
  return String(av ?? '').localeCompare(String(bv ?? ''), 'zh-CN', { numeric: true, sensitivity: 'base' })
}

const displayRows = computed(() => {
  const list = Array.isArray(rows.value) ? rows.value.slice() : []
  const { local, cloudOnly } = splitLocalCloud(list)

  // 操作列排序 / 不排序：都用快照顺序，避免操作中状态变化导致跳动
  if (!sortState.prop || !sortState.order || sortState.prop === 'actionPriority') {
    const snapshot = orderSnapshotIds.value.length
      ? orderSnapshotIds.value
      : fetchedOrderIds.value
    return orderBySnapshot(local.concat(cloudOnly), snapshot)
  }

  local.sort((a, b) => {
    const result = compareValues(a, b, sortState.prop)
    return sortState.order === 'asc' ? result : -result
  })
  cloudOnly.sort((a, b) => {
    const result = compareValues(a, b, sortState.prop)
    return sortState.order === 'asc' ? result : -result
  })
  return local.concat(cloudOnly)
})

function tableRowClassName({ row }) {
  return row?.cloudOnly ? 'cloud-only-row' : ''
}

const IPC_ROUTE = {
  listCloneCards: 'controller.partitionsCloneCtr.listCloneCards',
  startClone: 'controller.partitionsCloneCtr.startClone',
  startBatchClone: 'controller.partitionsCloneCtr.startBatchClone',
  pauseClone: 'controller.partitionsCloneCtr.pauseClone',
  resumeClone: 'controller.partitionsCloneCtr.resumeClone',
  cancelClone: 'controller.partitionsCloneCtr.cancelClone',
  startRestore: 'controller.partitionsCloneCtr.startRestore',
  openPartitionDir: 'controller.partitionsCloneCtr.openPartitionDir',
}

function formatSize(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n.toFixed(1)} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`
}

/** 目录大小 / 今天更新：统一以 MB 展示 */
function formatSizeMb(bytes) {
  const n = Number(bytes) || 0
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

function formatDateTime(value) {
  if (value == null || value === '') return '-'
  // 兼容远端 createTime 字符串：2026-08-06 18:00:00 / ISO，只显示到分
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) {
    const text = String(value).replace('T', ' ')
    return text.length >= 16 ? text.slice(0, 16) : text
  }
  const ts = Number(value)
  if (!Number.isFinite(ts) || ts <= 0) return '-'
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return '-'
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatCloudVersion(value) {
  return formatDateTime(value)
}

function hasRestoreRecord(row) {
  const status = String(row?.restoreStatus || '')
  return status === 'success' || status === 'partial'
}

function restoreResultText(row) {
  if (String(row?.restoreStatus || '') === 'partial') {
    const n = Number(row?.restoreSkippedCount) || 0
    return n > 0 ? `还原成功（跳过 ${n} 个文件）` : '还原成功（部分跳过）'
  }
  return '还原成功'
}

function restoreSkippedTitle(row) {
  const files = Array.isArray(row?.restoreSkippedFiles) ? row.restoreSkippedFiles : []
  if (!files.length) return ''
  const maxShow = 40
  const lines = files.slice(0, maxShow)
  const more = files.length > maxShow ? `\n…另有 ${files.length - maxShow} 个文件` : ''
  return `跳过清单：\n${lines.join('\n')}${more}`
}

function formatCloudFileSizeMb(bytes) {
  const n = Number(bytes) || 0
  if (n <= 0) return '-'
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

function onTitleClick() {
  const now = Date.now()
  titleClickTimes.push(now)
  while (titleClickTimes.length && now - titleClickTimes[0] > 3000) {
    titleClickTimes.shift()
  }
  if (titleClickTimes.length < 5) return
  titleClickTimes.length = 0
  if (testing.value) return
  testing.value = true
  ElMessage.success('已开启 testing 模式')
  refreshList({ silent: true })
}

function formatProgressText(uploadedBytes, totalBytes) {
  const total = Number(totalBytes) || 0
  const uploaded = Number(uploadedBytes) || 0
  if (!total) return '-'
  const ratio = Math.min(100, Math.max(0, (uploaded / total) * 100))
  return `${ratio.toFixed(1)}% (${formatSize(uploaded)} / ${formatSize(total)})`
}

function hasCloudVersion(row) {
  if (!row) return false
  if (row.cloudRecordId != null && String(row.cloudRecordId).trim() !== '') return true
  return !!String(row.cloudVersion || '').trim()
}

function applySummary(next = {}) {
  summary.totalSessions = Number(next.totalSessions) || 0
  summary.completed = Number(next.completed) || 0
  summary.uploading = Number(next.uploading) || 0
  summary.restoring = Number(next.restoring) || 0
  summary.progressPercent = Number(next.progressPercent) || 0
  summary.estimateMinutes = Number(next.estimateMinutes) || 0
}

function recomputeSummaryFromRows() {
  const list = rows.value || []
  // 已完成备份：云版本有数据
  const completed = list.filter((row) => hasCloudVersion(row)).length
  // 仅真正上传中（不含备份中 / 还原下载）
  const uploading = list.filter((row) => {
    return row.cloneStatus === '上传中' || ['uploading', 'pending'].includes(row.uploadStatus)
  }).length
  // 仅还原中（下载/解压，不含上传）
  const restoring = list.filter((row) => {
    return row.cloneStatus === '还原中' || row.uploadStatus === 'restoring'
  }).length
  summary.totalSessions = list.length
  summary.completed = completed
  summary.uploading = uploading
  summary.restoring = restoring
  summary.progressPercent = list.length ? Number(((completed / list.length) * 100).toFixed(1)) : 0
  summary.estimateMinutes = list.length ? Math.max(1, Math.ceil(list.length / 3)) : 0
}

const NETWORK_FRIENDLY_MESSAGE = '网络异常，稍后再试'
const NETWORK_ERROR_RE = /socket hang up|socket disconnected|network socket|Client network socket|ECONNRESET|ECONNREFUSED|ECONNABORTED|ENOTFOUND|ETIMEDOUT|ESOCKETTIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EPIPE|network\s*(error|unreachable|timeout)|getaddrinfo|net::ERR_|Failed to fetch|timeout of \d+ms exceeded|disconnected before|网络异常|(^|[^a-zA-Z])aborted([^a-zA-Z]|$)|AbortError|Request failed with status code (408|425|429|5\d{2})|status code (408|425|429|5\d{2})|Bad Gateway|Service Unavailable|Gateway Timeout/i

function isNetworkTransferError(message) {
  const text = String(message || '')
  if (!text) return false
  if (text === NETWORK_FRIENDLY_MESSAGE) return true
  if (/UPLOAD_ABORTED|DOWNLOAD_ABORTED|UPLOAD_PAUSED|DOWNLOAD_PAUSED|DOWNLOAD_STOPPED/i.test(text)) {
    return false
  }
  return NETWORK_ERROR_RE.test(text)
}

function displayTransferError(message) {
  if (isNetworkTransferError(message)) return NETWORK_FRIENDLY_MESSAGE
  return String(message || '').trim()
}

/** 进行中状态：蓝色强调 */
const ACTIVE_CLONE_STATUS_SET = new Set(['上传中', '克隆中', '还原中', '备份中'])

function isActiveCloneStatus(status) {
  const text = String(status || '').trim()
  if (ACTIVE_CLONE_STATUS_SET.has(text)) return true
  // 兼容「正在xxx」类文案
  return /^(上传|克隆|还原|备份)中/.test(text)
}

function cloneStatusClass(row) {
  if (isActiveCloneStatus(row?.cloneStatus)) return 'clone-status-text is-active'
  if (['uploading', 'pending', 'backing_up', 'restoring'].includes(row?.uploadStatus)) {
    return 'clone-status-text is-active'
  }
  return 'clone-status-text'
}

function mapUploadStatusToCloneStatus(uploadStatus, errorMessage = '') {
  if (uploadStatus === 'completed') return '克隆完成'
  if (uploadStatus === 'uploading' || uploadStatus === 'pending') return '上传中'
  if (uploadStatus === 'backing_up' || uploadStatus === 'backed_up') return '克隆中'
  if (uploadStatus === 'restoring') return '还原中'
  if (uploadStatus === 'paused') return '本次已暂停'
  if (uploadStatus === 'error') {
    return isNetworkTransferError(errorMessage) ? NETWORK_FRIENDLY_MESSAGE : '已备份'
  }
  if (uploadStatus === 'aborted') return '已备份'
  return '未克隆'
}

function hasPreviousClone(row) {
  if (!row) return false
  return !!(Number(row.lastCompletedCloneStartedAt) || Number(row.lastCompletedUploadAt))
}

function canClone(row) {
  if (!row) return false
  if (row.cloudOnly) return false
  // 上传中/暂停/失败等已有「继续」「取消克隆」时不可再点克隆
  if (['uploading', 'backing_up', 'pending', 'paused', 'error', 'aborted', 'restoring'].includes(row.uploadStatus)) {
    return false
  }
  // 目录大小为 0 不可克隆
  if ((Number(row.totalSize) || 0) <= 0) return false
  return true
}

/** 已有继续/取消克隆时不显示「克隆」按钮 */
function showCloneAction(row) {
  if (!row) return false
  if (row.uploadTaskId && ['uploading', 'paused', 'error', 'aborted'].includes(row.uploadStatus)) {
    return false
  }
  return true
}

function canRestore(row) {
  if (!row) return false
  if (!row.cloudVersion && !row.cloudRecordId) return false
  if (!row.cloudRecordId) return false
  if (['uploading', 'backing_up', 'pending', 'paused', 'error', 'aborted', 'restoring'].includes(row.uploadStatus)) {
    return false
  }
  return true
}

async function openPartitionRow(row) {
  const cardId = row?.cardId || ''
  operatingCardId.value = cardId
  operatingAction.value = 'open'
  try {
    const res = await ipc.invoke(IPC_ROUTE.openPartitionDir, { cardId })
    if (!res?.status) {
      ElMessage.error(res?.message || '打开目录失败')
      return
    }
    if (res?.data?.openedSession === false) {
      ElMessage.info(res.message || '会话目录不存在，已打开分区目录')
    }
  } catch (error) {
    ElMessage.error(error?.message || '打开目录失败')
  } finally {
    operatingCardId.value = ''
    operatingAction.value = ''
  }
}

async function startRestoreRow(row) {
  if (!canRestore(row)) return
  const cardId = row.cardId
  const hasLocalPartition = !!String(row.partitionDir || '').trim()
  let confirmed = !hasLocalPartition
  if (hasLocalPartition) {
    try {
      await ElMessageBox.confirm('您本地已经有此会话，是否要覆盖？', '还原确认', {
        type: 'warning',
        confirmButtonText: '覆盖还原',
        cancelButtonText: '取消',
      })
      confirmed = true
    } catch {
      return
    }
  }

  operatingCardId.value = cardId
  operatingAction.value = 'restore'
  try {
    patchRowByCardId(cardId, {
      cloneStatus: '还原中',
      uploadStatus: 'restoring',
      restorePhase: 'restoring_download',
      downloadedBytes: 0,
      downloadTotalBytes: 0,
      uploadError: '',
    })
    const res = await ipc.invoke(IPC_ROUTE.startRestore, {
      cardId,
      platform: row.platform,
      cardName: row.cardName,
      recordId: row.cloudRecordId,
      cloudVersion: row.cloudVersion || '',
      confirmed,
    })
    if (res?.needConfirm) {
      // 后端二次确认兜底
      try {
        await ElMessageBox.confirm(res.message || '您本地已经有此会话，是否要覆盖？', '还原确认', {
          type: 'warning',
          confirmButtonText: '覆盖还原',
          cancelButtonText: '取消',
        })
      } catch {
        patchRowByCardId(cardId, { cloneStatus: '未克隆', uploadStatus: '', restorePhase: '' })
        await refreshList({ silent: true })
        return
      }
      const retry = await ipc.invoke(IPC_ROUTE.startRestore, {
        cardId,
        platform: row.platform,
        cardName: row.cardName,
        recordId: row.cloudRecordId,
        cloudVersion: row.cloudVersion || '',
        confirmed: true,
      })
      if (!retry?.status) {
        ElMessage.error(retry?.message || '还原失败')
        await refreshList({ silent: true })
        return
      }
      ElMessage.success('已开始还原')
      return
    }
    if (!res?.status) {
      ElMessage.error(res?.message || '还原失败')
      await refreshList({ silent: true })
      return
    }
    ElMessage.success('已开始还原')
  } catch (error) {
    ElMessage.error(error?.message || '还原失败')
    await refreshList({ silent: true })
  } finally {
    operatingCardId.value = ''
    operatingAction.value = ''
  }
}

function patchRowByCardId(cardId, patch = {}) {
  const id = String(cardId || '')
  if (!id) return false
  const idx = rows.value.findIndex((row) => String(row.cardId) === id)
  if (idx < 0) return false
  const next = { ...rows.value[idx] }
  Object.keys(patch).forEach((key) => {
    if (patch[key] !== undefined) next[key] = patch[key]
  })
  rows.value.splice(idx, 1, next)
  recomputeSummaryFromRows()
  return true
}

function patchRowByUploadTaskId(taskId, patch = {}) {
  const id = String(taskId || '')
  if (!id) return false
  const idx = rows.value.findIndex((row) => String(row.uploadTaskId || '') === id)
  if (idx < 0) return false
  const next = { ...rows.value[idx] }
  Object.keys(patch).forEach((key) => {
    if (patch[key] !== undefined) next[key] = patch[key]
  })
  rows.value.splice(idx, 1, next)
  recomputeSummaryFromRows()
  return true
}

/** silent=true 时不触发整表 loading，用于上传进度/后台刷新 */
async function refreshList(options = {}) {
  const silent = Boolean(options.silent)
  if (!silent) {
    refreshing.value = true
    loading.value = true
  }
  try {
    const res = await ipc.invoke(IPC_ROUTE.listCloneCards, {
      platform: platform.value,
      testing: testing.value,
    })
    if (!res?.status) {
      if (!silent) {
        ElMessage.error(res?.message || '获取克隆列表失败')
        rows.value = []
        fetchedOrderIds.value = []
        orderSnapshotIds.value = []
        applySummary()
      }
      return
    }
    const nextRows = Array.isArray(res?.data?.rows) ? res.data.rows : []
    rows.value = nextRows
    fetchedOrderIds.value = nextRows.map((row) => String(row?.cardId || '')).filter(Boolean)
    // 进入/刷新列表时：若为默认「进行中优先」，按当前状态重排一次并冻结
    if (sortState.prop === 'actionPriority' && sortState.order) {
      captureOrderSnapshot(nextRows, { byPriority: true })
    } else if (!sortState.prop || !sortState.order) {
      orderSnapshotIds.value = fetchedOrderIds.value.slice()
    } else {
      // 其它列排序中：仍刷新快照底稿，供切回操作排序使用
      captureOrderSnapshot(nextRows, { byPriority: false })
    }
    applySummary(res?.data?.summary || {})
  } catch (error) {
    if (!silent) {
      ElMessage.error(error?.message || '获取克隆列表失败')
    }
  } finally {
    if (!silent) {
      refreshing.value = false
      loading.value = false
    }
  }
}

function chooseBatchCloneMode() {
  return new Promise((resolve) => {
    const finish = (mode) => {
      try {
        ElMessageBox.close()
      } catch (_) {}
      resolve(mode)
    }
    ElMessageBox({
      title: '一键克隆',
      customClass: 'batch-clone-msgbox',
      message: h(
        'div',
        {
          class: 'batch-clone-actions',
          style: {
            display: 'flex',
            width: '100%',
            gap: '12px',
            justifyContent: 'center',
            alignItems: 'center',
            flexWrap: 'wrap',
          },
        },
        [
          h(ElButton, { onClick: () => finish('suggested') }, () => '按建议克隆'),
          h(ElButton, { type: 'primary', onClick: () => finish('all') }, () => '克隆所有'),
        ]
      ),
      showConfirmButton: false,
      showCancelButton: false,
      closeOnClickModal: false,
      closeOnPressEscape: true,
    }).catch(() => resolve('cancel'))
  })
}

async function onBatchCloneClick() {
  if (batchCloning.value) return
  const mode = await chooseBatchCloneMode()
  if (!mode || mode === 'cancel') return

  batchCloning.value = true
  try {
    const res = await ipc.invoke(IPC_ROUTE.startBatchClone, {
      mode,
      platform: platform.value,
    })
    if (!res?.status) {
      ElMessage.error(res?.message || '批量克隆失败')
      return
    }
    if (res?.empty || !(Number(res?.data?.count) > 0)) {
      ElMessage.info(res?.message || '暂时不用克隆')
      return
    }
    ElMessage.success(res.message || `已开始批量克隆 ${res.data.count} 个`)
    await refreshList({ silent: true })
  } catch (error) {
    ElMessage.error(error?.message || '批量克隆失败')
  } finally {
    batchCloning.value = false
  }
}

async function startCloneRow(row) {
  if (!canClone(row)) return
  const cardId = String(row?.cardId || '')
  if (!cardId) return
  operatingCardId.value = cardId
  operatingAction.value = 'start'
  try {
    // 先本地置为克隆中，避免等待 IPC 时按钮无反馈
    patchRowByCardId(cardId, {
      cloneStatus: '克隆中',
      uploadStatus: 'backing_up',
      backupMessage: '正在备份分区…',
      uploadError: '',
    })
    const res = await ipc.invoke(IPC_ROUTE.startClone, {
      cardId,
      platform: row.platform,
    })
    if (!res?.status) {
      ElMessage.error(res?.message || '克隆失败')
      await refreshList({ silent: true })
      return
    }
    ElMessage.success('已开始克隆（后台备份并上传）')
  } catch (error) {
    ElMessage.error(error?.message || '克隆失败')
  } finally {
    operatingCardId.value = ''
    operatingAction.value = ''
  }
}

async function pauseCloneRow(row) {
  if (!row?.uploadTaskId) return
  operatingCardId.value = row.cardId
  operatingAction.value = 'pause'
  try {
    const res = await ipc.invoke(IPC_ROUTE.pauseClone, { taskId: row.uploadTaskId })
    if (!res?.status) {
      ElMessage.error(res?.message || '暂停失败')
      return
    }
    patchRowByUploadTaskId(row.uploadTaskId, {
      cloneStatus: '本次已暂停',
      uploadStatus: 'paused',
    })
    ElMessage.success('已暂停')
  } finally {
    operatingCardId.value = ''
    operatingAction.value = ''
  }
}

async function resumeCloneRow(row) {
  if (!row?.uploadTaskId) return
  operatingCardId.value = row.cardId
  operatingAction.value = 'resume'
  try {
    const res = await ipc.invoke(IPC_ROUTE.resumeClone, { taskId: row.uploadTaskId })
    if (!res?.status) {
      ElMessage.error(res?.message || '继续失败')
      return
    }
    patchRowByUploadTaskId(row.uploadTaskId, {
      cloneStatus: '上传中',
      uploadStatus: 'uploading',
      uploadError: '',
    })
    ElMessage.success('已继续上传')
  } finally {
    operatingCardId.value = ''
    operatingAction.value = ''
  }
}

async function cancelCloneRow(row) {
  if (!row?.uploadTaskId) return
  const cardId = String(row.cardId || '')
  operatingCardId.value = cardId
  operatingAction.value = 'cancel'
  try {
    const res = await ipc.invoke(IPC_ROUTE.cancelClone, {
      taskId: row.uploadTaskId,
      cardId,
      platform: row.platform,
      zipPath: row.backupZipPath || '',
    })
    if (!res?.status) {
      ElMessage.error(res?.message || '取消失败')
      return
    }
    const data = res?.data || {}
    patchRowByCardId(cardId, {
      cloneStatus: data.cloneStatus || '未克隆',
      uploadStatus: data.uploadStatus || '',
      uploadTaskId: data.uploadTaskId || '',
      uploadRecordId: data.uploadRecordId ?? null,
      cloneStartedAt: Number(data.cloneStartedAt) || 0,
      uploadCompletedAt: Number(data.uploadCompletedAt) || 0,
      lastCompletedCloneStartedAt: Number(data.lastCompletedCloneStartedAt) || 0,
      lastCompletedUploadAt: Number(data.lastCompletedUploadAt) || 0,
      uploadedBytes: Number(data.uploadedBytes) || 0,
      uploadTotalBytes: Number(data.uploadTotalBytes) || 0,
      backupZipPath: '',
      backupMessage: '',
      uploadError: '',
    })
    await refreshList({ silent: true })
    ElMessage.success(res?.message || '已取消本次克隆')
  } finally {
    operatingCardId.value = ''
    operatingAction.value = ''
  }
}

function onCloneProgress(_event, payload) {
  const cardId = String(payload?.cardId || '')
  if (!cardId) return
  const phase = String(payload?.phase || '')
  const uploadTask = payload?.uploadTask || null

  if (phase === 'backing_up') {
    patchRowByCardId(cardId, {
      cloneStatus: '克隆中',
      uploadStatus: 'backing_up',
      backupMessage: payload?.message || '正在备份分区…',
      uploadError: '',
    })
    return
  }

  if (phase === 'backup_done') {
    // 备份完成仍属克隆流水线中，尚未进入可暂停的上传态；勿展示「已备份」（那是暂停/失败终态文案）
    patchRowByCardId(cardId, {
      cloneStatus: '克隆中',
      uploadStatus: 'backing_up',
      backupZipPath: payload?.zipPath || '',
      backupMessage: payload?.message || '备份完成，开始上传…',
      uploadError: '',
    })
    return
  }

  if (phase === 'uploading') {
    patchRowByCardId(cardId, {
      cloneStatus: '上传中',
      uploadStatus: 'uploading',
      uploadTaskId: uploadTask?.taskId || '',
      uploadRecordId: uploadTask?.recordId ?? null,
      uploadedBytes: Number(uploadTask?.uploadedBytes) || 0,
      uploadTotalBytes: Number(uploadTask?.fileSize) || 0,
      backupZipPath: payload?.zipPath || '',
      cloneStartedAt: Number(uploadTask?.fileCreatedAt) || Number(uploadTask?.createdAt) || Date.now(),
      uploadError: '',
    })
    return
  }

  if (phase === 'restoring_download' || phase === 'restoring_sleep' || phase === 'restoring_extract' || phase === 'restoring_validate') {
    patchRowByCardId(cardId, {
      cloneStatus: '还原中',
      uploadStatus: 'restoring',
      restorePhase: phase,
      restoreMessage: payload?.message || '',
      downloadedBytes: payload?.downloadedBytes != null ? Number(payload.downloadedBytes) : undefined,
      downloadTotalBytes: payload?.downloadTotalBytes != null ? Number(payload.downloadTotalBytes) : undefined,
      uploadError: '',
    })
    return
  }

  if (phase === 'restore_done') {
    patchRowByCardId(cardId, {
      uploadStatus: '',
      restorePhase: '',
      uploadError: '',
      restoreStatus: payload?.restoreStatus || 'success',
      restoreVersion: payload?.restoreVersion || '',
      restoredAt: Number(payload?.restoredAt) || Date.now(),
      restoreSkippedCount: Number(payload?.skippedCount) || 0,
      restoreSkippedFiles: Array.isArray(payload?.skippedFiles) ? payload.skippedFiles : [],
    })
    ElMessage.success(payload?.message || '还原成功')
    refreshList({ silent: true })
    return
  }

  if (phase === 'restore_partial') {
    patchRowByCardId(cardId, {
      uploadStatus: '',
      restorePhase: '',
      uploadError: payload?.message || '',
      restoreStatus: payload?.restoreStatus || 'partial',
      restoreVersion: payload?.restoreVersion || '',
      restoredAt: Number(payload?.restoredAt) || Date.now(),
      restoreSkippedCount: Number(payload?.skippedCount) || 0,
      restoreSkippedFiles: Array.isArray(payload?.skippedFiles) ? payload.skippedFiles : [],
    })
    ElMessage.warning(payload?.message || '还原成功，但部分文件不能还原，如失败，请重启还原。')
    refreshList({ silent: true })
    return
  }

  if (phase === 'restore_error') {
    const errMsg = String(payload?.message || '')
    if (isNetworkTransferError(errMsg)) {
      patchRowByCardId(cardId, {
        cloneStatus: NETWORK_FRIENDLY_MESSAGE,
        uploadStatus: 'restoring',
        restorePhase: 'restoring_download',
        uploadError: NETWORK_FRIENDLY_MESSAGE,
      })
      return
    }
    patchRowByCardId(cardId, {
      cloneStatus: '未克隆',
      uploadStatus: '',
      restorePhase: '',
      uploadError: payload?.message || '还原失败',
    })
    ElMessage.error(payload?.message || '还原失败')
    refreshList({ silent: true })
    return
  }

  if (phase === 'clone_done') {
    patchRowByCardId(cardId, {
      cloneStatus: '克隆完成',
      uploadStatus: 'completed',
      backupMessage: '',
      uploadError: '',
    })
    refreshList({ silent: true })
    return
  }

  if (phase === 'clone_cancelled') {
    patchRowByCardId(cardId, {
      cloneStatus: payload?.cloneStatus || '未克隆',
      uploadStatus: payload?.uploadStatus || '',
      uploadTaskId: payload?.uploadTaskId || '',
      uploadRecordId: payload?.uploadRecordId ?? null,
      cloneStartedAt: Number(payload?.cloneStartedAt) || 0,
      uploadCompletedAt: Number(payload?.uploadCompletedAt) || 0,
      lastCompletedCloneStartedAt: Number(payload?.lastCompletedCloneStartedAt) || 0,
      lastCompletedUploadAt: Number(payload?.lastCompletedUploadAt) || 0,
      uploadedBytes: Number(payload?.uploadedBytes) || 0,
      uploadTotalBytes: Number(payload?.uploadTotalBytes) || 0,
      backupZipPath: '',
      backupMessage: '',
      uploadError: '',
    })
    refreshList({ silent: true })
    return
  }

  if (phase === 'error') {
    // 取消克隆会走 clone_cancelled；此处忽略「上传已取消」避免闪成「已备份」
    const errMsg = String(payload?.message || '')
    if (errMsg.includes('上传已取消') || errMsg.includes('已取消')) {
      refreshList({ silent: true })
      return
    }
    // 网络异常：状态友好提示，不弹 socket hang up 之类英文框（后台会自动续传）
    if (isNetworkTransferError(errMsg)) {
      patchRowByCardId(cardId, {
        cloneStatus: NETWORK_FRIENDLY_MESSAGE,
        uploadStatus: 'error',
        uploadError: NETWORK_FRIENDLY_MESSAGE,
      })
      return
    }
    patchRowByCardId(cardId, {
      cloneStatus: '已备份',
      uploadStatus: 'error',
      uploadError: payload?.message || '克隆失败',
    })
    ElMessage.error(payload?.message || '克隆失败')
  }
}

function onUploadProgress(_event, payload) {
  const taskId = String(payload?.taskId || '')
  if (!taskId) return
  const status = String(payload?.status || '')
  // 取消克隆后任务会被删除，aborted 进度不覆盖为「已备份」
  if (status === 'aborted') {
    return
  }
  const rawError = payload?.errorMessage || (status === 'error' ? '上传失败' : '')
  const friendlyError = displayTransferError(rawError)
  const patch = {
    cloneStatus: mapUploadStatusToCloneStatus(status, rawError),
    uploadStatus: status,
    uploadedBytes: payload?.uploadedBytes != null ? Number(payload.uploadedBytes) : undefined,
    uploadTotalBytes: payload?.totalBytes != null ? Number(payload.totalBytes) : undefined,
    uploadRecordId: payload?.recordId != null ? payload.recordId : undefined,
    uploadError: status === 'error' ? friendlyError : '',
  }
  if (status === 'completed') {
    patch.uploadCompletedAt = Date.now()
  }
  const patched = patchRowByUploadTaskId(taskId, patch)
  // 完成后静默刷新，拿准库里的开始/完成时间
  if (status === 'completed') {
    refreshList({ silent: true })
    return
  }
  if (!patched && ['uploading', 'paused', 'error', 'aborted'].includes(status)) {
    refreshList({ silent: true })
  }
}

function goBack() {
  router.push('/home')
}

function updateTableHeight() {
  const el = tableWrapRef.value
  if (!el) return
  const next = Math.floor(el.clientHeight || 0)
  tableHeight.value = Math.max(TABLE_HEIGHT_MIN, next)
}

function bindTableResizeObserver() {
  unbindTableResizeObserver()
  const el = tableWrapRef.value
  if (!el || typeof ResizeObserver === 'undefined') {
    updateTableHeight()
    return
  }
  tableResizeObserver = new ResizeObserver(() => {
    updateTableHeight()
  })
  tableResizeObserver.observe(el)
  updateTableHeight()
}

function unbindTableResizeObserver() {
  if (tableResizeObserver) {
    tableResizeObserver.disconnect()
    tableResizeObserver = null
  }
}

onMounted(async () => {
  ipc.on('file-upload-progress', onUploadProgress)
  ipc.on('partitions-clone-progress', onCloneProgress)
  await ipc.invoke('controller.window.hideWindow', { ignoreUserIntent: true })
  await refreshList()
  await nextTick()
  bindTableResizeObserver()
  window.addEventListener('resize', updateTableHeight)
})

onUnmounted(() => {
  window.removeEventListener('resize', updateTableHeight)
  unbindTableResizeObserver()
  if (ipc?.removeListener) {
    ipc.removeListener('file-upload-progress', onUploadProgress)
    ipc.removeListener('partitions-clone-progress', onCloneProgress)
  }
})
</script>

<style lang="less" scoped>
.partitions-clone-page {
  height: 100%;
  min-height: 0;
  padding: 16px 20px 16px;
  box-sizing: border-box;
  background: #f5f7fa;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  margin-bottom: 16px;
  flex-shrink: 0;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.platform-select {
  width: 160px;
}

.back-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.page-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  color: #1f2329;
  line-height: 1;
  user-select: none;
}

.page-title-wrap {
  cursor: default;
}

.page-desc {
  margin: 4px 0 0;
  font-size: 13px;
  color: #8a8f98;
}

.summary-card,
.table-card {
  background: #fff;
  border-radius: 10px;
  padding: 16px 18px;
  margin-bottom: 14px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
}

.summary-card {
  flex-shrink: 0;
}

.table-card {
  flex: 1;
  min-height: 0;
  margin-bottom: 0;
  display: flex;
  flex-direction: column;
}

.table-wrap {
  flex: 1;
  min-height: 280px;
  overflow: hidden;
}

.clone-table {
  width: 100%;
}

.summary-title {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 14px;
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(110px, 1fr));
  gap: 12px;
}

.summary-item {
  background: #f7f9fc;
  border-radius: 8px;
  padding: 12px;
}

.summary-label {
  font-size: 12px;
  color: #8a8f98;
}

.summary-value {
  margin-top: 4px;
  font-size: 20px;
  font-weight: 600;
  color: #2e3135;
}

.summary-value.success {
  color: #1f9f5f;
}

.summary-value.warning {
  color: #d48b22;
}

.summary-tip {
  margin-top: 12px;
  font-size: 13px;
  color: #5d6571;
}

.list-notes {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid #eef0f3;
  color: #6b7280;
  font-size: 13px;
  line-height: 1.6;
  text-align: left;
  flex-shrink: 0;
}

.list-notes-title {
  font-weight: 600;
  color: #4b5563;
  margin-bottom: 4px;
  text-align: left;
}

.list-notes-ol {
  margin: 0;
  padding-left: 1.3em;
  text-align: left;
}

.list-notes-ol li {
  margin: 2px 0;
}

.upload-progress-text {
  font-size: 12px;
  color: #5d6571;
}

.clone-status-text.is-active {
  color: #2f6bff;
  font-weight: 500;
}

.status-time-text {
  margin-top: 2px;
  font-size: 12px;
  color: #909399 !important;
  line-height: 1.4;
}

.cloud-download-url {
  margin-top: 2px;
  font-size: 11px;
  color: #909399;
  line-height: 1.3;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  word-break: break-all;
}

.upload-error-text {
  margin-top: 2px;
  font-size: 12px;
  color: #e45656;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.th-sort {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  cursor: pointer;
  user-select: none;
  line-height: 1.2;
}

.th-sort-icon {
  font-size: 14px;
  color: #c0c4cc;
}

.th-sort-icon.active {
  color: #409eff;
}

/* 本地无会话、仅云端存在的行 */
.clone-table :deep(tr.cloud-only-row > td) {
  color: #409eff !important;
}

.clone-table :deep(tr.cloud-only-row .status-time-text),
.clone-table :deep(tr.cloud-only-row .upload-progress-text) {
  color: #409eff !important;
}
</style>

<style lang="less">
/* MessageBox 挂到 body，需非 scoped；按钮左右居中 */
.batch-clone-msgbox {
  .el-message-box__content {
    text-align: center;
  }

  .el-message-box__message {
    width: 100%;
  }

  .el-message-box__container {
    justify-content: center;
  }

  .batch-clone-actions {
    display: flex !important;
    width: 100% !important;
    justify-content: center !important;
    align-items: center !important;
    gap: 12px;
  }
}
</style>
