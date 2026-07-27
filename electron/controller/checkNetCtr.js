'use strict';

/**
 * 代理网络分步检测
 * IPC：
 *   controller.checkNetCtr.runProxyNetCheck       — 深度检测（双列）
 *   controller.checkNetCtr.runProxyNetSimpleCheck — C 端简易两步检测
 * 进度推送：
 *   check-net-progress / check-net-simple-progress
 */

const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const { resolveMainWindow } = require('../lib/main-window');
const { runProxyNetCheck } = require('../utils/proxy-probe/ProxyProbeEngine');
const { runProxyNetSimpleCheck } = require('../utils/proxy-probe/ProxySimpleProbeEngine');

function pushProgress(channel, probeId, payload) {
  const win = resolveMainWindow();
  if (!win || win.isDestroyed() || !win.webContents) return;
  try {
    win.webContents.send(channel, { probeId, ...payload });
  } catch (error) {
    Log.warn(`[checkNetCtr] push ${channel} failed:`, error?.message || error);
  }
}

class CheckNetCtrController extends Controller {
  /**
   * 代理网络深度检测（双线 + 本地直连 + 公网/目标分层）
   */
  async runProxyNetCheck(args = {}) {
    const probeId = String(args.probeId || `probe-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    try {
      const result = await runProxyNetCheck(args, (progress) => {
        pushProgress('check-net-progress', probeId, progress);
      });
      return { ...result, probeId };
    } catch (error) {
      Log.error('[checkNetCtr.runProxyNetCheck]', error);
      const message = error?.message || String(error);
      pushProgress('check-net-progress', probeId, {
        done: true,
        steps: [],
        summary: { level: 'error', headline: message, advice: [] },
      });
      return { status: false, message, probeId, steps: [], summary: null };
    }
  }

  /**
   * C 端简易代理网络检测（会话同线路：系统代理可选 + gost + 配置代理）
   * 两步：① 公网/出口 IP  ② 平台目标网址
   */
  async runProxyNetSimpleCheck(args = {}) {
    const probeId = String(args.probeId || `simple-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    try {
      const result = await runProxyNetSimpleCheck(args, (progress) => {
        pushProgress('check-net-simple-progress', probeId, progress);
      });
      return { ...result, probeId };
    } catch (error) {
      Log.error('[checkNetCtr.runProxyNetSimpleCheck]', error);
      const message = error?.message || String(error);
      pushProgress('check-net-simple-progress', probeId, {
        done: true,
        result: {
          proxy: { status: 'failed', detail: message, exitIp: '', elapsedMs: 0 },
          target: { status: 'skipped', detail: '因检测异常而跳过', advice: '', host: '', elapsedMs: 0 },
          platformLabel: '',
          targetUrl: '',
        },
      });
      return { status: false, message, probeId, result: null };
    }
  }
}

CheckNetCtrController.toString = () => '[class CheckNetCtrController]';
module.exports = CheckNetCtrController;
