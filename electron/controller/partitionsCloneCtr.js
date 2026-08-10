'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, spawn } = require('child_process');
const { app, shell } = require('electron');
const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const FileUploadCtrController = require('./fileUploadCtr');
const FileDownloadCtrController = require('./fileDownloadCtr');
const { resolveMainWindow } = require('../lib/main-window');
const { destroyView } = require('../service/window-support/view-manager');
const {
  NETWORK_FRIENDLY_MESSAGE,
  isNetworkTransferError,
} = require('../service/file-transfer/network-error');

const LOCKED_ERROR_CODES = new Set(['EBUSY', 'EPERM', 'UNKNOWN']);
const ZIP_DIR_NAME = 'Partitions-ZIP';
const COOKIES_DIR_NAME = 'Partitions-Cookies';
const DOWNLOAD_DIR_NAME = 'Partitions-DOWNLOAD';
const MANIFEST_FILE_NAME = '.compress-manifest.json';
const CARD_CONFIG_FILE_NAME = 'card_config.json';
const UPLOAD_TASK_TABLE = 'file_upload_task';
const RESTORE_RECORD_TABLE = 'partition_restore_record';
const PIPELINE_JOB_TABLE = 'partition_pipeline_job';
const CLONE_RECORD_TYPE = 'BACKUP';
const CLONE_PROGRESS_CHANNEL = 'partitions-clone-progress';
/** 今天更新达到该体积才触发「大更新建议克隆」 */
const SUGGEST_TODAY_UPDATE_BYTES = 50 * 1024 * 1024;
/** 目录总大小低于该值（含 0）不给出克隆建议 */
const SUGGEST_MIN_TOTAL_BYTES = 5 * 1024 * 1024;
/** 云版本在该时间窗内视为近期备份（毫秒） */
const CLOUD_RECENT_MS = 2 * 24 * 60 * 60 * 1000;
/** cardId -> 正在还原 */
const activeRestoreMap = new Map();
/** @type {Map<string, boolean>} */
const activeCloneMap = new Map();
/** 同时进行的克隆任务上限（备份+上传算一个任务） */
const MAX_CLONE_CONCURRENCY = 2;
let cloneSlotsInUse = 0;
/** @type {Array<() => void>} */
const cloneSlotWaiters = [];

function acquireCloneSlot() {
  return new Promise((resolve) => {
    if (cloneSlotsInUse < MAX_CLONE_CONCURRENCY) {
      cloneSlotsInUse += 1;
      resolve();
      return;
    }
    cloneSlotWaiters.push(resolve);
  });
}

function releaseCloneSlot() {
  const next = cloneSlotWaiters.shift();
  if (next) {
    next();
    return;
  }
  cloneSlotsInUse = Math.max(0, cloneSlotsInUse - 1);
}

function pushCloneProgress(payload) {
  const win = resolveMainWindow();
  if (!win || win.isDestroyed() || !win.webContents) return;
  try {
    win.webContents.send(CLONE_PROGRESS_CHANNEL, payload);
  } catch (error) {
    Log.warn('[partitionsCloneCtr] pushCloneProgress failed:', error?.message || error);
  }
}

function normalizeText(value) {
  return String(value || '').trim();
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function toPowerShellLiteral(value) {
  return `'${String(value || '').replace(/'/g, "''")}'`;
}

function runPowerShell(command, errorMessage, options = {}) {
  const { timeout = 120000 } = options;
  const result = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      command,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout,
    }
  );

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    const stderr = (result.stderr || '').trim();
    const stdout = (result.stdout || '').trim();
    throw new Error(`${errorMessage}${stderr || stdout ? `：${stderr || stdout}` : ''}`);
  }
}

/** 异步执行 PowerShell，避免 spawnSync 卡住 Electron 主进程导致界面不响应 */
function runPowerShellAsync(command, errorMessage, options = {}) {
  const { timeout = 120000 } = options;
  return new Promise((resolve, reject) => {
    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        command,
      ],
      {
        windowsHide: true,
      }
    );

    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      try { child.kill(); } catch (_) {}
      if (settled) return;
      settled = true;
      reject(new Error(`${errorMessage}：超时`));
    }, timeout);

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk || '');
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk || '');
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        const detail = (stderr || stdout).trim();
        reject(new Error(`${errorMessage}${detail ? `：${detail}` : ''}`));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

async function compressDirectoryToZip(sourceDir, zipPath) {
  const command = [
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    `$sourceDir = ${toPowerShellLiteral(sourceDir)}`,
    `$zipPath = ${toPowerShellLiteral(zipPath)}`,
    'if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }',
    '[System.IO.Compression.ZipFile]::CreateFromDirectory($sourceDir, $zipPath, [System.IO.Compression.CompressionLevel]::Fastest, $true)',
    'if (-not (Test-Path -LiteralPath $zipPath)) { throw \'zip file not created\' }',
    '$zipItem = Get-Item -LiteralPath $zipPath',
    'if ($zipItem.Length -le 0) { throw \'zip file is empty\' }',
  ].join('; ');
  // 必须异步：spawnSync 会卡死 Electron 主进程，界面表现为“克隆卡住”
  await runPowerShellAsync(command, '分区压缩失败', { timeout: 30 * 60 * 1000 });
}

function getUserDataPath() {
  return app.getPath('userData');
}

function getPartitionsRoot() {
  return path.join(getUserDataPath(), 'Partitions');
}

function getZipRoot() {
  return path.join(getUserDataPath(), ZIP_DIR_NAME);
}

function getCookiesRoot() {
  return path.join(getUserDataPath(), COOKIES_DIR_NAME);
}

function getDownloadRoot() {
  return path.join(getUserDataPath(), DOWNLOAD_DIR_NAME);
}

function resolveTargetPartitionDir(cardId) {
  return resolveExistingPartitionDir(cardId) || getPartitionDirCandidates(cardId)[0];
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** ZIP 本地文件头 / 空归档 / EOCD 签名 */
const ZIP_LOCAL_FILE_HEADER = 0x04034b50;
const ZIP_EOCD_SIGNATURE = 0x06054b50;
const ZIP_SPANNING_SIGNATURE = 0x08074b50;

/**
 * 快速校验：文件头 + 末尾中央目录结束标记（EOCD）
 */
function hasValidZipSignatures(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return false;
  let st;
  try {
    st = fs.statSync(filePath);
  } catch (_) {
    return false;
  }
  if (!st.isFile() || st.size < 22) return false;

  const fd = fs.openSync(filePath, 'r');
  try {
    const head = Buffer.alloc(4);
    if (fs.readSync(fd, head, 0, 4, 0) < 4) return false;
    const headSig = head.readUInt32LE(0);
    if (![ZIP_LOCAL_FILE_HEADER, ZIP_EOCD_SIGNATURE, ZIP_SPANNING_SIGNATURE].includes(headSig)) {
      return false;
    }

    const maxScan = Math.min(st.size, 0xffff + 22);
    const tail = Buffer.alloc(maxScan);
    fs.readSync(fd, tail, 0, maxScan, st.size - maxScan);
    for (let i = tail.length - 22; i >= 0; i -= 1) {
      if (
        tail[i] === 0x50
        && tail[i + 1] === 0x4b
        && tail[i + 2] === 0x05
        && tail[i + 3] === 0x06
      ) {
        return true;
      }
    }
    return false;
  } catch (_) {
    return false;
  } finally {
    try { fs.closeSync(fd); } catch (_) {}
  }
}

/**
 * 用 .NET ZipFile 打开校验（比仅看签名更可靠）
 */
async function canOpenZipWithDotNet(filePath) {
  const command = [
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    `$zipPath = ${toPowerShellLiteral(filePath)}`,
    '$zip = $null',
    'try {',
    '  $zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)',
    '  if ($null -eq $zip) { throw \'open returned null\' }',
    '  $null = $zip.Entries.Count',
    '} finally {',
    '  if ($null -ne $zip) { $zip.Dispose() }',
    '}',
  ].join('; ');
  try {
    await runPowerShellAsync(command, '打开 ZIP 失败', { timeout: 120000 });
    return true;
  } catch (error) {
    Log.warn('[partitionsCloneCtr] zip open check failed:', filePath, error?.message || error);
    return false;
  }
}

/**
 * 校验还原包是否为可读 ZIP；失败则删除坏文件并抛出友好错误。
 */
async function assertRestoreZipUsable(zipPath) {
  const INVALID_MSG = '文件已下载，但文件异常，请重新还原。';
  if (!zipPath || !fs.existsSync(zipPath)) {
    throw new Error(INVALID_MSG);
  }
  let size = 0;
  try {
    size = fs.statSync(zipPath).size || 0;
  } catch (_) {
    removePathSafe(zipPath);
    throw new Error(INVALID_MSG);
  }
  if (size < 22) {
    removePathSafe(zipPath);
    throw new Error(INVALID_MSG);
  }
  if (!hasValidZipSignatures(zipPath) || !(await canOpenZipWithDotNet(zipPath))) {
    removePathSafe(zipPath);
    throw new Error(INVALID_MSG);
  }
}

async function extractZipToDirectory(zipPath, targetDir) {
  ensureDir(targetDir);
  const command = `Expand-Archive -LiteralPath ${toPowerShellLiteral(zipPath)} -DestinationPath ${toPowerShellLiteral(targetDir)} -Force`;
  try {
    await runPowerShellAsync(command, '解压还原包失败', { timeout: 30 * 60 * 1000 });
  } catch (error) {
    const msg = String(error?.message || '');
    if (/zip|archiv|压缩|损坏|invalid|corrupt|cannot|无法/i.test(msg) || !hasValidZipSignatures(zipPath)) {
      removePathSafe(zipPath);
      throw new Error('文件已下载，但文件异常，请重新还原。');
    }
    throw error;
  }
}

function findExtractedPartitionRoot(extractRoot, cardId) {
  if (!extractRoot || !fs.existsSync(extractRoot)) return '';
  const safeCardId = normalizeText(cardId);
  const direct = path.join(extractRoot, safeCardId);
  if (fs.existsSync(direct) && fs.statSync(direct).isDirectory()) return direct;

  const looksLikePartition = (dirPath) => {
    if (!dirPath || !fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) return false;
    return (
      fs.existsSync(path.join(dirPath, MANIFEST_FILE_NAME))
      || fs.existsSync(path.join(dirPath, 'Network'))
      || fs.existsSync(path.join(dirPath, 'Local Storage'))
      || fs.existsSync(path.join(dirPath, 'IndexedDB'))
    );
  };

  if (looksLikePartition(extractRoot)) return extractRoot;

  let children = [];
  try {
    children = fs.readdirSync(extractRoot);
  } catch (_) {
    return '';
  }
  for (const child of children) {
    const childPath = path.join(extractRoot, child);
    if (looksLikePartition(childPath)) return childPath;
  }
  if (children.length === 1) {
    const only = path.join(extractRoot, children[0]);
    if (fs.existsSync(only) && fs.statSync(only).isDirectory()) return only;
  }
  return '';
}

/**
 * 将解压内容覆盖到目标分区：遇不能覆盖的文件自动跳过，不中断、不抛错到主流程。
 * 异步复制并周期性让出事件循环，避免主进程卡死导致界面“不响应”。
 * @returns {Promise<{ copied: number, skipped: string[] }>}
 */
async function overwritePartitionFromDir(sourceDir, targetDir, options = {}) {
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const yieldEvery = Math.max(5, Number(options.yieldEvery) || 25);
  const skipped = [];
  let copied = 0;
  let processed = 0;
  if (!sourceDir || !fs.existsSync(sourceDir)) {
    throw new Error('解压后的分区目录无效');
  }
  await fs.promises.mkdir(targetDir, { recursive: true });

  const markSkipped = (src, error) => {
    const rel = path.relative(sourceDir, src).replace(/\\/g, '/');
    skipped.push(rel);
    Log.warn('[partitionsCloneCtr] skip unwritable file:', rel, error?.code || '', error?.message || error);
  };

  const walk = async (srcBase, destBase) => {
    let entries = [];
    try {
      entries = await fs.promises.readdir(srcBase, { withFileTypes: true });
    } catch (error) {
      markSkipped(srcBase, error);
      return;
    }
    for (const entry of entries) {
      // 清单文件不必覆盖进运行分区
      if (entry.name === MANIFEST_FILE_NAME) continue;
      const src = path.join(srcBase, entry.name);
      const dest = path.join(destBase, entry.name);
      if (entry.isDirectory()) {
        try {
          await fs.promises.mkdir(dest, { recursive: true });
          await walk(src, dest);
        } catch (error) {
          // 目录无法创建/进入：跳过该分支，继续其余文件
          markSkipped(src, error);
        }
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        await fs.promises.mkdir(path.dirname(dest), { recursive: true });
        await fs.promises.copyFile(src, dest);
        copied += 1;
      } catch (error) {
        // 不能覆盖则自动跳过，不影响整次还原与主进程
        markSkipped(src, error);
      }
      processed += 1;
      if (processed % yieldEvery === 0) {
        if (onProgress) {
          try {
            onProgress({ copied, skipped: skipped.length, processed });
          } catch (_) {}
        }
        // 让出事件循环，保持窗口可响应
        await sleepMs(0);
      }
    }
  };

  await walk(sourceDir, targetDir);
  return { copied, skipped };
}

async function sleepCardSession(cardId) {
  const id = normalizeText(cardId);
  if (!id) return;
  try {
    destroyView(id, { app, Log });
  } catch (error) {
    Log.warn('[partitionsCloneCtr] destroyView failed:', id, error?.message || error);
  }
  try {
    await app.sdb.update('cards', {
      active_status: 'false',
      online_status: 'false',
      show_badge: 'false',
      unread_count: 0,
    }, { card_id: id });
  } catch (error) {
    Log.warn('[partitionsCloneCtr] sleepCardSession update failed:', id, error?.message || error);
  }
}

function formatAccountIdForCards(value) {
  const text = normalizeText(value);
  if (!text) return '';
  const num = Number(text);
  if (Number.isFinite(num)) return num.toFixed(1);
  return text;
}

/** 比较两个 account_id（兼容 35 / 35.0） */
function isSameAccountId(a, b) {
  const left = formatAccountIdForCards(a);
  const right = formatAccountIdForCards(b);
  return !!left && !!right && left === right;
}

function resolveCurrentAccountId() {
  const user = app.userInfo || {};
  const fromUser = normalizeText(
    user.accountId || user.account_id || user.id || user.userId || user.user_id
  );
  if (fromUser) return formatAccountIdForCards(fromUser);

  try {
    const { getConfigJsonStorage } = require('../lib/config-json-storage');
    const stored = getConfigJsonStorage().getItem('userInfo') || {};
    const fromStore = normalizeText(
      stored.accountId || stored.account_id || stored.id || stored.userId || stored.user_id
    );
    if (fromStore) {
      app.userInfo = stored;
      return formatAccountIdForCards(fromStore);
    }
  } catch (_) {}

  return '';
}

function readRestoreManifestMeta(sourceDir) {
  try {
    const manifestPath = path.join(sourceDir, MANIFEST_FILE_NAME);
    if (!fs.existsSync(manifestPath)) return {};
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const json = JSON.parse(raw);
    return {
      cardId: normalizeText(json?.cardId),
      platform: normalizeText(json?.platform),
      cardName: normalizeText(json?.cardName),
    };
  } catch (error) {
    Log.warn('[partitionsCloneCtr] readRestoreManifestMeta failed:', error?.message || error);
    return {};
  }
}

/**
 * 克隆前：把 card_config 写入会话分区根目录 card_config.json，再参与备份打包
 */
async function writeCardConfigJsonToPartition(cardId, partitionDir) {
  const id = normalizeText(cardId);
  if (!id || !partitionDir) {
    return { written: false, reason: 'invalid_args' };
  }
  ensureDir(partitionDir);
  let row = null;
  try {
    row = await app.sdb.selectOne('card_config', { card_id: id });
  } catch (error) {
    Log.warn('[partitionsCloneCtr] select card_config failed:', id, error?.message || error);
  }
  const payload = {
    exportedAt: new Date().toISOString(),
    cardId: id,
    cardConfig: row || null,
  };
  const filePath = path.join(partitionDir, CARD_CONFIG_FILE_NAME);
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
  Log.info('[partitionsCloneCtr] wrote card_config.json:', filePath, 'hasConfig=', !!row);
  return { written: true, hasConfig: !!row, filePath };
}

function pickCardConfigColumns(rawConfig, cardId) {
  const source = rawConfig && typeof rawConfig === 'object' ? rawConfig : {};
  let existingColumns = {};
  try {
    existingColumns = app.sdb.getExistingColumns('card_config') || {};
  } catch (_) {
    existingColumns = {};
  }
  const data = {};
  for (const key of Object.keys(source)) {
    if (key === 'card_id') continue;
    if (Object.keys(existingColumns).length > 0 && !(key in existingColumns)) continue;
    data[key] = source[key];
  }
  data.card_id = normalizeText(cardId);
  return data;
}

/**
 * 还原成功后：读取分区内 card_config.json，插入或更新 card_config 表
 */
async function upsertCardConfigFromBackupJson(cardId, dirPath) {
  const id = normalizeText(cardId);
  if (!id || !dirPath) {
    return { updated: false, reason: 'invalid_args' };
  }
  const filePath = path.join(dirPath, CARD_CONFIG_FILE_NAME);
  if (!fs.existsSync(filePath)) {
    return { updated: false, reason: 'no_file' };
  }
  let json = null;
  try {
    json = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    Log.warn('[partitionsCloneCtr] parse card_config.json failed:', filePath, error?.message || error);
    return { updated: false, reason: 'parse_error' };
  }
  const rawConfig = json?.cardConfig != null ? json.cardConfig : json;
  if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
    return { updated: false, reason: 'empty_config' };
  }
  const data = pickCardConfigColumns(rawConfig, id);
  if (!data.card_id) {
    return { updated: false, reason: 'empty_card_id' };
  }
  try {
    const exists = await app.sdb.selectOne('card_config', { card_id: id });
    if (exists) {
      await app.sdb.update('card_config', data, { card_id: id });
      Log.info('[partitionsCloneCtr] updated card_config from json:', id);
      return { updated: true, action: 'update' };
    }
    await app.sdb.insert('card_config', data);
    Log.info('[partitionsCloneCtr] inserted card_config from json:', id);
    return { updated: true, action: 'insert' };
  } catch (error) {
    Log.error('[partitionsCloneCtr] upsert card_config from json failed:', id, error);
    throw error;
  }
}

