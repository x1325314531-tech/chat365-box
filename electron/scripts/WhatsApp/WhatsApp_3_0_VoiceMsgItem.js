/**
 * WhatsApp 语音 Blob 拦截：SCRM_BLOB_MAP + 播放关联 messageId（对齐 FaceBook_3_0 / whatsAppV1 媒体拦截）。
 */
(() => {
  if (window.__waVoiceHookReady) return;
  window.__waVoiceHookReady = true;

  const MAX_BLOB_MAP = 150;
  const ACTIVE_TTL_MS = 20000;
  const VOICE_PLAY_SELECTOR =
    '[aria-label="Play voice message"], [aria-label="播放语音消息"], [aria-label="Pause voice message"], [aria-label="暂停语音消息"], [data-testid="ptt-play"], [data-testid="ptt-status"], span[data-icon="audio-play"], span[data-icon="audio-pause"]';

  const log = (...args) => console.log('[WA_VOICE]', ...args); 
  const warn = (...args) => console.warn('[WA_VOICE]', ...args);
  const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

  const isAudioBlob = (blob, url = '') => {
    const type = String(blob?.type || '').toLowerCase();
    if (type.includes('audio') || type.includes('ogg') || type.includes('opus') || type.includes('mpeg')) return true;
    return String(url || '').startsWith('blob:');
  };

  const getMessageItemFromNode = (node) =>
    node?.closest?.('[data-id]') || node?.closest?.('[data-testid^="conv-msg-"]') || null;

  const getMessageIdFromItem = (messageItem) =>
    String(messageItem?.getAttribute?.('data-id') || messageItem?.getAttribute?.('data-testid') || '').trim();

  const isVoiceMessageItem = (messageItem) =>
    !!messageItem?.querySelector?.(
      '[aria-label="Voice message"], [aria-label="Play voice message"], [data-testid="ptt-status"], [aria-label="Voice note progress slider"]',
    );

  const state = (window.__waVoiceState = window.__waVoiceState || {
    current: null,
    audioByMessageId: new Map(),
    silentCaptureMessageId: '',
  });

  const isSilentCaptureFor = (messageId) => {
    const id = String(messageId || '').trim();
    return !!id && state.silentCaptureMessageId === id;
  };

  const setCurrentTarget = (messageId, messageItem, reason) => {
    const id = String(messageId || '').trim();
    if (!id) return null;
    state.current = { messageId: id, messageItem, reason, at: Date.now() };
    return state.current;
  };

  const getActiveTarget = () => {
    if (!state.current) return null;
    if (Date.now() - state.current.at > ACTIVE_TTL_MS) return null;
    return state.current;
  };

  const rememberAudioEntry = (messageId, blob, detail = {}) => {
    const id = String(messageId || '').trim();
    if (!id || !(blob instanceof Blob)) return null;
    const entry = {
      messageId: id,
      blob,
      blobUrl: detail.blobUrl || '',
      contentType: detail.contentType || blob.type || 'application/octet-stream',
      size: Number(blob.size || 0),
      source: detail.source || 'unknown',
      createdAt: Date.now(),
    };
    state.audioByMessageId.set(id, entry);
    if (isSilentCaptureFor(id) && state.current?.messageItem) {
      queueMicrotask(() => stopVoicePlaybackInItem(state.current.messageItem));
    }
    return entry;
  };

  const bindBlobUrlToCurrentMessage = (blobUrl, source) => {
    const active = getActiveTarget();
    if (!active?.messageId || !blobUrl) return null;
    const blob = window.SCRM_BLOB_MAP?.get(blobUrl);
    if (!blob) return null;
    return rememberAudioEntry(active.messageId, blob, { blobUrl, source });
  };

  if (!window.SCRM_BLOB_MAP) {
    window.SCRM_BLOB_MAP = new Map();
    const originalCreateObjectURL = window.URL.createObjectURL;
    const originalRevokeObjectURL = window.URL.revokeObjectURL;

    window.URL.createObjectURL = function createObjectURLHook(obj) {
      const url = originalCreateObjectURL.call(window.URL, obj);
      try {
        if (obj instanceof Blob && (obj.type.includes('audio') || obj.type.includes('image') || obj.type.includes('ogg'))) {
          if (window.SCRM_BLOB_MAP.size >= MAX_BLOB_MAP) {
            const oldestKey = window.SCRM_BLOB_MAP.keys().next().value;
            window.SCRM_BLOB_MAP.delete(oldestKey);
          }
          window.SCRM_BLOB_MAP.set(url, obj);
          if (isAudioBlob(obj, url)) {
            const active = getActiveTarget();
            if (active?.messageId) rememberAudioEntry(active.messageId, obj, { blobUrl: url, source: 'URL.createObjectURL' });
          }
        }
      } catch (error) {
        warn('createObjectURL hook failed:', error);
      }
      return url;
    };

    window.URL.revokeObjectURL = function revokeObjectURLHook(url) {
      try {
        if (window.SCRM_BLOB_MAP.has(url)) window.SCRM_BLOB_MAP.delete(url);
      } catch (_) {}
      return originalRevokeObjectURL.call(window.URL, url);
    };
  }

  const originalMediaPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function mediaPlayHook() {
    const src = String(this.currentSrc || this.src || '').trim();
    const active = getActiveTarget();
    const silent = src.startsWith('blob:') && active?.messageId && isSilentCaptureFor(active.messageId);

    if (src.startsWith('blob:')) {
      bindBlobUrlToCurrentMessage(src, 'HTMLMediaElement.play');
      try {
        window.dispatchEvent(new CustomEvent('scrm-audio-play-triggered', { detail: { url: src } }));
      } catch (_) {}
    }

    if (silent) {
      stopVoicePlaybackInItem(active.messageItem);
      return Promise.resolve();
    }
    return originalMediaPlay.apply(this, arguments);
  };

  const onVoiceUiPointer = (event) => {
    const control = event?.target?.closest?.(VOICE_PLAY_SELECTOR);
    if (!control) return;
    const messageItem = getMessageItemFromNode(control);
    if (!messageItem || !isVoiceMessageItem(messageItem)) return;
    const messageId = getMessageIdFromItem(messageItem);
    if (!messageId) return;
    setCurrentTarget(messageId, messageItem, event.type);
  };

  document.addEventListener('pointerdown', onVoiceUiPointer, true);
  document.addEventListener('mousedown', onVoiceUiPointer, true);
  document.addEventListener('click', onVoiceUiPointer, true);

  const getMessageItemById = (messageId) => {
    const id = String(messageId || '').trim();
    if (!id) return null;
    try {
      const escaped = window.CSS?.escape ? window.CSS.escape(id) : id.replace(/"/g, '\\"');
      return (
        document.querySelector(`[data-id="${escaped}"]`) ||
        document.querySelector(`[data-testid="${escaped}"]`)
      );
    } catch (_) {
      return (
        Array.from(document.querySelectorAll('[data-id], [data-testid^="conv-msg-"]')).find(
          (node) => getMessageIdFromItem(node) === id,
        ) || null
      );
    }
  };

  const triggerVoicePlay = (messageItem) => {
    if (!messageItem) return false;
    const btn =
      messageItem.querySelector('[aria-label="Play voice message"]') ||
      messageItem.querySelector('[aria-label="播放语音消息"]') ||
      messageItem.querySelector('[data-testid="ptt-play"]') ||
      messageItem.querySelector('[data-testid="ptt-status"] [role="button"]') ||
      messageItem.querySelector('span[data-icon="audio-play"]')?.closest?.('[role="button"], button') ||
      messageItem.querySelector('[aria-label="Voice message"] [role="button"]');
    if (!btn?.click) return false;
    const messageId = getMessageIdFromItem(messageItem);
    if (messageId) setCurrentTarget(messageId, messageItem, 'triggerVoicePlay');
    btn.click();
    return true;
  };

  const stopVoicePlaybackInItem = (messageItem) => {
    if (!messageItem) return false;
    let stopped = false;
    messageItem.querySelectorAll('audio').forEach((audio) => {
      try {
        audio.pause();
        audio.currentTime = 0;
        stopped = true;
      } catch (_) {}
    });
    const pauseBtn =
      messageItem.querySelector('[aria-label="Pause voice message"]') ||
      messageItem.querySelector('[aria-label="暂停语音消息"]') ||
      messageItem.querySelector('span[data-icon="audio-pause"]')?.closest?.('[role="button"], button');
    if (pauseBtn?.click) {
      pauseBtn.click();
      stopped = true;
    }
    return stopped;
  };

  const beginSilentCapture = (messageId, messageItem) => {
    const id = String(messageId || '').trim();
    if (!id) return;
    state.silentCaptureMessageId = id;
    setCurrentTarget(id, messageItem, 'silent-capture');
  };

  const endSilentCapture = (messageId, messageItem) => {
    const id = String(messageId || '').trim();
    if (state.silentCaptureMessageId === id) state.silentCaptureMessageId = '';
    stopVoicePlaybackInItem(messageItem);
  };

  const readBlobFromMessageItem = (messageItem) => {
    if (!messageItem) return null;
    const messageId = getMessageIdFromItem(messageItem);
    if (messageId) {
      const cached = state.audioByMessageId.get(messageId);
      if (cached?.blob) return cached.blob;
    }
    const audio = messageItem.querySelector('audio');
    const src = String(audio?.currentSrc || audio?.src || '').trim();
    if (src.startsWith('blob:') && window.SCRM_BLOB_MAP?.has(src)) {
      const blob = window.SCRM_BLOB_MAP.get(src);
      if (messageId) rememberAudioEntry(messageId, blob, { blobUrl: src, source: 'audio.src' });
      return blob;
    }
    return null;
  };

  window.getWAVoiceEntryByMessageId = (messageId) => state.audioByMessageId.get(String(messageId || '').trim()) || null;

  window.__waVoiceSetTranslateTarget = (messageItem) => {
    if (!messageItem) return null;
    const messageId = getMessageIdFromItem(messageItem);
    if (!messageId) return null;
    return setCurrentTarget(messageId, messageItem, 'translate-button');
  };

  window.waitForWAVoiceBlob = async (messageId, options = {}) => {
    const id = String(messageId || '').trim();
    const messageItem = options.messageItem || getMessageItemById(id);
    const timeoutMs = Number(options.timeoutMs || 8000);
    const intervalMs = Number(options.intervalMs || 120);
    const useSilentCapture = options.silentCapture !== false;

    if (!id && !messageItem) throw new Error('语音消息标识为空');

    const existing = readBlobFromMessageItem(messageItem) || state.audioByMessageId.get(id)?.blob;
    if (existing) {
      if (options.pauseAfterCapture !== false) stopVoicePlaybackInItem(messageItem);
      return existing;
    }

    const captureId = id || getMessageIdFromItem(messageItem);
    if (useSilentCapture && captureId) beginSilentCapture(captureId, messageItem);
    else if (messageItem) setCurrentTarget(captureId, messageItem, 'waitForWAVoiceBlob');

    let playTriggered = false;
    const tryTriggerPlay = () => {
      if (playTriggered || options.triggerPlay === false) return;
      playTriggered = true;
      triggerVoicePlay(messageItem || getMessageItemById(id));
    };

    try {
      tryTriggerPlay();

      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        const blob =
          readBlobFromMessageItem(messageItem) ||
          state.audioByMessageId.get(captureId)?.blob ||
          null;
        if (blob) {
          stopVoicePlaybackInItem(messageItem);
          return blob;
        }
        if (!playTriggered && Date.now() - started > 300) tryTriggerPlay();
        await delay(intervalMs);
      }

      throw new Error('未找到可读取的语音数据，请先播放该语音后重试');
    } finally {
      if (useSilentCapture && captureId) endSilentCapture(captureId, messageItem);
      else if (options.pauseAfterCapture !== false) stopVoicePlaybackInItem(messageItem);
    }
  };

  window.getWAVoiceBlobForMessageItem = async (messageItem, options = {}) => {
    const messageId = getMessageIdFromItem(messageItem);
    const blobCached = readBlobFromMessageItem(messageItem);
    if (blobCached) {
      stopVoicePlaybackInItem(messageItem);
      return blobCached;
    }
    return window.waitForWAVoiceBlob(messageId, { messageItem, silentCapture: true, ...options });
  };

  window.stopWAVoicePlaybackInItem = stopVoicePlaybackInItem;

  /** OGG/Opus 等 → 16kHz PCM base64（与 FaceBook_3_0_VoiceMsgItem 一致，供 translateVoice 使用） */
  class WhatsAppAudioPcmConverter {
    static async toPcm(blob, options = {}) {
      const targetSampleRate = Number(options.sampleRate || 16000);
      const channels = Number(options.channels || 1);
      const sourceBuffer = await blob.arrayBuffer();
      const audioContext = new (window.AudioContext || window.webkitAudioContext)();
      if (audioContext.state === 'suspended') await audioContext.resume();
      const decodedBuffer = await audioContext.decodeAudioData(sourceBuffer.slice(0));
      const renderedBuffer = await this.resampleAudioBuffer(decodedBuffer, targetSampleRate, channels);
      const pcmArrayBuffer = this.audioBufferToPcm16(renderedBuffer, channels);
      return {
        pcmBlob: new Blob([pcmArrayBuffer], { type: 'audio/pcm' }),
        pcmArrayBuffer,
        pcmBase64: this.arrayBufferToBase64(pcmArrayBuffer),
        targetSampleRate: renderedBuffer.sampleRate,
        duration: renderedBuffer.duration,
        format: 's16le',
      };
    }

    static arrayBufferToBase64(buffer) {
      const bytes = new Uint8Array(buffer);
      const chunkSize = 0x8000;
      let binary = '';
      for (let i = 0; i < bytes.length; i += chunkSize) {
        const chunk = bytes.subarray(i, i + chunkSize);
        binary += String.fromCharCode.apply(null, chunk);
      }
      return window.btoa(binary);
    }

    static audioBufferToPcm16(audioBuffer, channels = 1) {
      const channelCount = Math.max(1, Math.min(channels, audioBuffer.numberOfChannels));
      const length = audioBuffer.length * channelCount;
      const pcm = new ArrayBuffer(length * 2);
      const view = new DataView(pcm);
      const sourceChannels = [];
      for (let ch = 0; ch < channelCount; ch += 1) {
        sourceChannels.push(audioBuffer.getChannelData(ch));
      }
      for (let i = 0; i < audioBuffer.length; i += 1) {
        for (let ch = 0; ch < channelCount; ch += 1) {
          const sample = Math.max(-1, Math.min(1, sourceChannels[ch][i] || 0));
          view.setInt16((i * channelCount + ch) * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        }
      }
      return pcm;
    }

    static async resampleAudioBuffer(audioBuffer, targetSampleRate, channels = 1) {
      if (!targetSampleRate || audioBuffer.sampleRate === targetSampleRate) return audioBuffer;
      const channelCount = Math.max(1, Math.min(channels, audioBuffer.numberOfChannels));
      const length = Math.ceil(audioBuffer.duration * targetSampleRate);
      const offlineContext = new OfflineAudioContext(channelCount, length, targetSampleRate);
      const source = offlineContext.createBufferSource();
      const outputBuffer = offlineContext.createBuffer(channelCount, audioBuffer.length, audioBuffer.sampleRate);
      for (let ch = 0; ch < channelCount; ch += 1) {
        outputBuffer.copyToChannel(audioBuffer.getChannelData(ch), ch);
      }
      source.buffer = outputBuffer;
      source.connect(offlineContext.destination);
      source.start(0);
      return offlineContext.startRendering();
    }
  }

  window.WhatsAppAudioPcmConverter = WhatsAppAudioPcmConverter;

  window.convertWAVoiceBlobToPcm = (blob, options) => {
    const Converter = window.WhatsAppAudioPcmConverter || window.FacebookAudioPcmConverter;
    if (!Converter?.toPcm) throw new Error('PCM 转码器未就绪');
    return Converter.toPcm(blob, options);
  };

  window.getWAVoicePcmForMessageItem = async (messageItem, options = {}) => {
    try {
      const blob = await window.getWAVoiceBlobForMessageItem(messageItem, {
        ...options,
        silentCapture: options.silentCapture !== false,
      });
      stopVoicePlaybackInItem(messageItem);
      if (!(blob instanceof Blob) || !blob.size) throw new Error('语音数据为空');
      return window.convertWAVoiceBlobToPcm(blob, options.pcmOptions || {});
    } finally {
      stopVoicePlaybackInItem(messageItem);
    }
  };

  log('WhatsApp voice blob hook ready');
})();
