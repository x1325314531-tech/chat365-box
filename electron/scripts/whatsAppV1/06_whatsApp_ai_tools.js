window.lastPreviewedTranslation = window.lastPreviewedTranslation || '';
window.lastPreviewedSource = window.lastPreviewedSource || '';
window.currentPreviewText = window.currentPreviewText || ''; // 当前预览显示的文本，用于幂等检查防止死循环
window.lastPreviewIsLoading = window.lastPreviewIsLoading || false; // 上一次预览是否处于加载状态
window.lastGeneratedTranslationText = window.lastGeneratedTranslationText || ''; // 记录最近一次程序生成的译文，供发送前拦截识别
window.previewNode = window.previewNode || null;
window.pdrPanelNode = window.pdrPanelNode || null;
window.currentPdrOriginalText = window.currentPdrOriginalText || '';
window.currentPdrAiSuggestion = window.currentPdrAiSuggestion || '';
window.currentPdrTab = window.currentPdrTab || 'polish'; // polish | draft | rewrite
window.isPdrTranslationEnabled = window.isPdrTranslationEnabled || false;
window.lastPolishedText = window.lastPolishedText || ''; // 记录最后一次润色后的文本，避免重复弹出面板
let lastPreviewedTranslation = window.lastPreviewedTranslation;
let lastPreviewedSource = window.lastPreviewedSource;
let currentPreviewText = window.currentPreviewText;
let lastPreviewIsLoading = window.lastPreviewIsLoading;
let lastGeneratedTranslationText = window.lastGeneratedTranslationText;
let previewNode = window.previewNode;
let pdrPanelNode = window.pdrPanelNode;
let currentPdrOriginalText = window.currentPdrOriginalText;
let currentPdrAiSuggestion = window.currentPdrAiSuggestion;
let currentPdrTab = window.currentPdrTab;
let isPdrTranslationEnabled = window.isPdrTranslationEnabled;
let lastPolishedText = window.lastPolishedText;
let pdrSuggestions = [];
let pdrSelectedIndex = -1;
let pdrShowZhTranslation = true;
let pdrSuggestionTranslations = [];
let pdrPanelResizeObserver = null;
const AI_TOOLBAR_COLLAPSE_STORAGE_KEY = 'chat365_whatsapp_ai_toolbar_collapsed';

const FY_OPTIONS = [
    { value: 9, label: '不翻译' },
    { value: 1, label: '普通翻译(直发)' },
    { value: 2, label: '普通翻译(预览)' },
    { value: 5, label: 'AI翻译(直发)' },
    { value: 6, label: 'AI翻译(润色)' },
];

const FY_GEAR_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.14 12.94c.04-.31.06-.63.06-.94 0-.31-.02-.63-.06-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.483.483 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87a.488.488 0 0 0 .12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>';

let currentFyType = 1;

// 兼容旧配置值并约束翻译模式到受支持的枚举范围。
const normalizeFyType = (value) => {
    const raw = Number(value);
    const normalized = raw === 3 ? 6 : raw === 4 ? 9 : raw;
    return [0, 1, 2, 5, 6, 9].includes(normalized) ? normalized : 1;
};

// 读取当前会话使用的翻译模式。
const getFyType = () => normalizeFyType(currentFyType);

// 切换翻译模式并同步更新本地 UI 与会话配置。
const setFyType = (val) => {
    const next = normalizeFyType(val);
    currentFyType = next;
    persistFyTypeToConfig(next).catch(console.error);
    updateFyTypeUi();
};

// 将当前会话的翻译模式持久化到主进程配置存储。
async function persistFyTypeToConfig(type) {
    try {
        const rawChatId = String(window._chat365_state?.currentChatId || getCurrentChatId() || '').trim();
        const sessionId = formatSessionId(rawChatId);
        const normalizedType = normalizeFyType(type);

        if (!sessionId) {
            console.warn('[Config] persistFyTypeToConfig skipped: empty sessionId');
            return;
        }

        console.log('[Config] saveFyTypeByPlatform:', {
            platform: 'whatsapp',
            sessionKey: sessionId,
            fyType: normalizedType
        });

        const saveRes = await window.electronAPI.ipcRenderer.invoke('controller.translateConfigCtr.saveFyTypeByPlatform', {
            platform: 'whatsapp',
            sessionKey: sessionId,
            fyType: normalizedType
        });

        if (saveRes && saveRes.success) {
            console.log('[Config] saveFyTypeByPlatform success:', saveRes);
            await syncGlobalConfig(rawChatId || sessionId);
        } else {
            console.error('[Config] saveFyTypeByPlatform failed:', saveRes);
        }
        return;
    } catch (e) {
        console.error('❌ [Config] persistFyTypeToConfig 异常:', e);
    }
}

// 根据当前翻译模式刷新工具栏标签和下拉菜单状态。
function updateFyTypeUi() {
    const currentVal = getFyType();

    // 1. 更新主输入框上方翻译选择按钮的文本标签 (对应蓝色圈圈)
    const label = document.getElementById('chat365-fy-label');
    if (label) {
        label.textContent = FY_OPTIONS.find(o => o.value === currentVal)?.label || '不翻译';
    }

    // 2. 更新主输入框上方翻译下拉菜单中选项的激活状态 (is-active)
    const menu = document.getElementById('chat365-fy-menu');
    if (menu) {
        menu.querySelectorAll('.chat365-fy-option').forEach(option => {
            const val = Number(option.getAttribute('data-value'));
            if (val === currentVal) {
                option.classList.add('is-active');
            } else {
                option.classList.remove('is-active');
            }
        });
    }

    // 3. 更新其他可能存在的翻译选项按钮状态
    document.querySelectorAll('.fy-option-btn').forEach(btn => {
        const val = Number(btn.getAttribute('data-value'));
        if (val === currentVal) {
            btn.classList.add('is-active');
        } else {
            btn.classList.remove('is-active');
        }
    });
}

// 判断节点在页面中是否真实可见，用于过滤隐藏按钮和输入框。
function isVisibleChat365Element(element) {
    if (!(element instanceof HTMLElement)) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
}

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

