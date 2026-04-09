const { app } = require('electron');
const { logger } = require('ee-core/log');

class SecurityAddon {
  create() {
    logger.info('[addon:security] load');
    const runWithDebug = process.argv.find((e) =>
      e.includes('--inspect') || e.includes('--inspect-brk') || e.includes('--remote-debugging-port'));
    if (runWithDebug) {
      logger.error('[error] Remote debugging is not allowed, runWithDebug:', runWithDebug);
      app.quit();
    }
  }
}

SecurityAddon.toString = () => '[class SecurityAddon]';
module.exports = SecurityAddon;
