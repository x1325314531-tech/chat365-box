'use strict';

const { logger } = require('ee-core/log');
const { getMainWindow } = require('ee-core/electron');
const { app, BrowserWindow } = require('electron');
const Storage = require('../../utils/jsonFileStorage');
const { windowService } = require('../../service/window');
const { registerIpcHandle, registerIpcListener } = require('./ipcUtils');

/** electron app ready 阶段注册的自定义 IPC（非 controller.xxx） */
function registerElectronAppIpc() {
    // ========== 覆盖层通知窗口处理程序 (前置注册) ==========
    registerIpcHandle('show-overlay-notification', async (event, opts = {}) => {
      try {
        const { message = '', type = 'is-info', duration = 4500 } = opts;
        logger.info(`[show-overlay-notification] received: type=${type}, message=${message}`);
        
        // 尝试多种方式获取主窗口
        let mainWin = getMainWindow();
        if (!mainWin || mainWin.isDestroyed()) {
          mainWin = BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && w.isVisible());
        }
        
        logger.info(`[show-overlay-notification] target mainWin resolved: ${!!mainWin}`);

        const typeStyles = {
          'success': { color: '#67c23a', bg: '#f0f9eb', border: '#e1f3d8', icon: '<svg viewBox="0 0 1024 1024" width="18" height="18" style="vertical-align: middle;"><path fill="currentColor" d="M512 64a448 448 0 1 1 0 896 448 448 0 0 1 0-896zm-55.808 536.384-99.52-99.584a38.4 38.4 0 1 0-54.336 54.336l126.72 126.72a38.4 38.4 0 0 0 54.336 0l262.4-262.464a38.4 38.4 0 1 0-54.272-54.336L456.192 600.384z"></path></svg>' },
          'warning': { color: '#e6a23c', bg: '#fdf6ec', border: '#faecd8', icon: '<svg viewBox="0 0 1024 1024" width="18" height="18" style="vertical-align: middle;"><path fill="currentColor" d="M512 64a448 448 0 1 1 0 896 448 448 0 0 1 0-896zm0 192a58.432 58.432 0 0 0-58.24 63.744l23.36 256.384a35.072 35.072 0 0 0 69.76 0l23.296-256.384A58.432 58.432 0 0 0 512 256zm0 512a51.2 51.2 0 1 0 0-102.4 51.2 51.2 0 0 0 0 102.4z"></path></svg>' },
          'info':    { color: '#909399', bg: '#f4f4f5', border: '#e9e9eb', icon: '<svg viewBox="0 0 1024 1024" width="18" height="18" style="vertical-align: middle;"><path fill="currentColor" d="M512 64a448 448 0 1 1 0 896 448 448 0 0 1 0-896zm0 480a48 48 0 0 0-48 48v160a48 48 0 1 0 96 0V592a48 48 0 0 0-48-48zm0-240a56 56 0 1 0 0 112 56 56 0 0 0 0-112z"></path></svg>' },
          'error':   { color: '#f56c6c', bg: '#fef0f0', border: '#fde2e2', icon: '<svg viewBox="0 0 1024 1024" width="18" height="18" style="vertical-align: middle;"><path fill="currentColor" d="M512 64a448 448 0 1 1 0 896 448 448 0 0 1 0-896zm165.12 497.12L622.848 512l54.272-54.272a38.4 38.4 0 1 0-54.336-54.336L568.512 457.664l-54.272-54.272a38.4 38.4 0 1 0-54.336 54.336L514.176 512l-54.272 54.272a38.4 38.4 0 1 0 54.336 54.336l54.272-54.272 54.272 54.272a38.4 38.4 0 1 0 54.336-54.336z"></path></svg>' },
        };
        // 映射旧的 is- 前缀类型
        typeStyles['is-success'] = typeStyles['success'];
        typeStyles['is-warning'] = typeStyles['warning'];
        typeStyles['is-info'] = typeStyles['info'];
        typeStyles['is-danger'] = typeStyles['error'];
        typeStyles['is-error'] = typeStyles['error'];

        const style = typeStyles[type] || typeStyles['info'];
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

        // 强力置顶
        if (process.platform === 'darwin') {
          notifWin.setAlwaysOnTop(true, 'floating');
        } else {
          notifWin.setAlwaysOnTop(true, 'screen-saver');
        }

        // 居中定位逻辑
        if (mainWin && !mainWin.isDestroyed()) {
          const bounds = mainWin.getNormalBounds ? mainWin.getNormalBounds() : mainWin.getBounds();
          const x = Math.round(bounds.x + (bounds.width - 420) / 2);
          const y = Math.round(bounds.y + 70); // 距离窗口顶部 70px
          notifWin.setPosition(x, y);
          logger.info(`[show-overlay-notification] set position: x=${x}, y=${y} (main bounds: ${JSON.stringify(bounds)})`);
        } else {
          notifWin.center();
          logger.info(`[show-overlay-notification] mainWin not found, using screen center`);
        }

        const safeMsg = String(message).replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  html, body { background: transparent; overflow: hidden; height: 100%; }
  .box {
    width: 420px; min-height: 48px;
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
  .msg { flex: 1; line-height: 1.4; }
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
        
        notifWin.once('ready-to-show', () => {
          notifWin.showInactive();
        });

        // 自动关闭逻辑
        setTimeout(() => {
          if (!notifWin.isDestroyed()) {
            notifWin.webContents.executeJavaScript(
              `document.querySelector('.box').style.cssText += '; transition: opacity 0.5s, transform 0.5s; opacity:0; transform: translateY(-20px);'`
            ).catch(() => {});
            setTimeout(() => { if (!notifWin.isDestroyed()) notifWin.close(); }, 500);
          }
        }, duration);

        return { status: true };
      } catch (err) {
        logger.error('[show-overlay-notification] error:', err);
        return { status: false, message: err.message };
      }
    });

    // 在应用启动时就注册 simulate-typing 处理程序
    // 这样确保在任何 WebContents 加载之前就已准备好
    registerIpcHandle('simulate-typing', async (event, args) => {
      const { text, clearFirst } = args || {};
      const senderWebContents = event.sender;
      
      try {
        const textStr = typeof text === 'string' ? text : String(text ?? '');
        if (!textStr.length) {
          return { success: true };
        }
        logger.info('开始模拟键盘输入:', textStr.substring(0, 20) + '...');
        
        // 如果需要先清空，发送 Ctrl+A 然后 Backspace
        if (clearFirst) {
          // Ctrl+A 选择全部
          senderWebContents.sendInputEvent({ type: 'keyDown', keyCode: 'A', modifiers: ['control'] });
          senderWebContents.sendInputEvent({ type: 'keyUp', keyCode: 'A', modifiers: ['control'] });
          
          // 等待一帧
          await new Promise(resolve => setTimeout(resolve, 50));
          
          // Backspace 删除
          senderWebContents.sendInputEvent({ type: 'keyDown', keyCode: 'Backspace' });
          senderWebContents.sendInputEvent({ type: 'keyUp', keyCode: 'Backspace' });
          
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        
        // 逐个字符输入
        for (const char of textStr) {
          senderWebContents.sendInputEvent({ type: 'char', keyCode: char });
          // 小延迟确保每个字符被处理
          await new Promise(resolve => setTimeout(resolve, 5));
        }
        
        logger.info('键盘输入模拟完成');
        return { success: true };
        
      } catch (error) {
        logger.error('模拟键盘输入失败:', error);
        return { success: false, error: error.message };
      }
    });

    registerIpcHandle('get-ip-info-backend', async (event, args) => {
      logger.info('IPC handle get-ip-info-backend called');
      return await windowService.getIPInfo(args);
    });

    // 翻译配置持久化
    registerIpcHandle('save-translate-config', async (event, args) => {
      try {
        logger.info('保存翻译配置到 config.json:', args);
        const configStorage = Storage.connection('config.json');
        configStorage.setItem('translateConfig', args);
        // 同时挂载到 app 对象上，方便后台脚本直接访问
        app.translateConfig = args;
        return { success: true };
      } catch (err) {
        logger.error('保存翻译配置失败:', err);
        return { success: false, error: err.message };
      }
    });
    //租房配置持久化
    registerIpcHandle('save-tenant-config', async (event, args) => {
      try {
        logger.info('保存租户配置到 config.json:', args);
        const configStorage = Storage.connection('config.json');
        configStorage.setItem('tenantConfig', args);
        // 同时挂载到 app 对象上，方便后台脚本直接访问
        app.tenantConfig = args;
        return { success: true };
      } catch (err) {
        logger.error('保存租户配置失败:', err);
        return { success: false, error: err.message };
      }
    });
    // 获取翻译配置
    registerIpcHandle('get-translate-config', async (event) => {
      try {
        const configStorage = Storage.connection('config.json');
        const config = configStorage.getItem('translateConfig');
        // 同步到内存中
        if (config) app.translateConfig = config;
        return config;
      } catch (err) {
        logger.error('读取翻译配置失败:', err);
        return null;
      }
    });

    // AI配置持久化
    registerIpcHandle('save-ai-config', async (event, args) => {
      try {
        logger.info('保存AI配置到 config.json:', args);
        const configStorage = Storage.connection('config.json');
        configStorage.setItem('aiConfig', args);
        // 同时挂载到 app 对象上，方便后台脚本直接访问
        app.aiConfig = args;
        return { success: true };
      } catch (err) {
        logger.error('保存AI配置失败:', err);
        return { success: false, error: err.message };
      }
    });

    // 获取AI配置
    registerIpcHandle('get-ai-config', async (event) => {
      try {
        const configStorage = Storage.connection('config.json');
        const config = configStorage.getItem('aiConfig');
        // 同步到内存中
         logger.info('取AI配置到 config.json:', config);
        if (config) app.aiConfig = config;
        return config;
      } catch (err) {
        logger.error('读取AI配置失败:', err);
        return null;
      }
    });

    // 获取租户配置
    registerIpcHandle('get-tenant-config', async (event) => {
      try {
        const configStorage = Storage.connection('config.json');
        const config = configStorage.getItem('tenantConfig');
        // 同步到内存中
        if (config) app.tenantConfig = config;
        return config;
      } catch (err) {
        logger.error('读取租户配置失败:', err);
        return null;
      }
    });


    // 接收渲染进程上报的错误日志
    registerIpcListener('renderer-log-error', (event, data) => {
      const { type, message, stack, url, filename, lineno, colno } = data || {};
      logger.error(`[Renderer][${type}] ${url || ''}`, {
        message,
        filename,
        lineno,
        colno,
        stack,
      });
    });
}

module.exports = { registerElectronAppIpc };
