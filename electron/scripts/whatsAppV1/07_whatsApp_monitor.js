

// ==========================================================

// 更新预览UI
function updatePreviewUI(text, isLoading = false) {
    const shouldKeepBottomPinned =
        typeof window.isChatViewportNearBottom === 'function' &&
        window.isChatViewportNearBottom(180);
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
            `<div id="previewTextContainer" style="color: #3b3c3e; line-height: 1.4; font-weight: 450; cursor: pointer; min-height: 20px; margin-left:120px" title="双击进行修改">${text}</div>`;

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
                textContainer.style.border = '1px solid #2ed36a'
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
                        e.stopPropagation();
                        e.stopImmediatePropagation();
                        currentPreviewText = textContainer.innerText;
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

    // 智能双向高度微调：面板显示或隐藏时立即微调并排工具栏位置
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

// 标志位：当程序内部调用 sendMsg() 时，跳过发送按钮的翻译拦截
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
                console.log(`📜 [Scroll] 触发补偿滚动: ${reason} (+${delay}ms)`);
                scrollChatToBottomAggressive();
            } catch (error) {
                console.error('❌ [Scroll] 补偿滚动失败:', error);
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
            console.log(`发送按钮目前尚不存在，延迟 100ms 重试 (${retryCount + 1}/10)...`);
            setTimeout(() => sendMsg(retryCount + 1), 100);
        } else {
            console.log('❌ 发送按钮最终未找到！放弃点击发送。');
        }
    }
}

// 标志位：防止重复触发预览确认
window._isConfirmingPreview = window._isConfirmingPreview || false;

function hasActiveTranslationPreview() {
    return !!(previewNode && previewNode.style.display === 'flex' && currentPreviewText && currentPreviewText.trim());
}

