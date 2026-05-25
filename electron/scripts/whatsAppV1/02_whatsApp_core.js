// whatsapp-content.js
// 版本：2026-01-30 v2 - 添加 IndexedDB 存储发送消息原文
console.log(`🚀 [Chat365] WhatsApp.js 正在载入... [${new Date().toLocaleTimeString()}]`);
console.log(`🔧 WhatsApp.js 脚本版本: 2026-05-11 11:30 (syncGlobalConfig debug)`);

// ==================== 全局状态管理 (修复作用域并防止重复处理) ====================
if (typeof window._chat365_state === 'undefined') {
    window._chat365_state = {
        processingMessages: new Set(),         // 接收消息处理集
        processingSentMessages: new Set(),     // 发送消息处理集 (防止还原/补全循环)
        isProcessingLock: false,               // 运行锁 (防止定时器重叠)
        fansSyncTimer: null,                   // 粉丝同步定时器
        lastFansSyncTime: 0,                   // 上次同步时间
        appId: '',                             // 当前账户ID
        appName: '',                           // 当前账户名
        contactPersonList:[],                  //whatsAPP的联系人
        currentChatId: '',                     // 当前选中的会话 ID
        lastToolbarChatId: '',                 // 上次注入工具栏的会话 ID
        lastSendTime: 0,                       // 上次发送/回车的时间戳 (防抖用)
        _local_ai_configs: {},                 // 独立AI配置集 (chatId -> config)
        _timers: {},                           // 【性能】全局定时器注册表(key->id)，防堆积
        voiceRecordingSwitch: false,          //语音录制开关
        imageScreenshotToggle:false

    };
}



window.Translator = {
    renderVoiceTag: (msgWrapper, text) => {
        console.warn('🏷️ [Translator] 渲染语音状态标签:', text);
        if (typeof displayVoiceTranslationError === 'function') {
            displayVoiceTranslationError(msgWrapper, text);
        }
    }
};





function printElementEvery5Seconds() {
    console.info('✅ 进入 WhatsApp.js 脚本');
    
    let hasEmittedReset = false;

    setInterval(() => {
        // 稳健的选择器列表：
        // 1. 登录后的标志性元素 (侧边栏、主对话窗口、欢迎页标题)
        const hasPaneSide = !!document.getElementById('pane-side');
        const hasSidePanel = !!document.querySelector('[data-testid="side-panel"]');
        const hasMain = !!document.getElementById('main');
        const hasIntro = !!document.querySelector('[data-testid="intro-text-title"]');
        const loggedIn = hasPaneSide || hasSidePanel || hasMain || hasIntro;

        if (loggedIn) {
            // 1. 尝试寻找真正的个人资料头像（通常带有特定 testid）
            // 2. 排除 Meta AI 等功能图标（通常有特定的 aria-label 或 title）
            const avatarImg = document.querySelector('header img[data-testid="profile-photo"]') || 
                              document.querySelector('header img[src*="profile"]') ||
                              Array.from(document.querySelectorAll('header img, div[role="button"] img')).find(img => {
                                  const alt = img.getAttribute('alt') || '';
                                  const title = img.getAttribute('title') || '';
                                  const ariaLabel = img.closest('[aria-label]')?.getAttribute('aria-label') || '';
                                  // 排除 Meta AI
                                  return !ariaLabel.includes('Meta AI') && !alt.includes('Meta AI') && !title.includes('Meta AI') &&!ariaLabel.includes('打开图片')&&!ariaLabel.includes('Open picture') && !ariaLabel.includes('聊天列表')&& !ariaLabel.includes('Chat list');
                              });
            // const url = avatarImg?.src || '';
            const url = ''
            const myPhone = getMyPhone();
            const unreadCount = getUnreadCount();
             console.log('url', url);
             
            window.electronAPI.sendMsg({platform:'WhatsApp', online: true, avatarUrl: url, myPhone: myPhone, unreadCount: unreadCount}).then(res => {
                console.log('🚀 [Chat365] 状态上报（已登录）：', {online: true, myPhone, unreadCount, res});
            });

            // --- 核心修复：定期同步当前会话 ID 给前端，防止页面切换导致的状态丢失 ---
            if (window._chat365_state && window._chat365_state.currentChatId && window.electronAPI && window.electronAPI.ipcRenderer) {
                window.electronAPI.ipcRenderer.send('chat-id-change', {
                    chatId: window._chat365_state.currentChatId
                });
            }

            hasEmittedReset = false;
        } else {
            console.log('🔍 [Chat365] 未检测到登录标志:', {hasPaneSide, hasSidePanel, hasMain, hasIntro});
            window.electronAPI.sendMsg({platform:'WhatsApp', online: false, avatarUrl: '', myPhone: '', unreadCount: 0}).then(res => {
                console.log('🚀 [Chat365] 状态上报（离线）：', res);
            });
            
            // 清空选中的会话 ID，让右侧边栏切换回空状态（仅触发一次防止死循环轰炸 IPC）
            if (!hasEmittedReset) {
                hasEmittedReset = true;
                window._chat365_state.currentChatId = '';
                if (window.electronAPI && window.electronAPI.ipcRenderer) {
                    window.electronAPI.ipcRenderer.send('chat-id-change', { chatId: '' });
                }
            }
        }
    }, 5000);
}

