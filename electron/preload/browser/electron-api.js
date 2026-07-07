'use strict';

function createMetaApi({ ipcRenderer, sessionMeta = {} }) {
  return {
    cardId: sessionMeta.cardId || '',
    platform: sessionMeta.platform || '',
    platformUrl: sessionMeta.platformUrl || '',
    getSessionMeta: () => ipcRenderer.invoke('get-session-meta'),
    getFrontendSelection: () => ipcRenderer.invoke('controller.window.getFrontendSelection'),
  };
}

function createIpcApi({ ipcRenderer }) {
  return {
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
  };
}

function createNotifyApi({ ipcRenderer, showNotification }) {
  return {
    sendFilterNotify: (data) => {
      ipcRenderer.send('filter-notify', data);
    },
    showNotification: (opts) => showNotification(opts),
  };
}

function createServiceApi({ ipcRenderer }) {
  return {
    languageList: (force = false) => {
      return ipcRenderer.invoke('controller.referenceDataCtr.getLanguageList', { force: !!force });
    },
    translateText: (args) => {
      return ipcRenderer.invoke('translate-text', args);
    },
    sendMsg: (args) => {
      return ipcRenderer.invoke('notify-online', args);
    },
    notifyOnline: (args) => {
      return ipcRenderer.invoke('notify-online', args);
    },
    newMsgNotify: (args) => {
      return ipcRenderer.invoke('new-message-notify', args);
    },
    showUserPortraitPanel: (args) => {
      return ipcRenderer.invoke('show-user-portrait-panel', args);
    },
    simulateTyping: (args) => {
      return ipcRenderer.invoke('simulate-typing', args);
    },
    getTranslateConfig: () => {
      return ipcRenderer.invoke('get-translate-config');
    },
    getTenantConfig: () => {
      return ipcRenderer.invoke('get-tenant-config');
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
    getAiConfig: () => {
      return ipcRenderer.invoke('get-ai-config');
    },
    saveAiConfig: (args) => {
      return ipcRenderer.invoke('save-ai-config', args);
    },
    getAiTranslateConfig: () => {
      return ipcRenderer.invoke('get-ai-translate-config');
    },
    saveAiTranslateConfig: (args) => {
      return ipcRenderer.invoke('save-ai-translate-config', args);
    },
    checkSensitiveContent: (args) => {
      return ipcRenderer.invoke('check-sensitive-content', args);
    },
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
  };
}

function createDbApi({ ipcRenderer }) {
  return {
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
    },
  };
}

function createBrowserElectronApi(ctx = {}) {
  return {
    ...createMetaApi(ctx),
    ...createIpcApi(ctx),
    ...createNotifyApi(ctx),
    ...createServiceApi(ctx),
    ...createDbApi(ctx),
  };
}

module.exports = {
  createBrowserElectronApi,
};
