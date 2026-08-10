'use strict';

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { app, dialog, BrowserWindow } = require('electron');
const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const request = require('../utils/request');
const { resolveMainWindow } = require('../lib/main-window');
const { guessContentType } = require('../service/file-transfer/mime');
const { calcPercent } = require('../service/file-transfer/progress');
const {
  NETWORK_FRIENDLY_MESSAGE,
  isNetworkTransferError,
  friendlyTransferErrorMessage,
} = require('../service/file-transfer/network-error');

const UPLOAD_TASK_TABLE = 'file_upload_task';
const UPLOAD_PART_TABLE = 'file_upload_part';
const PART_SIZE = 6 * 1024 * 1024; // 8MB（除最后一片外须 ≥ 5MB）
const MAX_CONCURRENCY = 3;
/** 单分片上传超时（避免 TCP 假死导致一直「上传中」不动；5 分钟兼顾弱网） */
const PART_UPLOAD_TIMEOUT_MS = 3 * 60 * 1000;
/** 单分片失败（超时/网络）自动重试次数 */
const PART_UPLOAD_RETRIES = 3;
const PROGRESS_CHANNEL = 'file-upload-progress';

/** @type {Map<string, { cancelled: boolean, paused: boolean, running: boolean }>} */
const runtimeMap = new Map();
/** @type {Map<string, NodeJS.Timeout>} */
const networkRetryTimers = new Map();
const NETWORK_RETRY_DELAYS_MS = [3000, 6000, 12000, 20000, 30000];
/** @type {Map<string, number>} */
const networkRetryAttemptMap = new Map();

function now() {
  return Date.now();
}

function makeId(prefix = 'up') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeText(value) {
  return String(value || '').trim();
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
}

function removeLocalFileSafe(filePath) {
  const target = normalizeText(filePath);
  if (!target) return false;
  try {
    if (!fs.existsSync(target)) return true;
    fs.unlinkSync(target);
    return !fs.existsSync(target);
  } catch (error) {
    Log.warn('[fileUploadCtr] removeLocalFileSafe failed:', target, error?.message || error);
    return false;
  }
}

function isPartitionsZipPath(filePath) {
  const norm = String(filePath || '').replace(/\\/g, '/').toLowerCase();
  return norm.includes('/partitions-zip/') || /(^|\/)partitions-zip\//.test(norm);
}

/** 会话克隆备份包上传成功后删除本地 Partitions-ZIP 文件 */
async function cleanupBackupZipAfterUpload(task) {
  const recordType = normalizeText(task?.recordType).toUpperCase();
  if (recordType !== 'BACKUP') return;
  const filePath = normalizeText(task?.filePath);
  if (!filePath || !/\.zip$/i.test(filePath)) return;
  if (!isPartitionsZipPath(filePath)) {
    Log.warn('[fileUploadCtr] skip cleanup, path not under Partitions-ZIP:', filePath);
    return;
  }

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    if (removeLocalFileSafe(filePath)) {
      Log.info('[fileUploadCtr] backup zip removed after upload:', filePath);
      return;
    }
    await sleepMs(300 * attempt);
  }
  Log.warn('[fileUploadCtr] backup zip still exists after upload:', filePath);
}

function unwrapData(res) {
  if (res == null) return null;
  if (typeof res === 'object' && Object.prototype.hasOwnProperty.call(res, 'data')) {
    return res.data;
  }
  return res;
}

function assertApiOk(res, fallbackMsg) {
  if (res && Number(res.code) === 200) return unwrapData(res);
  const msg = res?.msg || res?.message || fallbackMsg || '接口请求失败';
  throw new Error(msg);
}

function getDb() {
  if (!app.sdb) throw new Error('database unavailable');
  return app.sdb;
}

function resolveParentWindow(event) {
  try {
    const sender = event?.sender;
    if (sender && !sender.isDestroyed()) {
      const win = BrowserWindow.fromWebContents(sender);
      if (win && !win.isDestroyed()) return win;
    }
  } catch (_) {}
  return resolveMainWindow();
}

function pushProgress(payload) {
  const win = resolveMainWindow();
  if (!win || win.isDestroyed() || !win.webContents) return;
  try {
    win.webContents.send(PROGRESS_CHANNEL, payload);
  } catch (error) {
    Log.warn('[fileUploadCtr] push progress failed:', error?.message || error);
  }
}

