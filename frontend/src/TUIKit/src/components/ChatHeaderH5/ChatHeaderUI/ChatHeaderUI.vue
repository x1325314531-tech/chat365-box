<script setup lang="ts">
import { computed, useCssModule } from 'vue';
import { IconBack } from '@tencentcloud/uikit-base-component-vue3';
import cs from 'classnames';
import { View, Avatar, AudioCallPicker, VideoCallPicker, DEFAULT_GROUP_AVATAR_COMMON } from 'tuikit-atomicx-vue3/chat';

defineOptions({
  name: 'ChatHeaderUI',
});

interface ChatHeaderUIProps {
  /** Custom title, if not provided, will use conversation info */
  title: string;
  /** Whether it's a group conversation */
  isGroup: boolean;
  /** Custom avatar image URL */
  avatar?: string;
  /** Whether the peer is typing */
  isPeerTyping?: boolean;
  /** Whether the C2C peer is a friend */
  isC2CFriend?: boolean;
  /** Whether the C2C friend is online */
  isOnline?: boolean;
  /** Whether to show user status */
  enableUserStatus?: boolean;
  /** Whether it's a system conversation */
  isSystem?: boolean;
  /** Whether to show call features */
  enableCall?: boolean;
  /** Default mobile back button callback */
  onBack?: () => void;
}

const props = withDefaults(defineProps<ChatHeaderUIProps>(), {
  avatar: undefined,
  isPeerTyping: false,
  isC2CFriend: false,
  isOnline: false,
  enableUserStatus: false,
  isSystem: false,
  enableCall: false,
  onBack: undefined,
});
const classes = useCssModule();
const avatarSrc = computed(() => (props.isGroup ? props.avatar || DEFAULT_GROUP_AVATAR_COMMON : props.avatar || ''));

const handleBack = () => {
  props.onBack?.();
};
</script>

<template>
  <!-- System conversation -->
  <View
    v-if="isSystem"
    :class="cs(classes['chat-header'])"
  >
    <View :class="classes['chat-header__container']">
      System Notice
    </View>
  </View>

  <!-- Normal conversation -->
  <View
    v-else
    :class="cs(classes['chat-header'])"
  >
    <View
      :class="classes['chat-header__container']"
      dir="row"
    >
      <View
        :class="classes['chat-header__left']"
        dir="row"
      >
        <slot name="ChatHeaderLeft">
          <button
            type="button"
            :class="classes['chat-header__back']"
            aria-label="Back"
            @click="handleBack"
          >
            <IconBack size="24" />
          </button>
        </slot>
        <Avatar
          :src="avatarSrc"
          :alt="title"
          :class="classes['chat-header__avatar']"
          :isShowOnlineStatus="enableUserStatus && isC2CFriend"
          :isOnline="isOnline"
        />
        <View :class="classes['chat-header__info']">
          <View :class="classes['chat-header__title']">
            {{ title }}
          </View>
        </View>
      </View>
      <AudioCallPicker v-if="enableCall" style="margin-right: 4px;" />
      <VideoCallPicker v-if="enableCall" />
      <View :class="classes['chat-header__right']">
        <slot name="ChatHeaderRight" />
      </View>
    </View>
  </View>
</template>

<style lang="scss" scoped module>
.chat-header {
  padding: 0 10px;
  height: 64px;
  display: flex;
  justify-content: center;
  background-color: var(--bg-color-operate);

  &__container {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }

  &__left {
    flex: 1 1 auto;
    display: flex;
    flex-direction: row;
    align-items: center;
  }

  &__avatar {
    margin-right: 12px;
  }

  &__back {
    width: 32px;
    height: 32px;
    margin-right: 8px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--text-color-primary);
    background: transparent;
    border: none;
  }

  &__info {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }

  &__title {
    display: block;
    margin: 0;
    font-size: 16px;
    font-weight: bold;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-color-primary);
  }

  &__typing-indicator {
    font-size: 12px;
    color: var(--text-color-secondary);
  }

  &__live {
    margin-top: 4px;
    font-size: 12px;
    color: var(--text-color-secondary);
  }
}
</style>
