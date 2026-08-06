import { debugError } from '@/utils/scriptGuideDebug';

const VALID_TERMINATION_CONDITIONS = ['customerMessage', 'agentManualMessage'];
const FOLLOW_UP_RULES_RESTART_EVENT = 'facebook-follow-up-rules-restart';
const CUSTOMER_MESSAGE_DEDUPE_MS = 60 * 1000;
const AGENT_MESSAGE_DEDUPE_MS = 60 * 1000;
const ASSISTANT_IGNORE_TTL_MS = 30 * 1000;
const MAX_PENDING_AUTO_REPLY_WAIT_MS = 2 * 60 * 1000;

const normalizeText = (value) => String(value == null ? '' : value).trim();

// 获取本地账户缓存ID
const getLocalAccountCacheId = () => {
  try {
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    return normalizeText(userInfo.accountId || userInfo.id || userInfo.userId) || 'default_account';
  } catch (_) {
    return 'default_account';
  }
};
 // 创建默认的跟进规则
const createDefaultFollowUpRules = () => ({
  enabled: true,
  stages: [
    { enabled: true, delay: 5, unit: 'minute' },
    { enabled: true, delay: 10, unit: 'minute' },
    { enabled: true, delay: 20, unit: 'minute' }
  ],
  offlineResend: true,
  resendPolicy: 'latestOnly',
  timingMode: 'afterPreviousStageSent',
  awayFollowUp: {
    enabled: false,
    delay: 30,
    unit: 'minute'
  },
  terminationConditions: VALID_TERMINATION_CONDITIONS
});
// 规则标准化
const normalizeFollowUpRules = (value = {}) => {
  const defaults = createDefaultFollowUpRules();
  const sourceStages = Array.isArray(value?.stages) ? value.stages : [];
  const awayDelay = Number(value?.awayFollowUp?.delay);
  const terminationConditions = Array.isArray(value?.terminationConditions)
    ? value.terminationConditions.filter((item) => VALID_TERMINATION_CONDITIONS.includes(item))
    : defaults.terminationConditions;

  const normalizedTerminationConditions = terminationConditions
    .filter((item) => VALID_TERMINATION_CONDITIONS.includes(item));

  return {
    enabled: value?.enabled !== false,
    stages: defaults.stages.map((stage, index) => {
      const source = sourceStages[index] || {};
      const delay = Number(source.delay);
      return {
        enabled: source.enabled !== false,
        delay: Number.isFinite(delay) && delay > 0 ? delay : stage.delay,
        unit: source.unit === 'hour' ? 'hour' : 'minute'
      };
    }),
    offlineResend: value?.offlineResend !== false,
    resendPolicy: 'latestOnly',
    timingMode: 'afterPreviousStageSent',
    awayFollowUp: {
      enabled: value?.awayFollowUp?.enabled === true,
      delay: Number.isFinite(awayDelay) && awayDelay > 0 ? awayDelay : 30,
      unit: value?.awayFollowUp?.unit === 'hour' ? 'hour' : 'minute'
    },
    terminationConditions: Array.isArray(value?.terminationConditions)
      ? normalizedTerminationConditions
      : defaults.terminationConditions
  };
};
// 将跟进规则中的延迟转换为毫秒
const toDelayMs = (stage) => {
  const delay = Math.max(1, Number(stage?.delay) || 1);
  return delay * (stage?.unit === 'hour' ? 60 * 60 * 1000 : 60 * 1000);
};
const isSendSuccessResult = (result) => result?.status === true || Number(result?.sentCount) > 0;
// 获取连续启用的阶段
const getContiguousEnabledStages = (rules) => {
  const stages = [];
  for (const stage of rules.stages || []) {
    if (stage?.enabled !== true) break;
    stages.push(stage);
  }
  return stages;
};
 // 获取最新到期的阶段索引
