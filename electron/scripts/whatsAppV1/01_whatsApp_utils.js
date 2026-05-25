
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

/**
 * 格式化会话 ID
 * 规则：
 * - 独立配置：whatsapp:{当前登录手机号}:{联系人手机号}
 * - 全局配置：''
 */
function normalizeWhatsAppChatId(chatId) {
    const raw = String(chatId || '').trim();
    if (!raw || raw === 'default') return '';
    if (raw.startsWith('whatsapp:')) return raw;
    return raw.replace(/\s+/g, ' ');
}

function encodeWhatsAppSessionPart(value) {
    const normalized = String(value || '').trim();
    if (!normalized) return '';
    return encodeURIComponent(normalized);
}

function formatSessionId(chatId) {
    const normalizedChatId = normalizeWhatsAppChatId(chatId);
    if (!normalizedChatId) return '';
    
    // 如果已经是完美格式化好的 sessionId，直接返回以避免二次格式化拼接错误
    if (normalizedChatId.startsWith('whatsapp:')) {
        return normalizedChatId;
    }
    
    const myPhone = (getMyPhone() || '').replace(/\D/g, '') || 'unknown';
    const contactPhone = normalizedChatId.replace(/\D/g, '');
    
    if (contactPhone) {
        // 如果无法获取手机号，退而求其次使用原始 ID，但加上前缀
        return `whatsapp:${myPhone}:${contactPhone}`;
    }
    
    const encodedRawId = encodeWhatsAppSessionPart(normalizedChatId);
    return encodedRawId ? `whatsapp:${myPhone}:raw:${encodedRawId}` : '';
}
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

function notify() {
    const unreadCount = getUnreadCount();
    window.electronAPI.newMsgNotify({platform:'WhatsApp', unreadCount: unreadCount})
}
// 检查文本是否包含中文
function containsChinese(text) {
    return /[\u4e00-\u9fa5]/.test(text || '');
}

function shouldBlockChinese(text, isTranslation = null) {
    const cleanText = (text || '').trim();
    if (!cleanText) return false;

    const hasChinese = containsChinese(cleanText);
    const fyType = typeof window.getFyType === 'function' ? window.getFyType() : 1;
    // 当 fyType 为 1(直发)、5(AI直发)、2(预览) 时，都属于自动翻译模式
    const isAuto = !!globalConfig?.sendAutoTranslate || [1, 2, 5].includes(fyType);
    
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

// 处理空格 换行 
function cleanParagraph(text) {
  let noLineBreaks = text.replace(/[\r\n]+/g, ' ');
  let singleSpaces = noLineBreaks.replace(/\s{2,}/g, ' ');
  return singleSpaces.trim();
}

// 显示敏感词警告提示
function showSensitiveWarning(message) {
    const shouldSkipFooterWarning =
        (typeof window.isNativeFooterUiSuspended === 'function' && window.isNativeFooterUiSuspended()) ||
        (typeof window.isWhatsAppNativeMediaPreviewActive === 'function' && window.isWhatsAppNativeMediaPreviewActive());

    if (shouldSkipFooterWarning) return;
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
}   // 防止同步冲突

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
 * 初始同步日期格式化函数
 */
function formatSyncDate(date) {
    const pad = (n) => n.toString().padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// --- Global Exports ---
if (typeof setSafeInterval !== 'undefined') window.setSafeInterval = setSafeInterval;
if (typeof clearSafeInterval !== 'undefined') window.clearSafeInterval = clearSafeInterval;
if (typeof normalizeWhatsAppChatId !== 'undefined') window.normalizeWhatsAppChatId = normalizeWhatsAppChatId;
if (typeof encodeWhatsAppSessionPart !== 'undefined') window.encodeWhatsAppSessionPart = encodeWhatsAppSessionPart;
if (typeof formatSessionId !== 'undefined') window.formatSessionId = formatSessionId;
if (typeof bufferToBase64 !== 'undefined') window.bufferToBase64 = bufferToBase64;
if (typeof generateUUID !== 'undefined') window.generateUUID = generateUUID;
if (typeof notify !== 'undefined') window.notify = notify;
if (typeof containsChinese !== 'undefined') window.containsChinese = containsChinese;
if (typeof shouldBlockChinese !== 'undefined') window.shouldBlockChinese = shouldBlockChinese;
if (typeof normalizeText !== 'undefined') window.normalizeText = normalizeText;
if (typeof cleanParagraph !== 'undefined') window.cleanParagraph = cleanParagraph;
if (typeof showSensitiveWarning !== 'undefined') window.showSensitiveWarning = showSensitiveWarning;
if (typeof removeLoadingNode !== 'undefined') window.removeLoadingNode = removeLoadingNode;
if (typeof generateLoadingNode !== 'undefined') window.generateLoadingNode = generateLoadingNode;
if (typeof operationNode !== 'undefined') window.operationNode = operationNode;
if (typeof makeDraggable !== 'undefined') window.makeDraggable = makeDraggable;
if (typeof getLocalLanguage !== 'undefined') window.getLocalLanguage = getLocalLanguage;
if (typeof getTargetLanguage !== 'undefined') window.getTargetLanguage = getTargetLanguage;
if (typeof isBufferAllZeros !== 'undefined') window.isBufferAllZeros = isBufferAllZeros;
if (typeof getAudioStats !== 'undefined') window.getAudioStats = getAudioStats;
if (typeof normalizeLangCode !== 'undefined') window.normalizeLangCode = normalizeLangCode;
if (typeof delay !== 'undefined') window.delay = delay;
if (typeof audioBufferToRawBuffer !== 'undefined') window.audioBufferToRawBuffer = audioBufferToRawBuffer;
if (typeof blobToBase64 !== 'undefined') window.blobToBase64 = blobToBase64;
if (typeof blobToPngBase64 !== 'undefined') window.blobToPngBase64 = blobToPngBase64;
if (typeof throttle !== 'undefined') window.throttle = throttle;
if (typeof formatSyncDate !== 'undefined') window.formatSyncDate = formatSyncDate;

void 0;
