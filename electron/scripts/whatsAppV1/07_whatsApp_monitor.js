

// ==========================================================

// ---------- 鍘熺敓闄勪欢/濯掍綋棰勮璁╄矾涓庝腑鏂囨帓鏌ユ棩蹇楋紙涓?06 閰嶅悎锛?----------
function shouldYieldToNativeWhatsAppUi(footer = document.querySelector('footer')) {
    const nativePauseUntil = Math.max(
        Number(window._chat365_state?._nativeFooterUiSuspendedUntil || 0),
        Number(window._chat365_state?._nativeMediaPreviewFlowUntil || 0)
    );
    if (nativePauseUntil > Date.now()) {
        if (typeof window.isWhatsAppStandardComposerFooter === 'function' &&
            window.isWhatsAppStandardComposerFooter(footer)) {
            return false;
        }
        return true;
    }

    if (typeof window.isNativeFooterUiSuspended === 'function' && window.isNativeFooterUiSuspended()) {
        return true;
    }
    if (typeof window.isWhatsAppNativeMediaPreviewActive === 'function' && window.isWhatsAppNativeMediaPreviewActive()) {
        return true;
    }
    if (typeof window.isWhatsAppStandardComposerFooter === 'function') {
        return !window.isWhatsAppStandardComposerFooter(footer);
    }
    return false;
}

function cleanupMonitorFooterEnhancements() {
    if (typeof window.cleanupChat365FooterEnhancements === 'function') {
        window.cleanupChat365FooterEnhancements();
        return;
    }
    document.getElementById('chat365-toolbars-wrapper')?.remove();
    document.getElementById('chat365-pdr-panel')?.remove();
    document.getElementById('translationPreviewNode')?.remove();
    document.getElementById('imageLangSelectionContainer')?.remove();
    document.getElementById('footerTranslateButton')?.remove();
}

function summarizeChat365Node(node) {
    if (!(node instanceof Element)) return String(node);
    const rect = node.getBoundingClientRect?.() || { width: 0, height: 0, x: 0, y: 0 };
    return {
        tag: node.tagName,
        id: node.id || '',
        testid: node.getAttribute?.('data-testid') || '',
        className: String(node.className || '').slice(0, 120),
        x: Math.round(rect.x || 0),
        y: Math.round(rect.y || 0),
        w: Math.round(rect.width || 0),
        h: Math.round(rect.height || 0)
    };
}

function describeFileInput(input) {
    if (!(input instanceof HTMLInputElement) || input.type !== 'file') return '非 file input';
    let current = input;
    const parentChain = [];
    for (let depth = 0; current && depth < 5; depth++) {
        parentChain.push(current.tagName?.toLowerCase?.() || 'unknown');
        current = current.parentElement;
    }
    return {
        accept: input.getAttribute('accept') || '',
        multiple: !!input.multiple,
        inFooter: !!input.closest('footer'),
        inMain: !!input.closest('#main'),
        inPaneSide: !!input.closest('#pane-side'),
        parentChain
    };
}

function isNativeUploadDebugActive() {
    return Number(window._chat365_state?._nativeUploadDebugUntil || 0) > Date.now();
}

function logNativeUploadDebug(label, extra = null) {
    if (!isNativeUploadDebugActive()) return;
    if (extra !== null) {
        console.log(`[鍘熺敓涓婁紶鎺掓煡] ${label}`, extra);
    } else {
        console.log(`[鍘熺敓涓婁紶鎺掓煡] ${label}`);
    }
}

function captureNativeUploadDomSnapshot(reason) {
    if (!isNativeUploadDebugActive()) return;
    const mediaEditorCanvas = document.querySelector('div[data-testid="media-editor-canvas"]');
    const mediaViewer = document.querySelector('div[data-animate-media-viewer="true"]');
    const blobMedia = Array.from(document.querySelectorAll('#main img[src^="blob:"], #main video[src^="blob:"], #main canvas'));
    const footer = document.querySelector('footer');
    const composer = footer?.querySelector('div[contenteditable="true"]');

    logNativeUploadDebug(`${reason} DOM快照`, {
        mediaEditorCanvas: mediaEditorCanvas ? summarizeChat365Node(mediaEditorCanvas) : '未出现',
        mediaViewer: mediaViewer ? summarizeChat365Node(mediaViewer) : '未出现',
        blobMediaCount: blobMedia.length,
        firstBlobMedia: blobMedia[0] ? summarizeChat365Node(blobMedia[0]) : '无',
        footer: footer ? summarizeChat365Node(footer) : '未出现',
        composer: composer ? summarizeChat365Node(composer) : '未出现',
        toolbarsWrapper: !!document.getElementById('chat365-toolbars-wrapper'),
        previewNode: !!document.getElementById('translationPreviewNode')
    });
}

function beginNativeUploadDebug(source, fileInput = null) {
    window._chat365_state = window._chat365_state || {};
    window._chat365_state._nativeUploadDebugUntil = Date.now() + 12000;
    const files = fileInput?.files ? Array.from(fileInput.files).map(file => ({
        name: file.name,
        type: file.type,
        size: file.size
    })) : [];
    logNativeUploadDebug(`开始追踪: ${source}`, {
        files,
        fileInput: fileInput ? summarizeChat365Node(fileInput) : '无',
        fileInputDetail: fileInput ? describeFileInput(fileInput) : '无'
    });
}

function detectUploadIntentFromActionHost(actionHost) {
    const actionText = [
        actionHost?.textContent || '',
        actionHost?.getAttribute?.('aria-label') || '',
        actionHost?.getAttribute?.('title') || '',
        actionHost?.getAttribute?.('data-icon') || '',
        actionHost?.querySelector?.('[data-icon]')?.getAttribute?.('data-icon') || ''
    ].join(' ').toLowerCase();

    if (/(photo|photos|video|media|gallery|image|images|鍥剧墖|鐓х墖|瑙嗛)/.test(actionText)) return 'photos_videos';
    if (/(document|documents|file|files|doc|pdf|鏂囨。|鏂囦欢)/.test(actionText)) return 'documents';
    return 'unknown';
}

function detectUploadIntentFromFileInput(input) {
    if (!(input instanceof HTMLInputElement) || input.type !== 'file') return 'unknown';
    const accept = normalizeFileAccept(input);
    if (accept.includes('image/*') && accept.includes('video/')) return 'photos_videos';
    if (!accept.includes('image/*') && !accept.includes('video/')) return 'documents';
    return 'unknown';
}

function normalizeFileAccept(input) {
    return String(input?.getAttribute?.('accept') || '').toLowerCase().replace(/\s/g, '');
}

function isChatComposerFileInput(input) {
    if (!(input instanceof HTMLInputElement) || input.type !== 'file') return false;
    return !!input.closest('footer, #main');
}

function doesFileInputMatchIntent(input, intent = 'unknown') {
    if (!(input instanceof HTMLInputElement) || input.type !== 'file') return false;
    const accept = normalizeFileAccept(input);
    if (intent === 'photos_videos') {
        return accept.includes('image/*') && accept.includes('video/') && input.multiple;
    }
    if (intent === 'documents') {
        return !accept.includes('image/*') && !accept.includes('video/');
    }
    return true;
}

function scoreComposerFileInput(input, intent = 'unknown') {
    if (!(input instanceof HTMLInputElement) || input.type !== 'file') return -1;
    const accept = normalizeFileAccept(input);
    let score = 0;
    if (isChatComposerFileInput(input)) score += 100;
    if (input.closest('footer')) score += 80;
    if (input.closest('#main')) score += 40;
    if (intent === 'photos_videos') {
        if (accept.includes('image/*')) score += 50;
        if (accept.includes('video/')) score += 60;
        if (input.multiple) score += 40;
    } else if (intent === 'documents') {
        if (!accept.includes('image/*') && !accept.includes('video/')) score += 90;
    }
    if (input.closest('body') && !input.closest('#main') && !input.closest('footer')) score -= 40;
    return score;
}

function getPreferredComposerFileInput(intent = 'unknown') {
    return Array.from(document.querySelectorAll('input[type="file"]'))
        .filter((input) => doesFileInputMatchIntent(input, intent))
        .sort((a, b) => scoreComposerFileInput(b, intent) - scoreComposerFileInput(a, intent))[0] || null;
}

function beginComposerUploadContext(source, trigger = null) {
    window._chat365_state = window._chat365_state || {};
    window._chat365_state._nativeUploadDebugUntil = Date.now() + 12000;
    const intent = detectUploadIntentFromActionHost(trigger);
    const preferredInput = getPreferredComposerFileInput(intent);
    window._chat365_state._nativeComposerUploadContext = {
        source,
        intent,
        expiresAt: Date.now() + 15000,
        preferredInput
    };
    console.log('[原生上传排查] 建立聊天区原生上传上下文', {
        source,
        intent,
        preferredInput: preferredInput ? summarizeChat365Node(preferredInput) : '未找到'
    });
    logNativeUploadDebug('建立聊天区原生上传上下文', {
        source,
        intent,
        preferredInput: preferredInput ? summarizeChat365Node(preferredInput) : '未找到'
    });
}

function getComposerUploadContext() {
    const context = window._chat365_state?._nativeComposerUploadContext;
    if (!context) return null;
    if (Number(context.expiresAt || 0) <= Date.now()) {
        window._chat365_state._nativeComposerUploadContext = null;
        return null;
    }
    return context;
}

function clearComposerUploadContext(reason = '') {
    if (reason) logNativeUploadDebug(`清除聊天区原生上传上下文: ${reason}`);
    if (window._chat365_state) window._chat365_state._nativeComposerUploadContext = null;
}

function isBodyLevelHiddenFileInput(input) {
    if (!(input instanceof HTMLInputElement) || input.type !== 'file') return false;
    return !input.closest('footer') && !input.closest('#main');
}

function copyFilesToComposerInput(fromInput, toInput) {
    if (!(fromInput instanceof HTMLInputElement) || !(toInput instanceof HTMLInputElement)) return false;
    if (!fromInput.files || fromInput.files.length === 0) return false;
    try {
        const dataTransfer = new DataTransfer();
        Array.from(fromInput.files).forEach((file) => dataTransfer.items.add(file));
        toInput.files = dataTransfer.files;
        return true;
    } catch (error) {
        console.warn('copyFilesToComposerInput 失败:', error);
        return false;
    }
}

window.logNativeUploadDebug = logNativeUploadDebug;
window.captureNativeUploadDomSnapshot = captureNativeUploadDomSnapshot;
window.shouldYieldToNativeWhatsAppUi = shouldYieldToNativeWhatsAppUi;
window.cleanupMonitorFooterEnhancements = cleanupMonitorFooterEnhancements;

function teardownSidebarResizeUi(reason = '') {
    const styleEl = document.getElementById('custom-whatsapp-sidebar-style');
    if (styleEl) styleEl.remove();

    const iconBtn = document.getElementById('side-resize-trigger-btn');
    if (iconBtn) iconBtn.remove();

    document.querySelectorAll('.custom-whatsapp-sidebar').forEach((wrapper) => {
        wrapper.classList.remove('custom-whatsapp-sidebar');
        wrapper.style.removeProperty('width');
        wrapper.style.removeProperty('max-width');
        wrapper.style.removeProperty('flex');
        wrapper.style.removeProperty('min-width');
        wrapper.style.removeProperty('border-right');
        wrapper.style.removeProperty('position');
    });

    const side = document.querySelector('#side') || document.querySelector('[data-testid="side-panel"]');
    if (side instanceof HTMLElement) {
        side.style.removeProperty('width');
        side.style.removeProperty('border-right');
    }

    if (reason) {
        console.log('[原生上传排查] 已卸载侧边栏拉伸样式', { reason });
    }
}

window.teardownSidebarResizeUi = teardownSidebarResizeUi;

function disconnectInjectAiToolbarWatcher(reason = '') {
    const state = window._chat365_state || {};
    if (state._injectAiToolbarObserver) {
        try {
            state._injectAiToolbarObserver.disconnect();
        } catch (_) { }
        state._injectAiToolbarObserver = null;
    }
    if (state._injectAiToolbarObserverTimer) {
        clearTimeout(state._injectAiToolbarObserverTimer);
        state._injectAiToolbarObserverTimer = null;
    }
    if (reason) {
        console.log('[AI] 停止监听工具栏补注入', { reason });
    }
}

function scheduleInjectAiToolbarBurst(reason = 'unknown', delays = [0, 80, 180, 320, 520, 900, 1400]) {
    window._chat365_state = window._chat365_state || {};
    disconnectInjectAiToolbarWatcher(`重新建立监听: ${reason}`);

    const logAndTryInject = (trigger = 'unknown') => {
        const footer = document.querySelector('footer');
        const composer = footer?.querySelector('div[contenteditable="true"]');
        const wrapperEl = document.getElementById('chat365-toolbars-wrapper');
        const currentChatId =
            window._chat365_state?.currentChatId ||
            (typeof getCurrentChatId === 'function' ? getCurrentChatId() : '');
        const shouldYield = shouldYieldToNativeWhatsAppUi();
        const hasWrapper = !!wrapperEl;

        console.log('[AI] 联系人切换后补注入工具栏', {
            reason,
            trigger,
            shouldYield,
            hasFooter: !!footer,
            footer: footer ? summarizeChat365Node(footer) : '未找到',
            hasComposer: !!composer,
            composer: composer ? summarizeChat365Node(composer) : '未找到',
            hasWrapper,
            wrapper: hasWrapper ? summarizeChat365Node(wrapperEl) : '未找到',
            currentChatId: currentChatId || '未找到',
        });

        if (shouldYield) return false;
        if (!footer || !composer || !currentChatId) return false;
         
        if (typeof injectAiToolbar === 'function'&&  hasWrapper) {
            injectAiToolbar();
        }

        const injectedWrapper = document.getElementById('chat365-toolbars-wrapper');
        if (injectedWrapper) {
            disconnectInjectAiToolbarWatcher(`注入成功: ${reason}`);
            return true;
        }
        return false;
    };

    logAndTryInject('immediate');

    const observeTarget = document.getElementById('main') || document.body;
    const observer = new MutationObserver(() => {
        logAndTryInject('mutation');
    });
    observer.observe(observeTarget, { childList: true, subtree: true, attributes: true });
    window._chat365_state._injectAiToolbarObserver = observer;

    // window._chat365_state._injectAiToolbarObserverTimer = setTimeout(() => {
    //     disconnectInjectAiToolbarWatcher(`监听超时: ${reason}`);
    // }, 4000);
}

function setupSidebarResizeObserver() {
    if (window._chat365_sidebarResizeObserver) return;

    let debounceTimer = null;
    const triggerResizeSync = (reason = 'unknown') => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
            try {
                console.log('[Sidebar] 监听到布局变化，准备同步侧边栏宽度', { reason });
                if (typeof window.initSidebarResize === 'function') {
                    window.initSidebarResize();
                } else {
                    console.warn('[Sidebar] 同步侧边栏宽度跳过: initSidebarResize 尚未挂载到 window');
                }
            } catch (error) {
                console.warn('[Sidebar] 同步侧边栏宽度失败:', reason, error);
            }
        }, 80);
    };

    triggerResizeSync('setupSidebarResizeObserver 初始触发');

    const observer = new MutationObserver((mutations) => {
        let shouldSync = false;
        for (const mutation of mutations) {
            if (mutation.type === 'attributes') {
                const target = mutation.target;
                if (!(target instanceof Element)) continue;
                if (
                    target.id === 'side' ||
                    target.id === 'main' ||
                    target.tagName === 'HEADER' ||
                    target.matches?.('[data-testid="side-panel"], [data-testid="drawer-left"]')
                ) {
                    shouldSync = true;
                    break;
                }
            }

            if (mutation.type === 'childList') {
                const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
                for (const node of nodes) {
                    if (!(node instanceof Element)) continue;
                    if (
                        node.id === 'side' ||
                        node.id === 'main' ||
                        node.tagName === 'HEADER' ||
                        node.querySelector?.('#side, #main, header, [data-testid="side-panel"], [data-testid="drawer-left"]') ||
                        node.matches?.('#side, #main, header, [data-testid="side-panel"], [data-testid="drawer-left"]')
                    ) {
                        shouldSync = true;
                        break;
                    }
                }
                if (shouldSync) break;
            }
        }

        if (shouldSync) {
            triggerResizeSync('MutationObserver');
        }
    });

    observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'aria-hidden']
    });

    window._chat365_sidebarResizeObserver = observer;
}