/**
 * 云端有、本地 cards 没有时：还原成功后插入本地会话（及默认 card_config）
 */
async function ensureLocalCardAfterRestore({
  cardId,
  platform,
  cardName,
  accountId,
  sourceDir,
}) {
  const id = normalizeText(cardId);
  if (!id) return { inserted: false, reason: 'empty_cardId' };

  const existing = await app.sdb.selectOne('cards', { card_id: id });
  if (existing) {
    return { inserted: false, reason: 'already_exists', card: existing };
  }

  const manifest = readRestoreManifestMeta(sourceDir);
  const resolvedPlatform = normalizeText(platform || manifest.platform);
  const resolvedName = normalizeText(cardName || manifest.cardName) || id;
  const resolvedAccountId = formatAccountIdForCards(
    normalizeText(accountId) || resolveCurrentAccountId()
  );

  const { getPlatformUrl, DEFAULT_PLATFORMS } = require('../service/window-support/platforms');
  const platformUrl = getPlatformUrl(app.platforms || DEFAULT_PLATFORMS, resolvedPlatform) || '';

  let maxSortOrder = 0;
  try {
    const where = {};
    if (resolvedPlatform) where.platform = resolvedPlatform;
    if (resolvedAccountId) where.account_id = resolvedAccountId;
    const siblings = (await app.sdb.select('cards', where)) || [];
    for (const row of siblings) {
      const n = Number(row.sort_order) || 0;
      if (n > maxSortOrder) maxSortOrder = n;
    }
  } catch (_) {}

  await app.sdb.insert('cards', {
    card_id: id,
    platform: resolvedPlatform || '',
    platform_url: platformUrl,
    active_status: 'false',
    online_status: 'false',
    show_badge: 'false',
    card_name: resolvedName,
    session_id: '',
    account_id: resolvedAccountId || '',
    unread_count: 0,
    sort_order: maxSortOrder + 1,
  });

  try {
    const configExists = await app.sdb.selectOne('card_config', { card_id: id });
    if (!configExists) {
      await app.sdb.insert('card_config', {
        card_id: id,
        user_agent: '',
        browser: 'Chrome随机版本',
        os: 'Windows',
      });
    }
  } catch (error) {
    Log.warn('[partitionsCloneCtr] insert card_config failed:', error?.message || error);
  }

  Log.info('[partitionsCloneCtr] inserted local card after restore:', {
    cardId: id,
    platform: resolvedPlatform,
    cardName: resolvedName,
    accountId: resolvedAccountId,
  });

  return {
    inserted: true,
    cardId: id,
    platform: resolvedPlatform,
    cardName: resolvedName,
    accountId: resolvedAccountId,
  };
}

async function waitForUploadTask(uploadCtr, taskId, onProgress) {
  const startedAt = Date.now();
  const timeoutMs = 2 * 60 * 60 * 1000;
  while (Date.now() - startedAt < timeoutMs) {
    const res = await uploadCtr.listTasks({});
    const list = Array.isArray(res?.data) ? res.data : [];
    const task = list.find((item) => normalizeText(item?.taskId) === normalizeText(taskId));
    // 取消克隆会删掉本地任务：视为正常取消，勿报「上传任务不存在」
    if (!task) throw new Error('上传已取消');
    if (typeof onProgress === 'function') onProgress(task);
    const status = normalizeText(task.status);
    if (status === 'completed') return task;
    if (status === 'aborted') throw new Error('上传已取消');
    // 网络异常：后台会自动重试，继续等待，避免克隆流水线报错弹窗
    if (status === 'error') {
      if (isNetworkTransferError(task.errorMessage)) {
        await sleepMs(1500);
        continue;
      }
      throw new Error(task.errorMessage || '上传失败');
    }
    // paused：批量/排队场景下继续等待用户恢复，不立刻失败
    await sleepMs(1000);
  }
  throw new Error('上传超时');
}

async function waitForDownloadTask(downloadCtr, taskId, onProgress) {
  const startedAt = Date.now();
  const timeoutMs = 2 * 60 * 60 * 1000;
  let readyStreak = 0;
  while (Date.now() - startedAt < timeoutMs) {
    const res = await downloadCtr.listTasks({});
    const list = Array.isArray(res?.data) ? res.data : [];
    const task = list.find((item) => normalizeText(item?.taskId) === normalizeText(taskId));
    if (!task) throw new Error('下载任务不存在');
    if (typeof onProgress === 'function') onProgress(task);
    const status = normalizeText(task.status);
    if (status === 'completed') return task;
    if (status === 'aborted') throw new Error('下载已取消');
    if (status === 'paused') throw new Error('下载已暂停');
    if (status === 'error') {
      if (isNetworkTransferError(task.errorMessage)) {
        await sleepMs(1500);
        continue;
      }
      throw new Error(task.errorMessage || '下载失败');
    }

    // 进度/体积已满但仍 downloading：强制收尾（解决 .part 卡住）
    const total = Number(task.fileSize) || 0;
    const downloaded = Number(task.downloadedBytes) || 0;
    let tempSize = 0;
    try {
      if (task.tempPath && fs.existsSync(task.tempPath)) {
        tempSize = fs.statSync(task.tempPath).size;
      }
    } catch (_) {}
    const looksComplete = total > 0 && (downloaded >= total || tempSize >= total) && tempSize > 0;
    if (status === 'downloading' && looksComplete) {
      readyStreak += 1;
      if (readyStreak >= 4) {
        const finalized = await downloadCtr.forceFinalizeIfReady({ taskId });
        if (finalized?.status && finalized?.data) {
          if (typeof onProgress === 'function') onProgress(finalized.data);
          return finalized.data;
        }
        readyStreak = 0;
      }
    } else {
      readyStreak = 0;
    }

    await sleepMs(400);
  }
  throw new Error('下载超时');
}

