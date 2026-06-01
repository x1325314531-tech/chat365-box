// WhatsApp 原生附件/媒体预览、说明翻译与发送保护。
// 从 ai_tools 与 monitor 集中迁移，保持原有 DOM 判定和事件流程。

// 清理 footer 附近由 Chat365 注入的增强节点，恢复原生布局。
function cleanupChat365FooterEnhancements() {
    // document.getElementById('chat365-toolbars-wrapper')?.remove();
    document.getElementById('chat365-pdr-panel')?.remove();
    document.getElementById('sensitive-warning-node')?.remove();
    document.getElementById('imageLangSelectionContainer')?.remove();
    document.getElementById('footerTranslateButton')?.remove();

    const preview = document.getElementById('translationPreviewNode');
    if (preview) {
        preview.style.display = 'none';
        preview.remove();
    }
}

// 原生媒体预览打开期间暂停自定义 footer 行为，预览关闭后允许立即恢复。
function isNativeFooterUiSuspended() {
    const now = Date.now();
    const flowUntil = Number(window._chat365_state?._nativeMediaPreviewFlowUntil || 0);
    const suspendedUntil = Number(window._chat365_state?._nativeFooterUiSuspendedUntil || 0);
    const footer = document.querySelector('footer');
    const hasStandardFooter = hasWhatsAppStandardComposerFooterStructure(footer);
    const hasNativePreviewDom = hasVisibleNativeMediaPreviewDom();

    if (flowUntil > now && hasNativePreviewDom) {
        return true;
    }
    if (flowUntil > now && hasStandardFooter && !hasNativePreviewDom) {
        window._chat365_state._nativeMediaPreviewFlowUntil = 0;
    }
    if (suspendedUntil <= now) {
        return false;
    }
    if (hasNativePreviewDom) {
        return true;
    }
    if (hasStandardFooter && !hasNativePreviewDom) {
        window._chat365_state._nativeFooterUiSuspendedUntil = 0;
    }
    if (typeof tryResumeNativeFooterUi === 'function' && tryResumeNativeFooterUi()) {
        return false;
    }
    return true;
}

// 判断页面是否已回到普通聊天输入区，用于结束媒体预览保护状态。
function hasWhatsAppStandardComposerFooterStructure(footer = document.querySelector('footer')) {
    if (!(footer instanceof HTMLElement)) return false;

    const composer =
        footer.querySelector('div[aria-owns="emoji-suggestion"][contenteditable="true"]') ||
        footer.querySelector('div[contenteditable="true"][role="textbox"]') ||
        footer.querySelector('div[contenteditable="true"]');
    if (!(composer instanceof HTMLElement)) return false;

    const footerRect = footer.getBoundingClientRect();
    const composerRect = composer.getBoundingClientRect();
    if (!footerRect.width || !composerRect.width) return false;

    const actionRects = Array.from(footer.querySelectorAll('button, [role="button"]'))
        .filter(isVisibleChat365Element)
        .map(element => element.getBoundingClientRect())
        .filter(rect => rect.bottom >= footerRect.top && rect.top <= footerRect.bottom);

    const hasLeftAction = actionRects.some(rect => rect.right <= composerRect.left + 18);
    const hasRightAction = actionRects.some(rect => rect.left >= composerRect.right - 18);
    return hasLeftAction && hasRightAction;
}

// 只识别真正的媒体编辑预览，避免把已发送到聊天记录里的 GIF/图片误当成预览。
function hasVisibleNativeMediaPreviewDom() {
    const mediaEditorCanvas = document.querySelector('div[data-testid="media-editor-canvas"]');
    if (mediaEditorCanvas instanceof HTMLElement &&
        isVisibleChat365Element(mediaEditorCanvas) &&
        !mediaEditorCanvas.closest('.message-in, .message-out, [data-testid="msg-container"]')) {
        return true;
    }

    const mediaViewerDialog = document.querySelector('div[data-animate-media-viewer="true"]');
    if (mediaViewerDialog instanceof HTMLElement && isVisibleChat365Element(mediaViewerDialog)) {
        return true;
    }

    const captionInput = document.querySelector('div[data-testid="media-caption-input-container"]');
    if (captionInput instanceof HTMLElement && isVisibleChat365Element(captionInput)) {
        return true;
    }

    // 已发送的 GIF/图片可能仍以 blob 节点保留在 #main 内；普通输入区已恢复时不能继续挂起流程。
    if (hasWhatsAppStandardComposerFooterStructure(document.querySelector('footer'))) {
        return false;
    }

    return Array.from(document.querySelectorAll(
        '#main img[src^="blob:"], #main video[src^="blob:"], #main canvas'
    )).some(element =>
        element instanceof HTMLElement &&
        isVisibleChat365Element(element) &&
        !element.closest('.message-in, .message-out, #image-translate-container, #chat365-pdr-panel')
    );
}

// React 重建 footer 的时间不固定，按多个延迟点尝试恢复工具栏和输入拦截。
function scheduleTryResumeNativeFooterUi(reason = 'unknown', delays = [60, 140, 260, 420, 700]) {
    window._chat365_state = window._chat365_state || {};
    clearTimeout(window._chat365_state._nativeFooterUiResumeBurstTimer);

    const normalizedDelays = Array.isArray(delays) && delays.length ? delays : [60, 140, 260, 420, 700];
    normalizedDelays.forEach(delay => {
        setTimeout(() => {
            try {
                window.logNativeUploadDebug?.(`尝试快速恢复普通 footer: ${reason} (+${delay}ms)`);
                if (typeof tryResumeNativeFooterUi === 'function') {
                    tryResumeNativeFooterUi();
                }
            } catch (error) {
                console.warn('快速恢复普通 footer 失败:', error);
            }
        }, delay);
    });
}

// 用 DOM/页面可见性事件驱动 footer 恢复，避免定时器轮询导致重复 inject。
function ensureNativeFooterUiResumeObserver() {
    window._chat365_state = window._chat365_state || {};
    if (window._chat365_state._nativeFooterUiResumeObserverBound) return;
    window._chat365_state._nativeFooterUiResumeObserverBound = true;

    const tryResumeByEvent = () => {
        if (!window._chat365_state) return;
        const pauseUntil = Math.max(
            Number(window._chat365_state._nativeFooterUiSuspendedUntil || 0),
            Number(window._chat365_state._nativeMediaPreviewFlowUntil || 0)
        );
        if (pauseUntil <= Date.now()) return;
        if (typeof tryResumeNativeFooterUi === 'function') {
            tryResumeNativeFooterUi();
        }
    };

    let debounceTimer = null;
    const observer = new MutationObserver(() => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(tryResumeByEvent, 80);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window._chat365_state._nativeFooterUiResumeObserver = observer;

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) tryResumeByEvent();
    }, true);
    window.addEventListener('pageshow', tryResumeByEvent, true);
    window.addEventListener('focus', tryResumeByEvent, true);
}

// 用户进入附件/媒体流程时建立短期保护窗口，防止自定义 UI 干扰 WhatsApp 原生预览。
function markNativeFooterUiSuspended(duration = 45000) {
    window._chat365_state = window._chat365_state || {};
    const now = Date.now();
    const currentUntil = Number(window._chat365_state._nativeFooterUiSuspendedUntil || 0);
    const nextUntil = now + duration;
    const until = Date.now() + duration;
    window.logNativeUploadDebug?.(`进入原生附件/媒体保护窗口，暂停 footer 注入 ${duration}ms`);

    window._chat365_state._nativeFooterUiSuspendedUntil = Math.max(
        Number(window._chat365_state._nativeFooterUiSuspendedUntil || 0),
        until
    );
    window._chat365_state._nativeMediaPreviewFlowUntil = Math.max(
        Number(window._chat365_state._nativeMediaPreviewFlowUntil || 0),
        until
    );

    // 保护窗口尚在有效期时，仅延长过期时间，避免重复启动恢复计时器导致 injectAiToolbar 循环触发。
    if (currentUntil > now + 1500 && currentUntil >= nextUntil - 1500) {
        return;
    }

    const resumeToken = (Number(window._chat365_state._nativeFooterUiResumeToken || 0) + 1);
    window._chat365_state._nativeFooterUiResumeToken = resumeToken;
    ensureNativeFooterUiResumeObserver();
    setTimeout(() => {
        // cleanupChat365FooterEnhancements();
        syncNativeMediaPreviewLayout();
    }, 0);
}

