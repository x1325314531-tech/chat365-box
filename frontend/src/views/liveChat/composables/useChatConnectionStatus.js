import { computed } from 'vue';

export function useChatConnectionStatus({
  activeSession,
  messageText,
  translatingInput,
  visitorServiceStatus,
  wsStatus,
}) {
  const isSystemReconnecting = computed(() => wsStatus.value !== 'connected');

  const serviceConnectionStatus = computed(() => {
    if (isSystemReconnecting.value) return 'reconnecting';
    if (visitorServiceStatus.value === 'disconnected' || activeSession.value?.online === false) return 'visitor-offline';
    return 'visitor-online';
  });

  const serviceConnectionText = computed(() => {
    if (serviceConnectionStatus.value === 'reconnecting') return '系统重连中';
    if (serviceConnectionStatus.value === 'visitor-offline') return '访客已离线';
    return '访客在线';
  });

  const serviceConnectionTooltip = computed(() => {
    if (serviceConnectionStatus.value === 'reconnecting') return '当前网络连接异常，正在自动重连';
    if (serviceConnectionStatus.value === 'visitor-offline') return '插件端已断开连接，等待重新上线后可继续发送';
    return '访客当前在线';
  });

  const sendButtonDisabled = computed(() => (
    translatingInput.value || !messageText.value.trim() || isSystemReconnecting.value
  ));

  const sendButtonTitle = computed(() => (
    isSystemReconnecting.value ? '当前网络连接异常，正在自动重连' : ''
  ));

  return {
    serviceConnectionStatus,
    serviceConnectionText,
    serviceConnectionTooltip,
    sendButtonDisabled,
    sendButtonTitle,
  };
}
