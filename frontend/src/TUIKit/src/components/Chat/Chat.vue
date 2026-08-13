<script setup lang="ts">
import { computed, provide, watch } from 'vue';
import type { Component } from 'vue';
import { useChatContext } from 'tuikit-atomicx-vue3/chat';
import { isH5 } from '../../utils/env';
import { FloatingConference } from '../FloatingConference';
import { FloatingConferenceH5 } from '../FloatingConferenceH5';

defineOptions({
  name: 'Chat',
  inheritAttrs: false,
});

interface ChatProps {
  channel?: string;
  conversationID?: string;
  PlaceholderEmpty?: Component | null;
}

const props = withDefaults(defineProps<ChatProps>(), {
  channel: 'default',
  conversationID: undefined,
  PlaceholderEmpty: null,
});

provide('channel', props.channel);

const { activeConversation, setActiveConversation } = useChatContext(props.channel);

watch(() => props.conversationID, (newConversationID) => {
  if (newConversationID) {
    setActiveConversation(newConversationID);
  }
}, {
  immediate: true,
});

const shouldShowPlaceholderEmpty = computed(() => !activeConversation.value?.conversationID);
</script>

<template>
  <div
    v-bind="$attrs"
    class="chat"
  >
    <Teleport to="body">
      <FloatingConferenceH5 v-if="isH5" />
      <FloatingConference v-else />
    </Teleport>

    <slot v-if="Boolean(activeConversation)" />
    <component
      :is="PlaceholderEmpty"
      v-else-if="shouldShowPlaceholderEmpty && PlaceholderEmpty"
    />
  </div>
</template>

<style lang="scss" scoped>
.chat {
  width: 100%;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
</style>
