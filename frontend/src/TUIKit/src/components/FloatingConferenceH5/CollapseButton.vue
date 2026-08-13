<template>
  <button class="floating-collapse-btn" @click="handleClick">
    <IconFullscreenExit width="14px" height="14px" />
  </button>
</template>

<script setup lang="ts">
import { IconFullscreenExit } from '@tencentcloud/uikit-base-component-vue3';

const props = defineProps<{
  onCollapse?: () => void;
}>();

const handleClick = () => {
  props.onCollapse?.();
};
</script>

<style lang="scss" scoped>
.floating-collapse-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid var(--stroke-color-primary);
  border-radius: 8px;
  background: var(--bg-color-operate);
  color: var(--text-color-primary);
  cursor: pointer;
  transition: background 0.15s ease;
  flex-shrink: 0;

  &:hover {
    background: var(--bg-color-topbar);
  }
}
</style>