// 判断当前是否处于原生媒体编辑页；普通 composer 重新出现时同步清理流程状态。
// 预览 DOM 还存在时继续视为媒体模式，普通 composer 恢复后结束该状态。
function isWhatsAppNativeMediaPreviewActive() {
    const footer = document.querySelector('footer');
    const hasStandardFooter = hasWhatsAppStandardComposerFooterStructure(footer);
    const hasNativePreviewDom = hasVisibleNativeMediaPreviewDom();

    if (Number(window._chat365_state?._nativeMediaPreviewFlowUntil || 0) > Date.now() && hasNativePreviewDom) {
        return true;
    }
    if (hasStandardFooter && !hasNativePreviewDom) {
        window._chat365_state = window._chat365_state || {};
        window._chat365_state._nativeMediaPreviewFlowUntil = 0;
        return false;
    }
    return hasNativePreviewDom;
}

// 只有普通输入区存在且未处于媒体保护态时，才视为标准 footer。
function isWhatsAppStandardComposerFooter(footer = document.querySelector('footer')) {
    if (isNativeFooterUiSuspended() || isWhatsAppNativeMediaPreviewActive()) return false;
    return hasWhatsAppStandardComposerFooterStructure(footer);
}

// 媒体预览关闭后，清空挂起标记并重新补注入聊天工具栏。
function tryResumeNativeFooterUi() {
    const footer = document.querySelector('footer');
    if (!hasWhatsAppStandardComposerFooterStructure(footer)) return false;
    if (isWhatsAppNativeMediaPreviewActive()) return false;

    window._chat365_state = window._chat365_state || {};
    const hadSuspendedState =
        Number(window._chat365_state._nativeFooterUiSuspendedUntil || 0) > 0 ||
        Number(window._chat365_state._nativeMediaPreviewFlowUntil || 0) > 0;

    window._chat365_state._nativeFooterUiSuspendedUntil = 0;
    window._chat365_state._nativeMediaPreviewFlowUntil = 0;
    clearTimeout(window._chat365_state._nativeFooterUiResumeTimer);
    clearInterval(window._chat365_state._nativeFooterUiResumePoller);
    window._chat365_state._nativeFooterUiResumeTimer = null;
    window._chat365_state._nativeFooterUiResumePoller = null;

    if (hadSuspendedState) {
        window.logNativeUploadDebug?.('检测到已回到标准 composer footer，立即恢复普通翻译直发按钮/工具栏');
    }
    document.documentElement.classList.remove('chat365-native-media-active');
    if (typeof injectAiToolbar === 'function') {
        const lastAt = Number(window._chat365_state._nativeFooterUiLastInjectAt || 0);
        if (Date.now() - lastAt > 2000) {
            window._chat365_state._nativeFooterUiLastInjectAt = Date.now();
            setTimeout(function(){injectAiToolbar();},300);
        }
    }
    return true;
}

window.cleanupChat365FooterEnhancements = cleanupChat365FooterEnhancements;
window.hasWhatsAppStandardComposerFooterStructure = hasWhatsAppStandardComposerFooterStructure;
window.isNativeFooterUiSuspended = isNativeFooterUiSuspended;
window.markNativeFooterUiSuspended = markNativeFooterUiSuspended;
window.isWhatsAppNativeMediaPreviewActive = isWhatsAppNativeMediaPreviewActive;
window.isWhatsAppStandardComposerFooter = isWhatsAppStandardComposerFooter;
window.scheduleTryResumeNativeFooterUi = scheduleTryResumeNativeFooterUi;
window.tryResumeNativeFooterUi = tryResumeNativeFooterUi;

// 预留的媒体预览布局样式入口，当前显式禁用。
function ensureNativeMediaPreviewLayoutStyles() {
    return;
}

// 预留的媒体预览宿主扩展入口，当前不做处理。
function expandNativeMediaPreviewHost() {
    return;
}

// 确保媒体预览保护样式节点存在，便于后续动态注入样式。
function ensureNativeMediaPreviewGuardStyles() {
    let styleEl = document.getElementById('chat365-native-media-preview-guard-style');
    if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'chat365-native-media-preview-guard-style';
        styleEl.textContent = '';
        document.head.appendChild(styleEl);
    }
}

// 在媒体预览区域中定位真正的发送按钮。
function findNativeMediaPreviewSendButton() {
    const candidates = Array.from(document.querySelectorAll('button, [role="button"]'));
    return candidates.find((element) => {
        if (!(element instanceof HTMLElement) || !isVisibleChat365Element(element)) return false;
        if (element.closest('footer')) return false;
        return !!element.querySelector?.('span[data-icon="wds-ic-send-filled"], span[data-icon="send"]');
    }) || null;
}

// 定位 WhatsApp 原生媒体说明输入区容器。
function getNativeMediaPreviewCaptionInput() {
    const caption = document.querySelector('div[data-testid="media-caption-input-container"]');
    return caption instanceof HTMLElement ? caption : null;
}

// 媒体预览复用主输入框的翻译模式工具栏，并将其显示在媒体说明框上方。
function positionNativeMediaPreviewAiToolbar() {
    const caption = getNativeMediaPreviewCaptionInput();
    const wrapper = document.getElementById('chat365-toolbars-wrapper');
    if (!(caption instanceof HTMLElement) || !(wrapper instanceof HTMLElement) ||
        !isWhatsAppNativeMediaPreviewActive()) return false;

    const captionRect = caption.getBoundingClientRect();
    const wrapperRect = wrapper.getBoundingClientRect();
    const toolbarWidth = wrapperRect.width || wrapper.offsetWidth || 150;
    const toolbarHeight = wrapperRect.height || wrapper.offsetHeight || 32;
    const left = Math.min(
        Math.max(10, captionRect.left),
        Math.max(10, window.innerWidth - toolbarWidth - 10)
    );
    const top = Math.max(10, captionRect.top - toolbarHeight - 10);

    wrapper.dataset.chat365NativeMediaToolbar = 'true';
    wrapper.style.position = 'fixed';
    wrapper.style.left = `${Math.round(left)}px`;
    wrapper.style.top = `${Math.round(top)}px`;
    wrapper.style.bottom = 'auto';
    wrapper.style.zIndex = '2147483645';
    wrapper.style.display = 'flex';
    return true;
}

function showNativeMediaPreviewAiToolbar() {
    if (!isWhatsAppNativeMediaPreviewActive() ||
        !(getNativeMediaPreviewCaptionInput() instanceof HTMLElement) ||
        typeof injectAiToolbar !== 'function') return;

    injectAiToolbar({ nativeMediaPreview: true });
    window.requestAnimationFrame(() => {
        positionNativeMediaPreviewAiToolbar();
    });

    window._chat365_state = window._chat365_state || {};
    if (!window._chat365_state._nativeMediaToolbarResizeBound) {
        window._chat365_state._nativeMediaToolbarResizeBound = true;
        window.addEventListener('resize', () => {
            if (isWhatsAppNativeMediaPreviewActive()) {
                positionNativeMediaPreviewAiToolbar();
            }
        }, { passive: true });
    }
}

function clearNativeMediaPreviewAiToolbarPosition() {
    const wrapper = document.getElementById('chat365-toolbars-wrapper');
    if (!(wrapper instanceof HTMLElement) || wrapper.dataset.chat365NativeMediaToolbar !== 'true') return;

    wrapper.style.display = 'none'; // 切换时暂时隐藏，避免因重置定位和DOM尚未转移导致的“飞越/闪烁”现象

    wrapper.removeAttribute('data-chat365-native-media-toolbar');
    wrapper.classList.remove('chat365-native-media-toolbar');
    ['position', 'top', 'left', 'right', 'bottom', 'z-index'].forEach((property) => {
        wrapper.style.removeProperty(property);
    });
}

// 说明框内部是动态生成的 contenteditable 编辑器，仅选取当前可见的真实输入节点。
function getNativeMediaPreviewCaptionEditor() {
    const caption = getNativeMediaPreviewCaptionInput();
    if (!(caption instanceof HTMLElement)) return null;

    const candidates = [
        ...caption.querySelectorAll('div[data-testid="conversation-compose-box-input"][contenteditable="true"]'),
        ...caption.querySelectorAll('div[contenteditable="true"][role="textbox"]'),
        ...caption.querySelectorAll('div[contenteditable="true"]')
    ].filter((node) => node instanceof HTMLElement && isVisibleChat365Element(node));

    if (candidates.length) return candidates[0];
    return caption.matches?.('[contenteditable="true"]') ? caption : null;
}

// 返回媒体说明输入区本体，供外层逻辑做 contains 判断。
function findNativeMediaPreviewCaptionTarget() {
    const caption = getNativeMediaPreviewCaptionInput();
    return caption instanceof HTMLElement ? caption : null;
}

// 提取媒体说明输入框当前文本，并排除占位符干扰。
function getNativeMediaPreviewCaptionText() {
    const caption = getNativeMediaPreviewCaptionInput();
    if (!(caption instanceof HTMLElement)) return '';

    const rawText = (caption.innerText || caption.textContent || '')
        .replace(/\u200b/g, '')
        .trim();
    const placeholder = String(
        caption.getAttribute('aria-placeholder') ||
        caption.getAttribute('data-placeholder') ||
        ''
    ).trim();

    if (!rawText) return '';
    if (placeholder && rawText === placeholder) return '';
    return rawText;
}

