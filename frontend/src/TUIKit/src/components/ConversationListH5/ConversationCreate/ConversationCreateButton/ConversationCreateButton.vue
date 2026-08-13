<template>
  <template v-if="!enableSearch">
    <ul :class="[$style['conversation-create-list'], {[$style['conversation-create-list--detail']]: !enableSearch }]">
      <li
        v-for="(action, key) in createActions"
        :key="key"
        :class="[$style['conversation-create-item']]"
        @click="() => handleClick(action.key)"
      >
        <component :is="action.icon" />
        <span :class="[$style['conversation-create-text']]">{{ action.label }}</span>
      </li>
    </ul>
  </template>
  <template v-else>
    <TUIDropdown
      trigger="click"
      placement="bottom-start"
      :max-height="'auto'"
    >
      <SquarePlus
        :class="[$style['conversation-create-button']]"
        :size="size"
        :stroke-width="1.2"
      />
      <template #dropdown>
        <div :class="[$style['conversation-create-dropdown']]">
          <ul :class="[$style['conversation-create-list']]">
            <li
              v-for="(action, key) in createActions"
              :key="key"
              :class="[$style['conversation-create-item']]"
              @click="() => handleClick(action.key)"
            >
              <component :is="action.icon" />
              <span :class="[$style['conversation-create-text']]">{{ action.label }}</span>
            </li>
          </ul>
        </div>
      </template>
    </TUIDropdown>
  </template>
</template>

<script lang="ts" setup>
import { shallowRef } from 'vue';
import { SquarePlus } from '@lucide/vue';
import {
  TUIDropdown,
  IconIconC2c,
  IconStartGroup,
  useUIKit,
} from '@tencentcloud/uikit-base-component-vue3';
import { CreateConvTypes } from '../../../../types';
import { useConversation } from '../../hooks/useConversation';
import type { ConversationCreateButtonProps } from '../../../../types';

const { t } = useUIKit();
const { enableSearch } = useConversation();

withDefaults(defineProps<ConversationCreateButtonProps>(), {
  size: 26,
});

const emit = defineEmits<{
  click: [key: CreateConvTypes];
}>();

const createActions = shallowRef([
  {
    icon: IconIconC2c,
    key: CreateConvTypes.C2C,
    label: t('TUIConversation.Start C2C Chat'),
  },
  {
    icon: IconStartGroup,
    key: CreateConvTypes.GROUP,
    label: t('TUIConversation.Start Group Chat'),
  },
]);

const handleClick = (action: CreateConvTypes) => {
  emit('click', action);
};
</script>

<style lang="scss" module>
.conversation-create-button {
  display: flex;
  align-items: center;
  cursor: pointer;
  margin-right: 10px;
  color: var(--text-color-secondary);
}

.conversation-create-dropdown {
  display: flex;
  justify-content: center;
}

.conversation-create-list {
  margin: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.conversation-create-list--detail {
  padding: 10px 20px;
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
}

.conversation-create-item {
  padding: 8px 10px;
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  color: var(--text-color-primary);

  &:hover {
    background-color: var(--dropdown-color-active);
  }
}

.conversation-create-text {
  font-size: 14px;
  font-weight: 400;
  white-space: nowrap;
}
</style>
