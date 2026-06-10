(() => {
  if (window.__fbAudioHookV2Ready) {
    console.log('[INSTAGRAM_AUDIO]', 'Instagram Audio Hook already ready');
    return;
  }
  window.__fbAudioHookV2Ready = true;
  const ctx = window.__chat365_instagram_ctx;

  const MAX_RECENT_BLOBS = 80;
  const ACTIVE_MESSAGE_TTL = 20000;
  const AUDIO_URL_RE = /\.(m4a|mp3|mp4|aac|ogg|oga|opus|webm)(\?|#|$)|voice|audio|audioclip|attachment|cdn\/v\/|fbcdn\.net/i;
  const AUDIO_CONTENT_TYPE_RE = /^(audio|video)\//i;

  // 默认禁止“播放即下载”。只有点击语音下载按钮时才调用手动下载方法。
  window.__fbAudioAutoDownload = false;
  if (typeof window.__fbAudioAutoConvertPcm !== 'boolean') {
    window.__fbAudioAutoConvertPcm = true;
  }

  const original = {
    fetch: window.fetch,
    createObjectURL: URL.createObjectURL,
    revokeObjectURL: URL.revokeObjectURL,
    xhrOpen: XMLHttpRequest.prototype.open,
    xhrSend: XMLHttpRequest.prototype.send,
    mediaPlay: HTMLMediaElement.prototype.play,
    createElement: document.createElement,
    audioCtor: window.Audio,
    appendBuffer: window.SourceBuffer?.prototype?.appendBuffer,
  };

  const state = (window.__fbAudioState = window.__fbAudioState || {
    current: null,
    audioByMessageId: new Map(),
    blobByUrl: new Map(),
    recentBlobs: [],
    mediaElements: new WeakSet(),
    sequence: 0,
  });

  window.__fbAudioMap = state.audioByMessageId;

  const log = (...args) => console.log('[INSTAGRAM_AUDIO]', ...args);
  const warn = (...args) => console.warn('[INSTAGRAM_AUDIO]', ...args);

  const now = () => Date.now();

  const normalizeUrl = (input) => {
    try {
      if (typeof input === 'string') return input;
      if (input instanceof URL) return input.href;
      if (input?.url) return String(input.url);
    } catch (_) {}
    return '';
  };

  const getMessageMeta = (msgNode) => ({
    messageId: msgNode?.getAttribute?.('data-message-id') || '',
    ariaLabel: msgNode?.getAttribute?.('aria-label') || '',
    pageUrl: window.location.href || '',
    capturedAt: new Date().toISOString(),
  });

  const setCurrentMessage = (messageId, msgNode, reason) => {
    if (!messageId) return null;
    const current = {
      messageId,
      msgNode,
      meta: getMessageMeta(msgNode),
      reason,
      at: now(),
    };
    state.current = current;
    window.__fbCurrentMessageId = messageId;
    log('当前语音消息:', messageId, reason, current.meta.ariaLabel);
    return current;
  };

  const findVoiceControlRow = (messageNode) => {
    if (!messageNode?.querySelector) return null;
    const scrubber =
      messageNode.querySelector('[role="slider"][aria-valuemax][aria-valuemin]') ||
      messageNode.querySelector('[aria-label="Audio progress bar"]') ||
      messageNode.querySelector('svg[aria-label="Waveform for audio message"]') ||
      messageNode.querySelector('[role="button"][aria-label="播放"], [role="button"][aria-label="Play"]');
    let n = scrubber;
    for (let depth = 0; depth < 18 && n; depth += 1) {
      const style = String(n.getAttribute?.('style') || '');
      if (/cursor\s*:\s*pointer/i.test(style) && /\bheight\s*:\s*\d+px/i.test(style)) {
        return n;
      }
      if (
        n.querySelector?.('svg[aria-label="Waveform for audio message"]') &&
        n.querySelector?.('[aria-label="Audio progress bar"]')
      ) {
        return n;
      }
      n = n.parentElement;
      if (!n || !messageNode.contains(n)) break;
    }
    return scrubber?.closest?.('[style*="cursor"]') || null;
  };

  const getVoiceMainButton = (messageNode) => {
    const row = findVoiceControlRow(messageNode);
    if (!row) return null;
    return Array.from(row.querySelectorAll('[role="button"]'))
      .find((btn) => btn.querySelector('svg path[d]')) || null;
  };

  const isVoicePauseButton = (button) => {
    const paths = Array.from(button?.querySelectorAll?.('svg path[d]') || [])
      .map((path) => String(path.getAttribute('d') || ''));
    return paths.some((d) => /h4c\.83|v16c0|M11\s*8\.5|M21\s*8\.5/i.test(d));
  };

  const isVoicePlayButton = (button) => {
    const paths = Array.from(button?.querySelectorAll?.('svg path[d]') || [])
      .map((path) => String(path.getAttribute('d') || ''));
    return paths.some((d) => /l15\s*7\.5|M10\s*25\.5|v-15/i.test(d));
  };

  const findMessageNodeFromEvent = (event) => {
    const target = event?.target;
    if (!target?.closest) return null;
    const clickedButton = target.closest('[role="button"]');
    const voiceHit = target.closest?.(
      '[role="button"], [aria-label="Audio progress bar"], svg[aria-label="Waveform for audio message"], [role="timer"]'
    );
    const messageNode = (voiceHit || clickedButton || target).closest?.('[data-message-id]');
    if (!messageNode) return null;

    const mainButton = getVoiceMainButton(messageNode);
    const hasWaveformUi = !!messageNode.querySelector(
      '[role="slider"][aria-valuemax][aria-valuemin], [aria-label="Audio progress bar"], svg[aria-label="Waveform for audio message"]'
    );
    const hasAudioUi = (!!mainButton && hasWaveformUi) || hasWaveformUi;
    if (clickedButton && mainButton && clickedButton !== mainButton && !mainButton.contains(clickedButton)) return null;

    return hasAudioUi ? messageNode : null;
  };

  const getActiveMessage = () => {
    if (!state.current) return null;
    if (now() - state.current.at > ACTIVE_MESSAGE_TTL) return null;
    return state.current;
  };

  const isProbablyAudio = (url, contentType, body) => {
    const type = String(contentType || body?.type || '').toLowerCase();
    if (AUDIO_CONTENT_TYPE_RE.test(type)) return true;
    if (AUDIO_URL_RE.test(String(url || ''))) return true;
    return body instanceof Blob && AUDIO_CONTENT_TYPE_RE.test(String(body.type || ''));
  };

  const rememberRecentBlob = (entry) => {
    state.recentBlobs.push(entry);
    while (state.recentBlobs.length > MAX_RECENT_BLOBS) state.recentBlobs.shift();
  };

  const blobToDataUrl = (blob) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
      reader.readAsDataURL(blob);
    });

  const dataUrlToBlob = (dataUrl) => {
    const match = String(dataUrl || '').match(/^data:([^;,]+)?(?:;base64)?,(.*)$/);
    if (!match) return null;
    const contentType = match[1] || 'application/octet-stream';
    const body = match[2] || '';
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: contentType });
  };

  const getAudioFileExt = (contentType) => {
    const type = String(contentType || '').toLowerCase();
    if (type.includes('mpeg')) return 'mp3';
    if (type.includes('mp4')) return 'm4a';
    if (type.includes('ogg') || type.includes('opus')) return 'ogg';
    if (type.includes('webm')) return 'webm';
    if (type.includes('aac')) return 'aac';
    return 'bin';
  };

  const sanitizeFileNamePart = (value) => String(value || '').replace(/[^\w.-]+/g, '_');
  const voiceAutoDownloadSuppressedIds = new Set();

  const autoDownloadEntry = (entry, reason) => {
    try {
      if (
        !window.__fbAudioAutoDownload ||
        !entry?.blob ||
        !entry.messageId ||
        entry.downloadedAt ||
        voiceAutoDownloadSuppressedIds.has(entry.messageId)
      ) {
        return;
      }

      entry.downloadedAt = now();
      entry.downloadReason = reason || 'auto';

      const url = original.createObjectURL.call(URL, entry.blob);
      const a = document.createElement('a');
      const ext = getAudioFileExt(entry.contentType);
      a.href = url;
      a.download = `fb-audio-${sanitizeFileNamePart(entry.messageId)}.${ext}`;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => original.revokeObjectURL.call(URL, url), 3000);

      log('已自动下载语音:', entry.messageId, a.download, reason);
    } catch (error) {
      warn('自动下载语音失败:', error);
    }
  };

  class InstagramAudioPcmConverter {
    static async toPcm(blob, options = {}) {
      const totalStart = performance.now();
      const targetSampleRate = Number(options.sampleRate || 16000);
      const channels = Number(options.channels || 1);
      const sourceBuffer = await blob.arrayBuffer();

      const decodeStart = performance.now();
      const audioContext = new (window.AudioContext || window.webkitAudioContext)();
      if (audioContext.state === 'suspended') await audioContext.resume();
      const decodedBuffer = await audioContext.decodeAudioData(sourceBuffer.slice(0));
      const decodeMs = performance.now() - decodeStart;

      const resampleStart = performance.now();
      const renderedBuffer = await this.resampleAudioBuffer(decodedBuffer, targetSampleRate, channels);
      const resampleMs = performance.now() - resampleStart;

      const convertStart = performance.now();
      const pcmArrayBuffer = this.audioBufferToPcm16(renderedBuffer, channels);
      const pcmBlob = new Blob([pcmArrayBuffer], { type: 'audio/pcm' });
      const pcmBase64 = this.arrayBufferToBase64(pcmArrayBuffer);
      const convertMs = performance.now() - convertStart;
      const totalMs = performance.now() - totalStart;

      return {
        pcmBlob,
        pcmArrayBuffer,
        pcmBase64,
        totalMs: Math.round(totalMs),
        decodeMs: Math.round(decodeMs),
        resampleMs: Math.round(resampleMs),
        convertMs: Math.round(convertMs),
        sourceBytes: sourceBuffer.byteLength,
        pcmBytes: pcmArrayBuffer.byteLength,
        sourceSampleRate: decodedBuffer.sampleRate,
        targetSampleRate: renderedBuffer.sampleRate,
        sourceChannels: decodedBuffer.numberOfChannels,
        targetChannels: Math.max(1, Math.min(channels, renderedBuffer.numberOfChannels)),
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
      const outputBuffer = offlineContext.createBuffer(
        channelCount,
        audioBuffer.length,
        audioBuffer.sampleRate
      );

      for (let ch = 0; ch < channelCount; ch += 1) {
        outputBuffer.copyToChannel(audioBuffer.getChannelData(ch), ch);
      }

      source.buffer = outputBuffer;
      source.connect(offlineContext.destination);
      source.start(0);
      return offlineContext.startRendering();
    }
  }

  window.InstagramAudioPcmConverter = InstagramAudioPcmConverter;

  const translatePcmEntry = async (entry, pcm, reason) => {
    if (typeof ctx?.invokeWithPlatform !== 'function' || !entry?.messageId || !pcm?.pcmBase64) {
      return {
        success: false,
        msg: typeof ctx?.invokeWithPlatform !== 'function'
          ? 'IPC 未就绪'
          : !entry?.messageId
            ? 'messageId 为空'
            : 'PCM 数据为空',
      };
    }
    if (entry.voiceTranslatePromise) {
      return entry.voiceTranslatePromise;
    }

    entry.voiceTranslateStartedAt = now();
    entry.voiceTranslateReason = reason || 'auto';
    log('开始语音翻译:', {
      messageId: entry.messageId,
      pcmBytes: pcm.pcmBytes,
      rate: pcm.targetSampleRate,
      reason,
    });

    entry.voiceTranslatePromise = ctx
      .invokeWithPlatform('controller.translateWorkCtr.translateVoice', {
        messageId: entry.messageId,
        audioData: pcm.pcmBase64,
        format: 'pcm',
        rate: pcm.targetSampleRate,
        scene: 'receive',
        meta: entry.meta,
      })
      .then((res) => {
        entry.voiceTranslateFinishedAt = now();
        entry.voiceTranslateResult = res;
        if (res?.success) {
          const translatedContent = res.data?.translatedContent || res.data?.raw || '';
          log('语音翻译完成:', {
            messageId: entry.messageId,
            translatedContent,
            raw: res.data?.raw,
          });
        } else {
          warn('语音翻译失败:', entry.messageId, res?.msg || res);
        }
        return res;
      })
      .catch((error) => {
        entry.voiceTranslateError = error;
        warn('语音翻译异常:', entry.messageId, error);
        return null;
      });

    return entry.voiceTranslatePromise;
  };

  const autoConvertEntryToPcm = (entry, reason) => {
    if (!window.__fbAudioAutoConvertPcm || !entry?.blob || !entry.messageId) return null;
    if (entry.pcm || entry.pcmConvertPromise) return entry.pcmConvertPromise || Promise.resolve(entry.pcm);

    entry.pcmConvertReason = reason || 'auto';
    entry.pcmConvertStartedAt = now();
    entry.pcmConvertPromise = entry
      .toPcm()
      .then((pcm) => {
        entry.pcmConvertFinishedAt = now();
        log('点击播放触发 PCM 转码完成:', entry.messageId, `耗时 ${pcm.totalMs}ms`, reason);
        translatePcmEntry(entry, pcm, reason);
        return pcm;
      })
      .catch((error) => {
        entry.pcmConvertError = error;
        warn('点击播放触发 PCM 转码失败:', entry.messageId, error);
        return null;
      });

    log('点击播放触发 PCM 转码开始:', entry.messageId, reason);
    return entry.pcmConvertPromise;
  };

  const bindAudioBlob = async (blob, detail = {}) => {
    try {
      if (!(blob instanceof Blob)) return null;
      const active = getActiveMessage();
      const messageId = detail.messageId || active?.messageId || '';
      const url = detail.url || '';
      const type = detail.contentType || blob.type || 'application/octet-stream';
      const size = Number(blob.size || 0);

      if (!isProbablyAudio(url, type, blob) && !messageId) return null;

      const entry = {
        id: ++state.sequence,
        messageId,
        blob,
        blobUrl: detail.blobUrl || '',
        sourceUrl: url,
        contentType: type,
        size,
        source: detail.source || 'unknown',
        createdAt: now(),
        meta: active?.meta || null,
        toArrayBuffer: () => blob.arrayBuffer(),
        toDataUrl: () => blobToDataUrl(blob),
        toBase64: async () => String(await blobToDataUrl(blob)).split(',')[1] || '',
        toPcm: async (options = {}) => {
          const pcm = await InstagramAudioPcmConverter.toPcm(blob, options);
          entry.pcm = pcm;
          log('语音转 PCM 完成:', {
            messageId: entry.messageId,
            totalMs: pcm.totalMs,
            decodeMs: pcm.decodeMs,
            resampleMs: pcm.resampleMs,
            convertMs: pcm.convertMs,
            sourceBytes: pcm.sourceBytes,
            pcmBytes: pcm.pcmBytes,
            sourceSampleRate: pcm.sourceSampleRate,
            targetSampleRate: pcm.targetSampleRate,
            duration: pcm.duration,
          });
          return pcm;
        },
      };

      rememberRecentBlob(entry);

      if (entry.blobUrl) state.blobByUrl.set(entry.blobUrl, entry);
      if (messageId) {
        state.audioByMessageId.set(messageId, entry);
        log('已绑定语音数据:', {
          messageId,
          source: entry.source,
          type: entry.contentType,
          size: entry.size,
          blobUrl: entry.blobUrl,
          sourceUrl: entry.sourceUrl,
        });
        //autoDownloadEntry(entry, entry.source);
        autoConvertEntryToPcm(entry, entry.source);

      } else {
        log('捕获到未绑定消息的音频 Blob:', {
          source: entry.source,
          type: entry.contentType,
          size: entry.size,
          blobUrl: entry.blobUrl,
          sourceUrl: entry.sourceUrl,
        });
      }

      return entry;
    } catch (error) {
      warn('绑定音频失败:', error);
      return null;
    }
  };

  const bindBlobUrlToCurrentMessage = (blobUrl, source) => {
    const active = getActiveMessage();
    if (!active || !blobUrl) return null;
    const entry = state.blobByUrl.get(blobUrl);
    if (!entry) return null;
    entry.messageId = active.messageId;
    entry.source = `${entry.source}+${source}`;
    entry.meta = entry.meta || active.meta;
    state.audioByMessageId.set(active.messageId, entry);
    log('播放器 src 已关联消息:', active.messageId, blobUrl);
    autoDownloadEntry(entry, source);
    autoConvertEntryToPcm(entry, source);
    return entry;
  };

  const bindMediaElement = (media, source) => {
    try {
      if (!media || state.mediaElements.has(media)) return;
      state.mediaElements.add(media);
      media.addEventListener(
        'play',
        () => {
          const src = media.currentSrc || media.src || '';
          if (src) bindBlobUrlToCurrentMessage(src, `${source}:play-event`);
        },
        true
      );
    } catch (_) {}
  };

  const captureElementSource = async (media, source) => {
    const active = getActiveMessage();
    const src = media?.currentSrc || media?.src || '';
    if (!active || !src) return;

    const mapped = bindBlobUrlToCurrentMessage(src, `${source}:play`);
    if (mapped) return;

    try {
      if (src.startsWith('blob:') || AUDIO_URL_RE.test(src)) {
        let blob = null;
        let contentType = '';
        if (/^https?:/i.test(src) && typeof ctx?.invokeWithPlatform === 'function') {
          const res = await ctx.invokeWithPlatform('session-media-to-data-url', { url: src });
          if (!res?.success || !res?.dataUrl) throw new Error(res?.msg || 'session media fetch failed');
          blob = dataUrlToBlob(res.dataUrl);
          contentType = res.contentType || blob?.type || '';
        } else {
          const res = await original.fetch.call(window, src);
          blob = await res.blob();
          contentType = res.headers?.get?.('content-type') || blob.type;
        }
        if (!blob) throw new Error('media blob empty');
        await bindAudioBlob(blob, {
          messageId: active.messageId,
          url: src,
          contentType,
          source: /^https?:/i.test(src) ? `${source}:session-media-fetch` : `${source}:media-src-fetch`,
        });
      }
    } catch (error) {
      warn('从播放器 src 读取音频失败:', src, error);
    }
  };

  const onPossiblePlayEvent = (event) => {
    const msgNode = findMessageNodeFromEvent(event);
    if (!msgNode) return;
    const messageId = msgNode.getAttribute('data-message-id');
    setCurrentMessage(messageId, msgNode, event.type);
  };

  document.addEventListener('pointerdown', onPossiblePlayEvent, true);
  document.addEventListener('mousedown', onPossiblePlayEvent, true);
  document.addEventListener('click', onPossiblePlayEvent, true);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    onPossiblePlayEvent(event);
  }, true);

  URL.createObjectURL = function createObjectURLHook(obj) {
    const blobUrl = original.createObjectURL.apply(this, arguments);
    try {
      if (obj instanceof Blob && isProbablyAudio(blobUrl, obj.type, obj)) {
        bindAudioBlob(obj, {
          blobUrl,
          url: blobUrl,
          contentType: obj.type,
          source: 'URL.createObjectURL',
        });
      }
    } catch (error) {
      warn('createObjectURL hook failed:', error);
    }
    return blobUrl;
  };

  URL.revokeObjectURL = function revokeObjectURLHook(url) {
    try {
      state.blobByUrl.delete(url);
    } catch (_) {}
    return original.revokeObjectURL.apply(this, arguments);
  };

  window.fetch = async function fetchHook(input, init) {
    const res = await original.fetch.apply(this, arguments);
    try {
      const url = normalizeUrl(input);
      const contentType = res.headers?.get?.('content-type') || '';
      if (getActiveMessage() && isProbablyAudio(url, contentType)) {
        res
          .clone()
          .arrayBuffer()
          .then((arrayBuffer) => {
            const blob = new Blob([arrayBuffer], { type: contentType || 'application/octet-stream' });
            return bindAudioBlob(blob, {
              url,
              contentType,
              source: 'fetch',
            });
          })
          .catch((error) => warn('fetch clone audio failed:', url, error));
      }
    } catch (error) {
      warn('fetch hook failed:', error);
    }
    return res;
  };

  XMLHttpRequest.prototype.open = function xhrOpenHook(method, url) {
    this.__fbAudioUrl = normalizeUrl(url);
    return original.xhrOpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function xhrSendHook() {
    try {
      this.addEventListener(
        'load',
        () => {
          try {
            const active = getActiveMessage();
            if (!active) return;
            const contentType = this.getResponseHeader?.('content-type') || '';
            if (!isProbablyAudio(this.__fbAudioUrl, contentType)) return;

            if (this.response instanceof Blob) {
              bindAudioBlob(this.response, {
                url: this.__fbAudioUrl,
                contentType,
                source: 'XMLHttpRequest:blob',
              });
              return;
            }

            if (this.response instanceof ArrayBuffer) {
              bindAudioBlob(new Blob([this.response], { type: contentType || 'application/octet-stream' }), {
                url: this.__fbAudioUrl,
                contentType,
                source: 'XMLHttpRequest:arraybuffer',
              });
            }
          } catch (error) {
            warn('XHR load hook failed:', error);
          }
        },
        true
      );
    } catch (_) {}
    return original.xhrSend.apply(this, arguments);
  };

  HTMLMediaElement.prototype.play = function mediaPlayHook() {
    bindMediaElement(this, 'HTMLMediaElement');
    captureElementSource(this, 'HTMLMediaElement');
    return original.mediaPlay.apply(this, arguments);
  };

  document.createElement = function createElementHook(tagName) {
    const element = original.createElement.apply(this, arguments);
    if (String(tagName || '').toLowerCase() === 'audio' || String(tagName || '').toLowerCase() === 'video') {
      bindMediaElement(element, `createElement(${tagName})`);
    }
    return element;
  };

  if (typeof original.audioCtor === 'function') {
    window.Audio = function AudioHook(...args) {
      const audio = new original.audioCtor(...args);
      bindMediaElement(audio, 'new Audio');
      return audio;
    };
    window.Audio.prototype = original.audioCtor.prototype;
  }

  if (original.appendBuffer) {
    window.SourceBuffer.prototype.appendBuffer = function appendBufferHook(buffer) {
      try {
        const active = getActiveMessage();
        const type = this.mimeType || this.updatingType || 'application/octet-stream';
        if (active && buffer?.byteLength && isProbablyAudio('', type)) {
          bindAudioBlob(new Blob([buffer], { type }), {
            messageId: active.messageId,
            contentType: type,
            source: 'SourceBuffer.appendBuffer',
          });
        }
      } catch (error) {
        warn('SourceBuffer appendBuffer hook failed:', error);
      }
      return original.appendBuffer.apply(this, arguments);
    };
  }

  window.getFBAudioByMessageId = (messageId) => state.audioByMessageId.get(messageId);
  window.getLastFBAudio = () => state.recentBlobs[state.recentBlobs.length - 1] || null;
  window.getFBAudioState = () => state;

  window.dumpFBAudioMap = () => {
    for (const [messageId, entry] of state.audioByMessageId) {
      log('messageId:', messageId, {
        source: entry.source,
        contentType: entry.contentType,
        size: entry.size,
        blobUrl: entry.blobUrl,
        sourceUrl: entry.sourceUrl,
        meta: entry.meta,
        entry,
      });
    }
  };

  window.downloadFBAudioByMessageId = async (messageId, fileName) => {
    const entry = state.audioByMessageId.get(messageId);
    if (!entry?.blob) throw new Error(`未找到语音数据: ${messageId}`);

    const ext = getAudioFileExt(entry.contentType);

    const url = original.createObjectURL.call(URL, entry.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName || `fb-audio-${sanitizeFileNamePart(messageId)}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => original.revokeObjectURL.call(URL, url), 3000);
    return entry;
  };

  window.convertFBAudioToPcmByMessageId = async (messageId, options = {}) => {
    const entry = state.audioByMessageId.get(messageId);
    if (!entry?.blob) throw new Error(`未找到语音数据: ${messageId}`);
    return entry.toPcm(options);
  };

  window.downloadFBAudioPcmByMessageId = async (messageId, fileName, options = {}) => {
    const entry = state.audioByMessageId.get(messageId);
    if (!entry?.blob) throw new Error(`未找到语音数据: ${messageId}`);

    const pcm = entry.pcm || await entry.toPcm(options);
    const url = original.createObjectURL.call(URL, pcm.pcmBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName || `fb-audio-${sanitizeFileNamePart(messageId)}-${pcm.targetSampleRate}hz-s16le.pcm`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => original.revokeObjectURL.call(URL, url), 3000);
    log('已下载 PCM:', messageId, a.download, `耗时 ${pcm.totalMs}ms`);
    return pcm;
  };

  const getMessageNodeById = (messageId) => {
    const id = String(messageId || '').trim();
    if (!id) return null;
    try {
      const escaped = window.CSS?.escape ? window.CSS.escape(id) : id.replace(/"/g, '\\"');
      return document.querySelector(`[data-message-id="${escaped}"]`);
    } catch (_) {
      return Array.from(document.querySelectorAll('[data-message-id]'))
        .find((node) => node.getAttribute('data-message-id') === id) || null;
    }
  };

  const triggerVoicePlayByMessageId = (messageId) => {
    const msgNode = getMessageNodeById(messageId);
    if (!msgNode) return false;
    const playBtn = getVoiceMainButton(msgNode);
    if (!playBtn?.click) return false;
    if (isVoicePauseButton(playBtn)) return true;
    setCurrentMessage(messageId, msgNode, 'voice-action-trigger');
    playBtn.click();
    return true;
  };

  const pauseVoicePlaybackByMessageId = async (messageId) => {
    const id = String(messageId || '').trim();
    const msgNode = getMessageNodeById(id);
    if (!msgNode) return false;

    const start = Date.now();
    while (Date.now() - start < 1800) {
      const btn = getVoiceMainButton(msgNode);
      if (btn?.click && isVoicePauseButton(btn)) {
        btn.click();
        log('获取语音数据后已暂停播放:', id);
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return false;
  };

  const waitForAudioEntry = async (messageId, options = {}) => {
    const id = String(messageId || '').trim();
    if (!id) throw new Error('messageId 为空');

    const timeoutMs = Number(options.timeoutMs || 6000);
    const intervalMs = Number(options.intervalMs || 200);
    let entry = state.audioByMessageId.get(id);
    if (entry?.blob) return entry;

    const oldAutoDownload = window.__fbAudioAutoDownload;
    const oldAutoConvertPcm = window.__fbAudioAutoConvertPcm;
    try {
      if (options.triggerPlay !== false) {
        if (options.suppressAutoDownload) window.__fbAudioAutoDownload = false;
        if (options.suppressAutoConvertPcm) window.__fbAudioAutoConvertPcm = false;
        triggerVoicePlayByMessageId(id);
      }

      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        entry = state.audioByMessageId.get(id);
        if (entry?.blob) {
          if (options.pauseAfterCapture) await pauseVoicePlaybackByMessageId(id);
          return entry;
        }
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
      }

      //throw new Error(`未捕获到语音数据，请先点击播放语音: ${id}`);
      throw new Error(`请重试...`);
    } finally {
      window.__fbAudioAutoDownload = oldAutoDownload;
      window.__fbAudioAutoConvertPcm = oldAutoConvertPcm;
    }
  };

  /**
   * 给消息列表 UI 调用的简单语音动作：
   * - downloadAudio(messageId)：下载原始语音文件
   * - translateAudio(messageId)：转 PCM 后调用语音翻译接口
   */
  const voiceDownloadPromises = new Map();
  const voiceTranslatePromises = new Map();

  window.InstagramVoiceActions = {
    downloadAudio: async (messageId, options = {}) => {
      const id = String(messageId || '').trim();
      if (!id) throw new Error('messageId 为空');
      if (voiceDownloadPromises.has(id)) return voiceDownloadPromises.get(id);

      const task = (async () => {
        voiceAutoDownloadSuppressedIds.add(id);
        const entry = await waitForAudioEntry(id, {
          ...options,
          suppressAutoDownload: true,
          suppressAutoConvertPcm: true,
          pauseAfterCapture: true,
        });
        voiceAutoDownloadSuppressedIds.delete(id);
        await window.downloadFBAudioByMessageId(entry.messageId);
        return { success: true, messageId: entry.messageId, entry };
      })().finally(() => {
        voiceAutoDownloadSuppressedIds.delete(id);
        voiceDownloadPromises.delete(id);
      });

      voiceDownloadPromises.set(id, task);
      return task;
    },

    translateAudio: async (messageId, options = {}) => {
      const id = String(messageId || '').trim();
      if (!id) throw new Error('messageId 为空');
      if (voiceTranslatePromises.has(id)) return voiceTranslatePromises.get(id);

      const task = (async () => {
        voiceAutoDownloadSuppressedIds.add(id);
        const entry = await waitForAudioEntry(id, {
          ...options,
          suppressAutoDownload: true,
          suppressAutoConvertPcm: true,
          pauseAfterCapture: true,
        });
        const pcm = entry.pcm || entry.pcmConvertPromise && await entry.pcmConvertPromise || await entry.toPcm(options.pcmOptions || {});
        const res = await translatePcmEntry(entry, pcm, options.reason || 'voice-ui-button');
        return res || { success: false, msg: '语音翻译无返回' };
      })().finally(() => {
        void pauseVoicePlaybackByMessageId(id).catch((error) => warn('语音翻译结束后暂停失败:', error));
        // 某些媒体事件会在捕获后延迟触发，稍后再释放，避免翻译按钮弹下载框。
        setTimeout(() => voiceAutoDownloadSuppressedIds.delete(id), 1500);
        voiceTranslatePromises.delete(id);
      });

      voiceTranslatePromises.set(id, task);
      return task;
    },
  };

  window.downloadInstagramVoiceAudio = window.InstagramVoiceActions.downloadAudio;
  window.translateInstagramVoiceAudio = window.InstagramVoiceActions.translateAudio;

  log('Instagram Audio Hook Ready v2. 点击语音 Play 后执行 dumpFBAudioMap() 或 getFBAudioByMessageId(messageId)');
})();
