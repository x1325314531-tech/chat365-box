// whatsapp-content.js
// 版本：2026-01-30 v2 - 添加 IndexedDB 存储发送消息原文
console.log(`🚀 [Chat365] WhatsApp.js 正在载入... [${new Date().toLocaleTimeString()}]`);
console.log(`🔧 WhatsApp.js 脚本版本: 2026-05-11 11:30 (syncGlobalConfig debug)`);

// --- 🎧 媒体拦截器 ---
const MediaInterceptor = {
    init: () => {
        // 防止重复初始化导致多次监听
        if (window._chat365_media_interceptor_inited) {
            console.log('✅ [MediaInterceptor] 已在运行，跳过初始化');
            return;
        }
        window._chat365_media_interceptor_inited = true;

        window.SCRM_BLOB_MAP = new Map();
        let mediaType =''
        const originalCreateObjectURL = window.URL.createObjectURL;
        window.URL.createObjectURL = function (obj) {
            const url = originalCreateObjectURL(obj);
            mediaType = obj.type
            console.log('🚫  mediaType',mediaType );
            if (obj instanceof Blob && (obj.type.includes('audio') || obj.type.includes('image'))) {
                if (window.SCRM_BLOB_MAP.size >= 150) {
                    const oldestKey = window.SCRM_BLOB_MAP.keys().next().value;
                    window.SCRM_BLOB_MAP.delete(oldestKey);
                }
                window.SCRM_BLOB_MAP.set(url, obj);
            }
            return url; 
        };

        const originalRevokeObjectURL = window.URL.revokeObjectURL;
        window.URL.revokeObjectURL = function(url) {
            if (window.SCRM_BLOB_MAP.has(url)) window.SCRM_BLOB_MAP.delete(url);
            return originalRevokeObjectURL(url);
        };

        console.log('🚫 [Sniffer] 媒体拦截: 初始化完成 (v2 - Transcoding Mode)');
        
        // 监听音频播放触发
        window.addEventListener('scrm-audio-play-triggered', (e) => {
            console.log('🎙️ [Trigger] 收到音频播放信号:', e.detail.url);
            ActiveMatcher.onAudioPlayIntercepted(e.detail.url);
        });
        // 监听图片翻译按钮触发
        window.addEventListener('image-chat-translate-btn', (e) => {
            console.log('🖼️ [Trigger] 收到图片翻译信号:', e.detail.url);
            ActiveMatcher.onImageIntercepted(e.detail.url);
        });
    },
    onAudioPlayIntercepted: async (blobUrl) => {
        if (!ActiveMatcher.currentTargetId) return;
        const matchedId = ActiveMatcher.currentTargetId;
        // 立即清除 ID 避免竞态或重复触发
        ActiveMatcher.currentTargetId = null;

        try {
            const blob = window.SCRM_BLOB_MAP.get(blobUrl);
            if (!blob) {
                console.error('❌ [Interceptor] 内存中未找到 Blob 数据:', blobUrl);
                return;
            }

            console.log('🎙️ [Interceptor] 开始解码并转码音频数据...');

            // 1. 获取 ArrayBuffer
            const arrayBuffer = await blob.arrayBuffer();

            // 2. 解码 (Transcoding to 16k PCM)
            const audioContext = new (window.AudioContext || window.webkitAudioContext)();
            const audioBuffer = await new Promise((resolve, reject) => {
                audioContext.decodeAudioData(arrayBuffer, resolve, reject);
            });

            // 3. 重采样 & 转换 PCM (复用 WhatsApp.js 中的工具函数)
            const targetRate = 16000;
            const resampledBuffer = await resampleAudioBuffer(audioBuffer, targetRate);
            const pcmBuffer = audioBufferToRawBuffer(resampledBuffer);
            
            // 4. 转换为 Base64
            const pcmBase64 = bufferToBase64(pcmBuffer);

            if (pcmBase64) {
                ActiveMatcher.sendToBackend(matchedId, pcmBase64);
            } else {
                throw new Error('PCM 转换结果为空');
            }
        } catch (e) {
            console.error('❌ [Interceptor] 拦截处理失败:', e);
            const selector = (typeof WA_DOM !== 'undefined' && WA_DOM.bubble && WA_DOM.bubble.messageNode) 
                ? WA_DOM.bubble.messageNode.replace('{id}', matchedId)
                : `[data-id="${matchedId}"]`;
            const msgWrapper = document.querySelector(selector);
            if (msgWrapper) Translator.renderVoiceTag(msgWrapper, '❌ 音频损坏/转码失败');
        }
    },  
    onImageIntercepted:async(blobUrl)=> { 
          if (!ActiveMatcher.currentTargetId) return;
        const matchedId = ActiveMatcher.currentTargetId;
        // 立即清除 ID 避免竞态或重复触发
        ActiveMatcher.currentTargetId = null;
        console.log('image-msgid', matchedId, blobUrl);
        
        
    }
};

// 正确触发初始化
MediaInterceptor.init();

// ==================== 全局音频监听 & 自动连播拦截 (Sniffer) ====================
(function() {
    console.log('🎧 启动全局音频嗅探器 & 自动连播拦截器...');
    
    // 记录最后一次用户交互时间，用于判断播放是否由用户触发
    window._wp_last_user_touch = 0;
    window._wp_last_voice_key = null;
    window._wp_last_voice_key_time = 0;

    const updateTouch = (e) => { 
        window._wp_last_user_touch = Date.now(); 
        if (e && e.type === 'mousedown' && typeof getCanonicalVoiceContainer === 'function') {
            const playIcon = e.target && e.target.closest ? e.target.closest('span[data-icon="audio-play"], div[role="button"], .html-button[aria-label="Play voice message"],.html-button[aria-label="Pause voice message"], .html-button[aria-label="播放语音消息"]' ) : null;
            // [性能优化] 移除热路径 log（每次 mousedown 都触发）
            
            if (playIcon) {
                const key = getCanonicalVoiceContainer(playIcon);
                if (typeof key === 'string') {
                    window._wp_last_voice_key = key;
                    window._wp_last_voice_key_time = Date.now();
                }
            }
        }
    };
    
    document.addEventListener('mousedown', updateTouch, true);
    document.addEventListener('keydown', updateTouch, true);

    // 拦截 HTMLMediaElement.play (涵盖 audio 和 video)
    const originalPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function() {
        // 判断是否是点击触发的播放（2秒内的交互视为用户触发）
        const isUserInitiated = (Date.now() - window._wp_last_user_touch) < 2000;
        const state = window._chat365_state;
        // WhatsApp 的语音通常是 blob: 开头的 URL
        const isVoiceMessage = this.src && this.src.startsWith('blob:');

        /**
         * [极速拦截优化] 
         * 检查是否存在翻译任务 ID。
         * 我们必须在 dispatchEvent 之前捕获该 ID，因为监听器可能会同步清除它。
         */
        const interceptTargetId = (window.ActiveMatcher && window.ActiveMatcher.currentTargetId) 
            ? window.ActiveMatcher.currentTargetId 
            : null;

        // 无论何种情况，只要是语音消息，都触发拦截器信号（用于存入 SCRM_BLOB_MAP 等后续操作）
        if (isVoiceMessage) {
            window.dispatchEvent(new CustomEvent('scrm-audio-play-triggered', { detail: { url: this.src } }));
        }

        // 如果检测到翻译拦截 ID，则立即返回 Promise 并停止实际播放，实现彻底静默
        if (interceptTargetId) {
            console.log('🔇 [Sniffer] 极速拦截激活，阻止真实播放以实现静默. Target:', interceptTargetId);
            return Promise.resolve();
        }
     
        if (isVoiceMessage && !isUserInitiated) {
            console.log('🚫 [Sniffer] 拦截到可能的自动连播:', this.src);
            return Promise.resolve();
        }

        if (isVoiceMessage && state && state.voiceRecordingSwitch) {
             // 检查是否有其他语音正处于录制状态且非当前语音
            try {
                if (typeof currentRecorder !== 'undefined' && currentRecorder && currentRecorder.state !== 'inactive' && window._wp_playing_audio !== this) {
                    console.log('🚫 [Sniffer] 拦截：有其它语音录制中:', this.src);
                    window.electronAPI.showNotification({
                        message: '⚠️ 有其它语音录制中',
                        type: 'is-warning'
                    });
                     // 重置尝试播放的新语音的 UI 状态
                    setTimeout(() => {
                        try { this.pause(); } catch(e) {}
                        try { this.currentTime = 0; } catch(e) {}
                    }, 50);
                    return Promise.resolve();
                }
            } catch (e) {
                console.error('检查录音状态出错', e);
            }
            
            console.log('🎵 [Sniffer] HTMLMediaElement.play() 捕获语音:', this.src);
            window._wp_playing_audio = this;

            // 提示正在录音
            window.electronAPI.showNotification({
                message: '🎤 正在同步录制语音...',
                type: 'is-info'
            });

            // 启动录音逻辑
            startAudioRecording(this).catch(console.error);

            // 绑定结束事件用于自动停止和捕获
            if (!this._sniffer_event_inited) {
                this._sniffer_event_inited = true;
                this.addEventListener('pause', () => {
                    console.log('⏸️ [Sniffer] 音频暂停，同步录制结束');
                    stopAudioRecording();
                });
                this.addEventListener('stop', () => {
                    console.log('⏹️ [Sniffer] 音频停止');
                    stopAudioRecording();
                });
            }
        } else {
            if (isVoiceMessage) {
                 console.log('🎵 [Sniffer] HTMLMediaElement.play() 捕获:', this.src);
                 window._wp_playing_audio = this;
            }
        }

        return originalPlay.apply(this, arguments);
    };

    // 拦截 HTMLMediaElement.pause - 录制期间禁止暂停语音
    const originalPause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.pause = function() {
        const isVoiceMessage = this.src && this.src.startsWith('blob:');
        if (isVoiceMessage && this === window._wp_playing_audio && 
            typeof currentRecorder !== 'undefined' && currentRecorder && currentRecorder.state === 'recording') {
            console.log('🚫 [Sniffer] 拦截暂停：录制进行中，请等待播放完成');
            window.electronAPI.showNotification({
                message: '语音录制中，请等待播放完成后自动翻译',
                type: 'is-warning'
            });
            return;
        }
        return originalPause.apply(this, arguments);
    };

    // 拦截 window.Audio 构造函数
    const originalAudio = window.Audio;
    window.Audio = function() {
        const audio = new originalAudio(...arguments);
        console.log('🎵 [Sniffer] new Audio() 捕获:', audio);
        audio.addEventListener('play', () => { 
            window._wp_playing_audio = audio; 
        });
        return audio;
    };

    // 拦截 document.createElement('audio')
    const originalCreateElement = document.createElement;
    document.createElement = function(tagName) {
        const element = originalCreateElement.apply(this, arguments);
        if (tagName.toLowerCase() === 'audio') {
            console.log('🎵 [Sniffer] createElement("audio") 捕获:', element);
            element.addEventListener('play', () => {
                window._wp_playing_audio = element;
            });
        }
        return element;
    };
})();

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

// ==================== 媒体拦截器适配 (ActiveMatcher) ====================
window.ActiveMatcher = {
    ...MediaInterceptor,
    currentTargetId: null,
    pauseCurrentAudio: (msgId) => {
        console.log('🔇 [ActiveMatcher] 尝试静音/暂停音频:', msgId);
        const voiceContainer = document.querySelector(`[data-id="${msgId}"]`);
        if (voiceContainer) {
            const audio = voiceContainer.querySelector('audio');
            if (audio) {
                try { audio.pause(); } catch(e) {}
                try { audio.currentTime = 0; } catch(e) {}
            }
        }
    },
    sendToBackend: async (msgId, pcmBase64) => {
        console.log('📤 [ActiveMatcher] 正在响应语音翻译结果:', msgId);
        const voiceContainer = document.querySelector(`[data-id="${msgId}"]`);
        if (!voiceContainer) return;

        // 预防重复处理：如果该 ID 已经在处理中，跳过
        const currentState = recordingStateMap.get(msgId);
        if (currentState === 'processing' || currentState === 'done' && audioCacheMap.has(msgId)) {
            console.log('⏹️ [ActiveMatcher] 该消息已在处理或已完成，忽略重复信号:', msgId);
            return;
        }

        try {
            recordingStateMap.set(msgId, 'processing');

            // 直接保存 PCM 数据
            const res = await window.electronAPI.saveCapturedAudio({ 
                audioData: pcmBase64, 
                format: 'pcm' 
            });

            if (res && res.success) {
                // 更新音频缓存
                audioCacheMap.set(msgId, {
                    path: res.path,
                    time: Date.now()
                });
                recordingStateMap.set(msgId, 'done');
                console.log('✅ [ActiveMatcher] 拦截音频已转码并保存:', res.path);
                
                // 存入持久化缓存
                await saveVoiceCache(msgId, { path: res.path });

                // 触发翻译
                translateVoiceMessage(voiceContainer).catch(err => {
                    console.error('❌ [ActiveMatcher] 自动翻译启动失败:', err);
                });
            } else {
                recordingStateMap.delete(msgId);
                displayVoiceTranslationError(voiceContainer, '音频数据保存失败');
            }
        } catch (e) {
            recordingStateMap.delete(msgId);
            console.error('❌ [ActiveMatcher] 处理拦截数据异常:', e);
            displayVoiceTranslationError(voiceContainer, '处理音频数据出错');
        }
    }
};

window.Translator = {
    renderVoiceTag: (msgWrapper, text) => {
        console.warn('🏷️ [Translator] 渲染语音状态标签:', text);
        if (typeof displayVoiceTranslationError === 'function') {
            displayVoiceTranslationError(msgWrapper, text);
        }
    }
};

// 初始化媒体拦截器
try {
    MediaInterceptor.init();
    console.log('✅ [MediaInterceptor] 初始化成功');
} catch (e) {
    console.error('❌ [MediaInterceptor] 初始化失败:', e);
}
// ==========================================================

/**
 * 【性能优化】安全定时器 - 同一个 key 只允许运行一个实例
 * 防止用户反复登出/登入导致 setInterval 指数级叠加
 */
function setSafeInterval(key, fn, ms) {
    const state = window._chat365_state;
    if (!state._timers) state._timers = {};
    if (state._timers[key]) return state._timers[key]; // 已有实例，跳过
    const id = setInterval(fn, ms);
    state._timers[key] = id;
    return id;
}

function clearSafeInterval(key) {
    const state = window._chat365_state;
    if (state && state._timers && state._timers[key]) {
        clearInterval(state._timers[key]);
        delete state._timers[key];
    }
}

const SESSION_INDEPENDENT_AI_DB_NAME = 'WhatsAppSssionIndependentAIConfigCacheDB';
const SESSION_INDEPENDENT_AI_STORE_NAME = 'sessionConfig';
const DEFAULT_LOCAL_AI_CONFIG = {
    enabled: false,
    tone: '',
    theme: '',
    role: '',
    toneName: '',
    themeName: '',
    roleName: ''
};
let sessionIndependentAiConfigDBInstance = null;

/**
 * [持久化迁移] 检查并执行从 IndexedDB 到 SQLite 的迁移
 */
async function migrateWhatsAppDatabases() {
    console.log('🚀 [Chat365] 检查存储迁移状态...');

    // --- Legacy IndexedDB Openers (仅供迁移使用) ---
    const openLegacyAIConfigDB = () => new Promise((resolve, reject) => {
        const req = indexedDB.open('WhatsAppSssionIndependentAIConfigCacheDB', 1);
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = (e) => reject(e);
    });
    const openLegacySentMessagesDB = () => new Promise((resolve, reject) => {
        const req = indexedDB.open('WhatsAppSentMessagesDB', 1);
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = (e) => reject(e);
    });
    const openLegacyTranslationDB = () => new Promise((resolve, reject) => {
        const req = indexedDB.open('WhatsAppTranslationCacheDB', 1);
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = (e) => reject(e);
    });
    const openLegacyVoiceDB = () => new Promise((resolve, reject) => {
        const req = indexedDB.open('WhatsAppVoiceCacheDB', 1);
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = (e) => reject(e);
    });
    const openLegacyPersonaDB = () => new Promise((resolve, reject) => {
        const req = indexedDB.open('WhatsAppUserPersonaCacheDB', 1);
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = (e) => reject(e);
    });

    try {
        const migrationStatus = await window.electronAPI.dbGet('storage_migration_status', { dbName: 'WhatsApp_Main' });
        if (migrationStatus && migrationStatus.status === 'completed') {
            console.log('✅ [Chat365] 存储已迁移，跳过。');
            return;
        }

        console.log('📦 [Migration] 开始迁移数据到本地 SQLite...');
        
        // 1. 迁移 AI 配置
        try {
            const db = await openLegacyAIConfigDB();
            const records = await new Promise(resolve => {
                const tx = db.transaction(['sessionConfig'], 'readonly');
                const store = tx.objectStore('sessionConfig');
                const req = store.getAll();
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = () => resolve([]);
            });
            if (records.length > 0) {
                await window.electronAPI.dbBulkPut('whatsapp_session_ai_config', records);
                console.log(`✅ [Migration] AI 配置迁移完成: ${records.length} 条`);
            }
        } catch (e) { console.warn('AI 配置迁移失败:', e); }

        // 2. 迁移发送消息记录
        try {
            const db = await openLegacySentMessagesDB();
            const records = await new Promise(resolve => {
                const tx = db.transaction(['sentMessages'], 'readonly');
                const req = tx.objectStore('sentMessages').getAll();
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = () => resolve([]);
            });
            if (records.length > 0) {
                await window.electronAPI.dbBulkPut('whatsapp_sent_messages', records);
                console.log(`✅ [Migration] 发送消息记录迁移完成: ${records.length} 条`);
            }
        } catch (e) { console.warn('发送消息记录迁移失败:', e); }

        // 3. 迁移翻译缓存
        try {
            const db = await openLegacyTranslationDB();
            const records = await new Promise(resolve => {
                const tx = db.transaction(['translationCache'], 'readonly');
                const req = tx.objectStore('translationCache').getAll();
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = () => resolve([]);
            });
            if (records.length > 0) {
                await window.electronAPI.dbBulkPut('whatsapp_translation_cache', records);
                console.log(`✅ [Migration] 翻译缓存迁移完成: ${records.length} 条`);
            }
        } catch (e) { console.warn('翻译缓存迁移失败:', e); }

        // 4. 迁移语音缓存
        try {
            const db = await openLegacyVoiceDB();
            const records = await new Promise(resolve => {
                const tx = db.transaction(['voiceCache'], 'readonly');
                const req = tx.objectStore('voiceCache').getAll();
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = () => resolve([]);
            });
            if (records.length > 0) {
                await window.electronAPI.dbBulkPut('whatsapp_voice_cache', records);
                console.log(`✅ [Migration] 语音缓存迁移完成: ${records.length} 条`);
            }
        } catch (e) { console.warn('语音缓存迁移失败:', e); }

        // 5. 迁移用户画像
        try {
            const db = await openLegacyPersonaDB();
            const records = await new Promise(resolve => {
                const tx = db.transaction(['nicknames'], 'readonly');
                const req = tx.objectStore('nicknames').getAll();
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = () => resolve([]);
            });
            if (records.length > 0) {
                await window.electronAPI.dbBulkPut('whatsapp_user_persona', records);
                console.log(`✅ [Migration] 用户画像迁移完成: ${records.length} 条`);
            }
        } catch (e) { console.warn('用户画像迁移失败:', e); }

        // 标记完成
        await window.electronAPI.dbPut('storage_migration_status', {
            dbName: 'WhatsApp_Main',
            status: 'completed',
            migratedAt: Date.now()
        });
        console.log('🎉 [Migration] 所有数据迁移任务完成！');

    } catch (err) {
        console.error('❌ [Migration] 数据迁移过程中发生严重错误:', err);
    }
}

// 立即尝试执行迁移
migrateWhatsAppDatabases();

async function getSessionIndependentAiConfig(chatId) {
    if (!chatId) return null;
    try {
        const record = await window.electronAPI.dbGet('whatsapp_session_ai_config', { chatId });
        return record && record.config ? record.config : null;
    } catch (e) {
        console.warn('[AI Config Cache] read SQLite failed:', e);
        return null;
    }
}

async function saveSessionIndependentAiConfig(chatId, config) {
    if (!chatId || !config || typeof config !== 'object') return;
    try {
        await window.electronAPI.dbPut('whatsapp_session_ai_config', {
            chatId,
            config: {
                ...DEFAULT_LOCAL_AI_CONFIG,
                ...config
            },
            updatedAt: Date.now()
        });
    } catch (e) {
        console.warn('[AI Config Cache] write SQLite failed:', e);
    }
}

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

/**
 * 格式化会话 ID
 * 规则：
 * - 独立配置：whatsapp:{当前登录手机号}:{联系人手机号}
 * - 全局配置：''
 */
function formatSessionId(chatId) {
    if (!chatId || chatId === 'default' || chatId === '') return '';
    
    const myPhone = (getMyPhone() || '').replace(/\D/g, '');
    const contactPhone = chatId.replace(/\D/g, '');
    
    if (!myPhone || !contactPhone) {
        // 如果无法获取手机号，退而求其次使用原始 ID，但加上前缀
        return `whatsapp:unknown:${contactPhone || 'unknown'}`;
    }
    
    return `whatsapp:${myPhone}:${contactPhone}`;
}

let languages = []
let globalConfig = null;
let globalAiConfig = null;
let globalAiTranslateConfig =null;
let aiTranslateConfig = null;
let lastPreviewedTranslation = '';
let lastPreviewedSource = '';
let currentPreviewText = ''; // 当前预览显示的文本，用于幂等检查防止死循环
let lastPreviewIsLoading = false; // 上一次预览是否处于加载状态
let lastGeneratedTranslationText = ''; // 记录最近一次程序生成的译文，供发送前拦截识别
let previewNode = null;
let pdrPanelNode = null;
let currentPdrOriginalText = '';
let currentPdrAiSuggestion = '';
let currentPdrTab = 'polish'; // polish | draft | rewrite
let isPdrTranslationEnabled = false;
let lastPolishedText = ''; // 记录最后一次润色后的文本，避免重复弹出面板
const AI_TOOLBAR_COLLAPSE_STORAGE_KEY = 'chat365_whatsapp_ai_toolbar_collapsed';

// 钱包地址正则 (ETH/BNB/TRON等)
const walletAddressRegex = /\b0x[a-fA-F0-9]{40}\b/g;
const tronAddressRegex = /\bT[a-zA-Z0-9]{33}\b/g;

// 图片翻译语言选择
let fromImageLang = 'en';
let targetImageLang = 'zh';

// ==================== 自动化语音捕获系统 ====================
// 缓存：voiceContainer (Canonical) -> { path, time }
const audioCacheMap = new Map(); // 使用 Map 支持字符串(ID)或元素键

// 获取规范的消息容器 (用于作为统一的缓存 Key)
function getCanonicalVoiceContainer(element) {
    
    if (!element) return null;
    
    if (element._wp_canonical_key) {
        return element._wp_canonical_key;
    }

    if (typeof element.closest !== 'function') return element;

    // 1. 优先寻找带有 data-id 的消息根容器 (最稳定)
    const messageNode = element.closest('[data-id]');
    if (messageNode) {
        const id = messageNode.getAttribute('data-id');
        if (id) {
            return id; 
        }
    }
    
    // 2. 其次寻找语音特定的按钮容器或气泡
    const container = element.closest('.message-in') || 
                      element.closest('.message-out') || 
                      element.closest('div[role="button"]')?.parentElement ||
                      element.closest('.x1n2onr6') || 
                      element.closest('div[role="row"]');
    
    // 3. 兜底尝试从 container 获取 data-id
    const containerId = container?.getAttribute?.('data-id');
    if (containerId) {
        console.log('🎯 [ID] 从容器属性中提取 ID:', containerId);
        return containerId;
    }

    // 如果最终没找到字符串 ID，记录警告并返回元素（这会导致存入数据库失败）
    console.warn('🎯 [ID] 警告：无法为元素提取稳定的字符串 ID', element);
    return container || element;
}

// 录音全局状态
let audioSourceMap = new WeakMap(); // audioElement -> { audioContext, source, destination }
let currentRecorder = null;
let audioChunks = [];
let recordedAudioBlob = null;
let currentAudioElement = null; // 当前正在录制的音频元素
let recordingStateMap = new Map(); // 追踪录制状态，防止并发冲突: key -> 'recording' | 'processing' | 'done'
let voiceRecordingData= null
// ArrayBuffer 转 Base64 辅助函数
function bufferToBase64(buffer) {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return window.btoa(binary);
}

// 生成 UUID
function generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        let r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

// ==================== 语音缓存 (已迁移至 SQLite) ====================

// 保存语音到缓存
async function saveVoiceCache(msgId, data) {
    console.log('📦 [SQLite] saveVoiceCache. msgId:', msgId);
    if (typeof msgId !== 'string') return;
    
    try {
        const existing = await getVoiceCache(msgId);
        const record = {
            msgId: msgId,
            uuid: existing?.uuid || generateUUID(),
            path: data.path || existing?.path,
            sourceText: data.sourceText || existing?.sourceText,
            translationText: data.translationText || existing?.translationText,
            timestamp: Date.now()
        };
        
        await window.electronAPI.dbPut('whatsapp_voice_cache', record);
        console.log('✅ [SQLite] 语音缓存保存成功! Key:', msgId);
        return record;
    } catch (error) {
        console.error('❌ [SQLite] 保存语音缓存异常:', error);
    }
}

// 获取语音缓存
async function getVoiceCache(msgId) {
    if (typeof msgId !== 'string') return null;
    try {
        return await window.electronAPI.dbGet('whatsapp_voice_cache', { msgId });
    } catch (e) {
        return null;
    }
}

// 自动捕获核心逻辑
async function autoCaptureVoice(audioElement) {
    try {
        const src = audioElement.src;
        console.log('🎙️ [Auto-Capture] 开始处理音频:', src);
        
        const containerKey = getCanonicalVoiceContainer(audioElement);
        if (!containerKey) {
            console.warn('⚠️ [Capture] 无法找到关联的消息容器');
            return;
        }

        recordingStateMap.set(containerKey, 'processing');

        // 1. 获取 Buffer
        const response = await fetch(src);
        const arrayBuffer = await response.arrayBuffer();
        
        const audioContext = new (window.AudioContext || window.webkitAudioContext)();
        const audioBuffer = await new Promise((resolve, reject) => {
            audioContext.decodeAudioData(arrayBuffer, resolve, reject);
        });

        // 2. 重采样 & 转换 PCM
        const targetRate = 16000;
        const resampledBuffer = await resampleAudioBuffer(audioBuffer, targetRate);
        const pcmBuffer = audioBufferToRawBuffer(resampledBuffer);
        
        // 3. 保存到本地
        const base64 = bufferToBase64(pcmBuffer);
        const res = await window.electronAPI.saveCapturedAudio({ 
            audioData: base64, 
            format: 'pcm' 
        });

        if (res && res.success) {
            // 存入缓存
            audioCacheMap.set(containerKey, {
                path: res.path,
                time: Date.now()
            });
            recordingStateMap.set(containerKey, 'done');
            console.log('✅ [Capture] 音频已自动保存至本地:', res.path, 'Key:', containerKey);
            
            // 存入持久化缓存
            await saveVoiceCache(containerKey, { path: res.path });
        } else {
            recordingStateMap.delete(containerKey);
        }
    } catch (e) {
        console.error('❌ [Auto-Capture] 捕获失败:', e);
        // 清理状态
        const key = getCanonicalVoiceContainer(audioElement);
        if (key) recordingStateMap.delete(key);
    }
}
// ==================== AI 润色缓存 IndexedDB ====================

let polishCacheDBInstance = null;
function openPolishCacheDB() {
    if (polishCacheDBInstance) return Promise.resolve(polishCacheDBInstance);
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('WhatsAppPolishCacheDB', 1);
        request.onupgradeneeded = function(event) {
            const db = event.target.result;
            if (!db.objectStoreNames.contains('polishCache')) {
                // 使用 (originalText + type) 的组合作为可能的主键，或者直接自增 ID
                const store = db.createObjectStore('polishCache', { keyPath: 'id', autoIncrement: true });
                store.createIndex('originalText', 'originalText', { unique: false });
                store.createIndex('type', 'type', { unique: false });
                store.createIndex('compositeKey', ['originalText', 'type'], { unique: true });
            }
        };
        request.onsuccess = (event) => {
            polishCacheDBInstance = event.target.result;
            resolve(polishCacheDBInstance);
        };
        request.onerror = (event) => reject(event.target.error);
    });
}

async function getPolishCache(originalText, type) {
    if (!originalText) return null;
    try {
        const db = await openPolishCacheDB();
        const transaction = db.transaction(['polishCache'], 'readonly');
        const store = transaction.objectStore('polishCache');
        const index = store.index('compositeKey');
        return new Promise((resolve) => {
            const request = index.get([originalText, type]);
            request.onsuccess = (e) => resolve(e.target.result);
            request.onerror = () => resolve(null);
        });
    } catch (e) {
        return null;
    }
}

async function savePolishCache(originalText, type, suggestion) {
    if (!originalText || !suggestion) return;
    try {
        const db = await openPolishCacheDB();
        const transaction = db.transaction(['polishCache'], 'readwrite');
        const store = transaction.objectStore('polishCache');
        const record = {
            originalText,
            type,
            suggestion,
            timestamp: Date.now()
        };
        store.put(record);
    } catch (e) {
        console.error('❌ [Cache] 保存润色缓存失败:', e);
    }
}

// ==========================================================

