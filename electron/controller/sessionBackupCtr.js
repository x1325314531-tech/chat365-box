'use strict';

const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { app, BrowserWindow, dialog, session } = require('electron');
const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { getConfigJsonStorage } = require('../lib/config-json-storage');
const { destroyView } = require('../service/window-support/view-manager');
const request = require('../utils/request');
const electronExtra = require('../lib/electron-extra');

const PACKAGE_DIR_NAME = 'chat365-session-package';
const PARTITION_SNAPSHOT_DIR = 'partition';
const MANIFEST_FILE_NAME = 'manifest.json';
const SESSION_CONFIG_FILE_NAME = 'session-config.json';
const COOKIES_FILE_NAME = 'cookies.json';
const CARD_FILE_NAME = 'card.json';
const CARD_CONFIG_FILE_NAME = 'card-config.json';
const EXCLUDED_PARTITION_DIRS = new Set([
  'Cache',
  'Code Cache',
  'GPUCache',
  'GrShaderCache',
  'DawnCache',
  'DawnGraphiteCache',
  'VideoDecodeStats',
]);
const RELAUNCH_REQUIRED_PLATFORMS = new Set(['telegram', 'whatsapp']);
const SESSION_BACKUP_UPLOAD_PROGRESS_CHANNEL = 'chat365-session-backup-upload-progress';
const SESSION_BACKUP_RESTORE_PROGRESS_CHANNEL = 'chat365-session-backup-restore-progress';

function normalizeText(value) {
  return String(value || '').trim();
}

function sanitizeFileName(value, fallback = 'session-backup') {
  const normalized = normalizeText(value).replace(/[\\/:*?"<>|]/g, '_');
  return normalized || fallback;
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function removePath(targetPath) {
  fs.rmSync(targetPath, { recursive: true, force: true });
}

function writeJson(filePath, data) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function readJsonIfExists(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    Log.warn('[sessionBackupCtr] readJsonIfExists failed:', filePath, error?.message || error);
    return fallback;
  }
}

function emitBackupUploadProgress(event, payload = {}) {
  try {
    event?.sender?.send?.(SESSION_BACKUP_UPLOAD_PROGRESS_CHANNEL, payload);
  } catch (error) {
    Log.warn('[sessionBackupCtr] emit upload progress failed:', error?.message || error);
  }
}

async function getBackupPresignedUrl({ sessionId, fileName, fileType, backupByteSize }) {
  const res = await request.post('/app/sessionBackup/presigned', {
    sessionId,
    fileName,
    fileType,
    backupByteSize,
  });
  if (res?.code !== 200 || !res?.data?.uploadUrl) {
    throw new Error(res?.msg || res?.message || '获取备份上传签名失败');
  }
  return res.data.uploadUrl;
}

function uploadFileToPresignedUrl({ uploadUrl, filePath, fileType, fileSize, onProgress }) {
  return new Promise((resolve, reject) => {
    const url = new URL(uploadUrl);
    const client = url.protocol === 'http:' ? http : https;
    const req = client.request(
      url,
      {
        method: 'PUT',
        headers: {
          'Content-Type': fileType,
          'Content-Length': fileSize,
        },
        timeout: 10 * 60 * 1000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode >= 200 && res.statusCode < 300) {
            onProgress?.({ loaded: fileSize, total: fileSize, percent: 100 });
            resolve({ statusCode: res.statusCode, body });
            return;
          }
          reject(new Error(`备份文件上传失败，HTTP ${res.statusCode}${body ? `：${body}` : ''}`));
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('备份文件上传超时'));
    });
    req.on('error', reject);

    let loaded = 0;
    const fileStream = fs.createReadStream(filePath);
    fileStream.on('data', (chunk) => {
      loaded += chunk.length;
      onProgress?.({
        loaded,
        total: fileSize,
        percent: fileSize ? Math.min(99, Math.floor((loaded / fileSize) * 100)) : 0,
      });
      if (!req.write(chunk)) {
        fileStream.pause();
      }
    });
    req.on('drain', () => fileStream.resume());
    fileStream.on('end', () => req.end());
    fileStream.on('error', (error) => {
      req.destroy(error);
      reject(error);
    });
  });
}