// 记录媒体预览的说明处理状态，供多张媒体的批量翻译和发送校验复用。
function getNativeMediaPreviewCaptionConfirmState() {
    window._chat365_state = window._chat365_state || {};
    if (!window._chat365_state._nativeMediaPreviewCaptionConfirmState) {
        window._chat365_state._nativeMediaPreviewCaptionConfirmState = {
            originalText: '',
            translatedText: '',
            pendingConfirm: false,
            pendingConfirmItemKey: '',
            translating: false,
            allowNextNativeSend: false,
            itemRecords: new Map(),
            activeItemKey: 'media-item-initial',
            nextItemIndex: 1
        };
    }
    if (!(window._chat365_state._nativeMediaPreviewCaptionConfirmState.itemRecords instanceof Map)) {
        window._chat365_state._nativeMediaPreviewCaptionConfirmState.itemRecords = new Map();
    }
    return window._chat365_state._nativeMediaPreviewCaptionConfirmState;
}

// 在退出预览、说明被手动修改或发送完成后重置回车确认状态。
function resetNativeMediaPreviewCaptionConfirmState(reason = 'unknown') {
    const state = getNativeMediaPreviewCaptionConfirmState();
    state.originalText = '';
    state.translatedText = '';
    state.pendingConfirm = false;
    state.pendingConfirmItemKey = '';
    state.translating = false;
    state.allowNextNativeSend = false;
    state.itemRecords.clear();
    state.activeItemKey = 'media-item-initial';
    state.nextItemIndex = 1;
    if (reason) {
        console.log('[Preview] 重置媒体说明确认状态:', reason);
    }
}

// 清理当前媒体项的翻译确认流程，但保留其它媒体仍待处理的中文说明记录。
function clearNativeMediaPreviewPendingConfirmation() {
    const state = getNativeMediaPreviewCaptionConfirmState();
    state.originalText = '';
    state.translatedText = '';
    state.pendingConfirm = false;
    state.pendingConfirmItemKey = '';
    state.translating = false;
}

// 返回当前选中的媒体键；缩略图点击时更新，避免 WhatsApp 复用大图 DOM 导致状态串项。
function getNativeMediaPreviewActiveItemKey() {
    return getNativeMediaPreviewCaptionConfirmState().activeItemKey || 'media-item-initial';
}

// 从点击目标定位媒体预览缩略图列表项，优先使用 WhatsApp 提供的语义节点。
function findNativeMediaPreviewThumbnailHost(target) {
    if (!(target instanceof Element) || target.closest('div[data-testid="media-caption-input-container"]')) {
        return null;
    }

    const listItem = target.closest('[role="listitem"]');
    if (listItem instanceof HTMLElement && listItem.closest('[role="tablist"]')) {
        return listItem;
    }

    let node = target;
    while (node && node !== document.body) {
        if (node instanceof HTMLElement &&
            !node.closest('div[data-testid="media-editor-canvas"]') &&
            node.querySelector('img, video, canvas')) {
            const rect = node.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0 && rect.width <= 120 && rect.height <= 120) {
                return node;
            }
        }
        node = node.parentElement;
    }
    return null;
}

// 优先使用列表项 data-key/序号生成稳定键，避免 React 重建缩略图 DOM 后找不到同一媒体。
function getNativeMediaPreviewThumbnailKey(thumbnailHost) {
    if (!(thumbnailHost instanceof HTMLElement)) return '';

    const itemIndex = thumbnailHost.getAttribute('data-key');
    if (itemIndex !== null && itemIndex !== '') {
        return `media-item:${itemIndex}`;
    }

    const itemButton = thumbnailHost.querySelector('[role="button"][aria-posinset]');
    const itemPosition = itemButton?.getAttribute('aria-posinset');
    if (itemPosition) {
        return `media-position:${itemPosition}`;
    }

    const rect = thumbnailHost.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
        return `media-slot:${Math.round(rect.left)}:${Math.round(rect.top)}`;
    }

    if (!thumbnailHost.dataset.chat365MediaItemKey) {
        const state = getNativeMediaPreviewCaptionConfirmState();
        thumbnailHost.dataset.chat365MediaItemKey = `media-item-${state.nextItemIndex++}`;
    }
    return thumbnailHost.dataset.chat365MediaItemKey;
}

// 从预览底部 tablist 扫描媒体列表项，返回当前待发送的全部图片、视频或 GIF。
function getNativeMediaPreviewThumbnailHosts() {
    const captionInput = getNativeMediaPreviewCaptionInput();
    if (!(captionInput instanceof HTMLElement)) return [];

    const captionRect = captionInput.getBoundingClientRect();
    const tablist = Array.from(document.querySelectorAll('[role="tablist"]'))
        .filter((node) => {
            if (!(node instanceof HTMLElement) || !isVisibleChat365Element(node)) return false;
            const rect = node.getBoundingClientRect();
            return rect.top >= captionRect.bottom - 8 && rect.top <= captionRect.bottom + 180;
        })
        .sort((left, right) => left.getBoundingClientRect().top - right.getBoundingClientRect().top)[0];

    if (!(tablist instanceof HTMLElement)) return [];

    return Array.from(tablist.querySelectorAll('[role="listitem"]'))
        .filter((item) => {
            return item instanceof HTMLElement &&
                isVisibleChat365Element(item) &&
                !!item.querySelector('[role="button"][aria-posinset], [role="button"][aria-selected], img, video, canvas');
        })
        .sort((left, right) => {
            const leftIndex = Number(left.getAttribute('data-key'));
            const rightIndex = Number(right.getAttribute('data-key'));
            if (Number.isFinite(leftIndex) && Number.isFinite(rightIndex)) return leftIndex - rightIndex;
            return left.getBoundingClientRect().left - right.getBoundingClientRect().left;
        });
}

// 切换缩略图前保存当前说明，并把后续输入绑定到新选中的媒体项。
function activateNativeMediaPreviewThumbnail(thumbnailHost) {
    if (!(thumbnailHost instanceof HTMLElement)) return;

    const state = getNativeMediaPreviewCaptionConfirmState();
    trackNativeMediaPreviewCaptionText(getNativeMediaPreviewCaptionText());

    const nextItemKey = getNativeMediaPreviewThumbnailKey(thumbnailHost);
    if (!nextItemKey) return;
    state.activeItemKey = nextItemKey;
    state.pendingConfirm = false;
    state.pendingConfirmItemKey = '';
    state.translating = false;
}

// 记录某一张媒体的当前说明是否还含中文，避免批量发送时漏检未选中的项目。
function trackNativeMediaPreviewCaptionText(text, options = {}) {
    const state = getNativeMediaPreviewCaptionConfirmState();
    const itemKey = getNativeMediaPreviewActiveItemKey();
    const cleanText = String(text || '').trim();
    const containsChineseText = /[\u4e00-\u9fa5]/.test(cleanText);
    const record = state.itemRecords.get(itemKey) || {};

    state.itemRecords.set(itemKey, {
        text: cleanText,
        hasChinese: containsChineseText,
        translated: !!options.translated && !containsChineseText,
        sourceText: options.sourceText || record.sourceText || ''
    });
    return itemKey;
}

// 返回仍然包含中文的媒体说明；任意一项未处理完毕都不得批量发送。
function getPendingNativeMediaChineseCaptionRecords() {
    const state = getNativeMediaPreviewCaptionConfirmState();
    const thumbnailKeys = getNativeMediaPreviewThumbnailHosts()
        .map((host) => getNativeMediaPreviewThumbnailKey(host))
        .filter(Boolean);

    // 如果有真实的缩略图列表，清理掉可能残留的 initial 项
    if (thumbnailKeys.length > 0 && state.itemRecords.has('media-item-initial')) {
        state.itemRecords.delete('media-item-initial');
    }

    return Array.from(state.itemRecords.entries())
        .filter(([key, record]) => {
            // 忽略已经不存在于当前缩略图列表中的陈旧 key
            if (thumbnailKeys.length > 0 && !thumbnailKeys.includes(key)) return false;
            return record.hasChinese;
        });
}

// 拦截发送时输出仍未处理的媒体说明，便于核对多图状态是否正确归属。
function logPendingNativeMediaChineseCaptionRecords(reason) {
    const pending = getPendingNativeMediaChineseCaptionRecords().map(([itemKey, record]) => ({
        itemKey,
        text: record.text,
        translated: record.translated
    }));
    if (pending.length) {
        console.warn(`[Preview] ${reason}，仍有中文说明待处理:`, pending);
    }
    return pending;
}

