import './cache.js';

const chromeApi = globalThis.chrome;
const hasActionApi = !!chromeApi?.action?.onClicked?.addListener;
const hasWindowsApi = !!chromeApi?.windows;
const hasStorageApi = !!chromeApi?.storage?.local;

if (hasActionApi && hasWindowsApi && hasStorageApi) {
  const mainWindowId = {
    get: async () => (await chrome.storage.local.get('mainWindow'))?.mainWindow ?? null,
    set: async (value) => await chrome.storage.local.set({ mainWindow: value }),
    remove: async () => await chrome.storage.local.remove('mainWindow'),
  };

  const removeDatabase = (db) =>
    new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase(db.name);
      req.onsuccess = () => resolve();
      req.onerror = (event) => reject(event);
      req.onblocked = () => reject(new Error('deleteDatabase blocked'));
    });

  const checkAndDeleteLegacyData = async () => {
    if ((await chrome.storage.local.get('isOpenedBefore'))?.isOpenedBefore) return;
    await chrome.storage.local.clear();
    const databases = await indexedDB.databases();
    for (const db of databases) await removeDatabase(db);
    await chrome.storage.local.set({ isOpenedBefore: true });
  };

  chrome.action.onClicked.addListener(async () => {
    const existingWindowId = await mainWindowId.get();
    if (existingWindowId) {
      const focused = await new Promise((resolve) => {
        chrome.windows.update(existingWindowId, { focused: true }, (win) => {
          if (win) resolve(true);
          else {
            mainWindowId.remove();
            resolve(false);
          }
        });
      });
      if (focused) return;
    }

    await checkAndDeleteLegacyData().catch((error) => {
      console.warn('Failed to delete legacy data', error);
    });

    const displays = await chrome.system.display.getInfo();
    const { bounds } = displays[0];
    const pos = { left: bounds.left + bounds.width / 2 - 400, top: bounds.top + bounds.height / 2 - 290 };
    const win = await chrome.windows.create({
      url: chrome.runtime.getURL('index.html'),
      focused: true,
      left: Math.floor(pos.left),
      top: Math.floor(pos.top),
      width: 800,
      height: 580,
      type: 'panel',
    });
    mainWindowId.set(win.id);
    chrome.action.setIcon({
      path: {
        32: '../../line_logo_32x32_on.png',
        48: '../../line_logo_48x48_on.png',
        64: '../../line_logo_64x64_on.png',
        96: '../../line_logo_96x96_on.png',
        128: '../../line_logo_128x128_on.png',
      },
    });
    chrome.action.setBadgeBackgroundColor({ color: '#df4d0f' });
  });

  chrome.windows.onRemoved.addListener(async (windowId) => {
    if ((await mainWindowId.get()) !== windowId) return;
    chrome.action.setIcon({
      path: {
        32: '../../line_logo_32x32_off.png',
        48: '../../line_logo_48x48_off.png',
        64: '../../line_logo_64x64_off.png',
        96: '../../line_logo_96x96_off.png',
        128: '../../line_logo_128x128_off.png',
      },
    });
    chrome.action.setBadgeText({ text: '' });
    mainWindowId.remove();
  });
} else {
  console.info('[LINE extension] chrome.action/windows APIs unavailable; browser action background disabled.');
}
