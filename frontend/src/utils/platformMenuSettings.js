export const PLATFORM_MENU_SETTINGS_STORAGE_KEY = 'chat365-platform-menu-settings';
export const PLATFORM_MENU_SETTINGS_CHANGED_EVENT = 'chat365-platform-menu-settings-changed';

function logPlatformMenuSettings(action, payload) {
  console.log(`[platformMenuSettings] ${action}`, payload);
}

export const defaultPlatformMenuSettings = [
  { id: 'liveChat', name: 'TalkNow', path: '/home/livechat', visible: true },
  { id: 'whatsApp', name: 'WhatsApp', path: '/home/whatsapp', visible: true },
  { id: 'telegram', name: 'Telegram', path: '/home/telegram', visible: true },
  { id: 'faceBook', name: 'Facebook', path: '/home/facebook', visible: true },
  { id: 'x', name: 'X', path: '/home/x', visible: true },
  { id: 'tikTok', name: 'TikTok', path: '/home/tiktok', visible: true },
  { id: 'messenger', name: 'Messenger', path: '/home/messenger', visible: true },
  { id: 'instagram', name: 'Instagram', path: '/home/instagram', visible: true },
  { id: 'zalo', name: 'Zalo', path: '/home/zalo', visible: true },
  { id: 'line', name: 'Line', path: '/home/line', visible: true },
  { id: 'browser', name: 'Browser', path: '/home/browser', visible: true},
];

const defaultMenuMap = new Map(defaultPlatformMenuSettings.map(item => [item.id, item]));

export function sanitizePlatformMenuSettings(rawSettings) {
  const settingsList = Array.isArray(rawSettings) ? rawSettings : [];
  const settingsMap = new Map();
  const orderedIds = [];

  settingsList.forEach(item => {
    if (!item || !item.id || !defaultMenuMap.has(item.id) || settingsMap.has(item.id)) {
      return;
    }
    settingsMap.set(item.id, item);
    orderedIds.push(item.id);
  });

  defaultPlatformMenuSettings.forEach(item => {
    if (!settingsMap.has(item.id)) {
      orderedIds.push(item.id);
    }
  });

  return orderedIds.map(id => {
    const defaultItem = defaultMenuMap.get(id);
    const savedItem = settingsMap.get(id) || {};
    return {
      ...defaultItem,
      visible: savedItem.visible === undefined ? defaultItem.visible : !!savedItem.visible,
    };
  });
}

export function loadPlatformMenuSettings() {
  try {
    const raw = localStorage.getItem(PLATFORM_MENU_SETTINGS_STORAGE_KEY);
    if (!raw) {
      const fallbackSettings = sanitizePlatformMenuSettings(defaultPlatformMenuSettings);
      logPlatformMenuSettings('load:no-local-storage-use-default', {
        storageKey: PLATFORM_MENU_SETTINGS_STORAGE_KEY,
        settings: fallbackSettings,
      });
      return fallbackSettings;
    }
    const normalizedSettings = sanitizePlatformMenuSettings(JSON.parse(raw));
    logPlatformMenuSettings('load:from-local-storage', {
      storageKey: PLATFORM_MENU_SETTINGS_STORAGE_KEY,
      raw,
      settings: normalizedSettings,
    });
    return normalizedSettings;
  } catch (error) {
    console.warn('loadPlatformMenuSettings failed:', error);
    const fallbackSettings = sanitizePlatformMenuSettings(defaultPlatformMenuSettings);
    logPlatformMenuSettings('load:error-use-default', {
      storageKey: PLATFORM_MENU_SETTINGS_STORAGE_KEY,
      error: error?.message || String(error),
      settings: fallbackSettings,
    });
    return fallbackSettings;
  }
}

export function savePlatformMenuSettings(settings) {
  const normalizedSettings = sanitizePlatformMenuSettings(settings);
  localStorage.setItem(PLATFORM_MENU_SETTINGS_STORAGE_KEY, JSON.stringify(normalizedSettings));
  logPlatformMenuSettings('save:to-local-storage', {
    storageKey: PLATFORM_MENU_SETTINGS_STORAGE_KEY,
    settings: normalizedSettings,
  });
  window.dispatchEvent(new CustomEvent(PLATFORM_MENU_SETTINGS_CHANGED_EVENT, {
    detail: normalizedSettings,
  }));
  return normalizedSettings;
}

export function subscribePlatformMenuSettingsChange(callback) {
  const handler = event => {
    callback(event?.detail || loadPlatformMenuSettings());
  };
  window.addEventListener(PLATFORM_MENU_SETTINGS_CHANGED_EVENT, handler);
  return () => window.removeEventListener(PLATFORM_MENU_SETTINGS_CHANGED_EVENT, handler);
}
