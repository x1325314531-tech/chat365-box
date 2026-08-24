import { getLatestSessionList, readSession } from '@/api/box/imService';
import { getToken } from '@/utils/auth';

export function useSessionList({
  activePluginId,
  adjustPluginUnreadCount,
  fromId,
  groupChatType,
  groupSessionKeyBySessionId,
  loading,
  normalizeLatestSession,
  sessions,
  syncActivePluginUnreadCount,
  enableUploadForNewSessions,
} = {}) {
  let sessionListLoadSeq = 0; // 防止刷新/切插件时旧的 latest 会话列表覆盖当前插件
  const readSessionTimers = new Map();
  const readSessionDebounceMs = 800;

  const moveSessionToFrontWithPatch = (sessionId, patch = {}, pluginId = activePluginId.value) => {
    const sessionIndex = sessions.value.findIndex(s => String(s.id) === String(sessionId));
    if (sessionIndex === -1) return false;
    const cleanPatch = Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined)
    );
    const oldUnread = Number(sessions.value[sessionIndex]?.user2Unread || 0);
    const target = {
      ...sessions.value[sessionIndex],
      ...cleanPatch,
    };
    const newUnread = Number(target?.user2Unread || 0);
    const nextSessions = sessions.value.slice();
    nextSessions.splice(sessionIndex, 1);
    sessions.value = [target, ...nextSessions];
    adjustPluginUnreadCount(pluginId, newUnread - oldUnread);
    return true;
  };

  const scheduleReadSession = (sessionId) => {
    const sid = String(sessionId || '');
    if (!sid) return;
    const oldTimer = readSessionTimers.get(sid);
    if (oldTimer) clearTimeout(oldTimer);
    readSessionTimers.set(sid, setTimeout(() => {
      readSessionTimers.delete(sid);
      readSession(sid).catch(() => {});
    }, readSessionDebounceMs));
  };

  const clearReadSessionTimers = () => {
    readSessionTimers.forEach((timer) => clearTimeout(timer));
    readSessionTimers.clear();
  };

  const clearReadSessionTimer = (sessionId) => {
    const sid = String(sessionId || '');
    const timer = readSessionTimers.get(sid);
    if (timer) clearTimeout(timer);
    readSessionTimers.delete(sid);
  };

  const loadSessions = async (params = {}) => {
    if (!getToken()) return; // 账号已退出，不发起请求
    const loadSeq = ++sessionListLoadSeq;
    loading.value = true;
    try {
      const res = await getLatestSessionList(params);
      if (loadSeq !== sessionListLoadSeq) return;
      const nextSessions = await Promise.all((res.data || []).map(normalizeLatestSession));
      if (loadSeq !== sessionListLoadSeq) return;
      // 群聊会话：记录 会话ID -> 群标识，用于将 WS 消息定位到具体群聊
      if (Number(params.fromType) === groupChatType && params.fromId != null) {
        const groupKey = String(params.fromId);
        nextSessions.forEach((session) => {
          if (session?.id != null) groupSessionKeyBySessionId.set(String(session.id), groupKey);
        });
      }
      const pluginKey = params.fromId || activePluginId.value || fromId.value || 'default';
      await enableUploadForNewSessions(pluginKey, nextSessions);
      if (loadSeq !== sessionListLoadSeq) return;
      sessions.value = nextSessions;
      syncActivePluginUnreadCount();
      return sessions.value;
    } finally {
      if (loadSeq === sessionListLoadSeq) {
        loading.value = false;
      }
    }
  };

  return {
    clearReadSessionTimer,
    clearReadSessionTimers,
    loadSessions,
    moveSessionToFrontWithPatch,
    scheduleReadSession,
  };
}
