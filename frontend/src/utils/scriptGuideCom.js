export const NON_REPLY_REASON_TIPS = {
  normal: '模型主动选择不回复',
  age: '年龄问题拦截，暂不自动回复',
  probe: '探针防御，暂不自动回复',
  llm_error: 'AI 生成失败，请稍后重试',
  timeout: '请求超时，请稍后重试',
  error: '系统异常，请稍后重试',
  no_pending: '无新增待回复消息，无需回复',
};

const IPC = {
  getConfig: 'controller.scriptGuideCtr.getConfig',
  saveConfig: 'controller.scriptGuideCtr.saveConfig',
  getHistory: 'controller.scriptGuideCtr.getConversationHistory',
  applyDraft: 'controller.scriptGuideCtr.applyDraft',
  sendMessage: 'controller.scriptGuideCtr.sendMessage',
  setAutoReplyLoading: 'controller.scriptGuideCtr.setAutoReplyLoading',
  selectSession: 'controller.window.selectSession',
  setSessionViewDisplayAllowed: 'controller.window.setSessionViewDisplayAllowed',
};

export const SCRIPT_GUIDE_MIN_REPLY_GAP_MS = 5000;
export const SCRIPT_GUIDE_LOADING_THINKING_TEXT = 'AI人设  正在思考中...';
export const SCRIPT_GUIDE_LOADING_TYPING_TEXT = 'AI人设  正在打字...';
/** @deprecated 使用 SCRIPT_GUIDE_LOADING_THINKING_TEXT */
export const SCRIPT_GUIDE_AUTO_REPLY_LOADING_TEXT = SCRIPT_GUIDE_LOADING_THINKING_TEXT;
export const SCRIPT_GUIDE_NON_REPLY_DISPLAY_MS = 3500;

export async function setScriptGuideAutoReplyLoading(ipc, {
  cardId,
  platform,
  visible,
  phase,
  text,
}) {
  if (!cardId) return { success: false };
  const resolvedText = String(text || '').trim()
    || (phase === 'typing' ? SCRIPT_GUIDE_LOADING_TYPING_TEXT : SCRIPT_GUIDE_LOADING_THINKING_TEXT);
  return ipc.invoke(IPC.setAutoReplyLoading, {
    cardId,
    platform: normalizePlatform(platform),
    visible: !!visible,
    phase: phase === 'typing' ? 'typing' : 'thinking',
    text: resolvedText,
  });
}

/** 上一条发送完成后、下一条发送前的间隔（固定 5 秒） */
export function resolveScriptGuideReplyGapMs() {
  return SCRIPT_GUIDE_MIN_REPLY_GAP_MS;
}

export function normalizePlatform(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const lower = raw.toLowerCase();
  if (lower === 'x') return 'X';
  if (lower === 'zalo') return 'Zalo';
  return raw;
}

export function getTenantAccountId() {
  try {
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    return String(userInfo.accountId || userInfo.id || userInfo.userId || '').trim() || 'default_account';
  } catch (_) {
    return 'default_account';
  }
}

export function normalizeWhatsappPhone(value) {
  const text = String(value || '').trim();
  const digits = text.replace(/\D/g, '');
  return text.startsWith('+') && digits ? `+${digits}` : digits;
}

export function isValidWhatsappPhone(value) {
  return /^\+[1-9]\d{6,14}$/.test(normalizeWhatsappPhone(value));
}

export function formatHistory(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => ({
      type: item?.type === 'assistant' ? 'assistant' : 'user',
      content: String(item?.content || '').trim(),
    }))
    .filter((item) => item.content);
}

export function extractSuggestions(data) {
  if (!data) return [];
  if (typeof data === 'string') return data.trim() ? [data.trim()] : [];
  if (Array.isArray(data)) {
    return data
      .map((item) => (typeof item === 'string' ? item : item?.content))
      .map((text) => String(text || '').trim())
      .filter(Boolean);
  }
  if (Array.isArray(data.replies) && data.replies.length > 0) {
    return data.replies
      .slice()
      .sort((a, b) => (Number(a?.seq) || 0) - (Number(b?.seq) || 0))
      .map((item) => String(item?.content || '').trim())
      .filter(Boolean);
  }
  if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
    return data.suggestions
      .map((item) => (typeof item === 'string' ? item : item?.content))
      .map((text) => String(text || '').trim())
      .filter(Boolean);
  }
  const content = String(data.content || '').trim();
  return content ? [content] : [];
}