function getPartitionDirCandidates(cardId) {
  const safeCardId = normalizeText(cardId);
  const root = getPartitionsRoot();
  return [
    path.join(root, safeCardId),
    path.join(root, encodeURIComponent(`persist:${safeCardId}`)),
    path.join(root, `persist_${safeCardId}`),
  ];
}

function resolveExistingPartitionDir(cardId) {
  return getPartitionDirCandidates(cardId).find((candidate) => fs.existsSync(candidate)) || '';
}

function isLockedError(error) {
  const code = String(error?.code || '').toUpperCase();
  return LOCKED_ERROR_CODES.has(code);
}

function listFilesRecursively(dirPath) {
  const result = [];
  if (!dirPath || !fs.existsSync(dirPath)) return result;
  const walk = (base) => {
    const entries = fs.readdirSync(base, { withFileTypes: true });
    for (const entry of entries) {
      const abs = path.join(base, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
      } else if (entry.isFile()) {
        result.push(abs);
      }
    }
  };
  walk(dirPath);
  return result;
}

function getFileStatsSafe(filePath) {
  try {
    return fs.statSync(filePath);
  } catch (error) {
    return null;
  }
}

function sameDay(dateA, dateB) {
  return (
    dateA.getFullYear() === dateB.getFullYear()
    && dateA.getMonth() === dateB.getMonth()
    && dateA.getDate() === dateB.getDate()
  );
}

function calcPartitionUsage(partitionDir) {
  const usage = {
    totalBytes: 0,
    todayBytes: 0,
    fileCount: 0,
  };
  if (!partitionDir || !fs.existsSync(partitionDir)) {
    return usage;
  }
  const today = new Date();
  const files = listFilesRecursively(partitionDir);
  for (const filePath of files) {
    const stat = getFileStatsSafe(filePath);
    if (!stat || !stat.isFile()) continue;
    usage.fileCount += 1;
    usage.totalBytes += stat.size || 0;
    if (sameDay(stat.mtime, today)) {
      usage.todayBytes += stat.size || 0;
    }
  }
  return usage;
}

function createCookieFallback(cardId, partitionDir) {
  ensureDir(getCookiesRoot());
  const snapshotDir = path.join(getCookiesRoot(), normalizeText(cardId));
  ensureDir(snapshotDir);
  const sourceCookies = path.join(partitionDir, 'Network', 'Cookies');
  const snapshotCookies = path.join(snapshotDir, 'Cookies');

  const detail = {
    source: sourceCookies,
    backup: snapshotCookies,
    copied: false,
    message: '',
  };

  if (!fs.existsSync(sourceCookies)) {
    detail.message = '源 Cookies 文件不存在';
    return detail;
  }

  try {
    fs.copyFileSync(sourceCookies, snapshotCookies);
    detail.copied = true;
    detail.message = 'Cookies 备份成功';
    return detail;
  } catch (error) {
    detail.message = error?.message || 'Cookies 备份失败';
    Log.warn('[partitionsCloneCtr] copy cookies fallback failed:', sourceCookies, detail.message);
    return detail;
  }
}

async function copyPartitionForCompression(partitionDir, tempPartitionDir, fallbackCookiesPath, options = {}) {
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const yieldEvery = Math.max(5, Number(options.yieldEvery) || 25);
  const manifest = {
    replacedWithFallback: [],
    skippedLockedFiles: [],
    skippedErrors: [],
    compressedFiles: 0,
    totalBytes: 0,
  };

  let processed = 0;
  let lastProgressAt = 0;

  const maybeYieldAndReport = async () => {
    processed += 1;
    if (processed % yieldEvery === 0) {
      await sleepMs(0);
    }
    const now = Date.now();
    if (onProgress && (now - lastProgressAt >= 800 || processed % 100 === 0)) {
      lastProgressAt = now;
      onProgress({
        processed,
        copiedFiles: manifest.compressedFiles,
        skippedLocked: manifest.skippedLockedFiles.length,
      });
    }
  };

  const copyEntry = async (sourcePath) => {
    const relativePath = path.relative(partitionDir, sourcePath);
    const targetPath = path.join(tempPartitionDir, relativePath);
    let stat;
    try {
      stat = fs.statSync(sourcePath);
    } catch (error) {
      manifest.skippedErrors.push({
        file: relativePath,
        reason: error?.message || 'stat failed',
      });
      await maybeYieldAndReport();
      return;
    }

    if (stat.isDirectory()) {
      ensureDir(targetPath);
      let children = [];
      try {
        children = fs.readdirSync(sourcePath);
      } catch (error) {
        manifest.skippedErrors.push({
          file: relativePath,
          reason: error?.message || 'readdir failed',
        });
        await maybeYieldAndReport();
        return;
      }
      for (const child of children) {
        await copyEntry(path.join(sourcePath, child));
      }
      return;
    }

    ensureDir(path.dirname(targetPath));
    try {
      fs.copyFileSync(sourcePath, targetPath);
      manifest.compressedFiles += 1;
      manifest.totalBytes += Number(stat.size) || 0;
    } catch (error) {
      if (!isLockedError(error)) {
        manifest.skippedErrors.push({
          file: relativePath,
          reason: error?.message || 'copy failed',
        });
        await maybeYieldAndReport();
        return;
      }

      const normalizedRelative = relativePath.replace(/\\/g, '/');
      const isCookiesFile = normalizedRelative.endsWith('Network/Cookies');
      if (isCookiesFile && fallbackCookiesPath && fs.existsSync(fallbackCookiesPath)) {
        try {
          fs.copyFileSync(fallbackCookiesPath, targetPath);
          manifest.compressedFiles += 1;
          try {
            manifest.totalBytes += Number(fs.statSync(fallbackCookiesPath).size) || 0;
          } catch (_) {}
          manifest.replacedWithFallback.push({
            file: relativePath,
            fallback: fallbackCookiesPath,
          });
          await maybeYieldAndReport();
          return;
        } catch (fallbackError) {
          manifest.skippedLockedFiles.push({
            file: relativePath,
            reason: fallbackError?.message || 'fallback copy failed',
          });
          await maybeYieldAndReport();
          return;
        }
      }

      manifest.skippedLockedFiles.push({
        file: relativePath,
        reason: error?.message || 'file locked',
      });
    }
    await maybeYieldAndReport();
  };

  await copyEntry(partitionDir);
  if (onProgress) {
    onProgress({
      processed,
      copiedFiles: manifest.compressedFiles,
      skippedLocked: manifest.skippedLockedFiles.length,
      done: true,
    });
  }
  return manifest;
}

function removePathSafe(targetPath) {
  if (!targetPath) return false;
  try {
    if (!fs.existsSync(targetPath)) return true;
    fs.rmSync(targetPath, { recursive: true, force: true });
    return !fs.existsSync(targetPath);
  } catch (error) {
    Log.warn('[partitionsCloneCtr] removePathSafe failed:', targetPath, error?.message || error);
    return false;
  }
}

/** 还原结束后清理 Partitions-DOWNLOAD 中的 zip / .part / temp */
async function cleanupRestoreDownloadFiles(downloadTask, zipPath) {
  const candidates = new Set();
  const add = (p) => {
    const t = normalizeText(p);
    if (t) candidates.add(t);
  };
  add(zipPath);
  add(downloadTask?.savePath);
  add(downloadTask?.tempPath);
  const savePath = normalizeText(downloadTask?.savePath || zipPath);
  if (savePath) {
    add(`${savePath}.part`);
    if (!savePath.toLowerCase().endsWith('.part')) {
      add(`${savePath}.part`);
    }
  }

  const paths = Array.from(candidates);
  if (!paths.length) return;

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    let remain = 0;
    for (const p of paths) {
      if (!removePathSafe(p)) remain += 1;
      else if (fs.existsSync(p)) remain += 1;
    }
    if (remain === 0) {
      Log.info('[partitionsCloneCtr] restore download cleaned:', paths.join(' | '));
      return;
    }
    await sleepMs(400 * attempt);
  }
  Log.warn('[partitionsCloneCtr] restore download cleanup incomplete:', paths.filter((p) => fs.existsSync(p)));
}

function parseSkippedFilesJson(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((item) => normalizeText(item)).filter(Boolean);
  }
  try {
    const parsed = JSON.parse(String(raw));
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => normalizeText(item)).filter(Boolean);
  } catch {
    return [];
  }
}

function loadRestoreRecordMap() {
  const map = new Map();
  try {
    const rows = app.sdb.select(RESTORE_RECORD_TABLE) || [];
    for (const row of rows) {
      const cardId = normalizeText(row.card_id);
      if (!cardId) continue;
      const skippedFiles = parseSkippedFilesJson(row.skipped_files);
      map.set(cardId, {
        status: normalizeText(row.status) || 'success',
        cloudVersion: row.cloud_version || '',
        cloudRecordId: row.cloud_record_id ?? null,
        restoredAt: Number(row.restored_at) || 0,
        skippedCount: Number(row.skipped_count) || skippedFiles.length || 0,
        skippedFiles,
        message: normalizeText(row.message),
      });
    }
  } catch (error) {
    Log.warn('[partitionsCloneCtr] loadRestoreRecordMap failed:', error?.message || error);
  }
  return map;
}

async function saveRestoreRecord({
  cardId,
  platform,
  status,
  cloudVersion,
  cloudRecordId,
  restoredAt,
  skippedCount,
  skippedFiles,
  message,
}) {
  const id = normalizeText(cardId);
  if (!id) return;
  const nowTs = Date.now();
  const files = Array.isArray(skippedFiles)
    ? skippedFiles.map((item) => normalizeText(item)).filter(Boolean)
    : [];
  const data = {
    card_id: id,
    platform: normalizeText(platform),
    status: normalizeText(status) || 'success',
    cloud_version: cloudVersion == null ? '' : String(cloudVersion),
    cloud_record_id: Number(cloudRecordId) > 0 ? Number(cloudRecordId) : null,
    restored_at: Number(restoredAt) || nowTs,
    skipped_count: Number(skippedCount) >= 0 ? Number(skippedCount) : files.length,
    skipped_files: JSON.stringify(files),
    message: normalizeText(message),
    updated_at: nowTs,
  };
  try {
    const exists = await app.sdb.selectOne(RESTORE_RECORD_TABLE, { card_id: id });
    if (exists) {
      await app.sdb.update(RESTORE_RECORD_TABLE, data, { card_id: id });
    } else {
      await app.sdb.insert(RESTORE_RECORD_TABLE, data);
    }
  } catch (error) {
    Log.error('[partitionsCloneCtr] saveRestoreRecord failed:', error);
    throw error;
  }
}

function makePipelineJobId(jobType, cardId) {
  return `${normalizeText(jobType)}:${normalizeText(cardId)}`;
}

async function upsertPipelineJob(fields = {}) {
  const cardId = normalizeText(fields.cardId);
  const jobType = normalizeText(fields.jobType);
  if (!cardId || !jobType) return;
  const id = makePipelineJobId(jobType, cardId);
  const nowTs = Date.now();
  const data = {
    id,
    card_id: cardId,
    job_type: jobType,
    platform: normalizeText(fields.platform),
    card_name: normalizeText(fields.cardName),
    phase: normalizeText(fields.phase),
    status: normalizeText(fields.status) || 'running',
    ref_task_id: normalizeText(fields.refTaskId),
    record_id: Number(fields.recordId) > 0 ? Number(fields.recordId) : null,
    cloud_version: fields.cloudVersion == null ? '' : String(fields.cloudVersion),
    zip_path: normalizeText(fields.zipPath),
    updated_at: nowTs,
  };
  try {
    const exists = await app.sdb.selectOne(PIPELINE_JOB_TABLE, { id });
    if (exists) {
      await app.sdb.update(PIPELINE_JOB_TABLE, data, { id });
    } else {
      data.created_at = nowTs;
      await app.sdb.insert(PIPELINE_JOB_TABLE, data);
    }
  } catch (error) {
    Log.warn('[partitionsCloneCtr] upsertPipelineJob failed:', error?.message || error);
  }
}

async function clearPipelineJob(jobType, cardId) {
  const id = makePipelineJobId(jobType, cardId);
  if (!id || id === ':') return;
  try {
    await app.sdb.delete(PIPELINE_JOB_TABLE, { id });
  } catch (error) {
    Log.warn('[partitionsCloneCtr] clearPipelineJob failed:', error?.message || error);
  }
}

