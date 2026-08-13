<!-- eslint-disable import/extensions -->
<template>
  <div
    :class="[$style.Search, props.className]"
    :style="props.style"
    @click="stopClickPropagation"
  >
    <component
      :is="SearchBar"
      :value="searchValue"
      :on-change="handleInputChange"
      :on-key-down="handleKeyDown"
      :on-clear="handleClear"
      :auto-focus="autoFocus"
      :variant="variant"
    />
    <component
      :is="SearchAdvanced"
      :variant="variant"
      :search-type="selectedSearchType"
      :advanced-params="searchAdvancedParams"
      :on-advanced-params-change="handleAdvancedChange"
      @tab-change="handleTabChange"
    />
    <component
      :is="SearchResults"
      :results="results"
      :is-loading="isLoading"
      :error="error"
      :keyword="keyword"
      :type-labels="defaultTypeLabels"
      :search-type="selectedSearchType"
      :on-result-item-click="handleResultItemClick"
      :on-load-more="handleViewMore"
      :SearchResultsPresearch="SearchResultsPresearch"
      :SearchResultsLoading="SearchResultsLoading"
      :SearchResultsEmpty="SearchResultsEmpty"
      :SearchResultItem="SearchResultItem"
      :variant="variant"
    />
  </div>
</template>

<script lang="ts" setup>
import { ref, computed, watch, inject, nextTick, h } from 'vue';
import { useUIKit } from '@tencentcloud/uikit-base-component-vue3';
import { useChatContext, useSearchStore, useContactStore, useGroupStore, SearchType as CoreSearchType } from 'tuikit-atomicx-vue3/chat';
import { Dialog } from '../../baseComp/Dialog';
import { SearchType, VariantType, defaultTypeLabels } from '../../types/search';
import { debounce } from '../../utils/lodash';
import DefaultSearchAdvanced from './SearchAdvanced';
import DefaultSearchBar from './SearchBar';
import DefaultSearchResults from './SearchResults';
import type { SearchResultItemType, SearchProps } from '../../types/search';
import type { SearchOption, SearchStoreAPI } from 'tuikit-atomicx-vue3/chat';

const props = withDefaults(defineProps<SearchProps>(), {
  SearchBar: DefaultSearchBar,
  SearchResults: DefaultSearchResults,
  SearchAdvanced: DefaultSearchAdvanced,
  debounceTime: 300,
  variant: VariantType.MINI,
  autoFocus: false,
  enableLocalSearch: false,
  className: '',
  style: () => ({}),
  SearchResultsPresearch: undefined,
  SearchResultsLoading: undefined,
  SearchResultsEmpty: undefined,
  SearchResultItem: undefined,
});

const { t } = useUIKit();

// --- Store: prefer injected instance (shared by ConversationSearch), else create own ---
const injectedStore = inject<SearchStoreAPI | null>('searchStore', null);
const ownStore = injectedStore ? null : useSearchStore();
const store = (injectedStore ?? ownStore) as SearchStoreAPI;

// For EXACT mode: precise lookup by userID / groupID
const { getContactInfo } = useContactStore();
const { getGroupInfo, joinedGroupList, loadJoinedGroups } = useGroupStore();

// For EMBEDDED mode: read activeConversation from ChatContext.
const channel = inject('channel', 'default') as string;
const { activeConversation } = useChatContext(channel);

// Separate store instance for CHAT_MESSAGE sub-search (conversation-scoped message search).
// This keeps the main MESSAGE results intact while showing per-conversation messages on the right.
// Always created: in EMBEDDED mode it replaces the main store for conversation-scoped search;
// in STANDARD mode it is used by doChatMessageSearch when the user clicks a conversation.
const chatMessageStore = useSearchStore();

