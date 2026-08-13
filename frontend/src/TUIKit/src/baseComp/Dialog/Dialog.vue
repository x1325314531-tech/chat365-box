<script lang="ts" setup>
import { computed, useSlots, useAttrs, ref } from 'vue';
import type { CSSProperties, PropType } from 'vue';
import { X as IconX } from '@lucide/vue';
import { TUIButton, useUIKit } from '@tencentcloud/uikit-base-component-vue3';
import cs from 'classnames';
import {
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui';
import type { DialogContentRenderer } from './types';

defineOptions({
  // eslint-disable-next-line vue/no-reserved-component-names
  name: 'Dialog',
  inheritAttrs: false,
});

const props = defineProps({
  open: {
    type: Boolean,
    default: false,
  },
  title: {
    type: String,
    default: '',
  },
  description: {
    type: String,
    default: '',
  },
  content: {
    type: [String, Function] as PropType<string | DialogContentRenderer>,
    default: '',
  },
  confirmText: {
    type: String,
    default: undefined,
  },
  cancelText: {
    type: String,
    default: undefined,
  },
  confirmLoading: {
    type: Boolean,
    default: false,
  },
  confirmDisabled: {
    type: Boolean,
    default: false,
  },
  cancelDisabled: {
    type: Boolean,
    default: false,
  },
  showClose: {
    type: Boolean,
    default: true,
  },
  maskClosable: {
    type: Boolean,
    default: true,
  },
  escClosable: {
    type: Boolean,
    default: true,
  },
  appendTo: {
    type: [String, Object] as PropType<string | HTMLElement>,
    default: 'body',
  },
  width: {
    type: [String, Number],
    default: 420,
  },
  className: {
    type: String,
    default: '',
  },
  style: {
    type: Object as PropType<CSSProperties | undefined>,
    default: undefined,
  },
});

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void;
  (e: 'confirm'): void;
  (e: 'cancel'): void;
  (e: 'close'): void;
}>();

const { t } = useUIKit();
const slots = useSlots();
const attrs = useAttrs();
const closingByAction = ref(false);

const mergedConfirmText = computed(() => props.confirmText ?? t('Dialog.confirm'));
const mergedCancelText = computed(() => props.cancelText ?? t('Dialog.cancel'));
const contentText = computed(() => props.description || (typeof props.content === 'string' ? props.content : ''));
const contentRenderer = computed<DialogContentRenderer | null>(() => (
  typeof props.content === 'function' ? props.content : null
));
const shouldRenderHeader = computed(() => !!slots.header || !!props.title || props.showClose);
const shouldRenderFooter = computed(() => !!slots.footer || !!mergedCancelText.value || !!mergedConfirmText.value);
const portalTarget = computed(() => props.appendTo || 'body');
const contentStyle = computed(() => {
  const widthValue = typeof props.width === 'number' ? `${props.width}px` : props.width;

  return {
    width: widthValue,
    ...props.style,
  };
});
const contentClass = computed(() => cs('chat-dialog__content', props.className));

const emitControlledClose = (type: 'cancel' | 'close') => {
  closingByAction.value = true;

  if (type === 'cancel') {
    emit('cancel');
  } else {
    emit('close');
  }

  emit('update:open', false);
};

const handleOpenChange = (nextOpen: boolean) => {
  if (nextOpen) {
    emit('update:open', true);
    return;
  }

  if (closingByAction.value) {
    closingByAction.value = false;
    return;
  }

  emit('close');
  emit('update:open', false);
};

const handleConfirm = () => {
  emit('confirm');
};

const handleCancel = () => {
  emitControlledClose('cancel');
};

const handleClose = () => {
  emitControlledClose('close');
};

const handleEscapeKeyDown = (event: KeyboardEvent) => {
  if (!props.escClosable) {
    event.preventDefault();
  }
};

const handlePointerDownOutside = (event: { preventDefault: () => void; detail?: { originalEvent?: MouseEvent } }) => {
  const originalEvent = event.detail?.originalEvent;
  const target = originalEvent?.target as HTMLElement | undefined;

  if (originalEvent && target) {
    const clickedScrollbar = originalEvent.offsetX > target.clientWidth || originalEvent.offsetY > target.clientHeight;
    if (clickedScrollbar) {
      event.preventDefault();
      return;
    }
  }

  if (!props.maskClosable) {
    event.preventDefault();
  }
};
</script>