function emitBackupRestoreProgress(event, payload = {}) {
  try {
    event?.sender?.send?.(SESSION_BACKUP_RESTORE_PROGRESS_CHANNEL, payload);
  } catch (error) {
    Log.warn('[sessionBackupCtr] emit restore progress failed:', error?.message || error);
  }
}

function downloadFileToPath({ fileUrl, filePath, onProgress }) {
  return new Promise((resolve, reject) => {
    const url = new URL(fileUrl);
    const client = url.protocol === 'http:' ? http : https;
    const req = client.get(url, { timeout: 10 * 60 * 1000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        downloadFileToPath({ fileUrl: new URL(res.headers.location, url).toString(), filePath, onProgress })
          .then(resolve)
          .catch(reject);
        res.resume();
        return;
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          reject(new Error(`备份文件下载失败，HTTP ${res.statusCode}${body ? `：${body}` : ''}`));
        });
        return;
      }

      ensureDir(path.dirname(filePath));
      const writer = fs.createWriteStream(filePath);
      const total = Number(res.headers['content-length']) || 0;
      let loaded = 0;
      res.on('data', (chunk) => {
        loaded += chunk.length;
        onProgress?.({
          loaded,
          total,
          percent: total ? Math.min(99, Math.floor((loaded / total) * 100)) : 0,
        });
      });
      res.pipe(writer);
      writer.on('finish', () => {
        writer.close(() => {
          const size = fs.existsSync(filePath) ? fs.statSync(filePath).size : loaded;
          onProgress?.({ loaded: size, total: total || size, percent: 100 });
          resolve(filePath);
        });
      });
      writer.on('error', reject);
    });
    req.on('timeout', () => {
      req.destroy(new Error('备份文件下载超时'));
    });
    req.on('error', reject);
  });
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

function compressDirectoryToZip(sourceDir, zipPath) {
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
  runPowerShell(command, '压缩导出包失败', { timeout: 15 * 60 * 1000 });
}

function extractZipToDirectory(zipPath, targetDir) {
  const command = `Expand-Archive -LiteralPath ${toPowerShellLiteral(zipPath)} -DestinationPath ${toPowerShellLiteral(targetDir)} -Force`;
  runPowerShell(command, '解压导入包失败');
}

function getPartitionDirCandidates(cardId) {
  const userDataPath = app.getPath('userData');
  const safeCardId = normalizeText(cardId);
  return [
    path.join(userDataPath, 'Partitions', safeCardId),
    path.join(userDataPath, 'Partitions', encodeURIComponent(`persist:${safeCardId}`)),
    path.join(userDataPath, 'Partitions', `persist_${safeCardId}`),
  ];
}

function resolveExistingPartitionDir(cardId) {
  return getPartitionDirCandidates(cardId).find((candidate) => fs.existsSync(candidate)) || '';
}

function resolveTargetPartitionDir(cardId) {
  return getPartitionDirCandidates(cardId)[0];
}

function isSkippablePartitionEntry(sourcePath) {
  const normalizedPath = String(sourcePath || '');
  const pathSegments = normalizedPath.split(/[\\/]+/).filter(Boolean);
  if (pathSegments.some((segment) => EXCLUDED_PARTITION_DIRS.has(segment))) return true;
  const baseName = path.basename(sourcePath);
  if (baseName === 'LOCK' || baseName === 'SingletonLock') return true;
  if (baseName.startsWith('Cookies')) return true;
  return false;
}

function isIgnorableCopyError(error) {
  const code = String(error?.code || '').toUpperCase();
  return code === 'EBUSY' || code === 'EPERM' || code === 'UNKNOWN';
}

