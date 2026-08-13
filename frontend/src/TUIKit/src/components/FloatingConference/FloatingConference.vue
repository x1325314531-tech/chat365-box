<template>
  <Transition name="floating-conference">
    <div
      v-if="isInRoom"
      ref="floatingRef"
      class="floating-conference"
      :class="{
        'is-dragging': isDragging,
        'is-expanded': isExpanded,
      }"
      :style="containerStyle"
      @mousedown="handlePointerDown"
      @touchstart="handlePointerDown"
    >
      <!-- Toggle button: only shown in compact mode -->
      <button
        v-if="!isExpanded"
        class="floating-conference__toggle-btn"
        @click.stop="toggleExpand"
      >
        <IconFullscreen width="14px" height="14px" />
      </button>

      <!-- Compact mode: purpose-built single-stream thumbnail -->
      <CompactView
        v-if="!isExpanded"
        class="floating-conference__compact"
        @dblclick="toggleExpand"
      />

      <!-- Expanded mode: full conference view -->
      <div v-show="isExpanded" class="floating-conference__inner">
        <ConferenceMainView />
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { ConferenceMainView, conference, useRoomInvitation } from '@tencentcloud/roomkit-web-vue3';
import { IconFullscreen } from '@tencentcloud/uikit-base-component-vue3';
import { useRoomState } from 'tuikit-atomicx-vue3/room';
import CollapseButton from './CollapseButton.vue';
import CompactView from './CompactView.vue';
import { useDrag } from './useDrag';

conference.setFeatureConfig({
  shareLink: '',
});

useRoomInvitation({
  onAcceptCall: (params) => {
    conference.joinRoom({ roomId: params.roomId });
  },
});

/**
 * Compact window dimensions for the floating thumbnail.
 * In compact mode, ConferenceMainView is forced to fill these dimensions
 * via CSS overrides instead of rendering at full viewport size.
 */
const COMPACT_WIDTH = 280;
const COMPACT_HEIGHT = COMPACT_WIDTH * 9 / 16;

const floatingRef = ref<HTMLElement | null>(null);
const { position, isDragging, onPointerDown, initPosition } = useDrag(floatingRef);

const isExpanded = ref(true);

const { currentRoom } = useRoomState();

const isInRoom = computed(() => !!currentRoom.value?.roomId);

/** Outer container style: positioned & sized */
const containerStyle = computed(() => {
  if (isExpanded.value) {
    return {
      left: '0px',
      top: '0px',
      width: '100vw',
      height: '100vh',
      borderRadius: '0',
    };
  }
  return {
    left: `${position.value.x}px`,
    top: `${position.value.y}px`,
    width: `${COMPACT_WIDTH}px`,
    height: `${COMPACT_HEIGHT}px`,
  };
});

/**
 * Schedule position initialization.
 * Uses double nextTick to ensure v-if DOM is fully rendered before computing.
 */
const scheduleInitPosition = () => {
  nextTick(() => {
    nextTick(() => {
      initPosition(COMPACT_WIDTH, COMPACT_HEIGHT);
    });
  });
};

const handlePointerDown = (event: MouseEvent | TouchEvent) => {
  if (isExpanded.value) {
    return;
  }
  onPointerDown(event);
};

const toggleExpand = () => {
  isExpanded.value = !isExpanded.value;
  if (!isExpanded.value) {
    scheduleInitPosition();
  }
};

/**
 * Register / unregister the collapse button widget in the header top-right zone.
 */
let unregisterCollapseWidget: (() => void) | null = null;

const registerCollapseWidget = () => {
  if (unregisterCollapseWidget) {
    return;
  }
  unregisterCollapseWidget = conference.registerWidget({
    id: 'FloatingCollapseWidget',
    zone: { pc: 'top-right' },
    order: 9,
    component: CollapseButton,
    props: () => ({
      onCollapse: () => toggleExpand(),
    }),
  });
};

