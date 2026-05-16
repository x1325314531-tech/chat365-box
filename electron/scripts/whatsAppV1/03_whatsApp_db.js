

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


// 立即执行数据库迁移
migrateWhatsAppDatabases();

// --- Global Exports ---
if (typeof SESSION_INDEPENDENT_AI_DB_NAME !== 'undefined') window.SESSION_INDEPENDENT_AI_DB_NAME = SESSION_INDEPENDENT_AI_DB_NAME;
if (typeof SESSION_INDEPENDENT_AI_STORE_NAME !== 'undefined') window.SESSION_INDEPENDENT_AI_STORE_NAME = SESSION_INDEPENDENT_AI_STORE_NAME;
if (typeof DEFAULT_LOCAL_AI_CONFIG !== 'undefined') window.DEFAULT_LOCAL_AI_CONFIG = DEFAULT_LOCAL_AI_CONFIG;
if (typeof sessionIndependentAiConfigDBInstance !== 'undefined') window.sessionIndependentAiConfigDBInstance = sessionIndependentAiConfigDBInstance;
if (typeof migrateWhatsAppDatabases !== 'undefined') window.migrateWhatsAppDatabases = migrateWhatsAppDatabases;
if (typeof getSessionIndependentAiConfig !== 'undefined') window.getSessionIndependentAiConfig = getSessionIndependentAiConfig;
if (typeof saveSessionIndependentAiConfig !== 'undefined') window.saveSessionIndependentAiConfig = saveSessionIndependentAiConfig;
if (typeof saveVoiceCache !== 'undefined') window.saveVoiceCache = saveVoiceCache;
if (typeof getVoiceCache !== 'undefined') window.getVoiceCache = getVoiceCache;
if (typeof polishCacheDBInstance !== 'undefined') window.polishCacheDBInstance = polishCacheDBInstance;
if (typeof openPolishCacheDB !== 'undefined') window.openPolishCacheDB = openPolishCacheDB;
if (typeof getPolishCache !== 'undefined') window.getPolishCache = getPolishCache;
if (typeof savePolishCache !== 'undefined') window.savePolishCache = savePolishCache;
if (typeof saveSentMessage !== 'undefined') window.saveSentMessage = saveSentMessage;
if (typeof getSentMessage !== 'undefined') window.getSentMessage = getSentMessage;
if (typeof getAllSentMessages !== 'undefined') window.getAllSentMessages = getAllSentMessages;
if (typeof generateCacheKey !== 'undefined') window.generateCacheKey = generateCacheKey;
if (typeof saveTranslationCache !== 'undefined') window.saveTranslationCache = saveTranslationCache;
if (typeof getTranslationCache !== 'undefined') window.getTranslationCache = getTranslationCache;
if (typeof getTranslationByOriginalText !== 'undefined') window.getTranslationByOriginalText = getTranslationByOriginalText;
if (typeof savePersonaNickname !== 'undefined') window.savePersonaNickname = savePersonaNickname;
if (typeof getAllPersonaNicknames !== 'undefined') window.getAllPersonaNicknames = getAllPersonaNicknames;

void 0;