function copyDirectorySafe(sourceDir, destinationDir, options = {}) {
  const { skipPartitionEntries = false, resetDestination = true } = options;
  if (!sourceDir || !fs.existsSync(sourceDir)) return false;

  const copyEntry = (currentSource, currentTarget) => {
    if (skipPartitionEntries && isSkippablePartitionEntry(currentSource)) {
      return;
    }

    const stat = fs.statSync(currentSource);
    if (stat.isDirectory()) {
      ensureDir(currentTarget);
      const children = fs.readdirSync(currentSource);
      for (const child of children) {
        copyEntry(path.join(currentSource, child), path.join(currentTarget, child));
      }
      return;
    }

    ensureDir(path.dirname(currentTarget));
    try {
      fs.copyFileSync(currentSource, currentTarget);
    } catch (error) {
      if (isIgnorableCopyError(error)) {
        Log.warn('[sessionBackupCtr] skip locked file while copying snapshot:', currentSource, error?.message || error);
        return;
      }
      throw error;
    }
  };

  if (resetDestination) {
    removePath(destinationDir);
  }
  ensureDir(destinationDir);
  copyEntry(sourceDir, destinationDir);
  return true;
}

function copyPartitionSnapshot(sourceDir, destinationDir) {
  return copyDirectorySafe(sourceDir, destinationDir, { skipPartitionEntries: true, resetDestination: true });
}

function copyDirectory(sourceDir, destinationDir) {
  return copyDirectorySafe(sourceDir, destinationDir, { resetDestination: false });
}

function removeDirectoryContentsSafe(targetDir, options = {}) {
  const { skipPartitionEntries = false } = options;
  if (!targetDir || !fs.existsSync(targetDir)) return;

  const removeEntry = (entryPath) => {
    if (!fs.existsSync(entryPath)) return;
    if (skipPartitionEntries && isSkippablePartitionEntry(entryPath)) {
      return;
    }

    let stat;
    try {
      stat = fs.statSync(entryPath);
    } catch (error) {
      if (isIgnorableCopyError(error)) return;
      throw error;
    }

    if (stat.isDirectory()) {
      const children = fs.readdirSync(entryPath);
      for (const child of children) {
        removeEntry(path.join(entryPath, child));
      }
      try {
        fs.rmdirSync(entryPath);
      } catch (error) {
        if (isIgnorableCopyError(error) || error?.code === 'ENOTEMPTY') {
          Log.warn('[sessionBackupCtr] skip locked directory while cleaning snapshot target:', entryPath, error?.message || error);
          return;
        }
        throw error;
      }
      return;
    }

    try {
      fs.unlinkSync(entryPath);
    } catch (error) {
      if (isIgnorableCopyError(error)) {
        Log.warn('[sessionBackupCtr] skip locked file while cleaning snapshot target:', entryPath, error?.message || error);
        return;
      }
      throw error;
    }
  };

  try {
    const children = fs.readdirSync(targetDir);
    for (const child of children) {
      try {
        removeEntry(path.join(targetDir, child));
      } catch (error) {
        if (isIgnorableCopyError(error)) {
          Log.warn('[sessionBackupCtr] skip locked entry while cleaning partition root:', child, error?.message || error);
          continue;
        }
        throw error;
      }
    }
  } catch (error) {
    if (isIgnorableCopyError(error)) {
      Log.warn('[sessionBackupCtr] skip cleaning partition root due to locked file:', targetDir, error?.message || error);
      return;
    }
    throw error;
  }
}

function buildCookieSetDetails(cookie) {
  const domain = normalizeText(cookie?.domain).replace(/^\./, '');
  if (!domain) return null;
  const cookiePath = normalizeText(cookie?.path) || '/';
  const scheme = cookie?.secure ? 'https' : 'http';

  const details = {
    url: `${scheme}://${domain}${cookiePath.startsWith('/') ? cookiePath : `/${cookiePath}`}`,
    name: normalizeText(cookie?.name),
    value: cookie?.value ?? '',
    path: cookiePath,
    secure: Boolean(cookie?.secure),
    httpOnly: Boolean(cookie?.httpOnly),
    sameSite: cookie?.sameSite || 'unspecified',
  };

  if (cookie?.domain) {
    details.domain = cookie.domain;
  }

  if (Number.isFinite(cookie?.expirationDate) && !cookie?.session) {
    details.expirationDate = Number(cookie.expirationDate);
  }

  return details.name ? details : null;
}

