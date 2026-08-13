import { addI18n } from 'tuikit-atomicx-vue3';
import type { DefineComponent } from 'vue';
import { enResource, zhResource } from './i18n';
import SearchComponent from './Search.vue';
import {
  default as SearchAdvancedComponent,
  MessageAdvanced as MessageAdvancedComponent,
  UserAdvanced as UserAdvancedComponent,
} from './SearchAdvanced';
import { default as SearchBarComponent } from './SearchBar';
import {
  default as SearchResultsComponent,
  SearchResultItem as SearchResultItemComponent,
} from './SearchResults';

// i18n source files export grouped namespaces (e.g. Search, DateRangePicker), pass through directly
addI18n('en-US', { translation: enResource });
addI18n('zh-CN', { translation: zhResource });

// @ts-ignore
const Search: DefineComponent = SearchComponent;
// @ts-ignore
const SearchAdvanced: DefineComponent = SearchAdvancedComponent;
// @ts-ignore
const SearchResults: DefineComponent = SearchResultsComponent;
// @ts-ignore
const SearchBar: DefineComponent = SearchBarComponent;
// @ts-ignore
const UserAdvanced: DefineComponent = UserAdvancedComponent;
// @ts-ignore
const MessageAdvanced: DefineComponent = MessageAdvancedComponent;
// @ts-ignore
const SearchResultItem: DefineComponent = SearchResultItemComponent;

export {
  Search,
  SearchAdvanced,
  UserAdvanced,
  MessageAdvanced,
  SearchResults,
  SearchResultItem,
  SearchBar,
};
