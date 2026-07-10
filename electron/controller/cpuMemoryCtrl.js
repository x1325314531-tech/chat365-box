'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { app, BrowserWindow } = require('electron');
const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { resolveMainWindow } = require('../lib/main-window');
const { destroyView } = require('../service/window-support/view-manager');

let performanceMonitorWin = null;
const APP_ICON_PATH = path.resolve(__dirname, '..', '..', 'public', 'images', 'logo.png');

function roundMetric(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const base = Math.pow(10, digits);
  return Math.round(n * base) / base;
}

function normalizeMetricMb(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  if (n > 1024 * 1024 * 16) return roundMetric(n / 1024 / 1024, 1);
  return roundMetric(n / 1024, 1);
}

function readViewVisible(view) {
  if (!view) return null;
  try {
    if (typeof view.getVisible === 'function') return view.getVisible();
  } catch (_) {}
  return null;
}

function isViewInMainWindowContentView(mainWin, view) {
  if (!mainWin?.contentView || !view || view.webContents?.isDestroyed()) return false;
  const children = Array.isArray(mainWin.contentView.children) ? mainWin.contentView.children : [];
  return children.includes(view);
}

function readCpuTimes() {
  return (os.cpus() || []).reduce((acc, cpu) => {
    const times = cpu?.times || {};
    const total = Object.values(times).reduce((sum, value) => sum + Number(value || 0), 0);
    acc.idle += Number(times.idle || 0);
    acc.total += total;
    return acc;
  }, { idle: 0, total: 0 });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function sampleSystemCpuUsage(sampleMs = 300) {
  const before = readCpuTimes();
  await sleep(sampleMs);
  const after = readCpuTimes();
  const idleDiff = after.idle - before.idle;
  const totalDiff = after.total - before.total;
  if (!(totalDiff > 0)) return null;
  return roundMetric((1 - (idleDiff / totalDiff)) * 100, 1);
}

function describeMemoryAbnormal(workingSetMb, privateBytesMb) {
  if (workingSetMb != null && workingSetMb >= 1200) return '是，高风险';
  if (workingSetMb != null && workingSetMb >= 700) return '是，较高';
  if (privateBytesMb != null && privateBytesMb >= 600) return '是，较高';
  if (workingSetMb != null && workingSetMb >= 400) return '有压力';
  return '否';
}

function describeCpuAbnormal(cpuPercent, waiting) {
  if (cpuPercent == null) return '未知';
  if (cpuPercent >= 80) return waiting ? '是，高风险，疑似加载卡顿' : '是，高风险';
  if (cpuPercent >= 40) return waiting ? '是，较高，疑似加载卡顿' : '是，较高';
  if (cpuPercent >= 20) return waiting ? '有压力，且在等待响应' : '有压力';
  return waiting ? '否，但当前在等待响应' : '否';
}

function sumFiniteNumbers(values) {
  return values.reduce((acc, item) => {
    const n = Number(item);
    return Number.isFinite(n) ? acc + n : acc;
  }, 0);
}

function buildRiskSummary({ exists, destroyed, cpuPercent, primaryMemoryMb, visible, waiting }) {
  const reasons = [];
  let score = 0;
  if (!exists) {
    score += 100;
    reasons.push('会话未运行');
  } else if (destroyed) {
    score += 100;
    reasons.push('WebContents 已销毁');
  }
  if (cpuPercent != null) {
    if (cpuPercent >= 80) {
      score += 90;
      reasons.push(`CPU 偏高 ${cpuPercent}%`);
    } else if (cpuPercent >= 40) {
      score += 55;
      reasons.push(`CPU 较高 ${cpuPercent}%`);
    } else if (cpuPercent >= 20) {
      score += 25;
      reasons.push(`CPU 有压力 ${cpuPercent}%`);
    }
  }
  if (primaryMemoryMb != null) {
    if (primaryMemoryMb >= 1200) {
      score += 85;
      reasons.push(`内存占用很高 ${primaryMemoryMb} MB`);
    } else if (primaryMemoryMb >= 700) {
      score += 55;
      reasons.push(`内存占用较高 ${primaryMemoryMb} MB`);
    } else if (primaryMemoryMb >= 400) {
      score += 25;
      reasons.push(`内存占用偏高 ${primaryMemoryMb} MB`);
    }
  }
  if (visible === false && cpuPercent != null && cpuPercent >= 20) {
    score += 20;
    reasons.push('后台会话仍有明显 CPU 占用');
  }
  if (waiting) {
    score += 20;
    reasons.push('正在等待网络响应');
  }

  let level = '正常';
  let summary = '当前未见明显卡顿风险';
  if (score >= 120) {
    level = '高风险';
    summary = '疑似高负载或异常，容易卡顿';
  } else if (score >= 70) {
    level = '中风险';
    summary = '负载偏高，建议重点关注';
  } else if (score >= 25) {
    level = '关注';
    summary = '有一定压力，暂未达到高风险';
  }
  return { score, level, summary, reasons };
}

function buildPerformanceMonitorWindowUrl(rawUrl) {
  const currentUrl = String(rawUrl || '').trim();
  if (!currentUrl) return '';
  const hashIndex = currentUrl.indexOf('#');
  const baseUrl = hashIndex >= 0 ? currentUrl.slice(0, hashIndex) : currentUrl;
  const standalonePath = 'src/standalone/performance-monitor.html?standalone=1';
  if (/\/index\.html$/i.test(baseUrl)) {
    return `${baseUrl.replace(/\/index\.html$/i, `/${standalonePath}`)}`;
  }
  if (/\/$/i.test(baseUrl)) {
    return `${baseUrl}${standalonePath}`;
  }
  return `${baseUrl}/${standalonePath}`;
}

/**
 * 性能监控 IPC。
 * ee-core 按文件名注册 IPC：cpuMemoryCtrl.js → controller.cpuMemoryCtrl.*
 */
class CpuMemoryCtrlController extends Controller {
  async openPerformanceMonitorWindow(args = {}, event) {
    try {
      const mainWin = resolveMainWindow();
      const sourceUrl = event?.sender?.getURL?.() || mainWin?.webContents?.getURL?.() || '';
      const targetUrl = buildPerformanceMonitorWindowUrl(sourceUrl);
      fs.appendFileSync('D:\\T-事件.txt', `${new Date().toLocaleString()}#${String(targetUrl || '')}\r\n`, 'utf8');
      console.log('targetUrl:', targetUrl);
      
      if (!targetUrl) {
        return { status: false, message: '未能获取性能监控页面地址', data: null };
      }

      if (performanceMonitorWin && !performanceMonitorWin.isDestroyed()) {
        const currentUrl = performanceMonitorWin.webContents?.getURL?.() || '';
        if (currentUrl !== targetUrl) {
          await performanceMonitorWin.loadURL(targetUrl);
        }
        if (performanceMonitorWin.isMinimized()) performanceMonitorWin.restore();
        performanceMonitorWin.show();
        performanceMonitorWin.focus();
        return { status: true, message: '独立窗口已打开', data: { reused: true } };
      }

      const parentBounds = mainWin?.getBounds?.() || { x: 120, y: 120, width: 1400, height: 780 };
      const width = 1180;
      const height = 820;
      const x = Math.max(0, Math.floor(parentBounds.x + (parentBounds.width - width) / 2));
      const y = Math.max(0, Math.floor(parentBounds.y + (parentBounds.height - height) / 2));

      performanceMonitorWin = new BrowserWindow({
        width,
        height,
        x,
        y,
        minWidth: 980,
        minHeight: 700,
        show: false,
        backgroundColor: '#f5f7fa',
        autoHideMenuBar: true,
        title: '性能监控',
        icon: APP_ICON_PATH,
        webPreferences: {
          contextIsolation: false,
          nodeIntegration: true,
          devTools: true,
        },
      });

      performanceMonitorWin.on('closed', () => {
        performanceMonitorWin = null;
      });

      await performanceMonitorWin.loadURL(targetUrl);
      performanceMonitorWin.show();
      performanceMonitorWin.focus();
      return { status: true, message: '独立窗口已打开', data: { reused: false } };
    } catch (error) {
      Log.error('openPerformanceMonitorWindow error:', error);
      if (performanceMonitorWin && !performanceMonitorWin.isDestroyed()) {
        performanceMonitorWin.close();
      }
      performanceMonitorWin = null;
      return { status: false, message: error.message || '打开独立窗口失败', data: null };
    }
  }

  async getPerformanceMonitorSnapshot(args = {}) {
    try {
      const [allCards, cpuPercent] = await Promise.all([
        app.sdb.select('cards', {}),
        sampleSystemCpuUsage(320),
      ]);
      const mainWin = resolveMainWindow();
      const appMetrics = typeof app.getAppMetrics === 'function' ? app.getAppMetrics() : [];
      const appMetricsByPid = new Map(appMetrics.map(item => [item?.pid, item]));
      const activeViewId = app.__chat365_activeViewId ?? null;
      const runningCardIds = Array.from(app.viewsMap?.keys?.() || []).map(id => String(id || '').trim()).filter(Boolean);
      const allCardsMap = new Map((allCards || []).map(card => [String(card?.card_id || '').trim(), card]));

      const sessions = await Promise.all(runningCardIds.map(async (cardId) => {
        const card = allCardsMap.get(cardId) || { card_id: cardId, card_name: cardId, platform: '' };
        const view = cardId ? app.viewsMap?.get(cardId) : null;
        const baseInfo = {
          platform: String(card?.platform || '').trim() || '未知平台',
          cardId,
          cardName: String(card?.card_name || '').trim() || cardId,
          url: '',
          pid: null,
          visible: null,
          isActiveView: false,
          isLoading: null,
          isWaitingForResponse: null,
          webContentsId: null,
          inMainWindow: false,
          cpuPercent: null,
          workingSetMb: null,
          peakWorkingSetMb: null,
          privateBytesMb: null,
          sharedBytesMb: null,
          residentSetMb: null,
          processPrivateMb: null,
          processSharedMb: null,
          partition: cardId ? `persist:${cardId}` : '',
          title: '',
          bounds: null,
          memoryNote: {
            当前内存: '-',
            历史峰值: '-',
            独占内存: '-',
            是否异常: '否',
          },
          cpuNote: {
            当前CPU: '-',
            是否异常: '未知',
            是否疑似卡顿: '否',
          },
          resourceUsage: null,
          risk: {
            score: 100,
            level: '未运行',
            summary: '当前会话未运行',
            reasons: ['会话未运行'],
          },
          actionEnabled: {
            show: false,
            hide: false,
            destroy: false,
          },
        };

        if (!view) return baseInfo;
        if (view.webContents?.isDestroyed()) {
          return {
            ...baseInfo,
            risk: {
              score: 100,
              level: '高风险',
              summary: 'WebContents 已销毁',
              reasons: ['WebContents 已销毁'],
            },
          };
        }

        const wc = view.webContents;
        const pid = typeof wc.getOSProcessId === 'function' ? wc.getOSProcessId() : null;
        const metric = pid != null ? (appMetricsByPid.get(pid) || null) : null;
        const waiting = !!(wc.isLoading?.() && wc.isWaitingForResponse?.());
        let processMemoryInfo = null;
        let resourceUsage = null;
        let bounds = null;
        try {
          if (typeof wc.getProcessMemoryInfo === 'function') {
            processMemoryInfo = await wc.getProcessMemoryInfo();
          }
        } catch (_) {}
        try {
          if (typeof wc.getResourceUsage === 'function') {
            resourceUsage = wc.getResourceUsage();
          }
        } catch (_) {}
        try {
          bounds = typeof view.getBounds === 'function' ? view.getBounds() : null;
        } catch (_) {}

        const workingSetMb = normalizeMetricMb(metric?.memory?.workingSetSize);
        const peakWorkingSetMb = normalizeMetricMb(metric?.memory?.peakWorkingSetSize);
        const privateBytesMb = normalizeMetricMb(metric?.memory?.privateBytes);
        const sharedBytesMb = normalizeMetricMb(metric?.memory?.sharedBytes);
        const processPrivateMb = normalizeMetricMb(processMemoryInfo?.private);
        const processSharedMb = normalizeMetricMb(processMemoryInfo?.shared);
        const residentSetMb = normalizeMetricMb(processMemoryInfo?.residentSet);
        const cpuValue = roundMetric(metric?.cpu?.percentCPUUsage ?? metric?.percentCPUUsage ?? metric?.cpuPercent, 1);
        const primaryMemoryMb = workingSetMb ?? residentSetMb ?? privateBytesMb ?? processPrivateMb;
        const risk = buildRiskSummary({
          exists: true,
          destroyed: false,
          cpuPercent: cpuValue,
          primaryMemoryMb,
          visible: readViewVisible(view),
          waiting,
        });

        return {
          ...baseInfo,
          url: wc.getURL?.() || '',
          pid,
          visible: readViewVisible(view),
          isActiveView: activeViewId === wc.id,
          isLoading: wc.isLoading?.() ?? null,
          isWaitingForResponse: wc.isWaitingForResponse?.() ?? null,
          webContentsId: wc.id,
          inMainWindow: isViewInMainWindowContentView(mainWin, view),
          cpuPercent: cpuValue,
          workingSetMb,
          peakWorkingSetMb,
          privateBytesMb,
          sharedBytesMb,
          residentSetMb,
          processPrivateMb,
          processSharedMb,
          title: wc.getTitle?.() || '',
          bounds,
          memoryNote: {
            当前内存: workingSetMb != null ? `${workingSetMb} MB` : '-',
            历史峰值: peakWorkingSetMb != null ? `${peakWorkingSetMb} MB` : '-',
            独占内存: privateBytesMb != null ? `${privateBytesMb} MB` : '-',
            是否异常: describeMemoryAbnormal(workingSetMb, privateBytesMb),
          },
          cpuNote: {
            当前CPU: cpuValue != null ? `${cpuValue}%` : '-',
            是否异常: describeCpuAbnormal(cpuValue, waiting),
            是否疑似卡顿: risk.score >= 120 ? '是' : (risk.score >= 70 ? '有风险' : '否'),
          },
          resourceUsage,
          risk,
          actionEnabled: {
            show: true,
            hide: true,
            destroy: true,
          },
        };
      }));

      sessions.sort((a, b) => {
        const diff = Number(b?.risk?.score || 0) - Number(a?.risk?.score || 0);
        if (diff !== 0) return diff;
        return String(a.cardName || a.cardId).localeCompare(String(b.cardName || b.cardId), 'zh-CN');
      });

      const totalMemoryMb = roundMetric(os.totalmem() / 1024 / 1024, 1);
      const freeMemoryMb = roundMetric(os.freemem() / 1024 / 1024, 1);
      const usedMemoryMb = totalMemoryMb != null && freeMemoryMb != null ? roundMetric(totalMemoryMb - freeMemoryMb, 1) : null;
      const usedMemoryPercent = totalMemoryMb > 0 && usedMemoryMb != null ? roundMetric((usedMemoryMb / totalMemoryMb) * 100, 1) : null;
      const sessionsMemoryMb = roundMetric(sumFiniteNumbers(
        sessions.map(item => item?.workingSetMb ?? item?.residentSetMb ?? item?.privateBytesMb)
      ), 1);
      const sessionsMemoryPercent = totalMemoryMb > 0 && sessionsMemoryMb != null
        ? roundMetric((sessionsMemoryMb / totalMemoryMb) * 100, 1)
        : null;
      const uniquePidMetrics = Array.from(new Set(sessions.map(item => item?.pid).filter(pid => pid != null)))
        .map(pid => appMetricsByPid.get(pid))
        .filter(Boolean);
      const appCpuPercent = roundMetric(sumFiniteNumbers(
        uniquePidMetrics.map(item => item?.cpu?.percentCPUUsage ?? item?.percentCPUUsage ?? item?.cpuPercent)
      ), 1);
      const topRisk = sessions[0] || null;

      return {
        status: true,
        message: 'ok',
        data: {
          timestamp: new Date().toISOString(),
          sessionsCount: sessions.length,
          hostSummary: {
            totalMemoryMb,
            freeMemoryMb,
            usedMemoryMb,
            usedMemoryPercent,
            cpuPercent,
            cpuStatus: describeCpuAbnormal(cpuPercent, false),
            runningSessions: sessions.filter(item => item.pid != null).length,
            visibleSessions: sessions.filter(item => item.visible === true).length,
            hiddenSessions: sessions.filter(item => item.visible === false).length,
            inMainWindowSessions: sessions.filter(item => item.inMainWindow).length,
          },
          memoryOverview: {
            系统总内存: totalMemoryMb != null ? `${totalMemoryMb} MB` : '-',
            会话总占用内存: sessionsMemoryMb != null ? `${sessionsMemoryMb} MB` : '-',
            占比: sessionsMemoryPercent != null ? `${sessionsMemoryPercent}%` : '-',
          },
          appSummary: {
            memoryMb: sessionsMemoryMb,
            memoryPercent: sessionsMemoryPercent,
            cpuPercent: appCpuPercent,
          },
          topRisk: topRisk
            ? {
                platform: topRisk.platform,
                cardId: topRisk.cardId,
                cardName: topRisk.cardName,
                pid: topRisk.pid,
                cpuPercent: topRisk.cpuPercent,
                workingSetMb: topRisk.workingSetMb,
                risk: topRisk.risk,
              }
            : null,
          sessions,
        },
      };
    } catch (error) {
      Log.error('getPerformanceMonitorSnapshot error:', error);
      return { status: false, message: error.message || '获取性能快照失败', data: null };
    }
  }

  async setSessionVisibility(args = {}) {
    try {
      const cardId = String(args?.cardId || '').trim();
      const visible = args?.visible !== false;
      if (!cardId) return { status: false, message: 'cardId 不能为空' };
      const view = app.viewsMap?.get(cardId);
      if (!view || view.webContents?.isDestroyed()) {
        return { status: false, message: '会话未运行或已销毁' };
      }
      if (typeof view.setVisible === 'function') {
        view.setVisible(visible);
      }
      return { status: true, message: visible ? '已显示' : '已隐藏', data: { cardId, visible } };
    } catch (error) {
      Log.error('setSessionVisibility error:', error);
      return { status: false, message: error.message || '设置会话可见性失败' };
    }
  }

  async batchSessionVisibility(args = {}) {
    try {
      const visible = args?.visible !== false;
      const requestedCardIds = Array.isArray(args?.cardIds) ? args.cardIds : Array.from(app.viewsMap?.keys?.() || []);
      let successCount = 0;
      let failCount = 0;
      const details = [];
      for (const rawCardId of requestedCardIds) {
        const cardId = String(rawCardId || '').trim();
        if (!cardId) continue;
        const result = await this.setSessionVisibility({ cardId, visible });
        if (result.status) successCount += 1;
        else failCount += 1;
        details.push({ cardId, ...result });
      }
      return {
        status: failCount === 0,
        message: visible ? '批量显示完成' : '批量隐藏完成',
        data: { successCount, failCount, details, visible },
      };
    } catch (error) {
      Log.error('batchSessionVisibility error:', error);
      return { status: false, message: error.message || '批量设置会话可见性失败' };
    }
  }

  async batchDestroySessions(args = {}) {
    try {
      const requestedCardIds = Array.isArray(args?.cardIds) ? args.cardIds : Array.from(app.viewsMap?.keys?.() || []);
      let successCount = 0;
      let failCount = 0;
      const details = [];
      for (const rawCardId of requestedCardIds) {
        const cardId = String(rawCardId || '').trim();
        if (!cardId) continue;
        try {
          const existed = app.viewsMap?.has(cardId);
          destroyView(cardId, { app, Log });
          if (existed) successCount += 1;
          details.push({ cardId, status: true });
        } catch (error) {
          failCount += 1;
          details.push({ cardId, status: false, message: error.message || '销毁失败' });
        }
      }
      return {
        status: failCount === 0,
        message: '批量销毁完成',
        data: { successCount, failCount, details },
      };
    } catch (error) {
      Log.error('batchDestroySessions error:', error);
      return { status: false, message: error.message || '批量销毁会话失败' };
    }
  }
}

CpuMemoryCtrlController.toString = () => '[class CpuMemoryCtrlController]';
module.exports = CpuMemoryCtrlController;
