import DialogComponent from './Dialog.vue';
import { dialog } from './dialog';

type DialogComponentType = typeof DialogComponent & {
  open: typeof dialog.open;
  close: typeof dialog.close;
};

const Dialog = DialogComponent as DialogComponentType;

Dialog.open = dialog.open;
Dialog.close = dialog.close;

export { Dialog, dialog };
export type * from './types';
export default Dialog;