/**
 * 获取未读消息数量
 * 优先从 document.title 获取，格式如 "(5) WhatsApp"
 */
function getUnreadCount() {
    let titleCount = 0;
    let domCount = 0;
    try {
        // 1. 解析标题 (通常反映未读会话数)
        const title = document.title;
        const match = title.match(/\((\d+)\)/);
        if (match && match[1]) {
            titleCount = parseInt(match[1], 10);
        }

        // 2. 累加消息列表中的徽标 (反映未读消息数)
        const chatList = document.querySelector('[data-testid="chat-list"], [aria-label="聊天列表"], [aria-label="Chat list"]');
        const sidePanel = chatList || document.querySelector('[data-testid="side-panel"], #pane-side');
        
        if (sidePanel) {
            let badges = sidePanel.querySelectorAll('[data-testid="unread-count"]');
            if (badges.length === 0) {
                badges = sidePanel.querySelectorAll('[aria-label*="unread"] span, [aria-label*="未读"] span, span[aria-label*="unread message"], span[aria-label*="未读"]');
            }
            
            // 将 NodeList 转为数组
            const badgeArray = Array.from(badges);
            // 核心修复：过滤掉所有被其他匹配节点嵌套的“子节点”
            // 如果节点 A 包含节点 B，则只保留 A，避免对同一个视觉数字重复计数
            const filteredBadges = badgeArray.filter(b => !badgeArray.some(other => other !== b && other.contains(b)));

            filteredBadges.forEach(badge => {
                let val = parseInt(badge.textContent || '', 10);
                
                // 兜底：如果 textContent 为空，尝试从属性中提取数字
                if (isNaN(val) || val <= 0) {
                    const ariaLabel = badge.getAttribute('aria-label') || '';
                    const match = ariaLabel.match(/(\d+)/);
                    if (match) val = parseInt(match[1], 10);
                }

                if (!isNaN(val) && val > 0) {
                    domCount += val;
                }
            });
            
            // 3. 最终兜底：针对旧版类名
            if (domCount === 0) {
                const possibleBadges = sidePanel.querySelectorAll('._V_4r, ._1V8W7, .unread-count');
                possibleBadges.forEach(badge => {
                    const val = parseInt(badge.textContent || '', 10);
                    if (!isNaN(val) && val > 0) domCount += val;
                });
            }
        }
    } catch (e) {
        // console.error('获取未读数失败:', e);
    }
    
    // 取二者中的较大值。
    return Math.max(titleCount, domCount);
}