function listRunningPipelineJobs() {
  try {
    const rows = app.sdb.select(PIPELINE_JOB_TABLE) || [];
    return (Array.isArray(rows) ? rows : []).filter(
      (row) => normalizeText(row.status) === 'running'
    );
  } catch (error) {
    Log.warn('[partitionsCloneCtr] listRunningPipelineJobs failed:', error?.message || error);
    return [];
  }
}

/** cardId -> running pipeline job（同 card 优先取更新时间最新） */
function loadRunningPipelineJobMap() {
  const map = new Map();
  for (const job of listRunningPipelineJobs()) {
    const cardId = normalizeText(job.card_id || job.cardId);
    if (!cardId) continue;
    const prev = map.get(cardId);
    const updatedAt = Number(job.updated_at || job.updatedAt) || 0;
    if (!prev || updatedAt >= (Number(prev.updated_at || prev.updatedAt) || 0)) {
      map.set(cardId, job);
    }
  }
  return map;
}

/**
 * 列表刷新时覆盖「进行中」状态：内存活跃任务 + DB 流水线意图优先于历史上传任务。
 * 避免备份刚完成/上传卡住时仍按旧 task 显示「已备份」。
 * 暂停/失败/取消属于用户可操作的中间态，不强制改回「上传中」。
 */
function applyInFlightCloneStatus(row, pipelineJobMap) {
  const cardId = normalizeText(row.cardId);
  if (!cardId) return row;

  const job = pipelineJobMap?.get(cardId) || null;
  const jobType = normalizeText(job?.job_type || job?.jobType);
  const phase = normalizeText(job?.phase);
  const taskStatus = normalizeText(row.uploadStatus);

  if (activeRestoreMap.get(cardId) || jobType === 'restore') {
    return {
      ...row,
      cloneStatus: '还原中',
      uploadStatus: 'restoring',
    };
  }

  // 上传已暂停：展示「本次已暂停」，即使流水线 job 仍在等待续传
  if (taskStatus === 'paused') {
    return {
      ...row,
      cloneStatus: '本次已暂停',
      uploadStatus: 'paused',
      uploadTaskId: row.uploadTaskId || normalizeText(job?.ref_task_id || job?.refTaskId),
      backupZipPath: row.backupZipPath || normalizeText(job?.zip_path || job?.zipPath),
    };
  }

  // 失败/取消：保留列表已映射状态（已备份等）；aborted 由 cancelClone 恢复历史状态
  if (taskStatus === 'error') {
    return row;
  }
  if (taskStatus === 'aborted') {
    return {
      ...row,
      ...buildRestoredCloneStatus(cardId, null),
    };
  }

  const cloneInFlight = !!activeCloneMap.get(cardId) || jobType === 'clone';
  if (!cloneInFlight) return row;

  const inUploadPhase = phase === 'upload'
    || taskStatus === 'uploading'
    || taskStatus === 'pending';

  if (inUploadPhase) {
    return {
      ...row,
      cloneStatus: '上传中',
      uploadStatus: (taskStatus === 'uploading' || taskStatus === 'pending')
        ? taskStatus
        : 'uploading',
      uploadTaskId: row.uploadTaskId || normalizeText(job?.ref_task_id || job?.refTaskId),
      backupZipPath: row.backupZipPath || normalizeText(job?.zip_path || job?.zipPath),
    };
  }

  return {
    ...row,
    cloneStatus: '克隆中',
    uploadStatus: 'backing_up',
    backupZipPath: row.backupZipPath || normalizeText(job?.zip_path || job?.zipPath),
  };
}

function findLatestUploadTaskForCard(cardId) {
  const businessId = normalizeText(cardId);
  if (!businessId) return null;
  try {
    const rows = app.sdb.select(UPLOAD_TASK_TABLE) || [];
    let latest = null;
    for (const task of Array.isArray(rows) ? rows : []) {
      const bid = normalizeText(task.business_id);
      const recordType = normalizeText(task.record_type).toUpperCase();
      if (bid !== businessId || recordType !== CLONE_RECORD_TYPE) continue;
      const updatedAt = Number(task.updated_at) || Number(task.created_at) || 0;
      if (!latest || updatedAt >= (Number(latest.updated_at) || Number(latest.created_at) || 0)) {
        latest = task;
      }
    }
    return latest;
  } catch (_) {
    return null;
  }
}

function findLatestCompletedUploadTaskRow(cardId) {
  const businessId = normalizeText(cardId);
  if (!businessId) return null;
  try {
    const rows = app.sdb.select(UPLOAD_TASK_TABLE) || [];
    let latest = null;
    for (const task of Array.isArray(rows) ? rows : []) {
      const bid = normalizeText(task.business_id);
      const recordType = normalizeText(task.record_type).toUpperCase();
      if (bid !== businessId || recordType !== CLONE_RECORD_TYPE) continue;
      if (normalizeText(task.status) !== 'completed') continue;
      const doneAt = Number(task.completed_at) || Number(task.updated_at) || 0;
      const prevDoneAt = Number(latest?.completed_at) || Number(latest?.updated_at) || 0;
      if (!latest || doneAt >= prevDoneAt) {
        latest = task;
      }
    }
    return latest;
  } catch (_) {
    return null;
  }
}

function buildRestoredCloneStatus(cardId, completedTask = null) {
  const done = completedTask || findLatestCompletedUploadTaskRow(cardId);
  if (done) {
    const cloneStartedAt = Number(done.file_created_at) || 0;
    const uploadCompletedAt = Number(done.completed_at) || 0;
    return {
      cloneStatus: '克隆完成',
      uploadStatus: 'completed',
      uploadTaskId: normalizeText(done.task_id),
      uploadRecordId: done.record_id != null ? done.record_id : null,
      cloneStartedAt,
      uploadCompletedAt,
      lastCompletedCloneStartedAt: cloneStartedAt,
      lastCompletedUploadAt: uploadCompletedAt,
      uploadedBytes: Number(done.uploaded_bytes) || Number(done.file_size) || 0,
      uploadTotalBytes: Number(done.file_size) || 0,
      backupZipPath: '',
      uploadError: '',
      backupMessage: '',
    };
  }
  return {
    cloneStatus: '未克隆',
    uploadStatus: '',
    uploadTaskId: '',
    uploadRecordId: null,
    cloneStartedAt: 0,
    uploadCompletedAt: 0,
    lastCompletedCloneStartedAt: 0,
    lastCompletedUploadAt: 0,
    uploadedBytes: 0,
    uploadTotalBytes: 0,
    backupZipPath: '',
    uploadError: '',
    backupMessage: '',
  };
}

function attachRestoreFields(row, restoreMap) {
  const info = restoreMap.get(normalizeText(row.cardId)) || null;
  return {
    ...row,
    restoreStatus: info?.status || '',
    restoreVersion: info?.cloudVersion || '',
    restoredAt: Number(info?.restoredAt) || 0,
    restoreSkippedCount: Number(info?.skippedCount) || 0,
    restoreSkippedFiles: Array.isArray(info?.skippedFiles) ? info.skippedFiles : [],
  };
}

async function buildCloneRows(platformFilter, cloudVersionMap = new Map()) {
  const where = {};
  const platform = normalizeText(platformFilter);
  if (platform && platform !== 'all') {
    where.platform = platform;
  }

  const currentAccountId = resolveCurrentAccountId();
  if (!currentAccountId) {
    Log.warn('[partitionsCloneCtr] buildCloneRows: 当前用户 account_id 为空，返回空列表');
    return [];
  }

  // 先按平台查，再用格式化后的 account_id 过滤（兼容历史 35 / 35.0）
  const cards = await app.sdb.select('cards', where);
  const list = (Array.isArray(cards) ? cards : []).filter((card) =>
    isSameAccountId(card.account_id || card.accountId, currentAccountId)
  );
  const uploadRows = app.sdb.select(UPLOAD_TASK_TABLE) || [];
  const restoreMap = loadRestoreRecordMap();
  const pipelineJobMap = loadRunningPipelineJobMap();
  const latestTaskMap = new Map();
  const latestCompletedTaskMap = new Map();
  for (const task of uploadRows) {
    const businessId = normalizeText(task.business_id);
    const recordType = normalizeText(task.record_type).toUpperCase();
    if (!businessId || recordType !== CLONE_RECORD_TYPE) continue;
    const prev = latestTaskMap.get(businessId);
    if (!prev || Number(task.updated_at || 0) > Number(prev.updated_at || 0)) {
      latestTaskMap.set(businessId, task);
    }
    if (normalizeText(task.status) === 'completed') {
      const prevDone = latestCompletedTaskMap.get(businessId);
      const doneAt = Number(task.completed_at || task.updated_at || 0);
      const prevDoneAt = Number(prevDone?.completed_at || prevDone?.updated_at || 0);
      if (!prevDone || doneAt >= prevDoneAt) {
        latestCompletedTaskMap.set(businessId, task);
      }
    }
  }

  const localCardIdSet = new Set();
  const localRows = list.map((card) => {
    const cardId = card.card_id || card.cardId;
    localCardIdSet.add(normalizeText(cardId));
    const partitionDir = resolveExistingPartitionDir(cardId);
    const usage = calcPartitionUsage(partitionDir);
    const uploadTaskRaw = latestTaskMap.get(normalizeText(cardId));
    const completedTask = latestCompletedTaskMap.get(normalizeText(cardId));
    // 已取消的本次任务不参与状态展示，回退到最近一次成功克隆
    const uploadTask = normalizeText(uploadTaskRaw?.status) === 'aborted'
      ? (completedTask || null)
      : uploadTaskRaw;
    const uploadStatus = normalizeText(uploadTask?.status);
    let cloneStatus = '未克隆';
    if (uploadStatus === 'completed') cloneStatus = '克隆完成';
    else if (uploadStatus === 'uploading' || uploadStatus === 'pending') cloneStatus = '上传中';
    else if (uploadStatus === 'paused') cloneStatus = '本次已暂停';
    else if (uploadStatus === 'error') {
      cloneStatus = isNetworkTransferError(uploadTask?.error_message)
        ? NETWORK_FRIENDLY_MESSAGE
        : '已备份';
    }
    else if (uploadStatus === 'aborted') cloneStatus = '未克隆';

    const cloudInfo = cloudVersionMap.get(normalizeText(cardId)) || null;
    const cloudVersion = cloudInfo?.createTime || '';
    const cloneStartedAt = Number(uploadTask?.file_created_at) || 0;
    const uploadCompletedAt = Number(uploadTask?.completed_at) || 0;
    const lastCompletedCloneStartedAt = Number(completedTask?.file_created_at) || 0;
    const lastCompletedUploadAt = Number(completedTask?.completed_at) || 0;

    const baseRow = applyInFlightCloneStatus({
      platform: normalizeText(card.platform),
      cardId,
      cardName: normalizeText(card.card_name || card.cardName),
      // 历史 TEXT：统一为带一位小数，如 35.0
      accountId: formatAccountIdForCards(card.account_id || card.accountId) || currentAccountId,
      lastUsedAt: '',
      partitionDir,
      totalSize: usage.totalBytes,
      todayUpdatedSize: usage.todayBytes,
      cloneStatus,
      uploadTaskId: uploadTask?.task_id || '',
      uploadRecordId: uploadTask?.record_id || null,
      uploadStatus: uploadStatus || '',
      uploadedBytes: Number(uploadTask?.uploaded_bytes || 0),
      uploadTotalBytes: Number(uploadTask?.file_size || 0),
      uploadError: (() => {
        const raw = normalizeText(uploadTask?.error_message);
        if (!raw) return '';
        return isNetworkTransferError(raw) ? NETWORK_FRIENDLY_MESSAGE : raw;
      })(),
      backupZipPath: normalizeText(uploadTask?.file_path),
      cloneStartedAt,
      uploadCompletedAt,
      lastCompletedCloneStartedAt,
      lastCompletedUploadAt,
      cloudVersion,
      cloudRecordId: cloudInfo?.recordId || null,
      cloudFileSize: Number(cloudInfo?.fileSize) || 0,
      cloudDownloadUrl: normalizeText(cloudInfo?.downloadUrl),
      cloudOnly: false,
    }, pipelineJobMap);

    const cloneSuggestion = resolveCloneSuggestion({
      cloneStatus: baseRow.cloneStatus,
      uploadStatus: baseRow.uploadStatus,
      cloudVersion,
      totalSize: usage.totalBytes,
      todayUpdatedSize: usage.todayBytes,
      cloneStartedAt: lastCompletedCloneStartedAt || cloneStartedAt,
      uploadCompletedAt: lastCompletedUploadAt || uploadCompletedAt,
    });

    return attachRestoreFields({
      ...baseRow,
      cloneSuggestion,
    }, restoreMap);
  });

  // 云版本有数据、本地会话列表没有的：追加到末尾，便于还原
  // listMy 已是当前登录用户云端文件，云独有行归属当前账号
  const cloudOnlyRows = [];
  for (const [businessId, cloudInfo] of cloudVersionMap.entries()) {
    if (!businessId || localCardIdSet.has(businessId)) continue;
    const parsed = parseBackupFileName(cloudInfo?.fileName);
    const rowPlatform = normalizeText(parsed.platform || cloudInfo?.platform);
    if (platform && platform !== 'all') {
      if (rowPlatform.toLowerCase() !== platform.toLowerCase()) continue;
    }
    const cloudVersion = cloudInfo?.createTime || '';
    cloudOnlyRows.push(attachRestoreFields({
      platform: rowPlatform || '-',
      cardId: businessId,
      cardName: normalizeText(parsed.cardName) || businessId,
      accountId: currentAccountId,
      lastUsedAt: '',
      partitionDir: resolveExistingPartitionDir(businessId) || '',
      totalSize: 0,
      todayUpdatedSize: 0,
      cloneStatus: '本地不存在',
      cloneSuggestion: '可还原',
      uploadTaskId: '',
      uploadRecordId: null,
      uploadStatus: '',
      uploadedBytes: 0,
      uploadTotalBytes: 0,
      uploadError: '',
      backupZipPath: '',
      cloneStartedAt: 0,
      uploadCompletedAt: 0,
      cloudVersion,
      cloudRecordId: cloudInfo?.recordId || null,
      cloudFileSize: Number(cloudInfo?.fileSize) || 0,
      cloudDownloadUrl: normalizeText(cloudInfo?.downloadUrl),
      cloudOnly: true,
      cloudFileName: normalizeText(cloudInfo?.fileName),
    }, restoreMap));
  }

  return localRows.concat(cloudOnlyRows);
}