function calcTotalParts(fileSize, partSize) {
  const size = Math.max(0, Number(fileSize) || 0);
  const chunk = Math.max(PART_SIZE, Number(partSize) || PART_SIZE);
  if (size <= 0) return 1;
  return Math.ceil(size / chunk);
}

function partByteRange(partNumber, fileSize, partSize) {
  const start = (partNumber - 1) * partSize;
  const end = Math.min(fileSize, start + partSize) - 1;
  return { start, end, size: end - start + 1 };
}

function normalizeEtag(etag) {
  return String(etag || '').trim();
}

function getRuntime(taskId) {
  if (!runtimeMap.has(taskId)) {
    runtimeMap.set(taskId, { cancelled: false, paused: false, running: false });
  }
  return runtimeMap.get(taskId);
}

function clearUploadNetworkRetry(taskId) {
  const id = normalizeText(taskId);
  if (!id) return;
  const timer = networkRetryTimers.get(id);
  if (timer) {
    clearTimeout(timer);
    networkRetryTimers.delete(id);
  }
  networkRetryAttemptMap.delete(id);
}

function scheduleUploadNetworkRetry(controller, taskId) {
  const id = normalizeText(taskId);
  if (!id || !controller) return;
  if (networkRetryTimers.has(id)) return;
  const attempt = Number(networkRetryAttemptMap.get(id) || 0);
  const delay = NETWORK_RETRY_DELAYS_MS[Math.min(attempt, NETWORK_RETRY_DELAYS_MS.length - 1)];
  networkRetryAttemptMap.set(id, attempt + 1);
  const timer = setTimeout(() => {
    networkRetryTimers.delete(id);
    const task = loadTask(id);
    if (!task) return;
    if (!['error', 'uploading', 'pending'].includes(String(task.status || ''))) return;
    if (String(task.status) === 'error' && !isNetworkTransferError(task.errorMessage)) return;
    const runtime = getRuntime(id);
    if (runtime.running || runtime.cancelled || runtime.paused) return;
    Log.info('[fileUploadCtr] network auto-retry', id, `attempt=${attempt + 1}`);
    controller.resumeUpload({ taskId: id }).catch((error) => {
      Log.warn('[fileUploadCtr] network auto-retry failed', error?.message || error);
      if (isNetworkTransferError(error?.message || error)) {
        scheduleUploadNetworkRetry(controller, id);
      }
    });
  }, delay);
  networkRetryTimers.set(id, timer);
}

function rowToTask(row) {
  if (!row) return null;
  return {
    taskId: row.task_id,
    recordId: row.record_id,
    businessId: row.business_id,
    recordType: row.record_type,
    filePath: row.file_path,
    fileName: row.file_name,
    contentType: row.content_type,
    fileSize: Number(row.file_size) || 0,
    partSize: Number(row.part_size) || PART_SIZE,
    totalParts: Number(row.total_parts) || 0,
    uploadedBytes: Number(row.uploaded_bytes) || 0,
    status: row.status,
    errorMessage: row.error_message || '',
    fileCreatedAt: Number(row.file_created_at) || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    percent: row.status === 'completed'
      ? 100
      : calcPercent(row.uploaded_bytes, row.file_size, false),
  };
}

function resolveFileCreatedAt(stat) {
  const birth = Number(stat?.birthtimeMs) || (stat?.birthtime instanceof Date ? stat.birthtime.getTime() : 0) || 0;
  const mtime = Number(stat?.mtimeMs) || (stat?.mtime instanceof Date ? stat.mtime.getTime() : 0) || 0;
  if (Number.isFinite(birth) && birth > 0) return Math.floor(birth);
  if (Number.isFinite(mtime) && mtime > 0) return Math.floor(mtime);
  return now();
}

function saveTask(task) {
  const db = getDb();
  db.replace(UPLOAD_TASK_TABLE, {
    task_id: task.taskId,
    record_id: task.recordId ?? null,
    business_id: task.businessId || '',
    record_type: task.recordType || 'GENERAL',
    file_path: task.filePath,
    file_name: task.fileName,
    content_type: task.contentType,
    file_size: task.fileSize,
    part_size: task.partSize,
    total_parts: task.totalParts,
    uploaded_bytes: task.uploadedBytes || 0,
    status: task.status,
    error_message: task.errorMessage || '',
    file_created_at: Number(task.fileCreatedAt) || 0,
    created_at: task.createdAt || now(),
    updated_at: now(),
    completed_at: task.completedAt || null,
  });
}

