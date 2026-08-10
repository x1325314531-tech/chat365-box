'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const axios = require('axios');
const { app, dialog, BrowserWindow } = require('electron');
const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const request = require('../utils/request');
const { resolveMainWindow } = require('../lib/main-window');
const { calcPercent } = require('../service/file-transfer/progress');
const {
  NETWORK_FRIENDLY_MESSAGE,
  isNetworkTransferError,
  friendlyTransferErrorMessage,
} = require('../service/file-transfer/network-error');

const DOWNLOAD_TASK_TABLE = 'file_download_task';
const PROGRESS_CHANNEL = 'file-download-progress';
/** 签名有效期：30 天 */
const DEFAULT_EXPIRES = 60 * 60 * 24 * 30;
/** UI 进度推送间隔 */
const PROGRESS_PUSH_MS = 500;
/** 落库间隔（避免频繁写 SQLite 拖慢下载） */
const PROGRESS_PERSIST_MS = 5000;
/** 写盘缓冲 */
const WRITE_BUFFER_SIZE = 4 * 1024 * 1024;
/** 大文件启用多连接 Range 并行下载的阈值 */
const PARALLEL_MIN_SIZE = 16 * 1024 * 1024;
/** 并行连接数 */
const DOWNLOAD_CONCURRENCY = 4;

const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 8 });
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 8 });

/** @type {Map<string, { cancelled: boolean, paused: boolean, running: boolean, req: import('http').ClientRequest|null, stream: import('stream').Readable|null }>} */
const runtimeMap = new Map();
/** @type {Map<string, NodeJS.Timeout>} */
const networkRetryTimers = new Map();
const NETWORK_RETRY_DELAYS_MS = [3000, 6000, 12000, 20000, 30000];
/** @type {Map<string, number>} */
const networkRetryAttemptMap = new Map();

function now() {
  return Date.now();
}

function makeId(prefix = 'dl') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeText(value) {
  return String(value || '').trim();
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
    Log.warn('[fileDownloadCtr] push progress failed:', error?.message || error);
  }
}

function sanitizeFileName(fileName) {
  const name = String(fileName || '').trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
  return name && name !== '.' && name !== '..' ? name : 'download.bin';
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function resolveUniquePath(dirPath, fileName) {
  const parsed = path.parse(sanitizeFileName(fileName));
  const base = parsed.name || 'download';
  const ext = parsed.ext || '';
  let target = path.join(dirPath, `${base}${ext}`);
  let index = 1;
  while (fs.existsSync(target)) {
    target = path.join(dirPath, `${base} (${index})${ext}`);
    index += 1;
  }
  return target;
}

function getRuntime(taskId) {
  if (!runtimeMap.has(taskId)) {
    runtimeMap.set(taskId, { cancelled: false, paused: false, running: false, req: null, stream: null });
  }
  return runtimeMap.get(taskId);
}

function clearDownloadNetworkRetry(taskId) {
  const id = normalizeText(taskId);
  if (!id) return;
  const timer = networkRetryTimers.get(id);
  if (timer) {
    clearTimeout(timer);
    networkRetryTimers.delete(id);
  }
  networkRetryAttemptMap.delete(id);
}

function scheduleDownloadNetworkRetry(controller, taskId) {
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
    if (!['error', 'downloading', 'pending'].includes(String(task.status || ''))) return;
    if (String(task.status) === 'error' && !isNetworkTransferError(task.errorMessage)) return;
    const runtime = getRuntime(id);
    if (runtime.running || runtime.cancelled || runtime.paused) return;
    Log.info('[fileDownloadCtr] network auto-retry', id, `attempt=${attempt + 1}`);
    controller.resumeDownload({ taskId: id }).catch((error) => {
      Log.warn('[fileDownloadCtr] network auto-retry failed', error?.message || error);
      if (isNetworkTransferError(error?.message || error)) {
        scheduleDownloadNetworkRetry(controller, id);
      }
    });
  }, delay);
  networkRetryTimers.set(id, timer);
}

function stopActiveDownload(runtime) {
  if (runtime.stream) {
    try { runtime.stream.destroy(); } catch (_) {}
  }
  if (runtime.req) {
    try { runtime.req.destroy(); } catch (_) {}
  }
  runtime.stream = null;
  runtime.req = null;
}

function sleepSyncMs(ms) {
  const end = Date.now() + Math.max(0, Number(ms) || 0);
  while (Date.now() < end) {
    /* busy wait briefly for rename retry on Windows */
  }
}