// 更新预览UI
function updatePreviewUI(text, isLoading = false) {
    const footer = document.querySelector('footer');
    // 幂等性检查：如果内容没变、加载状态没变，且已经挂载到当前的 footer 上，则不重复渲染
    if (previewNode && 
        previewNode.style.display === 'flex' && 
        currentPreviewText === text && 
        lastPreviewIsLoading === isLoading && 
        previewNode.parentElement === footer) {
        return;
    }
    
    // 更新状态记录
    lastPreviewIsLoading = isLoading;
    
    if (!previewNode) {
        previewNode = document.createElement('div');
        previewNode.id = 'translationPreviewNode';
        
        // 添加增强的动画和样式
        const style = document.createElement('style');
        style.textContent = `
            @keyframes slideUpPreview {
                from { transform: translateY(100%); opacity: 0; }
                to { transform: translateY(0); opacity: 1; }
            }
            @keyframes previewSpinner {
                to { transform: rotate(360deg); }
            }
            .preview-show {
                animation: slideUpPreview 0.3s cubic-bezier(0.4, 0, 0.2, 1) forwards;
            }
            .preview-spinner {
                width: 14px;
                height: 14px;
                border: 2px solid rgba(46, 211, 106, 0.2);
                border-top-color: #2ed36a;
                border-radius: 50%;
                animation: previewSpinner 0.8s linear infinite;
                display: inline-block;
            }
            .preview-action-btn {
                cursor: pointer;
                padding: 4px;
                border-radius: 4px;
                transition: background 0.2s;
                color: #8696a0;
                display: flex;
                align-items: center;
                justify-content: center;
            }
            .preview-action-btn:hover {
                background: rgba(0, 0, 0, 0.05);
                color: #2ed36a;
            }
            .preview-action-btn:active {
                background: rgba(0, 0, 0, 0.1);
            }
        `;
        document.head.appendChild(style);

        previewNode.style.cssText = `
            position: absolute;
            bottom: 100%;
            left: 10px;
            right: 10px;
            background: rgba(255, 255, 255, 0.98);
            backdrop-filter: blur(15px);
            -webkit-backdrop-filter: blur(15px);
            color: #1c1e21;
            padding: 10px 16px;
            font-size: 14px;
            border: 1px solid rgba(0, 0, 0, 0.08);
            border-bottom: none;
            border-radius: 12px 12px 0 0;
            z-index: 999;
            box-shadow: 0 -4px 15px rgba(0,0,0,0.06);
            display: none;
            word-break: break-all;
            flex-direction: column;
            gap: 2px;
        `;
        if (footer) {
            footer.style.position = 'relative';
            footer.appendChild(previewNode);
        }
    }

    // 关键修正：确保 previewNode 始终在当前的 footer 中 (防止会话切换导致的 DOM 丢失)
    if (footer && previewNode && previewNode.parentElement !== footer) {
        footer.style.position = 'relative';
        footer.appendChild(previewNode);
    }

    if (isLoading || text) {
        currentPreviewText = text || '';
        
        let headerHtml = `
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px;">
                <div style="display: flex; align-items: center; gap: 8px;">
                    <span style="font-size: 12px; font-weight: 600; color: #2ed36a;">翻译预览</span>
                    <span style="font-size: 10px; color: #8696a0; margin-top: 4px;"> 双击译文区域即可进行修改，在消息输入框按 Enter 发送最终译文</span>
                    ${isLoading ? '<div class="preview-spinner"></div>' : ''}
                </div>
                ${!isLoading && text ? `
                    <div style="display: flex; gap: 4px;">
                        <div class="preview-action-btn" id="previewRestoreBtn" title="恢复文本">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path>
                                <path d="M3 3v5h5"></path>
                            </svg>
                        </div>
                        <div class="preview-action-btn" id="previewCopyBtn" title="复制文本">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                            </svg>
                        </div>
                        <div class="preview-action-btn" id="previewEditBtn" title="修改文本">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                            </svg>
                        </div>
                    </div>
                ` : ''}
            </div>
        `;

        let contentHtml = isLoading ? 
            `<div style="color: #8696a0; font-style: italic;">...</div>` :
            `<div id="previewTextContainer" style="color: #3b3c3e; line-height: 1.4; font-weight: 450; cursor: pointer; min-height: 20px;" title="双击进行修改">${text}</div>`;

        previewNode.innerHTML = headerHtml + contentHtml;
        previewNode.style.display = 'flex';
        
        if (!isLoading && text) {
            // 绑定事件
            const textContainer = previewNode.querySelector('#previewTextContainer');
            const restoreBtn = previewNode.querySelector('#previewRestoreBtn');
            const copyBtn = previewNode.querySelector('#previewCopyBtn');
            const editBtn = previewNode.querySelector('#previewEditBtn');

            const startEditing = () => {
                textContainer.contentEditable = 'true';
                textContainer.style.background = '#f0f2f5';
                textContainer.style.padding = '4px 8px';
                textContainer.style.borderRadius = '4px';
                textContainer.style.border ='1px solid #2ed36a'
                textContainer.style.outline = 'none';
                textContainer.focus();
                
                // 聚焦及全选
                const range = document.createRange();
                range.selectNodeContents(textContainer);
                const selection = window.getSelection();
                selection.removeAllRanges();
                selection.addRange(range);

                textContainer.onblur = () => {
                    textContainer.contentEditable = 'false';
                    textContainer.style.background = 'transparent';
                    textContainer.style.padding = '0';
                    currentPreviewText = textContainer.innerText;
                };

                textContainer.onkeydown = (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        textContainer.blur();
                        // 结束编辑，但不立即发送，让用户在主输入框回车确认
                    }
                };
            };

            textContainer.ondblclick = startEditing;
            editBtn.onclick = startEditing;

            restoreBtn.onclick = () => {
                textContainer.innerText = lastPreviewedTranslation;
                currentPreviewText = lastPreviewedTranslation;
                window.electronAPI.showNotification({ message: '已恢复初始译文', type: 'is-info' });
            };

            copyBtn.onclick = () => {
                navigator.clipboard.writeText(currentPreviewText).then(() => {
                    window.electronAPI.showNotification({ message: '已复制到剪贴板', type: 'is-success' });
                });
            };
        }

        previewNode.classList.remove('preview-show');
        void previewNode.offsetWidth;
        previewNode.classList.add('preview-show');
    } else {
        previewNode.style.display = 'none';
        previewNode.classList.remove('preview-show');
    }
}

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
        const res = await window.electronAPI.ipcRenderer.invoke('controller.setting.getTranslationConfig', {
            platformId: 'whatsapp',
            accountId: accountId,
            sessionId: sessionId
        });
        console.log('🔍 [Chat365] syncGlobalConfig() 响应结果:', res);

        
        if (res && res.status && res.data) {
            console.log('🔄 [Chat365] 获取到最新翻译配置:', res.data);
            
            const configData = res.data;
            const oldInterval = globalConfig?.refreshInterval;
            const oldAuto = globalConfig?.autoRefresh;

            // 1. 映射到 globalConfig
            globalConfig = {
                // 发送自动翻译
                sendAutoTranslate: configData.send?.text?.isAuto || false,
                // 发送原文后显示译文 (从 manualOptions 读取)
                sendAutoNotTranslate: configData.send?.text?.manualOptions?.showTranslationBelow || false,
                
                // 根据模式判断预览开关
                translatePreview: configData.send?.text?.isAuto 
                    ? configData.send?.text?.autoOptions?.showPreview 
                    : configData.send?.text?.manualOptions?.showTranslationBelow,
                
                blockChineseMessage: configData.send?.text?.manualOptions?.blockZhMessage || false,
                blockChineseTranslation: configData.send?.text?.autoOptions?.blockContainsZh || false,
                
                sendAutoSourceLang: configData.send?.text?.autoOptions?.sourceLang || 'zh',
                sendAutoTargetLang: configData.send?.text?.autoOptions?.targetLang || 'en',
                sendTargetLang: configData.send?.text?.autoOptions?.targetLang || 'en',
                
                sendAutoNotSourceLang: configData.send?.text?.manualOptions?.sourceLang || 'zh',
                sendAutoNotTargetLang: configData.send?.text?.manualOptions?.targetLang || 'en',
                
                // 接收文本翻译
                receiveAutoTranslate: configData.receive?.text?.isAuto || false,
                receiveTargetLang: configData.receive?.text?.autoOptions?.targetLang || 'zh',
                
                // 语音翻译
                sendVoiceSourceLang: configData.send?.voice?.sourceLang || 'zh',
                sendVoiceTargetLang: configData.send?.voice?.targetLang || 'en',
                receiveVoiceSourceLang: configData.receive?.voice?.sourceLang || 'en',
                receiveVoiceTargetLang: configData.receive?.voice?.targetLang || 'zh',

                // 其他设置
                refreshInterval: configData.chat?.refreshInterval || 1,
                autoRefresh: configData.chat?.autoRefresh || false
            };

            // 2. 映射到 globalAiConfig
            globalAiConfig = {
                aiReplyToggle: configData.send?.text?.isAuto&&configData.send?.text?.autoOptions?.channel==='ai'&&configData.send?.text?.aiConfig?.polish?.isEnabled,
                historyCount: configData.send?.text?.aiConfig?.historyContext?.count || 0,
                tone: configData.send?.text?.aiConfig?.polish?.style?.tone || 'default',
                theme: configData.send?.text?.aiConfig?.polish?.style?.theme || 'default',
                role: configData.send?.text?.aiConfig?.polish?.style?.role || 'default',
                model: configData.send?.text?.aiConfig?.model || 'Gemini'
            };
               
            // 3. 映射到 globalAiTranslateConfig
            globalAiTranslateConfig = {
                // 保存频道字符串，便于区分 ai, google, baidu 等
                // 根据 isAuto 状态选择正确的渠道
                aiTranslationToggle: (configData.send?.text?.isAuto ? configData.send?.text?.autoOptions?.channel : configData.send?.text?.manualOptions?.channel) || 'google',
                aiTranslationPreview: configData.send?.text?.autoOptions?.showPreview || false,
                imageScreenshotToggle: configData.chat?.imageScreenshotToggle || false
            };
            console.log('whatsAPP翻译配置', globalConfig,  globalAiConfig, globalAiTranslateConfig );
            console.log('🔄 翻译配置已从 session.db (translation_configs) 同步成功');
            // console.log(' -> globalConfig:', globalConfig);
            // console.log(' -> globalAiConfig:', globalAiConfig);
            // console.log(' -> globalAiTranslateConfig:', globalAiTranslateConfig);

            if (window._chat365_state) {
                 window._chat365_state.imageScreenshotToggle = !!globalAiTranslateConfig.imageScreenshotToggle;
            }

            if (oldInterval !== globalConfig.refreshInterval || oldAuto !== globalConfig.autoRefresh) {
                console.log('🔄 检测到同步配置变更，重新初始化定时器...');
                if (typeof initFansSyncTimer === 'function') initFansSyncTimer();
            }

            // 核心同步逻辑：将来自 session.db 的独立配置状态同步到 AI 工具栏的本地缓存中
            if (window._chat365_state && window._chat365_state._local_ai_configs) {
                const isIndependent = !!res.data._isIndependent;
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
        if (typeof injectAiToolbar === 'function') {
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

function notify() {
    const unreadCount = getUnreadCount();
    window.electronAPI.newMsgNotify({platform:'WhatsApp', unreadCount: unreadCount})
}

console.log('🔍 [Chat365] 准备执行脚本末尾初始化...');
monitorMainNode()
initTenantConfig()
console.log('🔍 [Chat365] 准备执行 syncGlobalConfig()...');
syncGlobalConfig() // 立即执行一次，确保开关状态和 AI 配置已同步
console.log('🔍 [Chat365] 脚本末尾初始化执行完毕');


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

// 标志位：当程序内部调用 sendMsg() 时，跳过发送按钮的翻译拦截
let _isSendingProgrammatically = false;

function sendMsg(retryCount = 0) {
    let sendButton = document.querySelector('footer span[data-icon="wds-ic-send-filled"]')?.parentNode;
    if (sendButton) {
        _isSendingProgrammatically = true;
        sendButton.click();
        _isSendingProgrammatically = false;
        console.log('消息已发送');
    } else {
        if (retryCount < 10) {
            console.log(`发送按钮目前尚不存在，延迟 100ms 重试 (${retryCount + 1}/10)...`);
            setTimeout(() => sendMsg(retryCount + 1), 100);
        } else {
            console.log('❌ 发送按钮最终未找到！放弃点击发送。');
        }
    }
}

// 标志位：防止重复触发预览确认
let _isConfirmingPreview = false;

// 确认并发送预览的最终内容
async function confirmPreviewAndSend() {
    if (_isConfirmingPreview || !lastPreviewedSource || !currentPreviewText) {
        console.log('🚫 [Confirm] 确认跳过:', { 
            isConfirming: _isConfirmingPreview, 
            hasSource: !!lastPreviewedSource, 
            hasCurrent: !!currentPreviewText 
        });
        return;
    }

    _isConfirmingPreview = true;
    const finalTranslated = currentPreviewText;
    const original = lastPreviewedSource;

    // --- 新增：中文消息拦截逻辑 ---
    if (shouldBlockChinese(original)) {
        console.warn('🚫 [Confirm] 原消息包含中文，拦截发送');
        window.electronAPI.showNotification({
            message: '开启了禁用中文消息，无法发送',
            type: 'is-danger'
        });
        _isConfirmingPreview = false;
        return;
    }

    // --- 新增：翻译结果中文拦截逻辑 ---
    if (shouldBlockChinese(finalTranslated, true)) {
        console.warn('🚫 [Confirm] 译文包含中文，拦截发送');
        window.electronAPI.showNotification({
            message: '翻译后消息包含中文无法发送',
            type: 'is-danger'
        });
        _isConfirmingPreview = false;
        return;
    }

    console.log('🚀 [Confirm] 开始发送最终内容:', finalTranslated.substring(0, 30));

    try {
        // 1. 立即清除预览 UI
        updatePreviewUI(null);
         if((globalConfig?.sendAutoTranslate && globalConfig?.translatePreview) || (globalAiTranslateConfig?.aiTranslationToggle=='ai' && globalAiTranslateConfig?.aiTranslationPreview)) { 
            const editableDiv = document.querySelector('footer div[aria-owns="emoji-suggestion"][contenteditable="true"]');
            if (editableDiv) {
                 // 彻底无感隐藏：避免全选、删除和插入时文字闪烁
                 const originalOpacity = editableDiv.style.opacity || '1';
                 editableDiv.style.opacity = '0';
                 editableDiv.style.caretColor = 'transparent';

                 editableDiv.focus();
                 setTimeout(()=> { 
                    document.execCommand('selectAll', false, null);
                    setTimeout(()=> {
                        document.execCommand('delete', false, null);
                          setTimeout(()=> {
                          document.execCommand('insertText', false, finalTranslated);
                      }, 50)
                    }, 100)
                 }, 150)
                console.log('wwwwwwwww 无感注入', finalTranslated);   
                  setTimeout(() => {
                    sendMsg();
                    console.log('📤 [Confirm] 最终内容已发送');
                    
                    // 恢复可见性 (如果用户没有删除，则恢复；保险起见)
                    setTimeout(() => {
                        if (editableDiv) {
                            editableDiv.style.opacity = '';
                            editableDiv.style.caretColor = '';
                        }
                    }, 50);

                    // 3. 延迟添加原文对照显示（等待 DOM 渲染出新消息）
                    setTimeout(() => {
                        addOriginalTextToSentMessage(original, finalTranslated);
                    }, 150);

                    // 4. 彻底重置状态，并再次强制隐藏UI
                    lastPreviewedTranslation = '';
                    lastPreviewedSource = '';
                    currentPreviewText = '';
                    updatePreviewUI(null);
                    
                    // 为防止异步事件导致重新弹出，延迟再清一次
                    setTimeout(() => {
                        lastPreviewedTranslation = '';
                        lastPreviewedSource = '';
                        currentPreviewText = '';
                        updatePreviewUI(null);
                    }, 600);
                }, 500);
            }
            return;
         }
        // 2. 模拟原生键盘输入最终译文
        const result = await window.electronAPI.simulateTyping({
            text: finalTranslated,
            clearFirst: true
        });
        
        if (result && result.success) {
            // 给 WhatsApp/Lexical 一点点处理 DOM 的时间
            setTimeout(() => {
                sendMsg();
                console.log('📤 [Confirm] 最终内容已发送');

                // 3. 延迟添加原文对照显示（等待 DOM 渲染出新消息）
                setTimeout(() => {
                    addOriginalTextToSentMessage(original, finalTranslated);
                }, 200);

                // 4. 重置状态
                lastPreviewedTranslation = '';
                lastPreviewedSource = '';
                currentPreviewText = '';
            }, 150);
        } else {
            console.error('❌ [Confirm] 模拟输入失败:', result?.error);
            window.electronAPI.showNotification({
                message: '发送失败，请手动尝试',
                type: 'is-danger'
            });
        }
    } catch (e) {
        console.error('❌ [Confirm] 异常:', e);
    } finally {
        // 稍微延迟重置锁，防止由于输入事件导致的竞态
        setTimeout(() => { _isConfirmingPreview = false; }, 500);
    }
}

function startMonitor() {
    console.log('✅ 进入 startMonitor 函数');

    // 获取可编辑的 div 消息输入框元素
    let editableDiv = document.querySelector('footer div[aria-owns="emoji-suggestion"][contenteditable="true"]');

    console.log('输入框元素:', editableDiv ? '找到' : '未找到');

    if (editableDiv) {
        console.log('✅ 找到输入框，添加事件监听');

        // 移除可能存在的旧监听器
        // 关键修复：移除监听器时必须与添加时的 useCapture 参数（true）一致
        editableDiv.removeEventListener('keydown', handleKeyDown, true);
        editableDiv.removeEventListener('input', handleInput, true);

        // 添加新的事件监听器
        editableDiv.addEventListener('keydown', handleKeyDown, true);
        editableDiv.addEventListener('input', handleInput, true);

        console.log('✅ 事件监听器已添加');
        
        // 关键增强：如果是会话切换触发的重新监控，检测是否有之前产生的未发送预览需要恢复
        if (lastPreviewedTranslation && lastPreviewedSource) {
            const currentContent = getInputContent();
            if (currentContent && currentContent.trim() === lastPreviewedSource.trim()) {
                // 如果预览已经存在且显示正确，则不再重复调用，防止闪烁
                if (previewNode && previewNode.style.display === 'flex' && currentPreviewText === lastPreviewedTranslation) {
                    return;
                }
                console.log('🔄 检测到内容匹配，尝试恢复翻译预览');
                // 使用异步微任务调用，确保不会与当前执行流程冲突
                setTimeout(() => updatePreviewUI(lastPreviewedTranslation), 100);
            }
        }

        // ====== 发送按钮点击拦截 ======
        // 使用捕获阶段监听 footer 内的点击，判断是否点击了发送按钮
        const footer = document.querySelector('footer');
        if (footer && !footer.__sendBtnIntercepted) {
            footer.__sendBtnIntercepted = true;
            footer.addEventListener('click', function handleSendButtonClick(e) {
                // 检查点击目标是否是发送按钮或其子元素
                const sendIcon = e.target.closest('span[data-icon="wds-ic-send-filled"]') ||
                                 e.target.querySelector('[data-icon="wds-ic-send-filled"]');
                if (!sendIcon) return; // 不是发送按钮，放行

                // 如果是程序内部调用 sendMsg()，直接放行，不拦截
                if (_isSendingProgrammatically) return;

                const inputText = getInputContent();
                if (!inputText || !inputText.trim()) return; // 空内容，放行

                // 核心修复：立即同步拦截，防止异步导致发送中文
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();

                // --- 1. 发送防抖 (Anti-Shake) ---
                const now = Date.now();
                if (window._chat365_state.lastSendTime && (now - window._chat365_state.lastSendTime < 1000)) {
                    console.log('⚡ [Anti-Shake] 点击太快,已拦截重复发送');
                    return;
                }
                window._chat365_state.lastSendTime = now;

                // --- 2. 异步处理流程 ---
                (async () => {
                    const isAutoTranslate = !!globalConfig?.sendAutoTranslate;
                    const isAiMode = globalAiConfig?.aiReplyToggle || (isAutoTranslate && globalAiTranslateConfig?.aiTranslationToggle === 'ai');
                    const isShowBelow = !!globalConfig?.sendAutoNotTranslate;

                    // 中文消息拦截 (shouldBlockChinese 内部已处理 isAuto 逻辑)
                    if (shouldBlockChinese(inputText)) return;

                    // 敏感词检测
                    const sensitiveCheck = await checkSensitiveContent(inputText);
                    if (sensitiveCheck.isSensitive) {
                        console.warn('🚫 检测到敏感内容，阻止发送');
                        window.electronAPI.showNotification({ message: `⚠️ ${sensitiveCheck.reason}`, type: 'is-danger' });
                        showSensitiveWarning(sensitiveCheck.reason);
                        return;
                    }

                    // 场景分发
                    if (isAiMode && inputText !== lastPolishedText) {
                         console.log('✨ AI 润色模式拦截 - 唤起 PDR 面板');
                         showPdrPanel(inputText);
                    } else if (isAutoTranslate) {
                        console.log('🖱️ 点击发送按钮 - 自动翻译模式');
                        if (document.getElementById('editDivLoadingNode')) return;

                        if (globalConfig?.translatePreview && lastPreviewedTranslation && inputText.trim() === lastPreviewedSource.trim()) {
                            confirmPreviewAndSend();
                        } else {
                            executeTranslationFlow(inputText);
                        }
                    } else if (isShowBelow) {
                        console.log('🖱️ 点击发送按钮 - 发送原文,下方显示译文');
                        sendMsg(); 
                        setTimeout(() => {
                            translateAndDisplayBelowSentMessage(inputText);
                        }, 500);
                    } else {
                        console.log('🖱️ 点击发送按钮 - 直接发送');
                        sendMsg();
                    }
                })();
            }, true); // 捕获阶段
            console.log('✅ 发送按钮点击拦截器已添加');
        }
    } else {
        console.error('❌ 未找到输入框元素，500ms后重试');
        setTimeout(startMonitor, 500);
    }
}

// 处理输入变化，清除预览状态
function handleInput(event) {
    if (lastPreviewedTranslation) {
        const inputText = getInputContent();
        // 预览模式下，输入框显示的是原文，所以这里应该检查原文是否变化
        if (inputText.trim() !== lastPreviewedSource.trim()) {
            console.log('📝 内容已更改，清除预览');
            updatePreviewUI(null);
            lastPreviewedTranslation = '';
            lastPreviewedSource = '';
            currentPreviewText = '';
        }
    }
}
// 检查文本是否包含中文
function containsChinese(text) {
    return /[\u4e00-\u9fa5]/.test(text || '');
}

function isKnownGeneratedTranslationText(text) {
    const normalizedText = normalizeText(text || '');
    if (!normalizedText) return false;

    const candidates = [
        currentPreviewText,
        lastPreviewedTranslation,
        lastGeneratedTranslationText
    ]
        .map(item => normalizeText(item || ''))
        .filter(Boolean);

    return candidates.includes(normalizedText);
}

function shouldBlockChinese(text, isTranslation = null) {
    const cleanText = (text || '').trim();
    if (!cleanText) return false;

    const hasChinese = containsChinese(cleanText);
    const isAuto = !!globalConfig?.sendAutoTranslate;
    const translationMode = typeof isTranslation === 'boolean'
        ? isTranslation
        : isKnownGeneratedTranslationText(cleanText);
    let shouldBlock = false;

    if (translationMode) {
        shouldBlock = !!globalConfig?.blockChineseTranslation && hasChinese;
    } else {
        // 场景2：检查原文 - 仅在自动翻译关闭且“禁止中文消息”开启时拦截
        shouldBlock = !isAuto && !!globalConfig?.blockChineseMessage && hasChinese;
    }

    if (shouldBlock) {
        console.warn(`🚫 [Block] 命中中文拦截: type=${translationMode ? '译文' : '原文'}, text="${cleanText}"`);
        window.electronAPI.showNotification({
            message: translationMode ? '翻译结果包含中文，已拦截发送' : '开启了禁用中文消息，无法发送',
            type: 'is-danger'
        });
    }
    
    return shouldBlock;
}

// 归一化文本，将所有空白字符（含换行、制表符、多个空格）统一处理为单个半角空格并修剪首尾
// 同时移除不可见字符和 WhatsApp 特有的控制字符（包括双向控制符如 LRM/RLM）
function normalizeText(text) {
    if (!text) return '';
    return text.toString()
        .normalize('NFC') // 统一 Unicode 编码形式
        .replace(/&quot;/g, '"')
        .replace(/&apos;|&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        // 移除零宽空格、双向控制字符（LRM \u200E, RLM \u200F 等）
        .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '') 
        .replace(/\u00A0/g, ' ') 
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * 核心渲染函数：在消息下方显示附加内容 (对照原文或补充译文)
 * [Layout Fix] 引入 ComputedStyle 深度解封，确保长消息 100% 可见，不被父容器截断
 * @param {HTMLElement} span - 消息文本 span
 * @param {string} text - 要显示的内容
 * @param {string} className - 节点类名 (translation-result 或 original-text-result)
 */
function checkAndResetReusedNode(span) {
    if (!span) return;

    // 提取纯净的消息文本（排除我们添加的翻译、原文、分割线等节点）
    // 同时也排除 WhatsApp 的时间戳等可能混入的 Span
    const getCleanMsgText = (node) => {
        const clone = node.cloneNode(true);
        // 排除我们注入的所有类以及换行、分割线 div
        const excludeSelectors = [
            '.translation-result', 
            '.original-text-result', 
            '.translate-icon-btn', 
            '.translation-loading', 
            '.voice-translate-btn',
            'br', 
            'hr',
            'div',
            '[class*="time"]', 
            '[class*="timestamp"]',
            '[data-testid="msg-meta"]'
        ];
        excludeSelectors.forEach(sel => {
            try {
                clone.querySelectorAll(sel).forEach(n => n.remove());
            } catch (e) {}
        });
        return normalizeText(clone.textContent);
    };


    const currentCleanText = getCleanMsgText(span);
    const lastCleanText = span.getAttribute('data-last-text');

    // 如果内容不一致，说明 DOM 节点被虚拟列表复用（或者内容发生了本质改变）
    if (lastCleanText !== null && lastCleanText !== currentCleanText) {
        // 清除旧的状态标记，让逻辑重新扫描
        const attrsToRemove = [
            'data-translate-status',
            'data-history-restored',
            'data-translation-icon-added',
            'data-translation-restored',
            'data-original-restored'
        ];
        attrsToRemove.forEach(attr => span.removeAttribute(attr));

        // 清除已注入的 UI 元素，恢复节点原始状态
        span.querySelectorAll('.translation-result, .original-text-result, .translate-icon-btn, .translation-loading').forEach(el => el.remove());
        span.querySelectorAll('br').forEach(br => br.remove());

        console.log('♻️ [Scroll] 节点内容变化(复用)，重置状态:', currentCleanText.substring(0, 30));
    }

    // 更新指纹
    span.setAttribute('data-last-text', currentCleanText);
}

function renderAdditionalTextBelow(span, text, className = 'original-text-result') {
    if (!span || !text) return;
    if (span.querySelector('.' + className)) return;

    // 严谨校验：如果目标节点本身就是元数据或时间戳，或者包含在这些容器中，则直接拒绝渲染
    // 同时也排除在引用（回复）消息块内的渲染，避免布局堆叠
    const isExcluded = span.closest(`
        [data-testid="msg-meta"], 
        .msg-meta, 
        [class*="time"], 
        [class*="timestamp"],
        [data-testid*="quoted"], 
        [class*="quoted"], 
        .quoted-mention, 
        [data-testid="msg-quoted"]
    `);

    
    if (isExcluded) {
        // console.log('🛡️ [Safety] 拒绝在排除区域渲染辅助内容');
        return;
    }

      
    // 创建底层展示节点
    const node = document.createElement('span');

    node.className = className;
    node.style.cssText = `
        display: block;
        font-size: 13px;
        color: #25D366;
        padding-top: 2px;
        margin-top: 5px;
        font-style: italic;
        white-space: pre-wrap;
        word-break: break-word;
    `;
    
    // 创建带文字的分割线 (chat365 居中)
    const separator = document.createElement('div');
    separator.style.cssText = `
        display: flex;
        align-items: center;
        color: rgba(0, 0, 0, 0.15);
        font-size: 11px;
        font-style: normal;
        margin: 8px 0 6px 0;
        user-select: none;
        opacity: 0.8;
    `;
    separator.innerHTML = `
        <div style="flex: 1; border-top: 2px dashed rgba(37, 211, 102, 0.25);"></div>
        <span style="margin: 0px; font-weight: 700; color: #25D366; letter-spacing: 1px; text-transform: lowercase;"></span>
        <div style="flex: 1; border-top: 2px dashed rgba(37, 211, 102, 0.25);"></div>
    `;
    node.appendChild(separator);

    // 消息文本部分
    const textNode = document.createElement('div');
    textNode.textContent = text;
    node.appendChild(textNode);

    // 确保图标在主体行末端 (而非在附加内容内部)
    const iconBtn = span.querySelector('.translate-icon-btn');
    if (iconBtn) {
        span.appendChild(iconBtn);
    }

    // 避免重复换行
    if (!span.querySelector('br:last-of-type') || span.lastElementChild.tagName !== 'BR') {
        span.appendChild(document.createElement('br'));
    }
    
    span.appendChild(node);
    
    // 标记状态防止重复处理
    if (className === 'original-text-result') {
        span.setAttribute('data-original-restored', 'true');
    }

    // 强力解封 CSS：递归检查父容器，清除所有 maxHeight/overflow 限制
    try {
        let el = span.parentElement;
        let depth = 0;
        while (el && depth < 12) { // 稍微增加深度以应对更深层的容器
            const cs = window.getComputedStyle(el);
            // 针对 flex 容器或有尺寸限制的容器进行处理
            if ((cs.maxHeight && cs.maxHeight !== 'none') || 
                (cs.height && cs.height !== 'auto' && parseInt(cs.height) < 100) || 
                cs.overflow === 'hidden' || 
                cs.display === 'flex') {
                el.style.maxHeight = 'none';
                el.style.height = 'auto';
                el.style.overflow = 'visible';
                if (cs.display === 'flex') {
                    el.style.flexDirection = 'column';
                }
            }
            if (el.classList.contains('message-out') || el.classList.contains('message-in')) break;
            el = el.parentElement;
            depth++;
        }
    } catch (e) {}
}

// 处理空格 换行 
function cleanParagraph(text) {
  let noLineBreaks = text.replace(/[\r\n]+/g, ' ');
  let singleSpaces = noLineBreaks.replace(/\s{2,}/g, ' ');
  return singleSpaces.trim();
}
// 分离事件处理函数，便于管理
function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.ctrlKey && !event.shiftKey) {
        console.log('🎹 [handleKeyDown] 检测到回车发送...', {
            hasGlobalConfig: !!globalConfig,
            isAuto: globalConfig?.sendAutoTranslate,
            isAi: globalAiConfig?.aiReplyToggle
        });
        // --- 1. 获取并校验基础内容 ---
        const inputText = getInputContent();
        
        // 纯表情判断：如果输入框里有 span (表情) 且文字内容为空，视为纯表情，直接放行
        const hasEmojiSpan = document.querySelector('footer div[contenteditable="true"]')?.querySelector('span');
        if (hasEmojiSpan && (!inputText || !inputText.trim())) {
            console.log('😀 纯表情发送，直接放行');
            window._chat365_state.lastSendTime = Date.now();
            return; 
        }

        if (!inputText || !inputText.trim()) return;

        // 核心修复：立即同步拦截，防止异步导致发送中文
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        // --- 2. 发送防抖与防重复提交锁 (Anti-Shake & Submit Lock) ---
        const now = Date.now();
        if (window._chat365_state.lastSendTime && (now - window._chat365_state.lastSendTime < 1000)) {
            console.log('⚡ [Anti-Shake] 回车太快,已拦截重复处理');
            return;
        }
        if (window._chat365_state.isSending) {
            console.log('⏳ [Submit Lock] 正在处理发送中，拦截重复回车');
            return;
        }
        
        window._chat365_state.lastSendTime = now;
        window._chat365_state.isSending = true;

        const unlockTimeout = setTimeout(() => {
            window._chat365_state.isSending = false;
        }, 15000); // 15秒兜底解锁

        const releaseLock = () => {
            window._chat365_state.isSending = false;
            clearTimeout(unlockTimeout);
        };

        // --- 3. 异步处理流程 ---
        (async () => {
            try {
                // 中文消息拦截 (应在任何模式处理前检查)
                if (shouldBlockChinese(inputText)) return releaseLock();

                // 敏感词检测
                const sensitiveCheck = await checkSensitiveContent(inputText);
                if (sensitiveCheck.isSensitive) {
                    console.warn('🚫 检测到敏感内容，阻止发送');
                    window.electronAPI.showNotification({ message: `⚠️ ${sensitiveCheck.reason}`, type: 'is-danger' });
                    showSensitiveWarning(sensitiveCheck.reason);
                    return releaseLock();
                }

                // 判断模式
                console.log('获取全局翻译设置',globalConfig, globalAiConfig, globalAiTranslateConfig);
                
                const isAutoTranslate = !!globalConfig?.sendAutoTranslate;
                const isAiMode = globalAiConfig?.aiReplyToggle || (isAutoTranslate && globalAiTranslateConfig?.aiTranslationToggle === 'ai');
                const isShowBelow = !!globalConfig?.sendAutoNotTranslate;
                if (isAiMode && inputText !== lastPolishedText) {
                    console.log('✨ AI 模式触发');
                    showPdrPanel(inputText);
                    releaseLock();
                } else if (isAutoTranslate) {
                    console.log('🔄 自动翻译模式');
                    if (globalConfig?.translatePreview && lastPreviewedTranslation && inputText.trim() === lastPreviewedSource.trim()) {
                        confirmPreviewAndSend();
                        releaseLock();
                    } else {
                        await executeTranslationFlow(inputText);
                        releaseLock();
                    }
                } else if (isShowBelow) {
                    console.log('📝 原文发送 + 异步译文');
                    sendMsg(); // 先发出原文
                    setTimeout(() => {
                        translateAndDisplayBelowSentMessage(inputText);
                    }, 500);
                    releaseLock(); // 原文已发出，可以解锁
                } else {
                    console.log('➡️ 直接发送');
                    sendMsg();
                    releaseLock();
                }
            } catch (error) {
                console.error('❌ 发送处理异常:', error);
                releaseLock();
            }
        })();
    }
}

// 获取输入框内容的函数
function getInputContent() {
    let editableDiv = document.querySelector('footer div[aria-owns="emoji-suggestion"][contenteditable="true"]');
    // 优先使用 innerText，因为它能更好地处理换行块 (<div>/p/<br>) 转换为文字
    return editableDiv ? (editableDiv.innerText || editableDiv.textContent) : '';
}

// 敏感词检测函数
async function checkSensitiveContent(text) {
    try {
        console.log('🔍 开始敏感词及特殊内容检测:', text);
        const tenantConfig  = await initTenantConfig()
        // 使用 electronAPI 调用后端接口
        const result = await window.electronAPI.checkSensitiveContent({ content: text,tenantConfig:tenantConfig } );
        console.log('后端验证结果:', result);
        
        if (result && result.success && result.data) {
            // 后端现在统一判断并在 data.isSensitive 中返回结果
            return result.data;
        }
        
        return {
            isSensitive: false,
            reason: '',
            details: {}
        };
        
    } catch (error) {
        console.error('❌ 敏感词检测失败:', error);
        // 检测失败时，为了不影响正常沟通，允许发送
        return {
            isSensitive: false,
            reason: '',
            details: {},
            error: error.message
        };
    }
}

// 执行翻译流程
async function executeTranslationFlow(inputText) {
    try {
        console.log('🔄 开始翻译流程，原文:', inputText);
        
        // --- 新增：中文消息拦截逻辑 ---
        if (shouldBlockChinese(inputText)) {
            console.warn('🚫 [Execute] 原消息包含中文，拦截发送');
            window.electronAPI.showNotification({
                message: '开启了禁用中文消息，无法发送',
                type: 'is-danger'
            });
            return;
        }

        // ===== 敏感词检测 =====
        const sensitiveCheck = await checkSensitiveContent(inputText);
        if (sensitiveCheck.isSensitive) {
            console.warn('🚫 检测到敏感内容，阻止发送');
            window.electronAPI.showNotification({
                message: `⚠️ ${sensitiveCheck.reason}`,
                type: 'is-danger'
            });
            showSensitiveWarning(sensitiveCheck.reason);
            return;
        }

        // --- 翻译预览加载状态 ---
        if (globalConfig?.translatePreview) {
            updatePreviewUI('', true); 
        }

        // 显示显示加载状态 (输入框级别的 loading)
        const loadingNode = generateLoadingNode();
        loadingNode.id = 'editDivLoadingNode';
        const targetParent = document.querySelector('footer div[contenteditable="true"]')?.parentNode?.parentNode;
        if (targetParent) {
            if (window.getComputedStyle(targetParent).position === 'static') {
                targetParent.style.position = 'relative';
            }
            operationNode('add', loadingNode, targetParent);
        }

        // 调用翻译API
        console.log('📝 调用翻译API...');
        const result = await translateTextAPI(inputText, getLocalLanguage(), getTargetLanguage());
        console.log('✅ 翻译结果:', result);

        let finalInput = inputText;

        if (result && result.success) {
            finalInput = result.data;
            lastGeneratedTranslationText = finalInput;

            // --- 新增：翻译结果中文拦截逻辑 ---
            if (shouldBlockChinese(finalInput, true)) {
                console.warn('🚫 [Execute] 译文包含中文，拦截发送');
                // 移除加载状态
                operationNode('remove', document.getElementById('editDivLoadingNode'));
                // 如果开启了预览且拦截，更新预览显示
                if (globalConfig?.translatePreview) {
                    updatePreviewUI(null);
                }
                return;
            }

            await saveTranslationCache(inputText, finalInput, getLocalLanguage(), getTargetLanguage());
        } else {
            console.warn('⚠️ 翻译失败:', result?.msg);
            window.electronAPI.showNotification({
                message: `翻译失败: ${result?.msg || '服务异常'}，将无法发送译文`,
                type: 'is-danger'
            });
            // 如果开启了预览且失败，关闭预览显示
            if (globalConfig?.translatePreview) {
                updatePreviewUI(null);
            }
             operationNode('remove', document.getElementById('editDivLoadingNode'));
            return
        }

        // 移除加载状态
        operationNode('remove', loadingNode);

        // --- 核心翻译预览逻辑 ---
        if (globalConfig?.translatePreview && result && result.success) {
            console.log('👀 开启了翻译预览，显示译文并保留原文');
            lastPreviewedTranslation = result.data;
            currentPreviewText = result.data;
            lastPreviewedSource = inputText;
            updatePreviewUI(result.data);
            return;
        }

        // 非预览模式或翻译失败，彻底无感隐藏：避免文字闪烁
        let editableDiv = document.querySelector('footer div[aria-owns="emoji-suggestion"][contenteditable="true"]');
        if (editableDiv) {
            const originalOpacity = editableDiv.style.opacity || '1';
            editableDiv.style.opacity = '0';
            editableDiv.style.caretColor = 'transparent';

            editableDiv.focus();
            setTimeout(()=> { 
                document.execCommand('selectAll', false, null);
                setTimeout(()=> {
                    document.execCommand('delete', false, null);
                    setTimeout(()=> {
                        document.execCommand('insertText', false, finalInput);
                        console.log('⌨️ [Execute] 无感注入最终译文');
                    }, 50)
                }, 100)
            }, 150)

            await new Promise(resolve => {
                setTimeout(() => {
                    sendMsg();
                    // 恢复可见性
                    setTimeout(() => {
                        editableDiv.style.opacity = originalOpacity;
                        editableDiv.style.caretColor = '';
                    }, 50);

                    if (result && result.success) {
                        setTimeout(() => {
                            addOriginalTextToSentMessage(inputText, finalInput);
                        }, 300);
                    }
                    resolve();
                }, 500);
            });
            return;
        }

        console.log('⌨️ 使用原生键盘模拟输入并发送...');
        const typResult = await window.electronAPI.simulateTyping({
            text: finalInput,
            clearFirst: true  
        });

        if (typResult && typResult.success) {
            await new Promise(resolve => {
                setTimeout(() => {
                    sendMsg();
                    if (result && result.success) {
                        setTimeout(() => {
                            addOriginalTextToSentMessage(inputText, finalInput);
                        }, 500);
                    }
                    resolve();
                }, 200);
            });
        }
    } catch (error) {
        console.error('❌ 翻译过程出错:', error);
        operationNode('remove', document.getElementById('editDivLoadingNode'));
        updatePreviewUI(null);
        sendMsg();
    }
}

// 将原文添加到已发送的消息上
async function addOriginalTextToSentMessage(originalText, translatedText, retryCount = 0) {
    const MAX_RETRIES = 5;
    try {
        // 第一步：预先存入 IndexedDB（仅在首次调用时执行）
        // 这样即使因网速稍慢或发送频繁导致 DOM 未及时更新，刷新页面后仍然能靠轮询恢复
        if (retryCount === 0) {
            const normalizedTranslated = normalizeText(translatedText);
            if (originalText.trim() !== translatedText.trim()) {
                await saveSentMessage(normalizedTranslated, originalText);
                console.log('💾 原文已预先保存到本地 (Key:', normalizedTranslated.substring(0, 20), '...):', originalText);
            } else {
                console.log('ℹ️ 原文与译文一致，跳过显示与保存原文');
                return;
            }
        }

        console.log(`🌐 [Attempt ${retryCount + 1}] 开始查找发出的消息:`, translatedText.substring(0, 30));

        // 查找发送的消息（message-out 是发送的消息）
        const sentMessages = Array.from(document.querySelectorAll('.message-out'));
        if (sentMessages.length === 0) {
            if (retryCount < MAX_RETRIES) {
                console.log('⏳ 未找到发送消息节点，500ms 后重试...');
                setTimeout(() => addOriginalTextToSentMessage(originalText, translatedText, retryCount + 1), 500);
            } else {
                console.log('❌ 达到最大重试次数，放弃在 DOM 中添加原文节点（但已存入缓存）。');
            }
            return;
        }
        
        // 倒序遍历最后几条发送的消息，防止由于快速发送导致目标消息不是数组最后一个
        const searchRange = Math.min(sentMessages.length, 5);
        let textSpan = null;
        let normTranslated = normalizeText(translatedText);
        let searchKey = normTranslated.substring(0, 30); // 截取前30个字符作为比较依据
        
        for (let i = 1; i <= searchRange; i++) {
            const msgNode = sentMessages[sentMessages.length - i];
            const span = msgNode.querySelector('span[dir="ltr"], span[dir="rtl"]');
            
            if (!span) continue;
            
            // 提取纯文本，排除时间戳等子节点以便精确匹配
            let clone = span.cloneNode(true);
            const timeNodes = clone.querySelectorAll('span, div[class*="time"], [class*="timestamp"]');
            timeNodes.forEach(node => node.remove());
            
            const rawText = clone.innerText || clone.textContent;
            const normContent = normalizeText(rawText);
            
            // 匹配条件：只要DOM消息内容包含译文前缀，或者整体译文包含DOM内容
            if (normContent.includes(searchKey) || normTranslated.includes(normContent)) {
                textSpan = span;
                break; // 找到离底部最近的匹配项，跳出循环
            }
        }
        
        if (!textSpan) {
            if (retryCount < MAX_RETRIES) {
                console.log('⚠️ 未找到内容匹配的发送消息元素，500ms 后重试...');
                setTimeout(() => addOriginalTextToSentMessage(originalText, translatedText, retryCount + 1), 500);
            } else {
                console.log('❌ 达到最大重试次数，放弃在 DOM 中添加原文节点（但已存入缓存）。');
            }
            return;
        }
        
        // 检查是否已经添加过原文避免重复渲染
        if (textSpan.querySelector('.original-text-result')) {
            console.log('⏳ 原文已在 DOM 中显示，跳过');
            return;
        }

        renderAdditionalTextBelow(textSpan, originalText, 'original-text-result');
        console.log('✅ 原文已成功显示在 DOM:', originalText);
        
    } catch (error) {
        console.error('❌ 添加原文失败:', error);
    }
}

/**
 * 翻译已发送的消息并在消息下方显示译文
 * 用于场景: sendAutoTranslate: false 且 sendAutoNotTranslate: true
 * @param {string} originalText - 原始消息文本
 */
/**
 * 翻译已发送的消息并在消息下方显示译文
 * 用于场景: sendAutoTranslate: false 且 sendAutoNotTranslate: true
 * @param {string} originalText - 原始消息文本
 * @param {number} retryCount - 当前重试次数
 */
async function translateAndDisplayBelowSentMessage(originalText, retryCount = 0) {
    let loadingNode = null;
    let textSpan = null;
    const MAX_RETRIES = 3;
    
    try {
        console.log(`🌐 [Attempt ${retryCount + 1}] 开始查找已发送的消息:`, originalText.substring(0, 30));
        
        // 1. 查找发送的消息 (message-out 是发送的消息)
        const sentMessages = Array.from(document.querySelectorAll('.message-out'));
        if (sentMessages.length === 0) {
            if (retryCount < MAX_RETRIES) {
                console.log('⏳ 未找到发送消息，可能是 DOM 尚未更新，500ms 后重试...');
                setTimeout(() => translateAndDisplayBelowSentMessage(originalText, retryCount + 1), 500);
            } else {
                console.log('❌ 达到最大重试次数，放弃查找');
            }
            return;
        }
        
        // 2. 倒序遍历最后几条消息寻找匹配项 (防止乱序或消息堆叠)
        const searchRange = Math.min(sentMessages.length, 5);
        let matchedMessage = null;
        let normOriginal = normalizeText(originalText);

        for (let i = 1; i <= searchRange; i++) {
            const msgNode = sentMessages[sentMessages.length - i];
            const span = msgNode.querySelector('span[dir="ltr"], span[dir="rtl"]');
            if (!span) continue;

            // 优先使用 innerText 获取带换行的文本
            const spanText = span.innerText || span.textContent;
            const normMsg = normalizeText(spanText);
            if (normMsg.includes(normOriginal) || normOriginal.includes(normMsg)) {
                // 确保该消息还没添加翻译
                if (!span.querySelector('.translation-result')) {
                    matchedMessage = msgNode;
                    textSpan = span;
                    break;
                }
            }
        }

        if (!matchedMessage) {
            if (retryCount < MAX_RETRIES) {
                console.log('⏳ 尚未在 DOM 中找到内容匹配的消息，500ms 后重试...');
                setTimeout(() => translateAndDisplayBelowSentMessage(originalText, retryCount + 1), 500);
            } else {
                console.log('⚠️ 最终未找到匹配的可翻译消息');
            }
            return;
        }
        
        // 3. 立即创建并显示翻译图标 (Before Translation)
        // 检查是否已经存在图标
        let iconContainer = textSpan.querySelector('.translate-icon-btn');
        let translationNode = textSpan.querySelector('.translation-result'); // 预先查找引用

        if (!iconContainer) {
            iconContainer = document.createElement('span');
            iconContainer.className = 'translate-icon-btn';
            iconContainer.style.cssText = `
                display: inline-flex;
                align-items: center;
                margin-left: 4px;
                vertical-align: middle;
                cursor: pointer;
                color: #25D366;
                position: relative;
                top: -1px;
                z-index: 10;
            `;
            iconContainer.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M5 8l6 6"></path>
                <path d="M4 14l6-6 2-3"></path>
                <path d="M2 5h12"></path>
                <path d="M7 2h1"></path>
                <path d="M22 22l-5-10-5 10"></path>
                <path d="M14 18h6"></path>
            </svg>`;
            
            // 优先追加图标到已有的译文或原文结果节点末尾，否则追加到 textSpan
            const resultNode = textSpan.querySelector('.translation-result, .original-text-result');
            if (resultNode) {
                resultNode.appendChild(iconContainer);
            } else {
                textSpan.appendChild(iconContainer);
            }
        }

        // 定义点击事件
        iconContainer.onclick = async (e) => {
            e.stopPropagation();
            
            // 添加旋转动画
            iconContainer.style.transition = 'transform 0.5s ease';
            iconContainer.style.transform = 'rotate(360deg)';
            
            // 创建并显示加载状态指示器
            let localLoadingNode = document.createElement('span');
            localLoadingNode.className = 'translation-loading';
            localLoadingNode.style.cssText = `
                display: flex;
                font-size: 12px;
                color: #8696a0;
                border-top: 1px dashed #ccc;
                padding-top: 5px;
                margin-top: 5px;
                align-items: center;
                gap: 6px;
            `;
            localLoadingNode.innerHTML = `
                <span>翻译中</span>
                <div style="display: flex; gap: 3px;">
                    <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite;"></div>
                    <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.2s;"></div>
                    <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.4s;"></div>
                </div>
            `;
            
            // 确保动画样式存在
            if (!document.getElementById('translation-loading-animation')) {
                const style = document.createElement('style');
                style.id = 'translation-loading-animation';
                style.textContent = `
                    @keyframes bounce {
                        0%, 80%, 100% { transform: scale(0); }
                        40% { transform: scale(1); }
                    }
                `;
                document.head.appendChild(style);
            }
            
            textSpan.appendChild(localLoadingNode);
            
            // 获取当前语言配置
            const currentFrom = globalConfig?.sendAutoNotSourceLang || 'en';
            const currentTo = globalConfig?.sendAutoNotTargetLang || 'zh';
            
            try {
                console.log('🔄 用户点击图标，开始重新翻译:', originalText.substring(0, 20));
                const res = await translateTextAPI(originalText, currentFrom, currentTo);
                
                if (res && res.success) {
                    // 如果还没有翻译结果节点，则创建一个
                    if (!translationNode) {
                        translationNode = document.createElement('span');
                        translationNode.className = 'translation-result';
                        translationNode.style.cssText = `
                            display: block;
                            font-size: 13px;
                            color: #25D366;
                            border-top: 1px dashed #ccc;
                            padding-top: 5px;
                            margin-top: 5px;
                            font-style: italic;
                        `;
                        textSpan.appendChild(translationNode);
                        
                        // 将图标移动到译文节点末尾
                        if (iconContainer) {
                            translationNode.appendChild(iconContainer);
                        }
                    }
                    translationNode.textContent = res.data;
                    
                    // 再次确保图标留在主体行末尾 (而不是跟入译文节点)
                    if (iconContainer) {
                        textSpan.appendChild(iconContainer);
                    }
                    // 更新缓存 (使用归一化文本)
                    await saveTranslationCache(normalizeText(originalText), res.data, currentFrom, currentTo);
                    console.log('✅ 重新翻译成功并更新显示');
                }
            } catch (error) {
                console.error('❌ 重新翻译失败:', error);
            } finally {
                // 移除负载指示器
                if (localLoadingNode && localLoadingNode.parentNode) {
                    localLoadingNode.remove();
                }
            }
            
            // 重置动画
            setTimeout(() => {
                iconContainer.style.transition = 'none';
                iconContainer.style.transform = 'rotate(0deg)';
            }, 500);
        };
        
        // 3.5 创建并显示加载状态指示器
        loadingNode = document.createElement('span');
        loadingNode.className = 'translation-loading';
        loadingNode.style.cssText = `
            display: flex;
            font-size: 12px;
            color: #8696a0;
            border-top: 1px dashed #ccc;
            padding-top: 5px;
            margin-top: 5px;
            align-items: center;
            gap: 6px;
        `;
        loadingNode.innerHTML = `
            <span>翻译中</span>
            <div style="display: flex; gap: 3px;">
                <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite;"></div>
                <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.2s;"></div>
                <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.4s;"></div>
            </div>
        `;
        
        // 添加动画样式
        if (!document.getElementById('translation-loading-animation')) {
            const style = document.createElement('style');
            style.id = 'translation-loading-animation';
            style.textContent = `
                @keyframes bounce {
                    0%, 80%, 100% { transform: scale(0); }
                    40% { transform: scale(1); }
                }
            `;
            document.head.appendChild(style);
        }
        
        textSpan.appendChild(loadingNode);
        
        // 4. 获取语言配置
        const fromLang = globalConfig?.sendAutoNotSourceLang || 'en';
        const toLang = globalConfig?.sendAutoNotTargetLang || 'zh';
        
        // 5. 调用翻译API (先查缓存 - 使用归一化文本查缓存)
        const normOriginalForCache = normalizeText(originalText);
        let translatedText = await getTranslationCache(normOriginalForCache, fromLang, toLang);
        if (!translatedText) {
            // 翻译时使用原文(含换行)，以获得更好翻译质量
            const result = await translateTextAPI(originalText, fromLang, toLang);
            if (result && result.success) {
                translatedText = result.data;
                // 保存缓存时使用归一化文本作为 key
                await saveTranslationCache(normOriginalForCache, translatedText, fromLang, toLang);
            }
        }

        // 移除指示器
        if (loadingNode && loadingNode.parentNode) loadingNode.remove();

        if (translatedText && normalizeText(translatedText) !== normalizeText(originalText)) {
            renderAdditionalTextBelow(textSpan, translatedText, 'translation-result');
            console.log('✅ 译文已追加');
        }
        
    } catch (error) {
        console.error('❌ 异步翻译过程出错:', error);
        if (loadingNode && loadingNode.parentNode) loadingNode.remove();
    }
}

/**
 * 获取聊天历史记录
 * @param {number} count - 获取最近几条消息 
 */
function getChatHistory(count = 3) {
    try {
        const messages = Array.from(document.querySelectorAll('.message-in, .message-out'));
        const lastMessages = messages.slice(-count);
        return lastMessages.map(msg => {
            const isOut = msg.classList.contains('message-out');
            const span = msg.querySelector('span[dir="ltr"], span[dir="rtl"]');
            let content = '';
            if (span) {
                const clone = span.cloneNode(true);
                const excludeSelectors = ['.translation-result', '.original-text-result', 'br', 'hr', 'div', '[data-testid="msg-meta"]'];
                excludeSelectors.forEach(sel => {
                    try { clone.querySelectorAll(sel).forEach(n => n.remove()); } catch(e) {}
                });
                content = normalizeText(clone.textContent);
            }
            return {
                type: isOut ? 'assistant' : 'user',
                content: content
            };
        });
    } catch (e) {
        console.error('❌ 获取聊天历史失败:', e);
        return [];
    }
}

/**
 * 调用 AI 润色接口
 */
async function callAgentChatAPI(content, type = 'polish') {
    if (!globalAiConfig) {
        console.warn('⚠️ AI配置未加载，尝试重新同步...');
        await syncGlobalConfig();
    }
    
    // 如果是草稿，获取更多历史（10条），润色/重写则默认条数
    const historyCount = type === 'draft' ? 10 : (globalAiConfig?.historyCount || 3);
    const history = getChatHistory(historyCount);
    
    const tone = (window._local_ai_config && window._local_ai_config.enabled && window._local_ai_config.tone) ? window._local_ai_config.tone : (globalAiConfig?.tone || '友好的');
    const theme = (window._local_ai_config && window._local_ai_config.enabled && window._local_ai_config.theme) ? window._local_ai_config.theme : (globalAiConfig?.theme || '默认');
    const role = (window._local_ai_config && window._local_ai_config.enabled && window._local_ai_config.role) ? window._local_ai_config.role : (globalAiConfig?.role || '朋友');

    const params = {
        type: type, // 区分模式：polish | draft | rewrite
        content: content,
        history: history,
        tone: tone,
        theme: theme,
        role: role,
        targetLanguage: getTargetLanguage() || 'zh',
        modelName: globalAiConfig?.model || 'Gemini'
    };
    
    console.log(`🚀 发起 AI [${type}] 请求，参数:`, params);
    return await window.electronAPI.agentChat(params);
}

/**
 * 执行 AI 翻译流程
 */
async function performAiTranslate(content) {
    if (!globalAiTranslateConfig) {
        console.error('❌ AI 翻译配置未就绪');
        // 如果配置没加载，降级直接发送？或者提示用户？
        // 这里选择提示并返回，防止误操作
        window.electronAPI.showNotification({ message: 'AI 翻译配置未就绪，请稍后刷新重试', type: 'is-warning' });
        return;
    }

    const config = globalAiTranslateConfig;
    
    // 显示加载状态
    const loadingNode = generateLoadingNode();
    loadingNode.id = 'aiTranslateLoading';
    const inputArea = document.querySelector('footer div[contenteditable="true"]')?.parentNode?.parentNode;
    operationNode('add', loadingNode, inputArea);
  console.log('🚀 调用 AI 翻译配置:', config);
    try {
        const history =config.historyCount>0?  getChatHistory(config.historyCount):[];
        const params = {
            content: content,
            targetLanguage: config.aiTranslationTargetLang || 'en',
            validationLevel: config.validationLevel || 'full',
            englishDialect: config.enTargetLang || 'british',
            modelName: config.model || 'Gemini',
            history: history
        };

        console.log('🚀 调用 AI 翻译端点 API:', params);
        const res = await window.electronAPI.agentChatTranslate(params);

        if (res && res.success) {
            const translatedText = res.data.translatedContent;
            lastGeneratedTranslationText = translatedText;
            console.log('✅ AI 翻译成功:', translatedText);
            if(config?.aiTranslationPreview&&res && res.success) { 
                lastPreviewedTranslation = res.data.translatedContent;
            currentPreviewText = res.data.translatedContent;
            lastPreviewedSource = content;
            updatePreviewUI(res.data.translatedContent);
            return;
            }else{
                // 更新输入框内容
            replaceInputWithAiTranslation(translatedText);
            }
            
        } else {
            console.error('❌ AI 翻译失败:', res?.msg);
            window.electronAPI.showNotification({ message: `AI 翻译失败: ${res?.msg || '未知错误'}`, type: 'is-danger' });
        }
    } catch (error) {
        console.error('❌ AI 翻译发生异常:', error);
        window.electronAPI.showNotification({ message: 'AI 翻译处理异常', type: 'is-danger' });
    } finally {
        // 移除加载状态
        operationNode('remove', document.getElementById('aiTranslateLoading'));
    }
}

/**
 * 将翻译结果应用到输入框
 */
function replaceInputWithAiTranslation(translatedText) {
    const editableDiv = document.querySelector('footer div[aria-owns="emoji-suggestion"][contenteditable="true"]');
    if (editableDiv) {
        lastPolishedText = translatedText; // 标记，使下一次回车正常发送
        editableDiv.focus();
        
        // 使用与 PDR 相同的替换逻辑
        setTimeout(() => {
            document.execCommand('selectAll', false, null);
            setTimeout(() => {
                document.execCommand('delete', false, null);
                setTimeout(() => {
                    document.execCommand('insertText', false, translatedText);
                }, 50);
            }, 100);
        }, 150);

        // window.electronAPI.showNotification({ message: '✨ AI 翻译已应用', type: 'is-success' });
        
        // 视觉反馈动画
        editableDiv.style.transition = 'background 0.3s';
        editableDiv.style.background = 'rgba(37, 211, 102, 0.15)';
        setTimeout(() => editableDiv.style.background = '', 500);
    }
}


// [REMOVED] showPdrPanel + renderPdrContent functions
// PDR UI has been migrated to aiPolishing/index.vue drawer
/**
 * 从特定的联系人列表项节点中提取 ID
 * @param {HTMLElement} node 
 */
function getChatIdFromNode(node) {
    if (!node) return null;

    // 1. 尝试从 title 属性获取名字或号码
    const titleSpan = node.querySelector('span[title]');
    if (titleSpan) {
        const title = titleSpan.getAttribute('data-original-title') || titleSpan.getAttribute('title') || '';
        console.log('🔍 [Session] 节点 Title 识别:', title);
        
        const phoneMatch = title.match(/\+\d[\d\s-]+/);
        if (phoneMatch) {
            const cleanPhone = phoneMatch[0].replace(/[\s-]/g, '');
            if (cleanPhone.length >= 8) return cleanPhone;
        } else {
            let phoneMatchFromStore = getNameToPhone(title) || title.replace(/[^\d]/g, '');
            let phone = (phoneMatchFromStore && phoneMatchFromStore.length > 5) ? '+' + phoneMatchFromStore : null;
            if (phone) return phone;
        }
    }

    // 2. 尝试从 data-id 提取 (WhatsApp Web 核心唯一标识)
    const dataId = node.getAttribute('data-id');
    if (dataId) {
        console.log('🔍 [Session] 节点 data-id 识别:', dataId);
        const idPart = dataId.split('@')[0];
        const finalId = idPart.startsWith('+') ? idPart : '+' + idPart;
        return finalId;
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
        const phoneMatch = fullTitle.match(/\+\d[\d\s-]+/);
        if (phoneMatch) {
            const cleanPhone = phoneMatch[0].replace(/[\s-]/g, '');
            if (cleanPhone.length >= 8) {
                return cleanPhone;
            }
        }
        // 如果标题本身看起来像个号码
        const pureNumber = fullTitle.replace(/[^\d+]/g, '');
        if (pureNumber.length >= 8 && pureNumber.includes('+')) return pureNumber;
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
        const match = dataId.match(/_(.+?)@c\.us/);
        if (match && match[1]) {
            const finalId = match[1].startsWith('+') ? match[1] : '+' + match[1];
            console.log('🔍 [Session] 从消息节点兜底提取 ID:', finalId);
            return finalId;
        }
    }

    return 'default';
}

/**
 * 唤起 AI 润色面板并传递文本
 */
function showPdrPanel(text) {
    if (!text || !text.trim()) return;
    
    console.log('✨ [AI Polish] 准备唤起面板，原文:', text.substring(0, 30));
    
    // 确保使用统一格式的 sessionId
    const rawChatId = getCurrentChatId();
    const sessionId = formatSessionId(rawChatId);
    
    window.electronAPI.ipcRenderer.send('open-ai-drawer', {
        text: text,
        originalText: text,
        chatId: sessionId || 'default'
    }); 
}
/**
 * 监听来自抽屉的消息
 */
window.electronAPI.ipcRenderer.on('apply-polish-to-draft', (event, text) => {
    replaceInputWithPdrSuggestion(text);
});

window.electronAPI.ipcRenderer.on('send-polished-message', (event, text) => {
    sendPolishedMessage(text);
});

window.electronAPI.ipcRenderer.on('sync-ai-config', async (event, config) => {
    const chatId = window._chat365_state.currentChatId || getCurrentChatId();
    const normalizedConfig = {
        ...DEFAULT_LOCAL_AI_CONFIG,
        ...(config || {})
    };
    window._chat365_state._local_ai_configs[chatId] = normalizedConfig;
    window._local_ai_config = normalizedConfig;
    await saveSessionIndependentAiConfig(chatId, normalizedConfig);
    
    // 强制重绘工具栏以反映开关状态
    injectAiToolbar();
});

async function performAiPolish(text, force = false) {
    await performAiGeneric('polish', text, force);
}

async function performAiDraft(force = false) {
    await performAiGeneric('draft', '', force);
}

async function performAiRewrite(text, force = false) {
    await performAiGeneric('rewrite', text, force);
}

/**
 * 通用的 AI 请求执行器
 */
async function performAiGeneric(type, text, force = false) {
    if (!pdrPanelNode) return;
    const loadingUi = pdrPanelNode.querySelector('#pdr-loading-ui');
    const suggestionText = pdrPanelNode.querySelector('#pdr-suggestion-text');
    const replaceBtn = pdrPanelNode.querySelector('#pdr-replace-btn');
    const addBtn = pdrPanelNode.querySelector('#pdr-add-btn');

    if (loadingUi) loadingUi.style.display = 'flex';
    if (suggestionText) suggestionText.textContent = '';
    if (replaceBtn) replaceBtn.disabled = true;
    if (addBtn) addBtn.disabled = true;

    try {
        // 1. 尝试从缓存获取
        if (!force) {
            const cached = await getPolishCache(text, type);
            if (cached && cached.suggestion) {
                console.log('✨ [Cache] 命中 AI 润色缓存:', type);
                currentPdrAiSuggestion = cached.suggestion;
                
                if (suggestionText) {
                    await renderContentWithOptionalTranslation(suggestionText, cached.suggestion);
                }
                if (replaceBtn) replaceBtn.disabled = false;
                if (addBtn) addBtn.disabled = false;
                if (loadingUi) loadingUi.style.display = 'none';
                return;
            }
        }

        // 2. 调用 API
        const res = await callAgentChatAPI(text, type);
        if (res && res.success) {
            currentPdrAiSuggestion = res.data;
            
            // 存入缓存
            await savePolishCache(text, type, res.data);

            if (suggestionText) {
                await renderContentWithOptionalTranslation(suggestionText, res.data);
            }
            if (replaceBtn) replaceBtn.disabled = false;
            if (addBtn) addBtn.disabled = false;
        } else {
            if (suggestionText) suggestionText.innerHTML = `<span style="color: #ff4d4f; font-size: 13px;">❌ ${res?.msg || 'AI 服务当前不可用'}</span>`;
        }
    } catch (e) {
        if (suggestionText) suggestionText.innerHTML = `<span style="color: #ff4d4f; font-size: 13px;">❌ 接口异常，请稍后刷新重试</span>`;
    } finally {
        if (loadingUi) loadingUi.style.display = 'none';
    }
}

/**
 * 辅助函数：根据开关状态渲染内容（含可能的翻译）
 */
async function renderContentWithOptionalTranslation(container, suggestion) {
    if (!isPdrTranslationEnabled) {
        renderAiSuggestionWithTranslation(container, suggestion, null);
        return;
    }

    try {
        const transRes = await translateTextAPI(suggestion, 'auto', 'zh');
        if (transRes.success) {
            renderAiSuggestionWithTranslation(container, suggestion, transRes.data);
        } else {
            renderAiSuggestionWithTranslation(container, suggestion, null);
        }
    } catch (err) {
        renderAiSuggestionWithTranslation(container, suggestion, null);
    }
}

/**
 * 辅助函数：渲染带有翻译的建议内容
 */
function renderAiSuggestionWithTranslation(container, original, translation) {
    if (!container) return;
    
    let html = `
        <div class="pdr-original-box" style="position: relative;">
            ${original}
            <div class="pdr-copy-icon" title="复制建议" style="position: absolute; top: 0; right: 0; cursor: pointer; opacity: 0.6; transition: opacity 0.2s;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
            </div>
        </div>
    `;

    if (translation) {
        html += `
        <div class="pdr-translation-box" style="margin-top: 10px; padding-top: 10px; border-top: 1px dashed rgba(255,255,255,0.15); color: #2ed36a; font-size: 13px; font-weight: 500;">
            <div style="font-size: 11px; opacity: 0.6; margin-bottom: 4px; color: #fff;">翻译结果:</div>
            ${translation}
        </div>
        `;
    }

    container.innerHTML = html;

    // 绑定复制事件
    const copyIcon = container.querySelector('.pdr-copy-icon');
    if (copyIcon) {
        copyIcon.onclick = (e) => {
            e.stopPropagation();
            navigator.clipboard.writeText(original).then(() => {
                window.electronAPI.showNotification({ message: '已复制建议到剪贴板', type: 'is-success' });
            });
        };
        copyIcon.onmouseover = () => copyIcon.style.opacity = '1';
        copyIcon.onmouseout = () => copyIcon.style.opacity = '0.6';
    }
}

function replaceInputWithPdrSuggestion(suggestion) {
    const editableDiv = document.querySelector('footer div[aria-owns="emoji-suggestion"][contenteditable="true"]');
    if (editableDiv) {
        lastPolishedText = suggestion; // 核心：记录最后一次润色文本
        editableDiv.focus();
        setTimeout(()=> { 
                    document.execCommand('selectAll', false, null);
                    setTimeout(()=> {
                        document.execCommand('delete', false, null);
                          setTimeout(()=> {
                          document.execCommand('insertText', false, suggestion);
                      }, 50)
                    }, 100)
                 }, 150)
        window.electronAPI.showNotification({ message: '✨ AI 优化内容已应用至草稿', type: 'is-success' });
        
        // 微动画反馈
        editableDiv.style.transition = 'background 0.3s';
        editableDiv.style.background = 'rgba(46, 211, 106, 0.1)';
        setTimeout(() => editableDiv.style.background = '', 500);
    }
}

/**
 * 直接将润色后的文本作为消息发送
 */
function sendPolishedMessage(text) {
    // --- 增加中文消息拦截校验 ---
    if (shouldBlockChinese(text, true)) {
        console.warn('🚫 [AI] 润色后的消息包含中文，拦截发送');
        window.electronAPI.showNotification({
            message: '翻译/润色后的内容包含中文，根据配置已拦截发送',
            type: 'is-danger'
        });
        return;
    }

    const editableDiv = document.querySelector('footer div[aria-owns="emoji-suggestion"][contenteditable="true"]');
    if (editableDiv) {
        lastPolishedText = text; // 记录，避免被 handleSendButtonClick 再次拦截
        editableDiv.focus();
            setTimeout(()=> { 
                    document.execCommand('selectAll', false, null);
                    setTimeout(()=> {
                        document.execCommand('delete', false, null);
                          setTimeout(()=> {
                          document.execCommand('insertText', false, text);
                      }, 50)
                    }, 100)
                 }, 150)
        // 稍微延迟后点击发送
        setTimeout(() => {
            const sendBtn = document.querySelector('footer span[data-icon="wds-ic-send-filled"]')?.closest('button') || 
                            document.querySelector('footer span[data-icon="send"]')?.closest('button');
            if (sendBtn) {
                console.log('🚀 [AI] 正在自动点击发送按钮');
                _isSendingProgrammatically = true;
                sendBtn.click();
                setTimeout(() => { _isSendingProgrammatically = false; }, 1000);
            }
        }, 500);
    }
}

/**
 * 注入输入框上方的 AI 工具栏
 */
function injectAiToolbar() {
    if (!globalAiConfig?.aiReplyToggle) {
        const existing = document.getElementById('chat365-ai-toolbar');
        if (existing) existing.remove();
        return;
    }

    const footer = document.querySelector('footer');
    if (!footer) return;

    // 获取当前会话 ID
    const chatId = window._chat365_state.currentChatId || getCurrentChatId();
    if (!chatId) return;
    
    if (typeof window._chat365_state.aiToolbarCollapsed !== 'boolean') {
        try {
            window._chat365_state.aiToolbarCollapsed = localStorage.getItem(AI_TOOLBAR_COLLAPSE_STORAGE_KEY) === '1';
        } catch (error) {
            window._chat365_state.aiToolbarCollapsed = false;
        }
    }

    // 初始化该会话的独立配置 (如果不存在)
    // 核心变更：不再异步从 SQLite 加载旧缓存，而是依赖 syncGlobalConfig 同步的最准确状态
    if (!window._chat365_state._local_ai_configs[chatId]) {
        window._chat365_state._local_ai_configs[chatId] = { 
            ...DEFAULT_LOCAL_AI_CONFIG,
            enabled: false // 默认为全局，等待 syncGlobalConfig 更新
        };
    }

    // 更新全局引用
    window._local_ai_config = window._chat365_state._local_ai_configs[chatId];

    window._dictTone = window._dictTone || [];
    window._dictTheme = window._dictTheme || [];
    window._dictRole = window._dictRole || [];

    const fetchDicts = async () => {
        if (!window._dictTone.length) {
            const res = await window.electronAPI.getDictData('box_agent_tone');
            if (res && res.code === 200) window._dictTone = res.data;
        }
        if (!window._dictTheme.length) {
            const res = await window.electronAPI.getDictData('box_agent_theme');
            if (res && res.code === 200) window._dictTheme = res.data;
        }
        if (!window._dictRole.length) {
            const res = await window.electronAPI.getDictData('box_agent_role');
            if (res && res.code === 200) window._dictRole = res.data;
        }
    };

    fetchDicts().then(() => {
        const toolbar = document.querySelector('#chat365-ai-toolbar');
        if (toolbar) {
            renderToolbarConfig(toolbar);
        }
    });

    let toolbar = document.getElementById('chat365-ai-toolbar');
    const isChatChanged = window._chat365_state.lastToolbarChatId !== chatId;
    const setToolbarCollapsedState = (collapsed) => {
        window._chat365_state.aiToolbarCollapsed = !!collapsed;
        try {
            localStorage.setItem(AI_TOOLBAR_COLLAPSE_STORAGE_KEY, collapsed ? '1' : '0');
        } catch (error) {
            console.warn('保存 AI 工具栏折叠状态失败:', error);
        }
    };

    const applyToolbarCollapsedState = (container) => {
        if (!container) return;
        const collapsed = !!window._chat365_state.aiToolbarCollapsed;
        const expandPanel = container.querySelector('#ai-toolbar-expand-panel');
        const autoPolishPanel = container.querySelector('#ai-btn-auto-polish')
        const configArea = container.querySelector('#ai-toolbar-config-area');
        const moreBtn = container.querySelector('#ai-btn-expand-more');
        const toggleBtn = container.querySelector('#ai-btn-config-collapse');

        if (expandPanel) {
            expandPanel.style.display = collapsed ? 'none' : 'flex';
        }
        if(autoPolishPanel) { 
            autoPolishPanel.style.display = collapsed ? 'none' : 'flex';
        }

        if (configArea) {
            configArea.style.display = collapsed ? 'none' : 'flex';
            configArea.style.marginLeft = '0';
            configArea.style.paddingLeft = '8px';
            configArea.style.borderLeft = '1px solid #eee';
        }

        if (moreBtn) {
            moreBtn.classList.toggle('is-active', !collapsed);
            moreBtn.title = collapsed ? '展开更多AI配置' : '更多AI配置已展开';
        }

        if (toggleBtn) {
            toolbar.style.background  = collapsed ? 'transparent' : 'rgba(255, 255, 255, 0.92)';
            toolbar.style.border  = collapsed ? 'none' : '1px solid rgba(0, 0, 0, 0.1';
            toolbar.style.padding  = collapsed ? '0' : '8px 12px';
            toolbar.style.boxShadow  = collapsed ? 'none' : '0 8px 20px rgba(0, 0, 0, 0.12)';
            toggleBtn.classList.toggle('is-collapsed', collapsed);
            toggleBtn.title = collapsed ? '展开配置' : '收起配置';
            const iconNode = toggleBtn.querySelector('.toggle-icon');
            const textNode = toggleBtn.querySelector('.toggle-text');
            if (iconNode) iconNode.textContent = collapsed ? '>' : '<';
            if (textNode) textNode.textContent = collapsed ? '展开' : '收起';
        }
    };

    const syncToolbarExpandUi = (container) => {
        if (!container) return;
        const toggleBtn = container.querySelector('#ai-btn-config-collapse');
        if (!toggleBtn) return;

        toggleBtn.title = '收起配置';
        const iconNode = toggleBtn.querySelector('.toggle-icon');
        const textNode = toggleBtn.querySelector('.toggle-text');
        if (iconNode) iconNode.textContent = '<';
        if (textNode) textNode.textContent = '收起';
    };

    if (!toolbar) {
        toolbar = document.createElement('div');
        toolbar.id = 'chat365-ai-toolbar';
        footer.parentNode.insertBefore(toolbar, footer);
    }
    
    // 关键修正：只有在会话改变或工具栏内容为空时才重新渲染 innerHTML
    // 这样可以防止在操作下拉框时，因为 MutationObserver 或 setInterval 触发 re-render 导致下拉框关闭
    // if (isChatChanged || !toolbar.innerHTML.trim()) {
    //     console.log('🔄 [Session] 渲染 AI 工具栏, 会话111111:')
    //     window._chat365_state.lastToolbarChatId = chatId;
        
    //     toolbar.innerHTML = `
    //         <div class="ai-toolbar-btn" id="ai-btn-auto-polish">
    //             <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 2l2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5z"/></svg>
    //             AI润色
    //         </div>
    //         <div class="ai-toolbar-btn ai-toolbar-toggle-btn" id="ai-btn-config-collapse" title="收起配置">
    //             <span class="toggle-icon">&lt;</span>
    //             <span class="toggle-text">收起</span>
    //         </div>
    //         <div id="ai-toolbar-config-area" style="display: flex; align-items: center; gap: 8px; margin-left: 8px; border-left: 1px solid #eee; padding-left: 8px;">
    //             <!-- 配置区域容器 -->
    //         </div>
    //     `;
    // }

    if (isChatChanged || !toolbar.innerHTML.trim()) {
        toolbar.innerHTML = `
            <div class="ai-toolbar-btn ai-toolbar-more-btn" id="ai-btn-expand-more" title="展开更多AI配置">
                <span class="more-icon">AI</span>
            </div>
            <div class="ai-toolbar-btn" id="ai-btn-auto-polish">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 2l2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5z"/></svg>
                AI润色
            </div>
            <div id="ai-toolbar-expand-panel" style="display: flex; align-items: center; gap: 8px;">
                <div class="ai-toolbar-btn ai-toolbar-toggle-btn" id="ai-btn-config-collapse" title="收起配置">
                    <span class="toggle-icon">&lt;</span>
                    <span class="toggle-text">收起</span>
                </div>
                <div id="ai-toolbar-config-area" style="display: flex; align-items: center; gap: 8px; margin-left: 0; border-left: 1px solid #eee; padding-left: 8px;">
                    <!-- 配置区域容器 -->
                </div>
            </div>
        `;
    }
    
    const renderToolbarConfig = (container) => {
        const area = container.querySelector('#ai-toolbar-config-area');
        if (!area) return;

        // 核心修正：如果当前有任何下拉框处于打开状态，跳过重绘，避免干扰用户操作
        if (area.querySelector('.ai-custom-select.open')) {
            return;
        }
        
        const getDictLabel = (dict, value) => {
            if (!dict || !dict.length) return '默认';
            const item = dict.find(i => i.dictValue === value);
            return item ? item.dictLabel : '默认';
        };

        const gTone = getDictLabel(window._dictTone, globalAiConfig?.tone);
        const gTheme = getDictLabel(window._dictTheme, globalAiConfig?.theme);
        const gRole = getDictLabel(window._dictRole, globalAiConfig?.role);

        if (!window._local_ai_config.enabled) {
            area.innerHTML = `
                <div class="pdr-switch-container" style="flex-direction: row; border-radius:8px; padding:6px 12px;  border: 1px solid #eee;">
                    <span style="font-size: 11px; opacity: 0.7; font-weight: normal; color: #555;">独立AI配置</span>
                    <label class="pdr-switch" style="pointer-events: none; opacity: 0.7;">
                        <input
                            type="checkbox"
                            id="local-ai-toggle"
                            data-display-only="1"
                            tabindex="-1"
                            aria-disabled="true"
                            ${window._local_ai_config.enabled ? 'checked' : ''}
                            style="accent-color: #22C55E; pointer-events: none;"
                        >
                        <span class="pdr-slider" style="background: ${window._local_ai_config.enabled ? '#22C55E' : '#dcdfe6'};"></span>
                    </label>
                </div>
                <div style="display: flex; gap: 4px; border: 1px solid #2ed36a; border-radius: 12px; padding: 6px 12px; font-size: 11px; color: #2ed36a; background: rgba(46, 211, 106, 0.05);">
                    <span>回复语调: ${gTone}</span> | 
                    <span>回复主题: ${gTheme}</span> | 
                    <span>回复角色: ${gRole}</span>
                </div>
            `;
        } else {
            const makeCustomDropdown = (id, label, dict, selectedValue) => {
                const selectedItem = dict.find(item => item.dictValue === selectedValue) || dict[0] || {};

                return `
                    <div class="ai-custom-select" id="${id}" style="cursor: default;">
                        <div class="ai-select-label">${label}</div>
                        <div class="ai-select-trigger" style="cursor: default;  border: none; background: transparent; pointer-events: none;">
                            <span class="select-value">${selectedItem.dictLabel || ''}</span>
                        </div>
                    </div>
                `;
            };

            area.innerHTML = `
                <div class="pdr-switch-container" style="flex-direction: row; margin-right: 8px; border-radius:8px; padding:4px 12px;  border: 1px solid #eee;">
                    <span style="font-size: 11px; opacity: 0.7;  font-weight: normal; color: #555;">独立AI配置</span>
                    <label class="pdr-switch" style="pointer-events: none; opacity: 0.7;">
                        <input
                            type="checkbox"
                            id="local-ai-toggle"
                            data-display-only="1"
                            tabindex="-1"
                            aria-disabled="true"
                            ${window._local_ai_config.enabled ? 'checked' : ''}
                            style="accent-color: #22C55E; pointer-events: none;"
                        >
                        <span class="pdr-slider" style="background: ${window._local_ai_config.enabled ? '#22C55E' : '#dcdfe6'};"></span>
                    </label>
                </div>
                <div style="display: flex; gap: 8px; align-items: center;">
                    ${makeCustomDropdown('local-tone-select', '语调:', window._dictTone, window._local_ai_config.tone || globalAiConfig?.tone)}
                    ${makeCustomDropdown('local-theme-select', '主题:', window._dictTheme, window._local_ai_config.theme || globalAiConfig?.theme)}
                    ${makeCustomDropdown('local-role-select', '角色:', window._dictRole, window._local_ai_config.role || globalAiConfig?.role)}
                </div>
            `;
        }

        const localAiToggle = area.querySelector('#local-ai-toggle');
        if (localAiToggle && localAiToggle.dataset.displayOnly !== '1') {
            localAiToggle.onchange = (e) => {
                window._local_ai_config.enabled = e.target.checked;
                if (window._local_ai_config.enabled) {
                    // Initialize default local values from global if empty
                    if (!window._local_ai_config.tone) window._local_ai_config.tone = globalAiConfig?.tone;
                    if (!window._local_ai_config.theme) window._local_ai_config.theme = globalAiConfig?.theme;
                    if (!window._local_ai_config.role) window._local_ai_config.role = globalAiConfig?.role;
                }
                saveSessionIndependentAiConfig(chatId, window._local_ai_config);
                renderToolbarConfig(container);
            };
        }

        applyToolbarCollapsedState(container);
        syncToolbarExpandUi(container);
    };

    if (!document.getElementById('ai-toolbar-style')) {
        const style = document.createElement('style');
        style.id = 'ai-toolbar-style';
        style.textContent = `
            #chat365-ai-toolbar {
                display: flex;
                gap: 8px;
                padding: 8px 12px;
                background: rgba(255, 255, 255, 0.92);
                backdrop-filter: blur(10px);
                -webkit-backdrop-filter: blur(10px);
                border: 1px solid rgba(0, 0, 0, 0.1);
                border-radius: 12px;
                align-items: center;
                z-index: 100;
                position: absolute;
                bottom: 65px; /* 悬浮高度，适配 WhatsApp footer 常规高度 */
                left: 20px;
                box-shadow: 0 8px 20px rgba(0, 0, 0, 0.12);
                transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
            }
            .ai-toolbar-btn {
                display: flex;
                align-items: center;
                gap: 6px;
                padding: 6px 12px;
                background: #fff;
                border: 1px solid #eee;
                border-radius: 8px;
                font-size: 11px;
                font-weight: 600;
                color: #555;
                cursor: pointer;
                transition: all 0.2s;
            }
            .ai-toolbar-btn:hover {
                background: #f0fff4;
                border-color: #2ed36a;
                color: #2ed36a;
                transform: translateY(-2px);
                box-shadow: 0 4px 10px rgba(46, 211, 106, 0.2);
            }
            .ai-toolbar-btn svg { color: #2ed36a; }
            .ai-toolbar-more-btn {
                width: 32px;
                min-width: 32px;
                justify-content: center;
                padding: 6px 0;
                border-radius:50%;
            }
            .ai-toolbar-more-btn .more-icon {
                font-size: 18px;
                line-height: 1;
                font-weight: 700;
                margin-top: -1px;
            }
            .ai-toolbar-more-btn.is-active {
                background: #f0fff4;
                border-color: #2ed36a;
                color: #2ed36a;
                box-shadow: 0 4px 10px rgba(46, 211, 106, 0.18);
                border-radius:8px;
            }
            #ai-toolbar-expand-panel {
                display: flex;
                align-items: center;
                gap: 8px;
            }
            .ai-toolbar-toggle-btn {
                min-width: 62px;
                justify-content: center;
                gap: 4px;
            }
            .ai-toolbar-toggle-btn .toggle-icon {
                font-size: 10px;
                line-height: 1;
                font-weight: 700;
            }
            .ai-toolbar-toggle-btn.is-collapsed {
                background: #f0fff4;
                border-color: #2ed36a;
                color: #2ed36a;
            }

            .ai-custom-select {
                position: relative; display: flex; align-items: center; border: 1px solid #dcdfe6;
                border-radius:8px; background: #fff;  padding:6px 12px; font-size: 11px; user-select: none;
            }
            .ai-select-label {
                background: #fff; padding: 0 4px; height: 100%; display: flex; align-items: center;
                 color: #606266; white-space: nowrap;
            }
            .ai-select-trigger {
                padding: 0px; display: flex; align-items: center; justify-content: space-between;
                cursor: pointer; color: #303133; white-space: nowrap; height: 100%;
            }
            .ai-select-arrow { color: #c0c4cc; margin-left: 4px; transition: transform .3s; }
            .ai-custom-select.open .ai-select-arrow { transform: rotate(180deg); }
            .ai-select-dropdown {
                position: absolute; bottom: calc(100% + 4px); top: auto; left: 0; min-width: 100%; background: #fff;
                border: 1px solid #e4e7ed; border-radius: 4px; box-shadow: 0 -2px 12px 0 rgba(0,0,0,.1);
                display: none; padding: 4px 0; z-index: 2000; max-height: 300px; overflow-y: auto;
            }
            .ai-custom-select.open .ai-select-dropdown { display: block; }
            .ai-select-option {
                padding: 6px 12px; display: flex; align-items: center; justify-content: space-between;
                cursor: pointer; white-space: nowrap; color: #606266; transition: background .2s, color .2s; gap: 8px;
            }
            .ai-select-option:hover { background: #f5f7fa; }
            .ai-select-option.selected { color: #fff; font-weight: 600; background: #25d366; }
        `;
        document.head.appendChild(style);
    }
    
    // 注入到 footer 的直接父级，并确保父级是 relative
    if (footer.parentElement && getComputedStyle(footer.parentElement).position === 'static') {
        footer.parentElement.style.position = 'relative';
    }
    footer.parentNode.insertBefore(toolbar, footer);
    
    // 渲染初始配置区 (使用已有的或全局的)
    renderToolbarConfig(toolbar);

    const moreBtn = toolbar.querySelector('#ai-btn-expand-more');
    if (moreBtn) {
        moreBtn.onclick = () => {
            const collapsed = window._chat365_state.aiToolbarCollapsed;
            setToolbarCollapsedState(!collapsed);
            applyToolbarCollapsedState(toolbar);
            syncToolbarExpandUi(toolbar);
        };
    }

    const collapseBtn = toolbar.querySelector('#ai-btn-config-collapse');
    if (collapseBtn) {
        collapseBtn.onclick = () => {
            setToolbarCollapsedState(true);
            applyToolbarCollapsedState(toolbar);
            syncToolbarExpandUi(toolbar);
        };
    }
    applyToolbarCollapsedState(toolbar);
    syncToolbarExpandUi(toolbar);
    
    toolbar.querySelector('#ai-btn-auto-polish').onclick = () => {
        const text = getInputContent();
        const rawChatId = window._chat365_state.currentChatId || getCurrentChatId();
        const sessionId = formatSessionId(rawChatId);
        console.log('自动润色', sessionId, text);
        
        window.electronAPI.ipcRenderer.send('open-ai-drawer', {
            text: text || '',
            originalText: text || '',
            chatId: sessionId
        });
    };
    const btnCn = toolbar.querySelector('#ai-btn-translate-cn');
    if (btnCn) {
        btnCn.onclick = async () => {
            const text = getInputContent();
            if (!text) return;
            const res = await translateTextAPI(text, getLocalLanguage(), 'zh');
            if (res.success) replaceInputWithPdrSuggestion(res.data);
        };
    }
    const btnTone = toolbar.querySelector('#ai-btn-change-tone');
    if (btnTone) {
        btnTone.onclick = () => {
            const text = getInputContent();
            const rawChatId = window._chat365_state.currentChatId || getCurrentChatId();
            const sessionId = formatSessionId(rawChatId);
            window.electronAPI.ipcRenderer.send('open-ai-drawer', {
                text: text || '',
                originalText: text || '',
                chatId: sessionId
            });
        };
    }
}

/**
 * 注入会话顶部的 AI 按钮
 */
function injectHeaderAiButton() {
    if (!globalAiConfig?.aiReplyToggle) {
        const existing = document.getElementById('chat365-header-ai-btn');
        if (existing) existing.remove();
        return;
    }

    const videoBtn = document.querySelector('header button[aria-label="视频通话"]') || 
                     document.querySelector('header button[aria-label="Video call"]');
    
    if (!videoBtn) {
        // Fallback to original header selector if video button not found
        const header = document.querySelector('header[data-testid="conversation-header"]') || 
                       document.querySelector('header[data-testid="conversation-info-header"]');
        if (!header || header.querySelector('#chat365-header-ai-btn')) return;
        
        let altActions = header.querySelector('div[role="button"]:last-child')?.parentElement;
        if (!altActions) {
            const standardIcon = header.querySelector('[data-icon="search"]') || 
                                 header.querySelector('[data-icon="menu"]');
            if (standardIcon) altActions = standardIcon.closest('div[role="button"]')?.parentElement;
        }
        if (!altActions) return;
        
        injectHeaderAiButtonToContainer(altActions);
    } else {
        const actionsContainer = videoBtn.parentElement;
        if (actionsContainer.querySelector('#chat365-header-ai-btn')) return;
        injectHeaderAiButtonToContainer(actionsContainer);
    }
}

/**
 * 将 AI 按钮注入到指定的容器中
 */
function injectHeaderAiButtonToContainer(container) {
    if (container.querySelector('#chat365-header-ai-btn')) return;
    
    const aiBtn = document.createElement('div');
    aiBtn.id = 'chat365-header-ai-btn';
    aiBtn.title = 'AI润色';
    aiBtn.style.cssText = `
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 0 14px;
        height: 32px;
        border-radius: 16px;
        cursor: pointer;
        transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
        margin: 0 10px;
        background: linear-gradient(135deg, #1d976c, #93f9b9);
        background: linear-gradient(135deg, #4facfe 0%, #00f2fe 100%);
        box-shadow: 0 4px 15px rgba(0, 210, 255, 0.3);
        border: 1.5px solid rgba(255, 255, 255, 0.4);
        color: #fff;
        font-weight: 800;
        font-size: 13px;
        letter-spacing: 0.5px;
        overflow: hidden;
        position: relative;
    `;
    aiBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 2l2.4 7.2L22 12l-7.6 2.4L12 22l-2.4-7.2L2 12l7.6-2.4L12 2z"/>
        </svg>
        <span style="margin-top: -1px;">AI</span>
    `;
    
    aiBtn.onmouseover = () => {
        aiBtn.style.transform = 'scale(1.1) rotate(5deg)';
        aiBtn.style.boxShadow = '0 6px 16px rgba(46, 211, 106, 0.45)';
    };
    aiBtn.onmouseout = () => {
        aiBtn.style.transform = 'scale(1) rotate(0)';
        aiBtn.style.boxShadow = '0 4px 12px rgba(46, 211, 106, 0.35)';
    };
    
    aiBtn.onclick = () => {
        const text = getInputContent();
        const rawChatId = window._chat365_state.currentChatId || getCurrentChatId();
        const sessionId = formatSessionId(rawChatId);
        window.electronAPI.ipcRenderer.send('open-ai-drawer', {
            text: text || '',
            originalText: text || '',
            chatId: sessionId
        });
    };
    
    container.prepend(aiBtn);
}

// 翻译API函数 - 直接调用主进程的翻译服务
async function translateTextAPI(text, fromLang, toLang) {

    // alert("-------------翻译内容："+text);

    console.log(`调用翻译API: "${text.substring(0, 50)}..." ${fromLang} -> ${toLang}`);

    // 保护逻辑：如果是一个纯钱包地址或特定的系统关键词（如 WhatsApp 引用中的 "You"），直接返回原文
    const trimmedText = text.trim();
    if (/^0x[a-fA-F0-9]{40}$/i.test(trimmedText) || /^T[a-zA-Z0-9]{33}$/.test(trimmedText)) {
        console.log('🛡️ 检测到纯钱包地址，跳过翻译API调用，直接返回原文');
        return { success: true, data: trimmedText };
    }

    if (trimmedText.toLowerCase() === 'you') {
        console.log('🛡️ 检测到系统关键词 "You"，跳过翻译API调用，直接返回原文');
        return { success: true, data: trimmedText };
    }

    try {
        const result = await window.electronAPI.translateText({
            text: text,
            local: fromLang,
            target: toLang
        });

        // 二次校验：如果原文包含钱包地址，而译文中的地址发生了变化，则恢复译文中的地址
        if (result && result.success && typeof result.data === 'string') {
            let processedResult = result.data;
            let originalAddresses = text.match(walletAddressRegex) || [];
            let translatedAddresses = result.data.match(walletAddressRegex) || [];
            
            // 如果地址数量一致但内容不一致，尝试按顺序替换回原地址
            if (originalAddresses.length > 0 && originalAddresses.length === translatedAddresses.length) {
                for (let i = 0; i < originalAddresses.length; i++) {
                    if (originalAddresses[i].toLowerCase() !== translatedAddresses[i].toLowerCase()) {
                        console.log(`🛡️ 监测到地址被篡改: ${translatedAddresses[i]} -> ${originalAddresses[i]}, 已自动修正`);
                        processedResult = processedResult.replace(translatedAddresses[i], originalAddresses[i]);
                    }
                }
                result.data = processedResult;
            }
        }

        return result;
    } catch (error) {
        console.error('翻译API调用失败:', error);
        throw error;
    }
}

// 显示敏感词警告提示
function showSensitiveWarning(message) {
    // 移除旧的警告（如果存在）
    const oldWarning = document.getElementById('sensitive-warning-node');
    if (oldWarning) {
        oldWarning.remove();
    }
    
    // 创建警告节点
    const warningNode = document.createElement('div');
    warningNode.id = 'sensitive-warning-node';
    warningNode.style.cssText = `
        position: absolute;
        bottom: 100%;
        left: 10px;
        right: 10px;
        background: rgba(255, 59, 48, 0.95);
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        color: white;
        padding: 12px 16px;
        font-size: 14px;
        border: 1px solid rgba(255, 59, 48, 0.5);
        border-bottom: none;
        border-radius: 12px 12px 0 0;
        z-index: 999;
        box-shadow: 0 -4px 12px rgba(255, 59, 48, 0.3);
        display: flex;
        align-items: center;
        gap: 8px;
        animation: slideUpWarning 0.3s cubic-bezier(0.4, 0, 0.2, 1) forwards;
    `;
    
    // 添加动画样式
    if (!document.getElementById('sensitive-warning-style')) {
        const style = document.createElement('style');
        style.id = 'sensitive-warning-style';
        style.textContent = `
            @keyframes slideUpWarning {
                from { transform: translateY(100%); opacity: 0; }
                to { transform: translateY(0); opacity: 1; }
            }
        `;
        document.head.appendChild(style);
    }
    
    warningNode.innerHTML = `
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="12" y1="8" x2="12" y2="12"></line>
            <line x1="12" y1="16" x2="12.01" y2="16"></line>
        </svg>
        <div style="flex: 1;">
            <div style="font-weight: 600; margin-bottom: 2px;">无法发送消息</div>
            <div style="font-size: 12px; opacity: 0.9;">${message}</div>
        </div>
    `;
    
    const footer = document.querySelector('footer');
    if (footer) {
        footer.style.position = 'relative';
        footer.appendChild(warningNode);
        
        // 3秒后自动移除警告
        setTimeout(() => {
            warningNode.style.animation = 'slideUpWarning 0.3s cubic-bezier(0.4, 0, 0.2, 1) reverse forwards';
            setTimeout(() => warningNode.remove(), 300);
        }, 3000);
    }
}


// 移除加载节点
function removeLoadingNode() {
    let loadingNode = document.getElementById('editDivLoadingNode');
    if (loadingNode) {
        loadingNode.remove();
    }
}

// 生成加载节点
function generateLoadingNode() {
    let loadingNode = document.createElement('div');
    loadingNode.style.display = 'flex';
    loadingNode.style.gap = '8px';
    loadingNode.style.alignItems = 'center';
    loadingNode.style.justifyContent = 'center';
    loadingNode.style.position = 'absolute';
    loadingNode.style.top = '0';
    loadingNode.style.left = '0';
    loadingNode.style.width = '100%';
    loadingNode.style.height = '100%';
    loadingNode.style.zIndex = '1000';
    loadingNode.style.backgroundColor = 'var(--compose-panel-background, var(--background-default, #f0f2f5))';
    loadingNode.style.borderRadius = '26px';
    let loadingText =globalAiTranslateConfig?.aiTranslationToggle==='ai' ?'AI翻译中':'翻译中';
    loadingNode.innerHTML = `
        <span style="color: #666; font-size: 12px; white-space: nowrap">  ${loadingText} </span>
        <div style="display: flex; gap: 2px;">
            <div style="width: 4px; height: 4px; border-radius: 50%; background: #666; animation: bounce 1.4s infinite;"></div>
            <div style="width: 4px; height: 4px; border-radius: 50%; background: #666; animation: bounce 1.4s infinite 0.2s;"></div>
            <div style="width: 4px; height: 4px; border-radius: 50%; background: #666; animation: bounce 1.4s infinite 0.4s;"></div>
        </div>
    `;

    // 添加动画样式
    const style = document.createElement('style');
    style.textContent = `
        @keyframes bounce {
            0%, 80%, 100% { transform: scale(0); }
            40% { transform: scale(1); }
        }
    `;
    document.head.appendChild(style);
    return loadingNode;
}

// 节点操作函数
function operationNode(action, node, parentNode = undefined) {
    if (!node) return;

    if (action === 'add' && parentNode) {
        parentNode.appendChild(node);
    } else if (action === 'remove') {
        node.remove();
    }
}

// 使元素可拖拽
function makeDraggable(element, handle) {
    let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
    const dragHandle = handle || element;

    dragHandle.onmousedown = dragMouseDown;
    dragHandle.style.cursor = 'move';

    function dragMouseDown(e) {
        e = e || window.event;
        // 如果点击的是关闭按钮，不触发拖拽
        if (e.target.innerHTML === '&times;') return;
        
        e.preventDefault();
        // 获取鼠标初始位置
        pos3 = e.clientX;
        pos4 = e.clientY;
        document.onmouseup = closeDragElement;
        // 鼠标移动时调用
        document.onmousemove = elementDrag;
    }

    function elementDrag(e) {
        e = e || window.event;
        e.preventDefault();
        // 计算新位置
        pos1 = pos3 - e.clientX;
        pos2 = pos4 - e.clientY;
        pos3 = e.clientX;
        pos4 = e.clientY;
        
        // 设置元素的新位置
        const newTop = (element.offsetTop - pos2);
        const newLeft = (element.offsetLeft - pos1);
        
        element.style.top = newTop + "px";
        element.style.left = newLeft + "px";
        
        // 清除可能干扰的样式
        element.style.transform = 'none';
        element.style.bottom = 'auto';
        element.style.margin = '0';
    }

    function closeDragElement() {
        // 停止移动时清除监听
        document.onmouseup = null;
        document.onmousemove = null;
    }
}

// 获取本地语言 (用户母语，接收消息的目标语言)
function getLocalLanguage() {
    console.log('接收目前', globalConfig?.receiveTargetLang);
     
    return globalConfig?.receiveTargetLang || localStorage.getItem('localLanguage') || 'zh';
}

// 获取目标语言 (对方语言，发送消息的目标语言)
function getTargetLanguage() {
    return globalConfig?.sendTargetLang || localStorage.getItem('targetLanguage') || 'en';
}

/**
 * 强力滚动聊天区域到底部
 * 策略：优先点击 WhatsApp 原生的"滚动到底部"按钮，其次 scrollIntoView 最后一条消息
 * 因为 WhatsApp 使用虚拟滚动列表，手动设 scrollTop 会被其内部逻辑覆盖
 */
let _scrollAggressiveTimer = null;
function scrollChatToBottomAggressive() {
    // 清除上一次的定时器（快速连续切换联系人时防堆积）
    if (_scrollAggressiveTimer) {
        clearInterval(_scrollAggressiveTimer);
        _scrollAggressiveTimer = null;
         
    }

    function doScroll() {
        // 策略1：点击 WhatsApp 原生的 "滚动到底部" 按钮（最可靠）
        const scrollDownBtn = document.querySelector('[data-testid="chat-composer-scroll-to-bottom"]') ||
                              document.querySelector('span[data-icon="chevron-down"]')?.closest('button') ||
                              document.querySelector('span[data-icon="chevron-down"]')?.closest('[role="button"]') ||
                              document.querySelector('._1ZMSM') || // WhatsApp 旧版类名
                              document.querySelector('button > span[data-icon="chevron-down"]')?.parentElement;
        
        if (scrollDownBtn) {
            scrollDownBtn.click();
            console.log('📜 [Scroll] 已点击 WhatsApp 原生滚动到底部按钮');
            return true;
        }

        // 策略2：找到最后一条消息，调用 scrollIntoView（兼容虚拟列表）
        const allMessages = document.querySelectorAll('#main .message-in, #main .message-out');
        if (allMessages.length > 0) {
            const lastMsg = allMessages[allMessages.length - 1];
            lastMsg.scrollIntoView({ behavior: 'instant', block: 'end' });
            console.log('📜 [Scroll] 已通过 scrollIntoView 滚动到最后一条消息');
           
            return true;
        }

        // 策略3：传统 scrollTop 兜底
        const mainEl = document.querySelector('#main');
        if (mainEl) {
            const allDivs = mainEl.querySelectorAll('div');
            for (const div of allDivs) {
                const style = window.getComputedStyle(div);
                if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && div.scrollHeight > div.clientHeight + 50) {
                    div.scrollTop = div.scrollHeight;
                    console.log('📜 [Scroll] 已通过 scrollTop 兜底滚动');
                    return true;
                }
            }
        }
        return false;
    }

    // 延迟 300ms 开始（等 WhatsApp 加载新联系人的会话面板）
    setTimeout(() => {
        // 创建一个函数用于停止强力滚动逻辑并清理监听器
        const stopAggressive = () => {
            if (_scrollAggressiveTimer) {
                console.log('🛑 [Scroll] 检测到用户交互，停止强力滚动定时器');
                clearInterval(_scrollAggressiveTimer);
                _scrollAggressiveTimer = null;
            }
            // 移除所有相关的交互监听器
            const mainEl = document.querySelector('#main');
            if (mainEl) {
                mainEl.removeEventListener('wheel', stopAggressive);
                mainEl.removeEventListener('mousedown', stopAggressive);
                mainEl.removeEventListener('touchstart', stopAggressive);
            }
        };

        // 绑定手动交互监听器：只要用户开始滑、点、摸，就停掉置底行为
        const mainEl = document.querySelector('#main');
        if (mainEl) {
            mainEl.addEventListener('wheel', stopAggressive, { passive: true });
            mainEl.addEventListener('mousedown', stopAggressive, { passive: true });
            mainEl.addEventListener('touchstart', stopAggressive, { passive: true });
        }

        doScroll();

        // 每 200ms 再尝试一次，持续 1.5 秒
        let elapsed = 0;
        _scrollAggressiveTimer = setInterval(() => {
            elapsed += 200;
            // 如果已经被外部或交互清除，则直接退出循环
            if (!_scrollAggressiveTimer) return;

            doScroll();

            if (elapsed >= 1500) {
                stopAggressive(); // 自然结束也清理监听器
            }
        }, 200);
    }, 300);
}

// 监控主节点
function monitorMainNode() {
    const observer = new MutationObserver((mutationsList, observer) => {
        for (let mutation of mutationsList) {
            if (mutation.type === 'childList') {
                const mainNode = document.getElementById('pane-side');
                if (mainNode) {
                    observer.disconnect();
                    observePaneSide(mainNode);
                    getLanguageList();
                    syncGlobalConfig(); // 初始同步
                     MediaInterceptor.init()
                    // 【性能优化】已迁移至 IPC 事件通知，移除 10s 轮询定时器
                    // setSafeInterval('syncGlobalConfig', syncGlobalConfig, 10000); // 每10秒同步一次
                    setSafeInterval('mainLoop', () => {
                        processMessageList();
                        processImageMessageList();
                        processVoiceMessageList(); // 已包含语音，startVoiceMessageMonitor 不再重复
                        initSidebarResize();
                        startMonitor(); // 【性能优化】循环兜底检查输入框绑定
                    }, 2000); // 【性能优化】500ms → 2000ms，大幅减少 CPU 占用
                    setSafeInterval('injectAiToolbar', () => injectAiToolbar(), 5000); // 【性能优化】3000ms → 5000ms
                    startMediaPreviewMonitor();
                    startVoiceMessageMonitor(); // 启动语音消息监控
                    // 登录成功后延迟读取 WhatsApp 联系人 (等待 IndexedDB 同步完成)
                    setTimeout(() => fetchWhatsAppContacts(), 5000);
                    // 初始拉取重粉信息及设置定时更新
                    setTimeout(() => fetchHeavyFansData(), 5000);
                    setSafeInterval('fetchHeavyFansData', fetchHeavyFansData, 60000); // 1 分钟拉取一次重粉名单
                    // setInterval(() => {
                    //     monitorNewContactPanel();
                    //     monitorMyProfile(); // 监控个人信息抓取自己号码
                    // }, 1000);
                    break;
                }
            }
        }
    });
    observer.observe(document.body, { childList: true, subtree: true });


    function observePaneSide(paneSideNode) { 
        const observer = new MutationObserver((mutationsList) => {
            mutationsList.forEach(mutation => {
                if (mutation.type === 'attributes' && mutation.attributeName === 'aria-selected') {
                    const targetNode = mutation.target;
                    if (targetNode.getAttribute('aria-selected') === 'true') {
                        // 1. 立即获取一次 ID (优先从当前点击的列表项识别)
                        const rawChatId = getChatIdFromNode(targetNode) || getCurrentChatId();
                        const initialChatId = formatSessionId(rawChatId);
                        window._chat365_state.currentChatId = initialChatId;
                        console.log('📬 [Session] 切换到会话 (精准同步):', initialChatId);

                        window.electronAPI.ipcRenderer.send('chat-id-change', {
                            chatId: initialChatId
                        });

                        // 切换联系人时立即同步翻译配置 (传入明确 ID 避免竞态)
                        syncGlobalConfig(rawChatId);

                        // 2. 延迟 300ms 再次验证 (此时 Header 头部通常已加载完成，可获取更准确的号码)
                        setTimeout(() => {
                            const refinedId = formatSessionId(getCurrentChatId());
                            if (refinedId !== '' && refinedId !== initialChatId) {
                                console.log('🔄 [Session] 修正会话 ID (Header 已更新):', refinedId);
                                window._chat365_state.currentChatId = refinedId;
                                
                                // ID 修正后，重新发送通知并刷新配置
                                window.electronAPI.ipcRenderer.send('chat-id-change', {
                                    chatId: refinedId
                                });
                                syncGlobalConfig();
                                startMonitor(); // ID 修正后再次尝试绑定
                            }
                        }, 300);

                        removeLoadingNode();
                        startMonitor();
                        addTranslateButtonWithSelect();

                        // 切换联系人立即触发一次消息列表处理，确保历史记录同步加载
                        processMessageList();

                        // 刷新 AI 边栏配置 (如果已存在则重新渲染，否则由后续逻辑注入)
                        const toolbar = document.getElementById('chat365-ai-toolbar');
                        if (toolbar && typeof injectAiToolbar === 'function') {
                            injectAiToolbar(); 
                        }

                        // 强制滚动到底部（独立于 processMessageList 的异步翻译完成时机）
                        scrollChatToBottomAggressive();
                    }
                }
            });
        });

        observer.observe(paneSideNode, { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });

        // --- 核心修复：增加点击监听，解决“点击已选中会话”不触发 MutationObserver 的问题 ---
        paneSideNode.addEventListener('click', (e) => {
            const targetNode = e.target.closest('div[aria-selected]');
            if (targetNode && targetNode.getAttribute('aria-selected') === 'true') {
                const rawChatId = getChatIdFromNode(targetNode) || getCurrentChatId();
                const initialChatId = formatSessionId(rawChatId);
                console.log('📬 [Session] 手动点击会话同步:', initialChatId);
                
                window._chat365_state.currentChatId = initialChatId;
                window.electronAPI.ipcRenderer.send('chat-id-change', {
                    chatId: initialChatId
                });
            }
        }, true);
    }

    // 处理消息列表翻译 - 只翻译对方发送的接收消息（英文 -> 中文）
    async function processMessageList() {
        const state = window._chat365_state;
        if (state.isProcessingLock) return;
        
        state.isProcessingLock = true;
        try {
            // 恢复发送消息的历史显示（包含原文/译文的双向还原与 API 补偿）
            await restoreSentMessageHistory();
            // 补充恢复发送消息的译文与图标（针对手动场景和补全）
            await restoreSentMessageTranslations();
            // 新增：恢复接收消息的历史显示（从缓存中还原已有的翻译结果）
            await restoreReceivedMessageHistory();
            
            // 全局接收自动翻译开关的提前返回，以便即使关闭自动翻译也能添加手动翻译图标
            if (!globalConfig?.receiveAutoTranslate) {
                return;
            }

            // 直接查找接收消息中的文本 span (包括已处理的，用于复用检查)
            // 放宽限制，只要是在 message-in 内并且有 dir 属性的 span 都算，以防结构变化导致遗漏
            let incomingMessages = document.querySelectorAll(`
                .message-in .copyable-text span[dir],
                .message-in .selectable-text span[dir],
                .message-in span[dir="ltr"], 
                .message-in span[dir="rtl"]
            `);
            if (incomingMessages.length > 0) {
                // console.log('📨 扫描接收消息，找到数量:', incomingMessages.length);
            }
            
            // 采用逆序遍历：由新到旧优先处理最新消息
            for (let i = incomingMessages.length - 1; i >= 0; i--) {
                let span = incomingMessages[i];
                
                // 排除引用消息区域：
                // 1. 之前基于 class 和 testid 的规则
                // 2. 引用消息通常整体包裹在一个可点击的 button 内 (role="button")
                // 3. aria-label 包含 Quoted, 引用 等多语言关键字
                if (span.closest('[data-testid="msg-meta"], .msg-meta, [data-testid*="quoted"], [class*="quoted"],[class*="Quoted"], .quoted-mention, [data-testid="msg-quoted"], [aria-label*="uoted"], [aria-label*="引用"], [aria-label*="Responder"], [role="button"]')) {
                    continue;
                }
                // 1. 深度复用检查
                checkAndResetReusedNode(span);
                
                // 2. 如果已经处理过（且节点内容未变），则跳过
                // 但 failed 状态允许重试
                const existingStatus = span.getAttribute('data-translate-status');
                if (existingStatus && existingStatus !== 'failed' && span.querySelector('.translation-result, .translate-icon-btn')) {
                    continue;
                }
                // 重试 failed 状态：清理旧的手动翻译图标
                if (existingStatus === 'failed') {
                    span.querySelectorAll('.translate-icon-btn').forEach(el => el.remove());
                    span.removeAttribute('data-translate-status');
                }
                
                if (span.querySelector('.translation-result')) {
                    span.setAttribute('data-translate-status', 'already-has-translation');
                    continue;
                }
                
                let msg = span.textContent.trim();
                if (!msg || msg.length < 2) {
                    span.setAttribute('data-translate-status', 'skipped-short');
                    continue;
                }
                
                if (span.closest('[data-translate-status]')) {
                    continue;
                }
                
                const msgKey = msg.substring(0, 100);
                
                console.log('📩 优先处理最新接收消息:', msg.substring(0, 50));
                await processMessageTranslation(span, msgKey);
            }
        } catch (e) {
            console.error('❌ 处理消息列表异常:', e);
        } finally {
            state.isProcessingLock = false;
        }
    }

    // 翻译接收的消息（英文 -> 中文）
    async function processMessageTranslation(span, msgKey) {
        const state = window._chat365_state;
        let msg = span.textContent.trim();
        if (!msg) return;
        
        if (msg.length < 2) {
            span.setAttribute('data-translate-status', 'skipped-short');
            return;
        }

        // 立即尝试从缓存获取 (不被 Set 锁阻塞)
        try {
            const fromLang = getTargetLanguage(); // 英文
            const toLang = getLocalLanguage(); // 中文
            
            let translatedText = await getTranslationCache(msg, fromLang, toLang);
            let isFromCache = false;

            if (translatedText) {
                isFromCache = true;
                console.log('✅ 接收消息翻译命中缓存:', msg.substring(0, 30));
            } else if (globalConfig?.receiveAutoTranslate) {
                // 仅在开启自动翻译时调用 API，此时才需要进行“并发锁”检查
                if (state.processingMessages.has(msgKey)) {
                    return; 
                }
                
                state.processingMessages.add(msgKey);
                
                console.log('🌐 缓存未命中，调用翻译API:', fromLang, '->', toLang);
                const result = await translateTextAPI(msg, fromLang, toLang);
                
                if (result && result.success && result.data) {
                    translatedText = result.data;
                    // 保存到缓存
                    await saveTranslationCache(msg, translatedText, fromLang, toLang);
                } else if (result && !result.success) {
                    console.warn('❌ 消息自动翻译失败:', result.msg);
                    // 自动翻译失败，后续会添加手动图标
                }
            }

            if (translatedText && normalizeText(translatedText) !== normalizeText(msg)) {
                // 标记状态
                span.setAttribute('data-translate-status', isFromCache ? 'cached' : 'translated');
                // 统一渲染译文：B 端扫描历史时命中缓存或自动异步补偿均走此逻辑
                renderAdditionalTextBelow(span, translatedText, 'translation-result');
                console.log(isFromCache ? '✅ 缓存译文已显示' : '✅ 翻译结果已显示');
            } else {
                // 如果没有译文（因开关关闭、缓存缺失或 API 失败），则添加手动翻译图标
                span.setAttribute('data-translate-status', 'manual-available');
                addManualTranslateIconToReceivedMessage(span, msg);
                console.log('ℹ️ 消息未自动翻译，已添加手动翻译图标');
            }
        } catch (error) {
            span.setAttribute('data-translate-status', 'failed');
            console.error('❌ 消息翻译处理异常:', error);
            // 异常情况下也尝试添加手动图标
            addManualTranslateIconToReceivedMessage(span, msg);
        } finally {
            // 处理完成后从Set中移除
            state.processingMessages.delete(msgKey);
        }
    }

    /**
     * 恢复接收消息的历史显示 (核心：从缓存 IDB 匹配)
     * 无论接收自动翻译开关是否开启，只要缓存中有，就应该显示
     * 如果缓存没有但开启了自动翻译，则后台异步补偿
     */
    async function restoreReceivedMessageHistory() {
        try {
            // 查找接收消息 (执行复用检测) 
            // 关键：限定在 .copyable-text 或 .selectable-text 容器内，彻底规避元数据(msg-meta)
            const incomingMessages = document.querySelectorAll(`
                .message-in .copyable-text span[dir],
                .message-in .selectable-text span[dir]
            `); 
            if (incomingMessages.length === 0) return;

            const fromLang = getTargetLanguage(); // 对方语言 (通常是英文)
            const toLang = getLocalLanguage();    // 母语 (通常是中文)
            const state = window._chat365_state;

            for (let i = incomingMessages.length - 1; i >= 0; i--) {
                const span = incomingMessages[i];
                
                // 排除元数据和引用消息
                if (span.closest('[data-testid="msg-meta"], .msg-meta, [data-testid*="quoted"], [class*="quoted"], .quoted-mention, [data-testid="msg-quoted"], [aria-label*="uoted"], [aria-label*="引用"], [aria-label*="Responder"], [role="button"]')) {
                    continue;
                }



                // 节点复用检查
                checkAndResetReusedNode(span);


                // 简化跳过逻辑：只要处理过就跳过，但 failed 状态允许重试
                const existingStatus = span.getAttribute('data-translate-status');
                if (existingStatus && existingStatus !== 'failed') {
                    continue;
                }
                // 重试 failed 状态：清理旧的手动翻译图标
                if (existingStatus === 'failed') {
                    span.querySelectorAll('.translate-icon-btn').forEach(el => el.remove());
                    span.removeAttribute('data-translate-status');
                }
                
                const msg = span.textContent.trim();
                if (!msg || msg.length < 2) {
                    span.setAttribute('data-translate-status', 'skipped-short');
                    continue;
                }

                // 标记已进入处理流程，防止下一次扫描重叠
                span.setAttribute('data-translate-status', 'processing');

                // 1. 尝试从缓存获取
                const translatedText = await getTranslationCache(msg, fromLang, toLang);
                if (translatedText && normalizeText(translatedText) !== normalizeText(msg)) {
                    // 二次防重：检查是否已经存在翻译条 (针对极速滚动或 DOM 更新滞后)
                    if (span.querySelector('.translation-result')) {
                        span.setAttribute('data-translate-status', 'already-exists');
                        continue;
                    }
                    span.setAttribute('data-translate-status', 'cached');
                    renderAdditionalTextBelow(span, translatedText, 'translation-result');
                } 

                // 2. 缓存未命中的异步补偿逻辑 (仅在开启自动翻译时)
                else if (globalConfig?.receiveAutoTranslate) {
                    const msgKey = msg.substring(0, 100);
                    if (state.processingMessages.has(msgKey)) continue;

                    // 异步调用翻译并追加 (不阻塞循环)
                    (async () => {
                        state.processingMessages.add(msgKey);
                        try {
                           console.log('接收自动翻译', msg);
                           
                            const result = await translateTextAPI(msg, fromLang, toLang);
                            if (result && result.success && result.data) {
                                // 查重复：API 归来后再次检查节点是否仍在页面上且未被处理
                                if (span.isConnected && !span.querySelector('.translation-result')) {
                                    span.setAttribute('data-translate-status', 'translated-async');
                                    renderAdditionalTextBelow(span, result.data, 'translation-result');
                                    await saveTranslationCache(msg, result.data, fromLang, toLang);
                                }
                            } else {
                                // 翻译失败也标记为结束，由下一次复用逻辑重置
                                span.setAttribute('data-translate-status', 'failed');
                                addManualTranslateIconToReceivedMessage(span, msg);
                            }
                        } finally {
                            state.processingMessages.delete(msgKey);
                        }
                    })();
                } else {
                    // 既无缓存也未开启自动翻译
                    span.setAttribute('data-translate-status', 'no-action');
                    if (!span.querySelector('.translate-icon-btn')) {
                        addManualTranslateIconToReceivedMessage(span, msg);
                    }
                }
            }
        } catch (error) {
            console.error('❌ 恢复接收消息历史异常:', error);
        }
    }



    // ==========================================================
    // 侧边栏拉伸功能 (轮询式注入 - 更兼容且可靠)
    // ==========================================================
    function initSidebarResize() {
        const side = document.querySelector('#side') || document.querySelector('[data-testid="side-panel"]');
        const asgw = document.querySelector('._aigw.xwfak60');
        
        if (!side) return;

        // 取包含 header + #side 的公共父容器（._aigw 或其等价元素）
        const wrapper = side.parentElement;
        if (!wrapper) return;

        // 1. 持久化应用宽度：直接设置父容器宽度
        const savedWidth = localStorage.getItem('whatsapp_side_width');
        // 默认设置为 450px 以匹配截图需求，如果有保存则用保存的
        const widthToApply = savedWidth || '450px';
        
        // 设置容器样式，确保其右边框作为唯一的侧边栏边缘
        wrapper.style.setProperty('width', widthToApply, 'important');
        wrapper.style.setProperty('flex', 'none', 'important');
        wrapper.style.setProperty('min-width', '0', 'important');
        wrapper.style.setProperty('border-right', '1px solid rgba(134,150,160,0.15)', 'important');
        wrapper.style.setProperty('position', 'relative', 'important');
        if (asgw) asgw.style.setProperty('max-width', widthToApply);
        // 强制所有子元素（Header 和 #side）充满父容器，消除重影边框
        const children = wrapper.children;
        for (let child of children) {
            child.style.setProperty('width', '100%', 'important');
            child.style.setProperty('border-right', 'none', 'important');
        }
        side.style.setProperty('width', '100%', 'important');
        side.style.setProperty('border-right', 'none', 'important');

        const iconId = 'side-resize-trigger-btn';
        if (document.getElementById(iconId)) return; // 已存在

        // 2. 寻找头部和三点菜单按钮
        const header = wrapper.querySelector('header') || document.querySelector('header');
        if (!header) return;

        const menuBtn = header.querySelector('[data-testid="menu"]') || 
                        header.querySelector('[data-icon="menu"]')?.closest('[role="button"]') ||
                        header.querySelector('button[aria-label*="菜单"]') ||
                        header.querySelector('button[aria-label*="Menu"]');

        let iconsContainer = menuBtn?.parentElement;
        if (!iconsContainer) {
            iconsContainer = header.querySelector('span[data-icon]')?.closest('div')?.parentElement || header;
        }

        // 强行设置容器为水平 flex 布局，确保图标水平排列
        if (iconsContainer && iconsContainer !== header) {
            iconsContainer.style.setProperty('display', 'flex', 'important');
            iconsContainer.style.setProperty('flex-direction', 'row', 'important');
            iconsContainer.style.setProperty('align-items', 'center', 'important');
            iconsContainer.style.setProperty('justify-content', 'flex-end', 'important');
        }

        // 3. 注入图标
        const iconBtn = document.createElement('div');
        iconBtn.id = iconId;
        iconBtn.title = '拖动调整宽度';
        iconBtn.innerHTML = `
            <svg width="20" height="20" viewBox="0 0 24 24" fill="#54656f">
                <rect x="11.25" y="4" width="1.5" height="16" rx="0.75" />
                <path d="M8 8l-5 4 5 4V8z" />
                <path d="M16 8l5 4-5 4V8z" />
            </svg>
        `;
        iconBtn.style.cssText = `
            cursor: col-resize;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 32px;
            height: 32px;
            border-radius: 50%;
            transition: background 0.2s;
            flex-shrink: 0;
            margin-left: 2px;
            vertical-align: middle;
            -webkit-app-region: no-drag;
        `;
        
        iconBtn.onmouseover = () => { iconBtn.style.background = 'rgba(0,0,0,0.06)'; };
        iconBtn.onmouseout = () => { if (!window._isResizing) iconBtn.style.background = 'transparent'; };

        iconBtn.onmousedown = (e) => {
            e.preventDefault(); e.stopPropagation();
            window._isResizing = true;
            window._resizeStartX = e.clientX;
            // 以 wrapper 的当前宽度为起点
            window._resizeStartWidth = wrapper.offsetWidth;
            document.body.style.cursor = 'col-resize';
            document.body.style.userSelect = 'none';
            iconBtn.style.background = 'rgba(37, 211, 102, 0.15)';
        };

        // 插在三点菜单后面，或者容器末尾
        if (menuBtn && menuBtn.nextSibling && menuBtn.parentElement === iconsContainer) {
            iconsContainer.insertBefore(iconBtn, menuBtn.nextSibling);
        } else {
            iconsContainer.appendChild(iconBtn);
        }

        // 4. 全局拖动逻辑 (只绑定一次)
        if (!window._resizeEventsBound) {
            window._resizeEventsBound = true;

            document.addEventListener('mousemove', (e) => {
                if (!window._isResizing) return;
                const width = window._resizeStartWidth + (e.clientX - window._resizeStartX);
                if (width < 200 || width > 900) return;
                // 调整公共父容器宽度，header + #side 自动同步
                const s = document.querySelector('#side') || document.querySelector('[data-testid="side-panel"]');
                const w = s?.parentElement;
                const asgw = document.querySelector('._aigw.xwfak60');
                
                if (w) {
                    w.style.setProperty('width', width + 'px', 'important');
                    w.style.setProperty('flex', 'none', 'important');
                    w.style.setProperty('min-width', '0', 'important');
                    w.style.setProperty('border-right', '1px solid rgba(134,150,160,0.15)', 'important');
                    if (asgw) asgw.style.setProperty('max-width', width + 'px', 'important');
                    // 强制内部所有子元素同步填充父容器并移除冗余边框
                    const children = w.children;
                    for (let child of children) {
                        child.style.setProperty('width', '100%', 'important');
                        child.style.setProperty('border-right', 'none', 'important');
                    }
                    if (s) {
                        s.style.setProperty('width', '100%', 'important');
                        s.style.setProperty('border-right', 'none', 'important');
                    }
                }
            });

            document.addEventListener('mouseup', () => {
                if (window._isResizing) {
                    window._isResizing = false;
                    document.body.style.cursor = '';
                    document.body.style.userSelect = '';
                    const b = document.getElementById(iconId);
                    if (b) b.style.background = 'transparent';
                    // 保存 wrapper 的宽度
                    const s = document.querySelector('#side') || document.querySelector('[data-testid="side-panel"]');
                    const w = s?.parentElement;
                    if (w) localStorage.setItem('whatsapp_side_width', w.style.width);
                }
            });
        }
    }

    /**
     * 为接收到的消息添加手动翻译图标
     * @param {HTMLElement} span - 消息文本 span
     * @param {string} originalText - 原始文本
     */
    function addManualTranslateIconToReceivedMessage(span, originalText) {
        if (span.querySelector('.translate-icon-btn')) return;

        const iconContainer = document.createElement('span');
        iconContainer.className = 'translate-icon-btn';
        iconContainer.style.cssText = `
            display: inline-flex;
            align-items: center;
            margin-left: 5px;
            vertical-align: middle;
            cursor: pointer;
            color: #25D366;
            position: relative;
            z-index: 10;
        `;
        iconContainer.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M5 8l6 6"></path>
            <path d="M4 14l6-6 2-3"></path>
            <path d="M2 5h12"></path>
            <path d="M7 2h1"></path>
            <path d="M22 22l-5-10-5 10"></path>
            <path d="M14 18h6"></path>
        </svg>`;

        iconContainer.onclick = async (e) => {
            e.stopPropagation();
            
            // 旋转动画
            iconContainer.style.transition = 'transform 0.5s ease';
            iconContainer.style.transform = 'rotate(360deg)';
            
            // 加载指示器
            let localLoadingNode = document.createElement('span');
            localLoadingNode.className = 'translation-loading';
            localLoadingNode.style.cssText = `
                display: flex;
                font-size: 12px;
                color: #8696a0;
                border-top: 1px dashed #ccc;
                padding-top: 5px;
                margin-top: 5px;
                align-items: center;
                gap: 6px;
            `;
            localLoadingNode.innerHTML = `
                <span>翻译中</span>
                <div style="display: flex; gap: 3px;">
                    <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite;"></div>
                    <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.2s;"></div>
                    <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.4s;"></div>
                </div>
            `;
            
            // 确保动画样式存在
            if (!document.getElementById('translation-loading-animation')) {
                const style = document.createElement('style');
                style.id = 'translation-loading-animation';
                style.textContent = `
                    @keyframes bounce {
                        0%, 80%, 100% { transform: scale(0); }
                        40% { transform: scale(1); }
                    }
                `;
                document.head.appendChild(style);
            }
            
            span.appendChild(localLoadingNode);
            
            const fromLang = getTargetLanguage();
            const toLang = getLocalLanguage();
            try {
                const res = await translateTextAPI(originalText, fromLang, toLang);
                
                if (res && res.success && res.data) {
                    let translationNode = span.querySelector('.translation-result');
                    if (!translationNode) {
                        translationNode = document.createElement('span');
                        translationNode.className = 'translation-result';
                        translationNode.style.cssText = `
                            display: block;
                            font-size: 13px;
                            color: #25D366;
                            border-top: 1px dashed #ccc;
                            padding-top: 5px;
                            margin-top: 5px;
                            font-style: italic;
                        `;
                        span.appendChild(document.createElement('br'));
                        span.appendChild(translationNode);
                    }
                    translationNode.textContent = res.data;
                    span.setAttribute('data-translate-status', 'translated');
                    await saveTranslationCache(originalText, res.data, fromLang, toLang);
                }
            } catch (error) {
                console.error('❌ 手动翻译失败:', error);
            } finally {
                if (localLoadingNode && localLoadingNode.parentNode) {
                    localLoadingNode.remove();
                }
                setTimeout(() => {
                    iconContainer.style.transition = 'none';
                    iconContainer.style.transform = 'rotate(0deg)';
                }, 500);
            }
        };

        const translationNode = span.querySelector('.translation-result');
        if (translationNode) {
            translationNode.appendChild(iconContainer);
        } else {
            span.appendChild(iconContainer);
        }
    }
}

// 添加翻译按钮及语言选择下拉框
function addTranslateButtonWithSelect() {
    let targetNode = document.querySelector('footer')?.firstChild?.firstChild?.firstChild?.firstChild?.firstChild;
    if (!targetNode) {
        console.error('未找到目标节点');
        return;
    }

    // 避免重复添加
    if (document.getElementById('fromImageLang')) return;

    // 创建容器
    const container = document.createElement('div');
    container.id = 'imageLangSelectionContainer';
    container.style.cssText = `
        display: flex;
        align-items: center;
        gap: 4px;
        margin: 0 5px;
       display:none;
    `;

    // 来源语言
    const { wrapper: fromWrapper, select: fromSelect } = createStyledSelectFooter('fromImageLangSelect', '来源:', fromImageLang);
    fromSelect.id = 'fromImageLang';
    fromSelect.onchange = (e) => { 
        fromImageLang = e.target.value;
        syncAllImageLangSelects('from', e.target.value);
    };

    // 箭头
    const arrow = document.createElement('span');
    arrow.textContent = '→';
    arrow.style.cssText = 'font-size: 12px; color: #8696a0; margin: 0 2px;';

    // 目标语言
    const { wrapper: targetWrapper, select: targetSelect } = createStyledSelectFooter('targetImageLangSelect', '目标:', targetImageLang);
    targetSelect.id = 'targetImageLang';
    targetSelect.onchange = (e) => { 
        targetImageLang = e.target.value;
        syncAllImageLangSelects('target', e.target.value);
    };

    container.appendChild(fromWrapper);
    container.appendChild(arrow);
    container.appendChild(targetWrapper);

    // 辅助函数：创建样式一致的下拉框
    function createStyledSelectFooter(className, labelText, defaultVal) {
        const wrapper = document.createElement('div');
        wrapper.style.cssText = 'display: flex; align-items: center; gap: 3px;';
        
        const label = document.createElement('span');
        label.textContent = labelText;
        label.style.cssText = 'font-size: 11px; color: #667781;';
        
        const select = document.createElement('select');
        select.className = className;
        select.style.cssText = `
            border: 1px solid rgba(0,0,0,0.08);
            border-radius: 6px;
            padding: 2px 4px;
            font-size: 11px;
            outline: none;
            background: #f0f2f5;
            cursor: pointer;
            color: #111b21;
        `;
        select.value = defaultVal;
        
        wrapper.appendChild(label);
        wrapper.appendChild(select);
        return { wrapper, select };
    }

    // 插入到翻译按钮前面 (当前 targetNode 是 flex 容器)
    targetNode.appendChild(container);

    // 填充数据
    populateLanguageSelects();

    // 创建按钮
    const button = document.createElement('button');
    button.id = 'footerTranslateButton';
    button.innerHTML = `🌐`;
    button.title = '图片翻译设置';
    button.style.cssText = `
        background: none;
        border: none;
        font-size: 20px;
        cursor: pointer;
        padding: 5px;
        margin: 0 5px;
        display: flex;
        align-items: center;
        justify-content: center;
        display:none;
    `;

    button.addEventListener('click', function() {
        window.electronAPI.showNotification({
            message: `当前图片翻译设置: ${fromSelect.options[fromSelect.selectedIndex].text} → ${targetSelect.options[targetSelect.selectedIndex].text}`,
            type: 'is-info'
        });
    });

    targetNode.appendChild(button);
}

// --- 图片翻译功能 ---

function processImageMessageList() {
    const imageMessages = document.querySelectorAll('.message-in img, .message-out img');
    imageMessages.forEach(img => {
        // 排除头像、表情和已处理的小图
        // 增加对 [data-testid="profile-photo"], [data-testid="chat-avatar"] 以及头像常见路径 /pp? 的排除
        const alt = img.getAttribute('alt') || '';
        const title = img.getAttribute('title') || '';
        if (img.naturalWidth > 0 && img.naturalWidth < 33 || 
            img.closest('[data-testid="profile-photo"]') || 
            img.closest('[data-testid="chat-avatar"]') || 
            img.closest('[data-testid="attached-gif"]') || 
            img.closest('.selectable-text') || 
            img.src.includes('/pps?') ||
            img.src.includes('/pp?') ||
            alt.includes('Profile photo') || alt.includes('头像') ||
            title.includes('Profile photo') || title.includes('头像') ||
            img.classList.contains('_amlt')) return;
         
        const messageContainer = img.closest('.message-in') || img.closest('.message-out');   
        if (!messageContainer) return;

        // 核心修复：更健壮地排除语音消息容器（语音播放结束后可能 data-icon 会变化，所以使用更通用的选择器）
        const isVoice = !!messageContainer.querySelector('audio, [data-icon*="audio-"], [data-icon*="ptt-"], [aria-label*="Play voice message"], [aria-label*="播放语音消息"], [aria-label*="Download voice message"]');
        if (isVoice) return;

        const imgParent = img.closest('div[role="button"]') || img.parentNode;
        const parentLabel = imgParent && imgParent.getAttribute ? (imgParent.getAttribute('aria-label') || '') : '';
        if (parentLabel.includes('Profile photo') || parentLabel.includes('头像')) return;
        
        // 关键逻辑：使用 dataset 作为“已处理”的唯一标识，防止因为挂载点不同导致无限重复生成按钮
        if (!imgParent || img.dataset.hasTranslateBtn === 'true') return;
        img.dataset.hasTranslateBtn = 'true';

        // 强力清理：由于之前代码写错了层叠导致出现重复遗留 DOM，在这里顺便将其清理干净
        const parentNode = imgParent.parentNode;
        if (parentNode) {
            parentNode.querySelectorAll(':scope > .image-chat-translate-btn').forEach(el => el.remove());
        }
        imgParent.querySelectorAll('.image-chat-translate-btn').forEach(el => el.remove());
        
        // 设置父容器相对定位，以便按钮完全悬浮包裹在图片上
        const computedPos = getComputedStyle(imgParent).position;
        if (computedPos === 'static' || !computedPos) {
            imgParent.style.position = 'relative';
        }
        
        const btn = document.createElement('div');
        btn.className = 'image-chat-translate-btn';
        btn.innerHTML = `
            <span style="cursor: pointer; background: rgba(37, 211, 102, 0.85); color: white; padding: 4px 10px; border-radius: 15px; font-size: 12px; font-weight: 500; box-shadow: 0 2px 8px rgba(0,0,0,0.3); display: inline-flex; align-items: center; gap: 4px; transition: all 0.2s ease; user-select: none; backdrop-filter: blur(2px);">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l6 6"></path><path d="M4 14l6-6 2-3"></path><path d="M2 5h12"></path><path d="M7 2h1"></path><path d="M22 22l-5-10-5 10"></path><path d="M14 18h6"></path></svg>
                图片翻译
            </span>
        `;
        btn.style.cssText = `
            position: absolute;
            bottom:22px;
            right: 8px;
            z-index: 100;
            display: block;
        `;

        btn.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            translateImageInWhatsApp(img, messageContainer);
        };

        const span = btn.querySelector('span');
        span.onmouseover = () => { span.style.background = '#1da851'; span.style.transform = 'scale(1.05)'; };
        span.onmouseout = () => { span.style.background = 'rgba(37, 211, 102, 0.85)'; span.style.transform = 'scale(1)'; };
        
        // 必须注入到 imgParent 中，这样 absolute 才能相对于图片边界（div[role="button"]）进行悬浮！
        imgParent.appendChild(btn);
    });
}

function startMediaPreviewMonitor() {
    const observer = new MutationObserver(() => {
        const dialog = document.querySelector('div[data-animate-media-viewer="true"]');
        // console.log('dialog', dialog);
        
        if (dialog) {
            const previewImg = dialog.querySelector('img[src^="blob:"]');
            if (previewImg && previewImg.naturalWidth > 100 && !document.querySelector('#image-translate-btn')) {
                addTranslateButtonToPreview(previewImg, dialog );
            }
        }
    });
    observer.observe(document.body, { childList: true, subtree: true });
}

function addTranslateButtonToPreview(imgElement, dialog) {
    if (document.querySelector('#image-translate-container')) return;

    // 智能默认值判断
    // 优先通过对话框或消息容器判断是发送还是接收
    const isIncoming = !!(imgElement.closest('.message-in') || 
                         document.querySelector('.message-in img[src="' + imgElement.src + '"]') ||
                         // 兜底：如果无法确定，根据全局配置或默认逻辑
                         (typeof lastPreviewedSource === 'undefined' ? false : true));
    console.log('isIncoming', isIncoming);
    
    // 设置初始全局变量
    if (isIncoming) {
        fromImageLang = 'en';
        targetImageLang = 'zh';
    } else {
        // 修改：即使是发送消息或预览图，也默认 en -> zh
        fromImageLang = 'en';
        targetImageLang = 'zh';
    }

    const container = document.createElement('div');
    container.id = 'image-translate-container';
    container.style.cssText = `
        position: fixed; 
        bottom: 35px; 
        right: 40px; 
        z-index: 10000;
        display: flex;
        align-items: center;
        gap: 16px;
        background: rgba(255, 255, 255, 0.88);
        backdrop-filter: blur(20px) saturate(180%);
        -webkit-backdrop-filter: blur(20px) saturate(180%);
        padding: 10px 24px;
        border-radius: 50px;
        box-shadow: 0 12px 40px rgba(0,0,0,0.15), 0 0 0 1px rgba(0,0,0,0.05);
        border: 1px solid rgba(255, 255, 255, 0.4);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    `;

    // 下拉框容器
    const langBox = document.createElement('div');
    langBox.style.cssText = `
        display: flex;
        align-items: center;
        gap: 12px;
    `;

    const createStyledSelect = (className, labelText, defaultVal) => {
        const wrapper = document.createElement('div');
        wrapper.style.cssText = `
            display: flex;
            align-items: center;
            gap: 6px;
            position: relative;
        `;
        
        const label = document.createElement('span');
        label.textContent = labelText;
        label.style.cssText = `
            font-size: 12px;
            color: #667781;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            width: 60px;
        `;
        
        // 隐藏的原生 select 用于数据存储和 populateLanguageSelects 兼容
        const select = document.createElement('select');
        select.className = className;
        // 提取 ID：去掉 Select 后缀，例如 fromImageLangSelect -> fromImageLang
        select.id = className.replace('Select', '');
        select.style.display = 'none';
        select.value = defaultVal;

        // 自定义触发按钮
        const trigger = document.createElement('div');
        trigger.style.cssText = `
            border: none;
            border-radius: 12px;
            padding: 6px 32px 6px 12px;
            font-size: 13px;
            background: #f0f2f5 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23667781' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E") no-repeat right 12px center;
            cursor: pointer;
            color: #111b21;
            font-weight: 600;
            transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
            min-width: 100px;
            box-shadow: inset 0 1px 2px rgba(0,0,0,0.03);
            user-select: none;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        `;
        trigger.textContent = '加载中...';

        // 自定义弹窗列表
        const listContainer = document.createElement('div');
        listContainer.style.cssText = `
            position: absolute;
            bottom: 130%;
            left: 66px;
            width: 180px;
            max-height: 420px;
            background: rgba(255, 255, 255, 0.9);
            backdrop-filter: blur(25px) saturate(190%);
            -webkit-backdrop-filter: blur(25px) saturate(190%);
            border-radius: 18px;
            box-shadow: 0 15px 50px rgba(0,0,0,0.18), 0 0 0 1px rgba(0,0,0,0.05);
            border: 1px solid rgba(255, 255, 255, 0.6);
            display: none;
            flex-direction: column;
            z-index: 10001;
            opacity: 0;
            transform: translateY(12px) scale(0.96);
            transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
            overflow: hidden;
        `;

        // 搜索框
        const searchBox = document.createElement('div');
        searchBox.style.cssText = `
            padding: 10px;
            border-bottom: 1px solid rgba(0,0,0,0.04);
            background: rgba(255,255,255,0.4);
            position: sticky;
            top: 0;
            z-index: 2;
        `;
        const searchInput = document.createElement('input');
        searchInput.placeholder = '搜索语言...';
        searchInput.style.cssText = `
            width: 100%;
            border: 1px solid rgba(0,0,0,0.05);
            background: #fdfdfd;
            border-radius: 10px;
            padding: 7px 10px;
            font-size: 13px;
            outline: none;
            color: #111b21;
            box-shadow: 0 2px 5px rgba(0,0,0,0.02);
        `;
        searchBox.appendChild(searchInput);

        const itemsWrapper = document.createElement('div');
        itemsWrapper.style.cssText = `
            padding: 6px;
            overflow-y: auto;
            flex: 1;
            display: flex;
            flex-direction: column;
            gap: 2px;
        `;

        const updateList = (filter = '') => {
            itemsWrapper.innerHTML = '';
            const filteredOptions = Array.from(select.options).filter(opt => 
                !filter || opt.textContent.toLowerCase().includes(filter.toLowerCase())
            );

            if (filteredOptions.length === 0) {
                const noResult = document.createElement('div');
                noResult.style.cssText = 'padding: 20px; text-align: center; color: #8696a0; font-size: 13px;';
                noResult.textContent = '无结果';
                itemsWrapper.appendChild(noResult);
                return;
            }

            filteredOptions.forEach(opt => {
                const isSelected = opt.value === select.value;
                const item = document.createElement('div');
                item.style.cssText = `
                    padding: 10px 14px;
                    font-size: 14px;
                    border-radius: 12px;
                    cursor: pointer;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    transition: all 0.2s ease;
                    color: ${isSelected ? '#25D366' : '#111b21'};
                    background: ${isSelected ? 'rgba(37, 211, 102, 0.1)' : 'transparent'};
                    font-weight: ${isSelected ? '700' : '500'};
                `;
                item.textContent = opt.textContent;

                if (isSelected) {
                    item.innerHTML += `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
                }

                item.onmouseover = () => {
                    item.style.background = isSelected ? 'rgba(37, 211, 102, 0.15)' : 'rgba(0,0,0,0.04)';
                    if (!isSelected) item.style.transform = 'translateX(4px)';
                };
                item.onmouseout = () => {
                    item.style.background = isSelected ? 'rgba(37, 211, 102, 0.1)' : 'transparent';
                    item.style.transform = 'translateX(0)';
                };

                item.onclick = (e) => {
                    e.stopPropagation();
                    select.value = opt.value;
                    select.dispatchEvent(new Event('change'));
                    updateUI();
                    closeList();
                };
                itemsWrapper.appendChild(item);
            });
        };

        const updateUI = () => {
            const selectedOpt = select.options[select.selectedIndex];
            trigger.textContent = selectedOpt ? selectedOpt.textContent : '选择语言';
            if (listContainer.style.display === 'flex') updateList(searchInput.value);
        };

        searchInput.oninput = (e) => updateList(e.target.value);

        const openList = () => {
            // 关闭所有正在打开的自定义弹窗
            document.querySelectorAll('.custom-popover-open').forEach(p => p._close());

            listContainer.style.display = 'flex';
            listContainer.classList.add('custom-popover-open');
            listContainer._close = closeList;
            
            updateList();

            requestAnimationFrame(() => {
                listContainer.style.opacity = '1';
                listContainer.style.transform = 'translateY(0) scale(1)';
            });

            setTimeout(() => searchInput.focus(), 100);
            
            // 自动滚动到当前选中的项
            const selected = itemsWrapper.querySelector('[style*="rgba(37, 211, 102, 0.1)"]');
            if (selected) selected.scrollIntoView({ block: 'center' });
        };

        const closeList = () => {
            listContainer.style.opacity = '0';
            listContainer.style.transform = 'translateY(12px) scale(0.96)';
            listContainer.classList.remove('custom-popover-open');
            setTimeout(() => {
                if (!listContainer.classList.contains('custom-popover-open')) {
                    listContainer.style.display = 'none';
                    searchInput.value = '';
                }
            }, 250);
        };

        trigger.onclick = (e) => {
            e.stopPropagation();
            if (listContainer.style.display === 'flex') closeList(); else openList();
        };

        document.addEventListener('click', (e) => {
            if (!listContainer.contains(e.target) && e.target !== trigger) closeList();
        });

        // 挂载更新钩子给 populateLanguageSelects 使用
        select._updateCustomUI = updateUI;

        listContainer.appendChild(searchBox);
        listContainer.appendChild(itemsWrapper);
        wrapper.appendChild(label);
        wrapper.appendChild(trigger);
        wrapper.appendChild(listContainer);
        wrapper.appendChild(select);
        return { wrapper, select };
    };

    // 来源语言
    const { wrapper: fromWrapper, select: fromSelect } = createStyledSelect('fromImageLangSelect', '来源', fromImageLang);
    fromSelect.onchange = (e) => { 
        fromImageLang = e.target.value;
        syncAllImageLangSelects('from', e.target.value);
    };

    // 箭头
    const arrow = document.createElement('div');
    arrow.innerHTML = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#25D366" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
            <line x1="5" y1="12" x2="19" y2="12"></line>
            <polyline points="12 5 19 12 12 19"></polyline>
        </svg>
    `;
    arrow.style.cssText = 'display: flex; align-items: center; opacity: 0.8;';

    // 目标语言
    const { wrapper: targetWrapper, select: targetSelect } = createStyledSelect('targetImageLangSelect', '目标', targetImageLang);
    targetSelect.onchange = (e) => { 
        targetImageLang = e.target.value;
       console.log('选中目标语音', e.target.value);
       
        
        syncAllImageLangSelects('target', e.target.value);
    };

    langBox.appendChild(fromWrapper);
    langBox.appendChild(arrow);
    langBox.appendChild(targetWrapper);

    // 翻译按钮
    const btn = document.createElement('div');
    btn.innerHTML = `
        <div style="cursor: pointer; background: linear-gradient(135deg, #25D366 0%, #128C7E 100%); color: white; padding: 10px 24px; border-radius: 30px; font-size: 14px; font-weight: 700; display: flex; align-items: center; gap: 8px; transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1); user-select: none; box-shadow: 0 4px 15px rgba(37, 211, 102, 0.35); border: 1px solid rgba(255,255,255,0.15);">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l6 6"></path><path d="M4 14l6-6 2-3"></path><path d="M2 5h12"></path><path d="M7 2h1"></path><path d="M22 22l-5-10-5 10"></path><path d="M14 18h6"></path></svg>
            图片翻译
        </div>
    `;
    
    btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        translateImageInWhatsApp(imgElement);
    };

    const inner = btn.querySelector('div');
    inner.onmouseover = () => { 
        inner.style.transform = 'translateY(-2px) scale(1.02)'; 
        inner.style.boxShadow = '0 6px 20px rgba(37, 211, 102, 0.45)';
    };
    inner.onmouseout = () => { 
        inner.style.transform = 'translateY(0) scale(1)'; 
        inner.style.boxShadow = '0 4px 15px rgba(37, 211, 102, 0.35)';
    };

    container.appendChild(langBox);
    
    // 分割线
    const divider = document.createElement('div');
    divider.style.cssText = 'width: 1px; height: 28px; background: rgba(0,0,0,0.08); margin: 0 4px;';
    container.appendChild(divider);
    
    container.appendChild(btn);
    
    document.body.appendChild(container);

    // 填充数据并设置选中值
    populateLanguageSelects();
    // 补充设置值以确保智能默认生效
    setTimeout(() => {
        const f = container.querySelector('.fromImageLangSelect');
        const t = container.querySelector('.targetImageLangSelect');
        if (f) f.value = fromImageLang;
        if (t) t.value = targetImageLang;
    }, 50);

    const closeMonitor = setInterval(() => {
        if (!imgElement.isConnected || !document.querySelector('img[src^="blob:"]')) {
            container.remove();
            clearInterval(closeMonitor);
        }
    }, 1000);
}

function ensureHtml2Canvas() {
    if (window.html2canvas) return Promise.resolve();
    return new Promise(async (resolve, reject) => {
        try {
            const scriptContent = await window.electronAPI.getScriptContent('html2canvas.min.js');
            if (scriptContent) {
                // 使用 Blob URL 注入脚本，以绕过 WhatsApp 的 CSP (Content Security Policy) 限制
                // 许多现代网站禁止直接向 <script> 注入 textContent (unsafe-inline)，但允许 blob: 源
                const blob = new Blob([scriptContent], { type: 'text/javascript' });
                const url = URL.createObjectURL(blob);
                const script = document.createElement('script');
                script.src = url;
                script.onload = () => {
                    URL.revokeObjectURL(url);
                    console.log('✅ html2canvas 加载成功 (via Blob URL)');
                    resolve();
                };
                script.onerror = (err) => {
                    URL.revokeObjectURL(url);
                    console.error('❌ html2canvas 加载失败:', err);
                    reject(err);
                };
                document.head.appendChild(script);
            } else { 
                reject(new Error('script content empty')); 
            }
        } catch (e) { 
            reject(e); 
        }
    });
}

async function translateImageInWhatsApp(imgElement,msgNode) {
    try {
        window.electronAPI.showNotification({ message: '🖼️ 正在准备截取图片...', type: 'is-info' });

        if (!imgElement.complete || imgElement.naturalWidth === 0) {
            await new Promise(resolve => setTimeout(resolve, 500));
        }

        try { await ensureHtml2Canvas(); } catch (e) { console.warn('html2canvas fail:', e.message); }

        let imageData;
        const state = window._chat365_state;
        
        // 尝试使用拦截器模式 (imageScreenshotToggle 为 false)
        if (state && state.imageScreenshotToggle === false) {
            const imgs = msgNode ? msgNode.querySelectorAll('img') : imgElement.querySelectorAll('img');
            let blobUrl = null, thumbBase64 = null;
            
            if (imgs && imgs.length > 0) {
                imgs.forEach(img => {
                    if (img.src.startsWith('blob:')) blobUrl = img.src;
                    if (img.src.startsWith('data:image')) thumbBase64 = img.src;
                });
            }

            // 优先选取提取到的 blobUrl，否则使用被点击图片的 src
            const targetUrl = blobUrl || imgElement.src;
            console.log('🚀 [Translate] 尝试使用 MediaInterceptor 提取原始图片...', targetUrl);

            const blob = window.SCRM_BLOB_MAP && window.SCRM_BLOB_MAP.get(targetUrl);
            console.log('✅ [Translate] 从 MediaInterceptor 提取 blob', blob ? '成功' : '失败');

            if (blob) {
                try {
                    imageData = await blobToPngBase64(blob); // 强制转为 PNG 兼容所有 API
                    console.log('✅ [Translate] 从 MediaInterceptor 提取并转码 PNG 成功');
                } catch (err) {
                    console.warn('⚠️ [Translate] Blob 转 Base64 失败，将回退至截图模式:', err);
                }
            } else if (thumbBase64 && thumbBase64.length > 200) {
                // 如果实在没从 MAP 中拿到大图 Blob，就使用抓到的缩略图 Base64
                imageData = thumbBase64;
                console.log('✅ [Translate] 未找到大图，回退使用缩略图 Base64');
            } else {
                console.warn('⚠️ [Translate] MediaInterceptor 缓存未命中且无可用缩略图，回退至纯截图模式');
            }
        }

        // 如果没有获取到 imageData (模式开启或拦截失败)，则执行截图模式
        if (!imageData) {
            try { await ensureHtml2Canvas(); } catch (e) { console.warn('html2canvas fail:', e.message); }
            
            if (window.html2canvas) {
                // 确定截图目标元素 (对话框或图片容器)
                const captureTarget = imgElement.closest('div[data-animate-media-viewer="true"]') || 
                                     imgElement.closest('div[role="button"]') || 
                                     imgElement.parentNode;
                
                console.log('📸 使用 html2canvas 截取:', captureTarget);
                
                try {
                    const canvas = await html2canvas(captureTarget, {
                        useCORS: true, 
                        allowTaint: true, 
                        backgroundColor: '#000', 
                        scale: 2,
                        onclone: (clonedDoc) => {
                            const btns = clonedDoc.querySelectorAll('#image-translate-btn, .image-chat-translate-btn');
                            btns.forEach(b => b.style.display = 'none');
                        }
                    });
                    imageData = canvas.toDataURL('image/png', 0.9);
                    if (imageData.length < 5000) throw new Error('Captured image seems to be empty');
                } catch (h2cError) {
                    console.error('❌ html2canvas 截图失败:', h2cError);
                    throw h2cError;
                }
            } else {
                console.warn('⚠️ html2canvas 不可用，回退至基础 Canvas');
                const canvas = document.createElement('canvas');
                canvas.width = imgElement.naturalWidth;
                canvas.height = imgElement.naturalHeight;
                canvas.getContext('2d').drawImage(imgElement, 0, 0);
                imageData = canvas.toDataURL('image/png');
            }
        }
        
        window.electronAPI.showNotification({ message: '正在发起图片翻译中...', type: 'is-info' });
 
        // 尝试从 DOM 中实时获取下拉框的值（以最新的 UI 为准）
        const fromSelect = document.getElementById('fromImageLang');
        const targetSelect = document.getElementById('targetImageLang');
        
        if (fromSelect) fromImageLang = fromSelect.value;
        if (targetSelect) targetImageLang = targetSelect.value;

        console.log('选中状态确认:', fromImageLang, targetImageLang);
          
        // 获取最终使用的语言
        const finalFromLang = fromImageLang;
        const finalTargetLang = targetImageLang;
        console.log('图片翻译参数', finalFromLang, finalTargetLang);
         
        const result = await window.electronAPI.translateImage({
            imageData: imageData,
            from: finalFromLang,
            target: finalTargetLang
        });
         console.log('图片翻译结果返回', result);
        if (result && result.success) {
            window.electronAPI.showNotification({ message: '✅ 图片翻译完成！', type: 'is-success' });
            const container = imgElement.closest('.message-in') || imgElement.closest('.message-out') || imgElement.closest('div[role="dialog"]') || imgElement.closest('div[data-animate-media-viewer="true"]');
            console.log('imgElement', imgElement);
            
            console.log('容器节点', container);
            
            if (container) {
                const isDialog = container.getAttribute('role') === 'dialog' || container.getAttribute('data-animate-media-viewer') === 'true';
                const isOut = !!container.closest('.message-out');
                const resNode = document.createElement('div');
                resNode.className = 'image-translation-result';
                      resNode.innerHTML = `
            <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 2px;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2ed36a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M5 8l6 6"></path>
                    <path d="M4 14l6-6 2-3"></path>
                    <path d="M2 5h12"></path>
                    <path d="M7 2h1"></path>
                    <path d="M22 22l-5-10-5 10"></path>
                    <path d="M14 18h6"></path>
                </svg>
                <span style="font-size: 11px; font-weight: 600; color: #2ed36a; text-transform: uppercase; letter-spacing: 0.5px;">译文预览</span>
            </div>
        `;
                if (isDialog) {
                    resNode.style.cssText = `
                        position: absolute;
                        bottom: 100px;
                        left: 50%;
                        transform: translateX(-50%);
                        z-index: 10001;
                        background: rgba(255, 255, 255, 0.95);
                        color: #333;
                        padding: 15px 25px;
                        border-radius: 12px;
                        box-shadow: 0 10px 40px rgba(0,0,0,0.5);
                        max-width: 80%;
                        max-height: 60%;
                        overflow-y: auto;
                        border-top: 4px solid #25D366;
                        backdrop-filter: blur(5px);
                    `;
                    // 使弹出框可拖拽
                    makeDraggable(resNode, resNode.firstElementChild);
                } else {
                    resNode.style.cssText = `
                        display: block;
                        font-size: 14px; 
                        color: #128C7E;
                        background: rgba(37, 211, 102, 0.08);
                        border-${isOut ? 'right' : 'left'}: 3px solid #25D366; 
                        padding: 8px 12px; 
                        margin-top: 10px; 
                        border-radius: 4px; 
                        word-break: break-word;
                        text-align: ${isOut ? 'right' : 'left'};
                        max-width: min(100%, 360px);
                        width: fit-content;
                        margin-left: ${isOut ? 'auto' : '0'};
                    `;
                }
                
                const data = result.data;
                if (data && typeof data === 'object') {
                    // 图片处理
                    if (data.img || data.image || data.translated_image || data.url) {
                        const resImg = document.createElement('img');
                        resImg.src = data.img || data.image || data.translated_image || data.url;
                        resImg.style.cssText = 'max-width: 100%; border-radius: 4px; display: block; margin-bottom: 8px; box-shadow: 0 2px 5px rgba(0,0,0,0.2);';
                        resNode.appendChild(resImg);
                    }
                    
                    // 文本处理 - 增加更多可能的字段名
                    const textContent = data.sumDst || data.dst || data.translation || data.translated_text || data.translatedText || data.text || (typeof data === 'string' ? data : null);
                    
                    if (textContent) {
                        const textDiv = document.createElement('div');
                        textDiv.className = 'translation-text';

                        if (isDialog) {
                            textDiv.style.cssText = 'font-size: 16px; line-height: 1.6; color: #111;';
                            textDiv.innerHTML = String(textContent).replace(/\n/g, '<br>');
                        } else {
                            textDiv.style.cssText = 'font-weight: 500; color: #128C7E; line-height: 1.4;';
                            textDiv.textContent = textContent;
                        }
                        resNode.appendChild(textDiv);
                    } else if (resNode.childNodes.length === 0) {
                        // 回退：显示原始 JSON 的一部分或转换为字符串
                        resNode.textContent = typeof data === 'string' ? data : JSON.stringify(data).substring(0, 500);
                    }
                } else {
                    resNode.textContent = String(data);
                }

                if (isDialog) {
                    const old = container.querySelector('.image-translation-result');
                    if (old) old.remove();

                    const closeBtn = document.createElement('div');
                    closeBtn.innerHTML = '&times;';
                    closeBtn.style.cssText = 'position: absolute; top: 10px; right: 15px; cursor: pointer; font-size: 24px; color: #999; font-weight: bold;';
                    closeBtn.onclick = () => resNode.remove();
                    resNode.appendChild(closeBtn);
                    container.appendChild(resNode);
                } else {
                    const imgContainer = imgElement.closest('div[role="button"]') || imgElement.parentNode;
                    const mountParent = (imgContainer && imgContainer.parentNode) || container;

                    if (imgContainer && !imgContainer.dataset.chat365ImageTranslationMountId) {
                        imgContainer.dataset.chat365ImageTranslationMountId = `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                    }

                    const mountId = imgContainer && imgContainer.dataset.chat365ImageTranslationMountId;
                    if (mountId) {
                        resNode.dataset.imageTranslationMountId = mountId;
                        const old = mountParent.querySelector(`.image-translation-result[data-image-translation-mount-id="${mountId}"]`);
                        if (old) old.remove();
                    } else {
                        const old = mountParent.querySelector('.image-translation-result');
                        if (old) old.remove();
                    }

                    if (imgContainer && imgContainer.parentNode) {
                        imgContainer.parentNode.insertBefore(resNode, imgContainer.nextSibling);
                    } else {
                        container.appendChild(resNode);
                    }
                }
            }
        } else {
            console.error('❌ 图片翻译失败:', result?.msg);
            window.electronAPI.showNotification({ message: `❌ 图片翻译失败: ${result?.msg || '服务异常'}`, type: 'is-danger' });
        }
    } catch (error) {
        console.error('❌ 图片翻译异常:', error);
        window.electronAPI.showNotification({ message: `❌ 图片翻译异常: ${error.message}`, type: 'is-danger' });
    }
}

// 设置按钮功能
(function() {
    var button = document.createElement('button');
    button.id = 'settings-button';
    button.innerHTML = '⚙️';
    button.style.cssText = `
        position: fixed;
        top: 50%;
        right: 0;
        transform: translateY(-50%);
        border: none;
        background: #38A65A;
        color: white;
        padding: 10px;
        cursor: pointer;
        z-index: 1000;
        border-radius: 5px 0 0 5px;
        display:none
    `;

    button.addEventListener('click', function() {
        var element = document.querySelector('div#main');
        for (let key in element) {
            if (key.startsWith('__reactProps$')) {
                var reactProps = element[key];
                if(reactProps.children.key){
                    let userNum = reactProps.children.key;
                    window.electronAPI.showUserPortraitPanel({platform:'WhatsApp',phone_number:userNum});
                    console.log('用户画像:', userNum);
                }
                break;
            }
        }
    });

    document.body.appendChild(button);
})();

// 页面可见性监控
let isGlobalObserverEnabled = false;

function checkPageVisibility() {
    if (document.visibilityState === 'visible') {
        isGlobalObserverEnabled = false;
        console.log("页面处于前台");
    } else {
        isGlobalObserverEnabled = true;
        console.log("页面处于后台");
    }
}

document.addEventListener("visibilitychange", checkPageVisibility);
checkPageVisibility();

console.log('✅ WhatsApp翻译插件已加载完成');

// ==================== 发送消息原文存储 (已迁移至 SQLite) ====================

// 保存发送消息的原文
async function saveSentMessage(translatedText, originalText) {
    try {
        const message = {
            translatedText: translatedText,
            originalText: originalText,
            timestamp: Date.now()
        };
        await window.electronAPI.dbPut('whatsapp_sent_messages', message);
        console.log('✅ SQLite 发送消息保存成功');
    } catch (error) {
        console.error('保存发送消息失败:', error);
    }
}

// 根据翻译后文本获取原文
async function getSentMessage(translatedText) {
    try {
        return await window.electronAPI.dbGet('whatsapp_sent_messages', { translatedText });
    } catch (error) {
        console.error('获取发送消息失败:', error);
        return null;
    }
}

// 恢复发送消息的历史显示 (核心：IDB 匹配 + API 自动还原/翻译补偿)
async function restoreSentMessageHistory() {
    try {
        // 改进选择器：限定在正文文本容器内，防止误认时间戳 span
        const sentMessages = document.querySelectorAll(`
            .message-out .copyable-text span[dir],
            .message-out .selectable-text span[dir]
        `);


        
        // 逆序遍历：优先处理最近发出的消息
        for (let i = sentMessages.length - 1; i >= 0; i--) {
            const span = sentMessages[i];

            // 排除元数据和引用消息
            if (span.closest('[data-testid="msg-meta"], .msg-meta, [data-testid*="quoted"], [class*="quoted"], .quoted-mention, [data-testid="msg-quoted"], [aria-label*="uoted"], [aria-label*="引用"], [aria-label*="Responder"], [role="button"]')) {
                continue;
            }


            
            // 1. 节点复用检查
            checkAndResetReusedNode(span);


            // 2. 已处理标记跳过
            if (span.hasAttribute('data-history-restored')) {
                continue;
            }
            
            const clone = span.cloneNode(true);
            const excludeSelectors = ['.translation-result', '.original-text-result', '.translate-icon-btn', '.translation-loading', '[class*="time"]', '[class*="timestamp"]'];
            excludeSelectors.forEach(sel => clone.querySelectorAll(sel).forEach(n => n.remove()));

            const msgText = normalizeText(clone.textContent);
            if (!msgText || msgText.length < 1) continue;
            
            // 标记已初步处理
            span.setAttribute('data-history-restored', 'true');

            const fromLang_Not = globalConfig?.sendAutoNotSourceLang || 'en';
            const toLang_Not = globalConfig?.sendAutoNotTargetLang || 'zh';
            const fromLang_Auto = globalConfig?.sendAutoSourceLang || 'zh';
            const toLang_Auto = globalConfig?.sendAutoTargetLang || 'en';

            // --- 场景 A: 查找译文对应的原文 (针对 B 端同步发送消息的原文还原) ---
            // 用户要求：发送消息显示为 “译文 + 原文(下方)”
            const originalRecord = await getSentMessage(msgText);
            if (originalRecord && originalRecord.originalText) {
                // 如果当前主体是译文，我们需要在下方显示原文
                if (normalizeText(originalRecord.originalText) !== msgText) {
                    if (span.querySelector('.original-text-result')) {
                        span.setAttribute('data-history-restored', 'already-exists');
                        continue;
                    }
                    renderAdditionalTextBelow(span, originalRecord.originalText, 'original-text-result');
                }
                continue;
            }


            // --- 场景 B: 查找原文对应的译文 (针对特定配置下的补全) ---
            let cachedTranslation = await getTranslationCache(msgText, fromLang_Not, toLang_Not);
            if (!cachedTranslation) {
                cachedTranslation = await getTranslationCache(msgText, fromLang_Auto, toLang_Auto);
            }

            if (cachedTranslation && normalizeText(cachedTranslation) !== msgText) {
                // 二次防重
                if (span.querySelector('.translation-result')) {
                    span.setAttribute('data-history-restored', 'already-exists');
                    continue;
                }
                renderAdditionalTextBelow(span, cachedTranslation, 'translation-result');
                continue;
            }


            // --- 场景 C: API 自动补偿 ---
            const state = window._chat365_state;
            if (state.processingSentMessages.has(msgText)) continue;
            state.processingSentMessages.add(msgText);

            if (globalConfig?.sendAutoTranslate) {
                // 当前是译文，取回原文显示在下方
                try {
                    const res = await translateTextAPI(msgText, toLang_Auto, fromLang_Auto); 
                    if (res && res.success && res.data && normalizeText(res.data) !== msgText) {
                        renderAdditionalTextBelow(span, res.data, 'original-text-result');
                        await saveSentMessage(msgText, res.data);
                    }
                } catch (e) {
                    console.warn('❌ 发送历史原文补偿失败:', e);
                } finally {
                    state.processingSentMessages.delete(msgText);
                }
            } else if (globalConfig?.sendAutoNotTranslate) {
                // 当前是原文，补全译文显示在下方
                try {
                    const res = await translateTextAPI(msgText, fromLang_Not, toLang_Not); 
                    if (res && res.success && res.data && normalizeText(res.data) !== msgText) {
                        renderAdditionalTextBelow(span, res.data, 'translation-result');
                        await saveTranslationCache(msgText, res.data, fromLang_Not, toLang_Not);
                    }
                } catch (e) {
                    console.warn('❌ 发送历史译文补全失败:', e);
                } finally {
                    state.processingSentMessages.delete(msgText);
                }
            } else {
                state.processingSentMessages.delete(msgText);
            }
        }
    } catch (error) {
        console.error('恢复发送消息历史失败:', error);
    }
}




// 获取所有发送消息记录
async function getAllSentMessages() {
    try {
        return await window.electronAPI.dbGetAll('whatsapp_sent_messages');
    } catch (error) {
        console.error('获取所有发送消息失败:', error);
        return [];
    }
}

// ==================== 翻译缓存 (已迁移至 SQLite) ====================

/**
 * 获取缓存键
 */
function generateCacheKey(text, fromLang, toLang) {
    return `${fromLang}_${toLang}_${text}`;
}

/**
 * 保存翻译结果到缓存
 */
async function saveTranslationCache(originalText, translatedText, fromLang, toLang) {
    try {
        const normalizedOriginal = normalizeText(originalText);
        const cacheKey = generateCacheKey(normalizedOriginal, fromLang, toLang);
        
        const record = {
            cacheKey,
            originalText: normalizedOriginal,
            translatedText,
            fromLang,
            toLang,
            timestamp: Date.now()
        };
        
        await window.electronAPI.dbPut('whatsapp_translation_cache', record);
        console.log('💾 翻译缓存已保存到 SQLite');
    } catch (e) {
        console.error('保存翻译缓存失败:', e);
    }
}

/**
 * 获取翻译缓存
 */
async function getTranslationCache(originalText, fromLang, toLang) {
    try {
        const normalizedOriginal = normalizeText(originalText);
        const cacheKey = generateCacheKey(normalizedOriginal, fromLang, toLang);
        
        const record = await window.electronAPI.dbGet('whatsapp_translation_cache', { cacheKey });
        if (record) {
            console.log('✅ 翻译缓存命中 (SQLite):', normalizedOriginal.substring(0, 30));
            return record.translatedText;
        }
        return null;
    } catch (e) {
        return null;
    }
}

/**
 * 根据原文查找翻译缓存（不限语言对）
 * @param {string} originalText 
 */
async function getTranslationByOriginalText(originalText) {
    try {
        const normalizedOriginal = normalizeText(originalText);
        // SQLite 中不支持 getAll，使用 select 获取该原文的所有记录
        const results = await window.electronAPI.dbGet('whatsapp_translation_cache', { originalText: normalizedOriginal });
        
        if (results) {
            // 如果返回的是单条记录（dbGet 通常返回单条），直接返回
            // 如果 dbGet 的实现支持返回列表或我们需要最新的，这里做一下处理
            // 查阅 DatabaseUtils.js 发现 selectOne (dbGet 对应的后端) 只返回一个结果
            return results;
        }
        return null;
    } catch (error) {
        console.error('根据原文查找缓存失败 (SQLite):', error);
        return null;
    }
}

// 恢复发送消息的译文显示（针对 sendAutoTranslate: false 场景）
// 恢复发送消息的译文显示（针对 sendAutoTranslate: false 场景）
async function restoreSentMessageTranslations() {
    // 允许始终添加"重新翻译"的手动翻译按钮，但只有在开启“发送消息显示译文”时才自动恢复缓存译文
    // 移除全局的 early return 限制

    try {
        // 查找所有发送的消息 (执行复用检测)
        const sentMessages = document.querySelectorAll(`
            .message-out span[dir="ltr"], 
            .message-out span[dir="rtl"]
        `);
        
        // 逆序遍历：由新到旧
        for (let i = sentMessages.length - 1; i >= 0; i--) {
            const span = sentMessages[i];
            
            // 排除引用消息区域
            if (span.closest('[data-testid="msg-meta"], .msg-meta, [data-testid*="quoted"], [class*="quoted"], .quoted-mention, [data-testid="msg-quoted"], [aria-label*="uoted"], [aria-label*="引用"], [aria-label*="Responder"], [role="button"]')) {
                continue;
            }

            // 节点复用检查
            checkAndResetReusedNode(span);

            if (span.hasAttribute('data-translation-icon-added') && span.querySelector('.translate-icon-btn')) {
                continue;
            }
            
            const spanText = span.innerText || span.textContent;
            const msgText = spanText.trim();
            if (!msgText || msgText.length < 1) {
                span.setAttribute('data-translation-icon-added', 'skipped');
                continue;
            }
            
            // 标记已初步扫描，下次循环跳过该节点
            span.setAttribute('data-translation-icon-added', 'true');

            // 1. 检查并添加翻译图标 (如果不存在)
            let iconContainer = span.querySelector('.translate-icon-btn');
            if (!iconContainer) {
                iconContainer = document.createElement('span');
                iconContainer.className = 'translate-icon-btn';
                iconContainer.style.cssText = `
                    display: inline-flex;
                    align-items: center;
                    margin-left: 5px;
                    vertical-align: middle;
                    cursor: pointer;
                    color: #25D366;
                    position: relative;
                    z-index: 10;
                `;
                iconContainer.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M5 8l6 6"></path>
                    <path d="M4 14l6-6 2-3"></path>
                    <path d="M2 5h12"></path>
                    <path d="M7 2h1"></path>
                    <path d="M22 22l-5-10-5 10"></path>
                    <path d="M14 18h6"></path>
                </svg>`;

                // 定义点击事件
                iconContainer.onclick = async (e) => {
                    e.stopPropagation();
                    
                    // 添加旋转动画
                    iconContainer.style.transition = 'transform 0.5s ease';
                    iconContainer.style.transform = 'rotate(360deg)';
                    
                    // 创建并显示加载状态指示器
                    let localLoadingNode = document.createElement('span');
                    localLoadingNode.className = 'translation-loading';
                    localLoadingNode.style.cssText = `
                        display: flex;
                        font-size: 12px;
                        color: #8696a0;
                        border-top: 1px dashed #ccc;
                        padding-top: 5px;
                        margin-top: 5px;
                        align-items: center;
                        gap: 6px;
                    `;
                    localLoadingNode.innerHTML = `
                        <span>翻译中</span>
                        <div style="display: flex; gap: 3px;">
                            <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite;"></div>
                            <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.2s;"></div>
                            <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.4s;"></div>
                        </div>
                    `;
                    
                    // 确保动画样式存在
                    if (!document.getElementById('translation-loading-animation')) {
                        const style = document.createElement('style');
                        style.id = 'translation-loading-animation';
                        style.textContent = `
                            @keyframes bounce {
                                0%, 80%, 100% { transform: scale(0); }
                                40% { transform: scale(1); }
                            }
                        `;
                        document.head.appendChild(style);
                    }
                    
                    span.appendChild(localLoadingNode);
                    
                    // 获取当前语言配置
                    const currentFrom = globalConfig?.sendAutoNotSourceLang || 'en';
                    const currentTo = globalConfig?.sendAutoNotTargetLang || 'zh';
                    
                    try {
                        console.log('🔄 用户点击图标，开始重新翻译(恢复消息):', msgText.substring(0, 20));
                        const res = await translateTextAPI(msgText, currentFrom, currentTo);
                        
                        if (res && res.success) {
                            // 查找或创建译文节点
                            let translationNode = span.querySelector('.translation-result');
                            if (!translationNode) {
                                translationNode = document.createElement('span');
                                translationNode.className = 'translation-result';
                                translationNode.style.cssText = `
                                    display: block;
                                    font-size: 13px;
                                    color: #25D366;
                                    border-top: 1px dashed #ccc;
                                    padding-top: 5px;
                                    margin-top: 5px;
                                    font-style: italic;
                                `;
                                span.appendChild(document.createElement('br'));
                                span.appendChild(translationNode);
                            }
                            
                            translationNode.textContent = res.data;
                            
                            // 再次确保图标留在主体行末尾 (而不是跟入译文节点)
                            const iconBtn = span.querySelector('.translate-icon-btn');
                            if (iconBtn) {
                                span.appendChild(iconBtn);
                            }

                            // 更新缓存 (使用归一化文本)
                            await saveTranslationCache(normalizeText(msgText), res.data, currentFrom, currentTo);
                            console.log('✅ 重新翻译成功并更新显示');
                        }
                    } catch (error) {
                        console.error('❌ 重新翻译失败:', error);
                    } finally {
                        // 移除负载指示器
                        if (localLoadingNode && localLoadingNode.parentNode) {
                            localLoadingNode.remove();
                        }
                    }
                    
                    // 重置动画
                    setTimeout(() => {
                        iconContainer.style.transition = 'none';
                        iconContainer.style.transform = 'rotate(0deg)';
                    }, 500);
                };

                // 始终将图标追加到 span 的主体内容末尾 (黑色正文行)
                // 即使存在译文或原文结果节点，图标也应在第一行的末尾
                const brNode = span.querySelector('br');
                if (brNode) {
                    span.insertBefore(iconContainer, brNode);
                } else {
                    span.appendChild(iconContainer);
                }
            }

            // 2. 检查并恢复缓存的译文 (如果不存在)
            // 开启"发送消息显示译文" (sendAutoNotTranslate) 或 "自动翻译" (sendAutoTranslate) 时，自动恢复和显示下方的关联译文
            if ((globalConfig?.sendAutoNotTranslate || globalConfig?.sendAutoTranslate) && !span.querySelector('.translation-result')) {
                // 尝试从缓存获取
                const fromLang = globalConfig?.sendAutoNotSourceLang || 'en';
                const toLang = globalConfig?.sendAutoNotTargetLang || 'en';
                const normalizedMsgText = normalizeText(msgText);
                
                let cachedTrans = await getTranslationCache(normalizedMsgText, fromLang, toLang);
                
                // 如果精确匹配没找到，尝试只用原文查找
                if (!cachedTrans) {
                     if (normalizedMsgText.length > 1) {
                        const record = await getTranslationByOriginalText(normalizedMsgText);
                        if (record) cachedTrans = record.translatedText;
                     }
                }

                if (cachedTrans) {
                    const translationNode = document.createElement('span');
                    translationNode.className = 'translation-result';
                    translationNode.style.cssText = `
                        display: block;
                        font-size: 13px;
                        color: #25D366;
                        border-top: 1px dashed #ccc;
                        padding-top: 5px;
                        margin-top: 5px;
                        font-style: italic;
                    `;
                    span.appendChild(document.createElement('br')); // Added <br>
                    span.appendChild(translationNode);
                    translationNode.textContent = cachedTrans;
                    
                    span.setAttribute('data-translation-restored', 'true');
                    console.log('🔄 已从缓存恢复发送消息译文:', msgText.substring(0, 20));
                }
            }
        }
    } catch (e) {
        console.error('恢复发送消息译文失败:', e);
    }
}

// ==========================================================


// ===================== 语音翻译模块 (使用原生 API) =====================

// ===================== 语音翻译模块 (使用自动化捕获) =====================

// 设置语音翻译按钮状态
function setVoiceTranslateBtnState(containerKey, isEnabled) {
    if (!containerKey) return;
    const voiceContainer = (typeof containerKey === 'string') ? 
        document.querySelector(`[data-id="${containerKey}"]`) : 
        containerKey;
    if (voiceContainer) {
        const translateBtn = voiceContainer.querySelector('.voice-translate-btn span');
        if (translateBtn) {
            translateBtn.style.opacity = isEnabled ? '1' : '0.5';
            translateBtn.style.pointerEvents = isEnabled ? 'auto' : 'none';
        }
    }
}

// 处理语音消息列表，添加翻译按钮
function processVoiceMessageList() {
    // 查找所有语音消息 - 使用更通用的选择器
    const voiceMessages = document.querySelectorAll('span[data-icon="audio-play"], span[data-icon="audio-pause"],.html-button[aria-label="Pause voice message"],.html-button[aria-label="Play voice message"],.html-button[aria-label="播放语音消息"]'  );
    
    // console.log('🔍 扫描到语音消息数量:', voiceMessages.length);
    voiceMessages.forEach((playIcon, index) => {
        // 尝试多种方式找到消息容器
        let messageNode = playIcon.closest('[data-id]'); // 常见消息容器
        let voiceContainer = playIcon.closest('div[role="button"]')?.parentElement || messageNode;
        
        if (!voiceContainer) {
            console.warn('⚠️ 未找到语音消息容器，索引:', index);
            return;
        }
        
        // 检查是否已添加翻译按钮
        if (voiceContainer.querySelector('.voice-translate-btn')) {
            return;
        }
        
        // 检测消息方向 (发送 vs 接收)
        // message-out 是发送的消息，message-in 是接收的消息
        const isOut = !!playIcon.closest('.message-out') || (messageNode && messageNode.classList.contains('message-out'));
        const containerKey = getCanonicalVoiceContainer(voiceContainer);
        console.log(`✅ 为语音消息添加翻译按钮 [${isOut ? '发送' : '接收'}], 索引:`, index, 'Key:', containerKey);
        
        // 创建容器包裹按钮，便于对齐
        const btnWrapper = document.createElement('div');
        btnWrapper.className = 'voice-translate-btn';
        btnWrapper.style.cssText = `
            margin-top: 5px; 
            display: flex; 
            justify-content: ${isOut ? 'flex-end' : 'flex-start'};
            ${isOut ? 'padding-right: 44px;' : 'padding-left: 63px;'}
        `;

        // 创建按钮主体
        const translateBtn = document.createElement('span');
        translateBtn.style.cssText = `
            cursor: pointer; 
            background: rgba(37, 211, 102, 0.9); 
            color: white; 
            padding: 4px 12px; 
            border-radius: 15px; 
            font-size: 12px; 
            font-weight: 500; 
            box-shadow: 0 2px 5px rgba(0,0,0,0.2); 
            display: inline-flex; 
            align-items: center; 
            gap: 4px; 
            transition: all 0.2s ease; 
            user-select: none;
            margin-${isOut ? 'right' : 'left'}: 5px;
        `;
        translateBtn.innerHTML = `
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 4px;">
                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path>
                <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
                <line x1="12" y1="19" x2="12" y2="23"></line>
                <line x1="8" y1="23" x2="16" y2="23"></line>
            </svg>
            语音翻译
        `;
        
        translateBtn.onmouseover = () => {
            translateBtn.style.background = '#1da851';
            translateBtn.style.transform = 'scale(1.05)';
        };
        translateBtn.onmouseout = () => {
            translateBtn.style.background = 'rgba(37, 211, 102, 0.9)';
            translateBtn.style.transform = 'scale(1)';
        };
        
        btnWrapper.onclick = async (e) => {
            e.preventDefault();
            e.stopPropagation();
            await translateVoiceMessage(voiceContainer, playIcon, isOut);
        
        };
        
        btnWrapper.appendChild(translateBtn);
        voiceContainer.appendChild(btnWrapper);
        
        // 增加对正在录制状态的初始判断
        const state = recordingStateMap.get(containerKey);
        if (state === 'recording' || state === 'processing') {
            setVoiceTranslateBtnState(containerKey, false);
        }

        // 异步检查并恢复持久化译文显示
        (async () => {
            const cache = await getVoiceCache(containerKey);
            if (cache && cache.translationText) {
                console.log('📦 [Restore] 自动恢复语音译文:', containerKey);
                displayVoiceTranslation(voiceContainer, {
                    translation: cache.translationText,
                    source: cache.sourceText
                });
            }
        })();
    });
}

// 启动语音消息监控
function startVoiceMessageMonitor() {
    console.log('🎤 语音消息监控已启动（由 mainLoop 统一调度，不再单独定时）');
    // 【性能优化】processVoiceMessageList 已由 setSafeInterval('mainLoop') 每2秒调用一次
    // 不再重复启动独立的 3000ms 定时器，避免语音扫描每轮被触发两次
}

// 开始录制音频 (使用浏览器原生 MediaRecorder 并转换为 WAV)
async function startAudioRecording(audioElement) {
    try {
        let containerKey = getCanonicalVoiceContainer(audioElement);
        
        // 如果 audioElement 脱离 DOM，尝试使用最近点击获取的 Key
        if (typeof containerKey !== 'string' && window._wp_last_voice_key && (Date.now() - window._wp_last_voice_key_time < 2000)) {
            console.log('🔗 [Capture] 将脱离 DOM 的音频关联至最近点击的 Key:', window._wp_last_voice_key);
            containerKey = window._wp_last_voice_key;
            audioElement._wp_canonical_key = containerKey;
        }

        // 如果已经有录制在进行，先停止它
        if (currentRecorder && currentRecorder.state !== 'inactive') {
            stopAudioRecording();
        }

        console.log('🔴 开始录制音频 (原生 MediaRecorder), Key:', containerKey);
        currentAudioElement = audioElement;
        if (containerKey) {
            recordingStateMap.set(containerKey, 'recording');
            setVoiceTranslateBtnState(containerKey, false);
        }
        
        // 检查是否已经为this audio element创建了source
        let cached = audioSourceMap.get(audioElement);
        let audioContext, source, destination;
        
        if (cached) {
            // 重用已有的 audio context 和 source
            audioContext = cached.audioContext;
            source = cached.source;
            destination = cached.destination;
            console.log('♻️ 重用已有的 AudioContext 和 MediaElementSource');
        } else {
            // 首次创建
            audioContext = new (window.AudioContext || window.webkitAudioContext)();
            source = audioContext.createMediaElementSource(audioElement);
            destination = audioContext.createMediaStreamDestination();
            
            // 连接音频节点
            source.connect(destination);
            source.connect(audioContext.destination); // 同时播放
            
            // 缓存起来
            audioSourceMap.set(audioElement, { audioContext, source, destination });
            console.log('✅ 创建新的 AudioContext 和 MediaElementSource');
        }
        
        // 使用浏览器原生 MediaRecorder
        const options = { mimeType: 'audio/webm' };
        currentRecorder = new MediaRecorder(destination.stream, options);
        
        audioChunks = [];
        
        currentRecorder.ondataavailable = (e) => {
            if (e.data.size > 0) {
                audioChunks.push(e.data);
            }
        };
        
        currentRecorder.onstop = async () => {
            // 合并所有音频块
            const webmBlob = new Blob(audioChunks, { type: 'audio/webm' });
            console.log('✅ WebM 录制完成，大小:', webmBlob.size, 'bytes', '开始转换为 WAV...');
            
            try {
                // 将 WebM 转换为 WAV
                recordedAudioBlob = await convertWebMToWAV(webmBlob);
                console.log('✅ WAV 转换完成，大小:', recordedAudioBlob.size, 'bytes');

                // 自动保存到本地和缓存
                await saveRecordingToCache(audioElement, recordedAudioBlob);

            } catch (error) {
                console.error('❌ WAV 转换失败:', error);
                // 如果转换失败，使用原始 webm
                recordedAudioBlob = webmBlob;
            }
        };
        
        currentRecorder.start();
        console.log('✅ MediaRecorder 录制已启动');
        
        // 监听音频结束事件
        audioElement.addEventListener('ended', () => {
            console.log('🏁 音频播放结束，正在停止录制...');
            stopAudioRecording();
        }, { once: true });
        
        audioElement.addEventListener('pause', () => {
            // 如果是用户暂停，我们也可以选择停止或保持当前录制
            // WhatsApp 暂停通常意味着录制应该告一段落
            if (audioElement.currentTime >= audioElement.duration - 0.2) {
                 stopAudioRecording();
            }
        }, { once: true });
        
    } catch (error) {
        console.error('❌ 录制音频失败:', error);
        // window.electronAPI.showNotification({
        //     message: `录制失败: ${error.message}`,
        //     type: 'is-danger'
        // });
    }
}

// 停止录音
function stopAudioRecording() {
    if (currentRecorder && currentRecorder.state !== 'inactive') {
        const key = getCanonicalVoiceContainer(currentAudioElement);
        if (key && recordingStateMap.get(key) === 'recording') {
            recordingStateMap.set(key, 'processing');
        }
        currentRecorder.stop();
        console.log('⏹️ MediaRecorder 已手动或自动停止');
    }
}

// 将录制内容保存至缓存系统，与 autoCaptureVoice 兼容
async function saveRecordingToCache(audioElement, blob) {
    try {
        const containerKey = getCanonicalVoiceContainer(audioElement);
        if (!containerKey) {
            console.warn('⚠️ [Save] 无法找到关联的消息容器');
            return;
        }

        const arrayBuffer = await blob.arrayBuffer();
        const base64 = bufferToBase64(arrayBuffer);
        
        const res = await window.electronAPI.saveCapturedAudio({ 
            audioData: base64, 
            format: 'pcm' 
        });

        if (res && res.success) {
            audioCacheMap.set(containerKey, {
                path: res.path,
                time: Date.now()
            });
            recordingStateMap.set(containerKey, 'done');
            console.log('✅ [Save] 录制音频已保存至本地:', res.path, 'Key:', containerKey);
            
            // 存入持久化缓存
            await saveVoiceCache(containerKey, { path: res.path });
            voiceRecordingData = null
            voiceRecordingData =  { 
                 path: res.path,
                time: Date.now()
            }
            // [AUTO] 录制完成后自动触发翻译
            const voiceContainer = (typeof containerKey === 'string') ? 
                document.querySelector(`[data-id="${containerKey}"]`) : 
                containerKey;
            
            if (voiceContainer) {
                setVoiceTranslateBtnState(containerKey, true);
                console.log('🚀 [Auto-Translate] 录制完成，正在启动自动翻译...');
                translateVoiceMessage(voiceContainer).catch(err => {
                    console.error('❌ [Auto-Translate] 自动翻译启动失败:', err);
                });
            }
        } else {
            recordingStateMap.delete(containerKey);
            setVoiceTranslateBtnState(containerKey, true);
        }
    } catch (e) {
        console.error('❌ [Save] 保存录音失败:', e);
        const key = getCanonicalVoiceContainer(audioElement);
        if (key) {
            recordingStateMap.delete(key);
            setVoiceTranslateBtnState(key, true);
        }
    }
}

// WebM 转 WAV/PCM 的转换函数
async function convertWebMToWAV(webmBlob) {
    return new Promise((resolve, reject) => {
        const audioContext = new (window.AudioContext || window.webkitAudioContext)();
        const fileReader = new FileReader();
        
        fileReader.onload = async (e) => {
            try {
                // 解码 WebM 音频数据
                const audioBuffer = await audioContext.decodeAudioData(e.target.result);
                
                console.log(`🔊 原始音频信息: ${audioBuffer.sampleRate}Hz, ${audioBuffer.numberOfChannels}声道`);
                
                // 强制进行重采样到 16000Hz 单声道 (百度语音翻译的核心要求)
                const targetRate = 16000;
                console.log(`🔊 正在进行音频重采样: ${audioBuffer.sampleRate}Hz -> ${targetRate}Hz (Mono)`);
                const resampledBuffer = await resampleAudioBuffer(audioBuffer, targetRate);
                
                // 存储时长供后续检查
                resampledBuffer._user_duration = audioBuffer.duration;
                
                // 转换为 PCM (Raw，不带 WAV 头，通常更兼容百度的语音请求)
                const pcmBlob = audioBufferToRawPcm(resampledBuffer);
                resolve(pcmBlob);
            } catch (error) {
                reject(error);
            }
        };
        
        fileReader.onerror = reject;
        fileReader.readAsArrayBuffer(webmBlob);
    });
}

// AudioBuffer 转 16-bit PCM (Raw)
function audioBufferToRawPcm(audioBuffer) {
    const numOfChan = audioBuffer.numberOfChannels;
    const length = audioBuffer.length * numOfChan * 2;
    const buffer = new ArrayBuffer(length);
    const view = new DataView(buffer);
    const channels = [];
    let offset = 0;
    let pos = 0;
    
    // 写入交错的音频数据
    for (let i = 0; i < audioBuffer.numberOfChannels; i++) {
        channels.push(audioBuffer.getChannelData(i));
    }
    
    while (pos < length) {
        for (let i = 0; i < numOfChan; i++) {
            let sample = Math.max(-1, Math.min(1, channels[i][offset]));
            sample = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
            view.setInt16(pos, sample, true);
            pos += 2;
        }
        offset++;
    }
    
    const blob = new Blob([buffer], { type: 'audio/pcm' });
    blob.duration = audioBuffer._user_duration; // 透传时长
    return blob;
}

// 音频重采样函数
async function resampleAudioBuffer(audioBuffer, targetSampleRate) {
    const numberOfChannels = 1; // 强制单声道，百度语音识别/翻译对单声道支持最好
    const offlineContext = new OfflineAudioContext(
        numberOfChannels,
        Math.ceil(audioBuffer.duration * targetSampleRate),
        targetSampleRate
    );

    const bufferSource = offlineContext.createBufferSource();
    bufferSource.buffer = audioBuffer;
    bufferSource.connect(offlineContext.destination);
    bufferSource.start();

    return await offlineContext.startRendering();
}

// ==================== 语音翻译核心逻辑 (V9: Lang Normalization + Raw PCM + Diagnostics) ====================

// 诊断函数：检查 ArrayBuffer 是否全为 0 (静音)
function isBufferAllZeros(buffer) {
    const view = new Uint8Array(buffer);
    for (let i = 0; i < view.length; i++) {
        if (view[i] !== 0) return false;
    }
    return true;
}

// 诊断函数：计算音频统计信息 (峰值、均效值、时长)
function getAudioStats(audioBuffer) {
    const data = audioBuffer.getChannelData(0);
    let peak = 0;
    let sumSq = 0;
    
    for (let i = 0; i < data.length; i++) {
        const val = Math.abs(data[i]);
        if (val > peak) peak = val;
        sumSq += val * val;
    }
    
    const rms = Math.sqrt(sumSq / data.length);
    return {
        peak: peak.toFixed(4),
        rms: rms.toFixed(4),
        duration: audioBuffer.duration.toFixed(2)
    };
}

// 归一化语言代码 (针对百度等 API)
function normalizeLangCode(code) {
    if (!code) return 'zh';
    const mapping = {
        'zh-cn': 'zh',
        'zh-tw': 'zh',
        'zh-hk': 'zh',
        'en-us': 'en',
        'en-gb': 'en'
    };
    const lower = code.toLowerCase();
    return mapping[lower] || (lower.split('-')[0]) || 'zh';
}

// 延迟函数
const delay = ms => new Promise(res => setTimeout(res, ms));

// 获取待翻译音频的原始 Buffer (Localized Search)
async function getVoiceAudioBuffer(voiceContainer, playIcon) {
    const audioContext = new (window.AudioContext || window.webkitAudioContext)();
    if (audioContext.state === 'suspended') {
        await audioContext.resume();
    }

    // 1. 在当前容器内深度搜索音频元素
    let audioElement = voiceContainer.querySelector('audio');
    
    // 2. 如果没找到，尝试点击播放按钮以触发 WhatsApp 加载音频对象
    if (!audioElement) {
        console.log('🧐 未在气泡内找到音频元素，尝试触发播放以加载...');
        playIcon.click();
        await delay(800); // 等待 DOM 渲染和音频加载
        audioElement = voiceContainer.querySelector('audio');
    }

    // 3. 最终尝试使用全局嗅探到的对象 (作为兜底)
    if (!audioElement) {
        audioElement = window._wp_playing_audio;
    }

    if (!audioElement || !audioElement.src) {
        console.error('❌ 无法定位音频源');
        return null;
    }

    try {
        console.log('🔗 抓取音频源:', audioElement.src);
        const response = await fetch(audioElement.src);
        if (!response.ok) throw new Error(`Fetch failed: ${response.status}`);
        
        const arrayBuffer = await response.arrayBuffer();
        
        if (isBufferAllZeros(arrayBuffer)) {
            console.error('❌ 警告：抓取到的原始音频数据全为静音(00)！');
            throw new Error('捕获到的音频源文件为空，请尝试刷新页面后重新点击播放');
        }

        // 解码
        return await new Promise((resolve, reject) => {
            audioContext.decodeAudioData(arrayBuffer, resolve, (err) => {
                console.error('❌ 解码失败:', err);
                reject(new Error('无法解析音频格式'));
            });
        });
    } catch (e) {
        throw e;
    }
}

// 翻译语音消息
async function translateVoiceMessage(voiceContainer, playIcon, isOut) {
    // 查找翻译按钮以便显示加载状态
    const translateBtn = voiceContainer.querySelector('.voice-translate-btn span');
    const originalBtnHTML = translateBtn ? translateBtn.innerHTML : null;

    try {
        if (translateBtn) {
            translateBtn.style.opacity = '0.7';
            translateBtn.style.pointerEvents = 'none';
            translateBtn.innerHTML = `
                <svg class="loading-spinner" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 4px; animation: rotate 1s linear infinite;">
                    <line x1="12" y1="2" x2="12" y2="6"></line>
                    <line x1="12" y1="18" x2="12" y2="22"></line>
                    <line x1="4.93" y1="4.93" x2="7.76" y2="7.76"></line>
                    <line x1="16.24" y1="16.24" x2="19.07" y2="19.07"></line>
                    <line x1="2" y1="12" x2="6" y2="12"></line>
                    <line x1="18" y1="12" x2="22" y2="12"></line>
                    <line x1="4.93" y1="19.07" x2="7.76" y2="16.24"></line>
                    <line x1="16.24" y1="7.76" x2="19.07" y2="4.93"></line>
                </svg>
                翻译中...
            `;
            
            // 如果样式表中没有动画，动态添加
            if (!document.getElementById('voice-loading-style')) {
                const style = document.createElement('style');
                style.id = 'voice-loading-style';
                style.textContent = `
                    @keyframes rotate {
                        from { transform: rotate(0deg); }
                        to { transform: rotate(360deg); }
                    }
                `;
                document.head.appendChild(style);
            }
        }

        console.log('🌐 发起语音翻译 (V12: State-Aware)');
        
        const containerKey = getCanonicalVoiceContainer(voiceContainer);
        console.log('🔍 [Translate] Container Key:', containerKey);

        // 1. 检查持久化缓存 (UUID, Path, Translation)
        const persistentCache = await getVoiceCache(containerKey);
        if (persistentCache && persistentCache.translationText) {
            console.log('✅ [Translate] 命中持久化翻译缓存:', persistentCache.translationText);
            displayVoiceTranslation(voiceContainer, {
                translation: persistentCache.translationText,
                source: persistentCache.sourceText
            });
            return;
        }

        // 2. 检查是否正在录制或处理中 (解决竞态问题)
        let state = recordingStateMap.get(containerKey);
        if (state === 'recording' || state === 'processing') {
            console.log(`⏳ [Translate] 正在${state === 'recording' ? '录制' : '处理'}中，请稍候...`);
            window.electronAPI.showNotification({
                message: '音频正在处理中，请稍后再次点击',
                type: 'is-info'
            });
            return;
        }

        // 3. 确定音频路径 (内存缓存 -> 持久化缓存 -> 实时抓取)
        let cached = audioCacheMap.get(containerKey) || { path: persistentCache?.path };
        
        // 4. 如果没有路径，尝试寻找 audio 元素并执行抓取/拦截
        if (!cached || !cached.path) {
             const state = window._chat365_state;
            // 情况 A：使用 MediaInterceptor 极速拦截 (Switch 为 false)
            if (!state.voiceRecordingSwitch) {
                console.log('🚫 [Translate] 使用 MediaInterceptor 极速拦截... Key:', containerKey);
                window.ActiveMatcher.currentTargetId = containerKey;
                
                // 提示极速拦截中
                // window.electronAPI.showNotification({
                //     message: '正在通过拦截器提取音频...',
                //     type: 'is-info'
                // });

                // 尝试触发播放以激活拦截
                if (playIcon) {
                    playIcon.click();
                    return; // 拦截器会自动回调 ActiveMatcher.sendToBackend -> translateVoiceMessage，此处提前退出
                }
            }

            console.log('🔍 [Translate] 未找到录音缓存，尝试直接从 DOM 抓取...');
            
            // 查找容器内的 audio 元素
            let audioElement = voiceContainer.querySelector('audio');
            if (!audioElement) {
                const messageNode = voiceContainer.closest('[data-id]');
                audioElement = messageNode?.querySelector('audio');
            }

            if (audioElement && audioElement.src) {
                console.log('🎙️ [Translate] 发现 audio 元素，开始执行自动抓取...');
                window.electronAPI.showNotification({
                    message: '正在解析 DOM 音频数据...',
                    type: 'is-info'
                });
                
                await autoCaptureVoice(audioElement);
                // 重新获取抓取后的缓存
                cached = audioCacheMap.get(containerKey) || (await getVoiceCache(containerKey));
            }
        }

        // 5. 最终检查路径结果
        let audioSourceInfo = null;
        if (cached && cached.path) {
            const finalPath = cached.path;
            console.log('📁 [Translate] 使用文件:', finalPath);
            audioSourceInfo = { voicePath: finalPath };
        } else {
            console.log('🔍 [Translate] 仍未找到音频，提示用户播放');
            window.electronAPI.showNotification({
                message: '请点击播放语音以完成自动录制',
                type: 'is-warning'
            });
            return;
        }

        // 调用翻译 API
        const tenantConfig = await window.electronAPI.getTenantConfig();
         let  fromLang = null;
         let   toLang =null
        if(isOut) { 
        //  fromLang = getLocalLanguage(); 
        //  toLang =  getTargetLanguage();
        fromLang =globalConfig?.sendVoiceSourceLang;
        toLang = globalConfig?.sendVoiceTargetLang;
        }else { 
        //   fromLang = getTargetLanguage(); 
        //   toLang = getLocalLanguage();   
        fromLang = globalConfig?.receiveVoiceSourceLang;
        toLang =  globalConfig?.receiveVoiceTargetLang
        }

        console.log(`🌐 正在请求翻译: ${fromLang} -> ${toLang}`);

        const translateRes = await window.electronAPI.translateVoice({
            voicePath: audioSourceInfo.voicePath,
            from: normalizeLangCode(fromLang),
            target: normalizeLangCode(toLang),
            tenantId: tenantConfig?.tenantId
        });
         console.log(`🌐99999999 正在响应语音翻译结果: `,translateRes);
        if (translateRes && translateRes.success) {
            console.log('✅ 语音翻译成功:', translateRes.data);
            displayVoiceTranslation(voiceContainer, translateRes.data);
        } else {
            const errMsg = translateRes?.msg || '翻译服务返回失败';
            console.warn('⚠️ 语音翻译接口返回失败:', errMsg);
            displayVoiceTranslationError(voiceContainer, errMsg);
        }

    } catch (error) {
        console.error('❌ 语音翻译流程出错:', error);
        displayVoiceTranslationError(voiceContainer, `语音翻译失败: ${error.message}`);
    } finally {
        // 恢复按钮状态
        if (translateBtn && originalBtnHTML) {
            translateBtn.style.opacity = '1';
            translateBtn.style.pointerEvents = 'auto';
            translateBtn.innerHTML = originalBtnHTML;
        }
    }
}

// 内部使用的 PCM 转换 (无文件头)
function audioBufferToRawBuffer(audioBuffer) {
    const numOfChan = audioBuffer.numberOfChannels;
    const length = audioBuffer.length * numOfChan * 2;
    const buffer = new ArrayBuffer(length);
    const view = new DataView(buffer);
    const channels = [];
    
    for (let i = 0; i < audioBuffer.numberOfChannels; i++) {
        channels.push(audioBuffer.getChannelData(i));
    }
    
    let offset = 0;
    let pos = 0;
    while (pos < length) {
        for (let i = 0; i < numOfChan; i++) {
            let sample = Math.max(-1, Math.min(1, channels[i][offset]));
            sample = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
            view.setInt16(pos, sample, true);
            pos += 2;
        }
        offset++;
    }
    return buffer;
}

/**
 * 将 Blob 转换为 Base64 字符串
 * @param {Blob} blob 
 * @returns {Promise<string>}
 */
function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

/**
 * 将任意格式的图片 Blob 转换为 PNG 格式的 Base64 字符串
 * 这有助于解决某些翻译 API 不支持 WebP 等格式的问题
 * @param {Blob} blob 
 * @returns {Promise<string>}
 */
function blobToPngBase64(blob) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.crossOrigin = 'anonymous'; // 增加跨域处理以防万一
        img.onload = () => {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth;
                canvas.height = img.naturalHeight;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0);
                const pngData = canvas.toDataURL('image/png', 1.0);
                URL.revokeObjectURL(url);
                resolve(pngData);
            } catch (e) {
                URL.revokeObjectURL(url);
                reject(e);
            }
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Failed to load image for transcoding'));
        };
        img.src = url;
    });
}

// 显示语音翻译结果
function displayVoiceTranslation(voiceContainer, translationData) {
    // 移除旧的翻译结果
    const oldResult = voiceContainer.querySelector('.voice-translation-result');
    if (oldResult) oldResult.remove();
    
    // 检测方向
    const isOut = !!voiceContainer.closest('.message-out');
    
    // 创建翻译结果显示节点
    const resultNode = document.createElement('span'); // Changed from div to span
    resultNode.className = 'voice-translation-result';
    resultNode.style.cssText = `
        display: block; /* Added display: block */
        font-size: 13px;
        color: #25D366;
        background: rgba(37, 211, 102, 0.1);
        border-${isOut ? 'right' : 'left'}: 3px solid #25D366;
        padding: 8px 12px;
        margin-top: 8px;
        border-radius: 4px;
        font-style: italic;
        word-break: break-word;
        text-align: ${isOut ? 'right' : 'left'};
        align-self: ${isOut ? 'flex-end' : 'flex-start'};
        max-width:80%;
        margin-left: ${isOut ? '10px' : '64px'};
        margin-right: ${isOut ? '0' : '10px'};

    `;
    
    // 处理翻译数据
    let sourceTextra = '';
    let translationText = '';
    
    try {
        if (typeof translationData === 'string') {
            translationText = translationData;
        } else if (translationData.text || translationData.translation || translationData.result) {
            translationText = translationData.text || translationData.translation || translationData.result;
            sourceTextra = translationData.source || translationData.src || '';
        } else {
            const voiceTranslationData = translationData.data || translationData;
            translationText = voiceTranslationData.target || voiceTranslationData.translation || '';
            sourceTextra = voiceTranslationData.source || voiceTranslationData.src || '';
            console.log('📊 [Display] 语音数据详情:', voiceTranslationData);
        }
    } catch (e) {
        console.error('❌ 解析翻译数据失败:', e);
        translationText = JSON.stringify(translationData);
    }
    
    resultNode.innerHTML = `
        <div style="display: flex; align-items: center; color: rgba(37, 211, 102, 0.3); margin: 4px 0 8px 0; user-select: none;">
            <div style="flex: 1; border-top: 1px dashed rgba(37, 211, 102, 0.25);"></div>
            <span style="margin: 10px; font-size: 11px; font-weight: 700; color: #25D366; letter-spacing: 1px; text-transform: lowercase; font-style: normal;"></span>
            <div style="flex: 1; border-top: 1px dashed rgba(37, 211, 102, 0.25);"></div>
        </div>
        ${sourceTextra ? `<div style="color: #666; font-size: 12px; margin-bottom: 6px; padding-bottom: 4px; font-style: normal; border-bottom: 1px solid rgba(0,0,0,0.03);">${sourceTextra}</div>` : ''}
        <div style="color: #128C7E; line-height: 1.4; font-weight: 450;">${translationText}</div>
    `;
    
    // 确保我们是在消息气泡容器上进行操作
    const containerKey = getCanonicalVoiceContainer(voiceContainer);
    
    if (voiceContainer.tagName === 'AUDIO') {
        const betterContainer = document.querySelector(`[data-id="${containerKey}"]`);
        if (betterContainer) {
            voiceContainer = betterContainer;
        } else if (voiceContainer.parentElement) {
            voiceContainer = voiceContainer.parentElement;
        }
    }

    // 存入持久化缓存 (保存翻译内容)
    if (containerKey) {
        saveVoiceCache(containerKey, {
            sourceText: sourceTextra,
            translationText: translationText
        });
    }

    // 插入到容器中
    const translateBtn = voiceContainer.querySelector('.voice-translate-btn');
    console.log('translateBtn', translateBtn, voiceContainer);
    
    if (translateBtn) {
        translateBtn.after(resultNode);
    } else {
        voiceContainer.appendChild(resultNode);
    }
    console.log('✅ 翻译结果已显示');
}

// 显示语音翻译错误提示（在语音消息下方）
function displayVoiceTranslationError(voiceContainer, errorMessage) {
    // 移除旧的翻译结果/错误
    const oldResult = voiceContainer.querySelector('.voice-translation-result');
    if (oldResult) oldResult.remove();

    const isOut = !!voiceContainer.closest('.message-out');

    const errorNode = document.createElement('span');
    errorNode.className = 'voice-translation-result';
    errorNode.style.cssText = `
        display: block;
        font-size: 12px;
        color: #ef4444;
        background: rgba(239, 68, 68, 0.08);
        border-${isOut ? 'right' : 'left'}: 3px solid #ef4444;
        padding: 6px 10px;
        margin-top: 6px;
        border-radius: 4px;
        word-break: break-word;
        text-align: ${isOut ? 'right' : 'left'};
        max-width: 80%;
        margin-left: ${isOut ? '10px' : '64px'};
        margin-right: ${isOut ? '0' : '10px'};
    `;
    errorNode.textContent = errorMessage || '语音翻译未知错误';

    // 确保操作正确的容器
    const containerKey = getCanonicalVoiceContainer(voiceContainer);
    if (voiceContainer.tagName === 'AUDIO') {
        const betterContainer = document.querySelector(`[data-id="${containerKey}"]`);
        if (betterContainer) {
            voiceContainer = betterContainer;
        } else if (voiceContainer.parentElement) {
            voiceContainer = voiceContainer.parentElement;
        }
    }

    const translateBtn = voiceContainer.querySelector('.voice-translate-btn');
    if (translateBtn) {
        translateBtn.style.display = 'none'; // 隐藏翻译按钮
        translateBtn.after(errorNode);
    } else {
        voiceContainer.appendChild(errorNode);
    }
    console.log('⚠️ 语音翻译错误提示已显示:', errorMessage);
}

console.log('🎤 语音翻译功能已加载');

// ==================== 新联系人同步功能 ====================

/**
 * 监控新联系人面板并拦截保存操作
 */
async function monitorNewContactPanel() {
    // 1. 面板检测：广撒网检测 Header 文本 (不限制 h2)
    const headers = document.querySelectorAll('header');
    let isNewContactPanel = false;
    for (const h of headers) {
        if (h.textContent.includes('新联系人') || h.textContent.includes('New contact')) {
            isNewContactPanel = true;
            break;
        }
    }
    
    if (!isNewContactPanel) return;

    // 2. 找到确认按钮 (红色方框内：拥有 aria-label="保存联系人" 的按钮)
    const saveBtn = document.querySelector('[aria-label="保存联系人"]') || 
                    document.querySelector('[aria-label="Save contact"]') ||
                    document.querySelector('span[data-icon="checkmark"]')?.closest('[role="button"]');
                    
    if (!saveBtn) return;
    if (saveBtn.hasAttribute('data-hook-inited')) return;

    // 3. 标记并绑定
    saveBtn.setAttribute('data-hook-inited', 'true');
    console.log('🎯 [New Contact] 成功捕获到保存按钮:', saveBtn);

    saveBtn.addEventListener('click', async () => {
        console.log('🖱️ [New Contact] 保存按钮被点击');
        try {
            // 延迟以确保内容同步到 DOM
            await new Promise(r => setTimeout(r, 200));
            
            const data = extractNewContactInfo();
            if (data) {
                if (!data.myPhone) {
                    window.electronAPI.showNotification({
                        message: '⚠️ 未获取到您的手机号，请先点击左上角头像进入“个人信息”页面以同步账号信息',
                        type: 'is-warning'
                    });
                    console.warn('⚠️ [New Contact] 同步取消：缺失 myPhone');
                    return;
                }
                console.log('📤 [New Contact] 正在上报数据:', data);
                const res = await window.electronAPI.syncNewFan(data);
                if (res && (res.code === 200 || res.success)) {
                    console.log('✅ [New Contact] 同步成功');
                } else {
                    console.warn('⚠️ [New Contact] 同步失败:', res?.msg);
                }
            }
        } catch (e) {
            console.error('❌ [New Contact] 同步逻辑出错:', e);
        }
    }, true);
}



/**
 * 监控并抓取自己的手机号
 */
function monitorMyProfile() {
    // Profile 面板监控
    const headers = document.querySelectorAll('header');
    let isProfile = false;
    for (const h of headers) {
        // 增加中文支持
        if (h.textContent.includes('Profile') || h.textContent.includes('个人信息') || h.textContent.includes('个人资料')) {
            isProfile = true;
            break;
        }
    }
    if (!isProfile) return;

    const sections = document.querySelectorAll('div');
    for (let div of sections) {
        const text = div.textContent.trim();
        
        // 1. 抓取手机号
        if (text === '电话号码' || text === 'Phone number') {
            const phoneContainer = div.parentElement;
            if (phoneContainer) {
                const phoneVal = phoneContainer.querySelector('span[dir="auto"]')?.textContent || 
                               phoneContainer.querySelector('div[contenteditable="false"]')?.textContent || '';
                const cleaned = phoneVal.replace(/[^\d+]/g, '');
                if (cleaned.length > 5) {
                    if (localStorage.getItem('last_known_my_phone') !== cleaned) {
                        console.log('📱 [Profile] 已捕获自己的号码:', cleaned);
                        localStorage.setItem('last_known_my_phone', cleaned);
                    }
                }
            }
        }

        // 2. 抓取姓名 (appName)
        if (text === '姓名' || text === 'Your name' || text === 'Name') {
            const nameContainer = div.parentElement;
            if (nameContainer) {
                const nameVal = nameContainer.querySelector('span[dir="auto"]')?.textContent || 
                               nameContainer.querySelector('div[contenteditable="false"]')?.textContent || '';
                if (nameVal && nameVal.trim()) {
                    const state = window._chat365_state;
                    if (state.appName !== nameVal.trim()) {
                        console.log('👤 [Profile] 已捕获自己的姓名:', nameVal.trim());
                        state.appName = nameVal.trim();
                        localStorage.setItem('last_known_my_name', nameVal.trim());
                    }
                }
            }
        }
    }
}

/**
 * 从界面中提取新联系人信息
 */
function extractNewContactInfo() {
    let firstName = '';
    let lastName = '';
    let phoneNumber = '';
    let countryCode = '';

    console.log('🔍 [New Contact] 开始提取信息...');
    const allDivs = document.querySelectorAll('div');
    console.log(`🔍 [New Contact] 扫描到 ${allDivs.length} 个 div 元素`);

    allDivs.forEach(div => {
        const text = div.textContent.trim();
        const parent = div.parentElement;
        if (!parent) return;

        // 记录潜在的 Label
        if (['名字', 'First name', '姓氏', 'Last name', '电话号码', 'Phone number'].includes(text)) {
            console.log(`📍 [New Contact] 找到 Label: "${text}", 深度探测容器:`, parent);
        }

        if (text === '名字' || text === 'First name') {
            firstName = parent.querySelector('div[contenteditable="true"]')?.textContent || 
                        parent.nextElementSibling?.querySelector('div[contenteditable="true"]')?.textContent || 
                        parent.parentElement?.querySelector('div[contenteditable="true"]')?.textContent || '';
        } else if (text === '姓氏' || text === 'Last name') {
            lastName = parent.querySelector('div[contenteditable="true"]')?.textContent || 
                       parent.nextElementSibling?.querySelector('div[contenteditable="true"]')?.textContent || 
                       parent.parentElement?.querySelector('div[contenteditable="true"]')?.textContent || '';
        } else if (text === '电话号码' || text === 'Phone number') {
            phoneNumber = parent.querySelector('div[contenteditable="true"]')?.textContent || 
                          parent.nextElementSibling?.querySelector('div[contenteditable="true"]')?.textContent || 
                          parent.parentElement?.querySelector('div[contenteditable="true"]')?.textContent || 
                          parent.querySelector('input[type="tel"]')?.value || '';
            console.log('📱 [New Contact] 解析到原始号码:', phoneNumber);
        } else if (text === '国家/地区' || text === 'Country/Region') {
            const match = parent.textContent.trim().match(/\+\d+/);
            if (match) {
                countryCode = match[0];
            } else {
                const nextMatch = parent.nextElementSibling?.textContent?.trim().match(/\+\d+/);
                if (nextMatch) countryCode = nextMatch[0];
            }
            console.log('🌍 [New Contact] 解析到国家码:', countryCode);
        }
    });

    // 兜底策略 1: data-testid 强力定位
    if (!phoneNumber) {
        phoneNumber = document.querySelector('[data-testid="contact-input-phone"] div[contenteditable="true"]')?.textContent || 
                      document.querySelector('[data-testid="contact-input-phone"] input')?.value || '';
        if (phoneNumber) console.log('📱 [New Contact] 通过 data-testid 兜底捕获到号码:', phoneNumber);
    }
    
    if (!firstName) {
        firstName = document.querySelector('[data-testid="contact-input-first-name"] div[contenteditable="true"]')?.textContent || '';
    }
    
    // 兜底策略 2: 遍历所有 contenteditable div 尝试匹配 placeholder (如果有)
    if (!phoneNumber) {
        const editables = document.querySelectorAll('div[contenteditable="true"]');
        editables.forEach(el => {
            const ariaLabel = el.getAttribute('aria-label') || '';
            if (ariaLabel.includes('电话号码') || ariaLabel.includes('Phone number')) {
                phoneNumber = el.textContent.trim();
                console.log('📱 [New Contact] 通过 aria-label 兜底捕获到号码:', phoneNumber);
            }
        });
    }

    // 清洗号码
    phoneNumber = phoneNumber.replace(/\D/g, '');
    const myPhone = getMyPhone();

    if (!phoneNumber) {
        console.warn('⚠️ [New Contact] 最终无法解析有效电话号码。当前抓取值:', { firstName, lastName, phoneNumber, countryCode });
        // 极致调试：输出面板内的所有文字内容
        const panel = document.querySelector('header')?.closest('div[role="region"]') || document.body;
        console.log('💬 [New Contact] 面板内所有文字快照:', panel.innerText.substring(0, 500));
        return null;
    }

    const result = {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        countryCode: countryCode.trim(),
        phoneNumber: phoneNumber,
        fullPhone: (countryCode.trim() + phoneNumber).replace(/\s/g, '').replace(/\+/g, ''),
        myPhone: myPhone
    };
    console.log('✅ [New Contact] 抓取结果详情:', result);
    return result;
}

console.log('🎤 语音翻译 & 新联系人监控功能已加载');

// ==================== WhatsApp IndexedDB 联系人读取 ====================

let _contactsFetched = false; // 防止初始重复读取
let _isSyncingFans = false;   // 防止同步冲突

/**
 * 格式化日期为 YYYY-MM-DD HH:mm:ss
 */
/**
 * 节流函数，限制函数执行频率
 */
function throttle(func, wait) {
    let timeout = null;
    return function() {
        if (!timeout) {
            const context = this;
            const args = arguments;
            timeout = setTimeout(() => {
                func.apply(context, args);
                timeout = null;
            }, wait);
        }
    }
}

/**
 * 监控 html 标签的 lang 属性变化
 */
function initPageAttributeObserver() {
    try {
        const currentLang = document.documentElement.lang;
        const currentDir = document.documentElement.dir;
        console.log(`🔍 [Observer] 语言监控启动，当前状态: lang="${currentLang}", dir="${currentDir}"`);

        const observer = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                console.log(`🔔 [Observer] 属性变更检测: ${mutation.attributeName}`, mutation);
                
                if (mutation.type === 'attributes') {
                    if (mutation.attributeName === 'lang' || mutation.attributeName === 'dir') {
                        const newLang = document.documentElement.lang;
                        const newDir = document.documentElement.dir;
                        console.log(`🌐 [Observer] 页面属性已更新: lang="${newLang}", dir="${newDir}"`);
                        if (typeof getLanguageList === 'function') getLanguageList();
                    }
                }
            });
        });

        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['lang', 'dir'] // 同时监控 dir，因为有些翻译会影响布局方向
        });
        console.log('✅ [Observer] 页面属性监控已成功绑定到 html 节点');

        // 新增：标题监控，通过标题变化实时触发通知
        initTitleObserver();
    } catch (e) {
        console.error('❌ [Observer] 启动语言监控失败:', e);
    }
}

