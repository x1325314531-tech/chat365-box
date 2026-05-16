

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

// --- Global Exports ---
if (typeof audioCacheMap !== 'undefined') window.audioCacheMap = audioCacheMap;
if (typeof getCanonicalVoiceContainer !== 'undefined') window.getCanonicalVoiceContainer = getCanonicalVoiceContainer;
if (typeof audioSourceMap !== 'undefined') window.audioSourceMap = audioSourceMap;
if (typeof currentRecorder !== 'undefined') window.currentRecorder = currentRecorder;
if (typeof audioChunks !== 'undefined') window.audioChunks = audioChunks;
if (typeof recordedAudioBlob !== 'undefined') window.recordedAudioBlob = recordedAudioBlob;
if (typeof currentAudioElement !== 'undefined') window.currentAudioElement = currentAudioElement;
if (typeof recordingStateMap !== 'undefined') window.recordingStateMap = recordingStateMap;
if (typeof voiceRecordingData !== 'undefined') window.voiceRecordingData = voiceRecordingData;
if (typeof autoCaptureVoice !== 'undefined') window.autoCaptureVoice = autoCaptureVoice;
if (typeof setVoiceTranslateBtnState !== 'undefined') window.setVoiceTranslateBtnState = setVoiceTranslateBtnState;
if (typeof processVoiceMessageList !== 'undefined') window.processVoiceMessageList = processVoiceMessageList;
if (typeof startVoiceMessageMonitor !== 'undefined') window.startVoiceMessageMonitor = startVoiceMessageMonitor;
if (typeof startAudioRecording !== 'undefined') window.startAudioRecording = startAudioRecording;
if (typeof stopAudioRecording !== 'undefined') window.stopAudioRecording = stopAudioRecording;
if (typeof saveRecordingToCache !== 'undefined') window.saveRecordingToCache = saveRecordingToCache;
if (typeof convertWebMToWAV !== 'undefined') window.convertWebMToWAV = convertWebMToWAV;
if (typeof audioBufferToRawPcm !== 'undefined') window.audioBufferToRawPcm = audioBufferToRawPcm;
if (typeof resampleAudioBuffer !== 'undefined') window.resampleAudioBuffer = resampleAudioBuffer;
if (typeof getVoiceAudioBuffer !== 'undefined') window.getVoiceAudioBuffer = getVoiceAudioBuffer;
if (typeof translateVoiceMessage !== 'undefined') window.translateVoiceMessage = translateVoiceMessage;
if (typeof displayVoiceTranslation !== 'undefined') window.displayVoiceTranslation = displayVoiceTranslation;
if (typeof displayVoiceTranslationError !== 'undefined') window.displayVoiceTranslationError = displayVoiceTranslationError;

void 0;