async function flushPartitionData(partitionKey) {
  try {
    const partitionSession = session.fromPartition(partitionKey);
    if (typeof partitionSession.flushStorageData === 'function') {
      await partitionSession.flushStorageData();
    }
    if (partitionSession.cookies && typeof partitionSession.cookies.flushStore === 'function') {
      await partitionSession.cookies.flushStore();
    }
  } catch (error) {
    Log.warn('[sessionBackupCtr] flushPartitionData failed:', partitionKey, error?.message || error);
  }
}

async function captureCookies(partitionKey) {
  try {
    const partitionSession = session.fromPartition(partitionKey);
    return await partitionSession.cookies.get({});
  } catch (error) {
    Log.warn('[sessionBackupCtr] captureCookies failed:', partitionKey, error?.message || error);
    return [];
  }
}

async function restoreCookies(partitionKey, cookies = []) {
  if (!Array.isArray(cookies) || !cookies.length) return;
  const partitionSession = session.fromPartition(partitionKey);
  for (const cookie of cookies) {
    const details = buildCookieSetDetails(cookie);
    if (!details) continue;
    try {
      await partitionSession.cookies.set(details);
    } catch (error) {
      Log.warn('[sessionBackupCtr] restore cookie failed:', details.name, error?.message || error);
    }
  }
  if (partitionSession.cookies && typeof partitionSession.cookies.flushStore === 'function') {
    await partitionSession.cookies.flushStore();
  }
}

function getSessionConfigByCardId(cardId) {
  const configStorage = getConfigJsonStorage();
  const allSessionConfig = configStorage.getItem('aiSessionConfig') || {};
  return allSessionConfig[cardId] || null;
}

function saveSessionConfigByCardId(cardId, sessionConfig) {
  const configStorage = getConfigJsonStorage();
  const allSessionConfig = configStorage.getItem('aiSessionConfig') || {};
  if (sessionConfig == null) {
    delete allSessionConfig[cardId];
  } else {
    allSessionConfig[cardId] = sessionConfig;
  }
  configStorage.setItem('aiSessionConfig', allSessionConfig);
}

function resolveParentWindow(event) {
  const sender = event?.sender;
  if (sender && !sender.isDestroyed?.()) {
    const parentWindow = BrowserWindow.fromWebContents(sender);
    if (parentWindow && !parentWindow.isDestroyed()) {
      return parentWindow;
    }
  }
  return undefined;
}

async function prepareSessionForBackup(cardId) {
  const partitionKey = `persist:${cardId}`;
  await flushPartitionData(partitionKey);
  destroyView(cardId, { app, Log });
  await flushPartitionData(partitionKey);
}

function findPackageDirectory(extractRoot) {
  const directMatch = path.join(extractRoot, PACKAGE_DIR_NAME);
  if (fs.existsSync(path.join(directMatch, MANIFEST_FILE_NAME))) {
    return directMatch;
  }

  if (fs.existsSync(path.join(extractRoot, MANIFEST_FILE_NAME))) {
    return extractRoot;
  }

  const children = fs.existsSync(extractRoot) ? fs.readdirSync(extractRoot) : [];
  for (const child of children) {
    const childPath = path.join(extractRoot, child);
    if (fs.existsSync(path.join(childPath, MANIFEST_FILE_NAME))) {
      return childPath;
    }
  }

  return '';
}

