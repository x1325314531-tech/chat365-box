<template>
  <div ref="rootRef" class="chat365-fy-setting">
    <div class="fy-setting-btn" @click="toggleMenu">
      <div class="fy-setting-btn-inner">
        <span class="type-selector-label">{{ currentLabel }}</span>
      </div>
    </div>
    <div class="type-selector-menu" :class="{ open: menuOpen }">
      <div
        v-for="opt in fyOptions"
        :key="opt.value"
        class="fy-option"
        :class="{ active: opt.value === modelValue }"
        @click="selectOption(opt.value, $event)"
      >
        <span class="fy-option-label">{{ opt.label }}</span>
        <button
          v-if="opt.value !== 0"
          type="button"
          class="fy-gear-btn"
          :data-fy-gear="opt.value"
          title="设置"
          aria-label="设置"
          @click.stop="handleGearClick(opt.value)"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="currentColor" d="M19.14 12.94c.04-.31.06-.63.06-.94 0-.31-.02-.63-.06-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.483.483 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87a.488.488 0 0 0 .12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/>
          </svg>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { Chat365FyOptions } from '../../utils/talknowTranslateConfig';

const props = defineProps({
  modelValue: {
    type: Number,
    default: 1,
  },
  themeColor: {
    type: String,
    default: '#409eff',
  },
});

const emit = defineEmits(['update:modelValue', 'change', 'gear-click']);

const fyOptions = Chat365FyOptions;
const menuOpen = ref(false);
const rootRef = ref(null);

const currentLabel = computed(() => {
  const selected = fyOptions.find((item) => item.value === props.modelValue) || fyOptions[1];
  return selected.label;
});

const toggleMenu = () => {
  menuOpen.value = !menuOpen.value;
};

const closeMenu = () => {
  menuOpen.value = false;
};

const selectOption = (value, event) => {
  if (event?.target?.closest?.('.fy-gear-btn')) return;
  const nextValue = Number(value);
  emit('update:modelValue', nextValue);
  emit('change', nextValue);
  closeMenu();
};

const handleGearClick = (value) => {
  emit('gear-click', value);
  closeMenu();
};

const onDocumentClick = (event) => {
  if (rootRef.value?.contains(event.target)) return;
  closeMenu();
};

onMounted(() => {
  document.addEventListener('click', onDocumentClick, true);
});

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick, true);
});
</script>

<style scoped>
.chat365-fy-setting {
  position: relative;
  width: 105px;
  font-family: Helvetica, Arial, sans-serif;
  user-select: none;
}

.fy-setting-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(0, 0, 0, 0.1);
  border-radius: 12px;
  padding: 7px 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
  cursor: pointer;
  color: #1c1e21;
}

.fy-setting-btn-inner {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  flex: 1;
}

.type-selector-label {
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: center;
  max-width: 100%;
}

.type-selector-menu {
  margin-bottom: 4px;
  background: #fff;
  border: 1px solid rgba(0, 0, 0, 0.08);
  border-radius: 12px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.16);
  padding: 6px;
  opacity: 0;
  pointer-events: none;
  transform: translateY(6px) scale(0.98);
  transform-origin: bottom left;
  transition: all 0.16s ease;
  position: absolute;
  left: 0;
  bottom: 100%;
  min-width: 120px;
  width: max-content;
  max-width: min(320px, calc(100vw - 24px));
  z-index: 20;
}

.type-selector-menu.open {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(0) scale(1);
}

.fy-option {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 8px 9px;
  border-radius: 9px;
  cursor: pointer;
  font-size: 12px;
  color: #1c1e21;
  font-weight: 500;
}

.fy-option.active {
  background: rgba(64, 158, 255, 0.1);
  color: v-bind(themeColor);
  font-weight: 600;
}

.fy-option-label {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
}

.fy-gear-btn {
  flex-shrink: 0;
  border: none;
  background: transparent;
  padding: 4px;
  margin: 0 -2px 0 2px;
  cursor: pointer;
  color: #65676b;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
}

.fy-gear-btn:hover {
  background: rgba(0, 0, 0, 0.05);
}
</style>
