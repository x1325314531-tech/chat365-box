export const getChatAudioKey = (msg) =>
  String(msg?.id || msg?.messageId || msg?.contextId || msg?.tempId || `${msg?.createTime || ''}:${msg?.content || ''}`);

export const formatAudioDuration = (value) => {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string' && /^\d{1,2}:\d{2}$/.test(value.trim())) return value.trim();
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue) || numberValue <= 0) return '';
  const totalSeconds = Math.max(1, Math.round(numberValue > 1000 ? numberValue / 1000 : numberValue));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) {
    return `${seconds}"`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
};

export const getRawAudioDuration = (msg) =>
  msg?.duration ??
  msg?.audioDuration ??
  msg?.voiceDuration ??
  msg?.mediaDuration ??
  msg?.fileDuration ??
  msg?.seconds ??
  msg?.audioSeconds ??
  '';