// 判断媒体说明中文拦截是否开启，与已有点击发送拦截使用同一配置。
function isNativeMediaCaptionChineseBlockingEnabled() {
    return !!globalConfig?.blockChineseMessage || !!globalConfig?.blockChineseTranslation;
}

// 将翻译后的说明文本回填到当前媒体说明输入框，供批量发送前落入原生编辑器状态。
async function replaceNativeMediaPreviewCaptionText(text, reason = 'unknown') {
    const editor = getNativeMediaPreviewCaptionEditor();
    if (!(editor instanceof HTMLElement) || !editor.isConnected) return false;

    try {
        if (typeof editor.focus === 'function') {
            editor.focus({ preventScroll: true });
        }
    } catch (_) { }

    if (window.electronAPI?.simulateTyping) {
        try {
            const result = await window.electronAPI.simulateTyping({
                text: String(text || ''),
                clearFirst: true
            });
            if (result?.success) {
                return true;
            }
        } catch (error) {
            console.warn(`[Preview] simulateTyping 回填媒体说明失败 (${reason})，改走 DOM 兜底:`, error);
        }
    }

    try {
        const selection = window.getSelection?.();
        if (selection) {
            const range = document.createRange();
            range.selectNodeContents(editor);
            selection.removeAllRanges();
            selection.addRange(range);
        }
        document.execCommand('delete', false, null);
        document.execCommand('insertText', false, String(text || ''));
    } catch (error) {
        console.warn(`[Preview] DOM 回填媒体说明失败 (${reason})，改走结构重建:`, error);
        const paragraph = document.createElement('p');
        paragraph.setAttribute('dir', 'auto');
        if (text) {
            paragraph.textContent = String(text);
        } else {
            paragraph.appendChild(document.createElement('br'));
        }
        editor.replaceChildren(paragraph);
    }

    editor.dispatchEvent(new InputEvent('beforeinput', {
        bubbles: true,
        inputType: 'insertText',
        data: String(text || '')
    }));
    editor.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        inputType: 'insertText',
        data: String(text || '')
    }));
    editor.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
}

// 等待 WhatsApp 在切换缩略图后完成当前媒体与说明框的 DOM 更新。
function waitForNativeMediaPreviewUpdate(delay = 100) {
    return new Promise((resolve) => setTimeout(resolve, delay));
}

// 计算媒体说明底栏范围，仅遮住说明框、缩略图选择区和发送按钮。
function getNativeMediaPreviewTranslationOverlayBounds() {
    const relatedElements = [
        getNativeMediaPreviewCaptionInput(),
        ...getNativeMediaPreviewThumbnailHosts(),
        findNativeMediaPreviewSendButton()
    ].filter((element) => element instanceof HTMLElement && isVisibleChat365Element(element));
    if (!relatedElements.length) return null;

    const rects = relatedElements.map((element) => element.getBoundingClientRect());
    const padding = 8;
    const left = Math.max(0, Math.min(...rects.map((rect) => rect.left)) - padding);
    const top = Math.max(0, Math.min(...rects.map((rect) => rect.top)) - padding);
    const right = Math.min(window.innerWidth, Math.max(...rects.map((rect) => rect.right)) + padding);
    const bottom = Math.min(window.innerHeight, Math.max(...rects.map((rect) => rect.bottom)) + padding);

    return {
        left,
        top,
        width: Math.max(right - left, 1),
        height: Math.max(bottom - top, 1)
    };
}

// 批量翻译期间只覆盖媒体操作底栏，避免用户在脚本切换缩略图时误操作。
function showNativeMediaPreviewTranslationOverlay(progressText = '') {
    const overlayId = 'chat365-native-media-translation-overlay';
    const bounds = getNativeMediaPreviewTranslationOverlayBounds();
    if (!bounds) return;

    let overlay = document.getElementById(overlayId);
    if (!(overlay instanceof HTMLElement)) {
        overlay = document.createElement('div');
        overlay.id = overlayId;
        overlay.style.cssText = [
            'position: fixed',
            'z-index: 2147483646',
            'display: flex',
            'align-items: center',
            'justify-content: center',
            'background: rgba(255, 255, 255, 0.54)',
            'backdrop-filter: blur(1.5px)',
            'pointer-events: all',
            'border-radius: 10px'
        ].join(';');
        overlay.innerHTML = `
            <div style="padding: 10px 16px;border-radius: 22px;background: #fff;box-shadow: 0 8px 26px rgba(17, 27, 37, .16);display: flex;align-items: center;gap: 10px;">
                <div style="width: 20px;height: 20px;border: 2px solid #d9f2e5;border-top-color: #00a884;border-radius: 50%;animation: chat365MediaTranslationSpin .8s linear infinite;flex: none;"></div>
                <div style="font-size: 14px;font-weight: 500;color: #243138;white-space: nowrap;">翻译中...</div>
                <div data-chat365-media-translation-progress style="font-size: 12px;color: #667781;"></div>
            </div>
        `;
        const style = document.createElement('style');
        style.textContent = '@keyframes chat365MediaTranslationSpin { to { transform: rotate(360deg); } }';
        overlay.appendChild(style);
        document.body.appendChild(overlay);
    }

    overlay.style.left = `${bounds.left}px`;
    overlay.style.top = `${bounds.top}px`;
    overlay.style.width = `${bounds.width}px`;
    overlay.style.height = `${bounds.height}px`;

    const progress = overlay.querySelector('[data-chat365-media-translation-progress]');
    if (progress instanceof HTMLElement) {
        progress.textContent = progressText;
        progress.style.display = progressText ? 'block' : 'none';
    }
}

// 无论批量翻译成功或失败，均及时释放遮罩，恢复预览页交互。
function hideNativeMediaPreviewTranslationOverlay() {
    document.getElementById('chat365-native-media-translation-overlay')?.remove();
}

// 媒体说明与主输入框共用当前翻译模式。
function getNativeMediaPreviewFyType() {
    const fyType = typeof window.getFyType === 'function' ? Number(window.getFyType()) : 1;
    return [1, 2, 5, 6, 9].includes(fyType) ? fyType : 1;
}

function isNativeMediaPreviewTranslationMode(fyType) {
    return [1, 2, 5, 6].includes(fyType);
}

function isNativeMediaPreviewConfirmMode(fyType) {
    return fyType === 2 || fyType === 6;
}

// 按当前模式生成媒体说明结果：普通翻译、AI 翻译或 AI 润色建议。
async function transformNativeMediaPreviewCaption(captionText, fyType) {
    if (fyType === 1 || fyType === 2) {
        return translateTextAPI(
            captionText,
            globalConfig?.sendAutoSourceLang || 'auto',
            globalConfig?.sendAutoTargetLang || 'en'
        );
    }

    if (fyType === 5) {
        const config = window.globalAiTranslateConfig ||
            (typeof globalAiTranslateConfig !== 'undefined' ? globalAiTranslateConfig : {}) ||
            {};
        const historyCount = config.historyCountToggle ? Number(config.historyCount || 0) : 0;
        const history = typeof getChatHistory === 'function' && historyCount > 0
            ? getChatHistory(historyCount)
            : [];
        const result = await window.electronAPI.agentChatTranslate({
            content: captionText,
            targetLanguage: config.aiTranslationTargetLang || globalConfig?.sendAutoTargetLang || 'en',
            validationLevel: config.validationLevel || 'full',
            englishDialect: config.enTargetLang || 'american',
            modelName: config.model || 'Gemini',
            history
        });
        return {
            success: !!result?.success,
            data: result?.data?.translatedContent || result?.data || '',
            msg: result?.msg
        };
    }

    if (fyType === 6) {
        if (typeof window.callAgentChatAPI !== 'function') {
            return { success: false, msg: 'AI 润色功能尚未就绪' };
        }
        const result = await window.callAgentChatAPI(captionText, 'polish');
        const data = result?.data;
        const suggestion = Array.isArray(data?.suggestions) && data.suggestions.length
            ? data.suggestions[0]
            : (data?.content || data || '');
        return { success: !!result?.success, data: suggestion, msg: result?.msg };
    }

    return { success: true, data: captionText };
}

