/**
 * WhatsApp 粉丝 / 重粉管理模块
 * 功能：同步 WhatsApp 联系人到服务端、拉取重粉列表、在左侧会话列表打「重粉」标签
 * 触发时机：页面加载、会话路由切换、窗口可见性变化、定时轮询
 */
(() => {
  // 获取 WhatsApp 共享上下文（由 WhatsApp_0_Bootstrap.js 初始化）
  const ctx = window.__chat365_wa_ctx;
  // 守卫：ctx 不存在则跳过；已绑定则防止重复初始化
  if (!ctx?.ipc) return;
  if (window._state_wa_?.fansModuleBound) return;
  (window._state_wa_ = window._state_wa_ || {}).fansModuleBound = true;

  const st = window._state_wa_;
  // 全局重粉号码集合（用于快速判断某联系人是否为重粉）
  window._heavyFansSet = window._heavyFansSet || new Set();
  // 联系人姓名 → 电话号码映射表（内存缓存，避免重复从 DOM 提取）
  window._contactNameToPhoneMap =
    window._contactNameToPhoneMap instanceof Map ? window._contactNameToPhoneMap : new Map();
  // 联系人姓名 → ChatId 映射表
  window._contactNameToChatIdMap =
    window._contactNameToChatIdMap instanceof Map ? window._contactNameToChatIdMap : new Map();
  // 全局状态对象（跨模块共享粉丝同步相关数据）
  window._chat365_state = window._chat365_state || {};

  // ==================== 模块内部状态变量 ====================
  const contactNameToPhone = window._contactNameToPhoneMap;   // 本地引用，减少全局访问开销
  const contactNameToChatId = window._contactNameToChatIdMap;
  let contactsFetched = false;           // 联系人是否已完成首次同步
  let syncingContacts = false;           // 联系人同步锁（防止并发重复同步）
  let fetchingHeavyFans = false;         // 重粉数据拉取锁
  let lastHeavyFansFetchAt = 0;          // 上次重粉拉取时间戳（ms）
  let heavyFansTimer = 0;                // 重粉拉取防抖定时器 ID
  let syncTimer = 0;                     // 周期性联系人同步定时器 ID
  let listObserver = null;               // 左侧会话列表 DOM 变化监听器
  let listObserverTarget = null;         // 当前 listObserver 绑定的目标节点
  let bodyObserver = null;               // document.body 变化监听器
  const HEAVY_FANS_MIN_REFETCH_MS = 60 * 1000;           // 重粉数据最小重新拉取间隔（1 分钟）
  const DEFAULT_CONTACT_SYNC_INTERVAL_MS = 5 * 60 * 1000; // 默认联系人同步间隔（5 分钟）

  /**
   * 清洗文本：移除零宽空格 ​、将不间断空格   替换为普通空格、去除首尾空白
   * WhatsApp DOM 中昵称常包含零宽字符，必须清除才能正确匹配
   * @param {string} value - 原始文本
   * @returns {string} 清洗后的文本
   */
  const cleanText = (value) =>
    String(value || '')
      .replace(/\u200b/g, '')
      .replace(/\u00a0/g, ' ')
      .trim();

  /**
   * 标准化电话号码：只保留数字部分，移除 +、空格、横线等非数字字符
   * @param {string} value - 原始号码
   * @returns {string} 纯数字字符串
   */
  const normalizePhone = (value) => String(value || '').replace(/[^\d]/g, '');

  /**
   * 获取当前登录的 WhatsApp 账号手机号
   * 优先从 ctx.old_getMyPhone() 获取（基于 localStorage last-wid-md 解析），
   * 其次直接从 localStorage 读取 last_known_my_phone
   * @returns {string} 手机号，失败返回空字符串
   */
  const getMyPhone = () => {
    const fromCtx = String(ctx.old_getMyPhone?.() || '').trim();
    if (fromCtx) return fromCtx;
    try {
      return String(localStorage.getItem('last_known_my_phone') || '').trim();
    } catch (_) {
      return '';
    }
  };

  /**
   * 格式化日期为 yyyy-MM-dd HH:mm:ss 字符串（用于同步记录的时间戳字段）
   * @param {Date} date - 日期对象
   * @returns {string} 格式化的日期字符串
   */
  const formatSyncDate = (date) => {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  };

  /**
   * 调度重粉数据拉取（带防抖，多次调用只执行最后一次）
   * force 模式立即执行（delay=0），非 force 延迟 300ms
   * @param {string} [reason='unknown'] - 触发原因标识（用于日志追踪）
   * @param {object} [opts]
   * @param {boolean} [opts.force=false] - 是否立即执行（跳过防抖延迟）
   */
  const scheduleHeavyFansFetch = (reason = 'unknown', { force = false } = {}) => {
    window.clearTimeout(heavyFansTimer);
    heavyFansTimer = window.setTimeout(() => {
      fetchHeavyFansData({ reason, force }).catch(() => {});
    }, force ? 0 : 300);
  };

  /**
   * 从好友列表项 DOM 中解析显示标题
   * 优先级：系统备注名（data-chat365-wa-system-name）→ data-original-title → title 属性 → 文本内容
   * @param {HTMLElement} item - 好友列表项 DOM 节点
   * @returns {string} 清洗后的显示标题，无数据返回空字符串
   */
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

  /**
   * 从好友列表项中解析电话号码（多源探测链）
   * 1. 从 rawChatId 直接提取（最可靠）
   * 2. 通过标题在内存映射表中查找
   * 3. 兜底：标题本身是否就是纯数字号码
   * @param {HTMLElement} item - 好友列表项 DOM 节点
   * @returns {string} 电话号码（纯数字，至少 8 位），无法解析返回空字符串
   */
  const resolveItemPhone = (item) => {
    // 第一优先：从 rawChatId 提取
    const rawChatId = cleanText(ctx.getContent_RawChatId_ByFriendListItem?.(item));
    const rawPhone = normalizePhone(rawChatId);
    if (rawPhone.length >= 8) return rawPhone;

    // 第二优先：通过标题在映射表/同步数据中查找
    const title = resolveDisplayTitle(item);
    const mappedPhone =
      contactNameToPhone.get(title) ||
      window._contactNameToPhoneMap?.get?.(title) ||
      window._chat365_state?.contactPersonList?.find?.((row) => row.fansName === title)?.fansPhone;
    const mappedDigits = normalizePhone(mappedPhone);
    if (mappedDigits.length >= 8) return mappedDigits;

    // 兜底：标题本身就是号码（如未保存联系人的纯号码会话）
    const titleDigits = normalizePhone(title);
    return titleDigits.length >= 8 ? titleDigits : '';
  };

  /**
   * 将联系人信息写入内存映射表（姓名 → 电话号码 + ChatId）
   * 同时写入本地引用和 window 全局引用，确保跨模块可访问
   * @param {string} name - 联系人姓名（原始，内部会清洗）
   * @param {string} phone - 电话号码
   * @param {string} [chatIdentity=''] - 聊天标识（JID 或号码）
   */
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

  /**
   * 创建「重粉」标签 DOM 节点
   * 样式：红色文字 + 浅红背景 + 圆角边框，高度 16px，flex 布局
   * @returns {HTMLElement} 重粉标签 span 元素
   */
  const createHeavyFanTag = () => {
    const tag = document.createElement('span');
    tag.className = 'heavy-fan-tag';
    tag.textContent = '重粉';
    tag.title = '该联系人已被标记为重粉';
    tag.style.cssText =
      'color:#f56c6c;background-color:#fef0f0;font-size:12px;border-radius:4px;padding:4px 5px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid #fde2e2;height:16px;line-height:normal;font-weight:500;margin-right:6px;';
    return tag;
  };

  /**
   * 在好友列表项中追加「重粉」标签
   * 策略：先检查是否已有标签（防重复）；然后沿 titleEl 向上遍历找到 flex-direction:column 的容器，
   * 将标签作为下一行插入；若找不到列容器，则挂到 titleEl 同级 flex 容器内。
   * @param {HTMLElement} item - 好友列表项 DOM
   * @param {HTMLElement} titleEl - 昵称节点
   */
  const appendHeavyFanTag = (item, titleEl) => {
    // 防重复：已有标签则跳过
    if (item.querySelector('.heavy-fan-tag')) return;
    // 沿 DOM 树向上查找第一个 flex-direction:column 的父容器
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
    // 场景 1：找到了列容器 → 标签作为下一行插入
    if (targetContainer) {
      tag.style.marginTop = '4px';
      tag.style.display = 'flex';
      tag.style.width = 'fit-content';
      tag.style.marginRight = '0';
      targetContainer.appendChild(tag);
      return;
    }

    // 场景 2：未找到列容器 → 标签挂在昵称同级的 flex 容器末尾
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

  /**
   * 遍历左侧会话列表，为所有重粉联系人打标签
   * 对比逻辑：解析每个列表项的电话号码 → 与 _heavyFansSet 对比 → 命中则打标签，未命中则移除已有标签
   */
  const renderHeavyFansTags = () => {
    const heavyFans = window._heavyFansSet;
    const items = ctx.getElements_FriendListItem?.() || [];
    if (!items.length) return;

    for (const item of items) {
      const titleEl = ctx.getElement_nickname_ByFriendListItem?.(item);
      const existing = item.querySelector('.heavy-fan-tag');
      // 无标题或无重粉数据 → 移除已有标签
      if (!titleEl || !heavyFans?.size) {
        existing?.remove();
        continue;
      }
      // 解析电话号码并判断是否在重粉集合中
      const phone = resolveItemPhone(item);
      if (!phone || !heavyFans.has(phone)) {
        existing?.remove();  // 不是重粉 → 移除标签
        continue;
      }
      // 是重粉 → 追加标签
      appendHeavyFanTag(item, titleEl);
    }
  };

  /**
   * 从服务端拉取重粉列表数据
   * 调用 electronAPI.getHeavyFans 接口 → 解析返回记录 → 提取号码 → 更新全局 _heavyFansSet
   * 限制：force 模式忽略间隔限制，否则至少间隔 HEAVY_FANS_MIN_REFETCH_MS（1 分钟）
   * 拉取成功后自动调用 renderHeavyFansTags() 刷新标签
   * @param {object} [opts]
   * @param {string} [opts.reason='unknown'] - 触发原因（用于日志）
   * @param {boolean} [opts.force=false] - 是否强制刷新（忽略间隔限制）
   */
  const fetchHeavyFansData = async ({ reason = 'unknown', force = false } = {}) => {
    const now = Date.now();
    // 未到间隔且非强制 → 只重绘已有标签
    if (!force && lastHeavyFansFetchAt && now - lastHeavyFansFetchAt < HEAVY_FANS_MIN_REFETCH_MS) {
      renderHeavyFansTags();
      return;
    }
    // 拉取锁：已有进行中的请求则跳过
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
      // 兼容多种返回格式：records / list / 直接数组
      const records = res.data.records || res.data.list || res.data || [];
      // 提取号码 → 标准化 → 过滤短号码 → 更新全局 Set
      window._heavyFansSet = new Set(
        records
          .map((item) => normalizePhone(item?.fansPhone))
          .filter((phone) => phone.length >= 8),
      );
      lastHeavyFansFetchAt = Date.now();
      console.log('[WhatsApp Fans] 重粉数据已更新:', window._heavyFansSet.size, reason);
      renderHeavyFansTags();  // 拉取成功后立即刷新标签
    } catch (error) {
      console.error('[WhatsApp Fans] 获取重粉数据失败:', error);
    } finally {
      fetchingHeavyFans = false;
    }
  };

  /**
   * 从 WhatsApp 的 IndexedDB（model-storage）中读取联系人列表
   * WhatsApp Web 在本地 IndexedDB 的 contact 表中存储了所有联系人的结构数据
   * @returns {Promise<Array>} 联系人原始数据数组，读取失败或表不存在返回空数组
   */
  const readWhatsAppContactsFromIndexedDb = () =>
    new Promise((resolve, reject) => {
      const request = indexedDB.open('model-storage');
      request.onerror = (event) => reject(event.target.error);
      request.onsuccess = (event) => {
        const db = event.target.result;
        // WhatsApp 可能没有 contact 表（首次加载或未同步）
        if (!db.objectStoreNames.contains('contact')) {
          db.close();
          resolve([]);
          return;
        }
        const tx = db.transaction(['contact'], 'readonly');
        const store = tx.objectStore('contact');
        const getAll = store.getAll();  // 读取全部联系人
        getAll.onerror = (e) => reject(e.target.error);
        getAll.onsuccess = (e) => {
          db.close();
          resolve(e.target.result || []);
        };
      };
    });

  /**
   * 从联系人原始对象中解析聊天标识（ChatId）
   * 多字段探测：id._serialized → id.user → id.toString() → contactHash → 兜底值
   * @param {object} contact - IndexedDB 联系人原始对象
   * @param {string} fallback - 所有字段都解析失败时的兜底值
   * @returns {string} 清洗后的聊天标识
   */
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

  /**
   * 完整联系人同步流程：读取 IndexedDB → 写入内存映射 → 构建 fans 列表 → 同步到服务端
   * 流程细节：
   * 1. 从 WhatsApp IndexedDB 读取全部联系人
   * 2. 遍历每个联系人，提取号码/姓名/聊天标识，写入内存映射表
   * 3. 获取当前账号信息（手机号、WALid、会话昵称）
   * 4. 调用 electronAPI.syncWhatsAppContacts 同步到服务端
   * 5. 同步成功后触发重粉数据拉取
   * 6. 最后调用 renderHeavyFansTags 刷新标签
   * @param {boolean} [isAutoSync=false] - 是否为自动定时同步（首次手动同步不受 contactsFetched 限制）
   */
  const fetchWhatsAppContacts = async (isAutoSync = false) => {
    // 手动同步已完成 或 自动同步非首次 → 跳过
    if (!isAutoSync && contactsFetched) return;
    // 并发锁：防止重复同步
    if (syncingContacts) return;
    syncingContacts = true;
    try {
      // 1. 从 IndexedDB 读取联系人原始数据
      const contactsRaw = await readWhatsAppContactsFromIndexedDb();
      const nowStr = formatSyncDate(new Date());
      const fans = [];

      // 2. 遍历联系人，构建 fans 数组
      for (const contact of contactsRaw) {
        const phone = cleanText(contact?.phoneNumber).replace(/[^\d+]/g, '');
        if (!phone || phone.length <= 2) continue;  // 跳过无效号码
        const name = cleanText(contact?.name || contact?.pushname || contact?.verifiedName || 'WhatsApp用户');
        const chatIdentity = resolveContactChatIdentity(contact, phone);
        // 写入内存映射表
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

      // 3. 获取当前账号信息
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

      // 如果本机号码在 fans 列表中，用 fans 中的姓名作为 appName
      const myPhoneDigits = normalizePhone(myPhone);
      if (walId && myPhoneDigits) {
        appName = fans.find((item) => normalizePhone(item.fansPhone) === myPhoneDigits)?.fansName || appName;
      }
     console.log('[WhatsApp Fans] 正在同步联系人:', {myPhone, appName, fans});
     // 当前账号未登录手机号为空
     if(!myPhone) return
      // 4. 同步到服务端
      const result = await window.electronAPI.syncWhatsAppContacts({
        appId: myPhone || window._chat365_state.appId || 'unknown',
        appPhone: myPhone,
        appName,
        fans,
        isBatchAdd: true,
      });

      // 5. 同步成功：标记已完成，记录时间，触发重粉拉取
      if (result && (result.status || result.code === 200 || result.success)) {
        contactsFetched = !isAutoSync || contactsFetched;
        window._chat365_state.lastFansSyncTime = Date.now();
        console.log('[WhatsApp Fans] 联系人同步成功:', fans.length);
        // 首次拉取重粉数据（force 模式，因为 lastHeavyFansFetchAt 为 0）
        scheduleHeavyFansFetch('contacts-synced', { force: !lastHeavyFansFetchAt });
      } else {
        console.warn('[WhatsApp Fans] 联系人同步返回异常:', result?.message || result?.msg);
      }
      // 6. 刷新重粉标签
      renderHeavyFansTags();
    } catch (error) {
      console.error('[WhatsApp Fans] 联系人同步失败:', error);
    } finally {
      syncingContacts = false;  // 释放同步锁
    }
  };

  /**
   * 监控个人信息/Profile 页面，自动提取并缓存当前账号的手机号和姓名
   * 只在识别到 Profile 页面的 header 时才执行 DOM 扫描，避免无谓的全页遍历
   * 提取的手机号写入 localStorage.last_known_my_phone，姓名写入 last_known_my_name
   */
  const monitorMyProfile = () => {
    const isProfile = Array.from(document.querySelectorAll('header')).some((header) =>
      /Profile|个人信息|个人资料/.test(cleanText(header.textContent)),
    );
    if (!isProfile) return;

    document.querySelectorAll('div').forEach((el) => {
      const text = cleanText(el.textContent);
      // 提取手机号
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
      // 提取姓名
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

  /**
   * 从"新建联系人"面板中提取联系人信息
   * 扫描带 contenteditable 属性的输入框，定位姓名/电话/国家代码字段
   * 同时支持 data-testid 选择器作为备选定位方案
   * @returns {object|null} 联系人信息对象 { firstName, lastName, countryCode, phoneNumber, fullPhone, myPhone }
   */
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

  /**
   * 监控新建联系人面板的保存按钮
   * 检测到"新联系人/New contact"页面的 header → 查找保存按钮 → 绑定一次性点击事件
   * 点击保存后延迟 200ms（等待 WhatsApp 完成 DOM 写入），提取联系人信息并调用 syncNewFan 同步到服务端
   * 同步成功后立即刷新重粉数据 + 重新同步联系人列表
   */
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

  /**
   * 调度个人信息面板扫描（防抖 200ms）
   * 用于检测用户是否打开了 Profile 页面或新建联系人页面
   * 延迟执行确保 WhatsApp 的 SPA 路由已完成 DOM 渲染
   */
  const schedulePanelScan = () => {
    window.clearTimeout(st.fansPanelScanTimer);
    st.fansPanelScanTimer = window.setTimeout(() => {
      monitorMyProfile();
      monitorNewContactPanel();
    }, 200);
  };

  /**
   * 绑定左侧会话列表的 DOM 变化监听器
   * 当列表项变化时（新增/删除/排序/选中切换/昵称更新），自动重新渲染重粉标签
   * 幂等：同一 wrap 节点不会重复绑定
   * @returns {boolean} 是否成功绑定
   */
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

  /**
   * 初始化联系人和重粉数据的定时同步
   * 默认间隔 DEFAULT_CONTACT_SYNC_INTERVAL_MS（5 分钟），可通过 globalConfig.refreshInterval 自定义（单位：分钟）
   * globalConfig.autoRefresh === false 时禁用定时同步
   */
  const initFansSyncTimer = () => {
    window.clearInterval(syncTimer);
    const cfg = window.globalConfig || {};
    if (cfg.autoRefresh === false) return;
    const interval = Number(cfg.refreshInterval || 0) > 0 ? Number(cfg.refreshInterval) * 60 * 1000 : DEFAULT_CONTACT_SYNC_INTERVAL_MS;
    syncTimer = window.setInterval(() => {
      fetchWhatsAppContacts(true).catch(() => {});
    }, interval);
  };
  /**
   * 粉丝同步服务统一启动入口（由 ServiceBind 在页面加载和路由切换时调用）
   * 执行步骤：
   * 1. 断开旧的 Observer → 绑定新的列表监听器（支持重试）
   * 2. 绑定 body Observer（用于检测列表容器重建 + 个人信息面板出现）
   * 3. 首次拉取联系人 + 重粉数据
   * 4. 启动定时同步
   * 5. 绑定运行时事件监听器（路由切换 / 页面可见 / 窗口聚焦），只绑定一次
   */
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
  // ==================== 全局工具函数（提供给其他模块调用） ====================
  /**
   * 通过姓名查找电话号码（跨模块使用：WhatsApp_0_Bootstrap.js 中 old_resolveChatIdFromTitle 会调用）
   * @param {string} name - 联系人姓名
   * @returns {string|null} 电话号码，未找到返回 null
   */
  window.getNameToPhone = (name) => {
    const title = cleanText(name);
    return contactNameToPhone.get(title) || window._chat365_state?.contactPersonList?.find?.((row) => row.fansName === title)?.fansPhone || null;
  };
  /**
   * 通过姓名查找聊天标识 ChatId（跨模块使用：同上）
   * @param {string} name - 联系人姓名
   * @returns {string|null} ChatId，未找到返回 null
   */
  window.getNameToChatId = (name) => {
    const title = cleanText(name);
    return contactNameToChatId.get(title) || window._chat365_state?.contactPersonList?.find?.((row) => row.fansName === title)?.chatIdentity || null;
  };

  // ==================== 暴露模块方法到 ctx，供 ServiceBind 等其他模块调用 ====================
  ctx.fetchWhatsAppContacts = fetchWhatsAppContacts;   // 手动触发联系人同步
  ctx.fetchHeavyFansData = fetchHeavyFansData;         // 手动触发重粉数据拉取
  ctx.renderHeavyFansTags = renderHeavyFansTags;       // 手动刷新重粉标签
  ctx.monitorNewContactPanel = monitorNewContactPanel; // 手动扫描新建联系人面板
  ctx.monitorMyProfile = monitorMyProfile;             // 手动扫描个人信息页面
  ctx.setupWhatsAppFansSync = setupWhatsAppFansSync;   // 启动/重启粉丝同步服务
})();