// --- Component-managed state ---
const searchValue = ref('');
const selectedSearchType = ref<SearchType | 'all'>('all');
const searchAdvancedParams = ref<Map<SearchType, any>>(new Map());
const error = ref<Error | null>(null);
const keyword = computed(() => searchValue.value);
const isLoadingMore = ref(false);
const isSearchingLocal = ref(false);
const isChatMessageSearching = ref(false);
// When true, CHAT_MESSAGE results are suppressed in the results computed.
// Set by setKeyword(skipSearch) to prevent stale CHAT_MESSAGE data from
// rendering during the MINI→STANDARD transition, until triggerMessageDetail
// completes and fresh data arrives.
const suppressChatMessage = ref(false);
const isLoading = computed(() => isSearchingLocal.value || isLoadingMore.value || isChatMessageSearching.value || isExactSearching.value);

// EXACT mode results (user + group precise lookup)
const exactUserResults = ref<any[]>([]);
const exactGroupResults = ref<any[]>([]);
const isExactSearching = ref(false);

// --- Core SearchType mapping ---
const coreSearchTypeMap: Record<string, CoreSearchType> = {
  [SearchType.USER]: CoreSearchType.User,
  [SearchType.GROUP]: CoreSearchType.Group,
  [SearchType.MESSAGE]: CoreSearchType.Message,
  [SearchType.CHAT_MESSAGE]: CoreSearchType.Message,
};

// --- Build SearchOption from variant + advancedParams ---
function buildSearchOption(): SearchOption {
  const option: SearchOption = {};

  if (props.variant === VariantType.EMBEDDED) {
    option.searchScope = [CoreSearchType.Message];
    // Prefer activeConversation from UIContext, then prop, then advancedParams
    const conversationID = activeConversation.value?.conversationID
      || props.conversationID
      || (searchAdvancedParams.value.get(SearchType.CHAT_MESSAGE) as any)?.conversationID;
    if (conversationID) {
      option.messageFilter = { conversationID };
    }
  } else if (props.variant === VariantType.EXACT) {
    return option;
  } else {
    // MINI / STANDARD
    const selected = selectedSearchType.value;
    if (selected === 'all') {
      option.searchScope = [CoreSearchType.User, CoreSearchType.Group, CoreSearchType.Message];
      if (props.enableLocalSearch) {
        // When enableLocalSearch is enabled, skip cloud group search;
        // groups will be searched locally from joinedGroupList instead.
        option.searchScope = option.searchScope.filter(scopeType => scopeType !== CoreSearchType.Group);
      }
    } else if (selected === SearchType.MESSAGE) {
      option.searchScope = [CoreSearchType.Message];
      const msgParams = searchAdvancedParams.value.get(SearchType.MESSAGE) as any;
      if (msgParams) {
        option.messageFilter = {
          senderUserIDList: msgParams.senderUserIDList,
          messageTypeList: msgParams.messageTypeList,
          searchTimePosition: msgParams.timePosition,
          searchTimePeriod: msgParams.timePeriod,
        };
      }
    } else if (selected === SearchType.USER) {
      option.searchScope = [CoreSearchType.User];
      const userParams = searchAdvancedParams.value.get(SearchType.USER) as any;
      if (userParams) {
        option.userFilter = {
          gender: userParams.gender,
          minBirthday: userParams.minBirthday,
          maxBirthday: userParams.maxBirthday,
        };
      }
    } else if (selected === SearchType.GROUP) {
      if (props.enableLocalSearch) {
        // When enableLocalSearch is enabled, skip cloud group search;
        // groups will be searched locally from joinedGroupList instead.
        option.searchScope = [];
      } else {
        option.searchScope = [CoreSearchType.Group];
      }
    }
  }
  return option;
}

// --- Ensure joinedGroupList is loaded before filtering group results ---
async function ensureJoinedGroupsLoaded() {
  if (!props.enableLocalSearch) {
    return;
  }
  if (joinedGroupList.value.length > 0) {
    return;
  }
  await loadJoinedGroups();
}

