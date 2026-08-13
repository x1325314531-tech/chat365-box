<template>
  <div
    :class="[$style.conversationActions, className]"
    :style="style"
    @click.stop
  >
    <TUIDropdown
      trigger="click"
      :teleported="true"
      placement="bottom-end"
      @visible-change="handleDropdownVisibleChange"
    >
      <div
        :class="$style['conversationActions__popup-icon']"
      >
        <IconEllipsis size="18px" />
      </div>
      <template #dropdown>
        <div :class="[$style['conversationActions__popup-list']]">
          <div
            v-for="(action, key) in enabledActions"
            :key="key"
            :class="[$style.conversationActions__item, {
              [$style['conversationActions__item--delete']]: key === 'delete'
            }]"
            @click="(e) => onClickMenuItem(e, key)"
          >
            {{ action.label }}
          </div>
        </div>
      </template>
    </TUIDropdown>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref, watch, inject, h } from 'vue';
import { IconEllipsis, useUIKit, TUIDropdown } from '@tencentcloud/uikit-base-component-vue3';
import { ConversationMarkType, ReceiveMessageOption, useChatContext } from 'tuikit-atomicx-vue3/chat';
import { Dialog } from '../../../baseComp/Dialog';
import type {
  ConversationActionItem,
  ConversationActionsProps,
} from '../../../types';
import type { ConversationInfo } from 'tuikit-atomicx-vue3/chat';

const props = withDefaults(defineProps<ConversationActionsProps>(), {
  enablePin: true,
  enableMute: true,
  enableDelete: true,
  enableMarkUnread: true,
});

const emit = defineEmits<{
  click: [e: Event, key?: string, conversation?: ConversationInfo];
  close: [];
  dropdownVisibleChange: [visible: boolean];
  markConversationUnread: [conversation: ConversationInfo, e?: Event];
  conversationPin: [conversation: ConversationInfo, e?: Event];
  conversationMute: [conversation: ConversationInfo, e?: Event];
  conversationDelete: [conversation: ConversationInfo, e?: Event];
}>();

const { t } = useUIKit();
const channel = inject('channel', 'default') as string;
const {
  activeConversation,
  clearConversationUnreadCount,
  deleteConversation,
  markConversation,
  pinConversation,
  setActiveConversation,
  setReceiveMessageOpt,
} = useChatContext(channel);

const markUnreadStatus = ref(true);
const conversationActions = ref<Record<string, ConversationActionItem>>({});
const enabledActions = computed(() => (Object.entries(conversationActions.value) as [string, ConversationActionItem][])
  .filter(([, action]) => action.enable !== false)
  .reduce((acc, [key, action]) => {
    acc[key] = action;
    return acc;
  }, {} as Record<string, ConversationActionItem>));

/**
 * Determine whether the conversation is muted (any non-receive option counts as muted).
 */
const isMuted = (conv: ConversationInfo) => conv.receiveOption !== ReceiveMessageOption.Receive;

const openMarkConversationErrorDialog = () => {
  Dialog.open({
    title: t('ConversationList.tip'),
    content: () => h('div', {
      style: {
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        alignItems: 'flex-start',
        textAlign: 'left',
        lineHeight: 1.6,
      },
    }, [
      h('div', t('ConversationList.mark_conversation_error_3122_content')),
      h('a', {
        href: 'https://cloud.tencent.com/document/product/269/81908#FUNCDetail',
        target: '_blank',
        rel: 'noreferrer',
        style: {
          color: 'var(--text-color-link, #0052d9)',
          textDecoration: 'none',
        },
      }, t('ConversationList.view_details')),
      h('a', {
        href: 'https://cloud.tencent.com/document/product/269/123343',
        target: '_blank',
        rel: 'noreferrer',
        style: {
          fontSize: '12px',
          color: 'var(--text-color-secondary, #6b7280)',
          textDecoration: 'none',
        },
      }, t('ConversationList.how_to_remove_conversation_mark_feature')),
    ]),
  });
};

/**
 * Replicate the legacy markConversationUnread logic at the component level.
 * - Has real unread + want to mark read  → clearConversationUnreadCount
 * - Otherwise                            → markConversation with Unread mark type
 */