/**
 * 监控标题变化，实现未读数实时通知
 */
function initTitleObserver() {
    const titleElement = document.querySelector('title');
    if (!titleElement) return;

    const observer = new MutationObserver(() => {
        const count = getUnreadCount();
        console.log('🔔 [TitleObserver] 标题变更，检测到未读数:', count);
        // 如果有未读或者是从有到无的变化，触发通知
        notify();
    });

    observer.observe(titleElement, { childList: true });
    console.log('✅ [TitleObserver] 标题监控已启动');
}

/**
 * 监控全局 DOM 变化 (带节流处理以保证性能)
 */
function initGlobalDomObserver() {
    try {
        const throttledHandler = throttle((mutations) => {
            let hasSignificantChange = false;
            
            for (const mutation of mutations) {
                // 检查是否有新节点增加
                if (mutation.addedNodes && mutation.addedNodes.length > 0) {
                    // 过滤掉我们自己添加的 UI 节点，防止无限递归
                    const isOurNode = Array.from(mutation.addedNodes).some(node => {
                        if (!(node instanceof HTMLElement)) return false;
                        return node.id === 'translationPreviewNode' || 
                               node.id === 'chat365-sidebar-resizer' || 
                               node.classList.contains('voice-translate-btn') ||
                               node.classList.contains('heavy-fan-tag') ||
                               node.id === 'sensitive-warning';
                    });
                    
                    if (!isOurNode) {
                        hasSignificantChange = true;
                        break;
                    }
                }
            }

            if (hasSignificantChange) {
                const addedNodesCount = mutations.reduce((sum, m) => sum + (m.addedNodes?.length || 0), 0);
                console.log(`⚡ [Observer] 检测到显著 DOM 变化 (新增节点数: ${addedNodesCount})，执行自动扫描...`);
                
                // 记录显著变化的详细摘要
                const sampleNodes = mutations.find(m => m.addedNodes?.length > 0)?.addedNodes;
                if (sampleNodes && sampleNodes.length > 0) {
                    const nodeName = sampleNodes[0].nodeName || 'Unknown';
                    const className = (sampleNodes[0] instanceof HTMLElement) ? sampleNodes[0].className : '';
                    console.log(`📝 [Observer] 变化记录摘要: 节点类型=${nodeName}, 类名=${className}`);
                }

                // 触发核心业务逻辑
                if (typeof processMessageList === 'function') processMessageList();
                if (typeof processImageMessageList === 'function') processImageMessageList();
                if (typeof processVoiceMessageList === 'function') processVoiceMessageList();
                if (typeof initSidebarResize === 'function') initSidebarResize();
                
                // --- 核心修复：重新绑定输入框及按钮监听器，防止切换联系人后监听丢失 ---
                if (typeof startMonitor === 'function') startMonitor();
            }
        }, 800); // 800ms 节流，平衡灵敏度与性能

        const observer = new MutationObserver(throttledHandler);
        
        // 监控 body 下的所有子节点及子树
        observer.observe(document.body, {
            childList: true,
            subtree: true
        });
        console.log('✅ [Observer] 全局 DOM 监控已启动 (自动处理逻辑就绪)');
    } catch (e) {
        console.error('❌ [Observer] 启动全局 DOM 监控失败:', e);
    }
}

