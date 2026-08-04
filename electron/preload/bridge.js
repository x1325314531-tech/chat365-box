// 使用 CommonJS 语法
const { contextBridge, ipcRenderer } = require('electron');

console.log('🌉 [Chat365] Bridge loaded for:', window.location.href);

// ========== 核心：独立通知函数（preload 作用域内） ==========
/** 通知自动隐藏默认时长（毫秒） */
const NOTIFICATION_DEFAULT_DURATION_MS = 3789;
/** 鼠标移出后重新计时的默认时长（毫秒） */
const NOTIFICATION_HOVER_RESUME_DURATION_MS = 2000;

const resolveNotificationDurationMs = (value, fallback) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
};

// 此函数在 preload 作用域中定义，contextBridge 和 IPC 监听器都可以直接调用
// 解决了 contextIsolation 下 preload 无法访问 window.electronAPI 的问题
function _showNotification({
  message = '默认通知',
  type = 'is-info',
  position = 'center',
  duration = NOTIFICATION_DEFAULT_DURATION_MS,
  hoverDuration = NOTIFICATION_HOVER_RESUME_DURATION_MS,
}) {
  const autoHideMs = resolveNotificationDurationMs(duration, NOTIFICATION_DEFAULT_DURATION_MS);
  const hoverHideMs = resolveNotificationDurationMs(hoverDuration, NOTIFICATION_HOVER_RESUME_DURATION_MS);
  const normalizedType = type.startsWith('is-') ? type : `is-${type}`;

  const types = {
    'is-info': { 
      bg: 'rgba(50, 152, 220, 0.9)', 
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>'
    },
    'is-success': { 
      bg: 'rgba(72, 199, 142, 0.9)', 
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>'
    },
    'is-warning': { 
      bg: 'rgba(255, 221, 87, 0.95)', 
      color: '#3b3108',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>'
    },
    'is-danger': { 
      bg: 'rgba(241, 70, 104, 0.9)', 
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>'
    }
  };

  const config = types[normalizedType] || types['is-info'];
  const isCenter = position === 'center';
  
  const notification = document.createElement('div');
  notification.id = 'system-notification-' + Date.now();
  
  Object.assign(notification.style, {
    position: 'fixed',
    top: isCenter ? '50%' : '32px',
    left: isCenter ? '50%' : 'auto',
    right: isCenter ? 'auto' : '32px',
    zIndex: '2147483647',
    width: '320px',
    minHeight: '56px',
    padding: '14px 18px',
    borderRadius: '14px',
    backgroundColor: config.bg,
    color: config.color || 'white',
    boxShadow: '0 12px 40px rgba(0, 0, 0, 0.35)',
    backdropFilter: 'blur(12px)',
    webkitBackdropFilter: 'blur(12px)',
    border: '1px solid rgba(255, 255, 255, 0.3)',
    display: 'flex',
    alignItems: 'start',
    gap: '14px',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    fontSize: '14px',
    fontWeight: '600',
    lineHeight: '1.4',
    opacity: '0',
    transform: isCenter ? 'translate(-50%, -50%) scale(0.95)' : 'translateX(60px)',
    transition: 'all 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
    cursor: 'default',
    userSelect: 'none',
    pointerEvents: 'none'
  });

  notification.innerHTML = `
    <div style="flex-shrink: 0; width: 22px; height: 22px; margin-top: 1px; opacity: 0.95;">
      ${config.icon}
    </div>
    <div style="flex-grow: 1; word-break: break-word;">
      ${message}
    </div>
    <div style="flex-shrink: 0; cursor: pointer; opacity: 0.6; transition: opacity 0.2s; margin-left: 4px; pointer-events: auto;" 
         onmouseover="this.style.opacity='1'" 
         onmouseout="this.style.opacity='0.6'">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
    </div>
  `;

  document.body.appendChild(notification);

  setTimeout(() => {
    notification.style.opacity = '1';
    notification.style.transform = isCenter ? 'translate(-50%, -50%) scale(1)' : 'translateX(0)';
  }, 10);

  let removeTimer;
  const closeHandler = () => {
    notification.style.opacity = '0';
    notification.style.transform = isCenter ? 'translate(-50%, -50%) scale(0.95)' : 'translateX(60px)';
    setTimeout(() => notification.remove(), 600);
  };

  notification.lastElementChild.onclick = closeHandler;
  const startTimer = (ms) => {
    clearTimeout(removeTimer);
    if (ms > 0) removeTimer = setTimeout(closeHandler, ms);
  };
  if (autoHideMs > 0) {
    startTimer(autoHideMs);
    notification.onmouseenter = () => clearTimeout(removeTimer);
    notification.onmouseleave = () => startTimer(hoverHideMs);
  }
}

