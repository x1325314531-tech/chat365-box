import { addI18n } from 'tuikit-atomicx-vue3';
import type { DefineComponent } from 'vue';
import { enResource, zhResource } from './i18n';
import SearchH5Component from './SearchH5.vue';

// i18n source files export grouped namespaces (e.g. Search, DateRangePicker), pass through directly
addI18n('en-US', { translation: enResource });
addI18n('zh-CN', { translation: zhResource });

// @ts-ignore
const SearchH5: DefineComponent = SearchH5Component;

export {
  SearchH5,
};
