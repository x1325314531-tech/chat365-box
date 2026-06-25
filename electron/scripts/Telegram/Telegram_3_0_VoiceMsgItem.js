/**
 * Telegram 语音 Blob 拦截、拉取与 PCM 转码（供 Telegram_3_MsgListTranslate）。
 */
(() => {
  if (window.__telegramVoiceHookReady) return;
  window.__telegramVoiceHookReady = true;

  const VOICE_PLAY_SELECTOR =
    '.message-content.voice button, button[aria-label="Play audio"], button[aria-label="Pause audio"], button[aria-label*="Play"], button[aria-label*="voice" i], .Audio .toggle-play, .Audio-player-play';

  const AUDIO_URL_RE =
    /\.(ogg|oga|opus|m4a|mp3|mp4|webm|aac)(\?|#|$)|(?:^|[?&])mime=audio|\/voice\/|voice-message|audioclip|\/progressive\/document\d+/i;
  const TELEGRAM_PROGRESSIVE_VOICE_URL_RE = /\/progressive\/document\d+/i;
  const AUDIO_CONTENT_TYPE_RE = /^(audio|video\/webm)/i;
  const MIN_VOICE_BLOB_BYTES = 100;
  const MAX_RECENT_BLOBS = 40;
  const nativeFetch = window.fetch.bind(window);
  const MIME_BY_FORMAT = {
    ogg: 'audio/ogg; codecs=opus',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    webm: 'audio/webm',
    wav: 'audio/wav',
  };

  const normalizeAudioBlob = async (blob) => {
    if (!(blob instanceof Blob) || !blob.size) return blob;
    const format = await detectAudioFormatFromBlob(blob);
    const expected = MIME_BY_FORMAT[format] || 'audio/ogg';
    const current = String(blob.type || '').toLowerCase();
    if (current && current !== 'application/octet-stream' && AUDIO_CONTENT_TYPE_RE.test(current)) return blob;
    const ab = await blob.arrayBuffer();
    return new Blob([ab], { type: expected });
  };

  const getTelegramVoiceMessageId = (messageItem) =>
    String(messageItem?.getAttribute?.('data-message-id') || '').trim();

  const getTelegramVoiceBlobUrlFromMessageItem = (messageItem) => {
    if (!messageItem) return '';
    const voiceContent = messageItem.querySelector('.message-content.voice');
    if (!voiceContent) return '';
    const audio = voiceContent.querySelector('audio');
    const audioSrc = String(audio?.currentSrc || audio?.src || audio?.getAttribute?.('src') || '').trim();
    if (audioSrc.startsWith('blob:') || /^https?:\/\//i.test(audioSrc)) return audioSrc;

    const scope = getTelegramVoiceAudioScope(messageItem);
    const scopedUrls = collectBlobUrlsFromNode(scope);
    if (scopedUrls.length) return scopedUrls[0];

    const messageId = getTelegramVoiceMessageId(messageItem);
    const cached = messageId ? state.audioByMessageId.get(messageId) : null;
    if (cached?.blobUrl) return String(cached.blobUrl);

    return '';
  };

  const rememberValidatedAudioEntry = (messageId, blob, detail = {}) => {
    const id = String(messageId || '').trim();
    if (!id || !(blob instanceof Blob) || !blob.size) return null;
    return looksLikeAudioBlob(blob)
      .then((ok) => (ok ? rememberAudioEntry(id, blob, detail) : null))
      .catch(() => null);
  };

  const bindBlobToCurrentMessage = (blob, detail = {}) => {
    const messageId = String(
      detail.messageId || state.current?.messageId || state.captureSession?.messageId || '',
    ).trim();
    if (!messageId || !(blob instanceof Blob) || !blob.size) return null;
    const mime = String(blob.type || detail.contentType || '').toLowerCase();
    if (AUDIO_CONTENT_TYPE_RE.test(mime) || mime.includes('ogg') || mime.includes('opus') || mime.includes('mpeg')) {
      return rememberAudioEntry(messageId, blob, detail);
    }
    rememberValidatedAudioEntry(messageId, blob, detail);
    return null;
  };

  const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

  const readBlobHead = async (blob, len = 12) => {
    if (!(blob instanceof Blob) || !blob.size) return new Uint8Array(0);
    return new Uint8Array(await blob.slice(0, Math.min(len, blob.size)).arrayBuffer());
  };

  const isRiffWave = (head) =>
    head.length >= 12 &&
    head[0] === 0x52 &&
    head[1] === 0x49 &&
    head[2] === 0x46 &&
    head[3] === 0x46 &&
    head[8] === 0x57 &&
    head[9] === 0x41 &&
    head[10] === 0x56 &&
    head[11] === 0x45;

  const isKnownNonAudioBlob = (head) => {
    if (!head.length) return true;
    if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return true;
    if (head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x38) return true;
    if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return true;
    if (
      head.length >= 12 &&
      head[0] === 0x52 &&
      head[1] === 0x49 &&
      head[2] === 0x46 &&
      head[3] === 0x46 &&
      head[8] === 0x57 &&
      head[9] === 0x45 &&
      head[10] === 0x42 &&
      head[11] === 0x50
    ) {
      return true;
    }
    return false;
  };

  const detectAudioFormatFromBlob = async (blob) => {
    const mime = String(blob?.type || '').toLowerCase();
    if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
    if (mime.includes('ogg') || mime.includes('opus')) return 'ogg';
    if (mime.includes('webm')) return 'webm';
    if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) return 'm4a';
    if (mime.includes('wav')) return 'wav';
    const head = await readBlobHead(blob, 12);
    if (head.length >= 4 && head[0] === 0x4f && head[1] === 0x67 && head[2] === 0x67 && head[3] === 0x53) return 'ogg';
    if (head.length >= 3 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) return 'mp3';
    if (head.length >= 2 && head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return 'mp3';
    if (head.length >= 8 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) return 'm4a';
    if (head.length >= 4 && head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46) {
      return isRiffWave(head) ? 'wav' : 'ogg';
    }
    if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'webm';
    if (isRiffWave(head)) return 'wav';
    return 'ogg';
  };

  const looksLikeAudioBlob = async (blob) => {
    if (!(blob instanceof Blob) || blob.size < MIN_VOICE_BLOB_BYTES) return false;
    const mime = String(blob.type || '').toLowerCase();
    if (/^(image|video\/(?!webm))/i.test(mime)) return false;
    if (AUDIO_CONTENT_TYPE_RE.test(mime)) return true;
    const head = await readBlobHead(blob, 12);
    if (!head.length || isKnownNonAudioBlob(head)) return false;
    if (head[0] === 0x4f && head[1] === 0x67 && head[2] === 0x67 && head[3] === 0x53) return true;
    if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) return true;
    if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return true;
    if (head.length >= 8 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) return true;
    if (isRiffWave(head)) return true;
    if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return true;
    return false;
  };

  const normalizeUrl = (input) => {
    try {
      if (typeof input === 'string') return input;
      if (input instanceof URL) return input.href;
      if (input?.url) return String(input.url);
    } catch (_) {}
    return '';
  };

  const isTelegramProgressiveVoiceUrl = (url) => TELEGRAM_PROGRESSIVE_VOICE_URL_RE.test(String(url || ''));

  const isTrustedVoiceNetworkResponse = (url, contentType) => {
    const type = String(contentType || '').toLowerCase();
    if (AUDIO_CONTENT_TYPE_RE.test(type)) return true;
    if (isTelegramProgressiveVoiceUrl(url)) return true;
    const urlStr = String(url || '');
    return AUDIO_URL_RE.test(urlStr);
  };

  const state = (window.__telegramVoiceState = window.__telegramVoiceState || {
    current: null,
    audioByMessageId: new Map(),
    blobByProgressiveUrl: new Map(),
    blobByUrl: new Map(),
    recentBlobs: [],
    progressiveUrlLog: [],
    captureSession: null,
  });

  const logProgressiveVoiceUrl = (url, detail = {}) => {
    const voiceUrl = String(url || '').trim();
    if (!isTelegramProgressiveVoiceUrl(voiceUrl)) return null;
    const at = Number(detail.at || Date.now());
    state.progressiveUrlLog = state.progressiveUrlLog.filter((item) => item.url !== voiceUrl);
    state.progressiveUrlLog.push({ url: voiceUrl, at, source: detail.source || 'log' });
    if (state.progressiveUrlLog.length > 40) state.progressiveUrlLog.shift();
    return voiceUrl;
  };

  const getProgressiveUrlsForSession = () => {
    const session = state.captureSession;
    if (!session?.messageId) return [];
    const started = Number(session.startedAt || 0);
    const urls = new Set();
    if (session.progressiveUrl) urls.add(session.progressiveUrl);
    const global = getGlobalVoiceMedia();
    if (global?.src && isTelegramProgressiveVoiceUrl(global.src)) urls.add(global.src);
    state.progressiveUrlLog.forEach((item) => {
      if (item.at >= started - 200) urls.add(item.url);
    });
    try {
      performance.getEntriesByType('resource').forEach((entry) => {
        const url = String(entry.name || '');
        if (!isTelegramProgressiveVoiceUrl(url)) return;
        const entryAt = Math.round(performance.timeOrigin + (entry.responseEnd || entry.startTime || 0));
        if (entryAt >= started - 200) urls.add(url);
      });
    } catch (_) {}
    return [...urls];
  };

  const noteSessionProgressiveUrl = (url) => {
    const voiceUrl = String(url || '').trim();
    if (!voiceUrl || !state.captureSession) return;
    if (isTelegramProgressiveVoiceUrl(voiceUrl)) {
      state.captureSession.progressiveUrl = voiceUrl;
    }
  };

  const readCachedBlobForMessage = async (messageId) => {
    const id = String(messageId || '').trim();
    if (!id) return null;
    const cached = state.audioByMessageId.get(id);
    if (!(cached?.blob instanceof Blob) || !cached.blob.size) return null;
    if (!(await looksLikeAudioBlob(cached.blob))) return null;
    return cached.blob;
  };

  const resolveActiveMessageId = (detail = {}) =>
    String(detail.messageId || state.current?.messageId || state.captureSession?.messageId || '').trim();

  const rememberRecentBlob = (entry) => {
    if (!entry?.blob) return;
    state.recentBlobs.push(entry);
    while (state.recentBlobs.length > MAX_RECENT_BLOBS) state.recentBlobs.shift();
  };

  const getGlobalVoiceMedia = () => {
    let found = null;
    document.querySelectorAll('audio').forEach((audio) => {
      const src = String(audio.currentSrc || audio.src || '').trim();
      if (!src) return;
      if (src.startsWith('blob:') || isTelegramProgressiveVoiceUrl(src)) found = { audio, src };
    });
    return found;
  };

  const getBlobFromCacheStorage = async (urlOrDocId) => {
    const raw = String(urlOrDocId || '').trim();
    const docId = raw.match(/document(\d+)/i)?.[1] || '';
    if (!raw && !docId) return null;
    try {
      if (!('caches' in window)) return null;
      const cacheNames = await caches.keys();
      for (const cacheName of cacheNames) {
        const cache = await caches.open(cacheName);
        if (raw && isTelegramProgressiveVoiceUrl(raw)) {
          const direct = await cache.match(raw);
          if (direct?.ok) {
            const blob = await direct.blob();
            if (blob?.size >= MIN_VOICE_BLOB_BYTES) {
              return new Blob([blob], { type: blob.type || direct.headers?.get?.('content-type') || 'audio/ogg' });
            }
          }
        }
        if (docId) {
          const requests = await cache.keys();
          for (const req of requests) {
            if (!req.url.includes(`document${docId}`)) continue;
            const res = await cache.match(req);
            if (!res?.ok) continue;
            const blob = await res.blob();
            if (blob?.size >= MIN_VOICE_BLOB_BYTES) {
              return new Blob([blob], { type: blob.type || res.headers?.get?.('content-type') || 'audio/ogg' });
            }
          }
        }
      }
    } catch (_) {}
    return null;
  };

  const tryResolveProgressiveVoiceFromCache = async (messageId) => {
    const id = String(messageId || '').trim();
    if (!id) return null;
    const urls = getProgressiveUrlsForSession();
    for (let i = urls.length - 1; i >= 0; i -= 1) {
      const url = urls[i];
      noteSessionProgressiveUrl(url);
      const memory = getCachedProgressiveBlob(url);
      if (memory?.size) {
        rememberAudioEntry(id, memory, { blobUrl: url, source: 'progressive-memory', contentType: memory.type || 'audio/ogg' });
        return memory;
      }
      const cached = await getBlobFromCacheStorage(url);
      if (cached?.size) {
        rememberProgressiveBlob(url, cached, { messageId: id, source: 'cache-storage', contentType: 'audio/ogg' });
        return cached;
      }
    }
    return null;
  };

  const tryAttachRecentBlob = (messageId) => {
    const id = String(messageId || '').trim();
    const session = state.captureSession;
    if (!id || !session || session.messageId !== id || !state.recentBlobs.length) return null;
    for (let i = state.recentBlobs.length - 1; i >= 0; i -= 1) {
      const item = state.recentBlobs[i];
      if (!(item?.blob instanceof Blob) || !item.blob.size) continue;
      if (item.messageId && item.messageId !== id) continue;
      if (Number(item.createdAt || 0) < Number(session.startedAt || 0) - 50) continue;
      rememberAudioEntry(id, item.blob, {
        blobUrl: item.blobUrl || '',
        source: item.source || 'recent-blob',
        contentType: item.contentType || item.blob.type,
      });
      return item.blob;
    }
    return null;
  };

  const bindBlobUrlToCurrentMessage = (blobUrl, source) => {
    const messageId = resolveActiveMessageId();
    if (!messageId || !blobUrl) return null;
    const blob = window.SCRM_BLOB_MAP?.get(blobUrl) || state.blobByUrl.get(blobUrl);
    if (!(blob instanceof Blob) || !blob.size) return null;
    return rememberAudioEntry(messageId, blob, { blobUrl, source });
  };

  const waitForMediaReady = (media, timeoutMs = 8000) =>
    new Promise((resolve) => {
      if (!media) {
        resolve(false);
        return;
      }
      if (media.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        resolve(true);
        return;
      }
      const done = () => resolve(true);
      media.addEventListener('loadeddata', done, { once: true });
      media.addEventListener('canplay', done, { once: true });
      setTimeout(() => resolve(false), timeoutMs);
    });

  const captureBlobFromMediaElement = async (media) => {
    if (!media || typeof media.captureStream !== 'function') return null;
    await waitForMediaReady(media);
    const duration = Number(media.duration || 0);
    if (!duration || !isFinite(duration)) return null;
    const stream = media.captureStream();
    if (!stream?.getAudioTracks?.().length) return null;
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
    if (!mimeType) return null;
    const recorder = new MediaRecorder(stream, { mimeType });
    const chunks = [];
    recorder.ondataavailable = (event) => {
      if (event.data?.size) chunks.push(event.data);
    };
    const recordMs = Math.min(Math.ceil(duration * 1000) + 400, 60000);
    await new Promise((resolve) => {
      recorder.onstop = resolve;
      recorder.onerror = resolve;
      try {
        recorder.start(250);
      } catch (_) {
        resolve();
        return;
      }
      try {
        media.currentTime = 0;
        media.play().catch(() => {});
      } catch (_) {}
      setTimeout(() => {
        try {
          media.pause();
        } catch (_) {}
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch (_) {
          resolve();
        }
      }, recordMs);
    });
    if (!chunks.length) return null;
    return new Blob(chunks, { type: mimeType });
  };

  const rememberProgressiveBlob = (url, blob, detail = {}) => {
    const voiceUrl = String(url || '').trim();
    if (!isTelegramProgressiveVoiceUrl(voiceUrl) || !(blob instanceof Blob) || !blob.size) return null;
    const normalizedType = String(detail.contentType || blob.type || 'audio/ogg').includes('ogg')
      ? 'audio/ogg'
      : detail.contentType || blob.type || 'audio/ogg';
    const typedBlob =
      !blob.type || blob.type === 'application/octet-stream'
        ? new Blob([blob], { type: normalizedType })
        : blob;
    state.blobByProgressiveUrl.set(voiceUrl, typedBlob);
    noteSessionProgressiveUrl(voiceUrl);
    const messageId = resolveActiveMessageId(detail);
    if (messageId) {
      rememberAudioEntry(messageId, typedBlob, {
        blobUrl: voiceUrl,
        source: detail.source || 'progressive-intercept',
        contentType: normalizedType,
      });
    }
    return typedBlob;
  };

  const getCachedProgressiveBlob = (url) => {
    const voiceUrl = String(url || '').trim();
    if (!voiceUrl) return null;
    return state.blobByProgressiveUrl.get(voiceUrl) || null;
  };

  const getMessageItemFromNode = (node) => node?.closest?.('.Message.message-list-item[data-message-id]') || null;

  const VOICE_UI_IGNORE_SELECTOR =
    '.__chat365_tg_voice_wrap__, .__chat365_tg_voice_btn__, [data-chat365-telegram-media-trans-wrap="voice"]';

  const getTelegramVoiceAudioScope = (messageItem) => {
    const voiceContent = messageItem?.querySelector?.('.message-content.voice');
    if (!voiceContent) return null;
    return voiceContent.querySelector('.content-inner') || voiceContent.querySelector('.Audio') || voiceContent;
  };

  const isExcludedVoiceDomNode = (node) =>
    !!node?.closest?.(
      '.quick-reaction, .message-action-buttons, .ReactionStaticEmoji, .MessageMeta, svg.svg-appendix, ' +
        VOICE_UI_IGNORE_SELECTOR,
    );

  const collectBlobUrlsFromNode = (root) => {
    const urls = [];
    if (!root || isExcludedVoiceDomNode(root)) return urls;
    const pushUrl = (raw) => {
      const url = String(raw || '').trim();
      if (!url) return;
      if (url.startsWith('blob:') || /^https?:\/\//i.test(url)) urls.push(url);
    };
    if (root.matches?.('audio, [src], source')) {
      pushUrl(root.currentSrc || root.src || root.getAttribute?.('src') || root.getAttribute?.('href'));
    }
    root.querySelectorAll?.('audio, [src], source').forEach((el) => {
      if (isExcludedVoiceDomNode(el)) return;
      pushUrl(el.currentSrc || el.src || el.getAttribute?.('src') || el.getAttribute?.('href'));
    });
    return urls;
  };

  const bindNetworkBlob = (blob, detail = {}) => {
    const messageId = resolveActiveMessageId(detail);
    if (!messageId || !(blob instanceof Blob) || blob.size < MIN_VOICE_BLOB_BYTES) return null;
    const url = String(detail.url || detail.blobUrl || '');
    const contentType = String(detail.contentType || blob.type || '').toLowerCase();
    if (isTrustedVoiceNetworkResponse(url, contentType)) {
      const normalizedType = contentType.includes('ogg')
        ? 'audio/ogg'
        : contentType || blob.type || 'audio/ogg';
      const typedBlob =
        normalizedType && (!blob.type || blob.type === 'application/octet-stream')
          ? new Blob([blob], { type: normalizedType })
          : blob;
      rememberAudioEntry(messageId, typedBlob, {
        blobUrl: url,
        source: detail.source || 'network',
        contentType: normalizedType || typedBlob.type,
      });
      return typedBlob;
    }
    looksLikeAudioBlob(blob)
      .then((ok) => {
        if (!ok) return;
        rememberAudioEntry(messageId, blob, {
          blobUrl: url,
          source: detail.source || 'network',
          contentType: contentType || blob.type,
        });
      })
      .catch(() => {});
    return null;
  };

  const setCurrentTarget = (messageId, messageItem, reason) => {
    const id = String(messageId || '').trim();
    if (!id) return null;
    state.current = { messageId: id, messageItem, reason, at: Date.now() };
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
    if (entry.blobUrl?.startsWith('blob:')) state.blobByUrl.set(entry.blobUrl, entry.blob);
    rememberRecentBlob(entry);
    return entry;
  };

  const rememberAudioUrl = (messageId, url, detail = {}) => {
    const id = String(messageId || '').trim();
    const voiceUrl = String(url || '').trim();
    if (!id || !voiceUrl) return null;
    const prev = state.audioByMessageId.get(id) || {};
    if (prev.blob) return prev;
    const entry = {
      ...prev,
      messageId: id,
      blobUrl: voiceUrl,
      contentType: detail.contentType || prev.contentType || 'audio/ogg',
      source: detail.source || prev.source || 'voice-url',
      createdAt: Date.now(),
    };
    state.audioByMessageId.set(id, entry);
    return entry;
  };

  if (!window.SCRM_BLOB_MAP) window.SCRM_BLOB_MAP = new Map();
  if (!window.__telegramScrmBlobHooked) {
    window.__telegramScrmBlobHooked = true;
    const prevCreateObjectURL = window.URL.createObjectURL.bind(window.URL);
    const prevRevokeObjectURL = window.URL.revokeObjectURL.bind(window.URL);
    window.URL.createObjectURL = function telegramCreateObjectURLHook(obj) {
      const url = prevCreateObjectURL(obj);
      try {
        if (obj instanceof Blob) {
          if (window.SCRM_BLOB_MAP.size >= 150) {
            window.SCRM_BLOB_MAP.delete(window.SCRM_BLOB_MAP.keys().next().value);
          }
          window.SCRM_BLOB_MAP.set(url, obj);
          const type = String(obj.type || '').toLowerCase();
          if (
            obj.size >= MIN_VOICE_BLOB_BYTES &&
            (AUDIO_CONTENT_TYPE_RE.test(type) || type.includes('ogg') || type.includes('opus') || type.includes('mpeg'))
          ) {
            bindBlobToCurrentMessage(obj, { blobUrl: url, source: 'URL.createObjectURL' });
          } else if (obj.size >= MIN_VOICE_BLOB_BYTES) {
            const messageId = String(
              state.current?.messageId || state.captureSession?.messageId || '',
            ).trim();
            if (messageId) {
              rememberValidatedAudioEntry(messageId, obj, {
                blobUrl: url,
                source: 'URL.createObjectURL',
              });
            }
          }
        }
      } catch (_) {}
      return url;
    };
    window.URL.revokeObjectURL = function telegramRevokeObjectURLHook(url) {
      try {
        if (window.SCRM_BLOB_MAP.has(url)) window.SCRM_BLOB_MAP.delete(url);
      } catch (_) {}
      return prevRevokeObjectURL(url);
    };
  }

  if (!window.__telegramPlayHooked) {
    window.__telegramPlayHooked = true;
    const prevPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function telegramVoicePlayHook() {
      const item = getMessageItemFromNode(this);
      if (item) {
        const messageId = getTelegramVoiceMessageId(item);
        if (messageId) setCurrentTarget(messageId, item, 'HTMLMediaElement.play');
      }
      const src = String(this.currentSrc || this.src || '').trim();
      const activeMessageId = String(state.current?.messageId || '').trim();
      if (activeMessageId && src.startsWith('blob:')) {
        bindBlobUrlToCurrentMessage(src, 'HTMLMediaElement.play');
      } else if (activeMessageId && isTelegramProgressiveVoiceUrl(src)) {
        logProgressiveVoiceUrl(src, { source: 'HTMLMediaElement.play' });
        rememberAudioUrl(activeMessageId, src, { source: 'HTMLMediaElement.play', contentType: 'audio/ogg' });
        getBlobFromCacheStorage(src).then((blob) => {
          if (blob?.size) {
            rememberProgressiveBlob(src, blob, {
              messageId: activeMessageId,
              source: 'HTMLMediaElement.play:cache',
              contentType: 'audio/ogg',
            });
          }
        });
      }
      return prevPlay.apply(this, arguments);
    };
  }

  const hookAudioElement = (audio) => {
    if (!audio || state.hookedAudio?.has?.(audio)) return;
    state.hookedAudio = state.hookedAudio || new WeakSet();
    state.hookedAudio.add(audio);
    const captureFromSrc = () => {
      const src = String(audio.currentSrc || audio.src || '').trim();
      if (!src) return;
      const item = getMessageItemFromNode(audio);
      const messageId = item ? getTelegramVoiceMessageId(item) : state.current?.messageId;
      if (!messageId) return;
      setCurrentTarget(messageId, item || state.current?.messageItem, 'audio.element');
      if (isTelegramProgressiveVoiceUrl(src)) {
        logProgressiveVoiceUrl(src, { source: 'audio.element' });
        rememberAudioUrl(messageId, src, { source: 'audio.element', contentType: 'audio/ogg' });
        const cached = getCachedProgressiveBlob(src);
        if (cached) bindNetworkBlob(cached, { blobUrl: src, url: src, source: 'audio.element-cache', messageId });
        return;
      }
      const cached = window.SCRM_BLOB_MAP?.get(src);
      if (cached) bindNetworkBlob(cached, { blobUrl: src, url: src, source: 'audio.element', messageId });
    };
    audio.addEventListener('play', captureFromSrc);
    audio.addEventListener('loadeddata', captureFromSrc, { once: true });
    audio.addEventListener('canplaythrough', captureFromSrc, { once: true });
    if (audio.src || audio.currentSrc) captureFromSrc();
  };

  const hookExistingAudioElements = () => {
    try {
      document.querySelectorAll('audio').forEach((audio) => hookAudioElement(audio));
    } catch (_) {}
  };

  const observeAudioElements = () => {
    if (state.audioMutationObserver) return;
    try {
      state.audioMutationObserver = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
          mutation.addedNodes.forEach((node) => {
            if (node instanceof HTMLAudioElement) hookAudioElement(node);
            else if (node?.querySelectorAll) node.querySelectorAll('audio').forEach((audio) => hookAudioElement(audio));
          });
        });
      });
      state.audioMutationObserver.observe(document.documentElement, { childList: true, subtree: true });
    } catch (_) {}
  };

  if (!window.__telegramVoiceDomHooked) {
    window.__telegramVoiceDomHooked = true;
    const originalCreateElement = document.createElement.bind(document);
    document.createElement = function telegramVoiceCreateElement(tag, options) {
      const el = originalCreateElement(tag, options);
      if (String(tag || '').toLowerCase() === 'audio') hookAudioElement(el);
      return el;
    };
    const OriginalAudio = window.Audio;
    if (typeof OriginalAudio === 'function') {
      window.Audio = function TelegramVoiceAudio(...args) {
        const audio = new OriginalAudio(...args);
        hookAudioElement(audio);
        return audio;
      };
      window.Audio.prototype = OriginalAudio.prototype;
    }
  }

  if (!window.__telegramVoiceNetworkHooked) {
    window.__telegramVoiceNetworkHooked = true;
    const originalFetch = nativeFetch;
    window.fetch = async function telegramVoiceFetchHook(input, init) {
      const url = normalizeUrl(input);
      const res = await originalFetch.call(this, input, init);
      try {
        if (!res?.ok) return res;
        const type = String(res.headers?.get?.('content-type') || '');
        if (!isTrustedVoiceNetworkResponse(url, type)) return res;
        res
          .clone()
          .arrayBuffer()
          .then((arrayBuffer) => {
            if (!arrayBuffer?.byteLength) return;
            const blob = new Blob([arrayBuffer], { type: type || 'audio/ogg' });
            if (isTelegramProgressiveVoiceUrl(url)) {
              rememberProgressiveBlob(url, blob, {
                contentType: type,
                source: 'fetch-intercept',
                messageId: resolveActiveMessageId(),
              });
              return;
            }
            const messageId = resolveActiveMessageId();
            if (messageId) bindNetworkBlob(blob, { url, contentType: type, source: 'fetch', messageId });
          })
          .catch(() => {});
      } catch (_) {}
      return res;
    };

    const originalXhrOpen = XMLHttpRequest.prototype.open;
    const originalXhrSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function telegramVoiceXhrOpen(method, url, ...rest) {
      this.__telegramVoiceUrl = normalizeUrl(url);
      return originalXhrOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function telegramVoiceXhrSend(...args) {
      this.addEventListener(
        'load',
        function telegramVoiceXhrLoad() {
          try {
            const messageId = resolveActiveMessageId();
            if (this.status < 200 || this.status >= 300) return;
            const url = String(this.__telegramVoiceUrl || '');
            const type = String(this.getResponseHeader?.('content-type') || '');
            if (!isTrustedVoiceNetworkResponse(url, type)) return;
            const body = this.response;
            const bindBody = (blob) => {
              if (!(blob instanceof Blob) || !blob.size) return;
              if (isTelegramProgressiveVoiceUrl(url)) {
                rememberProgressiveBlob(url, blob, {
                  contentType: type,
                  source: 'xhr-intercept',
                  messageId,
                });
                return;
              }
              if (messageId) bindNetworkBlob(blob, { url, contentType: type, source: 'xhr', messageId });
            };
            if (body instanceof Blob && body.size) {
              bindBody(body);
            } else if (body instanceof ArrayBuffer && body.byteLength) {
              bindBody(new Blob([body], { type: type || 'audio/ogg' }));
            }
          } catch (_) {}
        },
        { once: true },
      );
      return originalXhrSend.apply(this, args);
    };
  }

  const stopTelegramVoicePlaybackInItem = (messageItem) => {
    if (!messageItem) return false;
    let stopped = false;
    const voiceRoot = messageItem.querySelector('.message-content.voice') || messageItem;
    const pauseBtn =
      voiceRoot?.querySelector('button[aria-label="Pause audio"]') ||
      voiceRoot?.querySelector('.toogle-play-wrapper.pause button');
    if (pauseBtn) {
      dispatchDomClick(pauseBtn);
      stopped = true;
    }
    messageItem.querySelectorAll('audio').forEach((audio) => {
      try {
        audio.pause();
        audio.currentTime = 0;
        stopped = true;
      } catch (_) {}
    });
    return stopped;
  };

  const closeTelegramVoicePlayer = () => {
    const closeBtn =
      document.querySelector('button[title="Close player"]') ||
      document.querySelector('button[aria-label="Close player"]');
    if (!closeBtn) return false;
    return dispatchDomClick(closeBtn);
  };

  const dispatchDomClick = (el) => {
    if (!el) return false;
    const opts = { bubbles: true, cancelable: true, view: window };
    try {
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
      el.dispatchEvent(new MouseEvent('click', opts));
    } catch (_) {}
    try {
      el.click();
    } catch (_) {}
    return true;
  };

  const getTelegramVoicePlayButton = (messageItem) => {
    const voiceRoot = messageItem?.querySelector?.('.message-content.voice') || messageItem;
    if (!voiceRoot) return null;
    return (
      voiceRoot.querySelector('.toogle-play-wrapper.play button.toggle-play') ||
      voiceRoot.querySelector('button.toggle-play[aria-label="Play audio"]') ||
      voiceRoot.querySelector('button[aria-label="Play audio"]') ||
      voiceRoot.querySelector('.toogle-play-wrapper button') ||
      voiceRoot.querySelector('.Audio .toggle-play') ||
      voiceRoot.querySelector('button[aria-label="Pause audio"]') ||
      voiceRoot.querySelector('.Audio-player-play')
    );
  };

  const triggerTelegramVoicePlay = (messageItem) => {
    if (!messageItem) return false;
    const btn = getTelegramVoicePlayButton(messageItem);
    if (!btn) return false;
    const messageId = getTelegramVoiceMessageId(messageItem);
    if (messageId) setCurrentTarget(messageId, messageItem, 'triggerTelegramVoicePlay');
    return dispatchDomClick(btn);
  };

  const onVoiceUiPointer = (event) => {
    if (event?.target?.closest?.(VOICE_UI_IGNORE_SELECTOR)) return;
    const control = event?.target?.closest?.(VOICE_PLAY_SELECTOR);
    if (!control || isExcludedVoiceDomNode(control)) return;
    const messageItem = getMessageItemFromNode(control);
    if (!messageItem) return;
    const messageId = getTelegramVoiceMessageId(messageItem);
    if (!messageId) return;
    setCurrentTarget(messageId, messageItem, event.type);
    const blobUrl = getTelegramVoiceBlobUrlFromMessageItem(messageItem);
    if (blobUrl && window.SCRM_BLOB_MAP?.has(blobUrl)) {
      const blob = window.SCRM_BLOB_MAP.get(blobUrl);
      rememberValidatedAudioEntry(messageId, blob, { blobUrl, source: 'voice-ui-map' });
    }
  };

  document.addEventListener('pointerdown', onVoiceUiPointer, true);
  document.addEventListener('mousedown', onVoiceUiPointer, true);
  document.addEventListener('click', onVoiceUiPointer, true);

  const fetchBlobFromUrl = async (blobUrl) => {
    const url = String(blobUrl || '').trim();
    if (!url) return null;
    if (url.startsWith('blob:') && window.SCRM_BLOB_MAP?.has(url)) return window.SCRM_BLOB_MAP.get(url);
    if (isTelegramProgressiveVoiceUrl(url)) return getCachedProgressiveBlob(url);
    return null;
  };

  const captureProgressiveVoiceUrl = (url, detail = {}) => {
    const voiceUrl = String(url || '').trim();
    if (!isTelegramProgressiveVoiceUrl(voiceUrl)) return null;
    logProgressiveVoiceUrl(voiceUrl, { source: detail.source || 'capture' });
    const messageId = resolveActiveMessageId(detail);
    if (messageId) rememberAudioUrl(messageId, voiceUrl, detail);
    const cached = getCachedProgressiveBlob(voiceUrl);
    if (cached && messageId) {
      rememberAudioEntry(messageId, cached, {
        blobUrl: voiceUrl,
        source: detail.source || 'progressive-cache',
        contentType: detail.contentType || cached.type || 'audio/ogg',
      });
      return voiceUrl;
    }
    getBlobFromCacheStorage(voiceUrl).then((blob) => {
      if (blob?.size) {
        rememberProgressiveBlob(voiceUrl, blob, {
          messageId,
          source: `${detail.source || 'capture'}:cache`,
          contentType: detail.contentType || 'audio/ogg',
        });
      }
    });
    return voiceUrl;
  };

  if (!window.__telegramAudioSrcHooked) {
    window.__telegramAudioSrcHooked = true;
    const handleAudioSrc = (audio, rawUrl) => {
      const url = String(rawUrl || '').trim();
      if (!url) return;
      const item = getMessageItemFromNode(audio);
      const messageId = item ? getTelegramVoiceMessageId(item) : state.current?.messageId;
      if (!messageId) return;
      if (isTelegramProgressiveVoiceUrl(url)) {
        captureProgressiveVoiceUrl(url, { messageId, source: 'audio.src', contentType: 'audio/ogg' });
        return;
      }
      if (url.startsWith('blob:')) {
        const blob = window.SCRM_BLOB_MAP?.get(url);
        if (blob?.size) bindNetworkBlob(blob, { url, contentType: blob.type, source: 'audio.src-blob', messageId });
      }
    };
    const srcDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
    if (srcDesc?.set) {
      Object.defineProperty(HTMLMediaElement.prototype, 'src', {
        configurable: true,
        enumerable: srcDesc.enumerable,
        get: srcDesc.get,
        set(value) {
          handleAudioSrc(this, value);
          return srcDesc.set.call(this, value);
        },
      });
    }
    const originalSetAttribute = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function telegramVoiceSetAttribute(name, value) {
      const result = originalSetAttribute.call(this, name, value);
      if (this instanceof HTMLMediaElement && String(name || '').toLowerCase() === 'src') {
        handleAudioSrc(this, value);
      }
      return result;
    };
  }

  if (!window.__telegramVoicePerfHooked) {
    window.__telegramVoicePerfHooked = true;
    try {
      const observer = new PerformanceObserver((list) => {
        list.getEntries().forEach((entry) => {
          const url = String(entry.name || '');
          if (!isTelegramProgressiveVoiceUrl(url)) return;
          logProgressiveVoiceUrl(url, { source: 'performance.resource' });
          const messageId = resolveActiveMessageId();
          if (messageId) {
            captureProgressiveVoiceUrl(url, { messageId, source: 'performance.resource', contentType: 'audio/ogg' });
          }
        });
      });
      observer.observe({ type: 'resource', buffered: true });
    } catch (_) {}
  }

  const readBlobFromMessageItem = async (messageItem, options = {}) => {
    if (!messageItem) return null;
    const messageId = getTelegramVoiceMessageId(messageItem);
    const sessionOnly = options.sessionOnly === true;
    const acceptBlob = async (blob) => {
      if (!(blob instanceof Blob) || !blob.size) return null;
      return (await looksLikeAudioBlob(blob)) ? blob : null;
    };

    if (!sessionOnly && messageId) {
      const cached = await readCachedBlobForMessage(messageId);
      if (cached) return cached;
    }

    const blobUrl = getTelegramVoiceBlobUrlFromMessageItem(messageItem);
    if (blobUrl) {
      const blob = await fetchBlobFromUrl(blobUrl);
      const ok = await acceptBlob(blob);
      if (ok) {
        if (messageId) rememberAudioEntry(messageId, ok, { blobUrl, source: 'voice-element' });
        return ok;
      }
    }

    if (sessionOnly) {
      const globalMedia = getGlobalVoiceMedia();
      if (messageId && globalMedia?.src?.startsWith('blob:')) {
        const sessionUrls = getProgressiveUrlsForSession();
        if (sessionUrls.length) {
          noteSessionProgressiveUrl(globalMedia.src);
          const blob = window.SCRM_BLOB_MAP?.get(globalMedia.src);
          const ok = await acceptBlob(blob);
          if (ok) {
            rememberAudioEntry(messageId, ok, { blobUrl: globalMedia.src, source: 'global-audio-blob' });
            return ok;
          }
        }
      }

      const fromCache = await tryResolveProgressiveVoiceFromCache(messageId);
      if (fromCache) return fromCache;

      const recent = tryAttachRecentBlob(messageId);
      if (recent) return recent;
    }

    return null;
  };

  window.__telegramVoiceSetTranslateTarget = (messageItem) => {
    if (!messageItem) return null;
    const messageId = getTelegramVoiceMessageId(messageItem);
    if (!messageId) return null;
    return setCurrentTarget(messageId, messageItem, 'translate-button');
  };

  window.stopTelegramVoicePlaybackInItem = stopTelegramVoicePlaybackInItem;
  window.closeTelegramVoicePlayer = closeTelegramVoicePlayer;

  window.getTelegramVoiceBlobForMessageItem = async (messageItem, options = {}) => {
    const messageId = getTelegramVoiceMessageId(messageItem);
    const timeoutMs = Number(options.timeoutMs || 20000);
    const intervalMs = Number(options.intervalMs || 150);
    const playRetryMs = Number(options.playRetryMs || 2000);

    const existing = await readCachedBlobForMessage(messageId);
    if (existing) {
      if (options.pauseAfterCapture !== false) stopTelegramVoicePlaybackInItem(messageItem);
      return existing;
    }

    if (messageId) setCurrentTarget(messageId, messageItem, 'getTelegramVoiceBlobForMessageItem');
    state.captureSession = { messageId, startedAt: Date.now(), progressiveUrl: '' };

    let lastPlayAttempt = 0;
    let playAttempts = 0;
    const maxPlayAttempts = 2;
    const tryTriggerPlay = () => {
      if (options.triggerPlay === false) return false;
      if (playAttempts >= maxPlayAttempts) return false;
      const now = Date.now();
      if (now - lastPlayAttempt < playRetryMs) return false;
      lastPlayAttempt = now;
      playAttempts += 1;
      return triggerTelegramVoicePlay(messageItem);
    };

    tryTriggerPlay();
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (messageId) setCurrentTarget(messageId, messageItem, 'getTelegramVoiceBlobForMessageItem.poll');
      hookExistingAudioElements();
      const blob = await readBlobFromMessageItem(messageItem, { sessionOnly: true });
      if (blob) {
        stopTelegramVoicePlaybackInItem(messageItem);
        state.captureSession = null;
        return blob;
      }
      tryTriggerPlay();
      await delay(intervalMs);
    }

    const globalMedia = getGlobalVoiceMedia();
    if (globalMedia?.audio && state.captureSession?.messageId === messageId) {
      noteSessionProgressiveUrl(globalMedia.src);
      const captured = await captureBlobFromMediaElement(globalMedia.audio);
      if (captured?.size) {
        if (messageId) {
          rememberAudioEntry(messageId, captured, {
            blobUrl: globalMedia.src,
            source: 'media-stream-capture',
            contentType: captured.type || 'audio/webm',
          });
        }
        stopTelegramVoicePlaybackInItem(messageItem);
        state.captureSession = null;
        return captured;
      }
    }

    state.captureSession = null;
    throw new Error('未找到可读取的语音数据，请先播放该语音后重试');
  };

  class TelegramAudioPcmConverter {
    static async toPcm(blob, options = {}) {
      const targetSampleRate = Number(options.sampleRate || 16000);
      const channels = Number(options.channels || 1);
      const audioContext = new (window.AudioContext || window.webkitAudioContext)();
      if (audioContext.state === 'suspended') await audioContext.resume();

      const decodeBlob = async (inputBlob) => {
        const sourceBuffer = await inputBlob.arrayBuffer();
        return audioContext.decodeAudioData(sourceBuffer.slice(0));
      };

      let decodedBuffer;
      try {
        decodedBuffer = await decodeBlob(blob);
      } catch (firstError) {
        try {
          decodedBuffer = await decodeBlob(await normalizeAudioBlob(blob));
        } catch (secondError) {
          const message = String(firstError?.message || secondError?.message || 'unable to decode audio data');
          throw new Error(message);
        }
      }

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

  window.TelegramAudioPcmConverter = TelegramAudioPcmConverter;
  window.convertTelegramVoiceBlobToPcm = async (blob, options) => {
    const Converter =
      window.TelegramAudioPcmConverter || window.ZaloAudioPcmConverter || window.WhatsAppAudioPcmConverter;
    if (!Converter?.toPcm) throw new Error('PCM 转码器未就绪');
    return Converter.toPcm(blob, options);
  };

  window.getTelegramVoicePcmForMessageItem = async (messageItem, options = {}) => {
    try {
      const blob = await window.getTelegramVoiceBlobForMessageItem(messageItem, options);
      stopTelegramVoicePlaybackInItem(messageItem);
      if (!(blob instanceof Blob) || !blob.size) throw new Error('语音数据为空');
      return window.convertTelegramVoiceBlobToPcm(blob, options.pcmOptions || {});
    } finally {
      stopTelegramVoicePlaybackInItem(messageItem);
    }
  };

  const ctx = window.__chat365_telegram_ctx;
  if (ctx) {
    ctx.getTelegramVoiceBlobForMessageItem = window.getTelegramVoiceBlobForMessageItem;
    ctx.getTelegramVoicePcmForMessageItem = window.getTelegramVoicePcmForMessageItem;
    ctx.setTelegramVoiceCurrentTarget = window.__telegramVoiceSetTranslateTarget;
  }

  hookExistingAudioElements();
  observeAudioElements();
})();
