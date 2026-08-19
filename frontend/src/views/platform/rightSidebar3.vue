<script setup>
import { ipc } from '@/utils/ipcRenderer';
import Notification from "@/utils/notification";
import { useI18n } from 'vue-i18n';
import { User } from '@element-plus/icons-vue';
import { onBeforeUnmount, onMounted, computed, ref, watch } from 'vue';
import {
  forceScriptGuideAutoReply,
  getTenantAccountId,
  loadScriptGuideConfig,
  normalizePlatform,
} from '@/utils/scriptGuideCom';
import { post } from '@/utils/request';
import tiktokIcon from '@/assets/svgs/tiktok.svg';
import messagerIcon from '@/assets/svgs/messenger.svg';
import InstagramIcon from '@/assets/svgs/instagram.svg';
import lineIcon from '@/assets/svgs/line.svg';
const { t } = useI18n();

const props = defineProps({
  /** 平台：`facebook` | `x` | `tiktok`，控制快捷入口图标与文案（必填，由父页面传入） */
  platform: {
    type: String,
    default: '',
  },
  aiVisible: {
    type: Boolean,
    default: false
  },
  personaVisible: {
    type: Boolean,
    default: false
  },
  /** 人设话术指引面板是否激活 */
  scriptGuideVisible: {
    type: Boolean,
    default: false
  },
  /** 会话 URL 解析出的线程 ChatId，随 webview-url-changed 更新 */
  sessionChatId: {
    type: String,
    default: ''
  },
  /** 独立翻译 sessionKey（如 `fb_${userId}_${chatId}`），随 Bootstrap 更新 */
  sessionKey: {
    type: String,
    default: ''
  },
  /** 人设 appUserId；未传时从 sessionKey 解析 */
  scriptGuideAppUserId: {
    type: String,
    default: ''
  },
  /** 当前 WebView 卡片 ID，用于强制触发人设自动回复 */
  cardId: {
    type: String,
    default: ''
  },
  /** 与平台页共享的去重 Set，避免与未读自动回复重复触发 */
  scriptGuidePendingKeys: {
    type: Object,
    default: null,
  }
});
const iSNotes = ref(true);
const normalizedPlatform = computed(() => String(props.platform || '').trim().toLowerCase());

const platformHintText = computed(() => {
  if (!normalizedPlatform.value) {
    return 'platform is required!';
  }
  return '';
});

const isFacebook = computed(() => normalizedPlatform.value === 'facebook');
const isX = computed(() => normalizedPlatform.value === 'x');
const isTiktok = computed(() => normalizedPlatform.value === 'tiktok');
const isMessenger = computed(() => normalizedPlatform.value === 'messenger');
const isInstagram = computed(() => normalizedPlatform.value === 'instagram');
const isLine = computed(() => normalizedPlatform.value === 'line');
const showNav = computed(() => isFacebook.value || isX.value || isTiktok.value || isInstagram.value);
const emits = defineEmits(['open-drawer', 'open-messenger-inbox', 'script-guide-tip', 'force-script-guide-reply', 'go-back', 'go-forward']);

const handleGoBack = () => {
  emits('go-back');
};

const handleGoForward = () => {
  emits('go-forward');
};

const aiConfig = ref(null);
const aiTranslateConfig = ref(null);

const readLocalJson = (key) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.error(`parse ${key} failed:`, error);
    return null;
  }
};

const initConfig = async () => {
  // try {
  //   const [latestAiConfig, latestAiTranslateConfig] = await Promise.all([
  //     ipc.invoke('get-ai-config'),
  //     ipc.invoke('get-ai-translate-config')
  //   ]);

  //   aiConfig.value = latestAiConfig || readLocalJson('aiConfig');
  //   aiTranslateConfig.value = latestAiTranslateConfig || readLocalJson('aiTranslateConfig');
  // } catch (error) {
  //   console.error('initConfig failed:', error);
  //   aiConfig.value = readLocalJson('aiConfig');
  //   aiTranslateConfig.value = readLocalJson('aiTranslateConfig');
  // }
};