export function normalizeReplyType(value) {
  const type = String(value || '').trim().toLowerCase();
  return type === 'image' ? 'image' : 'text';
}

export function extractReplyQueue(data) {
  if (!data || data.shouldReply === false) return [];
  if (Array.isArray(data.replies) && data.replies.length > 0) {
    return data.replies
      .slice()
      .sort((a, b) => (Number(a?.seq) || 0) - (Number(b?.seq) || 0))
      .map((item) => {
        const typingMs = Math.max(0, Number(item?.typingMs) || 0);
        return {
          content: String(item?.content || '').trim(),
          type: normalizeReplyType(item?.type),
          typingMs,
          totalDuration: typingMs,
        };
      })
      .filter((item) => item.content);
  }
  const typingMs = Math.max(0, Number(data?.typingMs) || 0);
  return extractSuggestions(data).map((content) => ({
    content,
    type: 'text',
    typingMs,
    totalDuration: typingMs,
  }));
}

export function getNonReplyTip(data) {
  const reason = String(data?.nonReplyReason || '').trim();
  if (reason && NON_REPLY_REASON_TIPS[reason]) {
    return NON_REPLY_REASON_TIPS[reason];
  }
  if (data?.shouldReply === false) {
    return reason ? `暂不自动回复（${reason}）` : '暂无需自动回复';
  }
  return '';
}

export async function showScriptGuideNonReplyReason(ipc, {
  cardId,
  platform,
  data,
  durationMs = SCRIPT_GUIDE_NON_REPLY_DISPLAY_MS,
  onGuideTip,
  sessionId,
}) {
  const tip = getNonReplyTip(data);
  if (!tip || !cardId) return tip;
  await setScriptGuideAutoReplyLoading(ipc, {
    cardId,
    platform,
    visible: true,
    text: tip,
  });
  onGuideTip?.(tip, sessionId);
  await delay(durationMs);
  return tip;
}

export async function loadScriptGuideConfig(ipc, { platform, tenantAccountId, appUserId, sessionId }) {
  return ipc.invoke(IPC.getConfig, {
    platform: normalizePlatform(platform),
    tenantAccountId,
    appUserId,
    sessionId,
  });
}

export async function saveScriptGuideConfig(ipc, { platform, tenantAccountId, appUserId, sessionId, config }) {
  return ipc.invoke(IPC.saveConfig, {
    platform: normalizePlatform(platform),
    tenantAccountId,
    appUserId,
    sessionId,
    config,
  });
}

export async function fetchConversationHistory(ipc, { platform, cardId, limit = 10 }) {
  const res = await ipc.invoke(IPC.getHistory, {
    platform: normalizePlatform(platform),
    cardId,
    limit,
  });
  return formatHistory(res?.data);
}

const delay = (ms = 0) => new Promise((resolve) => {
  window.setTimeout(resolve, Math.max(0, Number(ms) || 0));
});

/**
 * 解析人设自动回复应使用的会话上下文。
 * WebView 上报的 payload 优先于前端当前 UI 会话，避免双卡互发时读错配置/发错窗口。
 */
export function resolveScriptGuideSessionContext({
  conversationId,
  appUserId,
  payload = {},
} = {}) {
  const sessionId = String(
    payload.conversationId || payload.chatId || conversationId || '',
  ).trim();
  const resolvedAppUserId = String(
    payload.userId || appUserId || 'default_user',
  ).trim() || 'default_user';
  return { sessionId, appUserId: resolvedAppUserId };
}