function renameWithRetry(fromPath, toPath, retries = 12) {
  let lastError = null;
  for (let i = 0; i < retries; i += 1) {
    try {
      if (!fs.existsSync(fromPath)) {
        if (fs.existsSync(toPath)) return;
        throw new Error(`临时文件不存在：${fromPath}`);
      }
      if (fs.existsSync(toPath)) {
        try { fs.unlinkSync(toPath); } catch (_) {}
      }
      fs.renameSync(fromPath, toPath);
      return;
    } catch (error) {
      lastError = error;
      const code = String(error?.code || '').toUpperCase();
      if (!['EBUSY', 'EPERM', 'EACCES', 'UNKNOWN'].includes(code) && i > 2) break;
      sleepSyncMs(150 + i * 50);
    }
  }
  throw lastError || new Error('重命名下载文件失败');
}

function markDownloadCompleted(taskId, downloadedBytes, totalBytes) {
  const task = loadTask(taskId);
  if (!task) return null;
  clearDownloadNetworkRetry(taskId);
  updateTaskFields(taskId, {
    status: 'completed',
    downloadedBytes,
    fileSize: totalBytes || task.fileSize || downloadedBytes,
    completedAt: now(),
    errorMessage: '',
  });
  const latest = loadTask(taskId);
  pushProgress({
    taskId,
    recordId: latest?.recordId,
    status: 'completed',
    percent: 100,
    downloadedBytes: latest?.downloadedBytes || downloadedBytes,
    totalBytes: latest?.fileSize || totalBytes,
    savePath: latest?.savePath,
  });
  return latest;
}

function rowToTask(row) {
  if (!row) return null;
  const fileSize = Number(row.file_size) || 0;
  const downloadedBytes = Number(row.downloaded_bytes) || 0;
  return {
    taskId: row.task_id,
    recordId: row.record_id,
    fileName: row.file_name,
    fileSize,
    savePath: row.save_path,
    tempPath: row.temp_path,
    downloadedBytes,
    status: row.status,
    errorMessage: row.error_message || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    percent: row.status === 'completed'
      ? 100
      : calcPercent(downloadedBytes, fileSize),
  };
}

function saveTask(task) {
  getDb().replace(DOWNLOAD_TASK_TABLE, {
    task_id: task.taskId,
    record_id: task.recordId,
    file_name: task.fileName,
    file_size: task.fileSize || 0,
    save_path: task.savePath || '',
    temp_path: task.tempPath || '',
    downloaded_bytes: task.downloadedBytes || 0,
    status: task.status,
    error_message: task.errorMessage || '',
    created_at: task.createdAt || now(),
    updated_at: now(),
    completed_at: task.completedAt || null,
  });
}

function updateTaskFields(taskId, fields) {
  const data = { updated_at: now() };
  if (fields.fileSize !== undefined) data.file_size = fields.fileSize;
  if (fields.savePath !== undefined) data.save_path = fields.savePath;
  if (fields.tempPath !== undefined) data.temp_path = fields.tempPath;
  if (fields.downloadedBytes !== undefined) data.downloaded_bytes = fields.downloadedBytes;
  if (fields.status !== undefined) data.status = fields.status;
  if (fields.errorMessage !== undefined) data.error_message = fields.errorMessage;
  if (fields.completedAt !== undefined) data.completed_at = fields.completedAt;
  if (fields.fileName !== undefined) data.file_name = fields.fileName;
  getDb().update(DOWNLOAD_TASK_TABLE, data, { task_id: taskId });
}

function loadTask(taskId) {
  return rowToTask(getDb().selectOne(DOWNLOAD_TASK_TABLE, { task_id: taskId }));
}

/**
 * 下载地址接口约定：
 * { "code": 200, "data": "https://static.chat365.cc/proxy/...?token=...&expires=..." }
 * data 直接为 URL 字符串。
 */
function extractDownloadUrl(payload) {
  if (payload == null) return '';
  if (typeof payload === 'string') return normalizeText(payload);
  // 兼容偶发对象形态
  if (typeof payload === 'object') {
    return normalizeText(
      payload.data ||
      payload.downloadUrl ||
      payload.url ||
      payload.cdnUrl ||
      payload.signedUrl ||
      payload.fileUrl ||
      payload.link
    );
  }
  return '';
}

