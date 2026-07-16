'use strict';

const { logger: Log } = require('ee-core/log');
const request = require('./request');

const DEFAULT_FLUSH_INTERVAL_MS = 15000;
const DEFAULT_BATCH_SIZE = 20;
const DEFAULT_MAX_QUEUE_SIZE = 500;

let queue = [];
let flushTimer = null;
let flushing = false;
const recentLogMap = new Map();

function nowIso() {
  return new Date().toISOString();
}

function normalizeRecord(record = {}) {
  const type = String(record.type || 'CLIENT').trim().toUpperCase();
  const code = String(record.code || 'UNKNOWN').trim().slice(0, 128);
  const occurredAt = record.occurredAt || nowIso();
  const content = String(record.content || '').slice(0, 6000);
  const extra = record.extra && typeof record.extra === 'object' ? record.extra : {};
  const dedupeKey = String(record.dedupeKey || '').trim();
  const dedupeMs = Math.max(0, Number(record.dedupeMs) || 0);
  return { type, code, occurredAt, content, extra, dedupeKey, dedupeMs };
}

function shouldSkipByDedupe(item) {
  if (!item.dedupeKey || item.dedupeMs <= 0) return false;
  const now = Date.now();
  const hitAt = Number(recentLogMap.get(item.dedupeKey) || 0);
  if (hitAt && now - hitAt < item.dedupeMs) return true;
  recentLogMap.set(item.dedupeKey, now);
  if (recentLogMap.size > 2000) {
    const expireBefore = now - 10 * 60 * 1000;
    for (const [key, ts] of recentLogMap) {
      if (ts < expireBefore) recentLogMap.delete(key);
    }
  }
  return false;
}

function startClientLogUploader(options = {}) {
  if (flushTimer) return;
  const intervalMs = Math.max(3000, Number(options.flushIntervalMs) || DEFAULT_FLUSH_INTERVAL_MS);
  flushTimer = setInterval(() => {
    flushClientLogs().catch(() => {});
  }, intervalMs);
  if (typeof flushTimer.unref === 'function') flushTimer.unref();
}

function stopClientLogUploader() {
  if (!flushTimer) return;
  clearInterval(flushTimer);
  flushTimer = null;
}

function enqueueClientLog(record = {}) {
  const item = normalizeRecord(record);
  if (shouldSkipByDedupe(item)) return;
  queue.push(item);
  if (queue.length > DEFAULT_MAX_QUEUE_SIZE) {
    queue = queue.slice(queue.length - DEFAULT_MAX_QUEUE_SIZE);
  }
  startClientLogUploader();
}

async function uploadOne(item) {
  await request.post('/app/clientLogs', {
    logsType: item.type,
    logsContent: JSON.stringify({
      code: item.code,
      occurredAt: item.occurredAt,
      content: item.content,
      extra: item.extra,
    }),
  });
}

async function flushClientLogs(options = {}) {
  if (flushing || queue.length === 0) return;
  flushing = true;
  const batchSize = Math.max(1, Number(options.batchSize) || DEFAULT_BATCH_SIZE);
  const batch = queue.slice(0, batchSize);
  try {
    for (const item of batch) {
      try {
        await uploadOne(item);
      } catch (error) {
        Log.warn(`[ClientLogUploader] 上传失败: ${error.message}`);
      }
    }
    queue = queue.slice(batch.length);
  } finally {
    flushing = false;
  }
}

module.exports = {
  startClientLogUploader,
  stopClientLogUploader,
  enqueueClientLog,
  flushClientLogs,
};
