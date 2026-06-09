/**
 * WhatsApp 内部 Store Hook + model-storage chat 缓存索引。
 * 不依赖 DOM/Fiber；优先读 Store.Chat 模型，回退 IndexedDB chat 表（JID user = 号码）。
 * 控制台：window.__chat365_wa_store__
 */
(() => {
  const ctx = window.__chat365_wa_ctx;
  if (!ctx) return;
  if (window._state_wa_?.storeHookBound) return;
  (window._state_wa_ = window._state_wa_ || {}).storeHookBound = true;

  const LOG = '[chat365WaStore]';
  const CHAT_CONTAINER_LID = /^chat-\d+@lid$/i;

  const clean = (v) =>
    String(v || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .trim();

  const digitsOnly = (s) => String(s || '').replace(/\D/g, '');

  const uniq = (arr) => [...new Set(arr.filter(Boolean))];

  const serializeWaId = (id) => {
    if (!id) return null;
    if (typeof id === 'string') return clean(id).toLowerCase();
    if (id._serialized) return clean(id._serialized).toLowerCase();
    if (id.user && id.server) return `${id.user}@${id.server}`.toLowerCase();
    if (id.user) return `${id.user}@c.us`.toLowerCase();
    return null;
  };

  const state = {
    ready: false,
    injectMethod: null,
    Store: null,
    myJid: null,
    myDigits: null,
    chatByJid: new Map(),
    chatByTitle: new Map(),
    activeChatJid: null,
    clickCache: new Map(),
    lastRefresh: 0,
    injectAttempts: 0,
  };

  const normalizeTitleKey = (title) => clean(title).replace(/\s+/g, ' ');

  const isSelfJid = (jid) => {
    const j = String(jid || '').trim().toLowerCase();
    if (!j || !state.myDigits) return false;
    if (state.myJid && j === state.myJid) return true;
    const ud = j.split('@')[0].replace(/\D/g, '');
    if (!ud) return false;
    return ud === state.myDigits || ud.slice(-10) === state.myDigits.slice(-10);
  };

  const phoneFromJid = (jid) => {
    const j = String(jid || '').toLowerCase();
    if (!j.endsWith('@c.us')) return null;
    const d = digitsOnly(j.split('@')[0]);
    if (d.length < 8 || isSelfJid(j)) return null;
    return `+${d}`;
  };

  const titlesOfChat = (entry) => uniq([entry.name, entry.formattedTitle, entry.pushname, ...(entry.altTitles || [])].map(normalizeTitleKey));

  const registerChatEntry = (entry) => {
    if (!entry?.jid || isSelfJid(entry.jid)) return;
    state.chatByJid.set(entry.jid, entry);
    for (const t of titlesOfChat(entry)) {
      if (!t) continue;
      if (!state.chatByTitle.has(t)) state.chatByTitle.set(t, []);
      const bucket = state.chatByTitle.get(t);
      if (!bucket.some((x) => x.jid === entry.jid)) bucket.push(entry);
    }
  };

  const entryFromRaw = (raw, source) => {
    const jid = serializeWaId(raw?.id);
    if (!jid || CHAT_CONTAINER_LID.test(jid) || isSelfJid(jid)) return null;
    const phone = phoneFromJid(jid);
    const name = clean(raw?.name || raw?.formattedTitle || raw?.contact?.name || raw?.contact?.pushname);
    return {
      jid,
      phone,
      digits: phone ? digitsOnly(phone) : '',
      name,
      formattedTitle: clean(raw?.formattedTitle || raw?.name),
      pushname: clean(raw?.contact?.pushname || raw?.pushname),
      isGroup: jid.endsWith('@g.us'),
      source,
      altTitles: [raw?.contact?.name, raw?.contact?.verifiedName].map(clean).filter(Boolean),
    };
  };

  const syncMyAccount = () => {
    try {
      const wid = serializeWaId(state.Store?.Conn?.wid || state.Store?.Conn?.me);
      if (wid) {
        state.myJid = wid;
        state.myDigits = digitsOnly(wid.split('@')[0]);
      }
    } catch (_) {}
    if (state.myDigits) return;
    try {
      const ls = digitsOnly(localStorage.getItem('last_known_my_phone') || '');
      if (ls.length >= 8) state.myDigits = ls;
    } catch (_) {}
    if (state.myDigits) return;
    const uid = clean(ctx.getContent_UserId?.() || '');
    if (uid.includes('@')) state.myDigits = digitsOnly(uid.split('@')[0]);
    else if (digitsOnly(uid).length >= 8) state.myDigits = digitsOnly(uid);
    if (uid.includes('@')) state.myJid = uid.toLowerCase();
  };

  const collectChatModels = (Store) => {
    const Chat = Store?.Chat;
    if (!Chat) return [];
    const out = [];
    const push = (c) => {
      if (c) out.push(c);
    };
    try {
      if (typeof Chat.getModelsArray === 'function') Chat.getModelsArray().forEach(push);
    } catch (_) {}
    if (!out.length) {
      try {
        if (Chat._models instanceof Map) Chat._models.forEach(push);
        else if (Array.isArray(Chat._models)) Chat._models.forEach(push);
      } catch (_) {}
    }
    if (!out.length) {
      try {
        if (typeof Chat.map === 'function') Chat.map((c) => push(c));
      } catch (_) {}
    }
    if (!out.length) {
      try {
        const models = Chat.models;
        if (models instanceof Map) models.forEach(push);
        else if (Array.isArray(models)) models.forEach(push);
      } catch (_) {}
    }
    return out;
  };

  const refreshFromStore = () => {
    const Store = state.Store;
    if (!Store?.Chat) return { ok: false, reason: 'no Store.Chat' };
    syncMyAccount();
    state.chatByJid.clear();
    state.chatByTitle.clear();
    const models = collectChatModels(Store);
    for (const chat of models) {
      const entry = entryFromRaw(chat, 'store');
      if (entry) registerChatEntry(entry);
    }
    state.lastRefresh = Date.now();
    state.ready = state.chatByJid.size > 0;
    return { ok: state.ready, count: state.chatByJid.size, method: state.injectMethod };
  };

  const openIndexedDb = (name) =>
    new Promise((resolve) => {
      try {
        const req = indexedDB.open(name);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });

  const readObjectStoreAll = (db, storeName) =>
    new Promise((resolve) => {
      if (!db?.objectStoreNames?.contains?.(storeName)) return resolve([]);
      try {
        const tx = db.transaction([storeName], 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch (_) {
        resolve([]);
      }
    });

  const refreshFromIndexedDb = async () => {
    syncMyAccount();
    const db = await openIndexedDb('model-storage');
    if (!db) return { ok: false, reason: 'no model-storage' };
    const chats = await readObjectStoreAll(db, 'chat');
    db.close?.();
    if (!state.chatByJid.size) {
      state.chatByJid.clear();
      state.chatByTitle.clear();
    }
    let added = 0;
    for (const ch of chats) {
      const entry = entryFromRaw(ch, 'idb-chat');
      if (!entry) continue;
      if (!state.chatByJid.has(entry.jid)) {
        registerChatEntry(entry);
        added += 1;
      }
    }
    state.lastRefresh = Date.now();
    state.ready = state.chatByJid.size > 0;
    return { ok: state.ready, count: state.chatByJid.size, added, method: 'idb-chat' };
  };

  const refreshIndex = async ({ forceStore = false } = {}) => {
    if (state.Store?.Chat && (forceStore || state.injectMethod)) {
      const r = refreshFromStore();
      if (r.ok) return r;
    }
    return refreshFromIndexedDb();
  };

  const injectViaExistingStore = () => {
    if (window.Store?.Chat) {
      state.Store = window.Store;
      state.injectMethod = 'window.Store';
      return true;
    }
    return false;
  };

  const injectViaRequire = () => {
    const req =
      (typeof globalThis !== 'undefined' && typeof globalThis.require === 'function' && globalThis.require) ||
      (typeof self !== 'undefined' && typeof self.require === 'function' && self.require) ||
      null;
    if (!req) return false;

    try {
      const collections = req('WAWebCollections');
      if (collections?.Chat) {
        state.Store = { Chat: collections.Chat, Contact: collections.Contact, Msg: collections.Msg, Conn: collections.Conn };
        state.injectMethod = 'require:WAWebCollections';
        window.Store = window.Store || state.Store;
        return true;
      }
    } catch (_) {}

    try {
      const debug = req('__debug');
      const map = debug?.modulesMap;
      if (!map) return false;
      for (const key of Object.keys(map)) {
        const mod = map[key];
        const exp = mod?.defaultExport || mod?.exports;
        if (exp?.Chat && typeof exp.Chat.get === 'function') {
          state.Store = exp;
          state.injectMethod = `debug:${key}`;
          window.Store = window.Store || state.Store;
          return true;
        }
      }
      for (const key of Object.keys(map)) {
        if (!/Conn/i.test(key)) continue;
        const mod = map[key];
        const exp = mod?.defaultExport || mod?.exports;
        if (exp?.wid && !state.Store?.Conn) {
          state.Store = state.Store || {};
          state.Store.Conn = exp;
        }
      }
      if (state.Store?.Chat) {
        state.injectMethod = state.injectMethod || 'debug:scan';
        window.Store = window.Store || state.Store;
        return true;
      }
    } catch (_) {}
    return false;
  };

  const injectViaWebpackChunk = () =>
    new Promise((resolve) => {
      const chunk =
        window.webpackChunkwhatsapp_web ||
        window.webpackChunkbuild ||
        window.webpackChunkwhatsapp_web_client;
      if (!chunk || !Array.isArray(chunk)) {
        resolve(false);
        return;
      }
      const tag = `__chat365_wa_store_${Date.now()}`;
      try {
        chunk.push([
          [[tag]],
          {},
          (require) => {
            try {
              if (state.Store?.Chat) {
                resolve(true);
                return;
              }
              const modMap = require?.m || require?.c || {};
              const ids = Object.keys(modMap);
              for (const id of ids) {
                try {
                  const exp = require(id);
                  const candidates = [exp, exp?.default].filter(Boolean);
                  for (const c of candidates) {
                    if (c?.Chat && typeof c.Chat.get === 'function') {
                      state.Store = c;
                      state.injectMethod = `webpack:${id}`;
                      window.Store = window.Store || c;
                      resolve(true);
                      return;
                    }
                  }
                } catch (_) {}
              }
            } catch (_) {}
            resolve(!!state.Store?.Chat);
          },
        ]);
      } catch (_) {
        resolve(false);
      }
    });

  const hookChatActive = () => {
    const Chat = state.Store?.Chat;
    if (!Chat || Chat.__chat365SetActiveHooked) return;
    const orig = Chat.setActive;
    if (typeof orig !== 'function') return;
    Chat.setActive = function patchedSetActive(...args) {
      const ret = orig.apply(this, args);
      try {
        const active = typeof Chat.getActive === 'function' ? Chat.getActive() : null;
        const jid = serializeWaId(active?.id);
        if (jid && !isSelfJid(jid)) {
          state.activeChatJid = jid;
          const entry = entryFromRaw(active, 'store-active') || state.chatByJid.get(jid);
          if (entry) {
            state.clickCache.set(jid, { ...entry, at: Date.now() });
            registerChatEntry(entry);
          }
        }
      } catch (_) {}
      return ret;
    };
    Chat.__chat365SetActiveHooked = true;
  };

  const ensureInjected = async () => {
    state.injectAttempts += 1;
    if (injectViaExistingStore() || injectViaRequire()) {
      hookChatActive();
      return refreshFromStore();
    }
    const ok = await injectViaWebpackChunk();
    if (ok && state.Store?.Chat) {
      hookChatActive();
      return refreshFromStore();
    }
    return refreshFromIndexedDb();
  };

  const avatarFingerprint = (url) => {
    const u = String(url || '').trim();
    if (!u || u.startsWith('data:') || /default-contact|data-icon/.test(u)) return '';
    const noQuery = u.split('?')[0];
    const m = noQuery.match(/(\d{6,}_\d{6,}(?:_\d+)?)/);
    if (m) return m[1];
    const tail = noQuery.split('/').pop() || '';
    return tail.replace(/\.(jpg|jpeg|png|webp)$/i, '');
  };

  const parseTitlePhone = (title) => {
    const t = clean(title);
    if (!t) return { digits: '', phone: null };
    const paren = t.match(/^([\s\S]+?)[（(]([\s\S]+?)[）)]\s*$/);
    const segs = paren ? [clean(paren[2]), clean(paren[1]), t] : [t];
    for (const seg of segs) {
      const m =
        seg.match(/(?:0086|\+86|86)[\s-]*1[3-9]\d{9}/) ||
        seg.match(/1[3-9]\d{9}/) ||
        seg.match(/\+\d{10,15}/);
      if (m) {
        const d = digitsOnly(m[0]);
        if (d.length >= 8 && !isSelfJid(`${d}@c.us`)) return { digits: d, phone: `+${d}` };
      }
    }
    return { digits: '', phone: null };
  };

  const matchByTitle = (hint) => {
    if (!hint) return null;
    const keys = uniq([hint.title, hint.remark, hint.sysName, hint.formattedTitle].map(normalizeTitleKey)).filter(Boolean);
    for (const k of keys) {
      const bucket = state.chatByTitle.get(k);
      if (bucket?.length === 1) return { ...bucket[0], matchBy: 'title:unique' };
      if (bucket?.length > 1 && hint.digits) {
        const byPhone = bucket.find((e) => e.digits && e.digits.slice(-10) === hint.digits.slice(-10));
        if (byPhone) return { ...byPhone, matchBy: 'title:dup+phone' };
      }
    }
    return null;
  };

  const matchByPhone = (hint) => {
    if (!hint?.digits || hint.digits.length < 8) return null;
    const tail = hint.digits.slice(-10);
    for (const entry of state.chatByJid.values()) {
      if (!entry.digits) continue;
      if (entry.digits === hint.digits || entry.digits.slice(-10) === tail) {
        return { ...entry, matchBy: 'phone' };
      }
    }
    return null;
  };

  const resolveChat = (hint) => {
    if (!state.ready && state.chatByJid.size === 0) return null;
    if (hint?.digits) {
      const byPhone = matchByPhone(hint);
      if (byPhone) return byPhone;
    }
    const byTitle = matchByTitle(hint);
    if (byTitle) return byTitle;
    if (hint?.rowKey && state.clickCache.has(hint.rowKey)) {
      return { ...state.clickCache.get(hint.rowKey), matchBy: 'clickCache' };
    }
    return null;
  };

  const resolveListItem = (item) => {
    syncMyAccount();
    const nickEl = ctx.getElement_nickname_ByFriendListItem?.(item);
    const titleAttr = clean(nickEl?.getAttribute?.('title') || '');
    const titleText = clean(nickEl?.textContent);
    const title = titleAttr || titleText;
    const titleForPhone = titleText.includes('（') || titleText.includes('(') ? titleText : title;
    const parsed = parseTitlePhone(titleForPhone);
    const paren = title.match(/^([\s\S]+?)[（(]([\s\S]+?)[）)]\s*$/);
    const img = ctx.getElement_headImg_ByFriendListItem?.(item);
    const avatarFp = avatarFingerprint(clean(img?.getAttribute?.('src') || img?.src || ''));
    const testId = clean(item?.getAttribute?.('data-testid') || '');
    const rowKey = avatarFp
      ? `av:${avatarFp}`
      : parsed.digits
        ? `ph:${parsed.digits}`
        : testId
          ? `tid:${testId}`
          : `title:${title}`;
    const hint = {
      title,
      remark: paren ? clean(paren[1]) : title,
      sysName: paren ? clean(paren[2]) : '',
      digits: parsed.digits,
      phone: parsed.phone,
      rowKey,
      avatarFp,
    };
    const hit = resolveChat(hint);
    return {
      hint,
      hit,
      jid: hit?.jid || null,
      phone: hit?.phone || parsed.phone || null,
      chatId: hit?.jid || hit?.phone || parsed.phone || title,
      confidence: hit?.matchBy || (parsed.phone ? 'title-phone' : 'none'),
      source: hit?.source || 'none',
    };
  };

  const resolveActiveChat = () => {
    try {
      const active = state.Store?.Chat?.getActive?.();
      const jid = serializeWaId(active?.id) || state.activeChatJid;
      if (!jid || isSelfJid(jid)) return null;
      const entry = state.chatByJid.get(jid) || entryFromRaw(active, 'store-active');
      return entry ? { ...entry, matchBy: 'active' } : { jid, phone: phoneFromJid(jid), matchBy: 'active' };
    } catch (_) {
      return null;
    }
  };

  document.addEventListener(
    'click',
    (ev) => {
      const item = ev.target?.closest?.('[data-testid^="list-item-"]');
      if (!item) return;
      window.setTimeout(async () => {
        await ensureInjected();
        const r = resolveListItem(item);
        if (r.jid) {
          state.clickCache.set(r.hint.rowKey, { jid: r.jid, phone: r.phone, digits: r.digits, at: Date.now() });
        }
        try {
          const active = resolveActiveChat();
          if (active?.jid) {
            state.clickCache.set(r.hint.rowKey, { ...active, at: Date.now() });
            registerChatEntry(active);
          }
        } catch (_) {}
      }, 400);
    },
    true,
  );

  const api = {
    ensureInjected,
    refreshIndex,
    resolveListItem,
    resolveChat,
    resolveActiveChat,
    getSnapshot: () => ({
      ready: state.ready,
      injectMethod: state.injectMethod,
      myJid: state.myJid,
      myDigits: state.myDigits,
      chatCount: state.chatByJid.size,
      titleKeys: state.chatByTitle.size,
      lastRefresh: state.lastRefresh,
      hasStore: !!state.Store?.Chat,
    }),
    getChatByJid: (jid) => state.chatByJid.get(String(jid || '').toLowerCase()) || null,
    getAllChats: () => [...state.chatByJid.values()],
    getClickCache: () => Object.fromEntries(state.clickCache),
    clearClickCache: () => state.clickCache.clear(),
    dumpSidebar: async () => {
      await ensureInjected();
      const items = ctx.getElements_FriendListItem?.() || [];
      return items.map((item) => resolveListItem(item));
    },
  };

  ctx.chat365WaStore = api;
  window.__chat365_wa_store__ = api;

  const boot = async () => {
    const r = await ensureInjected();
    console.info(LOG, '索引就绪', api.getSnapshot(), r);
  };

  if (document.readyState === 'complete') window.setTimeout(boot, 1500);
  else window.addEventListener('load', () => window.setTimeout(boot, 1500), { once: true });

  window.setInterval(() => {
    if (state.Store?.Chat) refreshFromStore();
  }, 60000);
})();