const openSearchUnableDialog = () => {
  Dialog.open({
    title: t('Search.tip'),
    content: () => h('div', {
      style: {
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        alignItems: 'flex-end',
      },
    }, [
      h('div', t('Search.cloud_search_unavailable_content')),
      h('a', {
        href: 'https://cloud.tencent.com/document/product/269/81908#FUNCDetail',
        target: '_blank',
        rel: 'noreferrer',
      }, t('Search.view_details')),
      h('a', {
        href: 'https://cloud.tencent.com/document/product/269/123340#b65a4c59-6a2e-4a2c-83fb-94332ed23e62',
        target: '_blank',
        rel: 'noreferrer',
        style: {
          fontSize: '12px',
          color: 'var(--text-color-secondary, #6b7280)',
        },
      }, t('Search.how_to_remove_cloud_search_feature')),
    ]),
  });
};

// --- Execute main search ---
async function doSearch(searchKeyword: string) {
  const trimmed = searchKeyword.trim();
  if (!trimmed) {
    return;
  }
  try {
    error.value = null;
    isSearchingLocal.value = true;
    await ensureJoinedGroupsLoaded();
    await store.search([trimmed], buildSearchOption());
  } catch (err: any) {
    // error.value = err as Error;
    if (err.code === 'SearchUnable') {
      openSearchUnableDialog();
    }
    props.onError?.(err as Error);
  } finally {
    isSearchingLocal.value = false;
  }
}

// --- Execute EXACT search (precise userID / groupID lookup) ---
async function doExactSearch(keyword: string) {
  const trimmed = keyword.trim();
  if (!trimmed) {
    return;
  }
  try {
    isExactSearching.value = true;
    error.value = null;
    exactUserResults.value = [];
    exactGroupResults.value = [];
    const [users, group] = await Promise.allSettled([
      getContactInfo([trimmed]),
      getGroupInfo(trimmed),
    ]);
    if (users.status === 'fulfilled' && users.value.length > 0) {
      exactUserResults.value = users.value.map((u: any) => ({ profile: u }));
    }
    if (group.status === 'fulfilled' && group.value?.groupID) {
      const g = group.value;
      exactGroupResults.value = [{
        groupInfo: {
          groupID: g.groupID,
          groupName: g.groupName,
          groupAvatarURL: g.avatarURL,
          groupType: g.groupType,
          memberCount: g.memberCount,
          introduction: g.notification,
        },
      }];
    }
  } catch (err) {
    error.value = err as Error;
  } finally {
    isExactSearching.value = false;
  }
}
async function doChatMessageSearch(conversationID: string) {
  if (!searchValue.value.trim() || !conversationID) {
    return;
  }
  try {
    isChatMessageSearching.value = true;
    const msgParams = searchAdvancedParams.value.get(SearchType.MESSAGE) as any;
    await chatMessageStore.search([searchValue.value.trim()], {
      searchScope: [CoreSearchType.Message],
      messageFilter: {
        conversationID,
        senderUserIDList: msgParams?.senderUserIDList,
        messageTypeList: msgParams?.messageTypeList,
        searchTimePosition: msgParams?.timePosition,
        searchTimePeriod: msgParams?.timePeriod,
      },
    });
  } catch (err) {
    console.error('[Search] chatMessageSearch error', err);
  } finally {
    isChatMessageSearching.value = false;
  }
}

