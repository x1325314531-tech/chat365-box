<script lang="ts" setup>
import { computed, provide, ref } from 'vue';
import { IconBack, useUIKit } from '@tencentcloud/uikit-base-component-vue3';
import { ConversationType, useChatContext } from 'tuikit-atomicx-vue3/chat';
import { C2CChatSetting } from './C2CChatSetting';
import { GroupChatSetting } from './GroupChatSetting';

interface ChatSettingProps {
  channel?: string;
  onBack?: () => void;
}

const props = withDefaults(defineProps<ChatSettingProps>(), {
  channel: 'default',
  onBack: undefined,
});

provide('channel', props.channel);

const { activeConversation } = useChatContext(props.channel);
const { t } = useUIKit();
const isHeaderVisible = ref(true);

const chatType = computed(() => activeConversation.value?.type);
const headerTitle = computed(() =>
  chatType.value === ConversationType.Group
    ? t('ChatSetting.group_setting_title')
    : t('ChatSetting.chat_setting_title'),
);

const handleHeaderVisibleChange = (visible: boolean) => {
  isHeaderVisible.value = visible;
};
</script>

<template>
  <div
    v-if="Boolean(activeConversation)"
    class="chat-setting"
  >
    <div
      v-if="isHeaderVisible"
      class="chat-setting__header"
    >
      <button
        class="chat-setting__back"
        type="button"
        aria-label="Back"
        @click="props.onBack"
      >
        <IconBack :size="24" />
      </button>
      <span class="chat-setting__title">{{ headerTitle }}</span>
    </div>
    <!-- C2C Chat Setting -->
    <C2CChatSetting v-if="chatType === ConversationType.C2C" />
    <!-- Group Chat Setting -->
    <GroupChatSetting
      v-else-if="chatType === ConversationType.Group"
      :on-header-visible-change="handleHeaderVisibleChange"
    />
  </div>
  <div v-else>
    [null active conversation]
  </div>
</template>

<style lang="scss" scoped>
@use '../../styles/mixins' as mixins;

.chat-setting {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
  overflow-y: auto;
  overflow-x: hidden;
  background-color: var(--bg-color-operate);

  @include mixins.scrollbar-hidden();

  &__header {
    display: flex;
    flex: 0 0 64px;
    align-items: center;
    height: 64px;
    padding: 0 10px;
    box-sizing: border-box;
  }

  &__title {
    font-size: 16px;
    font-weight: bold;
    color: var(--text-color-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__back {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
    width: 32px;
    height: 32px;
    margin-right: 8px;
    padding: 0;
    color: var(--text-color-primary);
    cursor: pointer;
    background: transparent;
    border: none;
  }
}
</style>