// 鏇存柊棰勮UI
function updatePreviewUI(text, isLoading = false) {
    if (shouldYieldToNativeWhatsAppUi()) {
        cleanupMonitorFooterEnhancements();
        return;
    }
    const shouldKeepBottomPinned =
        typeof window.isChatViewportNearBottom === 'function' &&
        window.isChatViewportNearBottom(180);
    const footer = document.querySelector('footer');
    // 骞傜瓑鎬ф鏌ワ細濡傛灉鍐呭娌″彉銆佸姞杞界姸鎬佹病鍙橈紝涓斿凡缁忔寕杞藉埌褰撳墠鐨?footer 涓婏紝鍒欎笉閲嶅娓叉煋
    if (previewNode &&
        previewNode.style.display === 'flex' &&
        currentPreviewText === text &&
        lastPreviewIsLoading === isLoading &&
        previewNode.parentElement === footer) {
        return;
    }

    // 鏇存柊鐘舵€佽褰?
    lastPreviewIsLoading = isLoading;

    if (!previewNode) {
        previewNode = document.createElement('div');
        previewNode.id = 'translationPreviewNode';

        // 娣诲姞澧炲己鐨勫姩鐢诲拰鏍峰紡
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

    // 鍏抽敭淇锛氱‘淇?previewNode 濮嬬粓鍦ㄥ綋鍓嶇殑 footer 涓?(闃叉浼氳瘽鍒囨崲瀵艰嚧鐨?DOM 涓㈠け)
    if (footer && previewNode && previewNode.parentElement !== footer) {
        footer.style.position = 'relative';
        footer.appendChild(previewNode);
    }

    if (isLoading || text) {
        currentPreviewText = text || '';

        let headerHtml = `
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px;">
                <div style="display: flex; align-items: center; gap: 8px;">
                    <span style="font-size: 12px; font-weight: 600; color: #2ed36a;">缈昏瘧棰勮</span>
                    <span style="font-size: 10px; color: #8696a0; margin-top: 4px;"> 鍙屽嚮璇戞枃鍖哄煙鍗冲彲杩涜淇敼锛屽湪娑堟伅杈撳叆妗嗘寜 Enter 鍙戦€佹渶缁堣瘧鏂?/span>
                    ${isLoading ? '<div class="preview-spinner"></div>' : ''}
                </div>
                ${!isLoading && text ? `
                    <div style="display: flex; gap: 4px;">
                        <div class="preview-action-btn" id="previewRestoreBtn" title="鎭㈠鏂囨湰">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path>
                                <path d="M3 3v5h5"></path>
                            </svg>
                        </div>
                        <div class="preview-action-btn" id="previewCopyBtn" title="澶嶅埗鏂囨湰">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                            </svg>
                        </div>
                        <div class="preview-action-btn" id="previewEditBtn" title="淇敼鏂囨湰">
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
            `<div id="previewTextContainer" style="color: #3b3c3e; line-height: 1.4; font-weight: 450; cursor: pointer; min-height: 20px; margin-left:120px" title="鍙屽嚮杩涜淇敼">${text}</div>`;

        previewNode.innerHTML = headerHtml + contentHtml;
        previewNode.style.display = 'flex';

        if (!isLoading && text) {
            // 缁戝畾浜嬩欢
            const textContainer = previewNode.querySelector('#previewTextContainer');
            const restoreBtn = previewNode.querySelector('#previewRestoreBtn');
            const copyBtn = previewNode.querySelector('#previewCopyBtn');
            const editBtn = previewNode.querySelector('#previewEditBtn');

            const startEditing = () => {
                textContainer.contentEditable = 'true';
                textContainer.style.background = '#f0f2f5';
                textContainer.style.padding = '4px 8px';
                textContainer.style.borderRadius = '4px';
                textContainer.style.border = '1px solid #2ed36a'
                textContainer.style.outline = 'none';
                textContainer.focus();

                // 鑱氱劍鍙婂叏閫?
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
                        e.stopPropagation();
                        e.stopImmediatePropagation();
                        currentPreviewText = textContainer.innerText;
                        textContainer.blur();
                        // 缁撴潫缂栬緫锛屼絾涓嶇珛鍗冲彂閫侊紝璁╃敤鎴峰湪涓昏緭鍏ユ鍥炶溅纭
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

    // 鏅鸿兘鍙屽悜楂樺害寰皟锛氶潰鏉挎樉绀烘垨闅愯棌鏃剁珛鍗冲井璋冨苟鎺掑伐鍏锋爮浣嶇疆
    if (typeof window.adjustToolbarsWrapperPosition === 'function') {
        window.adjustToolbarsWrapperPosition();
    }
    if (shouldKeepBottomPinned && typeof window.scheduleScrollChatToBottomAggressive === 'function') {
        window.scheduleScrollChatToBottomAggressive('preview-ui', {
            category: 'layout',
            delays: [120, 360, 720]
        });
    }
}

// 鏍囧織浣嶏細褰撶▼搴忓唴閮ㄨ皟鐢?sendMsg() 鏃讹紝璺宠繃鍙戦€佹寜閽殑缈昏瘧鎷︽埅
window._isSendingProgrammatically = window._isSendingProgrammatically || false;
window._chat365_scrollBottomTimers = window._chat365_scrollBottomTimers || {};

function clearScheduledScrollToBottom(category = 'default') {
    const timerMap = window._chat365_scrollBottomTimers;
    if (!timerMap || !Array.isArray(timerMap[category])) return;
    timerMap[category].forEach(timerId => clearTimeout(timerId));
    timerMap[category] = [];
}

function scheduleScrollChatToBottomAggressive(reason = 'unknown', options = {}) {
    const category = options.category || 'default';
    const delays = Array.isArray(options.delays) && options.delays.length
        ? options.delays
        : [80, 260, 520, 900, 1400];

    clearScheduledScrollToBottom(category);
    if (!Array.isArray(window._chat365_scrollBottomTimers[category])) {
        window._chat365_scrollBottomTimers[category] = [];
    }

    delays.forEach(delay => {
        const timerId = setTimeout(() => {
            try {
                console.log(`馃摐 [Scroll] 瑙﹀彂琛ュ伩婊氬姩: ${reason} (+${delay}ms)`);
                scrollChatToBottomAggressive();
            } catch (error) {
                console.error('鉂?[Scroll] 琛ュ伩婊氬姩澶辫触:', error);
            }
        }, delay);
        window._chat365_scrollBottomTimers[category].push(timerId);
    });
}

function getChatScrollContainers() {
    const mainEl = document.querySelector('#main');
    if (!mainEl) return [];

    return Array.from(mainEl.querySelectorAll('div'))
        .filter(div => {
            const style = window.getComputedStyle(div);
            return (style.overflowY === 'auto' || style.overflowY === 'scroll')
                && div.scrollHeight > div.clientHeight + 24;
        })
        .sort((a, b) => b.clientHeight - a.clientHeight);
}

function isChatViewportNearBottom(threshold = 160) {
    const containers = getChatScrollContainers();
    for (const container of containers) {
        const distanceToBottom = container.scrollHeight - container.clientHeight - container.scrollTop;
        if (distanceToBottom <= threshold) {
            return true;
        }
    }

    const scrollDownBtn = document.querySelector('[data-testid="chat-composer-scroll-to-bottom"]') ||
        document.querySelector('span[data-icon="chevron-down"]')?.closest('button') ||
        document.querySelector('span[data-icon="chevron-down"]')?.closest('[role="button"]');

    return !scrollDownBtn;
}

function sendMsg(retryCount = 0) {
    let sendButton = document.querySelector('footer span[data-icon="wds-ic-send-filled"]')?.parentNode;
    if (sendButton) {
        _isSendingProgrammatically = true;
        sendButton.click();
        _isSendingProgrammatically = false;
        scheduleScrollChatToBottomAggressive('sendMsg', {
            category: 'send',
            delays: [80, 260, 520, 900, 1400, 2200, 3200]
        });
        console.log('消息已发送');
    } else {
        if (retryCount < 10) {
            console.log(`发送按钮当前尚不存在，延迟 100ms 重试 (${retryCount + 1}/10)...`);
            setTimeout(() => sendMsg(retryCount + 1), 100);
        } else {
            console.log('发送按钮最终未找到，放弃点击发送。');
        }
    }
}

// 鏍囧織浣嶏細闃叉閲嶅瑙﹀彂棰勮纭
window._isConfirmingPreview = window._isConfirmingPreview || false;

function hasActiveTranslationPreview() {
    return !!(previewNode && previewNode.style.display === 'flex' && currentPreviewText && currentPreviewText.trim());
}

// 纭骞跺彂閫侀瑙堢殑鏈€缁堝唴瀹?
async function confirmPreviewAndSend() {
    if (_isConfirmingPreview || !currentPreviewText || !currentPreviewText.trim()) {
        console.log('馃毇 [Confirm] 纭璺宠繃:', {
            isConfirming: _isConfirmingPreview,
            hasSource: !!lastPreviewedSource,
            hasCurrent: !!currentPreviewText
        });
        return;
    }

    const previewTextContainer = document.getElementById('previewTextContainer');
    const latestPreviewText = ((previewTextContainer && previewTextContainer.innerText) || currentPreviewText || '').trim();

    _isConfirmingPreview = true;
    currentPreviewText = latestPreviewText;
    const finalTranslated = latestPreviewText;
    const original = (lastPreviewedSource || '').trim();

    // --- 鏂板锛氫腑鏂囨秷鎭嫤鎴€昏緫 ---
    if (original && shouldBlockChinese(original)) {
        console.warn('[Confirm] 原消息包含中文，拦截发送');
        window.electronAPI.showNotification({
            message: '开启了禁用中文消息，无法发送',
            type: 'is-danger'
        });
        _isConfirmingPreview = false;
        return;

    }

    // 棰勮妯″紡鐩殑灏辨槸鍙戝鏂囷紝璇戞枃鍚腑鏂囨椂鏃犳潯浠舵嫤鎴?
    if (containsChinese(finalTranslated)) {
        console.warn('[Confirm] 译文包含中文，拦截发送');
        window.electronAPI.showNotification({
            message: '译文包含中文，已拦截发送',
            type: 'is-danger'
        });
        _isConfirmingPreview = false;
        return;
    }

    console.log('馃殌 [Confirm] 寮€濮嬪彂閫佹渶缁堝唴瀹?', finalTranslated.substring(0, 30));

    try {
        // 1. 绔嬪嵆娓呴櫎棰勮 UI
        updatePreviewUI(null);
        if ((globalConfig?.sendAutoTranslate && globalConfig?.translatePreview) || (globalAiTranslateConfig?.aiTranslationToggle == 'ai' && globalAiTranslateConfig?.aiTranslationPreview)) {
            const editableDiv = document.querySelector('footer div[aria-owns="emoji-suggestion"][contenteditable="true"]');
            if (editableDiv) {
                // 褰诲簳鏃犳劅闅愯棌锛氶伩鍏嶅叏閫夈€佸垹闄ゅ拰鎻掑叆鏃舵枃瀛楅棯鐑?
                const originalOpacity = editableDiv.style.opacity || '1';
                editableDiv.style.opacity = '0';
                editableDiv.style.caretColor = 'transparent';

                editableDiv.focus();
                setTimeout(() => {
                    document.execCommand('selectAll', false, null);
                    setTimeout(() => {
                        document.execCommand('delete', false, null);
                        setTimeout(() => {
                            document.execCommand('insertText', false, finalTranslated);
                        }, 50)
                    }, 100)
                }, 150)
                console.log('wwwwwwwww 鏃犳劅娉ㄥ叆', finalTranslated);
                setTimeout(() => {
                    sendMsg();
                    console.log('[Confirm] 最终内容已发送');

                    // 鎭㈠鍙鎬?(濡傛灉鐢ㄦ埛娌℃湁鍒犻櫎锛屽垯鎭㈠锛涗繚闄╄捣瑙?
                    setTimeout(() => {
                        if (editableDiv) {
                            editableDiv.style.opacity = '';
                            editableDiv.style.caretColor = '';
                        }
                    }, 50);

                    // 3. 寤惰繜娣诲姞鍘熸枃瀵圭収鏄剧ず锛堢瓑寰?DOM 娓叉煋鍑烘柊娑堟伅锛?
                    if (original) {
                        setTimeout(() => {
                            addOriginalTextToSentMessage(original, finalTranslated);
                        }, 150);
                    }

                    // 4. 褰诲簳閲嶇疆鐘舵€侊紝骞跺啀娆″己鍒堕殣钘廢I
                    lastPreviewedTranslation = '';
                    lastPreviewedSource = '';
                    currentPreviewText = '';
                    updatePreviewUI(null);

                    // 涓洪槻姝㈠紓姝ヤ簨浠跺鑷撮噸鏂板脊鍑猴紝寤惰繜鍐嶆竻涓€娆?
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
        // 2. 妯℃嫙鍘熺敓閿洏杈撳叆鏈€缁堣瘧鏂?
        const result = await window.electronAPI.simulateTyping({
            text: finalTranslated,
            clearFirst: true
        });

        if (result && result.success) {
            // 缁?WhatsApp/Lexical 涓€鐐圭偣澶勭悊 DOM 鐨勬椂闂?
            setTimeout(() => {
                sendMsg();
                console.log('[Confirm] 最终内容已发送');

                // 3. 寤惰繜娣诲姞鍘熸枃瀵圭収鏄剧ず锛堢瓑寰?DOM 娓叉煋鍑烘柊娑堟伅锛?
                if (original) {
                    setTimeout(() => {
                        addOriginalTextToSentMessage(original, finalTranslated);
                    }, 200);
                }

                // 4. 閲嶇疆鐘舵€?
                lastPreviewedTranslation = '';
                lastPreviewedSource = '';
                currentPreviewText = '';
            }, 150);
        } else {
            console.error('鉂?[Confirm] 妯℃嫙杈撳叆澶辫触:', result?.error);
            window.electronAPI.showNotification({
                message: '发送失败，请手动尝试',
                type: 'is-danger'
            });
        }
    } catch (e) {
        console.error('鉂?[Confirm] 寮傚父:', e);
    } finally {
        // 绋嶅井寤惰繜閲嶇疆閿侊紝闃叉鐢变簬杈撳叆浜嬩欢瀵艰嚧鐨勭珵鎬?
        setTimeout(() => { _isConfirmingPreview = false; }, 500);
    }
}

function startMonitor() {
    if (shouldYieldToNativeWhatsAppUi()) {
        cleanupMonitorFooterEnhancements();
        return;
    }
    console.log('鉁?杩涘叆 startMonitor 鍑芥暟');

    // 鑾峰彇鍙紪杈戠殑 div 娑堟伅杈撳叆妗嗗厓绱?
    let editableDiv = document.querySelector('footer div[aria-owns="emoji-suggestion"][contenteditable="true"]');

    console.log('输入框元素:', editableDiv ? '找到' : '未找到');

    if (editableDiv) {
        console.log('已找到输入框，检查状态恢复');

        // 鍏抽敭澧炲己锛氬鏋滄槸浼氳瘽鍒囨崲瑙﹀彂鐨勯噸鏂扮洃鎺э紝妫€娴嬫槸鍚︽湁涔嬪墠浜х敓鐨勬湭鍙戦€侀瑙堥渶瑕佹仮澶?
        if (lastPreviewedTranslation && lastPreviewedSource) {
            const currentContent = getInputContent();
            if (currentContent && currentContent.trim() === lastPreviewedSource.trim()) {
                // 濡傛灉棰勮宸茬粡瀛樺湪涓旀樉绀烘纭紝鍒欎笉鍐嶉噸澶嶈皟鐢紝闃叉闂儊鎴栬鐩栫敤鎴蜂慨鏀圭殑鍐呭
                if (previewNode && previewNode.style.display === 'flex' && currentPreviewText && currentPreviewText.trim()) {
                    return;
                }
                console.log('检测到内容匹配，尝试恢复翻译预览');
                // 浣跨敤寮傛寰换鍔¤皟鐢紝纭繚涓嶄細涓庡綋鍓嶆墽琛屾祦绋嬪啿绐?
                setTimeout(() => updatePreviewUI(lastPreviewedTranslation), 100);
            }
        }
    }
}

// ================= 鍏ㄥ眬浜嬩欢浠ｇ悊 =================
/**
 * 鏍稿績锛氫娇鐢ㄥ叏灞€鎹曡幏闃舵浠ｇ悊浜嬩欢锛屽交搴曞厤鐤?WhatsApp (React) 瀵?footer 鎴栬緭鍏ユ鐨勯噸寤恒€?
 * 鏃犺杈撳叆妗嗕綍鏃惰閿€姣侀噸閾革紝鐩戝惉姘歌繙鐢熸晥銆?
 */
function setupGlobalInputDelegation() {
    if (window._chat365_globalDelegationSetup) return;
    window._chat365_globalDelegationSetup = true;

    document.addEventListener('pointerdown', (e) => {
        const target = e.target;
        const actionHost = target?.closest?.('button, [role="button"], li, label, div');
        if (!actionHost) return;
        const detectedIntent = detectUploadIntentFromActionHost(actionHost);
        if (detectedIntent === 'unknown') return;
        beginComposerUploadContext('pointerdown', actionHost);
        console.log('[原生上传排查] pointerdown 命中上传动作，准备建立上下文', {
            detectedIntent,
            actionText: (actionHost.textContent || '').trim()
        });
    }, true);

    // 1. 代理 keydown
    document.addEventListener('keydown', (e) => {
        if (shouldYieldToNativeWhatsAppUi()) return;
        const target = e.target;
        const targetEl = target?.nodeType === Node.ELEMENT_NODE ? target : target?.parentElement;
        const isFooterEditableTarget = !!targetEl?.closest?.('footer div[contenteditable="true"]');
        if (!isFooterEditableTarget) return;
        if (typeof handleKeyDown === 'function') handleKeyDown(e);
    }, true);

    // 2. 代理 input
    document.addEventListener('input', (e) => {
        if (shouldYieldToNativeWhatsAppUi()) return;
        const target = e.target;
        if (target && target.matches && (target.matches('footer div[contenteditable="true"]') || target.closest('footer div[contenteditable="true"]'))) {
            if (typeof handleInput === 'function') handleInput(e);
        }
    }, true);

    document.addEventListener('change', (e) => {
        const input = e.target;
        if (!(input instanceof HTMLInputElement) || input.type !== 'file') return;

        const context = getComposerUploadContext();
        const inferredIntent = detectUploadIntentFromFileInput(input);
        const intent = context?.intent && context.intent !== 'unknown' ? context.intent : inferredIntent;
        const preferredInput =
            (context?.preferredInput instanceof HTMLInputElement &&
                context.preferredInput.isConnected &&
                doesFileInputMatchIntent(context.preferredInput, intent))
                ? context.preferredInput
                : getPreferredComposerFileInput(intent);

        console.log('[原生上传排查] 命中的 file input 详细信息', {
            context: context ? { source: context.source, intent: context.intent } : '无上下文',
            inferredIntent,
            input: summarizeChat365Node(input),
            inputDetail: describeFileInput(input),
            preferredInput: preferredInput ? summarizeChat365Node(preferredInput) : '未找到',
            preferredInputDetail: preferredInput ? describeFileInput(preferredInput) : '未找到'
        });
        logNativeUploadDebug('命中的 file input 详细信息', {
            context: context ? { source: context.source, intent: context.intent } : '无上下文',
            inferredIntent,
            input: summarizeChat365Node(input),
            inputDetail: describeFileInput(input),
            preferredInput: preferredInput ? summarizeChat365Node(preferredInput) : '未找到',
            preferredInputDetail: preferredInput ? describeFileInput(preferredInput) : '未找到'
        });

        if (input.dataset.chat365Rerouted === 'true') {
            delete input.dataset.chat365Rerouted;
            logNativeUploadDebug('聊天区 file input 收到改道后的 change 事件', {
                intent,
                fileInput: summarizeChat365Node(input)
            });
            clearComposerUploadContext('改道成功，命中聊天区原生 input');
        } else if (
            context &&
            preferredInput &&
            preferredInput !== input &&
            isBodyLevelHiddenFileInput(input) &&
            doesFileInputMatchIntent(input, intent)
        ) {
            console.log('[原生上传排查] 拦截到 body 下隐藏 file input，准备改道到聊天区 file input', {
                intent,
                fromInput: summarizeChat365Node(input),
                toInput: summarizeChat365Node(preferredInput)
            });
            logNativeUploadDebug('拦截到 body 下隐藏 file input，准备改道到聊天区 file input', {
                intent,
                fromInput: summarizeChat365Node(input),
                toInput: summarizeChat365Node(preferredInput)
            });
            if (copyFilesToComposerInput(input, preferredInput)) {
                preferredInput.dataset.chat365Rerouted = 'true';
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                preferredInput.dispatchEvent(new Event('change', { bubbles: true }));
                return;
            }
        } else if (
            !context &&
            preferredInput &&
            preferredInput !== input &&
            isBodyLevelHiddenFileInput(input) &&
            doesFileInputMatchIntent(input, intent)
        ) {
            console.log('[原生上传排查] 未拿到上下文，但命中 body 下隐藏 file input，按 accept 推断后改道', {
                intent,
                fromInput: summarizeChat365Node(input),
                toInput: summarizeChat365Node(preferredInput)
            });
            logNativeUploadDebug('未拿到上下文，但命中 body 下隐藏 file input，按 accept 推断后改道', {
                intent,
                fromInput: summarizeChat365Node(input),
                toInput: summarizeChat365Node(preferredInput)
            });
            if (copyFilesToComposerInput(input, preferredInput)) {
                preferredInput.dataset.chat365Rerouted = 'true';
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                preferredInput.dispatchEvent(new Event('change', { bubbles: true }));
                return;
            }
        } else if (preferredInput && input === preferredInput) {
            console.log('[原生上传排查] 命中聊天区原生 file input，继续原生上传链路', {
                intent,
                fileInput: summarizeChat365Node(input)
            });
            logNativeUploadDebug('命中聊天区原生 file input，继续原生上传链路', {
                intent,
                fileInput: summarizeChat365Node(input)
            });
            clearComposerUploadContext('直接命中聊天区原生 input');
        }

        beginNativeUploadDebug('文件选择返回(change)', input);
        teardownSidebarResizeUi('文件选择返回(change) 后为原生媒体预览让路');
        captureNativeUploadDomSnapshot('文件选择返回(change) 立即');
        if (typeof window.markNativeFooterUiSuspended === 'function') {
            window.markNativeFooterUiSuspended(45000);
            logNativeUploadDebug('文件选择后，已暂停 Chat365 footer 注入');
        }
        cleanupMonitorFooterEnhancements();
        captureNativeUploadDomSnapshot('文件选择后清理注入UI');
        [200, 800, 1500, 3000, 5000, 8000].forEach((delay) => {
            setTimeout(() => captureNativeUploadDomSnapshot(`文件选择返回(change) +${delay}ms`), delay);
        });
    }, true);

    // 3. 代理发送按钮点击
    document.addEventListener('click', (async (e) => {
        if (shouldYieldToNativeWhatsAppUi()) return;
        const target = e.target;
        if (!target || !target.closest) return;

        const footer = target.closest('footer');
        if (!footer) return;
        const sendIcon = target.closest('span[data-icon="wds-ic-send-filled"]') ||
            (target.nodeType === Node.ELEMENT_NODE && target.querySelector('[data-icon="wds-ic-send-filled"]'));
        if (!sendIcon) return;
        if (_isSendingProgrammatically) return;

        const inputText = getInputContent();
        if (!inputText || !inputText.trim()) return;

        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        const now = Date.now();
        if (window._chat365_state.lastSendTime && (now - window._chat365_state.lastSendTime < 1000)) {
            console.log('⚡ [Anti-Shake] 点击太快,已拦截重复发送');
            return;
        }
        if (window._chat365_state.isSending) {
            console.log('⏳ [Submit Lock] 正在处理发送中，拦截重复点击');
            return;
        }

        window._chat365_state.lastSendTime = now;
        window._chat365_state.isSending = true;

        const unlockTimeout = setTimeout(() => {
            window._chat365_state.isSending = false;
        }, 15000);

        const releaseLock = () => {
            window._chat365_state.isSending = false;
            clearTimeout(unlockTimeout);
        };

        try {
            if (shouldBlockChinese(inputText)) return releaseLock();

            const sensitiveCheck = await checkSensitiveContent(inputText);
            if (sensitiveCheck.isSensitive) {
                console.warn('🚫 检测到敏感内容，阻止发送');
                window.electronAPI.showNotification({ message: `⚠️ ${sensitiveCheck.reason}`, type: 'is-danger' });
                showSensitiveWarning(sensitiveCheck.reason);
                return releaseLock();
            }

            const fyType = typeof window.getFyType === 'function' ? window.getFyType() : 1;

            if (fyType === 9) {
                console.log('🖱️ 点击发送按钮 - 直接发送');
                sendMsg();
            } else if (fyType === 6) {
                if (inputText !== lastPolishedText) {
                    console.log('✨ AI 润色模式拦截 - 唤起 PDR 面板');
                    showPdrPanel(inputText);
                } else {
                    sendMsg();
                }
            } else if (fyType === 1 || fyType === 5) {
                console.log('🖱️ 点击发送按钮 - 自动翻译(直发)');
                if (hasActiveTranslationPreview()) {
                    await confirmPreviewAndSend();
                } else if (lastPreviewedSource && lastPreviewedSource.trim() === inputText.trim() && shouldBlockChinese(lastGeneratedTranslationText, true)) {
                    window.electronAPI.showNotification({ message: '译文包含中文，已拦截发送', type: 'is-danger' });
                } else {
                    await executeTranslationFlow(inputText);
                }
            } else if (fyType === 2) {
                console.log('🖱️ 点击发送按钮 - 自动翻译(预览)');
                if (hasActiveTranslationPreview()) {
                    await confirmPreviewAndSend();
                } else if (lastPreviewedSource && lastPreviewedSource.trim() === inputText.trim() && shouldBlockChinese(lastGeneratedTranslationText, true)) {
                    window.electronAPI.showNotification({ message: '译文包含中文，已拦截发送', type: 'is-danger' });
                } else {
                    await executeTranslationFlow(inputText);
                }
            } else {
                sendMsg();
            }
        } catch (error) {
            console.error('发送流程异常:', error);
        } finally {
            releaseLock();
        }
    }), true);

    console.log('✅ 全局事件代理 (Input/Keydown/Click) 已启动');
}

// 澶勭悊杈撳叆鍙樺寲锛屾竻闄ら瑙堢姸鎬?
function handleInput(event) {
    if (lastPreviewedTranslation) {
        const inputText = getInputContent();
        // 棰勮妯″紡涓嬶紝杈撳叆妗嗘樉绀虹殑鏄師鏂囷紝鎵€浠ヨ繖閲屽簲璇ユ鏌ュ師鏂囨槸鍚﹀彉鍖?
        if (inputText.trim() !== lastPreviewedSource.trim()) {
            console.log('馃摑 鍐呭宸叉洿鏀癸紝娓呴櫎棰勮');
            updatePreviewUI(null);
            lastPreviewedTranslation = '';
            lastPreviewedSource = '';
            currentPreviewText = '';
        }
    }
}

/**
 * 鏍稿績娓叉煋鍑芥暟锛氬湪娑堟伅涓嬫柟鏄剧ず闄勫姞鍐呭 (瀵圭収鍘熸枃鎴栬ˉ鍏呰瘧鏂?
 * [Layout Fix] 寮曞叆 ComputedStyle 娣卞害瑙ｅ皝锛岀‘淇濋暱娑堟伅 100% 鍙锛屼笉琚埗瀹瑰櫒鎴柇
 * @param {HTMLElement} span - 娑堟伅鏂囨湰 span
 * @param {string} text - 瑕佹樉绀虹殑鍐呭
 * @param {string} className - 鑺傜偣绫诲悕 (translation-result 鎴?original-text-result)
 */
function checkAndResetReusedNode(span) {
    if (!span) return;

    // 鎻愬彇绾噣鐨勬秷鎭枃鏈紙鎺掗櫎鎴戜滑娣诲姞鐨勭炕璇戙€佸師鏂囥€佸垎鍓茬嚎绛夎妭鐐癸級
    // 鍚屾椂涔熸帓闄?WhatsApp 鐨勬椂闂存埑绛夊彲鑳芥贩鍏ョ殑 Span
    const getCleanMsgText = (node) => {
        const clone = node.cloneNode(true);
        // 鎺掗櫎鎴戜滑娉ㄥ叆鐨勬墍鏈夌被浠ュ強鎹㈣銆佸垎鍓茬嚎 div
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
            } catch (e) { }
        });
        return normalizeText(clone.textContent);
    };


    const currentCleanText = getCleanMsgText(span);
    const lastCleanText = span.getAttribute('data-last-text');

    // 濡傛灉鍐呭涓嶄竴鑷达紝璇存槑 DOM 鑺傜偣琚櫄鎷熷垪琛ㄥ鐢紙鎴栬€呭唴瀹瑰彂鐢熶簡鏈川鏀瑰彉锛?
    if (lastCleanText !== null && lastCleanText !== currentCleanText) {
        // 娓呴櫎鏃х殑鐘舵€佹爣璁帮紝璁╅€昏緫閲嶆柊鎵弿
        const attrsToRemove = [
            'data-translate-status',
            'data-history-restored',
            'data-translation-icon-added',
            'data-translation-restored',
            'data-original-restored'
        ];
        attrsToRemove.forEach(attr => span.removeAttribute(attr));

        // 娓呴櫎宸叉敞鍏ョ殑 UI 鍏冪礌锛屾仮澶嶈妭鐐瑰師濮嬬姸鎬?
        span.querySelectorAll('.translation-result, .original-text-result, .translate-icon-btn, .translation-loading').forEach(el => el.remove());
        span.querySelectorAll('br').forEach(br => br.remove());

        console.log('鈾伙笍 [Scroll] 鑺傜偣鍐呭鍙樺寲(澶嶇敤)锛岄噸缃姸鎬?', currentCleanText.substring(0, 30));
    }

    // 鏇存柊鎸囩汗
    span.setAttribute('data-last-text', currentCleanText);
}

function renderAdditionalTextBelow(span, text, className = 'original-text-result') {
    if (!span || !text) return;
    if (span.querySelector('.' + className)) return;

    // 涓ヨ皑鏍￠獙锛氬鏋滅洰鏍囪妭鐐规湰韬氨鏄厓鏁版嵁鎴栨椂闂存埑锛屾垨鑰呭寘鍚湪杩欎簺瀹瑰櫒涓紝鍒欑洿鎺ユ嫆缁濇覆鏌?
    // 鍚屾椂涔熸帓闄ゅ湪寮曠敤锛堝洖澶嶏級娑堟伅鍧楀唴鐨勬覆鏌擄紝閬垮厤甯冨眬鍫嗗彔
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
        // console.log('[Safety] 跳过排除区域，避免渲染辅助内容');
        return;
    }


    // 鍒涘缓搴曞眰灞曠ず鑺傜偣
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

    // 鍒涘缓甯︽枃瀛楃殑鍒嗗壊绾?(chat365 灞呬腑)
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

    // 娑堟伅鏂囨湰閮ㄥ垎
    const textNode = document.createElement('div');
    textNode.textContent = text;
    node.appendChild(textNode);

    // 纭繚鍥炬爣鍦ㄤ富浣撹鏈 (鑰岄潪鍦ㄩ檮鍔犲唴瀹瑰唴閮?
    const iconBtn = span.querySelector('.translate-icon-btn');
    if (iconBtn) {
        span.appendChild(iconBtn);
    }

    // 閬垮厤閲嶅鎹㈣
    if (!span.querySelector('br:last-of-type') || span.lastElementChild.tagName !== 'BR') {
        span.appendChild(document.createElement('br'));
    }

    span.appendChild(node);

    // 鏍囪鐘舵€侀槻姝㈤噸澶嶅鐞?
    if (className === 'original-text-result') {
        span.setAttribute('data-original-restored', 'true');
    }

    // 寮哄姏瑙ｅ皝 CSS锛氶€掑綊妫€鏌ョ埗瀹瑰櫒锛屾竻闄ゆ墍鏈?maxHeight/overflow 闄愬埗
    try {
        let el = span.parentElement;
        let depth = 0;
        while (el && depth < 12) { // 绋嶅井澧炲姞娣卞害浠ュ簲瀵规洿娣卞眰鐨勫鍣?
            const cs = window.getComputedStyle(el);
            // 閽堝 flex 瀹瑰櫒鎴栨湁灏哄闄愬埗鐨勫鍣ㄨ繘琛屽鐞?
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
    } catch (e) { }
}
// 鍒嗙浜嬩欢澶勭悊鍑芥暟锛屼究浜庣鐞?
function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.ctrlKey && !event.shiftKey) {
        console.log('馃幑 [handleKeyDown] 妫€娴嬪埌鍥炶溅鍙戦€?..', {
            hasGlobalConfig: !!globalConfig,
            isAuto: globalConfig?.sendAutoTranslate,
            isAi: globalAiConfig?.aiReplyToggle
        });
        // --- 1. 鑾峰彇骞舵牎楠屽熀纭€鍐呭 ---
        const inputText = getInputContent();

        // 绾〃鎯呭垽鏂細濡傛灉杈撳叆妗嗛噷鏈?span (琛ㄦ儏) 涓旀枃瀛楀唴瀹逛负绌猴紝瑙嗕负绾〃鎯咃紝鐩存帴鏀捐
        const hasEmojiSpan = document.querySelector('footer div[contenteditable="true"]')?.querySelector('span');
        if (hasEmojiSpan && (!inputText || !inputText.trim())) {
            console.log('馃榾 绾〃鎯呭彂閫侊紝鐩存帴鏀捐');
            window._chat365_state.lastSendTime = Date.now();
            return;
        }

        if (!inputText || !inputText.trim()) return;

        // 鏍稿績淇锛氱珛鍗冲悓姝ユ嫤鎴紝闃叉寮傛瀵艰嚧鍙戦€佷腑鏂?
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        // --- 2. 鍙戦€侀槻鎶栦笌闃查噸澶嶆彁浜ら攣 (Anti-Shake & Submit Lock) ---
        const now = Date.now();
        if (window._chat365_state.lastSendTime && (now - window._chat365_state.lastSendTime < 1000)) {
            console.log('[Anti-Shake] 回车太快,已拦截重复处理');
            return;
        }
        if (window._chat365_state.isSending) {
            console.log('[Submit Lock] 正在处理发送中，拦截重复回车');
            return;
        }

        window._chat365_state.lastSendTime = now;
        window._chat365_state.isSending = true;

        const unlockTimeout = setTimeout(() => {
            window._chat365_state.isSending = false;
        }, 15000); // 15绉掑厹搴曡В閿?

        const releaseLock = () => {
            window._chat365_state.isSending = false;
            clearTimeout(unlockTimeout);
        };

        // --- 3. 寮傛澶勭悊娴佺▼ ---
        (async () => {
            try {
                // 涓枃娑堟伅鎷︽埅 (搴斿湪浠讳綍妯″紡澶勭悊鍓嶆鏌?
                if (shouldBlockChinese(inputText)) return releaseLock();

                // 鏁忔劅璇嶆娴?
                const sensitiveCheck = await checkSensitiveContent(inputText);
                if (sensitiveCheck.isSensitive) {
                    console.warn('检测到敏感内容，阻止发送');
                    window.electronAPI.showNotification({ message: `鈿狅笍 ${sensitiveCheck.reason}`, type: 'is-danger' });
                    showSensitiveWarning(sensitiveCheck.reason);
                    return releaseLock();
                }

                // 鍒ゆ柇妯″紡
                console.log('鑾峰彇鍏ㄥ眬缈昏瘧璁剧疆', globalConfig, globalAiConfig, globalAiTranslateConfig);

                // 鍒ゆ柇妯″紡
                const fyType = typeof window.getFyType === 'function' ? window.getFyType() : 1;

                if (fyType === 9) { // 涓嶇炕璇?
                    console.log('直接发送');
                    sendMsg();
                } else if (fyType === 6) { // AI 娑﹁壊
                    if (inputText !== lastPolishedText) {
                        console.log('鉁?AI 妯″紡瑙﹀彂');
                        showPdrPanel(inputText);
                    } else {
                        sendMsg();
                    }
                } else if (fyType === 1 || fyType === 5) { // 鐩村彂
                    console.log('馃攧 鑷姩缈昏瘧(鐩村彂)妯″紡');
                    if (hasActiveTranslationPreview()) {
                        await confirmPreviewAndSend();
                    } else if (lastPreviewedSource && lastPreviewedSource.trim() === inputText.trim() && shouldBlockChinese(lastGeneratedTranslationText, true)) {
                        // 涓婃缈昏瘧宸插惈涓枃琚嫤鎴紝涓嶉噸澶嶈皟鎺ュ彛
                        window.electronAPI.showNotification({ message: '译文包含中文，已拦截发送', type: 'is-danger' });
                    } else {
                        await executeTranslationFlow(inputText);
                    }
                } else if (fyType === 2) { // 棰勮
                    console.log('馃攧 鑷姩缈昏瘧(棰勮)妯″紡');
                    if (hasActiveTranslationPreview()) {
                        await confirmPreviewAndSend();
                    } else if (lastPreviewedSource && lastPreviewedSource.trim() === inputText.trim() && shouldBlockChinese(lastGeneratedTranslationText, true)) {
                        // 涓婃缈昏瘧宸插惈涓枃琚嫤鎴紝涓嶉噸澶嶈皟鎺ュ彛
                        window.electronAPI.showNotification({ message: '译文包含中文，已拦截发送', type: 'is-danger' });
                    } else {
                        await executeTranslationFlow(inputText);
                    }
                } else {
                    sendMsg();
                }
            } catch (error) {
                console.error('鍙戦€佹祦绋嬪紓甯?', error);
            } finally {
                releaseLock();
            }
        })();
    }
}

// 鑾峰彇杈撳叆妗嗗唴瀹圭殑鍑芥暟
function getInputContent() {
    let editableDiv = document.querySelector('footer div[aria-owns="emoji-suggestion"][contenteditable="true"]');
    // 浼樺厛浣跨敤 innerText锛屽洜涓哄畠鑳芥洿濂藉湴澶勭悊鎹㈣鍧?(<div>/p/<br>) 杞崲涓烘枃瀛?
    return editableDiv ? (editableDiv.innerText || editableDiv.textContent) : '';
}

// 鏁忔劅璇嶆娴嬪嚱鏁?
async function checkSensitiveContent(text) {
    try {
        console.log('馃攳 寮€濮嬫晱鎰熻瘝鍙婄壒娈婂唴瀹规娴?', text);
        const tenantConfig = await initTenantConfig()
        // 浣跨敤 electronAPI 璋冪敤鍚庣鎺ュ彛
        const result = await window.electronAPI.checkSensitiveContent({ content: text, tenantConfig: tenantConfig });
        console.log('鍚庣楠岃瘉缁撴灉:', result);

        if (result && result.success && result.data) {
            // 鍚庣鐜板湪缁熶竴鍒ゆ柇骞跺湪 data.isSensitive 涓繑鍥炵粨鏋?
            return result.data;
        }

        return {
            isSensitive: false,
            reason: '',
            details: {}
        };

    } catch (error) {
        console.error('鉂?鏁忔劅璇嶆娴嬪け璐?', error);
        // 妫€娴嬪け璐ユ椂锛屼负浜嗕笉褰卞搷姝ｅ父娌熼€氾紝鍏佽鍙戦€?
        return {
            isSensitive: false,
            reason: '',
            details: {},
            error: error.message
        };
    }
}

// 鎵ц缈昏瘧娴佺▼
async function executeTranslationFlow(inputText) {
    try {
        console.log('馃攧 寮€濮嬬炕璇戞祦绋嬶紝鍘熸枃:', inputText);

        // --- 鏂板锛氫腑鏂囨秷鎭嫤鎴€昏緫 ---
        if (shouldBlockChinese(inputText)) {
            console.warn('[Execute] 原消息包含中文，拦截发送');
            window.electronAPI.showNotification({
                message: '开启了禁用中文消息，无法发送',
                type: 'is-danger'
            });
            return;
        }

        // ===== 鏁忔劅璇嶆娴?=====
        const sensitiveCheck = await checkSensitiveContent(inputText);
        if (sensitiveCheck.isSensitive) {
            console.warn('检测到敏感内容，阻止发送');
            window.electronAPI.showNotification({
                message: `鈿狅笍 ${sensitiveCheck.reason}`,
                type: 'is-danger'
            });
            showSensitiveWarning(sensitiveCheck.reason);
            return;
        }

        // --- 缈昏瘧棰勮鍔犺浇鐘舵€?---
        const _isPreviewEnabled = !!(globalConfig?.translatePreview || globalAiTranslateConfig?.aiTranslationPreview);
        if (_isPreviewEnabled) {
            updatePreviewUI('', true);
        }

        // 鏄剧ず鏄剧ず鍔犺浇鐘舵€?(杈撳叆妗嗙骇鍒殑 loading)
        const loadingNode = generateLoadingNode();
        loadingNode.id = 'editDivLoadingNode';
        operationNode('add', loadingNode, document.querySelector('footer div[contenteditable="true"]')?.parentNode?.parentNode);

        const fyType = typeof window.getFyType === 'function' ? window.getFyType() : 1;

        let result;
        if (fyType === 5) {
            console.log('馃摑 璋冪敤 AI 缈昏瘧API (agentChatTranslate)...');
            // 1. 鑾峰彇 AI 缈昏瘧閰嶇疆
            const rawChatId = String(window._chat365_state?.currentChatId || getCurrentChatId() || '').trim();
            const sessionId = formatSessionId(rawChatId);

            let configResData = null;
            if (sessionId && sessionId !== 'default') {
                try {
                    const sessionCfg = await window.electronAPI.ipcRenderer.invoke('controller.translateConfigCtr.getTranslateConfigNew', {
                        platform: 'whatsapp',
                        sessionKey: sessionId
                    });
                    if (sessionCfg && sessionCfg.IsIndependentConfig) {
                        configResData = sessionCfg;
                        console.log('馃摑 [AI 缈昏瘧] 鍛戒腑鐙珛缈昏瘧閰嶇疆');
                    }
                } catch (e) {
                    console.error('馃摑 [AI 缈昏瘧] 鑾峰彇鐙珛閰嶇疆澶辫触:', e);
                }
            }

            if (!configResData) {
                configResData = await window.electronAPI.ipcRenderer.invoke('controller.translateConfigCtr.getTranslateCfgByPlatform_onFile', {
                    platform: 'whatsapp'
                });
                console.log('馃摑 [AI 缈昏瘧] 浣跨敤鍏ㄥ眬缈昏瘧閰嶇疆');
            }

            const sendSettings = configResData?.sendSettings || {};
            const aiConfig = {
                historyContext: {
                    isEnabled: !!sendSettings.send_ai_historyCountToggle,
                    count: Number(sendSettings.send_ai_historyCount || 3)
                },
                model: sendSettings.send_ai_LanguageChannel || 'Gemini',
                englishDialect: sendSettings.send_englishDialect === 'british' ? 'british' : 'american'
            };
            const autoOptions = {
                targetLang: sendSettings.send_languageTarget || 'en',
                sourceLang: sendSettings.send_languageSource || 'auto'
            };

            // 2. 鑾峰彇鍘嗗彶璁板綍
            const resolvedHistoryCount = aiConfig.historyContext?.isEnabled && aiConfig.historyContext?.count > 0 ? Number(aiConfig.historyContext.count) : 0;
            const chatId = String(window._chat365_state?.currentChatId || getCurrentChatId() || '').trim();
            let history = [];
            if (resolvedHistoryCount > 0) {
                const historyRes = await window.electronAPI.ipcRenderer.invoke('controller.window.getChatHistory', {
                    chatId: chatId,
                    count: resolvedHistoryCount
                });
                history = Array.isArray(historyRes?.data) ? historyRes.data : (Array.isArray(historyRes) ? historyRes : []);
            }

            // 3. 鏋勯€犱笌鍓嶇 handleAiTranslation 涓€鑷寸殑鍙傛暟
            const params = {
                content: inputText,
                targetLanguage: autoOptions.targetLang || 'en',
                validationLevel: 'full', // 缁熶竴閰嶇疆涓笉鍐嶆湁姝ゅ瓧娈碉紝淇濈暀榛樿鍏ㄩ噺鏍￠獙
                englishDialect: aiConfig.englishDialect || 'british',
                modelName: aiConfig.model || 'Gemini',
                history: history
            };

            console.log('馃摑 AI 缈昏瘧璇锋眰鍙傛暟:', params);

            // 4. 璋冪敤涓昏繘绋嬫帴鍙?
            const translateRes = await window.electronAPI.ipcRenderer.invoke('agent-chat-translate', params);
            if (translateRes && translateRes.success) {
                // 鎻愬彇杩斿洖鐨?translatedContent锛屼娇鍏朵笌鏅€氱炕璇戣繑鍥炵殑缁撴瀯 (result.data = string) 淇濇寔涓€鑷?
                result = { success: true, data: translateRes.data?.translatedContent || translateRes.data };
            } else {
                result = { success: false, msg: translateRes?.msg || 'AI 缈昏瘧澶辫触' };
            }
        } else {
            // 璋冪敤鏅€氱炕璇?API
            console.log('馃摑 璋冪敤鏅€氱炕璇慉PI...');
            console.log('馃摑璇█鏉ユ簮', globalConfig);
            result = await translateTextAPI(inputText, globalConfig?.sendAutoSourceLang, globalConfig?.sendAutoTargetLang);
        }

        console.log('鉁?缈昏瘧缁撴灉:', result);

        let finalInput = inputText;

        if (result && result.success) {
            finalInput = result.data;
            lastGeneratedTranslationText = finalInput;

            // --- 缈昏瘧缁撴灉涓枃鎷︽埅閫昏緫 ---
            if (shouldBlockChinese(finalInput, true)) {
                console.warn('馃毇 [Execute] 璇戞枃鍖呭惈涓枃');
                if (!_isPreviewEnabled) {
                    // 鐩村彂妯″紡锛氱洿鎺ユ嫤鎴紝鎻愮ず鐢ㄦ埛
                    operationNode('remove', document.getElementById('editDivLoadingNode'));
                    window.electronAPI.showNotification({
                        message: '译文包含中文，已拦截发送',
                        type: 'is-danger'
                    });
                    return;
                }
                // 棰勮妯″紡锛氫笉鎻愬墠杩斿洖锛岀户缁蛋鍒?updatePreviewUI 鏄剧ず棰勮
                // 璁?confirmPreviewAndSend 鍦ㄧ敤鎴峰洖杞︽椂缁熶竴鎷︽埅骞跺脊閫氱煡
            }

            await saveTranslationCache(inputText, finalInput, globalConfig?.sendAutoSourceLang, globalConfig?.sendAutoTargetLang);
        } else {
            console.warn('鈿狅笍 缈昏瘧澶辫触:', result?.msg);
            window.electronAPI.showNotification({
                message: `翻译失败: ${result?.msg || '服务异常'}，将无法发送译文`, 
                type: 'is-danger'
            });
            // 濡傛灉寮€鍚簡棰勮涓斿け璐ワ紝鍏抽棴棰勮鏄剧ず
            if (_isPreviewEnabled) {
                updatePreviewUI(null);
            }
            operationNode('remove', document.getElementById('editDivLoadingNode'));
            return
        }

        // 绉婚櫎鍔犺浇鐘舵€?
        operationNode('remove', loadingNode);

        // --- 鏍稿績缈昏瘧棰勮閫昏緫锛堝悓鏃跺吋瀹规櫘閫氱炕璇戝拰 AI 缈昏瘧鐨勯瑙堝紑鍏筹級---
        if (_isPreviewEnabled && result && result.success) {
            console.log('馃憖 寮€鍚簡缈昏瘧棰勮锛屾樉绀鸿瘧鏂囧苟淇濈暀鍘熸枃');
            lastPreviewedTranslation = result.data;
            currentPreviewText = result.data;
            lastPreviewedSource = inputText;
            updatePreviewUI(result.data);
            return;
        }

        // 闈為瑙堟ā寮忔垨缈昏瘧澶辫触锛屽交搴曟棤鎰熼殣钘忥細閬垮厤鏂囧瓧闂儊
        let editableDiv = document.querySelector('footer div[aria-owns="emoji-suggestion"][contenteditable="true"]');
        if (editableDiv) {
            const originalOpacity = editableDiv.style.opacity || '1';
            editableDiv.style.opacity = '0';
            editableDiv.style.caretColor = 'transparent';

            editableDiv.focus();
            setTimeout(() => {
                document.execCommand('selectAll', false, null);
                setTimeout(() => {
                    document.execCommand('delete', false, null);
                    setTimeout(() => {
                        document.execCommand('insertText', false, finalInput);
                        console.log('[Execute] 无感注入最终译文');
                    }, 50)
                }, 100)
            }, 150)

            setTimeout(() => {
                sendMsg();
                // 鎭㈠鍙鎬?
                setTimeout(() => {
                    editableDiv.style.opacity = originalOpacity;
                    editableDiv.style.caretColor = '';
                }, 50);

                if (result && result.success) {
                    setTimeout(() => {
                        addOriginalTextToSentMessage(inputText, finalInput);
                    }, 300);
                }
            }, 500);
            return;
        }

        console.log('鈱笍 浣跨敤鍘熺敓閿洏妯℃嫙杈撳叆骞跺彂閫?..');
        const typResult = await window.electronAPI.simulateTyping({
            text: finalInput,
            clearFirst: true
        });

        if (typResult && typResult.success) {
            setTimeout(() => {
                sendMsg();
                if (result && result.success) {
                    setTimeout(() => {
                        addOriginalTextToSentMessage(inputText, finalInput);
                    }, 500);
                }
            }, 200);
        }
    } catch (error) {
        console.error('鉂?缈昏瘧杩囩▼鍑洪敊:', error);
        operationNode('remove', document.getElementById('editDivLoadingNode'));
        updatePreviewUI(null);
        sendMsg();
    }
}

// 灏嗗師鏂囨坊鍔犲埌宸插彂閫佺殑娑堟伅涓?
async function addOriginalTextToSentMessage(originalText, translatedText, retryCount = 0) {
    const MAX_RETRIES = 5;
    try {
        // 绗竴姝ワ細棰勫厛瀛樺叆 IndexedDB锛堜粎鍦ㄩ娆¤皟鐢ㄦ椂鎵ц锛?
        // 杩欐牱鍗充娇鍥犵綉閫熺◢鎱㈡垨鍙戦€侀绻佸鑷?DOM 鏈強鏃舵洿鏂帮紝鍒锋柊椤甸潰鍚庝粛鐒惰兘闈犺疆璇㈡仮澶?
        if (retryCount === 0) {
            const normalizedTranslated = normalizeText(translatedText);
            if (originalText.trim() !== translatedText.trim()) {
                await saveSentMessage(normalizedTranslated, originalText);
                console.log('馃捑 鍘熸枃宸查鍏堜繚瀛樺埌鏈湴 (Key:', normalizedTranslated.substring(0, 20), '...):', originalText);
            } else {
                console.log('原文与译文一致，跳过显示与保存原文');
                return;
            }
        }

        console.log('[Attempt ' + (retryCount + 1) + '] 开始查找发出的消息:', translatedText.substring(0, 30));

        // 鏌ユ壘鍙戦€佺殑娑堟伅锛坢essage-out 鏄彂閫佺殑娑堟伅锛?
        const sentMessages = Array.from(document.querySelectorAll('.message-out'));
        if (sentMessages.length === 0) {
            if (retryCount < MAX_RETRIES) {
                console.log('鈴?鏈壘鍒板彂閫佹秷鎭妭鐐癸紝500ms 鍚庨噸璇?..');
                setTimeout(() => addOriginalTextToSentMessage(originalText, translatedText, retryCount + 1), 500);
            } else {
                console.log('达到最大重试次数，放弃在 DOM 中添加原文节点（但已存入缓存）');
            }
            return;
        }

        // 鍊掑簭閬嶅巻鏈€鍚庡嚑鏉″彂閫佺殑娑堟伅锛岄槻姝㈢敱浜庡揩閫熷彂閫佸鑷寸洰鏍囨秷鎭笉鏄暟缁勬渶鍚庝竴涓?
        const searchRange = Math.min(sentMessages.length, 5);
        let textSpan = null;
        let normTranslated = normalizeText(translatedText);
        let searchKey = normTranslated.substring(0, 30); // 鎴彇鍓?0涓瓧绗︿綔涓烘瘮杈冧緷鎹?

        for (let i = 1; i <= searchRange; i++) {
            const msgNode = sentMessages[sentMessages.length - i];
            const span = msgNode.querySelector('span[dir="ltr"], span[dir="rtl"]');

            if (!span) continue;

            // 鎻愬彇绾枃鏈紝鎺掗櫎鏃堕棿鎴崇瓑瀛愯妭鐐逛互渚跨簿纭尮閰?
            let clone = span.cloneNode(true);
            const timeNodes = clone.querySelectorAll('span, div[class*="time"], [class*="timestamp"]');
            timeNodes.forEach(node => node.remove());

            const rawText = clone.innerText || clone.textContent;
            const normContent = normalizeText(rawText);

            // 鍖归厤鏉′欢锛氬彧瑕丏OM娑堟伅鍐呭鍖呭惈璇戞枃鍓嶇紑锛屾垨鑰呮暣浣撹瘧鏂囧寘鍚獶OM鍐呭
            if (normContent.includes(searchKey) || normTranslated.includes(normContent)) {
                textSpan = span;
                break; // 鎵惧埌绂诲簳閮ㄦ渶杩戠殑鍖归厤椤癸紝璺冲嚭寰幆
            }
        }

        if (!textSpan) {
            if (retryCount < MAX_RETRIES) {
                console.log('鈿狅笍 鏈壘鍒板唴瀹瑰尮閰嶇殑鍙戦€佹秷鎭厓绱狅紝500ms 鍚庨噸璇?..');
                setTimeout(() => addOriginalTextToSentMessage(originalText, translatedText, retryCount + 1), 500);
            } else {
                console.log('达到最大重试次数，放弃在 DOM 中添加原文节点（但已存入缓存）');
            }
            return;
        }

        // 妫€鏌ユ槸鍚﹀凡缁忔坊鍔犺繃鍘熸枃閬垮厤閲嶅娓叉煋
        if (textSpan.querySelector('.original-text-result')) {
            console.log('鈴?鍘熸枃宸插湪 DOM 涓樉绀猴紝璺宠繃');
            return;
        }

        renderAdditionalTextBelow(textSpan, originalText, 'original-text-result');
        console.log('鉁?鍘熸枃宸叉垚鍔熸樉绀哄湪 DOM:', originalText);

    } catch (error) {
        console.error('鉂?娣诲姞鍘熸枃澶辫触:', error);
    }
}

/**
 * 缈昏瘧宸插彂閫佺殑娑堟伅骞跺湪娑堟伅涓嬫柟鏄剧ず璇戞枃
 * 鐢ㄤ簬鍦烘櫙: sendAutoTranslate: false 涓?sendAutoNotTranslate: true
 * @param {string} originalText - 鍘熷娑堟伅鏂囨湰
 */
/**
 * 缈昏瘧宸插彂閫佺殑娑堟伅骞跺湪娑堟伅涓嬫柟鏄剧ず璇戞枃
 * 鐢ㄤ簬鍦烘櫙: sendAutoTranslate: false 涓?sendAutoNotTranslate: true
 * @param {string} originalText - 鍘熷娑堟伅鏂囨湰
 * @param {number} retryCount - 褰撳墠閲嶈瘯娆℃暟
 */
async function translateAndDisplayBelowSentMessage(originalText, retryCount = 0) {
    let loadingNode = null;
    let textSpan = null;
    const MAX_RETRIES = 3;

    try {
        console.log('[Attempt ' + (retryCount + 1) + '] 开始查找已发送的消息:', originalText.substring(0, 30));

        // 1. 鏌ユ壘鍙戦€佺殑娑堟伅 (message-out 鏄彂閫佺殑娑堟伅)
        const sentMessages = Array.from(document.querySelectorAll('.message-out'));
        if (sentMessages.length === 0) {
            if (retryCount < MAX_RETRIES) {
                console.log('鈴?鏈壘鍒板彂閫佹秷鎭紝鍙兘鏄?DOM 灏氭湭鏇存柊锛?00ms 鍚庨噸璇?..');
                setTimeout(() => translateAndDisplayBelowSentMessage(originalText, retryCount + 1), 500);
            } else {
                console.log('鉂?杈惧埌鏈€澶ч噸璇曟鏁帮紝鏀惧純鏌ユ壘');
            }
            return;
        }

        // 2. 鍊掑簭閬嶅巻鏈€鍚庡嚑鏉℃秷鎭鎵惧尮閰嶉」 (闃叉涔卞簭鎴栨秷鎭爢鍙?
        const searchRange = Math.min(sentMessages.length, 5);
        let matchedMessage = null;
        let normOriginal = normalizeText(originalText);

        for (let i = 1; i <= searchRange; i++) {
            const msgNode = sentMessages[sentMessages.length - i];
            const span = msgNode.querySelector('span[dir="ltr"], span[dir="rtl"]');
            if (!span) continue;

            // 浼樺厛浣跨敤 innerText 鑾峰彇甯︽崲琛岀殑鏂囨湰
            const spanText = span.innerText || span.textContent;
            const normMsg = normalizeText(spanText);
            if (normMsg.includes(normOriginal) || normOriginal.includes(normMsg)) {
                // 纭繚璇ユ秷鎭繕娌℃坊鍔犵炕璇?
                if (!span.querySelector('.translation-result')) {
                    matchedMessage = msgNode;
                    textSpan = span;
                    break;
                }
            }
        }

        if (!matchedMessage) {
            if (retryCount < MAX_RETRIES) {
                console.log('鈴?灏氭湭鍦?DOM 涓壘鍒板唴瀹瑰尮閰嶇殑娑堟伅锛?00ms 鍚庨噸璇?..');
                setTimeout(() => translateAndDisplayBelowSentMessage(originalText, retryCount + 1), 500);
            } else {
                console.log('鈿狅笍 鏈€缁堟湭鎵惧埌鍖归厤鐨勫彲缈昏瘧娑堟伅');
            }
            return;
        }

        // 3. 绔嬪嵆鍒涘缓骞舵樉绀虹炕璇戝浘鏍?(Before Translation)
        // 妫€鏌ユ槸鍚﹀凡缁忓瓨鍦ㄥ浘鏍?
        let iconContainer = textSpan.querySelector('.translate-icon-btn');
        let translationNode = textSpan.querySelector('.translation-result'); // 棰勫厛鏌ユ壘寮曠敤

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

            // 浼樺厛杩藉姞鍥炬爣鍒板凡鏈夌殑璇戞枃鎴栧師鏂囩粨鏋滆妭鐐规湯灏撅紝鍚﹀垯杩藉姞鍒?textSpan
            const resultNode = textSpan.querySelector('.translation-result, .original-text-result');
            if (resultNode) {
                resultNode.appendChild(iconContainer);
            } else {
                textSpan.appendChild(iconContainer);
            }
        }

        // 瀹氫箟鐐瑰嚮浜嬩欢
        iconContainer.onclick = async (e) => {
            e.stopPropagation();

            // 娣诲姞鏃嬭浆鍔ㄧ敾
            iconContainer.style.transition = 'transform 0.5s ease';
            iconContainer.style.transform = 'rotate(360deg)';

            // 鍒涘缓骞舵樉绀哄姞杞界姸鎬佹寚绀哄櫒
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
                <span>缈昏瘧涓?/span>
                <div style="display: flex; gap: 3px;">
                    <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite;"></div>
                    <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.2s;"></div>
                    <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.4s;"></div>
                </div>
            `;

            // 纭繚鍔ㄧ敾鏍峰紡瀛樺湪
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

            // 鑾峰彇褰撳墠璇█閰嶇疆
            const currentFrom = globalConfig?.receiveSourceLang || 'en';
            const currentTo = globalConfig?.receiveTargetLang || 'zh';

            try {
                console.log('馃攧 鐢ㄦ埛鐐瑰嚮鍥炬爣锛屽紑濮嬮噸鏂扮炕璇?', originalText.substring(0, 20));
                const res = await translateTextAPI(originalText, currentFrom, currentTo);

                if (res && res.success) {
                    // 濡傛灉杩樻病鏈夌炕璇戠粨鏋滆妭鐐癸紝鍒欏垱寤轰竴涓?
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

                        // 灏嗗浘鏍囩Щ鍔ㄥ埌璇戞枃鑺傜偣鏈熬
                        if (iconContainer) {
                            translationNode.appendChild(iconContainer);
                        }
                    }
                    translationNode.textContent = res.data;

                    // 鍐嶆纭繚鍥炬爣鐣欏湪涓讳綋琛屾湯灏?(鑰屼笉鏄窡鍏ヨ瘧鏂囪妭鐐?
                    if (iconContainer) {
                        textSpan.appendChild(iconContainer);
                    }
                    // 鏇存柊缂撳瓨 (浣跨敤褰掍竴鍖栨枃鏈?
                    await saveTranslationCache(normalizeText(originalText), res.data, currentFrom, currentTo);
                    console.log('重新翻译成功并更新显示');
                }
            } catch (error) {
                console.error('鉂?閲嶆柊缈昏瘧澶辫触:', error);
            } finally {
                // 绉婚櫎璐熻浇鎸囩ず鍣?
                if (localLoadingNode && localLoadingNode.parentNode) {
                    localLoadingNode.remove();
                }
            }

            // 閲嶇疆鍔ㄧ敾
            setTimeout(() => {
                iconContainer.style.transition = 'none';
                iconContainer.style.transform = 'rotate(0deg)';
            }, 500);
        };

        // 3.5 鍒涘缓骞舵樉绀哄姞杞界姸鎬佹寚绀哄櫒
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
            <span>缈昏瘧涓?/span>
            <div style="display: flex; gap: 3px;">
                <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite;"></div>
                <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.2s;"></div>
                <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.4s;"></div>
            </div>
        `;

        // 娣诲姞鍔ㄧ敾鏍峰紡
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

        // 4. 鑾峰彇璇█閰嶇疆
        const fromLang = globalConfig?.receiveSourceLang || 'en';
        const toLang = globalConfig?.receiveTargetLang || 'zh';

        // 5. 璋冪敤缈昏瘧API (鍏堟煡缂撳瓨 - 浣跨敤褰掍竴鍖栨枃鏈煡缂撳瓨)
        const normOriginalForCache = normalizeText(originalText);
        let translatedText = await getTranslationCache(normOriginalForCache, fromLang, toLang);
        if (!translatedText) {
            // 缈昏瘧鏃朵娇鐢ㄥ師鏂?鍚崲琛?锛屼互鑾峰緱鏇村ソ缈昏瘧璐ㄩ噺
            const result = await translateTextAPI(originalText, fromLang, toLang);
            if (result && result.success) {
                translatedText = result.data;
                // 淇濆瓨缂撳瓨鏃朵娇鐢ㄥ綊涓€鍖栨枃鏈綔涓?key
                await saveTranslationCache(normOriginalForCache, translatedText, fromLang, toLang);
            }
        }

        // 绉婚櫎鎸囩ず鍣?
        if (loadingNode && loadingNode.parentNode) loadingNode.remove();

        if (translatedText && normalizeText(translatedText) !== normalizeText(originalText)) {
            renderAdditionalTextBelow(textSpan, translatedText, 'translation-result');
            console.log('译文已追加');
        }

    } catch (error) {
        console.error('鉂?寮傛缈昏瘧杩囩▼鍑洪敊:', error);
        if (loadingNode && loadingNode.parentNode) loadingNode.remove();
    }
}

/**
 * 鑾峰彇鑱婂ぉ鍘嗗彶璁板綍
 * @param {number} count - 鑾峰彇鏈€杩戝嚑鏉℃秷鎭?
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
                    try { clone.querySelectorAll(sel).forEach(n => n.remove()); } catch (e) { }
                });
                content = normalizeText(clone.textContent);
            }
            return {
                type: isOut ? 'assistant' : 'user',
                content: content
            };
        });
    } catch (e) {
        console.error('鉂?鑾峰彇鑱婂ぉ鍘嗗彶澶辫触:', e);
        return [];
    }
}

/**
 * 寮哄姏婊氬姩鑱婂ぉ鍖哄煙鍒板簳閮?
 * 绛栫暐锛氫紭鍏堢偣鍑?WhatsApp 鍘熺敓鐨?婊氬姩鍒板簳閮?鎸夐挳锛屽叾娆?scrollIntoView 鏈€鍚庝竴鏉℃秷鎭?
 * 鍥犱负 WhatsApp 浣跨敤铏氭嫙婊氬姩鍒楄〃锛屾墜鍔ㄨ scrollTop 浼氳鍏跺唴閮ㄩ€昏緫瑕嗙洊
 */
let _scrollAggressiveTimer = null;
function scrollChatToBottomAggressive() {
    // 娓呴櫎涓婁竴娆＄殑瀹氭椂鍣紙蹇€熻繛缁垏鎹㈣仈绯讳汉鏃堕槻鍫嗙Н锛?
    if (_scrollAggressiveTimer) {
        clearInterval(_scrollAggressiveTimer);
        _scrollAggressiveTimer = null;

    }

    function doScroll() {
        // 绛栫暐1锛氱偣鍑?WhatsApp 鍘熺敓鐨?"婊氬姩鍒板簳閮? 鎸夐挳锛堟渶鍙潬锛?
        const scrollDownBtn = document.querySelector('[data-testid="chat-composer-scroll-to-bottom"]') ||
            document.querySelector('span[data-icon="chevron-down"]')?.closest('button') ||
            document.querySelector('span[data-icon="chevron-down"]')?.closest('[role="button"]') ||
            document.querySelector('._1ZMSM') || // WhatsApp 鏃х増绫诲悕
            document.querySelector('button > span[data-icon="chevron-down"]')?.parentElement;

        if (scrollDownBtn) {
            scrollDownBtn.click();
            console.log('[Scroll] 已点击 WhatsApp 原生滚动到底部按钮');
            return true;
        }

        // 绛栫暐2锛氭壘鍒版渶鍚庝竴鏉℃秷鎭紝璋冪敤 scrollIntoView锛堝吋瀹硅櫄鎷熷垪琛級
        const allMessages = document.querySelectorAll('#main .message-in, #main .message-out');
        if (allMessages.length > 0) {
            const lastMsg = allMessages[allMessages.length - 1];
            lastMsg.scrollIntoView({ behavior: 'instant', block: 'end' });
            console.log('[Scroll] 已通过 scrollIntoView 滚动到最后一条消息');

            return true;
        }

        // 绛栫暐3锛氫紶缁?scrollTop 鍏滃簳
        const mainEl = document.querySelector('#main');
        if (mainEl) {
            const allDivs = mainEl.querySelectorAll('div');
            for (const div of allDivs) {
                const style = window.getComputedStyle(div);
                if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && div.scrollHeight > div.clientHeight + 50) {
                    div.scrollTop = div.scrollHeight;
                    console.log('馃摐 [Scroll] 宸查€氳繃 scrollTop 鍏滃簳婊氬姩');
                    return true;
                }
            }
        }
        return false;
    }

    // 寤惰繜 300ms 寮€濮嬶紙绛?WhatsApp 鍔犺浇鏂拌仈绯讳汉鐨勪細璇濋潰鏉匡級
    setTimeout(() => {
        // 鍒涘缓涓€涓嚱鏁扮敤浜庡仠姝㈠己鍔涙粴鍔ㄩ€昏緫骞舵竻鐞嗙洃鍚櫒
        const stopAggressive = () => {
            if (_scrollAggressiveTimer) {
                console.log('馃洃 [Scroll] 妫€娴嬪埌鐢ㄦ埛浜や簰锛屽仠姝㈠己鍔涙粴鍔ㄥ畾鏃跺櫒');
                clearInterval(_scrollAggressiveTimer);
                _scrollAggressiveTimer = null;
            }
            // 绉婚櫎鎵€鏈夌浉鍏崇殑浜や簰鐩戝惉鍣?
            const mainEl = document.querySelector('#main');
            if (mainEl) {
                mainEl.removeEventListener('wheel', stopAggressive);
                mainEl.removeEventListener('mousedown', stopAggressive);
                mainEl.removeEventListener('touchstart', stopAggressive);
            }
        };

        // 缁戝畾鎵嬪姩浜や簰鐩戝惉鍣細鍙鐢ㄦ埛寮€濮嬫粦銆佺偣銆佹懜锛屽氨鍋滄帀缃簳琛屼负
        const mainEl = document.querySelector('#main');
        if (mainEl) {
            mainEl.addEventListener('wheel', stopAggressive, { passive: true });
            mainEl.addEventListener('mousedown', stopAggressive, { passive: true });
            mainEl.addEventListener('touchstart', stopAggressive, { passive: true });
        }

        doScroll();

        // 姣?200ms 鍐嶅皾璇曚竴娆★紝鎸佺画 1.5 绉?
        let elapsed = 0;
        _scrollAggressiveTimer = setInterval(() => {
            elapsed += 200;
            // 濡傛灉宸茬粡琚閮ㄦ垨浜や簰娓呴櫎锛屽垯鐩存帴閫€鍑哄惊鐜?
            if (!_scrollAggressiveTimer) return;

            doScroll();

            if (elapsed >= 1500) {
                stopAggressive(); // 鑷劧缁撴潫涔熸竻鐞嗙洃鍚櫒
            }
        }, 200);
    }, 300);
}

// 鐩戞帶涓昏妭鐐?
function monitorMainNode() {
    const observer = new MutationObserver((mutationsList, observer) => {
        for (let mutation of mutationsList) {
            if (mutation.type === 'childList') {
                const mainNode = document.getElementById('pane-side');
                if (mainNode) {
                    observer.disconnect();
                    observePaneSide(mainNode);
                    getLanguageList();
                    syncGlobalConfig(); // 鍒濆鍚屾
                    MediaInterceptor.init()
                    // 銆愭€ц兘浼樺寲銆戝凡杩佺Щ鑷?IPC 浜嬩欢閫氱煡锛岀Щ闄?10s 杞瀹氭椂鍣?
                    // setSafeInterval('syncGlobalConfig', syncGlobalConfig, 10000); // 姣?0绉掑悓姝ヤ竴娆?
                    setSafeInterval('mainLoop', () => {
                        processMessageList();
                        processImageMessageList();
                        processVoiceMessageList(); // 宸插寘鍚闊筹紝startVoiceMessageMonitor 涓嶅啀閲嶅
                        // startMonitor 宸茶縼绉昏嚦 setupInputObserver 浜嬩欢椹卞姩锛岀Щ闄よ疆璇?
                    }, 2000); // 銆愭€ц兘浼樺寲銆?00ms 鈫?2000ms锛屽ぇ骞呭噺灏?CPU 鍗犵敤
                    setupSidebarResizeObserver();
                    setupAiToolbarObserver(); // 銆愭€ц兘浼樺寲銆?s杞 鈫?MutationObserver 浜嬩欢椹卞姩锛岄浂绌鸿浆 CPU 鍗犵敤
                    setupInputObserver();     // 銆愭€ц兘浼樺寲銆?s杞 startMonitor 鈫?MutationObserver 绮惧噯鎰熺煡杈撳叆妗嗘寕杞?
                    setupGlobalInputDelegation(); // 鍚姩鍏ㄥ眬浜嬩欢浠ｇ悊 (閿洏/鐐瑰嚮)
                    startMediaPreviewMonitor();
                    startVoiceMessageMonitor(); // 鍚姩璇煶娑堟伅鐩戞帶
                    // 鐧诲綍鎴愬姛鍚庡欢杩熻鍙?WhatsApp 鑱旂郴浜?(绛夊緟 IndexedDB 鍚屾瀹屾垚)
                    setTimeout(() => fetchWhatsAppContacts(), 5000);
                    // 鍒濆鎷夊彇閲嶇矇淇℃伅鍙婅缃畾鏃舵洿鏂?
                    setTimeout(() => fetchHeavyFansData(), 5000);
                    setSafeInterval('fetchHeavyFansData', fetchHeavyFansData, 60000); // 1 鍒嗛挓鎷夊彇涓€娆￠噸绮夊悕鍗?
                    // setInterval(() => {
                    //     monitorNewContactPanel();
                    //     monitorMyProfile(); // 鐩戞帶涓汉淇℃伅鎶撳彇鑷繁鍙风爜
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
                        // 1. 绔嬪嵆鑾峰彇涓€娆?ID (浼樺厛浠庡綋鍓嶇偣鍑荤殑鍒楄〃椤硅瘑鍒?
                        const rawChatId = getChatIdFromNode(targetNode) || getCurrentChatId();
                        const initialChatId = formatSessionId(rawChatId);
                        window._chat365_state.currentChatId = initialChatId;
                        console.log('馃摤 [Session] 鍒囨崲鍒颁細璇?(绮惧噯鍚屾):', initialChatId);

                        window.electronAPI.ipcRenderer.send('chat-id-change', {
                            chatId: initialChatId
                        });

                        // 鍒囨崲鑱旂郴浜烘椂绔嬪嵆鍚屾缈昏瘧閰嶇疆 (浼犲叆鏄庣‘ ID 閬垮厤绔炴€?
                        syncGlobalConfig(rawChatId);
                        scheduleInjectAiToolbarBurst(`联系人切换 aria-selected: ${initialChatId}`);

                        // 2. 寤惰繜 300ms 鍐嶆楠岃瘉 (姝ゆ椂 Header 澶撮儴閫氬父宸插姞杞藉畬鎴愶紝鍙幏鍙栨洿鍑嗙‘鐨勫彿鐮?
                        setTimeout(() => {
                            const refinedId = formatSessionId(getCurrentChatId());
                            if (refinedId !== '' && refinedId !== initialChatId) {
                                console.log('馃攧 [Session] 淇浼氳瘽 ID (Header 宸叉洿鏂?:', refinedId);
                                window._chat365_state.currentChatId = refinedId;

                                // ID 淇鍚庯紝閲嶆柊鍙戦€侀€氱煡骞跺埛鏂伴厤缃?
                                window.electronAPI.ipcRenderer.send('chat-id-change', {
                                    chatId: refinedId
                                });
                                syncGlobalConfig();
                                startMonitor(); // ID 淇鍚庡啀娆″皾璇曠粦瀹?
                                scheduleInjectAiToolbarBurst(`联系人切换修正 chatId: ${refinedId}`);
                            }
                        }, 300);

                        removeLoadingNode();
                        startMonitor();
                        addTranslateButtonWithSelect();

                        // 鍒囨崲鑱旂郴浜虹珛鍗宠Е鍙戜竴娆℃秷鎭垪琛ㄥ鐞嗭紝纭繚鍘嗗彶璁板綍鍚屾鍔犺浇
                        processMessageList();

                        // 鍒锋柊 AI 杈规爮鍙婄炕璇戞寜閽粍閰嶇疆
                        if (typeof injectAiToolbar === 'function') {
                            injectAiToolbar();
                        }
                        scheduleInjectAiToolbarBurst(`联系人切换立即补注入: ${initialChatId}`);

                        // 寮哄埗婊氬姩鍒板簳閮紙鐙珛浜?processMessageList 鐨勫紓姝ョ炕璇戝畬鎴愭椂鏈猴級
                        scrollChatToBottomAggressive();
                    }
                }
            });
        });

        observer.observe(paneSideNode, { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });

        // --- 鏍稿績淇锛氬鍔犵偣鍑荤洃鍚紝瑙ｅ喅鈥滅偣鍑诲凡閫変腑浼氳瘽鈥濅笉瑙﹀彂 MutationObserver 鐨勯棶棰?---
        paneSideNode.addEventListener('click', (e) => {
            const targetNode = e.target.closest('div[aria-selected]');
            if (targetNode && targetNode.getAttribute('aria-selected') === 'true') {
                const rawChatId = getChatIdFromNode(targetNode) || getCurrentChatId();
                const initialChatId = formatSessionId(rawChatId);
                console.log('馃摤 [Session] 鎵嬪姩鐐瑰嚮浼氳瘽鍚屾:', initialChatId);

                window._chat365_state.currentChatId = initialChatId;
                window.electronAPI.ipcRenderer.send('chat-id-change', {
                    chatId: initialChatId
                });
                scheduleInjectAiToolbarBurst(`手动点击当前联系人: ${initialChatId}`);
            }
        }, true);
    }

    /**
     * 銆愭浛浠?setSafeInterval銆戜簨浠堕┍鍔ㄦ敞鍏?AI 宸ュ叿鏍忥細
     * 鐩戝惉 #main 瀹瑰櫒锛屼竴鏃?footer 鑺傜偣琚?React 閲嶅缓锛堝垏鎹細璇?棣栨鍔犺浇锛夛紝绔嬪嵆瑙﹀彂娉ㄥ叆銆?
     * 鐩告瘮 5s 杞锛屽畬鍏ㄦ棤绌鸿浆 CPU 鍗犵敤锛屽搷搴斾篃鏇村嵆鏃讹紙姣绾э級銆?
     */
    function setupAiToolbarObserver() {
        // 闃查噸锛氬彧鍏佽鎸傝浇涓€涓?Observer 瀹炰緥
        if (window._chat365_aiToolbarObserver) return;

        const triggerInject = () => {
            if (typeof injectAiToolbar === 'function') {
                injectAiToolbar();
            }
        };

        const main = document.getElementById('main');
        if (!main) {
            // #main 杩樻湭娓叉煋锛堟瀬绔喎鍚姩鍦烘櫙锛夛紝鐢ㄤ竴娆℃€?Observer 绛夊畠鍑虹幇鍚庡啀閲嶈瘯
            const waitForMain = new MutationObserver((_, obs) => {
                if (document.getElementById('main')) {
                    obs.disconnect();
                    setupAiToolbarObserver();
                }
            });
            waitForMain.observe(document.body, { childList: true, subtree: true });
            return;
        }

        // 棣栨绔嬪嵆鎵ц涓€娆★紙椤甸潰宸插瓨鍦?footer 鐨勫満鏅級
        triggerInject();
        scheduleInjectAiToolbarBurst('setupAiToolbarObserver 初始触发', [0, 120, 260]);

        // 鏍稿績锛氱洃鍚?#main 瀛愭爲锛屾崟鎹?footer 琚?React 鏂板鐨勭灛闂?
        window._chat365_aiToolbarObserver = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                if (mutation.type !== 'childList' || mutation.addedNodes.length === 0) continue;

                // 鍒ゆ柇鏂板鑺傜偣涓槸鍚﹀寘鍚?footer锛屾垨鏂板鐨勫瓙鏍戦噷鏈?footer
                let footerFound = false;
                for (const node of mutation.addedNodes) {
                    if (node.nodeType !== Node.ELEMENT_NODE) continue;
                    if (node.tagName === 'FOOTER' || node.querySelector?.('footer')) {
                        footerFound = true;
                        break;
                    }
                }

                if (footerFound) {
                    // 宸ュ叿鏍忓皻鏈敞鍏ユ墠瑙﹀彂锛岄伩鍏嶆棤鎰忎箟閲嶇粯
                    if (!document.getElementById('chat365-toolbars-wrapper')) {
                        console.log('[AI] footer 节点已重建，触发工具栏注入');
                        triggerInject();
                        scheduleInjectAiToolbarBurst('footer 节点已重建');
                    }
                    break;
                }
            }
        });

        // subtree:false + childList:true 鍙洃鍚?#main 涓€绾у瓙鑺傜偣锛屾€ц兘鏋佷匠
        window._chat365_aiToolbarObserver.observe(main, { childList: true, subtree: false });
        console.log('馃憖 [AI] AI 宸ュ叿鏍?MutationObserver 宸插惎鍔紙鐩戝惉 #main 鐩存帴瀛愯妭鐐癸級');
    }

    /**
     * 銆愭浛浠?mainLoop 涓殑 startMonitor 杞銆戜簨浠堕┍鍔ㄧ粦瀹氳緭鍏ユ鐩戝惉鍣細
     * 鐩戝惉 #main 瀛愭爲锛屼竴鏃?WhatsApp 杈撳叆妗嗭紙editableDiv锛夎 React 鎸傝浇锛岀珛鍗宠皟鐢?startMonitor()銆?
     * 鐩告瘮 2s 杞锛岄浂绌鸿浆锛屼笖鍝嶅簲鏇村嵆鏃讹紙姣绾э級銆?
     */
    function setupInputObserver() {
        // 闃查噸锛氬彧鍏佽鎸傝浇涓€涓疄渚?
        if (window._chat365_inputObserver) return;

        // 50ms 闃叉姈锛氬皢鍚屼竴甯у唴鐨勫娆?DOM 鍙樻洿鍚堝苟涓轰竴娆?startMonitor 璋冪敤
        let _debounceTimer = null;
        const triggerMonitor = () => {
            clearTimeout(_debounceTimer);
            _debounceTimer = setTimeout(() => {
                if (typeof startMonitor === 'function') startMonitor();
            }, 50);
        };

        const main = document.getElementById('main');
        if (!main) {
            // #main 灏氭湭娓叉煋锛岀瓑寰呭悗閲嶈瘯
            const waitForMain = new MutationObserver((_, obs) => {
                if (document.getElementById('main')) {
                    obs.disconnect();
                    setupInputObserver();
                }
            });
            waitForMain.observe(document.body, { childList: true, subtree: true });
            return;
        }

        // 棣栨绔嬪嵆缁戝畾锛堣緭鍏ユ鍙兘宸插瓨鍦級
        triggerMonitor();
        scheduleInjectAiToolbarBurst('setupInputObserver 初始触发', [80, 220, 420]);

        // 鏍稿績锛氱洃鍚?#main 鏁存５瀛愭爲锛屾崟鎹?editableDiv 琚?React 鎸傝浇鐨勭灛闂?
        window._chat365_inputObserver = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                if (mutation.type !== 'childList' || mutation.addedNodes.length === 0) continue;
                for (const node of mutation.addedNodes) {
                    if (node.nodeType !== Node.ELEMENT_NODE) continue;
                    // 鏂板鑺傜偣鏈韩灏辨槸杈撳叆妗嗭紝鎴栧叾瀛愭爲鍐呭寘鍚緭鍏ユ
                    const isInputBox =
                        node.matches?.('div[aria-owns="emoji-suggestion"][contenteditable="true"]') ||
                        node.querySelector?.('div[aria-owns="emoji-suggestion"][contenteditable="true"]');
                    if (isInputBox) {
                        console.log('馃幆 [Monitor] 妫€娴嬪埌杈撳叆妗嗚妭鐐瑰嚭鐜帮紝瑙﹀彂 startMonitor()');
                        triggerMonitor();
                        scheduleInjectAiToolbarBurst('检测到输入框节点出现');
                        break;
                    }
                }
            }
        });

        // subtree:true 纭繚鑳芥崟鑾锋繁灞傚祵濂楃殑 editableDiv 鎸傝浇浜嬩欢
        window._chat365_inputObserver.observe(main, { childList: true, subtree: true });
        console.log('[Monitor] 输入框 MutationObserver 已启动（监听 #main 子树）');
    }

    // 澶勭悊娑堟伅鍒楄〃缈昏瘧 - 鍙炕璇戝鏂瑰彂閫佺殑鎺ユ敹娑堟伅锛堣嫳鏂?-> 涓枃锛?
    async function processMessageList() {
        const state = window._chat365_state;
        if (state.isProcessingLock) return;

        state.isProcessingLock = true;
        try {
            // 鎭㈠鍙戦€佹秷鎭殑鍘嗗彶鏄剧ず锛堝寘鍚師鏂?璇戞枃鐨勫弻鍚戣繕鍘熶笌 API 琛ュ伩锛?
            await restoreSentMessageHistory();
            // 琛ュ厖鎭㈠鍙戦€佹秷鎭殑璇戞枃涓庡浘鏍囷紙閽堝鎵嬪姩鍦烘櫙鍜岃ˉ鍏級
            await restoreSentMessageTranslations();
            // 鏂板锛氭仮澶嶆帴鏀舵秷鎭殑鍘嗗彶鏄剧ず锛堜粠缂撳瓨涓繕鍘熷凡鏈夌殑缈昏瘧缁撴灉锛?
            await restoreReceivedMessageHistory();

            // 鍏ㄥ眬鎺ユ敹鑷姩缈昏瘧寮€鍏崇殑鎻愬墠杩斿洖锛屼互渚垮嵆浣垮叧闂嚜鍔ㄧ炕璇戜篃鑳芥坊鍔犳墜鍔ㄧ炕璇戝浘鏍?
            if (!globalConfig?.receiveAutoTranslate) {
                return;
            }

            // 鐩存帴鏌ユ壘鎺ユ敹娑堟伅涓殑鏂囨湰 span (鍖呮嫭宸插鐞嗙殑锛岀敤浜庡鐢ㄦ鏌?
            // 鏀惧闄愬埗锛屽彧瑕佹槸鍦?message-in 鍐呭苟涓旀湁 dir 灞炴€х殑 span 閮界畻锛屼互闃茬粨鏋勫彉鍖栧鑷撮仐婕?
            let incomingMessages = document.querySelectorAll(`
                .message-in .copyable-text span[dir],
                .message-in .selectable-text span[dir],
                .message-in span[dir="ltr"], 
                .message-in span[dir="rtl"]
            `);
            if (incomingMessages.length > 0) {
                // console.log('馃摠 鎵弿鎺ユ敹娑堟伅锛屾壘鍒版暟閲?', incomingMessages.length);
            }

            // 閲囩敤閫嗗簭閬嶅巻锛氱敱鏂板埌鏃т紭鍏堝鐞嗘渶鏂版秷鎭?
            for (let i = incomingMessages.length - 1; i >= 0; i--) {
                let span = incomingMessages[i];

                // 鎺掗櫎寮曠敤娑堟伅鍖哄煙锛?
                // 1. 涔嬪墠鍩轰簬 class 鍜?testid 鐨勮鍒?
                // 2. 寮曠敤娑堟伅閫氬父鏁翠綋鍖呰９鍦ㄤ竴涓彲鐐瑰嚮鐨?button 鍐?(role="button")
                // 3. aria-label 鍖呭惈 Quoted, 寮曠敤 绛夊璇█鍏抽敭瀛?
                if (span.closest('[data-testid="msg-meta"], .msg-meta, [data-testid*="quoted"], [class*="quoted"],[class*="Quoted"], .quoted-mention, [data-testid="msg-quoted"], [aria-label*="uoted"], [aria-label*="寮曠敤"], [aria-label*="Responder"], [role="button"]')) {
                    continue;
                }
                // 1. 娣卞害澶嶇敤妫€鏌?
                checkAndResetReusedNode(span);

                // 2. 濡傛灉宸茬粡澶勭悊杩囷紙涓旇妭鐐瑰唴瀹规湭鍙橈級锛屽垯璺宠繃
                // 浣?failed 鐘舵€佸厑璁搁噸璇?
                const existingStatus = span.getAttribute('data-translate-status');
                if (existingStatus && existingStatus !== 'failed' && span.querySelector('.translation-result, .translate-icon-btn')) {
                    continue;
                }
                // 閲嶈瘯 failed 鐘舵€侊細娓呯悊鏃х殑鎵嬪姩缈昏瘧鍥炬爣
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

                console.log('馃摡 浼樺厛澶勭悊鏈€鏂版帴鏀舵秷鎭?', msg.substring(0, 50));
                await processMessageTranslation(span, msgKey);
            }
        } catch (e) {
            console.error('鉂?澶勭悊娑堟伅鍒楄〃寮傚父:', e);
        } finally {
            state.isProcessingLock = false;
        }
    }

    // 缈昏瘧鎺ユ敹鐨勬秷鎭紙鑻辨枃 -> 涓枃锛?
    async function processMessageTranslation(span, msgKey) {
        const state = window._chat365_state;
        let msg = span.textContent.trim();
        if (!msg) return;

        if (msg.length < 2) {
            span.setAttribute('data-translate-status', 'skipped-short');
            return;
        }

        // 绔嬪嵆灏濊瘯浠庣紦瀛樿幏鍙?(涓嶈 Set 閿侀樆濉?
        try {
            const fromLang = getTargetLanguage(); // 鑻辨枃
            const toLang = getLocalLanguage(); // 涓枃

            let translatedText = await getTranslationCache(msg, fromLang, toLang);
            let isFromCache = false;

            if (translatedText) {
                isFromCache = true;
                console.log('鉁?鎺ユ敹娑堟伅缈昏瘧鍛戒腑缂撳瓨:', msg.substring(0, 30));
            } else if (globalConfig?.receiveAutoTranslate) {
                // 浠呭湪寮€鍚嚜鍔ㄧ炕璇戞椂璋冪敤 API锛屾鏃舵墠闇€瑕佽繘琛屸€滃苟鍙戦攣鈥濇鏌?
                if (state.processingMessages.has(msgKey)) {
                    return;
                }

                state.processingMessages.add(msgKey);

                console.log('馃寪 缂撳瓨鏈懡涓紝璋冪敤缈昏瘧API:', fromLang, '->', toLang);
                const result = await translateTextAPI(msg, fromLang, toLang);

                if (result && result.success && result.data) {
                    translatedText = result.data;
                    // 淇濆瓨鍒扮紦瀛?
                    await saveTranslationCache(msg, translatedText, fromLang, toLang);
                } else if (result && !result.success) {
                    console.warn('鉂?娑堟伅鑷姩缈昏瘧澶辫触:', result.msg);
                    // 鑷姩缈昏瘧澶辫触锛屽悗缁細娣诲姞鎵嬪姩鍥炬爣
                }
            }

            if (translatedText && normalizeText(translatedText) !== normalizeText(msg)) {
                // 鏍囪鐘舵€?
                span.setAttribute('data-translate-status', isFromCache ? 'cached' : 'translated');
                // 缁熶竴娓叉煋璇戞枃锛欱 绔壂鎻忓巻鍙叉椂鍛戒腑缂撳瓨鎴栬嚜鍔ㄥ紓姝ヨˉ鍋垮潎璧版閫昏緫
                renderAdditionalTextBelow(span, translatedText, 'translation-result');
                console.log(isFromCache ? '缓存译文已显示' : '翻译结果已显示');
            } else {
                // 濡傛灉娌℃湁璇戞枃锛堝洜寮€鍏冲叧闂€佺紦瀛樼己澶辨垨 API 澶辫触锛夛紝鍒欐坊鍔犳墜鍔ㄧ炕璇戝浘鏍?
                span.setAttribute('data-translate-status', 'manual-available');
                addManualTranslateIconToReceivedMessage(span, msg);
                console.log('消息未自动翻译，已添加手动翻译图标');
            }
        } catch (error) {
            span.setAttribute('data-translate-status', 'failed');
            console.error('鉂?娑堟伅缈昏瘧澶勭悊寮傚父:', error);
            // 寮傚父鎯呭喌涓嬩篃灏濊瘯娣诲姞鎵嬪姩鍥炬爣
            addManualTranslateIconToReceivedMessage(span, msg);
        } finally {
            // 澶勭悊瀹屾垚鍚庝粠Set涓Щ闄?
            state.processingMessages.delete(msgKey);
        }
    }

    /**
     * 鎭㈠鎺ユ敹娑堟伅鐨勫巻鍙叉樉绀?(鏍稿績锛氫粠缂撳瓨 IDB 鍖归厤)
     * 鏃犺鎺ユ敹鑷姩缈昏瘧寮€鍏虫槸鍚﹀紑鍚紝鍙缂撳瓨涓湁锛屽氨搴旇鏄剧ず
     * 濡傛灉缂撳瓨娌℃湁浣嗗紑鍚簡鑷姩缈昏瘧锛屽垯鍚庡彴寮傛琛ュ伩
     */
    async function restoreReceivedMessageHistory() {
        try {
            // 鏌ユ壘鎺ユ敹娑堟伅 (鎵ц澶嶇敤妫€娴? 
            // 鍏抽敭锛氶檺瀹氬湪 .copyable-text 鎴?.selectable-text 瀹瑰櫒鍐咃紝褰诲簳瑙勯伩鍏冩暟鎹?msg-meta)
            const incomingMessages = document.querySelectorAll(`
                .message-in .copyable-text span[dir],
                .message-in .selectable-text span[dir]
            `);
            if (incomingMessages.length === 0) return;

            const fromLang = globalConfig?.receiveSourceLang || getTargetLanguage(); // 瀵规柟璇█ (閫氬父鏄嫳鏂?
            const toLang = globalConfig?.receiveTargetLang || getLocalLanguage();    // 姣嶈 (閫氬父鏄腑鏂?
            const state = window._chat365_state;

            for (let i = incomingMessages.length - 1; i >= 0; i--) {
                const span = incomingMessages[i];

                // 鎺掗櫎鍏冩暟鎹拰寮曠敤娑堟伅
                if (span.closest('[data-testid="msg-meta"], .msg-meta, [data-testid*="quoted"], [class*="quoted"], .quoted-mention, [data-testid="msg-quoted"], [aria-label*="uoted"], [aria-label*="寮曠敤"], [aria-label*="Responder"], [role="button"]')) {
                    continue;
                }



                // 鑺傜偣澶嶇敤妫€鏌?
                checkAndResetReusedNode(span);


                // 绠€鍖栬烦杩囬€昏緫锛氬彧瑕佸鐞嗚繃灏辫烦杩囷紝浣?failed 鐘舵€佸厑璁搁噸璇?
                const existingStatus = span.getAttribute('data-translate-status');
                if (existingStatus && existingStatus !== 'failed') {
                    continue;
                }
                // 閲嶈瘯 failed 鐘舵€侊細娓呯悊鏃х殑鎵嬪姩缈昏瘧鍥炬爣
                if (existingStatus === 'failed') {
                    span.querySelectorAll('.translate-icon-btn').forEach(el => el.remove());
                    span.removeAttribute('data-translate-status');
                }

                const msg = span.textContent.trim();
                if (!msg || msg.length < 2) {
                    span.setAttribute('data-translate-status', 'skipped-short');
                    continue;
                }

                // 鏍囪宸茶繘鍏ュ鐞嗘祦绋嬶紝闃叉涓嬩竴娆℃壂鎻忛噸鍙?
                span.setAttribute('data-translate-status', 'processing');

                // 1. 灏濊瘯浠庣紦瀛樿幏鍙?
                const translatedText = await getTranslationCache(msg, fromLang, toLang);
                if (translatedText && normalizeText(translatedText) !== normalizeText(msg)) {
                    // 浜屾闃查噸锛氭鏌ユ槸鍚﹀凡缁忓瓨鍦ㄧ炕璇戞潯 (閽堝鏋侀€熸粴鍔ㄦ垨 DOM 鏇存柊婊炲悗)
                    if (span.querySelector('.translation-result')) {
                        span.setAttribute('data-translate-status', 'already-exists');
                        continue;
                    }
                    span.setAttribute('data-translate-status', 'cached');
                    renderAdditionalTextBelow(span, translatedText, 'translation-result');
                }

                // 2. 缂撳瓨鏈懡涓殑寮傛琛ュ伩閫昏緫 (浠呭湪寮€鍚嚜鍔ㄧ炕璇戞椂)
                else if (globalConfig?.receiveAutoTranslate) {
                    const msgKey = msg.substring(0, 100);
                    if (state.processingMessages.has(msgKey)) continue;

                    // 寮傛璋冪敤缈昏瘧骞惰拷鍔?(涓嶉樆濉炲惊鐜?
                    (async () => {
                        state.processingMessages.add(msgKey);
                        try {
                            console.log('鎺ユ敹鑷姩缈昏瘧', msg);

                            const result = await translateTextAPI(msg, fromLang, toLang);
                            if (result && result.success && result.data) {
                                // 鏌ラ噸澶嶏細API 褰掓潵鍚庡啀娆℃鏌ヨ妭鐐规槸鍚︿粛鍦ㄩ〉闈笂涓旀湭琚鐞?
                                if (span.isConnected && !span.querySelector('.translation-result')) {
                                    span.setAttribute('data-translate-status', 'translated-async');
                                    renderAdditionalTextBelow(span, result.data, 'translation-result');
                                    await saveTranslationCache(msg, result.data, fromLang, toLang);
                                }
                            } else {
                                // 缈昏瘧澶辫触涔熸爣璁颁负缁撴潫锛岀敱涓嬩竴娆″鐢ㄩ€昏緫閲嶇疆
                                span.setAttribute('data-translate-status', 'failed');
                                addManualTranslateIconToReceivedMessage(span, msg);
                            }
                        } finally {
                            state.processingMessages.delete(msgKey);
                        }
                    })();
                } else {
                    // 鏃㈡棤缂撳瓨涔熸湭寮€鍚嚜鍔ㄧ炕璇?
                    span.setAttribute('data-translate-status', 'no-action');
                    if (!span.querySelector('.translate-icon-btn')) {
                        addManualTranslateIconToReceivedMessage(span, msg);
                    }
                }
            }
        } catch (error) {
            console.error('鉂?鎭㈠鎺ユ敹娑堟伅鍘嗗彶寮傚父:', error);
        }
    }



    // ==========================================================
    // 渚ц竟鏍忔媺浼稿姛鑳?(杞寮忔敞鍏?- 鏇村吋瀹逛笖鍙潬)
    // ==========================================================
    function initSidebarResize() {
        if (typeof window.isWhatsAppNativeMediaPreviewActive === 'function' &&
            window.isWhatsAppNativeMediaPreviewActive()) {
            teardownSidebarResizeUi('检测到原生媒体预览激活');
            console.log('[原生上传排查] 原生媒体预览进行中，跳过侧边栏拉伸功能');
            return;
        }
        console.log('侧边栏拉伸功能');

        const side = document.querySelector('#side') || document.querySelector('[data-testid="side-panel"]');
        if (!side) return;

        // 鍙栧寘鍚?header + #side 鐨勫叕鍏辩埗瀹瑰櫒
        const wrapper = side.parentElement;
        if (!wrapper) return;

        // 缁?wrapper 鍔犱笂鑷畾涔夌被鍚嶏紝浠ヤ究搴旂敤鎴戜滑鐨?CSS 鏍峰紡
        wrapper.classList.add('custom-whatsapp-sidebar');

        // 1. 娉ㄥ叆/鏇存柊鑷畾涔?CSS 鏍峰紡锛堜娇鐢?CSS 鍙橀噺鎺у埗瀹藉害锛屽畬缇庡悓姝ユ娊灞夊強娑堥櫎澶氫綑鐩寸嚎锛?
        let styleEl = document.getElementById('custom-whatsapp-sidebar-style');
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.id = 'custom-whatsapp-sidebar-style';
            styleEl.innerHTML = `
                :root {
                    --whatsapp-sidebar-width: 450px;
                }
                /* 渚ц竟鏍?wrapper */
                .custom-whatsapp-sidebar {
                    width: var(--whatsapp-sidebar-width) !important;
                    max-width: var(--whatsapp-sidebar-width) !important;
                    flex: none !important;
                    min-width: 0 !important;
                    border-right: 1px solid rgba(134,150,160,0.15) !important;
                    position: relative !important;
                }
                /* 鍔ㄦ€佹覆鏌撶殑宸︿晶鎶藉眽锛圖rawer锛夊強鍏剁鍏堝寘瑁呭鍣?*/
                .custom-whatsapp-sidebar > [data-testid="drawer-left"],
                .custom-whatsapp-sidebar [data-testid="drawer-left"] {
                    width: var(--whatsapp-sidebar-width) !important;
                    max-width: var(--whatsapp-sidebar-width) !important;
                }
                /* 娓呴櫎鍙兘闄愬埗瀹藉害鐨?_aigw 瀹瑰櫒 max-width */
                ._aigw, [class*="_aigw"] {
                    max-width: none !important;
                }
            `;
            document.head.appendChild(styleEl);
        }

        // 2. 鎸佷箙鍖栧簲鐢ㄥ搴︼細浠?localStorage 璇诲彇骞惰缃埌 CSS 鍙橀噺涓?
        const savedWidth = localStorage.getItem('whatsapp_side_width');
        const widthToApply = savedWidth || '450px';
        document.documentElement.style.setProperty('--whatsapp-sidebar-width', widthToApply);

        // 寮哄埗鎵€鏈夊瓙鍏冪礌鍏呮弧鐖跺鍣?
        const children = wrapper.children;
        for (let child of children) {
            child.style.setProperty('width', '100%', 'important');
            child.style.setProperty('border-right', 'none', 'important');
        }
        side.style.setProperty('width', '100%', 'important');
        side.style.setProperty('border-right', 'none', 'important');

        const iconId = 'side-resize-trigger-btn';
        if (document.getElementById(iconId)) return; // 宸插瓨鍦?

        // 3. 瀵绘壘澶撮儴鍜屼笁鐐硅彍鍗曟寜閽?
        const header = wrapper.querySelector('header') || document.querySelector('header');
        if (!header) return;

        const menuBtn = header.querySelector('[data-testid="menu"]') ||
            header.querySelector('[data-icon="menu"]')?.closest('[role="button"]') ||
            header.querySelector('button[aria-label*="鑿滃崟"]') ||
            header.querySelector('button[aria-label*="Menu"]');

        let iconsContainer = menuBtn?.parentElement;
        if (!iconsContainer) {
            iconsContainer = header.querySelector('span[data-icon]')?.closest('div')?.parentElement || header;
        }

        // 寮鸿璁剧疆瀹瑰櫒涓烘按骞?flex 甯冨眬锛岀‘淇濆浘鏍囨按骞虫帓鍒?
        if (iconsContainer && iconsContainer !== header) {
            iconsContainer.style.setProperty('display', 'flex', 'important');
            iconsContainer.style.setProperty('flex-direction', 'row', 'important');
            iconsContainer.style.setProperty('align-items', 'center', 'important');
            iconsContainer.style.setProperty('justify-content', 'flex-end', 'important');
        }

        // 4. 娉ㄥ叆鍥炬爣
        const iconBtn = document.createElement('div');
        iconBtn.id = iconId;
        iconBtn.title = '鎷栧姩璋冩暣瀹藉害';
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
            // 浠?wrapper 鐨勫綋鍓嶅搴︿负璧风偣
            window._resizeStartWidth = wrapper.offsetWidth;
            document.body.style.cursor = 'col-resize';
            document.body.style.userSelect = 'none';
            iconBtn.style.background = 'rgba(37, 211, 102, 0.15)';
        };

        // 鎻掑湪涓夌偣鑿滃崟鍚庨潰锛屾垨鑰呭鍣ㄦ湯灏?
        if (menuBtn && menuBtn.nextSibling && menuBtn.parentElement === iconsContainer) {
            iconsContainer.insertBefore(iconBtn, menuBtn.nextSibling);
        } else {
            iconsContainer.appendChild(iconBtn);
        }

        // 5. 鍏ㄥ眬鎷栧姩閫昏緫 (鍙粦瀹氫竴娆?
        if (!window._resizeEventsBound) {
            window._resizeEventsBound = true;

            document.addEventListener('mousemove', (e) => {
                if (!window._isResizing) return;
                const width = window._resizeStartWidth + (e.clientX - window._resizeStartX);
                if (width < 200 || width > 900) return;

                // 鐩存帴鏇存柊 CSS 鍙橀噺鍗冲彲锛屾墍鏈夌浉鍏虫牱寮忚嚜鍔ㄥ悓姝?
                document.documentElement.style.setProperty('--whatsapp-sidebar-width', width + 'px');
            });

            document.addEventListener('mouseup', () => {
                if (window._isResizing) {
                    window._isResizing = false;
                    document.body.style.cursor = '';
                    document.body.style.userSelect = '';
                    const b = document.getElementById(iconId);
                    if (b) b.style.background = 'transparent';
                    // 淇濆瓨褰撳墠鐨勫搴?
                    const currentWidth = document.documentElement.style.getPropertyValue('--whatsapp-sidebar-width');
                    if (currentWidth) {
                        localStorage.setItem('whatsapp_side_width', currentWidth);
                    }
                }
            });
        }
    }
    window.initSidebarResize = initSidebarResize;

    /**
     * 涓烘帴鏀跺埌鐨勬秷鎭坊鍔犳墜鍔ㄧ炕璇戝浘鏍?
     * @param {HTMLElement} span - 娑堟伅鏂囨湰 span
     * @param {string} originalText - 鍘熷鏂囨湰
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

            // 鏃嬭浆鍔ㄧ敾
            iconContainer.style.transition = 'transform 0.5s ease';
            iconContainer.style.transform = 'rotate(360deg)';

            // 鍔犺浇鎸囩ず鍣?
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
                <span>缈昏瘧涓?/span>
                <div style="display: flex; gap: 3px;">
                    <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite;"></div>
                    <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.2s;"></div>
                    <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.4s;"></div>
                </div>
            `;

            // 纭繚鍔ㄧ敾鏍峰紡瀛樺湪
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
                console.error('鉂?鎵嬪姩缈昏瘧澶辫触:', error);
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

// 娣诲姞缈昏瘧鎸夐挳鍙婅瑷€閫夋嫨涓嬫媺妗?
function addTranslateButtonWithSelect() {
    let targetNode = document.querySelector('footer')?.firstChild?.firstChild?.firstChild?.firstChild?.firstChild;
    if (!targetNode) {
        console.error('未找到目标节点');
        return;
    }

    // 閬垮厤閲嶅娣诲姞
    if (document.getElementById('fromImageLang')) return;

    // 鍒涘缓瀹瑰櫒
    const container = document.createElement('div');
    container.id = 'imageLangSelectionContainer';
    container.style.cssText = `
        display: flex;
        align-items: center;
        gap: 4px;
        margin: 0 5px;
       display:none;
    `;

    // 鏉ユ簮璇█
    const { wrapper: fromWrapper, select: fromSelect } = createStyledSelectFooter('fromImageLangSelect', '鏉ユ簮:', fromImageLang);
    fromSelect.id = 'fromImageLang';
    fromSelect.onchange = (e) => {
        fromImageLang = e.target.value;
        syncAllImageLangSelects('from', e.target.value);
    };

    // 绠ご
    const arrow = document.createElement('span');
    arrow.textContent = '→';
    arrow.style.cssText = 'font-size: 12px; color: #8696a0; margin: 0 2px;';

    // 鐩爣璇█
    const { wrapper: targetWrapper, select: targetSelect } = createStyledSelectFooter('targetImageLangSelect', '鐩爣:', targetImageLang);
    targetSelect.id = 'targetImageLang';
    targetSelect.onchange = (e) => {
        targetImageLang = e.target.value;
        syncAllImageLangSelects('target', e.target.value);
    };

    container.appendChild(fromWrapper);
    container.appendChild(arrow);
    container.appendChild(targetWrapper);

    // 杈呭姪鍑芥暟锛氬垱寤烘牱寮忎竴鑷寸殑涓嬫媺妗?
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

    // 鎻掑叆鍒扮炕璇戞寜閽墠闈?(褰撳墠 targetNode 鏄?flex 瀹瑰櫒)
    targetNode.appendChild(container);

    // 濉厖鏁版嵁
    populateLanguageSelects();

    // 鍒涘缓鎸夐挳
    const button = document.createElement('button');
    button.id = 'footerTranslateButton';
    button.innerHTML = `馃寪`;
    button.title = '鍥剧墖缈昏瘧璁剧疆';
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

    button.addEventListener('click', function () {
        window.electronAPI.showNotification({
            message: `褰撳墠鍥剧墖缈昏瘧璁剧疆: ${fromSelect.options[fromSelect.selectedIndex].text} 鈫?${targetSelect.options[targetSelect.selectedIndex].text}`,
            type: 'is-info'
        });
    });

    targetNode.appendChild(button);
}

// 椤甸潰鍙鎬х洃鎺?
let isGlobalObserverEnabled = false;

function checkPageVisibility() {
    if (document.visibilityState === 'visible') {
        isGlobalObserverEnabled = false;
        console.log("椤甸潰澶勪簬鍓嶅彴");
    } else {
        isGlobalObserverEnabled = true;
        console.log("椤甸潰澶勪簬鍚庡彴");
    }
}

// 鎭㈠鍙戦€佹秷鎭殑鍘嗗彶鏄剧ず (鏍稿績锛欼DB 鍖归厤 + API 鑷姩杩樺師/缈昏瘧琛ュ伩)
async function restoreSentMessageHistory() {
    try {
        // 鏀硅繘閫夋嫨鍣細闄愬畾鍦ㄦ鏂囨枃鏈鍣ㄥ唴锛岄槻姝㈣璁ゆ椂闂存埑 span
        const sentMessages = document.querySelectorAll(`
            .message-out .copyable-text span[dir],
            .message-out .selectable-text span[dir]
        `);



        // 閫嗗簭閬嶅巻锛氫紭鍏堝鐞嗘渶杩戝彂鍑虹殑娑堟伅
        for (let i = sentMessages.length - 1; i >= 0; i--) {
            const span = sentMessages[i];

            // 鎺掗櫎鍏冩暟鎹拰寮曠敤娑堟伅
            if (span.closest('[data-testid="msg-meta"], .msg-meta, [data-testid*="quoted"], [class*="quoted"], .quoted-mention, [data-testid="msg-quoted"], [aria-label*="uoted"], [aria-label*="寮曠敤"], [aria-label*="Responder"], [role="button"]')) {
                continue;
            }



            // 1. 鑺傜偣澶嶇敤妫€鏌?
            checkAndResetReusedNode(span);


            // 2. 宸插鐞嗘爣璁拌烦杩?
            if (span.hasAttribute('data-history-restored')) {
                continue;
            }

            const clone = span.cloneNode(true);
            const excludeSelectors = ['.translation-result', '.original-text-result', '.translate-icon-btn', '.translation-loading', '[class*="time"]', '[class*="timestamp"]'];
            excludeSelectors.forEach(sel => clone.querySelectorAll(sel).forEach(n => n.remove()));

            const msgText = normalizeText(clone.textContent);
            if (!msgText || msgText.length < 1) continue;

            // 鏍囪宸插垵姝ュ鐞?
            span.setAttribute('data-history-restored', 'true');

            const fromLang_Not = globalConfig?.receiveSourceLang || 'en'; //鑷姩缈昏瘧鍏抽棴鏉ユ簮璇煶涓嶆樉绀?鍙栨帴鏀舵秷鎭殑鏉ユ簮璇█ receiveSourceLang,鑷姩缈昏瘧鍏抽棴鏉ユ簮璇煶鏄剧ず sendAutoNotSourceLang
            const toLang_Not = globalConfig?.receiveTargetLang || 'zh';  //鑷姩缈昏瘧鍏抽棴鐩爣璇煶涓嶆樉绀?鍙栨帴鏀舵秷鎭殑鐩爣璇█  receiveTargetLang, 鑷姩缈昏瘧鍏抽棴鐩爣璇煶鏄剧ず sendAutoNotTargetLang
            const fromLang_Auto = globalConfig?.sendAutoSourceLang || 'zh';
            const toLang_Auto = globalConfig?.sendAutoTargetLang || 'en';

            // --- 鍦烘櫙 A: 鏌ユ壘璇戞枃瀵瑰簲鐨勫師鏂?(閽堝 B 绔悓姝ュ彂閫佹秷鎭殑鍘熸枃杩樺師) ---
            // 鐢ㄦ埛瑕佹眰锛氬彂閫佹秷鎭樉绀轰负 鈥滆瘧鏂?+ 鍘熸枃(涓嬫柟)鈥?
            const originalRecord = await getSentMessage(msgText);
            if (originalRecord && originalRecord.originalText) {
                // 濡傛灉褰撳墠涓讳綋鏄瘧鏂囷紝鎴戜滑闇€瑕佸湪涓嬫柟鏄剧ず鍘熸枃
                if (normalizeText(originalRecord.originalText) !== msgText) {
                    if (span.querySelector('.original-text-result')) {
                        span.setAttribute('data-history-restored', 'already-exists');
                        continue;
                    }
                    renderAdditionalTextBelow(span, originalRecord.originalText, 'original-text-result');
                }
                continue;
            }


            // --- 鍦烘櫙 B: 鏌ユ壘鍘熸枃瀵瑰簲鐨勮瘧鏂?(閽堝鐗瑰畾閰嶇疆涓嬬殑琛ュ叏) ---
            let cachedTranslation = await getTranslationCache(msgText, fromLang_Not, toLang_Not);
            if (!cachedTranslation) {
                cachedTranslation = await getTranslationCache(msgText, fromLang_Auto, toLang_Auto);
            }

            if (cachedTranslation && normalizeText(cachedTranslation) !== msgText) {
                // 浜屾闃查噸
                if (span.querySelector('.translation-result')) {
                    span.setAttribute('data-history-restored', 'already-exists');
                    continue;
                }
                renderAdditionalTextBelow(span, cachedTranslation, 'translation-result');
                continue;
            }


            // --- 鍦烘櫙 C: API 鑷姩琛ュ伩 ---
            const state = window._chat365_state;
            if (state.processingSentMessages.has(msgText)) continue;
            state.processingSentMessages.add(msgText);

            if (globalConfig?.sendAutoTranslate) {
                // 褰撳墠鏄瘧鏂囷紝鍙栧洖鍘熸枃鏄剧ず鍦ㄤ笅鏂?
                console.log('褰撳墠鏄瘧鏂囷紝鍙栧洖鍘熸枃鏄剧ず鍦ㄤ笅鏂?globalConfig', globalConfig);

                try {
                    const res = await translateTextAPI(msgText, globalConfig?.receiveSourceLang, globalConfig?.receiveTargetLang);
                    if (res && res.success && res.data && normalizeText(res.data) !== msgText) {
                        renderAdditionalTextBelow(span, res.data, 'original-text-result');
                        await saveSentMessage(msgText, res.data);
                    }
                } catch (e) {
                    console.warn('鉂?鍙戦€佸巻鍙插師鏂囪ˉ鍋垮け璐?', e);
                } finally {
                    state.processingSentMessages.delete(msgText);
                }
            } else if (globalConfig?.sendAutoNotTranslate) {
                // 褰撳墠鏄師鏂囷紝琛ュ叏璇戞枃鏄剧ず鍦ㄤ笅鏂?
                try {
                    const res = await translateTextAPI(msgText, fromLang_Not, toLang_Not);
                    if (res && res.success && res.data && normalizeText(res.data) !== msgText) {
                        renderAdditionalTextBelow(span, res.data, 'translation-result');
                        await saveTranslationCache(msgText, res.data, fromLang_Not, toLang_Not);
                    }
                } catch (e) {
                    console.warn('鉂?鍙戦€佸巻鍙茶瘧鏂囪ˉ鍏ㄥけ璐?', e);
                } finally {
                    state.processingSentMessages.delete(msgText);
                }
            } else {
                state.processingSentMessages.delete(msgText);
            }
        }
    } catch (error) {
        console.error('鎭㈠鍙戦€佹秷鎭巻鍙插け璐?', error);
    }
}

// 鎭㈠鍙戦€佹秷鎭殑璇戞枃鏄剧ず锛堥拡瀵?sendAutoTranslate: false 鍦烘櫙锛?
// 鎭㈠鍙戦€佹秷鎭殑璇戞枃鏄剧ず锛堥拡瀵?sendAutoTranslate: false 鍦烘櫙锛?
async function restoreSentMessageTranslations() {
    // 鍏佽濮嬬粓娣诲姞"閲嶆柊缈昏瘧"鐨勬墜鍔ㄧ炕璇戞寜閽紝浣嗗彧鏈夊湪寮€鍚€滃彂閫佹秷鎭樉绀鸿瘧鏂団€濇椂鎵嶈嚜鍔ㄦ仮澶嶇紦瀛樿瘧鏂?
    // 绉婚櫎鍏ㄥ眬鐨?early return 闄愬埗

    try {
        // 鏌ユ壘鎵€鏈夊彂閫佺殑娑堟伅 (鎵ц澶嶇敤妫€娴?
        const sentMessages = document.querySelectorAll(`
            .message-out span[dir="ltr"], 
            .message-out span[dir="rtl"]
        `);

        // 閫嗗簭閬嶅巻锛氱敱鏂板埌鏃?
        for (let i = sentMessages.length - 1; i >= 0; i--) {
            const span = sentMessages[i];

            // 鎺掗櫎寮曠敤娑堟伅鍖哄煙
            if (span.closest('[data-testid="msg-meta"], .msg-meta, [data-testid*="quoted"], [class*="quoted"], .quoted-mention, [data-testid="msg-quoted"], [aria-label*="uoted"], [aria-label*="寮曠敤"], [aria-label*="Responder"], [role="button"]')) {
                continue;
            }

            // 鑺傜偣澶嶇敤妫€鏌?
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

            // 鏍囪宸插垵姝ユ壂鎻忥紝涓嬫寰幆璺宠繃璇ヨ妭鐐?
            span.setAttribute('data-translation-icon-added', 'true');

            // 1. 妫€鏌ュ苟娣诲姞缈昏瘧鍥炬爣 (濡傛灉涓嶅瓨鍦?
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

                // 瀹氫箟鐐瑰嚮浜嬩欢
                iconContainer.onclick = async (e) => {
                    e.stopPropagation();

                    // 娣诲姞鏃嬭浆鍔ㄧ敾
                    iconContainer.style.transition = 'transform 0.5s ease';
                    iconContainer.style.transform = 'rotate(360deg)';

                    // 鍒涘缓骞舵樉绀哄姞杞界姸鎬佹寚绀哄櫒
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
                        <span>缈昏瘧涓?/span>
                        <div style="display: flex; gap: 3px;">
                            <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite;"></div>
                            <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.2s;"></div>
                            <div style="width: 4px; height: 4px; border-radius: 50%; background: #8696a0; animation: bounce 1.4s infinite 0.4s;"></div>
                        </div>
                    `;

                    // 纭繚鍔ㄧ敾鏍峰紡瀛樺湪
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

                    // 鑾峰彇褰撳墠璇█閰嶇疆
                    const currentFrom = globalConfig?.receiveSourceLang;
                    const currentTo = globalConfig?.receiveTargetLang || 'zh';

                    try {
                        console.log('馃攧 鐢ㄦ埛鐐瑰嚮鍥炬爣锛屽紑濮嬮噸鏂扮炕璇?鎭㈠娑堟伅):', msgText.substring(0, 20));
                        const res = await translateTextAPI(msgText, currentFrom, currentTo);

                        if (res && res.success) {
                            // 鏌ユ壘鎴栧垱寤鸿瘧鏂囪妭鐐?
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

                            // 鍐嶆纭繚鍥炬爣鐣欏湪涓讳綋琛屾湯灏?(鑰屼笉鏄窡鍏ヨ瘧鏂囪妭鐐?
                            const iconBtn = span.querySelector('.translate-icon-btn');
                            if (iconBtn) {
                                span.appendChild(iconBtn);
                            }

                            // 鏇存柊缂撳瓨 (浣跨敤褰掍竴鍖栨枃鏈?
                            await saveTranslationCache(normalizeText(msgText), res.data, currentFrom, currentTo);
                            console.log('重新翻译成功并更新显示');
                        }
                    } catch (error) {
                        console.error('鉂?閲嶆柊缈昏瘧澶辫触:', error);
                    } finally {
                        // 绉婚櫎璐熻浇鎸囩ず鍣?
                        if (localLoadingNode && localLoadingNode.parentNode) {
                            localLoadingNode.remove();
                        }
                    }

                    // 閲嶇疆鍔ㄧ敾
                    setTimeout(() => {
                        iconContainer.style.transition = 'none';
                        iconContainer.style.transform = 'rotate(0deg)';
                    }, 500);
                };

                // 濮嬬粓灏嗗浘鏍囪拷鍔犲埌 span 鐨勪富浣撳唴瀹规湯灏?(榛戣壊姝ｆ枃琛?
                // 鍗充娇瀛樺湪璇戞枃鎴栧師鏂囩粨鏋滆妭鐐癸紝鍥炬爣涔熷簲鍦ㄧ涓€琛岀殑鏈熬
                const brNode = span.querySelector('br');
                if (brNode) {
                    span.insertBefore(iconContainer, brNode);
                } else {
                    span.appendChild(iconContainer);
                }
            }

            // 2. 妫€鏌ュ苟鎭㈠缂撳瓨鐨勮瘧鏂?(濡傛灉涓嶅瓨鍦?
            // 寮€鍚?鍙戦€佹秷鎭樉绀鸿瘧鏂? (sendAutoNotTranslate) 鎴?"鑷姩缈昏瘧" (sendAutoTranslate) 鏃讹紝鑷姩鎭㈠鍜屾樉绀轰笅鏂圭殑鍏宠仈璇戞枃
            if ((globalConfig?.sendAutoNotTranslate || globalConfig?.sendAutoTranslate) && !span.querySelector('.translation-result')) {
                // 灏濊瘯浠庣紦瀛樿幏鍙?
                const fromLang = globalConfig?.receiveSourceLang || 'en';
                const toLang = globalConfig?.receiveTargetLang || 'en';
                const normalizedMsgText = normalizeText(msgText);

                let cachedTrans = await getTranslationCache(normalizedMsgText, fromLang, toLang);

                // 濡傛灉绮剧‘鍖归厤娌℃壘鍒帮紝灏濊瘯鍙敤鍘熸枃鏌ユ壘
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
                    console.log('馃攧 宸蹭粠缂撳瓨鎭㈠鍙戦€佹秷鎭瘧鏂?', msgText.substring(0, 20));
                }
            }
        }
    } catch (e) {
        console.error('鎭㈠鍙戦€佹秷鎭瘧鏂囧け璐?', e);
    }
}

// ==================== 鏂拌仈绯讳汉鍚屾鍔熻兘 ====================

/**
 * 鐩戞帶鏂拌仈绯讳汉闈㈡澘骞舵嫤鎴繚瀛樻搷浣?
 */