// --- Convert flat store results to Map<SearchType, SearchResult> for SearchResults ---
const results = computed(() => {
  const map = new Map();

  // EXACT mode: use precise lookup results instead of cloud search
  if (props.variant === VariantType.EXACT) {
    if (exactUserResults.value.length > 0) {
      map.set(SearchType.USER, {
        resultList: exactUserResults.value,
        hasMore: false,
        totalCount: exactUserResults.value.length,
        cursor: '',
        params: {},
      });
    }
    if (exactGroupResults.value.length > 0) {
      map.set(SearchType.GROUP, {
        resultList: exactGroupResults.value,
        hasMore: false,
        totalCount: exactGroupResults.value.length,
        cursor: '',
        params: {},
      });
    }
    return map;
  }

  if (store.userList.value.length > 0 || store.userTotalCount.value > 0) {
    map.set(SearchType.USER, {
      resultList: store.userList.value.map(profile => ({ profile })),
      hasMore: store.hasMoreUsers.value,
      totalCount: store.userTotalCount.value,
      cursor: '',
      params: {},
    });
  }

  // GROUP results
  if (props.enableLocalSearch) {
    // When enableLocalSearch is enabled, search joined groups locally
    // by keyword instead of using cloud search results (which may be paginated
    // and miss joined groups on later pages).
    const kw = searchValue.value.trim().toLowerCase();
    if (kw) {
      const localGroups = joinedGroupList.value.filter(g =>
        (g.groupName?.toLowerCase().includes(kw) || g.groupID?.toLowerCase().includes(kw)),
      );
      if (localGroups.length > 0) {
        map.set(SearchType.GROUP, {
          resultList: localGroups.map(groupInfo => ({ groupInfo })),
          hasMore: false,
          totalCount: localGroups.length,
          cursor: '',
          params: {},
        });
      }
    }
  } else if (store.groupList.value.length > 0 || store.groupTotalCount.value > 0) {
    map.set(SearchType.GROUP, {
      resultList: store.groupList.value.map(groupInfo => ({ groupInfo })),
      hasMore: store.hasMoreGroups.value,
      totalCount: store.groupTotalCount.value,
      cursor: '',
      params: {},
    });
  }

  // MESSAGE results from main store (global message search, grouped by conversation)
  if (store.messageResults.value.length > 0 || store.messageResultTotalCount.value > 0) {
    map.set(SearchType.MESSAGE, {
      resultList: store.messageResults.value,
      hasMore: store.hasMoreMessageResults.value,
      totalCount: store.messageResultTotalCount.value,
      cursor: '',
      params: {},
    });
  }

  // CHAT_MESSAGE results from chatMessageStore (conversation-scoped sub-search)
  // Only expose when not suppressed (prevents UI flicker during
  // MINI→STANDARD transition where shared store still has old CHAT_MESSAGE data).
  if (
    !suppressChatMessage.value
    && (
      chatMessageStore.messageResults.value.length > 0
      || chatMessageStore.messageResultTotalCount.value > 0
    )
  ) {
    map.set(SearchType.CHAT_MESSAGE, {
      resultList: chatMessageStore.messageResults.value,
      hasMore: chatMessageStore.hasMoreMessageResults.value,
      totalCount: chatMessageStore.messageResultTotalCount.value,
      cursor: '',
      params: {},
    });
  }

  return map;
});

// --- Debounced search ---
const debouncedSearch = debounce(async (searchKeyword: string) => {
  if (props.variant === VariantType.EMBEDDED) {
    const conversationID = activeConversation.value?.conversationID || props.conversationID;
    if (conversationID) {
      await doChatMessageSearch(conversationID);
    }
  } else {
    await doSearch(searchKeyword);
  }
}, props.debounceTime);

// --- Event handlers ---
const handleInputChange = (e: Event) => {
  const target = e.target as HTMLInputElement;
  const { value } = target;
  searchValue.value = value;
  props.onKeywordChange?.(value);
  if (props.variant !== VariantType.EXACT) {
    debouncedSearch(value);
  }
};

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Enter') {
    debouncedSearch.cancel?.();
    if (props.variant === VariantType.EMBEDDED) {
      const conversationID = activeConversation.value?.conversationID || props.conversationID;
      if (conversationID) {
        doChatMessageSearch(conversationID);
      }
    } else if (props.variant === VariantType.EXACT) {
      doExactSearch(searchValue.value);
    } else {
      doSearch(searchValue.value);
    }
  }
};

const handleClear = () => {
  searchValue.value = '';
  debouncedSearch.cancel?.();
  error.value = null;
  searchAdvancedParams.value = new Map();
  selectedSearchType.value = 'all';
  exactUserResults.value = [];
  exactGroupResults.value = [];
  props.onKeywordChange?.('');
};

watch(() => activeConversation.value?.conversationID, (newID, oldID) => {
  if (props.variant === VariantType.EMBEDDED && newID !== oldID) {
    handleClear();
    props.onKeywordChange?.('');
  }
}, { immediate: true });