const markConversationUnread = async (conversationID: string, isUnread: boolean) => {
  const conv = props.conversation;
  const isMarked = conv.conversationMarkList?.includes(ConversationMarkType.Unread);
  const hasUnreadCount = conv.unreadCount > 0;
  const isNotNeedMarkUnread = isUnread && (hasUnreadCount || isMarked);
  const isNotNeedMarkRead = !isUnread && !hasUnreadCount && !isMarked;

  if (isNotNeedMarkUnread || isNotNeedMarkRead) {
    return;
  }

  if (hasUnreadCount && !isUnread) {
    clearConversationUnreadCount(conversationID);
    markConversation([conversationID], ConversationMarkType.Unread, false)
      .catch((err) => {
        if (err.code === 3122) {
          openMarkConversationErrorDialog();
        }
      });
  } else {
    await markConversation([conversationID], ConversationMarkType.Unread, isUnread)
      .catch((err) => {
        if (err.code === 3122) {
          openMarkConversationErrorDialog();
        }
      });
  }
};

const generateConversationActions = (): Record<string, ConversationActionItem> => ({
  pin: {
    enable: !!props.enablePin,
    label: props.conversation.isPinned ? t('TUIConversation.Unpin') : t('TUIConversation.Pin'),
    onClick: (_conversation: ConversationInfo, e?: Event) => {
      pinConversation(_conversation.conversationID, !_conversation.isPinned);
      emit('conversationPin', _conversation, e);
    },
  },
  mute: {
    enable: !!props.enableMute,
    label: isMuted(props.conversation) ? t('TUIConversation.Unmute') : t('TUIConversation.Mute'),
    onClick: (_conversation: ConversationInfo, e?: Event) => {
      const targetOpt = isMuted(_conversation)
        ? ReceiveMessageOption.Receive
        : ReceiveMessageOption.NotNotify;
      setReceiveMessageOpt(_conversation.conversationID, targetOpt);
      emit('conversationMute', _conversation, e);
    },
  },
  markUnread: {
    enable: !!props.enableMarkUnread,
    label: markUnreadStatus.value ? t('TUIConversation.MarkRead') : t('TUIConversation.MarkUnRead'),
    onClick: (_conversation: ConversationInfo, e?: Event) => {
      markConversationUnread(_conversation.conversationID, !markUnreadStatus.value);
      emit('markConversationUnread', _conversation, e);
    },
  },
  delete: {
    enable: !!props.enableDelete,
    label: t('TUIConversation.Delete'),
    onClick: (_conversation: ConversationInfo, e?: Event) => {
      deleteConversation(_conversation.conversationID);
      if (activeConversation.value?.conversationID === _conversation.conversationID) {
        setActiveConversation(undefined);
      }
      emit('conversationDelete', _conversation, e);
    },
  },
});

watch(
  () => props.conversation,
  (newConversation: ConversationInfo) => {
    if (newConversation.unreadCount > 0) {
      markUnreadStatus.value = true;
    } else {
      const unreadStatus = newConversation?.conversationMarkList?.includes(ConversationMarkType.Unread);
      markUnreadStatus.value = !!unreadStatus;
    }
  },
  { immediate: true },
);

watch(
  [() => props.conversation, () => props.customConversationActions],
  ([_newConversation, newCustomActions]: [ConversationInfo, Record<string, ConversationActionItem> | undefined]) => {
    conversationActions.value = {
      ...generateConversationActions(),
      ...(newCustomActions || {}),
    };
  },
  { immediate: true, deep: true },
);

const onClickMenuItem = (e: Event, key: string) => {
  emit('click', e, key, props.conversation);

  const action = conversationActions.value[key];
  if (action) {
    action.onClick(props.conversation as ConversationInfo, e);
  }

  if (props.onClose) {
    props.onClose();
  }
};

const handleDropdownVisibleChange = (visible: boolean) => {
  emit('dropdownVisibleChange', visible);
};
</script>

<style lang="scss" module>
@use './ConversationActions.scss';
</style>