// 处理当前选中媒体的中文说明；不翻译模式只做中文拦截记录。
async function translateCurrentNativeMediaPreviewCaption(itemKey, fyType) {
    const captionText = getNativeMediaPreviewCaptionText();
    trackNativeMediaPreviewCaptionText(captionText);
    if (!captionText) return { success: true, transformed: false };

    if (!isNativeMediaPreviewTranslationMode(fyType)) {
        if (!/[\u4e00-\u9fa5]/.test(captionText)) return { success: true, transformed: false };
        return { success: false, transformed: false, blocked: true };
    }

    const result = await transformNativeMediaPreviewCaption(captionText, fyType);
    const translatedText = String(result?.data || '').trim();
    if (!result?.success || !translatedText ||
        (isNativeMediaCaptionChineseBlockingEnabled() && /[\u4e00-\u9fa5]/.test(translatedText))) {
        window.electronAPI?.showNotification?.({
            message: result?.msg || '媒体说明处理失败，请重试',
            type: 'is-danger'
        });
        return { success: false, transformed: false };
    }

    const replaced = await replaceNativeMediaPreviewCaptionText(translatedText, `fy-type-${fyType}-${itemKey}`);
    if (!replaced) {
        window.electronAPI?.showNotification?.({
            message: '媒体说明结果已生成，但回填失败，请重试',
            type: 'is-warning'
        });
        return { success: false, transformed: false };
    }

    trackNativeMediaPreviewCaptionText(translatedText, {
        translated: true,
        sourceText: captionText
    });
    return { success: true, transformed: true };
}

// 获取当前处于选中状态的缩略图索引
function getActiveThumbnailIndex(hosts) {
    return hosts.findIndex(host => {
        if (host.getAttribute('aria-selected') === 'true') return true;
        if (host.querySelector('[aria-selected="true"]')) return true;
        return false;
    });
}

// 检查当前缩略图媒体项是否需要处理翻译/润色（空字符、纯表情、纯数字不用翻译）
function isMediaCaptionNeedsTranslation(text) {
    const cleanText = String(text || '').trim();
    if (!cleanText) return false;
    // 如果不含中文，则不需要处理翻译
    const hasChinese = /[\u4e00-\u9fa5]/.test(cleanText);
    return hasChinese;
}

// 逐图交互式处理切换核心逻辑
async function processNextMediaItem() {
    const state = getNativeMediaPreviewCaptionConfirmState();
    const fyType = getNativeMediaPreviewFyType();
    const hosts = getNativeMediaPreviewThumbnailHosts();
    
    if (hosts.length === 0) {
        // 单图情况
        const currentKey = getNativeMediaPreviewActiveItemKey();
        const currentText = getNativeMediaPreviewCaptionText();
        const record = state.itemRecords.get(currentKey) || {};
        
        // 判定单图是否已经搞定
        const needsTrans = isMediaCaptionNeedsTranslation(currentText);
        if (!needsTrans || record.confirmed) {
            console.log('[Preview] 单图已确认，准备发送');
            const sendButton = findNativeMediaPreviewSendButton();
            if (sendButton instanceof HTMLElement) {
                state.allowNextNativeSend = true;
                sendButton.click();
            }
        } else {
            console.log('[Preview] 单图需要处理，唤起面板');
            showPdrPanel(currentText);
        }
        return;
    }
    
    // 多图情况
    // 1. 扫描当前 active 的那张图是否已确认
    const currentKey = getNativeMediaPreviewActiveItemKey();
    const currentText = getNativeMediaPreviewCaptionText();
    const currentRecord = state.itemRecords.get(currentKey) || {};
    
    // 如果当前大图需要翻译，但又没有 confirmed，说明还没处理过当前大图
    const currentNeedsTrans = isMediaCaptionNeedsTranslation(currentText);
    if (currentNeedsTrans && !currentRecord.confirmed) {
        showPdrPanel(currentText);
        return;
    }
    
    // 2. 寻找下一个未 confirmed 的缩略图
    const activeIndex = getActiveThumbnailIndex(hosts);
    let nextHostIndex = -1;
    
    // 按当前选中项往后找
    for (let i = activeIndex + 1; i < hosts.length; i++) {
        const key = getNativeMediaPreviewThumbnailKey(hosts[i]);
        const record = state.itemRecords.get(key) || {};
        if (!record.confirmed) {
            nextHostIndex = i;
            break;
        }
    }
    // 如果往后没找到，回绕到前面找
    if (nextHostIndex === -1) {
        for (let i = 0; i < activeIndex; i++) {
            const key = getNativeMediaPreviewThumbnailKey(hosts[i]);
            const record = state.itemRecords.get(key) || {};
            if (!record.confirmed) {
                nextHostIndex = i;
                break;
            }
        }
    }
    
    if (nextHostIndex !== -1) {
        // 找到了下一个需要检查的缩略图
        const nextHost = hosts[nextHostIndex];
        const nextKey = getNativeMediaPreviewThumbnailKey(nextHost);
        
        console.log(`[Preview] 切换到缩略图 ${nextHostIndex + 1}/${hosts.length}: ${nextKey}`);
        
        // 自动点击切换
        const clickableThumbnail =
            nextHost.querySelector('[role="button"][aria-posinset], [role="button"][aria-selected]') ||
            nextHost.querySelector('img, video, canvas') ||
            nextHost;
        clickableThumbnail.click();
        
        // 更新 state.activeItemKey 为该项
        state.activeItemKey = nextKey;
        
        // 等待 DOM 更新
        await waitForNativeMediaPreviewUpdate(220);
        
        // 读取切换后的说明文本
        const nextText = getNativeMediaPreviewCaptionText();
        const nextNeedsTrans = isMediaCaptionNeedsTranslation(nextText);
        
        if (nextNeedsTrans) {
            console.log(`[Preview] 切换后发现有中文，唤起 PDR 面板: "${nextText.substring(0, 20)}"`);
            showPdrPanel(nextText);
        } else {
            console.log(`[Preview] 切换后无需翻译，标记 confirmed 并查找下一个`);
            state.itemRecords.set(nextKey, {
                text: nextText,
                hasChinese: false,
                translated: false,
                confirmed: true
            });
            // 递归检查
            await processNextMediaItem();
        }
    } else {
        // 没有未 confirmed 的图片了！
        // 最终校验一遍是否有遗漏的中文（兜底）
        const pending = getPendingNativeMediaChineseCaptionRecords();
        if (pending.length && isNativeMediaCaptionChineseBlockingEnabled()) {
            console.warn('[Preview] 最终校验发现仍有未处理的中文说明，拦截发送');
            window.electronAPI?.showNotification?.({
                message: '仍有媒体说明包含中文，请重试',
                type: 'is-danger'
            });
            return;
        }
        
        console.log('[Preview] 所有媒体说明确认完成，触发整批发送！');
        const sendButton = findNativeMediaPreviewSendButton();
        if (sendButton instanceof HTMLElement) {
            state.allowNextNativeSend = true;
            sendButton.click();
        }
    }
}

// 处理媒体预览确认模式（预览模式 2 或 润色模式 6）
async function handleMediaPreviewConfirmMode() {
    const state = getNativeMediaPreviewCaptionConfirmState();
    const fyType = getNativeMediaPreviewFyType();
    const currentText = getNativeMediaPreviewCaptionText();
    const currentKey = getNativeMediaPreviewActiveItemKey();
    
    console.log(`[Preview] 进入媒体预览确认模式处理, 项: ${currentKey}, 文本: "${currentText}"`);

    // 1. 判断是否需要翻译
    const needsTrans = isMediaCaptionNeedsTranslation(currentText);
    
    // 2. 检查当前项是否已经确认（刚才从 PDR 面板发送回填，或者已经记录）
    const isPolished = (typeof lastPolishedText !== 'undefined' && lastPolishedText !== null && lastPolishedText === currentText);
    const alreadyConfirmed = !!state.itemRecords.get(currentKey)?.confirmed;
    
    if (!needsTrans || isPolished || alreadyConfirmed) {
        state.itemRecords.set(currentKey, {
            text: currentText,
            hasChinese: /[\u4e00-\u9fa5]/.test(currentText),
            translated: needsTrans,
            confirmed: true
        });
        
        // 自动检查下一张图并切换
        await processNextMediaItem();
    } else {
        // 弹出翻译确认/AI润色面板
        showPdrPanel(currentText);
    }
}