/**
 * 初始同步日期格式化函数
 */
function formatSyncDate(date) {
    const pad = (n) => n.toString().padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/**
 * 初始化粉丝自动同步定时器
 */
function initFansSyncTimer() {
    const state = window._chat365_state;
    
    // 先清除旧定时器
    if (state.fansSyncTimer) {
        clearInterval(state.fansSyncTimer);
        state.fansSyncTimer = null;
    }

    if (globalConfig?.autoRefresh) {
        const interval = (globalConfig.refreshInterval || 1) * 60 * 1000;
        console.log(`⏰ [FansSync] 启动自动同步定时器，间隔: ${globalConfig.refreshInterval} 分钟`);
        
        state.fansSyncTimer = setInterval(async () => {
            console.log('⏰ [FansSync] 触发定时同步任务...');
            await fetchWhatsAppContacts(true); // true 表示是由定时器触发的自动同步
        }, interval);
    } else {
        console.log('⏰ [FansSync] 自动刷新已关闭，停止同步定时器');
    }
}

/**
 * 从 WhatsApp Web 的 IndexedDB `model-storage` 数据库中读取 `contact` 对象存储
 * 并同步到后端。
 * @param {boolean} isAutoSync 是否为自动同步模式
 */
async function fetchWhatsAppContacts(isAutoSync = false) {
    const state = window._chat365_state;
    if (!isAutoSync && _contactsFetched) {
        console.log('📇 [Contacts] 初始联系人已读取过，跳过');
        return;
    }

    if (_isSyncingFans) {
        console.log('📇 [Contacts] 同步任务正在进行中，跳过本次触发');
        return;
    }
    
    _isSyncingFans = true;
    console.log(`📇 [Contacts] 开始读取 WhatsApp IndexedDB 联系人... (${isAutoSync ? '自动同步' : '初始读取'})`);
    
    try {
        const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open('model-storage');
            request.onsuccess = (event) => resolve(event.target.result);
            request.onerror = (event) => reject('打开 model-storage 失败: ' + event.target.errorCode);
        });
        
        if (!db.objectStoreNames.contains('contact')) {
            console.warn('📇 [Contacts] model-storage 中不存在 contact 对象存储');
            db.close();
            _isSyncingFans = false;
            return;
        }
        
        const contactsRaw = await new Promise((resolve, reject) => {
            const transaction = db.transaction(['contact'], 'readonly');
            const store = transaction.objectStore('contact');
            const request = store.getAll();
            request.onsuccess = (event) => resolve(event.target.result || []);
            request.onerror = (event) => reject('读取 contact 失败: ' + event.target.error);
        });
           
        db.close();
        
        if (contactsRaw.length > 0) {
            // 过滤并转换数据格式
            const nowStr = formatSyncDate(new Date());
            const fans = [];
            console.log('联系人', contactsRaw);
            
            contactsRaw.forEach(c => {
                // 仅同步有手机号且是联系人的项 (或者有名字的)
                const phone = (c.phoneNumber || '').replace(/[^\d+]/g, '');
                if (phone && phone.length > 2) {
                    const name = c.name || c.pushname || c.verifiedName || 'WhatsApp用户';
                    fans.push({
                        // fansId: phone|| c.id?.toString() || c.contactHash || '',
                        fansId:phone,
                        fansPhone: phone,
                        fansName: name,
                        platform: 'WhatsAPP',
                        addTime: nowStr,
                        source: '自动扫描'
                    });
                    
                    // 缓冲名称到号码的映射，供重粉打标等功能快速匹配
                    window._contactNameToPhoneMap = window._contactNameToPhoneMap || new Map();
                    window._contactNameToPhoneMap.set(name, phone.replace(/[^\d]/g, ''));
                }
            });
            state.contactPersonList = fans
            console.log(`📇 [Contacts] 有效粉丝数量: ${fans.length} / 总计: ${contactsRaw.length}`);

            // 获取当前账户信息
            const myPhone = getMyPhone();
            // 优先获取用户提到的 WALId 缓存
            const walId = localStorage.getItem('WALid');
             console.log('WHATSPP', walId );
             
            // 尝试通过 IPC 获取更完整的账户信息 (如果内存中没有或 ID 为空)
            if (!state.appId || !state.appName || walId) {
                try {
                    const sessionRes = await window.electronAPI.getSessions({ platform: 'WhatsApp' });
                    console.log('sessionRes', sessionRes);
                    
                    if (sessionRes && sessionRes.data) {
                        
                        const current = sessionRes.data.find(s => (s.my_phone || s.myPhone) === myPhone);
                        if (current) {
                            state.appId = walId || current.id?.toString() || '';
                            state.appName = state.appName || current.nickname || current.name || localStorage.getItem('last_known_my_name') || 'WhatsApp账户';
                        }
                    }
                } catch (e) {
                    console.error('❌ 获取账号详情失败:', e);
                }
            }

            console.log(' fans', fans);
            
            // 灵活匹配自己的账号信息，因为 fans 过滤掉了没有手机号的联系人，而自己的账号可能没有 phoneNumber 字段
            // 因此改从最初的 contactsRaw 中去寻找
            let appName = null;
            if (walId) {
                 console.log(' myPhone', myPhone, );
                 const phoneFormat = myPhone.replace(/^\+/, "");
                const baseId = walId.replace(/:.*/, "").replace(/@.*/, "");
                console.log('phoneFormat', phoneFormat,fans.find(item=>item.fansPhone===phoneFormat));
                
                appName =fans.find(item=>item.fansPhone===phoneFormat)?.fansName
                
                console.log(' appName', myPhone, baseId, 'appName:', appName);
            }

            // 构造载荷 (按照用户示例格式)
            const payload = {
                appId: myPhone || state.appId || 'unknown',
                appPhone: myPhone,
                appName: appName || state.appName || 'WhatsApp Account',
                fans: fans
            };

            // 发起同步请求 (复用 syncWhatsAppContacts 或新增特定接口)
            console.log('🚀 [Contacts] 发起批量同步请求:',  payload, payload.appPhone, '粉丝数:', fans.length);
            
            // 注意：这里建议在 main 进程增加 controller.fansStore.batchAddFans 路由
            const result = await window.electronAPI.syncWhatsAppContacts({
                ...payload,
                isBatchAdd: true // 标记使用 batchAddFans 逻辑
            });

            if (result && (result.status || result.code==200)){
                if (!isAutoSync) _contactsFetched = true;
                state.lastFansSyncTime = Date.now();
                console.log('✅ [Contacts] 粉丝数据同步成功');
            } else {
                console.warn('⚠️ [Contacts] 同步结果异常:', result?.message || result?.msg);
            }
        }
    } catch (error) {
        console.error('❌ [Contacts] 同步流程出错:', error);
    } finally {
        _isSyncingFans = false;
    }
}