async function apiGetDownloadUrl(recordId, expires = DEFAULT_EXPIRES) {
  const res = await request.get(`/app/upload/download/${recordId}`, {
    params: { expires },
  });
  // request 拦截器已返回整包 { code, data }；data 为下载 URL 字符串
  if (!res || Number(res.code) !== 200) {
    throw new Error(res?.msg || res?.message || '获取下载地址失败');
  }
  const url = extractDownloadUrl(res.data);
  if (!url || !/^https?:\/\//i.test(url)) {
    throw new Error('未返回有效下载地址');
  }
  return { url, downloadUrl: url };
}

async function apiStatus(recordId) {
  const res = await request.get(`/app/upload/status/${recordId}`);
  return assertApiOk(res, '查询文件记录失败');
}

function resolveTotalBytes(response, existingBytes, fallbackSize = 0) {
  const status = response.status || 0;
  const contentLength = Number(response.headers['content-length']) || 0;
  if (status === 206) {
    const contentRange = String(response.headers['content-range'] || '');
    const match = /\/(\d+)\s*$/.exec(contentRange);
    if (match) return Number(match[1]) || fallbackSize;
    if (contentLength > 0) return existingBytes + contentLength;
  }
  if (contentLength > 0) return contentLength;
  return fallbackSize;
}

async function fetchDownloadStream(url, headers = {}) {
  return axios.get(url, {
    responseType: 'stream',
    headers: {
      Accept: '*/*',
      'Accept-Encoding': 'identity',
      ...headers,
    },
    timeout: 0,
    maxRedirects: 5,
    httpAgent,
    httpsAgent,
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
    decompress: false,
    validateStatus: (status) => status === 200 || status === 206 || status === 416,
  });
}

function buildDownloadRanges(fileSize, concurrency) {
  const parts = Math.max(1, Math.min(concurrency, DOWNLOAD_CONCURRENCY));
  const chunkSize = Math.ceil(fileSize / parts);
  const ranges = [];
  for (let i = 0; i < parts; i += 1) {
    const start = i * chunkSize;
    const end = Math.min(fileSize - 1, start + chunkSize - 1);
    if (start <= end) ranges.push({ start, end });
  }
  return ranges;
}

async function prepareSparseFile(filePath, size) {
  const handle = await fs.promises.open(filePath, 'w');
  try {
    await handle.truncate(Math.max(0, Number(size) || 0));
  } finally {
    await handle.close();
  }
}

async function pipeStreamToFile(readable, filePath, options = {}) {
  const {
    flags = 'w',
    start = undefined,
    existingBytes = 0,
    totalBytes = 0,
    onProgress,
    shouldStop,
  } = options;

  let downloadedBytes = existingBytes;
  let lastPushAt = 0;
  let lastPersistAt = 0;

  const writer = fs.createWriteStream(filePath, {
    flags,
    start,
    highWaterMark: WRITE_BUFFER_SIZE,
  });

  await new Promise((resolve, reject) => {
    const fail = (err) => {
      try { readable.destroy(); } catch (_) {}
      try { writer.destroy(); } catch (_) {}
      reject(err);
    };

    readable.on('data', (chunk) => {
      if (typeof shouldStop === 'function' && shouldStop()) {
        fail(new Error('DOWNLOAD_STOPPED'));
        return;
      }
      downloadedBytes += chunk.length;
      const ts = Date.now();
      if (typeof onProgress === 'function' && ts - lastPushAt >= PROGRESS_PUSH_MS) {
        lastPushAt = ts;
        const persist = ts - lastPersistAt >= PROGRESS_PERSIST_MS;
        if (persist) lastPersistAt = ts;
        onProgress({ downloadedBytes, totalBytes, persist });
      }
    });

    readable.on('error', fail);
    writer.on('error', fail);
    writer.on('finish', resolve);
    readable.pipe(writer);
  });

  if (typeof onProgress === 'function') {
    onProgress({ downloadedBytes, totalBytes, persist: true, final: true });
  }

  return { downloadedBytes, totalBytes };
}