const unregisterCollapseWidgetIfNeeded = () => {
  if (unregisterCollapseWidget) {
    unregisterCollapseWidget();
    unregisterCollapseWidget = null;
  }
};

watch(isExpanded, (expanded) => {
  if (expanded) {
    registerCollapseWidget();
  } else {
    unregisterCollapseWidgetIfNeeded();
  }
});

onMounted(() => {
  if (isExpanded.value) {
    registerCollapseWidget();
  }
  if (isInRoom.value && !isExpanded.value) {
    scheduleInitPosition();
  }
});

// Reset state when entering/leaving room
watch(
  () => currentRoom.value?.roomId,
  (roomId, oldRoomId) => {
    if (roomId && !oldRoomId) {
      isExpanded.value = true;
    } else if (!roomId && oldRoomId) {
      isExpanded.value = false;
    }
  },
);

// Handle window resize to keep position within bounds
let resizeHandler: (() => void) | null = null;
if (typeof window !== 'undefined') {
  resizeHandler = () => {
    if (!isExpanded.value && floatingRef.value) {
      const maxX = window.innerWidth - COMPACT_WIDTH;
      const maxY = window.innerHeight - COMPACT_HEIGHT;
      position.value = {
        x: Math.min(Math.max(0, position.value.x), maxX),
        y: Math.min(Math.max(0, position.value.y), maxY),
      };
    }
  };
  window.addEventListener('resize', resizeHandler);
}

onBeforeUnmount(() => {
  unregisterCollapseWidgetIfNeeded();
  if (resizeHandler) {
    window.removeEventListener('resize', resizeHandler);
  }
});
</script>

<style lang="scss" scoped>
.floating-conference {
  position: fixed;
  z-index: 1000;
  overflow: hidden;
  border-radius: 12px;
  background: var(--bg-color-bubble-reciprocal);
  box-shadow:
    0 8px 32px rgba(0, 0, 0, 0.35),
    0 2px 8px rgba(0, 0, 0, 0.25);
  transition:
    width 0.35s cubic-bezier(0.4, 0, 0.2, 1),
    height 0.35s cubic-bezier(0.4, 0, 0.2, 1),
    left 0.35s cubic-bezier(0.4, 0, 0.2, 1),
    top 0.35s cubic-bezier(0.4, 0, 0.2, 1),
    border-radius 0.35s cubic-bezier(0.4, 0, 0.2, 1),
    box-shadow 0.2s ease;

  &.is-dragging {
    cursor: grabbing;
    transition: box-shadow 0.2s ease;
  }

  &.is-expanded {
    border-radius: 0;
    box-shadow: none;
    background: transparent;
  }

  &:not(.is-expanded) {
    cursor: grab;
    user-select: none;

    &:hover {
      box-shadow:
        0 12px 40px rgba(0, 0, 0, 0.45),
        0 4px 16px rgba(0, 0, 0, 0.35);

      .floating-conference__toggle-btn {
        opacity: 1;
      }
    }
  }
}

.floating-conference__inner {
  width: 100%;
  height: 100%;
  overflow: hidden;
  pointer-events: auto;
}

.floating-conference__compact {
  width: 100%;
  height: 100%;
}

.floating-conference__toggle-btn {
  position: absolute;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  color: var(--uikit-color-white-1);
  cursor: pointer;
  pointer-events: auto;
  transition: opacity 0.2s ease, background 0.15s ease;
  top: 6px;
  right: 6px;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--uikit-color-black-4);
  opacity: 0;

  &:hover {
    background: var(--uikit-color-black-3);
  }
}

/* Transitions */
.floating-conference-enter-active,
.floating-conference-leave-active {
  transition: opacity 0.3s ease, transform 0.3s ease;
}

.floating-conference-enter-from {
  opacity: 0;
  transform: scale(0.85) translateY(20px);
}

.floating-conference-leave-to {
  opacity: 0;
  transform: scale(0.85) translateY(20px);
}
</style>
