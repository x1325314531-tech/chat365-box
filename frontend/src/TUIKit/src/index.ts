// version info
declare const __CHAT_ATOMICX_VERSION__: string;
declare const __CHAT_ATOMICX_NAME__: string;

if (typeof window !== 'undefined') {
  (window as any).__CHAT_ATOMICX_VUE3__ = { name: __CHAT_ATOMICX_NAME__, version: __CHAT_ATOMICX_VERSION__ };
  console.log(`[${__CHAT_ATOMICX_NAME__}] v${__CHAT_ATOMICX_VERSION__}`);
}

import './locales';
import './styles/common/normalize.scss';

export { Chat } from './components/Chat';
export { ChatHeader, useChatHeader } from './components/ChatHeader';
export { ChatHeaderH5 } from './components/ChatHeaderH5';
export { FloatingConference } from './components/FloatingConference';
export { ChatSetting } from './components/ChatSetting';
export { ChatSettingH5 } from './components/ChatSettingH5';
export {
  ConversationList,
  ConversationActions,
  ConversationListHeader,
  ConversationListContent,
  ConversationPreview,
  ConversationPreviewUI,
  ConversationSearch,
} from './components/ConversationList';
export {
  ConversationListH5,
} from './components/ConversationListH5';
export {
  Search,
  SearchAdvanced,
  MessageAdvanced,
  UserAdvanced,
  SearchResultItem,
  SearchBar,
  SearchResults,
} from './components/Search';
export {
  SearchH5,
} from './components/SearchH5';
export {
  ContactList,
  ContactListItem,
  ContactInfo,
} from './components/ContactList';
export {
  ContactListH5,
  ContactInfoH5,
} from './components/ContactListH5';
// Components below are served from local source; explicit export shadows the star export.
export { CustomMessage, Message, MessageList } from './components/MessageList';
export { MessageListH5 } from './components/MessageListH5';
export {
  MessageInput,
  MessageInputH5Legacy,
  EmojiPicker,
  AttachmentPicker,
  FilePicker,
  ImagePicker,
  VideoPicker,
  TextEditor,
  AudioCallPicker,
  VideoCallPicker,
  QuickConferencePicker,
} from './components/MessageInput';
export { MessageInputH5 } from './components/MessageInputH5';
export { useChatUIState } from './context/useChatUIState';
export * from 'tuikit-atomicx-vue3/chat';
export { UIKitProvider, useUIKit, i18next } from '@tencentcloud/uikit-base-component-vue3';