// 依当前模式处理所有媒体说明；直发模式处理后发送，预览/润色模式等待二次确认。
async function translateAndSendAllNativeMediaPreviewCaptions() {
    const state = getNativeMediaPreviewCaptionConfirmState();
    if (state.translating) return false;

    const fyType = getNativeMediaPreviewFyType();
    const confirmMode = isNativeMediaPreviewConfirmMode(fyType);

    if (confirmMode) {
        await handleMediaPreviewConfirmMode();
        return true;
    }

    trackNativeMediaPreviewCaptionText(getNativeMediaPreviewCaptionText());
    if (confirmMode && state.pendingConfirm &&
        (!isNativeMediaCaptionChineseBlockingEnabled() || !getPendingNativeMediaChineseCaptionRecords().length)) {
        const sendButton = findNativeMediaPreviewSendButton();
        if (!(sendButton instanceof HTMLElement)) return false;
        state.allowNextNativeSend = true;
        state.pendingConfirm = false;
        sendButton.click();
        console.log('[Preview] 已确认媒体说明结果，触发整批发送');
        return true;
    }

    state.translating = true;
    state.pendingConfirm = false;
    state.pendingConfirmItemKey = '';
    let transformedAny = false;

    try {
        showNativeMediaPreviewTranslationOverlay('正在检查媒体说明');
        const thumbnailKeys = getNativeMediaPreviewThumbnailHosts()
            .map((host) => getNativeMediaPreviewThumbnailKey(host))
            .filter(Boolean);

        if (thumbnailKeys.length) {
            // 初始项没有缩略图键；扫描全部真实缩略图后以逐项读取结果为准。
            state.itemRecords.delete('media-item-initial');
            for (let index = 0; index < thumbnailKeys.length; index += 1) {
                const itemKey = thumbnailKeys[index];
                showNativeMediaPreviewTranslationOverlay(`正在处理 ${index + 1}/${thumbnailKeys.length}`);
                const currentHost = getNativeMediaPreviewThumbnailHosts()
                    .find((host) => getNativeMediaPreviewThumbnailKey(host) === itemKey);
                if (!(currentHost instanceof HTMLElement)) {
                    window.electronAPI?.showNotification?.({
                        message: '媒体列表发生变化，请重新按回车发送',
                        type: 'is-warning'
                    });
                    return false;
                }

                state.activeItemKey = itemKey;
                const clickableThumbnail =
                    currentHost.querySelector('[role="button"][aria-posinset], [role="button"][aria-selected]') ||
                    currentHost.querySelector('img, video, canvas') ||
                    currentHost;
                clickableThumbnail.click();
                await waitForNativeMediaPreviewUpdate();
                const result = await translateCurrentNativeMediaPreviewCaption(itemKey, fyType);
                if (!result.success) {
                    if (result.blocked) {
                        window.electronAPI?.showNotification?.({
                            message: '不翻译模式下，媒体说明包含中文，已拦截发送',
                            type: 'is-danger'
                        });
                    }
                    return false;
                }
                transformedAny = transformedAny || result.transformed;
                await waitForNativeMediaPreviewUpdate(60);
            }
        } else {
            const result = await translateCurrentNativeMediaPreviewCaption(getNativeMediaPreviewActiveItemKey(), fyType);
            if (!result.success) {
                if (result.blocked) {
                    window.electronAPI?.showNotification?.({
                        message: '不翻译模式下，媒体说明包含中文，已拦截发送',
                        type: 'is-danger'
                    });
                }
                return false;
            }
            transformedAny = result.transformed;
        }

        const pending = isNativeMediaCaptionChineseBlockingEnabled()
            ? logPendingNativeMediaChineseCaptionRecords('整批媒体翻译后仍未通过校验')
            : [];
        if (pending.length) {
            window.electronAPI?.showNotification?.({
                message: '仍有媒体说明包含中文，请重试',
                type: 'is-danger'
            });
            return false;
        }

        if (confirmMode && transformedAny) {
            state.pendingConfirm = true;
            state.translatedText = getNativeMediaPreviewCaptionText();
            window.electronAPI?.showNotification?.({
                message: fyType === 6 ? 'AI 润色结果已填入媒体说明，请再次发送确认' : '翻译预览已填入媒体说明，请再次发送确认',
                type: 'is-success'
            });
            return false;
        }

        showNativeMediaPreviewTranslationOverlay('正在发送整批媒体');
        const sendButton = findNativeMediaPreviewSendButton();
        if (!(sendButton instanceof HTMLElement)) {
            window.electronAPI?.showNotification?.({
                message: '未找到媒体发送按钮，请重新发送',
                type: 'is-warning'
            });
            return false;
        }

        state.allowNextNativeSend = true;
        sendButton.click();
        console.log('[Preview] 媒体说明已按当前模式处理，触发整批发送:', fyType);
        return true;
    } catch (error) {
        console.error('[Preview] 批量翻译媒体说明失败:', error);
        window.electronAPI?.showNotification?.({
            message: '媒体说明批量翻译失败，请重试',
            type: 'is-danger'
        });
        return false;
    } finally {
        state.translating = false;
        hideNativeMediaPreviewTranslationOverlay();
    }
}

// 清空媒体说明框的 DOM 与编辑器事件状态，处理 WhatsApp/Lexical 的内容回填。
async function clearNativeMediaPreviewCaptionEditor(reason = 'unknown') {
    const editor = getNativeMediaPreviewCaptionEditor();
    if (!(editor instanceof HTMLElement) || !editor.isConnected) return false;

    const stripLexicalAttrs = () => {
        [editor, ...editor.querySelectorAll('[data-original-title], [data-lexical-text]')].forEach((node) => {
            node.removeAttribute?.('data-original-title');
            node.removeAttribute?.('data-lexical-text');
        });
    };

    const resetEditorMarkup = () => {
        const paragraph = document.createElement('p');
        paragraph.setAttribute('dir', 'auto');
        paragraph.appendChild(document.createElement('br'));
        editor.replaceChildren(paragraph);
    };

    try {
        if (typeof editor.focus === 'function') {
            editor.focus({ preventScroll: true });
        }
    } catch (_) { }

    try {
        if (window.electronAPI?.simulateTyping) {
            await window.electronAPI.simulateTyping({
                text: '',
                clearFirst: true
            });
        }
    } catch (error) {
        console.warn(`[Preview] simulateTyping 清空媒体说明失败 (${reason})，继续走 DOM 兜底:`, error);
    }

    try {
        const selection = window.getSelection?.();
        if (selection) {
            const range = document.createRange();
            range.selectNodeContents(editor);
            selection.removeAllRanges();
            selection.addRange(range);
        }
        document.execCommand('delete', false, null);
    } catch (error) {
        console.warn(`[Preview] 选区删除媒体说明失败 (${reason})，降级为直接清空 DOM:`, error);
    }

    stripLexicalAttrs();
    resetEditorMarkup();

    editor.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Backspace',
        bubbles: true
    }));
    editor.dispatchEvent(new KeyboardEvent('keyup', {
        key: 'Backspace',
        bubbles: true
    }));
    editor.dispatchEvent(new InputEvent('beforeinput', {
        bubbles: true,
        inputType: 'deleteContentBackward',
        data: null
    }));
    editor.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        inputType: 'deleteContentBackward',
        data: null
    }));
    editor.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
}



// 图片/视频/GIF 说明中的中文使用同一套拦截入口，点击发送和按 Enter 均调用此处。
shouldBlockNativeMediaPreviewCaption = function (text) {
    console.log('全局配置翻译999999', globalConfig?.blockChineseTranslation);

    const cleanText = String(text || '').trim();
    if (!cleanText || !/[\u4e00-\u9fa5]/.test(cleanText)) return false;

    const shouldBlockChineseCaption =
        !!globalConfig?.blockChineseMessage ||
        !!globalConfig?.blockChineseTranslation;
    if (!shouldBlockChineseCaption) return false;

    const retryDelays = [0, 80, 180, 320, 520];
    retryDelays.forEach((delay) => {
        setTimeout(() => {
            void clearNativeMediaPreviewCaptionEditor(`blocked-send-${delay}`);
        }, delay);
    });

    console.warn('[Preview] 原生媒体说明输入框包含中文，已拦截发送:', cleanText);
    return true;
};

// 媒体说明框是动态挂载节点，使用 document 捕获监听即可覆盖每次打开预览后的 Enter 发送。
function setupNativeMediaPreviewCaptionEnterBlocker() {
    window._chat365_state = window._chat365_state || {};
    if (window._chat365_state._nativeMediaPreviewCaptionEnterBound) return;
    window._chat365_state._nativeMediaPreviewCaptionEnterBound = true;

    document.addEventListener('pointerdown', (event) => {
        if (!isWhatsAppNativeMediaPreviewActive()) return;
        const thumbnailHost = findNativeMediaPreviewThumbnailHost(
            event.target instanceof Element ? event.target : null
        );
        if (thumbnailHost) {
            activateNativeMediaPreviewThumbnail(thumbnailHost);
        }
    }, true);

    document.addEventListener('input', (event) => {
        const captionInput = getNativeMediaPreviewCaptionInput();
        const target = event.target instanceof Node ? event.target : null;
        if (!(captionInput instanceof HTMLElement) || !target || !captionInput.contains(target)) return;

        const captionText = getNativeMediaPreviewCaptionText();
        trackNativeMediaPreviewCaptionText(captionText);

        const confirmState = getNativeMediaPreviewCaptionConfirmState();
        const activeKey = getNativeMediaPreviewActiveItemKey();
        const record = confirmState.itemRecords.get(activeKey);
        if (record) {
            record.confirmed = false;
        }

        if (confirmState.pendingConfirm && confirmState.translatedText.trim() !== captionText.trim()) {
            confirmState.pendingConfirm = false;
            confirmState.pendingConfirmItemKey = '';
        }
    }, true);

    document.addEventListener('keydown', async (event) => {
        if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;

        const captionInput = getNativeMediaPreviewCaptionInput();
        if (!(captionInput instanceof HTMLElement) || !isVisibleChat365Element(captionInput)) return;

        const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
        const target = event.target instanceof Node ? event.target : null;
        const focused = document.activeElement;
        const isCaptionEvent =
            path.includes(captionInput) ||
            (target && captionInput.contains(target)) ||
            (focused instanceof Element && captionInput.contains(focused));
        if (!isCaptionEvent) return;

        const fyType = getNativeMediaPreviewFyType();
        if (!isNativeMediaPreviewTranslationMode(fyType) &&
            !isNativeMediaCaptionChineseBlockingEnabled()) return;

        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        await translateAndSendAllNativeMediaPreviewCaptions();
    }, true);
}

