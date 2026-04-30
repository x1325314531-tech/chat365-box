'use strict';

function getSessionConfig(chatId, getConfigJsonStorage) {
  if (!chatId) return null;
  const configStorage = getConfigJsonStorage();
  const allSessionConfig = configStorage.getItem('aiSessionConfig') || {};
  return allSessionConfig[chatId] || null;
}

function saveSessionConfig(args = {}, getConfigJsonStorage) {
  const { chatId, config } = args;
  if (!chatId || !config) {
    return { status: false, message: 'chatId and config are required' };
  }

  const configStorage = getConfigJsonStorage();
  const allSessionConfig = configStorage.getItem('aiSessionConfig') || {};
  allSessionConfig[chatId] = config;
  configStorage.setItem('aiSessionConfig', allSessionConfig);

  return { status: true };
}

async function getChatHistory(args = {}, { app, Log }) {
  const chatId = typeof args === 'string' ? args : args?.chatId;
  const countRaw = typeof args === 'object' ? args?.count : undefined;
  const count = Number.isFinite(Number(countRaw)) ? Math.max(1, Math.min(50, Number(countRaw))) : 3;

  if (!chatId) {
    return [];
  }

  Log.info(`[getChatHistory] Attempting lookup for identifier: ${chatId}`);
  let targetId = chatId;
  let view = app.viewsMap.get(targetId);

  if (!view) {
    Log.info(`[getChatHistory] Direct lookup failed for ${chatId}, checking DB for correct service id...`);
    const card = await app.sdb.selectOne('cards', { card_id: chatId });
    if (card && card.card_id && app.viewsMap.has(card.card_id)) {
      targetId = card.card_id;
      view = app.viewsMap.get(targetId);
      Log.info(`[getChatHistory] Found view via DB resolution: ${targetId}`);
    }
  }

  if (!view) {
    Log.info('[getChatHistory] DB resolution failed, trying last resort (active card)...');
    const activeCard = await app.sdb.selectOne('cards', { active_status: 'true' });
    if (activeCard && activeCard.card_id && app.viewsMap.has(activeCard.card_id)) {
      targetId = activeCard.card_id;
      view = app.viewsMap.get(targetId);
      Log.info(`[getChatHistory] Found view via active card fallback: ${targetId}`);
    }
  }

  if (!view && app.viewsMap.size === 1) {
    const onlyKey = Array.from(app.viewsMap.keys())[0];
    targetId = String(onlyKey);
    view = app.viewsMap.get(targetId);
    Log.info(`[getChatHistory] Only one active view found in runtime, using it as last resort: ${targetId}`);
  }

  if (!view || !view.webContents || view.webContents.isDestroyed()) {
    const availableKeys = Array.from(app.viewsMap.keys());
    Log.warn(`[getChatHistory] View not found for targetId: ${targetId}. Available keys in viewsMap:`, availableKeys);
    return [];
  }

  const script = `
    (() => {
      const limit = ${count};
      const probes = {
        '.message-in': document.querySelectorAll('.message-in').length,
        '.message-out': document.querySelectorAll('.message-out').length,
        '[data-testid="msg-container"]': document.querySelectorAll('[data-testid="msg-container"]').length,
        '[role="row"]': document.querySelectorAll('[role="row"]').length,
        '[data-testid="selectable-text"]': document.querySelectorAll('[data-testid="selectable-text"]').length,
        '[data-testid="copyable-text"]': document.querySelectorAll('[data-testid="copyable-text"]').length,
        '.copyable-text': document.querySelectorAll('.copyable-text').length,
        '[data-testid="conversation-panel-messages"]': document.querySelectorAll('[data-testid="conversation-panel-messages"]').length,
        '[data-testid="msg-text"]': document.querySelectorAll('[data-testid="msg-text"]').length,
        '[class*="message"]': document.querySelectorAll('[class*="message"]').length,
      };

      const panel = document.querySelector('[data-testid="conversation-panel-messages"]') ||
                    document.querySelector('[role="application"]');
      let panelChildInfo = [];
      if (panel) {
        const children = panel.children;
        for (let i = 0; i < Math.min(children.length, 8); i++) {
          const c = children[i];
          panelChildInfo.push({
            tag: c.tagName,
            classes: c.className ? c.className.substring(0, 100) : '',
            testid: c.getAttribute('data-testid') || '',
            role: c.getAttribute('role') || '',
            childCount: c.children.length
          });
        }
      }

      let messages = [];
      const selectorGroups = [
        '.message-in, .message-out',
        '[data-testid="msg-container"]',
        '[role="row"]',
        '.copyable-text'
      ];
      for (const sel of selectorGroups) {
        messages = Array.from(document.querySelectorAll(sel));
        if (messages.length > 0) break;
      }

      messages = messages.filter(m => m.innerText && m.innerText.length > 3);
      const results = messages.slice(-limit).map((msg) => {
        const isOut = msg.classList.contains('message-out') ||
                      !!msg.closest('.message-out') ||
                      msg.querySelector('.message-out') !== null;
        const selText = msg.querySelector('[data-testid="selectable-text"]');
        const rawSelText = selText ? selText.innerText : null;
        const copyText = msg.querySelector('.copyable-text');
        const rawCopyText = copyText ? copyText.innerText : null;
        const rawMsgText = (msg.innerText || '').substring(0, 100);
        let content = rawSelText || rawCopyText || rawMsgText || '';
        content = content.trim();
        return {
          type: isOut ? 'assistant' : 'user',
          content: content,
        };
      }).filter(item => item.content && item.content.length > 0);

      return { probes, panelChildInfo, results };
    })();
  `;

  try {
    const raw = await view.webContents.executeJavaScript(script, true);
    Log.error(`[getChatHistory] DOM probes for ${chatId}:`, raw?.probes);
    Log.error('[getChatHistory] Panel children:', raw?.panelChildInfo);
    Log.error('[getChatHistory] Results:', raw?.results);
    const history = raw?.results || [];
    return Array.isArray(history) ? history : [];
  } catch (error) {
    Log.error(`[getChatHistory] execute script failed for ${chatId}:`, error);
    return [];
  }
}