async function downloadPartToFile(url, filePath, start, end, partIndex, sharedProgress, options = {}) {
  const response = await fetchDownloadStream(url, {
    Range: `bytes=${start}-${end}`,
  });
  if (response.status !== 206 && response.status !== 200) {
    throw new Error(`分片下载失败 HTTP ${response.status}`);
  }
  if (options.onStream) options.onStream(response);

  const partTotal = end - start + 1;
  let partDone = 0;
  let lastPushAt = 0;
  let bytesCompleteAt = 0;

  const writer = fs.createWriteStream(filePath, {
    flags: 'r+',
    start,
    highWaterMark: WRITE_BUFFER_SIZE,
  });

  await new Promise((resolve, reject) => {
    const readable = response.data;
    let settled = false;

    const cleanup = () => {
      try { clearInterval(hangTimer); } catch (_) {}
      try { readable.removeAllListeners('data'); } catch (_) {}
      try { readable.removeAllListeners('end'); } catch (_) {}
      try { readable.removeAllListeners('error'); } catch (_) {}
      try { writer.removeAllListeners('finish'); } catch (_) {}
      try { writer.removeAllListeners('error'); } catch (_) {}
    };

    const settleErr = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      try { readable.destroy(err); } catch (_) {}
      try { writer.destroy(err); } catch (_) {}
      reject(err);
    };

    const settleOk = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try { readable.destroy(); } catch (_) {}
      resolve();
    };

    const hangTimer = setInterval(() => {
      if (typeof options.shouldStop === 'function' && options.shouldStop()) {
        settleErr(new Error('DOWNLOAD_STOPPED'));
        return;
      }
      // 分片字节已齐但流未结束：强制收尾，避免还原一直卡在 100%
      if (bytesCompleteAt && Date.now() - bytesCompleteAt >= 2000) {
        sharedProgress.parts.set(partIndex, partTotal);
        try { writer.end(); } catch (_) {}
        // 再等短暂 flush，然后强制完成
        setTimeout(() => settleOk(), 300);
      }
    }, 400);

    readable.on('data', (chunk) => {
      if (typeof options.shouldStop === 'function' && options.shouldStop()) {
        settleErr(new Error('DOWNLOAD_STOPPED'));
        return;
      }
      partDone += chunk.length;
      sharedProgress.parts.set(partIndex, Math.min(partTotal, partDone));
      const ts = Date.now();
      if (typeof options.onProgress === 'function' && ts - lastPushAt >= PROGRESS_PUSH_MS) {
        lastPushAt = ts;
        options.onProgress(sharedProgress.getTotal());
      }
      if (partDone >= partTotal && !bytesCompleteAt) {
        bytesCompleteAt = Date.now();
        try { writer.end(); } catch (_) {}
      }
    });

    readable.on('error', (err) => settleErr(err));
    writer.on('error', (err) => settleErr(err));
    writer.on('finish', () => {
      sharedProgress.parts.set(partIndex, partTotal);
      settleOk();
    });
    readable.on('end', () => {
      sharedProgress.parts.set(partIndex, Math.min(partTotal, Math.max(partDone, partTotal)));
      if (!bytesCompleteAt) bytesCompleteAt = Date.now();
      try { writer.end(); } catch (_) {}
    });
    readable.pipe(writer, { end: false });
  });

  sharedProgress.parts.set(partIndex, partTotal);
  return partTotal;
}

async function downloadParallelToFile(url, tempPath, fileSize, options = {}) {
  await prepareSparseFile(tempPath, fileSize);
  const ranges = buildDownloadRanges(fileSize, DOWNLOAD_CONCURRENCY);
  const sharedProgress = {
    parts: new Map(),
    getTotal() {
      let total = 0;
      for (const value of this.parts.values()) total += value;
      return Math.min(fileSize, total);
    },
  };

  let lastPersistAt = 0;
  const onAggregateProgress = (downloadedBytes) => {
    const ts = Date.now();
    const persist = ts - lastPersistAt >= PROGRESS_PERSIST_MS;
    if (persist) lastPersistAt = ts;
    if (typeof options.onProgress === 'function') {
      options.onProgress({ downloadedBytes, totalBytes: fileSize, persist });
    }
  };

  await Promise.all(
    ranges.map(({ start, end }, index) =>
      downloadPartToFile(url, tempPath, start, end, index, sharedProgress, {
        shouldStop: options.shouldStop,
        onStream: options.onStream,
        onProgress: onAggregateProgress,
      })
    )
  );

  onAggregateProgress(fileSize);
  // 给 OS 一点时间释放并行写入句柄，避免后续 rename 卡死/失败
  await new Promise((resolve) => setTimeout(resolve, 500));
  return { downloadedBytes: fileSize, totalBytes: fileSize };
}

