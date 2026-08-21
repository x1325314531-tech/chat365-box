const DEFAULT_USER_LABEL = '\u7528\u6237';

export const getDisplayName = (reader, senderNameMap = {}) => {
  const accountId = String(reader?.accountId ?? '').trim();
  const name = String(
    reader?.accountName ||
    (accountId ? senderNameMap?.[accountId] : '') ||
    ''
  ).trim();
  if (name) return name;
  return accountId ? `${DEFAULT_USER_LABEL}${accountId}` : '';
};

export const getDisplayAvatar = (reader, senderNameMap = {}) => {
  const name = getDisplayName(reader, senderNameMap);
  if (!name || name.startsWith(DEFAULT_USER_LABEL)) {
    const accountId = String(reader?.accountId || '').trim();
    return accountId ? accountId.slice(0, 1).toUpperCase() : 'U';
  }
  return name.length <= 2 ? name : name.substring(0, 1).toUpperCase();
};

export const getMessageStatusText = (msg, { isSelfMessage = false, isRead = false } = {}) => {
  if (msg?.sendFailed || msg?.sendPending) return '';
  if (!isSelfMessage) return '';
  return isRead ? '\u5df2\u8bfb' : '\u53d1\u9001';
};

export const formatFileSize = (size) => {
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
};

export const getFileName = (msg, fallback = 'download') => {
  const rawName = String(msg?.fileName || msg?.name || '').trim();
  if (rawName) return rawName;
  const content = String(msg?.content || '').trim();
  if (!content) return fallback;
  const baseName = content.split('?')[0].split('#')[0].split('/').filter(Boolean).pop();
  try {
    return baseName ? decodeURIComponent(baseName) : fallback;
  } catch (_) {
    return baseName || fallback;
  }
};

export const isImageMessage = (msg) => String(msg?.messageType) === '1';
export const isAudioMessage = (msg) => String(msg?.messageType) === '2';
export const isFileMessage = (msg) => String(msg?.messageType) === '6';