const getLatestDueStageIndex = (state, now = Date.now()) => {
  const stages = getContiguousEnabledStages(state.rules);
  let anchorAt = Number(state.lastAnchorAt) || now;
  let dueIndex = -1;
  for (let index = state.currentStageIndex; index < stages.length; index += 1) {
    const dueAt = anchorAt + toDelayMs(stages[index]);
    if (now < dueAt) break;
    dueIndex = index;
    anchorAt = dueAt;
  }
  return dueIndex;
};
// Facebook 跟进规则主流程
export const useFacebookFollowUpScheduler = ({
  platform = 'FaceBook',
  handlePersonaAutoReplyPush,
  resolveScriptGuidePersonaConfig,
  getCurrentCardId,
  getCurrentAppUserId,
  getLatestHistory
}) => {
  const platformName = normalizeText(platform) || 'FaceBook';
  const platformKey = platformName.toLowerCase();
  const followUpRuntimeEvent = `${platformKey}-follow-up-runtime-change`;
  const sessions = new Map();
  const pendingInitialReplies = new Map();
  const assistantIgnoreUntil = new Map();
  const recentCustomerMessages = new Map();
  const recentAgentMessages = new Map();
  let recoveryTimer = null;
  let recoveryRunning = false;
  const runtimeStore = (() => {
    if (typeof window === 'undefined') return {};
    window.__chat365FacebookFollowUpRuntimes = window.__chat365FacebookFollowUpRuntimes || {};
    return window.__chat365FacebookFollowUpRuntimes;
  })();
  const cleanupExpiredMapEntries = (map, ttlMs, now = Date.now()) => {
    if (!map || typeof map.forEach !== 'function') return;
    map.forEach((time, key) => {
      if (now - Number(time || 0) > ttlMs) map.delete(key);
    });
  };
  const getPendingWaitStartedAt = (state, key) => {
    state.pendingWaitStartedAt = state.pendingWaitStartedAt || {};
    const startedAt = Number(state.pendingWaitStartedAt[key] || 0);
    if (startedAt) return startedAt;
    const now = Date.now();
    state.pendingWaitStartedAt[key] = now;
    return now;
  };
  const clearPendingWaitStartedAt = (state, key) => {
    if (state?.pendingWaitStartedAt) delete state.pendingWaitStartedAt[key];
  };
  const isPendingWaitTimeout = (state, key) => {
    const startedAt = getPendingWaitStartedAt(state, key);
    return Date.now() - startedAt > MAX_PENDING_AUTO_REPLY_WAIT_MS;
  };
  const hasRecoveryWork = () => sessions.size > 0 || pendingInitialReplies.size > 0;
  const stopRecoveryTimer = () => {
    if (!recoveryTimer || typeof window === 'undefined') return;
    window.clearInterval(recoveryTimer);
    recoveryTimer = null;
  };
  const syncRecoveryTimer = () => {
    if (typeof window === 'undefined') return;
    if (!hasRecoveryWork()) {
      stopRecoveryTimer();
      return;
    }
    if (recoveryTimer) return;
    recoveryTimer = window.setInterval(() => {
      runOnlineRecovery();
    }, 5000);
  };
  const cleanupRuntimeStore = (sessionKey) => {
    if (!sessionKey || typeof window === 'undefined') return;
    delete runtimeStore[sessionKey];
  };
   // 构建会话 key
  const buildSessionKey = (payload = {}, accountId = '') => [
    platformName,
    normalizeText(payload.cardId || getCurrentCardId?.() || 'no_card'),
    normalizeText(accountId || payload.userId || getCurrentAppUserId?.() || getLocalAccountCacheId()),
    normalizeText(payload.conversationId || payload.chatId)
  ].join(':');
  const getLatestCustomerMessageText = (payload = {}) => {
    const history = Array.isArray(payload.history) ? payload.history : [];
    for (let index = history.length - 1; index >= 0; index -= 1) {
      const item = history[index] || {};
      const type = normalizeText(item.type).toLowerCase();
      const content = normalizeText(item.content);
      if (type === 'user' && content) return content;
    }
    return normalizeText(payload.content || payload.text || '');
  };
  const buildCustomerMessageDedupeKey = (payload = {}) => [
    platformName,
    normalizeText(payload.cardId || getCurrentCardId?.() || 'no_card'),
    normalizeText(payload.conversationId || payload.chatId),
    normalizeText(payload.userId || getCurrentAppUserId?.() || getLocalAccountCacheId()),
    getLatestCustomerMessageText(payload)
  ].join(':');
  const isDuplicateCustomerMessage = (payload = {}) => {
    const key = buildCustomerMessageDedupeKey(payload);
    if (!key || key.endsWith(':')) return false;
    const now = Date.now();
    cleanupExpiredMapEntries(recentCustomerMessages, CUSTOMER_MESSAGE_DEDUPE_MS, now);
    const lastAt = Number(recentCustomerMessages.get(key) || 0);
    if (lastAt && now - lastAt <= CUSTOMER_MESSAGE_DEDUPE_MS) return true;
    recentCustomerMessages.set(key, now);
    return false;
  };
  const getLatestAgentMessageText = (payload = {}) => {
    const history = Array.isArray(payload.history) ? payload.history : [];
    for (let index = history.length - 1; index >= 0; index -= 1) {
      const item = history[index] || {};
      const type = normalizeText(item.type).toLowerCase();
      const content = normalizeText(item.content);
      if (type === 'assistant' && content) return content;
    }
    return normalizeText(payload.content || payload.text || '');
  };
  const buildAgentMessageDedupeKey = (payload = {}) => [
    platformName,
    normalizeText(payload.cardId || getCurrentCardId?.() || 'no_card'),
    normalizeText(payload.conversationId || payload.chatId),
    normalizeText(payload.userId || getCurrentAppUserId?.() || getLocalAccountCacheId()),
    getLatestAgentMessageText(payload)
  ].join(':');
  const isDuplicateAgentMessage = (payload = {}) => {
    const key = buildAgentMessageDedupeKey(payload);
    if (!key || key.endsWith(':')) return false;
    const now = Date.now();
    cleanupExpiredMapEntries(recentAgentMessages, AGENT_MESSAGE_DEDUPE_MS, now);
    const lastAt = Number(recentAgentMessages.get(key) || 0);
    if (lastAt && now - lastAt <= AGENT_MESSAGE_DEDUPE_MS) return true;
    recentAgentMessages.set(key, now);
    return false;
  };
  const createRuntimeStages = (rules) => {
    const stages = Array.isArray(rules?.stages) ? rules.stages : [];
    return stages.map((stage, index) => ({
      index,
      stage: index + 1,
      enabled: stage?.enabled === true,
      status: stage?.enabled === true ? 'pending' : 'skipped',
      scheduledAt: 0,
      triggeredAt: 0,
      error: ''
    }));
  };
  const createAwayRuntime = (rules) => ({
    enabled: rules?.awayFollowUp?.enabled === true,
    status: rules?.awayFollowUp?.enabled === true ? 'pending' : 'skipped',
    scheduledAt: 0,
    triggeredAt: 0,
    error: ''
  });
  const publishRuntime = (state, reason = '') => {
    if (!state?.sessionKey || typeof window === 'undefined') return;
    const runtime = {
      sessionKey: state.sessionKey,
      platform: platformName,
      cardId: normalizeText(state.payload?.cardId),
      conversationId: normalizeText(state.payload?.conversationId || state.payload?.chatId),
      userId: normalizeText(state.payload?.userId || state.accountId || getCurrentAppUserId?.()),
      status: state.status || 'idle',
      reason: reason || state.terminatedReason || '',
      startedAt: Number(state.startedAt) || 0,
      updatedAt: Date.now(),
      stages: (state.runtimeStages || []).map((stage) => ({ ...stage })),
      awayFollowUp: state.awayRuntime ? { ...state.awayRuntime } : null
    };
    runtimeStore[state.sessionKey] = runtime;
    window.dispatchEvent(new CustomEvent(followUpRuntimeEvent, { detail: runtime }));
  };
  const markRemainingStages = (state, status, error = '') => {
    if (!state?.runtimeStages) return;
    const start = Math.max(0, Number(state.currentStageIndex) || 0);
    state.runtimeStages.forEach((stage, index) => {
      if (index < start || ['sent', 'skipped', 'failed'].includes(stage.status)) return;
      stage.status = status;
      stage.error = error;
    });
  };
  // 清除定时器
  const clearTimer = (state) => {
    if (state?.timer) window.clearTimeout(state.timer);
    if (state) state.timer = null;
  };
 // 结束会话
  const terminateSession = (sessionKey, reason = 'terminated') => {
    const state = sessions.get(sessionKey);
    if (!state) return false;
    clearTimer(state);
    state.status = 'terminated';
    state.terminatedReason = reason;
    markRemainingStages(state, 'stopped', reason);
    if (state.awayRuntime && !['sent', 'skipped', 'failed'].includes(state.awayRuntime.status)) {
      state.awayRuntime.status = 'stopped';
      state.awayRuntime.error = reason;
    }
    publishRuntime(state, reason);
    sessions.delete(sessionKey);
    pendingInitialReplies.delete(sessionKey);
    cleanupRuntimeStore(sessionKey);
    syncRecoveryTimer();
    return true;
  };
  const isAssistantGeneratedMessage = (conversationId) => {
    const now = Date.now();
    cleanupExpiredMapEntries(assistantIgnoreUntil, ASSISTANT_IGNORE_TTL_MS, now);
    for (const [sessionKey, state] of sessions) {
      if (normalizeText(state.payload?.conversationId) !== conversationId) continue;
      if (now < (assistantIgnoreUntil.get(sessionKey) || 0)) return true;
    }
    return false;
  };
  const findSessionForPayload = (payload = {}) => {
    const targetSessionKey = normalizeText(payload.sessionKey);
    if (targetSessionKey && sessions.has(targetSessionKey)) {
      return [targetSessionKey, sessions.get(targetSessionKey)];
    }

    const targetConversationId = normalizeText(payload.conversationId || payload.chatId);
    const targetCardId = normalizeText(payload.cardId);
    const targetUserId = normalizeText(payload.userId);
    for (const [sessionKey, state] of sessions) {
      if (targetConversationId && normalizeText(state.payload?.conversationId) !== targetConversationId) continue;
      if (targetCardId && normalizeText(state.payload?.cardId) !== targetCardId) continue;
      if (targetUserId && normalizeText(state.payload?.userId || state.accountId) !== targetUserId) continue;
      return [sessionKey, state];
    }
    return [null, null];
  };
  // 判断是否需要重试离线回复
  const shouldRetryOfflineReply = (result) => (
    result?.status !== true
    && ['request_failed', 'request_timeout', 'error', 'pending_auto_reply'].includes(normalizeText(result?.reason))
  );
  // 读取配置
  const readConfig = async (payload = {}) => {
    const conversationId = normalizeText(payload.conversationId || payload.chatId);
    if (!conversationId || typeof resolveScriptGuidePersonaConfig !== 'function') {
      return { cache: null, accountId: '' };
    }
    return resolveScriptGuidePersonaConfig(
      [payload.userId, getCurrentAppUserId?.(), getLocalAccountCacheId()],
      conversationId
    );
  };
 // 构建阶段的 payload
  const buildStagePayload = async (state, stageIndex) => {
    const history = typeof getLatestHistory === 'function'
      ? await getLatestHistory(state.payload, 10).catch(() => state.payload.history)
      : state.payload.history;
    return {
      ...state.payload,
      action: 'persona-auto-reply-unread',
      source: `${platformKey}-follow-up-stage-${stageIndex + 1}`,
      followUpStage: stageIndex + 1,
      history: Array.isArray(history) && history.length ? history : state.payload.history
    };
  };
 // 执行阶段
  const executeStage = async (sessionKey, stageIndex) => {
    const state = sessions.get(sessionKey);
    if (!state || state.status !== 'running') return;
    if (state.sending === true) return;
    if (typeof handlePersonaAutoReplyPush !== 'function') return;

    const config = await readConfig(state.payload);
    if (config?.cache?.autoReply !== true || config?.cache?.followUpRules?.enabled === false) {
      terminateSession(sessionKey, 'config_disabled');
      return;
    }

    const latestRules = normalizeFollowUpRules(config.cache.followUpRules);
    const latestStages = getContiguousEnabledStages(latestRules);
    if (!latestStages[stageIndex]) {
      terminateSession(sessionKey, 'stage_disabled');
      return;
    }

    state.rules = latestRules;
    state.sending = true;
    if (state.runtimeStages?.[stageIndex]) {
      state.runtimeStages[stageIndex].status = 'waiting';
      state.runtimeStages[stageIndex].error = '';
      publishRuntime(state, 'stage_sending');
    }
    assistantIgnoreUntil.set(sessionKey, Date.now() + 15000);
    try {
      const stagePayload = await buildStagePayload(state, stageIndex);
      const result = await handlePersonaAutoReplyPush(stagePayload);
      if (!sessions.has(sessionKey) || state.status !== 'running') return;
      if (!isSendSuccessResult(result)) {
        let reason = normalizeText(result?.reason || 'send_failed');
        if (reason === 'pending_auto_reply' || reason === 'pending_or_empty_conversation' || reason === 'request_timeout') {
          state.stageRetryCounts = state.stageRetryCounts || {};
          const retryCount = Number(state.stageRetryCounts[stageIndex] || 0);
          if (reason === 'pending_auto_reply' && isPendingWaitTimeout(state, `stage:${stageIndex}`)) {
            state.stageRetryCounts[stageIndex] = 0;
            reason = 'pending_auto_reply_timeout';
          } else if (reason === 'pending_auto_reply' || retryCount < 3) {
            state.stageRetryCounts[stageIndex] = retryCount + 1;
            clearTimer(state);
            if (state.runtimeStages?.[stageIndex]) {
              state.runtimeStages[stageIndex].status = 'waiting';
              state.runtimeStages[stageIndex].scheduledAt = Date.now() + 5000;
              if (reason === 'pending_auto_reply') {
                state.runtimeStages[stageIndex].error = 'pending_auto_reply_waiting';
              } else if (reason === 'request_timeout') {
                state.runtimeStages[stageIndex].error = 'request_timeout';
              } else {
                state.runtimeStages[stageIndex].error = 'pending_retry';
              }
            }
            publishRuntime(state, 'pending_retry');
            state.timer = window.setTimeout(() => {
              state.timer = null;
              executeStage(sessionKey, stageIndex);
            }, 5000);
            return;
          }
        }
        if (state.runtimeStages?.[stageIndex]) {
          state.runtimeStages[stageIndex].status = 'failed';
          state.runtimeStages[stageIndex].error = reason;
        }
        publishRuntime(state, reason);
        terminateSession(sessionKey, reason);
        return;
      }
      if (state.runtimeStages?.[stageIndex]) {
        state.runtimeStages[stageIndex].status = 'sent';
        state.runtimeStages[stageIndex].triggeredAt = Date.now();
        state.runtimeStages[stageIndex].error = '';
      }
      if (state.stageRetryCounts) {
        delete state.stageRetryCounts[stageIndex];
      }
      clearPendingWaitStartedAt(state, `stage:${stageIndex}`);
      state.lastSentStageIndex = stageIndex;
      state.currentStageIndex = stageIndex + 1;
      state.lastAnchorAt = Date.now();
      state.sending = false;
      scheduleNext(sessionKey);
    } finally {
      state.sending = false;
      assistantIgnoreUntil.set(sessionKey, Date.now() + 8000);
    }
    syncRecoveryTimer();
  };
  const runOnlineRecovery = () => {
    if (recoveryRunning) return;
    recoveryRunning = true;
    Promise.resolve(handleOnlineRecovery())
      .catch((error) => {
        debugError(`[${platformKey}FollowUpScheduler] online recovery failed:`, error);
      })
      .finally(() => {
        recoveryRunning = false;
        syncRecoveryTimer();
      });
  };
  //  调度下一个
  const scheduleNext = (sessionKey) => {
    const state = sessions.get(sessionKey);
    if (!state || state.status !== 'running') return;
    clearTimer(state);

    const stages = getContiguousEnabledStages(state.rules);
    if (state.currentStageIndex >= stages.length) {
      terminateSession(sessionKey, 'completed');
      return;
    }

    const now = Date.now();
    const dueAt = (Number(state.lastAnchorAt) || now) + toDelayMs(stages[state.currentStageIndex]);
    const delayMs = Math.max(0, dueAt - now);
    if (state.runtimeStages?.[state.currentStageIndex]) {
      state.runtimeStages[state.currentStageIndex].status = 'waiting';
      state.runtimeStages[state.currentStageIndex].scheduledAt = dueAt;
      state.runtimeStages[state.currentStageIndex].error = '';
    }
    publishRuntime(state, 'scheduled');
    state.timer = window.setTimeout(() => {
      if (navigator.onLine === false) {
        state.missedOffline = true;
        state.timer = null;
        if (state.runtimeStages?.[state.currentStageIndex]) {
          state.runtimeStages[state.currentStageIndex].status = 'waiting';
          state.runtimeStages[state.currentStageIndex].error = 'offline_waiting';
        }
        publishRuntime(state, 'offline_waiting');
        return;
      }
      executeStage(sessionKey, state.currentStageIndex);
    }, delayMs);
  };
 // 开始或重置会话
  const startOrResetSession = async (payload = {}) => {
    const payloadPlatform = normalizeText(payload.platform);
    if (payloadPlatform && payloadPlatform.toLowerCase() !== platformKey) return null;

    const conversationId = normalizeText(payload.conversationId || payload.chatId);
    if (!conversationId) return null;

    const config = await readConfig(payload);
    const cache = config?.cache;
    if (cache?.autoReply !== true) return null;

    const rules = normalizeFollowUpRules(cache.followUpRules);
    if (rules.enabled !== true) return null;

    const stages = getContiguousEnabledStages(rules);
    if (!stages.length) return null;

    const sessionKey = buildSessionKey(payload, config.accountId);
    terminateSession(sessionKey, 'customer_new_message');
    const state = {
      sessionKey,
      payload: {
        ...payload,
        platform: platformName,
        conversationId,
        chatId: conversationId,
        cardId: normalizeText(payload.cardId || getCurrentCardId?.())
      },
      rules,
      followUpMode: 'stages',
      status: 'running',
      accountId: normalizeText(config.accountId),
      startedAt: Date.now(),
      currentStageIndex: 0,
      lastAnchorAt: Date.now(),
      lastSentStageIndex: -1,
      timer: null,
      sending: false,
      terminatedReason: '',
      stageRetryCounts: {},
      runtimeStages: createRuntimeStages(rules)
    };
    sessions.set(sessionKey, state);
    syncRecoveryTimer();
    publishRuntime(state, 'started');
    return state;
  };
  const startFromAgentMessage = async (payload = {}) => {
    const payloadPlatform = normalizeText(payload.platform);
    if (payloadPlatform && payloadPlatform.toLowerCase() !== platformKey) return null;

    const conversationId = normalizeText(payload.conversationId || payload.chatId);
    if (!conversationId) return null;

    const config = await readConfig(payload);
    const cache = config?.cache;
    if (cache?.autoReply !== true) return null;

    const rules = normalizeFollowUpRules(cache.followUpRules);
    if (rules.enabled !== true) return null;

    const stages = getContiguousEnabledStages(rules);
    const shouldStartAway = rules.awayFollowUp?.enabled === true;
    if (!shouldStartAway && !stages.length) return null;

    const sessionKey = buildSessionKey(payload, config.accountId);
    if (Date.now() < (assistantIgnoreUntil.get(sessionKey) || 0)) return null;

    terminateSession(sessionKey, 'agent_manual_message_restart');
    const now = Date.now();
    const state = {
      sessionKey,
      payload: {
        ...payload,
        platform: platformName,
        action: 'persona-auto-reply-unread',
        source: `${platformKey}-agent-manual-message-follow-up`,
        conversationId,
        chatId: conversationId,
        cardId: normalizeText(payload.cardId || getCurrentCardId?.())
      },
      rules,
      followUpMode: shouldStartAway ? 'away' : 'stages',
      status: 'running',
      accountId: normalizeText(config.accountId),
      startedAt: now,
      currentStageIndex: shouldStartAway ? stages.length : 0,
      lastAnchorAt: now,
      lastSentStageIndex: -1,
      timer: null,
      sending: false,
      terminatedReason: '',
      stageRetryCounts: {},
      runtimeStages: createRuntimeStages(rules),
      awayRuntime: createAwayRuntime(rules)
    };
    sessions.set(sessionKey, state);
    syncRecoveryTimer();
    if (shouldStartAway) {
      publishRuntime(state, 'away_follow_up_started');
      scheduleAwayFollowUp(sessionKey);
    } else {
      publishRuntime(state, 'agent_manual_message_started');
      scheduleNext(sessionKey);
    }
    return state;
  };
  const executeAwayFollowUp = async (sessionKey) => {
    const state = sessions.get(sessionKey);
    if (!state || state.status !== 'running') return;
    if (state.sending === true) return;
    if (typeof handlePersonaAutoReplyPush !== 'function') return;

    const config = await readConfig(state.payload);
    if (config?.cache?.autoReply !== true || config?.cache?.followUpRules?.enabled === false) {
      terminateSession(sessionKey, 'config_disabled');
      return;
    }

    const latestRules = normalizeFollowUpRules(config.cache.followUpRules);
    if (latestRules.awayFollowUp?.enabled !== true) {
      terminateSession(sessionKey, 'away_follow_up_disabled');
      return;
    }

    state.rules = latestRules;
    state.sending = true;
    if (state.awayRuntime) {
      state.awayRuntime.status = 'waiting';
      state.awayRuntime.error = '';
      publishRuntime(state, 'away_follow_up_sending');
    }
    assistantIgnoreUntil.set(sessionKey, Date.now() + 15000);
    try {
      const history = typeof getLatestHistory === 'function'
        ? await getLatestHistory(state.payload, 10).catch(() => state.payload.history)
        : state.payload.history;
      const result = await handlePersonaAutoReplyPush({
        ...state.payload,
        action: 'persona-auto-reply-unread',
        source: `${platformKey}-away-follow-up`,
        followUpType: 'away',
        history: Array.isArray(history) && history.length ? history : state.payload.history
      });
      if (!sessions.has(sessionKey) || state.status !== 'running') return;
      if (!isSendSuccessResult(result)) {
        let reason = normalizeText(result?.reason || 'send_failed');
        if (reason === 'pending_auto_reply' || reason === 'pending_or_empty_conversation' || reason === 'request_timeout') {
          state.awayRetryCount = Number(state.awayRetryCount || 0);
          if (reason === 'pending_auto_reply' && isPendingWaitTimeout(state, 'away')) {
            state.awayRetryCount = 0;
            reason = 'pending_auto_reply_timeout';
          } else if (reason === 'pending_auto_reply' || state.awayRetryCount < 3) {
            state.awayRetryCount += 1;
            clearTimer(state);
            if (state.awayRuntime) {
              state.awayRuntime.status = 'waiting';
              state.awayRuntime.scheduledAt = Date.now() + 5000;
              if (reason === 'pending_auto_reply') {
                state.awayRuntime.error = 'pending_auto_reply_waiting';
              } else if (reason === 'request_timeout') {
                state.awayRuntime.error = 'request_timeout';
              } else {
                state.awayRuntime.error = 'pending_retry';
              }
            }
            publishRuntime(state, 'away_follow_up_pending_retry');
            state.timer = window.setTimeout(() => {
              state.timer = null;
              executeAwayFollowUp(sessionKey);
            }, 5000);
            return;
          }
        }
        if (state.awayRuntime) {
          state.awayRuntime.status = 'failed';
          state.awayRuntime.error = reason;
        }
        publishRuntime(state, reason);
        terminateSession(sessionKey, reason);
        return;
      }
      if (state.awayRuntime) {
        state.awayRuntime.status = 'sent';
        state.awayRuntime.triggeredAt = Date.now();
        state.awayRuntime.error = '';
      }
      state.awayRetryCount = 0;
      clearPendingWaitStartedAt(state, 'away');
      const latestStages = getContiguousEnabledStages(latestRules);
      state.sending = false;
      if (latestStages.length) {
        state.followUpMode = 'stages';
        state.currentStageIndex = 0;
        state.lastSentStageIndex = -1;
        state.lastAnchorAt = Date.now();
        state.runtimeStages = createRuntimeStages(latestRules);
        publishRuntime(state, 'away_follow_up_sent_start_stages');
        scheduleNext(sessionKey);
      } else {
        publishRuntime(state, 'away_follow_up_sent');
        terminateSession(sessionKey, 'away_follow_up_completed');
      }
    } finally {
      state.sending = false;
      assistantIgnoreUntil.set(sessionKey, Date.now() + 8000);
    }
  };
  const scheduleAwayFollowUp = (sessionKey) => {
    const state = sessions.get(sessionKey);
    if (!state || state.status !== 'running') return;
    clearTimer(state);
    if (state.rules?.awayFollowUp?.enabled !== true) {
      terminateSession(sessionKey, 'away_follow_up_disabled');
      return;
    }

    const now = Date.now();
    const dueAt = (Number(state.lastAnchorAt) || now) + toDelayMs(state.rules.awayFollowUp);
    const delayMs = Math.max(0, dueAt - now);
    if (state.awayRuntime) {
      state.awayRuntime.status = 'waiting';
      state.awayRuntime.scheduledAt = dueAt;
      state.awayRuntime.error = '';
    }
    publishRuntime(state, 'away_follow_up_scheduled');
    state.timer = window.setTimeout(() => {
      if (navigator.onLine === false) {
        state.missedOffline = true;
        state.timer = null;
        if (state.awayRuntime) {
          state.awayRuntime.status = 'waiting';
          state.awayRuntime.error = 'offline_waiting';
        }
        publishRuntime(state, 'away_follow_up_offline_waiting');
        return;
      }
      executeAwayFollowUp(sessionKey);
    }, delayMs);
  };
  // 处理客户消息
  const restartWaitingSessionWithLatestRules = async (payload = {}) => {
    const [sessionKey, state] = findSessionForPayload(payload);
    if (!sessionKey || !state || state.status !== 'running') return false;
    const hasWaitingStage = state.runtimeStages?.some((stage) => stage?.status === 'waiting');
    const hasWaitingAway = state.awayRuntime?.status === 'waiting';
    if (!hasWaitingStage && !hasWaitingAway) return false;

    const config = await readConfig(state.payload);
    const cache = config?.cache;
    if (cache?.autoReply !== true || cache?.followUpRules?.enabled === false) {
      terminateSession(sessionKey, 'config_disabled');
      return true;
    }

    const latestRules = normalizeFollowUpRules(cache.followUpRules);
    state.rules = latestRules;
    state.lastAnchorAt = Date.now();
    state.accountId = normalizeText(config.accountId || state.accountId);

    if (state.followUpMode === 'away') {
      if (latestRules.awayFollowUp?.enabled !== true) {
        terminateSession(sessionKey, 'away_follow_up_disabled');
        return true;
      }
      state.awayRuntime = createAwayRuntime(latestRules);
      publishRuntime(state, 'away_follow_up_restart_from_save');
      scheduleAwayFollowUp(sessionKey);
      return true;
    }

    const latestStages = getContiguousEnabledStages(latestRules);
    if (!latestStages[state.currentStageIndex]) {
      terminateSession(sessionKey, 'stage_disabled');
      return true;
    }

    const previousStages = Array.isArray(state.runtimeStages) ? state.runtimeStages : [];
    state.runtimeStages = createRuntimeStages(latestRules).map((stage, index) => {
      if (index < state.currentStageIndex && previousStages[index]) {
        return {
          ...stage,
          ...previousStages[index]
        };
      }
      return stage;
    });
    publishRuntime(state, 'follow_up_restart_from_save');
    scheduleNext(sessionKey);
    return true;
  };
  const handleRulesRestart = (event) => {
    if (event?.detail?.restart !== true) return;
    restartWaitingSessionWithLatestRules(event?.detail || {});
  };
  const handleCustomerMessage = async (payload = {}) => {
    if (isDuplicateCustomerMessage(payload)) {
      return { status: false, reason: 'duplicate_customer_message' };
    }
    const state = await startOrResetSession(payload);
    if (state) assistantIgnoreUntil.set(state.sessionKey, Date.now() + 15000);
    let result = null;
    try {
      result = typeof handlePersonaAutoReplyPush === 'function'
        ? await handlePersonaAutoReplyPush(payload)
        : null;
    } finally {
      if (state) assistantIgnoreUntil.set(state.sessionKey, Date.now() + 8000);
    }
    if (!state) return result;
    if (isSendSuccessResult(result)) {
      state.lastAnchorAt = Date.now();
      scheduleNext(state.sessionKey);
    } else if (state.rules?.offlineResend === true && shouldRetryOfflineReply(result)) {
      const reason = normalizeText(result?.reason);
      clearTimer(state);
      if (state.runtimeStages?.[0]) {
        state.runtimeStages[0].status = 'waiting';
        state.runtimeStages[0].error = 'initial_reply_offline_pending';
      }
      publishRuntime(state, 'initial_reply_offline_pending');
      pendingInitialReplies.set(state.sessionKey, {
        payload: state.payload,
        state,
        createdAt: Date.now(),
        retryAfter: Date.now() + 1000,
        pendingAutoReplyStartedAt: reason === 'pending_auto_reply' ? Date.now() : 0
      });
      syncRecoveryTimer();
    } else {
      pendingInitialReplies.delete(state.sessionKey);
      syncRecoveryTimer();
      markRemainingStages(state, 'failed', result?.reason || 'initial_reply_failed');
      publishRuntime(state, result?.reason || 'initial_reply_failed');
      terminateSession(state.sessionKey, result?.reason || 'initial_reply_failed');
    }
    return result;
  };
  // 处理座席消息
  const handleAgentMessage = async (payload = {}) => {
    const conversationId = normalizeText(payload.conversationId || payload.chatId);
    if (!conversationId) return false;
    if (isDuplicateAgentMessage(payload)) return false;
    if (isAssistantGeneratedMessage(conversationId)) return false;

    let stopped = false;
    for (const [sessionKey, state] of sessions) {
      if (normalizeText(state.payload.conversationId) !== conversationId) continue;
      if (!state.rules.terminationConditions.includes('agentManualMessage')) continue;
      if (Date.now() < (assistantIgnoreUntil.get(sessionKey) || 0)) continue;
      stopped = terminateSession(sessionKey, 'agent_manual_message') || stopped;
    }
    const state = await startFromAgentMessage(payload);
    return !!state || stopped;
  };
  // 重试待处理的初始回复
  const retryPendingInitialReplies = async () => {
    const now = Date.now();
    for (const [sessionKey, item] of pendingInitialReplies) {
      const state = sessions.get(sessionKey) || item.state;
      if (!state || state.status !== 'running' || state.rules.offlineResend !== true) {
        pendingInitialReplies.delete(sessionKey);
        syncRecoveryTimer();
        continue;
      }
      if (state.sending === true) continue;
      if (now < (Number(item.retryAfter) || 0)) continue;
      const config = await readConfig(state.payload);
      if (config?.cache?.autoReply !== true || config?.cache?.followUpRules?.enabled === false) {
        pendingInitialReplies.delete(sessionKey);
        syncRecoveryTimer();
        terminateSession(sessionKey, 'config_disabled');
        continue;
      }
      try {
        assistantIgnoreUntil.set(sessionKey, Date.now() + 15000);
        const history = typeof getLatestHistory === 'function'
          ? await getLatestHistory(state.payload, 10).catch(() => state.payload.history)
          : state.payload.history;
        const result = await handlePersonaAutoReplyPush({
          ...state.payload,
          source: `${platformKey}-offline-initial-reply-resend`,
          history: Array.isArray(history) && history.length ? history : state.payload.history
        });
        if (isSendSuccessResult(result)) {
          pendingInitialReplies.delete(sessionKey);
          syncRecoveryTimer();
          state.lastAnchorAt = Date.now();
          state.currentStageIndex = 0;
          scheduleNext(sessionKey);
        } else if (shouldRetryOfflineReply(result)) {
          const reason = normalizeText(result?.reason);
          if (reason === 'pending_auto_reply') {
            item.pendingAutoReplyStartedAt = Number(item.pendingAutoReplyStartedAt || 0) || Date.now();
            if (Date.now() - item.pendingAutoReplyStartedAt > MAX_PENDING_AUTO_REPLY_WAIT_MS) {
              pendingInitialReplies.delete(sessionKey);
              syncRecoveryTimer();
              markRemainingStages(state, 'failed', 'pending_auto_reply_timeout');
              publishRuntime(state, 'pending_auto_reply_timeout');
              terminateSession(sessionKey, 'pending_auto_reply_timeout');
              continue;
            }
          } else {
            item.pendingAutoReplyStartedAt = 0;
          }
          item.retryAfter = Date.now() + 5000;
        } else {
          pendingInitialReplies.delete(sessionKey);
          syncRecoveryTimer();
        }
      } finally {
        assistantIgnoreUntil.set(sessionKey, Date.now() + 8000);
      }
    }
  };
  // 处理在线恢复
  const handleOnlineRecovery = async () => {
    if (!hasRecoveryWork()) {
      syncRecoveryTimer();
      return;
    }
    if (navigator.onLine === false) return;
    await retryPendingInitialReplies();
    const now = Date.now();
    for (const [sessionKey, state] of sessions) {
      if (pendingInitialReplies.has(sessionKey)) continue;
      if (state?.sending === true) continue;
      if (!state || state.status !== 'running') {
        scheduleNext(sessionKey);
        continue;
      }
      if (state.followUpMode === 'away') {
        const dueAt = (Number(state.lastAnchorAt) || now) + toDelayMs(state.rules.awayFollowUp);
        if (now >= dueAt) {
          executeAwayFollowUp(sessionKey);
        } else {
          scheduleAwayFollowUp(sessionKey);
        }
        continue;
      }
      if (state.rules.offlineResend !== true) {
        scheduleNext(sessionKey);
        continue;
      }
      const dueIndex = getLatestDueStageIndex(state, now);
      if (dueIndex >= state.currentStageIndex) {
        for (let index = state.currentStageIndex; index < dueIndex; index += 1) {
          if (state.runtimeStages?.[index]) {
            state.runtimeStages[index].status = 'skipped';
            state.runtimeStages[index].error = 'offline_latest_only';
          }
        }
        state.currentStageIndex = dueIndex;
        publishRuntime(state, 'offline_latest_only');
        executeStage(sessionKey, dueIndex);
      } else {
        scheduleNext(sessionKey);
      }
    }
    syncRecoveryTimer();
  };
  // 停止
  const stop = () => {
    for (const [sessionKey, state] of sessions) {
      clearTimer(state);
      cleanupRuntimeStore(sessionKey);
    }
    sessions.clear();
    pendingInitialReplies.clear();
    assistantIgnoreUntil.clear();
    recentCustomerMessages.clear();
    recentAgentMessages.clear();
    stopRecoveryTimer();
    recoveryRunning = false;
    window.removeEventListener('online', runOnlineRecovery);
    window.removeEventListener(FOLLOW_UP_RULES_RESTART_EVENT, handleRulesRestart);
  };

  window.addEventListener('online', runOnlineRecovery);
  window.addEventListener(FOLLOW_UP_RULES_RESTART_EVENT, handleRulesRestart);

  return {
    handleCustomerMessage,
    handleAgentMessage,
    startOrResetSession,
    terminateSession,
    handleOnlineRecovery,
    stop
  };
};

export const usePersonaFollowUpScheduler = useFacebookFollowUpScheduler;