async function restoreSessionBackupFromZip({ cardId, platform, zipPath }) {
  const tempRoot = path.join(os.tmpdir(), `chat365-session-import-${Date.now()}-${cardId}`);
  ensureDir(tempRoot);
  try {
    extractZipToDirectory(zipPath, tempRoot);

    const packageDir = findPackageDirectory(tempRoot);
    if (!packageDir) {
      throw new Error('导入包无效，缺少 manifest.json');
    }

    const manifest = readJsonIfExists(path.join(packageDir, MANIFEST_FILE_NAME), {});
    const sourcePlatform = normalizeText(manifest?.platform);
    if (sourcePlatform && sourcePlatform.toLowerCase() !== platform.toLowerCase()) {
      throw new Error(`导入包平台不匹配：当前会话是 ${platform}，导入包是 ${sourcePlatform}`);
    }

    await prepareSessionForBackup(cardId);

    const targetPartitionDir = resolveTargetPartitionDir(cardId);
    ensureDir(targetPartitionDir);
    removeDirectoryContentsSafe(targetPartitionDir, { skipPartitionEntries: true });

    const sourcePartitionDir = path.join(packageDir, PARTITION_SNAPSHOT_DIR);
    const hasPartitionSnapshot = copyDirectory(sourcePartitionDir, targetPartitionDir);

    const sessionConfig = readJsonIfExists(path.join(packageDir, SESSION_CONFIG_FILE_NAME), null);
    saveSessionConfigByCardId(cardId, sessionConfig);

    const cookies = readJsonIfExists(path.join(packageDir, COOKIES_FILE_NAME), []);
    await restoreCookies(`persist:${cardId}`, cookies);
    await flushPartitionData(`persist:${cardId}`);

    return {
      zipPath,
      sourceCardId: normalizeText(manifest?.cardId),
      requiresRelaunch: RELAUNCH_REQUIRED_PLATFORMS.has(platform.toLowerCase()),
      hasPartitionSnapshot,
      cookiesCount: Array.isArray(cookies) ? cookies.length : 0,
    };
  } finally {
    removePath(tempRoot);
  }
}

class SessionBackupCtrController extends Controller {
  constructor(ctx) {
    super(ctx);
  }

  async exportSessionBackup(args = {}, event) {
    const cardId = normalizeText(args.cardId);
    const platform = normalizeText(args.platform);
    const uploadId = normalizeText(args.uploadId);
    const backupSessionId = normalizeText(args.sessionId);
    if (!cardId || !platform) {
      return { status: false, message: 'cardId 和 platform 不能为空', data: null };
    }

    if (!backupSessionId) {
      return { status: false, message: '未找到后端 sessionId，无法上传会话备份', data: null };
    }

    const card = await app.sdb.selectOne('cards', { card_id: cardId, platform }) || await app.sdb.selectOne('cards', { card_id: cardId });
    if (!card) {
      return { status: false, message: '未找到会话信息', data: null };
    }

    const cardConfig = await app.sdb.selectOne('card_config', { card_id: cardId }) || null;
    const defaultFileName = sanitizeFileName(`${platform}-${card.card_name || cardId}-session-backup`, `${cardId}-session-backup`);
    const { canceled, filePath } = await dialog.showSaveDialog(resolveParentWindow(event), {
      title: '导出会话信息',
      defaultPath: `${defaultFileName}.zip`,
      filters: [
        { name: 'Chat365 Session Backup', extensions: ['zip'] },
      ],
    });

    if (canceled || !filePath) {
      return { status: false, message: '已取消导出', data: null };
    }

    const tempRoot = path.join(os.tmpdir(), `chat365-session-export-${Date.now()}-${cardId}`);
    const packageDir = path.join(tempRoot, PACKAGE_DIR_NAME);

    try {
      await prepareSessionForBackup(cardId);

      ensureDir(packageDir);
      const partitionKey = `persist:${cardId}`;
      const cookies = await captureCookies(partitionKey);
      const sourcePartitionDir = resolveExistingPartitionDir(cardId);
      const hasPartitionSnapshot = copyPartitionSnapshot(sourcePartitionDir, path.join(packageDir, PARTITION_SNAPSHOT_DIR));
      const sessionConfig = getSessionConfigByCardId(cardId);

      writeJson(path.join(packageDir, MANIFEST_FILE_NAME), {
        type: 'chat365-session-backup',
        version: 1,
        exportedAt: new Date().toISOString(),
        appVersion: app.getVersion(),
        platform,
        cardId,
        cardName: card.card_name || '',
        accountId: card.account_id || '',
        hasPartitionSnapshot,
        cookiesCount: cookies.length,
      });
      writeJson(path.join(packageDir, CARD_FILE_NAME), card);
      writeJson(path.join(packageDir, CARD_CONFIG_FILE_NAME), cardConfig);
      writeJson(path.join(packageDir, COOKIES_FILE_NAME), cookies);
      writeJson(path.join(packageDir, SESSION_CONFIG_FILE_NAME), sessionConfig);

      removePath(filePath);
      compressDirectoryToZip(packageDir, filePath);
      if (!fs.existsSync(filePath)) {
        throw new Error('导出压缩包生成失败，未找到目标文件');
      }
      const zipStats = fs.statSync(filePath);
      if (!zipStats.size) {
        throw new Error('导出压缩包生成失败，文件大小为 0');
      }

      const fileName = path.basename(filePath);
      const fileType = 'application/zip';
      emitBackupUploadProgress(event, {
        uploadId,
        cardId,
        sessionId: backupSessionId,
        phase: 'presigned',
        percent: 0,
        loaded: 0,
        total: zipStats.size,
        fileName,
      });
      const uploadUrl = await getBackupPresignedUrl({
        sessionId: backupSessionId,
        fileName,
        fileType,
        backupByteSize: zipStats.size,
      });
      emitBackupUploadProgress(event, {
        uploadId,
        cardId,
        sessionId: backupSessionId,
        phase: 'uploading',
        percent: 0,
        loaded: 0,
        total: zipStats.size,
        fileName,
      });
      await uploadFileToPresignedUrl({
        uploadUrl,
        filePath,
        fileType,
        fileSize: zipStats.size,
        onProgress: (progress) => emitBackupUploadProgress(event, {
          uploadId,
          cardId,
          sessionId: backupSessionId,
          phase: 'uploading',
          fileName,
          ...progress,
        }),
      });
      emitBackupUploadProgress(event, {
        uploadId,
        cardId,
        sessionId: backupSessionId,
        phase: 'done',
        percent: 100,
        loaded: zipStats.size,
        total: zipStats.size,
        fileName,
      });

      return {
        status: true,
        message: '会话信息备份并上传成功',
        data: {
          filePath,
          fileName,
          fileSize: zipStats.size,
          sessionId: backupSessionId,
          uploaded: true,
          hasPartitionSnapshot,
          cookiesCount: cookies.length,
        },
      };
    } catch (error) {
      Log.error('[sessionBackupCtr] exportSessionBackup failed:', error);
      return {
        status: false,
        message: error?.message || '导出会话信息失败',
        data: null,
      };
    } finally {
      removePath(tempRoot);
    }
  }

