import { addI18n } from 'tuikit-atomicx-vue3';
import type { DefineComponent } from 'vue';
import { ConversationActions as ConversationActionsComponent } from './ConversationActions';
import { ConversationCreate as ConversationCreateComponent } from './ConversationCreate';
import { default as ConversationListH5Component } from './ConversationListH5.vue';
import { ConversationListContent as ConversationListContentComponent } from './ConversationListContent';
import { ConversationListHeader as ConversationListHeaderComponent } from './ConversationListHeader';
import { default as ConversationPlaceHolderComponent } from './ConversationPlaceHolder';
import { ConversationPreview as ConversationPreviewComponent, ConversationPreviewUI as ConversationPreviewUIComponent } from './ConversationPreview';
import { ConversationSearch as ConversationSearchComponent } from './ConversationSearch';
import { enResource, zhResource } from './i18n';

// i18n source files already wrap keys under `TUIConversation`, pass through directly
addI18n('en-US', { translation: enResource });
addI18n('zh-CN', { translation: zhResource });

// @ts-ignore
const ConversationListH5: DefineComponent = ConversationListH5Component;
// @ts-ignore
const ConversationActions: DefineComponent = ConversationActionsComponent;
// @ts-ignore
const ConversationCreate: DefineComponent = ConversationCreateComponent;
// @ts-ignore
const ConversationListHeader: DefineComponent = ConversationListHeaderComponent;
// @ts-ignore
const ConversationListContent: DefineComponent = ConversationListContentComponent;
// @ts-ignore
const ConversationPlaceHolder: DefineComponent = ConversationPlaceHolderComponent;
// @ts-ignore
const ConversationPreview: DefineComponent = ConversationPreviewComponent;
// @ts-ignore
const ConversationPreviewUI: DefineComponent = ConversationPreviewUIComponent;
// @ts-ignore
const ConversationSearch: DefineComponent = ConversationSearchComponent;

export {
  ConversationListH5,
  ConversationActions,
  ConversationCreate,
  ConversationListHeader,
  ConversationListContent,
  ConversationPreview,
  ConversationPreviewUI,
  ConversationPlaceHolder,
  ConversationSearch,
};