/**
 * 解析备份文件名：FaceBook-chenpeimin@live.com-1786016681012.zip
 * 第一段=平台，末尾时间戳忽略，中间=会话名称
 */
function parseBackupFileName(fileName) {
  const raw = normalizeText(fileName);
  if (!raw) return { platform: '', cardName: '' };
  const base = raw.replace(/\.zip$/i, '');
  const parts = base.split('-').filter((p) => p !== '');
  if (parts.length === 0) return { platform: '', cardName: '' };
  if (parts.length === 1) return { platform: parts[0], cardName: '' };
  let end = parts.length - 1;
  // 末尾纯数字视为时间戳
  if (/^\d{10,}$/.test(parts[end])) {
    end -= 1;
  }
  const platform = parts[0];
  const nameParts = parts.slice(1, end + 1);
  return {
    platform,
    cardName: nameParts.join('-'),
  };
}

function parseRemoteTime(value) {
  if (value == null || value === '') return 0;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const text = String(value).trim();
  if (!text) return 0;
  if (/^\d+$/.test(text)) return Number(text) || 0;
  const ts = Date.parse(text.replace(' ', 'T'));
  return Number.isFinite(ts) ? ts : 0;
}

function startOfLocalDay(ts = Date.now()) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function isSameLocalDay(ts, baseTs = Date.now()) {
  const t = Number(ts) || 0;
  if (t <= 0) return false;
  return startOfLocalDay(t) === startOfLocalDay(baseTs);
}

/**
 * 克隆建议规则（优先级从上到下）：
 * (0) 备份中 / 上传中 → 空（不干扰进行中任务）
 * (0.5) 目录大小为 0 或 < 5MB → 空
 * (1) 本地无克隆，且云版本为空 → 建议克隆
 * (3) 今天有更新且 ≥约50MB，且（本地克隆为空 或 克隆时间不是今天）→ 建议克隆
 * (4) 云版本超过2天（或无云版本但本地有过期克隆）→ 建议克隆
 * (2) 云版本是近期2天内备份 → 空
 * (5) 其他 → 空
 * 后续可扩展：
 * (6) 云版本明显新于本地分区/本地克隆 → 建议还原（还原功能就绪后启用）
 */
function resolveCloneSuggestion({
  cloneStatus,
  uploadStatus,
  cloudVersion,
  totalSize,
  todayUpdatedSize,
  cloneStartedAt,
  uploadCompletedAt,
}) {
  const status = normalizeText(uploadStatus);
  if (['backing_up', 'uploading', 'pending', 'paused', 'restoring', 'restoring_download', 'restoring_extract'].includes(status)) {
    return '';
  }

  // 目录过小（0 或 < 5MB）不建议克隆
  const dirBytes = Number(totalSize) || 0;
  if (dirBytes < SUGGEST_MIN_TOTAL_BYTES) {
    return '';
  }

  const cloudTs = parseRemoteTime(cloudVersion);
  const hasCloud = cloudTs > 0;
  const localNoClone = normalizeText(cloneStatus) === '未克隆';
  // 本地克隆时间：优先源文件创建时间，其次上传完成时间
  const localCloneTs = Number(cloneStartedAt) || Number(uploadCompletedAt) || 0;
  const hasLocalClone = !localNoClone && localCloneTs > 0;
  const todayBytes = Number(todayUpdatedSize) || 0;
  const now = Date.now();
  const cloudRecent = hasCloud && (now - cloudTs) <= CLOUD_RECENT_MS;
  const cloudStale = !hasCloud || (now - cloudTs) > CLOUD_RECENT_MS;
  const localCloneToday = isSameLocalDay(localCloneTs, now);
  const cloneEmptyOrNotToday = !hasLocalClone || !localCloneToday;

  // (1) 本地无克隆 + 云为空
  if (localNoClone && !hasCloud) {
    return '建议克隆';
  }

  // (3) 今天大更新，且本地克隆未覆盖今天
  if (todayBytes >= SUGGEST_TODAY_UPDATE_BYTES && cloneEmptyOrNotToday) {
    return '建议克隆';
  }

  // (4) 云版本过期（>2天）或无云但本地克隆也过期
  if (hasCloud && !cloudRecent) {
    return '建议克隆';
  }
  if (!hasCloud && hasLocalClone && (now - localCloneTs) > CLOUD_RECENT_MS) {
    return '建议克隆';
  }

  // (2) 云版本近期2天内 → 不提示
  if (cloudRecent) {
    return '';
  }

  // (5) 其他
  return '';
}

async function loadCloudVersionMap(options = {}) {
  const withDownloadUrl = options.withDownloadUrl === true;
  const map = new Map();
  try {
    const uploadCtr = getUploadController({});
    const res = await uploadCtr.listMyFiles();
    const list = Array.isArray(res?.data) ? res.data : [];
    for (const item of list) {
      const businessId = normalizeText(item?.businessId);
      if (!businessId) continue;
      const recordType = normalizeText(item?.fileRecordType || item?.recordType).toUpperCase();
      // 会话克隆上传使用 BACKUP；若无类型字段则仍纳入匹配
      if (recordType && recordType !== CLONE_RECORD_TYPE) continue;
      // 优先已完成上传
      if (item?.uploadStatus != null && Number(item.uploadStatus) !== 1) continue;

      const createTime = item?.createTime || item?.uploadEndTime || '';
      const createTs = parseRemoteTime(createTime);
      const prev = map.get(businessId);
      if (!prev || createTs >= parseRemoteTime(prev.createTime)) {
        map.set(businessId, {
          createTime,
          recordId: item?.id ?? item?.recordId ?? null,
          fileName: normalizeText(item?.fileName || item?.name),
          platform: normalizeText(item?.platform),
          fileSize: Number(item?.fileSize) || 0,
          downloadUrl: normalizeText(
            item?.downloadUrl || item?.fileUrl || item?.url || item?.cdnUrl || ''
          ),
        });
      }
    }

    // testing 模式：补全签名下载地址
    if (withDownloadUrl && map.size > 0) {
      const downloadCtr = getDownloadController({});
      const entries = Array.from(map.entries());
      await Promise.all(entries.map(async ([businessId, info]) => {
        if (info.downloadUrl) return;
        const recordId = Number(info.recordId);
        if (!Number.isFinite(recordId) || recordId <= 0) return;
        try {
          const urlRes = await downloadCtr.getDownloadUrl({ recordId });
          if (urlRes?.status) {
            info.downloadUrl = normalizeText(urlRes?.data?.downloadUrl || urlRes?.data?.url);
            map.set(businessId, info);
          }
        } catch (error) {
          Log.warn('[partitionsCloneCtr] getDownloadUrl failed:', businessId, error?.message || error);
        }
      }));
    }
  } catch (error) {
    Log.warn('[partitionsCloneCtr] loadCloudVersionMap failed:', error?.message || error);
  }
  return map;
}

function getUploadController(ctx) {
  return new FileUploadCtrController(ctx);
}

function getDownloadController(ctx) {
  return new FileDownloadCtrController(ctx);
}

class PartitionsCloneCtrController extends Controller {
  constructor(ctx) {
    super(ctx);
  }

  async listCloneCards(args = {}) {
    try {
      const platform = normalizeText(args.platform || 'WhatsApp');
      const withDownloadUrl = args.testing === true || args.withDownloadUrl === true;
      const cloudVersionMap = await loadCloudVersionMap({ withDownloadUrl });
      const rows = await buildCloneRows(platform, cloudVersionMap);
      const completed = rows.filter((row) => {
        const hasRecord = row.cloudRecordId != null && String(row.cloudRecordId).trim() !== '';
        const hasVersion = !!String(row.cloudVersion || '').trim();
        return hasRecord || hasVersion;
      }).length;
      const uploading = rows.filter((row) => row.cloneStatus === '上传中').length;
      const restoring = rows.filter((row) => row.cloneStatus === '还原中').length;
      return {
        status: true,
        message: '获取会话克隆列表成功',
        data: {
          rows,
          summary: {
            totalSessions: rows.length,
            completed,
            uploading,
            restoring,
            progressPercent: rows.length ? Number(((completed / rows.length) * 100).toFixed(1)) : 0,
            estimateMinutes: rows.length ? Math.max(1, Math.ceil(rows.length / 3)) : 0,
          },
        },
      };
    } catch (error) {
      Log.error('[partitionsCloneCtr] listCloneCards failed:', error);
      return { status: false, message: error?.message || '获取会话克隆列表失败', data: null };
    }
  }