function updateTaskFields(taskId, fields) {
  const db = getDb();
  const data = { updated_at: now() };
  if (fields.recordId !== undefined) data.record_id = fields.recordId;
  if (fields.uploadedBytes !== undefined) data.uploaded_bytes = fields.uploadedBytes;
  if (fields.status !== undefined) data.status = fields.status;
  if (fields.errorMessage !== undefined) data.error_message = fields.errorMessage;
  if (fields.completedAt !== undefined) data.completed_at = fields.completedAt;
  if (fields.totalParts !== undefined) data.total_parts = fields.totalParts;
  if (fields.partSize !== undefined) data.part_size = fields.partSize;
  db.update(UPLOAD_TASK_TABLE, data, { task_id: taskId });
}

function loadTask(taskId) {
  const row = getDb().selectOne(UPLOAD_TASK_TABLE, { task_id: taskId });
  return rowToTask(row);
}

function listLocalParts(taskId) {
  const rows = getDb().select(UPLOAD_PART_TABLE, { task_id: taskId }) || [];
  return rows
    .filter((r) => r.status === 'done' && normalizeEtag(r.etag))
    .map((r) => ({
      partNumber: Number(r.part_number),
      eTag: normalizeEtag(r.etag),
      size: Number(r.size) || 0,
    }))
    .sort((a, b) => a.partNumber - b.partNumber);
}

function savePartDone(taskId, partNumber, eTag, size) {
  getDb().replace(UPLOAD_PART_TABLE, {
    id: `${taskId}_${partNumber}`,
    task_id: taskId,
    part_number: partNumber,
    etag: normalizeEtag(eTag),
    size: size || 0,
    status: 'done',
    updated_at: now(),
  });
}

function clearParts(taskId) {
  try {
    getDb().delete(UPLOAD_PART_TABLE, { task_id: taskId });
  } catch (_) {}
}

async function apiInitiate({ fileName, contentType, fileSize, businessId, recordType }) {
  const params = {
    fileName,
    contentType,
    recordType: recordType || 'GENERAL',
  };
  if (fileSize != null && Number.isFinite(Number(fileSize))) {
    params.fileSize = Number(fileSize);
  }
  if (businessId) params.businessId = String(businessId);
  const res = await request.post('/app/upload/multipart/initiate', {}, { params });
  const data = assertApiOk(res, '初始化分片上传失败');
  const recordId = Number(data?.recordId);
  if (!Number.isFinite(recordId) || recordId <= 0) {
    throw new Error('初始化未返回有效 recordId');
  }
  return recordId;
}

async function apiPartUploadUrl(recordId, partNumber) {
  const res = await request.get('/app/upload/multipart/partUploadUrl', {
    params: { recordId, partNumber },
  });
  const data = assertApiOk(res, '获取分片上传地址失败');
  const uploadUrl = normalizeText(data?.uploadUrl);
  if (!uploadUrl) throw new Error(`分片 ${partNumber} 未返回 uploadUrl`);
  return uploadUrl;
}

async function apiComplete(recordId, parts) {
  const body = {
    recordId,
    parts: parts
      .slice()
      .sort((a, b) => a.partNumber - b.partNumber)
      .map((p) => ({ partNumber: p.partNumber, eTag: p.eTag })),
  };

  Log.warn('[fileUploadCtr] apiComplete: ',  JSON.stringify(body)   );

  const res = await request.post('/app/upload/multipart/complete', body);
  return assertApiOk(res, '合并分片失败');
}

async function apiAbort(recordId) {
  const res = await request.delete('/app/upload/multipart/abort', {
    params: { recordId },
  });
  return assertApiOk(res, '中止上传失败');
}

async function apiListParts(recordId) {
  const res = await request.get('/app/upload/multipart/listParts', {
    params: { recordId },
  });
  const data = assertApiOk(res, '查询已上传分片失败');
  const list = Array.isArray(data) ? data : (Array.isArray(data?.parts) ? data.parts : []);
  return list
    .map((item) => ({
      partNumber: Number(item.partNumber),
      eTag: normalizeEtag(item.etag || item.eTag),
      size: Number(item.size) || 0,
    }))
    .filter((item) => Number.isFinite(item.partNumber) && item.partNumber > 0 && item.eTag);
}