async function sendToWv(args = {}, { app, Log }) {
  const chatIdRaw = args?.chatId || args?.cardId || '';
  const channel = args?.channel;
  const argsList = Array.isArray(args?.args)
    ? args.args
    : (args?.payload !== undefined ? [args.payload] : []);

  if (!channel) {
    return { status: false, message: 'channel is required' };
  }

  let targetChatId = chatIdRaw ? String(chatIdRaw) : '';
  let view = targetChatId ? app.viewsMap.get(targetChatId) : null;

  if (!view || !view.webContents || view.webContents.isDestroyed()) {
    try {
      const activeCard = await app.sdb.selectOne('cards', { active_status: 'true', platform: 'WhatsApp' });
      if (activeCard?.card_id) {
        targetChatId = String(activeCard.card_id);
        view = app.viewsMap.get(targetChatId);
      }
      if (!view || !view.webContents || view.webContents.isDestroyed()) {
        const anyActiveCard = await app.sdb.selectOne('cards', { active_status: 'true' });
        if (anyActiveCard?.card_id) {
          targetChatId = String(anyActiveCard.card_id);
          view = app.viewsMap.get(targetChatId);
        }
      }
      if (!view || !view.webContents || view.webContents.isDestroyed()) {
        for (const [key, v] of app.viewsMap) {
          if (v && !v.webContents.isDestroyed()) {
            targetChatId = key;
            view = v;
            break;
          }
        }
      }
    } catch (error) {
      Log.error('[sendToWv] resolve active card failed:', error);
    }
  }

  if (!view || !view.webContents || view.webContents.isDestroyed()) {
    Log.warn(`[sendToWv] target webview not found. chatId=${chatIdRaw}`);
    return { status: false, message: 'target webview not found' };
  }

  try {
    view.webContents.send(channel, ...argsList);
    return { status: true, chatId: targetChatId };
  } catch (error) {
    Log.error(`[sendToWv] send failed. chatId=${targetChatId}, channel=${channel}:`, error);
    return { status: false, message: error.message || 'send failed' };
  }
}

