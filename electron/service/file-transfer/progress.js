'use strict';

/**
 * 进度百分比：保留 1 位小数（如 75.0），满进度为整数 100。
 * 仅 completed=true 时允许返回 100，避免失败/续传任务误显示 100%。
 */
function calcPercent(done, total, completed = false) {
  const d = Number(done) || 0;
  const t = Number(total) || 0;
  if (!(t > 0)) return 0;
  if (completed || d >= t) {
    return completed ? 100 : 99.9;
  }
  const raw = (d / t) * 100;
  const oneDecimal = Math.min(99.9, Math.round(raw * 10) / 10);
  return Number(oneDecimal.toFixed(1));
}

/** 展示文案：100% 无小数，其余固定一位（含 0.0%） */
function formatPercentText(percent) {
  const n = Number(percent);
  if (!Number.isFinite(n) || n <= 0) return '0.0%';
  if (n >= 100) return '100%';
  return `${Number(n).toFixed(1)}%`;
}

module.exports = {
  calcPercent,
  formatPercentText,
};
