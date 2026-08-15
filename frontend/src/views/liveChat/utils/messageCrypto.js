const AES_GCM_ALG = 'AES-GCM';
export const AES_GCM_IV_BYTES = 12;
export const WS_STATIC_AES_KEY_ID = 'chat365-static-v1';
export const WS_STATIC_AES_KEY_BASE64 = 'Q2hhdDM2NV9XU19BRVNfMjU2X0dDTV9LZXlfMDAwMSE=';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
let wsCryptoKeyPromise = null;
const AES_GCM_TAG_BYTES = 16;

export const getCryptoSubtle = () => window.crypto?.subtle || null;

export const bytesToBase64 = (bytes) => {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < arr.length; i += chunkSize) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunkSize));
  }
  return btoa(binary);
};

export const base64ToBytes = (value) => {
  const normalized = String(value || '').replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

export const randomBase64Key = () => {
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  return bytesToBase64(bytes);
};

export const importAesGcmKey = async (rawKeyBase64, usages = ['encrypt', 'decrypt']) => {
  const subtle = getCryptoSubtle();
  if (!subtle || !rawKeyBase64) return null;
  const raw = base64ToBytes(rawKeyBase64);
  if (![16, 24, 32].includes(raw.byteLength)) return null;
  return subtle.importKey('raw', raw, AES_GCM_ALG, false, usages);
};

export const getWsCryptoKey = async () => {
  if (wsCryptoKeyPromise) return wsCryptoKeyPromise;
  wsCryptoKeyPromise = importAesGcmKey(WS_STATIC_AES_KEY_BASE64).catch((error) => {
    console.warn('[messageCrypto] import websocket AES key failed:', error);
    return null;
  });
  return wsCryptoKeyPromise;
};

export const encryptJsonWithKey = async (key, data) => {
  const subtle = getCryptoSubtle();
  if (!subtle || !key) return null;
  const iv = new Uint8Array(AES_GCM_IV_BYTES);
  window.crypto.getRandomValues(iv);
  const plain = textEncoder.encode(JSON.stringify(data ?? {}));
  const encrypted = await subtle.encrypt({ name: AES_GCM_ALG, iv }, key, plain);
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
};

export const decryptJsonWithKey = async (key, encrypted) => {
  const subtle = getCryptoSubtle();
  if (!subtle || !key || !encrypted?.iv || !encrypted?.ciphertext) return null;
  const plain = await subtle.decrypt(
    { name: AES_GCM_ALG, iv: base64ToBytes(encrypted.iv) },
    key,
    base64ToBytes(encrypted.ciphertext),
  );
  return JSON.parse(textDecoder.decode(plain));
};

export const decryptWsContentWithKey = async (key, encrypted) => {
  const subtle = getCryptoSubtle();
  if (!subtle || !key || !encrypted?.iv || !encrypted?.ciphertext) return null;
  const plain = await subtle.decrypt(
    { name: AES_GCM_ALG, iv: base64ToBytes(encrypted.iv) },
    key,
    base64ToBytes(encrypted.ciphertext),
  );
  const text = textDecoder.decode(plain);
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch (error) {
    // Some endpoints encrypt raw message text instead of a JSON object.
  }
  return { content: text };
};

export const packWsEncryptedContent = ({ iv, ciphertext }) => {
  const ivBytes = base64ToBytes(iv);
  const ciphertextBytes = base64ToBytes(ciphertext);
  const packed = new Uint8Array(ivBytes.byteLength + ciphertextBytes.byteLength);
  packed.set(ivBytes, 0);
  packed.set(ciphertextBytes, ivBytes.byteLength);
  return bytesToBase64(packed);
};

export const unpackWsEncryptedContent = (content) => {
  try {
    const value = String(content || '').trim();
    if (!value || /\s/.test(value) || !/^[A-Za-z0-9+/=_-]+$/.test(value)) return null;
    const packed = base64ToBytes(content);
    if (packed.byteLength < AES_GCM_IV_BYTES + AES_GCM_TAG_BYTES) return null;
    const ivBytes = packed.slice(0, AES_GCM_IV_BYTES);
    const ciphertextBytes = packed.slice(AES_GCM_IV_BYTES);
    return {
      iv: bytesToBase64(ivBytes),
      ciphertext: bytesToBase64(ciphertextBytes),
    };
  } catch (error) {
    return null;
  }
};

export const decryptWsPackedContent = async (content, keyPromise = getWsCryptoKey()) => {
  const packedContent = unpackWsEncryptedContent(content);
  if (!packedContent) return null;
  const key = await keyPromise;
  if (!key) return null;
  return decryptWsContentWithKey(key, packedContent);
};

export const decryptWsPackedText = async (content, keyPromise = getWsCryptoKey()) => {
  try {
    const decrypted = await decryptWsPackedContent(content, keyPromise);
    if (!decrypted) return null;
    if (typeof decrypted === 'string') return decrypted;
    return decrypted.content || decrypted.text || decrypted.message || '';
  } catch (error) {
    console.warn('[messageCrypto] decrypt packed text failed:', error);
    return null;
  }
};

export const decryptEncryptedMessageFields = async (
  msg,
  fields = ['content', 'translatedContent', 'originalContent'],
  keyPromise = getWsCryptoKey(),
) => {
  if (!msg || typeof msg !== 'object') return msg;
  const next = { ...msg };
  await Promise.all(fields.map(async (field) => {
    const value = next[field];
    if (!unpackWsEncryptedContent(value)) return;
    try {
      const decrypted = await decryptWsPackedContent(value, keyPromise);
      if (typeof decrypted === 'string') {
        if (decrypted) next[field] = decrypted;
        return;
      }
      if (decrypted && typeof decrypted === 'object') {
        const decryptedText = decrypted[field] || decrypted.content || decrypted.text || decrypted.message || '';
        if (decryptedText) next[field] = decryptedText;
        Object.entries(decrypted).forEach(([key, fieldValue]) => {
          if (fieldValue != null && fieldValue !== '') next[key] = fieldValue;
        });
        return;
      }
      next.decryptFailed = true;
    } catch (error) {
      console.warn('[messageCrypto] decrypt message field failed:', error);
      next.decryptFailed = true;
    }
  }));
  return next;
};
