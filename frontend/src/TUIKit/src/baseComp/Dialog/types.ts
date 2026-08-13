import type { CSSProperties, VNodeChild } from 'vue';

export type DialogContentRenderer = () => VNodeChild;

export interface DialogProps {
  open?: boolean;
  title?: string;
  description?: string;
  content?: string | DialogContentRenderer;
  confirmText?: string;
  cancelText?: string;
  confirmLoading?: boolean;
  confirmDisabled?: boolean;
  cancelDisabled?: boolean;
  showClose?: boolean;
  maskClosable?: boolean;
  escClosable?: boolean;
  appendTo?: string | HTMLElement;
  width?: string | number;
  className?: string;
  style?: CSSProperties;
}

export interface DialogOpenOptions extends Omit<DialogProps, 'open'> {
  onConfirm?: () => boolean | void | Promise<boolean | void>;
  onCancel?: () => void;
  onClose?: () => void;
}
