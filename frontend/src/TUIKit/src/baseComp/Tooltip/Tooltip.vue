<script setup lang="ts">
import {
  TooltipArrow,
  TooltipContent,
  TooltipPortal,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
} from 'reka-ui';

interface TooltipProps {
  content?: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  sideOffset?: number;
  delayDuration?: number;
  disabled?: boolean;
}

withDefaults(defineProps<TooltipProps>(), {
  content: '',
  side: 'top',
  sideOffset: 6,
  delayDuration: 0,
  disabled: false,
});
</script>

<template>
  <slot v-if="disabled" />
  <TooltipProvider
    v-else
    :delay-duration="delayDuration"
    :skip-delay-duration="0"
  >
    <TooltipRoot>
      <TooltipTrigger as-child>
        <slot />
      </TooltipTrigger>
      <TooltipPortal>
        <TooltipContent
          :class="$style['base-tooltip__content']"
          :side="side"
          :side-offset="sideOffset"
        >
          <slot name="content">
            {{ content }}
          </slot>
          <TooltipArrow :class="$style['base-tooltip__arrow']" />
        </TooltipContent>
      </TooltipPortal>
    </TooltipRoot>
  </TooltipProvider>
</template>

<style lang="scss" module>
.base-tooltip {
  &__content {
    z-index: 1000;
    max-width: 240px;
    padding: 4px 8px;
    border-radius: 4px;
    color: var(--text-color-primary);
    background-color: var(--bg-color-operate);
    box-shadow:
      0 10px 30px 0 rgba(0, 0, 0, 0.06),
      0 4px 12px 0 rgba(0, 0, 0, 0.06);
    font-size: 12px;
    line-height: 18px;
    white-space: nowrap;
    overflow-wrap: break-word;
    user-select: none;
  }

  &__arrow {
    fill: var(--bg-color-operate);
  }
}
</style>
