import { ElMessage } from 'element-plus';
import { getMessageList } from '@/api/box/imService';
import { generateUUID } from '@/utils/utils';
import {
  Chat365FyType,
  normalizeFyType,
  invokeNormalTranslate,
  invokeAiTranslateSimple,
} from '../utils/talknowTranslateConfig';

export function useMessageSend({
  activeSession,
  aiPolishOptions,
  aiPolishSelectedIndex,
  aiPolishVisible,
  applyRenderedMessageLimit,
  buildTalknowHistory,
  clearPreviewTranslateTimer,
  currentTranslateSessionKey,
  currentUserId,
  decorateIncomingMessage,
  decryptMessageForRender,
  getMessageMergeKey,
  getSendBlockChinese,
  hasChinese,
  hasRenderableMessageText,
  idbGetSessionMessages,
  idbReplaceSessionMessages,
  idbUpsertMessage,
  isEditingPreview,
  isSameRenderedMessage,
  isSelf,
  isTextMessage,
  isTranslateSkippableText,
  messageText,
  messages,
  normalPreviewSourceText,
  normalPreviewText,
  normalPreviewVisible,
  onRemovePendingContext,
  pagination,
  previewTranslatedText,
  refreshTranslatePanelsForInput,
  resetPendingTranslation,
  resetTranslatePanels,
  scrollToBottom,
  sendFromAiPolishPanel,
  sendFromNormalPreviewPanel,
  sendWsPayload,
  syncSessionFailedState,
  translateSettingForm,
  translatingInput,
  updateSidebarLastMsg,
  validateTranslatedBeforeSend,
  ws,
  wsStatus,
  nextTick,
} = {}) {
  const pendingSentContextIds = []; // 已发送消息的 contextId FIFO 队列，用于匹配服务端回包
  const sendPendingTimers = new Map();
  const sendPendingConfirmAttempts = new Map();
  const sendPendingTimeoutMs = 15000;
  const maxPendingConfirmAttempts = 2;
  let isSendingLocked = false;

  const removePendingSentContext = (contextId) => {
    if (!contextId) return;
    onRemovePendingContext?.(String(contextId));
    let idx = pendingSentContextIds.indexOf(contextId);
    while (idx !== -1) {
      pendingSentContextIds.splice(idx, 1);
      idx = pendingSentContextIds.indexOf(contextId);
    }
  };

  const clearSendPendingTimer = (contextId) => {
    if (!contextId) return;
    const timer = sendPendingTimers.get(contextId);
    if (timer) clearTimeout(timer);
    sendPendingTimers.delete(contextId);
  };

  const clearSendPendingState = (contextId) => {
    clearSendPendingTimer(contextId);
    sendPendingConfirmAttempts.delete(contextId);
  };

  const normalizeSessionId = (sessionId) => sessionId == null ? '' : String(sessionId);

  const markMessageSendFailedByContext = async (contextId, sessionId = activeSession.value?.id) => {
    const sid = normalizeSessionId(sessionId);
    if (!sid || !contextId) return;
    const msg = messages.value.find((item) => item?.contextId === contextId);
    if (!msg) {
      const cached = await idbGetSessionMessages(sid);
      const cachedIndex = cached.findIndex((item) => item?.contextId === contextId);
      const cachedMsg = cachedIndex !== -1 ? cached[cachedIndex] : null;
      if (!cachedMsg || !cachedMsg.sendPending || cachedMsg.sendFailed) return;
      cachedMsg.sendPending = false;
      cachedMsg.sendFailed = true;
      cachedMsg.showRetryPopover = false;
      cached[cachedIndex] = cachedMsg;
      removePendingSentContext(contextId);
      clearSendPendingState(contextId);
      await idbReplaceSessionMessages(sid, cached);
      syncSessionFailedState(sid, cached);
      return;
    }
    if (!msg.sendPending || msg.sendFailed) return;
    msg.sendPending = false;
    msg.sendFailed = true;
    msg.showRetryPopover = false;
    removePendingSentContext(contextId);
    clearSendPendingState(contextId);
    await idbUpsertMessage(sid, msg);
    syncSessionFailedState(sid, messages.value);
  };

  const findServerMessageForPending = (pendingMsg, serverMessages = []) => {
    if (!pendingMsg) return null;
    const pendingContextId = String(pendingMsg.contextId || '');
    const pendingContent = String(pendingMsg.translatedContent || pendingMsg.content || '');
    const pendingType = String(pendingMsg.messageType ?? '0');
    const pendingSendId = String(pendingMsg.sendId || '');
    return (serverMessages || []).find((item) => {
      if (!item) return false;
      if (pendingContextId && String(item.contextId || '') === pendingContextId) return true;
      if (pendingContextId && String(item.messageId || '') === pendingContextId) return true;
      const sameSelf = String(item.sendId || '') === pendingSendId || isSelf(item);
      const sameType = String(item.messageType ?? '0') === pendingType;
      const sameContent = String(item.content || '') === pendingContent;
      return sameSelf && sameType && sameContent;
    }) || null;
  };

  const confirmPendingMessageFromServer = async (contextId, sessionId = activeSession.value?.id) => {
    const sid = normalizeSessionId(sessionId);
    if (!sid || !contextId) return false;
    const pendingIndex = messages.value.findIndex((item) => item?.contextId === contextId);
    const pendingMsg = pendingIndex !== -1 ? messages.value[pendingIndex] : null;
    if (!pendingMsg || !pendingMsg.sendPending || pendingMsg.sendFailed) return false;
    try {
      const res = await getMessageList({
        sessionId: sid,
        pageNum: 1,
        pageSize: pagination.pageSize,
      });
      const records = res.data?.records || res.data || [];
      const matched = findServerMessageForPending(pendingMsg, records);
      if (!matched) return false;
      const decryptedMsg = await decryptMessageForRender(matched);
      const renderMsg = hasRenderableMessageText(decryptedMsg) ? decryptedMsg : {
        ...matched,
        content: pendingMsg.content,
        translatedContent: pendingMsg.translatedContent || '',
      };
      const decoratedMsg = await decorateIncomingMessage(renderMsg);
      const displayMsg = {
        ...decoratedMsg,
        contextId: decoratedMsg.contextId || contextId,
        fileName: decoratedMsg.fileName || pendingMsg.fileName || '',
        sendFailed: false,
        sendPending: false,
        showRetryPopover: false,
      };
      messages.value.splice(pendingIndex, 1, displayMsg);
      removePendingSentContext(contextId);
      clearSendPendingState(contextId);
      await idbUpsertMessage(sid, displayMsg);
      syncSessionFailedState(sid, messages.value);
      return true;
    } catch (error) {
      console.warn('confirm pending message failed:', error);
      return false;
    }
  };

  const confirmLocalMessageFromServerMessage = async (serverMsg, sessionId = activeSession.value?.id) => {
    const sid = normalizeSessionId(sessionId);
    if (!sid || !serverMsg) return false;
    const localIndex = messages.value.findIndex((item) => {
      if (!item || (!item.sendPending && !item.sendFailed)) return false;
      return findServerMessageForPending(item, [serverMsg]) || isSameRenderedMessage(serverMsg, item);
    });
    if (localIndex === -1) return false;

    const localMsg = messages.value[localIndex];
    const localContextId = localMsg.contextId || serverMsg.contextId || serverMsg.messageId || '';
    const decryptedMsg = await decryptMessageForRender({ ...serverMsg, contextId: serverMsg.contextId || localContextId });
    const renderMsg = hasRenderableMessageText(decryptedMsg) ? decryptedMsg : {
      ...serverMsg,
      content: localMsg.content,
      translatedContent: localMsg.translatedContent || '',
    };
    const decoratedMsg = await decorateIncomingMessage(renderMsg);
    const displayMsg = {
      ...decoratedMsg,
      contextId: decoratedMsg.contextId || localContextId,
      fileName: decoratedMsg.fileName || localMsg.fileName || '',
      sendFailed: false,
      sendPending: false,
      showRetryPopover: false,
    };
    messages.value.splice(localIndex, 1, displayMsg);
    if (localContextId) {
      removePendingSentContext(localContextId);
      clearSendPendingState(localContextId);
    }
    await idbUpsertMessage(sid, displayMsg);
    syncSessionFailedState(sid, messages.value);
    return true;
  };

  const confirmCachedMessageFromServerMessage = async (serverMsg, sessionId) => {
    const sid = normalizeSessionId(sessionId);
    if (!sid || !serverMsg) return false;
    const cached = await idbGetSessionMessages(sid);
    const localIndex = cached.findIndex((item) => {
      if (!item || (!item.sendPending && !item.sendFailed)) return false;
      return findServerMessageForPending(item, [serverMsg]) || isSameRenderedMessage(serverMsg, item);
    });
    if (localIndex === -1) return false;

    const localMsg = cached[localIndex];
    const localContextId = localMsg.contextId || serverMsg.contextId || serverMsg.messageId || '';
    const decryptedMsg = await decryptMessageForRender({ ...serverMsg, contextId: serverMsg.contextId || localContextId });
    const renderMsg = hasRenderableMessageText(decryptedMsg) ? decryptedMsg : {
      ...serverMsg,
      content: localMsg.content,
      translatedContent: localMsg.translatedContent || '',
    };
    const decoratedMsg = await decorateIncomingMessage(renderMsg);
    const displayMsg = {
      ...decoratedMsg,
      contextId: decoratedMsg.contextId || localContextId,
      fileName: decoratedMsg.fileName || localMsg.fileName || '',
      sendFailed: false,
      sendPending: false,
      showRetryPopover: false,
    };
    cached.splice(localIndex, 1, displayMsg);
    if (localContextId) {
      removePendingSentContext(localContextId);
      clearSendPendingState(localContextId);
    }
    await idbReplaceSessionMessages(sid, cached);
    syncSessionFailedState(sid, cached);
    return true;
  };

  const startSendPendingTimer = (contextId, sessionId) => {
    if (!contextId) return;
    clearSendPendingTimer(contextId);
    sendPendingTimers.set(contextId, setTimeout(() => {
      void handleSendPendingTimeout(contextId, sessionId);
    }, sendPendingTimeoutMs));
  };

  const handleSendPendingTimeout = async (contextId, sessionId) => {
    const confirmed = await confirmPendingMessageFromServer(contextId, sessionId);
    if (confirmed) return;
    if (ws.value?.readyState !== WebSocket.OPEN) {
      await markMessageSendFailedByContext(contextId, sessionId);
      return;
    }
    const attempts = (sendPendingConfirmAttempts.get(contextId) || 0) + 1;
    sendPendingConfirmAttempts.set(contextId, attempts);
    if (attempts >= maxPendingConfirmAttempts) {
      await markMessageSendFailedByContext(contextId, sessionId);
      return;
    }
    startSendPendingTimer(contextId, sessionId);
  };

  const markPendingMessagesFailed = async (sessionId = activeSession.value?.id) => {
    const sid = normalizeSessionId(sessionId);
    if (!sid) return;
    const pendingContexts = [];
    let changed = false;
    messages.value.forEach((msg) => {
      if (!msg?.sendPending || msg.sendFailed) return;
      msg.sendPending = false;
      msg.sendFailed = true;
      msg.showRetryPopover = false;
      changed = true;
      if (msg.contextId) pendingContexts.push(msg.contextId);
    });
    if (!changed) return;
    pendingContexts.forEach((contextId) => {
      removePendingSentContext(contextId);
      clearSendPendingState(contextId);
    });
    await Promise.all(messages.value.filter((msg) => pendingContexts.includes(msg.contextId)).map((msg) => idbUpsertMessage(sid, msg)));
    syncSessionFailedState(sid, messages.value);
  };

  const getRestorableMessageText = (msg) => String(msg?.content || msg?.originalContent || msg?.translatedContent || '').trim();

  const removePluginUnavailableSentMessages = async (sessionId) => {
    const sid = normalizeSessionId(sessionId);
    if (!sid) return '';

    let restoredText = '';
    const removedContexts = [];
    const pendingMessages = messages.value.filter((msg) => msg?.sendPending && !msg.sendFailed && isSelf(msg));

    if (pendingMessages.length) {
      const pendingMsg = pendingMessages[pendingMessages.length - 1];
      restoredText = getRestorableMessageText(pendingMsg);
      pendingMessages.forEach((msg) => {
        if (msg?.contextId) removedContexts.push(msg.contextId);
      });
      messages.value = messages.value.filter((msg) => !(msg?.sendPending && !msg.sendFailed && isSelf(msg)));
    } else {
      const latestSelfIndex = [...messages.value]
        .map((msg, index) => ({ msg, index }))
        .reverse()
        .find(({ msg }) => isSelf(msg) && isTextMessage(msg) && !msg.sendFailed)?.index;

      if (latestSelfIndex != null && latestSelfIndex !== -1) {
        const latestSelfMsg = messages.value[latestSelfIndex];
        restoredText = getRestorableMessageText(latestSelfMsg);
        if (latestSelfMsg?.contextId) removedContexts.push(latestSelfMsg.contextId);
        messages.value.splice(latestSelfIndex, 1);
      }
    }

    removedContexts.forEach((contextId) => {
      removePendingSentContext(contextId);
      clearSendPendingState(contextId);
    });

    await idbReplaceSessionMessages(sid, messages.value);
    syncSessionFailedState(sid, messages.value);
    return restoredText;
  };

  const sendMsg = async (content, type = '0', options = {}) => {
    if (!content || !activeSession.value) return;

    if (type === '0' && getSendBlockChinese() && hasChinese(content)) {
      ElMessage.warning('禁止发送中文，请到翻译设置调整');
      return;
    }
    const uuid = generateUUID();
    const contextId = `${activeSession.value.id}-${uuid}`;
    const canSendByWs = ws.value && ws.value.readyState === WebSocket.OPEN;

    const temp = {
      tempId: Date.now(),
      content: options.originalContent || content,
      translatedContent: options.translatedContent || '',
      messageType: type,
      sendId: currentUserId.value,
      createTime: new Date().toLocaleString().replace(/\//g, '-'),
      contextId,
      fileName: options.fileName || '',
      sendFailed: !canSendByWs,
      sendPending: !!canSendByWs,
    };

    messages.value.push(temp);
    applyRenderedMessageLimit();
    idbUpsertMessage(activeSession.value.id, temp);
    syncSessionFailedState(activeSession.value.id, messages.value);
    updateSidebarLastMsg(content, type);
    messageText.value = '';
    resetPendingTranslation();
    nextTick(scrollToBottom);

    if (!canSendByWs) return;

    const payload = {
      content,
      messageType: String(type),
      privateSessionId: activeSession.value.id,
      contextId,
      ...(options.fileName ? { fileName: options.fileName } : {}),
    };

    try {
      pendingSentContextIds.push(contextId);
      await sendWsPayload(payload);
      startSendPendingTimer(contextId, activeSession.value.id);
    } catch (e) {
      console.error('send message failed', e);
      removePendingSentContext(contextId);
      clearSendPendingState(contextId);
      temp.sendFailed = true;
      temp.sendPending = false;
      await idbUpsertMessage(activeSession.value.id, temp);
      syncSessionFailedState(activeSession.value.id, messages.value);
    }
  };

  const handleRetryMessage = async (msg) => {
    if (!msg || !activeSession.value) return;

    const idx = messages.value.findIndex(m => m.contextId === msg.contextId || (m.tempId && m.tempId === msg.tempId));
    if (idx === -1) return;

    const retryMsg = {
      ...messages.value[idx],
      createTime: new Date().toLocaleString().replace(/\//g, '-'),
      showRetryPopover: false,
      sendFailed: false,
      sendPending: true,
    };
    messages.value.splice(idx, 1);
    messages.value.push(retryMsg);
    applyRenderedMessageLimit();
    await idbUpsertMessage(activeSession.value.id, retryMsg);
    syncSessionFailedState(activeSession.value.id, messages.value);
    nextTick(scrollToBottom);

    const payload = {
      content: retryMsg.content,
      messageType: String(retryMsg.messageType),
      privateSessionId: activeSession.value.id,
      contextId: retryMsg.contextId,
    };

    let sendFailed = false;
    if (ws.value && ws.value.readyState === WebSocket.OPEN) {
      try {
        await sendWsPayload(payload);
        if (!pendingSentContextIds.includes(retryMsg.contextId)) {
          pendingSentContextIds.push(retryMsg.contextId);
        }
        startSendPendingTimer(retryMsg.contextId, activeSession.value.id);
      } catch (e) {
        console.error('重试发送消息异常:', e);
        sendFailed = true;
      }
    } else {
      sendFailed = true;
    }

    if (sendFailed) {
      const failIdx = messages.value.findIndex(m => m.contextId === retryMsg.contextId || (retryMsg.tempId && m.tempId === retryMsg.tempId));
      const failedMsg = failIdx !== -1 ? messages.value[failIdx] : retryMsg;
      failedMsg.sendFailed = true;
      failedMsg.sendPending = false;
      await idbUpsertMessage(activeSession.value.id, failedMsg);
      syncSessionFailedState(activeSession.value.id, messages.value);
      ElMessage.error('重试发送失败，网络未连接');
    }
  };

  const sendFromPreview = () => {
    isEditingPreview.value = false;
    const translatedText = (previewTranslatedText.value || '').trim();
    const originalText = (messageText.value || '').trim();
    if (!translatedText) return;

    sendMsg(translatedText, '0', {
      originalContent: originalText || translatedText,
      translatedContent: translatedText,
    });
    previewTranslatedText.value = '';
  };

  const sendTextMessage = async () => {
    if (translatingInput.value || isSendingLocked) return;
    if (!messageText.value.trim()) return;
    if (wsStatus.value !== 'connected') {
      ElMessage.warning('当前网络连接异常，正在自动重连');
      return;
    }

    const fyType = normalizeFyType(translateSettingForm.fyType);
    const content = messageText.value.trim();
    const sessionKey = currentTranslateSessionKey.value;

    isSendingLocked = true;

    try {
      if (isTranslateSkippableText(content)) {
        sendMsg(content, '0');
        messageText.value = '';
        resetPendingTranslation();
        resetTranslatePanels();
        return;
      }

      if (fyType === Chat365FyType.NONE || fyType === Chat365FyType.NONE_CHECK_CN) {
        if (fyType === Chat365FyType.NONE_CHECK_CN && getSendBlockChinese() && hasChinese(content)) {
          ElMessage.warning('禁止发送中文，请到翻译设置调整');
          return;
        }
        sendMsg(content, '0');
        messageText.value = '';
        resetTranslatePanels();
        return;
      }

      if (fyType === Chat365FyType.NORMAL_PREVIEW || fyType === Chat365FyType.AI_PREVIEW) {
        clearPreviewTranslateTimer();
        const previewSource = normalPreviewSourceText.value.trim();
        if (
          normalPreviewVisible.value &&
          normalPreviewText.value.trim() &&
          previewSource &&
          content === previewSource
        ) {
          sendFromNormalPreviewPanel();
          return;
        }
        await refreshTranslatePanelsForInput();
        return;
      }

      if (fyType === Chat365FyType.AI_POLISH) {
        if (aiPolishVisible.value && aiPolishOptions.value.length) {
          sendFromAiPolishPanel(aiPolishSelectedIndex.value);
          return;
        }
        await refreshTranslatePanelsForInput();
        return;
      }

      if (!sessionKey) {
        ElMessage.warning('请先选择会话');
        return;
      }

      translatingInput.value = true;
      try {
        const originalText = content;
        let translatedText = '';
        if (fyType === Chat365FyType.AI_DIRECT || fyType === Chat365FyType.AI_PREVIEW) {
          translatedText = await invokeAiTranslateSimple({
            sessionKey,
            content: originalText,
            history: buildTalknowHistory(3),
          });
        } else {
          translatedText = await invokeNormalTranslate({
            sessionKey,
            content: originalText,
            fyType,
          });
        }
        if (!translatedText) return;
        if (!validateTranslatedBeforeSend(translatedText)) return;
        sendMsg(translatedText, '0', {
          originalContent: originalText,
          translatedContent: translatedText,
        });
        messageText.value = '';
        resetPendingTranslation();
        resetTranslatePanels();
      } catch (error) {
        ElMessage.warning(error?.message || '翻译失败');
      } finally {
        translatingInput.value = false;
      }
    } finally {
      setTimeout(() => {
        isSendingLocked = false;
      }, 200);
    }
  };

  return {
    clearSendPendingState,
    confirmCachedMessageFromServerMessage,
    confirmLocalMessageFromServerMessage,
    confirmPendingMessageFromServer,
    findServerMessageForPending,
    handleRetryMessage,
    markMessageSendFailedByContext,
    markPendingMessagesFailed,
    pendingSentContextIds,
    removePendingSentContext,
    removePluginUnavailableSentMessages,
    sendFromPreview,
    sendMsg,
    sendTextMessage,
  };
}