const configLabel = computed(() => {
  const isTranslationEnabled = aiTranslateConfig.value?.whatsapp?.aiTranslationToggle === true;
  const isReplyEnabled = aiConfig.value?.whatsapp?.aiReplyToggle === true;
  console.log('init', isTranslationEnabled, isReplyEnabled);
  
  if (isTranslationEnabled && isReplyEnabled) {
    return t('quickItems.aiTranslationAndAiPolish');
  }
    if (isTranslationEnabled) {
    return t('quickItems.aiTranslation');
  }
  if (isReplyEnabled) {
    return t('quickItems.aiPolish');
  }

  return t('quickItems.aiTranslation'); // 默认显示
});

const MENU_SINGLE_CLICK_DELAY_MS = 300;
const menuSingleClickTimers = new Set();

/** 仅用于翻译/画像：单击生效，双击不响应且不计入单击 */
const createSingleClickOnlyHandler = (action, delayMs = MENU_SINGLE_CLICK_DELAY_MS) => {
  let clickCount = 0;
  let timer = null;
  const handler = (...args) => {
    clickCount += 1;
    if (clickCount !== 1) return;
    timer = window.setTimeout(async () => {
      menuSingleClickTimers.delete(timer);
      if (clickCount === 1) {
        await action(...args);
      }
      clickCount = 0;
      timer = null;
    }, delayMs);
    menuSingleClickTimers.add(timer);
  };
  handler.cancel = () => {
    clickCount = 0;
    if (timer) {
      window.clearTimeout(timer);
      menuSingleClickTimers.delete(timer);
      timer = null;
    }
  };
  return handler;
};

const cancelMenuDoubleClick = (event, handler) => {
  event.preventDefault();
  event.stopPropagation();
  handler?.cancel?.();
};

const handleAiClick = createSingleClickOnlyHandler(async () => {
  await initConfig();
  emits('open-drawer', 'ai');
});

const handlePersonaClick = createSingleClickOnlyHandler(() => {
  emits('open-drawer', 'persona');
});

const supportsScriptGuide = computed(() =>
  ['facebook', 'x', 'zalo'].includes(normalizedPlatform.value),
);

const scriptGuideAutoReplyEnabled = ref(false);
const pendingScriptGuideForceKeys = new Set();
let scriptGuideClickTimer = null;
let scriptGuideClickCount = 0;
let scriptGuideForceRunning = false;

const parseAppUserIdFromSessionKey = (sessionKey) => {
  const sk = String(sessionKey || '').trim();
  if (!sk) return '';
  const firstSep = sk.indexOf('_');
  if (firstSep < 0) return '';
  const rest = sk.slice(firstSep + 1);
  const secondSep = rest.indexOf('_');
  if (secondSep < 0) return '';
  return rest.slice(0, secondSep).trim();
};

const resolveScriptGuideAppUserId = () => {
  const fromProp = String(props.scriptGuideAppUserId || '').trim();
  if (fromProp) return fromProp;
  return parseAppUserIdFromSessionKey(props.sessionKey);
};

const resolveScriptGuidePendingKeys = () =>
  (props.scriptGuidePendingKeys instanceof Set ? props.scriptGuidePendingKeys : pendingScriptGuideForceKeys);

const handleScriptGuideClick = () => {
  scriptGuideClickCount += 1;
  if (scriptGuideClickCount === 1) {
    scriptGuideClickTimer = window.setTimeout(() => {
      if (scriptGuideClickCount === 1) {
        emits('open-drawer', 'script-guide');
      }
      scriptGuideClickCount = 0;
      scriptGuideClickTimer = null;
    }, 280);
  }
};