// 确认并发送预览的最终内容
async function confirmPreviewAndSend() {
    if (_isConfirmingPreview || !currentPreviewText || !currentPreviewText.trim()) {
        console.log('🚫 [Confirm] 确认跳过:', {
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

    // --- 新增：中文消息拦截逻辑 ---
    if (original && shouldBlockChinese(original)) {
        console.warn('🚫 [Confirm] 原消息包含中文，拦截发送');
        window.electronAPI.showNotification({
            message: '开启了禁用中文消息，无法发送',
            type: 'is-danger'
        });
        _isConfirmingPreview = false;
        return;

    }

    // 预览模式目的就是发外文，译文含中文时无条件拦截
    if (containsChinese(finalTranslated)) {
        console.warn('🚫 [Confirm] 译文包含中文，拦截发送');
        window.electronAPI.showNotification({
            message: '译文包含中文，已拦截发送',
            type: 'is-danger'
        });
        _isConfirmingPreview = false;
        return;
    }

    console.log('🚀 [Confirm] 开始发送最终内容:', finalTranslated.substring(0, 30));

    try {
        // 1. 立即清除预览 UI
        updatePreviewUI(null);
        if ((globalConfig?.sendAutoTranslate && globalConfig?.translatePreview) || (globalAiTranslateConfig?.aiTranslationToggle == 'ai' && globalAiTranslateConfig?.aiTranslationPreview)) {
            const editableDiv = document.querySelector('footer div[aria-owns="emoji-suggestion"][contenteditable="true"]');
            if (editableDiv) {
                // 彻底无感隐藏：避免全选、删除和插入时文字闪烁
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
                    if (original) {
                        setTimeout(() => {
                            addOriginalTextToSentMessage(original, finalTranslated);
                        }, 150);
                    }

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
                if (original) {
                    setTimeout(() => {
                        addOriginalTextToSentMessage(original, finalTranslated);
                    }, 200);
                }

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
        console.log('✅ 找到输入框，检查状态恢复');

        // 关键增强：如果是会话切换触发的重新监控，检测是否有之前产生的未发送预览需要恢复
        if (lastPreviewedTranslation && lastPreviewedSource) {
            const currentContent = getInputContent();
            if (currentContent && currentContent.trim() === lastPreviewedSource.trim()) {
                // 如果预览已经存在且显示正确，则不再重复调用，防止闪烁或覆盖用户修改的内容
                if (previewNode && previewNode.style.display === 'flex' && currentPreviewText && currentPreviewText.trim()) {
                    return;
                }
                console.log('🔄 检测到内容匹配，尝试恢复翻译预览');
                // 使用异步微任务调用，确保不会与当前执行流程冲突
                setTimeout(() => updatePreviewUI(lastPreviewedTranslation), 100);
            }
        }
    }
}

// ================= 全局事件代理 =================
/**
 * 核心：使用全局捕获阶段代理事件，彻底免疫 WhatsApp (React) 对 footer 或输入框的重建。
 * 无论输入框何时被销毁重铸，监听永远生效。
 */
function setupGlobalInputDelegation() {
    if (window._chat365_globalDelegationSetup) return;
    window._chat365_globalDelegationSetup = true;

    // 1. 代理 keydown
    document.addEventListener('keydown', (e) => {
        const target = e.target;
        const targetEl = target?.nodeType === Node.ELEMENT_NODE ? target : target?.parentElement;
        const isFooterEditableTarget = !!targetEl?.closest?.('footer div[contenteditable="true"]');
        if (!isFooterEditableTarget) return;
        if (typeof handleKeyDown === 'function') handleKeyDown(e);
    }, true);

    // 2. 代理 input
    document.addEventListener('input', (e) => {
        const target = e.target;
        if (target && target.matches && (target.matches('footer div[contenteditable="true"]') || target.closest('footer div[contenteditable="true"]'))) {
            if (typeof handleInput === 'function') handleInput(e);
        }
    }, true);

    // 3. 代理发送按钮点击
    document.addEventListener('click', (async (e) => {
        const target = e.target;
        if (!target || !target.closest) return;

        // 必须在 footer 内
        const footer = target.closest('footer');
        if (!footer) return;

        // 检查点击目标是否是发送按钮或其子元素
        const sendIcon = target.closest('span[data-icon="wds-ic-send-filled"]') ||
            (target.nodeType === Node.ELEMENT_NODE && target.querySelector('[data-icon="wds-ic-send-filled"]'));
        if (!sendIcon) return; // 不是发送按钮，放行

        // 如果是程序内部调用 sendMsg()，直接放行，不拦截
        if (_isSendingProgrammatically) return;

        const inputText = getInputContent();
        if (!inputText || !inputText.trim()) return; // 空内容，放行

        // 核心修复：立即同步拦截，防止异步导致发送中文
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        // --- 1. 发送防抖与防重复提交锁 (Anti-Shake & Submit Lock) ---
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
        }, 15000); // 15秒兜底解锁

        const releaseLock = () => {
            window._chat365_state.isSending = false;
            clearTimeout(unlockTimeout);
        };

        // --- 2. 异步处理流程 ---
        try {
            // 中文消息拦截 (shouldBlockChinese 内部已处理 isAuto 逻辑)
            if (shouldBlockChinese(inputText)) return releaseLock();

            // 敏感词检测
            const sensitiveCheck = await checkSensitiveContent(inputText);
            if (sensitiveCheck.isSensitive) {
                console.warn('🚫 检测到敏感内容，阻止发送');
                window.electronAPI.showNotification({ message: `⚠️ ${sensitiveCheck.reason}`, type: 'is-danger' });
                showSensitiveWarning(sensitiveCheck.reason);
                return releaseLock();
            }

            // 场景分发
            const fyType = typeof window.getFyType === 'function' ? window.getFyType() : 1;

            if (fyType === 9) { // 不翻译
                console.log('🖱️ 点击发送按钮 - 直接发送');
                sendMsg();
            } else if (fyType === 6) { // AI 润色
                if (inputText !== lastPolishedText) {
                    console.log('✨ AI 润色模式拦截 - 唤起 PDR 面板');
                    showPdrPanel(inputText);
                } else {
                    sendMsg();
                }
            } else if (fyType === 1 || fyType === 5) { // 直发
                console.log('🖱️ 点击发送按钮 - 自动翻译(直发)');
                if (hasActiveTranslationPreview()) {
                    await confirmPreviewAndSend();
                } else if (lastPreviewedSource && lastPreviewedSource.trim() === inputText.trim() && shouldBlockChinese(lastGeneratedTranslationText, true)) {
                    window.electronAPI.showNotification({ message: '译文包含中文，已拦截发送', type: 'is-danger' });
                } else {
                    await executeTranslationFlow(inputText);
                }
            } else if (fyType === 2) { // 预览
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
    }), true); // 捕获阶段

    console.log('✅ 全局事件代理 (Input/Keydown/Click) 已启动');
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
            } catch (e) { }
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
    } catch (e) { }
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
                console.log('获取全局翻译设置', globalConfig, globalAiConfig, globalAiTranslateConfig);

                // 判断模式
                const fyType = typeof window.getFyType === 'function' ? window.getFyType() : 1;

                if (fyType === 9) { // 不翻译
                    console.log('➡️ 直接发送');
                    sendMsg();
                } else if (fyType === 6) { // AI 润色
                    if (inputText !== lastPolishedText) {
                        console.log('✨ AI 模式触发');
                        showPdrPanel(inputText);
                    } else {
                        sendMsg();
                    }
                } else if (fyType === 1 || fyType === 5) { // 直发
                    console.log('🔄 自动翻译(直发)模式');
                    if (hasActiveTranslationPreview()) {
                        await confirmPreviewAndSend();
                    } else if (lastPreviewedSource && lastPreviewedSource.trim() === inputText.trim() && shouldBlockChinese(lastGeneratedTranslationText, true)) {
                        // 上次翻译已含中文被拦截，不重复调接口
                        window.electronAPI.showNotification({ message: '译文包含中文，已拦截发送', type: 'is-danger' });
                    } else {
                        await executeTranslationFlow(inputText);
                    }
                } else if (fyType === 2) { // 预览
                    console.log('🔄 自动翻译(预览)模式');
                    if (hasActiveTranslationPreview()) {
                        await confirmPreviewAndSend();
                    } else if (lastPreviewedSource && lastPreviewedSource.trim() === inputText.trim() && shouldBlockChinese(lastGeneratedTranslationText, true)) {
                        // 上次翻译已含中文被拦截，不重复调接口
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
        const tenantConfig = await initTenantConfig()
        // 使用 electronAPI 调用后端接口
        const result = await window.electronAPI.checkSensitiveContent({ content: text, tenantConfig: tenantConfig });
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
        const _isPreviewEnabled = !!(globalConfig?.translatePreview || globalAiTranslateConfig?.aiTranslationPreview);
        if (_isPreviewEnabled) {
            updatePreviewUI('', true);
        }

        // 显示显示加载状态 (输入框级别的 loading)
        const loadingNode = generateLoadingNode();
        loadingNode.id = 'editDivLoadingNode';
        operationNode('add', loadingNode, document.querySelector('footer div[contenteditable="true"]')?.parentNode?.parentNode);

        const fyType = typeof window.getFyType === 'function' ? window.getFyType() : 1;

        let result;
        if (fyType === 5) {
            console.log('📝 调用 AI 翻译API (agentChatTranslate)...');
            // 1. 获取 AI 翻译配置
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
                        console.log('📝 [AI 翻译] 命中独立翻译配置');
                    }
                } catch (e) {
                    console.error('📝 [AI 翻译] 获取独立配置失败:', e);
                }
            }

            if (!configResData) {
                configResData = await window.electronAPI.ipcRenderer.invoke('controller.translateConfigCtr.getTranslateCfgByPlatform_onFile', {
                    platform: 'whatsapp'
                });
                console.log('📝 [AI 翻译] 使用全局翻译配置');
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

            // 2. 获取历史记录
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

            // 3. 构造与前端 handleAiTranslation 一致的参数
            const params = {
                content: inputText,
                targetLanguage: autoOptions.targetLang || 'en',
                validationLevel: 'full', // 统一配置中不再有此字段，保留默认全量校验
                englishDialect: aiConfig.englishDialect || 'british',
                modelName: aiConfig.model || 'Gemini',
                history: history
            };

            console.log('📝 AI 翻译请求参数:', params);

            // 4. 调用主进程接口
            const translateRes = await window.electronAPI.ipcRenderer.invoke('agent-chat-translate', params);
            if (translateRes && translateRes.success) {
                // 提取返回的 translatedContent，使其与普通翻译返回的结构 (result.data = string) 保持一致
                result = { success: true, data: translateRes.data?.translatedContent || translateRes.data };
            } else {
                result = { success: false, msg: translateRes?.msg || 'AI 翻译失败' };
            }
        } else {
            // 调用普通翻译 API
            console.log('📝 调用普通翻译API...');
            console.log('📝语言来源', globalConfig);
            result = await translateTextAPI(inputText, globalConfig?.sendAutoSourceLang, globalConfig?.sendAutoTargetLang);
        }

        console.log('✅ 翻译结果:', result);

        let finalInput = inputText;

        if (result && result.success) {
            finalInput = result.data;
            lastGeneratedTranslationText = finalInput;

            // --- 翻译结果中文拦截逻辑 ---
            if (shouldBlockChinese(finalInput, true)) {
                console.warn('🚫 [Execute] 译文包含中文');
                if (!_isPreviewEnabled) {
                    // 直发模式：直接拦截，提示用户
                    operationNode('remove', document.getElementById('editDivLoadingNode'));
                    window.electronAPI.showNotification({
                        message: '译文包含中文，已拦截发送',
                        type: 'is-danger'
                    });
                    return;
                }
                // 预览模式：不提前返回，继续走到 updatePreviewUI 显示预览
                // 让 confirmPreviewAndSend 在用户回车时统一拦截并弹通知
            }

            await saveTranslationCache(inputText, finalInput, globalConfig?.sendAutoSourceLang, globalConfig?.sendAutoTargetLang);
        } else {
            console.warn('⚠️ 翻译失败:', result?.msg);
            window.electronAPI.showNotification({
                message: `翻译失败: ${result?.msg || '服务异常'}，将无法发送译文`,
                type: 'is-danger'
            });
            // 如果开启了预览且失败，关闭预览显示
            if (_isPreviewEnabled) {
                updatePreviewUI(null);
            }
            operationNode('remove', document.getElementById('editDivLoadingNode'));
            return
        }

        // 移除加载状态
        operationNode('remove', loadingNode);

        // --- 核心翻译预览逻辑（同时兼容普通翻译和 AI 翻译的预览开关）---
        if (_isPreviewEnabled && result && result.success) {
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
            setTimeout(() => {
                document.execCommand('selectAll', false, null);
                setTimeout(() => {
                    document.execCommand('delete', false, null);
                    setTimeout(() => {
                        document.execCommand('insertText', false, finalInput);
                        console.log('⌨️ [Execute] 无感注入最终译文');
                    }, 50)
                }, 100)
            }, 150)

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
            }, 500);
            return;
        }

        console.log('⌨️ 使用原生键盘模拟输入并发送...');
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
            const currentFrom = globalConfig?.receiveSourceLang || 'en';
            const currentTo = globalConfig?.receiveTargetLang || 'zh';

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
        const fromLang = globalConfig?.receiveSourceLang || 'en';
        const toLang = globalConfig?.receiveTargetLang || 'zh';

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
        console.error('❌ 获取聊天历史失败:', e);
        return [];
    }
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
                        // startMonitor 已迁移至 setupInputObserver 事件驱动，移除轮询
                    }, 2000); // 【性能优化】500ms → 2000ms，大幅减少 CPU 占用
                    setupAiToolbarObserver(); // 【性能优化】5s轮询 → MutationObserver 事件驱动，零空转 CPU 占用
                    setupInputObserver();     // 【性能优化】2s轮询 startMonitor → MutationObserver 精准感知输入框挂载
                    setupGlobalInputDelegation(); // 启动全局事件代理 (键盘/点击)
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

                        // 刷新 AI 边栏及翻译按钮组配置
                        if (typeof injectAiToolbar === 'function') {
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

    /**
     * 【替代 setSafeInterval】事件驱动注入 AI 工具栏：
     * 监听 #main 容器，一旦 footer 节点被 React 重建（切换会话/首次加载），立即触发注入。
     * 相比 5s 轮询，完全无空转 CPU 占用，响应也更即时（毫秒级）。
     */
    function setupAiToolbarObserver() {
        // 防重：只允许挂载一个 Observer 实例
        if (window._chat365_aiToolbarObserver) return;

        const triggerInject = () => {
            if (typeof injectAiToolbar === 'function') {
                injectAiToolbar();
            }
        };

        const main = document.getElementById('main');
        if (!main) {
            // #main 还未渲染（极端冷启动场景），用一次性 Observer 等它出现后再重试
            const waitForMain = new MutationObserver((_, obs) => {
                if (document.getElementById('main')) {
                    obs.disconnect();
                    setupAiToolbarObserver();
                }
            });
            waitForMain.observe(document.body, { childList: true, subtree: true });
            return;
        }

        // 首次立即执行一次（页面已存在 footer 的场景）
        triggerInject();

        // 核心：监听 #main 子树，捕捉 footer 被 React 新增的瞬间
        window._chat365_aiToolbarObserver = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                if (mutation.type !== 'childList' || mutation.addedNodes.length === 0) continue;

                // 判断新增节点中是否包含 footer，或新增的子树里有 footer
                let footerFound = false;
                for (const node of mutation.addedNodes) {
                    if (node.nodeType !== Node.ELEMENT_NODE) continue;
                    if (node.tagName === 'FOOTER' || node.querySelector?.('footer')) {
                        footerFound = true;
                        break;
                    }
                }

                if (footerFound) {
                    // 工具栏尚未注入才触发，避免无意义重绘
                    if (!document.getElementById('chat365-toolbars-wrapper')) {
                        console.log('🔧 [AI] footer 节点已重建，触发工具栏注入');
                        triggerInject();
                    }
                    break;
                }
            }
        });

        // subtree:false + childList:true 只监听 #main 一级子节点，性能极佳
        window._chat365_aiToolbarObserver.observe(main, { childList: true, subtree: false });
        console.log('👀 [AI] AI 工具栏 MutationObserver 已启动（监听 #main 直接子节点）');
    }

    /**
     * 【替代 mainLoop 中的 startMonitor 轮询】事件驱动绑定输入框监听器：
     * 监听 #main 子树，一旦 WhatsApp 输入框（editableDiv）被 React 挂载，立即调用 startMonitor()。
     * 相比 2s 轮询，零空转，且响应更即时（毫秒级）。
     */
    function setupInputObserver() {
        // 防重：只允许挂载一个实例
        if (window._chat365_inputObserver) return;

        // 50ms 防抖：将同一帧内的多次 DOM 变更合并为一次 startMonitor 调用
        let _debounceTimer = null;
        const triggerMonitor = () => {
            clearTimeout(_debounceTimer);
            _debounceTimer = setTimeout(() => {
                if (typeof startMonitor === 'function') startMonitor();
            }, 50);
        };

        const main = document.getElementById('main');
        if (!main) {
            // #main 尚未渲染，等待后重试
            const waitForMain = new MutationObserver((_, obs) => {
                if (document.getElementById('main')) {
                    obs.disconnect();
                    setupInputObserver();
                }
            });
            waitForMain.observe(document.body, { childList: true, subtree: true });
            return;
        }

        // 首次立即绑定（输入框可能已存在）
        triggerMonitor();

        // 核心：监听 #main 整棵子树，捕捉 editableDiv 被 React 挂载的瞬间
        window._chat365_inputObserver = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                if (mutation.type !== 'childList' || mutation.addedNodes.length === 0) continue;
                for (const node of mutation.addedNodes) {
                    if (node.nodeType !== Node.ELEMENT_NODE) continue;
                    // 新增节点本身就是输入框，或其子树内包含输入框
                    const isInputBox =
                        node.matches?.('div[aria-owns="emoji-suggestion"][contenteditable="true"]') ||
                        node.querySelector?.('div[aria-owns="emoji-suggestion"][contenteditable="true"]');
                    if (isInputBox) {
                        console.log('🎯 [Monitor] 检测到输入框节点出现，触发 startMonitor()');
                        triggerMonitor();
                        break;
                    }
                }
            }
        });

        // subtree:true 确保能捕获深层嵌套的 editableDiv 挂载事件
        window._chat365_inputObserver.observe(main, { childList: true, subtree: true });
        console.log('👀 [Monitor] 输入框 MutationObserver 已启动（监听 #main 子树）');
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

            const fromLang = globalConfig?.receiveSourceLang || getTargetLanguage(); // 对方语言 (通常是英文)
            const toLang = globalConfig?.receiveTargetLang || getLocalLanguage();    // 母语 (通常是中文)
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
        console.log('侧边栏拉伸功能');

        const side = document.querySelector('#side') || document.querySelector('[data-testid="side-panel"]');
        if (!side) return;

        // 取包含 header + #side 的公共父容器
        const wrapper = side.parentElement;
        if (!wrapper) return;

        // 给 wrapper 加上自定义类名，以便应用我们的 CSS 样式
        wrapper.classList.add('custom-whatsapp-sidebar');

        // 1. 注入/更新自定义 CSS 样式（使用 CSS 变量控制宽度，完美同步抽屉及消除多余直线）
        let styleEl = document.getElementById('custom-whatsapp-sidebar-style');
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.id = 'custom-whatsapp-sidebar-style';
            styleEl.innerHTML = `
                :root {
                    --whatsapp-sidebar-width: 450px;
                }
                /* 侧边栏 wrapper */
                .custom-whatsapp-sidebar {
                    width: var(--whatsapp-sidebar-width) !important;
                    max-width: var(--whatsapp-sidebar-width) !important;
                    flex: none !important;
                    min-width: 0 !important;
                    border-right: 1px solid rgba(134,150,160,0.15) !important;
                    position: relative !important;
                }
                /* 动态渲染的左侧抽屉（Drawer）及其祖先包装容器 */
                .two div:has([data-testid="drawer-left"]),
                [data-testid="drawer-left"] {
                    width: var(--whatsapp-sidebar-width) !important;
                    max-width: var(--whatsapp-sidebar-width) !important;
                }
                /* 清除可能限制宽度的 _aigw 容器 max-width */
                ._aigw, [class*="_aigw"] {
                    max-width: none !important;
                }
            `;
            document.head.appendChild(styleEl);
        }

        // 2. 持久化应用宽度：从 localStorage 读取并设置到 CSS 变量中
        const savedWidth = localStorage.getItem('whatsapp_side_width');
        const widthToApply = savedWidth || '450px';
        document.documentElement.style.setProperty('--whatsapp-sidebar-width', widthToApply);

        // 强制所有子元素充满父容器
        const children = wrapper.children;
        for (let child of children) {
            child.style.setProperty('width', '100%', 'important');
            child.style.setProperty('border-right', 'none', 'important');
        }
        side.style.setProperty('width', '100%', 'important');
        side.style.setProperty('border-right', 'none', 'important');

        const iconId = 'side-resize-trigger-btn';
        if (document.getElementById(iconId)) return; // 已存在

        // 3. 寻找头部和三点菜单按钮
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

        // 4. 注入图标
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

        // 5. 全局拖动逻辑 (只绑定一次)
        if (!window._resizeEventsBound) {
            window._resizeEventsBound = true;

            document.addEventListener('mousemove', (e) => {
                if (!window._isResizing) return;
                const width = window._resizeStartWidth + (e.clientX - window._resizeStartX);
                if (width < 200 || width > 900) return;

                // 直接更新 CSS 变量即可，所有相关样式自动同步
                document.documentElement.style.setProperty('--whatsapp-sidebar-width', width + 'px');
            });

            document.addEventListener('mouseup', () => {
                if (window._isResizing) {
                    window._isResizing = false;
                    document.body.style.cursor = '';
                    document.body.style.userSelect = '';
                    const b = document.getElementById(iconId);
                    if (b) b.style.background = 'transparent';
                    // 保存当前的宽度
                    const currentWidth = document.documentElement.style.getPropertyValue('--whatsapp-sidebar-width');
                    if (currentWidth) {
                        localStorage.setItem('whatsapp_side_width', currentWidth);
                    }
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

    button.addEventListener('click', function () {
        window.electronAPI.showNotification({
            message: `当前图片翻译设置: ${fromSelect.options[fromSelect.selectedIndex].text} → ${targetSelect.options[targetSelect.selectedIndex].text}`,
            type: 'is-info'
        });
    });

    targetNode.appendChild(button);
}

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

            const fromLang_Not = globalConfig?.receiveSourceLang || 'en'; //自动翻译关闭来源语音不显示 取接收消息的来源语言 receiveSourceLang,自动翻译关闭来源语音显示 sendAutoNotSourceLang
            const toLang_Not = globalConfig?.receiveTargetLang || 'zh';  //自动翻译关闭目标语音不显示 取接收消息的目标语言  receiveTargetLang, 自动翻译关闭目标语音显示 sendAutoNotTargetLang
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
                console.log('当前是译文，取回原文显示在下方 globalConfig', globalConfig);

                try {
                    const res = await translateTextAPI(msgText, globalConfig?.receiveSourceLang, globalConfig?.receiveTargetLang);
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
                    const currentFrom = globalConfig?.receiveSourceLang;
                    const currentTo = globalConfig?.receiveTargetLang || 'zh';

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
                const fromLang = globalConfig?.receiveSourceLang || 'en';
                const toLang = globalConfig?.receiveTargetLang || 'en';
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

// ==================== WhatsApp IndexedDB 联系人读取 ====================

let _contactsFetched = false; // 防止初始重复读取
let _isSyncingFans = false;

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
                const name = c.name || c.pushname || c.verifiedName || 'WhatsApp用户';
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
            console.log('WHATSPP', walId);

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
                console.log(' myPhone', myPhone,);
                const phoneFormat = myPhone.replace(/^\+/, "");
                const baseId = walId.replace(/:.*/, "").replace(/@.*/, "");
                console.log('phoneFormat', phoneFormat, fans.find(item => item.fansPhone === phoneFormat));

                appName = fans.find(item => item.fansPhone === phoneFormat)?.fansName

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
            console.log('🚀 [Contacts] 发起批量同步请求:', payload, payload.appPhone, '粉丝数:', fans.length);

            // 注意：这里建议在 main 进程增加 controller.fansStore.batchAddFans 路由
            const result = await window.electronAPI.syncWhatsAppContacts({
                ...payload,
                isBatchAdd: true // 标记使用 batchAddFans 逻辑
            });

            if (result && (result.status || result.code == 200)) {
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

async function fetchHeavyFansData() {
    try {
        const myPhone = getMyPhone();
        if (!myPhone) return;

        const res = await window.electronAPI.getHeavyFans({
            // appPhone: myPhone.replace(/[^\d]/g, ''),
            appPhone: '',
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
        let phoneMatch = getNameToPhone(title) || title.replace(/[^\d]/g, '');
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

// 后台定时器扫描恢复被刷新的 DOM
// 【性能优化】添加并发锁防止重叠执行；频率 3000ms → 5000ms
let _nicknameRestoreRunning = false;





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

// 设置按钮功能
(function () {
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

    button.addEventListener('click', function () {
        var element = document.querySelector('div#main');
        for (let key in element) {
            if (key.startsWith('__reactProps$')) {
                var reactProps = element[key];
                if (reactProps.children.key) {
                    let userNum = reactProps.children.key;
                    window.electronAPI.showUserPortraitPanel({ platform: 'WhatsApp', phone_number: userNum });
                    console.log('用户画像:', userNum);
                }
                break;
            }
        }
    });

    document.body.appendChild(button);
})();

document.addEventListener("visibilitychange", checkPageVisibility);
checkPageVisibility();

console.log('✅ WhatsApp翻译插件已加载完成');

console.log('🎤 语音翻译功能已加载');

console.log('🎤 语音翻译 & 新联系人监控功能已加载');
// initGlobalDomObserver();

// ==================== 重粉标签拉取与渲染 ====================
window._heavyFansSet = new Set();
window._contactNameToPhoneMap = window._contactNameToPhoneMap || new Map();
window._contactNameToChatIdMap = window._contactNameToChatIdMap || new Map();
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
    window.electronAPI.ipcRenderer.on('translate-config-updated', (event, data) => {
        console.log('🔔 [Chat365] 收到全局配置更新通知:', data);
        syncGlobalConfig();
    });
}





console.log('🔍 [Chat365] 准备执行脚本末尾初始化...');
monitorMainNode()
initTenantConfig()
console.log('🔍 [Chat365] 准备执行 syncGlobalConfig()...');
syncGlobalConfig() // 立即执行一次，确保开关状态和 AI 配置已同步
console.log('🔍 [Chat365] 脚本末尾初始化执行完毕');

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
