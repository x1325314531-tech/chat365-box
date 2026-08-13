import { createVNode, defineComponent, h, reactive, render } from 'vue';
import { i18next } from '@tencentcloud/uikit-base-component-vue3';
import DialogComponent from './Dialog.vue';
import type { DialogOpenOptions } from './types';

const CLOSE_ANIMATION_DURATION = 220;

interface DialogHostState {
  open: boolean;
  confirmLoading: boolean;
  options: DialogOpenOptions;
}

const defaultOptions = (): DialogOpenOptions => ({
  title: '',
  description: '',
  content: '',
  confirmText: i18next.t('Dialog.confirm'),
  cancelText: i18next.t('Dialog.cancel'),
  confirmLoading: false,
  confirmDisabled: false,
  cancelDisabled: false,
  showClose: true,
  maskClosable: true,
  escClosable: true,
  appendTo: 'body',
  width: 420,
  className: '',
  style: undefined,
});

const state = reactive<DialogHostState>({
  open: false,
  confirmLoading: false,
  options: defaultOptions(),
});

let container: HTMLDivElement | null = null;
let mounted = false;
let destroyTimer: ReturnType<typeof setTimeout> | null = null;

const clearDestroyTimer = () => {
  if (destroyTimer) {
    clearTimeout(destroyTimer);
    destroyTimer = null;
  }
};

const normalizeOptions = (options: DialogOpenOptions): DialogOpenOptions => ({
  ...defaultOptions(),
  ...options,
});

const removeContainer = () => {
  if (!container) {
    return;
  }

  render(null, container);

  if (container.parentNode) {
    container.parentNode.removeChild(container);
  }

  container = null;
  mounted = false;
};

const scheduleDestroy = () => {
  clearDestroyTimer();

  destroyTimer = setTimeout(() => {
    removeContainer();
  }, CLOSE_ANIMATION_DURATION);
};

const close = () => {
  if (!state.open && !mounted) {
    return;
  }

  state.open = false;
  state.confirmLoading = false;
  scheduleDestroy();
};

const handleConfirm = async () => {
  const { onConfirm } = state.options;

  if (!onConfirm) {
    close();
    return;
  }

  const result = onConfirm();

  if (!(result instanceof Promise)) {
    if (result !== false) {
      close();
    }
    return;
  }

  state.confirmLoading = true;

  try {
    const shouldClose = await result;
    if (shouldClose !== false) {
      close();
    }
  } finally {
    state.confirmLoading = false;
  }
};

const handleCancel = () => {
  state.options.onCancel?.();
};

const handleClose = () => {
  state.options.onClose?.();
};

const ensureMounted = () => {
  clearDestroyTimer();

  if (mounted && container) {
    return;
  }

  container = document.createElement('div');

  const Host = defineComponent({
    name: 'DialogCommandHost',
    setup() {
      return () => h(DialogComponent, {
        ...state.options,
        open: state.open,
        confirmLoading: state.confirmLoading || state.options.confirmLoading,
        'onUpdate:open': (value: boolean) => {
          state.open = value;
          if (!value) {
            state.confirmLoading = false;
            scheduleDestroy();
          }
        },
        onConfirm: handleConfirm,
        onCancel: handleCancel,
        onClose: handleClose,
      });
    },
  });

  render(createVNode(Host), container);
  document.body.appendChild(container);
  mounted = true;
};

const open = (options: DialogOpenOptions) => {
  ensureMounted();

  state.options = normalizeOptions(options);
  state.confirmLoading = false;
  state.open = true;
};

export const dialog = {
  open,
  close,
};
