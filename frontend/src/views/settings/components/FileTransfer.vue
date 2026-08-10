<template>
  <div class="file-transfer-page">
    <div class="page-header">
      <div class="header-left">
        <el-button text class="back-btn" @click="goBack">
          <el-icon><ArrowLeft /></el-icon>
          返回
        </el-button>
        <div>
          <h2 class="page-title">{{ $t('fileTransfer.title') }}</h2>
          <p class="page-desc">{{ $t('fileTransfer.desc') }}</p>
        </div>
      </div>
      <el-button size="small" plain :loading="refreshing" @click="refreshAll">
        {{ $t('fileTransfer.refresh') }}
      </el-button>
    </div>

    <div class="upload-panel">
      <div class="panel-title">{{ $t('fileTransfer.uploadModule') }}</div>
      <div class="upload-form">
        <div class="form-row">
          <label>cardId / businessId</label>
          <el-input
            v-model="businessId"
            clearable
            :placeholder="$t('fileTransfer.businessIdPlaceholder')"
          />
        </div>
        <div class="form-row">
          <label>{{ $t('fileTransfer.recordType') }}</label>
          <el-select v-model="recordType" style="width: 180px">
            <el-option label="GENERAL" value="GENERAL" />
            <el-option label="BACKUP" value="BACKUP" />
          </el-select>
        </div>
        <div class="form-row file-row">
          <label>{{ $t('fileTransfer.selectFile') }}</label>
          <div class="file-picker">
            <el-button @click="handleSelectFile" :loading="selecting">
              {{ $t('fileTransfer.chooseFile') }}
            </el-button>
            <span class="file-name" :title="selectedFile?.filePath || ''">
              {{ selectedFile ? `${selectedFile.fileName} (${formatSize(selectedFile.fileSize)})` : $t('fileTransfer.noFile') }}
            </span>
          </div>
        </div>
        <div class="form-actions">
          <el-button
            type="primary"
            :loading="startingUpload"
            :disabled="!selectedFile"
            @click="handleStartUpload"
          >
            {{ $t('fileTransfer.upload') }}
          </el-button>
        </div>
      </div>
    </div>

    <div class="list-panel">
      <div class="panel-header">
        <div class="panel-title">{{ $t('fileTransfer.uploadList') }}</div>
        <el-button
          size="small"
          plain
          type="danger"
          :loading="clearingFailedUploads"
          @click="clearFailedUploads"
        >
          {{ $t('fileTransfer.clearFailedOrAborted') }}
        </el-button>
      </div>
      <el-table :data="uploadTasks" stripe max-height="220" empty-text="暂无上传任务" row-key="taskId">
        <el-table-column prop="fileName" :label="$t('fileTransfer.colFileName')" min-width="160" show-overflow-tooltip />
        <el-table-column prop="businessId" label="businessId" min-width="120" show-overflow-tooltip />
        <el-table-column prop="recordId" label="recordId" width="100" />
        <el-table-column :label="$t('fileTransfer.colSize')" width="100">
          <template #default="{ row }">{{ formatSize(row.fileSize) }}</template>
        </el-table-column>
        <el-table-column :label="$t('fileTransfer.colProgress')" width="180">
          <template #default="{ row }">
            <div class="progress-cell">
              <el-progress
                :key="`up-progress-${row.taskId}-${row.status}`"
                :percentage="displayUploadPercent(row)"
                :show-text="false"
                :status="uploadProgressStatus(row.status)"
                :stroke-width="12"
              />
              <span class="progress-text">{{ uploadProgressLabel(row) }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column :label="$t('fileTransfer.colStatus')" width="110">
          <template #default="{ row }">{{ statusText(row.status) }}</template>
        </el-table-column>
        <el-table-column :label="$t('fileTransfer.colActions')" width="260" fixed="right">
          <template #default="{ row }">
            <el-button
              v-if="['paused', 'error', 'pending'].includes(row.status)"
              link
              type="primary"
              @click="resumeUpload(row)"
            >继续</el-button>
            <el-button
              v-if="row.status === 'uploading'"
              link
              type="warning"
              @click="pauseUpload(row)"
            >暂停</el-button>
            <el-button
              v-if="['uploading', 'paused', 'error', 'pending'].includes(row.status)"
              link
              type="danger"
              @click="abortUpload(row)"
            >取消</el-button>
            <el-button
              v-if="row.status === 'completed' && row.recordId"
              link
              type="success"
              @click="downloadByRecord(row)"
            >下载</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <div class="list-panel">
      <div class="panel-title">{{ $t('fileTransfer.downloadList') }}</div>
      <el-table :data="downloadTasks" stripe max-height="200" empty-text="暂无下载任务">
        <el-table-column prop="fileName" :label="$t('fileTransfer.colFileName')" min-width="160" show-overflow-tooltip />
        <el-table-column prop="recordId" label="recordId" width="100" />
        <el-table-column :label="$t('fileTransfer.colSize')" width="100">
          <template #default="{ row }">{{ formatSize(row.fileSize) }}</template>
        </el-table-column>
        <el-table-column :label="$t('fileTransfer.colProgress')" width="180">
          <template #default="{ row }">
            <div class="progress-cell">
              <el-progress
                :key="`dl-progress-${row.taskId}-${row.status}`"
                :percentage="progressValue(row.percent)"
                :show-text="false"
                :status="progressStatus(row.status)"
                :stroke-width="12"
              />
              <span class="progress-text">{{ downloadProgressLabel(row) }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column :label="$t('fileTransfer.colStatus')" width="110">
          <template #default="{ row }">{{ statusText(row.status) }}</template>
        </el-table-column>
        <el-table-column :label="$t('fileTransfer.colActions')" width="260" fixed="right">
          <template #default="{ row }">
            <el-button
              v-if="['paused', 'error'].includes(row.status)"
              link
              type="primary"
              @click="resumeDownload(row)"
            >继续</el-button>
            <el-button
              v-if="row.status === 'downloading'"
              link
              type="warning"
              @click="pauseDownload(row)"
            >暂停</el-button>
            <el-button
              v-if="['downloading', 'paused', 'error'].includes(row.status)"
              link
              type="danger"
              @click="abortDownload(row)"
            >取消</el-button>
            <el-button
              v-if="row.status === 'completed' && row.savePath"
              link
              type="success"
              @click="openFolder(row)"
            >打开目录</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <div class="list-panel">
      <div class="panel-title">{{ $t('fileTransfer.uploadedFiles') }}</div>
      <el-table
        :data="uploadedFiles"
        stripe
        max-height="260"
        v-loading="loadingUploadedFiles"
        :empty-text="$t('fileTransfer.noUploadedFiles')"
      >
        <el-table-column prop="fileName" :label="$t('fileTransfer.colFileName')" min-width="160" show-overflow-tooltip />
        <el-table-column prop="fileRecordType" :label="$t('fileTransfer.colRecordType')" width="100" />
        <el-table-column prop="businessId" label="businessId" min-width="120" show-overflow-tooltip />
        <el-table-column prop="id" label="recordId" width="90" />
        <el-table-column :label="$t('fileTransfer.colSize')" width="100">
          <template #default="{ row }">{{ formatSize(row.fileSize) }}</template>
        </el-table-column>
        <el-table-column :label="$t('fileTransfer.colStatus')" width="100">
          <template #default="{ row }">{{ remoteUploadStatusText(row.uploadStatus) }}</template>
        </el-table-column>
        <el-table-column :label="$t('fileTransfer.colUploadTime')" min-width="160">
          <template #default="{ row }">{{ formatDateTime(row.uploadEndTime || row.createTime) }}</template>
        </el-table-column>
        <el-table-column :label="$t('fileTransfer.colActions')" width="100" fixed="right">
          <template #default="{ row }">
            <el-button
              v-if="Number(row.uploadStatus) === 1"
              link
              type="success"
              @click="downloadRemoteFile(row)"
            >{{ $t('fileTransfer.download') }}</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeft } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { ipc } from '@/utils/ipcRenderer'

const router = useRouter()

const businessId = ref('')
const recordType = ref('GENERAL')
const selectedFile = ref(null)
const selecting = ref(false)
const startingUpload = ref(false)
const refreshing = ref(false)
const uploadTasks = ref([])
const downloadTasks = ref([])
const uploadedFiles = ref([])
const loadingUploadedFiles = ref(false)
const clearingFailedUploads = ref(false)

const IPC_UPLOAD = {
  selectFile: 'controller.fileUploadCtr.selectFile',
  startUpload: 'controller.fileUploadCtr.startUpload',
  resumeUpload: 'controller.fileUploadCtr.resumeUpload',
  pauseUpload: 'controller.fileUploadCtr.pauseUpload',
  abortUpload: 'controller.fileUploadCtr.abortUpload',
  listTasks: 'controller.fileUploadCtr.listTasks',
  listMyFiles: 'controller.fileUploadCtr.listMyFiles',
  clearFailedOrAborted: 'controller.fileUploadCtr.clearFailedOrAbortedTasks',
  autoResumePending: 'controller.fileUploadCtr.autoResumePending',
}

const IPC_DOWNLOAD = {
  startDownload: 'controller.fileDownloadCtr.startDownload',
  resumeDownload: 'controller.fileDownloadCtr.resumeDownload',
  pauseDownload: 'controller.fileDownloadCtr.pauseDownload',
  abortDownload: 'controller.fileDownloadCtr.abortDownload',
  listTasks: 'controller.fileDownloadCtr.listTasks',
  openSaveFolder: 'controller.fileDownloadCtr.openSaveFolder',
  autoResumePending: 'controller.fileDownloadCtr.autoResumePending',
}

function formatSize(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
}

/** 进度条数值：始终一位小数（100 除外） */
function progressValue(percent) {
  const n = Number(percent)
  if (!Number.isFinite(n) || n <= 0) return 0
  if (n >= 100) return 100
  return Number(n.toFixed(1))
}

/** 文案：75.0% / 100%（非 100 必须带一位小数） */
function formatProgressText(percentage) {
  const n = Number(percentage)
  if (!Number.isFinite(n) || n <= 0) return '0.0%'
  if (n >= 100) return '100%'
  return `${Number(n).toFixed(1)}%`
}

/** 上传进度条颜色：进行中/等待中为绿色，完成绿色，失败/取消红色 */
function uploadProgressStatus(status) {
  if (status === 'completed' || status === 'uploading' || status === 'pending') return 'success'
  if (status === 'error' || status === 'aborted') return 'exception'
  if (status === 'paused') return 'warning'
  return undefined
}

/** 上传进度数值：未完成时最高 99.9 */
function displayUploadPercent(row) {
  const n = progressValue(row?.percent)
  if (row?.status === 'completed') return 100
  if (n >= 100) return 99.9
  return n
}

function formatUploadProgressText(percentage, status) {
  if (status !== 'completed' && Number(percentage) >= 100) {
    return '99.9%'
  }
  return formatProgressText(percentage)
}

function uploadProgressLabel(row) {
  return formatUploadProgressText(displayUploadPercent(row), row?.status)
}

function downloadProgressLabel(row) {
  const pct = row?.status === 'completed' ? 100 : progressValue(row?.percent)
  return formatProgressText(pct)
}

function statusText(status) {
  const map = {
    pending: '等待中',
    uploading: '上传中',
    downloading: '下载中',
    paused: '已暂停',
    completed: '已完成',
    aborted: '已取消',
    error: '失败',
  }
  return map[status] || status || '-'
}

function remoteUploadStatusText(uploadStatus) {
  const map = {
    0: '上传中',
    1: '已完成',
    2: '已中止',
  }
  return map[Number(uploadStatus)] || '-'
}

function formatDateTime(value) {
  if (!value) return '-'
  const text = String(value).replace('T', ' ')
  return text.length > 19 ? text.slice(0, 19) : text
}

function progressStatus(status) {
  if (status === 'completed') return 'success'
  if (status === 'error' || status === 'aborted') return 'exception'
  if (status === 'paused') return 'warning'
  return undefined
}

function mergeTask(listRef, payload) {
  if (!payload?.taskId) return
  const list = listRef.value.slice()
  const idx = list.findIndex((t) => t.taskId === payload.taskId)
  const patch = {
    taskId: payload.taskId,
    status: payload.status,
    errorMessage: payload.errorMessage || '',
  }
  if (payload.recordId != null) patch.recordId = payload.recordId
  if (payload.percent != null && payload.percent !== '') {
    patch.percent = progressValue(payload.percent)
  }
  if (payload.uploadedBytes != null) patch.uploadedBytes = payload.uploadedBytes
  if (payload.downloadedBytes != null) patch.downloadedBytes = payload.downloadedBytes
  if (payload.totalBytes != null) {
    patch.fileSize = payload.totalBytes
  }
  if (payload.savePath) patch.savePath = payload.savePath

  if (idx >= 0) {
    list[idx] = { ...list[idx], ...patch }
  } else {
    list.unshift(patch)
  }
  listRef.value = list
}

function onUploadProgress(_event, payload) {
  mergeTask(uploadTasks, payload)
  if (payload?.status === 'completed') {
    loadUploadTasks()
    loadUploadedFiles()
  }
}

function onDownloadProgress(_event, payload) {
  mergeTask(downloadTasks, payload)
  if (payload?.status === 'completed') {
    loadDownloadTasks()
  }
}

async function loadUploadTasks() {
  const res = await ipc.invoke(IPC_UPLOAD.listTasks, {})
  if (res?.status) {
    uploadTasks.value = Array.isArray(res.data) ? res.data : []
  }
}

async function loadDownloadTasks() {
  const res = await ipc.invoke(IPC_DOWNLOAD.listTasks, {})
  if (res?.status) {
    downloadTasks.value = Array.isArray(res.data) ? res.data : []
  }
}

async function loadUploadedFiles() {
  loadingUploadedFiles.value = true
  try {
    const res = await ipc.invoke(IPC_UPLOAD.listMyFiles, {})
    if (!res?.status) {
      console.warn('[FileTransfer] listMyFiles failed:', res?.message)
      uploadedFiles.value = []
      return
    }
    uploadedFiles.value = Array.isArray(res.data) ? res.data : []
  } catch (error) {
    console.warn('[FileTransfer] listMyFiles error:', error)
    uploadedFiles.value = []
  } finally {
    loadingUploadedFiles.value = false
  }
}

async function refreshAll() {
  refreshing.value = true
  try {
    await Promise.all([loadUploadTasks(), loadDownloadTasks(), loadUploadedFiles()])
  } finally {
    refreshing.value = false
  }
}

function goBack() {
  router.push('/home')
}

async function handleSelectFile() {
  selecting.value = true
  try {
    const res = await ipc.invoke(IPC_UPLOAD.selectFile, {})
    if (!res?.status) {
      ElMessage.error(res?.message || '选择文件失败')
      return
    }
    if (res.cancelled) return
    selectedFile.value = res.data
  } catch (error) {
    ElMessage.error(error?.message || '选择文件失败')
  } finally {
    selecting.value = false
  }
}

async function handleStartUpload() {
  if (!selectedFile.value?.filePath) {
    ElMessage.warning('请先选择文件')
    return
  }
  startingUpload.value = true
  try {
    const res = await ipc.invoke(IPC_UPLOAD.startUpload, {
      filePath: selectedFile.value.filePath,
      fileName: selectedFile.value.fileName,
      contentType: selectedFile.value.contentType,
      businessId: businessId.value.trim(),
      recordType: recordType.value,
    })
    if (!res?.status) {
      ElMessage.error(res?.message || '开始上传失败')
      return
    }
    ElMessage.success('已开始上传')
    if (res.data) {
      mergeTask(uploadTasks, {
        taskId: res.data.taskId,
        recordId: res.data.recordId,
        fileName: res.data.fileName,
        businessId: res.data.businessId,
        status: res.data.status,
        percent: res.data.percent,
        uploadedBytes: res.data.uploadedBytes,
        totalBytes: res.data.fileSize,
      })
    } else {
      await loadUploadTasks()
    }
  } catch (error) {
    ElMessage.error(error?.message || '开始上传失败')
  } finally {
    startingUpload.value = false
  }
}

async function resumeUpload(row) {
  const res = await ipc.invoke(IPC_UPLOAD.resumeUpload, { taskId: row.taskId })
  if (!res?.status) {
    ElMessage.error(res?.message || '继续失败')
    return
  }
  if (res.data) {
    mergeTask(uploadTasks, {
      taskId: res.data.taskId,
      recordId: res.data.recordId,
      status: res.data.status,
      percent: res.data.percent,
      uploadedBytes: res.data.uploadedBytes,
      totalBytes: res.data.fileSize,
    })
  }
}

async function clearFailedUploads() {
  clearingFailedUploads.value = true
  try {
    const res = await ipc.invoke(IPC_UPLOAD.clearFailedOrAborted, {})
    if (!res?.status) {
      ElMessage.error(res?.message || '删除失败')
      return
    }
    const removed = Number(res.data?.removed) || 0
    if (removed > 0) {
      ElMessage.success(`已删除 ${removed} 条失败或取消的记录`)
    } else {
      ElMessage.info('没有可删除的失败或取消记录')
    }
    await loadUploadTasks()
  } catch (error) {
    ElMessage.error(error?.message || '删除失败')
  } finally {
    clearingFailedUploads.value = false
  }
}

async function pauseUpload(row) {
  await ipc.invoke(IPC_UPLOAD.pauseUpload, { taskId: row.taskId })
  await loadUploadTasks()
}

async function abortUpload(row) {
  await ipc.invoke(IPC_UPLOAD.abortUpload, { taskId: row.taskId })
  await loadUploadTasks()
}

async function downloadByRecord(row) {
  const res = await ipc.invoke(IPC_DOWNLOAD.startDownload, {
    recordId: row.recordId,
    fileName: row.fileName,
    fileSize: row.fileSize,
  })
  if (!res?.status) {
    ElMessage.error(res?.message || '开始下载失败')
    return
  }
  ElMessage.success('已开始下载')
  await loadDownloadTasks()
}

async function downloadRemoteFile(row) {
  const res = await ipc.invoke(IPC_DOWNLOAD.startDownload, {
    recordId: row.id,
    fileName: row.fileName,
    fileSize: row.fileSize,
  })
  if (!res?.status) {
    ElMessage.error(res?.message || '开始下载失败')
    return
  }
  ElMessage.success('已开始下载')
  await loadDownloadTasks()
}

async function resumeDownload(row) {
  const res = await ipc.invoke(IPC_DOWNLOAD.resumeDownload, { taskId: row.taskId })
  if (!res?.status) ElMessage.error(res?.message || '继续失败')
  await loadDownloadTasks()
}

async function pauseDownload(row) {
  await ipc.invoke(IPC_DOWNLOAD.pauseDownload, { taskId: row.taskId })
  await loadDownloadTasks()
}

async function abortDownload(row) {
  await ipc.invoke(IPC_DOWNLOAD.abortDownload, { taskId: row.taskId })
  await loadDownloadTasks()
}

async function openFolder(row) {
  const res = await ipc.invoke(IPC_DOWNLOAD.openSaveFolder, { filePath: row.savePath })
  if (!res?.status) ElMessage.error(res?.message || '打开失败')
}

onMounted(async () => {
  ipc.on('file-upload-progress', onUploadProgress)
  ipc.on('file-download-progress', onDownloadProgress)
  await refreshAll()
  // 软件重启后自动续传未完成上传/下载
  try {
    await ipc.invoke(IPC_UPLOAD.autoResumePending, {})
    await ipc.invoke(IPC_DOWNLOAD.autoResumePending, {})
    await refreshAll()
  } catch (_) {}
})

onUnmounted(() => {
  if (ipc?.removeListener) {
    ipc.removeListener('file-upload-progress', onUploadProgress)
    ipc.removeListener('file-download-progress', onDownloadProgress)
  }
})
</script>

<style lang="less" scoped>
.file-transfer-page {
  height: 100%;
  min-height: 0;
  padding: 16px 20px 24px;
  box-sizing: border-box;
  background: #f5f7fa;
  overflow-y: auto;
  overflow-x: hidden;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 16px;
}

.header-left {
  display: flex;
  gap: 8px;
  align-items: flex-start;
}

.back-btn {
  margin-top: 2px;
}

.page-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  color: #1f2329;
}

.page-desc {
  margin: 4px 0 0;
  font-size: 13px;
  color: #8a8f98;
}

.upload-panel,
.list-panel {
  background: #fff;
  border-radius: 10px;
  padding: 16px 18px;
  margin-bottom: 14px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
}

.panel-title {
  font-size: 15px;
  font-weight: 600;
  color: #303133;
  margin-bottom: 0;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.upload-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.form-row {
  display: grid;
  grid-template-columns: 140px 1fr;
  align-items: center;
  gap: 12px;

  label {
    font-size: 13px;
    color: #606266;
  }
}

.file-picker {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.file-name {
  font-size: 13px;
  color: #606266;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.form-actions {
  padding-left: 152px;
}

.progress-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.progress-cell :deep(.el-progress) {
  flex: 1;
  min-width: 0;
}

.progress-text {
  flex-shrink: 0;
  min-width: 44px;
  font-size: 12px;
  color: #606266;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
</style>