async function monitorNewContactPanel() {
    // 1. 闈㈡澘妫€娴嬶細骞挎拻缃戞娴?Header 鏂囨湰 (涓嶉檺鍒?h2)
    const headers = document.querySelectorAll('header');
    let isNewContactPanel = false;
    for (const h of headers) {
        if (h.textContent.includes('鏂拌仈绯讳汉') || h.textContent.includes('New contact')) {
            isNewContactPanel = true;
            break;
        }
    }

    if (!isNewContactPanel) return;

    // 2. 鎵惧埌纭鎸夐挳 (绾㈣壊鏂规鍐咃細鎷ユ湁 aria-label="淇濆瓨鑱旂郴浜? 鐨勬寜閽?
    const saveBtn = document.querySelector('[aria-label="淇濆瓨鑱旂郴浜?]') ||
        document.querySelector('[aria-label="Save contact"]') ||
        document.querySelector('span[data-icon="checkmark"]')?.closest('[role="button"]');

    if (!saveBtn) return;
    if (saveBtn.hasAttribute('data-hook-inited')) return;

    // 3. 鏍囪骞剁粦瀹?
    saveBtn.setAttribute('data-hook-inited', 'true');
    console.log('馃幆 [New Contact] 鎴愬姛鎹曡幏鍒颁繚瀛樻寜閽?', saveBtn);

    saveBtn.addEventListener('click', async () => {
        console.log('[New Contact] 保存按钮被点击');
        try {
            // 寤惰繜浠ョ‘淇濆唴瀹瑰悓姝ュ埌 DOM
            await new Promise(r => setTimeout(r, 200));

            const data = extractNewContactInfo();
            if (data) {
                if (!data.myPhone) {
                    window.electronAPI.showNotification({
                        message: '鈿狅笍 鏈幏鍙栧埌鎮ㄧ殑鎵嬫満鍙凤紝璇峰厛鐐瑰嚮宸︿笂瑙掑ご鍍忚繘鍏モ€滀釜浜轰俊鎭€濋〉闈互鍚屾璐﹀彿淇℃伅',
                        type: 'is-warning'
                    });
                    console.warn('鈿狅笍 [New Contact] 鍚屾鍙栨秷锛氱己澶?myPhone');
                    return;
                }
                console.log('馃摛 [New Contact] 姝ｅ湪涓婃姤鏁版嵁:', data);
                const res = await window.electronAPI.syncNewFan(data);
                if (res && (res.code === 200 || res.success)) {
                    console.log('鉁?[New Contact] 鍚屾鎴愬姛');
                } else {
                    console.warn('鈿狅笍 [New Contact] 鍚屾澶辫触:', res?.msg);
                }
            }
        } catch (e) {
            console.error('鉂?[New Contact] 鍚屾閫昏緫鍑洪敊:', e);
        }
    }, true);
}