const handleScriptGuideDoubleClick = async (event) => {
  event.preventDefault();
  event.stopPropagation();
  if (scriptGuideClickTimer) {
    window.clearTimeout(scriptGuideClickTimer);
    scriptGuideClickTimer = null;
  }
  scriptGuideClickCount = 0;

  if (!scriptGuideAutoReplyEnabled.value) return;

  const targetCardId = String(props.cardId || '').trim();
  const sessionId = String(props.sessionChatId || '').trim();
  if (!targetCardId || !sessionId) {
    Notification.message({ message: '请先打开一个聊天会话', type: 'warning' });
    return;
  }
  if (scriptGuideForceRunning) return;

  if (normalizedPlatform.value === 'facebook') {
    emits('force-script-guide-reply');
    return;
  }

  scriptGuideForceRunning = true;
  try {
    await forceScriptGuideAutoReply(ipc, post, {
      platform: props.platform,
      cardId: targetCardId,
      conversationId: sessionId,
      appUserId: resolveScriptGuideAppUserId() || 'default_user',
      pendingKeys: resolveScriptGuidePendingKeys(),
      onGuideTip: (tip) => {
        emits('script-guide-tip', tip);
        // Notification.message({ message: tip, type: 'warning' });
      },
    });
  } catch (error) {
    console.error('[rightSidebar2] force script guide auto reply failed:', error);
    Notification.message({
      message: `强制触发失败: ${error?.message || String(error)}`,
      type: 'error',
    });
  } finally {
    scriptGuideForceRunning = false;
  }
};

const refreshScriptGuideStatus = async () => {
  if (!supportsScriptGuide.value) {
    scriptGuideAutoReplyEnabled.value = false;
    return;
  }
  const sessionId = String(props.sessionChatId || '').trim();
  if (!sessionId) {
    scriptGuideAutoReplyEnabled.value = false;
    return;
  }
  try {
    const res = await loadScriptGuideConfig(ipc, {
      platform: normalizePlatform(props.platform),
      tenantAccountId: getTenantAccountId(),
      appUserId: resolveScriptGuideAppUserId() || 'default_user',
      sessionId,
    });
    scriptGuideAutoReplyEnabled.value = res?.config?.autoReply === true;
  } catch (error) {
    console.warn('[rightSidebar2] refreshScriptGuideStatus failed:', error);
    scriptGuideAutoReplyEnabled.value = false;
  }
};

const scriptGuideLabel = computed(() =>
  (scriptGuideAutoReplyEnabled.value ? '已开人设' : '人设'),
);

const messengerRipplePlaying = ref(false);
let messengerRippleTimer = null;

const runMessengerRipple = () => {
  if (messengerRippleTimer) {
    clearTimeout(messengerRippleTimer);
    messengerRippleTimer = null;
  }
  messengerRipplePlaying.value = false;
  requestAnimationFrame(() => {
    messengerRipplePlaying.value = true;
    messengerRippleTimer = setTimeout(() => {
      messengerRipplePlaying.value = false;
      messengerRippleTimer = null;
    }, 900);
  });
};

const handleMessengerShortcutClick = () => {
  runMessengerRipple();
  emits('open-messenger-inbox');
};

onBeforeUnmount(() => {
  if (messengerRippleTimer) {
    clearTimeout(messengerRippleTimer);
    messengerRippleTimer = null;
  }
  if (scriptGuideClickTimer) {
    window.clearTimeout(scriptGuideClickTimer);
    scriptGuideClickTimer = null;
  }
  handleAiClick.cancel?.();
  handlePersonaClick.cancel?.();
  menuSingleClickTimers.forEach((timer) => window.clearTimeout(timer));
  menuSingleClickTimers.clear();
});

onMounted(async () => {
  if (platformHintText.value) {
    console.warn('[rightSidebar2]', platformHintText.value);
  }
  await initConfig();
  await refreshScriptGuideStatus();
});

watch(
  () => [props.sessionChatId, props.sessionKey, props.platform, props.scriptGuideAppUserId],
  async ([nextC, nextSk, nextPlatform, nextAppUserId], [prevC, prevSk, prevPlatform, prevAppUserId]) => {
    if (
      nextC === prevC
      && nextSk === prevSk
      && nextPlatform === prevPlatform
      && nextAppUserId === prevAppUserId
    ) return;
    await initConfig();
    await refreshScriptGuideStatus();
  },
);