async function apiStatus(recordId) {
  const res = await request.get(`/app/upload/status/${recordId}`);
  return assertApiOk(res, '查询上传状态失败');
}

async function apiLatestByBusiness(businessId, recordType) {
  const res = await request.get('/app/upload/latestByBusiness', {
    params: {
      businessId: String(businessId),
      recordType: recordType || 'GENERAL',
    },
  });
  return assertApiOk(res, '按业务ID查询失败');
}

async function apiListMy() {
  const res = await request.get('/app/upload/listMy');
  const data = assertApiOk(res, '查询已上传文件失败');
  return Array.isArray(data) ? data : [];
}

async function putPart(uploadUrl, filePath, start, end, options = {}) {
  const length = end - start + 1;
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : PART_UPLOAD_TIMEOUT_MS;
  const stream = fs.createReadStream(filePath, { start, end });
  try {
    const response = await axios.put(uploadUrl, stream, {
      headers: {
        'Content-Length': length,
      },
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
      // 必须设超时：timeout:0 时弱网/代理假死会永远卡住
      timeout: timeoutMs,
      validateStatus: (status) => status >= 200 && status < 300,
    });
    const etag = normalizeEtag(
      response.headers?.etag ||
      response.headers?.ETag ||
      response.headers?.['etag']
    );
    if (!etag) {
      throw new Error('分片上传成功但未返回 ETag');
    }
    return etag;
  } finally {
    try { stream.destroy(); } catch (_) {}
  }
}

function isRetriablePartError(error) {
  const msg = error?.message || String(error || '');
  const code = String(error?.code || '');
  if (msg === 'UPLOAD_ABORTED' || msg === 'UPLOAD_PAUSED') return false;
  if (isNetworkTransferError(msg) || isNetworkTransferError(code)) return true;
  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT') return true;
  if (/timeout/i.test(msg)) return true;
  if (/ETag/i.test(msg)) return true;
  return false;
}

async function uploadOnePartWithRetry({
  taskId,
  recordId,
  filePath,
  fileSize,
  partSize,
  partNumber,
  runtime,
}) {
  const range = partByteRange(partNumber, fileSize, partSize);
  let lastError = null;
  for (let attempt = 1; attempt <= PART_UPLOAD_RETRIES; attempt += 1) {
    if (runtime.cancelled) throw new Error('UPLOAD_ABORTED');
    if (runtime.paused) throw new Error('UPLOAD_PAUSED');
    try {
      // 每次重试重新取签名 URL，避免过期
      const uploadUrl = await apiPartUploadUrl(recordId, partNumber);
      if (runtime.cancelled) throw new Error('UPLOAD_ABORTED');
      if (runtime.paused) throw new Error('UPLOAD_PAUSED');
      const eTag = await putPart(uploadUrl, filePath, range.start, range.end);
      return { eTag, size: range.size, partNumber };
    } catch (error) {
      lastError = error;
      const msg = error?.message || String(error);
      if (msg === 'UPLOAD_ABORTED' || msg === 'UPLOAD_PAUSED') throw error;
      if (runtime.cancelled) throw new Error('UPLOAD_ABORTED');
      if (runtime.paused) throw new Error('UPLOAD_PAUSED');
      if (!isRetriablePartError(error) || attempt >= PART_UPLOAD_RETRIES) {
        throw error;
      }
      Log.warn(
        `[fileUploadCtr] part ${partNumber} failed, retry ${attempt}/${PART_UPLOAD_RETRIES}`,
        taskId,
        msg
      );
      await sleepMs(800 * attempt);
    }
  }
  throw lastError || new Error(`分片 ${partNumber} 上传失败`);
}

async function runPool(items, concurrency, worker) {
  const queue = items.slice();
  const runners = Array.from({ length: Math.max(1, concurrency) }, async () => {
    while (queue.length) {
      const item = queue.shift();
      if (item == null) return;
      await worker(item);
    }
  });
  await Promise.all(runners);
}

class FileUploadCtrController extends Controller {
  constructor(ctx) {
    super(ctx);
  }