// ==================== 脚本入口 (Initialization) ====================
// 1. 启动在线状态 & 手机号上报 (每 5 秒一次)
printElementEvery5Seconds();

// 2. 启动新联系人与个人信息监控 (【性能优化】2000ms → 5000ms)
setInterval(() => {
    monitorMyProfile();
    monitorNewContactPanel();
    renderHeavyFansTags(); // 轮询渲染侧边栏重粉标签
}, 5000);

// 3. 启动高效页面监控 (MutationObserver)
initPageAttributeObserver();
// initGlobalDomObserver();

// ==================== 重粉标签拉取与渲染 ====================
window._heavyFansSet = new Set();
window._contactNameToPhoneMap = window._contactNameToPhoneMap || new Map();

async function fetchHeavyFansData() {
    try {
        const myPhone = getMyPhone();
        if (!myPhone) return;
        
        const res = await window.electronAPI.getHeavyFans({
            // appPhone: myPhone.replace(/[^\d]/g, ''),
            appPhone:'',
            fansType: '重粉',
            pageSize: 10000,
            pageNum: 1
        });
        
        if (res && res.code === 200 && res.data) {
            const records = res.data.records || res.data.list || res.data || [];
            const newSet = new Set();
            records.forEach(item => {
                if (item.fansPhone) {
                    newSet.add(item.fansPhone.replace(/[^\d]/g, ''));
                }
            });
            window._heavyFansSet = newSet;
            console.log('✅ 重粉数据已更新，共:', window._heavyFansSet.size, '条');
            renderHeavyFansTags(); // 数据就绪后立即渲染
        }
    } catch (e) {
        console.error('❌ 获取重粉数据报错:', e);
    }
}
function getNameToPhone(name){
  const state = window._chat365_state;
  if (!state || !state.contactPersonList) return null;
   
  if (state.contactPersonList.length > 0) { 
     const contact = state.contactPersonList.find(item => item.fansName === name);
     return contact ? contact.fansPhone : null;
  }
  return null;
}
function renderHeavyFansTags() {
    if (!window._heavyFansSet || window._heavyFansSet.size === 0) return;
     const chatListContainer = document.querySelector('div[aria-label="聊天列表"], div[aria-label="Chat list"]');

// 2. 提取所有 role="row" 的元素
    const listItems = chatListContainer ? chatListContainer.querySelectorAll('[role="row"]') : [];
    // 筛选出侧边栏聊天列表的所有项
    // const listItems = document.querySelectorAll('#pane-side div[role="listitem"]', '#pane-side div[role="row"]');
    listItems.forEach(item => {
        // WhatsApp 的联系人名字通常保存在拥有 title 属性的 span 中
        const titleSpan = item.querySelector('span[title][dir="auto"], span[title]');
        if (!titleSpan) return;
        
        const title = titleSpan.getAttribute('data-original-title') || titleSpan.getAttribute('title');
        if (!title) return;
        // 尝试从 title 中提取手机号（如果没存联系人）
        let phoneMatch = getNameToPhone(title)|| title.replace(/[^\d]/g, '')  ;
        let phone = phoneMatch.length > 5 ? phoneMatch : null;
        
        // 如果是已存的名称，从映射表中匹配
        if (!phone && window._contactNameToPhoneMap) {
            phone = window._contactNameToPhoneMap.get(title);
        }
      
        if (phone && window._heavyFansSet.has(phone)) {
            // 如果成功匹配重粉且节点尚未添加重粉标签，则追加
            if (!item.querySelector('.heavy-fan-tag')) {
                
                const createTag = () => {
                    const tag = document.createElement('span'); // 改用 span 防止块级元素折行
                    tag.className = 'heavy-fan-tag';
                    tag.textContent = '重粉';
                    tag.title = '该联系人已被标记为重粉';
                    tag.style.cssText = `
                        color: #f56c6c;
                        background-color: #fef0f0;
                        font-size: 12px;
                        border-radius: 4px;
                        padding: 4px 5px;
                        flex-shrink: 0;
                        display: inline-flex;
                        align-items: center;
                        justify-content: center;
                        border: 1px solid #fde2e2;
                        height: 16px;
                        line-height: normal;
                        font-weight: 500;
                        margin-right: 6px;
                    `;
                    return tag;
                };

                let current = titleSpan;
                let targetContainer = null;
                
                // 向上遍历DOM，寻找负责垂直排列(上下两行)的容器
                while (current && current !== item) {
                    const parent = current.parentElement;
                    if (parent && window.getComputedStyle(parent).flexDirection === 'column') {
                        // current 是第一行(Top Row)，它的下一个兄弟节点就是第二行(Bottom Row)
                        if (current.nextElementSibling) {
                            targetContainer = current.nextElementSibling;
                        }
                        break;
                    }
                    current = parent;
                }

                if (targetContainer) {
                    // 我们要把标签插在该行容器的最后，并确保它另起一行
                    // 1. 确保父容器是垂直布局，或者让标签自占一行
                    const tag = createTag();
                    tag.style.marginTop = '4px'; // 与上方消息文本增加一点间距
                    tag.style.display = 'flex';  // 确保它是块级/弹性布局以占位
                    tag.style.width = 'fit-content';
                    
                    // 移除之前可能存在的 margin-right
                    tag.style.marginRight = '0';

                    targetContainer.appendChild(tag);
                } else {
                    // Fallback：如果没有找到 bottom row，就按原样加在 titleSpan 后面
                    const container = titleSpan.parentElement;
                    if (window.getComputedStyle(container).display !== 'flex') {
                        container.style.display = 'flex';
                        container.style.alignItems = 'center';
                    }
                    const tag = createTag();
                    tag.style.marginRight = '0';
                    tag.style.marginLeft = '6px';
                    container.appendChild(tag);
                }
            }
        } else {
            // 如果不再是重粉，则移除可能已存在的标签
            const existingTag = item.querySelector('.heavy-fan-tag');
            if (existingTag) {
                existingTag.remove();
            }
        }
    });
}