watch(
  () => props.scriptGuideVisible,
  async (visible, prevVisible) => {
    if (prevVisible && !visible) {
      await refreshScriptGuideStatus();
    }
  },
);

defineExpose({
  initConfig,
  refreshScriptGuideStatus,
});
</script>

<template>
  <div class="right-sidebar">
    <div class="menu-container">
      <div
        v-if="isFacebook"
        class="menu-item messenger-item"
        :class="{ 'messenger-ripple-playing': messengerRipplePlaying }"
        role="button"
        tabindex="0"
        aria-label="打开 Messenger 列表"
        @click="handleMessengerShortcutClick"
        @keydown.enter.prevent="handleMessengerShortcutClick"
      >
        <div class="messenger-icon-outer">
          <span class="messenger-ripple-ring messenger-ripple-ring--d0" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d1" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d2" aria-hidden="true" />
          <div
            class="icon-wrapper messenger-icon-bg"
          >
            <svg
              class="messenger-logo-svg facebook-logo-svg"
              viewBox="5.5 2 13.5 20"
              width="22"
              height="22"
              aria-hidden="true"
            >
              <path
                fill="#ffffff"
                d="M13.397 20.997v-8.196h2.774l.421-3.228h-3.195V8.102c0-.926.259-1.56 1.612-1.56h1.683V3.502c-.291-.042-1.283-.125-2.444-.125-2.415 0-4.088 1.455-4.088 4.141v2.055H7.278v3.228h2.862v8.196h3.257z"
              />
            </svg>
          </div>
        </div>
        <span class="label">Messenger</span>
      </div>

      <div
        v-else-if="isX"
        class="menu-item messenger-item x-inbox-item"
        :class="{ 'messenger-ripple-playing': messengerRipplePlaying }"
        role="button"
        tabindex="0"
        aria-label="打开 X 私信"
        @click="handleMessengerShortcutClick"
        @keydown.enter.prevent="handleMessengerShortcutClick"
      >
        <div class="messenger-icon-outer">
          <span class="messenger-ripple-ring messenger-ripple-ring--d0" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d1" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d2" aria-hidden="true" />
          <div class="icon-wrapper messenger-icon-bg x-icon-bg">
            <svg class="messenger-logo-svg x-logo-svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                fill="#ffffff"
                d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"
              />
            </svg>
          </div>
        </div>
        <span class="label">Chat</span>
      </div>

      <div
        v-else-if="isTiktok"
        class="menu-item messenger-item tiktok-inbox-item"
        :class="{ 'messenger-ripple-playing': messengerRipplePlaying }"
        role="button"
        tabindex="0"
        aria-label="打开 TikTok 私信"
        @click="handleMessengerShortcutClick"
        @keydown.enter.prevent="handleMessengerShortcutClick"
      >
        <div class="messenger-icon-outer">
          <span class="messenger-ripple-ring messenger-ripple-ring--d0" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d1" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d2" aria-hidden="true" />
          <div class="icon-wrapper messenger-icon-bg tiktok-icon-bg">
            <img
              :src="tiktokIcon"
              class="tiktok-platform-img"
              width="22"
              height="22"
              alt=""
              draggable="false"
            />
          </div>
        </div>
        <span class="label">Messages</span>
      </div>
       <div
        v-else-if="isMessenger"
        class="menu-item messenger-item messenger-inbox-item"
        :class="{ 'messenger-ripple-playing': messengerRipplePlaying }"
        role="button"
        tabindex="0"
        aria-label="打开 Messenger 私信"
        @click="handleMessengerShortcutClick"
        @keydown.enter.prevent="handleMessengerShortcutClick"
      >
        <div class="messenger-icon-outer">
          <span class="messenger-ripple-ring messenger-ripple-ring--d0" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d1" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d2" aria-hidden="true" />
          <div class="icon-wrapper messenger-icon">
            <img
              :src="messagerIcon"
              class="messenger-platform-img"
              width="22"
              height="22"
              alt=""
              draggable="false"
            />
          </div>
        </div>
        <span class="label">Messages</span>
      </div>
          <div
        v-else-if="isInstagram"
        class="menu-item messenger-item messenger-inbox-item"
        :class="{ 'messenger-ripple-playing': messengerRipplePlaying }"
        role="button"
        tabindex="0"
        aria-label="打开 Instagram 私信"
        @click="handleMessengerShortcutClick"
        @keydown.enter.prevent="handleMessengerShortcutClick"
      >
        <div class="messenger-icon-outer">
          <span class="messenger-ripple-ring messenger-ripple-ring--d0" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d1" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d2" aria-hidden="true" />
          <div class="icon-wrapper messenger-icon">
            <img
              :src="InstagramIcon"
              class="messenger-platform-img"
              width="22"
              height="22"
              alt=""
              draggable="false"
            />
          </div>
        </div>
        <span class="label">Messages</span>
      </div>
         <div
        v-else-if="isLine"
        class="menu-item messenger-item messenger-inbox-item"
        :class="{ 'messenger-ripple-playing': messengerRipplePlaying }"
        role="button"
        tabindex="0"
        aria-label="打开 LINE 私信"
        @click="handleMessengerShortcutClick"
        @keydown.enter.prevent="handleMessengerShortcutClick"
      >
        <div class="messenger-icon-outer">
          <span class="messenger-ripple-ring messenger-ripple-ring--d0" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d1" aria-hidden="true" />
          <span class="messenger-ripple-ring messenger-ripple-ring--d2" aria-hidden="true" />
          <div class="icon-wrapper messenger-icon">
            <img
              :src="lineIcon"
              class="messenger-platform-img"
              width="22"
              height="22"
              alt=""
              draggable="false"
            />
          </div>
        </div>
        <span class="label">Messages </span>
      </div>

      <div
        v-if="showNav"
        class="nav-group"
        title="后退 / 前进"
      >
        <div class="nav-combo">
          <button type="button" class="nav-btn" @click.stop="handleGoBack">‹</button>
          <button type="button" class="nav-btn" @click.stop="handleGoForward">›</button>
        </div>
        <span class="combo-label">导航</span>
      </div>

      <!-- AI 润色按钮 -->
      <div
        class="menu-item ai-item"
        :class="{ active: props.aiVisible }"
        @click="handleAiClick"
        @dblclick="cancelMenuDoubleClick($event, handleAiClick)"
      >
        <div class="icon-wrapper ai-icon-bg">
          <div class="ai-logo">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2l2.4 7.2L22 12l-7.6 2.4L12 22l-2.4-7.2L2 12l7.6-2.4L12 2z"/>
            </svg>
          </div>
        </div>
        <span class="label">翻译</span>
      </div>

      <!-- 用户画像按钮 -->
      <div
        class="menu-item persona-item"
        :class="{ active: props.personaVisible }"
        @click="handlePersonaClick"
        @dblclick="cancelMenuDoubleClick($event, handlePersonaClick)"
      >
        <div class="icon-wrapper persona-icon-bg">
          <el-icon :size="18"><User /></el-icon>
        </div>
        <span class="label">画像</span>
      </div>
      <!-- 人设话术指引 -->
      <div
        v-if="props.platform === 'facebook' || props.platform === 'x'"
        class="menu-item script-guide-item"
        :class="{ active: props.scriptGuideVisible, 'script-guide-enabled': scriptGuideAutoReplyEnabled }"
        @click="handleScriptGuideClick"
        @dblclick="handleScriptGuideDoubleClick"
      >
        <div class="icon-wrapper script-guide-icon-bg">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <!-- 对话气泡 -->
            <path
              d="M4 4h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9l-4 3v-3H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"
              fill="white"
              opacity="0.92"
            />
            <!-- 气泡内文字线条 -->
            <line x1="5.5" y1="8.5" x2="13.5" y2="8.5" stroke="#f97316" stroke-width="1.4" stroke-linecap="round"/>
            <line x1="5.5" y1="11" x2="10.5" y2="11" stroke="#f97316" stroke-width="1.4" stroke-linecap="round"/>
            <!-- 灯泡（右下角） -->
            <circle cx="19" cy="18" r="3.2" fill="#fbbf24"/>
            <path d="M19 16.2v1.6M18 19.2h2" stroke="#f97316" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
        </div>
        
        <span class="label">{{ scriptGuideLabel }}</span>

      </div>
      <p v-if="platformHintText" class="platform-hint" role="alert">{{ platformHintText }}</p>
    </div>
  </div>