/** 发送目标卡：必须以上报来源 cardId 为准，不能用当前 UI 选中卡。 */
export function resolveScriptGuideTargetCardId({ cardId, payload = {} } = {}) {
  return String(payload.cardId || cardId || '').trim();
}

/**
 * 处理 WebView 上报的人设自动回复事件。
 */
export async function runScriptGuideAutoReply(ipc, post, {
  platform,
  cardId,
  conversationId,
  appUserId,
  payload = {},
  pendingKeys,
  onGuideTip,
}) {
  const normalizedPlatform = normalizePlatform(platform);
  const targetCardId = resolveScriptGuideTargetCardId({ cardId, payload });
  const { sessionId, appUserId: resolvedAppUserId } = resolveScriptGuideSessionContext({
    conversationId,
    appUserId,
    payload,
  });
  const tenantAccountId = getTenantAccountId();
  const pendingKey = [targetCardId || 'no_card', resolvedAppUserId, sessionId].join(':');

  if (!sessionId || !targetCardId) return { status: false, reason: 'pending_or_empty_conversation' };
  if (pendingKeys?.has(pendingKey)) return { status: false, reason: 'pending_auto_reply' };

  const configRes = await loadScriptGuideConfig(ipc, {
    platform: normalizedPlatform,
    tenantAccountId,
    appUserId: resolvedAppUserId,
    sessionId,
  });
  const cache = configRes?.config;
  if (!cache || cache.autoReply !== true) return { status: false, reason: 'config_disabled' };

  const personaId = String(cache.selectedPersonaId || '').trim();
  const whatsappNum = normalizeWhatsappPhone(cache.whatsappAccount);
  if (!personaId || !isValidWhatsappPhone(whatsappNum)) return { status: false, reason: 'config_incomplete' };

  pendingKeys?.add(pendingKey);
  let sentCount = 0;
  try {
    await setScriptGuideAutoReplyLoading(ipc, {
      cardId: targetCardId,
      platform: normalizedPlatform,
      visible: true,
      phase: 'thinking',
    });

    const params = {
      appId: normalizedPlatform,
      appUserId: resolvedAppUserId,
      appSessionId: sessionId,
      whatsappNum,
      personaId,
      targetLanguage: String(cache.targetLanguage || 'en'),
      history: formatHistory(payload.history),
    };
    const res = await post('/app/agentChat/personaGuide', params, { showError: false });
    if (!res || res.code !== 200) return { status: false, reason: 'request_failed' };

    if (res.data?.shouldReply === false) {
      await showScriptGuideNonReplyReason(ipc, {
        cardId: targetCardId,
        platform: normalizedPlatform,
        data: res.data,
        onGuideTip,
        sessionId,
      });
      return { status: false, reason: res.data?.nonReplyReason || 'no_reply' };
    }

    const replyQueue = extractReplyQueue(res.data);
    if (!replyQueue.length) return { status: false, reason: 'empty_reply' };

    for (let i = 0; i < replyQueue.length; i += 1) {
      const reply = replyQueue[i];

      const latest = await loadScriptGuideConfig(ipc, {
        platform: normalizedPlatform,
        tenantAccountId,
        appUserId: resolvedAppUserId,
        sessionId,
      });
      if (latest?.config?.autoReply !== true) return { status: sentCount > 0, sentCount, reason: 'config_disabled' };

      await setScriptGuideAutoReplyLoading(ipc, {
        cardId: targetCardId,
        platform: normalizedPlatform,
        visible: true,
        phase: 'typing',
      });

      const sendRes = await ipc.invoke(IPC.sendMessage, {
        cardId: targetCardId,
        platform: normalizedPlatform,
        text: reply.content,
        content: reply.content,
        type: reply.type,
        typingMs: reply.typingMs,
      });
      if (!sendRes?.success) {
        console.warn('[scriptGuideCom] persona reply send failed:', sendRes?.message || sendRes);
        return { status: sentCount > 0, sentCount, reason: reply.type === 'image' ? 'image_send_failed' : 'send_failed' };
      }
      sentCount += 1;

      if (i < replyQueue.length - 1) {
        await setScriptGuideAutoReplyLoading(ipc, {
          cardId: targetCardId,
          platform: normalizedPlatform,
          visible: true,
          phase: 'thinking',
        });
        await delay(SCRIPT_GUIDE_MIN_REPLY_GAP_MS);
      }
    }
    return { status: sentCount > 0, sentCount };
  } catch (error) {
    console.error('[scriptGuideCom] auto reply failed:', error);
    return { status: sentCount > 0, sentCount, reason: 'error' };
  } finally {
    await setScriptGuideAutoReplyLoading(ipc, {
      cardId: targetCardId,
      platform: normalizedPlatform,
      visible: false,
    }).catch(() => {});
    pendingKeys?.delete(pendingKey);
  }
}