/**
 * 鐩戞帶骞舵姄鍙栬嚜宸辩殑鎵嬫満鍙?
 */
function monitorMyProfile() {
    // Profile 闈㈡澘鐩戞帶
    const headers = document.querySelectorAll('header');
    let isProfile = false;
    for (const h of headers) {
        // 澧炲姞涓枃鏀寔
        if (h.textContent.includes('Profile') || h.textContent.includes('涓汉淇℃伅') || h.textContent.includes('涓汉璧勬枡')) {
            isProfile = true;
            break;
        }
    }
    if (!isProfile) return;

    const sections = document.querySelectorAll('div');
    for (let div of sections) {
        const text = div.textContent.trim();

        // 1. 鎶撳彇鎵嬫満鍙?
        if (text === '鐢佃瘽鍙风爜' || text === 'Phone number') {
            const phoneContainer = div.parentElement;
            if (phoneContainer) {
                const phoneVal = phoneContainer.querySelector('span[dir="auto"]')?.textContent ||
                    phoneContainer.querySelector('div[contenteditable="false"]')?.textContent || '';
                const cleaned = phoneVal.replace(/[^\d+]/g, '');
                if (cleaned.length > 5) {
                    if (localStorage.getItem('last_known_my_phone') !== cleaned) {
                        console.log('馃摫 [Profile] 宸叉崟鑾疯嚜宸辩殑鍙风爜:', cleaned);
                        localStorage.setItem('last_known_my_phone', cleaned);
                    }
                }
            }
        }

        // 2. 鎶撳彇濮撳悕 (appName)
        if (text === '濮撳悕' || text === 'Your name' || text === 'Name') {
            const nameContainer = div.parentElement;
            if (nameContainer) {
                const nameVal = nameContainer.querySelector('span[dir="auto"]')?.textContent ||
                    nameContainer.querySelector('div[contenteditable="false"]')?.textContent || '';
                if (nameVal && nameVal.trim()) {
                    const state = window._chat365_state;
                    if (state.appName !== nameVal.trim()) {
                        console.log('馃懁 [Profile] 宸叉崟鑾疯嚜宸辩殑濮撳悕:', nameVal.trim());
                        state.appName = nameVal.trim();
                        localStorage.setItem('last_known_my_name', nameVal.trim());
                    }
                }
            }
        }
    }
}