// ========== IPC 监听：在 contextBridge 之前注册，直接调用 _showNotification ==========
// 不依赖 window.electronAPI，不依赖页面 load 事件，确保第一时间接收消息
ipcRenderer.on('show-notify', (_event, args) => {
  console.log('🌉 [Chat365] show-notify received (preload scope):', args);
  const { type, message, position = 'center', duration, hoverDuration } = args || {};
  _showNotification({ message, type, position, duration, hoverDuration });
});

// ========== 会话元数据（createWebView 通过 additionalArguments 注入；勿 require 外部文件，沙箱 preload 不支持） ==========
const CHAT365_CARD_ID_ARG_PREFIX = '--chat365-card-id=';
const CHAT365_PLATFORM_ARG_PREFIX = '--chat365-platform=';
const CHAT365_PLATFORM_URL_ARG_PREFIX = '--chat365-platform-url=';
function readChat365ArgValue(argv, prefix, decode) {
  const arg = (argv || []).find(
    (item) => typeof item === 'string' && item.startsWith(prefix)
  );
  if (!arg) return '';
  const raw = arg.slice(prefix.length);
  if (!decode) return raw;
  try {
    return decodeURIComponent(raw);
  } catch (_) {
    return raw;
  }
}
const CHAT365_SESSION_META = {
  cardId: readChat365ArgValue(process.argv, CHAT365_CARD_ID_ARG_PREFIX, false),
  platform: readChat365ArgValue(process.argv, CHAT365_PLATFORM_ARG_PREFIX, true),
  platformUrl: readChat365ArgValue(process.argv, CHAT365_PLATFORM_URL_ARG_PREFIX, true),
};
const CHAT365_CARD_ID = CHAT365_SESSION_META.cardId;
const CHAT365_PLATFORM = CHAT365_SESSION_META.platform;
const CHAT365_PLATFORM_URL = CHAT365_SESSION_META.platformUrl;
const IS_CHROME_EXTENSION_PAGE = window.location.protocol === 'chrome-extension:';
const LINE_CHROME_EXTENSION_ID = 'ophjlpahpchlmihnnnihgmmeilfjmjjc';
const IS_LINE_CHROME_EXTENSION_PAGE =
  IS_CHROME_EXTENSION_PAGE && window.location.hostname === LINE_CHROME_EXTENSION_ID;

// =============================================================================
// X 平台桥接门闩：登录完成前不暴露 electronAPI、不请求业务脚本注入
// （主进程 execute-js-operation 仍有二次门闩；其它平台不受影响）
// =============================================================================
const IS_X_PLATFORM = /^x$/i.test(String(CHAT365_PLATFORM || '').trim());
let xBridgeExposed = false;

/** X 登录态 DOM 探测（auth_token 多为 HttpOnly，不能依赖 document.cookie） */
function isXLoggedInDom() {
  try {
    return !!(
      document.querySelector('button[data-testid="SideNav_AccountSwitcher_Button"]') ||
      document.querySelector('a[data-testid="AppTabBar_Home_Link"]') ||
      document.querySelector('a[data-testid="AppTabBar_Profile_Link"]') ||
      document.querySelector('a[data-testid="AppTabBar_DirectMessage_Link"]')
    );
  } catch (_) {
    return false;
  }
}

