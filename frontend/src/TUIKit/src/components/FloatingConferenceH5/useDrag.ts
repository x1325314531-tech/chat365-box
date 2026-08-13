import { ref, onMounted, onUnmounted } from 'vue';
import type { Ref } from 'vue';

export interface DragPosition {
  x: number;
  y: number;
}

/**
 * Composable for making an element draggable within the viewport.
 * Supports both mouse and touch events.
 */
export function useDrag(elementRef: Ref<HTMLElement | null>, initialPosition?: DragPosition) {
  const position = ref<DragPosition>(initialPosition ?? { x: -9999, y: -9999 });
  const isDragging = ref(false);

  let startX = 0;
  let startY = 0;
  let startPosX = 0;
  let startPosY = 0;

  const clampPosition = (x: number, y: number): DragPosition => {
    const el = elementRef.value;
    if (!el) {
      return { x, y };
    }

    const rect = el.getBoundingClientRect();
    const maxX = window.innerWidth - rect.width;
    const maxY = window.innerHeight - rect.height;

    return {
      x: Math.max(0, Math.min(x, maxX)),
      y: Math.max(0, Math.min(y, maxY)),
    };
  };

  const onPointerDown = (e: MouseEvent | TouchEvent) => {
    const el = elementRef.value;
    if (!el) {
      return;
    }

    const target = e.target as HTMLElement;
    const dragHandle = el.querySelector('[data-drag-handle]') || el;
    if (!dragHandle.contains(target)) {
      return;
    }

    isDragging.value = true;

    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

    startX = clientX;
    startY = clientY;
    startPosX = position.value.x;
    startPosY = position.value.y;

    e.preventDefault();
  };

  const onPointerMove = (e: MouseEvent | TouchEvent) => {
    if (!isDragging.value) {
      return;
    }

    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

    const deltaX = clientX - startX;
    const deltaY = clientY - startY;

    position.value = clampPosition(startPosX + deltaX, startPosY + deltaY);
  };

  const onPointerUp = () => {
    isDragging.value = false;
  };

  const initPosition = (compactWidth?: number, compactHeight?: number) => {
    if (initialPosition) {
      position.value = clampPosition(initialPosition.x, initialPosition.y);
      return;
    }
    const el = elementRef.value;
    const w = compactWidth ?? (el ? el.getBoundingClientRect().width : 0);
    const h = compactHeight ?? (el ? el.getBoundingClientRect().height : 0);

    if (w > 0 && h > 0) {
      position.value = {
        x: Math.max(0, window.innerWidth - w - 20),
        y: Math.max(0, window.innerHeight - h - 20),
      };
    }
  };

  onMounted(() => {
    document.addEventListener('mousemove', onPointerMove);
    document.addEventListener('mouseup', onPointerUp);
    document.addEventListener('touchmove', onPointerMove, { passive: false });
    document.addEventListener('touchend', onPointerUp);
  });

  onUnmounted(() => {
    document.removeEventListener('mousemove', onPointerMove);
    document.removeEventListener('mouseup', onPointerUp);
    document.removeEventListener('touchmove', onPointerMove);
    document.removeEventListener('touchend', onPointerUp);
  });

  return {
    position,
    isDragging,
    onPointerDown,
    initPosition,
  };
}