  async backupPartition(args = {}) {
    const cardId = normalizeText(args.cardId);
    const platform = normalizeText(args.platform);
    const onProgress = typeof args.onProgress === 'function' ? args.onProgress : null;
    if (!cardId || !platform) {
      return { status: false, message: 'cardId 和 platform 不能为空', data: null };
    }

    const card = await app.sdb.selectOne('cards', { card_id: cardId, platform })
      || await app.sdb.selectOne('cards', { card_id: cardId });
    if (!card) {
      return { status: false, message: '未找到会话信息', data: null };
    }

    const partitionDir = resolveExistingPartitionDir(cardId);
    if (!partitionDir || !fs.existsSync(partitionDir)) {
      return { status: false, message: '未找到会话分区目录', data: null };
    }

    const zipRoot = getZipRoot();
    ensureDir(zipRoot);
    const tempRoot = path.join(os.tmpdir(), `chat365-partitions-clone-${Date.now()}-${cardId}`);
    const tempPartitionDir = path.join(tempRoot, cardId);
    const zipFileName = `${platform}-${normalizeText(card.card_name || cardId) || cardId}-${Date.now()}.zip`.replace(/[\\/:*?"<>|]/g, '_');
    const zipPath = path.join(zipRoot, zipFileName);

    try {
      ensureDir(tempPartitionDir);
      if (onProgress) onProgress({ phase: 'copy', message: '正在写入会话配置…' });
      // 先把 card_config 落到会话分区，再复制/压缩，确保备份包包含配置
      try {
        await writeCardConfigJsonToPartition(cardId, partitionDir);
      } catch (error) {
        Log.warn('[partitionsCloneCtr] write card_config.json failed:', error?.message || error);
      }

      if (onProgress) onProgress({ phase: 'copy', message: '正在复制分区文件…' });
      const cookiesDetail = createCookieFallback(cardId, partitionDir);
      const fallbackCookiesPath = cookiesDetail.backup;
      const manifest = await copyPartitionForCompression(
        partitionDir,
        tempPartitionDir,
        fallbackCookiesPath,
        {
          yieldEvery: 20,
          onProgress: (info) => {
            if (!onProgress) return;
            onProgress({
              phase: 'copy',
              message: `正在复制分区文件…（已处理 ${info.processed || 0}）`,
              ...info,
            });
          },
        }
      );

      // 兜底：若复制过程遗漏，再写一份到临时打包目录
      try {
        const tempConfigPath = path.join(tempPartitionDir, CARD_CONFIG_FILE_NAME);
        if (!fs.existsSync(tempConfigPath)) {
          await writeCardConfigJsonToPartition(cardId, tempPartitionDir);
        }
      } catch (error) {
        Log.warn('[partitionsCloneCtr] write temp card_config.json failed:', error?.message || error);
      }

      const manifestFilePath = path.join(tempPartitionDir, MANIFEST_FILE_NAME);
      fs.writeFileSync(manifestFilePath, JSON.stringify({
        cardId,
        platform,
        cardName: normalizeText(card.card_name || ''),
        createdAt: new Date().toISOString(),
        partitionDir,
        zipPath,
        // 避免再同步遍历整盘；用量在复制过程中累计
        usage: {
          totalBytes: Number(manifest.totalBytes) || 0,
          todayBytes: 0,
          fileCount: Number(manifest.compressedFiles) || 0,
        },
        cookiesDetail,
        ...manifest,
      }, null, 2), 'utf8');

      if (onProgress) onProgress({ phase: 'compress', message: '正在压缩备份包…' });
      await compressDirectoryToZip(tempPartitionDir, zipPath);
      const stats = fs.statSync(zipPath);
      return {
        status: true,
        message: '分区备份成功',
        data: {
          cardId,
          platform,
          zipPath,
          fileSize: stats.size || 0,
          manifestFile: MANIFEST_FILE_NAME,
          skippedLockedFiles: manifest.skippedLockedFiles.length,
          replacedWithFallback: manifest.replacedWithFallback.length,
        },
      };
    } catch (error) {
      Log.error('[partitionsCloneCtr] backupPartition failed:', error);
      return {
        status: false,
        message: error?.message || '分区备份失败',
        data: null,
      };
    } finally {
      removePathSafe(tempRoot);
    }
  }

  async startClone(args = {}) {
    const cardId = normalizeText(args.cardId);
    const platform = normalizeText(args.platform);
    if (!cardId || !platform) {
      return { status: false, message: 'cardId 和 platform 不能为空', data: null };
    }

    const card = await app.sdb.selectOne('cards', { card_id: cardId, platform })
      || await app.sdb.selectOne('cards', { card_id: cardId });
    if (!card) {
      return { status: false, message: '未找到会话信息', data: null };
    }

    const partitionDir = resolveExistingPartitionDir(cardId);
    if (!partitionDir || !fs.existsSync(partitionDir)) {
      return { status: false, message: '未找到会话分区目录', data: null };
    }

    if (activeCloneMap.get(cardId)) {
      return { status: false, message: '该会话正在克隆中', data: { cardId } };
    }

    activeCloneMap.set(cardId, true);
    // 后台异步执行：备份 + 上传；全局最多同时 2 个任务
    setImmediate(() => {
      (async () => {
        let gotSlot = false;
        try {
          await acquireCloneSlot();
          gotSlot = true;
          pushCloneProgress({
            cardId,
            platform,
            phase: 'backing_up',
            status: 'backing_up',
            message: '正在备份分区…',
          });
          await this._runClonePipeline(cardId, platform);
        } catch (error) {
          Log.error('[partitionsCloneCtr] startClone pipeline failed:', error);
          await clearPipelineJob('clone', cardId);
          pushCloneProgress({
            cardId,
            platform,
            phase: 'error',
            status: 'error',
            message: error?.message || '克隆失败',
          });
        } finally {
          if (gotSlot) releaseCloneSlot();
          activeCloneMap.delete(cardId);
        }
      })();
    });

    return {
      status: true,
      message: '已开始克隆（后台备份并上传）',
      data: { cardId, platform },
    };
  }

  /**
   * 一键批量克隆
   * args: { mode: 'suggested' | 'all', platform }
   */
  async startBatchClone(args = {}) {
    const mode = normalizeText(args.mode) === 'all' ? 'all' : 'suggested';
    const platform = normalizeText(args.platform || 'WhatsApp');

    try {
      const cloudVersionMap = await loadCloudVersionMap({ withDownloadUrl: false });
      const rows = await buildCloneRows(platform, cloudVersionMap);
      let targets = [];
      if (mode === 'suggested') {
        targets = rows.filter((row) => (
          !row.cloudOnly
          && normalizeText(row.cloneSuggestion) === '建议克隆'
          && (Number(row.totalSize) || 0) > 0
        ));
      } else {
        targets = rows.filter((row) => (
          !row.cloudOnly
          && (Number(row.totalSize) || 0) > 0
        ));
      }
      targets = targets.filter((row) => !activeCloneMap.get(normalizeText(row.cardId)));

      if (!targets.length) {
        return {
          status: true,
          empty: true,
          message: mode === 'suggested' ? '暂时不用克隆' : '没有可克隆的会话',
          data: { count: 0, mode },
        };
      }

      const started = [];
      for (const row of targets) {
        const res = await this.startClone({
          cardId: row.cardId,
          platform: row.platform,
        });
        if (res?.status) {
          started.push(normalizeText(row.cardId));
        }
      }

      return {
        status: true,
        empty: started.length === 0,
        message: started.length
          ? `已开始批量克隆 ${started.length} 个会话（同时最多 ${MAX_CLONE_CONCURRENCY} 个）`
          : (mode === 'suggested' ? '暂时不用克隆' : '没有可克隆的会话'),
        data: { count: started.length, mode, cardIds: started },
      };
    } catch (error) {
      Log.error('[partitionsCloneCtr] startBatchClone failed:', error);
      return { status: false, message: error?.message || '批量克隆失败', data: null };
    }
  }

  async _runClonePipeline(cardId, platform) {
    await upsertPipelineJob({
      cardId,
      jobType: 'clone',
      platform,
      phase: 'backup',
      status: 'running',
    });

    pushCloneProgress({
      cardId,
      platform,
      phase: 'backing_up',
      status: 'backing_up',
      message: '正在备份分区…',
    });

    const backupRes = await this.backupPartition({
      cardId,
      platform,
      onProgress: (info) => {
        pushCloneProgress({
          cardId,
          platform,
          phase: 'backing_up',
          status: 'backing_up',
          message: info?.message || '正在备份分区…',
          backupPhase: info?.phase || '',
          processed: info?.processed,
          copiedFiles: info?.copiedFiles,
        });
      },
    });
    if (!backupRes?.status) {
      await clearPipelineJob('clone', cardId);
      pushCloneProgress({
        cardId,
        platform,
        phase: 'error',
        status: 'error',
        message: backupRes?.message || '分区备份失败',
      });
      return;
    }

    const zipPath = normalizeText(backupRes?.data?.zipPath);
    if (!zipPath || !fs.existsSync(zipPath)) {
      await clearPipelineJob('clone', cardId);
      pushCloneProgress({
        cardId,
        platform,
        phase: 'error',
        status: 'error',
        message: '备份压缩包不存在，无法上传',
      });
      return;
    }

    pushCloneProgress({
      cardId,
      platform,
      phase: 'backup_done',
      status: 'backed_up',
      message: '备份完成，开始上传…',
      zipPath,
      fileSize: backupRes?.data?.fileSize || 0,
    });

    await upsertPipelineJob({
      cardId,
      jobType: 'clone',
      platform,
      phase: 'upload',
      status: 'running',
      zipPath,
    });

    const uploadCtr = getUploadController(this.ctx);
    const uploadRes = await uploadCtr.startUpload({
      filePath: zipPath,
      fileName: path.basename(zipPath),
      contentType: 'application/zip',
      businessId: cardId,
      recordType: CLONE_RECORD_TYPE,
    });

    if (!uploadRes?.status) {
      await clearPipelineJob('clone', cardId);
      pushCloneProgress({
        cardId,
        platform,
        phase: 'error',
        status: 'error',
        message: uploadRes?.message || '启动上传失败',
        zipPath,
      });
      return;
    }

    const uploadTaskId = normalizeText(uploadRes?.data?.taskId);
    await upsertPipelineJob({
      cardId,
      jobType: 'clone',
      platform,
      phase: 'upload',
      status: 'running',
      zipPath,
      refTaskId: uploadTaskId,
    });

    pushCloneProgress({
      cardId,
      platform,
      phase: 'uploading',
      status: 'uploading',
      message: '上传中',
      zipPath,
      uploadTask: uploadRes.data || null,
    });

    if (!uploadTaskId) {
      await clearPipelineJob('clone', cardId);
      throw new Error('上传任务创建失败');
    }

    // 等上传真正结束，槽位才释放，保证同时最多 2 个任务
    try {
      await waitForUploadTask(uploadCtr, uploadTaskId);
      await clearPipelineJob('clone', cardId);
      pushCloneProgress({
        cardId,
        platform,
        phase: 'clone_done',
        status: 'completed',
        message: '克隆完成',
        uploadTaskId,
      });
    } catch (error) {
      const msg = error?.message || '上传失败';
      // 用户点「取消克隆」：由 cancelClone 负责清 zip / 恢复状态，这里不报错、不覆盖 UI
      if (msg.includes('上传已取消') || msg.includes('已取消')) {
        await clearPipelineJob('clone', cardId);
        return;
      }
      await clearPipelineJob('clone', cardId);
      pushCloneProgress({
        cardId,
        platform,
        phase: 'error',
        status: 'error',
        message: msg,
        uploadTaskId,
        zipPath,
      });
    }
  }

  async pauseClone(args = {}) {
    const taskId = normalizeText(args.taskId);
    if (!taskId) return { status: false, message: 'taskId 不能为空', data: null };
    const uploadCtr = getUploadController(this.ctx);
    return uploadCtr.pauseUpload({ taskId });
  }

  async resumeClone(args = {}) {
    const taskId = normalizeText(args.taskId);
    if (!taskId) return { status: false, message: 'taskId 不能为空', data: null };
    const uploadCtr = getUploadController(this.ctx);
    return uploadCtr.resumeUpload({ taskId });
  }

  async cancelClone(args = {}) {
    const taskId = normalizeText(args.taskId);
    const cardIdArg = normalizeText(args.cardId);
    if (!taskId && !cardIdArg) {
      return { status: false, message: 'taskId 不能为空', data: null };
    }

    const uploadCtr = getUploadController(this.ctx);
    let task = null;
    if (taskId) {
      try {
        const taskRes = await uploadCtr.getTask({ taskId });
        task = taskRes?.data || null;
      } catch (_) {}

      const abortRes = await uploadCtr.abortUpload({ taskId });
      // 任务已被删或不存在：仍按 cardId 做本地清理与状态恢复
      if (abortRes?.status) {
        task = abortRes.data || task;
      } else if (!task && !cardIdArg) {
        return { status: false, message: abortRes?.message || '取消失败', data: null };
      }
    }

    const cardId = cardIdArg || normalizeText(task?.businessId);
    const zipPath = normalizeText(task?.filePath || args.zipPath);

    // （1）删除本次备份 zip
    if (zipPath && /\.zip$/i.test(zipPath)) {
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        if (removePathSafe(zipPath)) break;
        await sleepMs(200 * attempt);
      }
    }

    if (cardId) {
      await clearPipelineJob('clone', cardId);
    }

    // 删除本次已取消的上传任务，避免列表仍按 aborted 显示
    if (taskId) {
      try {
        await uploadCtr.removeLocalTask({ taskId });
      } catch (error) {
        Log.warn('[partitionsCloneCtr] removeLocalTask after cancel failed:', error?.message || error);
      }
    }

    // （2）恢复为此前成功克隆状态（若有）
    const completedTask = cardId ? findLatestCompletedUploadTaskRow(cardId) : null;
    const restored = buildRestoredCloneStatus(cardId, completedTask);

    if (cardId) {
      pushCloneProgress({
        cardId,
        platform: normalizeText(args.platform || task?.platform),
        phase: 'clone_cancelled',
        status: 'cancelled',
        message: '已取消本次克隆',
        ...restored,
      });
    }

    return {
      status: true,
      message: '已取消本次克隆',
      data: {
        cardId,
        zipRemoved: !!(zipPath && !fs.existsSync(zipPath)),
        ...restored,
      },
    };
  }

  /**
   * 打开会话分区目录；会话目录不存在则打开 Partitions 根目录
   */
  async openPartitionDir(args = {}) {
    try {
      const cardId = normalizeText(args.cardId);
      const sessionDir = cardId ? resolveExistingPartitionDir(cardId) : '';
      let targetDir = sessionDir;
      let openedSession = false;

      if (targetDir && fs.existsSync(targetDir)) {
        openedSession = true;
      } else {
        targetDir = getPartitionsRoot();
        ensureDir(targetDir);
      }

      if (!targetDir || !fs.existsSync(targetDir)) {
        return { status: false, message: '分区目录不存在', data: null };
      }

      const errMsg = await shell.openPath(targetDir);
      if (errMsg) {
        return { status: false, message: errMsg || '打开目录失败', data: { dirPath: targetDir } };
      }
      return {
        status: true,
        message: openedSession ? '已打开会话分区目录' : '会话目录不存在，已打开分区目录',
        data: { dirPath: targetDir, openedSession },
      };
    } catch (error) {
      Log.error('[partitionsCloneCtr] openPartitionDir failed:', error);
      return { status: false, message: error?.message || '打开目录失败', data: null };
    }
  }

  /**
   * 还原云版本到本地分区。
   * args: { cardId, platform, cardName, recordId, cloudVersion, confirmed }
   * - 本地已有分区且未 confirmed 时返回 needConfirm
   */
  async startRestore(args = {}) {
    const cardId = normalizeText(args.cardId);
    const platform = normalizeText(args.platform);
    const cardName = normalizeText(args.cardName);
    const recordId = Number(args.recordId);
    const cloudVersion = args.cloudVersion == null ? '' : String(args.cloudVersion);
    const confirmed = args.confirmed === true || args.confirmed === 1 || args.confirmed === '1';

    if (!cardId) {
      return { status: false, message: 'cardId 不能为空', data: null };
    }
    if (!Number.isFinite(recordId) || recordId <= 0) {
      return { status: false, message: '云版本 recordId 无效', data: null };
    }

    const existingPartitionDir = resolveExistingPartitionDir(cardId);
    if (existingPartitionDir && !confirmed) {
      return {
        status: true,
        needConfirm: true,
        message: '您本地已经有此会话，是否要覆盖？',
        data: { cardId, platform, recordId, partitionDir: existingPartitionDir },
      };
    }

    if (activeRestoreMap.get(cardId)) {
      return { status: false, message: '该会话正在还原中', data: { cardId } };
    }

    activeRestoreMap.set(cardId, true);
    setImmediate(() => {
      this._runRestorePipeline({ cardId, platform, cardName, recordId, cloudVersion }).catch(async (error) => {
        Log.error('[partitionsCloneCtr] startRestore pipeline failed:', error);
        await clearPipelineJob('restore', cardId);
        pushCloneProgress({
          cardId,
          platform,
          phase: 'restore_error',
          status: 'restore_error',
          message: error?.message || '还原失败',
        });
      }).finally(() => {
        activeRestoreMap.delete(cardId);
      });
    });

    pushCloneProgress({
      cardId,
      platform,
      phase: 'restoring_download',
      status: 'restoring',
      message: '正在下载云版本…',
      downloadedBytes: 0,
      downloadTotalBytes: 0,
    });

    return {
      status: true,
      message: '已开始还原',
      data: { cardId, platform, recordId },
    };
  }

  async _runRestorePipeline({ cardId, platform, cardName, recordId, cloudVersion }) {
    await upsertPipelineJob({
      cardId,
      jobType: 'restore',
      platform,
      cardName,
      phase: 'download',
      status: 'running',
      recordId,
      cloudVersion,
    });

    const downloadRoot = getDownloadRoot();
    ensureDir(downloadRoot);
    const downloadCtr = getDownloadController(this.ctx);

    pushCloneProgress({
      cardId,
      platform,
      phase: 'restoring_download',
      status: 'restoring',
      message: '正在下载云版本…',
    });

    const startRes = await downloadCtr.startDownload({
      recordId,
      saveDir: downloadRoot,
      fileName: `${cardId}-restore-${Date.now()}.zip`,
      // 还原包必须完整可读，禁用并行分片，降低 ZIP 损坏概率
      disableParallel: true,
    });
    if (!startRes?.status) {
      await clearPipelineJob('restore', cardId);
      throw new Error(startRes?.message || '启动下载失败');
    }

    const downloadTaskId = normalizeText(startRes?.data?.taskId);
    if (!downloadTaskId) {
      await clearPipelineJob('restore', cardId);
      throw new Error('下载任务创建失败');
    }

    await upsertPipelineJob({
      cardId,
      jobType: 'restore',
      platform,
      cardName,
      phase: 'download',
      status: 'running',
      recordId,
      cloudVersion,
      refTaskId: downloadTaskId,
    });

    const downloadTask = await waitForDownloadTask(downloadCtr, downloadTaskId, (task) => {
      pushCloneProgress({
        cardId,
        platform,
        phase: 'restoring_download',
        status: 'restoring',
        message: '正在下载云版本…',
        downloadTaskId,
        downloadedBytes: Number(task.downloadedBytes) || 0,
        downloadTotalBytes: Number(task.fileSize) || 0,
        percent: Number(task.percent) || 0,
      });
    });

    const zipPath = normalizeText(downloadTask?.savePath);
    if (!zipPath || !fs.existsSync(zipPath)) {
      await clearPipelineJob('restore', cardId);
      throw new Error('下载文件不存在');
    }

    await this._applyRestoreFromZip({
      cardId,
      platform,
      cardName,
      recordId,
      cloudVersion,
      zipPath,
      downloadTask,
      downloadTaskId,
    });
  }

  /**
   * 下载完成后的本地还原（校验 ZIP → 休眠 → 解压覆盖）。
   * 重启后续跑 apply 阶段会直接进入这里。
   */
  async _applyRestoreFromZip({
    cardId,
    platform,
    cardName,
    recordId,
    cloudVersion,
    zipPath,
    downloadTask = null,
    downloadTaskId = '',
  }) {
    const taskId = normalizeText(downloadTaskId)
      || normalizeText(downloadTask?.taskId)
      || normalizeText(downloadTask?.task_id);

    await upsertPipelineJob({
      cardId,
      jobType: 'restore',
      platform,
      cardName,
      phase: 'apply',
      status: 'running',
      recordId,
      cloudVersion,
      zipPath,
      refTaskId: taskId,
    });

    // 下载完成后先识别 ZIP 是否正常，再休眠/解压
    pushCloneProgress({
      cardId,
      platform,
      phase: 'restoring_validate',
      status: 'restoring',
      message: '正在校验还原包…',
      downloadTaskId: taskId,
      downloadedBytes: Number(downloadTask?.downloadedBytes) || 0,
      downloadTotalBytes: Number(downloadTask?.fileSize) || 0,
      percent: 100,
    });
    await assertRestoreZipUsable(zipPath);

    pushCloneProgress({
      cardId,
      platform,
      phase: 'restoring_sleep',
      status: 'restoring',
      message: '下载完成，正在休眠会话…',
      downloadTaskId: taskId,
      downloadedBytes: Number(downloadTask?.downloadedBytes) || 0,
      downloadTotalBytes: Number(downloadTask?.fileSize) || 0,
      percent: 100,
    });

    await sleepCardSession(cardId);
    // 给 Chromium 释放文件锁一点时间
    await sleepMs(800);

    pushCloneProgress({
      cardId,
      platform,
      phase: 'restoring_extract',
      status: 'restoring',
      message: '正在解压还原包…',
      downloadTaskId: taskId,
    });

    const tempRoot = path.join(os.tmpdir(), `chat365-partitions-restore-${Date.now()}-${cardId}`);
    let skipped = [];
    let copied = 0;
    let cardInsertResult = null;
    let restoreFinished = false;
    try {
      ensureDir(tempRoot);
      await extractZipToDirectory(zipPath, tempRoot);
      const sourceDir = findExtractedPartitionRoot(tempRoot, cardId);
      if (!sourceDir) {
        // 能打开但内容不是分区包，也按异常包处理，引导重新还原
        await cleanupRestoreDownloadFiles(downloadTask, zipPath);
        await clearPipelineJob('restore', cardId);
        throw new Error('文件已下载，但文件异常，请重新还原。');
      }
      const targetDir = resolveTargetPartitionDir(cardId);
      ensureDir(targetDir);

      pushCloneProgress({
        cardId,
        platform,
        phase: 'restoring_extract',
        status: 'restoring',
        message: '正在覆盖本地会话…',
        downloadTaskId: taskId,
      });

      let lastProgressAt = 0;
      const result = await overwritePartitionFromDir(sourceDir, targetDir, {
        yieldEvery: 20,
        onProgress: ({ copied: copiedCount, skipped: skippedCount, processed }) => {
          const now = Date.now();
          if (now - lastProgressAt < 800) return;
          lastProgressAt = now;
          pushCloneProgress({
            cardId,
            platform,
            phase: 'restoring_extract',
            status: 'restoring',
            message: `正在覆盖本地会话…（已处理 ${processed} 个文件）`,
            downloadTaskId: taskId,
            copiedFiles: copiedCount,
            skippedCount,
          });
        },
      });
      skipped = result.skipped || [];
      copied = result.copied || 0;

      // 本地会话表没有时，插入 cards（及默认 card_config）
      try {
        cardInsertResult = await ensureLocalCardAfterRestore({
          cardId,
          platform,
          cardName,
          sourceDir,
        });
      } catch (error) {
        Log.error('[partitionsCloneCtr] ensureLocalCardAfterRestore failed:', error);
        const restoredAt = Date.now();
        const partialMessage = `分区已还原，但写入本地会话失败：${error?.message || '未知错误'}`;
        try {
          await saveRestoreRecord({
            cardId,
            platform,
            status: 'partial',
            cloudVersion,
            cloudRecordId: recordId,
            restoredAt,
            skippedCount: skipped.length,
            skippedFiles: skipped,
            message: partialMessage,
          });
        } catch (saveError) {
          Log.warn('[partitionsCloneCtr] saveRestoreRecord failed:', saveError?.message || saveError);
        }
        // 分区已覆盖成功时，不因插表失败整单失败，但提示用户
        pushCloneProgress({
          cardId,
          platform,
          phase: 'restore_partial',
          status: 'restore_partial',
          message: partialMessage,
          skippedCount: skipped.length,
          skippedFiles: skipped.slice(0, 200),
          copiedFiles: copied,
          restoreStatus: 'partial',
          restoreVersion: cloudVersion,
          restoredAt,
        });
        restoreFinished = true;
        await clearPipelineJob('restore', cardId);
        return;
      }

      // 还原成功后：用备份包内 card_config.json 插入/更新 card_config
      try {
        let configResult = await upsertCardConfigFromBackupJson(cardId, sourceDir);
        if (!configResult?.updated) {
          configResult = await upsertCardConfigFromBackupJson(cardId, targetDir);
        }
        if (configResult?.updated) {
          Log.info('[partitionsCloneCtr] restored card_config:', cardId, configResult.action);
        } else {
          Log.info('[partitionsCloneCtr] no card_config.json to restore:', cardId, configResult?.reason);
        }
      } catch (error) {
        Log.warn('[partitionsCloneCtr] restore card_config failed:', error?.message || error);
      }

      const hasSkipped = skipped.length > 0;
      const restoredAt = Date.now();
      const restoreStatus = hasSkipped ? 'partial' : 'success';
      const successMessage = hasSkipped
        ? '还原成功，但部分文件不能还原，如失败，请重启还原。'
        : '还原成功';
      try {
        await saveRestoreRecord({
          cardId,
          platform,
          status: restoreStatus,
          cloudVersion,
          cloudRecordId: recordId,
          restoredAt,
          skippedCount: skipped.length,
          skippedFiles: skipped,
          message: successMessage,
        });
      } catch (saveError) {
        Log.warn('[partitionsCloneCtr] saveRestoreRecord failed:', saveError?.message || saveError);
      }
      pushCloneProgress({
        cardId,
        platform,
        phase: hasSkipped ? 'restore_partial' : 'restore_done',
        status: hasSkipped ? 'restore_partial' : 'restore_done',
        message: successMessage,
        skippedCount: skipped.length,
        skippedFiles: skipped.slice(0, 200),
        copiedFiles: copied,
        cardInserted: !!cardInsertResult?.inserted,
        partitionDir: resolveTargetPartitionDir(cardId),
        restoreStatus,
        restoreVersion: cloudVersion,
        restoredAt,
      });
      restoreFinished = true;
      await clearPipelineJob('restore', cardId);
    } finally {
      removePathSafe(tempRoot);
      // 还原成功（含部分跳过）后删除下载包及临时文件
      if (restoreFinished) {
        await cleanupRestoreDownloadFiles(downloadTask, zipPath);
      }
    }
  }

  /**
   * 登录后续跑被中断的克隆/还原流水线（本地步骤重跑；上传/下载复用已有续传）。
   */
  async resumeInterruptedPipelines() {
    const jobs = listRunningPipelineJobs();
    const resumed = [];
    const skipped = [];

    for (const job of jobs) {
      const cardId = normalizeText(job.card_id || job.cardId);
      const jobType = normalizeText(job.job_type || job.jobType);
      const phase = normalizeText(job.phase);
      const platform = normalizeText(job.platform);
      const cardName = normalizeText(job.card_name || job.cardName);
      const recordId = Number(job.record_id || job.recordId) || 0;
      const cloudVersion = job.cloud_version == null
        ? (job.cloudVersion == null ? '' : String(job.cloudVersion))
        : String(job.cloud_version);
      const zipPath = normalizeText(job.zip_path || job.zipPath);
      const refTaskId = normalizeText(job.ref_task_id || job.refTaskId);

      if (!cardId || !jobType) {
        skipped.push({ cardId, jobType, reason: 'invalid_job' });
        continue;
      }

      try {
        if (jobType === 'clone') {
          if (activeCloneMap.get(cardId)) {
            skipped.push({ cardId, jobType, reason: 'already_active' });
            continue;
          }

          if (phase === 'upload') {
            const uploadCtr = getUploadController(this.ctx);
            let taskId = refTaskId;
            if (!taskId) {
              const latest = findLatestUploadTaskForCard(cardId);
              taskId = normalizeText(latest?.task_id || latest?.taskId);
            }

            if (taskId) {
              // 后台等待已有上传任务（auto-resume 会先拉起传输层）
              if (!activeCloneMap.get(cardId)) {
                activeCloneMap.set(cardId, true);
                setImmediate(() => {
                  (async () => {
                    let gotSlot = false;
                    try {
                      await acquireCloneSlot();
                      gotSlot = true;
                      pushCloneProgress({
                        cardId,
                        platform,
                        phase: 'uploading',
                        status: 'uploading',
                        message: '续传上传中…',
                        uploadTaskId: taskId,
                      });
                      await waitForUploadTask(uploadCtr, taskId, (task) => {
                        pushCloneProgress({
                          cardId,
                          platform,
                          phase: 'uploading',
                          status: 'uploading',
                          message: '续传上传中…',
                          uploadTaskId: taskId,
                          uploadTask: task,
                        });
                      });
                      await clearPipelineJob('clone', cardId);
                      pushCloneProgress({
                        cardId,
                        platform,
                        phase: 'clone_done',
                        status: 'completed',
                        message: '克隆完成',
                        uploadTaskId: taskId,
                      });
                    } catch (error) {
                      const msg = error?.message || '上传失败';
                      if (msg.includes('上传已取消') || msg.includes('已取消')) {
                        await clearPipelineJob('clone', cardId);
                        return;
                      }
                      Log.error('[partitionsCloneCtr] resume clone upload failed:', error);
                      await clearPipelineJob('clone', cardId);
                      pushCloneProgress({
                        cardId,
                        platform,
                        phase: 'error',
                        status: 'error',
                        message: msg,
                        uploadTaskId: taskId,
                      });
                    } finally {
                      if (gotSlot) releaseCloneSlot();
                      activeCloneMap.delete(cardId);
                    }
                  })();
                });
                resumed.push({ cardId, jobType, phase: 'upload', action: 'wait_upload' });
                continue;
              }
            }

            // 无上传任务：若 zip 还在则只续传上传，否则整段重跑
            if (zipPath && fs.existsSync(zipPath)) {
              activeCloneMap.set(cardId, true);
              setImmediate(() => {
                (async () => {
                  let gotSlot = false;
                  try {
                    await acquireCloneSlot();
                    gotSlot = true;
                    await upsertPipelineJob({
                      cardId,
                      jobType: 'clone',
                      platform,
                      phase: 'upload',
                      status: 'running',
                      zipPath,
                    });
                    pushCloneProgress({
                      cardId,
                      platform,
                      phase: 'uploading',
                      status: 'uploading',
                      message: '续传上传中…',
                      zipPath,
                    });
                    const uploadCtr = getUploadController(this.ctx);
                    const uploadRes = await uploadCtr.startUpload({
                      filePath: zipPath,
                      fileName: path.basename(zipPath),
                      contentType: 'application/zip',
                      businessId: cardId,
                      recordType: CLONE_RECORD_TYPE,
                    });
                    if (!uploadRes?.status) {
                      throw new Error(uploadRes?.message || '启动上传失败');
                    }
                    const uploadTaskId = normalizeText(uploadRes?.data?.taskId);
                    if (!uploadTaskId) throw new Error('上传任务创建失败');
                    await upsertPipelineJob({
                      cardId,
                      jobType: 'clone',
                      platform,
                      phase: 'upload',
                      status: 'running',
                      zipPath,
                      refTaskId: uploadTaskId,
                    });
                    await waitForUploadTask(uploadCtr, uploadTaskId);
                    await clearPipelineJob('clone', cardId);
                    pushCloneProgress({
                      cardId,
                      platform,
                      phase: 'clone_done',
                      status: 'completed',
                      message: '克隆完成',
                      uploadTaskId,
                    });
                  } catch (error) {
                    const msg = error?.message || '上传失败';
                    if (msg.includes('上传已取消') || msg.includes('已取消')) {
                      await clearPipelineJob('clone', cardId);
                      return;
                    }
                    Log.error('[partitionsCloneCtr] resume clone from zip failed:', error);
                    await clearPipelineJob('clone', cardId);
                    pushCloneProgress({
                      cardId,
                      platform,
                      phase: 'error',
                      status: 'error',
                      message: msg,
                      zipPath,
                    });
                  } finally {
                    if (gotSlot) releaseCloneSlot();
                    activeCloneMap.delete(cardId);
                  }
                })();
              });
              resumed.push({ cardId, jobType, phase: 'upload', action: 'upload_zip' });
              continue;
            }

            const res = await this.startClone({ cardId, platform });
            if (res?.status) {
              resumed.push({ cardId, jobType, phase: 'backup', action: 'restart_clone' });
            } else {
              skipped.push({ cardId, jobType, reason: res?.message || 'start_failed' });
            }
            continue;
          }

          // backup 或未知 phase：整段重跑
          const res = await this.startClone({ cardId, platform });
          if (res?.status) {
            resumed.push({ cardId, jobType, phase: phase || 'backup', action: 'restart_clone' });
          } else {
            skipped.push({ cardId, jobType, reason: res?.message || 'start_failed' });
          }
          continue;
        }

        if (jobType === 'restore') {
          if (activeRestoreMap.get(cardId)) {
            skipped.push({ cardId, jobType, reason: 'already_active' });
            continue;
          }
          if (!recordId) {
            await clearPipelineJob('restore', cardId);
            skipped.push({ cardId, jobType, reason: 'missing_record_id' });
            continue;
          }

          if (phase === 'apply' && zipPath && fs.existsSync(zipPath)) {
            activeRestoreMap.set(cardId, true);
            setImmediate(() => {
              this._applyRestoreFromZip({
                cardId,
                platform,
                cardName,
                recordId,
                cloudVersion,
                zipPath,
                downloadTaskId: refTaskId,
              }).catch(async (error) => {
                Log.error('[partitionsCloneCtr] resume restore apply failed:', error);
                await clearPipelineJob('restore', cardId);
                pushCloneProgress({
                  cardId,
                  platform,
                  phase: 'restore_error',
                  status: 'restore_error',
                  message: error?.message || '还原失败',
                });
              }).finally(() => {
                activeRestoreMap.delete(cardId);
              });
            });
            resumed.push({ cardId, jobType, phase: 'apply', action: 'apply_zip' });
            continue;
          }

          // download 阶段：有下载任务则等待完成后 apply；否则重新 startRestore
          if (phase === 'download' && refTaskId) {
            activeRestoreMap.set(cardId, true);
            setImmediate(() => {
              (async () => {
                try {
                  const downloadCtr = getDownloadController(this.ctx);
                  pushCloneProgress({
                    cardId,
                    platform,
                    phase: 'restoring_download',
                    status: 'restoring',
                    message: '续传下载中…',
                    downloadTaskId: refTaskId,
                  });
                  const downloadTask = await waitForDownloadTask(downloadCtr, refTaskId, (task) => {
                    pushCloneProgress({
                      cardId,
                      platform,
                      phase: 'restoring_download',
                      status: 'restoring',
                      message: '续传下载中…',
                      downloadTaskId: refTaskId,
                      downloadedBytes: Number(task.downloadedBytes) || 0,
                      downloadTotalBytes: Number(task.fileSize) || 0,
                      percent: Number(task.percent) || 0,
                    });
                  });
                  const doneZip = normalizeText(downloadTask?.savePath);
                  if (!doneZip || !fs.existsSync(doneZip)) {
                    throw new Error('下载文件不存在');
                  }
                  await this._applyRestoreFromZip({
                    cardId,
                    platform,
                    cardName,
                    recordId,
                    cloudVersion,
                    zipPath: doneZip,
                    downloadTask,
                    downloadTaskId: refTaskId,
                  });
                } catch (error) {
                  Log.error('[partitionsCloneCtr] resume restore download failed:', error);
                  await clearPipelineJob('restore', cardId);
                  pushCloneProgress({
                    cardId,
                    platform,
                    phase: 'restore_error',
                    status: 'restore_error',
                    message: error?.message || '还原失败',
                  });
                } finally {
                  activeRestoreMap.delete(cardId);
                }
              })();
            });
            resumed.push({ cardId, jobType, phase: 'download', action: 'wait_download' });
            continue;
          }

          const res = await this.startRestore({
            cardId,
            platform,
            cardName,
            recordId,
            cloudVersion,
            confirmed: true,
          });
          if (res?.status && !res?.needConfirm) {
            resumed.push({ cardId, jobType, phase: phase || 'download', action: 'restart_restore' });
          } else {
            skipped.push({ cardId, jobType, reason: res?.message || 'start_failed' });
          }
          continue;
        }

        skipped.push({ cardId, jobType, reason: 'unknown_job_type' });
      } catch (error) {
        Log.warn('[partitionsCloneCtr] resume job failed:', cardId, error?.message || error);
        skipped.push({ cardId, jobType, reason: error?.message || 'error' });
      }
    }

    return {
      status: true,
      data: {
        total: jobs.length,
        resumed,
        skipped,
      },
    };
  }
}

PartitionsCloneCtrController.toString = () => '[class PartitionsCloneCtrController]';

module.exports = PartitionsCloneCtrController;