function shouldDeferXBridgeAndScripts() {
  return IS_X_PLATFORM && !xBridgeExposed && !isXLoggedInDom();
}

/**
 * X 已登录：暴露 electronAPI 并触发脚本注入。
 * @returns {boolean} true 表示已暴露（或非 X / 已暴露过）
 */
function tryExposeXBridgeAfterLogin(requestScriptInjectionFn) {
  if (!IS_X_PLATFORM || xBridgeExposed) return true;
  if (!isXLoggedInDom()) return false;
  try {
    contextBridge.exposeInMainWorld('electronAPI', electronAPI);
    xBridgeExposed = true;
    if (typeof requestScriptInjectionFn === 'function') {
      requestScriptInjectionFn({ force: true });
    }
    console.log('[Chat365][X] logged-in: electronAPI exposed + scripts requested');
    return true;
  } catch (err) {
    console.error('[Chat365][X] expose electronAPI failed:', err);
    return false;
  }
}

/** 轮询 + 轻量 DOM 观察，直到登录态出现 */
function startXDeferredBridgeWatchers(tryArm) {
  let xLoginObserver = null;
  let xLoginPollId = null;
  const onArmed = () => {
    if (!tryArm()) return;
    if (xLoginPollId != null) clearInterval(xLoginPollId);
    try {
      xLoginObserver?.disconnect?.();
    } catch (_) {}
  };

  xLoginPollId = setInterval(onArmed, 2000);
  window.addEventListener(
    'DOMContentLoaded',
    () => {
      onArmed();
      // 不要 subtree 观察整页：X SPA 重绘极频繁，全树 MutationObserver 很重
      try {
        xLoginObserver = new MutationObserver(onArmed);
        const root = document.getElementById('react-root') || document.body;
        if (root) {
          xLoginObserver.observe(root, { childList: true, subtree: false });
        }
      } catch (_) {}
    },
    { once: true }
  );
  window.addEventListener('load', onArmed, { once: true });
  // 约 30 分钟后停止轮询，避免长期空转
  setTimeout(() => {
    if (xLoginPollId != null) clearInterval(xLoginPollId);
  }, 30 * 60 * 1000);
}

// =============================================================================