async function downloadSingleToFile(response, tempPath, options = {}) {
  if (response.status === 416) {
    return {
      downloadedBytes: options.existingBytes || 0,
      totalBytes: options.totalBytes || options.existingBytes || 0,
    };
  }
  return pipeStreamToFile(response.data, tempPath, options);
}

class FileDownloadCtrController extends Controller {
  constructor(ctx) {
    super(ctx);
  }

  /** 选择保存目录（可选，默认 downloads） */
  async chooseSaveDir(args = {}, event) {
    try {
      const parent = resolveParentWindow(event);
      const result = await dialog.showOpenDialog(parent || undefined, {
        title: '选择保存目录',
        properties: ['openDirectory', 'createDirectory'],
        defaultPath: args.defaultPath || app.getPath('downloads'),
      });
      if (result.canceled || !result.filePaths?.length) {
        return { status: true, cancelled: true, data: null };
      }
      return { status: true, cancelled: false, data: { dirPath: result.filePaths[0] } };
    } catch (error) {
      return { status: false, message: error?.message || String(error) };
    }
  }

  async startDownload(args = {}, event) {
    try {
      const recordId = Number(args.recordId);
      if (!Number.isFinite(recordId) || recordId <= 0) {
        return { status: false, message: 'recordId 无效' };
      }

      let fileName = normalizeText(args.fileName);
      let fileSize = Number(args.fileSize) || 0;
      if (!fileName || !fileSize) {
        try {
          const remote = await apiStatus(recordId);
          if (!fileName) fileName = normalizeText(remote?.fileName);
          if (!fileSize && remote?.fileSize) fileSize = Number(remote.fileSize) || 0;
        } catch (error) {
          Log.warn('[fileDownloadCtr] status before download failed', error?.message || error);
        }
      }
      if (!fileName) fileName = `file_${recordId}`;

      const saveDir = normalizeText(args.saveDir) || app.getPath('downloads');
      ensureDir(saveDir);
      const savePath = resolveUniquePath(saveDir, fileName);
      const tempPath = `${savePath}.part`;
      const taskId = makeId('dl');

      const task = {
        taskId,
        recordId,
        fileName: path.basename(savePath),
        fileSize,
        savePath,
        tempPath,
        downloadedBytes: 0,
        status: 'downloading',
        errorMessage: '',
        createdAt: now(),
        updatedAt: now(),
        completedAt: null,
      };
      saveTask(task);

      const runtime = getRuntime(taskId);
      runtime.disableParallel = args.disableParallel === true;

      setImmediate(() => {
        this._runDownloadTask(taskId).catch((err) => {
          Log.warn('[fileDownloadCtr] download background failed', err?.message || err);
        });
      });

      return { status: true, message: '已开始下载', data: loadTask(taskId) };
    } catch (error) {
      Log.warn('[fileDownloadCtr] startDownload failed', error?.message || error);
      return { status: false, message: error?.message || String(error) };
    }
  }

  async resumeDownload(args = {}) {
    try {
      const taskId = normalizeText(args.taskId);
      const task = loadTask(taskId);
      if (!task) return { status: false, message: '任务不存在' };
      if (task.status === 'completed' && task.savePath && fs.existsSync(task.savePath)) {
        return { status: true, message: '已下载完成', data: task };
      }

      const runtime = getRuntime(taskId);
      if (runtime.running) {
        return { status: true, message: '任务已在下载中', data: task };
      }

      runtime.cancelled = false;
      runtime.paused = false;
      clearDownloadNetworkRetry(taskId);

      let downloadedBytes = 0;
      if (task.tempPath && fs.existsSync(task.tempPath)) {
        downloadedBytes = fs.statSync(task.tempPath).size;
      }
      updateTaskFields(taskId, {
        status: 'downloading',
        downloadedBytes,
        errorMessage: '',
      });

      setImmediate(() => {
        this._runDownloadTask(taskId).catch((err) => {
          Log.warn('[fileDownloadCtr] resume background failed', err?.message || err);
        });
      });

      return { status: true, message: '已继续下载', data: loadTask(taskId) };
    } catch (error) {
      return { status: false, message: error?.message || String(error) };
    }
  }

  async pauseDownload(args = {}) {
    const taskId = normalizeText(args.taskId);
    const task = loadTask(taskId);
    if (!task) return { status: false, message: '任务不存在' };
    const runtime = getRuntime(taskId);
    runtime.paused = true;
    clearDownloadNetworkRetry(taskId);
    stopActiveDownload(runtime);
    updateTaskFields(taskId, { status: 'paused' });
    pushProgress({
      taskId,
      recordId: task.recordId,
      status: 'paused',
      percent: task.percent,
      downloadedBytes: task.downloadedBytes,
      totalBytes: task.fileSize,
    });
    return { status: true, message: '已暂停下载', data: loadTask(taskId) };
  }

