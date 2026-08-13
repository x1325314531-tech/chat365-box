export const PLATFORM_MENU_SETTINGS_STORAGE_KEY = 'chat365-platform-menu-settings';
export const PLATFORM_MENU_SETTINGS_CHANGED_EVENT = 'chat365-platform-menu-settings-changed';

function logPlatformMenuSettings(action, payload) {
  console.log(`[platformMenuSettings] ${action}`, payload);
}

/**
 * 侧栏平台菜单唯一数据源。
 * - visible：用户可改（localStorage）
 * - isPlatformTarget：是否会话 WebView 平台页（与 Index / SessionSettings 共用）
 */
export const defaultPlatformMenuSettings = [
  { id: 'liveChat', name: 'TalkNow', path: '/home/livechat', visible: true, isPlatformTarget: false },
  { id: 'groupChat', name: 'GroupChat', path: '/home/groupchat', visible: true, isPlatformTarget: false },
  { id: 'whatsApp', name: 'WhatsApp', path: '/home/whatsapp', visible: true, isPlatformTarget: true },
  { id: 'telegram', name: 'Telegram', path: '/home/telegram', visible: true, isPlatformTarget: true },
  { id: 'faceBook', name: 'Facebook', path: '/home/facebook', visible: true, isPlatformTarget: true },
  { id: 'x', name: 'X', path: '/home/x', visible: true, isPlatformTarget: true },
  { id: 'tikTok', name: 'TikTok', path: '/home/tiktok', visible: true, isPlatformTarget: true },
  { id: 'messenger', name: 'Messenger', path: '/home/messenger', visible: true, isPlatformTarget: true },
  { id: 'instagram', name: 'Instagram', path: '/home/instagram', visible: true, isPlatformTarget: true },
  { id: 'zalo', name: 'Zalo', path: '/home/zalo', visible: true, isPlatformTarget: true },
  { id: 'line', name: 'Line', path: '/home/line', visible: true, isPlatformTarget: true, isBeta: false },
  { id: 'browser', name: 'Browser', path: '/home/browser', visible: true, isPlatformTarget: true, isBeta: false },
];

const defaultMenuMap = new Map(defaultPlatformMenuSettings.map((item) => [item.id, item]));

/** 当前路由是否落在「会话平台页」上（用于 SessionSettings 关闭后是否恢复 WebView） */
export function isSessionPlatformPagePath(path) {
  const raw = String(path || '').split('?')[0].split('#')[0].replace(/\/+$/, '') || '';
  if (!raw) return false;
  const lower = raw.toLowerCase();
  return defaultPlatformMenuSettings.some((item) => {
    if (!item?.isPlatformTarget || !item?.path) return false;
    const base = String(item.path).replace(/\/+$/, '').toLowerCase();
    return lower === base || lower.startsWith(`${base}/`);
  });
}

/**
 * 根据路由 path 解析侧栏菜单 id（home / 平台 id / ''）
 * 与 defaultPlatformMenuSettings.path 对齐，避免 Index 手写 path.includes
 */
export function resolvePlatformMenuIdByPath(path) {
  const raw = String(path || '').split('?')[0].split('#')[0] || '';
  const normalized = (raw.replace(/\/+$/, '') || '').toLowerCase();
  if (!normalized || normalized === '/home') return 'home';

  const hit = defaultPlatformMenuSettings.find((item) => {
    const base = String(item?.path || '').replace(/\/+$/, '').toLowerCase();
    return !!base && (normalized === base || normalized.startsWith(`${base}/`));
  });
  return hit?.id || '';
}

export function sanitizePlatformMenuSettings(rawSettings) {
  const settingsList = Array.isArray(rawSettings) ? rawSettings : [];
  const settingsMap = new Map();
  const orderedIds = [];

  settingsList.forEach((item) => {
    if (!item || !item.id || !defaultMenuMap.has(item.id) || settingsMap.has(item.id)) {
      return;
    }
    settingsMap.set(item.id, item);
    orderedIds.push(item.id);
  });

  defaultPlatformMenuSettings.forEach((item) => {
    if (!settingsMap.has(item.id)) {
      orderedIds.push(item.id);
    }
  });

  return orderedIds.map((id) => {
    const defaultItem = defaultMenuMap.get(id);
    const savedItem = settingsMap.get(id) || {};
    return {
      ...defaultItem,
      // 仅 visible 允许被用户配置覆盖；isPlatformTarget / path / name 以默认表为准
      visible: savedItem.visible === undefined ? defaultItem.visible : !!savedItem.visible,
      isPlatformTarget: !!defaultItem.isPlatformTarget,
      isBeta: defaultItem.isBeta,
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
  const handler = (event) => {
    callback(event?.detail || loadPlatformMenuSettings());
  };
  window.addEventListener(PLATFORM_MENU_SETTINGS_CHANGED_EVENT, handler);
  return () => window.removeEventListener(PLATFORM_MENU_SETTINGS_CHANGED_EVENT, handler);
}