/**
 * 浠庣晫闈腑鎻愬彇鏂拌仈绯讳汉淇℃伅
 */
function extractNewContactInfo() {
    let firstName = '';
    let lastName = '';
    let phoneNumber = '';
    let countryCode = '';

    console.log('馃攳 [New Contact] 寮€濮嬫彁鍙栦俊鎭?..');
    const allDivs = document.querySelectorAll('div');
    console.log(`馃攳 [New Contact] 鎵弿鍒?${allDivs.length} 涓?div 鍏冪礌`);

    allDivs.forEach(div => {
        const text = div.textContent.trim();
        const parent = div.parentElement;
        if (!parent) return;

        // 璁板綍娼滃湪鐨?Label
        if (['鍚嶅瓧', 'First name', '濮撴皬', 'Last name', '鐢佃瘽鍙风爜', 'Phone number'].includes(text)) {
            console.log(`馃搷 [New Contact] 鎵惧埌 Label: "${text}", 娣卞害鎺㈡祴瀹瑰櫒:`, parent);
        }

        if (text === '鍚嶅瓧' || text === 'First name') {
            firstName = parent.querySelector('div[contenteditable="true"]')?.textContent ||
                parent.nextElementSibling?.querySelector('div[contenteditable="true"]')?.textContent ||
                parent.parentElement?.querySelector('div[contenteditable="true"]')?.textContent || '';
        } else if (text === '濮撴皬' || text === 'Last name') {
            lastName = parent.querySelector('div[contenteditable="true"]')?.textContent ||
                parent.nextElementSibling?.querySelector('div[contenteditable="true"]')?.textContent ||
                parent.parentElement?.querySelector('div[contenteditable="true"]')?.textContent || '';
        } else if (text === '鐢佃瘽鍙风爜' || text === 'Phone number') {
            phoneNumber = parent.querySelector('div[contenteditable="true"]')?.textContent ||
                parent.nextElementSibling?.querySelector('div[contenteditable="true"]')?.textContent ||
                parent.parentElement?.querySelector('div[contenteditable="true"]')?.textContent ||
                parent.querySelector('input[type="tel"]')?.value || '';
            console.log('馃摫 [New Contact] 瑙ｆ瀽鍒板師濮嬪彿鐮?', phoneNumber);
        } else if (text === '鍥藉/鍦板尯' || text === 'Country/Region') {
            const match = parent.textContent.trim().match(/\+\d+/);
            if (match) {
                countryCode = match[0];
            } else {
                const nextMatch = parent.nextElementSibling?.textContent?.trim().match(/\+\d+/);
                if (nextMatch) countryCode = nextMatch[0];
            }
            console.log('馃實 [New Contact] 瑙ｆ瀽鍒板浗瀹剁爜:', countryCode);
        }
    });

    // 鍏滃簳绛栫暐 1: data-testid 寮哄姏瀹氫綅
    if (!phoneNumber) {
        phoneNumber = document.querySelector('[data-testid="contact-input-phone"] div[contenteditable="true"]')?.textContent ||
            document.querySelector('[data-testid="contact-input-phone"] input')?.value || '';
        if (phoneNumber) console.log('馃摫 [New Contact] 閫氳繃 data-testid 鍏滃簳鎹曡幏鍒板彿鐮?', phoneNumber);
    }

    if (!firstName) {
        firstName = document.querySelector('[data-testid="contact-input-first-name"] div[contenteditable="true"]')?.textContent || '';
    }

    // 鍏滃簳绛栫暐 2: 閬嶅巻鎵€鏈?contenteditable div 灏濊瘯鍖归厤 placeholder (濡傛灉鏈?
    if (!phoneNumber) {
        const editables = document.querySelectorAll('div[contenteditable="true"]');
        editables.forEach(el => {
            const ariaLabel = el.getAttribute('aria-label') || '';
            if (ariaLabel.includes('鐢佃瘽鍙风爜') || ariaLabel.includes('Phone number')) {
                phoneNumber = el.textContent.trim();
                console.log('馃摫 [New Contact] 閫氳繃 aria-label 鍏滃簳鎹曡幏鍒板彿鐮?', phoneNumber);
            }
        });
    }

    // 娓呮礂鍙风爜
    phoneNumber = phoneNumber.replace(/\D/g, '');
    const myPhone = getMyPhone();

    if (!phoneNumber) {
        console.warn('鈿狅笍 [New Contact] 鏈€缁堟棤娉曡В鏋愭湁鏁堢數璇濆彿鐮併€傚綋鍓嶆姄鍙栧€?', { firstName, lastName, phoneNumber, countryCode });
        // 鏋佽嚧璋冭瘯锛氳緭鍑洪潰鏉垮唴鐨勬墍鏈夋枃瀛楀唴瀹?
        const panel = document.querySelector('header')?.closest('div[role="region"]') || document.body;
        console.log('馃挰 [New Contact] 闈㈡澘鍐呮墍鏈夋枃瀛楀揩鐓?', panel.innerText.substring(0, 500));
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
    console.log('鉁?[New Contact] 鎶撳彇缁撴灉璇︽儏:', result);
    return result;
}

// ==================== WhatsApp IndexedDB 鑱旂郴浜鸿鍙?====================

let _contactsFetched = false; // 闃叉鍒濆閲嶅璇诲彇
let _isSyncingFans = false;

/**
 * 鐩戞帶 html 鏍囩鐨?lang 灞炴€у彉鍖?
 */
function initPageAttributeObserver() {
    try {
        const currentLang = document.documentElement.lang;
        const currentDir = document.documentElement.dir;
        console.log(`馃攳 [Observer] 璇█鐩戞帶鍚姩锛屽綋鍓嶇姸鎬? lang="${currentLang}", dir="${currentDir}"`);

        const observer = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                console.log(`馃敂 [Observer] 灞炴€у彉鏇存娴? ${mutation.attributeName}`, mutation);

                if (mutation.type === 'attributes') {
                    if (mutation.attributeName === 'lang' || mutation.attributeName === 'dir') {
                        const newLang = document.documentElement.lang;
                        const newDir = document.documentElement.dir;
                        console.log(`馃寪 [Observer] 椤甸潰灞炴€у凡鏇存柊: lang="${newLang}", dir="${newDir}"`);
                        if (typeof getLanguageList === 'function') getLanguageList();
                    }
                }
            });
        });

        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['lang', 'dir'] // 鍚屾椂鐩戞帶 dir锛屽洜涓烘湁浜涚炕璇戜細褰卞搷甯冨眬鏂瑰悜
        });
        console.log('鉁?[Observer] 椤甸潰灞炴€х洃鎺у凡鎴愬姛缁戝畾鍒?html 鑺傜偣');

        // 鏂板锛氭爣棰樼洃鎺э紝閫氳繃鏍囬鍙樺寲瀹炴椂瑙﹀彂閫氱煡
        initTitleObserver();
    } catch (e) {
        console.error('鉂?[Observer] 鍚姩璇█鐩戞帶澶辫触:', e);
    }
}