  async abortDownload(args = {}) {
    const taskId = normalizeText(args.taskId);
    const task = loadTask(taskId);
    if (!task) return { status: false, message: '任务不存在' };
    const runtime = getRuntime(taskId);
    runtime.cancelled = true;
    runtime.paused = false;
    clearDownloadNetworkRetry(taskId);
    stopActiveDownload(runtime);
    updateTaskFields(taskId, { status: 'aborted' });
    try {
      if (task.tempPath && fs.existsSync(task.tempPath)) fs.unlinkSync(task.tempPath);
    } catch (_) {}
    pushProgress({
      taskId,
      recordId: task.recordId,
      status: 'aborted',
      percent: task.percent,
      downloadedBytes: task.downloadedBytes,
      totalBytes: task.fileSize,
    });
    return { status: true, message: '已取消下载', data: loadTask(taskId) };
  }

  async listTasks(args = {}) {
    try {
      let rows = getDb().select(DOWNLOAD_TASK_TABLE) || [];
      const status = normalizeText(args.status);
      if (status) rows = rows.filter((r) => String(r.status) === status);
      rows.sort((a, b) => Number(b.updated_at || 0) - Number(a.updated_at || 0));
      return { status: true, data: rows.map(rowToTask) };
    } catch (error) {
      return { status: false, message: error?.message || String(error), data: [] };
    }
  }

  /** 自动恢复未完成下载（启动 / 登录后可调用） */
  async autoResumePending() {
    try {
      // downloading：进程被杀时常见；pending/error：可重试
      // paused / aborted 视为用户主动停止，启动时不自动续传
      const rows = (getDb().select(DOWNLOAD_TASK_TABLE) || []).filter((r) => {
        const status = String(r.status || '');
        if (status === 'pending' || status === 'downloading') return true;
        if (status === 'error') return isNetworkTransferError(r.error_message);
        return false;
      });
      const resumed = [];
      const failed = [];
      for (const row of rows) {
        try {
          // 已完成且成品文件在，跳过
          if (
            String(row.status) === 'completed' &&
            row.save_path &&
            fs.existsSync(row.save_path)
          ) {
            continue;
          }
          const result = await this.resumeDownload({ taskId: row.task_id });
          if (result?.status) resumed.push(row.task_id);
          else failed.push({ taskId: row.task_id, message: result?.message || 'resume failed' });
        } catch (error) {
          failed.push({ taskId: row.task_id, message: error?.message || String(error) });
        }
      }
      if (resumed.length || failed.length) {
        Log.info('[fileDownloadCtr] autoResumePending', { resumed: resumed.length, failed: failed.length });
      }
      return { status: true, data: { resumed, failed } };
    } catch (error) {
      return { status: false, message: error?.message || String(error), data: { resumed: [], failed: [] } };
    }
  }

  async getDownloadUrl(args = {}) {
    try {
      const recordId = Number(args.recordId);
      if (!Number.isFinite(recordId) || recordId <= 0) {
        return { status: false, message: 'recordId 无效' };
      }
      const expires = Number(args.expires) > 0 ? Number(args.expires) : DEFAULT_EXPIRES;
      const data = await apiGetDownloadUrl(recordId, expires);
      return { status: true, data };
    } catch (error) {
      return { status: false, message: error?.message || String(error) };
    }
  }

  async openSaveFolder(args = {}) {
    try {
      const { shell } = require('electron');
      const filePath = normalizeText(args.filePath || args.savePath);
      if (!filePath || !fs.existsSync(filePath)) {
        return { status: false, message: '文件不存在' };
      }
      shell.showItemInFolder(filePath);
      return { status: true };
    } catch (error) {
      return { status: false, message: error?.message || String(error) };
    }
  }

