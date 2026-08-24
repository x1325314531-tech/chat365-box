import { onMounted, onUnmounted, watch } from 'vue';
import { ipc } from '@/utils/ipcRenderer';

export function useLiveChatLifecycle({
  clearActiveConversation,
  clearContextMenu,
  clearReadSessionTimers,
  clearTypingPreview,
  closeWebSocket,
  handleNetworkOffline,
  handleNetworkOnline,
  handleSelectSession,
  initWebSocket,
  isMaximized,
  loadLanguageOptions,
  loadPlugins,
  loadSessions,
  onTranslateConfigUpdated,
  resolveSessionListParams,
  sessions,
  translationDrawerVisible,
  historyDrawerVisible,
  rightSidebarWidth,
  drawerWidth,
  historyDrawerWidth,
} = {}) {
  onMounted(async () => {
    try {
      const status = await ipc.invoke('controller.window.getWindowStatus');
      isMaximized.value = !!status?.isMaximized;
    } catch (e) {
      console.warn('failed to get initial window status:', e);
    }

    ipc.on('window-maximize-change', (event, data) => {
      isMaximized.value = !!data?.isMaximized;
    });

    const initialPlugin = await loadPlugins({ reset: true });
    if (initialPlugin) {
      const initialSessions = await loadSessions(resolveSessionListParams(initialPlugin));
      if (initialSessions && initialSessions.length > 0) {
        await handleSelectSession(initialSessions[0]);
      } else {
        clearActiveConversation();
      }
    } else {
      sessions.value = [];
      clearActiveConversation();
    }

    initWebSocket();
    loadLanguageOptions();
    window.addEventListener('click', clearContextMenu);
    window.addEventListener('offline', handleNetworkOffline);
    window.addEventListener('online', handleNetworkOnline);
    ipc.on('translate-config-updated', onTranslateConfigUpdated);
    ipc.on('config-updated', onTranslateConfigUpdated);
  });

  watch([translationDrawerVisible, historyDrawerVisible, isMaximized], ([translationVisible, historyVisible, maximized]) => {
    const activeDrawerWidth = historyVisible
      ? historyDrawerWidth
      : (translationVisible ? drawerWidth : 0);
    const reservedWidth = activeDrawerWidth
      ? activeDrawerWidth + rightSidebarWidth
      : rightSidebarWidth;

    ipc.invoke('controller.window.setRightOverlayWidth', {
      width: reservedWidth,
    }).catch((error) => {
      console.error('sync right overlay width failed:', error);
    });
  }, { immediate: true });

  onUnmounted(() => {
    ipc.invoke('controller.window.setRightOverlayWidth', { width: rightSidebarWidth }).catch(() => {});
    ipc.removeAllListeners('window-maximize-change');
    window.removeEventListener('click', clearContextMenu);
    window.removeEventListener('offline', handleNetworkOffline);
    window.removeEventListener('online', handleNetworkOnline);
    ipc.removeListener('translate-config-updated', onTranslateConfigUpdated);
    ipc.removeListener('config-updated', onTranslateConfigUpdated);
    clearTypingPreview();
    clearReadSessionTimers();
    closeWebSocket();
  });
}