  async importSessionBackup(args = {}, event) {
    const cardId = normalizeText(args.cardId);
    const platform = normalizeText(args.platform);
    if (!cardId || !platform) {
      return { status: false, message: 'cardId 和 platform 不能为空', data: null };
    }

    const { canceled, filePaths } = await dialog.showOpenDialog(resolveParentWindow(event), {
      title: '导入会话信息',
      properties: ['openFile'],
      filters: [
        { name: 'Chat365 Session Backup', extensions: ['zip'] },
      ],
    });

    if (canceled || !Array.isArray(filePaths) || !filePaths[0]) {
      return { status: false, message: '已取消导入', data: null };
    }

    const zipPath = filePaths[0];
    const tempRoot = path.join(os.tmpdir(), `chat365-session-import-${Date.now()}-${cardId}`);

    try {
      ensureDir(tempRoot);
      extractZipToDirectory(zipPath, tempRoot);

      const packageDir = findPackageDirectory(tempRoot);
      if (!packageDir) {
        throw new Error('导入包无效，缺少 manifest.json');
      }

      const manifest = readJsonIfExists(path.join(packageDir, MANIFEST_FILE_NAME), {});
      const sourcePlatform = normalizeText(manifest?.platform);
      if (sourcePlatform && sourcePlatform.toLowerCase() !== platform.toLowerCase()) {
        throw new Error(`导入包平台不匹配：当前会话是 ${platform}，导入包是 ${sourcePlatform}`);
      }
      
      await prepareSessionForBackup(cardId);

      const targetPartitionDir = resolveTargetPartitionDir(cardId);
      ensureDir(targetPartitionDir);
      removeDirectoryContentsSafe(targetPartitionDir, { skipPartitionEntries: true });

      const sourcePartitionDir = path.join(packageDir, PARTITION_SNAPSHOT_DIR);
      const hasPartitionSnapshot = copyDirectory(sourcePartitionDir, targetPartitionDir);

      const sessionConfig = readJsonIfExists(path.join(packageDir, SESSION_CONFIG_FILE_NAME), null);
      saveSessionConfigByCardId(cardId, sessionConfig);

      const cookies = readJsonIfExists(path.join(packageDir, COOKIES_FILE_NAME), []);
      await restoreCookies(`persist:${cardId}`, cookies);
      await flushPartitionData(`persist:${cardId}`);

      return {
        status: true,
        message: '会话信息导入成功',
        data: {
          zipPath,
          sourceCardId: normalizeText(manifest?.cardId),
          requiresRelaunch: RELAUNCH_REQUIRED_PLATFORMS.has(platform.toLowerCase()),
          hasPartitionSnapshot,
          cookiesCount: Array.isArray(cookies) ? cookies.length : 0,
        },
      };
    } catch (error) {
      Log.error('[sessionBackupCtr] importSessionBackup failed:', error);
      return {
        status: false,
        message: error?.message || '导入会话信息失败',
        data: null,
      };
    } finally {
      removePath(tempRoot);
    }
  }