</template>


<style scoped>
.right-sidebar {
  width: 100%;
  height: 100%;
  background: #f8f9fa;
  border-left: 1px solid #eee;
  display: flex;
  flex-direction: column;
  padding: 16px 0;
  user-select: none;
}

.menu-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
}

.nav-group {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.nav-combo {
  width: 48px;
  height: 40px;
  display: flex;
  overflow: hidden;
  border-radius: 20px;
  border: 0;
  background: #f0f2f5;
  transition: all 0.2s ease;
}

.nav-group:hover .nav-combo {
  transform: translateY(-1px);
  box-shadow: 0 6px 15px rgba(91, 110, 245, 0.28);
}

.nav-combo .nav-btn {
  flex: 1;
  border: 0;
  background: transparent;
  color: #303133;
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
  transition: all 0.2s ease;
}

.nav-combo .nav-btn:first-child {
  border-right: 1px solid rgba(0, 0, 0, 0.06);
}

.nav-combo .nav-btn:hover {
  background: #5b6ef5;
  color: #fff;
}

.nav-combo .nav-btn:active {
  background: #4a5dd4;
  transform: scale(0.96);
}

.nav-group:hover .nav-combo .nav-btn:first-child {
  border-right-color: rgba(255, 255, 255, 0.2);
}

.nav-group:active .nav-combo {
  transform: translateY(0) scale(0.96);
  box-shadow: 0 3px 10px rgba(91, 110, 245, 0.22);
}

.combo-label {
  font-size: 12px;
  color: #606266;
  text-align: center;
}

.menu-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  cursor: pointer;
  transition: all 0.2s ease;
  width: 100%;
}

