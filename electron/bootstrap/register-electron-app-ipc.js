'use strict';

const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const TolkNowDownFileCtrController = require('../controller/tolkNowDownFileCtr');


/**
 * 应用级 IPC 注册入口。
 * 该文件在 `electronAppReady` 阶段执行，注册的是偏“应用外壳/主窗口/全局配置”能力，
 * 例如覆盖层通知、配置读写、外链打开、渲染日志上报等。这类通道通常不强依赖具体 WebView
 * 或会话上下文，更适合作为启动早期即可生效的全局 IPC；后续若迁移到 controller，也应优先
 * 保留这里作为兼容层，而不是直接承载越来越多业务逻辑。
 */

function broadcastConfigUpdated(webContents, type) {
  if (!webContents) {
    return;
  }
  webContents.getAllWebContents().forEach((wc) => {
    if (!wc.isDestroyed()) {
      wc.send('config-updated', { type });
    }
  });
}

function cloneConfig(config) {
  return JSON.parse(JSON.stringify(config));
}

function registerElectronAppIpc({
  Log,
  app,
  BrowserWindow,
  webContents,
  ipcMain,
  shell,
  getMainWindow,
  getWindowService,
  getConfigJsonStorage,
  defaultAiConfig,
  defaultAiTranslateConfig,
}) {
  ipcMain.handle('show-overlay-notification', async (event, opts = {}) => {
    try {
      const { message = '', type = 'is-info', duration = 3000 } = opts;
      Log.info(`[show-overlay-notification] received: type=${type}, message=${message}`);

      const rawMainWin = typeof getMainWindow === 'function' ? getMainWindow() : null;
      if (rawMainWin && !rawMainWin.isDestroyed()) {//主窗口最小化、隐藏时跳过通知。
        const inactive = rawMainWin.isMinimized() || !rawMainWin.isVisible();// || !rawMainWin.isFocused();
        if (inactive) {//不显示：已最小化、已隐藏或未显示
          Log.info('[show-overlay-notification] skipped: main window inactive (minimized/hidden)');
          return { status: true, skipped: true };
        }
      }

      let mainWin = rawMainWin;
      if (!mainWin || mainWin.isDestroyed()) {
        mainWin = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible());
      }

      Log.info(`[show-overlay-notification] target mainWin resolved: ${!!mainWin}`);

      const typeStyles = {
        success: { color: '#67c23a', bg: '#f0f9eb', border: '#e1f3d8', icon: '<svg viewBox="0 0 1024 1024" width="18" height="18" style="vertical-align: middle;"><path fill="currentColor" d="M512 64a448 448 0 1 1 0 896 448 448 0 0 1 0-896zm-55.808 536.384-99.52-99.584a38.4 38.4 0 1 0-54.336 54.336l126.72 126.72a38.4 38.4 0 0 0 54.336 0l262.4-262.464a38.4 38.4 0 1 0-54.272-54.336L456.192 600.384z"></path></svg>' },
        warning: { color: '#e6a23c', bg: '#fdf6ec', border: '#faecd8', icon: '<svg viewBox="0 0 1024 1024" width="18" height="18" style="vertical-align: middle;"><path fill="currentColor" d="M512 64a448 448 0 1 1 0 896 448 448 0 0 1 0-896zm0 192a58.432 58.432 0 0 0-58.24 63.744l23.36 256.384a35.072 35.072 0 0 0 69.76 0l23.296-256.384A58.432 58.432 0 0 0 512 256zm0 512a51.2 51.2 0 1 0 0-102.4 51.2 51.2 0 0 0 0 102.4z"></path></svg>' },
        info: { color: '#909399', bg: '#f4f4f5', border: '#e9e9eb', icon: '<svg viewBox="0 0 1024 1024" width="18" height="18" style="vertical-align: middle;"><path fill="currentColor" d="M512 64a448 448 0 1 1 0 896 448 448 0 0 1 0-896zm0 480a48 48 0 0 0-48 48v160a48 48 0 1 0 96 0V592a48 48 0 0 0-48-48zm0-240a56 56 0 1 0 0 112 56 56 0 0 0 0-112z"></path></svg>' },
        error: { color: '#f56c6c', bg: '#fef0f0', border: '#fde2e2', icon: '<svg viewBox="0 0 1024 1024" width="18" height="18" style="vertical-align: middle;"><path fill="currentColor" d="M512 64a448 448 0 1 1 0 896 448 448 0 0 1 0-896zm165.12 497.12L622.848 512l54.272-54.272a38.4 38.4 0 1 0-54.336-54.336L568.512 457.664l-54.272-54.272a38.4 38.4 0 1 0-54.336 54.336L514.176 512l-54.272 54.272a38.4 38.4 0 1 0 54.336 54.336l54.272-54.272 54.272 54.272a38.4 38.4 0 1 0 54.336-54.336z"></path></svg>' },
      };
      typeStyles['is-success'] = typeStyles.success;
      typeStyles['is-warning'] = typeStyles.warning;
      typeStyles['is-info'] = typeStyles.info;
      typeStyles['is-danger'] = typeStyles.error;
      typeStyles['is-error'] = typeStyles.error;

      const style = typeStyles[type] || typeStyles.info;
      const textColor = style.color;

      const notifWin = new BrowserWindow({
        width: 420,
        height: 90,
        frame: false,
        transparent: true,
        alwaysOnTop: true,
        skipTaskbar: true,
        resizable: false,
        focusable: false,
        hasShadow: false,
        show: false,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
        }
      });

      if (process.platform === 'darwin') {
        notifWin.setAlwaysOnTop(true, 'floating');
      } else {
        notifWin.setAlwaysOnTop(true, 'screen-saver');
      }

      if (mainWin && !mainWin.isDestroyed()) {
        const bounds = mainWin.getNormalBounds ? mainWin.getNormalBounds() : mainWin.getBounds();
        const x = Math.round(bounds.x + (bounds.width - 420) / 2);
        const y = Math.round(bounds.y + 70);
        notifWin.setPosition(x, y);
        Log.info(`[show-overlay-notification] set position: x=${x}, y=${y} (main bounds: ${JSON.stringify(bounds)})`);
      } else {
        notifWin.center();
        Log.info('[show-overlay-notification] mainWin not found, using screen center');
      }

      const safeMsg = String(message)
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  html, body { background: transparent; overflow: hidden; height: 100%; }
  .box {
    width: max-content; max-width: 680px; min-width: 280px; min-height: 48px;
    background: ${style.bg};
    border-radius: 4px;
    border: 1px solid ${style.border};
    box-shadow: 0 2px 12px 0 rgba(0,0,0,0.1);
    display: flex; align-items: flex-start; gap: 12px;
    padding: 15px 15px 15px 20px;
    font-family: "Helvetica Neue", Helvetica, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", Arial, sans-serif;
    font-size: 14px; color: ${textColor};
    animation: slideDown 0.3s cubic-bezier(0.23, 1, 0.32, 1);
    word-break: break-all;
    overflow: hidden;
  }
  .icon {
    display: flex; align-items: center; justify-content: center;
    color: ${textColor}; flex-shrink: 0; margin-top: 1px;
  }
  .msg { flex: 1; line-height: 1.4; white-space: pre-line; }
  @keyframes slideDown {
    from { opacity:0; transform: translateY(-20px); }
    to { opacity:1; transform: translateY(0); }
  }
</style>
</head><body>
<div class="box">
  <div class="icon">${style.icon}</div>
  <div class="msg">${safeMsg}</div>
</div>
</body></html>`;

      await notifWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

      notifWin.once('ready-to-show', async () => {
        try {
          const size = await notifWin.webContents.executeJavaScript(`(() => {
            const r = document.querySelector('.box')?.getBoundingClientRect();
            return { width: Math.ceil(r?.width || 280), height: Math.ceil(r?.height || 48) };
          })()`);
          const w = Math.min(680, Math.max(280, size.width));
          const h = Math.max(48, size.height);
          notifWin.setSize(w, h);
          if (mainWin && !mainWin.isDestroyed()) {
            const bounds = mainWin.getNormalBounds ? mainWin.getNormalBounds() : mainWin.getBounds();
            notifWin.setPosition(Math.round(bounds.x + (bounds.width - w) / 2), Math.round(bounds.y + 70));
          }
        } catch (_) {}
        notifWin.showInactive();
      });

      setTimeout(() => {
        if (!notifWin.isDestroyed()) {
          notifWin.webContents.executeJavaScript(
            `document.querySelector('.box').style.cssText += '; transition: opacity 0.5s, transform 0.5s; opacity:0; transform: translateY(-20px);'`
          ).catch(() => {});
          setTimeout(() => {
            if (!notifWin.isDestroyed()) notifWin.close();
          }, 500);
        }
      }, duration);

      return { status: true };
    } catch (err) {
      Log.error('[show-overlay-notification] error:', err);
      return { status: false, message: err.message };
    }
  });

  ipcMain.handle('simulate-typing', async (event, args) => {
    const { text, clearFirst } = args;
    const senderWebContents = event.sender;

    try {
      Log.info('开始模拟键盘输入:', text.substring(0, 20) + '...');

      if (clearFirst) {
        senderWebContents.sendInputEvent({ type: 'keyDown', keyCode: 'A', modifiers: ['control'] });
        senderWebContents.sendInputEvent({ type: 'keyUp', keyCode: 'A', modifiers: ['control'] });
        await new Promise((resolve) => setTimeout(resolve, 50));
        senderWebContents.sendInputEvent({ type: 'keyDown', keyCode: 'Backspace' });
        senderWebContents.sendInputEvent({ type: 'keyUp', keyCode: 'Backspace' });
        await new Promise((resolve) => setTimeout(resolve, 50));
      }

      for (const char of text) {
        senderWebContents.sendInputEvent({ type: 'char', keyCode: char });
        await new Promise((resolve) => setTimeout(resolve, 5));
      }

      Log.info('键盘输入模拟完成');
      return { success: true };
    } catch (error) {
      Log.error('模拟键盘输入失败:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('get-ip-info-backend', async (event, args) => {
    Log.info('IPC handle get-ip-info-backend called');
    return getWindowService().getIPInfo(args);
  });

  ipcMain.handle('save-translate-config', async (event, args) => {
    try {
      Log.info('保存翻译配置到 config.json:', args);
      const configStorage = getConfigJsonStorage();
      configStorage.setItem('translateConfig', args);
      app.translateConfig = args;
      broadcastConfigUpdated(webContents, 'translateConfig');
      return { success: true };
    } catch (err) {
      Log.error('保存翻译配置失败:', err);
      return { success: false, error: err.message };
    }
  });

  /** translateConfigNewV2 / 独立会话：见 controller.translateConfigCtr.saveTranslateConfigNew、getTranslateConfigNew */

  ipcMain.handle('save-tenant-config', async (event, args) => {
    try {
      Log.info('保存租户配置到 config.json:', args);
      const configStorage = getConfigJsonStorage();
      configStorage.setItem('tenantConfig', args);
      app.tenantConfig = args;
      broadcastConfigUpdated(webContents, 'tenantConfig');
      return { success: true };
    } catch (err) {
      Log.error('保存租户配置失败:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('get-translate-config', async () => {
    try {
      const configStorage = getConfigJsonStorage();
      const config = configStorage.getItem('translateConfig');
      if (config) app.translateConfig = config;
      return config;
    } catch (err) {
      Log.error('读取翻译配置失败:', err);
      return null;
    }
  });

  ipcMain.handle('save-ai-config', async (event, args) => {
    try {
      Log.info('保存AI配置到 config.json:', args);
      const configStorage = getConfigJsonStorage();
      configStorage.setItem('aiConfig', args);
      app.aiConfig = args;
      broadcastConfigUpdated(webContents, 'aiConfig');
      return { success: true };
    } catch (err) {
      Log.error('保存AI配置失败:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('get-ai-config', async () => {
    try {
      const configStorage = getConfigJsonStorage();
      let config = configStorage.getItem('aiConfig');
      Log.info('[Main] get-ai-config storage read (cached):', !config);
      if (!config) {
        config = app.aiConfig || defaultAiConfig;
         Log.info('app.aiConfi',app.aiConfi)
        Log.info('[Main] get-ai-config using fallback (app.aiConfig or default):', config?.whatsapp?.aiReplyToggle);
        if (config) {
          config = cloneConfig(config);
          configStorage.setItem('aiConfig', config);
        }
      }
      Log.info('[Main] get-ai-config FINAL returning:', config?.whatsapp?.aiReplyToggle);
      if (config) app.aiConfig = config;
      return config;
    } catch (err) {
      Log.error('读取AI配置失败:', err);
      return null;
    }
  });

  ipcMain.handle('save-ai-translate-config', async (event, args) => {
    try {
      Log.info('保存AI翻译配置到 config.json:', args);
      const configStorage = getConfigJsonStorage();
      configStorage.setItem('aiTranslateConfig', args);
      app.aiTranslateConfig = args;
      broadcastConfigUpdated(webContents, 'aiTranslateConfig');
      return { success: true };
    } catch (err) {
      Log.error('保存AI配置失败:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('get-ai-translate-config', async () => {
    try {
      const configStorage = getConfigJsonStorage();
      let config = configStorage.getItem('aiTranslateConfig');
      if (!config) {
        config = app.aiTranslateConfig || defaultAiTranslateConfig;
        if (config) {
          config = cloneConfig(config);
          configStorage.setItem('aiTranslateConfig', config);
        }
      }
      Log.info('取AI配置到 config.json:', config);
      if (config) app.aiTranslateConfig = config;
      return config;
    } catch (err) {
      Log.error('读取AI配置失败:', err);
      return null;
    }
  });

  ipcMain.handle('get-tenant-config', async () => {
    try {
      const configStorage = getConfigJsonStorage();
      const config = configStorage.getItem('tenantConfig');
      if (config) app.tenantConfig = config;
      return config;
    } catch (err) {
      Log.error('读取租户配置失败:', err);
      return null;
    }
  });

  ipcMain.on('renderer-log-error', (event, data) => {
    const { type, message, stack, url, filename, lineno, colno } = data || {};
    Log.error(`[Renderer][${type}] ${url || ''}`, {
      message,
      filename,
      lineno,
      colno,
      stack,
    });
  });

  /** 嵌入 WebView 内 URL 变化 → 转发给主窗口（通用通道；FaceBook 等用于外壳同步会话/路由） */
  ipcMain.on('webview-url-changed', (event, payload) => {
    //一句话：WebView 内的路由变化 → 主进程定位所属窗口 → 转发给主界面 Vue，用来同步当前会话 ChatId。
    try {
      const sender = event.sender;
      let win = BrowserWindow.fromWebContents(sender);
      if (!win && sender.hostWebContents) {
        win = BrowserWindow.fromWebContents(sender.hostWebContents);
      }
      if (!win || win.isDestroyed()) {
        const mw = typeof getMainWindow === 'function' ? getMainWindow() : null;
        if (mw && !mw.isDestroyed()) win = mw;
      }
      if (!win || win.isDestroyed()) return;
      const base = payload && typeof payload === 'object' ? payload : {};
      win.webContents.send('webview-url-changed', {
        ...base,
        webContentsId: sender.id,
      });
    } catch (err) {
      Log.warn('[webview-url-changed] forward failed:', err?.message || err);
    }
  });

  ipcMain.handle('open-external-url', async (event, url) => {
    try {
      await shell.openExternal(url);
      return { success: true };
    } catch (err) {
      Log.error('打开外部URL失败:', err);
      return { success: false, error: err.message };
    }
  });

  TolkNowDownFileCtrController.registerIpc({ ipcMain, app, Log });

  const collectDiagnosticData = async () => {
    try {
      const { getDataDir } = require('ee-core/ps');
      const dataDir = getDataDir();
      const userDataPath = app.getPath('userData');
      const appPath = app.getAppPath();
      const exePath = app.getPath('exe');
      
      const diagnosticInfo = {
        timestamp: new Date().toISOString(),
        platform: process.platform,
        arch: process.arch,
        version: app.getVersion(),
        paths: {
          userData: userDataPath,
          dataDir: dataDir,
          appPath: appPath,
          exePath: exePath,
        },
        files: {}
      };

      // 检查关键文件 (同时检查 userData 和 dataDir/db)
      const keyFiles = [
        { name: 'config.json', possiblePaths: [path.join(dataDir, 'config.json'), path.join(userDataPath, 'config.json')] },
        { name: 'session.db', possiblePaths: [path.join(dataDir, 'db', 'session.db'), path.join(userDataPath, 'session.db'), path.join(dataDir, 'session.db')] },
      ];

      // 检查日志
      const logDir = path.join(userDataPath, 'logs');
      if (fs.existsSync(logDir)) {
        const logs = fs.readdirSync(logDir).filter(f => f.endsWith('.log'));
        diagnosticInfo.files.logs_count = logs.length;
        diagnosticInfo.files.latest_logs = logs.slice(-3);
      }

      keyFiles.forEach(file => {
        const foundPath = file.possiblePaths.find(p => fs.existsSync(p));
        if (foundPath) {
          const stats = fs.statSync(foundPath);
          diagnosticInfo.files[file.name] = {
            exists: true,
            path: foundPath,
            size: (stats.size / 1024).toFixed(2) + ' KB',
            mtime: stats.mtime
          };
        } else {
          diagnosticInfo.files[file.name] = { exists: false };
        }
      });

      Log.info('================ [Diagnostic Data Package] ================');
      Log.info(JSON.stringify(diagnosticInfo, null, 2));
      Log.info('===========================================================');

      // 物理打包关键文件 (仅限 Windows)
      if (process.platform === 'win32') {
        let timestamp = Date.now();
        try {
          const dayjs = require('dayjs');
          timestamp = dayjs().format('YYYYMMDD_HHmmss');
        } catch (e) {}
        
        const zipName = `diagnostic_${timestamp}.zip`;
        
        // 尝试确定一个用户容易看到的 ZIP 保存目录
        // 优先选择项目根目录下的 logs (开发环境常用)，否则选择 userData/logs
        let zipDir = logDir;
        const projectRoot = path.join(appPath, '..', '..'); // appPath 是 public/electron
        const projectLogDir = path.join(projectRoot, 'logs');
        if (fs.existsSync(projectLogDir)) {
          zipDir = projectLogDir;
        }

        const zipPath = path.join(zipDir, zipName);
        
        // 收集需要压缩的文件/文件夹
        const filesToZip = [];
        keyFiles.forEach(f => {
          const foundPath = f.possiblePaths.find(p => fs.existsSync(p));
          if (foundPath) filesToZip.push(foundPath);
        });
        if (fs.existsSync(logDir)) filesToZip.push(logDir);

        if (filesToZip.length > 0) {
          const filesStr = filesToZip.map(p => `'${p}'`).join(', ');
          const cmd = `powershell -Command "Compress-Archive -Path ${filesStr} -DestinationPath '${zipPath}' -Force"`;
          exec(cmd, (err) => {
            if (err) {
              Log.error('[Diagnostic] Physical Zip creation failed:', err.message);
            } else {
              Log.info('[Diagnostic] Physical package SUCCESS! Path: ' + zipPath);
            }
          });
          diagnosticInfo.zipPath = zipPath;
        }
      }

      return { success: true, data: diagnosticInfo };
    } catch (err) {
      Log.error('[Diagnostic] Collection failed:', err);
      return { success: false, error: err.message };
    }
  };

  ipcMain.handle('package-diagnostic-data', async () => {
    return collectDiagnosticData();
  });

  // 启动时自动执行一次诊断数据收集并输出到日志
  // setTimeout(() => {
  //   Log.info('[Diagnostic] 正在执行启动期诊断数据收集...');
  //   collectDiagnosticData().catch(() => {});
  // }, 5000); // 延迟5秒执行，避开启动高峰，确保文件可能已解开或已创建
}

module.exports = {
  registerElectronAppIpc,
};
