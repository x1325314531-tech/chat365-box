import { addI18n } from 'tuikit-atomicx-vue3';
import type { DefineComponent } from 'vue';
import { ContactInfo as ContactInfoComponent } from './ContactInfo';
import ContactListH5Component from './ContactListH5.vue';
import { enResource, zhResource } from './i18n';

// i18n source files already wrap keys under `TUIContact`, pass through directly
addI18n('en-US', { translation: enResource });
addI18n('zh-CN', { translation: zhResource });

// @ts-ignore
const ContactInfoH5: DefineComponent = ContactInfoComponent;
// @ts-ignore
const ContactListH5: DefineComponent = ContactListH5Component;

export {
  ContactListH5,
  ContactInfoH5,
};