  async importSessionBackupFromUrl(args = {}, event) {
    const cardId = normalizeText(args.cardId);
    const platform = normalizeText(args.platform);
    const fileUrl = normalizeText(args.fileUrl);
    const backupId = normalizeText(args.backupId);
    const restoreId = normalizeText(args.restoreId);
    if (!cardId || !platform || !fileUrl) {
      return { status: false, message: 'cardId、platform 和 fileUrl 不能为空', data: null };
    }

    const tempRoot = path.join(os.tmpdir(), `chat365-session-remote-import-${Date.now()}-${cardId}`);
    const zipPath = path.join(tempRoot, `${sanitizeFileName(backupId || cardId, 'session-backup')}.zip`);

    try {
      emitBackupRestoreProgress(event, {
        restoreId,
        phase: 'download',
        percent: 25,
        message: '正在下载备份文件',
        backupId,
      });
      await downloadFileToPath({
        fileUrl,
        filePath: zipPath,
        onProgress: (progress) => emitBackupRestoreProgress(event, {
          restoreId,
          phase: 'download',
          message: '正在下载备份文件',
          backupId,
          loaded: progress.loaded,
          total: progress.total,
          percent: 25 + Math.floor((Number(progress.percent) || 0) * 0.45),
          downloadPercent: progress.percent,
        }),
      });
      if (!fs.existsSync(zipPath) || fs.statSync(zipPath).size <= 0) {
        throw new Error('备份文件下载失败，文件为空');
      }
      emitBackupRestoreProgress(event, {
        restoreId,
        phase: 'extract',
        percent: 72,
        message: '正在解压备份文件',
        backupId,
      });
      emitBackupRestoreProgress(event, {
        restoreId,
        phase: 'restore',
        percent: 84,
        message: '正在恢复会话数据',
        backupId,
      });
      const restoreData = await restoreSessionBackupFromZip({ cardId, platform, zipPath });
      emitBackupRestoreProgress(event, {
        restoreId,
        phase: 'done',
        percent: 100,
        message: '恢复完成，准备重启客户端',
        backupId,
      });
      return {
        status: true,
        message: '会话备份恢复成功',
        data: {
          ...restoreData,
          backupId,
        },
      };
    } catch (error) {
      Log.error('[sessionBackupCtr] importSessionBackupFromUrl failed:', error);
      return {
        status: false,
        message: error?.message || '远端会话备份恢复失败',
        data: null,
      };
    } finally {
      removePath(tempRoot);
    }
  }

  async restartApplication() {
    try {
      electronExtra.closeWindow = true;
      app.relaunch();
      app.exit(0);
      return { status: true, message: '软件正在重启', data: null };
    } catch (error) {
      Log.error('[sessionBackupCtr] restartApplication failed:', error);
      return {
        status: false,
        message: error?.message || '重启软件失败',
        data: null,
      };
    }
  }
}

SessionBackupCtrController.toString = () => '[class SessionBackupCtrController]';

module.exports = SessionBackupCtrController;