// 媒体预览打开时清除继承草稿；退出预览后重置本次自动清空标记。
function syncNativeMediaPreviewLayout() {
    console.log('媒体预览');
    
    ensureNativeMediaPreviewGuardStyles();
    window._chat365_state = window._chat365_state || {};

    document.querySelectorAll('[data-chat365-hide-media-caption-row="true"]').forEach((element) => {
        element.removeAttribute('data-chat365-hide-media-caption-row');
    });
    document.querySelectorAll('[data-chat365-hide-media-caption-input="true"]').forEach((element) => {
        element.removeAttribute('data-chat365-hide-media-caption-input');
    });

    if (isWhatsAppNativeMediaPreviewActive()) {
        showNativeMediaPreviewAiToolbar();
        if (!window._chat365_state._nativeMediaPreviewCaptionAutoCleared) {
            window._chat365_state._nativeMediaPreviewCaptionAutoCleared = true;
            window.updateFyTypeUi?.();
            resetNativeMediaPreviewCaptionConfirmState('preview-open');
            [0, 100, 220, 360].forEach((delay) => {
                setTimeout(() => {
                    void clearNativeMediaPreviewCaptionEditor(`preview-open-${delay}`);
                    showNativeMediaPreviewAiToolbar();
                }, delay);
            });
        }
        document.documentElement.classList.remove('chat365-native-media-active');
        return;
    }

    window._chat365_state._nativeMediaPreviewCaptionAutoCleared = false;
    clearNativeMediaPreviewAiToolbarPosition();
    resetNativeMediaPreviewCaptionConfirmState('preview-closed');
    document.documentElement.classList.remove('chat365-native-media-active');
}