/**
 * 手动强制触发当前会话的人设自动回复（不依赖未读消息）。
 */
export async function forceScriptGuideAutoReply(ipc, post, {
  platform,
  cardId,
  conversationId,
  appUserId,
  pendingKeys,
  onGuideTip,
}) {
  const normalizedPlatform = normalizePlatform(platform);
  const sessionId = String(conversationId || '').trim();
  const targetCardId = String(cardId || '').trim();
  if (!sessionId || !targetCardId) {
    return { success: false, message: 'cardId and conversationId are required' };
  }

  const history = await fetchConversationHistory(ipc, {
    platform: normalizedPlatform,
    cardId: targetCardId,
    limit: 10,
  });

  await runScriptGuideAutoReply(ipc, post, {
    platform: normalizedPlatform,
    cardId: targetCardId,
    conversationId: sessionId,
    appUserId,
    payload: { history, source: 'manual-force' },
    pendingKeys,
    onGuideTip,
  });

  return { success: true };
}

export async function resolveScriptGuidePersonaConfigFromCache(ipc, {
  platform,
  conversationId,
  appUserId,
  accountCandidates = [],
} = {}) {
  const normalizedPlatform = normalizePlatform(platform);
  const sessionId = String(conversationId || '').trim();
  if (!normalizedPlatform || !sessionId) return { cache: null, accountId: '' };
  const candidates = [
    ...(Array.isArray(accountCandidates) ? accountCandidates : []),
    appUserId,
    getTenantAccountId(),
    'default_user',
  ].map((item) => String(item || '').trim()).filter(Boolean);
  for (const candidateAppUserId of candidates) {
    const res = await loadScriptGuideConfig(ipc, {
      platform: normalizedPlatform,
      tenantAccountId: getTenantAccountId(),
      appUserId: candidateAppUserId,
      sessionId,
    }).catch(() => null);
    if (res?.config) {
      return { cache: res.config, accountId: candidateAppUserId, cacheKey: res.configKey };
    }
  }
  return { cache: null, accountId: candidates[0] || '' };
}

export function createScriptGuideMainPushHandler({
  ipc,
  post,
  platform,
  getContext,
  pendingKeys = new Set(),
  onGuideTip,
}) {
  const normalized = normalizePlatform(platform);
  return (_event, payload) => {
    if (normalizePlatform(payload?.platform) !== normalized) return;
    if (payload?.action !== 'persona-auto-reply-unread') return;
    const ctx = typeof getContext === 'function' ? getContext() : {};
    runScriptGuideAutoReply(ipc, post, {
      platform: normalized,
      // 双卡互发时，必须用上报来源 cardId；UI 当前选中卡仅作兜底。
      cardId: payload.cardId || ctx.cardId,
      conversationId: payload.conversationId || payload.chatId || ctx.conversationId,
      appUserId: payload.userId || ctx.appUserId,
      payload,
      pendingKeys,
      onGuideTip,
    });
  };
}

export async function returnToSession(ipc, { cardId, platform }) {
  const tenantAccountId = getTenantAccountId();
  await ipc.invoke(IPC.setSessionViewDisplayAllowed, { allowed: true });
  return ipc.invoke(IPC.selectSession, {
    cardId,
    platform: normalizePlatform(platform),
    accountId: tenantAccountId,
  });
}

export const scriptGuideIpc = IPC;