// 用户进入附件/媒体流程时建立短期保护窗口，防止自定义 UI 干扰 WhatsApp 原生预览。
function markNativeFooterUiSuspended(duration = 45000) {
    window._chat365_state = window._chat365_state || {};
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

    setTimeout(() => {
        // cleanupChat365FooterEnhancements();
        syncNativeMediaPreviewLayout();
    }, 0);
    clearTimeout(window._chat365_state._nativeFooterUiResumeTimer);
    clearInterval(window._chat365_state._nativeFooterUiResumePoller);
    scheduleTryResumeNativeFooterUi('进入原生媒体保护窗口后预热恢复检测');
    window._chat365_state._nativeFooterUiResumePoller = setInterval(() => {
        if (typeof tryResumeNativeFooterUi === 'function' && tryResumeNativeFooterUi()) {
            clearInterval(window._chat365_state._nativeFooterUiResumePoller);
            window._chat365_state._nativeFooterUiResumePoller = null;
        }
    }, 1000);
    window._chat365_state._nativeFooterUiResumeTimer = setTimeout(() => {
        if (Number(window._chat365_state?._nativeMediaPreviewFlowUntil || 0) <= Date.now()) {
            window._chat365_state._nativeMediaPreviewFlowUntil = 0;
        }
        clearInterval(window._chat365_state?._nativeFooterUiResumePoller);
        window._chat365_state._nativeFooterUiResumePoller = null;
        if (typeof injectAiToolbar === 'function') {
            setTimeout(function () { injectAiToolbar(); }, 2000);

        }
    }, duration + 120);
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
        setTimeout(function(){injectAiToolbar();},2000);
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
    return Array.from(getNativeMediaPreviewCaptionConfirmState().itemRecords.entries())
        .filter(([, record]) => record.hasChinese);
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

// 翻译当前选中媒体的中文说明；没有中文时仅同步其记录。
async function translateCurrentNativeMediaPreviewCaption(itemKey) {
    const captionText = getNativeMediaPreviewCaptionText();
    trackNativeMediaPreviewCaptionText(captionText);
    if (!/[\u4e00-\u9fa5]/.test(captionText)) return true;

    const result = await translateTextAPI(
        captionText,
        globalConfig?.sendAutoSourceLang || 'auto',
        globalConfig?.sendAutoTargetLang || 'en'
    );
    const translatedText = String(result?.data || '').trim();
    if (!result?.success || !translatedText || /[\u4e00-\u9fa5]/.test(translatedText)) {
        window.electronAPI?.showNotification?.({
            message: result?.msg || '媒体说明翻译失败，请重试',
            type: 'is-danger'
        });
        return false;
    }

    const replaced = await replaceNativeMediaPreviewCaptionText(translatedText, `batch-translate-${itemKey}`);
    if (!replaced) {
        window.electronAPI?.showNotification?.({
            message: '媒体说明翻译已生成，但回填失败，请重试',
            type: 'is-warning'
        });
        return false;
    }

    trackNativeMediaPreviewCaptionText(translatedText, {
        translated: true,
        sourceText: captionText
    });
    return true;
}

// 依次切换全部缩略图，翻译每张中文说明；全部处理完成后触发一次整批发送。
async function translateAndSendAllNativeMediaPreviewCaptions() {
    const state = getNativeMediaPreviewCaptionConfirmState();
    if (state.translating) return false;

    state.translating = true;
    state.pendingConfirm = false;
    state.pendingConfirmItemKey = '';

    try {
        showNativeMediaPreviewTranslationOverlay('正在检查媒体说明');
        trackNativeMediaPreviewCaptionText(getNativeMediaPreviewCaptionText());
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
                if (!await translateCurrentNativeMediaPreviewCaption(itemKey)) return false;
                await waitForNativeMediaPreviewUpdate(60);
            }
        } else if (!await translateCurrentNativeMediaPreviewCaption(getNativeMediaPreviewActiveItemKey())) {
            return false;
        }

        showNativeMediaPreviewTranslationOverlay('正在发送整批媒体');
        const pending = logPendingNativeMediaChineseCaptionRecords('整批媒体翻译后仍未通过校验');
        if (pending.length) {
            window.electronAPI?.showNotification?.({
                message: '仍有媒体说明包含中文，请重试',
                type: 'is-danger'
            });
            return false;
        }
 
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
        console.log('[Preview] 全部媒体说明已翻译，已触发整批发送');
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
        if (!isNativeMediaCaptionChineseBlockingEnabled()) return;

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
        if (!window._chat365_state._nativeMediaPreviewCaptionAutoCleared) {
            window._chat365_state._nativeMediaPreviewCaptionAutoCleared = true;
            resetNativeMediaPreviewCaptionConfirmState('preview-open');
            [0, 100, 220, 360].forEach((delay) => {
                setTimeout(() => {
                    void clearNativeMediaPreviewCaptionEditor(`preview-open-${delay}`);
                }, delay);
            });
        }
        document.documentElement.classList.remove('chat365-native-media-active');
        return;
    }

    window._chat365_state._nativeMediaPreviewCaptionAutoCleared = false;
    resetNativeMediaPreviewCaptionConfirmState('preview-closed');
    document.documentElement.classList.remove('chat365-native-media-active');
}

// 监听预览 DOM 变化，在打开或关闭媒体预览时同步清理状态。
function setupNativeMediaPreviewLayoutGuard() {
    const layoutGuardVersion = 'native-media-layout-disabled-v1';
    if (window.__chat365NativeMediaLayoutGuardVersion === layoutGuardVersion) return;
    window.__chat365NativeMediaLayoutGuardVersion = layoutGuardVersion;
    window._chat365_nativeMediaLayoutGuard = false;
    syncNativeMediaPreviewLayout();
      let syncNativeMediaPreviewLayoutDebounceTimer = null;
    const observer = new MutationObserver(() => {
       clearTimeout(syncNativeMediaPreviewLayoutDebounceTimer);
        syncNativeMediaPreviewLayoutDebounceTimer = setTimeout(() => {
        syncNativeMediaPreviewLayout();
    }, 100);

    });
    observer.observe(document.body, { childList: true, subtree: true });
    window._chat365_nativeMediaLayoutObserver = observer;
}

// 初始化当前会话的翻译模式，优先读取已同步的全局配置。
function hydrateFyTypeFromConfig() {
    if (globalAiConfig?.aiReplyToggle) {
        currentFyType = 6;
    } else if (globalConfig?.sendAutoTranslate) {
        if (globalAiTranslateConfig?.aiTranslationToggle === 'ai') {
            currentFyType = 5;
        } else {
            currentFyType = globalConfig.translatePreview ? 2 : 1;
        }
    } else {
        currentFyType = 9;
    }
    updateFyTypeUi();
}


// 钱包地址正则 (ETH/BNB/TRON等)
const walletAddressRegex = /\b0x[a-fA-F0-9]{40}\b/g;
const tronAddressRegex = /\bT[a-zA-Z0-9]{33}\b/g;

// 判断文本是否属于当前流程刚生成过的译文，避免重复处理。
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

/**
 * 调用 AI 润色接口
 */
// 调用主进程 AI 聊天接口，统一封装润色/改写/起草类请求。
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
        modelName: globalAiConfig?.model || 'Gemini',
        suggestionCount: 3
    };

    console.log(`🚀 发起 AI [${type}] 请求，参数:`, params);
    return await window.electronAPI.agentChat(params);
}

/**
 * 执行 AI 翻译流程
 */