function getMyPhone() {
    let myPhone = '';
    try {
        const lastWidMd = localStorage.getItem('last-wid-md') || localStorage.getItem('last-wid');
        if (lastWidMd) {
            const cleanStr = lastWidMd.replace(/"/g, ''); 
            // 捕获开头的 + 和后续数字
            const match = cleanStr.match(/^(\+?\d+)/);
            if (match && match[1]) {
                myPhone = match[1];
            }
        }
    } catch (e) {
        console.error('❌ [Chat365] 解析手机号失败:', e);
    }
    
    if (!myPhone) {
        myPhone = localStorage.getItem('last_known_my_phone') || '';
    }

    // 格式化处理：如果手机号不包含 + 号，且长度符合国际号段（如 86...），尝试补充（遵循用户示例）
    if (myPhone && !myPhone.startsWith('+')) {
        // 如果是以 86 开头的 13 位数字，或者长度超过 10 位，通常是含国家码的
        if (myPhone.length >= 11) {
            myPhone = '+' + myPhone;
        }
    }

    return myPhone;
}

let languages = []
let globalConfig = null;
let globalAiConfig = null;
let globalAiTranslateConfig =null;
let aiTranslateConfig = null;

// 同步全局配置
async function syncGlobalConfig(targetId = null) {
    console.log(`🔍 [Chat365] syncGlobalConfig() 开始执行 [${new Date().toLocaleTimeString()}]${targetId ? ' (指定ID: ' + targetId + ')' : ''}`);
    try {
        // 2026-05-11: 获取当前登录用户的 accountId
        if (!window.electronAPI || !window.electronAPI.getUserInfo) {
            console.error('❌ [Chat365] window.electronAPI.getUserInfo 不可用');
            return;
        }

        console.log('🔍 [Chat365] 正在从主进程获取用户信息...');
        const userRes = await window.electronAPI.getUserInfo();
        console.log('🔍 [Chat365] getUserInfo 响应:', userRes);
        
        const userInfo = userRes?.data || {};
        const accountId = userInfo.accountId || userInfo.id || 'default';
        console.log('🔍 [Chat365] 当前账户 ID:', accountId);

        const rawChatId = targetId || getCurrentChatId() || 'default';
        const sessionId = formatSessionId(rawChatId);
        console.log('🔍 [Chat365] 当前会话 ID (格式化后):',  sessionId);
        let cfg = null;
        if (sessionId && sessionId !== 'default') {
            try {
                const sessionCfg = await window.electronAPI.ipcRenderer.invoke('controller.translateConfigCtr.getTranslateConfigNew', {
                    platform: 'whatsapp',
                    sessionKey: sessionId
                });
                if (sessionCfg && sessionCfg.IsIndependentConfig) {
                    cfg = sessionCfg;
                    console.log('🔍 [Chat365] 命中独立翻译配置:', cfg);
                }
            } catch (e) {
                console.error('🔍 [Chat365] 获取独立翻译配置失败:', e);
            }
        }

        if (!cfg) {
            cfg = await window.electronAPI.ipcRenderer.invoke('controller.translateConfigCtr.getTranslateCfgByPlatform_onFile', {
                platform: 'whatsapp'
            });
            console.log('🔍 [Chat365] 使用全局翻译配置:', cfg);
        }

        const res = { status: !!cfg, data: cfg };
        console.log('🔍 [Chat365] syncGlobalConfig() 响应结果:', res);

        
        if (res && res.status && res.data) {
            console.log('🔄 [Chat365] 获取到最新翻译配置:', res.data);
            
            const configData = res.data;
            const sendSettings = configData.sendSettings || {};
            const receiveSettings = configData.receiveSettings || {};
            const uiState = configData.uiState || {};
            const fyType = Number(uiState.fyType ?? 1);
            const normalizedFyType = [1, 2, 5, 6, 9].includes(fyType) ? fyType : 1;
            const hasExplicitFyType = Object.prototype.hasOwnProperty.call(uiState, 'fyType');
            const isAiChannel = String(sendSettings.send_normal_LanguageChannel || '').toLowerCase() === 'ai';
            const oldInterval = globalConfig?.refreshInterval;
            const oldAuto = globalConfig?.autoRefresh;

            // 1. 映射到 globalConfig
            globalConfig = {
                sendAutoTranslate: [1, 2, 5, 6].includes(normalizedFyType),
                sendAutoNotTranslate: normalizedFyType === 5,
                translatePreview: normalizedFyType === 2,
                blockChineseMessage: !!sendSettings.send_blockChinese,
                blockChineseTranslation: !!sendSettings.send_blockChinese,
                sendAutoSourceLang: sendSettings.send_languageSource || 'auto',
                sendAutoTargetLang: sendSettings.send_languageTarget || 'en',
                sendTargetLang: sendSettings.send_languageTarget || 'en',
                sendAutoNotSourceLang: sendSettings.send_languageSource || 'auto',
                sendAutoNotTargetLang: sendSettings.send_languageTarget || 'en',
                receiveAutoTranslate: !!receiveSettings.rec_auto_translate,
                receiveSourceLang: receiveSettings.rec_LanguageSource || 'auto',
                receiveTargetLang: receiveSettings.rec_LanguageTarget || 'zh',
                sendVoiceSourceLang: 'zh',
                sendVoiceTargetLang: 'en',
                receiveVoiceSourceLang: 'en',
                receiveVoiceTargetLang: 'zh',
                refreshInterval: 1,
                autoRefresh: false
            };

            // 2. 映射到 globalAiConfig
            globalAiConfig = {
                aiReplyToggle: hasExplicitFyType ? normalizedFyType === 6 : !!sendSettings.send_ai_emotionToggle,
                historyCount: Number(sendSettings.send_ai_historyCount || 3),
                tone: sendSettings.send_ai_tone || 'friendly',
                theme: sendSettings.send_ai_theme || 'general',
                role: sendSettings.send_ai_role || 'assistant',
                model: sendSettings.send_ai_LanguageChannel || 'Gemini'
            };
               
            // 3. 映射到 globalAiTranslateConfig
            globalAiTranslateConfig = {
                aiTranslationToggle: normalizedFyType === 5 ? 'ai' : 'google',
                aiTranslationPreview: normalizedFyType === 2,
                imageScreenshotToggle: false,
                historyCountToggle: !!sendSettings.send_ai_historyCountToggle,
                historyCount: Number(sendSettings.send_ai_historyCount || 3),
                aiTranslationTargetLang: sendSettings.send_languageTarget || 'en', 
                enTargetLang: sendSettings.send_englishDialect || 'american',
                validationLevel: 'rules',
                model: sendSettings.send_ai_LanguageChannel || 'Gemini'
            };
            console.log('whatsAPP翻译配置', globalConfig,  globalAiConfig, globalAiTranslateConfig );
            console.log('🔄 翻译配置已从 session.db (translation_configs) 同步成功');
            // console.log(' -> globalConfig:', globalConfig);
            // console.log(' -> globalAiConfig:', globalAiConfig);
            // console.log(' -> globalAiTranslateConfig:', globalAiTranslateConfig);

            if (window._chat365_state) {
                 window._chat365_state.syncedFyType = normalizedFyType;
                 window._chat365_state.imageScreenshotToggle = !!globalAiTranslateConfig.imageScreenshotToggle;
            }

            if (oldInterval !== globalConfig.refreshInterval || oldAuto !== globalConfig.autoRefresh) {
                console.log('🔄 检测到同步配置变更，重新初始化定时器...');
                if (typeof initFansSyncTimer === 'function') initFansSyncTimer();
            }

            // 核心同步逻辑：将来自 session.db 的独立配置状态同步到 AI 工具栏的本地缓存中
            if (window._chat365_state && window._chat365_state._local_ai_configs) {
                const isIndependent = !!res.data.IsIndependentConfig;
                // 确保当前会话的配置对象存在，并更新其状态
                window._chat365_state._local_ai_configs[sessionId] = {
                    ...(window._chat365_state._local_ai_configs[sessionId] || {}),
                    enabled: isIndependent,
                    tone: globalAiConfig.tone,
                    theme: globalAiConfig.theme,
                    role: globalAiConfig.role
                };
                
                // 如果当前操作的是当前活跃会话，则更新实时引用
                const activeId = window._chat365_state.currentChatId || getCurrentChatId();
                if (sessionId === activeId) {
                    window._local_ai_config = window._chat365_state._local_ai_configs[sessionId];
                    console.log('🔄 [Sync] 已同步独立配置状态到工具栏变量:', isIndependent);
                }
            }
        }
        
        // 核心修复：配置同步成功后，主动触发 AI 工具栏刷新，确保 UI 与全局设置同步
        const shouldSkipFooterInjection =
            (typeof window.isNativeFooterUiSuspended === 'function' && window.isNativeFooterUiSuspended()) ||
            (typeof window.isWhatsAppNativeMediaPreviewActive === 'function' && window.isWhatsAppNativeMediaPreviewActive());

        if (!shouldSkipFooterInjection && typeof injectAiToolbar === 'function') {
            injectAiToolbar();
        }
    } catch (e) {
        console.error('❌ [Chat365] 同步翻译配置过程中发生异常:', e);
    }
}

// 初始化租户配置
async function initTenantConfig() {
    try {
        console.log('📡 正在初始化租户配置...');
        const result = await window.electronAPI.fetchTenantSetting();
        console.log('租户配置初始化结果：', result);
        
        if (result && result.success) {
            console.log('✅ 租户配置初始化成功:', result.data);
            // 更新当前全局配置以确保 UI 能够实时响应
           let tenantConfig = { 
          ...JSON.parse(result.data.triggerSetting || '{}'), 
          ...JSON.parse(result.data.interceptedSetting || '{}') 
            };
            console.log('tenantConfig',tenantConfig);
             return tenantConfig
        } else {
            console.warn('⚠️ 租户配置初始化失败:', result?.msg || '未知错误');
        }
    } catch (e) {
        console.error('❌ 初始化租户配置异常:', e);
    }
}




// 初始化语言列表
function getLanguageList() {
    window.electronAPI.languageList().then((response) => {
        languages = response.data;
        console.log('语言列表加载完成:', languages.length, '种语言');
        // 加载完成后填充所有下拉框
        populateLanguageSelects();
    }).catch(error => {
        console.error('加载语言列表失败:', error);
    });
}
// 初始化租户配置

// 填充语言下拉框
function populateLanguageSelects() {
    const fromSelects = document.querySelectorAll('.fromImageLangSelect');
    const targetSelects = document.querySelectorAll('.targetImageLangSelect');
    
    if (fromSelects.length === 0 && targetSelects.length === 0) return;

    fromSelects.forEach(fromSelect => {
        const currentVal = fromSelect.value || fromImageLang;
        fromSelect.innerHTML = '';
        languages.forEach(lang => {
            const opt = document.createElement('option');
            opt.value = lang.code;
            opt.textContent = lang.displayName;
            fromSelect.appendChild(opt);
        });
        if (languages.some(l => l.code === currentVal)) fromSelect.value = currentVal;

        // 如果存在自定义 UI 更新钩子，则调用它
        if (typeof fromSelect._updateCustomUI === 'function') {
            fromSelect._updateCustomUI();
        }
    });

    targetSelects.forEach(targetSelect => {
        const currentVal = targetSelect.value || targetImageLang;
        targetSelect.innerHTML = '';
        languages.forEach(lang => {
            const opt = document.createElement('option');
            opt.value = lang.code;
            opt.textContent = lang.displayName;
            targetSelect.appendChild(opt);
        });
        if (languages.some(l => l.code === currentVal)) targetSelect.value = currentVal;

        // 如果存在自定义 UI 更新钩子，则调用它
        if (typeof targetSelect._updateCustomUI === 'function') {
            targetSelect._updateCustomUI();
        }
    });
}

// 同步所有图片语言下拉框
function syncAllImageLangSelects(type, value) {
    const selector = type === 'from' ? '.fromImageLangSelect' : '.targetImageLangSelect';
    document.querySelectorAll(selector).forEach(select => {
        if (select.value !== value) {

            select.value = value;
            console.log('select.value', select.value);
            
            // 如果存在自定义 UI 更新钩子，则调用它
            if (typeof select._updateCustomUI === 'function') {
                select._updateCustomUI();
            }
        }
    });
}


// [REMOVED] showPdrPanel + renderPdrContent functions
// PDR UI has been migrated to aiPolishing/index.vue drawer
/**
 * 从特定的联系人列表项节点中提取 ID
 * @param {HTMLElement} node 
 */
function extractChatIdFromDataId(dataId) {
    const raw = String(dataId || '').trim();
    if (!raw) return null;

    const jidMatch = raw.match(/([0-9A-Za-z._:+-]+@[0-9A-Za-z.-]+)/);
    if (jidMatch && jidMatch[1]) return jidMatch[1];

    const phoneMatch = raw.match(/\+\d[\d\s-]+/);
    if (phoneMatch) {
        const cleanPhone = phoneMatch[0].replace(/[\s-]/g, '');
        if (cleanPhone.length >= 8) return cleanPhone;
    }

    const digits = raw.replace(/[^\d]/g, '');
    if (digits.length >= 8) return digits.startsWith('+') ? digits : `+${digits}`;

    return raw;
}

function resolveChatIdFromTitle(title) {
    const normalizedTitle = String(title || '').trim();
    if (!normalizedTitle) return null;

    const phoneMatch = normalizedTitle.match(/\+\d[\d\s-]+/);
    if (phoneMatch) {
        const cleanPhone = phoneMatch[0].replace(/[\s-]/g, '');
        if (cleanPhone.length >= 8) return cleanPhone;
    }

    const mappedChatId = typeof getNameToChatId === 'function' ? getNameToChatId(normalizedTitle) : null;
    if (mappedChatId) return mappedChatId;

    const mappedPhone = typeof getNameToPhone === 'function' ? getNameToPhone(normalizedTitle) : null;
    if (mappedPhone) return mappedPhone;

    const digits = normalizedTitle.replace(/[^\d]/g, '');
    if (digits.length >= 8) return digits.startsWith('+') ? digits : `+${digits}`;

    return `name:${normalizedTitle}`;
}

function getChatIdFromNode(node) {
    if (!node) return null;

    // 1. 尝试从 title 属性获取名字或号码
    const titleSpan = node.querySelector('span[title]');
    if (titleSpan) {
        const title = titleSpan.getAttribute('data-original-title') || titleSpan.getAttribute('title') || '';
        console.log('🔍 [Session] 节点 Title 识别:', title);
        
        const idFromTitle = resolveChatIdFromTitle(title);
        if (idFromTitle) return idFromTitle;
    }

    // 2. 尝试从 data-id 提取 (WhatsApp Web 核心唯一标识)
    const dataId = (node.matches?.('[data-id]') ? node : node.querySelector?.('[data-id]'))?.getAttribute?.('data-id');
    if (dataId) {
        console.log('🔍 [Session] 节点 data-id 识别:', dataId);
        const idFromDataId = extractChatIdFromDataId(dataId);
        if (idFromDataId) return idFromDataId;
    }

    return null;
}

/**
 * 获取当前活跃会话的 ID
 */
function getCurrentChatId() {
    // 1. 第一优先级：尝试从聊天头部提取（这里显示的通常是最准确的名称或号码）
    // 注意：#main header 可能存在多个，取最后一个或可见的
    const headerTitleNode = document.querySelector('#main header [title]') || 
                            document.querySelector('#main header [data-testid="conversation-info-header-chat-title"]') ||
                            document.querySelector('header [data-testid="conversation-info-header-chat-title"]');
    
    if (headerTitleNode) {
        const fullTitle = headerTitleNode.getAttribute('title') || headerTitleNode.textContent || '';
        // 尝试从标题中提取包含 + 和数字的部分 (例如 "溯哥 +86 189...")
        const idFromTitle = resolveChatIdFromTitle(fullTitle);
        if (idFromTitle && !String(idFromTitle).startsWith('name:')) {
            return idFromTitle;
        }
        // 如果标题本身看起来像个号码
    }

    // 2. 第二优先级：从左侧列表选中的项识别
    const activeChat = document.querySelector('div[aria-selected="true"]');
    if (activeChat) {
        const idFromNode = getChatIdFromNode(activeChat);
        if (idFromNode) return idFromNode;
    }

    // 3. 第三优先级兜底：如果前两者都失败（纯名字且无缓存），尝试从主聊天区域的消息元素中提取 data-id
    const msgNode = document.querySelector('#main div[data-id]');
    if (msgNode) {
        const dataId = msgNode.getAttribute('data-id');
        // WhatsApp Web 的消息 data-id 格式通常为: true_8613459007805@c.us_... 或 false_8613459007805@c.us_...
        const idFromDataId = extractChatIdFromDataId(dataId);
        if (idFromDataId) {
            const finalId = idFromDataId;
            console.log('🔍 [Session] 从消息节点兜底提取 ID:', finalId);
            return finalId;
        }
    }

    if (headerTitleNode) {
        const fullTitle = headerTitleNode.getAttribute('title') || headerTitleNode.textContent || '';
        const fallbackTitleId = resolveChatIdFromTitle(fullTitle);
        if (fallbackTitleId) return fallbackTitleId;
    }

    return 'default';
}

window.chat365_getSessionKey = () => {
    try {
        const rawChatId = String(window._chat365_state?.currentChatId || getCurrentChatId() || '').trim();
        const sessionKey = formatSessionId(rawChatId);
        if (!sessionKey) return null;
        return {
            sessionKey,
            platform: 'whatsapp'
        };
    } catch (error) {
        console.error('chat365_getSessionKey failed:', error);
        return null;
    }
};

// --- Global Exports ---
if (typeof getMyPhone !== 'undefined') window.getMyPhone = getMyPhone;
if (typeof getUnreadCount !== 'undefined') window.getUnreadCount = getUnreadCount;
if (typeof getCurrentChatId !== 'undefined') window.getCurrentChatId = getCurrentChatId;
if (typeof getChatIdFromNode !== 'undefined') window.getChatIdFromNode = getChatIdFromNode;
if (typeof printElementEvery5Seconds !== 'undefined') window.printElementEvery5Seconds = printElementEvery5Seconds;
if (typeof syncGlobalConfig !== 'undefined') window.syncGlobalConfig = syncGlobalConfig;
if (typeof initTenantConfig !== 'undefined') window.initTenantConfig = initTenantConfig;
if (typeof getLanguageList !== 'undefined') window.getLanguageList = getLanguageList;
if (typeof populateLanguageSelects !== 'undefined') window.populateLanguageSelects = populateLanguageSelects;
if (typeof syncAllImageLangSelects !== 'undefined') window.syncAllImageLangSelects = syncAllImageLangSelects;
if (typeof languages !== 'undefined') window.languages = languages;
if (typeof globalConfig !== 'undefined') window.globalConfig = globalConfig;
if (typeof globalAiConfig !== 'undefined') window.globalAiConfig = globalAiConfig;
if (typeof globalAiTranslateConfig !== 'undefined') window.globalAiTranslateConfig = globalAiTranslateConfig;
if (typeof aiTranslateConfig !== 'undefined') window.aiTranslateConfig = aiTranslateConfig;

void 0;