const handleAdvancedChange = (type: SearchType, params: any) => {
  const currentParams: any = searchAdvancedParams.value.get(type) || {};
  const newParams = new Map(searchAdvancedParams.value);
  newParams.set(type, { ...currentParams, ...params });
  searchAdvancedParams.value = newParams;

  if (searchValue.value) {
    doSearch(searchValue.value);
    // In STANDARD mode, when advanced filter changes and the right-hand
    // CHAT_MESSAGE panel is showing, re-trigger the conversation-scoped
    // search so the right panel updates too (not just the left list).
    if (props.variant === VariantType.STANDARD) {
      const activeConvID = chatMessageStore.messageResults.value[0]?.conversationID;
      if (activeConvID) {
        doChatMessageSearch(activeConvID);
      }
    }
  }
};

const handleResultItemClick = (item: SearchResultItemType, type: SearchType) => {
  if (props.onResultItemClick) {
    props.onResultItemClick(item, type);
  }
  if (type === SearchType.MESSAGE) {
    // User clicked a conversation in MESSAGE results → trigger CHAT_MESSAGE sub-search.
    // Only in STANDARD mode: MINI delegates to ConversationSearch which switches
    // to STANDARD and calls triggerMessageDetail, so we skip here to avoid an
    // extra search call (and potential rate-limit hit) on the MINI instance.
    if (props.variant === VariantType.STANDARD) {
      const conversationID = (item as any).conversationID ?? '';
      if (conversationID) {
        doChatMessageSearch(conversationID);
      }
    }
  }
  if (type === SearchType.CHAT_MESSAGE) {
    // "Enter chat" button or clicking a specific message in CHAT_MESSAGE results.
    // Navigation is handled by Message.vue for individual messages.
    // For the "Enter chat" button, item is a MessageSearchResultItem with conversationID.
    // The parent (ConversationSearch) will handle closing the search panel via its own onResultItemClick.
  }
};

const handleViewMore = (type: SearchType) => {
  if (props.variant === VariantType.STANDARD && type !== SearchType.CHAT_MESSAGE) {
    selectedSearchType.value = type;
  }
  // CHAT_MESSAGE load-more uses the chatMessageStore
  if (type === SearchType.CHAT_MESSAGE) {
    isLoadingMore.value = true;
    chatMessageStore.searchMore(CoreSearchType.Message).finally(() => {
      isLoadingMore.value = false;
    });
    return;
  }
  const coreType = coreSearchTypeMap[type];
  if (coreType) {
    isLoadingMore.value = true;
    store.searchMore(coreType).finally(() => {
      isLoadingMore.value = false;
    });
  }
};

// --- Expose setSelectedType for ConversationSearch ---
const setSelectedType = (type: SearchType | 'all', skipSearch = false) => {
  selectedSearchType.value = type;
  if (!skipSearch && searchValue.value) {
    doSearch(searchValue.value);
  }
};

const handleTabChange = (tab: SearchType | 'all') => {
  setSelectedType(tab);
};

defineExpose({
  setSelectedType,
  setKeyword: async (k: string, skipSearch = false) => {
    searchValue.value = k;
    // TUIInput's modelValue watcher emits 'input' when its value changes
    // externally (via SearchBar's watch on props.value → v-model on TUIInput).
    // This triggers handleInputChange → debouncedSearch, causing a redundant
    // store.search() call ~300ms later that clears messageResults and causes
    // the right panel to flicker during MINI→STANDARD transition.
    // Cancel it after the Vue reactivity flush completes.
    nextTick(() => {
      debouncedSearch.cancel?.();
    });
    if (skipSearch) {
      suppressChatMessage.value = true;
    }
    if (!skipSearch && k.trim()) {
      debouncedSearch.cancel?.();
      await doSearch(k);
    }
  },
  triggerMessageDetail: (conversationID: string) => {
    if (conversationID) {
      doChatMessageSearch(conversationID).finally(() => {
        suppressChatMessage.value = false;
      });
    } else {
      suppressChatMessage.value = false;
    }
  },
});

const stopClickPropagation = (e: Event) => {
  e.stopPropagation();
};
</script>

<style lang="scss" module>
@use './Search.scss';
</style>
