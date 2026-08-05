import { ipc } from '@/utils/ipcRenderer';
import { debugWarn } from '@/utils/scriptGuideDebug';

const normalizeText = (value) => String(value || '').trim();

const toShortHash = (input = '') => {
  const str = String(input);
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16)}${(h1 >>> 0).toString(16)}`;
};

const dataUrlToFile = (dataUrl, fileName = `persona-history-${Date.now()}.png`) => {
  const [header = '', body = ''] = String(dataUrl || '').split(',');
  const mime = header.match(/^data:([^;]+);base64$/i)?.[1] || 'image/png';
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const ext = mime.split('/')[1] || 'png';
  const normalizedFileName = /\.[a-z0-9]+$/i.test(fileName) ? fileName : `${fileName}.${ext}`;
  return new File([bytes], normalizedFileName, { type: mime });
};

const extractUploadCdnUrl = (res) => {
  const data = res?.data ?? res;
  if (typeof data === 'string') return data.trim();
  if (!data || typeof data !== 'object') return '';
  return normalizeText(
    data.cdnUrl
    || data.cdn_url
    || data.url
    || data.fileUrl
    || data.file_url
    || data.path
    || data.src
  );
};

const toSnakeCase = (value) =>
  normalizeText(value)
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();

const getLocalAccountId = () => {
  try {
    const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
    return normalizeText(userInfo.accountId || userInfo.id || userInfo.userId);
  } catch (_) {
    return '';
  }
};

export const usePersonaHistoryImageUpload = ({
  platform,
  cacheTableName = 'persona_script_history_photo_cache',
  resolveAutoReplyConfig,
  getCurrentAppUserId,
  logPrefix = '[personaHistoryImageUpload]'
} = {}) => {
  const platformName = normalizeText(platform) || 'default';
  const platformKey = toSnakeCase(platformName) || 'default';
  const uploadPending = new Map();

  const buildCacheKey = ({ conversationId, messageId, imageSrc, imageSrcHash }) => {
    const srcHash = normalizeText(imageSrcHash) || toShortHash(imageSrc);
    return [
      platformName,
      normalizeText(conversationId) || 'default_conversation',
      normalizeText(messageId) || 'no_message_id',
      srcHash || 'no_image_src'
    ].join(':');
  };

  const uploadImageToBox = async (imageDataUrl, cacheKey) => {
    const formData = new FormData();
    formData.append('file', dataUrlToFile(imageDataUrl, `${platformKey}-persona-${toShortHash(cacheKey || Date.now())}.png`));
    const token = localStorage.getItem('box-token') || '';
    const baseUrl = normalizeText(import.meta.env.VITE_BASE_API) || '/box';
    const res = await fetch(`${baseUrl}/app/upload`, {
      method: 'POST',
      headers: token ? { 'box-token': token } : undefined,
      body: formData,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || json?.code !== 200) {
      throw new Error(json?.msg || json?.message || `upload failed: ${res.status}`);
    }
    const cdnUrl = extractUploadCdnUrl(json);
    if (!cdnUrl) throw new Error('upload missing cdnUrl');
    return cdnUrl;
  };

  const resolveImageCdnUrl = async (entry, conversationId) => {
    const imageSrc = normalizeText(entry?.imageSrc);
    const imageDataUrl = normalizeText(entry?.imageDataUrl);
    const cacheKey = buildCacheKey({
      conversationId,
      messageId: entry?.messageId,
      imageSrc,
      imageSrcHash: entry?.imageSrcHash
    });
    try {
      const cached = await ipc.invoke('db-get', {
        tableName: cacheTableName,
        conditions: { cache_key: cacheKey }
      });
      const cachedUrl = normalizeText(cached?.cdn_url);
      if (cachedUrl) return cachedUrl;
    } catch (error) {
      debugWarn(`${logPrefix} read persona image cache failed:`, error);
    }
    if (!imageDataUrl) return '';

    const pending = uploadPending.get(cacheKey);
    if (pending) return pending;

    const uploadTask = uploadImageToBox(imageDataUrl, cacheKey).finally(() => {
      uploadPending.delete(cacheKey);
    });
    uploadPending.set(cacheKey, uploadTask);
    const cdnUrl = await uploadTask;
    const now = Date.now();
    try {
      await ipc.invoke('db-put', {
        tableName: cacheTableName,
        data: {
          cache_key: cacheKey,
          platform: platformName,
          conversation_id: normalizeText(conversationId),
          message_id: normalizeText(entry?.messageId),
          image_src_hash: normalizeText(entry?.imageSrcHash) || toShortHash(imageSrc),
          image_src: imageSrc,
          cdn_url: cdnUrl,
          created_at: Number(entry?.created_at || now),
          updated_at: now,
        }
      });
    } catch (error) {
      debugWarn(`${logPrefix} write persona image cache failed:`, error);
    }
    return cdnUrl;
  };

  const shouldUploadImages = async (payload = {}, conversationId = '') => {
    const normalizedConversationId = normalizeText(conversationId);
    if (!normalizedConversationId || typeof resolveAutoReplyConfig !== 'function') return false;
    const accountCandidates = [
      payload?.userId,
      getCurrentAppUserId?.(),
      getLocalAccountId()
    ].map((item) => normalizeText(item)).filter(Boolean);
    try {
      const result = await resolveAutoReplyConfig(accountCandidates, normalizedConversationId);
      return result?.cache?.autoReply === true;
    } catch (error) {
      debugWarn(`${logPrefix} resolve persona auto reply config for image upload failed:`, error);
      return false;
    }
  };

  const normalizeHistory = async (rawHistory = [], conversationId = '', options = {}) => {
    if (!Array.isArray(rawHistory)) return [];
    const allowImageUpload = options.allowImageUpload === true;
    const history = [];
    for (const item of rawHistory) {
      const type = item?.type === 'assistant' ? 'assistant' : 'user';
      if (item?.mediaType === 'image') {
        if (!allowImageUpload) continue;
        try {
          const cdnUrl = await resolveImageCdnUrl(item, conversationId);
          if (cdnUrl) history.push({ type, content: `image::${cdnUrl}` });
        } catch (error) {
          debugWarn(`${logPrefix} upload persona history image failed:`, error);
        }
        continue;
      }
      const content = normalizeText(item?.content);
      if (content) history.push({ type, content });
    }
    return history;
  };

  return {
    cacheTableName,
    normalizeHistory,
    shouldUploadImages,
    resolveImageCdnUrl,
  };
};
