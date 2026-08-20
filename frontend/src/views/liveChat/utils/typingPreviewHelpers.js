export const TYPING_CLEAR_REASONS = Object.freeze({
  RESTORE: 'restore',
  EMPTY_INPUTTING: 'emptyInputting',
  TIMEOUT: 'timeout',
  REAL_MESSAGE: 'realMessage',
});

export const getTypingActionSessionId = (msgData) => {
  const actionData = msgData && typeof msgData.data === 'object' ? msgData.data : {};
  return String(
    msgData?.messageSessionId ||
    msgData?.privateSessionId ||
    msgData?.sessionId ||
    actionData.messageSessionId ||
    actionData.privateSessionId ||
    actionData.sessionId ||
    ''
  ).trim();
};

export const getInputtingContent = (msgData) => {
  const actionData = msgData && msgData.data;
  if (typeof actionData === 'string') return actionData;
  if (actionData && typeof actionData === 'object') {
    return actionData.content || actionData.text || actionData.message || actionData.inputtingContent ||
      (typeof actionData.data === 'string' ? actionData.data : '');
  }
  return msgData?.content || msgData?.text || msgData?.message || msgData?.inputtingContent || '';
};

export const getActiveTypingSessionId = (activeSession) =>
  activeSession?.value ? String(activeSession.value.id || '').trim() : '';

export const shouldIgnoreInputtingMessage = (actionSessionId, activeSessionId) =>
  Boolean(actionSessionId && activeSessionId && actionSessionId !== activeSessionId);

export const shouldClearTypingPreview = (content) => !String(content || '').trim();

export const resolveTypingPreviewSessionId = (actionSessionId, activeSessionId) =>
  String(actionSessionId || activeSessionId || '').trim();

export const createTypingSessionSnapshotStore = ({ sessions, getSessionId }) => {
  const snapshotById = new Map();

  const restore = (sessionId = '') => {
    const sid = getSessionId(sessionId);
    if (!sid) return;
    const snapshot = snapshotById.get(sid);
    if (!snapshot) return;
    const target = sessions.value.find(s => String(s.id) === sid);
    if (target && String(target.lastContent || '') === String(snapshot.previewContent || '')) {
      target.lastContent = snapshot.lastContent;
      target.lastMessageType = snapshot.lastMessageType;
      target.lastTime = snapshot.lastTime;
    }
    snapshotById.delete(sid);
  };

  const applyPreview = (sessionId, content) => {
    const sid = getSessionId(sessionId);
    if (!sid) return;
    const target = sessions.value.find(s => String(s.id) === sid);
    if (!target) return;
    if (!snapshotById.has(sid)) {
      snapshotById.set(sid, {
        lastContent: target.lastContent,
        lastMessageType: target.lastMessageType,
        lastTime: target.lastTime,
        previewContent: content,
      });
    } else {
      snapshotById.get(sid).previewContent = content;
    }
    target.lastContent = content;
    target.lastMessageType = 0;
    target.lastTime = new Date().toISOString();
  };

  const discard = (sessionId = '') => {
    const sid = getSessionId(sessionId);
    if (!sid) return;
    snapshotById.delete(sid);
  };

  return {
    restore,
    applyPreview,
    discard,
  };
};