  /** 选择本地文件 */
  async selectFile(args = {}, event) {
    try {
      const parent = resolveParentWindow(event);
      const result = await dialog.showOpenDialog(parent || undefined, {
        title: '选择要上传的文件',
        properties: ['openFile'],
        filters: args?.filters || [{ name: 'All Files', extensions: ['*'] }],
      });
      if (result.canceled || !result.filePaths?.length) {
        return { status: true, cancelled: true, data: null };
      }
      const filePath = result.filePaths[0];
      const stat = fs.statSync(filePath);
      return {
        status: true,
        cancelled: false,
        data: {
          filePath,
          fileName: path.basename(filePath),
          fileSize: stat.size,
          contentType: guessContentType(filePath),
        },
      };
    } catch (error) {
      Log.warn('[fileUploadCtr] selectFile failed', error?.message || error);
      return { status: false, message: error?.message || String(error) };
    }
  }

  /** 创建并开始上传（支持断点续传任务落库） */
  async startUpload(args = {}) {
    try {
      const filePath = normalizeText(args.filePath);
      if (!filePath || !fs.existsSync(filePath)) {
        return { status: false, message: '文件不存在' };
      }
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) {
        return { status: false, message: '路径不是文件' };
      }

      const businessId = normalizeText(args.businessId);
      const recordType = normalizeText(args.recordType || 'GENERAL').toUpperCase() || 'GENERAL';
      const fileName = normalizeText(args.fileName) || path.basename(filePath);
      const contentType = normalizeText(args.contentType) || guessContentType(filePath);
      const fileSize = Number(stat.size);
      const partSize = PART_SIZE;
      const totalParts = calcTotalParts(fileSize, partSize);
      const taskId = makeId('up');

      const recordId = await apiInitiate({
        fileName,
        contentType,
        fileSize,
        businessId: businessId || undefined,
        recordType,
      });

      const task = {
        taskId,
        recordId,
        businessId,
        recordType,
        filePath,
        fileName,
        contentType,
        fileSize,
        partSize,
        totalParts,
        uploadedBytes: 0,
        status: 'uploading',
        errorMessage: '',
        fileCreatedAt: resolveFileCreatedAt(stat),
        createdAt: now(),
        updatedAt: now(),
        completedAt: null,
      };
      saveTask(task);
      clearParts(taskId);

      // 异步跑上传，立即返回 task
      setImmediate(() => {
        this._runUploadTask(taskId).catch((err) => {
          Log.warn('[fileUploadCtr] upload background failed', err?.message || err);
        });
      });

      return { status: true, message: '已开始上传', data: rowToTask(getDb().selectOne(UPLOAD_TASK_TABLE, { task_id: taskId })) };
    } catch (error) {
      Log.warn('[fileUploadCtr] startUpload failed', error?.message || error);
      return { status: false, message: error?.message || String(error) };
    }
  }

  /** 继续未完成任务（重启后续传） */
  async resumeUpload(args = {}) {
    try {
      const taskId = normalizeText(args.taskId);
      const task = loadTask(taskId);
      if (!task) return { status: false, message: '任务不存在' };
      if (task.status === 'completed') {
        return { status: true, message: '任务已完成', data: task };
      }
      if (!task.filePath || !fs.existsSync(task.filePath)) {
        updateTaskFields(taskId, { status: 'error', errorMessage: '本地文件已丢失，无法续传' });
        return { status: false, message: '本地文件已丢失，无法续传' };
      }
      const stat = fs.statSync(task.filePath);
      if (Number(stat.size) !== Number(task.fileSize)) {
        updateTaskFields(taskId, { status: 'error', errorMessage: '本地文件大小已变化，无法续传' });
        return { status: false, message: '本地文件大小已变化，无法续传' };
      }

      const runtime = getRuntime(taskId);
      if (runtime.running) {
        return { status: true, message: '任务已在上传中', data: task };
      }

      runtime.cancelled = false;
      runtime.paused = false;
      clearUploadNetworkRetry(taskId);
      updateTaskFields(taskId, { status: 'uploading', errorMessage: '' });
      const refreshed = loadTask(taskId);
      pushProgress({
        taskId,
        recordId: refreshed?.recordId,
        status: 'uploading',
        percent: refreshed?.percent ?? 0,
        uploadedBytes: refreshed?.uploadedBytes ?? 0,
        totalBytes: refreshed?.fileSize ?? 0,
      });

      setImmediate(() => {
        this._runUploadTask(taskId).catch((err) => {
          Log.warn('[fileUploadCtr] resume background failed', err?.message || err);
        });
      });

      return { status: true, message: '已继续上传', data: loadTask(taskId) };
    } catch (error) {
      Log.warn('[fileUploadCtr] resumeUpload failed', error?.message || error);
      return { status: false, message: error?.message || String(error) };
    }
  }

  async pauseUpload(args = {}) {
    const taskId = normalizeText(args.taskId);
    const task = loadTask(taskId);
    if (!task) return { status: false, message: '任务不存在' };
    const runtime = getRuntime(taskId);
    runtime.paused = true;
    clearUploadNetworkRetry(taskId);
    updateTaskFields(taskId, { status: 'paused' });
    pushProgress({
      taskId,
      recordId: task.recordId,
      status: 'paused',
      percent: task.percent,
      uploadedBytes: task.uploadedBytes,
      totalBytes: task.fileSize,
    });
    return { status: true, message: '已请求暂停', data: loadTask(taskId) };
  }

  async abortUpload(args = {}) {
    try {
      const taskId = normalizeText(args.taskId);
      const task = loadTask(taskId);
      if (!task) return { status: false, message: '任务不存在' };

      const runtime = getRuntime(taskId);
      runtime.cancelled = true;
      runtime.paused = false;
      clearUploadNetworkRetry(taskId);

      if (task.recordId) {
        try {
          await apiAbort(task.recordId);
        } catch (error) {
          Log.warn('[fileUploadCtr] remote abort failed', error?.message || error);
        }
      }

      updateTaskFields(taskId, { status: 'aborted', errorMessage: '' });
      pushProgress({
        taskId,
        recordId: task.recordId,
        status: 'aborted',
        percent: task.percent,
        uploadedBytes: task.uploadedBytes,
        totalBytes: task.fileSize,
      });
      return { status: true, message: '已中止上传', data: loadTask(taskId) };
    } catch (error) {
      Log.warn('[fileUploadCtr] abortUpload failed', error?.message || error);
      return { status: false, message: error?.message || String(error) };
    }
  }

  /** 删除本地上传任务及分片记录（不删远端、不删本地文件） */
  async removeLocalTask(args = {}) {
    try {
      const taskId = normalizeText(args.taskId);
      if (!taskId) return { status: false, message: 'taskId 不能为空' };
      clearParts(taskId);
      getDb().delete(UPLOAD_TASK_TABLE, { task_id: taskId });
      runtimeMap.delete(taskId);
      return { status: true, message: '已删除本地任务', data: { taskId } };
    } catch (error) {
      Log.warn('[fileUploadCtr] removeLocalTask failed', error?.message || error);
      return { status: false, message: error?.message || String(error) };
    }
  }

  async listTasks(args = {}) {
    try {
      const db = getDb();
      let rows = db.select(UPLOAD_TASK_TABLE) || [];
      const businessId = normalizeText(args.businessId);
      if (businessId) {
        rows = rows.filter((r) => String(r.business_id || '') === businessId);
      }
      const status = normalizeText(args.status);
      if (status) {
        rows = rows.filter((r) => String(r.status) === status);
      }
      rows.sort((a, b) => Number(b.updated_at || 0) - Number(a.updated_at || 0));
      return {
        status: true,
        data: rows.map(rowToTask),
      };
    } catch (error) {
      return { status: false, message: error?.message || String(error), data: [] };
    }
  }

  /** 删除所有失败或已取消的本地上传任务 */
  async clearFailedOrAbortedTasks() {
    try {
      const rows = getDb().select(UPLOAD_TASK_TABLE) || [];
      const targets = rows.filter((row) => ['error', 'aborted'].includes(String(row.status)));
      let removed = 0;
      for (const row of targets) {
        const taskId = row.task_id;
        clearParts(taskId);
        getDb().delete(UPLOAD_TASK_TABLE, { task_id: taskId });
        runtimeMap.delete(taskId);
        removed += 1;
      }
      return { status: true, message: `已删除 ${removed} 条记录`, data: { removed } };
    } catch (error) {
      Log.warn('[fileUploadCtr] clearFailedOrAbortedTasks failed', error?.message || error);
      return { status: false, message: error?.message || String(error), data: { removed: 0 } };
    }
  }

  async getTask(args = {}) {
    try {
      const task = loadTask(normalizeText(args.taskId));
      if (!task) return { status: false, message: '任务不存在' };
      return { status: true, data: task };
    } catch (error) {
      return { status: false, message: error?.message || String(error) };
    }
  }

  async getRemoteStatus(args = {}) {
    try {
      const recordId = Number(args.recordId);
      if (!Number.isFinite(recordId) || recordId <= 0) {
        return { status: false, message: 'recordId 无效' };
      }
      const data = await apiStatus(recordId);
      return { status: true, data };
    } catch (error) {
      return { status: false, message: error?.message || String(error) };
    }
  }

  async getLatestByBusiness(args = {}) {
    try {
      const businessId = normalizeText(args.businessId);
      if (!businessId) return { status: false, message: 'businessId 必填' };
      const data = await apiLatestByBusiness(businessId, args.recordType || 'GENERAL');
      return { status: true, data };
    } catch (error) {
      return { status: false, message: error?.message || String(error) };
    }
  }

  /** 查询当前账号已上传文件列表 */
  async listMyFiles() {
    try {
      const data = await apiListMy();
      return { status: true, data };
    } catch (error) {
      Log.warn('[fileUploadCtr] listMyFiles failed', error?.message || error);
      return { status: false, message: error?.message || String(error), data: [] };
    }
  }

  /** 自动恢复未完成任务（启动 / 登录后可调用） */
  async autoResumePending() {
    try {
      // 软件被杀时通常停在 uploading；pending 为排队；error 在本地文件仍在时尝试重试
      // paused / aborted 视为用户主动停止，启动时不自动续传
      const rows = (getDb().select(UPLOAD_TASK_TABLE) || []).filter((r) => {
        const status = String(r.status || '');
        if (status === 'pending' || status === 'uploading') return true;
        if (status === 'error') {
          // 仅自动续传网络类错误；本地文件丢失等永久错误不重试
          return isNetworkTransferError(r.error_message);
        }
        return false;
      });
      const resumed = [];
      const failed = [];
      for (const row of rows) {
        try {
          const result = await this.resumeUpload({ taskId: row.task_id });
          if (result?.status) resumed.push(row.task_id);
          else failed.push({ taskId: row.task_id, message: result?.message || 'resume failed' });
        } catch (error) {
          failed.push({ taskId: row.task_id, message: error?.message || String(error) });
        }
      }
      if (resumed.length || failed.length) {
        Log.info('[fileUploadCtr] autoResumePending', { resumed: resumed.length, failed: failed.length });
      }
      return { status: true, data: { resumed, failed } };
    } catch (error) {
      return { status: false, message: error?.message || String(error), data: { resumed: [], failed: [] } };
    }
  }

  async _runUploadTask(taskId) {
    const runtime = getRuntime(taskId);
    if (runtime.running) return;
    runtime.running = true;
    runtime.cancelled = false;

    try {
      let task = loadTask(taskId);
      if (!task) throw new Error('任务不存在');
      if (!task.recordId) throw new Error('缺少 recordId');
      if (!fs.existsSync(task.filePath)) throw new Error('本地文件不存在');

      const fileSize = task.fileSize;
      const partSize = task.partSize || PART_SIZE;
      const totalParts = task.totalParts || calcTotalParts(fileSize, partSize);

      // 远端已上传分片 + 本地 ETag 合并
      let doneMap = new Map();
      for (const p of listLocalParts(taskId)) {
        doneMap.set(p.partNumber, p);
      }
      try {
        const remoteParts = await apiListParts(task.recordId);
        for (const p of remoteParts) {
          doneMap.set(p.partNumber, p);
          savePartDone(taskId, p.partNumber, p.eTag, p.size);
        }
      } catch (error) {
        Log.warn('[fileUploadCtr] listParts failed, use local parts only', error?.message || error);
      }

      const pending = [];
      for (let n = 1; n <= totalParts; n += 1) {
        if (!doneMap.has(n)) pending.push(n);
      }

      const refreshUploadedBytes = () => {
        let bytes = 0;
        for (const p of doneMap.values()) {
          if (p.size > 0) {
            bytes += p.size;
          } else {
            const range = partByteRange(p.partNumber, fileSize, partSize);
            bytes += range.size;
          }
        }
        return Math.min(fileSize, bytes);
      };

      let uploadedBytes = refreshUploadedBytes();
      updateTaskFields(taskId, { status: 'uploading', uploadedBytes, errorMessage: '' });
      pushProgress({
        taskId,
        recordId: task.recordId,
        status: 'uploading',
        percent: calcPercent(uploadedBytes, fileSize),
        uploadedBytes,
        totalBytes: fileSize,
        doneParts: doneMap.size,
        totalParts,
      });

      await runPool(pending, MAX_CONCURRENCY, async (partNumber) => {
        if (runtime.cancelled) throw new Error('UPLOAD_ABORTED');
        if (runtime.paused) throw new Error('UPLOAD_PAUSED');

        const { eTag, size } = await uploadOnePartWithRetry({
          taskId,
          recordId: task.recordId,
          filePath: task.filePath,
          fileSize,
          partSize,
          partNumber,
          runtime,
        });

        if (runtime.cancelled) throw new Error('UPLOAD_ABORTED');
        if (runtime.paused) throw new Error('UPLOAD_PAUSED');

        savePartDone(taskId, partNumber, eTag, size);
        doneMap.set(partNumber, { partNumber, eTag, size });
        uploadedBytes = refreshUploadedBytes();
        updateTaskFields(taskId, { uploadedBytes });
        pushProgress({
          taskId,
          recordId: task.recordId,
          status: 'uploading',
          percent: calcPercent(uploadedBytes, fileSize),
          uploadedBytes,
          totalBytes: fileSize,
          doneParts: doneMap.size,
          totalParts,
          partNumber,
        });
      });

      if (runtime.cancelled) throw new Error('UPLOAD_ABORTED');
      if (runtime.paused) throw new Error('UPLOAD_PAUSED');

      const parts = Array.from(doneMap.values())
        .map((p) => ({ partNumber: p.partNumber, eTag: p.eTag }))
        .sort((a, b) => a.partNumber - b.partNumber);

      if (parts.length !== totalParts) {
        throw new Error(`分片不完整：${parts.length}/${totalParts}`);
      }

      await apiComplete(task.recordId, parts);
      clearUploadNetworkRetry(taskId);
      updateTaskFields(taskId, {
        status: 'completed',
        uploadedBytes: fileSize,
        completedAt: now(),
        errorMessage: '',
      });
      // 会话克隆：上传成功后删除本地备份 zip
      await cleanupBackupZipAfterUpload(task);
      pushProgress({
        taskId,
        recordId: task.recordId,
        status: 'completed',
        percent: 100,
        uploadedBytes: fileSize,
        totalBytes: fileSize,
        doneParts: totalParts,
        totalParts,
      });
    } catch (error) {
      const msg = error?.message || String(error);
      if (runtime.cancelled || msg === 'UPLOAD_ABORTED') {
        clearUploadNetworkRetry(taskId);
        updateTaskFields(taskId, { status: 'aborted' });
      } else if (runtime.paused || msg === 'UPLOAD_PAUSED') {
        clearUploadNetworkRetry(taskId);
        updateTaskFields(taskId, { status: 'paused' });
        const task = loadTask(taskId);
        pushProgress({
          taskId,
          recordId: task?.recordId,
          status: 'paused',
          percent: task?.percent || 0,
          uploadedBytes: task?.uploadedBytes || 0,
          totalBytes: task?.fileSize || 0,
        });
      } else if (isNetworkTransferError(msg)) {
        const friendly = NETWORK_FRIENDLY_MESSAGE;
        Log.warn('[fileUploadCtr] _runUploadTask network error, will retry', msg);
        updateTaskFields(taskId, { status: 'error', errorMessage: friendly });
        const task = loadTask(taskId);
        pushProgress({
          taskId,
          recordId: task?.recordId,
          status: 'error',
          percent: task?.percent || 0,
          uploadedBytes: task?.uploadedBytes || 0,
          totalBytes: task?.fileSize || 0,
          errorMessage: friendly,
          networkRetry: true,
        });
        scheduleUploadNetworkRetry(this, taskId);
      } else {
        clearUploadNetworkRetry(taskId);
        Log.warn('[fileUploadCtr] _runUploadTask error', msg);
        updateTaskFields(taskId, { status: 'error', errorMessage: friendlyTransferErrorMessage(msg) });
        const task = loadTask(taskId);
        pushProgress({
          taskId,
          recordId: task?.recordId,
          status: 'error',
          percent: task?.percent || 0,
          uploadedBytes: task?.uploadedBytes || 0,
          totalBytes: task?.fileSize || 0,
          errorMessage: friendlyTransferErrorMessage(msg),
        });
      }
    } finally {
      runtime.running = false;
    }
  }
}

FileUploadCtrController.toString = () => '[class FileUploadCtrController]';
module.exports = FileUploadCtrController;
