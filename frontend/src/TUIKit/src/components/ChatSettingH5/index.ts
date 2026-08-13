import ChatSettingComponent from './ChatSettingH5.vue';
import { addI18n } from 'tuikit-atomicx-vue3';
import { resources } from './i18n';

addI18n('zh-CN', { translation: { ChatSetting: resources['zh-CN'] } });
addI18n('en-US', { translation: { ChatSetting: resources['en-US'] } });

const ChatSettingH5 = ChatSettingComponent;

export { ChatSettingH5 };
