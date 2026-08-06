import { ipc } from '@/utils/ipcRenderer';
import { post } from '@/utils/request';
import { debugError, debugLog, debugWarn } from '@/utils/scriptGuideDebug';

const SCRIPT_GUIDE_CACHE_PREFIX = 'scriptGuide:personaConfig';
const SCRIPT_GUIDE_CACHE_INDEX_PREFIX = `${SCRIPT_GUIDE_CACHE_PREFIX}:index`;
const SCRIPT_GUIDE_CONFIG_TABLE = 'script_guide_persona_config';
const FOLLOW_UP_RULES_RESTART_EVENT = 'facebook-follow-up-rules-restart';
const PERSONA_GUIDE_REQUEST_TIMEOUT_MS = 20 * 1000;
const PERSONA_GUIDE_NON_REPLY_TIPS = {
  age: '抱歉，由于目前系统设置，我们无法为您提供自动回复服务（系统限制：年龄需满25岁）'
};
Object.assign(PERSONA_GUIDE_NON_REPLY_TIPS, {
  normal: '模型主动选择不回复',
  probe: '探针防御不回复',
  llm_error: '生成 LLM 重试后仍失败',
  timeout: '图执行整体超时',
  error: '其他系统异常',
  no_pending: '无新增待回复消息——history 末尾全为 assistant，多由前端轮询/重发把 AI 自身回复回灌历史导致，不应再回复'
});
// 规划文本
const normalizeText = (value) => String(value || '').trim();
const normalizeReplyType = (value) => {
  const type = normalizeText(value).toLowerCase();
  return type === 'image' ? 'image' : 'text';
};
const isRequestTimeoutError = (error) => (
  error?.code === 'ECONNABORTED'
  || error?.message?.toLowerCase?.().includes('timeout')
);
const isPlatformSendSuccess = (result) => !!(result?.status && result?.data?.ok !== false);
// 延迟
const delay = (ms = 0) => new Promise((resolve) => {
  window.setTimeout(resolve, Math.max(0, Number(ms) || 0));
});
// 归一化脚本引导电话
const normalizeScriptGuidePhone = (value) => {
  const text = normalizeText(value);
  const digits = text.replace(/\D/g, '');
  return text.startsWith('+') && digits ? `+${digits}` : digits;
};
// 验证脚本引导电话
const isValidScriptGuidePhone = (value) =>
  /^\+[1-9]\d{6,14}$/.test(normalizeScriptGuidePhone(value));
// 获取本地账号缓存ID
const getLocalAccountCacheId = () => {
  try {
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    return normalizeText(userInfo.accountId || userInfo.id || userInfo.userId) || 'default_account';
  } catch (_) {
    return 'default_account';
  }
};
// 解析人设话术脚本引导配置
const parseScriptGuidePersonaConfig = (raw) => {
  if (!raw) return null;
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (_) {
    return null;
  }
};
// 格式化persona历史
const formatPersonaHistory = (list) => {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => ({
      type: item?.type === 'assistant' ? 'assistant' : 'user',
      content: normalizeText(item?.content)
    }))
    .filter((item) => item.content);
};
// 提取建议
const extractPersonaGuideSuggestions = (data) => {
  if (!data) return [];
  if (typeof data === 'string') return data.trim() ? [data.trim()] : [];
  if (Array.isArray(data)) {
    return data
      .map((item) => (typeof item === 'string' ? item : item?.content))
      .map((text) => normalizeText(text))
      .filter(Boolean);
  }
  if (Array.isArray(data.replies) && data.replies.length > 0) {
    return data.replies
      .slice()
      .sort((a, b) => (Number(a?.seq) || 0) - (Number(b?.seq) || 0))
      .map((item) => normalizeText(item?.content))
      .filter(Boolean);
  }
  if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
    return data.suggestions
      .map((item) => (typeof item === 'string' ? item : item?.content))
      .map((text) => normalizeText(text))
      .filter(Boolean);
  }
  const content = normalizeText(data.content);
  return content ? [content] : [];
};
// 提取回复队列
const extractPersonaGuideReplyQueue = (data) => {
  if (!data || data.shouldReply === false) return [];
  if (Array.isArray(data.replies) && data.replies.length > 0) {
    return data.replies
      .slice()
      .sort((a, b) => (Number(a?.seq) || 0) - (Number(b?.seq) || 0))
      .map((item) => {
        const delayMs = Math.max(0, Number(item?.delayMs) || 0);
        const typingMs = Math.max(0, Number(item?.typingMs) || 0);
        return {
          type: normalizeReplyType(item?.type),
          content: normalizeText(item?.content),
          delayMs,
          typingMs,
          totalDuration: Math.max(0, Number(item?.totalDuration) || delayMs + typingMs)
        };
      })
      .filter((item) => item.content);
  }
  return extractPersonaGuideSuggestions(data).map((content) => {
    const delayMs = Math.max(0, Number(data?.delayMs) || 0);
    const typingMs = Math.max(0, Number(data?.typingMs) || 0);
    return {
      type: 'text',
      content,
      delayMs,
      typingMs,
      totalDuration: delayMs + typingMs
    };
  });
};