/**
 * 鐩戞帶鏍囬鍙樺寲锛屽疄鐜版湭璇绘暟瀹炴椂閫氱煡
 */
function initTitleObserver() {
    const titleElement = document.querySelector('title');
    if (!titleElement) return;

    const observer = new MutationObserver(() => {
        const count = getUnreadCount();
        console.log('馃敂 [TitleObserver] 鏍囬鍙樻洿锛屾娴嬪埌鏈鏁?', count);
        // 濡傛灉鏈夋湭璇绘垨鑰呮槸浠庢湁鍒版棤鐨勫彉鍖栵紝瑙﹀彂閫氱煡
        notify();
    });

    observer.observe(titleElement, { childList: true });
    console.log('[TitleObserver] 标题监听已启动');
}

/**
 * 鐩戞帶鍏ㄥ眬 DOM 鍙樺寲 (甯﹁妭娴佸鐞嗕互淇濊瘉鎬ц兘)
 */
function initGlobalDomObserver() {
    try {
        const throttledHandler = throttle((mutations) => {
            let hasSignificantChange = false;

            for (const mutation of mutations) {
                // 妫€鏌ユ槸鍚︽湁鏂拌妭鐐瑰鍔?
                if (mutation.addedNodes && mutation.addedNodes.length > 0) {
                    // 杩囨护鎺夋垜浠嚜宸辨坊鍔犵殑 UI 鑺傜偣锛岄槻姝㈡棤闄愰€掑綊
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
                console.log(`鈿?[Observer] 妫€娴嬪埌鏄捐憲 DOM 鍙樺寲 (鏂板鑺傜偣鏁? ${addedNodesCount})锛屾墽琛岃嚜鍔ㄦ壂鎻?..`);

                // 璁板綍鏄捐憲鍙樺寲鐨勮缁嗘憳瑕?
                const sampleNodes = mutations.find(m => m.addedNodes?.length > 0)?.addedNodes;
                if (sampleNodes && sampleNodes.length > 0) {
                    const nodeName = sampleNodes[0].nodeName || 'Unknown';
                    const className = (sampleNodes[0] instanceof HTMLElement) ? sampleNodes[0].className : '';
                    console.log(`馃摑 [Observer] 鍙樺寲璁板綍鎽樿: 鑺傜偣绫诲瀷=${nodeName}, 绫诲悕=${className}`);
                }

                // 瑙﹀彂鏍稿績涓氬姟閫昏緫
                if (typeof processMessageList === 'function') processMessageList();
                if (typeof processImageMessageList === 'function') processImageMessageList();
                if (typeof processVoiceMessageList === 'function') processVoiceMessageList();

                // --- 鏍稿績淇锛氶噸鏂扮粦瀹氳緭鍏ユ鍙婃寜閽洃鍚櫒锛岄槻姝㈠垏鎹㈣仈绯讳汉鍚庣洃鍚涪澶?---
                if (typeof startMonitor === 'function') startMonitor();
            }
        }, 800); // 800ms 鑺傛祦锛屽钩琛＄伒鏁忓害涓庢€ц兘

        const observer = new MutationObserver(throttledHandler);

        // 鐩戞帶 body 涓嬬殑鎵€鏈夊瓙鑺傜偣鍙婂瓙鏍?
        observer.observe(document.body, {
            childList: true,
            subtree: true
        });
        console.log('鉁?[Observer] 鍏ㄥ眬 DOM 鐩戞帶宸插惎鍔?(鑷姩澶勭悊閫昏緫灏辩华)');
    } catch (e) {
        console.error('鉂?[Observer] 鍚姩鍏ㄥ眬 DOM 鐩戞帶澶辫触:', e);
    }
}

/**
 * 鍒濆鍖栫矇涓濊嚜鍔ㄥ悓姝ュ畾鏃跺櫒
 */
function initFansSyncTimer() {
    const state = window._chat365_state;

    // 鍏堟竻闄ゆ棫瀹氭椂鍣?
    if (state.fansSyncTimer) {
        clearInterval(state.fansSyncTimer);
        state.fansSyncTimer = null;
    }

    if (globalConfig?.autoRefresh) {
        const interval = (globalConfig.refreshInterval || 1) * 60 * 1000;
        console.log(`鈴?[FansSync] 鍚姩鑷姩鍚屾瀹氭椂鍣紝闂撮殧: ${globalConfig.refreshInterval} 鍒嗛挓`);

        state.fansSyncTimer = setInterval(async () => {
            console.log('鈴?[FansSync] 瑙﹀彂瀹氭椂鍚屾浠诲姟...');
            await fetchWhatsAppContacts(true); // true 琛ㄧず鏄敱瀹氭椂鍣ㄨЕ鍙戠殑鑷姩鍚屾
        }, interval);
    } else {
        console.log('[FansSync] 自动刷新已关闭，停止同步定时器');
    }
}

/**
 * 浠?WhatsApp Web 鐨?IndexedDB `model-storage` 鏁版嵁搴撲腑璇诲彇 `contact` 瀵硅薄瀛樺偍
 * 骞跺悓姝ュ埌鍚庣銆?
 * @param {boolean} isAutoSync 鏄惁涓鸿嚜鍔ㄥ悓姝ユā寮?
 */
async function fetchWhatsAppContacts(isAutoSync = false) {
    const state = window._chat365_state;
    if (!isAutoSync && _contactsFetched) {
        console.log('馃搰 [Contacts] 鍒濆鑱旂郴浜哄凡璇诲彇杩囷紝璺宠繃');
        return;
    }

    if (_isSyncingFans) {
        console.log('馃搰 [Contacts] 鍚屾浠诲姟姝ｅ湪杩涜涓紝璺宠繃鏈瑙﹀彂');
        return;
    }

    _isSyncingFans = true;
    console.log(`馃搰 [Contacts] 寮€濮嬭鍙?WhatsApp IndexedDB 鑱旂郴浜?.. (${isAutoSync ? '鑷姩鍚屾' : '鍒濆璇诲彇'})`);

    try {
        const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open('model-storage');
            request.onsuccess = (event) => resolve(event.target.result);
            request.onerror = (event) => reject('鎵撳紑 model-storage 澶辫触: ' + event.target.errorCode);
        });

        if (!db.objectStoreNames.contains('contact')) {
            console.warn('馃搰 [Contacts] model-storage 涓笉瀛樺湪 contact 瀵硅薄瀛樺偍');
            db.close();
            _isSyncingFans = false;
            return;
        }

        const contactsRaw = await new Promise((resolve, reject) => {
            const transaction = db.transaction(['contact'], 'readonly');
            const store = transaction.objectStore('contact');
            const request = store.getAll();
            request.onsuccess = (event) => resolve(event.target.result || []);
            request.onerror = (event) => reject('璇诲彇 contact 澶辫触: ' + event.target.error);
        });

        db.close();

        if (contactsRaw.length > 0) {
            // 杩囨护骞惰浆鎹㈡暟鎹牸寮?
            const nowStr = formatSyncDate(new Date());
            const fans = [];
            console.log('联系人列表', contactsRaw);

            contactsRaw.forEach(c => {
                // 浠呭悓姝ユ湁鎵嬫満鍙蜂笖鏄仈绯讳汉鐨勯」 (鎴栬€呮湁鍚嶅瓧鐨?
                const phone = (c.phoneNumber || '').replace(/[^\d+]/g, '');
                const name = c.name || c.pushname || c.verifiedName || 'WhatsApp鐢ㄦ埛';
                const rawContactId =
                    c.id?._serialized ||
                    c.id?.toString?.() ||
                    c.id?.user ||
                    c.contactHash ||
                    c.phoneNumber ||
                    '';
                const chatIdentity = normalizeWhatsAppChatId(rawContactId || phone || name);

                if (chatIdentity) {
                    window._contactNameToChatIdMap = window._contactNameToChatIdMap || new Map();
                    window._contactNameToChatIdMap.set(name, chatIdentity);
                }

                if (phone && phone.length > 2) {
                    fans.push({
                        // fansId: phone|| c.id?.toString() || c.contactHash || '',
                        fansId: phone,
                        fansPhone: phone,
                        fansName: name,
                        chatIdentity: chatIdentity,
                        platform: 'WhatsAPP',
                        addTime: nowStr,
                        source: '鑷姩鎵弿'
                    });

                    // 缂撳啿鍚嶇О鍒板彿鐮佺殑鏄犲皠锛屼緵閲嶇矇鎵撴爣绛夊姛鑳藉揩閫熷尮閰?
                    window._contactNameToPhoneMap = window._contactNameToPhoneMap || new Map();
                    window._contactNameToPhoneMap.set(name, phone.replace(/[^\d]/g, ''));
                }
            });
            state.contactPersonList = fans
            console.log(`馃搰 [Contacts] 鏈夋晥绮変笣鏁伴噺: ${fans.length} / 鎬昏: ${contactsRaw.length}`);

            // 鑾峰彇褰撳墠璐︽埛淇℃伅
            const myPhone = getMyPhone();
            // 浼樺厛鑾峰彇鐢ㄦ埛鎻愬埌鐨?WALId 缂撳瓨
            const walId = localStorage.getItem('WALid');
            console.log('WHATSPP', walId);

            // 灏濊瘯閫氳繃 IPC 鑾峰彇鏇村畬鏁寸殑璐︽埛淇℃伅 (濡傛灉鍐呭瓨涓病鏈夋垨 ID 涓虹┖)
            if (!state.appId || !state.appName || walId) {
                try {
                    const sessionRes = await window.electronAPI.getSessions({ platform: 'WhatsApp' });
                    console.log('sessionRes', sessionRes);

                    if (sessionRes && sessionRes.data) {

                        const current = sessionRes.data.find(s => (s.my_phone || s.myPhone) === myPhone);
                        if (current) {
                            state.appId = walId || current.id?.toString() || '';
                            state.appName = state.appName || current.nickname || current.name || localStorage.getItem('last_known_my_name') || 'WhatsApp璐︽埛';
                        }
                    }
                } catch (e) {
                    console.error('鉂?鑾峰彇璐﹀彿璇︽儏澶辫触:', e);
                }
            }

            console.log(' fans', fans);

            // 鐏垫椿鍖归厤鑷繁鐨勮处鍙蜂俊鎭紝鍥犱负 fans 杩囨护鎺変簡娌℃湁鎵嬫満鍙风殑鑱旂郴浜猴紝鑰岃嚜宸辩殑璐﹀彿鍙兘娌℃湁 phoneNumber 瀛楁
            // 鍥犳鏀逛粠鏈€鍒濈殑 contactsRaw 涓幓瀵绘壘
            let appName = null;
            if (walId) {
                console.log(' myPhone', myPhone,);
                const phoneFormat = myPhone.replace(/^\+/, "");
                const baseId = walId.replace(/:.*/, "").replace(/@.*/, "");
                console.log('phoneFormat', phoneFormat, fans.find(item => item.fansPhone === phoneFormat));

                appName = fans.find(item => item.fansPhone === phoneFormat)?.fansName

                console.log(' appName', myPhone, baseId, 'appName:', appName);
            }

            // 鏋勯€犺浇鑽?(鎸夌収鐢ㄦ埛绀轰緥鏍煎紡)
            const payload = {
                appId: myPhone || state.appId || 'unknown',
                appPhone: myPhone,
                appName: appName || state.appName || 'WhatsApp Account',
                fans: fans
            };

            // 鍙戣捣鍚屾璇锋眰 (澶嶇敤 syncWhatsAppContacts 鎴栨柊澧炵壒瀹氭帴鍙?
            console.log('馃殌 [Contacts] 鍙戣捣鎵归噺鍚屾璇锋眰:', payload, payload.appPhone, '绮変笣鏁?', fans.length);

            // 娉ㄦ剰锛氳繖閲屽缓璁湪 main 杩涚▼澧炲姞 controller.fansStore.batchAddFans 璺敱
            const result = await window.electronAPI.syncWhatsAppContacts({
                ...payload,
                isBatchAdd: true // 鏍囪浣跨敤 batchAddFans 閫昏緫
            });

            if (result && (result.status || result.code == 200)) {
                if (!isAutoSync) _contactsFetched = true;
                state.lastFansSyncTime = Date.now();
                console.log('鉁?[Contacts] 绮変笣鏁版嵁鍚屾鎴愬姛');
            } else {
                console.warn('鈿狅笍 [Contacts] 鍚屾缁撴灉寮傚父:', result?.message || result?.msg);
            }
        }
    } catch (error) {
        console.error('鉂?[Contacts] 鍚屾娴佺▼鍑洪敊:', error);
    } finally {
        _isSyncingFans = false;
    }
}