// ========== contextBridge：暴露 API 给渲染进程 ==========
/*
（1）脚本可以通过直接获取（静态值），不需要通过 IPC 调用，也不用await：
window.electronAPI?.cardId 会话ID
window.electronAPI?.platform 平台
window.electronAPI?.platformUrl 平台URL
(2)也可以通过IPC调用：get-session-meta，获取会话元数据，需要await：
const sessionMeta = await window.electronAPI.getSessionMeta();
console.log('打印sessionMeta', sessionMeta);
注意两者区别：
A:WhatsApp、Messenger、Line、X等平台，platformUrl不会变化，是固定的url，直接通过（1）方案获取
B:Browser平台，platformUrl可能会变化（允许修改），可通过（2）方案获取最新值
*/
const electronAPI = {
  cardId: CHAT365_CARD_ID,
  platform: CHAT365_PLATFORM,
  platformUrl: CHAT365_PLATFORM_URL,
  getSessionMeta: () => ipcRenderer.invoke('get-session-meta'),
  getFrontendSelection: () => ipcRenderer.invoke('controller.window.getFrontendSelection'),
  ipcRenderer: {
    send: (channel, ...args) => ipcRenderer.send(channel, ...args),
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
    on: (channel, listener) => {
      if (typeof listener !== 'function') return;
      ipcRenderer.on(channel, (_event, ...args) => listener(undefined, ...args));
    },
    once: (channel, listener) => {
      if (typeof listener !== 'function') return;
      ipcRenderer.once(channel, (_event, ...args) => listener(undefined, ...args));
    },
    removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel),
  },
  sendFilterNotify: (data) => {
    ipcRenderer.send('filter-notify', data);
  },
  // 暴露给渲染进程的通知函数，内部调用同一个 _showNotification
  showNotification: (opts) => _showNotification(opts),
  languageList: (force = false) => {
    return ipcRenderer.invoke('controller.referenceDataCtr.getLanguageList', { force: !!force });
  },
  translateText: (args) => {
    return ipcRenderer.invoke('translate-text', args);
  },
  sendMsg: (args) => {//后期要删除，统一调用：notifyOnline  //return ipcRenderer.invoke('online-notify', args);
    return ipcRenderer.invoke('notify-online', args);   
  },
  notifyOnline: (args) => {//新代码
    return ipcRenderer.invoke('notify-online', args);
  },
  newMsgNotify: (args) => {
    return ipcRenderer.invoke('new-message-notify', args);
  },
  //打开用户画像弹窗
  showUserPortraitPanel: (args) => {
    return ipcRenderer.invoke('show-user-portrait-panel', args);
  },
  // 模拟键盘输入 - 用于绕过 Lexical 编辑器限制
  simulateTyping: (args) => {
    return ipcRenderer.invoke('simulate-typing', args);
  },
  //翻译配置
  getTranslateConfig: () => {
    return ipcRenderer.invoke('get-translate-config');
  },
  //租房配置
  getTenantConfig:()=> { 
    return ipcRenderer.invoke('get-tenant-config')
  },
  fetchTenantSetting: (payload) => {
    return ipcRenderer.invoke('fetch-tenant-setting', payload || {});
  },
  getUserInfo: () => {
    return ipcRenderer.invoke('controller.login.getUserInfo');
  },
  saveTenantConfig: (args) => {
    return ipcRenderer.invoke('save-tenant-config', args);
  },
  // AI配置
  getAiConfig: () => {
    return ipcRenderer.invoke('get-ai-config');
  },
  saveAiConfig: (args) => {
    return ipcRenderer.invoke('save-ai-config', args);
  },
  // AI翻译配置
  getAiTranslateConfig: () => {
    return ipcRenderer.invoke('get-ai-translate-config');
  },
  saveAiTranslateConfig: (args) => {
    return ipcRenderer.invoke('save-ai-translate-config', args);
  },
  // 敏感词检测
  checkSensitiveContent: (args) => {
    return ipcRenderer.invoke('check-sensitive-content', args);
  },
  // 图片翻译
  translateImage: (args) => {
    return ipcRenderer.invoke('translate-image', args);
  },
  getScriptContent: (scriptName) => {
    return ipcRenderer.invoke('get-script-content', scriptName);
  },
  translateVoice: (args) => {
    return ipcRenderer.invoke('translate-voice', args);
  },
  saveCapturedAudio: (args) => {
    return ipcRenderer.invoke('save-captured-audio', args);
  },
  syncNewFan: (args) => {
    return ipcRenderer.invoke('sync-new-fan', args);
  },
  syncWhatsAppContacts: (args) => {
    return ipcRenderer.invoke('sync-whatsapp-contacts', args);
  },
  getSessions: (args) => {
    return ipcRenderer.invoke('controller.window.getSessions', args);
  },
  getHeavyFans: (args) => {
    return ipcRenderer.invoke('get-heavy-fans', args);
  },
  agentChat: (args) => {
    return ipcRenderer.invoke('agent-chat', args);
  },
  agentChatTranslate: (args) => {
    return ipcRenderer.invoke('agent-chat-translate', args);
  },
  getDictData: (dictType, force = false) => {
    const type = typeof dictType === 'string' ? dictType : dictType?.dictType;
    return ipcRenderer.invoke('controller.referenceDataCtr.getDictList', {
      dictType: type,
      force: !!force,
    });
  },
  // 数据库操作接口
  dbGet: (tableName, conditions) => {
    return ipcRenderer.invoke('db-get', { tableName, conditions });
  },
  dbPut: (tableName, data) => {
    return ipcRenderer.invoke('db-put', { tableName, data });
  },
  dbGetAll: (tableName) => {
    return ipcRenderer.invoke('db-get-all', { tableName });
  },
  dbBulkPut: (tableName, dataArray) => {
    return ipcRenderer.invoke('db-bulk-put', { tableName, dataArray });
  }

};