<template>
  <DialogRoot
    :open="open"
    :modal="true"
    :unmount-on-hide="false"
    @update:open="handleOpenChange"
  >
    <DialogPortal :to="portalTarget">
      <DialogOverlay class="chat-dialog__overlay">
        <DialogContent
          v-bind="attrs"
          :class="contentClass"
          :style="contentStyle"
          @escape-key-down="handleEscapeKeyDown"
          @pointer-down-outside="handlePointerDownOutside"
        >
          <div
            v-if="shouldRenderHeader"
            class="chat-dialog__header"
          >
            <slot name="header">
              <div class="chat-dialog__header-main">
                <DialogTitle
                  v-if="title"
                  class="chat-dialog__title"
                >
                  {{ title }}
                </DialogTitle>
              </div>
              <button
                v-if="showClose"
                type="button"
                class="chat-dialog__close"
                :aria-label="t('Dialog.close')"
                @click="handleClose"
              >
                <IconX
                  aria-hidden="true"
                  :size="20"
                  :stroke-width="1.5"
                />
              </button>
            </slot>
          </div>

          <div class="chat-dialog__body">
            <slot>
              <component
                :is="{ render: contentRenderer }"
                v-if="contentRenderer"
              />
              <DialogDescription
                v-else-if="contentText"
                class="chat-dialog__description"
              >
                {{ contentText }}
              </DialogDescription>
            </slot>
          </div>

          <div
            v-if="shouldRenderFooter"
            class="chat-dialog__footer"
          >
            <slot name="footer">
              <TUIButton
                v-if="mergedCancelText"
                type="default"
                :disabled="cancelDisabled"
                @click="handleCancel"
              >
                {{ mergedCancelText }}
              </TUIButton>
              <TUIButton
                v-if="mergedConfirmText"
                type="primary"
                :loading="confirmLoading"
                :disabled="confirmDisabled || confirmLoading"
                @click="handleConfirm"
              >
                {{ mergedConfirmText }}
              </TUIButton>
            </slot>
          </div>
        </DialogContent>
      </DialogOverlay>
    </DialogPortal>
  </DialogRoot>
</template>

<style lang="scss" scoped>
$animationDuration: 200ms;
$animationEase: cubic-bezier(0.16, 1, 0.3, 1);

.chat-dialog__overlay {
  position: fixed;
  inset: 0;
  z-index: 999;
  display: grid;
  place-items: center;
  overflow-y: auto;
  padding: 24px;
  background: rgba(0, 0, 0, 0.45);

  &[data-state="open"] {
    animation: chat-dialog-overlay-in $animationDuration $animationEase;
  }

  &[data-state="closed"] {
    pointer-events: none;
    animation: chat-dialog-overlay-out $animationDuration ease-in forwards;
  }
}

.chat-dialog__content {
  box-sizing: border-box;
  width: min(100%, 420px);
  max-width: calc(100vw - 32px);
  padding: 24px;
  border: none;
  border-radius: 16px;
  outline: none;
  background: var(--bg-color-operate, #fff);
  color: var(--text-color-primary, #111827);
  box-shadow:
    0 24px 48px rgba(15, 23, 42, 0.18),
    0 8px 16px rgba(15, 23, 42, 0.12);

  &[data-state="open"] {
    animation: chat-dialog-content-in $animationDuration $animationEase;
  }

  &[data-state="closed"] {
    pointer-events: none;
    animation: chat-dialog-content-out $animationDuration ease-in forwards;
  }
}

.chat-dialog__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.chat-dialog__header-main {
  flex: 1;
  min-width: 0;
}

.chat-dialog__title {
  margin: 0;
  color: var(--text-color-primary, #111827);
  font-size: 20px;
  font-weight: 600;
  line-height: 28px;
}

.chat-dialog__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--text-color-secondary, #6b7280);
  cursor: pointer;
  outline: none;
  transition:
    background-color 0.2s ease,
    color 0.2s ease;

  &:hover {
    background: rgba(15, 23, 42, 0.06);
    color: var(--text-color-primary, #111827);
  }
}

.chat-dialog__body {
  margin-top: 12px;
  font-size: 14px;
  line-height: 22px;
}

.chat-dialog__description {
  margin: 0;
  color: var(--text-color-secondary, #4b5563);
  font-size: 14px;
  line-height: 22px;
}

.chat-dialog__footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 24px;
}

@keyframes chat-dialog-overlay-in {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@keyframes chat-dialog-overlay-out {
  from {
    opacity: 1;
  }

  to {
    opacity: 0;
  }
}

@keyframes chat-dialog-content-in {
  from {
    opacity: 0;
    transform: translateY(8px) scale(0.96);
  }

  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@keyframes chat-dialog-content-out {
  from {
    opacity: 1;
    transform: translateY(0) scale(1);
  }

  to {
    opacity: 0;
    transform: translateY(8px) scale(0.96);
  }
}

@media (max-width: 640px) {
  .chat-dialog__overlay {
    padding: 16px;
  }

  .chat-dialog__content {
    width: 100%;
    max-width: 100%;
    padding: 20px;
    border-radius: 14px;
  }

  .chat-dialog__title {
    font-size: 18px;
    line-height: 26px;
  }

  .chat-dialog__footer {
    flex-direction: column-reverse;
  }
}
</style>