// ==================== 鑴氭湰鍏ュ彛 (Initialization) ====================
// 1. 鍚姩鍦ㄧ嚎鐘舵€?& 鎵嬫満鍙蜂笂鎶?(姣?5 绉掍竴娆?
printElementEvery5Seconds();

// 2. 鍚姩鏂拌仈绯讳汉涓庝釜浜轰俊鎭洃鎺?(銆愭€ц兘浼樺寲銆?000ms 鈫?5000ms)
setInterval(() => {
    monitorMyProfile();
    monitorNewContactPanel();
    renderHeavyFansTags(); // 杞娓叉煋渚ц竟鏍忛噸绮夋爣绛?
}, 5000);

// 3. 鍚姩楂樻晥椤甸潰鐩戞帶 (MutationObserver)
initPageAttributeObserver();

async function fetchHeavyFansData() {
    try {
        const myPhone = getMyPhone();
        if (!myPhone) return;

        const res = await window.electronAPI.getHeavyFans({
            // appPhone: myPhone.replace(/[^\d]/g, ''),
            appPhone: '',
            fansType: '閲嶇矇',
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
            console.log('重粉数据已更新，共', window._heavyFansSet.size, '条');
            renderHeavyFansTags(); // 鏁版嵁灏辩华鍚庣珛鍗虫覆鏌?
        }
    } catch (e) {
        console.error('鉂?鑾峰彇閲嶇矇鏁版嵁鎶ラ敊:', e);
    }
}
function getNameToPhone(name) {
    const state = window._chat365_state;
    if (!state || !state.contactPersonList) return null;

    if (state.contactPersonList.length > 0) {
        const contact = state.contactPersonList.find(item => item.fansName === name);
        return contact ? contact.fansPhone : null;
    }
    return null;
}

function getNameToChatId(name) {
    const normalizedName = String(name || '').trim();
    if (!normalizedName) return null;
    if (window._contactNameToChatIdMap?.has(normalizedName)) {
        return window._contactNameToChatIdMap.get(normalizedName) || null;
    }

    const state = window._chat365_state;
    if (!state || !state.contactPersonList) return null;

    if (state.contactPersonList.length > 0) {
        const contact = state.contactPersonList.find(item => item.fansName === normalizedName);
        return contact ? (contact.chatIdentity || contact.fansPhone || null) : null;
    }
    return null;
}
function renderHeavyFansTags() {
    if (!window._heavyFansSet || window._heavyFansSet.size === 0) return;
    const chatListContainer = document.querySelector('div[aria-label="鑱婂ぉ鍒楄〃"], div[aria-label="Chat list"]');

    // 2. 鎻愬彇鎵€鏈?role="row" 鐨勫厓绱?
    const listItems = chatListContainer ? chatListContainer.querySelectorAll('[role="row"]') : [];
    // 绛涢€夊嚭渚ц竟鏍忚亰澶╁垪琛ㄧ殑鎵€鏈夐」
    // const listItems = document.querySelectorAll('#pane-side div[role="listitem"]', '#pane-side div[role="row"]');
    listItems.forEach(item => {
        // WhatsApp 鐨勮仈绯讳汉鍚嶅瓧閫氬父淇濆瓨鍦ㄦ嫢鏈?title 灞炴€х殑 span 涓?
        const titleSpan = item.querySelector('span[title][dir="auto"], span[title]');
        if (!titleSpan) return;

        const title = titleSpan.getAttribute('data-original-title') || titleSpan.getAttribute('title');
        if (!title) return;
        // 灏濊瘯浠?title 涓彁鍙栨墜鏈哄彿锛堝鏋滄病瀛樿仈绯讳汉锛?
        let phoneMatch = getNameToPhone(title) || title.replace(/[^\d]/g, '');
        let phone = phoneMatch.length > 5 ? phoneMatch : null;

        // 濡傛灉鏄凡瀛樼殑鍚嶇О锛屼粠鏄犲皠琛ㄤ腑鍖归厤
        if (!phone && window._contactNameToPhoneMap) {
            phone = window._contactNameToPhoneMap.get(title);
        }

        if (phone && window._heavyFansSet.has(phone)) {
            // 濡傛灉鎴愬姛鍖归厤閲嶇矇涓旇妭鐐瑰皻鏈坊鍔犻噸绮夋爣绛撅紝鍒欒拷鍔?
            if (!item.querySelector('.heavy-fan-tag')) {

                const createTag = () => {
                    const tag = document.createElement('span'); // 鏀圭敤 span 闃叉鍧楃骇鍏冪礌鎶樿
                    tag.className = 'heavy-fan-tag';
                    tag.textContent = '閲嶇矇';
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

                // 鍚戜笂閬嶅巻DOM锛屽鎵捐礋璐ｅ瀭鐩存帓鍒?涓婁笅涓よ)鐨勫鍣?
                while (current && current !== item) {
                    const parent = current.parentElement;
                    if (parent && window.getComputedStyle(parent).flexDirection === 'column') {
                        // current 鏄涓€琛?Top Row)锛屽畠鐨勪笅涓€涓厔寮熻妭鐐瑰氨鏄浜岃(Bottom Row)
                        if (current.nextElementSibling) {
                            targetContainer = current.nextElementSibling;
                        }
                        break;
                    }
                    current = parent;
                }

                if (targetContainer) {
                    // 鎴戜滑瑕佹妸鏍囩鎻掑湪璇ヨ瀹瑰櫒鐨勬渶鍚庯紝骞剁‘淇濆畠鍙﹁捣涓€琛?
                    // 1. 纭繚鐖跺鍣ㄦ槸鍨傜洿甯冨眬锛屾垨鑰呰鏍囩鑷崰涓€琛?
                    const tag = createTag();
                    tag.style.marginTop = '4px'; // 涓庝笂鏂规秷鎭枃鏈鍔犱竴鐐归棿璺?
                    tag.style.display = 'flex';  // 纭繚瀹冩槸鍧楃骇/寮规€у竷灞€浠ュ崰浣?
                    tag.style.width = 'fit-content';

                    // 绉婚櫎涔嬪墠鍙兘瀛樺湪鐨?margin-right
                    tag.style.marginRight = '0';

                    targetContainer.appendChild(tag);
                } else {
                    // Fallback锛氬鏋滄病鏈夋壘鍒?bottom row锛屽氨鎸夊師鏍峰姞鍦?titleSpan 鍚庨潰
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
            // 濡傛灉涓嶅啀鏄噸绮夛紝鍒欑Щ闄ゅ彲鑳藉凡瀛樺湪鐨勬爣绛?
            const existingTag = item.querySelector('.heavy-fan-tag');
            if (existingTag) {
                existingTag.remove();
            }
        }
    });
}

// ==================== UI 鍚屾锛氭洿鏂拌仈绯讳汉鏄电О ====================
// 灏嗘墍鏈夌殑鏄电О淇濆瓨鍒?localStorage 闃叉鍒锋柊椤甸潰鍚庝涪澶?
const applyNicknameToDOM = (phone, nickname, sex, occupation, tags) => {
    if (!phone || !nickname) return;

    // 鎻愬彇绾暟瀛楃敤浜庡姣?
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

        // 淇濆瓨鍘熷鐨?title 浠ヤ究 getCurrentChatId 鎸佷箙鍖栬拷韪師濮嬪彿鐮?
        if (!el.hasAttribute('data-original-title')) {
            el.setAttribute('data-original-title', elTitle || elText || '');
        }

        const originalTitle = el.getAttribute('data-original-title') || '';
        if (!originalTitle) return;

        // 鏋勫缓闄勫姞鐨勬爣绛炬枃鏈?
        let extraInfo = '';
        if (isHeader) {
            const parts = [];
            if (sex && sex !== '鏈煡' && sex !== 'null' && sex !== 'undefined') parts.push(`[${sex}]`);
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

        // 妫€鏌ュ師鏈湁 title 灞炴€х殑鎯呭喌
        if (el.hasAttribute('title') && String(originalTitle).replace(/\D/g, '') === pureTargetPhone) {
            const originalPhone = getOriginalPhoneFormatted(originalTitle);
            const newText = isHeader ? `${nickname} ${originalPhone}${extraInfo}` : nickname;
            if (elText !== newText || el.getAttribute('title') !== newText) {
                el.innerText = newText;
                el.setAttribute('title', newText);
            }
            return;
        }

        // 妫€鏌ユ湰韬彧鍖呭惈鏂囨湰鐨勬儏鍐?(娌℃湁瀛愯妭鐐圭殑鎯呭喌)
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

    // 灏濊瘯鎼滅储闈㈡澘鍜岄《閮?Header 鍙兘瀛樺湪鐨勬爣绛?
    document.querySelectorAll('span, div[role="button"] div, h2').forEach(el => {
        checkAndReplace(el);
    });

    // 杩樺彲鑳芥槸鐗瑰畾 testid 鐨勬枃鏈?
    document.querySelectorAll('[data-testid="cell-frame-title"] span, span[dir="auto"]').forEach(el => {
        checkAndReplace(el);
    });
};

// 鍚庡彴瀹氭椂鍣ㄦ壂鎻忔仮澶嶈鍒锋柊鐨?DOM
// 銆愭€ц兘浼樺寲銆戞坊鍔犲苟鍙戦攣闃叉閲嶅彔鎵ц锛涢鐜?3000ms 鈫?5000ms
let _nicknameRestoreRunning = false;





/**
 * 鐩戝惉鏉ヨ嚜鎶藉眽鐨勬秷鎭?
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

    if (shouldYieldToNativeWhatsAppUi()) {
        cleanupMonitorFooterEnhancements();
        return;
    }
    // 寮哄埗閲嶇粯宸ュ叿鏍忎互鍙嶆槧寮€鍏崇姸鎬?    injectAiToolbar();
});

// 璁剧疆鎸夐挳鍔熻兘
(function () {
    var button = document.createElement('button');
    button.id = 'settings-button';
    button.innerHTML = '鈿欙笍';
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

    button.addEventListener('click', function () {
        var element = document.querySelector('div#main');
        for (let key in element) {
            if (key.startsWith('__reactProps$')) {
                var reactProps = element[key];
                if (reactProps.children.key) {
                    let userNum = reactProps.children.key;
                    window.electronAPI.showUserPortraitPanel({ platform: 'WhatsApp', phone_number: userNum });
                    console.log('鐢ㄦ埛鐢诲儚:', userNum);
                }
                break;
            }
        }
    });

    document.body.appendChild(button);
})();

document.addEventListener("visibilitychange", checkPageVisibility);
checkPageVisibility();

console.log('WhatsApp翻译插件已加载完成');

console.log('语音翻译功能已加载');

console.log('语音翻译与新联系人监听功能已加载');
// initGlobalDomObserver();

// ==================== 閲嶇矇鏍囩鎷夊彇涓庢覆鏌?====================
window._heavyFansSet = new Set();
window._contactNameToPhoneMap = window._contactNameToPhoneMap || new Map();
window._contactNameToChatIdMap = window._contactNameToChatIdMap || new Map();
setInterval(async () => {
    if (_nicknameRestoreRunning) return; // 闃叉 async 閲嶅彔鎵ц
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

        console.log(`馃攧 [Chat365] 鏀跺埌鏄电О鏇存柊璇锋眰: ${phone} -> ${nickname}`);

        savePersonaNickname(phone, nickname, sex, occupation, tag);
        applyNicknameToDOM(phone, nickname, sex, occupation, tag);
    });

    // 鐩戝惉鍏ㄥ眬閰嶇疆鏇存柊閫氱煡 (鐢变富杩涚▼鍦ㄤ繚瀛橀厤缃悗瑙﹀彂)
    window.electronAPI.ipcRenderer.on('translate-config-updated', (event, data) => {
        console.log('馃敂 [Chat365] 鏀跺埌鍏ㄥ眬閰嶇疆鏇存柊閫氱煡:', data);
        syncGlobalConfig();
    });
}





console.log('馃攳 [Chat365] 鍑嗗鎵ц鑴氭湰鏈熬鍒濆鍖?..');
monitorMainNode()
initTenantConfig()
console.log('馃攳 [Chat365] 鍑嗗鎵ц syncGlobalConfig()...');
syncGlobalConfig() // 绔嬪嵆鎵ц涓€娆★紝纭繚寮€鍏崇姸鎬佸拰 AI 閰嶇疆宸插悓姝?
console.log('[Chat365] 脚本末尾初始化执行完毕');

// --- Global Exports ---
if (typeof updatePreviewUI !== 'undefined') window.updatePreviewUI = updatePreviewUI;
if (typeof _isSendingProgrammatically !== 'undefined') window._isSendingProgrammatically = _isSendingProgrammatically;
if (typeof sendMsg !== 'undefined') window.sendMsg = sendMsg;
if (typeof _isConfirmingPreview !== 'undefined') window._isConfirmingPreview = _isConfirmingPreview;
if (typeof confirmPreviewAndSend !== 'undefined') window.confirmPreviewAndSend = confirmPreviewAndSend;
if (typeof startMonitor !== 'undefined') window.startMonitor = startMonitor;
if (typeof handleInput !== 'undefined') window.handleInput = handleInput;
if (typeof checkAndResetReusedNode !== 'undefined') window.checkAndResetReusedNode = checkAndResetReusedNode;
if (typeof renderAdditionalTextBelow !== 'undefined') window.renderAdditionalTextBelow = renderAdditionalTextBelow;
if (typeof handleKeyDown !== 'undefined') window.handleKeyDown = handleKeyDown;
if (typeof getInputContent !== 'undefined') window.getInputContent = getInputContent;
if (typeof checkSensitiveContent !== 'undefined') window.checkSensitiveContent = checkSensitiveContent;
if (typeof executeTranslationFlow !== 'undefined') window.executeTranslationFlow = executeTranslationFlow;
if (typeof addOriginalTextToSentMessage !== 'undefined') window.addOriginalTextToSentMessage = addOriginalTextToSentMessage;
if (typeof translateAndDisplayBelowSentMessage !== 'undefined') window.translateAndDisplayBelowSentMessage = translateAndDisplayBelowSentMessage;
if (typeof getChatHistory !== 'undefined') window.getChatHistory = getChatHistory;
if (typeof _scrollAggressiveTimer !== 'undefined') window._scrollAggressiveTimer = _scrollAggressiveTimer;
if (typeof scrollChatToBottomAggressive !== 'undefined') window.scrollChatToBottomAggressive = scrollChatToBottomAggressive;
if (typeof scheduleScrollChatToBottomAggressive !== 'undefined') window.scheduleScrollChatToBottomAggressive = scheduleScrollChatToBottomAggressive;
if (typeof isChatViewportNearBottom !== 'undefined') window.isChatViewportNearBottom = isChatViewportNearBottom;
if (typeof monitorMainNode !== 'undefined') window.monitorMainNode = monitorMainNode;
if (typeof addTranslateButtonWithSelect !== 'undefined') window.addTranslateButtonWithSelect = addTranslateButtonWithSelect;
if (typeof isGlobalObserverEnabled !== 'undefined') window.isGlobalObserverEnabled = isGlobalObserverEnabled;
if (typeof checkPageVisibility !== 'undefined') window.checkPageVisibility = checkPageVisibility;
if (typeof restoreSentMessageHistory !== 'undefined') window.restoreSentMessageHistory = restoreSentMessageHistory;
if (typeof restoreSentMessageTranslations !== 'undefined') window.restoreSentMessageTranslations = restoreSentMessageTranslations;
if (typeof monitorNewContactPanel !== 'undefined') window.monitorNewContactPanel = monitorNewContactPanel;
if (typeof monitorMyProfile !== 'undefined') window.monitorMyProfile = monitorMyProfile;
if (typeof extractNewContactInfo !== 'undefined') window.extractNewContactInfo = extractNewContactInfo;
if (typeof _contactsFetched !== 'undefined') window._contactsFetched = _contactsFetched;
if (typeof _isSyncingFans !== 'undefined') window._isSyncingFans = _isSyncingFans;
if (typeof initPageAttributeObserver !== 'undefined') window.initPageAttributeObserver = initPageAttributeObserver;
if (typeof initTitleObserver !== 'undefined') window.initTitleObserver = initTitleObserver;
if (typeof initGlobalDomObserver !== 'undefined') window.initGlobalDomObserver = initGlobalDomObserver;
if (typeof initFansSyncTimer !== 'undefined') window.initFansSyncTimer = initFansSyncTimer;
if (typeof fetchWhatsAppContacts !== 'undefined') window.fetchWhatsAppContacts = fetchWhatsAppContacts;
if (typeof fetchHeavyFansData !== 'undefined') window.fetchHeavyFansData = fetchHeavyFansData;
if (typeof getNameToPhone !== 'undefined') window.getNameToPhone = getNameToPhone;
if (typeof getNameToChatId !== 'undefined') window.getNameToChatId = getNameToChatId;
if (typeof renderHeavyFansTags !== 'undefined') window.renderHeavyFansTags = renderHeavyFansTags;
if (typeof applyNicknameToDOM !== 'undefined') window.applyNicknameToDOM = applyNicknameToDOM;
if (typeof _nicknameRestoreRunning !== 'undefined') window._nicknameRestoreRunning = _nicknameRestoreRunning;

void 0;