const lineExtensionElectronAPI = {
  cardId: CHAT365_CARD_ID,
  platform: CHAT365_PLATFORM,
  platformUrl: CHAT365_PLATFORM_URL,
  getSessionMeta: () => ipcRenderer.invoke('get-session-meta'),
  ipcRenderer: electronAPI.ipcRenderer,
  showNotification: electronAPI.showNotification,
  sendMsg: electronAPI.sendMsg,
  notifyOnline: electronAPI.notifyOnline,
  getUserInfo: electronAPI.getUserInfo,
  getTranslateConfigNew: (args) => ipcRenderer.invoke('controller.translateConfigCtr.getTranslateConfigNew', args),
  translateText: (args) => ipcRenderer.invoke('translate-text', args),
};

const exposeElectronAPINow = (api) => {
  contextBridge.exposeInMainWorld('electronAPI', api);
};

if (IS_LINE_CHROME_EXTENSION_PAGE) {
  exposeElectronAPINow(lineExtensionElectronAPI);
} else if (!IS_CHROME_EXTENSION_PAGE && !IS_X_PLATFORM) {
  // 非 X：立即暴露；X 等登录后再暴露（见下方 startXDeferredBridgeWatchers）
  exposeElectronAPINow(electronAPI);
}

// requestScriptInjection 在同文件被调用多次（含兜底监听），尽快触发 execute-js-operation，且保证只真正发送一次！
let hasRequestedScriptInjection = false;
let lastScriptInjectionUrl = '';
let lastScriptInjectionAt = 0;
const requestScriptInjection = (opts = {}) => {
  if (IS_CHROME_EXTENSION_PAGE && !IS_LINE_CHROME_EXTENSION_PAGE) return;
  // X：未登录时禁止请求注入（主进程侧还有二次门闩）
  if (shouldDeferXBridgeAndScripts()) return;
  const currentURL = window.location.href;
  if (!currentURL || currentURL === 'about:blank') return;
  const force = !!opts.force;
  const now = Date.now();
  if (!force && hasRequestedScriptInjection) return;
  if (force && currentURL === lastScriptInjectionUrl && now - lastScriptInjectionAt < 350) return;
  hasRequestedScriptInjection = true;
  lastScriptInjectionUrl = currentURL;
  lastScriptInjectionAt = now;
  ipcRenderer.send('execute-js-operation', currentURL);
};

if (IS_X_PLATFORM && !IS_CHROME_EXTENSION_PAGE) {
  // 已登录会话（persist cookie）：尽快挂桥；未登录则保持页面干净
  startXDeferredBridgeWatchers(() =>
    tryExposeXBridgeAfterLogin(() => {
      hasRequestedScriptInjection = false;
      requestScriptInjection({ force: true });
    })
  );
} else {
  // preload 阶段尽早触发一次，保证首次加载可注入到页面生命周期内。
  requestScriptInjection();
  // 兜底：DOMContentLoaded / load 阶段再次尝试，避免初始化时 URL 为空。
  const requestScriptInjectionForce = () => requestScriptInjection({ force: true });
  window.addEventListener('DOMContentLoaded', requestScriptInjectionForce, { once: true });
  window.addEventListener('load', requestScriptInjectionForce, { once: true });
}

// ========== 全局渲染进程错误上报 ==========
// 捕获未处理的同步错误（JS 运行时错误）
window.addEventListener('error', (event) => {
  if (IS_CHROME_EXTENSION_PAGE) return;
  ipcRenderer.send('renderer-log-error', {
    type: 'window-error',
    message: event.message,
    filename: event.filename,
    lineno: event.lineno,
    colno: event.colno,
    stack: event.error ? event.error.stack : '',
    url: window.location.href,
  });
});

// 捕获未处理的 Promise rejection
window.addEventListener('unhandledrejection', (event) => {
  if (IS_CHROME_EXTENSION_PAGE) return;
  const reason = event.reason;
  ipcRenderer.send('renderer-log-error', {
    type: 'unhandled-rejection',
    message: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack : '',
    url: window.location.href,
  });
});