// 发送人设话术文本到目标平台
export const sendPersonaTextToPlatform = async ({
  cardId,
  text,
  type = 'text',
  typingMs,
  totalDuration,
  ctxName,
  fallbackSenders = []
}) => {
  const targetCardId = normalizeText(cardId);
  const content = normalizeText(text);
  const replyType = normalizeReplyType(type);
  const contextName = normalizeText(ctxName);
  if (!targetCardId || !content || !contextName) {
    return { status: false, message: 'empty cardId, content or ctxName' };
  }

  const code = `
    (() => Promise.resolve().then(async () => {
      const ctx = window[${JSON.stringify(contextName)}];
      if (!ctx) return { ok: false, message: 'platform ctx missing' };
      const replyType = ${JSON.stringify(replyType)};
      const typingMs = ${Math.max(0, Number(typingMs) || 0)};
      const totalDuration = ${Math.max(0, Number(totalDuration) || 0)};
      if (replyType === 'image') {
        const sendImage =
          typeof ctx.sendChat365PersonaImage === 'function'
            ? ctx.sendChat365PersonaImage
            : typeof ctx.sendFacebookPersonaImage === 'function'
              ? ctx.sendFacebookPersonaImage
              : null;
        if (typeof sendImage !== 'function') return { ok: false, message: 'persona image sender missing' };
        const ok = await sendImage(${JSON.stringify(content)}, { typingMs, totalDuration });
        return { ok: !!ok };
      }
      const fallbackNames = ${JSON.stringify(fallbackSenders)};
      let send = typeof ctx.sendChat365PersonaText === 'function' ? ctx.sendChat365PersonaText : null;
      let useGenericSignature = !!send;
      if (!send) {
        for (const name of fallbackNames) {
          if (typeof ctx[name] === 'function') {
            send = ctx[name];
            break;
          }
        }
      }
      if (typeof send !== 'function') return { ok: false, message: 'persona sender missing' };
      const ok = useGenericSignature
        ? await send(${JSON.stringify(content)}, { typingMs, totalDuration })
        : await send(${JSON.stringify(content)}, typingMs, totalDuration);
      return { ok: !!ok };
    }).catch((error) => ({
      ok: false,
      message: error?.message || String(error)
    })))();
  `;

  const result = await ipc.invoke('controller.window.sendToWebViewAndRunJS', {
    chatId: targetCardId,
    code
  });
  if (!result?.status || result?.data?.ok === false) {
    debugWarn('[personaAutoReply] send persona guide reply failed:', result);
  }
  return result;
};
// 人设话术自动回复
export const usePersonaAutoReply = ({
  platform,
  ctxName,
  guideTipTitleByConversation,
  getCurrentCardId,
  getCurrentConversationId,
  getCurrentAppUserId,
  sendTextToPlatform,
  onAutoReplyStart,
  onAutoReplyEnd,
  fallbackSenders = []
}) => {
  const platformName = normalizeText(platform);
  const pendingPersonaAutoReplyChatIds = new Map();
  const activeAutoReplySessionKeys = new Map();
  const personaGuideNonReplyTipAt = new Map();
  const PENDING_AUTO_REPLY_TTL_MS = 2 * 60 * 1000;
  const CONFIG_CACHE_TTL_MS = 30 * 1000;
  const CONFIG_INDEX_CACHE_TTL_MS = 60 * 1000;
  const AUTO_REPLY_REQUEST_COOLDOWN_MS = 10 * 1000;
  const MAX_CONFIG_CACHE_SIZE = 80;
  const configCache = new Map();
  const configKeyIndexCache = new Map();
  const autoReplyRequestAt = new Map();

  const cloneConfigResult = (result) => ({
    cache: result?.cache ? JSON.parse(JSON.stringify(result.cache)) : null,
    accountId: normalizeText(result?.accountId),
    cacheKey: normalizeText(result?.cacheKey)
  });

  const cleanupExpiredPendingAutoReplies = (now = Date.now()) => {
    for (const [key, startedAt] of pendingPersonaAutoReplyChatIds) {
      if (now - Number(startedAt || 0) > PENDING_AUTO_REPLY_TTL_MS) {
        pendingPersonaAutoReplyChatIds.delete(key);
      }
    }
    for (const [key, startedAt] of activeAutoReplySessionKeys) {
      if (now - Number(startedAt || 0) > PENDING_AUTO_REPLY_TTL_MS) {
        activeAutoReplySessionKeys.delete(key);
      }
    }
  };

  const cleanupConfigCache = (now = Date.now(), force = false) => {
    if (force) {
      configCache.clear();
      configKeyIndexCache.clear();
      autoReplyRequestAt.clear();
      return;
    }
    for (const [key, item] of configCache) {
      if (now - Number(item?.cachedAt || 0) > CONFIG_CACHE_TTL_MS) {
        configCache.delete(key);
      }
    }
    while (configCache.size > MAX_CONFIG_CACHE_SIZE) {
      const oldestKey = configCache.keys().next().value;
      if (!oldestKey) break;
      configCache.delete(oldestKey);
    }
    for (const [key, time] of autoReplyRequestAt) {
      if (now - Number(time || 0) > AUTO_REPLY_REQUEST_COOLDOWN_MS * 3) {
        autoReplyRequestAt.delete(key);
      }
    }
    for (const [key, item] of configKeyIndexCache) {
      if (now - Number(item?.cachedAt || 0) > CONFIG_INDEX_CACHE_TTL_MS) {
        configKeyIndexCache.delete(key);
      }
    }
  };

  const isPersonaAutoReplyPending = (pendingKey) => {
    cleanupExpiredPendingAutoReplies();
    const startedAt = Number(pendingPersonaAutoReplyChatIds.get(pendingKey) || 0);
    if (!startedAt) return false;
    if (Date.now() - startedAt > PENDING_AUTO_REPLY_TTL_MS) {
      pendingPersonaAutoReplyChatIds.delete(pendingKey);
      return false;
    }
    return true;
  };

  const buildScriptGuideCacheKey = (accountId, conversationId, userId = '') => {
    const parts = [
      SCRIPT_GUIDE_CACHE_PREFIX,
      platformName || 'default_platform',
      normalizeText(accountId) || getLocalAccountCacheId()
    ];
    const normalizedUserId = normalizeText(userId);
    if (normalizedUserId) parts.push(normalizedUserId);
    parts.push(normalizeText(conversationId) || 'default_session');
    return parts.join(':');
  };

  const buildScriptGuideCacheIndexKey = (conversationId) => [
    SCRIPT_GUIDE_CACHE_INDEX_PREFIX,
    platformName || 'default_platform',
    normalizeText(conversationId) || 'default_session'
  ].join(':');

  const readScriptGuideCacheIndexKeys = (conversationId) => {
    const normalizedConversationId = normalizeText(conversationId);
    const indexKey = buildScriptGuideCacheIndexKey(normalizedConversationId);
    const now = Date.now();
    const cached = configKeyIndexCache.get(indexKey);
    if (cached && now - Number(cached.cachedAt || 0) <= CONFIG_INDEX_CACHE_TTL_MS) {
      return Array.isArray(cached.keys) ? cached.keys : [];
    }
    try {
      const parsed = JSON.parse(localStorage.getItem(indexKey) || '[]');
      const keySuffix = `:${normalizedConversationId}`;
      const keyPrefix = `${SCRIPT_GUIDE_CACHE_PREFIX}:${platformName}:`;
      const keys = (Array.isArray(parsed) ? parsed : [])
        .map((item) => normalizeText(item))
        .filter((item, index, list) => (
          item
          && item.startsWith(keyPrefix)
          && item.endsWith(keySuffix)
          && list.indexOf(item) === index
        ))
        .slice(0, 20);
      configKeyIndexCache.set(indexKey, {
        cachedAt: now,
        keys
      });
      return keys;
    } catch (_) {
      configKeyIndexCache.set(indexKey, {
        cachedAt: now,
        keys: []
      });
      return [];
    }
  };

  const readScriptGuideCacheByKey = (cacheKey) => {
    try {
      const raw = localStorage.getItem(cacheKey);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  };

  const readScriptGuidePersonaConfig = (accountId, conversationId, userId = '') => {
    return readScriptGuideCacheByKey(buildScriptGuideCacheKey(accountId, conversationId, userId));
  };

  const readScriptGuidePersonaConfigFromLocalIndex = (conversationId) => {
    const normalizedConversationId = normalizeText(conversationId);
    const keySuffix = `:${normalizedConversationId}`;
    const keyPrefix = `${SCRIPT_GUIDE_CACHE_PREFIX}:${platformName}:`;
    const cacheKeys = readScriptGuideCacheIndexKeys(normalizedConversationId);
    for (const cacheKey of cacheKeys) {
      const normalizedCacheKey = normalizeText(cacheKey);
      const cache = readScriptGuideCacheByKey(normalizedCacheKey);
      if (!cache) continue;
      const accountId = normalizedCacheKey.slice(keyPrefix.length, -keySuffix.length);
      return { cache, accountId, cacheKey: normalizedCacheKey };
    }
    return null;
  };

  const readScriptGuidePersonaConfigFromIndexedDb = async (conversationId) => {
    const cacheKeys = readScriptGuideCacheIndexKeys(conversationId);
    for (const cacheKey of cacheKeys) {
      try {
        const row = await ipc.invoke('db-get', {
          tableName: SCRIPT_GUIDE_CONFIG_TABLE,
          conditions: { config_key: cacheKey }
        });
        const cache = parseScriptGuidePersonaConfig(row?.config_json);
        if (cache) {
          return {
            cache,
            accountId: normalizeText(row?.user_id || row?.account_id),
            cacheKey
          };
        }
      } catch (error) {
        debugWarn('[personaAutoReply] read indexed script guide cache from session.db failed:', error);
        return null;
      }
    }
    return null;
  };

  const readScriptGuidePersonaConfigFromDb = async (accountId, conversationId, userId = '') => {
    const legacyCacheKey = buildScriptGuideCacheKey(userId || accountId, conversationId);
    const cacheKeys = [
      buildScriptGuideCacheKey(accountId, conversationId, userId),
      legacyCacheKey
    ].filter((key, index, list) => key && list.indexOf(key) === index);
    try {
      for (const cacheKey of cacheKeys) {
        const row = await ipc.invoke('db-get', {
          tableName: SCRIPT_GUIDE_CONFIG_TABLE,
          conditions: { config_key: cacheKey }
        });
        const cache = parseScriptGuidePersonaConfig(row?.config_json);
        if (cache) {
          return {
            cache,
            accountId: normalizeText(row?.user_id || userId || accountId),
            cacheKey
          };
        }
      }
      return null;
    } catch (error) {
      debugWarn('[personaAutoReply] read script guide cache from session.db failed:', error);
      return null;
    }
  };

  const resolveScriptGuidePersonaConfig = async (accountCandidates = [], conversationId) => {
    const normalizedConversationId = normalizeText(conversationId);
    if (!normalizedConversationId) return { cache: null, accountId: '', cacheKey: '' };

    const currentAppUserId = normalizeText(getCurrentAppUserId?.());
    const seen = new Set();
    const accounts = accountCandidates
      .concat([currentAppUserId, getLocalAccountCacheId()])
      .map((item) => normalizeText(item))
      .filter((item) => item && !seen.has(item) && seen.add(item));
    const localAccountId = getLocalAccountCacheId();
    const cacheLookupKey = [
      platformName,
      normalizedConversationId,
      accounts.join(',')
    ].join(':');
    const now = Date.now();
    cleanupConfigCache(now);
    const cachedConfig = configCache.get(cacheLookupKey);
    if (cachedConfig && now - Number(cachedConfig.cachedAt || 0) <= CONFIG_CACHE_TTL_MS) {
      return cloneConfigResult(cachedConfig.result);
    }

    const rememberConfig = (result) => {
      const normalizedResult = cloneConfigResult(result);
      configCache.set(cacheLookupKey, {
        cachedAt: Date.now(),
        result: normalizedResult
      });
      cleanupConfigCache(Date.now());
      return cloneConfigResult(normalizedResult);
    };

    for (const userId of accounts) {
      const result = await readScriptGuidePersonaConfigFromDb(localAccountId, normalizedConversationId, userId);
      if (result?.cache) return rememberConfig(result);
    }

    for (const accountId of accounts) {
      const result = await readScriptGuidePersonaConfigFromDb(accountId, normalizedConversationId);
      if (result?.cache) return rememberConfig(result);
    }

    const indexedDbConfig = await readScriptGuidePersonaConfigFromIndexedDb(normalizedConversationId);
    if (indexedDbConfig?.cache) return rememberConfig(indexedDbConfig);

    for (const userId of accounts) {
      const cache = readScriptGuidePersonaConfig(localAccountId, normalizedConversationId, userId);
      if (cache) {
        return rememberConfig({
          cache,
          accountId: userId,
          cacheKey: buildScriptGuideCacheKey(localAccountId, normalizedConversationId, userId)
        });
      }
    }

    for (const accountId of accounts) {
      const cache = readScriptGuidePersonaConfig(accountId, normalizedConversationId);
      if (cache) {
        return rememberConfig({
          cache,
          accountId,
          cacheKey: buildScriptGuideCacheKey(accountId, normalizedConversationId)
        });
      }
    }

    const indexedLocalConfig = readScriptGuidePersonaConfigFromLocalIndex(normalizedConversationId);
    if (indexedLocalConfig?.cache) return rememberConfig(indexedLocalConfig);

    return rememberConfig({ cache: null, accountId: accounts[0] || getLocalAccountCacheId(), cacheKey: '' });
  };

  const getPersonaGuideNonReplyTip = (data) => {
    const reason = normalizeText(data?.nonReplyReason);
    return PERSONA_GUIDE_NON_REPLY_TIPS[reason] || '';
  };

  const clearPersonaGuideTipTitle = (conversationId = '') => {
    const normalizedConversationId = normalizeText(conversationId);
    const tipRef = guideTipTitleByConversation;
    if (!normalizedConversationId || !tipRef?.value?.[normalizedConversationId]) return;
    const next = { ...tipRef.value };
    delete next[normalizedConversationId];
    tipRef.value = next;
  };

  const showPersonaGuideNonReplyTip = (data, conversationId = '', key = '') => {
    const reason = normalizeText(data?.nonReplyReason);
    if (!reason) {
      clearPersonaGuideTipTitle(conversationId);
      return false;
    }

    const tip = getPersonaGuideNonReplyTip(data);
    if (!tip) return false;

    const normalizedConversationId = normalizeText(conversationId);
    const dedupeKey = [platformName, reason, key].filter(Boolean).join(':') || reason || tip;
    const now = Date.now();
    if (now - (personaGuideNonReplyTipAt.get(dedupeKey) || 0) < 10000) return true;

    personaGuideNonReplyTipAt.set(dedupeKey, now);
    if (personaGuideNonReplyTipAt.size > 20) {
      for (const [itemKey, itemTime] of personaGuideNonReplyTipAt) {
        if (now - itemTime > 60000) personaGuideNonReplyTipAt.delete(itemKey);
      }
    }
    if (normalizedConversationId && guideTipTitleByConversation?.value) {
      guideTipTitleByConversation.value = {
        ...guideTipTitleByConversation.value,
        [normalizedConversationId]: tip
      };
    }
    return true;
  };

  const sendReply = async ({ cardId, text, type, typingMs, totalDuration }) => {
    if (typeof sendTextToPlatform === 'function') {
      return sendTextToPlatform({ cardId, text, type, typingMs, totalDuration });
    }
    return sendPersonaTextToPlatform({
      cardId,
      text,
      type,
      typingMs,
      totalDuration,
      ctxName,
      fallbackSenders
    });
  };

  const handlePersonaAutoReplyPush = async (payload = {}) => {
    cleanupExpiredPendingAutoReplies();
    cleanupConfigCache();
    const payloadPlatform = normalizeText(payload.platform);
    if (payloadPlatform && payloadPlatform.toLowerCase() !== platformName.toLowerCase()) return;

    const conversationId = normalizeText(
      payload.conversationId || payload.chatId || getCurrentConversationId?.()
    );
    const cardId = normalizeText(payload.cardId || getCurrentCardId?.());
    if (!conversationId) {
      return { status: false, reason: 'empty_conversation' };
    }
    const activeSessionKey = [
      platformName,
      cardId || 'no_card',
      conversationId
    ].join(':');
    if (activeAutoReplySessionKeys.has(activeSessionKey)) {
      return { status: false, reason: 'pending_auto_reply' };
    }
    activeAutoReplySessionKeys.set(activeSessionKey, Date.now());

    const payloadAccountId = normalizeText(payload.userId);
    const currentAccountId = normalizeText(getCurrentAppUserId?.());
    const localAccountId = getLocalAccountCacheId();
    let autoReplyLockActive = false;
    let sentCount = 0;
    let pendingKey = activeSessionKey;
    try {
      const { cache, accountId, cacheKey } = await resolveScriptGuidePersonaConfig(
        [payloadAccountId, currentAccountId, localAccountId],
        conversationId
      );
      pendingKey = [
        platformName,
        cardId || 'no_card',
        accountId || payloadAccountId || currentAccountId || localAccountId,
        conversationId
      ].join(':');
      if (isPersonaAutoReplyPending(pendingKey)) {
        return { status: false, reason: 'pending_auto_reply' };
      }

      if (!cache || cache.autoReply !== true) {
        debugLog('[personaAutoReply] cache miss:', {
          platform: platformName,
          conversationId,
          cardId,
          payloadAccountId,
          currentAccountId,
          localAccountId
        });
        return { status: false, reason: 'config_disabled_or_missing' };
      }

      const now = Date.now();
      const lastRequestAt = Number(autoReplyRequestAt.get(pendingKey) || 0);
      if (now - lastRequestAt < AUTO_REPLY_REQUEST_COOLDOWN_MS) {
        debugLog('[personaAutoReply] request cooldown:', { pendingKey, cooldownMs: AUTO_REPLY_REQUEST_COOLDOWN_MS });
        return { status: false, reason: 'pending_auto_reply' };
      }

      const personaId = normalizeText(cache.selectedPersonaId);
      const whatsappNum = normalizeScriptGuidePhone(cache.whatsappAccount);
      if (!personaId || !isValidScriptGuidePhone(whatsappNum)) {
        return { status: false, reason: 'invalid_persona_or_whatsapp' };
      }

      autoReplyRequestAt.set(pendingKey, now);
      pendingPersonaAutoReplyChatIds.set(pendingKey, Date.now());
      cleanupExpiredPendingAutoReplies();
      if (typeof onAutoReplyStart === 'function') {
        const lockResult = await onAutoReplyStart({ platform: platformName, cardId, conversationId, pendingKey }).catch((error) => {
          debugWarn('[personaAutoReply] start hook failed:', error);
          return false;
        });
        autoReplyLockActive = lockResult !== false;
      }
      const params = {
        appId: platformName,
        appUserId: accountId || 'default_user',
        appSessionId: conversationId,
        whatsappNum,
        personaId,
        targetLanguage: normalizeText(cache.targetLanguage) || 'en',
        history: formatPersonaHistory(payload.history)
      };

      debugLog('[personaAutoReply] request:', { params, cacheKey, pendingKey });
      const res = await post('/app/agentChat/personaGuide', params, {
        showError: false,
        timeout: PERSONA_GUIDE_REQUEST_TIMEOUT_MS
      });
      if (!res || res.code !== 200) return { status: false, reason: 'request_failed' };
      if (showPersonaGuideNonReplyTip(res.data, conversationId, pendingKey)) {
        return { status: false, reason: 'model_non_reply' };
      }
      const replyQueue = extractPersonaGuideReplyQueue(res.data);
      if (!replyQueue.length || !cardId) return { status: false, reason: 'empty_reply_or_card' };

      for (const reply of replyQueue) {
        await delay(reply.delayMs);
        const latestConfig = await resolveScriptGuidePersonaConfig(
          [payloadAccountId, currentAccountId, localAccountId],
          conversationId
        );
        if (latestConfig?.cache?.autoReply !== true) {
          return { status: false, reason: 'config_disabled_before_send', sentCount };
        }
        const sendResult = await sendReply({
          cardId,
          text: reply.content,
          type: reply.type,
          typingMs: reply.typingMs,
          totalDuration: reply.totalDuration
        });
        if (!isPlatformSendSuccess(sendResult)) {
          return {
            status: false,
            reason: reply.type === 'image' ? 'image_send_failed' : 'send_failed',
            sentCount
          };
        }
        sentCount += 1;
      }
      return { status: sentCount > 0, sentCount };
    } catch (error) {
      debugError('[personaAutoReply] auto reply failed:', error);
      if (isRequestTimeoutError(error)) {
        return { status: false, reason: 'request_timeout', error };
      }
      return { status: false, reason: 'error', error };
    } finally {
      if (autoReplyLockActive && typeof onAutoReplyEnd === 'function') {
        await onAutoReplyEnd({ platform: platformName, cardId, conversationId, pendingKey }).catch((error) => {
          debugWarn('[personaAutoReply] end hook failed:', error);
        });
      }
      window.setTimeout(() => pendingPersonaAutoReplyChatIds.delete(pendingKey), 3000);
      window.setTimeout(() => activeAutoReplySessionKeys.delete(activeSessionKey), 3000);
    }
  };

  const handleConfigCacheInvalidate = () => {
    cleanupConfigCache(Date.now(), true);
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(FOLLOW_UP_RULES_RESTART_EVENT, handleConfigCacheInvalidate);
  }

  const stop = () => {
    pendingPersonaAutoReplyChatIds.clear();
    activeAutoReplySessionKeys.clear();
    personaGuideNonReplyTipAt.clear();
    configCache.clear();
    configKeyIndexCache.clear();
    autoReplyRequestAt.clear();
    if (typeof window !== 'undefined') {
      window.removeEventListener(FOLLOW_UP_RULES_RESTART_EVENT, handleConfigCacheInvalidate);
    }
  };

  return {
    handlePersonaAutoReplyPush,
    resolveScriptGuidePersonaConfig,
    clearPersonaGuideTipTitle,
    clearConfigCache: handleConfigCacheInvalidate,
    stop
  };
};
