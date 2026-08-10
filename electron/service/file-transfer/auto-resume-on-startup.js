'use strict';

const { logger: Log } = require('ee-core/log');
const { app, net } = require('electron');

const RESUME_DELAY_MS = 5000;
const NETWORK_WATCH_INTERVAL_MS = 12000;

let timer = null;
let running = false;
let doneOnce = false;
let networkWatchTimer = null;
let networkWatchStarted = false;
let lastOnline = true;

async function resumePendingFileTransfers() {
  const FileUploadCtrController = require('../../controller/fileUploadCtr');
  const FileDownloadCtrController = require('../../controller/fileDownloadCtr');
  const uploadCtr = new FileUploadCtrController({});
  const downloadCtr = new FileDownloadCtrController({});

  const uploadRes = await uploadCtr.autoResumePending();
  const downloadRes = await downloadCtr.autoResumePending();

  let pipeline = null;
  try {
    const PartitionsCloneCtrController = require('../../controller/partitionsCloneCtr');
    const cloneCtr = new PartitionsCloneCtrController({});
    pipeline = await cloneCtr.resumeInterruptedPipelines();
  } catch (error) {
    Log.warn('[file-transfer] resumeInterruptedPipelines failed:', error?.message || error);
  }

  return {
    upload: uploadRes?.data || { resumed: [] },
    download: downloadRes?.data || { resumed: [] },
    pipeline: pipeline?.data || { resumed: [], skipped: [] },
    uploadOk: !!uploadRes?.status,
    downloadOk: !!downloadRes?.status,
    pipelineOk: pipeline ? !!pipeline.status : false,
  };
}

async function runResumePendingFileTransfers(reason = 'login') {
  if (!app.boxToken) {
    Log.info(`[file-transfer] skip auto-resume (${reason}): no boxToken yet`);
    return null;
  }
  if (running) return null;
  running = true;
  try {
    const result = await resumePendingFileTransfers();
    const uploadCount = Array.isArray(result?.upload?.resumed) ? result.upload.resumed.length : 0;
    const downloadCount = Array.isArray(result?.download?.resumed) ? result.download.resumed.length : 0;
    const pipelineCount = Array.isArray(result?.pipeline?.resumed) ? result.pipeline.resumed.length : 0;
    Log.info(
      `[file-transfer] auto-resume (${reason}): upload=${uploadCount}, download=${downloadCount}, pipeline=${pipelineCount}`
    );
    return result;
  } catch (error) {
    Log.warn('[file-transfer] auto-resume failed:', error?.message || error);
    return null;
  } finally {
    running = false;
  }
}

/**
 * 登录成功后延时 5 秒再续传未完成上传/下载，并续跑中断的克隆/还原流水线（同一次登录只排一次）。
 */
function scheduleResumeAfterLogin(delayMs = RESUME_DELAY_MS) {
  if (doneOnce) return;
  if (timer) clearTimeout(timer);
  const wait = Number(delayMs) > 0 ? Number(delayMs) : RESUME_DELAY_MS;
  timer = setTimeout(() => {
    timer = null;
    doneOnce = true;
    runResumePendingFileTransfers('login').catch(() => {});
    startNetworkAutoResumeWatcher();
  }, wait);
  Log.info(`[file-transfer] scheduled auto-resume after login in ${wait}ms`);
}

/**
 * 监听网络恢复：在线后立刻尝试续传；并周期性扫网络类 error 任务。
 */
function startNetworkAutoResumeWatcher() {
  if (networkWatchStarted) return;
  networkWatchStarted = true;
  try {
    lastOnline = !!net.isOnline();
  } catch (_) {
    lastOnline = true;
  }

  if (networkWatchTimer) clearInterval(networkWatchTimer);
  networkWatchTimer = setInterval(() => {
    let online = true;
    try {
      online = !!net.isOnline();
    } catch (_) {
      online = true;
    }
    if (online && !lastOnline) {
      Log.info('[file-transfer] network online, resume pending transfers');
      runResumePendingFileTransfers('network-online').catch(() => {});
    }
    lastOnline = online;
  }, NETWORK_WATCH_INTERVAL_MS);

  Log.info('[file-transfer] network auto-resume watcher started');
}

module.exports = {
  resumePendingFileTransfers,
  runResumePendingFileTransfers,
  scheduleResumeAfterLogin,
  startNetworkAutoResumeWatcher,
};
