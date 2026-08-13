<!-- eslint-disable import/extensions -->
<template>
  <div
    :class="[$style.SearchBar, className]"
    :style="style"
  >
    <TUIInput
      v-model="inputValue"
      :placeholder="placeholder || searchPlaceholderMap[variant || VariantType.STANDARD]"
      enter-key-hint="search"
      @input="handleInput"
      @focus="handleFocus"
      @blur="handleBlur"
      @done="handleDone"
    >
      <template #prefix>
        <component
          :is="SearchIcon"
          v-if="SearchIcon"
        />
        <IconSearch v-else />
      </template>
      <template #suffix />
    </TUIInput>
  </div>
</template>

<script lang="ts" setup>
import { ref, watch } from 'vue';
import { IconSearch, TUIInput, useUIKit } from '@tencentcloud/uikit-base-component-vue3';
import { VariantType } from '../../../types/search';
import type { SearchBarProps } from '../../../types/search';

const props = withDefaults(defineProps<SearchBarProps>(), {
  value: '',
  className: '',
  style: () => ({}),
  autoFocus: false,
  variant: VariantType.STANDARD,
});

const inputValue = ref(props.value);

watch(
  () => props.value,
  (newValue) => {
    inputValue.value = newValue || '';
  },
);

const { t } = useUIKit();

const searchPlaceholderMap = {
  [VariantType.EXACT]: t('Search.action.search'),
  [VariantType.STANDARD]: t('Search.action.search'),
  [VariantType.MINI]: t('Search.action.search'),
  [VariantType.EMBEDDED]: t('Search.results.title'),
};

const handleInput = (value: string | number) => {
  const stringValue = String(value);
  const event = {
    target: { value: stringValue },
  } as unknown as Event;
  props.onChange?.(event);
};

const handleFocus = (e: FocusEvent) => {
  props.onFocus?.(e);
};

const handleBlur = (e: FocusEvent) => {
  props.onBlur?.(e);
};

const handleDone = (element: HTMLInputElement | null) => {
  if (element) {
    const event = new KeyboardEvent('keydown', { key: 'Enter' });
    props.onKeyDown?.(event);
  }
};
</script>

<style lang="scss" module>
@use './SearchBar.scss';
</style>