.icon-wrapper {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: #f0f2f5;
  display: flex;
  justify-content: center;
  align-items: center;
  color: #606266;
  margin-bottom: 4px;
  transition: all 0.2s ease;
}

.menu-item:hover .icon-wrapper {
  background: #e4e7ed;
  color: #303133;
}

.label {
  font-size: 12px;
  color: #606266;
  text-align: center;
}

.ai-icon-bg {
  background: #28c05d !important;
  color: white !important;
  box-shadow: 0 4px 10px rgba(40, 192, 93, 0.2);
}

.ai-item:hover .icon-wrapper {
  transform: translateY(-1px);
  box-shadow: 0 6px 15px rgba(40, 192, 93, 0.3);
}

.ai-item .label {
  color: #28c05d;
  font-weight: 500;
}

.persona-icon-bg {
  background: #409eff !important;
  color: white !important;
  box-shadow: 0 4px 10px rgba(64, 158, 255, 0.2);
}

.persona-item:hover .icon-wrapper {
  transform: translateY(-1px);
  box-shadow: 0 6px 15px rgba(64, 158, 255, 0.3);
}

.persona-item .label {
  color: #409eff;
  font-weight: 500;
}

.script-guide-icon-bg {
  background: linear-gradient(135deg, #f97316 0%, #fbbf24 100%) !important;
  color: white !important;
  box-shadow: 0 4px 10px rgba(249, 115, 22, 0.25);
}

.script-guide-item:hover .icon-wrapper {
  transform: translateY(-1px);
  box-shadow: 0 6px 15px rgba(249, 115, 22, 0.35);
}

.script-guide-item .label {
  color: #f97316;
  font-weight: 500;
}

.script-guide-item.active .icon-wrapper {
  outline: 2px solid #f97316 !important;
  outline-offset: 2px;
}

.ai-logo {
  display: flex;
  justify-content: center;
  align-items: center;
}

.menu-item.active .icon-wrapper {
  outline: 2px solid #28c05d;
  outline-offset: 2px;
}

.persona-item.active .icon-wrapper {
  outline: 2px solid #409eff;
  outline-offset: 2px;
}

.messenger-icon-outer {
  position: relative;
  width: 40px;
  height: 40px;
  margin-bottom: 4px;
  flex-shrink: 0;
}

.messenger-icon-outer .icon-wrapper {
  margin-bottom: 0;
  position: relative;
  z-index: 1;
}

.messenger-ripple-ring {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 40px;
  height: 40px;
  margin: -20px 0 0 -20px;
  box-sizing: border-box;
  border-radius: 50%;
  border: 2px solid rgba(24, 119, 242, 0.5);
  opacity: 0;
  transform: scale(1);
  pointer-events: none;
  z-index: 0;
}

.messenger-item.messenger-ripple-playing .messenger-ripple-ring--d0 {
  animation: messengerRippleExpand 0.72s ease-out forwards;
}

.messenger-item.messenger-ripple-playing .messenger-ripple-ring--d1 {
  animation: messengerRippleExpand 0.72s ease-out 0.1s forwards;
}

.messenger-item.messenger-ripple-playing .messenger-ripple-ring--d2 {
  animation: messengerRippleExpand 0.72s ease-out 0.2s forwards;
}

@keyframes messengerRippleExpand {
  0% {
    transform: scale(1);
    opacity: 0.62;
  }
  100% {
    transform: scale(2.2);
    opacity: 0;
  }
}

.messenger-icon-bg {
  background: #1877f2 !important;
  color: white !important;
  box-shadow: 0 4px 10px rgba(24, 119, 242, 0.2);
}

.messenger-item:hover .icon-wrapper {
  transform: translateY(-1px);
  box-shadow: 0 6px 15px rgba(24, 119, 242, 0.3);
}

.messenger-item .label {
  color: #1877f2;
  font-weight: 500;
}

.messenger-logo-svg {
  display: block;
  pointer-events: none;
}

.facebook-logo-svg {
  flex-shrink: 0;
}

.x-icon-bg {
  background: #000 !important;
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.25) !important;
}

