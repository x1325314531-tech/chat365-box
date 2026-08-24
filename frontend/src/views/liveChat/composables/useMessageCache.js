import {
  getCryptoSubtle,
  randomBase64Key,
  importAesGcmKey,
  encryptJsonWithKey,
  decryptJsonWithKey,
} from '../utils/messageCrypto';

const IDB_CACHE_ENCRYPT_FIELDS = ['content', 'translatedContent', 'originalContent', 'url', 'fileUrl', 'mediaUrl', 'fileName'];
const IDB_SESSION_MESSAGE_LIMIT = 300;

const openMsgDb = () => {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const req = window.indexedDB.open('imServiceDb', 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('messages')) {
        const store = db.createObjectStore('messages', { keyPath: 'key' });
        store.createIndex('bySessionId', 'sessionId', { unique: false });
        store.createIndex('bySessionTime', ['sessionId', 'sortTime'], { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('open indexedDB failed'));
  });
};

const toIdbSafeJson = (value, fallback = null) => {
  if (value == null) return fallback;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (error) {
    return fallback;
  }
};

export const toSortTime = (t) => {
  if (!t) return 0;
  const n = Date.parse(t);
  return Number.isFinite(n) ? n : 0;
};

export const normalizeSessionId = (sessionId) => sessionId == null ? '' : String(sessionId);

export const getMessageMergeKey = (msg) => {
  if (!msg) return '';
  if (msg.id != null) return `id:${msg.id}`;
  return `fallback:${msg.sendId || ''}:${msg.messageType || 0}:${msg.createTime || ''}:${msg.content || ''}`;
};

const normalizeMessageForCache = (sessionId, msg) => {
  const sid = normalizeSessionId(sessionId);
  const idPart = msg.id != null ? `id:${msg.id}` : `temp:${msg.tempId || Date.now()}`;
  const sortTime = toSortTime(msg.createTime) || Date.now();
  const safeReadList = toIdbSafeJson(msg.readList, null);
  const safeReadAccounts = toIdbSafeJson(msg.readAccounts, null);
  const safeReadCount = Number(
    msg.readCount ?? (Array.isArray(safeReadAccounts) ? safeReadAccounts.length : 0)
  ) || 0;
  return {
    key: `${sid}:${idPart}`,
    sessionId: sid,
    sortTime,
    id: msg.id != null ? msg.id : null,
    tempId: msg.tempId || null,
    content: msg.content,
    translatedContent: msg.translatedContent || '',
    messageType: msg.messageType,
    sendId: msg.sendId,
    createTime: msg.createTime,
    contextId: msg.contextId || null,
    messageStatus: msg.messageStatus || 0,
    sendFailed: msg.sendFailed || false,
    sendPending: msg.sendPending || false,
    fileName: String(msg.fileName || msg.name || '').trim() || '',
    readList: safeReadList,
    readAccounts: safeReadAccounts,
    readCount: safeReadCount,
  };
};

const mapCachedMessageRow = (r) => ({
  id: r.id,
  tempId: r.tempId,
  content: r.content,
  translatedContent: r.translatedContent,
  messageType: r.messageType,
  sendId: r.sendId,
  createTime: r.createTime,
  contextId: r.contextId,
  messageStatus: r.messageStatus,
  sendFailed: r.sendFailed || false,
  sendPending: r.sendPending || false,
  fileName: r.fileName || r.name || '',
  // 已读回执状态（与 normalizeMessageForCache 对应）
  readList: r.readList ?? null,
  readAccounts: r.readAccounts || null,
  readCount: r.readCount ?? 0,
});

const isPinnedLocalMessage = (msg) => msg?.sendPending === true || msg?.sendFailed === true;

