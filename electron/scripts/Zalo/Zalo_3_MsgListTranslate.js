/**
 * Zalo 消息列表接收侧翻译（文字自动翻译 + 图片/语音手动翻译）。
 */
(() => {
  const ctx = window.__chat365_zalo_ctx;
  if (!ctx?.ipc) return;
  if (window._state_zalo_?.msgListTranslateBound) return;
  (window._state_zalo_ = window._state_zalo_ || {}).msgListTranslateBound = true;

  const STYLE_ID = '__chat365_zalo_msg_translate_style__';
  const TRANS_BLOCK_ATTR = 'data-chat365-zalo-msg-trans-block';
  const TRANS_KEY_ATTR = 'data-chat365-zalo-msg-trans-key';
  const TRANS_DONE_ATTR = 'data-chat365-zalo-msg-trans-done';
  const TRANS_CLASS = '__chat365_zalo_msg_translate__';
  const TRANS_IN_CLASS = '__chat365_zalo_msg_translate_in__';
  const TRANS_OUT_CLASS = '__chat365_zalo_msg_translate_out__';
  const RETRY_CLASS = '__chat365_zalo_msg_translate_retry__';
  const RETRY_BTN_CLASS = '__chat365_zalo_msg_translate_retry_btn__';
  const IMAGE_TRANSLATE_WRAP_ATTR = 'data-chat365-zalo-image-translate-wrap';
  const IMAGE_TRANSLATE_BTN_ATTR = 'data-chat365-zalo-image-translate-btn';
  const IMAGE_TRANSLATE_RESULT_ATTR = 'data-chat365-zalo-image-translate-result';
  const IMAGE_TRANSLATE_BOUND_ATTR = 'data-chat365-zalo-image-translate-bound';
  const IMAGE_TRANSLATE_WRAP_CLASS = '__chat365_zalo_image_translate_wrap__';
  const IMAGE_TRANSLATE_ROW_CLASS = '__chat365_zalo_image_translate_row__';
  const IMAGE_TRANSLATE_RESULT_CLASS = '__chat365_zalo_image_translate_result__';
  const IMAGE_TRANSLATE_BTN_CLASS = '__chat365_zalo_image_translate_btn__';
  const VOICE_TRANSLATE_WRAP_ATTR = 'data-chat365-zalo-voice-translate-wrap';
  const VOICE_TRANSLATE_BTN_ATTR = 'data-chat365-zalo-voice-translate-btn';
  const VOICE_TRANSLATE_RESULT_ATTR = 'data-chat365-zalo-voice-translate-result';
  const VOICE_TRANSLATE_WRAP_CLASS = '__chat365_zalo_voice_translate_wrap__';
  const VOICE_TRANSLATE_ROW_CLASS = '__chat365_zalo_voice_translate_row__';
  const VOICE_TRANSLATE_RESULT_CLASS = '__chat365_zalo_voice_translate_result__';
  const VOICE_TRANSLATE_BTN_CLASS = '__chat365_zalo_voice_translate_btn__';
  const MEDIA_TRANSLATE_BTN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 8l6 6"></path>
      <path d="M4 14l6-6 2-3"></path>
      <path d="M2 5h12"></path>
      <path d="M7 2h1"></path>
      <path d="M22 22l-5-10-5 10"></path>
      <path d="M14 18h6"></path>
    </svg>`;
  const IMAGE_TRANSLATE_MAX_WIDTH = 300;

  const translationResultCache = new Map();
  const completedTranslationKeys = new Set();
  const translationPendingKeys = new Set();
  let translateConfigNewCache = null;
  let translateConfigNewCacheSessionKey = '';
  let currentTargetLang = 'zh';
  let lastToLang = currentTargetLang;
  let translateEpoch = 0;
  let langHydratePromise = null;

  const getSessionKey = () => String(ctx.buildZaloTranslateSessionKey?.() || '').trim();
  const optionalSessionKeyPayload = () => {
    const sessionKey = getSessionKey();
    return sessionKey ? { sessionKey } : {};
  };
  const normalizeCacheText = (value) => String(value || '').replace(/\u200b/g, '').replace(/\s+/g, ' ').trim();

  const getSentOriginalTextFromMemory = (sentText) => {
    const text = normalizeCacheText(sentText);
    if (!text) return '';
    const map = ctx.zaloSentOriginalTextCache;
    if (!map || typeof map.get !== 'function') return '';
    const sessionKey = getSessionKey();
    const exact = sessionKey ? map.get(`${sessionKey}::${text}`) : '';
    return String(exact || map.get(text) || '').trim();
  };

  const fetchTranslateConfigNew = async ({ force = false } = {}) => {
    const sessionKey = getSessionKey();
    if (!force && translateConfigNewCache && sessionKey === translateConfigNewCacheSessionKey) {
      return translateConfigNewCache;
    }
    try {
      const opts = { platform: ctx.getPlatform(), ...(sessionKey ? { sessionKey } : {}) };
      const latest =
        typeof window.electronAPI?.getTranslateConfigNew === 'function'
          ? await window.electronAPI.getTranslateConfigNew(opts)
          : await ctx.invokeWithPlatform('controller.translateConfigCtr.getTranslateConfigNew', opts);
      translateConfigNewCache = latest && typeof latest === 'object' ? latest : null;
      translateConfigNewCacheSessionKey = sessionKey;
      return translateConfigNewCache;
    } catch (_) {
      translateConfigNewCache = null;
      translateConfigNewCacheSessionKey = '';
      return null;
    }
  };

  const hydrateTargetLangFromConfig = async () => {
    const cfg = await fetchTranslateConfigNew({ force: true });
    const toLang = String(cfg?.receiveSettings?.rec_LanguageTarget || 'zh').trim() || 'zh';
    currentTargetLang = toLang;
    return toLang;
  };

  const isReceiveAutoTranslateEnabled = (cfg) => {
    const raw = cfg?.receiveSettings?.rec_auto_translate;
    if (raw === true) return true;
    if (typeof raw === 'string') return raw.toLowerCase() === 'true';
    return false;
  };

  const ensureMessageTranslationStyle = () => {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${TRANS_CLASS} { margin-top: 6px; padding-top: 6px; font-size: 12px; line-height: 1.42; word-break: break-word; opacity: .96; pointer-events: none; }
      .${TRANS_CLASS}.${TRANS_OUT_CLASS} { border-top: 1px dashed rgba(6,199,85,.35); color: #111; text-align: right; margin-right: 6px; }
      .${TRANS_CLASS}.${TRANS_IN_CLASS} { border-top: 1px dashed rgba(6,199,85,.35); color: #111; text-align: left; margin-left: 8px; }
      .${TRANS_CLASS}.${RETRY_CLASS} { pointer-events: auto; display: flex; }
      .${RETRY_BTN_CLASS} { border: 0; cursor: pointer; border-radius: 999px; padding: 5px 9px; font-size: 12px; background: #06c755; color: #fff; }
      .${IMAGE_TRANSLATE_WRAP_CLASS} { margin-top: 10px; padding: 0; border: 0; display: flex; flex-direction: column; gap: 6px; max-width: 300px; pointer-events: auto; flex-basis: 100%; width: 100%; clear: both; }
      .${IMAGE_TRANSLATE_WRAP_CLASS}.${TRANS_OUT_CLASS} { margin-left: auto; align-self: flex-end; align-items: flex-end; text-align: right; }
      .${IMAGE_TRANSLATE_WRAP_CLASS}.${TRANS_IN_CLASS} { margin-right: auto; align-self: flex-start; align-items: flex-start; text-align: left; }
      .${IMAGE_TRANSLATE_ROW_CLASS} { display: flex; width: 100%; justify-content: flex-end; }
      .${IMAGE_TRANSLATE_BTN_CLASS} { border: none; outline: none; cursor: pointer; line-height: 0; border-radius: 8px; padding: 5px; width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; background: #06c755; color: #fff; }
      .${IMAGE_TRANSLATE_BTN_CLASS} svg { width: 18px; height: 18px; display: block; }
      .${IMAGE_TRANSLATE_BTN_CLASS}:disabled { cursor: default; opacity: 0.72; }
      .${IMAGE_TRANSLATE_RESULT_CLASS} { box-sizing: border-box; width: 100%; padding: 8px 10px; border-radius: 16px; font-size: 13px; line-height: 18px; word-break: break-word; white-space: pre-wrap; background: #f0f2f5; color: #111; }
      .${IMAGE_TRANSLATE_WRAP_CLASS}.${TRANS_OUT_CLASS} .${IMAGE_TRANSLATE_RESULT_CLASS} { border-top-right-radius: 6px; }
      .${IMAGE_TRANSLATE_WRAP_CLASS}.${TRANS_IN_CLASS} .${IMAGE_TRANSLATE_RESULT_CLASS} { border-top-left-radius: 6px; }
      .${VOICE_TRANSLATE_WRAP_CLASS} { margin-top: 13px; display: flex; flex-direction: column; gap: 6px; pointer-events: auto; clear: both; }
      .${VOICE_TRANSLATE_WRAP_CLASS}.${TRANS_OUT_CLASS} { margin-left: auto; align-items: flex-end; }
      .${VOICE_TRANSLATE_WRAP_CLASS}.${TRANS_IN_CLASS} { margin-right: auto; align-items: flex-start; }
      .${VOICE_TRANSLATE_ROW_CLASS} { display: flex; justify-content: flex-end; }
      .${VOICE_TRANSLATE_BTN_CLASS} { border: none; outline: none; cursor: pointer; line-height: 0; border-radius: 8px; padding: 5px; width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; background: #06c755; color: #fff; }
      .${VOICE_TRANSLATE_BTN_CLASS} svg { width: 18px; height: 18px; display: block; }
      .${VOICE_TRANSLATE_BTN_CLASS}:disabled { cursor: default; opacity: 0.72; }
      .${VOICE_TRANSLATE_RESULT_CLASS} { padding: 8px 10px; border-radius: 16px; font-size: 13px; line-height: 18px; word-break: break-word; white-space: pre-wrap; background: #f0f2f5; color: #111; }
      .${VOICE_TRANSLATE_WRAP_CLASS}.${TRANS_OUT_CLASS} .${VOICE_TRANSLATE_RESULT_CLASS} { border-top-right-radius: 6px; }
      .${VOICE_TRANSLATE_WRAP_CLASS}.${TRANS_IN_CLASS} .${VOICE_TRANSLATE_RESULT_CLASS} { border-top-left-radius: 6px; }
    `;
    (document.head || document.documentElement).appendChild(style);
  };

  const getConversationMessageItems = () => ctx.getZaloConversationMessageItems?.() || [];

  const getMsgItemText = (messageItem) => {
    const textEl = ctx.getMsgItemTextEl?.(messageItem);
    return String(textEl?.textContent || '').trim();
  };

  const getMsgItemImage = (messageItem) => ctx.getMsgItemImage?.(messageItem) || null;
  const isMsgItemImage = (messageItem) => !!getMsgItemImage(messageItem);
  const isMsgItemVoice = (messageItem) => !!ctx.isMsgItemVoice?.(messageItem);
  const getMsgItemVoiceEl = (messageItem) => ctx.getMsgItemVoiceEl?.(messageItem) || null;

  const extractImageTranslatedText = (value) => {
    if (value == null) return '';
    if (typeof value === 'string') {
      const text = value.trim();
      if (text.startsWith('{') || text.startsWith('[')) {
        try {
          return extractImageTranslatedText(JSON.parse(text));
        } catch (_) {}
      }
      return text;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        const text = extractImageTranslatedText(item);
        if (text) return text;
      }
      return '';
    }
    if (typeof value === 'object') {
      const keys = [
        'translatedContent',
        'translatedText',
        'sumDst',
        'source',
        'data',
        'raw',
        'translation',
        'targetText',
        'text',
        'result',
        'content',
        'dst',
      ];
      for (const key of keys) {
        const text = extractImageTranslatedText(value[key]);
        if (text) return text;
      }
    }
    return '';
  };

  const waitForImageReady = (imageEl, timeoutMs = 15000) =>
    new Promise((resolve, reject) => {
      if (!imageEl) {
        reject(new Error('图片元素不存在'));
        return;
      }
      const isReady = () =>
        imageEl.complete && Number(imageEl.naturalWidth || 0) > 0 && Number(imageEl.naturalHeight || 0) > 0;
      if (isReady()) {
        resolve(imageEl);
        return;
      }
      let settled = false;
      const finish = (fn) => {
        if (settled) return;
        settled = true;
        cleanup();
        fn();
      };
      let timer;
      let pollTimer;
      const cleanup = () => {
        imageEl.removeEventListener('load', onLoad);
        imageEl.removeEventListener('error', onError);
        if (timer) window.clearTimeout(timer);
        if (pollTimer) window.clearInterval(pollTimer);
      };
      const onLoad = () => {
        if (isReady()) finish(() => resolve(imageEl));
      };
      const onError = () => finish(() => reject(new Error('图片加载失败')));
      timer = window.setTimeout(() => finish(() => reject(new Error('图片加载超时'))), timeoutMs);
      imageEl.addEventListener('load', onLoad);
      imageEl.addEventListener('error', onError);
      pollTimer = window.setInterval(() => {
        if (isReady()) finish(() => resolve(imageEl));
      }, 200);
    });

  const blobToDataUrl = (blob) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('读取图片数据失败'));
      reader.readAsDataURL(blob);
    });

  const getImageDataUrlForTranslate = async (imageEl) => {
    await waitForImageReady(imageEl);
    const src = String(imageEl?.currentSrc || imageEl?.src || imageEl?.getAttribute?.('src') || '').trim();
    if (src.startsWith('data:image/')) return src;

    if (src) {
      try {
        const sessionRes = await ctx.invokeWithPlatform('session-image-to-data-url', { url: src });
        if (sessionRes?.success && String(sessionRes.dataUrl || '').startsWith('data:image/')) {
          return String(sessionRes.dataUrl);
        }
      } catch (error) {
        console.warn('[Zalo图片翻译] session 下载图片失败，尝试页面降级:', error);
      }

      try {
        const res = await fetch(src, { credentials: 'include' });
        if (res?.ok) {
          const blob = await res.blob();
          if (blob?.size > 0) return await blobToDataUrl(blob);
        }
      } catch (error) {
        console.warn('[Zalo图片翻译] fetch 图片数据失败，尝试截图:', error);
      }
    }

    const captureTarget =
      imageEl.closest?.('.chatImageMessage--audit, .img-msg-v2__bub, .img-center-box') ||
      imageEl.parentElement ||
      imageEl;
    if (typeof window.html2canvas === 'function' && captureTarget) {
      try {
        const canvas = await window.html2canvas(captureTarget, {
          useCORS: true,
          allowTaint: true,
          backgroundColor: null,
          scale: 2,
          logging: false,
          onclone: (clonedDoc) => {
            clonedDoc
              .querySelectorAll?.(
                `[${IMAGE_TRANSLATE_WRAP_ATTR}="1"], [${TRANS_BLOCK_ATTR}="1"], .${TRANS_CLASS}`,
              )
              .forEach((node) => {
                node.style.display = 'none';
              });
          },
        });
        const dataUrl = canvas.toDataURL('image/png', 0.92);
        if (dataUrl && dataUrl.length > 200) return dataUrl;
      } catch (error) {
        console.warn('[Zalo图片翻译] html2canvas 截图失败，尝试直接 canvas:', error);
      }
    }

    const width = Number(imageEl.naturalWidth || imageEl.getAttribute?.('width') || imageEl.clientWidth || 0);
    const height = Number(imageEl.naturalHeight || imageEl.getAttribute?.('height') || imageEl.clientHeight || 0);
    if (!width || !height) throw new Error('图片尺寸为空，无法翻译');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const canvasCtx = canvas.getContext('2d');
    canvasCtx.drawImage(imageEl, 0, 0, width, height);
    return canvas.toDataURL('image/png', 0.92);
  };

  const insertNodeAfter = (anchor, node) => {
    if (!anchor?.parentElement || !node) return false;
    const parent = anchor.parentElement;
    if (anchor.nextSibling) parent.insertBefore(node, anchor.nextSibling);
    else parent.appendChild(node);
    return true;
  };

  const findMediaTranslateMountPoint = (messageItem, anchorEl) => {
    const mediaHost =
      anchorEl?.closest?.(
        '.chatImageMessage--audit, [data-id="div_SentMsg_Photo"], [data-id="div_LastSentMsg_Photo"], .photo-message-v2, .img-msg-v2, .voice-message-old, [id^="voice-mCntr_"]',
      ) ||
      anchorEl?.closest?.('.img-msg-v2__bub, .voice-message-normal-old') ||
      anchorEl;
    const contentRender =
      messageItem.querySelector('.message-content-render') ||
      mediaHost?.closest('.message-content-render') ||
      messageItem.querySelector('.message-content-wrapper');
    const sendTimeWrapper =
      contentRender?.querySelector('.message-content-send-time-wrapper') ||
      messageItem.querySelector('.message-content-send-time-wrapper');
    return { mediaHost, contentRender, sendTimeWrapper };
  };

  const mountWrapperAfterSendTimeUi = (messageItem, anchorEl, wrapper) => {
    if (!messageItem || !anchorEl || !wrapper) return;
    try {
      const { mediaHost, contentRender, sendTimeWrapper } = findMediaTranslateMountPoint(messageItem, anchorEl);
      const isVoiceWrap = wrapper.hasAttribute(VOICE_TRANSLATE_WRAP_ATTR);
      wrapper.style.marginTop = isVoiceWrap ? '13px' : '10px';
      if (!isVoiceWrap) {
        const width = Math.round(
          mediaHost?.getBoundingClientRect?.().width ||
            anchorEl?.getBoundingClientRect?.().width ||
            Number(anchorEl?.getAttribute?.('width') || 0),
        );
        if (width > 0) wrapper.style.maxWidth = `${Math.min(width, IMAGE_TRANSLATE_MAX_WIDTH)}px`;
      }

      if (sendTimeWrapper && messageItem.contains(sendTimeWrapper) && insertNodeAfter(sendTimeWrapper, wrapper)) {
        return;
      }
      if (contentRender && messageItem.contains(contentRender)) {
        contentRender.appendChild(wrapper);
        return;
      }
    } catch (_) {}
    const host = resolveMessageTranslationHost(messageItem);
    if (host) host.appendChild(wrapper);
  };

  const mountWrapperAfterImageUi = (messageItem, imageEl, wrapper) => {
    if (!messageItem || !imageEl || !wrapper) return;
    mountWrapperAfterSendTimeUi(messageItem, imageEl, wrapper);
  };

  const repositionImageTranslateWrapper = (messageItem, imageEl) => {
    const wrapper = messageItem.querySelector(`[${IMAGE_TRANSLATE_WRAP_ATTR}="1"]`);
    if (wrapper && imageEl) mountWrapperAfterSendTimeUi(messageItem, imageEl, wrapper);
  };

  const getVoicePcmPayloadForTranslate = async (messageItem) => {
    if (typeof window.__zaloVoiceSetTranslateTarget === 'function') {
      window.__zaloVoiceSetTranslateTarget(messageItem);
    }

    const voiceOpts = { triggerPlay: true, pauseAfterCapture: true, timeoutMs: 8000 };

    if (typeof window.getZaloVoicePcmForMessageItem === 'function') {
      const pcm = await window.getZaloVoicePcmForMessageItem(messageItem, voiceOpts);
      if (pcm?.pcmBase64) {
        return {
          audioData: pcm.pcmBase64,
          format: 'pcm',
          rate: pcm.targetSampleRate || 16000,
        };
      }
    }

    let blob = null;
    if (typeof window.getZaloVoiceBlobForMessageItem === 'function') {
      blob = await window.getZaloVoiceBlobForMessageItem(messageItem, voiceOpts);
    } else {
      const blobUrl = String(ctx.getZaloVoiceBlobUrl?.(messageItem) || '').trim();
      if (blobUrl) {
        const res = await fetch(blobUrl, { credentials: 'include' });
        if (res?.ok) blob = await res.blob();
      }
    }

    if (blob instanceof Blob && blob.size) {
      const convert = window.convertZaloVoiceBlobToPcm || window.convertWAVoiceBlobToPcm;
      if (!convert) throw new Error('PCM 转码器未就绪');
      const pcm = await convert(blob);
      return {
        audioData: pcm.pcmBase64,
        format: 'pcm',
        rate: pcm.targetSampleRate || 16000,
      };
    }

    throw new Error('未找到可读取的语音数据，请先播放该语音后重试');
  };

  const ensureMsgItemTranslateVoice = (messageItem) => {
    if (!messageItem || !messageItem.isConnected) return;
    if (!isMsgItemVoice(messageItem)) return;

    const voiceEl = getMsgItemVoiceEl(messageItem);
    if (!voiceEl) return;

    const existing = messageItem.querySelector(`[${VOICE_TRANSLATE_WRAP_ATTR}="1"]`);
    if (existing) {
      mountWrapperAfterSendTimeUi(messageItem, voiceEl, existing);
      return;
    }

    const direction = ctx.getMessageDirection?.(messageItem) === 'outgoing' ? 'outgoing' : 'incoming';
    const dirClass = direction === 'outgoing' ? TRANS_OUT_CLASS : TRANS_IN_CLASS;
    const wrapper = document.createElement('div');
    wrapper.className = `${VOICE_TRANSLATE_WRAP_CLASS} ${dirClass}`;
    wrapper.setAttribute(VOICE_TRANSLATE_WRAP_ATTR, '1');

    const retryLine = document.createElement('div');
    retryLine.className = VOICE_TRANSLATE_ROW_CLASS;

    const retryBtn = document.createElement('button');
    retryBtn.className = VOICE_TRANSLATE_BTN_CLASS;
    retryBtn.type = 'button';
    retryBtn.setAttribute(VOICE_TRANSLATE_BTN_ATTR, '1');
    retryBtn.innerHTML = MEDIA_TRANSLATE_BTN_SVG;
    retryBtn.title = '点击翻译语音';
    retryBtn.setAttribute('aria-label', '点击翻译语音');
    retryBtn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (retryBtn.disabled) return;
      const account = await ctx.fetchAccountInfo?.();
      if (account && Number(account.voiceTranslated) === 0) {
        window.electronAPI?.showNotification?.({
          message: '无语音翻译权限，请联系管理员开启',
          type: 'is-danger',
          duration: 1500,
        });
        return;
      }
      retryBtn.disabled = true;
      retryBtn.title = '正在翻译语音...';
      retryBtn.setAttribute('aria-label', '正在翻译语音...');

      let resultLine = wrapper.querySelector(`[${VOICE_TRANSLATE_RESULT_ATTR}="1"]`);
      if (!resultLine) {
        resultLine = document.createElement('div');
        resultLine.className = VOICE_TRANSLATE_RESULT_CLASS;
        resultLine.setAttribute(VOICE_TRANSLATE_RESULT_ATTR, '1');
        wrapper.appendChild(resultLine);
      }
      resultLine.textContent = '正在识别语音并翻译...';

      try {
        const { audioData, format, rate } = await getVoicePcmPayloadForTranslate(messageItem);
        const messageId = String(
          (typeof window.getZaloVoiceMessageId === 'function' && window.getZaloVoiceMessageId(messageItem)) ||
            messageItem.id ||
            messageItem.getAttribute?.('id') ||
            voiceEl.id ||
            '',
        ).trim();
        const res = await ctx.invokeWithPlatform('controller.translateWorkCtr.translateVoice', {
          audioData,
          format,
          rate,
          messageId,
          scene: 'receive',
          ...optionalSessionKeyPayload(),
        });
        if (!res?.success) throw new Error(res?.msg || '语音翻译失败');
        const translated = extractImageTranslatedText(res?.data);
        resultLine.textContent = translated || '语音翻译无返回';
      } catch (error) {
        console.error('[Zalo语音翻译] 翻译失败:', error);
        resultLine.textContent = `语音翻译失败：${error?.message || '服务异常'}`;
      } finally {
        retryBtn.title = '重新翻译语音';
        retryBtn.setAttribute('aria-label', '重新翻译语音');
        retryBtn.disabled = false;
        if (typeof window.stopZaloVoicePlaybackInItem === 'function') {
          window.stopZaloVoicePlaybackInItem(messageItem);
        }
      }
    });

    retryLine.appendChild(retryBtn);
    wrapper.appendChild(retryLine);
    mountWrapperAfterSendTimeUi(messageItem, voiceEl, wrapper);
  };

  const ensureMsgItemTranslateImage = (messageItem) => {
    if (!messageItem || !messageItem.isConnected) return;

    const imageEl = getMsgItemImage(messageItem);
    if (!imageEl) return;

    if (messageItem.querySelector(`[${IMAGE_TRANSLATE_BTN_ATTR}="1"]`)) {
      repositionImageTranslateWrapper(messageItem, imageEl);
      return;
    }
    if (imageEl.getAttribute?.(IMAGE_TRANSLATE_BOUND_ATTR) === '1') return;

    const photoHost = imageEl.closest(
      '.chatImageMessage--audit, [data-id="div_SentMsg_Photo"], [data-id="div_LastSentMsg_Photo"], .photo-message-v2, .img-msg-v2',
    );
    if (
      photoHost?.querySelector?.(
        `[${IMAGE_TRANSLATE_WRAP_ATTR}="1"], [${IMAGE_TRANSLATE_BTN_ATTR}="1"]`,
      )
    ) {
      repositionImageTranslateWrapper(messageItem, imageEl);
      return;
    }

    const direction = ctx.getMessageDirection?.(messageItem) === 'outgoing' ? 'outgoing' : 'incoming';
    const dirClass = direction === 'outgoing' ? TRANS_OUT_CLASS : TRANS_IN_CLASS;
    const wrapper = document.createElement('div');
    wrapper.className = `${IMAGE_TRANSLATE_WRAP_CLASS} ${dirClass}`;
    wrapper.setAttribute(IMAGE_TRANSLATE_WRAP_ATTR, '1');
    if (direction === 'outgoing') {
      wrapper.style.marginLeft = 'auto';
      wrapper.style.alignSelf = 'flex-end';
    }

    const retryLine = document.createElement('div');
    retryLine.className = IMAGE_TRANSLATE_ROW_CLASS;

    const retryBtn = document.createElement('button');
    retryBtn.className = IMAGE_TRANSLATE_BTN_CLASS;
    retryBtn.type = 'button';
    retryBtn.setAttribute(IMAGE_TRANSLATE_BTN_ATTR, '1');
    retryBtn.innerHTML = MEDIA_TRANSLATE_BTN_SVG;
    retryBtn.title = '点击翻译图片';
    retryBtn.setAttribute('aria-label', '点击翻译图片');
    retryBtn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (retryBtn.disabled) return;
      const account = await ctx.fetchAccountInfo?.();
      if (account && Number(account.imageTranslated) === 0) {
        window.electronAPI?.showNotification?.({
          message: '无图片翻译权限，请联系管理员开启',
          type: 'is-danger',
          duration: 1500,
        });
        return;
      }
      retryBtn.disabled = true;
      retryBtn.title = '正在翻译图片...';
      retryBtn.setAttribute('aria-label', '正在翻译图片...');

      let resultLine = wrapper.querySelector(`[${IMAGE_TRANSLATE_RESULT_ATTR}="1"]`);
      if (!resultLine) {
        resultLine = document.createElement('div');
        resultLine.className = IMAGE_TRANSLATE_RESULT_CLASS;
        resultLine.setAttribute(IMAGE_TRANSLATE_RESULT_ATTR, '1');
        wrapper.appendChild(resultLine);
      }
      resultLine.textContent = '正在等待图片加载并翻译...';

      try {
        const imageData = await getImageDataUrlForTranslate(imageEl);
        const messageId = String(
          messageItem.id ||
            messageItem.getAttribute?.('id') ||
            photoHost?.getAttribute?.('data-qid') ||
            imageEl.id ||
            '',
        ).trim();
        const res = await ctx.invokeWithPlatform('controller.translateWorkCtr.translateImage', {
          imageData,
          messageId,
          ...optionalSessionKeyPayload(),
        });
        if (!res?.success) throw new Error(res?.msg || '图片翻译失败');
        const translated = extractImageTranslatedText(res?.data);
        resultLine.textContent = translated || '图片翻译无返回';
      } catch (error) {
        console.error('[Zalo图片翻译] 翻译失败:', error);
        resultLine.textContent = `图片翻译失败：${error?.message || '服务异常'}`;
      } finally {
        retryBtn.title = '重新翻译图片';
        retryBtn.setAttribute('aria-label', '重新翻译图片');
        retryBtn.disabled = false;
      }
    });

    retryLine.appendChild(retryBtn);
    wrapper.appendChild(retryLine);
    imageEl.setAttribute(IMAGE_TRANSLATE_BOUND_ATTR, '1');
    mountWrapperAfterImageUi(messageItem, imageEl, wrapper);
  };

  const buildMessageKey = (messageItem, toLang) => {
    const indexWrap = messageItem?.closest?.('[data-index]') || messageItem?.closest?.('[data-id]') || messageItem;
    // 获取相对唯一的属性以避免错位
    const index = String(indexWrap?.getAttribute('data-index') || indexWrap?.getAttribute('data-id') || indexWrap?.getAttribute('class') || '').trim();
    const source = getMsgItemText(messageItem);
    return `${ctx.getContent_ChatId_CurrentChat?.() || ''}|${index}|${toLang}|${source}`;
  };

  const resolveMessageTranslationHost = (messageItem) =>
    ctx.getMsgItemTextEl?.(messageItem)?.parentElement || messageItem;

  const mountTranslationBlock = (messageItem, host, wrapper) => {
    const textWrap = ctx.getMsgItemTextEl?.(messageItem);
    if (textWrap?.parentElement) {
      textWrap.parentElement.appendChild(wrapper);
      return;
    }
    host.appendChild(wrapper);
  };

  const removeTranslationBlock = (messageItem) => {
    messageItem?.querySelectorAll?.(`[${TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node.remove());
  };

  const insertTranslationBlock = (messageItem, host, realText, messageKey) => {
    const direction = ctx.getMessageDirection?.(messageItem) === 'outgoing' ? 'outgoing' : 'incoming';
    const wrapper = document.createElement('div');
    wrapper.setAttribute(TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(TRANS_KEY_ATTR, messageKey);
    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${direction === 'outgoing' ? TRANS_OUT_CLASS : TRANS_IN_CLASS}`;
    line.textContent = realText;
    wrapper.appendChild(line);
    mountTranslationBlock(messageItem, host, wrapper);
  };

  const insertRetryBlock = (messageItem, host, messageKey, reasonText = '') => {
    const direction = ctx.getMessageDirection?.(messageItem) === 'outgoing' ? 'outgoing' : 'incoming';
    const wrapper = document.createElement('div');
    wrapper.setAttribute(TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(TRANS_KEY_ATTR, messageKey);
    const line = document.createElement('div');
    line.className = `${TRANS_CLASS} ${RETRY_CLASS}`;
    line.style.justifyContent = direction === 'outgoing' ? 'flex-end' : 'flex-start';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = RETRY_BTN_CLASS;
    btn.textContent = '翻译';
    btn.title = reasonText ? `${reasonText}，点击重试` : '点击翻译';
    btn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (translationPendingKeys.has(messageKey)) return;
      removeTranslationBlock(messageItem);
      await renderMessageTranslationLine(messageItem, { force: true }).catch(() => {});
    });
    line.appendChild(btn);
    wrapper.appendChild(line);
    mountTranslationBlock(messageItem, host, wrapper);
  };

  const invokeNormalTranslate = async (content) =>
    ctx.invokeWithPlatform('controller.translateWorkCtr.normalTranslate', {
      content,
      scene: 'receive',
      ...optionalSessionKeyPayload(),
    });

  const renderMessageTranslationLine = async (messageItem, options = {}) => {
    if (!messageItem || !document.contains(messageItem)) return;

    const imageBubble = isMsgItemImage(messageItem);
    const voiceBubble = isMsgItemVoice(messageItem);
    if (options.force) {
      removeTranslationBlock(messageItem);
      messageItem.querySelectorAll(`[${IMAGE_TRANSLATE_WRAP_ATTR}="1"]`).forEach((node) => node.remove());
      messageItem.querySelectorAll(`[${VOICE_TRANSLATE_WRAP_ATTR}="1"]`).forEach((node) => node.remove());
      messageItem
        .querySelectorAll(`img[${IMAGE_TRANSLATE_BOUND_ATTR}]`)
        .forEach((img) => img.removeAttribute(IMAGE_TRANSLATE_BOUND_ATTR));
    } else if (messageItem.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`) && !imageBubble && !voiceBubble) {
      return;
    }

    if (voiceBubble) {
      ensureMsgItemTranslateVoice(messageItem);
    } else if (imageBubble) {
      ensureMsgItemTranslateImage(messageItem);
    }

    const sourceText = getMsgItemText(messageItem);
    if (!sourceText || ctx.shouldSkipMessageText?.(sourceText)) return;

    const messageKey = buildMessageKey(messageItem, currentTargetLang);
    messageItem.setAttribute(TRANS_KEY_ATTR, messageKey);
    const host = resolveMessageTranslationHost(messageItem);
    if (!host) return;

    const direction = ctx.getMessageDirection?.(messageItem) === 'outgoing' ? 'outgoing' : 'incoming';
    if (direction === 'outgoing') {
      const originalText = getSentOriginalTextFromMemory(sourceText);
      if (originalText) {
        translationResultCache.set(messageKey, originalText);
        completedTranslationKeys.add(messageKey);
        messageItem.setAttribute(TRANS_DONE_ATTR, '1');
        insertTranslationBlock(messageItem, host, originalText, messageKey);
        return;
      }
    }

    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) return;

    if (completedTranslationKeys.has(messageKey) && translationResultCache.has(messageKey)) {
      const cached = String(translationResultCache.get(messageKey) || '').trim();
      if (cached && document.contains(messageItem)) {
        messageItem.setAttribute(TRANS_DONE_ATTR, '1');
        insertTranslationBlock(messageItem, host, cached, messageKey);
      }
      return;
    }

    if (translationPendingKeys.has(messageKey)) return;
    translationPendingKeys.add(messageKey);
    const myEpoch = translateEpoch;
    try {
      const res = await invokeNormalTranslate(sourceText);
      if (myEpoch !== translateEpoch) return;
      const translated = String(res?.data?.translatedContent || '').trim();
      if (!res?.success || !translated) {
        if (!document.contains(messageItem) || messageItem.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;
        insertRetryBlock(messageItem, host, messageKey, res?.msg || '翻译失败');
        return;
      }
      if (!document.contains(messageItem) || messageItem.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;
      translationResultCache.set(messageKey, translated);
      completedTranslationKeys.add(messageKey);
      messageItem.setAttribute(TRANS_DONE_ATTR, '1');
      insertTranslationBlock(messageItem, host, translated, messageKey);
    } catch (err) {
      console.error('[Zalo_3_MsgListTranslate] message translation:', err);
      if (!document.contains(messageItem) || messageItem.querySelector(`[${TRANS_BLOCK_ATTR}="1"]`)) return;
      insertRetryBlock(messageItem, host, messageKey, '翻译异常');
    } finally {
      translationPendingKeys.delete(messageKey);
    }
  };

  const renderTranslationUiForMessages = (options = {}) => {
    ensureMessageTranslationStyle();
    getConversationMessageItems().forEach((item) => {
      renderMessageTranslationLine(item, { force: !!options.force }).catch(() => {});
    });
  };

  const resetTranslationStateForConversationSwitch = () => {
    translateEpoch += 1;
    translateConfigNewCache = null;
    translateConfigNewCacheSessionKey = '';
    completedTranslationKeys.clear();
    translationResultCache.clear();
    translationPendingKeys.clear();
    clearRenderedTranslations();
    document
      .querySelectorAll(`.chat-message[${TRANS_DONE_ATTR}], .chat-message[${TRANS_KEY_ATTR}]`)
      .forEach((node) => {
        node.removeAttribute(TRANS_DONE_ATTR);
        node.removeAttribute(TRANS_KEY_ATTR);
      });
    langHydratePromise = hydrateTargetLangFromConfig().catch(() => currentTargetLang);
  };

  const clearRenderedTranslations = () => {
    document
      .querySelectorAll(
        `[${TRANS_BLOCK_ATTR}="1"], [${IMAGE_TRANSLATE_WRAP_ATTR}="1"], [${VOICE_TRANSLATE_WRAP_ATTR}="1"]`,
      )
      .forEach((node) => node.remove());
    document.querySelectorAll(`img[${IMAGE_TRANSLATE_BOUND_ATTR}]`).forEach((img) => {
      img.removeAttribute(IMAGE_TRANSLATE_BOUND_ATTR);
    });
  };

  const onTranslateConfigNewUpdated = async () => {
    const toLang = await hydrateTargetLangFromConfig().catch(() => currentTargetLang);
    if (toLang === lastToLang) return;
    lastToLang = toLang;
    translateEpoch += 1;
    completedTranslationKeys.clear();
    translationResultCache.clear();
    translationPendingKeys.clear();
    clearRenderedTranslations();
    renderTranslationUiForMessages();
  };

  const setupMessageTranslationUi = () => {
    if (window._state_zalo_?.msgTranslationUiStarted) return;
    (window._state_zalo_ = window._state_zalo_ || {}).msgTranslationUiStarted = true;

    let scheduled = false;
    let observedRoot = null;
    const run = (options = {}) => {
      const render = () => renderTranslationUiForMessages(options);
      if (langHydratePromise) {
        langHydratePromise.then(() => render()).catch(() => render());
      } else {
        render();
      }
    };
    const scheduleRun = (options = {}) => {
      if (scheduled) return;
      scheduled = true;
      window.setTimeout(() => {
        scheduled = false;
        run(options);
      }, 500);
    };

    const listRoot = () =>
      document.querySelector('#messageViewScroll') ||
      document.querySelector('#messageView') ||
      document.querySelector('#messageViewContainer');

    const isMessageListMutationTarget = (targetEl) => {
      if (!targetEl) return false;
      if (targetEl.closest?.(`[${TRANS_BLOCK_ATTR}="1"]`)) return false;
      if (targetEl.closest?.(`[${IMAGE_TRANSLATE_WRAP_ATTR}="1"]`)) return false;
      if (targetEl.closest?.(`[${VOICE_TRANSLATE_WRAP_ATTR}="1"]`)) return false;
      return !!(
        targetEl.closest?.('#messageViewScroll') ||
        targetEl.closest?.('#messageView') ||
        targetEl.closest?.('#messageViewContainer') ||
        targetEl.closest?.('.chat-message')
      );
    };

    const observer = new MutationObserver((mutations) => {
      let shouldRun = false;
      for (const mutation of mutations) {
        const targetEl = mutation.target instanceof Element ? mutation.target : mutation.target?.parentElement;
        if (!isMessageListMutationTarget(targetEl)) continue;
        shouldRun = true;
        break;
      }
      if (shouldRun) scheduleRun();
    });

    const bindObserver = () => {
      const root = listRoot();
      if (!root) {
        window.setTimeout(bindObserver, 800);
        return;
      }
      if (root !== observedRoot) {
        observer.disconnect();
        observedRoot = root;
        observer.observe(root, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['src'],
        });
      }
    };

    const onConversationChanged = () => {
      resetTranslationStateForConversationSwitch();
      bindObserver();
      window.setTimeout(() => run({ force: true }), 250);
      window.setTimeout(() => run({ force: true }), 900);
      window.setTimeout(() => run({ force: true }), 1800);
    };

    run();
    bindObserver();
    ctx.addEventListenerOnConversationChange?.(onConversationChanged);
    ctx.addEventListenerOnRouteChange?.(() => {
      resetTranslationStateForConversationSwitch();
      bindObserver();
      window.setTimeout(() => run({ force: true }), 250);
    });
    window.addEventListener('chat365-zalo-sent-original-cache-updated', () => scheduleRun());
  };

  try {
    ctx.ipc.on('translate-config-updated', (_event, payload) => {
      if (String(payload?.platform || '').trim().toLowerCase() !== ctx.getPlatform()) return;
      if (payload?.type !== 'translateConfigNew') return;
      translateConfigNewCache = null;
      translateConfigNewCacheSessionKey = '';
      onTranslateConfigNewUpdated().catch(() => {});
    });
  } catch (_) {}

  langHydratePromise = hydrateTargetLangFromConfig().catch(() => currentTargetLang);

  ctx.setupMessageTranslationUi = setupMessageTranslationUi;
})();
