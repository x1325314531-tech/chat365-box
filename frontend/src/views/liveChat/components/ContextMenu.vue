<template>
  <ul
    v-show="visible"
    :style="{ left: position.left + 'px', top: position.top + 'px' }"
    class="custom-context-menu"
  >
    <li @click="$emit('revoke')">撤回</li>
  </ul>
</template>

<script setup>
defineProps({
  visible: { type: Boolean, default: false },
  position: {
    type: Object,
    default: () => ({ left: 0, top: 0 }),
  },
});

defineEmits(['revoke']);
</script>

<style scoped>
.custom-context-menu {
  position: fixed;
  z-index: 9999;
  background: #fff;
  border-radius: 4px;
  box-shadow: 0 2px 12px 0 rgba(0, 0, 0, 0.1);
  padding: 5px 0;
  margin: 0;
  list-style: none;
}

.custom-context-menu li {
  padding: 8px 20px;
  cursor: pointer;
  font-size: 14px;
  color: #606266;
}

.custom-context-menu li:hover {
  background: #ecf5ff;
  color: #409eff;
}
</style>