export function useMessageCache({ currentUserId, messages, maxRenderedMessages = 300 } = {}) {
  let localCacheCryptoKeyPromise = null;

  const getLocalCacheCryptoKey = async () => {
    if (localCacheCryptoKeyPromise) return localCacheCryptoKeyPromise;
    localCacheCryptoKeyPromise = (async () => {
      if (!getCryptoSubtle() || !window.crypto?.getRandomValues) return null;
      const keyName = `chat365_im_cache_aes_key_${currentUserId?.value || 'default'}`;
      let rawKey = localStorage.getItem(keyName);
      if (!rawKey) {
        rawKey = randomBase64Key();
        localStorage.setItem(keyName, rawKey);
      }
      return importAesGcmKey(rawKey);
    })().catch((error) => {
      console.warn('[imService] local IndexedDB encryption unavailable:', error);
      return null;
    });
    return localCacheCryptoKeyPromise;
  };

  const encryptMessageCacheRow = async (row) => {
    const key = await getLocalCacheCryptoKey();
    if (!key || !row) return row;
    const sensitive = {};
    IDB_CACHE_ENCRYPT_FIELDS.forEach((field) => {
      if (row[field] != null && row[field] !== '') sensitive[field] = row[field];
    });
    if (!Object.keys(sensitive).length) return row;
    try {
      const encrypted = await encryptJsonWithKey(key, sensitive);
      if (!encrypted) return row;
      const next = { ...row };
      IDB_CACHE_ENCRYPT_FIELDS.forEach((field) => {
        if (field in next) next[field] = '';
      });
      next.enc = 1;
      next.alg = 'AES-256-GCM';
      next.encryptedFields = Object.keys(sensitive);
      next.cacheIv = encrypted.iv;
      next.cacheCiphertext = encrypted.ciphertext;
      return next;
    } catch (error) {
      console.warn('[imService] encrypt IndexedDB row failed:', error);
      return row;
    }
  };

  const decryptMessageCacheRow = async (row) => {
    if (!row || Number(row.enc) !== 1 || row.alg !== 'AES-256-GCM' || !row.cacheIv || !row.cacheCiphertext) {
      return row;
    }
    const key = await getLocalCacheCryptoKey();
    if (!key) return row;
    try {
      const decrypted = await decryptJsonWithKey(key, {
        iv: row.cacheIv,
        ciphertext: row.cacheCiphertext,
      });
      return { ...row, ...(decrypted || {}) };
    } catch (error) {
      console.warn('[imService] decrypt IndexedDB row failed:', error);
      return row;
    }
  };

  const normalizeMessageForCacheEncrypted = async (sessionId, msg) =>
    encryptMessageCacheRow(normalizeMessageForCache(sessionId, msg));

  const trimMessagesForRender = (list = []) => {
    if (!Array.isArray(list) || list.length <= maxRenderedMessages) return list || [];
    const recentStart = Math.max(0, list.length - maxRenderedMessages);
    const recent = list.slice(recentStart);
    const pinned = list.slice(0, recentStart).filter(isPinnedLocalMessage);
    return [...pinned, ...recent];
  };

  const applyRenderedMessageLimit = () => {
    if (messages) messages.value = trimMessagesForRender(messages.value);
  };

  const idbGetSessionMessages = async (sessionId) => {
    const sid = normalizeSessionId(sessionId);
    if (!sid) return [];
    try {
      const db = await openMsgDb();
      const rawRows = await new Promise((resolve, reject) => {
        const tx = db.transaction(['messages'], 'readonly');
        const store = tx.objectStore('messages');
        const index = store.index('bySessionTime');
        const range = window.IDBKeyRange.bound([sid, 0], [sid, Number.MAX_SAFE_INTEGER]);
        const rows = [];
        const req = index.openCursor(range, 'prev');
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (!cursor || rows.length >= IDB_SESSION_MESSAGE_LIMIT) {
            resolve(rows.reverse());
            return;
          }
          rows.push(cursor.value);
          cursor.continue();
        };
        req.onerror = () => reject(req.error || new Error('cursor failed'));
        tx.oncomplete = () => db.close();
      });
      const rows = await Promise.all(rawRows.map(decryptMessageCacheRow));
      return rows.map(mapCachedMessageRow);
    } catch (e) {
      return [];
    }
  };

  const idbUpsertMessage = async (sessionId, msg) => {
    const sid = normalizeSessionId(sessionId);
    if (!sid) return;
    try {
      const row = await normalizeMessageForCacheEncrypted(sid, msg);
      const db = await openMsgDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['messages'], 'readwrite');
        const store = tx.objectStore('messages');
        store.put(row);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('put failed'));
      });
      db.close();
    } catch (e) { /* ignore */ }
  };

  const idbReplaceSessionMessages = async (sessionId, msgs) => {
    const sid = normalizeSessionId(sessionId);
    if (!sid) return;
    try {
      const limitedMessages = trimMessagesForRender(msgs || []);
      const rows = await Promise.all(limitedMessages.map(m => normalizeMessageForCacheEncrypted(sid, m)));
      const db = await openMsgDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['messages'], 'readwrite');
        const store = tx.objectStore('messages');
        const index = store.index('bySessionId');
        const range = window.IDBKeyRange.only(sid);
        const delReq = index.openCursor(range);
        delReq.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          } else {
            rows.forEach(row => store.put(row));
          }
        };
        delReq.onerror = () => reject(delReq.error || new Error('cursor failed'));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('tx failed'));
      });
      db.close();
    } catch (e) { /* ignore */ }
  };

  return {
    applyRenderedMessageLimit,
    getMessageMergeKey,
    idbGetSessionMessages,
    idbReplaceSessionMessages,
    idbUpsertMessage,
    normalizeSessionId,
    toSortTime,
    trimMessagesForRender,
  };
}