  /**
   * 进度已满但任务仍停在 downloading（常见于并行分片写流未正常 finish）时强制收尾。
   */
  async forceFinalizeIfReady(args = {}) {
    try {
      const taskId = normalizeText(args.taskId);
      const task = loadTask(taskId);
      if (!task) return { status: false, message: '任务不存在' };
      if (task.status === 'completed' && task.savePath && fs.existsSync(task.savePath)) {
        return { status: true, data: task };
      }

      const total = Number(task.fileSize) || 0;
      const downloaded = Number(task.downloadedBytes) || 0;
      const tempPath = task.tempPath;
      if (!tempPath || !fs.existsSync(tempPath)) {
        return { status: false, message: '临时文件不存在' };
      }
      const tempSize = fs.statSync(tempPath).size;
      const readyByProgress = total > 0 && downloaded >= total;
      const readyBySize = total > 0 && tempSize >= total;
      if (!(readyByProgress || readyBySize) || tempSize <= 0) {
        return { status: false, message: '下载尚未完成' };
      }

      const runtime = getRuntime(taskId);
      stopActiveDownload(runtime);
      await new Promise((resolve) => setTimeout(resolve, 250));
      renameWithRetry(tempPath, task.savePath);
      const latest = markDownloadCompleted(taskId, Math.max(downloaded, tempSize, total), total || tempSize);
      return { status: true, data: latest };
    } catch (error) {
      Log.warn('[fileDownloadCtr] forceFinalizeIfReady failed', error?.message || error);
      return { status: false, message: error?.message || String(error) };
    }
  }