// ==================== UI 同步：更新联系人昵称 ====================
// 将所有的昵称保存到 localStorage 防止刷新页面后丢失
const applyNicknameToDOM = (phone, nickname, sex, occupation, tags) => {
    if (!phone || !nickname) return;
    
    // 提取纯数字用于对比
    const pureTargetPhone = String(phone).replace(/\D/g, '');
    if (!pureTargetPhone) return;

    const getOriginalPhoneFormatted = (str) => {
        const match = str.match(/[\+\d][\d\s\-\(\)]*\d/);
        return match ? match[0].trim() : `+${pureTargetPhone}`;
    };

    const checkAndReplace = (el) => {
        const elTitle = el.getAttribute('title') || '';
        const elText = el.innerText || '';
        
        const isHeader = el.closest('header') !== null;
        
        // 保存原始的 title 以便 getCurrentChatId 持久化追踪原始号码
        if (!el.hasAttribute('data-original-title')) {
            el.setAttribute('data-original-title', elTitle || elText || '');
        }

        const originalTitle = el.getAttribute('data-original-title') || '';
        if (!originalTitle) return;

        // 构建附加的标签文本
        let extraInfo = '';
        if (isHeader) {
            const parts = [];
            if (sex && sex !== '未知' && sex !== 'null' && sex !== 'undefined') parts.push(`[${sex}]`);
            if (occupation && occupation !== 'null' && occupation !== 'undefined') parts.push(`[${occupation}]`);
            if (tags) {
                let tagsStr = '';
                if (Array.isArray(tags)) tagsStr = tags.join(', ');
                else if (typeof tags === 'string') tagsStr = tags;
                if (tagsStr && tagsStr !== 'null' && tagsStr !== 'undefined') parts.push(`[${tagsStr}]`);
            }
            if (parts.length > 0) {
                extraInfo = `  ${parts.join(' ')}`;
            }
        }
        
        // 检查原本有 title 属性的情况
        if (el.hasAttribute('title') && String(originalTitle).replace(/\D/g, '') === pureTargetPhone) {
            const originalPhone = getOriginalPhoneFormatted(originalTitle);
            const newText = isHeader ? `${nickname} ${originalPhone}${extraInfo}` : nickname;
            if (elText !== newText || el.getAttribute('title') !== newText) {
                el.innerText = newText;
                el.setAttribute('title', newText);
            }
            return;
        }

        // 检查本身只包含文本的情况 (没有子节点的情况)
        if (el.children.length === 0 && String(originalTitle).replace(/\D/g, '') === pureTargetPhone) {
            const originalPhone = getOriginalPhoneFormatted(originalTitle);
            const newText = isHeader ? `${nickname} ${originalPhone}${extraInfo}` : nickname;
            if (elText !== newText || el.getAttribute('title') !== newText) {
                el.innerText = newText;
                if (el.hasAttribute('title')) {
                    el.setAttribute('title', newText);
                }
            }
        }
    };

    // 尝试搜索面板和顶部 Header 可能存在的标签
    document.querySelectorAll('span, div[role="button"] div, h2').forEach(el => {
        checkAndReplace(el);
    });
    
    // 还可能是特定 testid 的文本
    document.querySelectorAll('[data-testid="cell-frame-title"] span, span[dir="auto"]').forEach(el => {
        checkAndReplace(el);
    });
};