// 解析并返回当前可用的会话 WebView（按 cardId/chatId + 激活卡片兜底）。
async function resolveGuestWebView(args = {}, { app, Log }) {
  const chatIdRaw = args?.chatId || args?.cardId || '';
  let targetChatId = chatIdRaw ? String(chatIdRaw) : '';
  let view = targetChatId ? app.viewsMap.get(targetChatId) : null;

  if (!view || !view.webContents || view.webContents.isDestroyed()) {
    try {
      const activeCard = await app.sdb.selectOne('cards', { active_status: 'true', platform: 'WhatsApp' });
      if (activeCard?.card_id) {
        targetChatId = String(activeCard.card_id);
        view = app.viewsMap.get(targetChatId);
      }
      if (!view || !view.webContents || view.webContents.isDestroyed()) {
        const anyActiveCard = await app.sdb.selectOne('cards', { active_status: 'true' });
        if (anyActiveCard?.card_id) {
          targetChatId = String(anyActiveCard.card_id);
          view = app.viewsMap.get(targetChatId);
        }
      }
      if (!view || !view.webContents || view.webContents.isDestroyed()) {
        for (const [key, v] of app.viewsMap) {
          if (v && !v.webContents.isDestroyed()) {
            targetChatId = key;
            view = v;
            break;
          }
        }
      }
    } catch (error) {
      Log.error('[resolveGuestWebView] resolve active card failed:', error);
    }
  }

  return { view, targetChatId };
}


// 向目标会话 WebView 发送 IPC 事件（复用统一的视图解析逻辑）。功能跟sendToWv一样，后期sendToWv改成sendToWebViewAndRunIpc
async function sendToWebViewAndRunIpc(args = {}, helpers) {
  const { app, Log } = helpers;
  const channel = args?.channel;
  const argsList = Array.isArray(args?.args)
    ? args.args
    : (args?.payload !== undefined ? [args.payload] : []);

  if (!channel) {
    return { status: false, message: 'channel is required' };
  }

  const chatIdRaw = args?.chatId || args?.cardId || '';
  const { view, targetChatId } = await resolveGuestWebView(args, { app, Log });

  if (!view || !view.webContents || view.webContents.isDestroyed()) {
    Log.warn(`[sendToWebViewAndRunIpc] target webview not found. chatId=${chatIdRaw}`);
    return { status: false, message: 'target webview not found' };
  }

  try {
    view.webContents.send(channel, ...argsList);
    return { status: true, chatId: targetChatId };
  } catch (error) {
    Log.error(`[sendToWebViewAndRunIpc] send failed. chatId=${targetChatId}, channel=${channel}:`, error);
    return { status: false, message: error.message || 'send failed' };
  }
}

// 在目标会话 WebView 中执行一段 JS 并返回执行结果。
async function sendToWebViewAndRunJS(args = {}, { app, Log }) {
  const code = args?.code;
  if (typeof code !== 'string' || !code.trim()) {
    return { status: false, message: 'code is required' };
  }

  const chatIdRaw = args?.chatId || args?.cardId || '';
  const { view, targetChatId } = await resolveGuestWebView(args, { app, Log });

  if (!view || !view.webContents || view.webContents.isDestroyed()) {
    Log.warn(`[sendToWebViewAndRunJS] target webview not found. chatId=${chatIdRaw}`);
    return { status: false, message: 'target webview not found' };
  }

  try {
    const data = await view.webContents.executeJavaScript(code, true);
    return { status: true, chatId: targetChatId, data };
  } catch (error) {
    Log.error('[sendToWebViewAndRunJS] execute failed:', error);
    return { status: false, message: error.message || String(error) };
  }
}

module.exports = {
  getSessionConfig,
  saveSessionConfig,
  getChatHistory,
  sendToWv,
  sendToWebViewAndRunIpc,
  sendToWebViewAndRunJS,
};