  async _runDownloadTask(taskId) {
    const runtime = getRuntime(taskId);
    if (runtime.running) return;
    runtime.running = true;
    runtime.cancelled = false;

    try {
      let task = loadTask(taskId);
      if (!task) throw new Error('任务不存在');

      const { url } = await apiGetDownloadUrl(task.recordId, DEFAULT_EXPIRES);
      ensureDir(path.dirname(task.tempPath || task.savePath));

      let existingBytes = 0;
      if (task.tempPath && fs.existsSync(task.tempPath)) {
        existingBytes = fs.statSync(task.tempPath).size;
      }

      let totalBytes = Number(task.fileSize) || 0;
      const canParallel = !runtime.disableParallel && existingBytes === 0 && totalBytes >= PARALLEL_MIN_SIZE;
      let result;

      const progressHandler = ({ downloadedBytes, totalBytes: progressTotal, persist }) => {
        if (persist) {
          updateTaskFields(taskId, { downloadedBytes });
        }
        pushProgress({
          taskId,
          recordId: task.recordId,
          status: 'downloading',
          percent: calcPercent(downloadedBytes, progressTotal || totalBytes, false),
          downloadedBytes,
          totalBytes: progressTotal || totalBytes,
        });
      };

      if (canParallel) {
        try {
          result = await downloadParallelToFile(url, task.tempPath, totalBytes, {
            shouldStop: () => runtime.cancelled || runtime.paused,
            onStream: (response) => {
              runtime.stream = response.data || null;
              runtime.req = response.request || null;
            },
            onProgress: progressHandler,
          });
        } catch (parallelError) {
          Log.warn('[fileDownloadCtr] parallel download failed, fallback to single stream', parallelError?.message || parallelError);
          try { fs.unlinkSync(task.tempPath); } catch (_) {}
          existingBytes = 0;
          result = null;
        }
      }

      if (!result) {
        const headers = {};
        if (existingBytes > 0) {
          headers.Range = `bytes=${existingBytes}-`;
        }

        const response = await fetchDownloadStream(url, headers);
        runtime.req = response.request || null;
        runtime.stream = response.data || null;

        if (response.status === 416) {
          if (task.tempPath && fs.existsSync(task.tempPath)) {
            fs.renameSync(task.tempPath, task.savePath);
          }
          updateTaskFields(taskId, {
            status: 'completed',
            downloadedBytes: task.fileSize || existingBytes,
            completedAt: now(),
            errorMessage: '',
          });
          pushProgress({
            taskId,
            recordId: task.recordId,
            status: 'completed',
            percent: 100,
            downloadedBytes: task.fileSize || existingBytes,
            totalBytes: task.fileSize || existingBytes,
            savePath: task.savePath,
          });
          return;
        }

        if (!(response.status === 200 || response.status === 206)) {
          throw new Error(`下载失败 HTTP ${response.status}`);
        }

        let append = response.status === 206 && existingBytes > 0;
        if (response.status === 200 && existingBytes > 0) {
          append = false;
          existingBytes = 0;
          try { fs.unlinkSync(task.tempPath); } catch (_) {}
        }

        totalBytes = resolveTotalBytes(response, existingBytes, task.fileSize);
        if (totalBytes > 0) {
          updateTaskFields(taskId, { fileSize: totalBytes });
          task = loadTask(taskId);
        }

        result = await downloadSingleToFile(response, task.tempPath, {
          append,
          flags: append ? 'a' : 'w',
          existingBytes,
          totalBytes,
          shouldStop: () => runtime.cancelled || runtime.paused,
          onProgress: progressHandler,
        });
      }

      if (runtime.cancelled) throw new Error('DOWNLOAD_ABORTED');
      if (runtime.paused) throw new Error('DOWNLOAD_PAUSED');

      // 可能已被 wait/还原流程强制收尾
      task = loadTask(taskId);
      if (task?.status === 'completed' && task.savePath && fs.existsSync(task.savePath)) {
        pushProgress({
          taskId,
          recordId: task.recordId,
          status: 'completed',
          percent: 100,
          downloadedBytes: task.downloadedBytes || task.fileSize || 0,
          totalBytes: task.fileSize || 0,
          savePath: task.savePath,
        });
        return;
      }

      const downloadedBytes = result.downloadedBytes;
      const finalTotal = result.totalBytes || totalBytes || downloadedBytes;
      if (finalTotal > 0 && downloadedBytes < finalTotal) {
        throw new Error(`下载不完整：${downloadedBytes}/${finalTotal}`);
      }

      stopActiveDownload(runtime);
      if (task.tempPath && fs.existsSync(task.tempPath)) {
        renameWithRetry(task.tempPath, task.savePath);
      } else if (!fs.existsSync(task.savePath)) {
        throw new Error('下载临时文件不存在');
      }
      markDownloadCompleted(taskId, downloadedBytes, finalTotal);
    } catch (error) {
      const msg = error?.message || String(error);
      const code = String(error?.code || '');
      // destroy/断流时 Node 常只给 "aborted"：先看是否用户暂停/取消
      const looksStreamAbort = /^aborted$/i.test(String(msg).trim()) || code === 'ECONNABORTED';
      if (msg === 'DOWNLOAD_ABORTED' || runtime.cancelled) {
        clearDownloadNetworkRetry(taskId);
        updateTaskFields(taskId, { status: 'aborted' });
      } else if (
        msg === 'DOWNLOAD_PAUSED'
        || runtime.paused
        || msg === 'DOWNLOAD_STOPPED'
        || (looksStreamAbort && runtime.paused)
      ) {
        clearDownloadNetworkRetry(taskId);
        const task = loadTask(taskId);
        let downloadedBytes = task?.downloadedBytes || 0;
        if (task?.tempPath && fs.existsSync(task.tempPath)) {
          downloadedBytes = fs.statSync(task.tempPath).size;
        }
        updateTaskFields(taskId, { status: 'paused', downloadedBytes });
        pushProgress({
          taskId,
          recordId: task?.recordId,
          status: 'paused',
          percent: calcPercent(downloadedBytes, task?.fileSize),
          downloadedBytes,
          totalBytes: task?.fileSize || 0,
        });
      } else if (isNetworkTransferError(msg) || looksStreamAbort) {
        const friendly = NETWORK_FRIENDLY_MESSAGE;
        Log.warn('[fileDownloadCtr] _runDownloadTask network error, will retry', msg);
        updateTaskFields(taskId, { status: 'error', errorMessage: friendly });
        const task = loadTask(taskId);
        pushProgress({
          taskId,
          recordId: task?.recordId,
          status: 'error',
          percent: task?.percent || 0,
          downloadedBytes: task?.downloadedBytes || 0,
          totalBytes: task?.fileSize || 0,
          errorMessage: friendly,
          networkRetry: true,
        });
        scheduleDownloadNetworkRetry(this, taskId);
      } else {
        clearDownloadNetworkRetry(taskId);
        Log.warn('[fileDownloadCtr] _runDownloadTask error', msg);
        const friendly = friendlyTransferErrorMessage(msg);
        updateTaskFields(taskId, { status: 'error', errorMessage: friendly });
        const task = loadTask(taskId);
        pushProgress({
          taskId,
          recordId: task?.recordId,
          status: 'error',
          percent: task?.percent || 0,
          downloadedBytes: task?.downloadedBytes || 0,
          totalBytes: task?.fileSize || 0,
          errorMessage: friendly,
        });
      }
    } finally {
      runtime.running = false;
      runtime.req = null;
      runtime.stream = null;
    }
  }
}

FileDownloadCtrController.toString = () => '[class FileDownloadCtrController]';
module.exports = FileDownloadCtrController;
