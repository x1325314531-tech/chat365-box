export const getMessageAction = (msgData) => {
  const actionData = msgData?.data && typeof msgData.data === 'object' ? msgData.data : {};
  return String(msgData?.action || actionData?.action || '').trim();
};

export const getIncomingMessageKey = (msg, sessionId = '') => {
  if (!msg) return '';
  const sid = sessionId || msg.messageSessionId || msg.privateSessionId || msg.sessionId || '';
  if (msg.id != null) return `${sid}:id:${msg.id}`;
  if (msg.contextId) return `${sid}:context:${msg.contextId}`;
  if (msg.messageId) return `${sid}:message:${msg.messageId}`;
  return `${sid}:fallback:${msg.sendId || ''}:${msg.messageType || 0}:${msg.createTime || ''}:${msg.content || ''}`;
};

const toSortTime = (time) => {
  if (!time) return 0;
  const parsed = Date.parse(time);
  return Number.isFinite(parsed) ? parsed : 0;
};

const normalizeMessageContent = (content) => String(content || '').trim();

export const isSameRenderedMessage = (incoming, rendered) => {
  if (!incoming || !rendered) return false;
  if (incoming.id != null && rendered.id === incoming.id) return true;
  if (incoming.messageId && (rendered.messageId === incoming.messageId || rendered.contextId === incoming.messageId)) return true;
  if (incoming.contextId && rendered.contextId === incoming.contextId) return true;
  const sameSendId = String(rendered.sendId || '') === String(incoming.sendId || '');
  const sameType = String(rendered.messageType ?? 0) === String(incoming.messageType ?? 0);
  const sameContent = normalizeMessageContent(rendered.content) === normalizeMessageContent(incoming.content);
  if (!sameSendId || !sameType || !sameContent) return false;
  const incomingTime = toSortTime(incoming.createTime) || 0;
  const renderedTime = toSortTime(rendered.createTime) || 0;
  return incomingTime && renderedTime && Math.abs(incomingTime - renderedTime) <= 60000;
};

export const normalizeGroupLatestMessage = (item = {}) => {
  const candidates = [
    item.lastContent,
    item.lastMessageContent,
    item.lastMsgContent,
    item.last_message_content,
    item.latestContent,
    item.latestMessage,
    item.latestMsg,
    item.lastMsg,
    item.lastMessage,
    item.last_message,
    item.lastChatMessage,
    item.newMessage,
    item.messageContent,
    item.preview,
    item.summary,
    item.content,
    item.message,
    item.msg,
  ];
  for (const candidate of candidates) {
    if (candidate == null) continue;
    if (typeof candidate === 'object') {
      const text = String(
        candidate.content ??
        candidate.text ??
        candidate.message ??
        candidate.body ??
        candidate.msg ??
        candidate.messageContent ??
        ''
      ).trim();
      if (text) return text;
      continue;
    }
    const text = String(candidate).trim();
    if (text.startsWith('{') && text.endsWith('}')) {
      try {
        const parsed = JSON.parse(text);
        const parsedText = normalizeGroupLatestMessage(parsed);
        if (parsedText) return parsedText;
      } catch (_) {}
    }
    if (text) return text;
  }
  return '';
};

export const getGroupLatestMessageType = (item = {}) => {
  const nested = item.lastMessage && typeof item.lastMessage === 'object' ? item.lastMessage : {};
  return item.lastMessageType ??
    item.messageType ??
    item.msgType ??
    item.last_msg_type ??
    item.latestMessageType ??
    nested.messageType ??
    nested.msgType;
};

export const formatGroupLatestMessage = (content, type) => {
  const messageType = String(type ?? '');
  if (messageType === '1') return '[图片]';
  if (messageType === '2') return '[语音]';
  if (messageType === '4') return '[视频]';
  if (messageType === '6') return '[文件]';
  return String(content || '').trim();
};
