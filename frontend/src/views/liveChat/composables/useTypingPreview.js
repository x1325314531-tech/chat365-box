import { nextTick, reactive } from 'vue';
import {
  TYPING_CLEAR_REASONS,
  createTypingSessionSnapshotStore,
  getActiveTypingSessionId,
  getInputtingContent,
  getTypingActionSessionId,
  resolveTypingPreviewSessionId,
  shouldClearTypingPreview,
  shouldIgnoreInputtingMessage,
} from '../utils/typingPreviewHelpers';

export const useTypingPreview = ({
  sessions,
  activeSession,
  translateTypingContent,
  scrollToBottom,
}) => {
  const typingPreview = reactive({
    id: 'typing-preview',
    messageType: 0,
    messageStatus: 0,
    sessionId: '',
    content: '',
    translatedContent: '',
    visible: false,
    translating: false,
  });

  let typingHideTimer = null;
  let typingTranslateTimer = null;
  let typingTranslateVersion = 0;

  const getTypingSessionId = (sessionId = '') => String(sessionId || typingPreview.sessionId || '').trim();
  const typingSessionSnapshots = createTypingSessionSnapshotStore({
    sessions,
    getSessionId: getTypingSessionId,
  });

  const discardTypingSessionSnapshot = (sessionId = '') => typingSessionSnapshots.discard(sessionId);

  const clearTypingPreview = (sessionId = '', reason = TYPING_CLEAR_REASONS.RESTORE) => {
    const sid = getTypingSessionId(sessionId);
    const visibleSessionMatched = !sessionId || !typingPreview.sessionId || String(sessionId) === String(typingPreview.sessionId);

    if (reason === TYPING_CLEAR_REASONS.REAL_MESSAGE) {
      discardTypingSessionSnapshot(sid);
    } else {
      typingSessionSnapshots.restore(sid);
    }

    if (!visibleSessionMatched) return;
    if (typingHideTimer) clearTimeout(typingHideTimer);
    if (typingTranslateTimer) clearTimeout(typingTranslateTimer);
    typingTranslateVersion += 1;
    typingPreview.sessionId = '';
    typingPreview.content = '';
    typingPreview.translatedContent = '';
    typingPreview.visible = false;
    typingPreview.translating = false;
  };

  const handleInputtingMessage = (msgData) => {
    const activeSid = getActiveTypingSessionId(activeSession);
    if (!activeSid) return;

    const actionSid = getTypingActionSessionId(msgData);
    if (shouldIgnoreInputtingMessage(actionSid, activeSid)) return;

    const content = String(getInputtingContent(msgData) || '').trim();
    const previewSid = resolveTypingPreviewSessionId(actionSid, activeSid);
    if (shouldClearTypingPreview(content)) {
      clearTypingPreview(previewSid, TYPING_CLEAR_REASONS.EMPTY_INPUTTING);
      return;
    }

    typingPreview.sessionId = previewSid;
    typingPreview.id = `typing-preview-${previewSid || activeSid}`;
    typingPreview.messageType = 0;
    typingPreview.messageStatus = 0;
    typingPreview.content = content;
    typingPreview.translatedContent = '';
    typingPreview.visible = true;
    typingPreview.translating = false;
    typingSessionSnapshots.applyPreview(typingPreview.sessionId, content);

    if (typingHideTimer) clearTimeout(typingHideTimer);
    typingHideTimer = setTimeout(() => clearTypingPreview(typingPreview.sessionId, TYPING_CLEAR_REASONS.TIMEOUT), 5000);
    nextTick(scrollToBottom);

    if (typingTranslateTimer) clearTimeout(typingTranslateTimer);
    const version = ++typingTranslateVersion;
    typingTranslateTimer = setTimeout(async () => {
      typingPreview.translating = true;
      const translatedContent = await translateTypingContent(content, version);
      if (version !== typingTranslateVersion || typingPreview.content !== content) return;
      typingPreview.translatedContent = translatedContent;
      typingPreview.translating = false;
      nextTick(scrollToBottom);
    }, 300);
  };

  return {
    typingPreview,
    clearTypingPreview,
    discardTypingSessionSnapshot,
    handleInputtingMessage,
  };
};
