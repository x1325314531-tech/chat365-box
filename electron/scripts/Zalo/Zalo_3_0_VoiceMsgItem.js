/**
 * Zalo 语音 Blob 拦截与 PCM 转码（供 Zalo_3_MsgListTranslate 调用 translateVoice）。
 * 语音条 DOM：.voice-message-normal-old 的 id 常为 blob:https://chat.zalo.me/...
 */
(() => {
  if (window.__zaloVoiceHookReady) return;
  window.__zaloVoiceHookReady = true;

  const MAX_BLOB_MAP = 150;
  const ACTIVE_TTL_MS = 20000;
  const VOICE_PLAY_SELECTOR =
    '.voice-message-normal-old__player-control-wrapper, .voice-message-normal-old__player-control-wrapper i';

  const log = (...args) => console.log('[ZALO_VOICE]', ...args);
  const warn = (...args) => console.warn('[ZALO_VOICE]', ...args);
  const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

  const state = (window.__zaloVoiceState = window.__zaloVoiceState || {
    current: null,
    audioByMessageId: new Map(),
    silentCaptureMessageId: '',
  });

  const getMessageItemFromNode = (node) =>
    node?.closest?.('.chat-message[data-component="bubble-message"], .chat-message.chat-message-v2') || null;

  const isVoiceMessageItem = (messageItem) =>
    !!messageItem?.querySelector?.('.voice-message-old, .voice-message-normal-old, [id^="voice-mCntr_"]');

  const getZaloVoiceMessageId = (messageItem) => {
    if (!messageItem) return '';
    return String(
      messageItem.id ||
        messageItem.getAttribute?.('id') ||
        messageItem.querySelector?.('[data-component="message-content-view"]')?.getAttribute?.('data-qid') ||
        messageItem.querySelector?.('[id^="voice-mCntr_"]')?.id ||
        '',
    ).trim();
  };

  const getZaloVoiceBlobUrlFromMessageItem = (messageItem) => {
    if (!messageItem) return '';
    const voiceEl = messageItem.querySelector('.voice-message-normal-old');
    const id = String(voiceEl?.id || voiceEl?.getAttribute?.('id') || '').trim();
    if (id.startsWith('blob:')) return id;
    const audio = messageItem.querySelector('audio');
    const src = String(audio?.currentSrc || audio?.src || audio?.getAttribute?.('src') || '').trim();
    if (src.startsWith('blob:')) return src;
    return '';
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
        if (obj instanceof Blob) {
          if (window.SCRM_BLOB_MAP.size >= MAX_BLOB_MAP) {
            const oldestKey = window.SCRM_BLOB_MAP.keys().next().value;
            window.SCRM_BLOB_MAP.delete(oldestKey);
          }
          window.SCRM_BLOB_MAP.set(url, obj);
          const type = String(obj.type || '').toLowerCase();
          if (type.includes('audio') || type.includes('ogg') || type.includes('opus') || type.includes('mpeg')) {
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
    if (src.startsWith('blob:')) {
      bindBlobUrlToCurrentMessage(src, 'HTMLMediaElement.play');
    }
    return originalMediaPlay.apply(this, arguments);
  };

  const stopZaloVoicePlaybackInItem = (messageItem) => {
    if (!messageItem) return false;
    let stopped = false;
    messageItem.querySelectorAll('audio').forEach((audio) => {
      try {
        audio.pause();
        audio.currentTime = 0;
        stopped = true;
      } catch (_) {}
    });
    return stopped;
  };

  const triggerZaloVoicePlay = (messageItem) => {
    if (!messageItem) return false;
    const btn =
      messageItem.querySelector('.voice-message-normal-old__player-control-wrapper') ||
      messageItem.querySelector('.voice-message-normal-old__player-control-wrapper i');
    if (!btn?.click) return false;
    const messageId = getZaloVoiceMessageId(messageItem);
    if (messageId) setCurrentTarget(messageId, messageItem, 'triggerZaloVoicePlay');
    btn.click();
    return true;
  };

  const onVoiceUiPointer = (event) => {
    const control = event?.target?.closest?.(VOICE_PLAY_SELECTOR);
    if (!control) return;
    const messageItem = getMessageItemFromNode(control);
    if (!messageItem || !isVoiceMessageItem(messageItem)) return;
    const messageId = getZaloVoiceMessageId(messageItem);
    if (!messageId) return;
    setCurrentTarget(messageId, messageItem, event.type);
    const blobUrl = getZaloVoiceBlobUrlFromMessageItem(messageItem);
    if (blobUrl && window.SCRM_BLOB_MAP?.has(blobUrl)) {
      rememberAudioEntry(messageId, window.SCRM_BLOB_MAP.get(blobUrl), { blobUrl, source: 'voice-id-map' });
    }
  };

  document.addEventListener('pointerdown', onVoiceUiPointer, true);
  document.addEventListener('mousedown', onVoiceUiPointer, true);
  document.addEventListener('click', onVoiceUiPointer, true);

  const fetchBlobFromUrl = async (blobUrl) => {
    const url = String(blobUrl || '').trim();
    if (!url.startsWith('blob:')) return null;
    if (window.SCRM_BLOB_MAP?.has(url)) return window.SCRM_BLOB_MAP.get(url);
    try {
      const res = await fetch(url, { credentials: 'include' });
      if (!res?.ok) return null;
      const blob = await res.blob();
      return blob?.size ? blob : null;
    } catch (error) {
      warn('fetch blob failed:', error);
      return null;
    }
  };

  const readBlobFromMessageItem = async (messageItem) => {
    if (!messageItem) return null;
    const messageId = getZaloVoiceMessageId(messageItem);
    if (messageId) {
      const cached = state.audioByMessageId.get(messageId);
      if (cached?.blob) return cached.blob;
    }
    const blobUrl = getZaloVoiceBlobUrlFromMessageItem(messageItem);
    if (blobUrl) {
      const blob = await fetchBlobFromUrl(blobUrl);
      if (blob) {
        if (messageId) rememberAudioEntry(messageId, blob, { blobUrl, source: 'voice-element-id' });
        return blob;
      }
    }
    const audio = messageItem.querySelector('audio');
    const src = String(audio?.currentSrc || audio?.src || '').trim();
    if (src.startsWith('blob:')) {
      const blob = window.SCRM_BLOB_MAP?.get(src) || (await fetchBlobFromUrl(src));
      if (blob && messageId) rememberAudioEntry(messageId, blob, { blobUrl: src, source: 'audio.src' });
      return blob || null;
    }
    return null;
  };

  window.__zaloVoiceSetTranslateTarget = (messageItem) => {
    if (!messageItem) return null;
    const messageId = getZaloVoiceMessageId(messageItem);
    if (!messageId) return null;
    return setCurrentTarget(messageId, messageItem, 'translate-button');
  };

  window.getZaloVoiceBlobUrlFromMessageItem = getZaloVoiceBlobUrlFromMessageItem;
  window.getZaloVoiceMessageId = getZaloVoiceMessageId;
  window.stopZaloVoicePlaybackInItem = stopZaloVoicePlaybackInItem;

  window.getZaloVoiceBlobForMessageItem = async (messageItem, options = {}) => {
    const messageId = getZaloVoiceMessageId(messageItem);
    const timeoutMs = Number(options.timeoutMs || 8000);
    const intervalMs = Number(options.intervalMs || 120);

    const existing = await readBlobFromMessageItem(messageItem);
    if (existing) {
      if (options.pauseAfterCapture !== false) stopZaloVoicePlaybackInItem(messageItem);
      return existing;
    }

    if (messageId) setCurrentTarget(messageId, messageItem, 'getZaloVoiceBlobForMessageItem');

    let playTriggered = false;
    const tryTriggerPlay = () => {
      if (playTriggered || options.triggerPlay === false) return;
      playTriggered = true;
      triggerZaloVoicePlay(messageItem);
    };

    tryTriggerPlay();
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const blob = await readBlobFromMessageItem(messageItem);
      if (blob) {
        stopZaloVoicePlaybackInItem(messageItem);
        return blob;
      }
      if (!playTriggered && Date.now() - started > 300) tryTriggerPlay();
      await delay(intervalMs);
    }

    throw new Error('未找到可读取的语音数据，请先播放该语音后重试');
  };

  class ZaloAudioPcmConverter {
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

  window.ZaloAudioPcmConverter = ZaloAudioPcmConverter;

  window.convertZaloVoiceBlobToPcm = (blob, options) => {
    const Converter =
      window.ZaloAudioPcmConverter || window.WhatsAppAudioPcmConverter || window.FacebookAudioPcmConverter;
    if (!Converter?.toPcm) throw new Error('PCM 转码器未就绪');
    return Converter.toPcm(blob, options);
  };

  window.getZaloVoicePcmForMessageItem = async (messageItem, options = {}) => {
    try {
      const blob = await window.getZaloVoiceBlobForMessageItem(messageItem, options);
      stopZaloVoicePlaybackInItem(messageItem);
      if (!(blob instanceof Blob) || !blob.size) throw new Error('语音数据为空');
      return window.convertZaloVoiceBlobToPcm(blob, options.pcmOptions || {});
    } finally {
      stopZaloVoicePlaybackInItem(messageItem);
    }
  };

  log('Zalo voice blob hook ready');
})();
