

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


// 图片翻译语言选择
let fromImageLang = 'en';
let targetImageLang = 'zh';

// --- 图片翻译功能 ---

function processImageMessageList() {
    const imageMessages = document.querySelectorAll('.message-in img, .message-out img');
    imageMessages.forEach(img => {
        // 排除头像、表情和已处理的小图
        // 增加对 [data-testid="profile-photo"], [data-testid="chat-avatar"] 以及头像常见路径 /pp? 的排除
        const alt = img.getAttribute('alt') || '';
        const title = img.getAttribute('title') || '';
        const src = img.currentSrc || img.src || '';
        const isEmojiAsset = /\/emoji\//i.test(src) || /emoji\/v\//i.test(src);
        const isEmojiMessageNode =
            !!img.closest('[data-testid="selectable-text"]') ||
            !!img.closest('.selectable-text') ||
            !!img.closest('.copyable-text') ||
            img.getAttribute('data-testid') === 'selectable-text';
        if (isEmojiAsset ||
            (isEmojiMessageNode && img.naturalWidth > 0 && img.naturalWidth <= 96 && img.naturalHeight > 0 && img.naturalHeight <= 96) ||
            img.naturalWidth > 0 && img.naturalWidth < 33 || 
            img.closest('[data-testid="profile-photo"]') || 
            img.closest('[data-testid="chat-avatar"]') || 
            img.closest('[data-testid="attached-gif"]') || 
            src.includes('/pps?') ||
            src.includes('/pp?') ||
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
        if (typeof window.captureNativeUploadDomSnapshot === 'function' && dialog) {
            window.captureNativeUploadDomSnapshot('媒体预览 observer 检测到 data-animate-media-viewer');
        }
        
        if (dialog) {
            const previewImg = dialog.querySelector('img[src^="blob:"]');
            if (typeof window.logNativeUploadDebug === 'function') {
                window.logNativeUploadDebug('媒体预览 observer 命中', {
                    dialogFound: true,
                    previewImgFound: !!previewImg,
                    naturalWidth: previewImg?.naturalWidth || 0
                });
            }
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

// --- Global Exports ---
if (typeof MediaInterceptor !== 'undefined') window.MediaInterceptor = MediaInterceptor;
if (typeof processImageMessageList !== 'undefined') window.processImageMessageList = processImageMessageList;
if (typeof startMediaPreviewMonitor !== 'undefined') window.startMediaPreviewMonitor = startMediaPreviewMonitor;
if (typeof addTranslateButtonToPreview !== 'undefined') window.addTranslateButtonToPreview = addTranslateButtonToPreview;
if (typeof ensureHtml2Canvas !== 'undefined') window.ensureHtml2Canvas = ensureHtml2Canvas;
if (typeof translateImageInWhatsApp !== 'undefined') window.translateImageInWhatsApp = translateImageInWhatsApp;
if (typeof fromImageLang !== 'undefined') window.fromImageLang = fromImageLang;
if (typeof targetImageLang !== 'undefined') window.targetImageLang = targetImageLang;
if (typeof window.SCRM_BLOB_MAP !== 'undefined') window.window.SCRM_BLOB_MAP = window.SCRM_BLOB_MAP;

void 0;
