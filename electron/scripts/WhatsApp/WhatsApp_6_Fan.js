/**
 * WhatsApp 粉丝 / 重粉：同步 WhatsApp 联系人，拉取重粉列表，并在左侧会话列表打标签。
 */
(() => {
  const ctx = window.__chat365_wa_ctx;
  if (!ctx?.ipc) return;
  if (window._state_wa_?.fansModuleBound) return;
  (window._state_wa_ = window._state_wa_ || {}).fansModuleBound = true;

  const st = window._state_wa_;
  window._heavyFansSet = window._heavyFansSet || new Set();
  window._contactNameToPhoneMap =
    window._contactNameToPhoneMap instanceof Map ? window._contactNameToPhoneMap : new Map();
  window._contactNameToChatIdMap =
    window._contactNameToChatIdMap instanceof Map ? window._contactNameToChatIdMap : new Map();
  window._chat365_state = window._chat365_state || {};

  const contactNameToPhone = window._contactNameToPhoneMap;
  const contactNameToChatId = window._contactNameToChatIdMap;
  let contactsFetched = false;
  let syncingContacts = false;
  let fetchingHeavyFans = false;
  let lastHeavyFansFetchAt = 0;
  let heavyFansTimer = 0;
  let syncTimer = 0;
  let listObserver = null;
  let listObserverTarget = null;
  let bodyObserver = null;
  const HEAVY_FANS_MIN_REFETCH_MS = 60 * 1000;
  const DEFAULT_CONTACT_SYNC_INTERVAL_MS = 5 * 60 * 1000;

  const cleanText = (value) =>
    String(value || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .trim();

  const normalizePhone = (value) => String(value || '').replace(/[^\d]/g, '');

  const getMyPhone = () => {
    const fromCtx = String(ctx.old_getMyPhone?.() || '').trim();
    if (fromCtx) return fromCtx;
    try {
      return String(localStorage.getItem('last_known_my_phone') || '').trim();
    } catch (_) {
      return '';
    }
  };

  const formatSyncDate = (date) => {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  };

  const scheduleHeavyFansFetch = (reason = 'unknown', { force = false } = {}) => {
    window.clearTimeout(heavyFansTimer);
    heavyFansTimer = window.setTimeout(() => {
      fetchHeavyFansData({ reason, force }).catch(() => {});
    }, force ? 0 : 300);
  };

  const resolveDisplayTitle = (item) => {
    const nick = ctx.getElement_nickname_ByFriendListItem?.(item);
    if (!nick) return '';
    return (
      cleanText(nick.getAttribute('data-chat365-wa-system-name')) ||
      cleanText(nick.getAttribute('data-original-title')) ||
      cleanText(nick.getAttribute('title')) ||
      cleanText(nick.textContent)
    );
  };

  const resolveItemPhone = (item) => {
    const rawChatId = cleanText(ctx.getContent_RawChatId_ByFriendListItem?.(item));
    const rawPhone = normalizePhone(rawChatId);
    if (rawPhone.length >= 8) return rawPhone;

    const title = resolveDisplayTitle(item);
    const mappedPhone =
      contactNameToPhone.get(title) ||
      window._contactNameToPhoneMap?.get?.(title) ||
      window._chat365_state?.contactPersonList?.find?.((row) => row.fansName === title)?.fansPhone;
    const mappedDigits = normalizePhone(mappedPhone);
    if (mappedDigits.length >= 8) return mappedDigits;

    const titleDigits = normalizePhone(title);
    return titleDigits.length >= 8 ? titleDigits : '';
  };

  const rememberContact = (name, phone, chatIdentity = '') => {
    const cleanName = cleanText(name);
    const cleanPhone = normalizePhone(phone);
    if (cleanName && cleanPhone.length >= 8) {
      contactNameToPhone.set(cleanName, cleanPhone);
      window._contactNameToPhoneMap?.set?.(cleanName, cleanPhone);
    }
    if (cleanName && chatIdentity) {
      contactNameToChatId.set(cleanName, chatIdentity);
      window._contactNameToChatIdMap?.set?.(cleanName, chatIdentity);
    }
  };

  const createHeavyFanTag = () => {
    const tag = document.createElement('span');
    tag.className = 'heavy-fan-tag';
    tag.textContent = '重粉';
    tag.title = '该联系人已被标记为重粉';
    tag.style.cssText =
      'color:#f56c6c;background-color:#fef0f0;font-size:12px;border-radius:4px;padding:4px 5px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid #fde2e2;height:16px;line-height:normal;font-weight:500;margin-right:6px;';
    return tag;
  };

  const appendHeavyFanTag = (item, titleEl) => {
    if (item.querySelector('.heavy-fan-tag')) return;
    let current = titleEl;
    let targetContainer = null;
    while (current && current !== item) {
      const parent = current.parentElement;
      if (parent && window.getComputedStyle(parent).flexDirection === 'column') {
        targetContainer = current.nextElementSibling || null;
        break;
      }
      current = parent;
    }

    const tag = createHeavyFanTag();
    if (targetContainer) {
      tag.style.marginTop = '4px';
      tag.style.display = 'flex';
      tag.style.width = 'fit-content';
      tag.style.marginRight = '0';
      targetContainer.appendChild(tag);
      return;
    }

    const container = titleEl.parentElement;
    if (!container) return;
    if (window.getComputedStyle(container).display !== 'flex') {
      container.style.display = 'flex';
      container.style.alignItems = 'center';
    }
    tag.style.marginRight = '0';
    tag.style.marginLeft = '6px';
    container.appendChild(tag);
  };

  const renderHeavyFansTags = () => {
    const heavyFans = window._heavyFansSet;
    const items = ctx.getElements_FriendListItem?.() || [];
    if (!items.length) return;

    for (const item of items) {
      const titleEl = ctx.getElement_nickname_ByFriendListItem?.(item);
      const existing = item.querySelector('.heavy-fan-tag');
      if (!titleEl || !heavyFans?.size) {
        existing?.remove();
        continue;
      }
      const phone = resolveItemPhone(item);
      if (!phone || !heavyFans.has(phone)) {
        existing?.remove();
        continue;
      }
      appendHeavyFanTag(item, titleEl);
    }
  };

  const fetchHeavyFansData = async ({ reason = 'unknown', force = false } = {}) => {
    const now = Date.now();
    if (!force && lastHeavyFansFetchAt && now - lastHeavyFansFetchAt < HEAVY_FANS_MIN_REFETCH_MS) {
      renderHeavyFansTags();
      return;
    }
    if (fetchingHeavyFans) return;
    fetchingHeavyFans = true;
    try {
      const res = await window.electronAPI.getHeavyFans({
        appPhone: '',
        fansType: '重粉',
        pageSize: 10000,
        pageNum: 1,
      });
      if (!(res && res.code === 200 && res.data)) return;
      const records = res.data.records || res.data.list || res.data || [];
      window._heavyFansSet = new Set(
        records
          .map((item) => normalizePhone(item?.fansPhone))
          .filter((phone) => phone.length >= 8),
      );
      lastHeavyFansFetchAt = Date.now();
      console.log('[WhatsApp Fans] 重粉数据已更新:', window._heavyFansSet.size, reason);
      renderHeavyFansTags();
    } catch (error) {
      console.error('[WhatsApp Fans] 获取重粉数据失败:', error);
    } finally {
      fetchingHeavyFans = false;
    }
  };

  const readWhatsAppContactsFromIndexedDb = () =>
    new Promise((resolve, reject) => {
      const request = indexedDB.open('model-storage');
      request.onerror = (event) => reject(event.target.error);
      request.onsuccess = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains('contact')) {
          db.close();
          resolve([]);
          return;
        }
        const tx = db.transaction(['contact'], 'readonly');
        const store = tx.objectStore('contact');
        const getAll = store.getAll();
        getAll.onerror = (e) => reject(e.target.error);
        getAll.onsuccess = (e) => {
          db.close();
          resolve(e.target.result || []);
        };
      };
    });

  const resolveContactChatIdentity = (contact, fallback) => {
    const raw =
      contact?.id?._serialized ||
      contact?.id?.user ||
      contact?.id?.toString?.() ||
      contact?.contactHash ||
      fallback ||
      '';
    return cleanText(raw);
  };

  const fetchWhatsAppContacts = async (isAutoSync = false) => {
    if (!isAutoSync && contactsFetched) return;
    if (syncingContacts) return;
    syncingContacts = true;
    try {
      const contactsRaw = await readWhatsAppContactsFromIndexedDb();
      const nowStr = formatSyncDate(new Date());
      const fans = [];

      for (const contact of contactsRaw) {
        const phone = cleanText(contact?.phoneNumber).replace(/[^\d+]/g, '');
        if (!phone || phone.length <= 2) continue;
        const name = cleanText(contact?.name || contact?.pushname || contact?.verifiedName || 'WhatsApp用户');
        const chatIdentity = resolveContactChatIdentity(contact, phone);
        rememberContact(name, phone, chatIdentity);
        fans.push({
          fansId: phone,
          fansPhone: phone,
          fansName: name,
          chatIdentity,
          platform: 'WhatsAPP',
          addTime: nowStr,
          source: '自动扫描',
        });
      }

      window._chat365_state.contactPersonList = fans;
      const myPhone = getMyPhone();
      const walId = localStorage.getItem('WALid');
      let appName = window._chat365_state.appName || localStorage.getItem('last_known_my_name') || 'WhatsApp Account';

      try {
        const sessionRes = await window.electronAPI.getSessions({ platform: 'WhatsApp' });
        const current = sessionRes?.data?.find((session) => (session.my_phone || session.myPhone) === myPhone);
        if (current) {
          window._chat365_state.appId = walId || current.id?.toString() || '';
          window._chat365_state.appName = current.nickname || current.name || appName;
          appName = window._chat365_state.appName;
        }
      } catch (_) {}

      const myPhoneDigits = normalizePhone(myPhone);
      if (walId && myPhoneDigits) {
        appName = fans.find((item) => normalizePhone(item.fansPhone) === myPhoneDigits)?.fansName || appName;
      }

      const result = await window.electronAPI.syncWhatsAppContacts({
        appId: myPhone || window._chat365_state.appId || 'unknown',
        appPhone: myPhone,
        appName,
        fans,
        isBatchAdd: true,
      });

      if (result && (result.status || result.code === 200 || result.success)) {
        contactsFetched = !isAutoSync || contactsFetched;
        window._chat365_state.lastFansSyncTime = Date.now();
        console.log('[WhatsApp Fans] 联系人同步成功:', fans.length);
        scheduleHeavyFansFetch('contacts-synced', { force: !lastHeavyFansFetchAt });
      } else {
        console.warn('[WhatsApp Fans] 联系人同步返回异常:', result?.message || result?.msg);
      }
      renderHeavyFansTags();
    } catch (error) {
      console.error('[WhatsApp Fans] 联系人同步失败:', error);
    } finally {
      syncingContacts = false;
    }
  };

  const monitorMyProfile = () => {
    const isProfile = Array.from(document.querySelectorAll('header')).some((header) =>
      /Profile|个人信息|个人资料/.test(cleanText(header.textContent)),
    );
    if (!isProfile) return;

    document.querySelectorAll('div').forEach((el) => {
      const text = cleanText(el.textContent);
      if (text === '电话号码' || text === 'Phone number') {
        const value =
          el.parentElement?.querySelector('span[dir="auto"]')?.textContent ||
          el.parentElement?.querySelector('div[contenteditable="false"]')?.textContent ||
          '';
        const phone = String(value || '').replace(/[^\d+]/g, '');
        if (phone.length > 5 && localStorage.getItem('last_known_my_phone') !== phone) {
          localStorage.setItem('last_known_my_phone', phone);
          scheduleHeavyFansFetch('profile-phone', { force: true });
        }
      }
      if (text === '姓名' || text === 'Your name' || text === 'Name') {
        const value =
          el.parentElement?.querySelector('span[dir="auto"]')?.textContent ||
          el.parentElement?.querySelector('div[contenteditable="false"]')?.textContent ||
          '';
        const name = cleanText(value);
        if (name) {
          window._chat365_state.appName = name;
          localStorage.setItem('last_known_my_name', name);
        }
      }
    });
  };

  const extractNewContactInfo = () => {
    let firstName = '';
    let lastName = '';
    let phoneNumber = '';
    let countryCode = '';

    document.querySelectorAll('div').forEach((el) => {
      const text = cleanText(el.textContent);
      const parent = el.parentElement;
      if (!parent) return;
      const readEditable = () =>
        parent.querySelector('div[contenteditable="true"]')?.textContent ||
        parent.nextElementSibling?.querySelector('div[contenteditable="true"]')?.textContent ||
        parent.parentElement?.querySelector('div[contenteditable="true"]')?.textContent ||
        '';
      if (text === '名字' || text === 'First name') firstName = readEditable();
      if (text === '姓氏' || text === 'Last name') lastName = readEditable();
      if (text === '电话号码' || text === 'Phone number') {
        phoneNumber = readEditable() || parent.querySelector('input[type="tel"]')?.value || '';
      }
      if (text === '国家/地区' || text === 'Country/Region') {
        countryCode = parent.textContent.match(/\+\d+/)?.[0] || parent.nextElementSibling?.textContent?.match(/\+\d+/)?.[0] || '';
      }
    });

    phoneNumber =
      phoneNumber ||
      document.querySelector('[data-testid="contact-input-phone"] div[contenteditable="true"]')?.textContent ||
      document.querySelector('[data-testid="contact-input-phone"] input')?.value ||
      '';
    firstName =
      firstName ||
      document.querySelector('[data-testid="contact-input-first-name"] div[contenteditable="true"]')?.textContent ||
      '';

    phoneNumber = normalizePhone(phoneNumber);
    if (!phoneNumber) return null;
    return {
      firstName: cleanText(firstName),
      lastName: cleanText(lastName),
      countryCode: cleanText(countryCode),
      phoneNumber,
      fullPhone: `${cleanText(countryCode)}${phoneNumber}`.replace(/\s/g, '').replace(/\+/g, ''),
      myPhone: getMyPhone(),
    };
  };

  const monitorNewContactPanel = () => {
    const isNewContactPanel = Array.from(document.querySelectorAll('header')).some((header) => {
      const text = cleanText(header.textContent);
      return text.includes('新联系人') || text.includes('New contact');
    });
    if (!isNewContactPanel) return;

    const saveBtn =
      document.querySelector('[aria-label="保存联系人"]') ||
      document.querySelector('[aria-label="Save contact"]') ||
      document.querySelector('span[data-icon="checkmark"]')?.closest('[role="button"], button');
    if (!saveBtn || saveBtn.hasAttribute('data-chat365-fan-save-bound')) return;

    saveBtn.setAttribute('data-chat365-fan-save-bound', '1');
    saveBtn.addEventListener(
      'click',
      async () => {
        await new Promise((resolve) => window.setTimeout(resolve, 200));
        const data = extractNewContactInfo();
        if (!data || !data.myPhone) return;
        try {
          const res = await window.electronAPI.syncNewFan(data);
          if (res && (res.code === 200 || res.success)) {
            scheduleHeavyFansFetch('new-contact-saved', { force: true });
            fetchWhatsAppContacts(true).catch(() => {});
          }
        } catch (error) {
          console.error('[WhatsApp Fans] 新联系人同步失败:', error);
        }
      },
      true,
    );
  };

  const schedulePanelScan = () => {
    window.clearTimeout(st.fansPanelScanTimer);
    st.fansPanelScanTimer = window.setTimeout(() => {
      monitorMyProfile();
      monitorNewContactPanel();
    }, 200);
  };

  const bindListObserver = () => {
    const wrap = ctx.getElement_FriendListWrap?.();
    if (!wrap) return false;
    if (wrap === listObserverTarget && listObserver) return true;
    listObserver?.disconnect?.();
    listObserverTarget = wrap;
    listObserver = new MutationObserver(() => {
      window.clearTimeout(st.fansRenderTimer);
      st.fansRenderTimer = window.setTimeout(renderHeavyFansTags, 200);
    });
    listObserver.observe(wrap, { childList: true, subtree: true, attributes: true, attributeFilter: ['title', 'aria-selected'] });
    renderHeavyFansTags();
    return true;
  };

  const initFansSyncTimer = () => {
    window.clearInterval(syncTimer);
    const cfg = window.globalConfig || {};
    if (cfg.autoRefresh === false) return;
    const interval = Number(cfg.refreshInterval || 0) > 0 ? Number(cfg.refreshInterval) * 60 * 1000 : DEFAULT_CONTACT_SYNC_INTERVAL_MS;
    syncTimer = window.setInterval(() => {
      fetchWhatsAppContacts(true).catch(() => {});
    }, interval);
  };

  const setupWhatsAppFansSync = () => {
    const firstStart = !st.fansStarted;
    st.fansStarted = true;
    bodyObserver?.disconnect?.();
    listObserver?.disconnect?.();
    listObserver = null;
    listObserverTarget = null;

    const tryBindList = () => {
      if (!bindListObserver()) window.setTimeout(tryBindList, 1000);
    };
    tryBindList();

    bodyObserver = new MutationObserver(() => {
      bindListObserver();
      schedulePanelScan();
    });
    bodyObserver.observe(document.body, { childList: true, subtree: true });

    fetchWhatsAppContacts(false).catch(() => {});
    scheduleHeavyFansFetch(firstStart ? 'startup' : 'setup-refresh', { force: firstStart });
    initFansSyncTimer();

    if (!st.fansRuntimeListenersBound) {
      st.fansRuntimeListenersBound = true;
      ctx.addEventListenerOnRouteChange?.(() => {
        window.setTimeout(renderHeavyFansTags, 200);
        scheduleHeavyFansFetch('route-change');
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        renderHeavyFansTags();
        scheduleHeavyFansFetch('visible');
      });
      window.addEventListener('focus', () => {
        renderHeavyFansTags();
        scheduleHeavyFansFetch('focus');
      });
    }
  };

  window.getNameToPhone = (name) => {
    const title = cleanText(name);
    return contactNameToPhone.get(title) || window._chat365_state?.contactPersonList?.find?.((row) => row.fansName === title)?.fansPhone || null;
  };
  window.getNameToChatId = (name) => {
    const title = cleanText(name);
    return contactNameToChatId.get(title) || window._chat365_state?.contactPersonList?.find?.((row) => row.fansName === title)?.chatIdentity || null;
  };

  ctx.fetchWhatsAppContacts = fetchWhatsAppContacts;
  ctx.fetchHeavyFansData = fetchHeavyFansData;
  ctx.renderHeavyFansTags = renderHeavyFansTags;
  ctx.monitorNewContactPanel = monitorNewContactPanel;
  ctx.monitorMyProfile = monitorMyProfile;
  ctx.setupWhatsAppFansSync = setupWhatsAppFansSync;
})();