// 监听预览 DOM 变化，在打开或关闭媒体预览时同步清理状态。
function setupNativeMediaPreviewLayoutGuard() {
    const layoutGuardVersion = 'native-media-layout-v2';
    if (window.__chat365NativeMediaLayoutGuardVersion === layoutGuardVersion) return;
    window.__chat365NativeMediaLayoutGuardVersion = layoutGuardVersion;
    window._chat365_nativeMediaLayoutGuard = false;
    syncNativeMediaPreviewLayout();

    // 只在预览激活状态发生真实切换时才调用，防止每次 DOM 微变都触发重复注入
    let lastNativePreviewState = isWhatsAppNativeMediaPreviewActive();
    let syncDebounceTimer = null;

    const observer = new MutationObserver(() => {
        clearTimeout(syncDebounceTimer);
        syncDebounceTimer = setTimeout(() => {
            const currentState = isWhatsAppNativeMediaPreviewActive();
            if (currentState !== lastNativePreviewState) {
                lastNativePreviewState = currentState;
                syncNativeMediaPreviewLayout();
            }
        }, 120);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window._chat365_nativeMediaLayoutObserver = observer;
}

// ---------- 原生附件/媒体预览让路与中文排查日志（与 06 配合） ----------
// 原生媒体预览存在时让出普通输入区处理；普通 footer 回来后先尝试恢复自定义拦截。
function shouldYieldToNativeWhatsAppUi(footer = document.querySelector('footer')) {
    if (typeof window.tryResumeNativeFooterUi === 'function' && window.tryResumeNativeFooterUi()) {
        return false;
    }

    const nativePauseUntil = Math.max(
        Number(window._chat365_state?._nativeFooterUiSuspendedUntil || 0),
        Number(window._chat365_state?._nativeMediaPreviewFlowUntil || 0)
    );
    if (nativePauseUntil > Date.now()) {
        if (typeof window.hasWhatsAppStandardComposerFooterStructure === 'function' &&
            window.hasWhatsAppStandardComposerFooterStructure(footer)) {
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

// 兜底清理监控层插入的 footer 增强节点，避免与原生 UI 冲突。
function cleanupMonitorFooterEnhancements() {
    if (typeof window.cleanupChat365FooterEnhancements === 'function') {
        window.cleanupChat365FooterEnhancements();
        return;
    }
    // document.getElementById('chat365-toolbars-wrapper')?.remove();
    document.getElementById('chat365-pdr-panel')?.remove();
    document.getElementById('translationPreviewNode')?.remove();
    document.getElementById('imageLangSelectionContainer')?.remove();
    document.getElementById('footerTranslateButton')?.remove();
}

// 将节点关键信息压缩成可读对象，便于日志排查 DOM 状态。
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

// 输出 file input 的关键属性与父链，用于判断上传入口来源。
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

// 判断当前是否处于原生上传排查日志窗口内。
function isNativeUploadDebugActive() {
    return Number(window._chat365_state?._nativeUploadDebugUntil || 0) > Date.now();
}

// 在原生上传排查窗口内打印统一格式的调试日志。
function logNativeUploadDebug(label, extra = null) {
    if (!isNativeUploadDebugActive()) return;
    if (extra !== null) {
        console.log(`[原生上传排查] ${label}`, extra);
    } else {
        console.log(`[原生上传排查] ${label}`);
    }
}

// 抓取一次与上传/媒体预览相关的 DOM 快照，方便定位问题。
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

// 打开附件选择器后保存短时排查上下文，便于判断此次文件选择属于哪种上传入口。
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

// 根据附件菜单按钮文案和图标识别图片/视频/GIF 或文档上传意图。
function detectUploadIntentFromActionHost(actionHost) {
    const actionText = [
        actionHost?.textContent || '',
        actionHost?.getAttribute?.('aria-label') || '',
        actionHost?.getAttribute?.('title') || '',
        actionHost?.getAttribute?.('data-icon') || '',
        actionHost?.querySelector?.('[data-icon]')?.getAttribute?.('data-icon') || ''
    ].join(' ').toLowerCase();

    if (/(photo|photos|video|gif|media|gallery|image|images|图片|照片|视频|动图)/.test(actionText)) return 'photos_videos';
    if (/(document|documents|file|files|doc|pdf|文档|文件)/.test(actionText)) return 'documents';
    return 'unknown';
}

// 根据 accept 属性判断 file input 更像图片视频上传还是文档上传。
function detectUploadIntentFromFileInput(input) {
    if (!(input instanceof HTMLInputElement) || input.type !== 'file') return 'unknown';
    const accept = normalizeFileAccept(input);
    if (accept.includes('image/*') && accept.includes('video/')) return 'photos_videos';
    if (!accept.includes('image/*') && !accept.includes('video/')) return 'documents';
    return 'unknown';
}

// 规范化 file input 的 accept 字符串，方便后续匹配。
function normalizeFileAccept(input) {
    return String(input?.getAttribute?.('accept') || '').toLowerCase().replace(/\s/g, '');
}

// 判断 file input 是否属于当前聊天输入区，而不是页面其他区域。
function isChatComposerFileInput(input) {
    if (!(input instanceof HTMLInputElement) || input.type !== 'file') return false;
    return !!input.closest('footer, #main');
}

// 根据期望上传类型校验 file input 是否匹配。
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

// 为候选 file input 评分，优先选择最像聊天输入区的那个节点。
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

// 从页面中挑选当前最适合接管的聊天区 file input。
function getPreferredComposerFileInput(intent = 'unknown') {
    return Array.from(document.querySelectorAll('input[type="file"]'))
        .filter((input) => doesFileInputMatchIntent(input, intent))
        .sort((a, b) => scoreComposerFileInput(b, intent) - scoreComposerFileInput(a, intent))[0] || null;
}

// WhatsApp 可能创建多个隐藏 file input；记录本次动作对应的聊天输入区目标节点。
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

// 读取仍然有效的上传上下文，过期后自动清空。
function getComposerUploadContext() {
    const context = window._chat365_state?._nativeComposerUploadContext;
    if (!context) return null;
    if (Number(context.expiresAt || 0) <= Date.now()) {
        window._chat365_state._nativeComposerUploadContext = null;
        return null;
    }
    return context;
}

// 主动清除上传上下文，避免后续误判到旧的 file input。
function clearComposerUploadContext(reason = '') {
    if (reason) logNativeUploadDebug(`清除聊天区原生上传上下文: ${reason}`);
    if (window._chat365_state) window._chat365_state._nativeComposerUploadContext = null;
}

// 判断 file input 是否是 body 级隐藏节点，通常需要转存文件到 composer input。
function isBodyLevelHiddenFileInput(input) {
    if (!(input instanceof HTMLInputElement) || input.type !== 'file') return false;
    return !input.closest('footer') && !input.closest('#main');
}

// 将一个 file input 中已选择的文件复制到另一个 file input。
function copyFilesToComposerInput(fromInput, toInput) {
    if (!(fromInput instanceof HTMLInputElement) || !(toInput instanceof HTMLInputElement)) return false;
    if (!fromInput.files || fromInput.files.length === 0) return false;
    try {
        const dataTransfer = new DataTransfer();
        Array.from(fromInput.files).forEach((file) => dataTransfer.items.add(file));
        toInput.files = dataTransfer.files;
        return true;
    } catch (error) {
        console.warn('[Upload] copyFilesToComposerInput 失败:', error);
        return false;
    }
}

window.logNativeUploadDebug = logNativeUploadDebug;
window.captureNativeUploadDomSnapshot = captureNativeUploadDomSnapshot;
window.shouldYieldToNativeWhatsAppUi = shouldYieldToNativeWhatsAppUi;
window.cleanupMonitorFooterEnhancements = cleanupMonitorFooterEnhancements;

// 监听附件入口、file input 与媒体操作，协调 footer 让路和快速恢复。
function setupNativeFooterUiGuards() {
    window._chat365_state = window._chat365_state || {};
    const guardVersion = 'native-footer-guards-v2';
    if (window.__chat365NativeFooterGuardVersion === guardVersion) {
        return;
    }
    window.__chat365NativeFooterGuardVersion = guardVersion;
    window._chat365_state._nativeFooterUiGuardBound = false;
    window._chat365_state._nativeFileInputGuardBound = false;
    window._chat365_state._nativeFooterUiFastResumeBound = false;

    if (!window._chat365_state._nativeFooterUiGuardBound) {
        window._chat365_state._nativeFooterUiGuardBound = true;
        document.addEventListener('pointerdown', (event) => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target) return;
            if (target.closest('#chat365-toolbars-wrapper, #chat365-pdr-panel, #translationPreviewNode')) return;

            const actionHost = target.closest('button, [role="button"], [aria-label], [data-icon], label');
            const actionIcon =
                actionHost?.getAttribute?.('data-icon') ||
                actionHost?.querySelector?.('[data-icon]')?.getAttribute?.('data-icon') ||
                '';
            const actionText = [
                actionHost?.textContent || '',
                actionHost?.getAttribute?.('aria-label') || '',
                actionHost?.getAttribute?.('title') || '',
                actionIcon
            ].join(' ').toLowerCase();

            // 进入原生媒体流程时只暂停自定义 footer 行为，保留普通输入框草稿。
            if (/(photo|photos|video|gif|document|camera|audio|attach|attachment|upload|clip|plus|图片|照片|视频|动图|文档|附件)/.test(actionText)) {
                markNativeFooterUiSuspended(45000);
            }
        }, true);
    }

    if (!window._chat365_state._nativeFileInputGuardBound) {
        window._chat365_state._nativeFileInputGuardBound = true;
        document.addEventListener('change', (event) => {
            const target = event.target;
            if (!(target instanceof HTMLInputElement) || target.type !== 'file') return;
            if (!target.files || target.files.length === 0) return;
            setTimeout(() => markNativeFooterUiSuspended(45000), 0);
        }, false);
    }

    if (!window._chat365_state._nativeFooterUiFastResumeBound) {
        window._chat365_state._nativeFooterUiFastResumeBound = true;
        document.addEventListener('click', (event) => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target) return;

            const actionHost = target.closest('button, [role="button"], [aria-label], [data-icon], [title]');
            if (!actionHost) return;

            const actionText = [
                actionHost.textContent || '',
                actionHost.getAttribute('aria-label') || '',
                actionHost.getAttribute('title') || '',
                actionHost.getAttribute('data-icon') || '',
                actionHost.querySelector?.('[data-icon]')?.getAttribute?.('data-icon') || ''
            ].join(' ').toLowerCase();

            if (/(send|发送|close|关闭|cancel|取消|back|返回|done|完成)/.test(actionText) ||
                actionHost.closest('div[data-testid="media-editor-canvas"]') ||
                actionHost.closest('div[data-animate-media-viewer="true"]')) {
                scheduleTryResumeNativeFooterUi(`原生媒体动作点击: ${actionText || 'unknown'}`);
            }
        }, true);
    }
}

// 旧版媒体预览发送拦截器，保留作为兼容入口。
function setupNativeMediaPreviewSendBlocker() {
    window._chat365_state = window._chat365_state || {};
    if (window._chat365_state._nativeMediaPreviewSendBlockerBound) return;
    window._chat365_state._nativeMediaPreviewSendBlockerBound = true;

    document.addEventListener('click', (event) => {
        if (!isWhatsAppNativeMediaPreviewActive()) return;

        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;

        const previewSendButton = findNativeMediaPreviewSendButton();
        if (!(previewSendButton instanceof HTMLElement)) return;

        const actionHost = target.closest('button, [role="button"], [aria-label], [data-icon], [title]');
        if (!(actionHost instanceof Element)) return;

        const isPreviewSendAction =
            actionHost === previewSendButton ||
            actionHost.contains(previewSendButton) ||
            previewSendButton.contains(actionHost);
        if (!isPreviewSendAction) return;

        const captionText = getNativeMediaPreviewCaptionText();
        
        if (!captionText) return;
        if (!/[\u4e00-\u9fa5]/.test(captionText)) return;
        window.electronAPI.showNotification({
            message: '图片/视频说明输入框包含中文，已拦截发送',
            type: 'is-danger'
        });
        console.warn('[Preview] 原生媒体说明输入框包含中文，已拦截发送:', captionText);

        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
    }, true);
}

// 当前生效的媒体预览发送拦截器，统一接入中文说明校验逻辑。
function setupNativeMediaPreviewSendBlockerV2() {
    window._chat365_state = window._chat365_state || {};
    if (window._chat365_state._nativeMediaPreviewSendBlockerBoundV2) return;
    window._chat365_state._nativeMediaPreviewSendBlockerBoundV2 = true;

    // 拦截预览页发送按钮，让鼠标点击和说明框回车复用同一套翻译后发送流程。
    document.addEventListener('click', (event) => {
        if (!isWhatsAppNativeMediaPreviewActive()) return;

        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;

        const previewSendButton = findNativeMediaPreviewSendButton();
        if (!(previewSendButton instanceof HTMLElement)) return;

        const actionHost = target.closest('button, [role="button"], [aria-label], [data-icon], [title]');
        if (!(actionHost instanceof Element)) return;

        const isPreviewSendAction =
            actionHost === previewSendButton ||
            actionHost.contains(previewSendButton) ||
            previewSendButton.contains(actionHost);
        if (!isPreviewSendAction) return;

        const captionState = getNativeMediaPreviewCaptionConfirmState();
        if (captionState.allowNextNativeSend) {
            captionState.allowNextNativeSend = false;
            scheduleTryResumeNativeFooterUi('native media batch translated sent', [100, 220, 420, 700, 1000, 1500]);
            return;
        }

        const fyType = getNativeMediaPreviewFyType();
        if (!isNativeMediaPreviewTranslationMode(fyType) &&
            !isNativeMediaCaptionChineseBlockingEnabled()) {
            scheduleTryResumeNativeFooterUi('native media sent', [100, 220, 420, 700, 1000, 1500]);
            return;
        }

        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        void translateAndSendAllNativeMediaPreviewCaptions();
    }, true);
}

setupNativeFooterUiGuards();
setupNativeMediaPreviewSendBlockerV2();
setupNativeMediaPreviewCaptionEnterBlocker();
setupNativeMediaPreviewLayoutGuard();


// 通过 document 级事件捕获跟踪附件入口及 file input 切换。
function setupNativeUploadDelegation() {
    window._chat365_state = window._chat365_state || {};
    if (window._chat365_state._nativeUploadDelegationBound) return;
    window._chat365_state._nativeUploadDelegationBound = true;
    // 捕获上传入口动作，为后续 file input change 与媒体预览流程建立关联。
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
    // 文件选中后进入原生媒体保护窗口，暂时让出工具栏渲染和普通发送处理。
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
}

window.chat365ShouldYieldToNativeWhatsAppUi = shouldYieldToNativeWhatsAppUi;
window.chat365CleanupMonitorFooterEnhancements = cleanupMonitorFooterEnhancements;
setupNativeUploadDelegation();

