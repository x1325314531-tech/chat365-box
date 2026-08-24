import { ref } from 'vue';
import { getToken } from '@/utils/auth';
import {
  WS_STATIC_AES_KEY_ID,
  getWsCryptoKey,
  encryptJsonWithKey,
  decryptWsContentWithKey,
  packWsEncryptedContent,
  unpackWsEncryptedContent,
  decryptWsPackedContent,
  decryptEncryptedMessageFields,
  base64ToBytes,
} from '../utils/messageCrypto';

export function useWebSocketConnection({
  activePluginId,
  markPendingMessagesFailed,
  onMessage,
} = {}) {
  const ws = ref(null);
  const wsStatus = ref('disconnected');
  const heartbeatTimer = ref(null);
  const wsContentIvByContextId = new Map();
  const heartbeatIntervalMs = 10000;
  const heartbeatTimeoutMs = 20000;
  let reconnectTimer = null;
  let lastPongAt = 0;
  let isExpectedClose = false; // 标识是否为主动关闭，防止退出账号后 WS 死循环重连
  let wsEncryptState = {
    keyId: '',
    key: null,
    loading: null,
  };

  const getWsEncryptState = async ({ force = false } = {}) => {
    if (!force && wsEncryptState.key) return wsEncryptState;
    if (!force && wsEncryptState.loading) return wsEncryptState.loading;
    wsEncryptState.loading = (async () => {
      try {
        const key = await getWsCryptoKey();
        if (!key) throw new Error('invalid AES key');
        wsEncryptState = {
          keyId: WS_STATIC_AES_KEY_ID,
          key,
          loading: null,
        };
        return wsEncryptState;
      } catch (error) {
        console.warn('[imService] WebSocket static encryption key unavailable, fallback to plaintext:', error);
        wsEncryptState = { keyId: '', key: null, loading: null };
        return wsEncryptState;
      }
    })();
    return wsEncryptState.loading;
  };

  const resetWsEncryptState = () => {
    wsEncryptState = { keyId: '', key: null, loading: null };
    wsContentIvByContextId.clear();
  };

  const isEncryptedWsEnvelope = (payload) => Number(payload?.enc) === 1 && payload?.alg === 'AES-256-GCM';
  const getWsPayloadContextId = (payload) => String(payload?.contextId || payload?.messageId || '').trim();
  const decryptWsMessageFields = (msg) => decryptEncryptedMessageFields(msg);

  const isLikelyAesGcmCiphertext = (value) => {
    try {
      const text = String(value || '').trim();
      if (!text || /\s/.test(text) || !/^[A-Za-z0-9+/=_-]+$/.test(text)) return false;
      return base64ToBytes(text).byteLength >= 16;
    } catch (_) {
      return false;
    }
  };

  const encryptWsPayload = async (payload) => {
    if (!payload || payload.messageType === '-1') return payload;
    const state = await getWsEncryptState();
    if (!state?.key) return payload;
    const {
      content,
      originalContent,
      translatedContent,
      fileName,
      ...publicPayload
    } = payload;
    const encryptedData = {
      content,
      originalContent,
      translatedContent,
    };
    // 文件类消息将文件名一起纳入加密，确保接收方解密后可还原 msg.fileName
    if (fileName) encryptedData.fileName = fileName;
    const encrypted = await encryptJsonWithKey(state.key, encryptedData);
    if (!encrypted) return payload;
    const contextId = getWsPayloadContextId(payload);
    if (contextId) {
      wsContentIvByContextId.set(contextId, encrypted.iv);
    }
    return {
      ...publicPayload,
      content: packWsEncryptedContent(encrypted),
    };
  };

  const decryptWsPayload = async (payload) => {
    if (!payload || typeof payload !== 'object') return payload;
    let currentPayload = payload;
    if (payload.data && typeof payload.data === 'object') {
      const decryptedData = await decryptWsPayload(payload.data);
      if (decryptedData !== payload.data) {
        currentPayload = { ...payload, data: decryptedData };
      }
    }
    const isEnvelope = isEncryptedWsEnvelope(currentPayload);
    const contextId = getWsPayloadContextId(currentPayload);
    const packedContent = unpackWsEncryptedContent(currentPayload?.content);
    const localIv = contextId ? wsContentIvByContextId.get(contextId) : '';
    const canDecryptWithLocalIv = !!localIv && isLikelyAesGcmCiphertext(currentPayload?.ciphertext || currentPayload?.content);
    if (!isEnvelope && !packedContent && !canDecryptWithLocalIv) return currentPayload;
    const state = await getWsEncryptState();
    if (!state?.key) return currentPayload;
    try {
      const decrypted = packedContent
        ? await decryptWsPackedContent(currentPayload.content)
        : await decryptWsContentWithKey(state.key, {
          iv: currentPayload.iv || localIv,
          ciphertext: currentPayload.ciphertext || currentPayload.content,
        });
      const { enc, alg, keyId, iv, ciphertext, content, ...publicPayload } = currentPayload;
      return decryptWsMessageFields({ ...publicPayload, ...(decrypted || {}) });
    } catch (error) {
      console.warn('[imService] decrypt websocket payload failed:', error);
      return decryptWsMessageFields({ ...currentPayload, content: '' });
    }
  };

  const sendWsPayload = async (payload) => {
    const nextPayload = await encryptWsPayload(payload);
    ws.value.send(JSON.stringify(nextPayload));
  };

  const decryptMessageForRender = async (msg) => {
    if (!msg || typeof msg !== 'object') return msg;
    const contextId = getWsPayloadContextId(msg);
    const packedContent = unpackWsEncryptedContent(msg.content);
    const localIv = contextId ? wsContentIvByContextId.get(contextId) : '';
    const hasEncryptedField = ['content', 'translatedContent', 'originalContent']
      .some((field) => unpackWsEncryptedContent(msg[field]));
    if (!hasEncryptedField && !localIv && !isEncryptedWsEnvelope(msg)) return msg;
    const decrypted = await decryptWsPayload(msg);
    return decrypted || decryptWsMessageFields(msg);
  };

  const hasRenderableMessageText = (msg) =>
    String(msg?.content || msg?.translatedContent || msg?.originalContent || '').trim() !== '';

  const isPluginUnavailablePayload = (payload) => {
    if (!payload || typeof payload !== 'object') return false;
    const msg = String(payload.msg || payload.message || '').trim();
    if (Number(payload.code) !== 500) return false;
    const isMissingPluginConfig = msg === '不存在的插件配置' || (msg.includes('插件配置') && msg.includes('不存在'));
    if (isMissingPluginConfig) return true;
    const isUnavailableMsg = msg === '会话对应插件不可用' || msg.includes('插件不可用');
    if (!isUnavailableMsg) return false;
    if (payload.data == null || payload.data === '') return true;
    return String(activePluginId.value || '') === String(payload.data);
  };

  const getPluginUnavailablePayload = (payload) => {
    if (isPluginUnavailablePayload(payload)) return payload;
    if (payload?.data && typeof payload.data === 'object' && isPluginUnavailablePayload(payload.data)) {
      return payload.data;
    }
    return null;
  };

  const stopHeartbeat = () => {
    if (heartbeatTimer.value) clearInterval(heartbeatTimer.value);
    heartbeatTimer.value = null;
  };

  const markWebSocketDisconnected = () => {
    wsStatus.value = 'disconnected';
    stopHeartbeat();
    void markPendingMessagesFailed?.();
  };

  const clearReconnectTimer = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const isBrowserOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;

  const scheduleWebSocketReconnect = () => {
    if (isExpectedClose || !getToken() || reconnectTimer || !isBrowserOnline()) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      initWebSocket();
    }, 5000);
  };

  const closeStaleWebSocket = () => {
    if (!ws.value || ws.value.readyState === WebSocket.CLOSED) return;
    console.warn('WS heartbeat timeout, closing stale connection');
    markWebSocketDisconnected();
    try {
      ws.value.close();
    } catch (error) {
      console.warn('close stale websocket failed:', error);
    }
    scheduleWebSocketReconnect();
  };

  const sendHeartbeat = () => {
    if (ws.value?.readyState !== WebSocket.OPEN) {
      if (wsStatus.value === 'connected') {
        markWebSocketDisconnected();
      }
      return;
    }
    if (Date.now() - lastPongAt >= heartbeatTimeoutMs) {
      closeStaleWebSocket();
      return;
    }
    try {
      ws.value.send(JSON.stringify({ messageType: '-1', content: 'ping' }));
    } catch (error) {
      console.warn('send heartbeat failed:', error);
      closeStaleWebSocket();
    }
  };

  const startHeartbeat = () => {
    stopHeartbeat();
    lastPongAt = Date.now();
    sendHeartbeat();
    heartbeatTimer.value = setInterval(sendHeartbeat, heartbeatIntervalMs);
  };

  const markHeartbeatAlive = () => {
    lastPongAt = Date.now();
  };

  const isHeartbeatMessage = (data) => {
    if (data === 'pong') return true;
    if (!data || typeof data !== 'object') return false;
    return data.messageType == '-1' || data.data === 'pong' || data.content === 'pong';
  };

  const handleNetworkOffline = () => {
    clearReconnectTimer();
    markWebSocketDisconnected();
    if (ws.value && ws.value.readyState !== WebSocket.CLOSED) {
      try {
        ws.value.close();
      } catch (error) {
        console.warn('close websocket on offline failed:', error);
      }
    }
  };

  const handleNetworkOnline = () => {
    clearReconnectTimer();
    if (!getToken()) return;
    initWebSocket();
  };

  const initWebSocket = () => {
    const token = getToken();
    if (!token) return;
    if (ws.value && (ws.value.readyState === WebSocket.CONNECTING || ws.value.readyState === WebSocket.OPEN)) {
      return;
    }
    if (!isBrowserOnline()) {
      wsStatus.value = 'disconnected';
      return;
    }
    clearReconnectTimer();
    isExpectedClose = false;
    const url = `${import.meta.env.VITE_BASE_API.replace('http', 'ws')}/ws/boxIm/${token}`;
    const socket = new WebSocket(url);
    ws.value = socket;
    ws.value.onopen = () => {
      if (ws.value !== socket) return;
      clearReconnectTimer();
      wsStatus.value = 'connected';
      startHeartbeat();
      void getWsEncryptState({ force: true });
    };
    ws.value.onerror = () => {
      if (ws.value !== socket) return;
      markWebSocketDisconnected();
    };
    ws.value.onmessage = async (e) => {
      if (ws.value !== socket) return;
      let fullRes;
      try {
        fullRes = JSON.parse(e.data);
      } catch (error) {
        console.warn('parse websocket message failed:', error);
        return;
      }
      if (isHeartbeatMessage(fullRes) || isHeartbeatMessage(fullRes.data)) {
        markHeartbeatAlive();
        return;
      }
      const rawPayload = fullRes.data || fullRes;
      const payload = await decryptWsPayload(rawPayload);
      if (!payload) {
        markHeartbeatAlive();
        return;
      }
      const pluginUnavailablePayload = getPluginUnavailablePayload(payload);
      if (pluginUnavailablePayload) {
        markHeartbeatAlive();
        void onMessage?.(pluginUnavailablePayload);
        return;
      }
      markHeartbeatAlive();
      onMessage?.(payload);
    };
    ws.value.onclose = () => {
      if (ws.value !== socket) return;
      markWebSocketDisconnected();
      scheduleWebSocketReconnect();
    };
  };

  const closeWebSocket = () => {
    isExpectedClose = true;
    clearReconnectTimer();
    stopHeartbeat();
    resetWsEncryptState();
    if (ws.value) ws.value.close();
  };

  const removePendingContextIv = (contextId) => {
    wsContentIvByContextId.delete(String(contextId || ''));
  };

  return {
    closeWebSocket,
    decryptMessageForRender,
    handleNetworkOffline,
    handleNetworkOnline,
    hasRenderableMessageText,
    initWebSocket,
    isPluginUnavailablePayload,
    removePendingContextIv,
    sendWsPayload,
    ws,
    wsStatus,
  };
}