// 执行 AI 翻译并统一处理预览、拦截和错误提示。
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
        const history = config.historyCount > 0 ? getChatHistory(config.historyCount) : [];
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
            if (config?.aiTranslationPreview && res && res.success) {
                lastPreviewedTranslation = res.data.translatedContent;
                currentPreviewText = res.data.translatedContent;
                lastPreviewedSource = content;
                updatePreviewUI(res.data.translatedContent);
                return;
            } else {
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
// 将 AI 翻译结果无感写回主输入框，供后续发送流程继续使用。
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

/**
 * 唤起 AI 润色面板并传递文本
 */
// 展示 PDR 面板并初始化当前原文上下文。
function showPdrPanel(text) {
    if (!text || !text.trim()) return;

    console.log('✨ [AI Polish] 准备唤起面板，原文:', text.substring(0, 30));

    // 确保使用统一格式的 sessionId
    const rawChatId = getCurrentChatId();
    const sessionId = formatSessionId(rawChatId);

    // window.electronAPI.ipcRenderer.send('open-ai-drawer', {
    //     text: text,
    //     originalText: text,
    //     chatId: sessionId || 'default'
    // }); 
    console.log('✅ [AI Polish] 准备唤起网页润色面板, 原文:', text.substring(0, 30));
    currentPdrOriginalText = text;
    ensurePdrPanel();
    if (!pdrPanelNode) return;
    pdrPanelNode.style.display = 'flex';
    const originNode = pdrPanelNode.querySelector('#pdr-origin-text');
    if (originNode) originNode.textContent = text;

    const transNode = pdrPanelNode.querySelector('#pdr-origin-translation-text');
    if (transNode) {
        transNode.style.display = 'block';
        const transIcon = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right:4px; flex-shrink: 0; position:relative; top:2px; color: #16a34a;"><path d="M5 8l6 6"></path><path d="M4 14l6-6 2-3"></path><path d="M2 5h12"></path><path d="M7 2h1"></path><path d="M22 22l-5-10-5 10"></path><path d="M14 18h6"></path></svg>`;
        transNode.innerHTML = transIcon + '<span>翻译中...</span>';

        let targetLang = 'en';
        if (typeof globalAiTranslateConfig !== 'undefined' && globalAiTranslateConfig?.aiTranslationTargetLang) {
            targetLang = globalAiTranslateConfig.aiTranslationTargetLang;
        } else if (typeof globalAiConfig !== 'undefined' && globalAiConfig?.targetLang) {
            targetLang = globalAiConfig.targetLang;
        } else if (typeof getTargetLanguage === 'function') {
            targetLang = getTargetLanguage() || 'en';
        }

        if (typeof translateTextAPI === 'function') {
            translateTextAPI(text, 'auto', targetLang).then(res => {
                if (res && res.success && res.data) {
                    const safeText = res.data.replace(/</g, "&lt;").replace(/>/g, "&gt;");
                    transNode.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                        <div style="flex:1;">
                            ${transIcon}<span>${safeText}</span>
                        </div>
                        <div style="display:flex; gap:8px; align-items:center; flex-shrink:0;">
                            <button class="pdr-origin-add-btn" title="应用到输入框" onmouseover="this.style.background='#f3f4f6';this.style.transform='translateY(-1px)';" onmouseout="this.style.background='#fff';this.style.transform='none';" style="display:none;align-items:center;gap:4px;border:1px solid #e5e7eb;background:#fff;color:#4b5563;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:11px;font-weight:600;transition:all 0.2s;box-shadow:0 1px 2px rgba(0,0,0,0.05);">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>应用
                            </button>
                            <button class="pdr-origin-send-btn" title="直接发送" onmouseover="this.style.transform='translateY(-1px)';this.style.boxShadow='0 4px 8px rgba(34, 197, 94, 0.3)';" onmouseout="this.style.transform='none';this.style.boxShadow='0 2px 4px rgba(34, 197, 94, 0.2)';" style="display:flex;align-items:center;gap:4px;border:none;background:linear-gradient(135deg, #22c55e, #16a34a);color:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:11px;font-weight:600;transition:all 0.2s;box-shadow:0 2px 4px rgba(34, 197, 94, 0.2);">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>发送
                            </button>
                        </div>
                    </div>
                `;
                    transNode.style.maxHeight = 'none'; // 移除高度限制，确保按钮完整显示
                    const addBtn = transNode.querySelector('.pdr-origin-add-btn');
                    const sendBtn = transNode.querySelector('.pdr-origin-send-btn');
                    if (addBtn) addBtn.onclick = () => replaceInputWithPdrSuggestion(res.data);
                    if (sendBtn) sendBtn.onclick = () => {
                        sendPolishedMessage(res.data);
                        setTimeout(() => clearPdrPanelAfterSend(), 700);
                    };
                } else {
                    transNode.innerHTML = transIcon + '<span>翻译失败</span>';
                }
            }).catch(err => {
                console.error('原文翻译失败', err);
                transNode.innerHTML = transIcon + '<span>翻译失败</span>';
            });
        } else {
            transNode.innerHTML = transIcon + '<span>翻译接口不可用</span>';
        }
    }

    const listNode = pdrPanelNode.querySelector('#pdr-suggestions-list');
    if (listNode) listNode.innerHTML = '<div style="padding: 20px 8px; font-size: 13px; color: #6b7280; display: flex; align-items: center; justify-content: center; gap: 8px;"><style>@keyframes pdr-spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }</style><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="animation: pdr-spin 1s linear infinite; transform-origin: center;"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>加载建议中...</div>';
    syncPdrSpacerHeight();
    performAiPolish(text, true).catch(console.error);
}
// 8. 新增的本地布局自适应函数
// 获取 PDR 面板下方用于撑开 footer 的占位节点。
function getPdrSpacerNode() {
    const panelBody = document.querySelector('div[data-testid="conversation-panel-wrapper"]');
    console.log('聊天窗口节点', panelBody);
    if (!panelBody) return null;
    return panelBody.querySelector('div.x1c4vz4f.x2lah0s.xdl72j9.x14yy4lh');
}

// 按当前 PDR 面板高度同步更新占位区域，避免遮挡输入框。
function syncPdrSpacerHeight() {
    const spacer = getPdrSpacerNode();
    console.log('eeeeee', spacer);

    if (!spacer) return;
    const isVisible = !!(pdrPanelNode && pdrPanelNode.style.display !== 'none');
    if (!isVisible) {
        spacer.style.height = '0px';
        return;
    }
    const h = Math.min(320, Math.ceil(pdrPanelNode.getBoundingClientRect().height || 0));
    spacer.style.height = `${h}px`;
}

// 9. 新增的创建 PDR 弹窗 UI 树结构函数
// 确保 PDR 面板存在，并完成一次性的结构初始化。
function ensurePdrPanel() {
    const footer = document.querySelector('footer');
    if (!footer) {
        // cleanupChat365FooterEnhancements();
        return;
    }
    if (!isWhatsAppStandardComposerFooter(footer)) {
        // cleanupChat365FooterEnhancements();
        return;
    }
    if (pdrPanelNode && document.body.contains(pdrPanelNode)) return;

    pdrPanelNode = document.createElement('div');
    pdrPanelNode.id = 'chat365-pdr-panel';
    pdrPanelNode.style.cssText = `
        position: absolute;
        bottom: 64px;
        right: 16px;
        width: 420px;
        max-height: 320px;
        overflow: hidden;
        background: rgba(255,255,255,0.98);
        border: 1px solid rgba(0,0,0,0.12);
        border-radius: 12px;
        box-shadow: 0 10px 26px rgba(0,0,0,0.16);
        z-index: 1200;
        display: none;
        flex-direction: column;
    `;
    pdrPanelNode.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-bottom:1px solid #eee;">
            <span style="font-size:13px;font-weight:700;color:#1f2937;">AI润色推荐</span>
            <div style="display:flex;align-items:center;gap:10px;">
                <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:#374151;cursor:pointer;user-select:none;">
                    <input id="pdr-zh-toggle" type="checkbox" ${pdrShowZhTranslation ? 'checked' : ''} style="display:none;" />
                    <span id="pdr-zh-switch" style="
                        position:relative;
                        width:34px;
                        height:18px;
                        border-radius:999px;
                        background:${pdrShowZhTranslation ? '#22c55e' : '#d1d5db'};
                        transition:all .2s ease;
                        display:inline-block;
                    ">
                        <span id="pdr-zh-switch-dot" style="
                            position:absolute;
                            top:2px;
                            left:${pdrShowZhTranslation ? '18px' : '2px'};
                            width:14px;
                            height:14px;
                            border-radius:50%;
                            background:#fff;
                            box-shadow:0 1px 3px rgba(0,0,0,.25);
                            transition:all .2s ease;
                        "></span>
                    </span>
                    中文翻译
                </label>
                <button id="pdr-close-btn" style="border:none;background:transparent;color:#666;cursor:pointer;font-size:16px;">×</button>
            </div>
        </div>
        <div id="pdr-loading-ui" style="display:none;padding:8px 12px;font-size:12px;color:#666;">AI润色中...</div>
        <div style="padding:8px 12px;border-bottom:1px dashed #eee;">
            <div style="font-size:11px;color:#6b7280;">原文</div>
            <div id="pdr-origin-text" style="font-size:12px;color:#111827;line-height:1.35;max-height:40px;overflow:auto;"></div>
            <div id="pdr-origin-translation-text" style="margin-top:6px;font-size:11px;color:#16a34a;line-height:1.35;max-height:40px;overflow:auto;display:none;"></div>
        </div>
        <div id="pdr-suggestions-list" style="padding:8px 10px;overflow:auto;max-height:190px;"></div>
    `;
    const host = footer.parentElement || footer;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.appendChild(pdrPanelNode);

    const closeBtn = pdrPanelNode.querySelector('#pdr-close-btn');
    if (closeBtn) closeBtn.onclick = () => {
        pdrPanelNode.style.display = 'none';
        syncPdrSpacerHeight();
    };
    const zhToggle = pdrPanelNode.querySelector('#pdr-zh-toggle');
    const zhSwitch = pdrPanelNode.querySelector('#pdr-zh-switch');
    const zhDot = pdrPanelNode.querySelector('#pdr-zh-switch-dot');
    if (zhToggle) {
        zhToggle.onchange = async (e) => {
            pdrShowZhTranslation = !!e.target.checked;
            if (zhSwitch) zhSwitch.style.background = pdrShowZhTranslation ? '#22c55e' : '#d1d5db';
            if (zhDot) zhDot.style.left = pdrShowZhTranslation ? '18px' : '2px';
            renderPdrSuggestionList(pdrSuggestions);
            if (pdrShowZhTranslation) {
                await loadSuggestionTranslations();
                renderPdrSuggestionList(pdrSuggestions);
            }
        };
    }

    if (!pdrPanelResizeObserver) {
        pdrPanelResizeObserver = new ResizeObserver(() => {
            syncPdrSpacerHeight();
        });
    }
    pdrPanelResizeObserver.observe(pdrPanelNode);
}

// 10. 新增的渲染润色候选列表逻辑
// 渲染 PDR 建议列表并维护当前选中态。
function renderPdrSuggestionList(items) {
    if (!pdrPanelNode) return;
    const listNode = pdrPanelNode.querySelector('#pdr-suggestions-list');
    if (!listNode) return;
    if (!Array.isArray(items) || !items.length) {
        listNode.innerHTML = '<div style="font-size:12px;color:#6b7280;padding:8px;">暂无润色建议</div>';
        return;
    }
    listNode.innerHTML = items.map((item, idx) => `
        <div class="chat365-suggest-item" data-index="${idx}" style="border:1px solid #e5e7eb;border-radius:8px;padding:8px;margin-bottom:8px;background:#fff;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <span style="font-size:12px;color:#10b981;font-weight:600;">建议 ${idx + 1}</span>
                <div style="display:flex;gap:6px;">
                    <button class="pdr-add-btn" data-index="${idx}" style="display:none; border:1px solid #d1d5db;background:#fff;border-radius:6px;padding:2px 8px;cursor:pointer;">+</button>
                    <button class="pdr-send-btn" data-index="${idx}" title="直接发送" onmouseover="this.style.transform='translateY(-1px)';this.style.boxShadow='0 4px 8px rgba(34, 197, 94, 0.3)';" onmouseout="this.style.transform='none';this.style.boxShadow='0 2px 4px rgba(34, 197, 94, 0.2)';" style="display:flex;align-items:center;gap:4px;border:none;background:linear-gradient(135deg, #22c55e, #16a34a);color:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:11px;font-weight:600;transition:all 0.2s;box-shadow:0 2px 4px rgba(34, 197, 94, 0.2);"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>发送</button>
                </div>
            </div>
            <div class="pdr-suggest-text" data-index="${idx}" style="font-size:12px;color:#111827;line-height:1.4;white-space:pre-wrap;">${item}</div>
            ${pdrShowZhTranslation ? `<div class="pdr-suggest-zh" data-index="${idx}" style="margin-top:6px;font-size:12px;color:#16a34a;line-height:1.35;white-space:pre-wrap;">中文翻译：${pdrSuggestionTranslations[idx] || '加载中...'}</div>` : ''}
        </div>
    `).join('');

    listNode.querySelectorAll('.pdr-suggest-text').forEach(el => {
        const startEdit = () => {
            el.contentEditable = 'true';
            el.style.background = '#f9fafb';
            el.style.outline = '1px solid #22c55e';
            el.focus();
        };
        el.ondblclick = startEdit;
        el.oncontextmenu = (e) => { e.preventDefault(); startEdit(); };
        el.onblur = () => {
            const i = Number(el.getAttribute('data-index'));
            pdrSuggestions[i] = (el.innerText || '').trim();
            el.contentEditable = 'false';
            el.style.background = '';
            el.style.outline = '';
        };
        el.onclick = async () => {
            pdrSelectedIndex = Number(el.getAttribute('data-index'));
        };
    });

    listNode.querySelectorAll('.pdr-add-btn').forEach(btn => {
        btn.onclick = () => {
            const i = Number(btn.getAttribute('data-index'));
            replaceInputWithPdrSuggestion(pdrSuggestions[i] || '');
        };
    });

    listNode.querySelectorAll('.pdr-send-btn').forEach(btn => {
        btn.onclick = () => {
            const i = Number(btn.getAttribute('data-index'));
            sendPolishedMessage(pdrSuggestions[i] || '');
            setTimeout(() => {
                clearPdrPanelAfterSend();
            }, 700);
        };
    });
}

// 11. 新增的发送成功后清理面板数据函数
// 发送完成后清空 PDR 面板和相关运行时状态。
function clearPdrPanelAfterSend() {
    pdrSuggestions = [];
    pdrSuggestionTranslations = [];
    pdrSelectedIndex = -1;
    currentPdrAiSuggestion = '';
    currentPdrOriginalText = '';
    if (!pdrPanelNode) return;
    const originNode = pdrPanelNode.querySelector('#pdr-origin-text');
    const listNode = pdrPanelNode.querySelector('#pdr-suggestions-list');
    if (originNode) originNode.textContent = '';
    if (listNode) listNode.innerHTML = '';
    pdrPanelNode.style.display = 'none';
    syncPdrSpacerHeight();
}

// 12. 新增的将润色结果自动翻译回中文的接口调用逻辑
// 为当前建议列表批量加载可选的中文翻译结果。
async function loadSuggestionTranslations() {
    if (!Array.isArray(pdrSuggestions) || !pdrSuggestions.length) return;
    if (!Array.isArray(pdrSuggestionTranslations) || pdrSuggestionTranslations.length !== pdrSuggestions.length) {
        pdrSuggestionTranslations = new Array(pdrSuggestions.length).fill('');
    }
    await Promise.all(pdrSuggestions.map(async (item, idx) => {
        if (pdrSuggestionTranslations[idx]) return;
        try {
            const res = await translateTextAPI(item, 'auto', 'zh');
            pdrSuggestionTranslations[idx] = res?.success ? (res.data || '') : '';
        } catch (_) {
            pdrSuggestionTranslations[idx] = '';
        }
    }));
}
// 触发 AI 润色流程。
async function performAiPolish(text, force = false) {
    await performAiGeneric('polish', text, force);
}

// 触发 AI 起草流程。
async function performAiDraft(force = false) {
    await performAiGeneric('draft', '', force);
}

// 触发 AI 改写流程。
async function performAiRewrite(text, force = false) {
    await performAiGeneric('rewrite', text, force);
}

/**
 * 通用的 AI 请求执行器
 */
// 统一封装 PDR 三类 AI 能力的执行入口与 UI 状态切换。
async function performAiGeneric(type, text, force = false) {
    if (!pdrPanelNode) return;
    const loadingUi = pdrPanelNode.querySelector('#pdr-loading-ui');
    const suggestionText = pdrPanelNode.querySelector('#pdr-suggestion-text');
    const replaceBtn = pdrPanelNode.querySelector('#pdr-replace-btn');
    const addBtn = pdrPanelNode.querySelector('#pdr-add-btn');
    const listNode = pdrPanelNode.querySelector('#pdr-suggestions-list');
    if (loadingUi) loadingUi.style.display = 'flex';
    if (listNode) listNode.innerHTML = '<div style="padding: 20px 8px; font-size: 13px; color: #6b7280; display: flex; align-items: center; justify-content: center; gap: 8px;"><style>@keyframes pdr-spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }</style><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="animation: pdr-spin 1s linear infinite; transform-origin: center;"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>加载建议中...</div>';
    if (suggestionText) suggestionText.textContent = '';
    if (replaceBtn) replaceBtn.disabled = true;
    if (addBtn) addBtn.disabled = true;

    try {
        // 1. 尝试从缓存获取
        if (!force) {
            const cached = await getPolishCache(text, type);
            if (cached && cached.suggestion) {
                console.log('✨ [Cache] 命中 AI 润色缓存:', cached, type);

                const cachedData = cached.suggestion;
                const suggestions = Array.isArray(cachedData?.suggestions) ? cachedData.suggestions : [];
                pdrSuggestions = suggestions.length ? suggestions : [(cachedData?.content || cachedData || '').toString()];
                pdrSuggestionTranslations = new Array(pdrSuggestions.length).fill('');
                currentPdrAiSuggestion = pdrSuggestions[0] || '';

                if (pdrShowZhTranslation) await loadSuggestionTranslations();
                renderPdrSuggestionList(pdrSuggestions);

                if (suggestionText && currentPdrAiSuggestion) {
                    await renderContentWithOptionalTranslation(suggestionText, currentPdrAiSuggestion);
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
            const data = res.data;
            const suggestions = Array.isArray(data?.suggestions) ? data.suggestions : [];
            pdrSuggestions = suggestions.length ? suggestions : [(data?.content || data || '').toString()];
            pdrSuggestionTranslations = new Array(pdrSuggestions.length).fill('');
            currentPdrAiSuggestion = pdrSuggestions[0] || '';

            // 存入缓存
            await savePolishCache(text, type, data);

            if (pdrShowZhTranslation) await loadSuggestionTranslations();
            renderPdrSuggestionList(pdrSuggestions);

            if (suggestionText && currentPdrAiSuggestion) {
                await renderContentWithOptionalTranslation(suggestionText, currentPdrAiSuggestion);
            }

            if (replaceBtn) replaceBtn.disabled = false;
            if (addBtn) addBtn.disabled = false;
            syncPdrSpacerHeight();
        } else {
            if (suggestionText) suggestionText.innerHTML = `<span style="color: #ff4d4f; font-size: 13px;">❌ ${res?.msg || 'AI 服务当前不可用'}</span>`;
            if (listNode) listNode.innerHTML = `<div style="padding:10px 8px;font-size:12px;color:#ff4d4f;">❌ ${res?.msg || 'AI 服务当前不可用'}</div>`;
        }
    } catch (e) {
        if (suggestionText) suggestionText.innerHTML = `<span style="color: #ff4d4f; font-size: 13px;">❌ 接口异常，请稍后刷新重试</span>`;
        if (listNode) listNode.innerHTML = `<div style="padding:10px 8px;font-size:12px;color:#ff4d4f;">❌ 接口异常，请稍后刷新重试</div>`;
    } finally {
        if (loadingUi) loadingUi.style.display = 'none';
    }
}

/**
 * 辅助函数：根据开关状态渲染内容（含可能的翻译）
 */
// 将建议文本渲染到容器中，并按配置决定是否附带中文翻译。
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
// 在建议卡片中同时渲染原文与译文版本。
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

// 用选中的建议替换主输入框草稿内容。
function replaceInputWithPdrSuggestion(suggestion) {
    const editableDiv = document.querySelector('footer div[aria-owns="emoji-suggestion"][contenteditable="true"]');
    if (editableDiv) {
        lastPolishedText = suggestion; // 核心：记录最后一次润色文本
        editableDiv.focus();
        setTimeout(() => {
            document.execCommand('selectAll', false, null);
            setTimeout(() => {
                document.execCommand('delete', false, null);
                setTimeout(() => {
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
// 发送润色后的内容，并清理与本次润色相关的面板状态。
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
        setTimeout(() => {
            document.execCommand('selectAll', false, null);
            setTimeout(() => {
                document.execCommand('delete', false, null);
                setTimeout(() => {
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
// 注入底部 AI 工具栏，并绑定翻译模式与 AI 操作按钮。
function injectAiToolbar() {
    window._chat365_state = window._chat365_state || {};
    console.log('注入输入框上方的 AI 工具栏footer');
    
    const footer = document.querySelector('footer');
    if (!footer) {
        console.log('未找到 footer', '', footer);
        window.logNativeUploadDebug?.('injectAiToolbar 退出: 未找到 footer');
        // cleanupChat365FooterEnhancements();
        return;
    }
    if (!isWhatsAppStandardComposerFooter(footer)) {
        window.logNativeUploadDebug?.('injectAiToolbar 退出: 当前不是标准 composer footer，疑似原生媒体/附件流程');
        // cleanupChat365FooterEnhancements();
        return;
    }
    window.logNativeUploadDebug?.('injectAiToolbar 执行: 检测到标准 composer footer，准备注入工具栏');
       console.log('进入footer', '', footer);
    // 获取当前会话 ID
    const chatId = window._chat365_state.currentChatId || getCurrentChatId();
     console.log('进入footer chatId', '', chatId);
    if (!chatId) return;
    // 确保注入样式，即使 AI 工具栏未启用，翻译按钮组也需要样式
    if (!document.getElementById('ai-toolbar-style')) {
        const style = document.createElement('style');
        style.id = 'ai-toolbar-style';
        style.textContent = `
            #chat365-toolbars-wrapper {
                position: absolute;
                bottom: 65px; /* 统一定位在输入框上方 65px 处 */
                left: 6px;
                z-index: 100;
                display: flex;
                flex-direction: row;
                gap: 8px;
                align-items: flex-end; /* 与底部对齐，防止高度折叠导致对齐错乱 */
                pointer-events: none; /* 让包装容器点击穿透，只拦截子元素点击 */
                transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
            }
            #chat365-toolbars-wrapper > * {
                pointer-events: auto; /* 让子元素可以被鼠标点击 */
            }
            #chat365-ai-toolbar {
                display: none;
                gap: 8px;
                padding: 8px 12px;
                background: rgba(255, 255, 255, 0.92);
                backdrop-filter: blur(10px);
                -webkit-backdrop-filter: blur(10px);
                border: 1px solid rgba(0, 0, 0, 0.1);
                border-radius: 26px;
                align-items: center;
                box-shadow: 0 8px 20px rgba(0, 0, 0, 0.12);
                transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
            }
            #chat365-fy-btn-group {
                position: relative; /* 设为 relative，以便在上方定位绝对定位的下拉菜单 */
                display: flex;
                align-items: center;
                gap: 6px;
                padding: 8px 12px;
                background: rgba(255, 255, 255, 0.92);
                backdrop-filter: blur(10px);
                -webkit-backdrop-filter: blur(10px);
                border: 1px solid rgba(0, 0, 0, 0.1);
                border-radius: 26px;
                box-shadow: 0 8px 20px rgba(0, 0, 0, 0.12);
                cursor: pointer;
                user-select: none;
                transition: all 0.2s;
                height: 32px;
                box-sizing: border-box;
            }
            #chat365-fy-btn-group:hover {
                background: rgba(255, 255, 255, 1);
                border-color: rgba(46, 211, 106, 0.5);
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
            .ai-toolbar-more-btn.is-active, .ai-toolbar-btn.is-active {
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

            #chat365-fy-menu {
                position: absolute;
                bottom: 100%;
                left: 0;
                margin-bottom: 8px;
                background: rgba(255, 255, 255, 0.96);
                backdrop-filter: blur(14px);
                -webkit-backdrop-filter: blur(14px);
                border: 1px solid rgba(0, 0, 0, 0.08);
                border-radius: 12px;
                box-shadow: 0 10px 28px rgba(0, 0, 0, 0.16);
                padding: 6px;
                opacity: 0;
                pointer-events: none;
                transform: translateY(6px) scale(0.98);
                transform-origin: bottom left;
                transition: all 0.16s ease;
                min-width: 140px;
                z-index: 1000;
                display: flex;
                flex-direction: column;
                gap: 2px;
            }
            #chat365-fy-menu.show {
                opacity: 1;
                pointer-events: auto;
                transform: translateY(0) scale(1);
            }
            .chat365-fy-option {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 8px 12px;
                border-radius: 8px;
                cursor: pointer;
                font-size: 11px;
                color: #1c1e21;
                white-space: nowrap;
                font-weight: 500;
                transition: all 0.2s;
            }
            .chat365-fy-option:hover {
                background: #f0f2f5;
                color: #2ed36a;
            }
            .chat365-fy-option.is-active {
                background: rgba(46, 211, 106, 0.1);
                color: #2ed36a;
                font-weight: 600;
            }
            .chat365-fy-gear-btn:hover {
                background: rgba(0, 0, 0, 0.05) !important;
                color: #2ed36a !important;
            }
        `;
        document.head.appendChild(style);
    }
    console.log('进入footer1', '', footer);
    const FY_GEAR_SVG =
        '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" style="pointer-events: none;"><path fill="currentColor" d="M19.14 12.94c.04-.31.06-.63.06-.94 0-.31-.02-.63-.06-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.483.483 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87a.488.488 0 0 0 .12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>';

    // === 父级容器包装器：包含独立翻译按钮组和 AI 工具栏 ===
    let wrapper = document.getElementById('chat365-toolbars-wrapper');
    if (!wrapper) {
        console.log('进入footer16', '', footer);
        wrapper = document.createElement('div');
        wrapper.id = 'chat365-toolbars-wrapper';
        footer.parentNode.insertBefore(wrapper, footer);
    } else if (wrapper.parentNode !== footer.parentNode) {
        console.log('进入footer17', '', footer);
        footer.parentNode.insertBefore(wrapper, footer);
    } else {
        console.log('进入footer18', '', footer);
        wrapper.style.display = 'flex';
    }
    console.log('进入footer2', '', footer);
    // === 独立翻译按钮组：始终显示，不受 aiReplyToggle 开关影响 ===
    hydrateFyTypeFromConfig();
    let fyGroup = document.getElementById('chat365-fy-btn-group');
    if (!fyGroup) {
        fyGroup = document.createElement('div');
        fyGroup.id = 'chat365-fy-btn-group';
        wrapper.appendChild(fyGroup);
    }

    const fyChanged = window._chat365_state.lastFyToolbarChatId !== chatId;
    if (fyChanged || !fyGroup.innerHTML.trim()) {
        console.log('进入footer15', '', footer);
        fyGroup.innerHTML = `
            <div id="chat365-fy-trigger" style="display:flex;align-items:center;gap:6px;font-size:11px;font-weight:600;color:#555;width:100%;height:100%;">
                <span id="chat365-fy-label">${FY_OPTIONS.find(o => o.value === getFyType())?.label || '不翻译'}</span>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="opacity: 0.7; transition: transform 0.2s;"><path d="M6 9l6 6 6-6"/></svg>
            </div>
            <div id="chat365-fy-menu">
                ${FY_OPTIONS.map((opt) => {
            const isActive = opt.value === getFyType();
            const hasGear = opt.value !== 9;
            const gearBtn = hasGear ? `<button type="button" class="chat365-fy-gear-btn" data-fy-gear="${opt.value}" title="设置" style="border:none;background:transparent;padding:4px;cursor:pointer;color:#888;display:inline-flex;align-items:center;border-radius:6px;margin-left:8px;line-height:0;">${FY_GEAR_SVG}</button>` : '';
            return `
                        <div class="chat365-fy-option ${isActive ? 'is-active' : ''}" data-value="${opt.value}">
                            <span>${opt.label}</span>
                            ${gearBtn}
                        </div>
                    `;
        }).join('')}
            </div>
        `;

        // 绑定事件
        const trigger = fyGroup.querySelector('#chat365-fy-trigger');
        const menu = fyGroup.querySelector('#chat365-fy-menu');

        trigger.onclick = (e) => {
            e.stopPropagation();
            const isShown = menu.classList.contains('show');
            // 关闭其它可能打开的下拉框（包括 AI 配置的自定义下拉框）
            document.querySelectorAll('.ai-custom-select.open, #chat365-fy-menu.show').forEach(el => {
                if (el !== menu) el.classList.remove('open', 'show');
            });
            if (isShown) {
                menu.classList.remove('show');
                fyGroup.classList.remove('open');
            } else {
                menu.classList.add('show');
                fyGroup.classList.add('open');
            }
        };

        menu.querySelectorAll('.chat365-fy-option').forEach(option => {
            option.onclick = (e) => {
                if (e.target.closest('.chat365-fy-gear-btn')) return; // 齿轮点击交给齿轮处理器
                e.stopPropagation();
                const val = Number(option.getAttribute('data-value'));
                console.log('wwwwww选择翻译类型', val);
                setFyType(val);
                if (typeof clearPdrPanelAfterSend === 'function') {
                    clearPdrPanelAfterSend();
                }
                menu.classList.remove('show');
                fyGroup.classList.remove('open');
            };
        });

        menu.querySelectorAll('.chat365-fy-gear-btn').forEach(btn => {
            btn.onclick = (e) => {
                e.stopPropagation();
                e.preventDefault();
                // 点击齿轮：打开主窗口“翻译”抽屉并跳到对应发送设置模式
                window.electronAPI.ipcRenderer.send('open-ai-drawer', {
                    source: 'whatsApp_ai_tools.gear',
                    platform: 'WhatsApp',
                    settingsTarget: {
                        topTab: 'send',
                    },
                });
                menu.classList.remove('show');
                fyGroup.classList.remove('open');
            };
        });
    } else {
        console.log('进入footer4', '', footer);
        // 同步外部状态更新
        const label = fyGroup.querySelector('#chat365-fy-label');
        if (label) label.textContent = FY_OPTIONS.find(o => o.value === getFyType())?.label || '不翻译';

        const menu = fyGroup.querySelector('#chat365-fy-menu');
        if (menu) {
            menu.querySelectorAll('.chat365-fy-option').forEach(option => {
                const val = Number(option.getAttribute('data-value'));
                if (val === getFyType()) {
                    option.classList.add('is-active');
                } else {
                    option.classList.remove('is-active');
                }
            });
        }
    }

    // 全局点击监听，用于在点击外部时关闭翻译模式菜单
    fyGroup.style.display = 'flex';
    fyGroup.style.alignItems = 'center';
    window._chat365_state.lastFyToolbarChatId = chatId;

    const fyTriggerFallback = fyGroup.querySelector('#chat365-fy-trigger');
    const fyMenuFallback = fyGroup.querySelector('#chat365-fy-menu');
    const fyLabelFallback = fyGroup.querySelector('#chat365-fy-label');
    if (fyLabelFallback && !fyLabelFallback.textContent?.trim()) {
        fyLabelFallback.textContent = FY_OPTIONS.find(o => o.value === getFyType())?.label || '不翻译';
    }

    if (fyTriggerFallback && fyMenuFallback) {
        fyTriggerFallback.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            const isShown = fyMenuFallback.classList.contains('show');
            document.querySelectorAll('.ai-custom-select.open, #chat365-fy-menu.show').forEach(el => {
                if (el !== fyMenuFallback) el.classList.remove('open', 'show');
            });
            fyMenuFallback.classList.toggle('show', !isShown);
            fyGroup.classList.toggle('open', !isShown);
        };

        fyMenuFallback.querySelectorAll('.chat365-fy-option').forEach(option => {
            option.onclick = (e) => {
                if (e.target.closest('.chat365-fy-gear-btn')) return;
                e.stopPropagation();
                const val = Number(option.getAttribute('data-value'));
                setFyType(val);
                if (typeof clearPdrPanelAfterSend === 'function') {
                    clearPdrPanelAfterSend();
                }
                fyMenuFallback.classList.remove('show');
                fyGroup.classList.remove('open');
            };
        });

        fyMenuFallback.querySelectorAll('.chat365-fy-gear-btn').forEach(btn => {
            btn.onclick = (e) => {
                e.stopPropagation();
                e.preventDefault();
                window.electronAPI.ipcRenderer.send('open-ai-drawer', {
                    source: 'whatsApp_ai_tools.gear',
                    platform: 'WhatsApp',
                    settingsTarget: {
                        topTab: 'send',
                    },
                });
                fyMenuFallback.classList.remove('show');
                fyGroup.classList.remove('open');
            };
        });
    }

    if (!window._chat365_state._fyMenuDocumentListenerBound) {
        window._chat365_state._fyMenuDocumentListenerBound = true;
        document.addEventListener('click', (e) => {
            const menu = document.getElementById('chat365-fy-menu');
            const fyGroup = document.getElementById('chat365-fy-btn-group');
            if (menu && menu.classList.contains('show')) {
                if (!fyGroup?.contains(e.target)) {
                    menu.classList.remove('show');
                    fyGroup?.classList.remove('open');
                }
            }
        }, true);
    }

    if (!globalAiConfig?.aiReplyToggle) {
        const existing = document.getElementById('chat365-ai-toolbar');
        if (existing) existing.remove();
        window._chat365_state.lastToolbarChatId = chatId;
        return;
    }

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
        if (autoPolishPanel) {
            autoPolishPanel.style.display = collapsed ? 'none' : 'flex';
        }

        if (configArea) {
            const hasConfigContent = configArea.children.length > 0 && configArea.textContent.trim() !== '';
            configArea.style.display = collapsed ? 'none' : 'flex';
            configArea.style.marginLeft = '0';
            configArea.style.paddingLeft = hasConfigContent ? '8px' : '0';
            configArea.style.borderLeft = hasConfigContent ? '1px solid #eee' : 'none';
        }

        if (moreBtn) {
            moreBtn.classList.toggle('is-active', !collapsed);
            moreBtn.title = collapsed ? '展开更多AI配置' : '更多AI配置已展开';
        }

        if (toggleBtn) {
            toolbar.style.background = collapsed ? 'transparent' : 'rgba(255, 255, 255, 0.92)';
            toolbar.style.border = collapsed ? 'none' : '1px solid rgba(0, 0, 0, 0.1)';
            toolbar.style.padding = collapsed ? '0' : '8px 12px';
            toolbar.style.boxShadow = collapsed ? 'none' : '0 8px 20px rgba(0, 0, 0, 0.12)';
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
        wrapper.appendChild(toolbar);
    }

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

    if (toolbar.parentNode !== wrapper) {
        wrapper.appendChild(toolbar);
    }

    // 渲染初始配置区 (使用已有的或全局的)
    renderToolbarConfig(toolbar);
    window._chat365_state.lastToolbarChatId = chatId;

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

    // === 自适应高度修正：适配翻译预览组件的高度和输入框动态高度，防止遮挡 ===
    const adjustToolbarsWrapperPosition = () => {
        const wrapperEl = document.getElementById('chat365-toolbars-wrapper');
        const pdrPanel = document.getElementById('chat365-pdr-panel');
        if (!wrapperEl) return;
        if (!isWhatsAppStandardComposerFooter()) {
            window.logNativeUploadDebug?.('adjustToolbarsWrapperPosition 退出: footer 已切出标准 composer');
            // cleanupChat365FooterEnhancements();
            return;
        }

        const preview = document.getElementById('translationPreviewNode');
        const footer = document.querySelector('footer');

        let baseBottom = 65;
        if (footer) {
            const footerHeight = footer.getBoundingClientRect().height || footer.offsetHeight || 62;
            baseBottom = Math.max(65, footerHeight + 3);
        }

        const isVisible = preview && window.getComputedStyle(preview).display !== 'none';

        let finalBottom = baseBottom;
        if (isVisible) {
            const rect = preview.getBoundingClientRect();
            const previewHeight = rect.height || preview.offsetHeight || 60;
            finalBottom = baseBottom + previewHeight + 16;
        }

        wrapperEl.style.bottom = `${finalBottom}px`;
        if (pdrPanel) {
            pdrPanel.style.bottom = `${finalBottom - 1}px`;
        }

        // 核心修正：使用最稳健的 ResizeObserver 精准跟踪预览框的物理尺寸与显隐变化
        if (preview && !preview._hasResizeObserver) {
            preview._hasResizeObserver = true;
            const ro = new ResizeObserver(() => {
                // 利用 requestAnimationFrame 确保在下一帧重绘前读取最新尺寸，避免 ResizeObserver loop limit 报错
                window.requestAnimationFrame(() => {
                    adjustToolbarsWrapperPosition();
                });
            });
            ro.observe(preview);
            window.addEventListener('resize', adjustToolbarsWrapperPosition, { passive: true });
            console.log('👀 [AI] 已成功绑定 translationPreviewNode 的 ResizeObserver');
        }
    };

    window.adjustToolbarsWrapperPosition = adjustToolbarsWrapperPosition;

    // 核心拓展：如果当前 DOM 中的 footer 存在且该实例尚未被监控，则对其进行监听，一旦子节点创建就立即调整
    const footerEl = document.querySelector('footer');
    if (footerEl && !footerEl._hasObserver) {
        footerEl._hasObserver = true;
        const footerObserver = new MutationObserver(() => {
            const preview = document.getElementById('translationPreviewNode');
            if (preview) {
                adjustToolbarsWrapperPosition();
            }
        });
        footerObserver.observe(footerEl, { childList: true, subtree: true });
        console.log('👀 [AI] 已成功绑定 footer 的子元素监听器（监听翻译预览节点的创建与挂载）');
    }

    if (footerEl && !footerEl._hasHeightObserver) {
        footerEl._hasHeightObserver = true;
        const footerHeightObserver = new ResizeObserver(() => {
            window.requestAnimationFrame(() => {
                if (typeof adjustToolbarsWrapperPosition === 'function') {
                    adjustToolbarsWrapperPosition();
                }
            });
        });
        footerHeightObserver.observe(footerEl);
        console.log('👀 [AI] 已成功绑定 footer 高度监听器');
    }

    adjustToolbarsWrapperPosition();
}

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

    // 拦截预览页发送按钮，保证鼠标点击发送与回车发送执行相同的中文检查。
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

        scheduleTryResumeNativeFooterUi('native media sent', [100, 220, 420, 700, 1000, 1500]);

        const captionText = getNativeMediaPreviewCaptionText();
        trackNativeMediaPreviewCaptionText(captionText);
        if (isNativeMediaCaptionChineseBlockingEnabled() &&
            getPendingNativeMediaChineseCaptionRecords().length) {
            window.electronAPI?.showNotification?.({
                message: '还有图片/视频/GIF 的说明输入框包含中文，请逐张处理后发送',
                type: 'is-danger'
            });
            logPendingNativeMediaChineseCaptionRecords('批量媒体发送已拦截');

            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            return;
        }
        if (!captionText) return;
        if (typeof shouldBlockNativeMediaPreviewCaption !== 'function') return;
        if (!shouldBlockNativeMediaPreviewCaption(captionText)) return;

        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
    }, true);
}

setupNativeFooterUiGuards();
setupNativeMediaPreviewSendBlockerV2();
setupNativeMediaPreviewCaptionEnterBlocker();
setupNativeMediaPreviewLayoutGuard();

/**
 * 注入会话顶部的 AI 按钮
 */
// 在会话头部注入 AI 快捷按钮，并根据开关决定是否展示。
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
// 将头部 AI 按钮挂载到指定容器，并复用现有点击行为。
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
// 统一调用翻译接口，兼容普通翻译与 AI 翻译配置。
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

// --- Global Exports ---
if (typeof getFyType !== 'undefined') window.getFyType = getFyType;
if (typeof setFyType !== 'undefined') window.setFyType = setFyType;
if (typeof hydrateFyTypeFromConfig !== 'undefined') window.hydrateFyTypeFromConfig = hydrateFyTypeFromConfig;
if (typeof isKnownGeneratedTranslationText !== 'undefined') window.isKnownGeneratedTranslationText = isKnownGeneratedTranslationText;
if (typeof callAgentChatAPI !== 'undefined') window.callAgentChatAPI = callAgentChatAPI;
if (typeof performAiTranslate !== 'undefined') window.performAiTranslate = performAiTranslate;
if (typeof replaceInputWithAiTranslation !== 'undefined') window.replaceInputWithAiTranslation = replaceInputWithAiTranslation;
if (typeof showPdrPanel !== 'undefined') window.showPdrPanel = showPdrPanel;
if (typeof performAiPolish !== 'undefined') window.performAiPolish = performAiPolish;
if (typeof performAiDraft !== 'undefined') window.performAiDraft = performAiDraft;
if (typeof performAiRewrite !== 'undefined') window.performAiRewrite = performAiRewrite;
if (typeof performAiGeneric !== 'undefined') window.performAiGeneric = performAiGeneric;
if (typeof renderContentWithOptionalTranslation !== 'undefined') window.renderContentWithOptionalTranslation = renderContentWithOptionalTranslation;
if (typeof renderAiSuggestionWithTranslation !== 'undefined') window.renderAiSuggestionWithTranslation = renderAiSuggestionWithTranslation;
if (typeof replaceInputWithPdrSuggestion !== 'undefined') window.replaceInputWithPdrSuggestion = replaceInputWithPdrSuggestion;
if (typeof sendPolishedMessage !== 'undefined') window.sendPolishedMessage = sendPolishedMessage;
if (typeof injectAiToolbar !== 'undefined') window.injectAiToolbar = injectAiToolbar;

if (typeof injectHeaderAiButton !== 'undefined') window.injectHeaderAiButton = injectHeaderAiButton;
if (typeof injectHeaderAiButtonToContainer !== 'undefined') window.injectHeaderAiButtonToContainer = injectHeaderAiButtonToContainer;
if (typeof translateTextAPI !== 'undefined') window.translateTextAPI = translateTextAPI;
if (typeof lastPreviewedTranslation !== 'undefined') window.lastPreviewedTranslation = lastPreviewedTranslation;
if (typeof lastPreviewedSource !== 'undefined') window.lastPreviewedSource = lastPreviewedSource;
if (typeof currentPreviewText !== 'undefined') window.currentPreviewText = currentPreviewText;
if (typeof lastPreviewIsLoading !== 'undefined') window.lastPreviewIsLoading = lastPreviewIsLoading;
if (typeof lastGeneratedTranslationText !== 'undefined') window.lastGeneratedTranslationText = lastGeneratedTranslationText;
if (typeof previewNode !== 'undefined') window.previewNode = previewNode;
if (typeof pdrPanelNode !== 'undefined') window.pdrPanelNode = pdrPanelNode;
if (typeof currentPdrOriginalText !== 'undefined') window.currentPdrOriginalText = currentPdrOriginalText;
if (typeof currentPdrAiSuggestion !== 'undefined') window.currentPdrAiSuggestion = currentPdrAiSuggestion;
if (typeof currentPdrTab !== 'undefined') window.currentPdrTab = currentPdrTab;
if (typeof isPdrTranslationEnabled !== 'undefined') window.isPdrTranslationEnabled = isPdrTranslationEnabled;
if (typeof lastPolishedText !== 'undefined') window.lastPolishedText = lastPolishedText;
if (typeof AI_TOOLBAR_COLLAPSE_STORAGE_KEY !== 'undefined') window.AI_TOOLBAR_COLLAPSE_STORAGE_KEY = AI_TOOLBAR_COLLAPSE_STORAGE_KEY;
if (typeof walletAddressRegex !== 'undefined') window.walletAddressRegex = walletAddressRegex;
if (typeof tronAddressRegex !== 'undefined') window.tronAddressRegex = tronAddressRegex;

void 0;
