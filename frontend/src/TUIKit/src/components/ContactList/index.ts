import { addI18n } from 'tuikit-atomicx-vue3';
import type { DefineComponent } from 'vue';
import { ContactInfo as ContactInfoComponent } from './ContactInfo';
import ContactListComponent from './ContactList.vue';
import { ContactListItem as ContactListItemComponent } from './ContactListItem';
import { enResource, zhResource } from './i18n';

// i18n source files already wrap keys under `TUIContact`, pass through directly
addI18n('en-US', { translation: enResource });
addI18n('zh-CN', { translation: zhResource });

// @ts-ignore
const ContactListItem: DefineComponent = ContactListItemComponent;
// @ts-ignore
const ContactInfo: DefineComponent = ContactInfoComponent;
// @ts-ignore
const ContactList: DefineComponent = ContactListComponent;

export {
  ContactList,
  ContactListItem,
  ContactInfo,
};