.x-inbox-item:hover .icon-wrapper {
  box-shadow: 0 6px 15px rgba(0, 0, 0, 0.35) !important;
}

.x-inbox-item .label {
  color: #000;
}

.x-inbox-item .messenger-ripple-ring {
  border-color: rgba(0, 0, 0, 0.35);
}

.tiktok-icon-bg {
  background: #161823 !important;
  box-shadow: 0 4px 10px rgba(22, 24, 35, 0.28) !important;
  display: flex;
  align-items: center;
  justify-content: center;
}
 
.tiktok-platform-img{
  display: block;
  width: 22px;
  height: 22px;
  border-radius: 4px;
  object-fit: contain;
  pointer-events: none;
  flex-shrink: 0;
}

.tiktok-inbox-item:hover .icon-wrapper {
  transform: translateY(-1px);
  box-shadow: 0 6px 14px rgba(22, 24, 35, 0.38) !important;
}

.tiktok-inbox-item .label {
  color: #000;
  font-weight: 500;
}

.tiktok-inbox-item .messenger-ripple-ring {
  border-color: rgba(254, 44, 85, 0.4);
}

.platform-hint {
  margin: 8px 4px 0;
  padding: 4px;
  font-size: 10px;
  line-height: 1.3;
  color: #f56c6c;
  text-align: center;
  word-break: break-word;
}
.messenger-platform-img  { 
 display: block;
  width: 40px;
  height: 40px;
  border-radius: 4px;
  object-fit: contain;
  pointer-events: none;
  flex-shrink: 0;
}
</style>
