'use strict';

const { Controller } = require('../lib/framework');
const { logger: Log } = require('ee-core/log');
const {
  buildDefaultDesktopUserAgent,
  buildRandomizedDesktopUserAgent,
  buildMobileBrowserUserAgent,
  getEmbeddedChromeVersion,
  randomizeChromeBuildPatch,
} = require('../utils/userAgentClientHints');

class FingerprintCtrController extends Controller {
  constructor(ctx) {
    super(ctx);
  }

  /**
   * 生成随机桌面 UA：与内嵌 Chromium 主版本一致，仅 Chrome 末段 patch 在 10–299 随机。
   * @param {{ os?: string, osHint?: string }} args card_config.os，如 Windows / Windows 11
   */
  async generateRandomDesktopUA(args = {}) {
    try {
      const osHint = String(args?.os ?? args?.osHint ?? '').trim();
      const embedded = getEmbeddedChromeVersion();
      const chromeFull = randomizeChromeBuildPatch({ full: embedded.full });
      const ua = buildDefaultDesktopUserAgent(osHint, chromeFull);
      return {
        status: true,
        ua,
        osHint,
        chromeVersion: embedded.full,
        chromeVersionRandomized: chromeFull,
      };
    } catch (error) {
      Log.error('[fingerprintCtr.generateRandomDesktopUA] failed:', error);
      return {
        status: false,
        message: error?.message || '生成随机 UA 失败',
        ua: buildRandomizedDesktopUserAgent(''),
      };
    }
  }

  /**
   * 生成随机手机浏览器 UA（Android Chrome，主版本与内嵌 Chromium 一致，末段 patch 随机）。
   */
  async generateMobileBrowserUA() {
    try {
      const embedded = getEmbeddedChromeVersion();
      const chromeFull = randomizeChromeBuildPatch({ full: embedded.full });
      const ua = buildMobileBrowserUserAgent(chromeFull);
      return {
        status: true,
        ua,
        chromeVersion: embedded.full,
        chromeVersionRandomized: chromeFull,
      };
    } catch (error) {
      Log.error('[fingerprintCtr.generateMobileBrowserUA] failed:', error);
      return {
        status: false,
        message: error?.message || '生成手机 UA 失败',
        ua: '',
      };
    }
  }
}

module.exports = FingerprintCtrController;