// ---------------- SQLite 持久化存储 (联系人画像) ----------------

async function savePersonaNickname(phone, nickname, sex, occupation, tag) {
    if (!phone || !nickname) return;
    try {
        await window.electronAPI.dbPut('whatsapp_user_persona', { 
            phone, nickname, sex, occupation, tag, 
            timestamp: Date.now() 
        });
    } catch (e) {
        console.error('savePersonaNickname failed', e);
    }
}

async function getAllPersonaNicknames() {
    try {
        return await window.electronAPI.dbGetAll('whatsapp_user_persona');
    } catch (e) {
        return [];
    }
}

// 后台定时器扫描恢复被刷新的 DOM
// 【性能优化】添加并发锁防止重叠执行；频率 3000ms → 5000ms
let _nicknameRestoreRunning = false;
setInterval(async () => {
    if (_nicknameRestoreRunning) return; // 防止 async 重叠执行
    _nicknameRestoreRunning = true;
    try {
        const savedNicknames = await getAllPersonaNicknames();
        savedNicknames.forEach(record => {
            applyNicknameToDOM(record.phone, record.nickname, record.sex, record.occupation, record.tag);
        });
    } catch (e) {
        console.error('Failed to apply cached nicknames', e);
    } finally {
        _nicknameRestoreRunning = false;
    }
}, 5000);

if (window.electronAPI && window.electronAPI.ipcRenderer) {
    window.electronAPI.ipcRenderer.on('update-contact-nickname', (event, data) => {
        const { phone, nickname, sex, occupation, tag } = data || {};
        if (!phone || !nickname) return;

        console.log(`🔄 [Chat365] 收到昵称更新请求: ${phone} -> ${nickname}`);
        
        savePersonaNickname(phone, nickname, sex, occupation, tag);
        applyNicknameToDOM(phone, nickname, sex, occupation, tag);
    });

    // 监听全局配置更新通知 (由主进程在保存配置后触发)
    window.electronAPI.ipcRenderer.on('config-updated', (event, data) => {
        console.log('🔔 [Chat365] 收到全局配置更新通知:', data);
        syncGlobalConfig();
    });
}

