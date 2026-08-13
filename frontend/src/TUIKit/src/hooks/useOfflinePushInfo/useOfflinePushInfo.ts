import { ref } from 'vue';
import type {
  OfflinePushInfoConfig,
  CallOfflinePushInfo,
} from './types';

// Module-level reactive config storage (singleton pattern)
const offlinePushConfig = ref<OfflinePushInfoConfig | null>(null);

/**
 * Composable for managing offline push info configuration and generation
 * Internal use only - users access via useMessageInputState
 */
export function useOfflinePushInfo() {
  /**
   * Set or clear offline push configuration
   * @param config - Config object with chatOfflinePushInfo and/or callOfflinePushInfo, null to disable
   */
  function setCallOfflinePushInfo(config: OfflinePushInfoConfig | null): void {
    offlinePushConfig.value = config;
  }

  /**
   * Get offlinePushInfo for CALL scene
   * @returns CallOfflinePushInfo or undefined if not configured
   */
  function createCallOfflinePushInfo(): CallOfflinePushInfo | undefined {
    const config = offlinePushConfig.value;
    return config?.callOfflinePushInfo;
  }

  return {
    setCallOfflinePushInfo,
    createCallOfflinePushInfo,
  };
}
