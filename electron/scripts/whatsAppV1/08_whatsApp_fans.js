// ==================== WhatsApp 联系人/重粉模块 ====================
// 本文件集中负责联系人同步、新联系人入库、重粉拉取及侧边栏标签渲染。
(function initWhatsAppFansModule() {
    window._chat365_state = window._chat365_state || {};
    window._heavyFansSet = window._heavyFansSet || new Set();
    window._contactNameToPhoneMap = window._contactNameToPhoneMap || new Map();
    window._contactNameToChatIdMap = window._contactNameToChatIdMap || new Map();

    let contactsFetched = false;
    let isSyncingFans = false;
    let heavyFansFetchInFlight = false;
    let lastHeavyFansFetchAt = 0;
    let heavyFansFetchDebounceTimer = null;
    const HEAVY_FANS_MIN_REFETCH_MS = 60000;

    function scheduleHeavyFansFetch(reason = 'unknown', { force = false } = {}) {
        clearTimeout(heavyFansFetchDebounceTimer);
        heavyFansFetchDebounceTimer = setTimeout(() => {
            void requestHeavyFansFetch(reason, { force });
        }, force ? 0 : 300);
    }

    async function requestHeavyFansFetch(reason = 'unknown', { force = false } = {}) {
        if (!getMyPhone()) return;
        const now = Date.now();
        if (!force && lastHeavyFansFetchAt && now - lastHeavyFansFetchAt < HEAVY_FANS_MIN_REFETCH_MS) {
            return;
        }
        if (heavyFansFetchInFlight) return;
        heavyFansFetchInFlight = true;
        try {
            await fetchHeavyFansData();
            lastHeavyFansFetchAt = Date.now();
            console.log('[HeavyFans] 拉取完成:', reason);
        } finally {
            heavyFansFetchInFlight = false;
        }
    }

    // 监听新联系人保存按钮，并将新增联系人同步到业务侧。
    async function monitorNewContactPanel() {
        const isNewContactPanel = Array.from(document.querySelectorAll('header')).some((header) => {
            return header.textContent.includes('新联系人') || header.textContent.includes('New contact');
        });
        if (!isNewContactPanel) return;

        const saveBtn = document.querySelector('[aria-label="保存联系人"]') ||
            document.querySelector('[aria-label="Save contact"]') ||
            document.querySelector('span[data-icon="checkmark"]')?.closest('[role="button"]');
        if (!saveBtn || saveBtn.hasAttribute('data-hook-inited')) return;

        saveBtn.setAttribute('data-hook-inited', 'true');
        console.log('[New Contact] 成功捕获到保存按钮', saveBtn);
        saveBtn.addEventListener('click', async () => {
            try {
                await new Promise((resolve) => setTimeout(resolve, 200));
                const data = extractNewContactInfo();
                if (!data) return;
                if (!data.myPhone) {
                    window.electronAPI.showNotification({
                        message: '未获取到您的手机号，请先点击左上角头像进入“个人信息”页面以同步账号信息',
                        type: 'is-warning'
                    });
                    return;
                }

                const res = await window.electronAPI.syncNewFan(data);
                if (res && (res.code === 200 || res.success)) {
                    console.log('[New Contact] 同步成功');
                    scheduleHeavyFansFetch('新联系人保存', { force: true });
                } else {
                    console.warn('[New Contact] 同步失败:', res?.msg);
                }
            } catch (error) {
                console.error('[New Contact] 同步逻辑出错:', error);
            }
        }, true);
    }

    // 从个人资料面板读取当前 WhatsApp 账户的手机号与名称。
    function monitorMyProfile() {
        const isProfile = Array.from(document.querySelectorAll('header')).some((header) => {
            return /Profile|个人信息|个人资料/.test(header.textContent);
        });
        if (!isProfile) return;

        document.querySelectorAll('div').forEach((element) => {
            const text = element.textContent.trim();
            if (text === '电话号码' || text === 'Phone number') {
                const value = element.parentElement?.querySelector('span[dir="auto"]')?.textContent ||
                    element.parentElement?.querySelector('div[contenteditable="false"]')?.textContent || '';
                const phone = value.replace(/[^\d+]/g, '');
                if (phone.length > 5 && localStorage.getItem('last_known_my_phone') !== phone) {
                    localStorage.setItem('last_known_my_phone', phone);
                    console.log('[Profile] 已捕获自己的号码:', phone);
                    scheduleHeavyFansFetch('捕获到本机号码', { force: true });
                }
            }

            if (text === '姓名' || text === 'Your name' || text === 'Name') {
                const value = element.parentElement?.querySelector('span[dir="auto"]')?.textContent ||
                    element.parentElement?.querySelector('div[contenteditable="false"]')?.textContent || '';
                const name = value.trim();
                if (name && window._chat365_state.appName !== name) {
                    window._chat365_state.appName = name;
                    localStorage.setItem('last_known_my_name', name);
                    console.log('[Profile] 已捕获自己的姓名:', name);
                }
            }
        });
    }

    // 从 WhatsApp 新联系人面板提取待入库的数据。
    function extractNewContactInfo() {
        let firstName = '';
        let lastName = '';
        let phoneNumber = '';
        let countryCode = '';

        document.querySelectorAll('div').forEach((element) => {
            const text = element.textContent.trim();
            const parent = element.parentElement;
            if (!parent) return;
            const readEditable = () => parent.querySelector('div[contenteditable="true"]')?.textContent ||
                parent.nextElementSibling?.querySelector('div[contenteditable="true"]')?.textContent ||
                parent.parentElement?.querySelector('div[contenteditable="true"]')?.textContent || '';

            if (text === '名字' || text === 'First name') firstName = readEditable();
            if (text === '姓氏' || text === 'Last name') lastName = readEditable();
            if (text === '电话号码' || text === 'Phone number') {
                phoneNumber = readEditable() || parent.querySelector('input[type="tel"]')?.value || '';
            }
            if (text === '国家/地区' || text === 'Country/Region') {
                countryCode = parent.textContent.match(/\+\d+/)?.[0] ||
                    parent.nextElementSibling?.textContent?.match(/\+\d+/)?.[0] || '';
            }
        });

        phoneNumber = phoneNumber ||
            document.querySelector('[data-testid="contact-input-phone"] div[contenteditable="true"]')?.textContent ||
            document.querySelector('[data-testid="contact-input-phone"] input')?.value || '';
        firstName = firstName ||
            document.querySelector('[data-testid="contact-input-first-name"] div[contenteditable="true"]')?.textContent || '';

        if (!phoneNumber) {
            document.querySelectorAll('div[contenteditable="true"]').forEach((element) => {
                const label = element.getAttribute('aria-label') || '';
                if (/电话号码|Phone number/.test(label)) phoneNumber = element.textContent.trim();
            });
        }

        phoneNumber = phoneNumber.replace(/\D/g, '');
        if (!phoneNumber) {
            console.warn('[New Contact] 最终无法解析有效电话号码');
            return null;
        }

        return {
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            countryCode: countryCode.trim(),
            phoneNumber,
            fullPhone: (countryCode.trim() + phoneNumber).replace(/\s/g, '').replace(/\+/g, ''),
            myPhone: getMyPhone()
        };
    }

    // 根据翻译配置启动或停止联系人自动同步定时器。
    function initFansSyncTimer() {
        const state = window._chat365_state;
        if (state.fansSyncTimer) {
            clearInterval(state.fansSyncTimer);
            state.fansSyncTimer = null;
        }

        if (!globalConfig?.autoRefresh) return;
        const interval = (globalConfig.refreshInterval || 1) * 60 * 1000;
        state.fansSyncTimer = setInterval(() => {
            void fetchWhatsAppContacts(true);
        }, interval);
        console.log(`[FansSync] 启动自动同步定时器，间隔: ${globalConfig.refreshInterval || 1} 分钟`);
    }

    // 从 WhatsApp IndexedDB 读取联系人并同步到后端，同时建立名称映射。
    async function fetchWhatsAppContacts(isAutoSync = false) {
        if (!isAutoSync && contactsFetched) return;
        if (isSyncingFans) return;
        isSyncingFans = true;

        try {
            const db = await new Promise((resolve, reject) => {
                const request = indexedDB.open('model-storage');
                request.onsuccess = (event) => resolve(event.target.result);
                request.onerror = (event) => reject(event.target.error);
            });
            if (!db.objectStoreNames.contains('contact')) {
                db.close();
                return;
            }

            const contactsRaw = await new Promise((resolve, reject) => {
                const request = db.transaction(['contact'], 'readonly').objectStore('contact').getAll();
                request.onsuccess = (event) => resolve(event.target.result || []);
                request.onerror = (event) => reject(event.target.error);
            });
            db.close();

            const nowStr = formatSyncDate(new Date());
            const fans = contactsRaw.reduce((result, contact) => {
                const phone = (contact.phoneNumber || '').replace(/[^\d+]/g, '');
                const name = contact.name || contact.pushname || contact.verifiedName || 'WhatsApp用户';
                const rawContactId = contact.id?._serialized || contact.id?.toString?.() ||
                    contact.id?.user || contact.contactHash || contact.phoneNumber || '';
                const chatIdentity = normalizeWhatsAppChatId(rawContactId || phone || name);
                if (chatIdentity) window._contactNameToChatIdMap.set(name, chatIdentity);
                if (!phone || phone.length <= 2) return result;

                window._contactNameToPhoneMap.set(name, phone.replace(/[^\d]/g, ''));
                result.push({
                    fansId: phone,
                    fansPhone: phone,
                    fansName: name,
                    chatIdentity,
                    platform: 'WhatsAPP',
                    addTime: nowStr,
                    source: '自动扫描'
                });
                return result;
            }, []);

            window._chat365_state.contactPersonList = fans;
            const myPhone = getMyPhone();
            const walId = localStorage.getItem('WALid');
            let appName = window._chat365_state.appName || localStorage.getItem('last_known_my_name') || 'WhatsApp Account';

            if (!window._chat365_state.appId || !window._chat365_state.appName || walId) {
                try {
                    const sessionRes = await window.electronAPI.getSessions({ platform: 'WhatsApp' });
                    const current = sessionRes?.data?.find((session) => {
                        return (session.my_phone || session.myPhone) === myPhone;
                    });
                    if (current) {
                        window._chat365_state.appId = walId || current.id?.toString() || '';
                        window._chat365_state.appName = window._chat365_state.appName ||
                            current.nickname || current.name || appName;
                        appName = window._chat365_state.appName;
                    }
                } catch (error) {
                    console.error('[Contacts] 获取账号详情失败:', error);
                }
            }

            if (walId && myPhone) {
                const ownContact = fans.find((item) => item.fansPhone === myPhone.replace(/^\+/, ''));
                appName = ownContact?.fansName || appName;
            }

            const result = await window.electronAPI.syncWhatsAppContacts({
                appId: myPhone || window._chat365_state.appId || 'unknown',
                appPhone: myPhone,
                appName,
                fans,
                isBatchAdd: true
            });
            if (result && (result.status || result.code === 200)) {
                if (!isAutoSync) contactsFetched = true;
                window._chat365_state.lastFansSyncTime = Date.now();
                console.log('[Contacts] 粉丝数据同步成功，共', fans.length, '条');
                scheduleHeavyFansFetch('联系人同步成功', { force: !lastHeavyFansFetchAt });
                renderHeavyFansTags();
            }
        } catch (error) {
            console.error('[Contacts] 同步流程出错:', error);
        } finally {
            isSyncingFans = false;
        }
    }

    // 拉取重粉数据并缓存到页面运行时状态。
    async function fetchHeavyFansData() {
        try {
            if (!getMyPhone()) return;
            const res = await window.electronAPI.getHeavyFans({
                appPhone: '',
                fansType: '重粉',
                pageSize: 10000,
                pageNum: 1
            });
            if (!(res && res.code === 200 && res.data)) return;

            const records = res.data.records || res.data.list || res.data || [];
            window._heavyFansSet = new Set(records
                .filter((item) => item.fansPhone)
                .map((item) => item.fansPhone.replace(/[^\d]/g, '')));
            console.log('[HeavyFans] 重粉数据已更新，共', window._heavyFansSet.size, '条');
            renderHeavyFansTags();
        } catch (error) {
            console.error('[HeavyFans] 获取重粉数据报错:', error);
        }
    }

    // 根据列表中显示的联系人名称查询手机号。
    function getNameToPhone(name) {
        return window._chat365_state.contactPersonList?.find((item) => item.fansName === name)?.fansPhone || null;
    }

    // 根据联系人名称查询稳定会话标识，供会话切换与独立配置匹配使用。
    function getNameToChatId(name) {
        const normalizedName = String(name || '').trim();
        if (!normalizedName) return null;
        return window._contactNameToChatIdMap.get(normalizedName) ||
            window._chat365_state.contactPersonList?.find((item) => item.fansName === normalizedName)?.chatIdentity ||
            null;
    }

    // 在会话列表中为命中的重粉联系人绘制标签。
    function renderHeavyFansTags() {
        const chatList = document.querySelector('div[aria-label="聊天列表"], div[aria-label="Chat list"]');
        if (!chatList) return;

        chatList.querySelectorAll('[role="row"]').forEach((item) => {
            const titleSpan = item.querySelector('span[title][dir="auto"], span[title]');
            const title = titleSpan?.getAttribute('data-original-title') || titleSpan?.getAttribute('title') || '';
            if (!titleSpan || !title) return;

            const phoneText = getNameToPhone(title) || window._contactNameToPhoneMap.get(title) || title.replace(/[^\d]/g, '');
            const phone = phoneText && phoneText.length > 5 ? phoneText.replace(/[^\d]/g, '') : '';
            const existingTag = item.querySelector('.heavy-fan-tag');
            if (!phone || !window._heavyFansSet.has(phone)) {
                existingTag?.remove();
                return;
            }
            if (existingTag) return;

            const createTag = () => {
                const tag = document.createElement('span');
                tag.className = 'heavy-fan-tag';
                tag.textContent = '重粉';
                tag.title = '该联系人已被标记为重粉';
                tag.style.cssText = 'color:#f56c6c;background-color:#fef0f0;font-size:12px;border-radius:4px;padding:4px 5px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid #fde2e2;height:16px;line-height:normal;font-weight:500;margin-right:6px;';
                return tag;
            };

            let current = titleSpan;
            let targetContainer = null;
            while (current && current !== item) {
                const parent = current.parentElement;
                if (parent && window.getComputedStyle(parent).flexDirection === 'column') {
                    targetContainer = current.nextElementSibling || null;
                    break;
                }
                current = parent;
            }

            const tag = createTag();
            if (targetContainer) {
                tag.style.marginTop = '4px';
                tag.style.display = 'flex';
                tag.style.width = 'fit-content';
                tag.style.marginRight = '0';
                targetContainer.appendChild(tag);
            } else if (titleSpan.parentElement) {
                const container = titleSpan.parentElement;
                if (window.getComputedStyle(container).display !== 'flex') {
                    container.style.display = 'flex';
                    container.style.alignItems = 'center';
                }
                tag.style.marginRight = '0';
                tag.style.marginLeft = '6px';
                container.appendChild(tag);
            }
        });
    }

    // 用 DOM/页面事件驱动重粉标签渲染与资料面板监听，避免 setInterval 轮询。
    function ensureHeavyFansObservers() {
        const state = window._chat365_state;
        if (state._heavyFansObserversBound) return;
        state._heavyFansObserversBound = true;

        let renderDebounceTimer = null;
        let panelDebounceTimer = null;

        const scheduleRenderHeavyFansTags = () => {
            clearTimeout(renderDebounceTimer);
            renderDebounceTimer = setTimeout(() => {
                renderHeavyFansTags();
            }, 200);
        };

        const schedulePanelMonitors = () => {
            clearTimeout(panelDebounceTimer);
            panelDebounceTimer = setTimeout(() => {
                monitorMyProfile();
                void monitorNewContactPanel();
            }, 200);
        };

        const chatListObserver = new MutationObserver(() => {
            scheduleRenderHeavyFansTags();
        });
        const bindChatListObserver = () => {
            const chatList = document.querySelector('div[aria-label="聊天列表"], div[aria-label="Chat list"]');
            if (!(chatList instanceof HTMLElement)) return false;
            if (state._heavyFansChatListObserverTarget === chatList) return true;
            state._heavyFansChatListObserver?.disconnect?.();
            chatListObserver.observe(chatList, { childList: true, subtree: true });
            state._heavyFansChatListObserver = chatListObserver;
            state._heavyFansChatListObserverTarget = chatList;
            scheduleRenderHeavyFansTags();
            return true;
        };

        const bodyObserver = new MutationObserver(() => {
            bindChatListObserver();
            schedulePanelMonitors();
        });
        bodyObserver.observe(document.body, { childList: true, subtree: true });
        state._heavyFansBodyObserver = bodyObserver;
        bindChatListObserver();

        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) {
                scheduleHeavyFansFetch('页面重新可见');
                scheduleRenderHeavyFansTags();
            }
        }, true);
        window.addEventListener('focus', () => {
            scheduleHeavyFansFetch('窗口重新聚焦');
            scheduleRenderHeavyFansTags();
        }, true);
    }

    // 独立启动重粉模块；再次注入时先释放旧定时器/观察器。
    function startFansModule() {
        const state = window._chat365_state;
        clearInterval(state.heavyFansRenderTimer);
        clearInterval(state.heavyFansFetchTimer);
        state.heavyFansRenderTimer = null;
        state.heavyFansFetchTimer = null;
        clearTimeout(heavyFansFetchDebounceTimer);
        state._heavyFansObserversBound = false;
        state._heavyFansChatListObserver?.disconnect?.();
        state._heavyFansBodyObserver?.disconnect?.();
        state._heavyFansChatListObserver = null;
        state._heavyFansBodyObserver = null;
        state._heavyFansChatListObserverTarget = null;

        ensureHeavyFansObservers();
        setTimeout(() => void fetchWhatsAppContacts(), 5000);
        scheduleHeavyFansFetch('模块启动', { force: true });
        initFansSyncTimer();
        console.log('[HeavyFans] 联系人及重粉模块已启动（事件驱动）');
    }

    window.monitorNewContactPanel = monitorNewContactPanel;
    window.monitorMyProfile = monitorMyProfile;
    window.extractNewContactInfo = extractNewContactInfo;
    window.initFansSyncTimer = initFansSyncTimer;
    window.fetchWhatsAppContacts = fetchWhatsAppContacts;
    window.fetchHeavyFansData = fetchHeavyFansData;
    window.getNameToPhone = getNameToPhone;
    window.getNameToChatId = getNameToChatId;
    window.renderHeavyFansTags = renderHeavyFansTags;

    startFansModule();
})();
