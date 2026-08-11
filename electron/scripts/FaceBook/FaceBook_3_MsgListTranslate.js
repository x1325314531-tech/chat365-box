(() => {
  const ctx = window.__chat365_fb_ctx;//序号1-9业务逻辑的固定代码
  if (!ctx?.ipc) return;//序号1-9业务逻辑的固定代码
  if (window._state_fb_?.msgTranslateBound) return;//序号1-9业务逻辑的固定代码
  (window._state_fb_ = window._state_fb_ || {}).msgTranslateBound = true;//序号1-9业务逻辑的固定代码//防止脚本被重复注入时，重复绑定事件、重复创建定时器、重复发请求。
  const ipc = ctx.ipc;//序号1-9业务逻辑的固定代码

  /** 独立翻译配置 sessionKey，与 FaceBook_1_Bootstrap `ctx.buildFbTranslateSessionKey` 同源（fb_${userId}_${chatId}） */
  const buildFbTranslateSessionKey = () => {
    try {
      if (typeof ctx.buildFbTranslateSessionKey === 'function') {
        return String(ctx.buildFbTranslateSessionKey() || '').trim();
      }
    } catch (_) {}
    return '';
  };

  const optionalSessionKeyPayload = () => {
    const sk = buildFbTranslateSessionKey();
    return sk ? { sessionKey: sk } : {};
  };

  const getContent_FriendName_CurrentChat =
    typeof ctx.getContent_FriendName_CurrentChat === 'function'
      ? ctx.getContent_FriendName_CurrentChat
      : () => '';
  const shouldSkipTranslateContent = ctx.shouldSkipTranslateContent;
  const isPureEmojiText =
    typeof ctx.isPureEmojiText === 'function' ? ctx.isPureEmojiText : () => false;
  const isPureNumberText =
    typeof ctx.isPureNumberText === 'function' ? ctx.isPureNumberText : () => false;

  const FB_MSG_TRANSLATION_CLASS = '__chat365_fb_msg_translation__';
  const FB_MSG_TRANSLATION_OUTGOING_CLASS = '__chat365_fb_msg_translation_outgoing__';
  const FB_MSG_TRANSLATION_INCOMING_CLASS = '__chat365_fb_msg_translation_incoming__';
  const FB_MSG_TRANSLATION_STYLE_ID = '__chat365_fb_msg_translation_style__';
  const FB_MSG_TRANSLATION_KEY_ATTR = 'data-chat365-message-key';
  const FB_MSG_TRANSLATION_CACHE_MAX = 300;
  const completedTranslationKeys = new Set();
  const translationResultCache = new Map(); 
  const translationPendingKeys = new Set();
  const FB_MSG_TRANS_BLOCK_ATTR = 'data-chat365-trans-block';
  const FB_MSG_TRANSLATION_DONE_ATTR = 'data-chat365-translated';
  const FB_MSG_TRANSLATION_REAL_CLASS = '__chat365_fb_msg_translation_real__';
  const FB_MSG_TRANSLATION_DEBUG_CLASS = '__chat365_fb_msg_translation_debug__';
  const FB_MSG_TRANSLATION_RETRY_CLASS = '__chat365_fb_msg_translation_retry__';
  const FB_MSG_TRANSLATION_RETRY_BTN_CLASS = '__chat365_fb_msg_translation_retry_btn__';
  /** 语音消息：在气泡内挂载与翻译 retry 同形的按钮（暂不绑定业务点击）。 */
  const FB_VOICE_BLOB_WRAP_ATTR = 'data-chat365-voice-blob-wrap';
  const FB_VOICE_BLOB_BTN_ATTR = 'data-chat365-voice-blob-btn';
  const FB_VOICE_BLOB_DOWNLOAD_BTN_ATTR = 'data-chat365-voice-blob-download-btn';
  const FB_VOICE_BLOB_RESULT_ATTR = 'data-chat365-voice-blob-result';
  const FB_VOICE_BLOB_WRAP_CLASS = '__chat365_fb_voice_blob_wrap__';
  const FB_VOICE_BLOB_ROW_CLASS = '__chat365_fb_voice_blob_row__';
  const FB_VOICE_BLOB_BTN_CLASS = '__chat365_fb_voice_blob_btn__';
  const FB_VOICE_BLOB_DOWNLOAD_BTN_CLASS = '__chat365_fb_voice_blob_download_btn__';
  const FB_VOICE_BLOB_RESULT_CLASS = '__chat365_fb_voice_blob_result__';
  const FB_IMAGE_TRANSLATE_WRAP_ATTR = 'data-chat365-image-translate-wrap';
  const FB_IMAGE_TRANSLATE_BTN_ATTR = 'data-chat365-image-translate-btn';
  const FB_IMAGE_TRANSLATE_RESULT_ATTR = 'data-chat365-image-translate-result';
  const FB_IMAGE_TRANSLATE_WRAP_CLASS = '__chat365_fb_image_translate_wrap__';
  const FB_IMAGE_TRANSLATE_ROW_CLASS = '__chat365_fb_image_translate_row__';
  const FB_IMAGE_TRANSLATE_RESULT_CLASS = '__chat365_fb_image_translate_result__';

  /** 当前可见消息气泡（实现见 FaceBook_1_Bootstrap `ctx.getFbMessengerConversationMessageItems`） */
  const getConversationSearchRoot = () =>
    typeof ctx.getFbMessengerConversationSearchRoot === 'function'
      ? ctx.getFbMessengerConversationSearchRoot()
      : null;

  const hasRenderableImage = (node) => {
    if (!node || typeof node.querySelectorAll !== 'function') return false;
    try {
      return Array.from(node.querySelectorAll('img')).some((img) => {
        const alt = String(img.getAttribute('alt') || '').trim();
        if (/^seen by\b/i.test(alt)) return false;
        if (/border-radius\s*:\s*50%/i.test(String(img.getAttribute('style') || ''))) return false;
        const rect = img.getBoundingClientRect?.();
        const width = Number(img.getAttribute('width') || Math.round(rect?.width || 0) || img.naturalWidth || 0);
        const height = Number(img.getAttribute('height') || Math.round(rect?.height || 0) || img.naturalHeight || 0);
        const src = String(img.getAttribute('src') || img.src || '');
        return /^(data:image|blob:|https?:\/\/)/i.test(src) && width >= 50 && height >= 50;
      });
    } catch (_) {
      return false;
    }
  };

  const getConversationMessageItems = () => {
    const baseItems =
      typeof ctx.getFbMessengerConversationMessageItems === 'function'
        ? ctx.getFbMessengerConversationMessageItems()
        : [];
    const searchRoot = getConversationSearchRoot();
    if (!searchRoot || typeof searchRoot.querySelectorAll !== 'function') return baseItems;
    const mediaItems = Array.from(searchRoot.querySelectorAll('[data-message-id], [role="article"]')).filter((node) => {
      if (!hasRenderableImage(node)) return false;
      if (baseItems.some((item) => item === node || item.contains?.(node) || node.contains?.(item))) return false;
      const rect = node.getBoundingClientRect?.();
      return !!rect && rect.width >= 30 && rect.height >= 12;
    });
    return baseItems.concat(mediaItems);
  };

  const rememberCompletedTranslation = (messageKey, translated) => {
    if (!messageKey) return;
    if (translationResultCache.has(messageKey)) translationResultCache.delete(messageKey);
    translationResultCache.set(messageKey, translated);
    completedTranslationKeys.delete(messageKey);
    completedTranslationKeys.add(messageKey);
    while (translationResultCache.size > FB_MSG_TRANSLATION_CACHE_MAX) {
      const oldestKey = translationResultCache.keys().next().value;
      if (oldestKey == null) break;
      translationResultCache.delete(oldestKey);
      completedTranslationKeys.delete(oldestKey);
    }
  };

  // 翻译缓存的 epoch：用于“切换目标语言时”避免旧请求把旧语言结果回填到新 UI 上。
  let translateEpoch = 0;
  // 当前目标语言（用于 buildMessageKey，保证缓存按语言维度区分）
  let currentTargetLang = 'zh';
  /** 当前会话对方显示名（getContent_FriendName_CurrentChat），供 getMessageDirection 与界面语言解耦 */
  let cachedFriendDisplayName = '';

  const normalizeLangCode = (code, fallback = 'zh') => {
    if (!code) return fallback;
    // const normalized = String(code).toLowerCase();
    // const mapping = {
    //   'zh-cn': 'zh',
    //   'zh-tw': 'zh-tw',
    //   'zh-hk': 'zh-tw',
    //   'en-us': 'en',
    //   'en-gb': 'en',
    // };
    // return mapping[normalized] || normalized || fallback;
    return String(code).trim();//不修改大小写和替换，完全跟接口一致！
  };

  let translateConfigNewCache = null;
  let translateConfigNewCacheSessionKey = '';
  let lastToLang = currentTargetLang;
  // 重要：首屏翻译前先等待一次 toLang hydrate 完成，避免默认值导致“首屏用错语言”。
  let langHydratePromise = null;

  // 读取 translateConfigNew（持久化键 translateConfigNewV2），从中取 receiveSettings.rec_LanguageTarget 作为 toLang
  const fetchTranslateConfigNew = async ({ force = false } = {}) => {
    const sessionKey = buildFbTranslateSessionKey();
    if (
      !force &&
      translateConfigNewCache &&
      sessionKey === translateConfigNewCacheSessionKey
    ) {
      return translateConfigNewCache;
    }
    try {
      const opts = sessionKey ? { sessionKey } : {};
      const getConfig =
        typeof window.electronAPI?.getTranslateConfigNew === 'function'
          ? () => window.electronAPI.getTranslateConfigNew(opts)
          : () => ctx.invokeWithPlatform('controller.translateConfigCtr.getTranslateConfigNew', opts);
      const latest = await getConfig();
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
    const receive = cfg?.receiveSettings || {};
    const toLang = normalizeLangCode(receive.rec_LanguageTarget, 'zh');
    currentTargetLang = toLang;
    return toLang;
  };

  // 接收自动翻译开关：仅当 rec_auto_translate === true 时才允许调用翻译接口。
  const isReceiveAutoTranslateEnabled = (cfg) => {
    const raw = cfg?.receiveSettings?.rec_auto_translate;
    if (raw === true) return true;
    if (typeof raw === 'string') return raw.toLowerCase() === 'true';
    return false;
  };

  /** 仅作用于 __chat365_* 类，恢复虚线分隔与收发颜色（不影响 Messenger 其它节点）。 */
  const ensureMessageTranslationStyle = () => {
    if (document.getElementById(FB_MSG_TRANSLATION_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = FB_MSG_TRANSLATION_STYLE_ID;
    style.textContent = `
      .${FB_MSG_TRANSLATION_CLASS} { margin-top: 6px; padding-top: 6px; font-size: 12px; line-height: 1.4; word-break: break-word; opacity: 0.96; pointer-events: none; }
      .${FB_MSG_TRANSLATION_CLASS}.${FB_MSG_TRANSLATION_OUTGOING_CLASS} { border-top: 1px dashed rgba(255, 255, 255, 0.72); color: #ffffff; }
      .${FB_MSG_TRANSLATION_CLASS}.${FB_MSG_TRANSLATION_INCOMING_CLASS} { border-top: 1px dashed rgba(0, 0, 0, 0.55); color: #1c1e21; }
      .${FB_MSG_TRANSLATION_CLASS}.${FB_MSG_TRANSLATION_DEBUG_CLASS}.${FB_MSG_TRANSLATION_OUTGOING_CLASS},
      .${FB_MSG_TRANSLATION_CLASS}.${FB_MSG_TRANSLATION_DEBUG_CLASS}.${FB_MSG_TRANSLATION_INCOMING_CLASS} { margin-top: 4px; padding-top: 4px; border-top: none; font-size: 11px; line-height: 1.35; opacity: 0.88; }
      .${FB_MSG_TRANSLATION_CLASS}.${FB_MSG_TRANSLATION_RETRY_CLASS} { pointer-events: auto; display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
      .${FB_MSG_TRANSLATION_RETRY_BTN_CLASS} { border: none; outline: none; cursor: pointer; line-height: 0; border-radius: 8px; padding: 5px; width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; }
      .${FB_MSG_TRANSLATION_RETRY_BTN_CLASS} svg { width: 18px; height: 18px; display: block; }
      .${FB_MSG_TRANSLATION_OUTGOING_CLASS} .${FB_MSG_TRANSLATION_RETRY_BTN_CLASS} { background: #25D366; color: #ffffff; }
      .${FB_MSG_TRANSLATION_INCOMING_CLASS} .${FB_MSG_TRANSLATION_RETRY_BTN_CLASS} { background: #25D366; color: #ffffff; }
      .${FB_VOICE_BLOB_WRAP_CLASS} { margin-top: 0px; padding: 0; border: 0; display: flex; flex-direction: column; gap: 6px; max-width: 218px; pointer-events: auto;background: white;padding-top: 5px; }
      .${FB_VOICE_BLOB_WRAP_CLASS}.${FB_MSG_TRANSLATION_OUTGOING_CLASS} { margin-left: auto; align-items: flex-end; }
      .${FB_VOICE_BLOB_WRAP_CLASS}.${FB_MSG_TRANSLATION_INCOMING_CLASS} { margin-right: auto; align-items: flex-start; }
      .${FB_VOICE_BLOB_ROW_CLASS} { display: flex; width: 100%; gap: 15px; }
      .${FB_VOICE_BLOB_WRAP_CLASS}.${FB_MSG_TRANSLATION_OUTGOING_CLASS} .${FB_VOICE_BLOB_ROW_CLASS} { justify-content: flex-end; }
      .${FB_VOICE_BLOB_WRAP_CLASS}.${FB_MSG_TRANSLATION_INCOMING_CLASS} .${FB_VOICE_BLOB_ROW_CLASS} { justify-content: flex-end; }
      .${FB_VOICE_BLOB_DOWNLOAD_BTN_CLASS} { display: none !important; background: #7a8aa0 !important; color: #ffffff !important; }
      .${FB_VOICE_BLOB_BTN_CLASS} { border: 0; outline: none; cursor: pointer; min-height: 30px; padding: 6px 10px; border-radius: 16px; display: inline-flex; align-items: center; gap: 6px; font-size: 12px; line-height: 16px; font-weight: 600; box-shadow: none; }
      .${FB_VOICE_BLOB_BTN_CLASS} svg { width: 15px; height: 15px; display: block; flex: 0 0 auto; }
      .${FB_VOICE_BLOB_WRAP_CLASS}.${FB_MSG_TRANSLATION_INCOMING_CLASS} .${FB_VOICE_BLOB_BTN_CLASS} { background: var(--comment-background, #f0f2f5); color: var(--primary-text, #050505); }
      .${FB_VOICE_BLOB_WRAP_CLASS}.${FB_MSG_TRANSLATION_OUTGOING_CLASS} .${FB_VOICE_BLOB_BTN_CLASS} { background: var(--chat-outgoing-message-bubble-background-color, #0084ff); color: #ffffff; }
      .${FB_VOICE_BLOB_BTN_CLASS}:disabled { cursor: default; opacity: 0.72; }
      .${FB_VOICE_BLOB_RESULT_CLASS} { box-sizing: border-box; width: 100%; padding: 8px 10px; border-radius: 16px; font-size: 13px; line-height: 18px; word-break: break-word; white-space: pre-wrap; }
      .${FB_VOICE_BLOB_WRAP_CLASS}.${FB_MSG_TRANSLATION_INCOMING_CLASS} .${FB_VOICE_BLOB_RESULT_CLASS} { background: var(--comment-background, #f0f2f5); color: var(--primary-text, #050505); border-top-left-radius: 6px; }
      .${FB_VOICE_BLOB_WRAP_CLASS}.${FB_MSG_TRANSLATION_OUTGOING_CLASS} .${FB_VOICE_BLOB_RESULT_CLASS} { background: var(--surface-background, #ffffff); color: var(--primary-text, #050505); border-top-right-radius: 6px; }
      .${FB_IMAGE_TRANSLATE_WRAP_CLASS} { margin-top: 6px; padding: 0; border: 0; display: flex; flex-direction: column; gap: 6px; max-width: 300px; pointer-events: auto; }
      .${FB_IMAGE_TRANSLATE_WRAP_CLASS}.${FB_MSG_TRANSLATION_OUTGOING_CLASS} { margin-left: auto; align-self: flex-end; align-items: flex-end; text-align: right; }
      .${FB_IMAGE_TRANSLATE_WRAP_CLASS}.${FB_MSG_TRANSLATION_INCOMING_CLASS} { margin-right: auto; align-self: flex-start; align-items: flex-start; text-align: left; }
      .${FB_IMAGE_TRANSLATE_ROW_CLASS} { display: flex; width: 100%; justify-content: flex-end; }
      .${FB_IMAGE_TRANSLATE_RESULT_CLASS} { box-sizing: border-box; width: 100%; padding: 8px 10px; border-radius: 16px; font-size: 13px; line-height: 18px; word-break: break-word; white-space: pre-wrap; }
      .${FB_IMAGE_TRANSLATE_WRAP_CLASS}.${FB_MSG_TRANSLATION_INCOMING_CLASS} .${FB_IMAGE_TRANSLATE_RESULT_CLASS} { background: var(--comment-background, #f0f2f5); color: var(--primary-text, #050505); border-top-left-radius: 6px; }
      .${FB_IMAGE_TRANSLATE_WRAP_CLASS}.${FB_MSG_TRANSLATION_OUTGOING_CLASS} .${FB_IMAGE_TRANSLATE_RESULT_CLASS} { background: var(--surface-background, #ffffff); color: var(--primary-text, #050505); border-top-right-radius: 6px; }
    `;
    (document.head || document.documentElement).appendChild(style);
  };

  /**
   * 收发方向：从 aria-label 解析发送者——先匹配时间，再在时间之后找第一个 ， / , / 、，取其与下一冒号之间的片段；与 cachedFriendDisplayName 做包含匹配。
   * 解析规则见 .1planning/开发文档-facebook。
   */
  const getMessageDirection = (messageItem) => {//判断可能不全！！！
    const label = String(messageItem?.getAttribute?.('aria-label') || '');
    const fullName = String(cachedFriendDisplayName || '').trim();
    if (/\bby\s+you\b/i.test(label) || /,\s*you\s*$/i.test(label)) {
      return 'outgoing';
    }

    let extracted = '';
    const s = label;
    if (s) {
      const timeRe = /\d{1,2}:\d{2}(?:\s*[AaPp][Mm]|[AaPp][Mm])?/g;
      let m;
      while ((m = timeRe.exec(s)) !== null) {
        const afterTime = s.slice(m.index + m[0].length);
        const commaIdx = afterTime.search(/[，,、]/);
        if (commaIdx < 0) continue;
        const afterComma = afterTime.slice(commaIdx + 1).replace(/^\s+/, '');
        const colonPos = afterComma.search(/[：:]/);
        if (colonPos < 0) continue;
        const token = afterComma.slice(0, colonPos).trim();
        if (token) {
          extracted = token;
          break;
        }
      }
    }
    extracted = String(extracted || '').trim();
    if (extracted) {
      const selfTok = String(extracted)
        .trim()
        .normalize('NFD')
        .replace(/\p{M}+/gu, '')
        .toLowerCase();
      if (selfTok === 'you' || selfTok === '你' || selfTok === 'tú' || selfTok === 'tu'  || selfTok === 'vous'  || selfTok === 'ты' || selfTok === 'du'
        || selfTok === 'あなた' || selfTok === 'anata'   || selfTok === '너' || selfTok === '당신' ||     selfTok === 'você' || selfTok === 'sie'  || selfTok === 'ты ty'  || selfTok === 'คุณ' || selfTok === 'أنتَ'     || selfTok === 'तुम'    || selfTok === 'εσύ esý'  
      ) 
        return 'outgoing';
      if (fullName) {
        const fn = fullName.toLowerCase();
        const ex = extracted.toLowerCase();
        if (fn.includes(ex) || ex.includes(fn)) return 'incoming';
      }  else{
        return 'incoming';
      }
    }

    // aria-label 会随 Messenger 语言和版本变化。标签无法确认时，再按气泡在整行中的位置判断；
    // 仍无法确认则返回 unknown，自动回复历史会跳过它，避免把我方消息误当成对方新消息。
    try {
      const candidates = Array.from(messageItem?.querySelectorAll?.('div[dir="auto"]') || [])
        .filter((node) => {
          if (node.closest(`.${FB_MSG_TRANSLATION_CLASS}`)) return false;
          if (node.closest(`[${FB_MSG_TRANS_BLOCK_ATTR}="1"]`)) return false;
          return String(node.textContent || '').trim();
        });
      const body = candidates[candidates.length - 1];
      const rowRect = messageItem?.getBoundingClientRect?.();
      const bodyRect = body?.getBoundingClientRect?.();
      if (rowRect?.width >= 120 && bodyRect?.width > 0) {
        const offset = bodyRect.left + bodyRect.width / 2 - (rowRect.left + rowRect.width / 2);
        const threshold = Math.max(24, rowRect.width * 0.08);
        if (offset > threshold) return 'outgoing';
        if (offset < -threshold) return 'incoming';
      }
    } catch (_) {}

    try {
      const media = Array.from(messageItem?.querySelectorAll?.('img') || []).find((img) => {
        const alt = String(img.getAttribute('alt') || '').trim();
        if (/^seen by\b/i.test(alt)) return false;
        if (/border-radius\s*:\s*50%/i.test(String(img.getAttribute('style') || ''))) return false;
        const rect = img.getBoundingClientRect?.();
        const width = Number(img.getAttribute('width') || Math.round(rect?.width || 0) || img.naturalWidth || 0);
        const height = Number(img.getAttribute('height') || Math.round(rect?.height || 0) || img.naturalHeight || 0);
        return width >= 50 && height >= 50;
      });
      const rowRect = messageItem?.getBoundingClientRect?.();
      const mediaRect = media?.getBoundingClientRect?.();
      if (rowRect?.width >= 120 && mediaRect?.width > 0) {
        const offset = mediaRect.left + mediaRect.width / 2 - (rowRect.left + rowRect.width / 2);
        const threshold = Math.max(24, rowRect.width * 0.08);
        if (offset > threshold) return 'outgoing';
        if (offset < -threshold) return 'incoming';
      }
    } catch (_) {}

    return 'unknown';
  };

  const toShortHash = (input = '') => {
    const str = String(input);
    let h1 = 0xdeadbeef ^ str.length;
    let h2 = 0x41c6ce57 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return `${(h2 >>> 0).toString(16)}${(h1 >>> 0).toString(16)}`;
  };

  const buildMessageKey = (messageItem, toLang) => {
    const label = String(messageItem?.getAttribute?.('aria-label') || '').trim();
    const normalizedToLang = normalizeLangCode(toLang, 'zh');
    // aria-label 随界面语言变化，不做正则拆分；整体与目标语言组成 raw 再哈希。
    const raw = `${label}|${normalizedToLang}`;
    return { key: `mk_${toShortHash(raw)}`, raw };
  };

  const normMsgText = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  const isLikelyMessengerDeletedMessageText = (text) => {
    const t = normMsgText(text)
      .replace(/[\u200b\u200c\u200d\ufeff]/g, '')
      .replace(/[。.!！]+$/g, '')
      .trim();
    if (!t) return false;
    if (/^(你|您|.+?)(?:已)?(?:删除|撤回|移除)了(?:一|1)条消息$/i.test(t)) return true;
    if (/^(?:you|.+?)\s+(?:deleted|removed|unsent)\s+(?:a|one)\s+message$/i.test(t)) return true;
    return false;
  };

  /** 排除 Sent 行、以及底部「Enter, Message sent …」无障碍副本等，避免误当成气泡正文（见 .1planning/0427#4）。 */
  const isLikelyMessengerChromeText = (text) => {
    const t = normMsgText(text);
    if (!t) return true;
    if (/^sent(\s+\d+\s*[smhd]\s+ago)?$/i.test(t)) return true;
    if (/^enter,?\s*message sent\b/i.test(t)) return true;
    if (isLikelyMessengerDeletedMessageText(t)) return true;
    return false;
  };

  /** 消息气泡内主正文：Messenger 通常挂在 div[dir="auto"] 上（与 getMsgItemText / pickMessageTextLeaf 共用）。 */
  const getPrimaryMessageBodyDivDirAuto = (messageItem) => {
    if (!messageItem) return null;
    const candidates = Array.from(messageItem.querySelectorAll('div[dir="auto"]')).filter((node) => {
      if (!messageItem.contains(node)) return false;
      if (node.closest(`.${FB_MSG_TRANSLATION_CLASS}`)) return false;
      if (node.closest(`[${FB_MSG_TRANS_BLOCK_ATTR}="1"]`)) return false;
      const t = normMsgText(node.textContent || '');
      if (!t || isLikelyMessengerChromeText(t)) return false;
      return true;
    });
    return candidates.length ? candidates[candidates.length - 1] : null;
  };

  /** 正文：取消息体内主正文 div[dir="auto"] 的纯文本（innerText，回退 textContent）。 */
  const getMsgItemText = (messageItem) => {
    const leaf = getPrimaryMessageBodyDivDirAuto(messageItem);
    if (!leaf) return '';
    const text = leaf.innerText != null ? leaf.innerText : leaf.textContent;
    return String(text || '').trim();
  };

  /** 是否为语音/音频类气泡（与 .1planning 中 Audio scrubber / audio 结构一致）。 */
  const isMsgItemVoice = (messageItem) => {
    if (!messageItem || typeof messageItem.querySelector !== 'function') return false;
    try {
      const article = messageItem.closest?.('[role="article"]');
      if (messageItem.querySelector('audio') || article?.querySelector?.('audio')) return true;
      if (messageItem.querySelector('[aria-label="Audio scrubber"]') || article?.querySelector?.('[aria-label="Audio scrubber"]'))
        return true;
    } catch (_) {}
    return false;
  };

  const getMessageMediaSearchRoots = (messageItem) => {
    const roots = [];
    const pushRoot = (node) => {
      if (node && typeof node.querySelectorAll === 'function' && !roots.includes(node)) {
        roots.push(node);
      }
    };
    pushRoot(messageItem);
    pushRoot(messageItem?.closest?.('[data-message-id]'));
    pushRoot(messageItem?.closest?.('[role="article"]'));
    return roots;
  };

  const getMsgItemImage = (messageItem) => {
    if (!messageItem || typeof messageItem.querySelectorAll !== 'function') return null;
    try {
      const roots = getMessageMediaSearchRoots(messageItem);
      const article = roots.find((node) => node?.matches?.('[role="article"]')) || roots[roots.length - 1] || messageItem;
      const isValidMessageImage = (img) => {
        if (img.closest(`.${FB_MSG_TRANSLATION_CLASS}`)) return false;
        if (img.closest(`[${FB_MSG_TRANS_BLOCK_ATTR}="1"]`)) return false;
        if (img.closest(`[${FB_VOICE_BLOB_WRAP_ATTR}="1"]`)) return false;
        if (img.closest(`[${FB_IMAGE_TRANSLATE_WRAP_ATTR}="1"]`)) return false;
        const alt = String(img.getAttribute('alt') || '').trim();
        if (/^seen by\b/i.test(alt)) return false;
        const rect = img.getBoundingClientRect?.();
        const width = Number(img.getAttribute('width') || Math.round(rect?.width || 0) || img.naturalWidth || 0);
        const height = Number(img.getAttribute('height') || Math.round(rect?.height || 0) || img.naturalHeight || 0);
        const src = String(img.getAttribute('src') || img.src || '');
        const isPhotoAlt = /open photo|photo|image|图片|照片/i.test(alt);
        const isLikelyLarge = width >= 80 && height >= 80;
        const isImageSrc = /^(data:image|blob:|https?:\/\/)/i.test(src);
        const isAvatarLike =
          /border-radius\s*:\s*50%/i.test(String(img.getAttribute('style') || '')) ||
          (!!alt && !isPhotoAlt && width <= 80 && height <= 80);
        return isImageSrc && !isAvatarLike && (isPhotoAlt || isLikelyLarge);
      };
      const imgs = roots.flatMap((root) => Array.from(root.querySelectorAll('img'))).filter((img, index, list) =>
        list.indexOf(img) === index && isValidMessageImage(img)
      );
      if (imgs.length) return imgs[0];

      return Array.from(article.querySelectorAll('img')).find((img) => {
        if (!article.contains(img)) return false;
        const alt = String(img.getAttribute('alt') || '').trim();
        if (/^seen by\b/i.test(alt)) return false;
        if (/border-radius\s*:\s*50%/i.test(String(img.getAttribute('style') || ''))) return false;
        const rect = img.getBoundingClientRect?.();
        const width = Number(img.getAttribute('width') || Math.round(rect?.width || 0) || img.naturalWidth || 0);
        const height = Number(img.getAttribute('height') || Math.round(rect?.height || 0) || img.naturalHeight || 0);
        return width >= 80 && height >= 80;
      }) || null;
    } catch (_) {
      return null;
    }
  };

  const isMsgItemImage = (messageItem) => !!getMsgItemImage(messageItem);

  /** Messenger 里 `<audio>` 常在 `role="article"` 整卡内，而不一定在带 aria-roledescription 的子节点下。 */
  const getVoiceBubbleArticleRoot = (messageItem) => {
    try {
      return messageItem?.closest?.('[role="article"]') || messageItem;
    } catch (_) {
      return messageItem;
    }
  };

  /**
   * Messenger 语音条外层：常见为 `cursor:pointer` + 固定高度（与 scrubber 同一条横向控件行）。
   * 按钮必须插在该行之后，勿插在 `<audio>` 与同 flex 行子节点之间，否则会叠在同一行或跑到上方。
   */
  const findMessengerVoiceControlRow = (messageItem, article) => {
    const scrub =
      messageItem.querySelector('[aria-label="Audio scrubber"]') ||
      article.querySelector('[aria-label="Audio scrubber"]');
    const audio = article.querySelector('audio') || messageItem.querySelector('audio');
    let n = scrub || audio;
    if (!n) return null;
    for (let d = 0; d < 20 && n; d++) {
      const st = String(n.getAttribute?.('style') || '');
      if (/cursor\s*:\s*pointer/i.test(st) && /\d+\s*px/.test(st)) return n;
      n = n.parentElement;
      if (!n || !(messageItem.contains(n) || article.contains(n))) break;
    }
    return null;
  };

  /** 在整条语音控件行下方插入节点（DOM 上位于语音气泡容器 nextSibling 之前）。 */
  const mountWrapperAfterVoiceUi = (messageItem, wrapper) => {
    if (!messageItem || !wrapper) return;
    try {
      const article = getVoiceBubbleArticleRoot(messageItem);
      const row = findMessengerVoiceControlRow(messageItem, article);
      if (row && row.parentElement?.parentElement && (messageItem.contains(row.parentElement) || article.contains(row.parentElement))) {
        const bubble = row.parentElement;
        const pp = bubble.parentElement;
        const width = Math.round(row.getBoundingClientRect?.().width || 0);
        if (width > 0) wrapper.style.width = `${width}px`;
        if (bubble.nextSibling) pp.insertBefore(wrapper, bubble.nextSibling);
        else pp.appendChild(wrapper);
        return;
      }
      const scrub =
        messageItem.querySelector('[aria-label="Audio scrubber"]') ||
        article.querySelector('[aria-label="Audio scrubber"]');
      if (scrub?.parentElement?.parentElement) {
        const host = scrub.parentElement;
        const pp = host.parentElement;
        const width = Math.round(host.getBoundingClientRect?.().width || 0);
        if (width > 0) wrapper.style.width = `${width}px`;
        if ((messageItem.contains(pp) || article.contains(pp)) && host.nextSibling) {
          pp.insertBefore(wrapper, host.nextSibling);
          return;
        }
        if (messageItem.contains(pp) || article.contains(pp)) {
          pp.appendChild(wrapper);
          return;
        }
      }
      const audio = article.querySelector('audio') || messageItem.querySelector('audio');
      if (audio && audio.parentElement && (messageItem.contains(audio.parentElement) || article.contains(audio.parentElement))) {
        const p = audio.parentElement;
        const width = Math.round(audio.getBoundingClientRect?.().width || 0);
        if (width > 0) wrapper.style.width = `${width}px`;
        if (audio.nextSibling) p.insertBefore(wrapper, audio.nextSibling);
        else p.appendChild(wrapper);
        return;
      }
    } catch (_) {}
    try {
      const article = getVoiceBubbleArticleRoot(messageItem);
      if (article && (article.contains(messageItem) || messageItem.contains(article))) {
        article.appendChild(wrapper);
        return;
      }
    } catch (_) {}
    mountTranslationWrapper(messageItem, resolveMessageTranslationHost(messageItem), wrapper);
  };

  /** 在语音消息正下方展示语音翻译按钮；点击后先模拟回填中文译文。 */
  const extractVoiceTranslatedText = (value) => {
    if (value == null) return '';
    if (typeof value === 'string') {
      const text = value.trim();
      if (text.startsWith('{') || text.startsWith('[')) {
        try {
          const parsed = JSON.parse(text);
          return extractVoiceTranslatedText(parsed);
        } catch (_) {}
      }
      return text;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        const text = extractVoiceTranslatedText(item);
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
        const text = extractVoiceTranslatedText(value[key]);
        if (text) return text;
      }
      for (const [key, item] of Object.entries(value)) {
        if (['messageId', 'fromLang', 'toLang', 'format', 'rate'].includes(key)) continue;
        const text = extractVoiceTranslatedText(item);
        if (text) return text;
      }
    }
    return '';
  };

  const ensureVoiceBlobRetryUi = (messageItem) => {
    if (!messageItem || !messageItem.isConnected) return;
    const article = getVoiceBubbleArticleRoot(messageItem);
    if (
      messageItem.querySelector(`[${FB_VOICE_BLOB_BTN_ATTR}="1"]`) ||
      article?.querySelector?.(`[${FB_VOICE_BLOB_BTN_ATTR}="1"]`)
    ) {
      return;
    }

    const direction = getMessageDirection(messageItem);
    const dirClass = direction === 'outgoing' ? FB_MSG_TRANSLATION_OUTGOING_CLASS : FB_MSG_TRANSLATION_INCOMING_CLASS;
    const messageId = String(messageItem.getAttribute('data-message-id') || '').trim();

    const wrapper = document.createElement('div');
    wrapper.className = `${FB_VOICE_BLOB_WRAP_CLASS} ${dirClass}`;
    wrapper.setAttribute(FB_VOICE_BLOB_WRAP_ATTR, '1');
    wrapper.style.cssText = 'width:218px;';

    const retryLine = document.createElement('div');
    retryLine.className = FB_VOICE_BLOB_ROW_CLASS;

    const downloadBtn = document.createElement('button');
    downloadBtn.className = `${FB_MSG_TRANSLATION_RETRY_BTN_CLASS} ${FB_VOICE_BLOB_DOWNLOAD_BTN_CLASS}`;
    downloadBtn.type = 'button';
    downloadBtn.setAttribute(FB_VOICE_BLOB_DOWNLOAD_BTN_ATTR, '1');
    downloadBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 3v12"></path>
      <path d="M7 10l5 5 5-5"></path>
      <path d="M5 21h14"></path>
    </svg>`;
    downloadBtn.title = '下载语音';
    downloadBtn.setAttribute('aria-label', '下载语音');
    downloadBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (downloadBtn.disabled) return;
      downloadBtn.disabled = true;
      downloadBtn.title = '正在下载语音...';
      downloadBtn.setAttribute('aria-label', '正在下载语音...');
      Promise.resolve()
        .then(() => {
          const fn = window.FacebookVoiceActions?.downloadAudio || window.downloadFacebookVoiceAudio;
          if (typeof fn !== 'function') throw new Error('语音下载能力未就绪');
          return fn(messageId);
        })
        .then(() => {
          downloadBtn.title = '重新下载语音';
          downloadBtn.setAttribute('aria-label', '重新下载语音');
        })
        .catch((error) => {
          console.error('[FaceBook_3_MessageTranslate] voice download failed:', error);
          downloadBtn.title = error?.message || '语音下载失败';
          downloadBtn.setAttribute('aria-label', error?.message || '语音下载失败');
        })
        .finally(() => {
          downloadBtn.disabled = false;
        });
    });

    const retryBtn = document.createElement('button');
    retryBtn.className = FB_MSG_TRANSLATION_RETRY_BTN_CLASS;
    retryBtn.type = 'button';
    retryBtn.setAttribute(FB_VOICE_BLOB_BTN_ATTR, '1');
    retryBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 8l6 6"></path>
      <path d="M4 14l6-6 2-3"></path>
      <path d="M2 5h12"></path>
      <path d="M7 2h1"></path>
      <path d="M22 22l-5-10-5 10"></path>
      <path d="M14 18h6"></path>
    </svg>`;
    retryBtn.title = '点击翻译语音';
    retryBtn.setAttribute('aria-label', '点击翻译语音');
    retryBtn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (retryBtn.disabled) return;
      const account = await ctx.fetchAccountInfo();
      if (account && Number(account.voiceTranslated) === 0) {
        window.electronAPI?.showNotification?.({ message: '无语音翻译权限，请联系管理员开启', type: 'is-danger', duration: 1500 });
        return;
      }
      if (!messageId) {
        console.error('[FaceBook_3_MessageTranslate] voice translate missing messageId');
        return;
      }
      console.log('[FaceBook_3_MessageTranslate] voice translate click:', messageId);
      retryBtn.disabled = true;
      retryBtn.title = '正在翻译语音...';
      retryBtn.setAttribute('aria-label', '正在翻译语音...');

      let resultLine = wrapper.querySelector(`[${FB_VOICE_BLOB_RESULT_ATTR}="1"]`);
      if (!resultLine) {
        resultLine = document.createElement('div');
        resultLine.className = FB_VOICE_BLOB_RESULT_CLASS;
        resultLine.setAttribute(FB_VOICE_BLOB_RESULT_ATTR, '1');
        wrapper.appendChild(resultLine);
      }
      resultLine.textContent = '正在识别语音并翻译...';

      Promise.resolve()
        .then(() => {
          const fn = window.FacebookVoiceActions?.translateAudio || window.translateFacebookVoiceAudio;
          if (typeof fn !== 'function') throw new Error('语音翻译能力未就绪');
          return fn(messageId);
        })
        .then((res) => {
          const translated = extractVoiceTranslatedText(res?.data);
          resultLine.textContent = translated || (res?.success ? '语音翻译完成，但未返回译文。' : (res?.msg || '语音翻译失败'));
          retryBtn.title = '重新翻译语音';
          retryBtn.setAttribute('aria-label', '重新翻译语音');
        })
        .catch((error) => {
          console.error('[FaceBook_3_MessageTranslate] voice translate failed:', error);
          resultLine.textContent = error?.message || '语音翻译失败';
          retryBtn.title = '重新翻译语音';
          retryBtn.setAttribute('aria-label', '重新翻译语音');
        })
        .finally(() => {
          retryBtn.disabled = false;
        });
    });

    retryLine.appendChild(downloadBtn);
    retryLine.appendChild(retryBtn);
    wrapper.appendChild(retryLine);
    mountWrapperAfterVoiceUi(messageItem, wrapper);
  };

  const mountWrapperAfterImageUi = (messageItem, imageEl, wrapper) => {
    if (!messageItem || !imageEl || !wrapper) return;
    try {
      const mediaButton = imageEl.closest('[role="button"]');
      const anchor = mediaButton || imageEl.closest('div') || imageEl;
      const width = Math.round((mediaButton || imageEl).getBoundingClientRect?.().width || Number(imageEl.getAttribute('width') || 0));
      if (width > 0) wrapper.style.width = `${Math.min(width, 300)}px`;
      const parent = anchor?.parentElement;
      if (parent && (messageItem.contains(parent) || parent.contains(messageItem))) {
        if (anchor.nextSibling) parent.insertBefore(wrapper, anchor.nextSibling);
        else parent.appendChild(wrapper);
        return;
      }
    } catch (_) {}
    mountTranslationWrapper(messageItem, resolveMessageTranslationHost(messageItem), wrapper);
  };

  const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('读取图片数据失败'));
    reader.readAsDataURL(blob);
  });

  const getImageDataUrlForTranslate = async (imageEl) => {
    const src = String(imageEl?.currentSrc || imageEl?.src || imageEl?.getAttribute?.('src') || '').trim();
    if (src.startsWith('data:image/')) return src;

    if (src) {
      try {
        const res = await fetch(src, { credentials: 'include' });
        if (res?.ok) {
          const blob = await res.blob();
          if (blob?.size > 0) return await blobToDataUrl(blob);
        }
      } catch (error) {
        console.warn('[FB图片翻译] fetch 图片数据失败，尝试截图:', error);
      }
    }

    const captureTarget = imageEl.closest?.('[role="button"]') || imageEl.parentElement || imageEl;
    if (typeof window.html2canvas === 'function' && captureTarget) {
      const canvas = await window.html2canvas(captureTarget, {
        useCORS: true,
        allowTaint: true,
        backgroundColor: null,
        scale: 2,
        logging: false,
        onclone: (clonedDoc) => {
          clonedDoc
            .querySelectorAll?.(`[${FB_IMAGE_TRANSLATE_WRAP_ATTR}="1"], [${FB_VOICE_BLOB_WRAP_ATTR}="1"], .${FB_MSG_TRANSLATION_CLASS}`)
            .forEach((node) => {
              node.style.display = 'none';
            });
        },
      });
      const dataUrl = canvas.toDataURL('image/png', 0.92);
      if (dataUrl && dataUrl.length > 200) return dataUrl;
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

  const getImageSourceMetaForHistory = (messageItem, imageEl) => {
    const src = String(imageEl?.currentSrc || imageEl?.src || imageEl?.getAttribute?.('src') || '').trim();
    const alt = String(imageEl?.getAttribute?.('alt') || '').trim();
    const rect = imageEl?.getBoundingClientRect?.();
    const width = Number(imageEl?.getAttribute?.('width') || Math.round(rect?.width || 0) || imageEl?.naturalWidth || 0);
    const height = Number(imageEl?.getAttribute?.('height') || Math.round(rect?.height || 0) || imageEl?.naturalHeight || 0);
    const rawMessageId = String(messageItem?.getAttribute?.('data-message-id') || '').trim();
    const label = String(messageItem?.getAttribute?.('aria-label') || '').trim();
    const imageSrcHash = toShortHash([src, alt, width, height].join('|'));
    const messageId = rawMessageId || `fb_dom_${toShortHash([label, imageSrcHash].join('|'))}`;
    return {
      messageId,
      imageSrc: src,
      imageSrcHash,
      imageAlt: alt,
      width,
      height,
    };
  };

  const buildImageHistoryEntry = async (messageItem, type) => {
    const imageEl = getMsgItemImage(messageItem);
    if (!imageEl) return null;
    const meta = getImageSourceMetaForHistory(messageItem, imageEl);
    try {
      return {
        type,
        content: `image::pending:${meta.imageSrcHash}`,
        mediaType: 'image',
        ...meta,
        imageDataUrl: await getImageDataUrlForTranslate(imageEl),
      };
    } catch (error) {
      console.warn('[FaceBook history] get image data failed:', error);
      return {
        type,
        content: `image::pending:${meta.imageSrcHash}`,
        mediaType: 'image',
        ...meta,
        imageDataUrl: '',
        error: error?.message || String(error || ''),
      };
    }
  };

  const ensureMsgItemTranslateImage = (messageItem) => {
    if (!messageItem || !messageItem.isConnected) return;
    if (messageItem.querySelector(`[${FB_IMAGE_TRANSLATE_BTN_ATTR}="1"]`)) return;

    const imageEl = getMsgItemImage(messageItem);
    if (!imageEl) return;

    const direction = getMessageDirection(messageItem);
    const dirClass = direction === 'outgoing' ? FB_MSG_TRANSLATION_OUTGOING_CLASS : FB_MSG_TRANSLATION_INCOMING_CLASS;
    const wrapper = document.createElement('div');
    wrapper.className = `${FB_IMAGE_TRANSLATE_WRAP_CLASS} ${dirClass}`;
    wrapper.setAttribute(FB_IMAGE_TRANSLATE_WRAP_ATTR, '1');
    wrapper.style.cssText = 'width:300px;';
    if (direction === 'outgoing') {
      wrapper.style.marginLeft = 'auto';
      wrapper.style.alignSelf = 'flex-end';
    }

    const retryLine = document.createElement('div');
    retryLine.className = FB_IMAGE_TRANSLATE_ROW_CLASS;

    const retryBtn = document.createElement('button');
    retryBtn.className = FB_MSG_TRANSLATION_RETRY_BTN_CLASS;
    retryBtn.type = 'button';
    retryBtn.setAttribute(FB_IMAGE_TRANSLATE_BTN_ATTR, '1');
    retryBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 8l6 6"></path>
      <path d="M4 14l6-6 2-3"></path>
      <path d="M2 5h12"></path>
      <path d="M7 2h1"></path>
      <path d="M22 22l-5-10-5 10"></path>
      <path d="M14 18h6"></path>
    </svg>`;
    retryBtn.title = '点击翻译图片';
    retryBtn.setAttribute('aria-label', '点击翻译图片');
    retryBtn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (retryBtn.disabled) return;
      const account = await ctx.fetchAccountInfo();
      if(account && Number(account.imageTranslated)===0){
        window.electronAPI?.showNotification?.({ message: '无图片翻译权限，请联系管理员开启', type: 'is-danger',duration:1500 });
        return;
      }
      retryBtn.disabled = true;
      retryBtn.title = '正在翻译图片...';
      retryBtn.setAttribute('aria-label', '正在翻译图片...');

      let resultLine = wrapper.querySelector(`[${FB_IMAGE_TRANSLATE_RESULT_ATTR}="1"]`);
      if (!resultLine) {
        resultLine = document.createElement('div');
        resultLine.className = FB_IMAGE_TRANSLATE_RESULT_CLASS;
        resultLine.setAttribute(FB_IMAGE_TRANSLATE_RESULT_ATTR, '1');
        wrapper.appendChild(resultLine);
      }
      resultLine.textContent = '正在识别图片并翻译...';

      try {
        const imageData = await getImageDataUrlForTranslate(imageEl);
        const res = await ctx.invokeWithPlatform('controller.translateWorkCtr.translateImage', {
          imageData,
          messageId: String(messageItem.getAttribute?.('data-message-id') || '').trim(),
          ...optionalSessionKeyPayload(),
        });
        if (!res?.success) {
          throw new Error(res?.msg || '图片翻译失败');
        }
        const translated = extractVoiceTranslatedText(res?.data);
        resultLine.textContent = translated || '图片翻译无返回';
      } catch (error) {
        console.error('[FB图片翻译] 翻译失败:', error);
        resultLine.textContent = `图片翻译失败：${error?.message || '服务异常'}`;
      } finally {
        retryBtn.title = '重新翻译图片';
        retryBtn.setAttribute('aria-label', '重新翻译图片');
        retryBtn.disabled = false;
      }
    });

    retryLine.appendChild(retryBtn);
    wrapper.appendChild(retryLine);
    mountWrapperAfterImageUi(messageItem, imageEl, wrapper);
  };

  /**
   * 后端 history 约定（与业务文档一致）：
   * - type `user`：对方发的消息（incoming）
   * - type `assistant`：本人发的消息（outgoing）
   */
  const historyTypeFromMessageItem = (messageItem) => {
    const direction = getMessageDirection(messageItem);
    if (direction === 'outgoing') return 'assistant';
    if (direction === 'incoming') return 'user';
    return '';
  };

  /**
   * 当前会话气泡正文中，文档顺序下最新的 N 条（列表末尾更接近当前输入）。
   * @param {number} n 需要保留的条数（上限 50）
   * @param {{ filterPureNumber?: boolean, filterPureEmoji?: boolean }} [options]
   * @returns {{ type: 'user'|'assistant', content: string }[]} 时间正序 [较旧, ..., 较新]；type 语义见 historyTypeFromMessageItem 注释
   */
  const getLatestConversationMessageTexts = (n, options = {}) => {
    const count = Math.max(0, Math.min(50, Math.floor(Number(n) || 0)));
    if (!count) return [];
    const { filterPureNumber = false, filterPureEmoji = false } = options;
    const items = getConversationMessageItems();
    const pickedNewestFirst = [];
    for (let i = items.length - 1; i >= 0 && pickedNewestFirst.length < count; i--) {
      const el = items[i];
      const t = getMsgItemText(el);
      if (!t) continue;
      if (filterPureNumber && isPureNumberText(t)) continue;
      if (filterPureEmoji && isPureEmojiText(t)) continue;
      const type = historyTypeFromMessageItem(el);
      if (!type) continue;
      pickedNewestFirst.push({ type, content: t });
    }
    return pickedNewestFirst.reverse();
  };

  const getLatestConversationMessageHistory = async (n, options = {}) => {
    const count = Math.max(0, Math.min(50, Math.floor(Number(n) || 0)));
    if (!count) return [];
    const { filterPureNumber = false, filterPureEmoji = false, includeImages = true } = options;
    const items = getConversationMessageItems();
    const pickedNewestFirst = [];
    for (let i = items.length - 1; i >= 0 && pickedNewestFirst.length < count; i--) {
      const el = items[i];
      const type = historyTypeFromMessageItem(el);
      if (!type) continue;

      const t = getMsgItemText(el);
      const textOk = !!t && !(filterPureNumber && isPureNumberText(t)) && !(filterPureEmoji && isPureEmojiText(t));
      const imageEntry = includeImages ? await buildImageHistoryEntry(el, type) : null;
      if (!textOk && !imageEntry) continue;

      if (imageEntry) pickedNewestFirst.push(imageEntry);
      if (textOk) pickedNewestFirst.push({ type, content: t });
    }
    return pickedNewestFirst.reverse();
  };

  const invokeNormalTranslate = async (content) => {
    await fetchTranslateConfigNew();
    const translate = (p) => ctx.invokeWithPlatform('controller.translateWorkCtr.normalTranslate', p);
    return translate({ content, scene: 'receive', ...optionalSessionKeyPayload() });
  };

  /** 定位气泡正文对应的叶子节点（dir=auto 的正文 div），供宿主解析与「只在气泡父级内」插入译文。 */
  const pickMessageTextLeaf = (messageItem) => getPrimaryMessageBodyDivDirAuto(messageItem);

  const resolveMessageTranslationHost = (messageItem) => {
    const leaf = pickMessageTextLeaf(messageItem);
    return leaf?.parentElement || messageItem.querySelector('[role="presentation"]') || messageItem;
  };

  const mountTranslationWrapper = (messageItem, host, wrapper) => {
    const leaf = pickMessageTextLeaf(messageItem);
    const parent = leaf?.parentElement;
    if (parent && leaf && messageItem.contains(parent) && parent.isConnected) {
      parent.insertBefore(wrapper, leaf.nextSibling);
    } else if (parent && messageItem.contains(parent) && parent.isConnected) {
      parent.appendChild(wrapper);
    } else if (host && host.isConnected && messageItem.contains(host)) {
      host.appendChild(wrapper);
    } else {
      messageItem.appendChild(wrapper);
    }
  };

  const removeTranslationBlock = (messageItem) => {
    messageItem.querySelectorAll(`[${FB_MSG_TRANS_BLOCK_ATTR}="1"]`).forEach((node) => node?.remove?.());
  };

  const insertTranslationBlock = (messageItem, host, realText, messageMeta, messageKey, debugTag) => {
    const direction = getMessageDirection(messageItem);
    const dirClass = direction === 'outgoing' ? FB_MSG_TRANSLATION_OUTGOING_CLASS : FB_MSG_TRANSLATION_INCOMING_CLASS;
    const wrapper = document.createElement('div');
    wrapper.setAttribute(FB_MSG_TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(FB_MSG_TRANSLATION_KEY_ATTR, messageKey);
    wrapper.style.cssText = 'margin:0;padding:0;border:0;display:block;max-width:100%;';

    const realLine = document.createElement('div');
    realLine.className = `${FB_MSG_TRANSLATION_CLASS} ${FB_MSG_TRANSLATION_REAL_CLASS} ${dirClass}`;
    realLine.textContent = realText;

    const debugLine = document.createElement('div');
    debugLine.className = `${FB_MSG_TRANSLATION_CLASS} ${FB_MSG_TRANSLATION_DEBUG_CLASS} ${dirClass}`;
    debugLine.textContent = `你好 | ${messageMeta.raw} | ${messageKey} | ${debugTag}`;

    wrapper.appendChild(realLine);
    // wrapper.appendChild(debugLine);====>测试用的
    // 仅在正文父级内、紧跟正文叶子之后插入，避免破坏整行 flex；颜色与虚线由 ensureMessageTranslationStyle 注入的专用样式控制。
    mountTranslationWrapper(messageItem, host, wrapper);
  
  };

  const insertRetryBlock = (messageItem, host, messageMeta, messageKey, reasonText = '') => {
    const direction = getMessageDirection(messageItem);
    const dirClass = direction === 'outgoing' ? FB_MSG_TRANSLATION_OUTGOING_CLASS : FB_MSG_TRANSLATION_INCOMING_CLASS;
    const wrapper = document.createElement('div');
    wrapper.setAttribute(FB_MSG_TRANS_BLOCK_ATTR, '1');
    wrapper.setAttribute(FB_MSG_TRANSLATION_KEY_ATTR, messageKey);
    wrapper.style.cssText = 'margin:0;padding:0;border:0;display:block;max-width:100%;';

    const retryLine = document.createElement('div');
    retryLine.className = `${FB_MSG_TRANSLATION_CLASS} ${FB_MSG_TRANSLATION_RETRY_CLASS} ${dirClass}`;
    const retryBtn = document.createElement('button');
    retryBtn.className = FB_MSG_TRANSLATION_RETRY_BTN_CLASS;
    retryBtn.type = 'button';
    retryBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 8l6 6"></path>
      <path d="M4 14l6-6 2-3"></path>
      <path d="M2 5h12"></path>
      <path d="M7 2h1"></path>
      <path d="M22 22l-5-10-5 10"></path>
      <path d="M14 18h6"></path>
    </svg>`;
    retryBtn.title = reasonText ? `${reasonText}，点击翻译` : '点击翻译';
    retryBtn.setAttribute('aria-label', reasonText ? `${reasonText}，点击翻译` : '点击翻译');
    if (reasonText) {
      retryBtn.setAttribute('data-retry-reason', reasonText);
    }
    retryBtn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (translationPendingKeys.has(messageKey)) return;
      removeTranslationBlock(messageItem);
      await renderMessageTranslationLine(messageItem, { force: true }).catch(() => {});
    });

    retryLine.appendChild(retryBtn);
    wrapper.appendChild(retryLine);
    mountTranslationWrapper(messageItem, host, wrapper);
  };

  const renderMessageTranslationLine = async (messageItem, options = {}) => {
    const force = !!options?.force;
    if (force) {
      removeTranslationBlock(messageItem);
    } else if (messageItem.querySelector(`[${FB_MSG_TRANS_BLOCK_ATTR}="1"]`)) {
      return;
    }
    const sourceText = getMsgItemText(messageItem);
    const voiceBubble = isMsgItemVoice(messageItem);
    if (voiceBubble) {
      ensureVoiceBlobRetryUi(messageItem);//语音翻译，先隐藏。
    }
    if (isMsgItemImage(messageItem)) {
      ensureMsgItemTranslateImage(messageItem);
    }
    
    if (!sourceText) return;
    if (typeof shouldSkipTranslateContent === 'function' && shouldSkipTranslateContent(sourceText)) return;
    const messageMeta = buildMessageKey(messageItem, currentTargetLang);
    const messageKey = messageMeta.key;
    messageItem.setAttribute(FB_MSG_TRANSLATION_KEY_ATTR, messageKey);
    const host = resolveMessageTranslationHost(messageItem);
    if (!host) return;

    // 监听仍保留，但当“接收自动翻译”关闭时不执行翻译调用与译文渲染。
    const cfg = await fetchTranslateConfigNew();
    if (!isReceiveAutoTranslateEnabled(cfg)) {
      return;
    }

    const fromCache = completedTranslationKeys.has(messageKey) && translationResultCache.has(messageKey);
    if (fromCache) {
      const cached = String(translationResultCache.get(messageKey) || '').trim();
      if (cached && document.contains(messageItem)) {
        messageItem.setAttribute(FB_MSG_TRANSLATION_DONE_ATTR, '1');
        const hostCached = resolveMessageTranslationHost(messageItem);
        if (hostCached) insertTranslationBlock(messageItem, hostCached, cached, messageMeta, messageKey, 'OLD');
      }
      return;
    }

    if (translationPendingKeys.has(messageKey)) return;
    translationPendingKeys.add(messageKey);
    // 保存当前 epoch：如果中途发生“切语言”，则丢弃旧请求写回
    const myEpoch = translateEpoch;
    try {
      const res = await invokeNormalTranslate(sourceText);
      if (myEpoch !== translateEpoch) return;
      const translated = String(res?.data?.translatedContent || '').trim();
      if (!res?.success || !translated) {
        if (!document.contains(messageItem) || messageItem.querySelector(`[${FB_MSG_TRANS_BLOCK_ATTR}="1"]`)) return;
        const hostFail = resolveMessageTranslationHost(messageItem);
        if (!hostFail) return;
        insertRetryBlock(messageItem, hostFail, messageMeta, messageKey, res?.msg || '翻译失败');
        return;
      }
      if (!document.contains(messageItem) || messageItem.querySelector(`[${FB_MSG_TRANS_BLOCK_ATTR}="1"]`)) return;
      rememberCompletedTranslation(messageKey, translated);
      messageItem.setAttribute(FB_MSG_TRANSLATION_DONE_ATTR, '1');
      const hostAfter = resolveMessageTranslationHost(messageItem);
      if (!hostAfter) return;
      insertTranslationBlock(messageItem, hostAfter, translated, messageMeta, messageKey, 'NEW');
    } catch (err) {
      console.error('[FaceBook_3_MessageTranslate] message translation:', err);
      if (!document.contains(messageItem) || messageItem.querySelector(`[${FB_MSG_TRANS_BLOCK_ATTR}="1"]`)) return;
      const hostFail = resolveMessageTranslationHost(messageItem);
      if (!hostFail) return;
      insertRetryBlock(messageItem, hostFail, messageMeta, messageKey, '翻译异常');
    } finally {
      translationPendingKeys.delete(messageKey);
    }
  };

  const renderTranslationUiForMessages = () => {
    
    ensureMessageTranslationStyle();
    const items = getConversationMessageItems();
    // console.log('【列表消息变化】触发：33333333333333=>'+items.length);
    items.forEach((item) => renderMessageTranslationLine(item).catch(() => {}));
  };

  const getMutationElement = (node) => {
    if (node instanceof Element) return node;
    return node?.parentElement || null;
  };

  const isInjectedTranslationMutation = (element) => {
    if (!element) return false;
    if (element.closest?.(`.${FB_MSG_TRANSLATION_CLASS}`)) return true;
    if (element.closest?.(`[${FB_MSG_TRANS_BLOCK_ATTR}="1"]`)) return true;
    return false;
  };

  const isConversationNode = (element) => {
    if (!element) return false;
    if (element.matches?.('[role="main"][aria-hidden], [aria-roledescription], [role="article"]')) return true;
    return !!element.querySelector?.('[role="main"][aria-hidden], [aria-roledescription], [role="article"]');
  };

  const isRelevantMessageMutation = (mutation) => {
    const targetEl = getMutationElement(mutation?.target);
    if (!targetEl || isInjectedTranslationMutation(targetEl)) return false;

    const searchRoot = getConversationSearchRoot();
    const inSearchRoot = !!searchRoot && (targetEl === searchRoot || searchRoot.contains(targetEl));

    if (mutation.type === 'attributes' || mutation.type === 'characterData') {
      if (!inSearchRoot) return false;
      if (targetEl === searchRoot) return true;
      if (targetEl.closest?.('[aria-roledescription], [role="article"]')) return true;
      return false;
    }

    if (mutation.type === 'childList') {
      if (inSearchRoot) return true;
      const relatedNodes = [...(mutation.addedNodes || []), ...(mutation.removedNodes || [])];
      return relatedNodes.some((node) => {
        const el = getMutationElement(node);
        if (!el || isInjectedTranslationMutation(el)) return false;
        if (searchRoot && (el === searchRoot || searchRoot.contains(el))) return true;
        return isConversationNode(el);
      });
    }

    return false;
  };

  const setupMessageTranslationUi = () => {
      cachedFriendDisplayName = String(getContent_FriendName_CurrentChat() || '').trim();
      if (window._state_fb_?.msgTranslationUiBound) return;
      (window._state_fb_ = window._state_fb_ || {}).msgTranslationUiBound = true;
      let scheduled = false;
      let lastHref = String(window.location.href || '');
      const run = () => {
        try {
          cachedFriendDisplayName = String(getContent_FriendName_CurrentChat() || '').trim();
          // 重要：确保在 toLang ready 后再执行，避免首屏 key 用错语言。
          if (langHydratePromise) {
            console.log('【列表消息变化】触发：B');
            langHydratePromise
              .then(() => renderTranslationUiForMessages())
              .catch(() => renderTranslationUiForMessages());
          } else {
            console.log('【列表消息变化】触发：C');
            renderTranslationUiForMessages();
          }

          if (typeof ctx.ensureMessageListBottomMargin === 'function') ctx.ensureMessageListBottomMargin();
        } catch (error) {
          console.error('[FaceBook_3_MessageTranslate] render failed:', error);
        }
      };
      const scheduleRun = () => {
        if (scheduled) return;
        scheduled = true;
        window.setTimeout(() => {
          scheduled = false;
          run();
        }, 500);//每次 DOM 变化不会立刻重跑，而是 setTimeout(500ms) 节流调度，减少抖动。
      };
      run();//首次先 run() 一次，把当前可见消息扫一遍。
      if(true){ //通过doc监听，会一致执行，暂时不用了。后续可以删除====>先打开，后续再优化！！！
          const observer = new MutationObserver((mutations) => { 
            let shouldRun = false;
            for (const mutation of mutations) {
              if (!isRelevantMessageMutation(mutation)) continue;
              shouldRun = true;
              break;
            }
            if (shouldRun) scheduleRun();
          });
          // 关键修复：始终监听 document.body，避免“从 Messenger 切到首页再回来”时旧容器销毁导致 observer 失效。
          observer.observe(  ctx.getElement_ChatMain() , {//只能精简到聊天Main，再里面的消息聊天，不会触发变化。
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: ['aria-label', 'class'],
          });//observer 回调里会跳过自身翻译节点，避免“自己改自己”导致死循环。
      }//end if
      // URL 变更：由 FaceBook_0_EventRoute 统一派发 chat365-fb-route-change
      const onUrlMaybeChanged = () => {
        const nextHref = String(window.location.href || '');
        if (nextHref === lastHref) return;
        lastHref = nextHref;
        scheduleRun();
      };
      ctx.addEventListenerOnRouteChange?.(onUrlMaybeChanged);
  };

  // 初始化目标语言 + 监听翻译配置变更（切换目标语言时刷新译文块）
  const onTranslateConfigNewUpdated = async () => {
    console.log('url变化触发：A');
    // 读取新语言
    const toLang = await hydrateTargetLangFromConfig().catch(() => currentTargetLang);
    if (toLang === lastToLang) return;

    lastToLang = toLang;

    // 切语言时：清空内存缓存 + 移除已插入的旧语言 DOM 块
    translateEpoch += 1;
    completedTranslationKeys.clear();
    translationResultCache.clear();
    translationPendingKeys.clear();

    // 只移除本脚本注入的译文块（不会影响原始消息气泡）
    document
      .querySelectorAll(`[${FB_MSG_TRANS_BLOCK_ATTR}="1"]`)
      .forEach((node) => node?.remove?.());
    document
      .querySelectorAll(`[${FB_VOICE_BLOB_WRAP_ATTR}="1"]`)
      .forEach((node) => node?.remove?.());

    // 语言变更后，让 MutationObserver 触发重新渲染（或直接跑一次兜底）
    try {
      renderTranslationUiForMessages();
    } catch (_) {}
  };

  // 注意：config-updated 事件在 FaceBook_2_MsgSendTranslate.js 中已有用法，这里复用同通道。
  try {
    ipc.on('translate-config-updated', (_event, payload) => {
      if (payload?.platform !== ctx.getPlatform()) return;
      if (payload?.type !== 'translateConfigNew') return;
      onTranslateConfigNewUpdated().catch(() => {});
    });
  } catch (_) {}

  // 启动时先加载一次 toLang（用于首屏缓存 key 正确性）
  langHydratePromise = hydrateTargetLangFromConfig().catch(() => currentTargetLang);

  ctx.getLatestConversationMessageTexts = getLatestConversationMessageTexts;
  ctx.getLatestConversationMessageHistory = getLatestConversationMessageHistory;
  ctx.setupMessageTranslationUi = setupMessageTranslationUi;//===>后续再优化：MutationObserver！！！
})();

